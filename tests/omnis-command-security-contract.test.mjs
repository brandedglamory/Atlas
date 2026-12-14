import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../apps/web/omnis-command/index.html", import.meta.url), "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(match, "ATLAS OMNIS Command must contain its application script");
const script = match[1];

test("integrated OMNIS Command inline JavaScript parses", () => {
  assert.doesNotThrow(() => new vm.Script(script));
});

test("ATLAS host origin allowlist defaults empty and blocks unapproved credential destinations", () => {
  assert.match(html, /name="atlas-omnis-allowed-origins" content=""/);
  assert.match(script, /approvedTenantOrigins=new Set/);
  assert.match(script, /value==='self'\)return location\.origin/);
  assert.match(script, /credential&&!approvedTenantOrigins\.has\(u\.origin\)/);
  assert.match(script, /Credentials may be sent only to an OMNIS origin approved by the ATLAS host/);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
});

test("tenant credentials remain endpoint-bound and stale requests are rejected", () => {
  assert.match(script, /tenantBase:''/);
  assert.match(script, /state\.tenantBase=state\.base\.trim\(\)/);
  assert.match(script, /state\.tenantBase!==state\.base\.trim\(\)/);
  assert.match(script, /tenantEpoch:0/);
  assert.match(script, /const tenantEpoch=tenant\?state\.tenantEpoch:null/);
  assert.match(script, /if\(tenant&&tenantEpoch!==state\.tenantEpoch\)throw Error/);
});

test("credentialed requests omit cookies and reject redirects", () => {
  assert.match(script, /credentials:'omit'/);
  assert.match(script, /redirect:'error'/);
  assert.match(script, /function secure\(url,credential\)/);
});

test("disconnect clears credentials, tenant state and source drafts", () => {
  assert.match(script, /function clearTenant\(\)\{state\.tenantEpoch\+=1;state\.tenantToken='';state\.tenantId='';state\.tenantBase='';state\.permissions=\[\];state\.identity=null/);
  assert.match(script, /clearAnalysisDraft\(\)/);
});

test("tenant credentials are never written to browser storage", () => {
  assert.doesNotMatch(script, /(?:localStorage|sessionStorage)\s*\./);
});

test("operator-controlled code analysis is bounded and never executes submitted source", () => {
  assert.match(script, /new TextEncoder\(\)\.encode\(code\)\.length/);
  assert.match(script, /bytes>65536/);
  assert.match(script, /source_executed!==false/);
  assert.match(script, /source_modified!==false/);
  assert.doesNotMatch(script, /\.innerHTML\s*=/);
});

test("the integrated operator console has no third-party script dependencies", () => {
  assert.doesNotMatch(html, /<script[^>]+src=/i);
});
