import test from "node:test";
import assert from "node:assert/strict";
import { pruneExpiredObjectVersions } from "./s3-version-retention.mjs";

class ListObjectVersionsCommand {
  constructor(input) { this.input = input; }
}
class DeleteObjectsCommand {
  constructor(input) { this.input = input; }
}

const NOW = Date.parse("2026-12-14T18:00:00.000Z");
const oldDate = new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString();
const newDate = new Date(NOW - 2 * 24 * 60 * 60 * 1000).toISOString();

test("retention deletes only expired versions under the configured prefix and paginates", async () => {
  const calls = [];
  const pages = [
    {
      Versions: [
        { Key: "atlas/db/old.json.gz", VersionId: "old-v1", LastModified: oldDate },
        { Key: "atlas/db/new.json.gz", VersionId: "new-v1", LastModified: newDate },
        { Key: "other/old.json.gz", VersionId: "other-v1", LastModified: oldDate },
        { Key: "atlas/db/no-version.json.gz", LastModified: oldDate },
      ],
      IsTruncated: true,
      NextKeyMarker: "atlas/db/new.json.gz",
      NextVersionIdMarker: "new-v1",
    },
    {
      Versions: [
        { Key: "atlas/db/older.json.gz", VersionId: "old-v2", LastModified: oldDate },
      ],
      IsTruncated: false,
    },
  ];
  const client = {
    async send(command) {
      calls.push(command);
      if (command instanceof ListObjectVersionsCommand) return pages.shift();
      if (command instanceof DeleteObjectsCommand) return {};
      throw new Error("Unexpected command");
    },
  };

  const result = await pruneExpiredObjectVersions({
    client,
    bucket: "atlas-staging-objects",
    prefix: "atlas/db/",
    ListObjectVersionsCommand,
    DeleteObjectsCommand,
    now: NOW,
    retentionDays: 30,
  });

  assert.deepEqual(result, { listedVersions: 5, deletedVersions: 2 });
  const listings = calls.filter((call) => call instanceof ListObjectVersionsCommand);
  assert.equal(listings.length, 2);
  assert.equal(listings[0].input.Prefix, "atlas/db/");
  assert.equal(listings[1].input.KeyMarker, "atlas/db/new.json.gz");
  assert.equal(listings[1].input.VersionIdMarker, "new-v1");
  const deletions = calls.filter((call) => call instanceof DeleteObjectsCommand);
  assert.deepEqual(deletions.map((call) => call.input.Delete.Objects), [
    [{ Key: "atlas/db/old.json.gz", VersionId: "old-v1" }],
    [{ Key: "atlas/db/older.json.gz", VersionId: "old-v2" }],
  ]);
});

test("retention fails closed when B2 reports per-object delete errors", async () => {
  const client = {
    async send(command) {
      if (command instanceof ListObjectVersionsCommand) {
        return {
          Versions: [{ Key: "atlas/db/old.json.gz", VersionId: "v1", LastModified: oldDate }],
          IsTruncated: false,
        };
      }
      return { Errors: [{ Code: "AccessDenied" }] };
    },
  };
  await assert.rejects(
    pruneExpiredObjectVersions({
      client,
      bucket: "atlas-staging-objects",
      prefix: "atlas/db/",
      ListObjectVersionsCommand,
      DeleteObjectsCommand,
      now: NOW,
    }),
    /retention delete returned errors/,
  );
});

test("retention fails closed on a truncated response without a complete cursor", async () => {
  const client = {
    async send() {
      return { Versions: [], IsTruncated: true, NextKeyMarker: "atlas/db/key" };
    },
  };
  await assert.rejects(
    pruneExpiredObjectVersions({
      client,
      bucket: "atlas-staging-objects",
      prefix: "atlas/db/",
      ListObjectVersionsCommand,
      DeleteObjectsCommand,
      now: NOW,
    }),
    /incomplete pagination cursor/,
  );
});
