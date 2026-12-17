const DAY_MS = 24 * 60 * 60 * 1000;

export async function pruneExpiredObjectVersions({
  client,
  bucket,
  prefix,
  ListObjectVersionsCommand,
  DeleteObjectsCommand,
  now = Date.now(),
  retentionDays = 30,
}) {
  if (!client || !bucket || !prefix || !ListObjectVersionsCommand || !DeleteObjectsCommand) {
    throw new TypeError("Incomplete object-version retention configuration");
  }
  if (!Number.isFinite(now) || !Number.isFinite(retentionDays) || retentionDays < 1) {
    throw new TypeError("Invalid object-version retention window");
  }

  const cutoff = now - retentionDays * DAY_MS;
  let keyMarker;
  let versionIdMarker;
  let listedVersions = 0;
  let deletedVersions = 0;
  const seenCursors = new Set();

  while (true) {
    const page = await client.send(new ListObjectVersionsCommand({
      Bucket: bucket,
      Prefix: prefix,
      MaxKeys: 1000,
      ...(keyMarker ? { KeyMarker: keyMarker } : {}),
      ...(versionIdMarker ? { VersionIdMarker: versionIdMarker } : {}),
    }));

    const versions = Array.isArray(page?.Versions) ? page.Versions : [];
    listedVersions += versions.length;

    const expired = versions
      .filter((version) => (
        typeof version?.Key === "string"
        && version.Key.startsWith(prefix)
        && typeof version.VersionId === "string"
        && version.VersionId.length > 0
        && Number.isFinite(Date.parse(version.LastModified))
        && Date.parse(version.LastModified) < cutoff
      ))
      .map(({ Key, VersionId }) => ({ Key, VersionId }));

    if (expired.length > 0) {
      const result = await client.send(new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: expired, Quiet: true },
      }));
      if (Array.isArray(result?.Errors) && result.Errors.length > 0) {
        throw new Error("Object-version retention delete returned errors");
      }
      deletedVersions += expired.length;
    }

    if (page?.IsTruncated !== true) break;

    const nextKey = page.NextKeyMarker;
    const nextVersion = page.NextVersionIdMarker;
    if (typeof nextKey !== "string" || nextKey.length === 0
      || typeof nextVersion !== "string" || nextVersion.length === 0) {
      throw new Error("Object-version listing returned an incomplete pagination cursor");
    }
    const cursor = JSON.stringify([nextKey, nextVersion]);
    if (seenCursors.has(cursor)) {
      throw new Error("Object-version listing repeated a pagination cursor");
    }
    seenCursors.add(cursor);
    keyMarker = nextKey;
    versionIdMarker = nextVersion;
  }

  return { listedVersions, deletedVersions };
}
