"""Security headers for the self-contained OMNIS static operator applications."""
from __future__ import annotations

import base64
import hashlib
import re

_SCRIPT_BLOCK = re.compile(r"<script\b([^>]*)>([\s\S]*?)</script\s*>", re.IGNORECASE)
_EXTERNAL_SCRIPT = re.compile(r"<script\b[^>]*\bsrc\s*=", re.IGNORECASE)
_INLINE_EVENT_HANDLER = re.compile(r"<[^>]+\son[a-z]+\s*=", re.IGNORECASE | re.DOTALL)
_COMMAND_ORIGIN_META = '<meta name="atlas-omnis-allowed-origins" content="">'


def secure_static_app_html(html: str, *, allow_same_origin: bool = False) -> tuple[str, str]:
    if not isinstance(html, str) or not html:
        raise ValueError("static app HTML must be non-empty text")
    if _EXTERNAL_SCRIPT.search(html):
        raise ValueError("static operator apps must not load external scripts")
    if _INLINE_EVENT_HANDLER.search(html):
        raise ValueError("static operator apps must not use inline event handlers")

    scripts = _SCRIPT_BLOCK.findall(html)
    if not scripts:
        raise ValueError("static operator app must contain a reviewed inline script")
    hashes = []
    for attributes, body in scripts:
        if re.search(r"\bsrc\s*=", attributes, re.IGNORECASE):
            raise ValueError("external script sources are not permitted")
        digest = base64.b64encode(hashlib.sha256(body.encode("utf-8")).digest()).decode("ascii")
        hashes.append("'sha256-" + digest + "'")

    if allow_same_origin:
        if _COMMAND_ORIGIN_META not in html:
            raise ValueError("OMNIS Command origin allowlist meta tag is missing")
        html = html.replace(
            _COMMAND_ORIGIN_META,
            '<meta name="atlas-omnis-allowed-origins" content="self">',
            1,
        )

    script_sources = " ".join(hashes)
    policy = "; ".join((
        "default-src 'none'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
        "script-src " + script_sources,
        "script-src-attr 'none'",
        "style-src 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self'" if allow_same_origin else "connect-src 'none'",
        "media-src 'self' data: blob:",
        "worker-src 'self' blob:",
        "manifest-src 'self'",
        "upgrade-insecure-requests",
    ))
    return html, policy
