import test from "node:test";
import assert from "node:assert/strict";
import { createBoundedTtlCache } from "../src/bounded-cache.mjs";

test("cache expires values after their TTL", async () => {
  let now = 100;
  let loads = 0;
  const cached = createBoundedTtlCache({ maxEntries: 2, now: () => now });
  const load = async () => ++loads;

  assert.equal(await cached("key", 10, load), 1);
  assert.equal(await cached("key", 10, load), 1);
  now = 111;
  assert.equal(await cached("key", 10, load), 2);
  assert.equal(loads, 2);
});

test("cache evicts least-recently-used entries at its size limit", async () => {
  const cached = createBoundedTtlCache({ maxEntries: 2 });
  let loads = 0;
  const load = async () => ++loads;

  await cached("a", 60_000, load);
  await cached("b", 60_000, load);
  await cached("a", 60_000, load); // a becomes most recently used
  await cached("c", 60_000, load); // b is evicted
  assert.equal(await cached("a", 60_000, load), 1);
  assert.equal(await cached("b", 60_000, load), 4);
  assert.equal(loads, 4);
});

test("concurrent identical misses share one upstream request", async () => {
  const cached = createBoundedTtlCache();
  let loads = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const loader = async () => { loads++; await gate; return { ok: true }; };

  const first = cached("same", 1000, loader);
  const second = cached("same", 1000, loader);
  await Promise.resolve();
  assert.equal(loads, 1);
  release();
  assert.deepEqual(await first, { ok: true });
  assert.deepEqual(await second, { ok: true });
});

test("failed upstream requests are not cached", async () => {
  const cached = createBoundedTtlCache();
  let loads = 0;
  await assert.rejects(cached("failure", 1000, async () => {
    loads++;
    throw new Error("upstream unavailable");
  }), /upstream unavailable/);
  assert.equal(await cached("failure", 1000, async () => ++loads), 2);
  assert.equal(loads, 2);
});

test("in-flight requests are capped independently of completed cache entries", async () => {
  const cached = createBoundedTtlCache({ maxEntries: 2, maxPending: 1 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const first = cached("first", 1000, async () => { await gate; return 1; });
  await Promise.resolve();
  await assert.rejects(cached("second", 1000, async () => 2), /concurrent capacity/);
  release();
  assert.equal(await first, 1);
});
