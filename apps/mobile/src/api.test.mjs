import { expect, test } from "bun:test";
import { ApiError, apiConfigured, apiGet } from "./api.ts";

test("mobile API client enforces the staging-only read contract", async () => {
  expect(apiConfigured()).toBe(true);

  const originalFetch = globalThis.fetch;
  const requests = [];

  globalThis.fetch = async (input, init = {}) => {
    requests.push({
      url: String(input),
      method: init.method ?? "GET",
      accept: new Headers(init.headers).get("Accept"),
    });
    return new Response(JSON.stringify({ status: "ok" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const health = await apiGet("/api/system/health");
    expect(health.status).toBe("ok");
    expect(requests).toHaveLength(1);
    expect(new URL(requests[0].url).origin).toBe(
      "https://atlas-api-staging.brandedglamory-atlas.workers.dev",
    );
    expect(new URL(requests[0].url).pathname).toBe("/api/system/health");
    expect(requests[0].method).toBe("GET");
    expect(requests[0].accept).toBe("application/json");

    await apiGet("/api/intelligence/news?q=world");
    await apiGet("/api/intelligence/weather?lat=-33.9&lon=18.4");
    expect(requests).toHaveLength(3);

    const rejectedPaths = [
      "https://example.com/api/system/health",
      "//example.com/api/system/health",
      "/api/admin/users",
      "/api/intelligence/news/other",
    ];

    for (const path of rejectedPaths) {
      await expect(apiGet(path)).rejects.toBeInstanceOf(ApiError);
    }
    expect(requests).toHaveLength(3);

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "unavailable" }), { status: 503 });

    await expect(apiGet("/healthz")).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});



test("mobile API client forwards request cancellation to fetch", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  let receivedSignal;

  globalThis.fetch = async (_input, init = {}) => {
    receivedSignal = init.signal;
    return new Response(JSON.stringify({ status: "ok" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    await apiGet("/api/system/health", controller.signal);
    expect(receivedSignal).toBe(controller.signal);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("knowledge graph path is approved and retains its bounded query", async () => {
  const originalFetch = globalThis.fetch;
  let requested = "";
  globalThis.fetch = async (input) => {
    requested = String(input);
    return new Response(JSON.stringify({ items: [], edges: [] }), { status: 200 });
  };
  try {
    await apiGet("/api/knowledge/graph?limit=25");
    expect(requested).toContain("/api/knowledge/graph?limit=25");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
