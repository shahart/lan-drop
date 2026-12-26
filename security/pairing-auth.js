const encoder = new TextEncoder();

function toBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, ch => ch.charCodeAt(0));
}
function concat(...parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

export function randomToken(bytes = 16) {
  const data = crypto.getRandomValues(new Uint8Array(bytes));
  return toBase64(data).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function derivePairingKey(secret, saltBase64) {
  if (typeof secret !== "string" || secret.length < 16) {
    throw new Error("Pairing secret must be at least 16 characters.");
  }
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), "PBKDF2", false, ["deriveKey"]
  );
  const salt = fromBase64(saltBase64);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" },
    material,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign", "verify"]
  );
  return key;
}

export async function createAuthProof(key, role, nonceA, nonceB, salt) {
  const message = encoder.encode(`LAN-DROP-v0.3|${role}|${nonceA}|${nonceB}|${salt}`);
  const signature = await crypto.subtle.sign("HMAC", key, message);
  return toBase64(new Uint8Array(signature));
}

export async function verifyAuthProof(key, role, nonceA, nonceB, salt, proof) {
  try {
    const expected = await createAuthProof(key, role, nonceA, nonceB, salt);
    const a = encoder.encode(expected);
    const b = encoder.encode(String(proof || ""));
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  } catch {
    return false;
  }
}
