import { test, expect, devices } from "@playwright/test";
import { readFile } from "node:fs/promises";

const hostedURL = process.env.LANDROP_HOSTED_URL?.replace(/\/$/, "");

test("deployed Cloudflare discovery connects browsers and transfers approved file bytes", async ({ browser }) => {
  test.skip(!hostedURL, "Set LANDROP_HOSTED_URL to run the live Cloudflare check.");
  const mobileContext = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers:"block" });
  const desktopContext = await browser.newContext({ ...devices["Desktop Chrome"], serviceWorkers:"block" });
  const disableDiskReceivers = context => context.addInitScript(() => {
    if (window.FileSystemFileHandle) {
      Object.defineProperty(window.FileSystemFileHandle.prototype, "createWritable", { value:undefined });
    }
    if (navigator.storage) Object.defineProperty(navigator.storage, "getDirectory", { value:undefined });
  });
  await Promise.all([disableDiskReceivers(mobileContext), disableDiskReceivers(desktopContext)]);
  const sender = await mobileContext.newPage();
  const receiver = await desktopContext.newPage();
  const pageErrors=[];
  sender.on("pageerror",error=>pageErrors.push(error.message));
  receiver.on("pageerror",error=>pageErrors.push(error.message));
  const validation=`live-${Date.now()}`;

  try {
    await sender.goto(`${hostedURL}/?${validation}`);
    await expect(sender.locator("#peerList")).toBeVisible();
    expect(await sender.evaluate(()=>window.__LANDROP_HOSTED__)).toBe(true);
    await receiver.goto(`${hostedURL}/?${validation}-receiver`);
    const receiverName=await receiver.locator("#deviceName").inputValue();
    const renamedSenderName=`Renamed phone ${Date.now()}`;
    await sender.locator("#deviceName").fill(renamedSenderName);
    await sender.locator("#deviceName").press("Tab");
    await expect(receiver.locator(".peer")).toContainText(renamedSenderName,{timeout:15_000});
    const senderPeer=sender.locator(".peer",{hasText:receiverName});
    await expect(senderPeer.getByRole("button",{name:"Connect"})).toBeVisible({timeout:30_000});
    await senderPeer.getByRole("button",{name:"Connect"}).click();
    await expect(receiver.locator("#connectionRequest")).toBeVisible({timeout:15_000});
    await receiver.getByRole("button",{name:"Accept connection"}).click();
    await expect(sender.locator("#peerState")).toHaveText("Connected",{timeout:30_000});
    await expect(receiver.locator("#peerState")).toHaveText("Connected",{timeout:30_000});
    await expect(sender.locator("#peerList")).toContainText("Connected to another device.");
    await expect(receiver.locator("#peerList")).toContainText("Connected to another device.");
    await expect(sender.locator("#files")).toBeEnabled();

    const payload=Buffer.from("Live Cloudflare signaling to direct WebRTC file bytes\n");
    await sender.locator("#files").setInputFiles({name:"live-cloudflare-check.txt",mimeType:"text/plain",buffer:payload});
    await expect(receiver.locator("#incoming")).toBeVisible({timeout:20_000});
    await expect(receiver.locator("#incoming")).toHaveJSProperty("open",true);
    await expect(receiver.locator("#incomingName")).toContainText("live-cloudflare-check.txt");
    const downloadPromise=receiver.waitForEvent("download");
    await receiver.getByRole("button",{name:"Accept file"}).click();
    const download=await downloadPromise;
    expect(download.suggestedFilename()).toBe("live-cloudflare-check.txt");
    expect(await readFile(await download.path())).toEqual(payload);
    await expect(sender.locator("#transferStatus")).toContainText("received successfully");
    await expect(receiver.locator("#transferStatus")).toContainText("Transfer complete: live-cloudflare-check.txt.");
    expect(pageErrors).toEqual([]);
  } finally {
    for (const page of [sender,receiver]) {
    }
    await Promise.allSettled([mobileContext.close(),desktopContext.close()]);
  }
});
