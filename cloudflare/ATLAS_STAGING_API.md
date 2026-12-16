# ATLAS Staging API Source Policy

This runbook documents the live source behavior of the isolated ATLAS staging API.

## Live intelligence endpoints

| Endpoint | Primary source | Fallback |
|---|---|---|
| `GET /api/intelligence/earthquakes` | USGS earthquake GeoJSON | None; unavailable is reported explicitly |
| `GET /api/intelligence/natural-events` | NASA EONET | GDACS 24-hour RSS |
| `GET /api/intelligence/news?q=world` | GDELT DOC API | Google News RSS, then BBC World RSS, then Al Jazeera English RSS |

## Attribution and validation

- Every response reports the provider that actually supplied the records.
- Fallback responses include `fallbackFor` and `fallbackReason`; news fallback responses also include `fallbackAttempts`.
- GDACS items retain the official GDACS report URL, event identifiers, alert level, country, severity, publication time and GeoRSS coordinates.
- Google News, BBC and Al Jazeera items retain HTTPS article links, publisher names and publication timestamps.
- Direct publisher feeds use explicit host allowlists. Non-HTTPS links and links outside the configured publisher domains are rejected.
- A valid empty feed remains an empty result; it is never filled with generated or demonstration records.
- If all providers for an endpoint fail, the API returns an explicit unavailable response. The dashboard reports degraded status rather than substituting fabricated content.

## Request and cache bounds

- RSS response bodies are limited to 2 MiB.
- RSS feed responses are edge-cached for five minutes.
- Each publisher RSS fallback request is limited to five seconds.
- GDELT and NASA provider retries are bounded; HTTP 429 responses are not amplified with immediate retries.

## Deployment verification

The staging API deployment workflow checks:
- API health and database-backed ingestion status.
- USGS earthquake data.
- NASA EONET or its explicitly attributed GDACS fallback.
- GDELT news or an explicitly attributed Google News/BBC/Al Jazeera RSS fallback.

An upstream provider may be degraded without fabricating success. If both a primary source and its configured fallbacks are unavailable, the deployment reports that degraded state; invalid payloads and untrusted links remain failures.
