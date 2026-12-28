# LAN Drop security and safe operation

**Scope:** this document describes the v0.9.1 implementation. LAN Drop is a convenience tool, not an identity system or security boundary. Local Node mode is intended for trusted local networks; Cloudflare discovery is scoped by observed public IP.

## Summary

Do not expose the current server to the public internet or run it on a network you do not trust. On a private home LAN with trusted devices, temporary use is a more reasonable risk, but the current API has no application-level authentication and an untrusted LAN participant can interfere with the shared session.

Cloudflare hosted mode serves the app and relays signaling over HTTPS; file contents travel directly over the encrypted WebRTC DataChannel. Devices are grouped by the public IP observed by Cloudflare. Users behind the same CGNAT, corporate NAT, or VPN may see one another, so this does not prove shared Wi-Fi membership or identity. Temporary random session tokens authenticate device API sessions, not people or physical devices. Incoming connection confirmation and file approval are still required.
Hosted registration is limited to 30 requests per observed IP per minute and signaling to 120 per IP per minute. Polling is not rate-limited. Devices behind the same public IP share these limits.

The process can technically remain running for days, but uptime does not make it safer. The relevant question is who can connect to the listening port during that time.

## What the current server exposes

`server.js` listens on `0.0.0.0` by default, so it accepts connections on all host interfaces, subject to host firewall and network routing. Its API includes:

- `POST /api/register` ג€” adds a client-supplied device ID and display name to the in-memory peer list. The server validates the ID's syntax, but does not authenticate the device.
- `GET /api/poll` ג€” returns the registered peer's pending messages and the visible peer list.
- `POST /api/signal` ג€” queues WebRTC signaling and small file-offer/receiver-decision metadata messages between registered IDs. File bytes do not use this endpoint.
- `POST /api/event` — logs client-reported picker activity, file selection, signaling outcome, receiver arrival, and approval metadata (device IDs, filename, size) to the host terminal; it does not receive file bytes.
- `POST /api/remove` ג€” removes a listed peer based on a client-supplied requester ID. The current check only confirms that the requester ID is registered; it is not proof of ownership of that ID.
- `POST /api/leave` ג€” removes the supplied ID from the in-memory peer list. The current handler does not authenticate that the caller owns that ID.

Because registration and API operations are not bound to a cryptographically authenticated client session, a reachable untrusted client can register a device, appear in discovery, and attempt to spoof or disrupt session actions. Registered device IDs are included in peer-list responses. The `/api/leave` endpoint accepts a supplied ID without verifying ownership, and `/api/remove` only checks that the requester ID is registered; neither is strong authorization. The signaling endpoint likewise relies on registered ID strings rather than a cryptographically authenticated sender session. The server also has no general per-client request rate limiter. Request bodies and pending message queues have size/count bounds, but those limits are not a substitute for authentication or rate limiting.

## What the server does and does not receive

- **File contents:** the Node.js server does not have a file-upload endpoint and is not in the WebRTC file-data path.
- **Signaling and metadata:** the server receives device IDs/names, presence activity, and WebRTC signaling payloads such as SDP/ICE data.
- **Storage:** presence and queued signaling messages are held in process memory; they are not written to a database or persistent file store.
- **Logs:** the process writes device IDs/names, client build IDs, signaling activity, and client-reported picker/file-signal/offer/arrival/approval events (filename and size) to its console. Treat terminal logs as operational metadata. Events are unauthenticated client reports, not proof that a transfer completed.
- **Static files:** the current server serves files under the project directory by URL path. Do not place TLS private keys, credentials, or personal files in that directory. `.gitignore` prevents accidental Git commits; it does not prevent HTTP downloads. Keep TLS certificate and key files in a separate directory outside the project root.
- **Transport:** the WebRTC DataChannel uses DTLS. This encrypts the data channel but does not establish that the peer is the device/person you intended.
- **Hosted analytics:** Cloudflare hosted mode loads Google Analytics with the configured G-7Z00GKTTQT measurement ID. It is not loaded in local Node mode. When enabled, Google receives standard page-usage and browser/device analytics data; file contents are not sent to Google Analytics.

## HTTP versus HTTPS

The default `npm start` mode serves the app and signaling API over HTTP. On a trusted home LAN, the WebRTC DataChannel is still DTLS-encrypted, but HTTP signaling and metadata are not protected against observation or modification by an on-path network participant.

Optional HTTPS encrypts the browser-to-Node.js connection when every client trusts the certificate and uses the matching hostname/IP. HTTPS is recommended, and it is needed for remote clients to use secure-context disk-backed browser file APIs. **HTTPS does not add application authentication or strong peer identity verification.** See [Large files, speed, and ETA](./LARGE_FILES.md) for certificate setup.

## Practical operating guidance

1. Use LAN Drop only on a private home/small-office network whose devices and users you trust.
2. Do not use it on hotel, airport, cafֳ©, guest, school, or other shared Wi-Fi.
3. Do not configure router port forwarding, UPnP exposure, or a public reverse proxy for port 3000.
4. On Windows, allow inbound access only on a trusted **Private** network profile and restrict it to the local subnet. Do not allow Node.js or port 3000 on Public networks. See [Windows 11 setup](./WINDOWS.md).
5. Run Node.js as a normal user, not as Administrator/root.
6. Do not store passwords, private keys, or other secrets in the project directory; the static server serves files under that directory by path. In particular, keep `lan-drop-key.pem` outside the project root even if `.gitignore` excludes it.
7. Verify the intended device and recipient before approving a transfer. Display names are labels, not verified identities.
8. Stop the server with `Ctrl+C` when finished, especially before switching to another network.
9. Keep Node.js and the operating system updated.

## Risk by environment

| Environment | Guidance |
|---|---|
| Private home LAN with trusted devices | Reasonable for temporary personal use; still has no app-level authentication |
| Shared apartment / office LAN | Avoid unless network access is restricted to trusted devices |
| Guest Wi-Fi / hotel / airport / cafֳ© | Do not run the server |
| Public internet or router port-forwarded host | Do not expose this version |

## iPhone and Android privacy controls

Mobile operating systems may show local-network access controls or prompts for apps that browse/connect to local devices. Those controls govern the phone's own local-network access; they do not authenticate clients to the Node.js host and do not protect a Windows/macOS host from other devices already able to reach port 3000. Do not treat a phone's OS privacy setting as server-side access control.

## Hardening work for a future version

The following are not currently implemented as a complete security layer:

- authenticated registration for local Node mode; hosted tokens authenticate a session but do not verify device identity;
- per-device authorization for local Node polling, signaling, and removal (hosted poll and signaling require a session token);
- explicit authenticated pairing between the two WebRTC peers;
- general request rate limiting and connection/resource limits for local Node mode (hosted registration and signaling are rate-limited by IP);
- binding the server to a selected interface rather than `0.0.0.0`;
- session membership controls for the local Node.js server (hosted public-IP discovery does not verify device identity).

Until these are implemented and tested, the safest policy is to keep the service on a trusted LAN and shut it down when not needed.


## Presence timeout and mobile backgrounding

Local Node mode expires a device after **two minutes without a successful poll** to allow for mobile background throttling. Cloudflare hosted mode expires discovery presence after **20 seconds** without a poll; a suspended mobile tab can disappear until it resumes. Both clients poll again when the page becomes visible or focused. Presence timeouts do not authenticate devices or make either service suitable for untrusted networks.



