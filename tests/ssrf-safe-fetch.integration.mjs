import test from "node:test";
import assert from "node:assert/strict";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { requestPinned } from "../workers/ssrf-safe-fetch.mjs";

test("pinned HTTPS request preserves SNI and certificate verification, refuses redirects, and caps responses", { timeout: 15000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-pinned-tls-"));
  const keyPath = join(dir, "key.pem");
  const certPath = join(dir, "cert.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", keyPath, "-out", certPath, "-subj", "/CN=api.example.test",
    "-addext", "subjectAltName=DNS:api.example.test", "-days", "1"
  ], { stdio: "ignore" });
  const key = readFileSync(keyPath);
  const cert = readFileSync(certPath);
  let requests = 0;
  const server = https.createServer({ key, cert }, (req, res) => {
    requests++;
    if (req.url === "/large") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("x".repeat(256)); return;
    }
    if (req.url === "/redirect") {
      res.writeHead(302, { location: "https://other.example.test/" });
      res.end("redirect"); return;
    }
    if (req.url === "/slow") {
      setTimeout(() => { if (!res.destroyed) { res.writeHead(200); res.end("late"); } }, 1500);
      return;
    }
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("pinned-ok");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const target = path => ({
    url: new URL(`https://api.example.test:${port}${path}`),
    addresses: [{ address: "127.0.0.1", family: 4 }]
  });
  try {
    const ok = await requestPinned(target("/health"), { ca: cert, timeoutMs: 2000 });
    assert.equal(ok.statusCode, 200);
    assert.equal(ok.body.toString(), "pinned-ok");

    const redirect = await requestPinned(target("/redirect"), { ca: cert, timeoutMs: 2000 });
    assert.equal(redirect.statusCode, 302);
    assert.equal(requests, 2, "redirect destination must not be requested");

    await assert.rejects(
      requestPinned(target("/large"), { ca: cert, timeoutMs: 2000, maxResponseBytes: 32 }),
      /response exceeded size limit/
    );

    await assert.rejects(
      requestPinned(target("/slow"), { ca: cert, timeoutMs: 200 }),
      /timed out/
    );

    const wrongHost = {
      url: new URL(`https://wrong.example.test:${port}/health`),
      addresses: [{ address: "127.0.0.1", family: 4 }]
    };
    await assert.rejects(
      requestPinned(wrongHost, { ca: cert, timeoutMs: 2000 }),
      /certificate|hostname|altname/i
    );
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
