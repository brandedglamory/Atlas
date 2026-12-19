import test from "node:test";
import assert from "node:assert/strict";
import { persistArchiveBatch } from "../src/archive-ingest.mjs";

function transactionalFake(failAt = Infinity) {
  const committed = [];
  let calls = 0;
  return {
    committed,
    async begin(callback) {
      const pending = [];
      const tx = {
        async unsafe(query, args) {
          calls += 1;
          if (calls === failAt) throw new Error("simulated database write failure");
          pending.push({ query, args });
          return [];
        }
      };
      const result = await callback(tx);
      committed.push(...pending);
      return result;
    }
  };
}

const records = [
  { identifier: "record-1", title: "Record One", provider: "Internet Archive" },
  { identifier: "record-2", title: "Record Two", provider: "Internet Archive" }
];

test("archive records, source edges and audit event commit as one capability-scoped transaction", async () => {
  const db = transactionalFake();
  const stored = await persistArchiveBatch(db, "user-1", records, 2);
  assert.equal(stored, 2);
  assert.equal(db.committed.length, 8);
  assert.match(db.committed[0].query, /SET LOCAL ROLE atlas_archive_writer/);
  assert.match(db.committed[1].query, /set_config\('atlas.user_id'/);
  assert.match(db.committed[2].query, /source:internet-archive/);
  assert.match(db.committed[3].query, /archive_item/);
  assert.match(db.committed[4].query, /knowledge_edges/);
  assert.match(db.committed[7].query, /INSERT INTO audit_events/);
});

test("a mid-batch failure rolls back every archive and audit write", async () => {
  const db = transactionalFake(6);
  await assert.rejects(persistArchiveBatch(db, "user-1", records, 2), /simulated database write failure/);
  assert.equal(db.committed.length, 0);
});

test("an empty accepted batch still records the source and audit atomically", async () => {
  const db = transactionalFake();
  assert.equal(await persistArchiveBatch(db, "user-1", [], 0), 0);
  assert.equal(db.committed.length, 4);
  assert.match(db.committed[0].query, /SET LOCAL ROLE atlas_archive_writer/);
  assert.match(db.committed[3].query, /INSERT INTO audit_events/);
});
