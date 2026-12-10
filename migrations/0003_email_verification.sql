-- ATLAS email verification schema.
-- Existing accounts are treated as verified during rollout; newly registered
-- accounts remain unverified until a one-time token is consumed.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false;

UPDATE users
  SET email_verified = true
  WHERE email_verified = false AND created_at < now();

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS email_verification_tokens_user_idx
  ON email_verification_tokens(user_id, expires_at DESC);

CREATE INDEX IF NOT EXISTS email_verification_tokens_expiry_idx
  ON email_verification_tokens(expires_at);
