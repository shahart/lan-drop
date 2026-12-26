# LAN Drop

https://lan-drop.lat-shahar.workers.dev/ 

https://shahart.github.io/lan-drop

**Version 0.8.0 — browser-to-browser file transfer with local Node.js and Cloudflare hosted modes.**

LAN Drop is a browser-based way to send files between devices on a reachable local network. One computer runs a small Node.js host for the web app, device discovery, and WebRTC signaling. Once connected, the browsers send file bytes directly to each other over a DTLS-encrypted WebRTC DataChannel; the Node.js host is not in the file-data path.

The app requests browser notification permission during the first peer connection or receiver approval action. In-app transfer notices work even when system notifications are denied. Static assets use `no-store`; LAN Drop does not keep an offline service-worker cache. Google Analytics is enabled for Cloudflare hosted mode; local Node mode does not load it.

## Hosted mode without a LAN server

Deploy the optional Cloudflare Worker once, then open its HTTPS URL on your devices. Create a two-device invite and share its link/code or QR. Cloudflare hosts the app and handles signaling; file data stays in the browsers' direct WebRTC connection. See [Cloudflare hosted mode](./CLOUDFLARE.md) for setup and direct-connect limits. Local Node mode remains available.

> **GitHub Pages is a visual preview only.** The static page in [`docs/`](./docs/) does not discover devices or transfer files. Use local Node mode or deploy the hosted Worker described in [`CLOUDFLARE.md`](./CLOUDFLARE.md).

## Quick start

1. Install a supported Node.js LTS release on one computer on the local network. The package's declared compatibility floor is Node.js 18, but use a currently supported LTS release for security updates.
2. Extract the project and open a terminal in its directory.
3. Run:

   ```bash
   npm start
   ```

4. On the host computer, open `http://localhost:3000`.
5. On other devices, open `http://<host-LAN-IP>:3000`.
6. Connect to the intended device, choose files, and have the receiver approve the incoming transfer.

This is the simple HTTP mode. On remote devices, it supports memory-fallback receiving up to **128 MiB**. For disk-backed large-file receiving from other devices, configure trusted HTTPS as described in [`LARGE_FILES.md`](./LARGE_FILES.md). Keep the host terminal running while transferring; stop it with `Ctrl+C` when finished.

## Documentation

| Guide | Contents |
|---|---|
| [Architecture](./ARCHITECTURE.md) | Runtime topology, WebRTC sequence, components, privacy boundaries, and why a local Node.js host is needed |
| [Security](./SECURITY.md) | Current v0.8.0 threat model, network exposure, limitations, and safe-use recommendations |
| [Large files, speed, and ETA](./LARGE_FILES.md) | Streaming receive modes, HTTPS setup, 1.5 GB target, throughput and ETA behavior |
| [Platform support](./PLATFORM_SUPPORT.md) | Windows, Android, macOS, iOS/iPadOS, Linux, and browser API compatibility matrix |
| [Windows 11 setup](./WINDOWS.md) | Native Node.js setup, PowerShell commands, firewall, LAN access, and HTTPS |
| [Phone-to-desktop alternatives](./ALTERNATIVES.md) | LocalSend, Android Quick Share, SMB, FTP/SFTP, and cloud options |
| [Cloudflare hosted mode](./CLOUDFLARE.md) | One-time Worker deployment, invite links and QR, direct-connect limits |

## v0.6.4 changes

- Use native label activation for the file picker on mobile browsers, and keep the picker disabled unless the WebRTC DataChannel is ready.
- Generate device and transfer IDs with a fallback when `crypto.randomUUID()` is unavailable on plain HTTP LAN pages; cover that path in unit and Playwright tests.
- Add Playwright browser coverage for an Android Chrome-like sender and desktop Chrome receiver, including file selection, approval, byte-verified transfers in both directions, and reconnect. This uses browser emulation, not a physical phone.
- Document FTP/SFTP as an option for persistent desktop folders, with a recommendation to use encrypted SFTP or FTPS instead of plain FTP.
- Log picker activity, file offers, signaling outcomes, receiver arrival, and approval to the Node terminal with device names, filename, and size. These are client-reported events, not proof of completed transfer. File bytes remain in the browser-to-browser DataChannel.

- Treat an open WebRTC DataChannel as the authoritative send-ready signal; tolerate temporary `RTCPeerConnection.connectionState` lag while the channel remains open.
- Keep file selection disabled when the DataChannel is not open or the peer connection is terminal (`failed` / `closed`).
- Install the receiver-decision listener before sending file metadata, preventing a fast response from racing ahead of the listener.
- Report file-selection and connection errors instead of silently returning.
- Reject the approval wait promptly if the DataChannel closes.

## v0.7.0 changes

- Add optional Cloudflare hosted mode with seven-character, 40-minute invite rooms and QR sharing, so devices can pair without a computer running the local Node.js server.
- Keep file contents on the direct browser-to-browser WebRTC DataChannel.
- Improve room and connection status messaging, including the connected-device state.
- Limit room creation and join attempts per source IP to reduce invite guessing and endpoint abuse.

## v0.8.0 changes

- Show incoming-file approval in a centered HTML modal with clear Accept and Reject actions.
- Pressing Escape rejects the pending file offer instead of silently dismissing the approval prompt.

## Development

```bash
npm install
npx playwright install chromium
npm test
```

The project has no npm runtime dependencies. Automated tests cover the HTTP/HTTPS API, device signaling, readiness-state transitions, metadata/approval message ordering, bounded transfer flow, disk-backed receive sinks, transfer metrics, platform feature selection, and the GitHub Pages preview. They do not replace physical-device testing or a real browser-to-browser transfer on Android and Windows, nor a real 1.5 GB end-to-end transfer.

## GitHub Pages preview

The preview is published from `docs/` using [`.github/workflows/pages.yml`](./.github/workflows/pages.yml). In GitHub, set **Settings → Pages → Build and deployment → GitHub Actions**. The workflow publishes only the illustrative preview, not the operational `index.html` app.

## Project structure

```text
lan-drop/
├── .github/workflows/pages.yml
├── app.js
├── transfer-storage.js       # direct file / OPFS / bounded memory receive sinks
├── transfer-metrics.js       # throughput and ETA formatting
├── transfer-protocol.js      # race-safe metadata / receiver-approval handshake
├── connection-state.js       # DataChannel send-readiness
├── index.html
├── server.js                 # HTTP or optional HTTPS host + signaling API
├── manifest.json
├── icons/
├── security/                 # legacy helpers; not used by current server flow
├── tests/
├── docs/
│   └── index.html            # GitHub Pages preview only
├── README.md
└── guides: ARCHITECTURE.md, SECURITY.md, LARGE_FILES.md, PLATFORM_SUPPORT.md,
   WINDOWS.md, ALTERNATIVES.md
```


### Mobile browser note

Mobile browsers can suspend background pages while their system file picker is open. LAN Drop v0.8.0 has a two-minute presence grace period and resumes polling on foreground. File selection follows the DataChannel's open state; temporary peer-connection state lag does not disable an otherwise-open channel. See [Platform support](./PLATFORM_SUPPORT.md).
