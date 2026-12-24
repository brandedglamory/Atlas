const NODE_UPSERT_SQL = `INSERT INTO public.knowledge_nodes(id,type,label,properties,source_url)
SELECT input_rows.id,input_rows.type,input_rows.label,COALESCE(input_rows.properties,'{}'::jsonb),input_rows.source_url
FROM jsonb_to_recordset($1::jsonb) AS input_rows(id text,type text,label text,properties jsonb,source_url text)
ON CONFLICT(id) DO UPDATE SET label=EXCLUDED.label,properties=EXCLUDED.properties,source_url=EXCLUDED.source_url,observed_at=now()`;

const EDGE_UPSERT_SQL = `INSERT INTO public.knowledge_edges(from_id,to_id,relation,source_url)
SELECT input_rows.from_id,input_rows.to_id,input_rows.relation,input_rows.source_url
FROM jsonb_to_recordset($1::jsonb) AS input_rows(from_id text,to_id text,relation text,source_url text)
ON CONFLICT(from_id,to_id,relation) DO UPDATE SET source_url=EXCLUDED.source_url,observed_at=now()`;

function nonEmptyString(value,label,maxLength=512){
 if(typeof value!=="string"||!value.trim()||value.length>maxLength)throw new Error(label+" must be a non-empty bounded string");
 return value;
}

function normalizeNode(node){
 if(!node||typeof node!=="object"||Array.isArray(node))throw new Error("Knowledge node must be an object");
 const properties=node.properties??{};
 if(!properties||typeof properties!=="object"||Array.isArray(properties))throw new Error("Knowledge node properties must be an object");
 return {
  id:nonEmptyString(node.id,"Knowledge node id",256),
  type:nonEmptyString(node.type,"Knowledge node type",128),
  label:nonEmptyString(node.label,"Knowledge node label",512),
  properties,
  source_url:nonEmptyString(node.source_url,"Knowledge node source URL",2048),
 };
}

function normalizeEdge(edge){
 if(!edge||typeof edge!=="object"||Array.isArray(edge))throw new Error("Knowledge edge must be an object");
 return {
  from_id:nonEmptyString(edge.from_id,"Knowledge edge from_id",256),
  to_id:nonEmptyString(edge.to_id,"Knowledge edge to_id",256),
  relation:nonEmptyString(edge.relation,"Knowledge edge relation",128),
  source_url:nonEmptyString(edge.source_url,"Knowledge edge source URL",2048),
 };
}

function chunks(items,size){
 const result=[];
 for(let index=0;index<items.length;index+=size)result.push(items.slice(index,index+size));
 return result;
}

export async function upsertKnowledgeGraphBatch(sql,{nodes=[],edges=[],batchSize=200}={}){
 if(!sql||typeof sql.unsafe!=="function"||typeof sql.json!=="function")throw new Error("A role-scoped SQL client with JSON parameter support is required");
 if(!Array.isArray(nodes)||!Array.isArray(edges))throw new Error("Knowledge graph nodes and edges must be arrays");
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>500)throw new Error("Knowledge graph batch size must be an integer from 1 to 500");

 const uniqueNodes=new Map();
 for(const node of nodes){const normalized=normalizeNode(node);uniqueNodes.set(normalized.id,normalized)}
 const uniqueEdges=new Map();
 for(const edge of edges){const normalized=normalizeEdge(edge);uniqueEdges.set(normalized.from_id+"\u0000"+normalized.to_id+"\u0000"+normalized.relation,normalized)}

 const nodeRows=[...uniqueNodes.values()];
 const edgeRows=[...uniqueEdges.values()];
 const nodeChunks=chunks(nodeRows,batchSize);
 const edgeChunks=chunks(edgeRows,batchSize);
 for(const batch of nodeChunks)await sql.unsafe(NODE_UPSERT_SQL,[sql.json(batch)]);
 for(const batch of edgeChunks)await sql.unsafe(EDGE_UPSERT_SQL,[sql.json(batch)]);
 return {
  nodeUpsertAttempts:nodeRows.length,
  edgeUpsertAttempts:edgeRows.length,
  nodeBatchCount:nodeChunks.length,
  edgeBatchCount:edgeChunks.length,
 };
}
