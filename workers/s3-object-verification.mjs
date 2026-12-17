import { Buffer } from "node:buffer";

export const MAX_BACKUP_OBJECT_BYTES = 256 * 1024 * 1024;

export function assertBackupObjectResponse(object, expectedLength) {
  const length = Number(object?.ContentLength);
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_BACKUP_OBJECT_BYTES) {
    throw new Error("Backup object has a missing, invalid or oversized content length");
  }
  if (expectedLength !== undefined && length !== expectedLength) {
    throw new Error("Backup object content length does not match the uploaded payload");
  }
  const metadata = object?.Metadata || {};
  if (metadata["atlas-encryption"] !== "AES-256-GCM" ||
      metadata["atlas-format"] !== "ATLAS-DB-JSON-SNAPSHOT") {
    throw new Error("Backup object metadata is missing or invalid");
  }
  if (object?.ServerSideEncryption !== "AES256") {
    throw new Error("Backup object server-side encryption was not confirmed");
  }
  return length;
}

export async function readBoundedObjectBody(body, maxBytes = MAX_BACKUP_OBJECT_BYTES, expectedLength) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_BACKUP_OBJECT_BYTES) {
    throw new TypeError("A valid backup object size limit is required");
  }
  if (!body) throw new Error("Backup object body is missing");

  const stream = typeof body.transformToWebStream === "function"
    ? body.transformToWebStream()
    : body;
  const chunks = [];
  let total = 0;
  const append = chunk => {
    const bytes = Buffer.from(chunk);
    total += bytes.byteLength;
    if (total > maxBytes) throw new Error("Backup object exceeds configured maximum size");
    chunks.push(bytes);
  };

  if (typeof stream.getReader === "function") {
    const reader = stream.getReader();
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        append(result.value);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally {
      try { reader.releaseLock(); } catch {}
    }
  } else if (typeof stream[Symbol.asyncIterator] === "function") {
    for await (const chunk of stream) append(chunk);
  } else {
    throw new Error("Backup object body does not expose a supported streaming interface");
  }

  if (expectedLength !== undefined && total !== expectedLength) {
    throw new Error("Backup object stream length does not match its declared content length");
  }
  return Buffer.concat(chunks, total);
}
