import test from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { readFile } from "node:fs/promises";
import { createLanDropServer, PRESENCE_TTL_MS } from "../server.js";

let server, base;
test.before(async () => {
  server = createLanDropServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { if (server) await new Promise(resolve => server.close(resolve)); });

const post = (path, body) => fetch(base + path, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body) });

test("serves the app and reports health", async () => {
  const health = await fetch(base + "/api/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);
  const page = await fetch(base + "/");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.match(await page.text(), /LAN Drop/);
  const app = await fetch(base + "/app.js?v=0.6.4.8");
  assert.equal(app.headers.get("cache-control"), "no-store");
});

test("registers devices and lists nearby peers", async () => {
  const a = "device-aaaaaaaa";
  const b = "device-bbbbbbbb";
  assert.equal((await post("/api/register", {id:a,name:"Laptop"})).status, 200);
  assert.equal((await post("/api/register", {id:b,name:"Phone"})).status, 200);
  const result = await (await fetch(base + "/api/poll?id=" + a)).json();
  assert.equal(result.peers.length, 1);
  assert.equal(result.peers[0].id, b);
  assert.equal(result.peers[0].name, "Phone");
  assert.equal(typeof result.peers[0].lastSeen, "number");
});

test("relays signaling messages only to the intended registered peer", async () => {
  const a = "device-cccccccc";
  const b = "device-dddddddd";
  await post("/api/register", {id:a,name:"A"});
  await post("/api/register", {id:b,name:"B"});
  const sent = await post("/api/signal", {from:a,to:b,message:{type:"offer",description:{type:"offer",sdp:"example"}}});
  assert.equal(sent.status, 200);
  const inbox = await (await fetch(base + "/api/poll?id=" + b)).json();
  assert.equal(inbox.messages.length, 1);
  assert.equal(inbox.messages[0].from.id, a);
  assert.equal(inbox.messages[0].message.type, "offer");
});

test("rejects invalid identities and signals to unknown peers", async () => {
  assert.equal((await post("/api/register", {id:"bad",name:"X"})).status, 400);
  const result = await post("/api/signal", {from:"device-eeeeeeee",to:"device-ffffffff",message:{type:"offer"}});
  assert.equal(result.status, 404);
});


test("removes a device and prevents the same session from re-registering", async () => {
  const a = "device-remove-a";
  const b = "device-remove-b";
  await post("/api/register", {id:a,name:"Owner"});
  await post("/api/register", {id:b,name:"Unknown"});
  const removed = await post("/api/remove", {requesterId:a,targetId:b});
  assert.equal(removed.status, 200);
  const rejoin = await post("/api/register", {id:b,name:"Unknown"});
  assert.equal(rejoin.status, 403);
  const peers = await (await fetch(base + "/api/poll?id=" + a)).json();
  assert.equal(peers.peers.some(peer => peer.id === b), false);
});

test("only a registered device can remove another device", async () => {
  const b = "device-remove-c";
  await post("/api/register", {id:b,name:"Phone"});
  const result = await post("/api/remove", {requesterId:"device-unknown",targetId:b});
  assert.equal(result.status, 403);
});

test("logs file offers and receiver approvals without receiving file payloads", async () => {
  const entries = [];
  const eventServer = createLanDropServer(null, { logger: line => entries.push(line) });
  await new Promise(resolve => eventServer.listen(0, "127.0.0.1", resolve));
  const eventBase = `http://127.0.0.1:${eventServer.address().port}`;
  const eventPost = (body) => fetch(eventBase + "/api/event", {
    method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body)
  });
  try {
    const from = "device-event-from";
    const to = "device-event-to";
    await fetch(eventBase + "/api/register", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:from,name:"Phone"})});
    await fetch(eventBase + "/api/register", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:to,name:"Desktop"})});
    const event = {from,to,name:"photo.jpg",size:1234};
    assert.equal((await eventPost({...event,event:"file-offered"})).status, 200);
    assert.equal((await eventPost({...event,event:"file-received"})).status, 200);
    assert.equal((await eventPost({...event,event:"file-accepted",payload:"must-not-be-logged"})).status, 200);
    assert.match(entries[0], /FILE_OFFER from="Phone" to="Desktop" file="photo\.jpg" size=1234/);
    assert.match(entries[1], /FILE_RECEIVED from="Phone" to="Desktop" file="photo\.jpg" size=1234/);
    assert.match(entries[2], /FILE_ACCEPTED from="Phone" to="Desktop" file="photo\.jpg" size=1234/);
    assert.doesNotMatch(entries.join("\n"), /must-not-be-logged/);
  } finally {
    eventServer.closeAllConnections?.();
    await new Promise((resolve, reject) => eventServer.close(error => error ? reject(error) : resolve()));
  }
});


test("serves the same app and API over HTTPS when a trusted TLS pair is configured", async () => {
  const key = await readFile(new URL("./fixtures/test-key.pem", import.meta.url));
  const cert = await readFile(new URL("./fixtures/test-cert.pem", import.meta.url));
  const secureServer = createLanDropServer({ key, cert });
  await new Promise(resolve => secureServer.listen(0, "127.0.0.1", resolve));
  try {
    const port = secureServer.address().port;
    const response = await new Promise((resolve, reject) => {
      https.get({ hostname:"127.0.0.1", port, path:"/api/health", rejectUnauthorized:false }, res => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", chunk => { body += chunk; });
        res.on("end", () => resolve({ status:res.statusCode, body }));
      }).on("error", reject);
    });
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body), { ok:true });
  } finally {
    await new Promise((resolve, reject) => secureServer.close(error => error ? reject(error) : resolve()));
  }
});

test("rejects incomplete TLS configuration", () => {
  assert.throws(() => createLanDropServer({ key:Buffer.from("key") }), /Both TLS key and certificate are required/);
});


test("mobile backgrounding gets a two-minute presence grace period", async () => {
  assert.equal(PRESENCE_TTL_MS, 120_000);
  const shortTtlServer = createLanDropServer(null, { presenceTtlMs: 25 });
  await new Promise(resolve => shortTtlServer.listen(0, "127.0.0.1", resolve));
  const localBase = `http://127.0.0.1:${shortTtlServer.address().port}`;
  try {
    const registration = await fetch(localBase + "/api/register", {
      method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({ id:"device-mobile-test", name:"Android Chrome" })
    });
    assert.equal(registration.status, 200);
    await new Promise(resolve => setTimeout(resolve, 40));
    const poll = await fetch(localBase + "/api/poll?id=device-mobile-test");
    assert.equal(poll.status, 404, "an expired presence should be removed after its configured grace period");
  } finally {
    await new Promise((resolve, reject) => shortTtlServer.close(error => error ? reject(error) : resolve()));
  }
});
