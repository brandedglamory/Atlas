export async function persistArchiveBatch(sql, userId, items, submitted) {
  return sql.begin(async tx => {
    await tx.unsafe("SET LOCAL ROLE atlas_archive_writer");
    await tx.unsafe("SELECT set_config('atlas.user_id',$1,true)", [userId]);
    await tx.unsafe(
      "INSERT INTO knowledge_nodes(id,type,label,properties,source_url,observed_at) VALUES('source:internet-archive','source','Internet Archive',$1::jsonb,'https://archive.org/',now()) ON CONFLICT(id) DO UPDATE SET observed_at=now()",
      [JSON.stringify({ provider: "Internet Archive" })]
    );

    let stored = 0;
    for (const item of items) {
      const id = "archive:" + item.identifier;
      const url = "https://archive.org/details/" + encodeURIComponent(item.identifier);
      await tx.unsafe(
        "INSERT INTO knowledge_nodes(id,type,label,properties,source_url,observed_at) VALUES($1,'archive_item',$2,$3::jsonb,$4,now()) ON CONFLICT(id) DO UPDATE SET label=EXCLUDED.label,properties=EXCLUDED.properties,source_url=EXCLUDED.source_url,observed_at=EXCLUDED.observed_at",
        [id, item.title, JSON.stringify(item), url]
      );
      await tx.unsafe(
        "INSERT INTO knowledge_edges(from_id,to_id,relation,source_url,observed_at) VALUES($1,'source:internet-archive','sourced_from',$2,now()) ON CONFLICT(from_id,to_id,relation) DO UPDATE SET source_url=EXCLUDED.source_url,observed_at=EXCLUDED.observed_at",
        [id, url]
      );
      stored += 1;
    }

    await tx.unsafe(
      "INSERT INTO audit_events(user_id,action,entity_type,entity_id,details) VALUES($1,'archive.ingest','knowledge_graph','source:internet-archive',$2::jsonb)",
      [userId, JSON.stringify({ submitted, stored })]
    );
    return stored;
  });
}
