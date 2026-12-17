export function agentJobFailurePayload(requestId) {
  return { error: "Agent job failed", requestId };
}

export function optionalModelUnavailableStatus() {
  return "Local model unavailable";
}
