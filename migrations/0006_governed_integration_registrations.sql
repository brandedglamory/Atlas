CREATE TABLE IF NOT EXISTS integration_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id text NOT NULL,
  environment text NOT NULL CHECK(environment IN ('local','staging')),
  status text NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','approved','rejected')),
  registration jsonb NOT NULL,
  validation jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewer_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,service_id,environment),
  CHECK (
    (status='submitted' AND reviewer_user_id IS NULL AND reviewed_at IS NULL)
    OR (status IN ('approved','rejected') AND reviewed_at IS NOT NULL
        AND (reviewer_user_id IS NULL OR reviewer_user_id <> user_id))
  )
);
CREATE INDEX IF NOT EXISTS integration_registrations_status_created_idx
  ON integration_registrations(status,created_at DESC);
CREATE INDEX IF NOT EXISTS integration_registrations_service_idx
  ON integration_registrations(service_id,environment,status);
