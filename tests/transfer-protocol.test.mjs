import test from "node:test";
import assert from "node:assert/strict";
import { createTransferDecisionWaiter } from "../transfer-protocol.js";

test("accepts the matching receiver decision delivered through signaling", async () => {
  const waiter = createTransferDecisionWaiter("transfer-1");
  assert.equal(waiter.receive({type:"file-decision",id:"other",accepted:true}), false);
  assert.equal(waiter.receive({type:"file-decision",id:"transfer-1",accepted:true}), true);
  assert.equal(await waiter.promise, true);
});

test("returns a receiver rejection", async () => {
  const waiter = createTransferDecisionWaiter("transfer-2");
  waiter.receive({type:"file-decision",id:"transfer-2",accepted:false});
  assert.equal(await waiter.promise, false);
});

test("rejects the approval wait when the peer connection is released", async () => {
  const waiter = createTransferDecisionWaiter("transfer-3");
  waiter.reject(new Error("Connection closed."));
  await assert.rejects(waiter.promise, /Connection closed/);
});
