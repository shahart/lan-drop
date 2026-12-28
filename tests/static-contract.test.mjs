import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const js = await readFile(new URL("../app.js", import.meta.url), "utf8");
const server = await readFile(new URL("../server.js", import.meta.url), "utf8");
const preview = await readFile(new URL("../docs/index.html", import.meta.url), "utf8");
const workflow = await readFile(new URL("../.github/workflows/pages.yml", import.meta.url), "utf8");
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const connectionState = await readFile(new URL("../connection-state.js", import.meta.url), "utf8");

test("UI offers automatic nearby-device discovery, not manual SDP fields", () => {
  assert.match(html, /id="peerList"/);
  assert.match(html, /id="deviceName"/);
  assert.doesNotMatch(html, /Create offer|Create answer|Apply answer|Connection text|id="signal"/);
  assert.match(js, /\/api\/poll/);
  assert.match(js, /\/api\/signal/);
  assert.doesNotMatch(js, /\/api\/remove/);
  assert.match(js, /Last seen/);
  assert.match(js, /formatLastSeen/);
  assert.match(js, /deviceNameInput\.addEventListener\("change"/);
  assert.match(js, /syncHostedDeviceName/);
  assert.match(html, new RegExp(`>v${packageJson.version.replaceAll(".", "\\.")}<`));
});

test("Cloudflare hosted mode discovers devices by observed IP and has no invite UI", async () => {
  const worker = await readFile(new URL("../cloudflare/worker.js", import.meta.url), "utf8");
  const wrangler = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const hostedDocs = await readFile(new URL("../CLOUDFLARE.md", import.meta.url), "utf8");
  const build = await readFile(new URL("../scripts/build-cloudflare.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(html, /Create invite|Join with code|id="roomQr"|id="roomCodeInput"|Invite code/);
  assert.match(html, /id="appSubtitle"/);
  assert.match(js, /Direct file transfer; signaling via Cloudflare/);
  assert.match(html, /id="connectionRequest"/);
  assert.match(html, /id="connectAccept"/);
  assert.match(html, /id="peerHeading"/);
  assert.match(html, /id="discoveryHint"/);
  assert.match(js, /hostedMode \? 3000 : 1200/);
  assert.match(worker, /class InviteRoom/);
  assert.match(worker, /class InviteRateLimiter/);
  assert.match(worker, /retry-after/);
  assert.match(worker, /DEVICE_TTL=20_000/);
  assert.match(worker, /idFromName\(ip\)/);
  assert.match(worker, /x-device-session/);
  assert.match(wrangler, /"name": "LIMITS"/);
  assert.match(wrangler, /"class_name": "InviteRoom"/);
  assert.match(wrangler, /"class_name": "InviteRateLimiter"/);
  assert.match(wrangler, /"storage": "sqlite"/);
  assert.match(worker, /64_000/);
  assert.match(worker, /env\.ASSETS\.fetch/);
  assert.doesNotMatch(build, /vendor\/qrcode-generator\.mjs/);
  assert.match(build, /"i18n\.js"/);
  assert.match(hostedDocs, /public IP/);
  assert.match(hostedDocs, /File contents remain on the WebRTC DataChannel/);
  assert.match(hostedDocs, /do not configure no STUN or TURN service|no STUN or TURN service/i);
});

test("browser automatically performs WebRTC offer and answer exchange", () => {
  assert.match(js, /createOffer\s*\(/);
  assert.match(js, /createAnswer\s*\(/);
  assert.match(js, /setLocalDescription\s*\(/);
  assert.match(js, /setRemoteDescription\s*\(/);
  assert.match(js, /onicecandidate/);
  assert.match(js, /addIceCandidate/);
  // assert.match(js, /new RTCPeerConnection\(\{ iceServers:\[\] \}\)/);
});

test("local server provides in-memory presence and signaling, not file transfer", () => {
  assert.match(server, /\/api\/register/);
  assert.match(server, /\/api\/poll/);
  assert.match(server, /\/api\/signal/);
  assert.match(server, /\/api\/event/);
  assert.match(server, /inbox/);
  assert.doesNotMatch(server, /multer|formidable|writeFile|createWriteStream/);
});

test("file picker stays disabled until the WebRTC data channel is open", () => {
  assert.match(html, /<label id="chooseFiles"[^>]*aria-disabled="true"/);
  assert.match(html, /id="sendReadiness"/);
  assert.match(html, /id="files"[^>]*type="file"/);
  assert.doesNotMatch(html, /\.filelabel input\s*\{\s*display\s*:\s*none/);
  assert.match(js, /isPeerTransferReady\(pc, channel\)/);
  assert.match(js, /createTransferDecisionWaiter/);
  assert.match(js, /type:"file-offer"/);
  assert.match(js, /type:"file-decision"/);
  assert.match(js, /logFileEvent\("file-offered"/);
  assert.match(js, /logFileEvent\("file-received"/);
  assert.match(js, /logFileEvent\("file-accepted"/);
  assert.match(js, /sendChannel\.send\(chunk\)/);
  assert.match(js, /waitForBuffer\(sendChannel\)/);
  assert.match(js, /peerState.*channelState|channelState.*peerState/);
  assert.match(js, /File selected, but the data channel is no longer open/);
  assert.match(js, /const canChoose = open && !busySending && !pendingIncoming/);
  assert.match(js, /\$\("files"\)\.disabled\s*=\s*!canChoose/);
  assert.match(connectionState, /dataChannel\.readyState !== "open"/);
  assert.match(connectionState, /state !== "failed" && state !== "closed"/);
  assert.doesNotMatch(connectionState, /connectionState === "connected"/);
  assert.match(js, /document\.addEventListener\("visibilitychange", \(\) =>/);
  assert.match(js, /navigator\.wakeLock\.request\("screen"\)/);
  assert.match(js, /This tab is in the background/);
  assert.match(js, /released-background/);
  assert.doesNotMatch(js, /is unavailable or not granted/);
  assert.match(js, /startHeartbeat\(ch\)/);
  assert.match(js, /t:"ping"/);
  assert.match(js, /t:"pong"/);
  assert.match(html, /id="transferStatus"[^>]*aria-live="polite"/);
  assert.match(js, /requestPermission\(\)/);
  assert.match(js, /Transfer starting:/);
  assert.match(js, /progress has stalled/);
  assert.match(js, /Transfer complete:/);
  assert.match(js, /window\.addEventListener\("focus", resumePresence\)/);
  assert.match(js, /window\.addEventListener\("pageshow", resumePresence\)/);
  assert.match(js, /pollController\?\.abort\(\)/);
  assert.match(js, /ch\.onclose\s*=\s*\(\)\s*=>/);
  assert.match(js, /releasePeerConnection\(connection, "Connection interrupted\. Reconnect to continue\."\)/);
  assert.match(js, /Connection interrupted\. Waiting for the network to recover/);
  assert.match(html, /<label id="chooseFiles"[^>]*>[\s\S]*?<input id="files"[^>]*disabled/);
  assert.match(js, /\$\("files"\)\.disabled\s*=\s*!canChoose/);
  assert.doesNotMatch(js, /\$\("files"\)\.click\(\)/);
});

test("incoming files require explicit approval or rejection", () => {
  assert.match(html, /<dialog id="incoming"/);
  assert.match(html, /id="accept"/);
  assert.match(html, /id="reject"/);
  assert.match(js, /showModal\(\)/);
  assert.match(js, /addEventListener\("cancel"/);
  assert.match(js, /accepted:true/);
  assert.match(js, /accepted:false/);
});

test("file transfer uses bounded chunks and data-channel backpressure", () => {
  assert.match(js, /const CHUNK\s*=\s*48\s*\*\s*1024/);
  assert.match(js, /createId\(\)/);
  assert.doesNotMatch(js, /crypto\.randomUUID\(\)/);
  assert.match(js, /bufferedAmountLowThreshold/);
  assert.match(js, /bufferedamountlow/);
});

test("static assets disable browser caching and do not register a service worker", async () => {
  const worker = await readFile(new URL("../cloudflare/worker.js", import.meta.url), "utf8");
  const wrangler = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.doesNotMatch(js, /serviceWorker\.register/);
  assert.match(js, /registration\.unregister\(\)/);
  assert.match(js, /caches\.delete\(key\)/);
  assert.doesNotMatch(html, /service-worker/);
  assert.match(worker, /cache-control.*no-store/);
  assert.match(wrangler, /"run_worker_first": true/);
  assert.match(html, /rel="manifest"\s+href="\.\/manifest\.json"/);
  assert.match(html, /window\.__LANDROP_HOSTED__\s*&&\s*\/\^G-\[A-Z0-9\]\+\$\//);
  assert.match(worker, /env\.GA_MEASUREMENT_ID/);
  assert.match(wrangler, /"GA_MEASUREMENT_ID": "G-7Z00GKTTQT"/);
  assert.match(html, new RegExp(`src="\\.\\/app\\.js\\?v=${packageJson.version.replaceAll(".", "\\.")}"`));
  assert.match(js, /transfer-storage\.js\?v=/);
});

test("manifest and icon assets remain present", async () => {
  const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  assert.equal(manifest.display, "standalone");
  for (const size of [192, 512]) {
    const icon = await readFile(new URL(`../icons/icon-${size}.png`, import.meta.url));
    assert.equal(icon.readUInt32BE(16), size);
    assert.equal(icon.readUInt32BE(20), size);
  }
});

test("device names default to detected browser and platform", () => {
  assert.match(js, /function detectBrowserDeviceName\(\)/);
  assert.match(js, /Samsung Internet/);
  assert.match(js, /Firefox/);
  assert.match(js, /Safari/);
  assert.match(js, /Chrome/);
  assert.match(js, /detectBrowserDeviceName\(\)/);
});

test("GitHub Pages is a static preview, not the operational app", () => {
  assert.match(preview, /Static preview only/);
  assert.match(preview, /controls are illustrative/);
  assert.doesNotMatch(preview, /app\.js|\/api\//i);
  assert.match(preview, /i18n\.js/);  assert.match(preview, /<button disabled>/);
  assert.match(workflow, /github\.event\.repository\.default_branch/);
  assert.match(workflow, /actions\/checkout@v6/);
  assert.match(workflow, /actions\/upload-pages-artifact@v4/);
  assert.match(workflow, /actions\/deploy-pages@v4/);
  assert.match(workflow, /path: docs/);
});

test("documentation is split into focused runtime, security, platform, and user guides", async () => {
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  assert.match(readme, /GitHub Pages is a visual preview only/);
  for (const doc of ["ARCHITECTURE.md", "SECURITY.md", "LARGE_FILES.md", "PLATFORM_SUPPORT.md", "WINDOWS.md", "ALTERNATIVES.md"]) {
    assert.ok(readme.includes(doc), `README should link to ${doc}`);
  }
  const architecture = await readFile(new URL("../ARCHITECTURE.md", import.meta.url), "utf8");
  assert.match(architecture, /```mermaid/);
  assert.match(architecture, /DataChannel/);
  assert.match(architecture, /does \*\*not\*\* prove the device's identity/);
  const security = await readFile(new URL("../SECURITY.md", import.meta.url), "utf8");
  assert.match(security, /0\.0\.0\.0/);
  assert.match(security, /no application-level authentication/i);
  assert.match(security, /Do not configure router port forwarding/);
  assert.match(security, /HTTPS does not add application authentication/);
  assert.match(security, /serves files under the project directory/);
  const largeFiles = await readFile(new URL("../LARGE_FILES.md", import.meta.url), "utf8");
  assert.match(largeFiles, /512 KiB/);
  assert.match(largeFiles, /throughput/);
  assert.match(largeFiles, /1\.5 GB/);
  assert.match(largeFiles, /TLS_CERT_FILE/);
  assert.match(largeFiles, /outside the LAN Drop project directory/);
  const platformSupport = await readFile(new URL("../PLATFORM_SUPPORT.md", import.meta.url), "utf8");
  assert.match(platformSupport, /Android/);
  assert.match(platformSupport, /Windows/);
  assert.match(platformSupport, /iPhone/);
  assert.match(platformSupport, /createWritable/);
  const windows = await readFile(new URL("../WINDOWS.md", import.meta.url), "utf8");
  assert.match(windows, /PowerShell/);
  assert.match(windows, /New-NetFirewallRule/);
  assert.match(windows, /Private/);
  const alternatives = await readFile(new URL("../ALTERNATIVES.md", import.meta.url), "utf8");
  assert.match(alternatives, /LocalSend/);
  assert.match(alternatives, /Quick Share/);
  assert.match(alternatives, /SMB/);
  assert.match(alternatives, /Files/);
  assert.match(server, /TLS_KEY_FILE/);
  assert.match(server, /TLS_CERT_FILE/);
});

test("large transfers stream to disk with bounded acknowledgement windows", () => {
  assert.match(js, /state\.sink\.write\(chunk\)/);
  assert.match(js, /state\.sink\.finish\(\)/);
  assert.match(js, /const ACK_WINDOW\s*=\s*512\s*\*\s*1024/);
  assert.match(js, /waitForAck\(state\.size,state\.id\)/);
  assert.match(js, /t:"resume-request"/);
  assert.match(js, /t:"resume-ready"/);
  assert.match(js, /state\.sink\.truncate\(state\.lastAckBytes\)/);
  assert.match(js, /typeof state\.sink\.checkpoint === "function"/);
  assert.match(js, /Transfer paused at/);
  assert.match(js, /formatTransferProgress/);
  assert.doesNotMatch(js, /incomingParts/);
  assert.match(html, /id="incomingCapability"/);
  assert.match(html, /id="receivedFiles"/);
});
