import test from "node:test";
import assert from "node:assert/strict";
import { createId } from "../identity.js";

test("uses native randomUUID when the secure-context API is available", () => {
  const expected = "12345678-1234-4234-9234-123456789abc";
  assert.equal(createId({ randomUUID:() => expected }), expected);
});

test("creates a valid UUID when randomUUID is unavailable on a LAN page", () => {
  const id = createId({ getRandomValues(bytes) { bytes.fill(0); return bytes; } });
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("can fall back when Web Crypto is unavailable", () => {
  const id = createId(undefined, () => 0.25);
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});