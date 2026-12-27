# LAN Drop architecture

## Runtime topology

```mermaid
flowchart LR
    subgraph LAN[One reachable local network]
        A[Browser A]
        B[Browser B]
        S[Node.js host\nHTTP(S) app + signaling API]
        A <-->|WebRTC DataChannel\nDTLS-encrypted file bytes| B
        A <-->|HTTP(S) polling +\nSDP / ICE signaling| S
        B <-->|HTTP(S) polling +\nSDP / ICE signaling| S
    end
    GH[GitHub Pages\nstatic preview only] -.-> U[Browser viewing preview]
    CF[Cloudflare Worker +\nIP-scoped Durable Object]
    A <-->|HTTPS poll + signaling| CF
    B <-->|HTTPS poll + signaling| CF
```

The Node.js host is a rendezvous point. It serves the app, maintains a temporary in-memory peer list, and relays WebRTC offer/answer/ICE messages. It does not receive or store the file payloads. Once the DataChannel is established, the file bytes flow directly between the browsers.

In hosted mode, Cloudflare serves the app and provides the rendezvous service. The Worker selects a Durable Object from the connecting device's observed public IP. That registry holds temporary device sessions and bounded signaling queues; it is not a global directory. This grouping can include devices behind the same carrier NAT, corporate NAT, or VPN and does not prove Wi-Fi membership.

## Hosted connection and transfer sequence

```mermaid
sequenceDiagram
    participant A as Sender browser
    participant S as Local Node.js server or Cloudflare Worker
    participant B as Receiver browser

    A->>S: Register + receive session token
    B->>S: Register + receive session token
    A->>S: Poll every 2–3 seconds
    B->>S: Poll every 2–3 seconds
    S-->>A: B appears in peer list
    A->>S: Connection request
    S-->>B: Connection request
    B->>S: Accept connection
    Note over A,B: Smaller temporary ID owns offer creation
    A->>S: WebRTC offer + ICE candidates
    S-->>B: Queued offer + candidates on poll
    B->>S: WebRTC answer + ICE candidates
    S-->>A: Queued answer + candidates on poll
    A->>B: Direct WebRTC DataChannel established
    B-->>A: Channel ready
    A->>S: File metadata offer (no file bytes)
    S-->>B: Queued file offer on poll
    B->>S: Accept or reject metadata
    S-->>A: Queued receiver decision on poll
    alt Accepted
        A->>B: File bytes in bounded chunks
        B-->>A: Cumulative write acknowledgements
    end
```

Local Node mode keeps its independent in-memory API. It registers and polls on the local server and begins offer/answer negotiation when a user selects **Connect**. It does not use Cloudflare session tokens or connection-request signaling.

## Component responsibilities

| Component | Responsibility | Does not do |
|---|---|---|
| `server.js` | Local mode: serves static assets over HTTP/HTTPS; holds temporary peer presence; relays signaling messages | Receive, store, or forward file payloads |
| `cloudflare/worker.js` | Hosted mode: serves assets; groups temporary presence and signaling by observed public IP; authenticates device API requests with random session tokens | Maintain a global directory, verify human identity, or receive file payloads |
| `app.js` | Device registration/polling, WebRTC negotiation, receiver approval, sending and receiving | Upload files to the Node.js host |
| WebRTC DataChannel | Carries file bytes directly between browsers using DTLS transport encryption | Require the Node.js host after the peer connection is established |
| `transfer-storage.js` | Selects direct-save, OPFS, or bounded in-memory receive sink | Persist received file data on the Node.js server |
| `transfer-metrics.js` | Formats transfer progress, throughput, and estimated remaining time | Predict the network's future performance with certainty |
| `docs/index.html` | Shows an illustrative GitHub Pages preview | Run device discovery or transfers |

## Network design

- Local mode uses no external signaling service. Hosted mode uses the Cloudflare Worker as a rendezvous/signaling service. Neither mode configures STUN or TURN. Both target direct peer connectivity.
- The Node.js server binds to `0.0.0.0` so other devices can reach it. This is a network exposure decision, not an authentication mechanism. See [Security](./SECURITY.md).
- A peer appearing in the device list means it contacted this server recently. It does **not** prove the device's identity or that it is physically on the same Wi-Fi. Wired devices or devices with routed access may also reach the host.
- Local mode sees transient device IDs/names, build IDs, presence, signaling, and client-reported transfer events. Hosted mode sees temporary IDs/names/build IDs, presence, and signaling in an IP-scoped Durable Object; it does not accept the local-only transfer-event API. Both relay connection and file metadata only, never file contents.
- Hosted session tokens authenticate API sessions, not a human or physical device. Public-IP grouping can include users behind CGNAT, corporate NAT, or VPN.
- DTLS protects the WebRTC DataChannel transport. It does not authenticate the human or device at the other end.
- Network isolation, client isolation, firewall rules, browser behavior, or routing can prevent a direct peer connection.

## Why a local Node.js host is needed

A static page on GitHub Pages can serve HTML, CSS, and JavaScript, but it cannot provide this app's local peer registry and signaling API. Browser JavaScript also does not expose the same general-purpose UDP multicast sockets or arbitrary inbound server sockets that native apps can use. LAN Drop therefore uses one participant's computer as a small local rendezvous host.

This is the compromise:

- all sending/receiving devices use a browser; no separate client app is required;
- no cloud signaling service is required;
- one device on the LAN must run Node.js;
- the host is not a file relay or persistent file store;
- the service is intended for trusted local networks, not as a hardened public service.

## Comparison: Simple.Savr's server-mediated model

[Simple.Savr](https://www.ssavr.com/) demonstrates a different browser-based sharing architecture. Its ordinary shared space synchronizes text and makes uploaded files available to linked devices through the service. The service's [FAQ](https://www.ssavr.com/faq) says uploaded files are retained for up to seven days and describes device linking across networks with a short-lived QR/code. Its [changelog](https://www.ssavr.com/changelog) describes resumable uploads/downloads and a 20 GB per-file limit (published limits may vary by user).

That model trades direct transfer for asynchronous availability: the sender can upload a file, leave, and let another device download it later. The cost is that ordinary shared files are stored by the service, consume hosted storage, and depend on the service being reachable. Simple.Savr's separate Secret Notes feature is described by the vendor as client-encrypted with the decryption key carried in the share URL fragment; that is distinct from its ordinary shared-space file storage. These are vendor descriptions, not an independent security audit.

LAN Drop deliberately makes the opposite trade-off: the local Node.js process is only a rendezvous/signaling host, while the file bytes travel directly over the WebRTC DataChannel. This avoids server-side file storage and cloud dependency, but requires both peers to be online together and connected successfully. It also means LAN Drop cannot offer asynchronous downloads or cross-network sharing without adding a relay/storage architecture.

Potential product lessons (not implemented):

- A live shared clipboard for short text, URLs, and snippets.
- An optional temporary shared drop with explicit retention and storage semantics.
- Resume/retry for interrupted transfers, while retaining direct peer-to-peer transfer where possible.

If a future shared-drop feature stores files on a server, document the storage location, access control, encryption model, quotas, retention/deletion, and threat model separately from the current P2P transfer path.

## Browser caching

LAN Drop sends `Cache-Control: no-store` for static assets and does not register a service worker. This avoids stale app modules after updates. Discovery and transfers still require the Node.js host to be reachable.
