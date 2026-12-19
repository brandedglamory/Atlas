import { RELEASE_GATES, RELEASE_GATE_MANIFEST_VERSION } from "../release-gates.mjs";

const seed = RELEASE_GATES.map(gate =>
  "(" + RELEASE_GATE_MANIFEST_VERSION + ",'" + gate.id + "','" + gate.title.replaceAll("'", "''") + "'," +
  (gate.required ? "true" : "false") + ",'" + gate.evidenceType + "'," + gate.validitySeconds + ")"
).join(",");

export const releaseGateEvidenceMigration = {
  version: 10,
  name: "ci_backed_release_gate_evidence",
  statements: [
    "CREATE TABLE IF NOT EXISTS release_gate_definitions (manifest_version integer NOT NULL,gate_id text NOT NULL,title text NOT NULL,required boolean NOT NULL,evidence_type text NOT NULL,validity_seconds integer NOT NULL CHECK(validity_seconds>0),created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(manifest_version,gate_id))",
    "CREATE TABLE IF NOT EXISTS release_gate_evidence (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),manifest_version integer NOT NULL,gate_id text NOT NULL,result text NOT NULL CHECK(result IN ('passed','failed')),commit_sha text NOT NULL CHECK(commit_sha ~ '^[0-9a-f]{40}$'),run_ref text NOT NULL CHECK(length(run_ref) BETWEEN 1 AND 500),evidence_type text NOT NULL,evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[0-9a-f]{64}$'),verified_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,details jsonb NOT NULL DEFAULT '{}'::jsonb,created_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(manifest_version,gate_id) REFERENCES release_gate_definitions(manifest_version,gate_id),UNIQUE(manifest_version,gate_id,commit_sha,run_ref),CHECK(expires_at>verified_at))",
    "CREATE INDEX IF NOT EXISTS release_gate_evidence_latest_idx ON release_gate_evidence(manifest_version,gate_id,verified_at DESC,created_at DESC)",
    "INSERT INTO release_gate_definitions(manifest_version,gate_id,title,required,evidence_type,validity_seconds) VALUES " + seed + " ON CONFLICT(manifest_version,gate_id) DO UPDATE SET title=EXCLUDED.title,required=EXCLUDED.required,evidence_type=EXCLUDED.evidence_type,validity_seconds=EXCLUDED.validity_seconds",
    "ALTER TABLE release_gate_definitions OWNER TO atlas_owner",
    "ALTER TABLE release_gate_evidence OWNER TO atlas_owner",
    "ALTER TABLE release_gate_definitions ENABLE ROW LEVEL SECURITY",
    "ALTER TABLE release_gate_evidence ENABLE ROW LEVEL SECURITY",
    "CREATE POLICY release_gate_definitions_read ON release_gate_definitions FOR SELECT USING ((current_user IN ('atlas_api_runtime','atlas_api_reader') OR pg_has_role(current_user,'atlas_api_runtime','MEMBER')))",
    "CREATE POLICY release_gate_evidence_read ON release_gate_evidence FOR SELECT USING ((current_user IN ('atlas_api_runtime','atlas_api_reader') OR pg_has_role(current_user,'atlas_api_runtime','MEMBER')))",
    "REVOKE ALL ON release_gate_definitions,release_gate_evidence FROM PUBLIC",
    "REVOKE INSERT,UPDATE,DELETE ON release_gate_definitions,release_gate_evidence FROM atlas_api_runtime,atlas_api_reader",
    "GRANT SELECT ON release_gate_definitions,release_gate_evidence TO atlas_api_runtime,atlas_api_reader"
  ]
};
