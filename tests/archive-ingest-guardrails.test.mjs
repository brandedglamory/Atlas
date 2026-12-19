import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
const helper = await readFile(new URL("../src/archive-ingest.mjs", import.meta.url), "utf8");

test("archive ingest delegates persistence to a separate database capability", () => {
  assert.match(app, /ATLAS_ARCHIVE_DATABASE_URL/);
  assert.match(app, /persistArchiveBatch\(archiveSql,me\.id,items,b\.items\.length\)/);
  assert.match(app, /if\(!archiveSql\)return Response\.json\(\{error:"Archive ingestion capability is not configured"\},\{status:503,headers\}\)/);
  assert.match(app, /session_user AS login,current_user AS active_role,current_database\(\) AS database/);
  assert.match(app, /active_role!=="atlas_ingest_writer"/);
  assert.doesNotMatch(app, /persistArchiveBatch\(sql,me\.id/);
});

test("archive writes assume the ingestion capability and set tenant audit context transaction-locally", () => {
  assert.match(helper, /return sql\.begin\(async tx =>/);
  assert.match(helper, /SET LOCAL ROLE atlas_ingest_writer/);
  assert.match(helper, /set_config\('atlas\.user_id',\$1,true\)/);
  assert.match(helper, /INSERT INTO audit_events/);
});
