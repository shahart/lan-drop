# Cloudflare hosted mode

Cloudflare Workers can host the app and its invite-room signaling service. After deployment, devices open the same HTTPS URL; nobody on the LAN needs to run `npm start`. Each sender/receiver pair uses a two-device room created in the app. Share the invite as text/link or scan its QR code.

## Deploy

1. Install a currently supported Node.js LTS release and run `npm install` in this project.
2. Run `npx wrangler login` and sign in to the Cloudflare account where you want to host LAN Drop.
3. Run:

   ```bash
   npm run deploy:cloudflare
   ```

   This builds an allowlisted static app bundle and deploys the Worker, static assets, and SQLite-backed Durable Object binding from [`wrangler.jsonc`](./wrangler.jsonc). The first deploy creates the Durable Object namespace migration. Wrangler prints the public `workers.dev` URL when deployment completes.

4. Open that HTTPS URL on both devices. One device chooses **Create invite**. The other scans the QR code or pastes the invite code. Then connect and approve the file as usual.

You do not need a Cloudflare invitation number. You do need a Cloudflare account with Workers enabled. A custom domain is optional. The deployed `workers.dev` address is publicly reachable; a room invite is required to appear in its two-device room. Treat the invite like a temporary access credential.

To check the generated static bundle without deploying, run `npm run build:cloudflare`. The bundle is written to the ignored `.cloudflare-dist/` directory.

## What Cloudflare handles

- Workers Static Assets serves the browser app over HTTPS.
- One SQLite-backed Durable Object stores presence and queued WebRTC signaling for each invite code. Rooms accept two active devices, expire 40 minutes after creation, and can be left from the app.
- The QR is generated on the device by the bundled QR encoder. The invite URL keeps its code in the URL fragment, which browsers do not send as part of the page request. Joining then submits the code to the Worker over HTTPS.
- File metadata and connection signaling pass through the Worker. File contents remain on the WebRTC DataChannel between browsers; the Worker has no file-upload endpoint.
- Google Analytics loads on the hosted page using the configured `G-7Z00GKTTQT` measurement ID in `wrangler.jsonc`. It is not loaded in local Node mode. Google receives its standard page-usage and browser/device analytics data; file contents are never sent to Google Analytics.

Cloudflare hosting does not turn the app into a file relay. This project deliberately configures no STUN or TURN service. Direct WebRTC is expected to work when both devices can reach each other on the LAN, but restrictive Wi-Fi, VPNs, client isolation, and some carrier or firewall setups can prevent a direct connection. Cross-network transfer is not promised. The Cloudflare mode is automated in unit tests; the hosted URL and physical-device connectivity still need real-device verification after deployment.

## Security and costs

### Approximate requests during a transfer

File bytes travel directly between the browsers over WebRTC, so transferring a larger file does not upload its contents to Cloudflare. While both devices are in the invite room, each polls the Worker about every 3 seconds. That is roughly **40 polling requests per minute combined**. At an observed transfer speed of about **240 KB/s**, the polling estimate is:

| File size | Approximate transfer time | Approximate Cloudflare polling requests |
| --- | ---: | ---: |
| 1 MB | 4 seconds | 2–4 |
| 10 MB | 42 seconds | 28 |
| 100 MB | 7 minutes | 280 |
| 500 MB | 35 minutes | 1,400 |

These are estimates, not fixed counts. Actual polling depends on transfer speed and how long the room stays open. Add a small, variable number of requests for loading the app, creating or joining the room, and exchanging WebRTC signaling. The file payload itself adds **zero Cloudflare requests**.

The seven-character invite code is a short-lived bearer code. Anyone who obtains or guesses it may join an available room during its 40-minute lifetime, so share it only with the intended recipient. A room is limited to two active devices, but the invite is not identity verification. The public app itself needs no login, and signaling is held briefly by Cloudflare until polled. Avoid treating a shared or public network as trusted.

Room creation is limited to 10 attempts per source IP per hour, and room joins to 20 attempts per source IP per 10 minutes. Each request to create or join counts, including successful requests; polling and WebRTC signaling do not count. When a limit is reached, the Worker returns HTTP 429 with a `Retry-After` value. Devices behind the same public IP share these limits.

Workers and SQLite-backed Durable Objects are available on Cloudflare's Free plan within its current quotas; higher usage may require a paid plan. Check [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) before deployment because allowances and rates can change. The local Node mode remains available and has no Cloudflare account or network dependency.
