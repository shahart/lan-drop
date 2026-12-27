import { test, expect, devices } from "@playwright/test";
import { createLanDropServer } from "../server.js";
import { readFile } from "node:fs/promises";

let server;
let baseURL;
let serverEvents = [];
test.beforeAll(async () => {
  serverEvents = [];
  server = createLanDropServer(null, { logger: line => serverEvents.push(line) });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  baseURL = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

async function transferAndReconnect(mobileContext, desktopContext, senderName) {
  const eventStart = serverEvents.length;
  const sender = await mobileContext.newPage();
  const receiver = await desktopContext.newPage();

  // Force bounded receiving on both peers so the browser test can verify each
  // downloaded file without opening native save dialogs.
  const forceMemoryReceive = page => page.addInitScript(() => {
    if (window.FileSystemFileHandle) {
      Object.defineProperty(window.FileSystemFileHandle.prototype, "createWritable", { value: undefined });
    }
    Object.defineProperty(navigator.storage, "getDirectory", { value: undefined });
  });
  await Promise.all([forceMemoryReceive(sender), forceMemoryReceive(receiver)]);
  await sender.goto(baseURL);
  await receiver.goto(baseURL);
  await sender.locator("#deviceName").fill(senderName);
  await receiver.locator("#deviceName").fill("Desktop Chrome receiver");

  const receiverPeer = sender.locator(".peer", { hasText: "Desktop Chrome receiver" });
  await receiverPeer.getByRole("button", { name: "Connect" }).click();
  await expect(sender.locator("#peerState")).toHaveText("Connected");
  await expect(receiver.locator("#peerState")).toHaveText("Connected");
  await expect(sender.locator("#peerList")).toContainText("Connected to another device.");
  await expect(receiver.locator("#peerList")).toContainText("Connected to another device.");
  await expect(sender.locator("#files")).toBeEnabled();
  await expect(receiver.locator("#files")).toBeEnabled();
  await expect(sender.locator("#sendReadiness")).toHaveText("Ready to choose files.");

  const payload = Buffer.from(`LAN Drop ${senderName} to desktop WebRTC e2e\n`);
  const chooserPromise = sender.waitForEvent("filechooser", { timeout: 10_000 });
  await sender.locator("#chooseFiles").click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name: "mobile-transfer.txt", mimeType: "text/plain", buffer: payload });

  await expect(receiver.locator("#incoming")).toBeVisible();
  await expect(receiver.locator("#incoming")).toHaveJSProperty("open", true);
  await expect(receiver.locator("#incomingName")).toContainText("mobile-transfer.txt");
  const downloadPromise = receiver.waitForEvent("download");
  await receiver.getByRole("button", { name: "Accept file" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("mobile-transfer.txt");
  expect((await readFile(await download.path())).equals(payload)).toBe(true);
  await expect(receiver.locator("#transferStatus")).toContainText("Transfer complete: mobile-transfer.txt");
  await expect(sender.locator("#transferStatus")).toContainText("received successfully");

  const desktopPayload = Buffer.from("LAN Drop desktop to mobile WebRTC e2e\n");
  const desktopChooserPromise = receiver.waitForEvent("filechooser", { timeout: 10_000 });
  await receiver.locator("#chooseFiles").click();
  const desktopChooser = await desktopChooserPromise;
  await desktopChooser.setFiles({ name: "desktop-transfer.txt", mimeType: "text/plain", buffer: desktopPayload });
  await expect(sender.locator("#incoming")).toBeVisible();
  await expect(sender.locator("#incoming")).toHaveJSProperty("open", true);
  await expect(sender.locator("#incomingName")).toContainText("desktop-transfer.txt");
  const mobileDownloadPromise = sender.waitForEvent("download");
  await sender.getByRole("button", { name: "Accept file" }).click();
  const mobileDownload = await mobileDownloadPromise;
  expect(mobileDownload.suggestedFilename()).toBe("desktop-transfer.txt");
  expect(await readFile(await mobileDownload.path())).toEqual(desktopPayload);
  await expect(sender.locator("#transferStatus")).toContainText("Transfer complete: desktop-transfer.txt");
  await expect(receiver.locator("#transferStatus")).toContainText("Transfer complete: desktop-transfer.txt");
  await expect.poll(() => serverEvents.slice(eventStart).filter(line => line.includes("FILE_OFFER")).length).toBe(2);
  await expect.poll(() => serverEvents.slice(eventStart).filter(line => line.includes("FILE_RECEIVED")).length).toBe(2);
  await expect.poll(() => serverEvents.slice(eventStart).filter(line => line.includes("FILE_ACCEPTED")).length).toBe(2);

  await sender.reload();
  await sender.locator("#deviceName").fill(senderName);
  const reconnectPeer = sender.locator(".peer", { hasText: "Desktop Chrome receiver" });
  await reconnectPeer.getByRole("button", { name: "Connect" }).click();
  await expect(sender.locator("#peerState")).toHaveText("Connected");
  await expect(receiver.locator("#peerState")).toHaveText("Connected");
}

test("Android Chrome-like sender uses the LAN UUID fallback, transfers both ways, and reconnects", async ({ browser }) => {
  const disableRandomUUID = context => context.addInitScript(() => {
    Object.defineProperty(globalThis.crypto, "randomUUID", { configurable:true, value:undefined });
  });
  const mobileContext = await browser.newContext({ ...devices["Pixel 7"] });
  const desktopContext = await browser.newContext({ ...devices["Desktop Chrome"] });
  await Promise.all([disableRandomUUID(mobileContext), disableRandomUUID(desktopContext)]);
  try {
    await transferAndReconnect(mobileContext, desktopContext, "Android Chrome sender");
  } finally {
    await Promise.allSettled([mobileContext.close(), desktopContext.close()]);
  }
});

test("resumes an interrupted receive from its last acknowledged checkpoint", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const sender = await context.newPage();
  const receiver = await context.newPage();
  await sender.addInitScript(() => {
    const NativePeer = window.RTCPeerConnection;
    window.__landropPeers = [];
    window.RTCPeerConnection = new Proxy(NativePeer, { construct(target, args) { const peer = Reflect.construct(target, args); window.__landropPeers.push(peer); return peer; } });
    const nativeSlice = Blob.prototype.slice;
    Blob.prototype.slice = function(...args) {
      const chunk = nativeSlice.apply(this, args);
      const read = chunk.arrayBuffer.bind(chunk);
      Object.defineProperty(chunk, "arrayBuffer", { value: async () => { await new Promise(resolve => setTimeout(resolve, 50)); return read(); } });
      return chunk;
    };
    if (window.FileSystemFileHandle) Object.defineProperty(window.FileSystemFileHandle.prototype, "createWritable", { value: undefined });
    Object.defineProperty(navigator.storage, "getDirectory", { value: undefined });
  });
  await receiver.addInitScript(() => {
    if (window.FileSystemFileHandle) Object.defineProperty(window.FileSystemFileHandle.prototype, "createWritable", { value: undefined });
    Object.defineProperty(navigator.storage, "getDirectory", { value: undefined });
  });
  try {
    await Promise.all([sender.goto(baseURL), receiver.goto(baseURL)]);
    await sender.locator("#deviceName").fill("Resume sender");
    await receiver.locator("#deviceName").fill("Resume receiver");
    await sender.locator(".peer", { hasText: "Resume receiver" }).getByRole("button", { name: "Connect" }).click();
    await expect(sender.locator("#peerState")).toHaveText("Connected");
    await expect(receiver.locator("#peerState")).toHaveText("Connected");

    const payload = Buffer.alloc(8 * 1024 * 1024);
    for (let index=0; index<payload.length; index++) payload[index] = index % 251;
    await sender.evaluate(() => {
      const progress = document.querySelector("#progressText");
      let interrupted = false;
      new MutationObserver(() => {
        if (!interrupted && /KB \/ 8\.00 MB/.test(progress.textContent)) {
          interrupted = true;
          setTimeout(() => window.__landropPeers.at(-1).close(), 0);
        }
      }).observe(progress, { childList:true, characterData:true, subtree:true });
    });
    await sender.locator("#files").setInputFiles({ name: "resume-checkpoint.bin", mimeType: "application/octet-stream", buffer: payload });
    await expect(receiver.locator("#incoming")).toBeVisible();
    await receiver.getByRole("button", { name: "Accept file" }).click();
    await expect(sender.locator("#transferStatus")).toContainText("Reconnect to the same device to resume", { timeout: 10_000 });

    const downloadPromise = receiver.waitForEvent("download", { timeout: 30_000 });
    await sender.locator(".peer", { hasText: "Resume receiver" }).getByRole("button", { name: "Connect" }).evaluate(button => button.click());
    await expect(sender.locator("#peerState")).toHaveText("Connected", { timeout: 15_000 });
    await expect(receiver.locator("#transferStatus")).toContainText("Resuming", { timeout: 10_000 });
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("resume-checkpoint.bin");
    expect((await readFile(await download.path())).equals(payload)).toBe(true);
    await expect(sender.locator("#transferStatus")).toContainText("received successfully");
  } finally {
    await context.close();
  }
});

test("Escape rejects the incoming-file modal instead of hiding a pending offer", async ({ browser }) => {
  const context = await browser.newContext();
  const sender = await context.newPage();
  const receiver = await context.newPage();
  try {
    await sender.goto(baseURL);
    await receiver.goto(baseURL);
    await sender.locator("#deviceName").fill("Modal sender");
    await receiver.locator("#deviceName").fill("Modal receiver");
    await sender.locator(".peer", {hasText:"Modal receiver"}).getByRole("button", {name:"Connect"}).click();
    await expect(sender.locator("#peerState")).toHaveText("Connected");
    await expect(receiver.locator("#peerState")).toHaveText("Connected");
    await sender.locator("#files").setInputFiles({name:"escape-reject.txt",mimeType:"text/plain",buffer:Buffer.from("reject this offer")});
    await expect(receiver.locator("#incoming")).toBeVisible();
    await expect(receiver.locator("#incoming")).toHaveJSProperty("open",true);
    await receiver.keyboard.press("Escape");
    await expect(receiver.locator("#incoming")).toBeHidden();
    await expect(sender.locator("#transferStatus")).toContainText("Receiver declined escape-reject.txt");
  } finally {
    await context.close();
  }
});

test("hosted mode discovers another browser and requires connection confirmation", async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers:"block" });
  const devices=new Map();const inboxes=new Map();
  const configure=async page=>{
    const deviceId=page===owner?"00000000-0000-4000-8000-000000000001":"00000000-0000-4000-8000-000000000002";
    await page.addInitScript(id=>Object.defineProperty(crypto,"randomUUID",{value:()=>id}),deviceId);
    await page.route("**/cloud-config.js",route=>route.fulfill({contentType:"text/javascript",body:"window.__LANDROP_HOSTED__ = true;"}));
    await page.route("**/api/register",async route=>{
      const body=route.request().postDataJSON();devices.set(body.id,{id:body.id,name:body.name});inboxes.set(body.id,inboxes.get(body.id)||[]);
      await route.fulfill({json:{ok:true,session:`session-${body.id}`}});
    });
    await page.route("**/api/poll**",async route=>{
      const id=new URL(route.request().url()).searchParams.get("id");
      await route.fulfill({json:{peers:[...devices.values()].filter(device=>device.id!==id),messages:(inboxes.get(id)||[]).splice(0)}});
    });
    await page.route("**/api/signal",async route=>{
      const body=route.request().postDataJSON();inboxes.get(body.to)?.push({from:devices.get(body.from)||{id:body.from,name:"Device"},message:body.message});
      await route.fulfill({json:{ok:true}});
    });
  };
  const owner=await context.newPage();await configure(owner);await owner.goto(baseURL);
  await expect(owner.locator("#peerList")).toContainText("No other devices");
  const guest=await context.newPage();await configure(guest);await guest.goto(baseURL);
  const guestName=await guest.locator("#deviceName").inputValue();
  const guestPeer=owner.locator(".peer",{hasText:guestName});
  await expect(guestPeer.getByRole("button",{name:"Connect"})).toBeVisible();
  await guestPeer.getByRole("button",{name:"Connect"}).click();
  await expect(guest.locator("#connectionRequest")).toBeVisible();
  await guest.getByRole("button",{name:"Accept connection"}).click();
  await expect(owner.locator("#peerState")).toHaveText("Connected",{timeout:30_000});
  await expect(guest.locator("#peerState")).toHaveText("Connected",{timeout:30_000});
  await Promise.all([owner.close(),guest.close(),context.close()]);
});
