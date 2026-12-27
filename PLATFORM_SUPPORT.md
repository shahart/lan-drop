# LAN Drop platform and browser support

LAN Drop targets **Windows, Android, macOS, iPhone/iPad, and Linux**. The transfer code does not branch on operating-system names. It checks for the browser APIs needed to write an incoming file incrementally.

## Receive modes

The receiver chooses one of three modes:

1. **Direct save:** a secure context exposes `showSaveFilePicker()` and `FileSystemFileHandle.prototype.createWritable()`. The receiver chooses a destination file and LAN Drop writes incoming chunks directly to it.
2. **OPFS temporary file:** a secure context exposes `navigator.storage.getDirectory()` and `FileSystemFileHandle.prototype.createWritable()`. LAN Drop writes to the browser's Origin Private File System. After the transfer, use **Save / Share** to export the file.
3. **Memory fallback:** if the required disk-backed write APIs are not available, LAN Drop can receive files up to **128 MiB** using a Blob. Larger files are rejected before the receiver accepts them.

Checking `getDirectory()` alone is insufficient: a browser can expose OPFS but not the `createWritable()` method this implementation needs. LAN Drop checks both before advertising disk-backed large-file receiving.

## Platform matrix

These are browser-family expectations, not claims that every device/OS release has been tested end-to-end. Actual behavior is feature-detected at runtime.

| Platform / browser | Expected receive mode | Important notes |
|---|---|---|
| Windows — Chrome / Edge | Direct save | Chromium desktop supports the File System Access save picker. |
| Windows — Firefox 111+ | OPFS | Uses `createWritable()` with OPFS. Requires sufficient site storage quota. |
| Android — Chrome 132+ | Direct save | Chrome added File System Access pickers on Android in version 132. |
| Android — Chrome 109–131 | OPFS | Writable OPFS streams are available before the direct save picker. |
| Android — Firefox 111+ | OPFS | Requires sufficient site storage quota. |
| macOS — Chrome / Edge | Direct save | Chromium desktop support. |
| macOS — Firefox 111+ | OPFS | Requires sufficient site storage quota. |
| macOS — Safari 26+ | OPFS | This app requires the writable-stream API, not just the earlier OPFS directory API. |
| iPhone / iPad — Safari 26+ | OPFS | iOS Chrome uses WebKit and does not provide `showSaveFilePicker()`; it follows the WebKit/OPFS path. |
| iPhone / iPad — earlier iOS releases | Memory fallback unless runtime APIs are present | OPFS directory support alone is not enough; this app also needs `createWritable()`. |
| Linux — Chrome / Edge | Direct save | Chromium desktop support. |
| Linux — Firefox 111+ | OPFS | Requires sufficient site storage quota. |

## HTTPS is required for remote LAN clients

The browser File System APIs used for disk-backed receiving are secure-context APIs. A remote device opening:

```text
http://<host-LAN-IP>:3000
```

is not in a secure context. That restriction applies to Windows, Android, macOS, iOS/iPadOS, and Linux; it is not specific to one operating system.

`http://localhost:3000` is treated as a secure context on the computer running the server. It does not make the server's LAN IP a secure origin on another device.

LAN Drop's Node.js host supports optional HTTPS. For certificate creation, trusted-root installation, and safe certificate/key storage outside the project directory, follow [Large files, speed, and ETA](./LARGE_FILES.md). For PowerShell and Windows firewall steps, see [Windows 11 setup](./WINDOWS.md).

## Large-file target and validation status

The target is **1.5 GB files**. The sender reads 48 KiB chunks; the receiver writes each chunk to its selected sink; cumulative acknowledgements limit data in flight to 512 KiB; and sender/receiver progress includes percentage, average throughput, and ETA.

The automated 1.5 GB test feeds synthetic chunks into the write-sink abstraction and verifies that it counts all bytes without collecting the entire payload in memory. It is **not** a physical-device end-to-end transfer. A real 1.5 GB transfer still depends on the receiving browser's disk/quota, available space, device memory, browser lifecycle, Wi-Fi/LAN quality, and storage speed. Test on each intended device/browser before considering the size production-proven.

The Playwright E2E test uses Pixel 7 emulation in desktop Chrome and a desktop Chrome receiver. It disables `crypto.randomUUID()` in both contexts to exercise the plain HTTP LAN ID fallback, then tests file approval, byte-verified transfers in both directions, and reconnect. Browser emulation does not validate the native file picker or lifecycle behavior on physical Android or iOS devices.

## Reference material

- [MDN: File System API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API)
- [MDN: Origin Private File System](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system)
- [MDN: `showSaveFilePicker()`](https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker)
- [MDN: `FileSystemFileHandle.createWritable()`](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemFileHandle/createWritable)
- [MDN: secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts)
- [Chrome 132: File System Access API on Android](https://developer.chrome.com/blog/new-in-chrome-132/)
- [Web Platform Features Explorer: OPFS support](https://web-platform-dx.github.io/web-features-explorer/features/origin-private-file-system/)


## Android backgrounding and file picker behavior

Android may pause or throttle a background Chrome tab while the system file picker is open. LAN Drop therefore uses a **two-minute server-side presence grace period** (instead of 30 seconds), immediately polls again when the page becomes visible/focused, and allows a temporarily `disconnected` WebRTC peer connection up to 60 seconds to recover. The Choose files control follows the DataChannel's `readyState`: an open channel is the authoritative indication that `send()` is permitted. Temporary `RTCPeerConnection.connectionState` lag (including `connecting` or recoverable `disconnected`) does not disable an otherwise-open channel. Terminal peer states (`failed` or `closed`) and any non-open DataChannel disable file selection. A persistent failure requires reconnecting. If a transfer was active, reconnect to the same peer with both tabs still open to resume from the last receiver acknowledgement.

This reduces false disconnects but cannot prevent Android from suspending a tab indefinitely or guarantee that a WebRTC connection survives every device/vendor power-management policy. Keep LAN Drop in the foreground during long transfers where possible.

## Hosted discovery

Cloudflare-hosted discovery uses the public IP observed by Cloudflare and expires presence after 20 seconds without a poll. A mobile browser suspended in the background can disappear until it resumes. Devices behind the same carrier NAT, corporate NAT, or VPN may appear together. This is separate from platform API availability and has not been validated on every physical device.

