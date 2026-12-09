import {createHash} from 'node:crypto';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail=message=>Object.assign(new Error(message),{status:409});
// The chart association may change in a reviewed same-person merge. Clinical
// content, original encounter identity, signatures, and claim payloads may not.
const recordEvidence=row=>Object.fromEntries(Object.entries(row).filter(([key])=>!['client_id','updated_at'].includes(key)));
const versionTables=['clinical_note_revisions','clinical_note_revision_signatures','clinical_note_revision_approvals','clinical_note_revision_heads','clinical_note_revision_audit'];
async function versionEvidence(db,note){
 const evidence=[];
 for(const table of versionTables){
  const order=table==='clinical_note_revision_heads'?'clinical_note_id':'id';
  const [rows]=await db.execute(`SELECT * FROM ${table} WHERE clinical_note_id=? AND agency_id=? ORDER BY ${order} FOR UPDATE`,[note.id,note.agency_id]);
  evidence.push({table,rows});
 }
 return digest(evidence);
}
async function optionalRows(db,table,ids){
 try{return (await db.execute(`SELECT * FROM ${table} WHERE client_id IN (${ids.map(()=>'?')}) ORDER BY id FOR UPDATE`,ids))[0];}
 catch(error){if(error.code==='ER_NO_SUCH_TABLE')return [];throw error;}
}
export async function prepareSignedClientMerge(db,{keepId,agencyId,sourceIds,mergeOperationId,actorUserId}, {ensureOriginal}={}){
 const ids=[...new Set(sourceIds.map(Number))];
 if(!ids.length)return {notes:[],addenda:[],claims:[]};
 let notes;
 try{[notes]=await db.execute(`SELECT * FROM clinical_notes WHERE client_id IN (${ids.map(()=>'?')}) AND provider_signed_at IS NOT NULL ORDER BY id FOR UPDATE`,ids);}
 catch(error){if(error.code==='ER_NO_SUCH_TABLE')notes=[];else throw error;}
 const retained=[];
 if(notes.length){
  const ensure=ensureOriginal || (await import('./clinicalNoteVersion.service.js')).ensureOriginalRevision;
  for(const note of notes){
   if(Number(note.agency_id)!==Number(agencyId))throw fail('A signed clinical record belongs to another agency. No charts were merged.');
   let session={};
   if(note.clinical_session_id){
    const [[row]]=await db.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=? FOR UPDATE',[note.clinical_session_id,agencyId]);
    if(!row || Number(row.client_id)!==Number(note.client_id))throw fail('A signed note and its encounter have different client identities. Review their existing association before merging.');
    session=row;
   }
   // Observation preserves an existing signature; it never creates a new human
   // signature/attestation. The immutable snapshot is captured before reassignment.
   let original;
   try{original=await ensure({db,note,session,signatureEvent:false});}
   catch(error){if(['ER_NO_SUCH_TABLE','ER_BAD_FIELD_ERROR'].includes(error.code))throw Object.assign(new Error('Clinical signature-history storage is unavailable. No records were merged; restore that storage before retrying.'),{status:503,cause:error});throw error;}
   if(!original?.id || !original.content_hash)throw fail('The original signed version could not be retained. No charts were merged.');
   retained.push({id:Number(note.id),agencyId:Number(agencyId),sourceClientId:Number(note.client_id),keepId:Number(keepId),originalRevisionId:Number(original.id),originalContentHash:original.content_hash,recordHash:digest(recordEvidence(note)),versionHash:await versionEvidence(db,note)});
  }
 }
 const additions=(await optionalRows(db,'clinical_note_addenda',ids)).filter(row=>row.author_signed_at);
 const addenda=additions.map(row=>{
  const parent=retained.find(note=>note.id===Number(row.clinical_note_id));
  if(!parent || Number(row.agency_id)!==Number(agencyId))throw fail('A signed addition lacks its original signed note. Review that record before merging.');
  return {id:Number(row.id),noteId:parent.id,agencyId:Number(agencyId),sourceClientId:Number(row.client_id),keepId:Number(keepId),originalRevisionId:parent.originalRevisionId,originalContentHash:parent.originalContentHash,recordHash:digest(recordEvidence(row))};
 });
 if(retained.length || addenda.length){
  if(!/^[a-f0-9-]{36}$/i.test(mergeOperationId || '') || !Number.isSafeInteger(Number(actorUserId)) || Number(actorUserId)<1)throw fail('An attributed merge operation is required to retain signed records.');
  for(const [type,records] of [['note',retained],['addendum',addenda]])for(const record of records){
   try{await db.execute(`INSERT INTO clinical_client_merge_reassociations(merge_operation_id,record_type,record_id,agency_id,clinical_note_id,source_client_id,target_client_id,original_revision_id,original_content_hash,actor_user_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,[mergeOperationId,type,record.id,agencyId,record.noteId || record.id,record.sourceClientId,keepId,record.originalRevisionId,record.originalContentHash,actorUserId]);}
   catch(error){if(error.code==='ER_NO_SUCH_TABLE')throw Object.assign(new Error('The reviewed client-merge schema is unavailable. No records were merged.'),{status:503,cause:error});throw error;}
  }
 }
 const claims=await optionalRows(db,'clinical_claims',ids);
 if(claims.some(row=>Number(row.agency_id)!==Number(agencyId)))throw fail('A claim belongs to another agency. No charts were merged.');
 return {notes:retained,addenda,claims:claims.map(row=>({id:Number(row.id),sourceClientId:Number(row.client_id),agencyId:Number(agencyId),keepId:Number(keepId),recordHash:digest(recordEvidence(row))}))};
}
export async function verifySignedClientMerge(db,retention){
 for(const note of retention.notes){
  const [[current]]=await db.execute('SELECT * FROM clinical_notes WHERE id=? AND agency_id=? FOR UPDATE',[note.id,note.agencyId]);
  if(!current || Number(current.client_id)!==note.keepId || digest(recordEvidence(current))!==note.recordHash || await versionEvidence(db,current)!==note.versionHash)throw fail('Signed clinical evidence changed during the merge. The merge was rolled back.');
 }
 for(const addition of retention.addenda){
  const [[current]]=await db.execute('SELECT * FROM clinical_note_addenda WHERE id=? AND agency_id=? FOR UPDATE',[addition.id,addition.agencyId]);
  if(!current || Number(current.client_id)!==addition.keepId || digest(recordEvidence(current))!==addition.recordHash)throw fail('Signed addition evidence changed during the merge. The merge was rolled back.');
 }
 for(const claim of retention.claims){
  const [[current]]=await db.execute('SELECT * FROM clinical_claims WHERE id=? AND agency_id=? FOR UPDATE',[claim.id,claim.agencyId]);
  if(!current || Number(current.client_id)!==claim.keepId || digest(recordEvidence(current))!==claim.recordHash)throw fail('A claim payload or financial history changed during the merge. The merge was rolled back.');
 }
}
