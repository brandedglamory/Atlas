const MAX_BATCH_SIZE = 50;
const MAX_LEASE_SECONDS = 3600;
const MAX_RETRY_SECONDS = 86400;

function requiredText(value, label, maxLength = 200) {
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) {
    throw new Error(label + " must be a non-empty string of at most " + maxLength + " characters");
  }
  return value.trim();
}

function boundedInteger(value, fallback, min, max, label) {
  const candidate = value === undefined ? fallback : value;
  if (!Number.isInteger(candidate) || candidate < min || candidate > max) {
    throw new Error(label + " must be an integer between " + min + " and " + max);
  }
  return candidate;
}

export function retryDelaySeconds(jobId, attempt, baseSeconds = 30) {
  const safeAttempt = boundedInteger(attempt, 1, 1, 20, "attempt");
  const base = boundedInteger(baseSeconds, 30, 1, 3600, "baseSeconds");
  const exponential = Math.min(MAX_RETRY_SECONDS, base * (2 ** Math.min(safeAttempt - 1, 10)));
  let hash = 2166136261;
  for (const character of String(jobId)) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  const jitter = 0.8 + ((hash >>> 0) % 401) / 1000;
  return Math.max(1, Math.min(MAX_RETRY_SECONDS, Math.round(exponential * jitter)));
}

export async function enqueueAgentJob(sql, input) {
  if (!input || typeof input !== "object") throw new Error("Job input is required");
  const userId = requiredText(input.userId, "userId", 80);
  const agent = requiredText(input.agent, "agent", 40);
  const prompt = requiredText(input.prompt, "prompt", 20000);
  const priority = boundedInteger(input.priority, 0, -100, 100, "priority");
  const maxAttempts = boundedInteger(input.maxAttempts, 3, 1, 20, "maxAttempts");
  const idempotencyKey = input.idempotencyKey == null ? null : requiredText(input.idempotencyKey, "idempotencyKey", 200);
  const parentJobId = input.parentJobId == null ? null : requiredText(input.parentJobId, "parentJobId", 80);
  const nextRunAt = input.nextRunAt == null ? null : new Date(input.nextRunAt);
  if (nextRunAt && Number.isNaN(nextRunAt.getTime())) throw new Error("nextRunAt must be a valid date");

  const rows = await sql.unsafe(
    "INSERT INTO agent_jobs(user_id,agent,prompt,status,priority,max_attempts,parent_job_id,idempotency_key,next_run_at) VALUES($1,$2,$3,'queued',$4,$5,$6,$7,COALESCE($8::timestamptz,now())) ON CONFLICT (user_id,idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING RETURNING id,user_id,agent,status,attempts,max_attempts,priority,next_run_at,created_at",
    [userId, agent, prompt, priority, maxAttempts, parentJobId, idempotencyKey, nextRunAt ? nextRunAt.toISOString() : null]
  );
  if (rows[0]) return { job: rows[0], created: true };
  if (!idempotencyKey) throw new Error("Job insert did not return a row");
  const existing = await sql.unsafe(
    "SELECT id,user_id,agent,status,attempts,max_attempts,priority,next_run_at,created_at FROM agent_jobs WHERE user_id=$1 AND idempotency_key=$2 LIMIT 1",
    [userId, idempotencyKey]
  );
  if (!existing[0]) throw new Error("Idempotent job could not be read after conflict");
  return { job: existing[0], created: false };
}

export async function claimAgentJobs(sql, { userId, workerId, limit = 5, leaseSeconds = 90 } = {}) {
  const tenant = requiredText(userId, "userId", 80);
  const owner = requiredText(workerId, "workerId", 120);
  const batch = boundedInteger(limit, 5, 1, MAX_BATCH_SIZE, "limit");
  const lease = boundedInteger(leaseSeconds, 90, 15, MAX_LEASE_SECONDS, "leaseSeconds");
  return sql.begin(async tx => {
    const rows = await tx.unsafe(
      "WITH due AS (SELECT id FROM agent_jobs WHERE user_id=$1 AND status='queued' AND next_run_at<=now() AND attempts<max_attempts ORDER BY priority DESC,next_run_at,created_at FOR UPDATE SKIP LOCKED LIMIT $2) UPDATE agent_jobs j SET status='running',started_at=now(),attempts=j.attempts+1,lease_owner=$3,lease_expires_at=now()+($4::int * interval '1 second'),heartbeat_at=now(),error=NULL FROM due WHERE j.id=due.id RETURNING j.id,j.user_id,j.agent,j.prompt,j.attempts,j.max_attempts,j.lease_owner,j.lease_expires_at",
      [tenant, batch, owner, lease]
    );
    return rows;
  });
}

export async function heartbeatAgentJob(sql, { jobId, workerId, leaseSeconds = 90 } = {}) {
  const id = requiredText(jobId, "jobId", 80);
  const owner = requiredText(workerId, "workerId", 120);
  const lease = boundedInteger(leaseSeconds, 90, 15, MAX_LEASE_SECONDS, "leaseSeconds");
  const rows = await sql.unsafe(
    "UPDATE agent_jobs SET heartbeat_at=now(),lease_expires_at=now()+($3::int * interval '1 second') WHERE id=$1 AND lease_owner=$2 AND status='running' AND lease_expires_at>now() RETURNING id,lease_expires_at,heartbeat_at",
    [id, owner, lease]
  );
  return rows[0] || null;
}

export async function completeAgentJob(sql, { jobId, workerId, result, tokensIn = 0, tokensOut = 0, costMicros = 0 } = {}) {
  const id = requiredText(jobId, "jobId", 80);
  const owner = requiredText(workerId, "workerId", 120);
  const counters = [tokensIn, tokensOut, costMicros];
  if (counters.some(value => !Number.isSafeInteger(value) || value < 0)) throw new Error("Usage counters must be non-negative safe integers");
  const rows = await sql.unsafe(
    "UPDATE agent_jobs SET status='completed',result=$3::jsonb,completed_at=now(),lease_owner=NULL,lease_expires_at=NULL,heartbeat_at=NULL,tokens_in=tokens_in+$4,tokens_out=tokens_out+$5,cost_micros=cost_micros+$6 WHERE id=$1 AND lease_owner=$2 AND status='running' AND lease_expires_at>now() RETURNING id,status,completed_at,tokens_in,tokens_out,cost_micros",
    [id, owner, JSON.stringify(result ?? null), ...counters]
  );
  return rows[0] || null;
}

export async function failAgentJob(sql, { jobId, workerId, error, retryBaseSeconds = 30 } = {}) {
  const id = requiredText(jobId, "jobId", 80);
  const owner = requiredText(workerId, "workerId", 120);
  const safeError = requiredText(error instanceof Error ? error.message : String(error ?? "unknown_error"), "error", 1000);
  const rows = await sql.unsafe(
    "SELECT id,attempts,max_attempts FROM agent_jobs WHERE id=$1 AND lease_owner=$2 AND status='running' AND lease_expires_at>now()",
    [id, owner]
  );
  if (!rows[0]) return null;
  const exhausted = rows[0].attempts >= rows[0].max_attempts;
  const delay = retryDelaySeconds(id, rows[0].attempts, retryBaseSeconds);
  const updated = await sql.unsafe(
    "UPDATE agent_jobs SET status=$3,error=$4::jsonb,next_run_at=CASE WHEN $3='queued' THEN now()+($5::int * interval '1 second') ELSE next_run_at END,completed_at=CASE WHEN $3='dead_letter' THEN now() ELSE NULL END,lease_owner=NULL,lease_expires_at=NULL,heartbeat_at=NULL WHERE id=$1 AND lease_owner=$2 AND status='running' RETURNING id,status,attempts,max_attempts,next_run_at,error",
    [id, owner, exhausted ? "dead_letter" : "queued", JSON.stringify({ code: "agent_execution_failed", message: safeError }), delay]
  );
  return updated[0] || null;
}

export async function reclaimExpiredAgentJobs(sql, { limit = 50, retryBaseSeconds = 30 } = {}) {
  const batch = boundedInteger(limit, 50, 1, MAX_BATCH_SIZE, "limit");
  return sql.begin(async tx => {
    const expired = await tx.unsafe(
      "SELECT id,attempts,max_attempts FROM agent_jobs WHERE status='running' AND lease_expires_at<=now() ORDER BY lease_expires_at FOR UPDATE SKIP LOCKED LIMIT $1",
      [batch]
    );
    const reclaimed = [];
    for (const job of expired) {
      const exhausted = job.attempts >= job.max_attempts;
      const delay = retryDelaySeconds(job.id, job.attempts, retryBaseSeconds);
      const rows = await tx.unsafe(
        "UPDATE agent_jobs SET status=$2,next_run_at=CASE WHEN $2='queued' THEN now()+($3::int * interval '1 second') ELSE next_run_at END,completed_at=CASE WHEN $2='dead_letter' THEN now() ELSE NULL END,error=$4::jsonb,lease_owner=NULL,lease_expires_at=NULL,heartbeat_at=NULL WHERE id=$1 AND status='running' AND lease_expires_at<=now() RETURNING id,status,attempts,max_attempts,next_run_at",
        [job.id, exhausted ? "dead_letter" : "queued", delay, JSON.stringify({ code: "worker_lease_expired", message: "Worker lease expired before completion" })]
      );
      if (rows[0]) reclaimed.push(rows[0]);
    }
    return reclaimed;
  });
}
