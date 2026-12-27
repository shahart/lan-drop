# Large files, speed, ETA, and HTTPS

LAN Drop 0.9.0 is designed to receive large files without collecting the entire file in a JavaScript array. **1.5 GB is a design/test target, not yet a guarantee of real-device end-to-end support.**

## Transfer implementation

- The sender reads the source file in **48 KiB chunks**.
- The receiver writes chunks incrementally to the selected destination rather than accumulating the complete file in an `incomingParts` array.
- The sender uses cumulative receiver acknowledgements with a **512 KiB in-flight window**. It waits for acknowledgement before queuing more data, keeping memory bounded.
- The sender's progress is based on bytes acknowledged by the receiver. The receiver's progress is based on bytes written to its destination.
- Both sides show percentage, transferred bytes, average throughput, and estimated time remaining (ETA). ETA is an estimate based on observed throughput, not a promise; Wi-Fi, browser scheduling, and disk speed can change during a transfer.

## Resuming an interrupted transfer

If the DataChannel drops during a transfer, keep both LAN Drop tabs open and reconnect to the same device. The sender keeps the selected file in the page session; the receiver rolls back any unacknowledged bytes and resumes from the last cumulative acknowledgement. OPFS commits each acknowledged checkpoint to browser storage. Direct-save and memory receives can resume while their current tab and sink remain alive. Reloading or closing either tab discards the resume session; a new transfer must then be started.

## Receive modes

The receiver selects a mode through browser API feature detection, not operating-system detection:

1. **Direct save picker:** when a secure context exposes `showSaveFilePicker()` and writable file handles, the receiver chooses a destination and chunks are streamed directly to it. Current browser expectations include Chromium desktop browsers and Chrome on Android 132+.
2. **OPFS temporary file:** when a secure context exposes `navigator.storage.getDirectory()` and `FileSystemFileHandle.prototype.createWritable()`, chunks are streamed into browser-managed Origin Private File System storage. After receipt, use the app's Save / Share action to export the file.
3. **Memory fallback:** if neither disk-backed write path is available, the app accepts files up to **128 MiB** using a Blob-based in-memory path. Larger files are rejected before acceptance rather than intentionally risking an out-of-memory tab crash.

See [Platform support](./PLATFORM_SUPPORT.md) for the browser matrix and caveats.

## Why HTTPS matters

Browser file-system APIs used for disk-backed receiving require a secure context. `http://localhost:3000` is generally treated as secure **on the computer running the server**. A phone or another computer opening `http://<host-LAN-IP>:3000` does not receive that localhost exception; it uses the 128 MiB memory fallback.

To enable disk-backed receiving on remote Windows, Android, macOS, iPhone/iPad, or Linux clients, serve LAN Drop over HTTPS with a certificate trusted by every participating device.

### Create a local development certificate with mkcert

1. Install [mkcert](https://github.com/FiloSottile/mkcert) on the computer that runs Node.js.
2. Install its local CA on the host:

   ```bash
   mkcert -install
   ```
3. **Store the certificate and private key outside the LAN Drop project directory.** `server.js` serves files from the project directory, so a key placed beside `server.js` could be downloaded by a client that can reach the app. Create a separate certificate directory in your user profile.

   **macOS / Linux:**

   ```bash
   mkdir -p "$HOME/.config/lan-drop/certs"
   mkcert -cert-file "$HOME/.config/lan-drop/certs/lan-drop-cert.pem" -key-file "$HOME/.config/lan-drop/certs/lan-drop-key.pem" localhost 127.0.0.1 ::1 192.168.1.25
   ```

   **Windows PowerShell:**

   ```powershell
   $certDir = Join-Path $env:LOCALAPPDATA "LAN Drop\certs"
   New-Item -ItemType Directory -Force $certDir | Out-Null
   mkcert -cert-file (Join-Path $certDir "lan-drop-cert.pem") -key-file (Join-Path $certDir "lan-drop-key.pem") localhost 127.0.0.1 ::1 192.168.1.25
   ```

   Replace `192.168.1.25` with the host's actual LAN IP. Keep the private key in that external directory, restrict access to your user account, and never commit or distribute it.
4. Find the CA directory with `mkcert -CAROOT`. Install/trust the public `rootCA.pem` on each client device using its certificate settings. Do **not** copy or distribute `rootCA-key.pem`.
5. Start the server with TLS enabled.

   **macOS / Linux:**

   ```bash
   TLS_CERT_FILE="$HOME/.config/lan-drop/certs/lan-drop-cert.pem" TLS_KEY_FILE="$HOME/.config/lan-drop/certs/lan-drop-key.pem" npm start
   ```

   **Windows PowerShell:**

   ```powershell
   $env:TLS_CERT_FILE = Join-Path $env:LOCALAPPDATA "LAN Drop\certs\lan-drop-cert.pem"
   $env:TLS_KEY_FILE = Join-Path $env:LOCALAPPDATA "LAN Drop\certs\lan-drop-key.pem"
   npm start
   ```

6. Open `https://<host-LAN-IP>:3000` on every device. The certificate must match the exact IP/hostname in the URL and its issuing CA must be trusted by each client. Do not click through certificate warnings.

Keep the host's LAN address stable (for example, with a DHCP reservation) so it continues to match the certificate. The `.gitignore` entries are only a Git safeguard; they do **not** prevent the static server from serving a file. Keep certificate/key files outside the LAN Drop project directory. Use a CA already trusted by all devices if you have one; mkcert is a local-development option.

## What about the 1.5 GB target?

The automated test streams a synthetic 1.5 GB byte count through the receive-sink abstraction and verifies that the sink does not retain the entire payload in memory. It is **not** a physical-device end-to-end 1.5 GB transfer.

A real transfer also depends on:

- receiving browser support for the disk-backed API;
- secure-context HTTPS and certificate trust on remote clients;
- free disk space and, for OPFS, available browser storage quota;
- mobile OS/browser lifecycle behavior (the tab may be suspended or discarded);
- Wi-Fi/LAN quality, interference, and network isolation;
- source and destination storage performance.

Run real tests on each target combination before treating 1.5 GB as production-proven. A successful synthetic test is a unit-level validation of streaming behavior, not a throughput or device compatibility benchmark.

## References

- [MDN: File System API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API)
- [MDN: Origin Private File System](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system)
- [MDN: `showSaveFilePicker()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker)
- [MDN: `FileSystemFileHandle.createWritable()`](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable)
- [MDN: secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)
- [Chrome 132: File System Access API on Android](https://developer.chrome.com/blog/new-in-chrome-132/)
- [Web Platform Features Explorer: OPFS support](https://web-platform-dx.github.io/web-features-explorer/features/origin-private-file-system/)

## Hosted discovery note

Cloudflare hosted mode expires device presence after 20 seconds without polling. Mobile browsers may suspend background tabs beyond that window; returning to the page registers or refreshes presence again. Discovery groups devices by Cloudflare's observed public IP, which does not prove shared Wi-Fi membership. See [Cloudflare hosted mode](./CLOUDFLARE.md).
