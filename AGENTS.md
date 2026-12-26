# LAN Drop project notes

- Keep the app dependency-free where practical; Node.js 18+ is the declared compatibility floor. Recommend a currently supported Node.js LTS release in user-facing setup guides.
- `server.js` serves static assets and a small in-memory LAN presence/signaling API. It must never accept or store file payloads.
- `app.js` uses the signaling API to exchange WebRTC offer/answer/ICE automatically. File transfer stays in the browser DataChannel.
- Keep receiver approval, 48 KB DataChannel chunks, sender backpressure, and cumulative receiver acknowledgements (512 KB in flight).
- Treat an open DataChannel as authoritative for send readiness; tolerate temporary peer connection state lag, but reject terminal peer states (`failed` / `closed`). Install the receiver-decision listener before sending file metadata.
- Receiving must use a disk-backed stream when the browser exposes one (File System Access API or OPFS). Do not reintroduce whole-file accumulation for large files; the memory fallback is capped at 128 MiB.
- Keep throughput and ETA based on bytes actually acknowledged/written, not merely bytes queued by `RTCDataChannel.send()`.
- Disk-backed browser APIs require a secure context. Support Windows, Android, macOS, iOS, and Linux through feature detection, not OS sniffing. Check `showSaveFilePicker()` plus `FileSystemFileHandle.prototype.createWritable()` for direct save, and `navigator.storage.getDirectory()` plus `createWritable()` for OPFS. Plain HTTP LAN URLs fall back to a 128 MiB memory limit; optional trusted HTTPS is available through TLS_KEY_FILE and TLS_CERT_FILE.
- The local Node.js server is unauthenticated and binds `0.0.0.0`. Do not describe it as safe for public/shared networks. Keep `SECURITY.md` aligned with the actual API and its authorization limitations.
- Keep `README.md`, `ARCHITECTURE.md`, `SECURITY.md`, `LARGE_FILES.md`, `PLATFORM_SUPPORT.md`, `WINDOWS.md`, and `ALTERNATIVES.md` aligned with runtime behavior. Distinguish API availability from real-device end-to-end validation.
- Do not add STUN/TURN by default; this project targets direct LAN connectivity.
- The app is a convenience tool, not an identity or network-security boundary. Do not describe device discovery as proof of identity or physical LAN membership.
- Update the service-worker cache version and static contract tests when changing the app shell.
