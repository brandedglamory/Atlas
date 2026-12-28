export async function syncResearchAgentTask(queueSql, { jobId, userId, status, result } = {}) {
  if (!queueSql || typeof queueSql.begin !== "function") throw new TypeError("A scoped queue database adapter is required");
  if (typeof jobId !== "string" || !jobId || typeof userId !== "string" || !userId) throw new TypeError("jobId and userId are required");
  if (!["completed","failed"].includes(status)) throw new TypeError("Research task status must be completed or failed");
  const safeResult = result && typeof result === "object" ? result : {};
  return queueSql.begin(async tx => {
    await tx.unsafe("SELECT set_config('atlas.user_id',$1,true)", [userId]);
    const rows = await tx.unsafe(
      "UPDATE research_agent_tasks SET status=$3,result=$4::jsonb,completed_at=now() WHERE job_id=$1 AND user_id=$2 RETURNING experiment_id",
      [jobId,userId,status,JSON.stringify(safeResult)]
    );
    if (!rows[0]) return { matched: false };
    await tx.unsafe(
      "UPDATE research_experiments e SET status=CASE WHEN EXISTS(SELECT 1 FROM research_agent_tasks WHERE experiment_id=$1 AND user_id=$2 AND status='failed') THEN 'failed' WHEN NOT EXISTS(SELECT 1 FROM research_agent_tasks WHERE experiment_id=$1 AND user_id=$2 AND status<>'completed') THEN 'completed' ELSE 'running' END, completed_at=CASE WHEN EXISTS(SELECT 1 FROM research_agent_tasks WHERE experiment_id=$1 AND user_id=$2 AND status='failed') OR NOT EXISTS(SELECT 1 FROM research_agent_tasks WHERE experiment_id=$1 AND user_id=$2 AND status<>'completed') THEN now() ELSE NULL END WHERE e.id=$1 AND e.user_id=$2",
      [rows[0].experiment_id,userId]
    );
    return { matched: true, experimentId: rows[0].experiment_id, status };
  });
}
