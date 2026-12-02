import {randomUUID} from 'node:crypto';
// XA keeps both data planes recoverable. Once the durable decision is commit,
// errors can only be reconciled by finishing that decision, never by rerunning
// a merge or discarding the original signed/audit evidence.
export async function beginClientMergeTransaction({journal,main,clinical,keepId,sourceIds,actorUserId,manifest}) {
  const ids=[keepId,...sourceIds].map(Number).sort((a,b)=>a-b);
  const locks=[];
  for(const clientId of ids){
    const lock=`client-merge:${clientId}`;
    const [[acquired]]=await main.execute('SELECT GET_LOCK(?,0) AS acquired',[lock]);
    if(Number(acquired?.acquired)!==1){for(const held of locks)await main.execute('SELECT RELEASE_LOCK(?)',[held]);throw Object.assign(new Error('These records are already being reviewed for merge. Retry when that review finishes.'),{status:409});}
    locks.push(lock);
  }
  const id=randomUUID(),mainXid=`client-merge:${id}:main`,clinicalXid=`client-merge:${id}:clinical`;
  const active=[];let decision=false,finished=false;
  const command=(connection,verb,xid)=>connection.query(`XA ${verb} '${xid}'`);
  const transaction={id,
    async commit(){
      for(const branch of active){await command(branch.connection,'END',branch.xid);branch.ended=true;await command(branch.connection,'PREPARE',branch.xid);branch.prepared=true;}
      decision=true;
      await journal.execute("UPDATE client_merge_operations SET state='committing' WHERE id=?",[id]);
      for(const branch of active){await command(branch.connection,'COMMIT',branch.xid);branch.committed=true;}
      await journal.execute("UPDATE client_merge_operations SET state='complete' WHERE id=?",[id]);finished=true;
    },
    async rollback(){
      if(finished)return;
      if(decision)throw Object.assign(new Error(`Merge ${id} needs commit reconciliation. Its records are preserved; do not repeat this merge.`),{status:503,code:'CLIENT_MERGE_RECONCILIATION_REQUIRED',mergeOperationId:id});
      let failed=false;
      for(const branch of active){try{if(!branch.ended)await command(branch.connection,'END',branch.xid);await command(branch.connection,'ROLLBACK',branch.xid);}catch{failed=true;}}
      await journal.execute('UPDATE client_merge_operations SET state=? WHERE id=?',[failed?'rollback_required':'rolled_back',id]);
      if(!failed)finished=true;
      if(failed)throw Object.assign(new Error(`Merge ${id} needs rollback reconciliation before retrying.`),{status:503,code:'CLIENT_MERGE_RECONCILIATION_REQUIRED',mergeOperationId:id});
    },
    async release(){for(const lock of locks)await main.execute('SELECT RELEASE_LOCK(?)',[lock]).catch(()=>{});}
  };
  try{
    const [pending]=await journal.execute(`SELECT id,keep_client_id,source_client_ids_json FROM client_merge_operations WHERE state NOT IN ('complete','rolled_back')`);
    if(pending.some(row=>[Number(row.keep_client_id),...(typeof row.source_client_ids_json==='string'?JSON.parse(row.source_client_ids_json):row.source_client_ids_json)].some(clientId=>ids.includes(Number(clientId)))))throw Object.assign(new Error('These clients have an unfinished merge. Reconcile that operation before starting another.'),{status:409});
    await journal.execute(`INSERT INTO client_merge_operations (id,keep_client_id,source_client_ids_json,actor_user_id,state,main_xid,clinical_xid,manifest_json) VALUES (?,?,?,?,'preparing',?,?,?)`,[id,keepId,JSON.stringify(sourceIds),actorUserId,mainXid,clinicalXid,JSON.stringify(manifest)]);
    for(const [connection,xid] of [[main,mainXid],[clinical,clinicalXid]]){await command(connection,'START',xid);active.push({connection,xid});}
    return transaction;
  }catch(error){try{if(active.length)await transaction.rollback();}finally{await transaction.release();}throw error;}
}

export async function reconcileClientMergeOperation({journal,main,clinical,id,apply=false,automationActor=null}) {
  let [[operation]]=await journal.execute('SELECT * FROM client_merge_operations WHERE id=?',[id]);
  if(!operation)throw Object.assign(new Error('Merge operation not found.'),{status:404});
  const locks=[];
  try {
    if(apply){
      const ids=[Number(operation.keep_client_id),...(typeof operation.source_client_ids_json==='string'?JSON.parse(operation.source_client_ids_json):operation.source_client_ids_json)].map(Number).sort((a,b)=>a-b);
      for(const clientId of ids){const key=`client-merge:${clientId}`;const [[row]]=await main.execute('SELECT GET_LOCK(?,0) AS acquired',[key]);if(Number(row?.acquired)!==1)throw new Error('The merge is still running. Do not reconcile an active operation.');locks.push(key);}
      [[operation]]=await journal.execute('SELECT * FROM client_merge_operations WHERE id=?',[id]);
    }
    const decision=operation.state==='committing'?'COMMIT':['preparing','rollback_required'].includes(operation.state)?'ROLLBACK':null;
    if(apply && decision){
      for(const [connection,xid] of [[main,operation.main_xid],[clinical,operation.clinical_xid]]) {
        if(!/^client-merge:[a-f0-9-]{36}:(main|clinical)$/.test(xid))throw new Error('Unexpected merge transaction identity.');
        try{await connection.query(`XA ${decision} '${xid}'`);}catch(error){if(error.code!=='ER_XAER_NOTA')throw error;}
      }
      await journal.execute(`UPDATE client_merge_operations SET state=?,manifest_json=JSON_SET(manifest_json,'$.reconciliation',CAST(? AS JSON)) WHERE id=?`,[decision==='COMMIT'?'complete':'rolled_back',JSON.stringify({automationActor,decision,at:new Date().toISOString()}),id]);
    }
    return {id:operation.id,state:operation.state,decision,applied:apply && !!decision};
  }finally{for(const key of locks)await main.execute('SELECT RELEASE_LOCK(?)',[key]).catch(()=>{});}
}
