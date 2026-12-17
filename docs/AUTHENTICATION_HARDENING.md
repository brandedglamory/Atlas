# ATLAS authentication and client-IP hardening

This note describes the application-side controls added for the pre-production Bun application. It is not a production approval.

## Registration privacy

Registration returns the same HTTP 202 response for a new address and an address that already exists. The response does not confirm whether an account exists. Verification resend also retains a generic response. The registration UI should not treat the generic response as proof that an email was delivered.

## Login timing and throttling

- Login performs an Argon2id verification even when the email address is unknown, using a process-cached dummy hash. This reduces the timing difference between known and unknown accounts.
- Login attempts are counted per account and per source IP over a 15-minute window.
- The source-IP counter blocks after 30 attempts in the window.
- The account counter applies progressive delay after five attempts, up to five seconds, but does not lock the account. A successful login clears the account counter; the IP counter remains until its window expires.
- Registration is limited to five attempts per source IP per hour.
- These are application-level controls. They do not replace edge/WAF controls or distributed abuse monitoring.

## Trusted client IP configuration

The application does not trust `X-Forwarded-For` by default. It uses Bun's direct socket peer address.

Set `ATLAS_TRUSTED_PROXY_DEPTH` only after verifying the exact number of trusted proxies that append to `X-Forwarded-For`. The application selects the rightmost entry at that configured depth. An incorrect depth can collapse clients into a proxy address or permit spoofing.

Set `ATLAS_TRUST_CF_CONNECTING_IP=true` only when:
1. The origin cannot be reached directly except through Cloudflare (for example, with an authenticated origin path or restrictive network policy).
2. Cloudflare overwrites `CF-Connecting-IP` for requests reaching the origin.
3. The deployment owner has verified that configuration independently.

Do not enable either setting based solely on the presence of a header. Defaults are intentionally conservative.

## Validation boundary

Unit tests cover dummy-hash reuse, stored-hash verification, proxy-depth selection, Cloudflare header trust, invalid forwarded addresses and progressive login throttling. Full CI and a staging deployment are still required before treating these controls as live operational protection.
