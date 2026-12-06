// Runs on one dedicated MySQL connection; never on an application pool.
// Recovery resumes only objects whose exact definitions this runner recognizes.
export async function bootstrapConversaRegistry(db, { statements, sourceSha256, hash, afterStep = async () => {} }) {
  const fail = message => { throw new Error(message); };
  if (sourceSha256 !== 'c5eb39684054c5443f715909208d66ae654724b7f2159fd7683a83c258f82830' || statements.length !== 5) fail('Unreviewed migration');
  const name = '1939_conversa_chat_attachment_lookup';
  const normalize = sql => String(sql).replace(/`/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const rows = async (sql, args = []) => (await db.query(sql, args))[0];
  const triggers = async () => rows(`SELECT TRIGGER_NAME AS name, EVENT_OBJECT_TABLE AS source, ACTION_TIMING AS timing, EVENT_MANIPULATION AS event, ACTION_STATEMENT AS body, DEFINER AS definer FROM information_schema.triggers WHERE trigger_schema=DATABASE()`);
  const tables = ['chat_message_attachments','chat_messages','chat_threads','users','agencies'];
  const edges = await rows(`SELECT k.TABLE_NAME AS child,k.REFERENCED_TABLE_NAME AS parent FROM information_schema.key_column_usage k JOIN information_schema.referential_constraints r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME AND r.TABLE_NAME=k.TABLE_NAME WHERE k.CONSTRAINT_SCHEMA=DATABASE() AND r.DELETE_RULE='CASCADE'`);
  const ancestors = new Set(['chat_message_attachments']);
  for(let previous=-1;previous!==ancestors.size;){previous=ancestors.size;for(const e of edges)if(ancestors.has(e.child))ancestors.add(e.parent);}
  if([...ancestors].some(table=>!tables.includes(table))) fail('Unreviewed cascading ancestor');
  const [principal] = await rows('SELECT CURRENT_USER() AS actor');
  const principalHash=hash(principal.actor);
  const held = tables.map((table,index)=>({name:`conversa_bootstrap_hold_delete_${index}`,table,event:'DELETE'}));
  held.push({name:'conversa_bootstrap_hold_update',table:'chat_message_attachments',event:'UPDATE'});
  const body="SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CONVERSA_ATTACHMENT_BOOTSTRAP_HOLD'";
  const proof={sourceSha256,principalHash,steps:[],fencesRetainedOnFailure:true,businessRowsChanged:0};
  const started=Date.now();let locked=false;
  await db.query('SET SESSION lock_wait_timeout=10');
  await db.query('SET SESSION innodb_lock_wait_timeout=10');
  const ledger=await rows('SELECT migration_name,success,error_message FROM migrations_log WHERE migration_name=?',[name]);
  if(ledger.length && (Number(ledger[0].success)!==1 || !String(ledger[0].error_message).includes(sourceSha256)))fail('Existing ledger needs independent review');
  try {
    // Install the removal/path-change fence before CREATE TABLE. Inserts remain
    // available. The boundary begins only when every cascade ancestor is fenced.
    for(const hold of held){
      const installed=(await triggers()).find(t=>t.name===hold.name);
      if(installed){if(installed.source!==hold.table||installed.event!==hold.event||installed.timing!=='BEFORE'||normalize(installed.body)!==normalize(body)||hash(installed.definer)!==principalHash)fail('Unexpected bootstrap trigger');}
      else await db.query(`CREATE TRIGGER ${hold.name} BEFORE ${hold.event} ON ${hold.table} FOR EACH ROW ${body}`);
    }
    proof.fenceEstablishedAt=new Date().toISOString();await afterStep('fenced');
    const present=await rows("SELECT TABLE_NAME AS name FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='communication_private_chat_objects'");
    if(!present.length) await db.query(statements[0]);
    const shape=await rows("SELECT COLUMN_NAME AS name,COLUMN_TYPE AS type,IS_NULLABLE AS nullable FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='communication_private_chat_objects' ORDER BY ORDINAL_POSITION");
    if(JSON.stringify(shape.map(c=>[c.name,c.type,c.nullable]))!==JSON.stringify([['object_key','varbinary(2048)','NO'],['first_attachment_id','int','YES'],['first_seen_at','timestamp(6)','NO']]))fail('Unexpected registry shape');
    const primary=await rows("SHOW INDEX FROM communication_private_chat_objects WHERE Key_name='PRIMARY'");
    const [engine]=await rows("SELECT ENGINE AS engine FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='communication_private_chat_objects'");
    if(primary.length!==1||primary[0].Column_name!=='object_key'||Number(primary[0].Non_unique)!==0||primary[0].Sub_part!==null||engine.engine!=='InnoDB')fail('Unexpected registry primary key or engine');
    await afterStep('table');
    proof.lockStartedAt=new Date().toISOString();await db.query('LOCK TABLES chat_message_attachments WRITE, communication_private_chat_objects WRITE');locked=true;
    const index=await rows("SHOW INDEX FROM chat_message_attachments WHERE Key_name='idx_chat_attachment_storage_path'");
    if(!index.length)await db.query(statements[1]);
    else if(index.length!==1||index[0].Column_name!=='file_path'||Number(index[0].Sub_part)!==191||Number(index[0].Non_unique)!==1)fail('Unexpected registry source index');
    await afterStep('index');
    for(const [i,event] of [[2,'INSERT'],[3,'UPDATE']]){
      const triggerName=`conversa_private_chat_object_${event.toLowerCase()}`;
      const expectedBody=statements[i].slice(statements[i].indexOf('FOR EACH ROW')+12).trim();
      const existing=(await triggers()).find(t=>t.name===triggerName);
      if(existing){if(existing.source!=='chat_message_attachments'||existing.event!==event||existing.timing!=='AFTER'||normalize(existing.body)!==normalize(expectedBody)||hash(existing.definer)!==principalHash)fail('Unexpected permanent capture trigger');}
      else await db.query(statements[i]);
      await afterStep(event.toLowerCase());
    }
    await db.query(statements[4]);
    // No aliases while LOCK TABLES is held. A zero count proves all supported
    // current references are captured before any removal can resume.
    const [coverage]=await rows(`SELECT COUNT(*) AS missing FROM chat_message_attachments WHERE REGEXP_LIKE(file_path,'^(/?(uploads/)+)?challenge_workouts/[^/]+$','c') AND INSTR(file_path,CHAR(92))=0 AND INSTR(file_path,CHAR(0))=0 AND CAST(SUBSTRING_INDEX(file_path,'/',-1) AS BINARY) NOT IN(CAST('.' AS BINARY),CAST('..' AS BINARY)) AND NOT EXISTS(SELECT 1 FROM communication_private_chat_objects WHERE object_key=CAST(SUBSTRING_INDEX(file_path,'/',-2) AS BINARY))`);
    if(Number(coverage.missing)!==0)fail('Registry capture incomplete');
    proof.coverage=coverage;proof.lockReleasedAt=new Date().toISOString();await afterStep('captured');
    await db.query('UNLOCK TABLES');locked=false;
    if(!ledger.length)await db.query('INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,?,1,?)',[name,Date.now()-started,'Codex release coordinator; standing release authorization; exact source sha256 '+sourceSha256]);
    // Definitions are checked again before removing only our own temporary fence.
    for(const hold of held){const installed=(await triggers()).find(t=>t.name===hold.name);if(!installed||normalize(installed.body)!==normalize(body)||hash(installed.definer)!==principalHash)fail('Bootstrap fence changed');}
    for(const hold of held)await db.query(`DROP TRIGGER ${hold.name}`);
    proof.fencesRetainedOnFailure=false;proof.finishedAt=new Date().toISOString();proof.durationMs=Date.now()-started;proof.ready=true;
    return proof;
  } finally {if(locked)await db.query('UNLOCK TABLES').catch(()=>{});}
}
