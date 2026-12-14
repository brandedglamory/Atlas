import test from "node:test";
import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const root = "../apps/web/omnigpt-web/";

test("ATLAS OmniGPT client pins tenant credentials to build-approved HTTPS origins", async () => {
  const api = await readFile(new URL(root + "src/services/api.js", import.meta.url), "utf8");
  const app = await readFile(new URL(root + "src/App.jsx", import.meta.url), "utf8");
  const entry = await readFile(new URL(root + "src/main.jsx", import.meta.url), "utf8");
  const readme = await readFile(new URL(root + "README.md", import.meta.url), "utf8");

  assert.match(api, /VITE_OMNIS_ALLOWED_ORIGINS/);
  assert.match(api, /allowedOrigins\.includes\(parsedBaseUrl\.origin\)/);
  assert.match(api, /parsedBaseUrl\.protocol !== 'https:'/);
  assert.match(api, /identityVerified: false/);
  assert.match(api, /connection\.identityVerified = true/);
  assert.match(api, /Verify the approved OMNIS tenant connection before sending messages/);
  assert.match(api, /withCredentials: false/);
  assert.match(api, /omnis_live_/);
  assert.match(api, /typeof identity\?\.tenant_id !== 'string'/);
  assert.doesNotMatch(api + app, /localStorage\.(setItem|getItem)|sessionStorage\.(setItem|getItem)|document\.cookie\s*=|OPENAI_API_KEY|VITE_OPENAI/);
  assert.match(entry, /import App from ["']\.\/App\.jsx["']/);
  assert.match(readme, /VITE_OMNIS_ALLOWED_ORIGINS.*mandatory/);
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
