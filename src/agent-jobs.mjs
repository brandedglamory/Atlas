export async function claimQueuedAgentJob(sql, id, userId) {
  const rows = await sql.unsafe(
    "UPDATE agent_jobs SET status='running',started_at=now() WHERE id=$1 AND user_id=$2 AND status='queued' RETURNING id,agent,prompt",
    [id, userId]
  );
  return rows[0] || null;
}
