export async function loadPublicKnowledgeGraph(sql, limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("Public knowledge graph limit must be an integer from 1 to 100");
  }

  const nodes = await sql.unsafe(
    "SELECT id,type,label,properties,source_url,observed_at FROM knowledge_nodes WHERE type <> 'archive_item' ORDER BY observed_at DESC LIMIT $1",
    [limit]
  );
  const edges = await sql.unsafe(
    "SELECT from_id,to_id,relation,source_url,observed_at FROM knowledge_edges WHERE from_id IN (SELECT id FROM knowledge_nodes WHERE type <> 'archive_item') AND to_id IN (SELECT id FROM knowledge_nodes WHERE type <> 'archive_item') ORDER BY observed_at DESC LIMIT $1",
    [limit * 2]
  );
  return { nodes, edges };
}
