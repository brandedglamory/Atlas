import test from "node:test";
import assert from "node:assert/strict";
import { agentJobFailurePayload, optionalModelUnavailableStatus } from "../src/agent-job-errors.mjs";

test("agent job failure response contains only a generic message and request ID", () => {
  const payload = agentJobFailurePayload("request-123");
  assert.deepEqual(payload, { error: "Agent job failed", requestId: "request-123" });
  assert.equal(JSON.stringify(payload).includes("database password"), false);
});

test("optional model failure status does not expose provider error details", () => {
  assert.equal(optionalModelUnavailableStatus(), "Local model unavailable");
});
