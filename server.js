'use strict';
const express=require('express');
const http=require('http');
const crypto=require('crypto');
const {Server}=require('socket.io');
const webpush=require('web-push');
const app=express();const server=http.createServer(app);const io=new Server(server);
const PORT=process.env.PORT||3000;
const PASSWORD=process.env.MARSHAL_PASSWORD;
const SECRET=process.env.SESSION_SECRET;
if(!PASSWORD||!SECRET||SECRET.length<24){console.error('Set MARSHAL_PASSWORD and SESSION_SECRET (24+ characters).');process.exit(1)}
const STATIONS=['Front Station','Side Station'];const LOCATIONS=['Front','Side Parking','Back Parking'];
const requests=new Map(),stations=new Map(),subscriptions=new Map();
const MAX_AGE=30*24*3600*1000;
const sign=(payload)=>{const body=Buffer.from(JSON.stringify(payload)).toString('base64url');return body+'.'+crypto.createHmac('sha256',SECRET).update(body).digest('base64url')};
function verify(token){try{const [body,sig]=String(token||'').split('.');if(!body||!sig)return null;const good=crypto.createHmac('sha256',SECRET).update(body).digest('base64url');if(Buffer.byteLength(sig)!==Buffer.byteLength(good)||!crypto.timingSafeEqual(Buffer.from(sig),Buffer.from(good)))return null;const data=JSON.parse(Buffer.from(body,'base64url').toString());return data.exp>Date.now()&&data.pw===crypto.createHash('sha256').update(PASSWORD).digest('hex')?data:null}catch{return null}}
app.use(express.json({limit:'32kb'}));app.use(express.static('public'));
app.post('/api/activate',(req,res)=>{const {password,station}=req.body||{};if(!STATIONS.includes(station)||typeof password!=='string'||password!==PASSWORD)return res.status(403).json({error:'Invalid station or password'});res.json({token:sign({station,exp:Date.now()+MAX_AGE,pw:crypto.createHash('sha256').update(PASSWORD).digest('hex')})})});
app.get('/api/config',(req,res)=>res.json({pushEnabled:!!(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY),vapidPublicKey:process.env.VAPID_PUBLIC_KEY||''}));
if(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY)webpush.setVapidDetails('mailto:'+(process.env.VAPID_EMAIL||'admin@example.org'),process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
function activeStations(){return STATIONS.filter(s=>stations.get(s)?.size>0)}
function broadcastAvailability(){io.emit('availability',{stations:activeStations()})}
function snapshot(){return [...requests.values()].map(({id,name,location,status,station,createdAt})=>({id,name,location,status,station,createdAt}))}
function update(){const all=snapshot();for(const sock of io.sockets.sockets.values()){const who=sock.data.identity;if(who?.role==='station')sock.emit('requests',all);else if(who?.role==='visitor')sock.emit('requests',all.filter(r=>r.id===who.id))}}
function result(ack,ok,error){if(typeof ack==='function')ack({ok,error})}
function sendPush(target,payload){if(!process.env.VAPID_PUBLIC_KEY)return;const subs=subscriptions.get(target);if(!subs)return;for(const [endpoint,sub] of subs)webpush.sendNotification(sub,JSON.stringify(payload)).catch(err=>{if(err.statusCode===404||err.statusCode===410)subs.delete(endpoint)})}
function notifyStations(title,body){for(const station of activeStations())sendPush('station:'+station,{title,body,url:'/'})}
function notifyVisitor(id,title,body){sendPush('visitor:'+id,{title,body,url:'/'})}
function clean(s,max){return typeof s==='string'?s.trim().slice(0,max):''}
io.on('connection',socket=>{
 let identity=null;
 socket.on('identify',(data,ack)=>{if(!data||!['visitor','station'].includes(data.role))return result(ack,false,'Invalid role');if(identity?.role==='station'){stations.get(identity.station)?.delete(socket.id);broadcastAvailability()}
 if(data.role==='station'){const auth=verify(data.token);if(!auth)return result(ack,false,'Marshal authorization expired');identity={role:'station',station:auth.station};if(!stations.has(auth.station))stations.set(auth.station,new Set());stations.get(auth.station).add(socket.id);broadcastAvailability()}
 else{const id=clean(data.id,80),name=clean(data.name,60);if(!/^[a-zA-Z0-9-]{20,80}$/.test(id)||!name)return result(ack,false,'Enter your name');identity={role:'visitor',id,name}}
 socket.data.identity=identity;socket.emit('availability',{stations:activeStations()});socket.emit('requests',identity.role==='station'?snapshot():snapshot().filter(r=>r.id===identity.id));result(ack,true)});
 socket.on('request',(data,ack)=>{if(identity?.role!=='visitor')return result(ack,false,'Sign in first');if(!activeStations().length)return result(ack,false,'No station is currently monitoring');if(!LOCATIONS.includes(data?.location))return result(ack,false,'Select a location');if(requests.has(identity.id))return result(ack,false,'You already have an active request');requests.set(identity.id,{id:identity.id,name:identity.name,location:data.location,status:'waiting',station:null,createdAt:Date.now()});update();notifyStations('New assistance request',identity.name+' at '+data.location);result(ack,true)});
 socket.on('buzz',(_,ack)=>{if(identity?.role!=='visitor')return result(ack,false,'Not allowed');const r=requests.get(identity.id);if(!r)return result(ack,false,'No active request');if(r.status!=='waiting')return result(ack,false,'Help already acknowledged');const now=Date.now();if(r.lastBuzz&&now-r.lastBuzz<10000)return result(ack,false,'Please wait a few seconds before buzzing again');r.lastBuzz=now;for(const sock of io.sockets.sockets.values())if(sock.data.identity?.role==='station')sock.emit('buzz',{name:r.name,location:r.location});notifyStations('🔔 Buzz!',r.name+' is waiting at '+r.location);result(ack,true)});
 socket.on('cancel',(_,ack)=>{if(identity?.role!=='visitor')return result(ack,false,'Not allowed');const r=requests.get(identity.id);if(!r)return result(ack,false,'Request no longer active');requests.delete(identity.id);update();notifyStations('Request cancelled',r.name+' at '+r.location);result(ack,true)});
 socket.on('action',(data,ack)=>{if(identity?.role!=='station')return result(ack,false,'Marshal access required');const r=requests.get(data?.id);if(!r)return result(ack,false,'Request already closed');const action=data?.action;
 if(action==='ack'){if(r.status!=='waiting')return result(ack,false,'Already acknowledged');r.status='acknowledged';r.station=identity.station;notifyVisitor(r.id,'Help is coming!',identity.station+' acknowledged your request. Please stay at '+r.location+'.')}
 else if(action==='release'){if(r.status!=='acknowledged'||r.station!==identity.station)return result(ack,false,'Only the assigned station can release');r.status='waiting';r.station=null;notifyVisitor(r.id,'Request reassigned','Finding another available station.');notifyStations('Assistance request released',r.name+' at '+r.location)}
 else if(action==='complete'){if(r.status!=='acknowledged'||r.station!==identity.station)return result(ack,false,'Only the assigned station can complete');requests.delete(r.id);notifyVisitor(r.id,'Assistance completed','Your assistance request is complete.')}
 else return result(ack,false,'Unknown action');update();result(ack,true)});
 socket.on('subscribe',(data,ack)=>{if(!identity)return result(ack,false,'Sign in first');const sub=data?.subscription;if(!sub?.endpoint||!sub?.keys?.auth||!sub?.keys?.p256dh)return result(ack,false,'Invalid subscription');const key=identity.role==='station'?'station:'+identity.station:'visitor:'+identity.id;if(!subscriptions.has(key))subscriptions.set(key,new Map());subscriptions.get(key).set(sub.endpoint,sub);result(ack,true)});
 socket.on('disconnect',()=>{if(identity?.role==='station'){stations.get(identity.station)?.delete(socket.id);broadcastAvailability()}})
});
server.listen(PORT,()=>console.log('Church Assist listening on '+PORT));
