import assert from "node:assert/strict";
import test from "node:test";
import { parseGdacsRss } from "./gdacs-rss.ts";

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:georss="http://www.georss.org/georss" xmlns:gdacs="http://www.gdacs.org">
  <channel>
    <title>GDACS 24-hour alerts</title>
    <item>
      <title>Flood in Example Region</title>
      <link>https://www.gdacs.org/report.aspx?eventid=123&amp;eventtype=FL</link>
      <guid>https://www.gdacs.org/report.aspx?eventid=123</guid>
      <pubDate>Wed, 16 Dec 2026 01:40:00 GMT</pubDate>
      <description><![CDATA[<p>Verified alert details.</p>]]></description>
      <georss:point>-25.7 28.2</georss:point>
      <gdacs:eventtype>FL</gdacs:eventtype>
      <gdacs:eventid>123</gdacs:eventid>
      <gdacs:episodeid>456</gdacs:episodeid>
      <gdacs:alertlevel>Orange</gdacs:alertlevel>
      <gdacs:country>South Africa</gdacs:country>
      <gdacs:severity>High</gdacs:severity>
      <gdacs:severitytext>Moderate</gdacs:severitytext>
      <gdacs:severityunit>people</gdacs:severityunit>
    </item>
    <item>
      <title>Malformed item</title>
      <guid>missing-link</guid>
    </item>
  </channel>
</rss>`;

test("parses GDACS RSS metadata, provenance and GeoRSS coordinates", () => {
  const parsed = parseGdacsRss(feed);
  assert.equal(parsed.total, 2);
  assert.equal(parsed.rejected, 1);
  assert.equal(parsed.records.length, 1);
  const event = parsed.records[0];
  assert.equal(event.id, "gdacs:FL:123:456");
  assert.equal(event.title, "Flood in Example Region");
  assert.equal(event.link, "https://www.gdacs.org/report.aspx?eventid=123&eventtype=FL");
  assert.equal(event.alertLevel, "Orange");
  assert.equal(event.country, "South Africa");
  assert.deepEqual(event.coordinates, { latitude: -25.7, longitude: 28.2 });
  assert.equal(event.description, "Verified alert details.");
  assert.equal(event.publishedAt, "2026-12-16T01:40:00.000Z");
});

test("accepts a valid empty GDACS feed without fabricating events", () => {
  const parsed = parseGdacsRss('<?xml version="1.0"?><rss><channel></channel></rss>');
  assert.deepEqual(parsed, { records: [], rejected: 0, total: 0 });
});

test("normalizes legacy HTTP GDACS report links to HTTPS", () => {
  const legacyHttp = feed.replace("https://www.gdacs.org/report.aspx", "http://www.gdacs.org/report.aspx");
  const parsed = parseGdacsRss(legacyHttp);
  assert.equal(parsed.records[0].link.startsWith("https://www.gdacs.org/"), true);
});

test("rejects malformed feeds and non-GDACS links", () => {
  assert.throws(() => parseGdacsRss("<html>not an RSS feed</html>"), /GDACS_INVALID_RSS/);
  const badLink = feed.replace("https://www.gdacs.org/report.aspx?eventid=123&amp;eventtype=FL", "https://example.com/report");
  const parsed = parseGdacsRss(badLink);
  assert.equal(parsed.records.length, 0);
  assert.equal(parsed.rejected, 2);
});
