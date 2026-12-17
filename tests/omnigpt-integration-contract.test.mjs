import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { assertApprovedOmnisBaseUrl, normalizeAllowedOrigins } from "../apps/web/omnigpt-web/src/services/origin-policy.mjs";

const root = "../apps/web/omnigpt-web/";

test("ATLAS OmniGPT client pins tenant credentials to build-approved HTTPS origins", async () => {
  const api = await readFile(new URL(root + "src/services/api.js", import.meta.url), "utf8");
  const app = await readFile(new URL(root + "src/App.jsx", import.meta.url), "utf8");
  const entry = await readFile(new URL(root + "src/main.jsx", import.meta.url), "utf8");
  const readme = await readFile(new URL(root + "README.md", import.meta.url), "utf8");
  const indexHtml = await readFile(new URL(root + "index.html", import.meta.url), "utf8");

  assert.match(api, /assertApprovedOmnisBaseUrl/);
  assert.match(api, /VITE_OMNIS_ALLOWED_ORIGINS/);
  assert.match(api, /identityVerified: false/);
  assert.match(api, /connection\.identityVerified = true/);
  assert.match(api, /Verify the approved OMNIS tenant connection before sending messages/);
  assert.match(api, /credentials: 'omit'/);\n  assert.match(api, /redirect: 'error'/);\n  assert.match(api, /referrerPolicy: 'no-referrer'/);\n  assert.doesNotMatch(api, /axios\\.create|withCredentials/);
  assert.match(api, /omnis_live_/);
  assert.match(api, /typeof identity\?\.tenant_id !== 'string'/);
  assert.doesNotMatch(api + app, /localStorage\.(setItem|getItem)|sessionStorage\.(setItem|getItem)|document\.cookie\s*=|OPENAI_API_KEY|VITE_OPENAI/);
  assert.match(entry, /import App from ["']\.\/App\.jsx["']/);
  assert.match(readme, /VITE_OMNIS_ALLOWED_ORIGINS.*mandatory/);
  assert.match(indexHtml, /name="robots" content="noindex, nofollow"/);
  assert.match(indexHtml, /<title>ATLAS · OmniGPT<\/title>/);
});

test("ATLAS OmniGPT copy excludes the incomplete legacy server and persistent client", async () => {
  const packageJson = JSON.parse(await readFile(new URL(root + "package.json", import.meta.url), "utf8"));
  assert.ok(packageJson.dependencies.axios);
  assert.ok(packageJson.dependencies.react);
  assert.ok(packageJson.dependencies["react-dom"]);
  assert.equal(packageJson.dependencies.openai, undefined);
  await assert.rejects(access(new URL(root + "server/src/app.ts", import.meta.url)));
  await assert.rejects(access(new URL(root + "client/src/stores/useChatStore.ts", import.meta.url)));
  await assert.rejects(access(new URL(root + "src/App.tsx", import.meta.url)));
});

test("OmniGPT origin policy accepts only exact approved HTTPS origins", () => {
  assert.deepEqual(
    normalizeAllowedOrigins("https://omnis-staging.example/api, https://omnis-staging.example, http://bad.example, https://user:pass@bad.example"),
    ["https://omnis-staging.example"],
  );
  assert.deepEqual(
    assertApprovedOmnisBaseUrl("https://omnis-staging.example/api/v1/", "https://omnis-staging.example"),
    { baseUrl: "https://omnis-staging.example/api/v1", origin: "https://omnis-staging.example" },
  );
  assert.throws(
    () => assertApprovedOmnisBaseUrl("https://attacker.example/api", "https://omnis-staging.example"),
    /not approved/,
  );
  assert.throws(
    () => assertApprovedOmnisBaseUrl("http://omnis-staging.example", "http://omnis-staging.example"),
    /clean HTTPS/,
  );
  assert.throws(
    () => assertApprovedOmnisBaseUrl("https://user:pass@omnis-staging.example", "https://omnis-staging.example"),
    /clean HTTPS/,
  );
  assert.throws(
    () => assertApprovedOmnisBaseUrl("https://omnis-staging.example?token=leak", "https://omnis-staging.example"),
    /clean HTTPS/,
  );
  assert.throws(
    () => assertApprovedOmnisBaseUrl("https://omnis-staging.example", ""),
    /not approved/,
  );
});
