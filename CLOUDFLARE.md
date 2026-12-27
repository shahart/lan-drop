# Cloudflare hosted mode

Cloudflare Workers host the app and its discovery/signaling service. After deployment, devices open the same HTTPS URL; nobody on the LAN needs to run `npm start`. Devices appear automatically when Cloudflare observes the same public IP. Select **Connect** and accept the incoming connection request.

## Deploy

1. Install a currently supported Node.js LTS release and run `npm install` in this project.
2. Run `npx wrangler login` and sign in to the Cloudflare account where you want to host LAN Drop.
3. Run:

   ```bash
   npm run deploy:wrangler
   ```

   This builds the static app bundle and deploys the Worker, static assets, and SQLite-backed Durable Object bindings from [`wrangler.jsonc`](./wrangler.jsonc). The existing `InviteRoom` and `InviteRateLimiter` classes and bindings are retained. Wrangler prints the public `workers.dev` URL when deployment completes.

4. Open that HTTPS URL on both devices. Wait for each device to appear, select **Connect**, and accept the request on the other device. Approve each incoming file as usual.

A custom domain is optional. The deployed `workers.dev` address is publicly reachable. Discovery is scoped by the public IP in `cf-connecting-ip`; it is not proof of shared Wi-Fi membership. Devices behind the same CGNAT, corporate NAT, or VPN can see each other.

To check the generated static bundle without deploying, run `npm run build:cloudflare`. The bundle is written to the ignored `.cloudflare-dist/` directory.

## What Cloudflare handles

- Workers Static Assets serves the browser app over HTTPS.
- A SQLite-backed Durable Object, reusing the deployed `InviteRoom` class and binding, stores temporary presence and bounded queued WebRTC signaling for each observed public IP. Devices expire after 20 seconds without a poll and can unregister when leaving.
- Each temporary device receives a random session token for subsequent API requests. Device IDs, names, build IDs, presence, and signaling are temporary; there is no global device directory or persistent device identity.
- Registration and signaling are rate-limited by the observed public IP through the existing `InviteRateLimiter` Durable Object binding.
- File metadata and connection signaling pass through the Worker. File contents remain on the WebRTC DataChannel between browsers; the Worker has no file-upload endpoint.
- Google Analytics loads on the hosted page using the configured `G-7Z00GKTTQT` measurement ID in `wrangler.jsonc`. It is not loaded in local Node mode. Google receives its standard page-usage and browser/device analytics data; file contents are never sent to Google Analytics.

Cloudflare hosting does not turn the app into a file relay. This project deliberately configures no STUN or TURN service. Restrictive Wi-Fi, VPNs, client isolation, and carrier or firewall setups can prevent a direct WebRTC connection. Cross-network transfer is not promised. Public-IP grouping can include devices outside the same Wi-Fi. The Worker and UI are covered by automated tests, while desktop, iPhone, Android, backgrounding, simultaneous clicks, and network changes still need real-device verification after deployment.

## Security and request volume

While both devices are open, each polls about every three seconds, roughly **40 polling requests per minute combined**. File contents travel directly between browsers, so the payload itself adds **zero Cloudflare requests**. Add a small, variable number of requests for loading, registration, and WebRTC signaling.

Registration is limited to 30 requests per observed IP per minute and signaling to 120 per observed IP per minute. Polling is not rate-limited. Requests count even when successful. A limit returns HTTP 429 with `Retry-After`; devices behind the same public IP share limits.

The public app needs no login. Display names and session tokens do not establish human identity. The session token authenticates API requests for a temporary device session, and the connection confirmation plus incoming-file approval remain important. Do not treat public/shared network visibility as proof of trust.

Workers and SQLite-backed Durable Objects are available on Cloudflare plans within their quotas; higher usage may require a paid plan. Check [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) before deployment because allowances and rates can change. Local Node mode remains available independently of Cloudflare.
