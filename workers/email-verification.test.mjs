import test from "node:test";
import assert from "node:assert/strict";
import { sendVerificationEmail } from "./email-verification.mjs";

test("verification email requires configured sender credentials and URL", async () => {
  await assert.rejects(sendVerificationEmail({ to: "a@example.com", token: "x".repeat(40) }), /not configured/);
});

test("verification email sends a one-time URL using the configured HTTPS origin", async () => {
  let captured;
  const result = await sendVerificationEmail({
    to: "analyst@example.com",
    token: "Abcdef0123456789_".repeat(3),
    apiKey: "test-key",
    from: "ATLAS <verify@example.com>",
    publicUrl: "https://atlas.example.com",
    fetchImpl: async (url, options) => {
      captured = { url, options };
      return { ok: true, status: 200 };
    }
  });
  assert.equal(result.accepted, true);
  assert.equal(captured.url, "https://api.resend.com/emails");
  assert.equal(captured.options.headers.authorization, "Bearer test-key");
  const body = JSON.parse(captured.options.body);
  assert.equal(body.to[0], "analyst@example.com");
  assert.match(body.text, /https:\/\/atlas\.example\.com\/verify\?token=/);
});

test("verification email refuses insecure public origins", async () => {
  await assert.rejects(sendVerificationEmail({
    to: "a@example.com", token: "x".repeat(40), apiKey: "k",
    from: "verify@example.com", publicUrl: "http://atlas.example.com",
    fetchImpl: async () => { throw Error("must not call provider"); }
  }), /must be HTTPS/);
});

test("provider rejection is reported without exposing response bodies", async () => {
  await assert.rejects(sendVerificationEmail({
    to: "a@example.com", token: "x".repeat(40), apiKey: "k",
    from: "verify@example.com", publicUrl: "https://atlas.example.com",
    fetchImpl: async () => ({ ok: false, status: 401, text: async () => "secret provider response" })
  }), error => error.message.includes("HTTP 401") && !error.message.includes("secret"));
});

test("email provider endpoint cannot be redirected to an arbitrary HTTPS host", async () => {
  await assert.rejects(sendVerificationEmail({
    to: "a@example.com", token: "x".repeat(40), apiKey: "k",
    from: "verify@example.com", publicUrl: "https://atlas.example.com",
    apiUrl: "https://attacker.example/collect",
    fetchImpl: async () => { throw Error("must not call endpoint"); }
  }), /not approved/);
});
