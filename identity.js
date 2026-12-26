export function createId(cryptoApi = globalThis.crypto, random = Math.random) {
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  try {
    if (typeof cryptoApi?.getRandomValues === "function") cryptoApi.getRandomValues(bytes);
    else throw new Error("Secure random values unavailable");
  } catch {
    for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("")
    .replace(/^(........)(....)(....)(....)(............)$/, "$1-$2-$3-$4-$5");
}