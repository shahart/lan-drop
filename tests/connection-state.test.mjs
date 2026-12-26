import test from "node:test";
import assert from "node:assert/strict";
import { isPeerTransferReady } from "../connection-state.js";

const open = { readyState:"open" };

test("an open data channel is usable even if peer connection state is temporarily lagging", () => {
  for (const state of ["connected", "connecting", "disconnected", "new"]) {
    assert.equal(isPeerTransferReady({ connectionState:state }, open), true, state);
  }
});

test("terminal peer states and non-open data channels disable file sending", () => {
  for (const state of ["failed", "closed"]) {
    assert.equal(isPeerTransferReady({ connectionState:state }, open), false, state);
  }
  for (const state of ["connecting", "closing", "closed"]) {
    assert.equal(isPeerTransferReady({ connectionState:"connected" }, { readyState:state }), false, state);
  }
  assert.equal(isPeerTransferReady(null, open), false);
  assert.equal(isPeerTransferReady({ connectionState:"connected" }, null), false);
});
