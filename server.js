import http from "node:http";
import https from "node:https";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const MIME = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".mjs":"text/javascript; charset=utf-8", ".json":"application/json; charset=utf-8", ".png":"image/png", ".svg":"image/svg+xml", ".ico":"image/x-icon" };
export const PRESENCE_TTL_MS = 120_000;
const REMOVAL_TTL = 10 * 60_000;
const MAX_BODY = 1_000_000;

export function createLanDropServer(tls = null, { presenceTtlMs = PRESENCE_TTL_MS, logger = console.log } = {}) {
  const peers = new Map();
  const removed = new Map();
  const json = (res, status, data) => {
    res.writeHead(status, { "content-type":"application/json; charset=utf-8", "cache-control":"no-store", "x-content-type-options":"nosniff" });
    res.end(JSON.stringify(data));
  };
  const readBody = req => new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => { body += chunk; if (body.length > MAX_BODY) { reject(new Error("Request too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(body || "{}")); } catch { reject(new Error("Invalid JSON")); } });
    req.on("error", reject);
  });
  const prune = () => {
    const now = Date.now();
    const cutoff = now - presenceTtlMs;
    for (const [id, peer] of peers) {
      if (peer.lastSeen < cutoff) {
        console.log(`[${new Date().toISOString()}] EXPIRE id=${id} name=${JSON.stringify(peer.name)} inbox=${peer.inbox.length}`);
        peers.delete(id);
      }
    }
    for (const [id, expiresAt] of removed) if (expiresAt <= now) removed.delete(id);
  };
  const handler = async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "GET" && url.pathname === "/api/health") return json(res, 200, { ok:true });
    if (url.pathname.startsWith("/api/")) {
      try {
        prune();
        if (req.method === "POST" && url.pathname === "/api/register") {
          const body = await readBody(req);
          const id = String(body.id || "");
          if (!/^[a-zA-Z0-9-]{8,80}$/.test(id)) return json(res, 400, { error:"Invalid device id" });
          if (removed.has(id)) return json(res, 403, { error:"This device was removed from the LAN Drop session. Reload the page to rejoin." });
          const name = String(body.name || "Device").trim().slice(0, 40) || "Device";
          const existing = peers.get(id) || { inbox:[] };
          const isNew = !peers.has(id);
          peers.set(id, { ...existing, id, name, lastSeen:Date.now() });
          if (isNew) console.log(`[${new Date().toISOString()}] REGISTER id=${id} name=${JSON.stringify(name)} build=${JSON.stringify(String(body.build || "unknown"))}`);
          return json(res, 200, { ok:true });
        }
        if (req.method === "GET" && url.pathname === "/api/poll") {
          const id = url.searchParams.get("id") || "";
          const peer = peers.get(id);
          if (!peer) {
            console.log(`[${new Date().toISOString()}] POLL_MISS id=${id} registered=${peers.size}`);
            return json(res, 404, { error:"Device is not registered" });
          }
          peer.lastSeen = Date.now();
          const messages = peer.inbox.splice(0, 100);
          const visible = [...peers.values()].filter(p => p.id !== id).map(({id,name,lastSeen}) => ({id,name,lastSeen}));
          if (messages.length) console.log(`[${new Date().toISOString()}] POLL_DELIVER id=${id} name=${JSON.stringify(peer.name)} count=${messages.length} types=${messages.map(m => m.message?.type || "unknown").join(",")}`);
          return json(res, 200, { peers:visible, messages });
        }
        if (req.method === "POST" && url.pathname === "/api/remove") {
          const body = await readBody(req);
          const requesterId = String(body.requesterId || "");
          const targetId = String(body.targetId || "");
          if (!peers.has(requesterId)) return json(res, 403, { error:"Your device is not registered" });
          if (!targetId || requesterId === targetId) return json(res, 400, { error:"Invalid device to remove" });
          if (!peers.has(targetId)) return json(res, 404, { error:"Device is no longer online" });
          peers.delete(targetId);
          removed.set(targetId, Date.now() + REMOVAL_TTL);
          return json(res, 200, { ok:true });
        }
        if (req.method === "POST" && url.pathname === "/api/signal") {
          const body = await readBody(req);
          const from = peers.get(String(body.from || ""));
          const to = peers.get(String(body.to || ""));
          if (!from || !to) return json(res, 404, { error:"Device is no longer online" });
          if (!body.message || typeof body.message !== "object") return json(res, 400, { error:"Invalid signal message" });
          if (to.inbox.length >= 200) return json(res, 429, { error:"Too many pending messages" });
          to.inbox.push({ from:{id:from.id,name:from.name}, message:body.message });
          console.log(`[${new Date().toISOString()}] SIGNAL from=${from.id}(${JSON.stringify(from.name)}) to=${to.id}(${JSON.stringify(to.name)}) type=${body.message.type || "unknown"} queued=${to.inbox.length}`);
          return json(res, 200, { ok:true });
        }
        if (req.method === "POST" && url.pathname === "/api/event") {
          const body = await readBody(req);
          const from = peers.get(String(body.from || ""));
          const to = peers.get(String(body.to || ""));
          const event = String(body.event || "");
          const name = String(body.name || "").slice(0, 240);
          const size = Number(body.size);
          if (!from || !to) return json(res, 404, { error:"Device is no longer online" });
          const eventLabel = { "file-picker-opened":"FILE_PICKER_OPENED", "file-picker-empty":"FILE_PICKER_EMPTY", "file-selected":"FILE_SELECTED", "file-selection-blocked":"FILE_SELECTION_BLOCKED", "file-offered":"FILE_OFFER", "file-signal-started":"FILE_SIGNAL_STARTED", "file-signal-sent":"FILE_SIGNAL_SENT", "file-signal-failed":"FILE_SIGNAL_FAILED", "file-received":"FILE_RECEIVED", "file-accepted":"FILE_ACCEPTED" }[event];
          if (!eventLabel || (!(event === "file-picker-opened" || event === "file-picker-empty") && (!name || !Number.isSafeInteger(size) || size < 0))) {
            return json(res, 400, { error:"Invalid transfer event" });
          }
          logger(`[${new Date().toISOString()}] ${eventLabel} from=${JSON.stringify(from.name)} to=${JSON.stringify(to.name)}${name ? ` file=${JSON.stringify(name)} size=${size}` : ""}`);
          return json(res, 200, { ok:true });
        }
        if (req.method === "POST" && url.pathname === "/api/leave") {
          const body = await readBody(req);
          peers.delete(String(body.id || ""));
          return json(res, 200, { ok:true });
        }
        return json(res, 404, { error:"Not found" });
      } catch (error) {
        if (!res.headersSent) json(res, 400, { error:error.message || "Bad request" });
        return;
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error:"Method not allowed" });
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error:"Invalid path" }); }
    const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const target = path.resolve(ROOT, relative);
    if (!target.startsWith(ROOT + path.sep) && target !== path.join(ROOT, "index.html")) return json(res, 403, { error:"Forbidden" });
    try {
      const info = await stat(target);
      if (!info.isFile()) throw new Error("Not a file");
      const data = await readFile(target);
      res.writeHead(200, { "content-type":MIME[path.extname(target)] || "application/octet-stream", "content-length":data.length, "cache-control":"no-store", "x-content-type-options":"nosniff" });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch { json(res, 404, { error:"Not found" }); }
  };
  if (tls !== null) {
    if (!tls || !tls.key || !tls.cert) {
      throw new Error("Both TLS key and certificate are required.");
    }
    return https.createServer(tls, (req,res) => {
      handler(req,res).catch(() => {
        if (!res.headersSent) json(res,500,{error:"Server error"});
      });
    });
  }
  return http.createServer((req,res) => {
    handler(req,res).catch(() => {
      if (!res.headersSent) json(res,500,{error:"Server error"});
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const start = async () => {
    const certFile = process.env.TLS_CERT_FILE;
    const keyFile = process.env.TLS_KEY_FILE;
    if (Boolean(certFile) !== Boolean(keyFile)) {
      throw new Error("Both TLS_CERT_FILE and TLS_KEY_FILE must be set to enable HTTPS.");
    }
    const tls = certFile && keyFile
      ? { cert: await readFile(certFile), key: await readFile(keyFile) }
      : null;
    const port = Number(process.env.PORT || 3000);
    const server = createLanDropServer(tls);
    const protocol = tls ? "https" : "http";
    server.listen(port, "0.0.0.0", () => {
      console.log(`LAN Drop is running on ${protocol}://localhost:${port}`);
      console.log(`On another device, open ${protocol}://<this-computer-LAN-IP>:${port}`);
      if (!tls) console.log("For disk-backed large-file receiving on other devices, configure TLS_CERT_FILE and TLS_KEY_FILE.");
      console.log("Keep this terminal open while using LAN Drop.");
    });
  };
  start().catch(error => {
    console.error("Could not start LAN Drop:", error.message);
    process.exitCode = 1;
  });
}
