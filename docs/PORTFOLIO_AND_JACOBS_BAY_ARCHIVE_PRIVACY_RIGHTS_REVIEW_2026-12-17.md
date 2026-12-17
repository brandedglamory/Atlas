# Portfolio and Jacobs Bay site archive privacy/rights review

Date: 2026-12-17  
Pinned source: `Leonydis138/all-projects@fdc48f091284fdd61394f3a1556511d73a31c0be`

Status: metadata and safe-page inspection only. The portfolio's `restricted/index.html` content and the HTTrack cache/log contents were not opened, copied or reproduced because the repository labels the portfolio private/confidential and the crawler log itself warns that cache/log files may contain authentication information.

## Portfolio archive

Verified files:

- `apps/sites/portfolio/README.md` says `Private and confidential`.
- `apps/sites/portfolio/index.html` is only a generic “Access Restricted” placeholder.
- The pinned repository also contains `apps/sites/portfolio/restricted/index.html`, referenced in migration/catalog material as a restricted or top-secret page.

A static file path named `restricted` is not access control. In a public Git repository or public static host, anyone can fetch the file directly. The content was intentionally not inspected in this review to avoid exposing potentially confidential material.

Required actions:

1. Keep the entire portfolio site out of public hosting until the owner explicitly classifies and approves every file.
2. Remove the restricted directory from any public artifact and audit the full Git history, forks, release artifacts and deployment caches for prior exposure.
3. If confidential content was ever committed publicly, treat it as exposed; remove it from current distribution, rotate any embedded credentials and assess whether affected parties need notification.
4. Do not rely on a static “Access Restricted” page, obscure path, robots.txt or client-side JavaScript as access control. Use authenticated server-side authorization for genuinely private content.
5. Record the owner's written approval and a content inventory before any public portfolio publication.

## Jacobs Bay archive

Verified source facts:

- The project README labels the site only as a “Website Preview”; it does not document ownership or reproduction permission.
- The static pages are HTTrack copies of `https://jacobsbayaccommodations.co.za/`, captured on 2025-03-19.
- Page metadata shows source content modified in 2025, with some package pages dated 2021.
- The archive includes an `hts-log.txt` file. HTTrack's own warning in that file states that the log and cache may contain sensitive information such as username/password authentication for mirrored websites. The log/cache contents were not inspected or distributed.
- The copied pages include the source site's branding, images, accommodation descriptions, contact information and booking references. No licence, written authorization, image rights record or content-owner approval was found in the reviewed project documentation.

Required actions:

1. Obtain written authorization from the website/business owner for copying, hosting, modifying and redistributing the site and its images/text. Public accessibility of the source website is not permission to republish it.
2. Quarantine `hts-log.txt` and the entire `hts-cache` directory. Do not publish them. Have the owner or a trusted maintainer inspect them privately for credentials/session data; rotate any credential found and audit repository history.
3. Confirm ownership and current accuracy of all prices, accommodation details, contact information, terms, booking links and third-party assets before publication.
4. Remove stale WordPress scripts, trackers, forms and external dependencies that are not required. Review all external links and embedded resources before hosting.
5. Treat the archive as a static historical copy, not a live booking system. It has no verified availability, payment, reservation or property-management backend.
6. If authorization is granted, publish only a cleaned static build on an isolated origin with a strict CSP, no cache/log files, and clear “archive/preview” labeling until content is revalidated.

## ATLAS disposition

- **Portfolio:** blocked from public hosting until confidentiality classification, history audit and owner approval are complete.
- **Jacobs Bay:** rights-review required; quarantined pending written permission and private HTTrack cache/log inspection.

No restricted portfolio content, HTTrack cache, authentication data, or credentials were accessed or reproduced. No upstream files, domains or deployments were changed.
