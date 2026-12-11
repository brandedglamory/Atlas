export type SourceEnvelope<T> = {
  source?: string;
  provider?: string;
  fetchedAt?: string;
  items?: T[];
};

const STAGING_API_ORIGIN = "https://atlas-api-staging.brandedglamory-atlas.workers.dev";
const API_ROOT = (process.env.EXPO_PUBLIC_ATLAS_API_URL ?? STAGING_API_ORIGIN).replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiConfigured(): boolean {
  return API_ROOT === STAGING_API_ORIGIN;
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (!apiConfigured()) throw new ApiError("ATLAS requires an HTTPS API origin.");
  const parsed = new URL(path, API_ROOT);
  const allowedPaths = new Set([
    "/healthz", "/api/system/health", "/api/intelligence/earthquakes",
    "/api/intelligence/natural-events", "/api/intelligence/news",
    "/api/intelligence/weather", "/api/knowledge/graph",
  ]);
  if (!path.startsWith("/") || parsed.origin !== API_ROOT || !allowedPaths.has(parsed.pathname)) {
    throw new ApiError("Only approved ATLAS staging API paths can be requested.");
  }
  const response = await fetch(parsed.toString(), {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });
  if (!response.ok) throw new ApiError(`ATLAS returned HTTP ${response.status}.`, response.status);
  return (await response.json()) as T;
}

export type Earthquake = {
  id: string;
  title: string;
  magnitude: number | null;
  place: string | null;
  time: string | null;
  url: string | null;
  coordinates?: { longitude: number; latitude: number; depthKm: number } | null;
};

export type NewsItem = {
  title: string;
  url: string;
  domain?: string;
  published?: string | null;
  language?: string;
  sourceCountry?: string | null;
};

export type NaturalEvent = {
  id: string;
  title: string;
  description?: string | null;
  categories?: string[];
  geometry?: Array<{ date?: string; type?: string; coordinates?: number[] }>;
  sources?: Array<{ id?: string; url?: string }>;
  closed?: string | null;
};

export type KnowledgeNode = {
  id: string;
  type: string;
  label: string;
  sourceUrl?: string | null;
  observedAt: string;
};

export type KnowledgeEdge = {
  id: string;
  fromId: string;
  toId: string;
  relation: string;
  sourceUrl?: string | null;
  observedAt: string;
};

export type KnowledgeGraphResponse = {
  status: "operational";
  provider: string;
  source: string;
  fetchedAt: string;
  limit: number;
  items: KnowledgeNode[];
  edges: KnowledgeEdge[];
};
