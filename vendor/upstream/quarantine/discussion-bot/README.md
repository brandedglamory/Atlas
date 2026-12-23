# Discussion Bot — Tutorial Template Only

**Status: quarantined tutorial; not an ATLAS production assistant.**

This Streamlit source is retained only as an educational example. It has no approved ATLAS tenant identity, authorization model, per-tenant quotas, retention controls, privacy review, abuse protection or governed assistant API integration.

Do not deploy it as a shared service or connect it to production data. If reused, migrate inference to the governed OMNIS assistant API and implement authenticated tenant context, rate/usage quotas, audit logging, privacy/retention controls and explicit user consent. Provider credentials must remain server-side and must never be committed or embedded in browser/mobile assets.

## Local tutorial use

1. Create an isolated development environment.
2. Review `requirements.txt` and the upstream source before installation.
3. Run only with synthetic data and a development-only provider configuration.
4. Do not publish a shared deployment or process real user conversations.
