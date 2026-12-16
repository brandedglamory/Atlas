import assert from "node:assert/strict";
import test from "node:test";
import { parseGoogleNewsRss, parseNewsRss } from "./google-news-rss.ts";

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

test("parses trusted BBC World RSS with publisher attribution and host allowlisting", () => {
  const bbc = `<?xml version="1.0"?><rss><channel><item>
    <title>BBC World report</title>
    <link>https://www.bbc.com/news/world-123</link>
    <guid>bbc-123</guid>
    <pubDate>Wed, 16 Dec 2026 01:40:00 GMT</pubDate>
    <description>Verified BBC summary</description>
  </item></channel></rss>`;
  const parsed = parseNewsRss(bbc, "BBC News RSS", ["bbc.com", "bbc.co.uk", "bbci.co.uk"]);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].domain, "BBC News RSS");
  assert.equal(parsed.records[0].url, "https://www.bbc.com/news/world-123");
  assert.equal(parsed.records[0].published, "2026-12-16T01:40:00.000Z");
  const rejected = parseNewsRss(bbc.replace("www.bbc.com", "example.com"), "BBC News RSS", ["bbc.com", "bbc.co.uk", "bbci.co.uk"]);
  assert.equal(rejected.records.length, 0);
  assert.equal(rejected.rejected, 1);
});

test("accepts valid empty feeds and rejects malformed RSS", () => {
  assert.deepEqual(parseGoogleNewsRss("<rss><channel></channel></rss>"), { records: [], rejected: 0, total: 0 });
  assert.throws(() => parseGoogleNewsRss("<html>not RSS</html>"), /GOOGLE_NEWS_INVALID_RSS/);
});
