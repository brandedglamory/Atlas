import { createHash } from "node:crypto";
import { readJson } from "./request-body.mjs";
import { enqueueAgentJob } from "./agent-job-engine.mjs";
import { validateScientificDiscoveryArtifact } from "./recursive-intelligence.mjs";


const sha256 = value => createHash("sha256").update(value).digest("hex");
const stableJson = value => JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])) : item);

export function verifyPersistedIterationChain(rows, expectedHead = null) {
  if (!Array.isArray(rows)) return { valid: false, reason: "entries_not_array" };
  let previousHash = null;
  for (const row of rows) {
    if ((row.previous_hash ?? null) !== previousHash) return { valid: false, reason: "previous_hash_mismatch" };
    const body = { cycleId: row.cycle_id, candidateId: row.candidate_id, event: row.event, decision: row.decision, payload: row.payload ?? {}, previousHash };
    if (sha256(stableJson(body)) !== row.entry_hash) return { valid: false, reason: "entry_hash_mismatch" };
    previousHash = row.entry_hash;
  }
  if (expectedHead !== null && previousHash !== expectedHead) return { valid: false, reason: "head_mismatch" };
  return { valid: true, head: previousHash, count: rows.length };
}
const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
const json = (body, status = 200, headers = {}) => Response.json(body, { status, headers });
const safe = value => String(value ?? "").trim();

async function capabilityWrite(queueSql, userId, callback) {
  if (!queueSql) throw Object.assign(new Error("Intelligence ledger write capability is unavailable"), { status: 503 });
  return queueSql.begin(async tx => {
    await tx.unsafe("SELECT set_config('atlas.user_id',$1,true)", [userId]);
    return callback(tx);
  });
}

export async function handleRecursiveIntelligenceRequest(req, url, headers, deps) {
  if (!url.pathname.startsWith("/api/intelligence/")) return null;
  const user = await deps.getUser(req);
  if (!user) return json({ error: "Sign in required" }, 401, headers);
  if (user.role === "viewer" && req.method !== "GET") return json({ error: "Analyst or administrator role required" }, 403, headers);
  const path = url.pathname.replace(/\/+$/, "");

  if (path === "/api/intelligence/cycles" && req.method === "GET") {
    const rows = await deps.sql.unsafe("SELECT id,hypothesis,evaluator_id,evaluator_digest,status,created_at,completed_at FROM intelligence_cycles WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50", [user.id]);
    return json({ items: rows }, 200, headers);
  }
  if (path === "/api/intelligence/cycles" && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const hypothesis = safe(body.hypothesis), evaluatorId = safe(body.evaluatorId), evaluatorDigest = safe(body.evaluatorDigest).toLowerCase();
    const acceptanceSuite = body.acceptanceSuite, invariants = body.invariants;
    if (!hypothesis || hypothesis.length > 4000 || !evaluatorId || evaluatorId.length > 160 || !digest(evaluatorDigest) ||
        !Array.isArray(acceptanceSuite) || acceptanceSuite.length < 1 || acceptanceSuite.length > 100 ||
        !Array.isArray(invariants) || invariants.length < 1 || invariants.length > 100) {
      return json({ error: "A hypothesis, pinned evaluator digest, acceptance suite and invariant set are required" }, 400, headers);
    }
    const row = await capabilityWrite(deps.queueSql, user.id, async tx => {
      const rows = await tx.unsafe("INSERT INTO intelligence_cycles(user_id,hypothesis,evaluator_id,evaluator_digest,acceptance_suite,invariants) VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb) RETURNING id,hypothesis,evaluator_id,evaluator_digest,status,created_at", [user.id,hypothesis,evaluatorId,evaluatorDigest,JSON.stringify(acceptanceSuite),JSON.stringify(invariants)]);
      return rows[0];
    });
    await deps.writeAudit?.(user.id, "intelligence.cycle.created", "intelligence_cycle", row.id, { evaluatorId, evaluatorDigest }, user);
    return json({ cycle: row }, 201, headers);
  }
  const iterationMatch = path.match(/^\/api\/intelligence\/cycles\/([0-9a-f-]{36})\/iterations$/i);
  if (iterationMatch && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const candidateId = safe(body.candidateId), event = safe(body.event), decision = body.decision;
    const allowedEvents = ["candidate_proposed","candidate_verified","rollback","candidate_promoted","cycle_completed","promotion_blocked"];
    if (!candidateId || candidateId.length > 160 || !allowedEvents.includes(event) || !["pending","eligible","rejected","promoted","rolled_back"].includes(decision)) return json({ error: "Invalid iteration event or decision" }, 400, headers);
    const payload = body.payload ?? {};
    if (!payload || typeof payload !== "object" || Array.isArray(payload) || JSON.stringify(payload).length > 16000) return json({ error: "Iteration payload must be a JSON object under 16 KB" }, 400, headers);
    const result = await capabilityWrite(deps.queueSql, user.id, async tx => {
      const cycle = await tx.unsafe("SELECT id,chain_head FROM intelligence_cycles WHERE id=$1 AND user_id=$2 FOR UPDATE", [iterationMatch[1],user.id]);
      if (!cycle[0]) return null;
      const previousHash = cycle[0].chain_head ?? null;
      const createdAt = new Date().toISOString();
      const bodyForHash = { cycleId: iterationMatch[1], candidateId, event, decision, payload, previousHash };
      const entryHash = sha256(stableJson(bodyForHash));
      const rows = await tx.unsafe("INSERT INTO intelligence_iterations(cycle_id,user_id,candidate_id,event,decision,payload,previous_hash,entry_hash,created_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) RETURNING id,entry_hash,previous_hash,created_at", [iterationMatch[1],user.id,candidateId,event,decision,JSON.stringify(payload),previousHash,entryHash,createdAt]);
      await tx.unsafe("UPDATE intelligence_cycles SET chain_head=$2 WHERE id=$1 AND user_id=$3", [iterationMatch[1],entryHash,user.id]);
      return rows[0];
    });
    if (!result) return json({ error: "Cycle not found" }, 404, headers);
    return json({ iteration: result }, 201, headers);
  }
  if (iterationMatch && req.method === "GET") {
    const [rows, cycle] = await Promise.all([deps.sql.unsafe("SELECT id,cycle_id,candidate_id,event,decision,payload,previous_hash,entry_hash,created_at FROM intelligence_iterations WHERE cycle_id=$1 AND user_id=$2 ORDER BY id ASC LIMIT 1000", [iterationMatch[1], user.id]), deps.sql.unsafe("SELECT chain_head FROM intelligence_cycles WHERE id=$1 AND user_id=$2", [iterationMatch[1], user.id])]);
    if (!cycle[0]) return json({ error: "Cycle not found" }, 404, headers);
    return json({ items: rows, integrity: verifyPersistedIterationChain(rows, cycle[0].chain_head ?? null) }, 200, headers);
  }
  if (path === "/api/intelligence/experiments" && req.method === "GET") {
    const rows = await deps.sql.unsafe("SELECT id,hypothesis,preregistration,status,created_at,completed_at FROM research_experiments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50", [user.id]);
    return json({ items: rows }, 200, headers);
  }
  if (path === "/api/intelligence/experiments" && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const hypothesis = safe(body.hypothesis);
    const preregistration = body.preregistration;
    if (!hypothesis || hypothesis.length > 4000 || !preregistration || typeof preregistration !== "object" || Array.isArray(preregistration) ||
        !safe(preregistration.primaryOutcome) || !safe(preregistration.analysisPlan) || !safe(preregistration.stopRule)) {
      return json({ error: "Pre-register primaryOutcome, analysisPlan and stopRule before dispatch" }, 400, headers);
    }
    const experiment = await capabilityWrite(deps.queueSql, user.id, async tx => {
      const rows = await tx.unsafe("INSERT INTO research_experiments(user_id,hypothesis,preregistration) VALUES($1,$2,$3::jsonb) RETURNING id,hypothesis,status,created_at", [user.id,hypothesis,JSON.stringify(preregistration)]);
      return rows[0];
    });
    const roles = [
      ["hypothesis", "research", "Generate competing, falsifiable hypotheses and list assumptions."],
      ["methods", "analysis", "Design a preregistered experiment, controls, sample plan and analysis."],
      ["critic", "analysis", "Attempt to falsify the hypothesis and identify confounders and failure modes."],
      ["replication", "knowledge", "Prepare an independent replication checklist and evidence requirements."]
    ];
    const jobs = [];
    for (const [role, agent, instruction] of roles) {
      const queued = await enqueueAgentJob(deps.sql, { userId: user.id, agent, prompt: "Scientific experiment " + experiment.id + ". Hypothesis: " + hypothesis + ". Role: " + role + ". " + instruction + " Return structured findings with sources, uncertainties and a falsification criterion.", idempotencyKey: "ri:" + experiment.id + ":" + role });
      jobs.push({ role, jobId: queued.job.id });
    }
    await capabilityWrite(deps.queueSql, user.id, async tx => {
      for (const job of jobs) await tx.unsafe("INSERT INTO research_agent_tasks(experiment_id,user_id,agent_role,job_id) VALUES($1,$2,$3,$4)", [experiment.id,user.id,job.role,job.jobId]);
    });
    await deps.writeAudit?.(user.id, "intelligence.experiment.created", "research_experiment", experiment.id, { agentRoles: roles.map(x => x[0]) }, user);
    return json({ experiment, agents: jobs, status: "queued_for_specialist_review", note: "The agents produce research plans and evidence synthesis; physical experiments require separately connected laboratory systems and external replication." }, 202, headers);
  }
  const agentsMatch = path.match(/^\/api\/intelligence\/experiments\/([0-9a-f-]{36})\/agents$/i);
  if (agentsMatch && req.method === "GET") {
    const rows = await deps.sql.unsafe("SELECT t.id,t.agent_role,t.status,t.result,t.created_at,j.status AS job_status,j.result AS job_result,j.completed_at FROM research_agent_tasks t LEFT JOIN agent_jobs j ON j.id=t.job_id AND j.user_id=t.user_id WHERE t.experiment_id=$1 AND t.user_id=$2 ORDER BY t.created_at", [agentsMatch[1],user.id]);
    return json({ items: rows }, 200, headers);
  }
  const selectionMatch = path.match(/^\/api\/intelligence\/cycles\/([0-9a-f-]{36})\/selection-evidence$/i);
  if (selectionMatch && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const candidateId = safe(body.candidateId);
    if (!candidateId) return json({ error: "candidateId is required" }, 400, headers);
    if (typeof deps.verifyStatisticalEvidence !== "function") return json({ error: "Independent statistical verifier is not configured" }, 503, headers);
    const exists = await deps.sql.unsafe("SELECT id,acceptance_suite FROM intelligence_cycles WHERE id=$1 AND user_id=$2", [selectionMatch[1],user.id]);
    if (!exists[0]) return json({ error: "Cycle not found" }, 404, headers);
    const nullEntry = Array.isArray(exists[0].acceptance_suite) ? exists[0].acceptance_suite.find(item => item && item.type === "selection_null" && typeof item.nullHypothesis === "string" && item.nullHypothesis.trim()) : null;
    if (!nullEntry) return json({ error: "A selection null hypothesis must be pre-registered in the frozen acceptance suite" }, 409, headers);
    const evidence = await deps.verifyStatisticalEvidence({ payload: body.evidence, signature: body.signature, preregisteredNull: nullEntry.nullHypothesis, candidateId, cycleId: selectionMatch[1], userId: user.id });
    if (evidence?.passed !== true || !digest(evidence.certificateDigest)) return json({ error: "Independent statistical evidence was rejected", reason: evidence?.reason ?? "invalid_certificate" }, 422, headers);
    const payload = { ...body.evidence, ...evidence };
    const certDigest = evidence.certificateDigest;
    await capabilityWrite(deps.queueSql, user.id, tx => tx.unsafe("INSERT INTO intelligence_certificates(cycle_id,user_id,candidate_id,gate_id,certificate_digest,payload,verifier_id) VALUES($1,$2,$3,'G4_SELECTION_ERROR',$4,$5::jsonb,$6) ON CONFLICT(cycle_id,candidate_id,gate_id) DO UPDATE SET certificate_digest=EXCLUDED.certificate_digest,payload=EXCLUDED.payload,verified_at=now()", [selectionMatch[1],user.id,candidateId,certDigest,JSON.stringify(payload),evidence.verifierId]));
    return json({ passed: true, certificateDigest: certDigest, evidence }, 201, headers);
  }
  const certificateMatch = path.match(/^\/api\/intelligence\/cycles\/([0-9a-f-]{36})\/certificates$/i);
  if (certificateMatch && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const candidateId = safe(body.candidateId), gateId = body.gateId;
    if (!candidateId || !["G1_FORMAL","G2_PROPERTIES"].includes(gateId) || !body.certificate || typeof body.certificate !== "object") return json({ error: "A candidate and formal/property certificate are required" }, 400, headers);
    const cycleRows = await deps.sql.unsafe("SELECT id,evaluator_id,evaluator_digest FROM intelligence_cycles WHERE id=$1 AND user_id=$2", [certificateMatch[1],user.id]);
    if (!cycleRows[0]) return json({ error: "Cycle not found" }, 404, headers);
    const verifier = gateId === "G1_FORMAL" ? deps.verifyFormalCertificate : deps.verifyPropertyCertificate;
    if (typeof verifier !== "function") return json({ error: gateId + " verifier is not configured" }, 503, headers);
    const result = await verifier({ certificate: body.certificate, candidateId, cycle: cycleRows[0], userId: user.id });
    if (result?.passed !== true || !digest(result.certificateDigest) || !safe(result.verifierId)) return json({ error: "Certificate verifier rejected the evidence" }, 422, headers);
    const payload = { certificate: body.certificate, evaluatorId: cycleRows[0].evaluator_id, evaluatorDigest: cycleRows[0].evaluator_digest };
    await capabilityWrite(deps.queueSql, user.id, tx => tx.unsafe("INSERT INTO intelligence_certificates(cycle_id,user_id,candidate_id,gate_id,certificate_digest,payload,verifier_id) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7) ON CONFLICT(cycle_id,candidate_id,gate_id) DO UPDATE SET certificate_digest=EXCLUDED.certificate_digest,payload=EXCLUDED.payload,verifier_id=EXCLUDED.verifier_id,verified_at=now()", [certificateMatch[1],user.id,candidateId,gateId,result.certificateDigest,JSON.stringify(payload),result.verifierId]));
    return json({ passed: true, gateId, certificateDigest: result.certificateDigest }, 201, headers);
  }
  const benchmarkMatch = path.match(/^\/api\/intelligence\/cycles\/([0-9a-f-]{36})\/benchmarks$/i);
  if (benchmarkMatch && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const candidateId = safe(body.candidateId);
    if (!candidateId) return json({ error: "candidateId is required" }, 400, headers);
    if (typeof deps.runFrozenBenchmark !== "function") return json({ error: "Independent frozen benchmark runner is not configured" }, 503, headers);
    const cycleRows = await deps.sql.unsafe("SELECT id,evaluator_id,evaluator_digest FROM intelligence_cycles WHERE id=$1 AND user_id=$2", [benchmarkMatch[1],user.id]);
    if (!cycleRows[0]) return json({ error: "Cycle not found" }, 404, headers);
    const result = await deps.runFrozenBenchmark({ candidate: body.candidate, baseline: body.baseline, candidateId, evaluatorId: cycleRows[0].evaluator_id, evaluatorDigest: cycleRows[0].evaluator_digest, datasetDigest: body.datasetDigest });
    if (result?.evaluatorDigest !== cycleRows[0].evaluator_digest || !digest(body.datasetDigest) || result.datasetDigest !== body.datasetDigest || !digest(result.datasetDigest) || !digest(result.evidenceDigest) || ![result.baselineScore,result.candidateScore,result.ablationScore,result.gain].every(value => Number.isFinite(value)) || [result.baselineScore,result.candidateScore,result.ablationScore].some(value => value < 0 || value > 1) || result.gain < 0.01 || result.passed !== true) return json({ error: "Frozen benchmark did not satisfy evaluator identity, held-out data and gain requirements" }, 422, headers);
    const certificateDigest = result.evidenceDigest;
    await capabilityWrite(deps.queueSql, user.id, async tx => {
      await tx.unsafe("INSERT INTO intelligence_benchmark_runs(cycle_id,user_id,candidate_id,evaluator_id,evaluator_digest,dataset_digest,baseline_score,candidate_score,ablation_score,minimum_gain,verified,evidence_digest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,0.01,true,$10)", [benchmarkMatch[1],user.id,candidateId,cycleRows[0].evaluator_id,result.evaluatorDigest,result.datasetDigest,result.baselineScore,result.candidateScore,result.ablationScore,result.evidenceDigest]);
      await tx.unsafe("INSERT INTO intelligence_certificates(cycle_id,user_id,candidate_id,gate_id,certificate_digest,payload,verifier_id) VALUES($1,$2,$3,'G3_FROZEN_BENCHMARK',$4,$5::jsonb,'atlas-frozen-benchmark-adapter') ON CONFLICT(cycle_id,candidate_id,gate_id) DO UPDATE SET certificate_digest=EXCLUDED.certificate_digest,payload=EXCLUDED.payload,verified_at=now()", [benchmarkMatch[1],user.id,candidateId,certificateDigest,JSON.stringify(result)]);
    });
    return json({ passed: true, certificateDigest, benchmark: result }, 201, headers);
  }
  const publicationMatch = path.match(/^\/api\/intelligence\/experiments\/([0-9a-f-]{36})\/publications$/i);
  if (publicationMatch && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const artifact = body.artifact;
    if (typeof deps.loopEvaluatorId !== "string" || !deps.loopEvaluatorId.trim()) return json({ error: "Server-side research loop evaluator identity is not configured" }, 503, headers);
    if (typeof deps.verifyPublicationEvidence !== "function") return json({ error: "Independent publication evidence verifier is not configured" }, 503, headers);
    if (artifact?.replicationResult !== "pending_external_replication") return json({ error: "New publication packages must begin pending independent replication" }, 422, headers);
    const valid = validateScientificDiscoveryArtifact(artifact, { loopEvaluatorId: deps.loopEvaluatorId });
    if (!valid.publishable) return json({ error: "Publication evidence package is incomplete or not independent", missing: valid.missing }, 422, headers);
    const proof = await deps.verifyPublicationEvidence({ artifact, signature: body.signature, loopEvaluatorId: deps.loopEvaluatorId });
    if (proof?.passed !== true || !digest(proof.certificateDigest)) return json({ error: "Signed independent publication evidence was rejected" }, 422, headers);
    const experiment = await deps.sql.unsafe("SELECT id FROM research_experiments WHERE id=$1 AND user_id=$2", [publicationMatch[1],user.id]);
    if (!experiment[0]) return json({ error: "Experiment not found" }, 404, headers);
    const row = await capabilityWrite(deps.queueSql, user.id, async tx => {
      const rows = await tx.unsafe("INSERT INTO scientific_publications(experiment_id,user_id,title,hypothesis,methods,experiment_code_digest,dataset_digest,proof_certificate_digest,evidence_certificate_digest,replication_instructions,independent_evaluator_id,replication_status,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,NULL) RETURNING id,title,replication_status,published_at", [publicationMatch[1],user.id,safe(artifact.title)||"ATLAS research result",artifact.hypothesis,artifact.methods,artifact.experimentCodeDigest,artifact.datasetDigest,artifact.proofCertificateDigest??null,proof.certificateDigest,artifact.replicationInstructions,artifact.independentEvaluatorId,artifact.replicationResult]);
      return rows[0];
    });
    return json({ publication: row, status: "evidence_package_recorded" }, 201, headers);
  }
  const replicationMatch = path.match(/^\/api\/intelligence\/publications\/([0-9a-f-]{36})\/replications$/i);
  if (replicationMatch && req.method === "POST") {
    let body;
    try { body = await readJson(req); } catch { return json({ error: "Invalid JSON body" }, 400, headers); }
    const publication = await deps.sql.unsafe("SELECT id,experiment_code_digest,dataset_digest,independent_evaluator_id,replication_status FROM scientific_publications WHERE id=$1 AND user_id=$2", [replicationMatch[1],user.id]);
    if (!publication[0]) return json({ error: "Publication not found" }, 404, headers);
    if (typeof deps.loopEvaluatorId !== "string" || !deps.loopEvaluatorId.trim()) return json({ error: "Server-side research loop evaluator identity is not configured" }, 503, headers);
    if (typeof deps.verifyReplicationEvidence !== "function") return json({ error: "Independent replication verifier is not configured" }, 503, headers);
    const proof = await deps.verifyReplicationEvidence({ payload: body.evidence, signature: body.signature, publication: publication[0], loopEvaluatorId: deps.loopEvaluatorId });
    if (proof?.passed !== true || !digest(proof.certificateDigest) || !digest(proof.datasetDigest) || !digest(proof.evidenceDigest)) return json({ error: "Signed independent replication evidence was rejected" }, 422, headers);
    const evaluatorId = proof.evaluatorId, outcome = proof.outcome;
    const result = await capabilityWrite(deps.queueSql, user.id, async tx => {
      const rows = await tx.unsafe("INSERT INTO scientific_replications(publication_id,user_id,evaluator_id,dataset_digest,outcome,evidence_digest) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,outcome,evaluator_id,created_at", [replicationMatch[1],user.id,evaluatorId,proof.datasetDigest,outcome,proof.evidenceDigest]);
      await tx.unsafe("UPDATE scientific_publications SET replication_status=$2,published_at=CASE WHEN $2='independently_replicated' THEN now() ELSE NULL END WHERE id=$1 AND user_id=$3", [replicationMatch[1],outcome === "replicated" ? "independently_replicated" : outcome === "not_replicated" ? "replication_failed" : "pending_external_replication",user.id]);
      return rows[0];
    });
    return json({ replication: result }, 201, headers);
  }
  return json({ error: "Intelligence route not found" }, 404, headers);
}
