# Running LAN Drop on Windows 11

LAN Drop runs natively on Windows 11. You do not need WSL, Docker, or a separate Windows build. One Windows computer can host the Node.js server, and Windows browsers can also act as senders or receivers.

## 1. Install Node.js

Install a currently supported Node.js LTS release. As of **December 2026**, Node.js 26 is Active LTS; check the [official release page](https://nodejs.org/en/about/previous-releases) when installing because release status changes over time. The package currently declares Node.js `>=18` as its compatibility floor, but Node.js 18 is end-of-life and should not be chosen for a new installation.

Microsoft's [Node.js on native Windows guide](https://learn.microsoft.com/en-us/windows/nodejs/setup-on-windows) describes installation options, including nvm-windows.

After installation, open PowerShell and verify:

```powershell
node --version
npm --version
```

## 2. Start the host

Extract the LAN Drop ZIP, open PowerShell in the extracted project directory, and run:

```powershell
npm start
```

Keep this terminal open. Stop LAN Drop with `Ctrl+C` when you finish.

On the Windows computer itself, browse to:

```text
http://localhost:3000
```

## 3. Connect phones and other computers

Find the Windows computer's LAN IPv4 address:

```powershell
ipconfig
```

Look under the active Wi-Fi or Ethernet adapter for `IPv4 Address` (for example, `192.168.1.25`). On the phone or other computer, open:

```text
http://192.168.1.25:3000
```

Replace the example with the actual address. The devices must be able to reach each other on the same local network; guest-network/client isolation can prevent this.

Plain HTTP from a remote device uses the app's bounded **128 MiB memory fallback**. For disk-backed large-file receiving on remote clients, use the optional trusted HTTPS setup in [Large files, speed, and ETA](./LARGE_FILES.md).

## 4. Windows Defender Firewall

When Windows asks whether Node.js may communicate on a network, only allow it on a network you trust. Windows 11 commonly classifies a newly connected network as **Public**. Microsoft recommends keeping Public on networks you do not trust; use Private only for a trusted home/small-office network. See [Windows network profile guidance](https://support.microsoft.com/en-us/windows/essential-network-settings-and-tasks-in-windows).

Prefer a narrow inbound rule rather than allowing Node.js on all network profiles. In an elevated PowerShell window, this rule allows TCP port 3000 only from the local subnet and only when the active firewall profile is Private:

```powershell
New-NetFirewallRule `
  -DisplayName "LAN Drop TCP 3000 (Private LAN)" `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort 3000 `
  -Profile Private `
  -RemoteAddress LocalSubnet
```

Remove the rule when you no longer need it:

```powershell
Remove-NetFirewallRule -DisplayName "LAN Drop TCP 3000 (Private LAN)"
```

Do not create an inbound rule for the Public profile, and do not expose port 3000 through your router. Microsoft explains that opening firewall ports increases exposure; keep any exception limited to the app's actual use. See [Microsoft: risks of allowing apps through Windows Firewall](https://support.microsoft.com/en-us/windows/security/firewall/risks-of-allowing-apps-through-windows-firewall).

## 5. Optional HTTPS mode

For large-file disk-backed receiving from phones/other LAN devices, create a trusted certificate as described in [Large files, speed, and ETA](./LARGE_FILES.md). Keep the certificate and private key outside the extracted project directory. If you used the documented `mkcert` location, start the server from PowerShell with:

```powershell
$env:TLS_CERT_FILE = Join-Path $env:LOCALAPPDATA "LAN Drop\certs\lan-drop-cert.pem"
$env:TLS_KEY_FILE = Join-Path $env:LOCALAPPDATA "LAN Drop\certs\lan-drop-key.pem"
npm start
```

Open `https://<windows-host-LAN-IP>:3000` on each client. The certificate must include that IP/hostname and every client must trust its issuing CA. Do not bypass certificate warnings or share private keys.

## Troubleshooting

- **Phone cannot open the page:** confirm the Windows host and phone are on a network that permits peer-to-peer LAN traffic; check the host IPv4 address with `ipconfig`; check the Private-profile firewall rule.
- **Windows browser can open `localhost`, phone cannot:** the server may be running correctly, but the Windows firewall or Wi-Fi client isolation may block inbound LAN traffic.
- **Large files are refused:** check whether the receiving browser is using a trusted HTTPS origin and supports a disk-backed receive API. See [Platform support](./PLATFORM_SUPPORT.md).
- **Check the port from another Windows machine:** `Test-NetConnection <host-IP> -Port 3000`.

## Windows security notes

Run Node.js as a standard user, not as Administrator. Use LAN Drop only on trusted networks and stop the process when finished. The current server has no application-level authentication; see [Security](./SECURITY.md).

## Cloudflare hosted mode

The Cloudflare-hosted app does not require a Windows computer to run 
pm start. Open the hosted HTTPS page on each device. Discovery is based on the public IP Cloudflare observes, not the local Wi-Fi network, so users behind shared NAT or VPN egress may also appear. See [Cloudflare hosted mode](./CLOUDFLARE.md).

