import { mkdir, copyFile, rm } from "node:fs/promises";

const root=new URL("../",import.meta.url);
const out=new URL("../.cloudflare-dist/",import.meta.url);
const files=[
  "index.html",
  "i18n.js",
  "app.js",
  "transfer-storage.js",
  "transfer-metrics.js",
  "connection-state.js",
  "transfer-protocol.js",
  "identity.js",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "vendor/qrcode-generator.mjs",
  "vendor/qrcode-generator.LICENSE"
];
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
for(const file of files){const destination=new URL(file,out);await mkdir(new URL("./",destination),{recursive:true});await copyFile(new URL(file,root),destination);}
console.log(`Prepared ${files.length} Cloudflare static assets in .cloudflare-dist.`);
