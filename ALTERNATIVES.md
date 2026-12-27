# Phone-to-desktop file transfer alternatives

If you do not want to use LAN Drop or a cable, these are practical ways to move files from a phone to a Windows/macOS desktop. The best option depends on the phone and whether you want a local transfer, a shared folder, or a cloud workflow.

## Quick comparison

| Option | iPhone → Windows | Android → Windows | Needs an app on desktop? | Data path |
|---|---:|---:|---:|---|
| **LocalSend** | Yes | Yes | Yes | Direct local-network transfer between LocalSend clients |
| **Google Quick Share** | No native iPhone support | Yes | Yes, on Windows | Nearby device transfer using Wi-Fi/Ethernet and Bluetooth |
| **Windows SMB shared folder** | Yes, through Files | Yes, with an SMB-capable file manager | No separate transfer app; Windows hosts the share | Phone connects to a folder shared by Windows |
| **Cloud drive** | Yes | Yes | Browser or provider app | Upload to cloud, then download/sync to desktop |
| **FTP / SFTP server** | Yes, with a client | Yes, with a client | Server on desktop; client on phone | Phone uploads to a persistent desktop folder |
| **LAN Drop** | Browser | Browser | Node.js host on one LAN computer | Direct WebRTC DataChannel after local signaling |

## 1. LocalSend — easiest cross-platform choice

[LocalSend](https://localsend.org/) is a free, open-source option for Windows, macOS, Linux, Android, and iOS. Install it on the phone and desktop, connect both devices to the same local network, open the apps, select the recipient, and send. It does not require an account or an external cloud service; its protocol uses local-network discovery and HTTPS for transfer.

This is the most straightforward recommendation when you need one solution for both iPhone and Android phones talking to Windows. The trade-off versus LAN Drop is that LocalSend requires installing a native app on both endpoints.

Sources: [LocalSend official site](https://localsend.org/), [LocalSend protocol repository](https://github.com/localsend/protocol).

## 2. Android to Windows — Google Quick Share

[Quick Share for Windows](https://www.android.com/quick-share/with-windows-pc/) is a good Android-to-Windows option. Quick Share is available on supported Android devices; install the Windows app on the PC. Google lists Android 6+ and 64-bit Windows 10+ as requirements, with Windows 11+ required for ARM-based PCs. Wi-Fi or Ethernet and Bluetooth must be enabled, and the devices need to be nearby and on the same network conditions described by Google.

For Samsung PCs, Google's guidance says to use Samsung's Quick Share app from the Microsoft Store instead of Google's Windows app.

This is convenient if the phone is Android and the desktop is Windows. It is not the cross-platform iPhone solution.

Sources: [Google Android Help: Quick Share between Android and Windows](https://support.google.com/android/answer/13801258), [Google Quick Share for Windows](https://www.android.com/quick-share/with-windows-pc/).

## 3. iPhone to Windows — share a Windows folder over SMB

You can use the iPhone's built-in Files app to connect to a Windows shared folder over the local network:

1. On Windows, create a dedicated folder for incoming files.
2. In File Explorer, right-click it and choose **Show more options → Give access to → Specific people**. Share it with a dedicated Windows account rather than `Everyone` where possible.
3. Ensure the Windows network is marked **Private only if it is a trusted network**, and enable the required file-sharing firewall rules for that Private profile. Do not enable file sharing on Public networks.
4. On the iPhone, open **Files → Browse → More (…) → Connect to Server**.
5. Enter `smb://<windows-host-IP>` (or the Windows host name), tap Connect, and choose **Registered User**. Enter the Windows account credentials when prompted.
6. Open the shared folder and copy files into it.

Apple documents the Files app's **Connect to Server** flow, and Microsoft documents sharing folders over a Windows LAN. Keep the share limited to the intended folder and users. Avoid anonymous guest access or broad `Everyone` permissions.

Sources: [Apple: connect iPhone to a computer or file server](https://support.apple.com/en-ie/guide/iphone/iphe9aff429a/27/ios/27), [Microsoft: file sharing over a network in Windows](https://support.microsoft.com/en-us/windows/experience/connectivity-networking/file-sharing-over-a-network), [Microsoft: Windows network profiles](https://support.microsoft.com/en-us/windows/essential-network-settings-and-tasks-in-windows).

## 4. Cloud drive — easiest when devices are not on the same LAN

OneDrive, iCloud Drive, Google Drive, and similar services work when the phone and desktop are on different networks. Upload from the phone and download or sync on the desktop. This is convenient, but it uses an internet connection, uploads data to a provider, and may be constrained by account storage or upload speed.

## 5. Simple.Savr (ssavr.com) — browser-based shared space and clipboard

[Simple.Savr](https://www.ssavr.com/) is another browser-only way to move text and files between devices. Its model is closer to a **shared, temporary online drop/clipboard** than to a direct peer-to-peer transfer:

- Open the site on multiple devices. According to its FAQ, devices on the same network/IP see the same shared space; text is saved as you type and synchronized to the other devices.
- Upload files to the shared space, then download them from another device. The service stores uploaded files on its infrastructure rather than sending them directly from one browser to the other.
- Its published FAQ currently describes up to 100 files, a per-file limit of 20,480 MB (20 GB), and 50 GB total storage; it says uploaded files are automatically deleted after 7 days. The FAQ notes that limits may differ between users.
- Devices on different networks can be linked using a QR code or an 8-character, single-use code that expires after 5 minutes. The FAQ also describes manual IP linking.
- The service offers optional password protection for the shared space.
- Its separate **Secret Notes** feature has a different security model: the vendor says notes are encrypted in the browser before upload, with the decryption key in the URL fragment rather than sent to its server. Notes can burn after being read or expire; the vendor says unopened notes are deleted within 30 days. File attachments to Secret Notes are also described as client-encrypted.

### Simple.Savr vs. LAN Drop

| Dimension | Simple.Savr | LAN Drop |
|---|---|---|
| Main model | Shared online space / clipboard | Direct browser-to-browser transfer |
| Discovery / rendezvous | Network/IP-based shared space; linked networks | One local Node.js signaling host |
| File path | Browser uploads to Simple.Savr storage; peers download from service | WebRTC DataChannel sends bytes directly between peers |
| Server stores ordinary shared files | Yes, temporarily | No; Node host does not receive file payloads |
| Retention | Vendor FAQ says 7 days for uploaded files | No server-side file retention |
| Cross-network use | Device/network linking | Not supported by the current LAN-only design |
| Receiver approval | Shared-space access model, not per-transfer approval | Receiver approves each incoming transfer |
| Text clipboard sync | Built in | Not implemented |

**What LAN Drop can learn from it:** a synchronized text/clipboard panel, an optional temporary shared drop, and resumable transfers are useful product ideas. They are not currently implemented in LAN Drop. A temporary shared drop would require a deliberate change in architecture because it implies storing file data somewhere; it should not be confused with the current direct-transfer design.

**Source and verification note:** the descriptions and limits above summarize Simple.Savr's own [FAQ](https://www.ssavr.com/faq), [features page](https://www.ssavr.com/features), [changelog](https://www.ssavr.com/changelog), [Secret Notes page](https://www.ssavr.com/secret-notes), and [privacy policy](https://www.ssavr.com/privacy-policy), consulted on  December 2026. These are vendor-published claims; we have not independently audited Simple.Savr's implementation, encryption, storage, or deletion behavior. Limits and product behavior can change.

## FTP / SFTP server on the desktop — useful for repeat transfers

Running a file server on the desktop and connecting from a phone gives you a reusable destination folder and works well for moving many files over time. The desktop must run and configure the server, the phone needs a compatible client, and you must manage accounts, folder permissions, firewall rules, and ports. Plain FTP sends credentials and file data without encryption; use SFTP (over SSH) or FTPS (FTP over TLS) instead, with a dedicated account restricted to the transfer folder. SFTP and FTPS are different protocols, so the phone client and desktop server must support the same one. See [Microsoft's IIS FTP security guidance](https://learn.microsoft.com/en-us/iis/configuration/system.applicationhost/sites/site/ftpserver/security/authentication/) for the clear-text credential limitation and TLS options.

Compared with an FTP-style server, LAN Drop needs no client installation and asks the receiving browser to approve each transfer. It keeps bytes in the browser-to-browser WebRTC channel and leaves the local server out of the file-data path. FTP/SFTP is a better fit when you want a persistent shared folder or routine access to files on the desktop.

## Where LAN Drop fits

LAN Drop is useful when you want to avoid installing a native client on the phone and desktop: open a browser on both devices, connect through a local Node.js host or Cloudflare's automatic discovery, and let the receiver approve. The actual file bytes travel directly over WebRTC. The local Node.js service is intended only for a trusted LAN; see [Security](./SECURITY.md).

Cloudflare-hosted LAN Drop uses automatic discovery grouped by the public IP observed by Cloudflare. Devices behind the same CGNAT, corporate NAT, or VPN may appear together, and this does not prove shared Wi-Fi membership. Each device confirms a connection and the receiver approves each file. File bytes still travel directly over WebRTC. See [Cloudflare hosted mode](./CLOUDFLARE.md).

