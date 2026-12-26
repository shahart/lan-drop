export const MAX_BUFFERED_RECEIVE_BYTES = 128 * 1024 * 1024;

export function safeFilename(name) {
  return String(name || "download")
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .slice(0, 240) || "download";
}

export function getReceiveCapability(env = globalThis) {
  // OPFS can exist in a browser before its writable-file-stream API does.
  // Check the actual writer API too, so older WebKit versions do not get
  // offered a large-file path that will fail after the receiver approves.
  const canWriteFiles = typeof env.FileSystemFileHandle?.prototype?.createWritable === "function";
  if (env.isSecureContext && canWriteFiles && typeof env.showSaveFilePicker === "function") {
    return {
      mode: "direct",
      description: "Large-file mode: choose a destination; incoming chunks are written directly to that file."
    };
  }
  if (env.isSecureContext && canWriteFiles && typeof env.navigator?.storage?.getDirectory === "function") {
    return {
      mode: "opfs",
      description: "Large-file mode: incoming chunks are written to temporary browser storage. Save/share the file after receipt."
    };
  }
  return {
    mode: "memory",
    description: `Disk-backed receiving is unavailable in this browser context. Files over ${MAX_BUFFERED_RECEIVE_BYTES / (1024 * 1024)} MiB are disabled. Use a trusted HTTPS URL and a browser that supports the File System Access API or OPFS for large files.`
  };
}

export async function createReceiveSink(metadata, env = globalThis) {
  const capability = getReceiveCapability(env);

  if (capability.mode === "direct") {
    const handle = await env.showSaveFilePicker({ suggestedName: safeFilename(metadata.name) });
    let writable = await handle.createWritable();
    let position = 0;
    return {
      mode: "direct",
      async write(chunk) { await writable.write(chunk); position += chunk.byteLength; },
      async checkpoint() {
        await writable.close();
        writable = await handle.createWritable({ keepExistingData: true });
        await writable.seek(position);
      },
      async truncate(offset) {
        await writable.close();
        writable = await handle.createWritable({ keepExistingData: true });
        await writable.truncate(offset);
        await writable.seek(offset);
        position = offset;
      },
      async finish() { await writable.close(); return { mode: "direct" }; },
      async abort() { if (typeof writable.abort === "function") await writable.abort().catch(() => {}); }
    };
  }

  if (capability.mode === "opfs") {
    const storage = env.navigator.storage;
    if (typeof storage.estimate === "function") {
      const estimate = await storage.estimate();
      if (Number.isFinite(estimate.quota) && Number.isFinite(estimate.usage)) {
        const available = Math.max(0, estimate.quota - estimate.usage);
        if (metadata.size > available * 0.9) {
          throw new Error(`Not enough browser storage. About ${formatStorageBytes(available)} is available.`);
        }
      }
    }

    const root = await storage.getDirectory();
    const workspace = await root.getDirectoryHandle("lan-drop-received", { create: true });
    const transferDirectoryName = String(metadata.id).replace(/[^a-zA-Z0-9-]/g, "") || crypto.randomUUID();
    const transferDirectory = await workspace.getDirectoryHandle(transferDirectoryName, { create: true });
    const fileName = safeFilename(metadata.name);
    const handle = await transferDirectory.getFileHandle(fileName, { create: true });
    let writable = await handle.createWritable();
    let position = 0;
    const removeTemporaryDirectory = async () => {
      await workspace.removeEntry(transferDirectoryName, { recursive: true }).catch(async () => {
        await transferDirectory.removeEntry(fileName).catch(() => {});
      });
    };
    return {
      mode: "opfs",
      async write(chunk) { await writable.write(chunk); position += chunk.byteLength; },
      async checkpoint() {
        await writable.close();
        writable = await handle.createWritable({ keepExistingData: true });
        await writable.seek(position);
      },
      async truncate(offset) {
        await writable.close();
        writable = await handle.createWritable({ keepExistingData: true });
        await writable.truncate(offset);
        await writable.seek(offset);
        position = offset;
      },
      async finish() {
        await writable.close();
        const file = await handle.getFile();
        return { mode: "opfs", file, cleanup: removeTemporaryDirectory };
      },
      async abort() {
        if (typeof writable.abort === "function") await writable.abort().catch(() => {});
        await removeTemporaryDirectory();
      }
    };
  }

  let parts = [];
  let bufferedBytes = 0;
  return {
    mode: "memory",
    async write(chunk) { const copy = new Uint8Array(chunk); parts.push(copy); bufferedBytes += copy.byteLength; },
    async checkpoint() {},
    async truncate(offset) {
      let remaining = offset;
      const kept = [];
      for (const part of parts) {
        if (remaining <= 0) break;
        const length = Math.min(part.byteLength, remaining);
        kept.push(length === part.byteLength ? part : part.slice(0, length));
        remaining -= length;
      }
      parts = kept;
      bufferedBytes = offset;
    },
    async finish() {
      const BlobType = env.Blob || Blob;
      return { mode: "memory", blob: new BlobType(parts, { type: metadata.mime || "application/octet-stream" }) };
    },
    async abort() { parts.length = 0; bufferedBytes = 0; }
  };
}

function formatStorageBytes(bytes) {
  if (bytes < 1024 ** 2) return `${Math.floor(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
