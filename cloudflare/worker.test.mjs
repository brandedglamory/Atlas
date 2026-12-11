import { test, describe, beforeEach, afterEach } from "bun:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import edge from "./worker.ts";

const ORIGIN = "https://atlas-command-centre-production-1a1a37f6.up.railway.app";

describe("ATLAS Cloudflare staging gateway", () => {
  let originalFetch;
  let originalLog;
  let originalError;
  beforeEach(() => { originalFetch = globalThis.fetch; originalLog = console.log; originalError = console.error; });
  afterEach(() => { globalThis.fetch = originalFetch; console.log = originalLog; console.error = originalError; });

  test("local edge health reports only edge process readiness", async () => {
    const response = await edge.fetch(new Request("https://edge.example/_edge/health"), {});
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json().then(({ status, service }) => ({ status, service })), {
      status: "edge-ready", service: "ATLAS staging gateway"
    });
  });

  test("unsupported methods and protocol upgrades are rejected", async () => {
    const method = await edge.fetch({ url: "https://edge.example/api/test", method: "TRACE", headers: new Headers(), body: null }, { ATLAS_ORIGIN: ORIGIN });
    assert.equal(method.status, 405);
    const upgrade = await edge.fetch(new Request("https://edge.example/api/test", { headers: { upgrade: "websocket" } }), { ATLAS_ORIGIN: ORIGIN });
    assert.equal(upgrade.status, 426);
  });

  test("only the fixed approved HTTPS origin is accepted", async () => {
    for (const origin of [
      "http://atlas-command-centre-production-1a1a37f6.up.railway.app",
      "https://attacker.example",
      "https://user:pass@atlas-command-centre-production-1a1a37f6.up.railway.app",
      "https://atlas-command-centre-production-1a1a37f6.up.railway.app:8443",
      "https://atlas-command-centre-production-1a1a37f6.up.railway.app/other"
    ]) {
      const response = await edge.fetch(new Request("https://edge.example/api/test"), { ATLAS_ORIGIN: origin });
      assert.equal(response.status, 503, origin);
    }
  });

  test("proxy pins upstream, preserves session cookies and strips hop-by-hop headers", async () => {
    let captured;
    const logs = [];
    console.log = value => logs.push(String(value));
    globalThis.fetch = async (request, init) => {
      captured = { url: request.url, headers: request.headers, cf: init.cf };
      return new Response("ok", { status: 200, headers: { "content-type": "text/plain" } });
    };
    const response = await edge.fetch(new Request("https://edge.example/api/auth/me?private=1", {
      headers: {
        cookie: "atlas_session=secret",
        connection: "x-remove, keep-alive",
        "x-remove": "remove-me",
        authorization: "Bearer test-secret"
      }
    }), { ATLAS_ORIGIN: ORIGIN });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "ok");
    assert.equal(captured.url, ORIGIN + "/api/auth/me?private=1");
    assert.equal(captured.headers.get("cookie"), "atlas_session=secret");
    assert.equal(captured.headers.get("authorization"), "Bearer test-secret");
    assert.equal(captured.headers.has("connection"), false);
    assert.equal(captured.headers.has("x-remove"), false);
    assert.equal(captured.headers.get("x-forwarded-proto"), "https");
    assert.equal(captured.headers.get("x-forwarded-host"), "edge.example");
    assert.deepEqual(captured.cf, { cacheTtl: 0, cacheEverything: false });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.ok(response.headers.get("x-atlas-edge-request-id"));
    assert.equal(response.headers.get("x-frame-options"), "DENY");
    const log = JSON.parse(logs[0]);
    assert.equal(log.path, "/api/auth/me");
    assert.equal(JSON.stringify(log).includes("secret"), false);
    assert.equal(JSON.stringify(log).includes("private=1"), false);
  });

  test("same-origin redirects are rewritten to the edge hostname", async () => {
    globalThis.fetch = async () => new Response(null, {
      status: 302,
      headers: { location: ORIGIN + "/login?next=%2Fdashboard" }
    });
    const response = await edge.fetch(new Request("https://edge.example/private"), { ATLAS_ORIGIN: ORIGIN });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "https://edge.example/login?next=%2Fdashboard");
  });

  test("declared request bodies over 2 MiB are rejected before upstream fetch", async () => {
    let called = false;
    globalThis.fetch = async () => { called = true; return new Response("unexpected"); };
    const response = await edge.fetch({
      url: "https://edge.example/api/upload",
      method: "POST",
      headers: new Headers({ "content-length": String(2 * 1024 * 1024 + 1) }),
      body: null
    }, { ATLAS_ORIGIN: ORIGIN });
    assert.equal(response.status, 413);
    assert.equal(called, false);
  });

  test("Wrangler config remains private, pinned and fully observable", async () => {
    const config = JSON.parse(await readFile(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
    assert.equal(config.name, "atlas-edge-staging");
    assert.equal(config.workers_dev, false);
    assert.equal(config.vars.ATLAS_ORIGIN, ORIGIN);
    assert.equal(config.routes, undefined);
    assert.equal(config.custom_domains, undefined);
    assert.equal(config.observability.enabled, true);
    assert.equal(config.observability.logs.enabled, true);
    assert.equal(config.observability.logs.head_sampling_rate, 1);
    assert.equal(config.observability.traces.enabled, true);
    assert.equal(config.observability.traces.head_sampling_rate, 0.1);
  });

  test("streamed request bodies are capped at 2 MiB", async () => {
    globalThis.fetch = async request => {
      await request.arrayBuffer();
      return new Response("unexpected");
    };
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(2 * 1024 * 1024 + 1));
        controller.close();
      }
    });
    const request = new Request("https://edge.example/api/upload", {
      method: "POST",
      body,
      duplex: "half"
    });
    const response = await edge.fetch(request, { ATLAS_ORIGIN: ORIGIN });
    assert.equal(response.status, 413);
  });

  test("upstream failures return a generic 502 and no sensitive log fields", async () => {
    const logs = [];
    console.error = value => logs.push(String(value));
    globalThis.fetch = async () => { throw new Error("upstream credential=secret"); };
    const response = await edge.fetch(new Request("https://edge.example/api/private?token=secret"), { ATLAS_ORIGIN: ORIGIN });
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "ATLAS upstream is unavailable");
    assert.equal(logs.join("").includes("secret"), false);
  });
});
