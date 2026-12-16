export type GoogleNewsRecord = {
  id: string;
  title: string;
  url: string;
  domain: string;
  publisherUrl: string | null;
  published: string | null;
  language: string;
  sourceCountry: string | null;
};

function decodeXml(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_match, decimal) => {
      const code = Number(decimal);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}

function tagValue(item: string, tag: string): string {
  const expression = new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i");
  return decodeXml(expression.exec(item)?.[1] || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function parseNewsRss(xml: string, defaultPublisher: string, allowedHosts: string[]): { records: GoogleNewsRecord[]; rejected: number; total: number } {
  if (typeof xml !== "string" || !/<rss\b/i.test(xml) || !/<channel\b/i.test(xml)) {
    throw new Error("GOOGLE_NEWS_INVALID_RSS");
  }
  const items = Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi))
    .slice(0, 50)
    .map(match => match[1]);
  const records: GoogleNewsRecord[] = [];
  const seen = new Set<string>();
  let rejected = 0;

  for (const item of items) {
    const title = tagValue(item, "title").slice(0, 500);
    const link = tagValue(item, "link");
    let safeUrl: string | null = null;
    try {
      const parsed = new URL(link);
      const hostAllowed = allowedHosts.some(host => parsed.hostname === host || parsed.hostname.endsWith("." + host));
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password && hostAllowed) safeUrl = parsed.toString();
    } catch {
      safeUrl = null;
    }
    const guid = tagValue(item, "guid");
    const sourceMatch = /<source\b[^>]*url=["']([^"']+)["'][^>]*>([\s\S]*?)<\/source>/i.exec(item);
    const publisherUrlRaw = sourceMatch ? decodeXml(sourceMatch[1]) : "";
    let publisherUrl: string | null = null;
    try {
      const parsed = new URL(publisherUrlRaw);
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password) publisherUrl = parsed.toString();
    } catch {
      publisherUrl = null;
    }
    const domain = sourceMatch ? decodeXml(sourceMatch[2]).replace(/<[^>]*>/g, " ").trim() : defaultPublisher;
    const publishedRaw = tagValue(item, "pubDate");
    const publishedMs = publishedRaw ? Date.parse(publishedRaw) : NaN;
    const id = "google-news:" + encodeURIComponent(guid || safeUrl || title).slice(0, 360);

    if (!title || !safeUrl || !id || seen.has(id)) {
      rejected++;
      continue;
    }
    seen.add(id);
    records.push({
      id,
      title,
      url: safeUrl,
      domain: domain || "Google News",
      publisherUrl,
      published: Number.isFinite(publishedMs) ? new Date(publishedMs).toISOString() : null,
      language: "English",
      sourceCountry: null
    });
  }
  return { records, rejected, total: items.length };
}

export function parseGoogleNewsRss(xml: string) {
  return parseNewsRss(xml, "Google News", ["news.google.com"]);
}
