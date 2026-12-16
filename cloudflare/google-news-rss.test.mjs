import assert from "node:assert/strict";
import test from "node:test";
import { parseGoogleNewsRss } from "./google-news-rss.ts";

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
  <title>Google News</title>
  <item>
    <title>Verified report about a global event</title>
    <link>https://news.google.com/rss/articles/CBMiExample?oc=5</link>
    <guid>https://news.google.com/rss/articles/CBMiExample</guid>
    <pubDate>Wed, 16 Dec 2026 01:40:00 GMT</pubDate>
    <source url="https://www.reuters.com/">Reuters</source>
  </item>
  <item>
    <title>Unsafe link</title>
    <link>http://example.com/story</link>
    <guid>unsafe-1</guid>
  </item>
</channel></rss>`;

test("parses Google News RSS article provenance and publication time", () => {
  const parsed = parseGoogleNewsRss(feed);
  assert.equal(parsed.total, 2);
  assert.equal(parsed.rejected, 1);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].title, "Verified report about a global event");
  assert.equal(parsed.records[0].domain, "Reuters");
  assert.equal(parsed.records[0].publisherUrl, "https://www.reuters.com/");
  assert.equal(parsed.records[0].published, "2026-12-16T01:40:00.000Z");
  assert.equal(parsed.records[0].url, "https://news.google.com/rss/articles/CBMiExample?oc=5");
});

test("accepts valid empty feeds and rejects malformed RSS", () => {
  assert.deepEqual(parseGoogleNewsRss("<rss><channel></channel></rss>"), { records: [], rejected: 0, total: 0 });
  assert.throws(() => parseGoogleNewsRss("<html>not RSS</html>"), /GOOGLE_NEWS_INVALID_RSS/);
});
