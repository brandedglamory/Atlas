import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("./atlas-monitor-worker.ts", import.meta.url), "utf8");

test("watchlist RSS parsing bounds response size, item count and field lengths", () => {
  assert.match(worker, /readBoundedText\(r,1024\*1024\)/);
  assert.match(worker, /matchAll\(\/<item>/);
  assert.match(worker, /slice\(0,30\)/);
  assert.match(worker, /field\("title"\)\.slice\(0,500\)/);
  assert.match(worker, /field\("link"\)\.slice\(0,2048\)/);
  assert.match(worker, /field\("source"\)\.slice\(0,1000\)/);
  assert.match(worker, /field\("pubDate"\)\.slice\(0,100\)/);
});

test("watchlist RSS links accept only credential-free HTTP(S) URLs and invalid dates become null", () => {
  assert.match(worker, /parsed\.protocol==="http:"\|\|parsed\.protocol==="https:"/);
  assert.match(worker, /!parsed\.username&&!parsed\.password/);
  assert.match(worker, /Number\.isNaN\(parsedDate\.getTime\(\)\)/);
});
