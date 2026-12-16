export type GdacsRecord = {
  id: string;
  title: string;
  description: string | null;
  link: string;
  publishedAt: string | null;
  eventType: string | null;
  eventId: string | null;
  episodeId: string | null;
  alertLevel: string | null;
  country: string | null;
  severity: string | null;
  severityText: string | null;
  severityUnit: string | null;
  coordinates: { latitude: number; longitude: number } | null;
};

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function tagValue(item: string, tag: string): string {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = item.match(new RegExp("<" + escaped + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + escaped + ">", "i"));
  if (!match) return "";
  return decodeXml(match[1]).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function safeGdacsLink(value: string): string | null {
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") ||
        (url.hostname !== "gdacs.org" && !url.hostname.endsWith(".gdacs.org"))) return null;
    url.protocol = "https:";
    return url.toString();
  } catch {
    return null;
  }
}

export function parseGdacsRss(xml: string): { records: GdacsRecord[]; rejected: number; total: number } {
  if (typeof xml !== "string" || !/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) {
    throw new Error("GDACS_INVALID_RSS");
  }
  const items = Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi))
    .slice(0, 100)
    .map(match => match[1]);
  const records: GdacsRecord[] = [];
  const seen = new Set<string>();
  let rejected = 0;

  for (const item of items) {
    const title = tagValue(item, "title").slice(0, 500);
    const link = safeGdacsLink(tagValue(item, "link"));
    const guid = tagValue(item, "guid");
    const eventType = tagValue(item, "gdacs:eventtype") || null;
    const eventId = tagValue(item, "gdacs:eventid") || null;
    const episodeId = tagValue(item, "gdacs:episodeid") || null;
    const stableId = eventId
      ? "gdacs:" + (eventType || "event") + ":" + eventId + ":" + (episodeId || "current")
      : "gdacs:" + encodeURIComponent(guid || link || title);
    const published = tagValue(item, "pubDate");
    const publishedMs = published ? Date.parse(published) : NaN;
    const point = tagValue(item, "georss:point").split(/\s+/).map(Number);
    const coordinates = point.length >= 2 &&
      Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
      Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180
      ? { latitude: point[0], longitude: point[1] }
      : null;

    if (!title || !link || !stableId || seen.has(stableId)) {
      rejected++;
      continue;
    }
    seen.add(stableId);
    records.push({
      id: stableId,
      title,
      description: tagValue(item, "description").slice(0, 2000) || null,
      link,
      publishedAt: Number.isFinite(publishedMs) ? new Date(publishedMs).toISOString() : null,
      eventType,
      eventId,
      episodeId,
      alertLevel: tagValue(item, "gdacs:alertlevel") || null,
      country: tagValue(item, "gdacs:country") || null,
      severity: tagValue(item, "gdacs:severity") || null,
      severityText: tagValue(item, "gdacs:severitytext") || null,
      severityUnit: tagValue(item, "gdacs:severityunit") || null,
      coordinates
    });
  }

  return { records, rejected, total: items.length };
}
