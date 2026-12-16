# Church Assist

A mobile-friendly, installable web app for churchgoers and two marshal monitoring stations.

## Included
- Churchgoer name saved on device, one-tap request, three locations (Front, Side Parking, Back Parking).
- Shared-password one-time station activation for Front Station and Side Station.
- Live availability: request button disabled if neither station is connected.
- Both stations receive new requests; first acknowledgment wins; multiple active requests supported.
- Release, reassignment, completion and visitor cancellation.
- Live dashboard, audible alerts while open, optional web push for background notifications.
- No completed/cancelled request history.

## Run
1. Install Node.js 20+.
2. In this folder run `npm install`.
3. Set environment variables from `.env.example` in your shell or hosting provider. The app does **not** automatically load `.env` files.
4. Run `npm start` and open `http://localhost:3000`.
5. For actual phones, deploy the Node.js service to a provider that supports persistent WebSockets, and enable HTTPS. Open the same public URL on all devices. **Opening the HTML file directly will not work.**
6. Optional: generate VAPID keys using `npx web-push generate-vapid-keys`, configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_EMAIL`, restart server, then tap **Enable phone notifications** on each device. On iPhone, install the web app to the Home Screen before enabling web push. Browser/OS notification settings can still silence alerts.

## Important operational limitations
- Prototype server stores active requests and push subscriptions **in memory**. A server restart clears them, and station devices must reconnect. No request history is saved.
- Station availability is based on active WebSocket connections, not proof that a person is looking at the screen. Keep dedicated station devices awake and the app open while on duty.
- Station activation tokens last 30 days, after which the shared password must be entered again. This is a security safeguard, not a permanent login.
- The shared password endpoint has no rate limiter. Add rate limiting, monitoring, durable storage, and an admin password-rotation process before production deployment.
- The shared password is a convenience trade-off: anyone who knows it can activate a station. Use a strong password and limit distribution.
- Notifications require HTTPS, VAPID configuration, permission, and compatible browser/device. Live dashboard alerts work while the page is open; background delivery is not guaranteed.
- This is not a substitute for emergency calling or a monitored safety system.
