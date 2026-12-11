export type SourceEnvelope<T> = {
  source?: string;
  provider?: string;
  fetchedAt?: string;
  items?: T[];
  nodes?: T[];
  edges?: unknown[];
  warning?: string;
};

const API_ROOT = (process.env.EXPO_PUBLIC_ATLAS_API_URL ?? "https://atlas-api-staging.brandedglamory-atlas.workers.dev").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiConfigured(): boolean {
  return /^https:\/\//i.test(API_ROOT);
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (!apiConfigured()) {
    throw new ApiError("Set EXPO_PUBLIC_ATLAS_API_URL to the ATLAS HTTPS API origin.");
  }
  if (!path.startsWith("/api/") && path !== "/healthz") {
    throw new ApiError("Only approved ATLAS API paths can be requested.");
  }

  const response = await fetch(`${API_ROOT}${path}`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    throw new ApiError(`ATLAS returned HTTP ${response.status}.`, response.status);
  }
  return (await response.json()) as T;
}

export type Earthquake = {
  id: string;
  title: string;
  magnitude: number | null;
  place: string;
  time: string;
  url: string;
};

export type NewsItem = {
  title: string;
  url: string;
  domain?: string;
  published?: string | null;
};

export type NaturalEvent = {
  id: string;
  title: string;
  description?: string | null;
  categories?: string[];
  date?: string | null;
  source?: string | null;
};

export type GraphNode = {
  id: string;
  type: string;
  label: string;
  source_url?: string | null;
  observed_at?: string | null;
};
