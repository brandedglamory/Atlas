"""ATLAS overlay: hard-pin OMNIS inference egress to the official OpenRouter API."""
from urllib.parse import urlsplit

CANONICAL_OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"


def validate_openrouter_base_url(value: str | None) -> str:
    raw = str(value or "").strip()
    try:
        parsed = urlsplit(raw)
        port = parsed.port
    except ValueError as exc:
        raise ValueError("OPENROUTER_BASE_URL must be the official HTTPS OpenRouter API URL") from exc

    if (
        parsed.scheme.lower() != "https"
        or parsed.hostname != "openrouter.ai"
        or port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path.rstrip("/") != "/api/v1"
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("OPENROUTER_BASE_URL must be the official HTTPS OpenRouter API URL")

    return CANONICAL_OPENROUTER_BASE_URL
