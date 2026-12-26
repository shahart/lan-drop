import test from "node:test";
import assert from "node:assert/strict";
import { createTransferMeter, formatBytes, formatDuration, formatTransferProgress } from "../transfer-metrics.js";

test("formats byte rates and human-readable ETAs", () => {
  assert.equal(formatBytes(1024), "1.00 KB");
  assert.equal(formatDuration(4), "00:04");
  assert.equal(formatDuration(65), "01:05");
  assert.equal(formatDuration(3661), "1:01:01");
});

test("calculates percentage, average throughput, and remaining time", () => {
  const meter = createTransferMeter(10 * 1024 * 1024, 1000);
  const progress = formatTransferProgress(5 * 1024 * 1024, 10 * 1024 * 1024, meter, 2000);
  assert.equal(progress.percent, 50);
  assert.match(progress.text, /5\.00 MB \/ 10\.0 MB/);
  assert.match(progress.text, /5\.00 MB\/s/);
  assert.match(progress.text, /ETA 00:01/);
});

test("handles empty files without division by zero", () => {
  const meter = createTransferMeter(0, 1000);
  const progress = formatTransferProgress(0, 0, meter, 1100);
  assert.equal(progress.percent, 100);
  assert.match(progress.text, /100%/);
});
