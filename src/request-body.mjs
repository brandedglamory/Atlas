export class RequestBodyError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "RequestBodyError";
    this.status = status;
  }
}

export async function readJson(req, maxBytes = 1024 * 1024) {
  const contentType = req.headers.get("content-type") || "";
  if (!/^(application\/json|application\/[^;]+\+json)(?:\s*;|$)/i.test(contentType)) {
    throw new RequestBodyError("Unsupported media type", 415);
  }
  const declared = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new RequestBodyError("Request body too large", 413);
  }
  if (!req.body) throw new RequestBodyError("Request body is required", 400);

  const reader = req.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      total += item.value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new RequestBodyError("Request body too large", 413);
      }
      chunks.push(item.value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError("Request body could not be read", 400);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RequestBodyError("Invalid JSON", 400);
  }
}
