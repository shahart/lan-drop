import test from "node:test";
import assert from "node:assert/strict";
import { createReceiveSink, getReceiveCapability, MAX_BUFFERED_RECEIVE_BYTES } from "../transfer-storage.js";

test("streams chunks directly to a user-selected file when the save picker exists", async () => {
  const writes = [];
  let closed = false;
  let suggestedName;
  const writer = {
    async write(chunk) { writes.push(new Uint8Array(chunk)); },
    async close() { closed = true; },
    async abort() {}
  };
  class FakeFileSystemFileHandle {}
  FakeFileSystemFileHandle.prototype.createWritable = async () => writer;
  const env = {
    isSecureContext: true,
    FileSystemFileHandle: FakeFileSystemFileHandle,
    async showSaveFilePicker(options) {
      suggestedName = options.suggestedName;
      return { async createWritable() { return writer; } };
    },
    navigator: { storage: {} }
  };

  assert.equal(getReceiveCapability(env).mode, "direct");
  const sink = await createReceiveSink({ id: "file-1", name: "a:b.bin", size: 6 }, env);
  await sink.write(new Uint8Array([1, 2, 3]));
  await sink.write(new Uint8Array([4, 5, 6]));
  const result = await sink.finish();

  assert.equal(suggestedName, "a_b.bin");
  assert.equal(writes.length, 2);
  assert.deepEqual([...writes[0]], [1, 2, 3]);
  assert.deepEqual([...writes[1]], [4, 5, 6]);
  assert.equal(closed, true);
  assert.equal(result.mode, "direct");
});

test("disk sink reopens after a durable checkpoint at the acknowledged write offset", async () => {
  const opens = [];
  const seeks = [];
  const truncates = [];
  const handle = {
    async createWritable(options) {
      opens.push(options);
      return {
        async write() {},
        async close() {},
        async abort() {},
        async seek(offset) { seeks.push(offset); },
        async truncate(offset) { truncates.push(offset); }
      };
    }
  };
  class FakeFileSystemFileHandle {}
  FakeFileSystemFileHandle.prototype.createWritable = async () => {};
  const env = {
    isSecureContext: true,
    FileSystemFileHandle: FakeFileSystemFileHandle,
    async showSaveFilePicker() { return handle; },
    navigator: { storage: {} }
  };
  const sink = await createReceiveSink({ id: "resume-direct", name: "resume.bin", size: 8 }, env);
  await sink.write(new Uint8Array([1, 2, 3, 4]));
  await sink.checkpoint();
  await sink.write(new Uint8Array([5, 6]));
  await sink.truncate(4);
  await sink.finish();
  assert.deepEqual(opens, [undefined, { keepExistingData: true }, { keepExistingData: true }]);
  assert.deepEqual(seeks, [4, 4]);
  assert.deepEqual(truncates, [4]);
});

test("streams to OPFS and returns a file handle result without building an in-memory parts array", async () => {
  const writes = [];
  let closed = false;
  let removed = false;
  const writer = {
    async write(chunk) { writes.push(new Uint8Array(chunk)); },
    async close() { closed = true; },
    async abort() {}
  };
  const file = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "application/octet-stream" });
  Object.defineProperty(file, "name", { value: "large.bin" });
  const transferDirectory = {
    async getFileHandle(name) {
      assert.equal(name, "large.bin");
      return { async createWritable() { return writer; }, async getFile() { return file; } };
    },
    async removeEntry() { removed = true; }
  };
  const workspace = {
    async getDirectoryHandle(name) {
      assert.match(name, /^[a-zA-Z0-9-]+$/);
      return transferDirectory;
    },
    async removeEntry(name, options) {
      assert.ok(name);
      assert.deepEqual(options, { recursive: true });
      removed = true;
    }
  };
  const root = { async getDirectoryHandle() { return workspace; } };
  class FakeFileSystemFileHandle {}
  FakeFileSystemFileHandle.prototype.createWritable = async () => writer;
  const env = {
    isSecureContext: true,
    FileSystemFileHandle: FakeFileSystemFileHandle,
    navigator: { storage: { async estimate() { return { quota: 10_000_000, usage: 0 }; }, async getDirectory() { return root; } } }
  };

  assert.equal(getReceiveCapability(env).mode, "opfs");
  const sink = await createReceiveSink({ id: "file-2", name: "large.bin", size: 4 }, env);
  await sink.write(new Uint8Array([1, 2]));
  await sink.write(new Uint8Array([3, 4]));
  const result = await sink.finish();
  await result.cleanup();

  assert.equal(writes.length, 2);
  assert.equal(closed, true);
  assert.equal(result.mode, "opfs");
  assert.equal(result.file.size, 4);
  assert.equal(removed, true);
});

test("uses a bounded memory fallback when disk-backed APIs are unavailable", async () => {
  const env = { isSecureContext: false, navigator: {}, Blob };
  assert.equal(getReceiveCapability(env).mode, "memory");
  assert.equal(MAX_BUFFERED_RECEIVE_BYTES, 128 * 1024 * 1024);

  const sink = await createReceiveSink({ id: "file-3", name: "small.bin", size: 4, mime: "application/octet-stream" }, env);
  await sink.write(new Uint8Array([1, 2]));
  await sink.write(new Uint8Array([3, 4]));
  const result = await sink.finish();
  assert.equal(result.mode, "memory");
  assert.equal(result.blob.size, 4);
});

test("memory sink truncates an interrupted receive back to its acknowledged checkpoint", async () => {
  const sink = await createReceiveSink({ id: "resume-memory", name: "resume.bin", size: 6, mime: "application/octet-stream" }, { isSecureContext: false, navigator: {}, Blob });
  await sink.write(new Uint8Array([1, 2, 3, 4]));
  await sink.checkpoint();
  await sink.write(new Uint8Array([5, 6]));
  await sink.truncate(4);
  const result = await sink.finish();
  assert.deepEqual([...new Uint8Array(await result.blob.arrayBuffer())], [1, 2, 3, 4]);
});

test("rejects OPFS allocation when estimated free quota is too small", async () => {
  const root = { async getFileHandle() { assert.fail("should not allocate a file"); } };
  class FakeFileSystemFileHandle {}
  FakeFileSystemFileHandle.prototype.createWritable = async () => {};
  const env = {
    isSecureContext: true,
    FileSystemFileHandle: FakeFileSystemFileHandle,
    navigator: { storage: { async estimate() { return { quota: 1000, usage: 500 }; }, async getDirectory() { return root; } } }
  };
  await assert.rejects(
    createReceiveSink({ id: "file-4", name: "too-big.bin", size: 490 }, env),
    /Not enough browser storage/
  );
});

test("streams a synthetic 1.5 GB payload without retaining chunks in the sink", async () => {
  let bytesWritten = 0;
  let chunksWritten = 0;
  const writer = {
    async write(chunk) { bytesWritten += chunk.byteLength; chunksWritten++; },
    async close() {},
    async abort() {}
  };
  class FakeFileSystemFileHandle {}
  FakeFileSystemFileHandle.prototype.createWritable = async () => writer;
  const env = {
    isSecureContext: true,
    FileSystemFileHandle: FakeFileSystemFileHandle,
    async showSaveFilePicker() { return { async createWritable() { return writer; } }; },
    navigator: { storage: {} }
  };
  const sink = await createReceiveSink({ id: "file-5", name: "test-1-5gb.bin", size: 1_500_000_000 }, env);
  const chunk = new Uint8Array(48 * 1024);
  let remaining = 1_500_000_000;
  while (remaining > 0) {
    const next = Math.min(remaining, chunk.byteLength);
    await sink.write(next === chunk.byteLength ? chunk : chunk.subarray(0, next));
    remaining -= next;
  }
  await sink.finish();
  assert.equal(bytesWritten, 1_500_000_000);
  assert.ok(chunksWritten > 30_000);
});

test("does not advertise disk-backed receiving when OPFS exists but writable streams do not", () => {
  const olderWebKit = {
    isSecureContext: true,
    FileSystemFileHandle: class FileSystemFileHandle {},
    navigator: { storage: { async getDirectory() { return {}; } } }
  };
  assert.equal(getReceiveCapability(olderWebKit).mode, "memory");
});

test("uses direct save when exposed by secure Chromium browsers on desktop or Android", () => {
  for (const platform of ["Windows", "Android", "macOS"]) {
    class FakeFileSystemFileHandle {}
    FakeFileSystemFileHandle.prototype.createWritable = async () => {};
    const env = {
      isSecureContext: true,
      FileSystemFileHandle: FakeFileSystemFileHandle,
      navigator: { userAgent: `Chrome on ${platform}`, storage: {} },
      async showSaveFilePicker() {}
    };
    assert.equal(getReceiveCapability(env).mode, "direct", `${platform} should use the available picker API`);
  }
});

test("uses OPFS for secure browsers without the direct save picker", () => {
  for (const platform of ["Windows Firefox", "Android Firefox", "Safari iOS", "Safari macOS"]) {
    class FakeFileSystemFileHandle {}
    FakeFileSystemFileHandle.prototype.createWritable = async () => {};
    const env = {
      isSecureContext: true,
      FileSystemFileHandle: FakeFileSystemFileHandle,
      navigator: {
        userAgent: platform,
        storage: { async getDirectory() { return {}; } }
      }
    };
    assert.equal(getReceiveCapability(env).mode, "opfs", `${platform} should use OPFS when exposed`);
  }
});

test("plain HTTP LAN clients use the bounded fallback on every operating system", () => {
  for (const platform of ["Windows", "Android", "macOS", "iOS", "Linux"]) {
    const env = {
      isSecureContext: false,
      navigator: { userAgent: platform, storage: { async getDirectory() { return {}; } } },
      async showSaveFilePicker() {}
    };
    assert.equal(getReceiveCapability(env).mode, "memory", `${platform} HTTP should not expose disk APIs`);
  }
});
