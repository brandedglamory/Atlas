export function createBoundedTtlCache({ maxEntries = 500, maxPending = maxEntries, now = Date.now } = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 1) throw new TypeError("maxEntries must be a positive integer");
  if (!Number.isInteger(maxPending) || maxPending < 1) throw new TypeError("maxPending must be a positive integer");

  const entries = new Map();
  const pending = new Map();

  return async function cached(key, ttlMs, loader) {
    const cacheKey = String(key);
    if (!Number.isFinite(ttlMs) || ttlMs < 0) throw new TypeError("ttlMs must be a non-negative number");
    if (typeof loader !== "function") throw new TypeError("loader must be a function");

    const existing = entries.get(cacheKey);
    if (existing && existing.expiresAt > now()) {
      // Refresh insertion order so eviction is least-recently-used.
      entries.delete(cacheKey);
      entries.set(cacheKey, existing);
      return existing.value;
    }
    if (existing) entries.delete(cacheKey);

    const inFlight = pending.get(cacheKey);
    if (inFlight) return inFlight;
    if (pending.size >= maxPending) throw new Error("Provider cache is at concurrent capacity");

    const request = Promise.resolve()
      .then(loader)
      .then(value => {
        entries.delete(cacheKey);
        entries.set(cacheKey, { value, expiresAt: now() + ttlMs });
        while (entries.size > maxEntries) {
          entries.delete(entries.keys().next().value);
        }
        return value;
      })
      .finally(() => pending.delete(cacheKey));

    pending.set(cacheKey, request);
    return request;
  };
}
