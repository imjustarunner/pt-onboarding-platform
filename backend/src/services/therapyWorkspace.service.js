import pool from '../config/database.js';
import { authorizeBoard, boardTypes, priorBoardRequest, unpack } from './teachingBoard.service.js';
import { encryptChatText, decryptChatText } from './chatEncryption.service.js';
import { clinicalAudit } from './clinicalSessionAudit.service.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const TYPES=new Set(['session_focus','chat','share','drawing','response','viewed','rating','download']);
const MODES=new Set(['video','whiteboard','pdf','book','media','resource','assessment','activity','treatment','worksheet']);
const scope=c=>[c.kind,c.sessionId,c.generation || 0,c.agencyId];
export function validateArtifact(context,body) {
 const type=body?.type,payload=body?.payload;
 if((!TYPES.has(type)&&!boardTypes.has(type))||!payload||typeof payload!=='object'||Array.isArray(payload)) throw fail(400,'Invalid session content.');
 if(Buffer.byteLength(JSON.stringify(payload))>3*1024*1024) throw fail(413,'Session attachment must be under 2 MB.');
 if(boardTypes.has(type))return {type,payload};
 if(type==='share') {
  if(!['provider','client'].includes(context.role)) throw fail(403,'Session admission is required.');
  if(payload.mode==='treatment'&&context.role!=='provider') throw fail(403,'Only the provider may share a treatment plan.');
  if(!MODES.has(payload.mode)) throw fail(400,'Unknown session tool.');
  if(payload.mode==='worksheet'&&(context.role!=='provider'||!context.verifiedWorksheet))throw fail(403,'Choose an approved worksheet from this session.');
  if(payload.mode==='treatment'&&!context.clientId) throw fail(403,'Treatment plans require an identified client session.');
  if(payload.mode==='treatment'&&!context.verifiedTreatment) throw fail(403,'Select a treatment plan from this client’s record.');
  if(payload.url) { let url;try{url=new URL(payload.url);}catch{throw fail(400,'Enter a valid HTTPS link.');}if(url.protocol!=='https:')throw fail(400,'Use an HTTPS resource link.'); }
  if(payload.document && !/^data:application\/pdf;base64,JVBERi0[A-Za-z0-9+/=]+$/.test(payload.document))throw fail(400,'Choose a PDF document.');
  if(payload.questions && (!Array.isArray(payload.questions)||payload.questions.length>30||payload.questions.some(q=>typeof q!=='string'||q.length>500)))throw fail(400,'Use up to 30 short questions.');
 }
 if(type==='session_focus'&&(context.role!=='provider'||typeof payload.text!=='string'||!payload.text.trim()||payload.text.length>1200))throw fail(400,'Only the tutor can set a short session focus.');
 if(type==='chat'&&(typeof payload.text!=='string'||!payload.text.trim()||payload.text.length>4000))throw fail(400,'Write a message up to 4,000 characters.');
 if(type==='rating'&&(!context.clientId||context.role!=='client'))throw fail(403,'Only the identified client may rate their treatment plan.');
 if(type==='drawing'&&(!Array.isArray(payload.points)||payload.points.length>2000||payload.points.some(p=>!Array.isArray(p)||p.length!==2||p.some(n=>!Number.isFinite(n)||n<0||n>1000))||!/^#[a-f0-9]{6}$/i.test(payload.color)))throw fail(400,'Invalid drawing.');
 if(['response','viewed','rating','drawing','download'].includes(type)&&!Number.isSafeInteger(payload.shareId))throw fail(400,'Choose a shared session tool.');
 const fields={session_focus:['text'],chat:['text'],drawing:['shareId','color','points'],rating:['shareId','value'],download:['shareId'],viewed:['shareId','page'],response:['shareId','answers'],share:['mode','title','url','document','questions','description','planId','clientId','goals','versionId','screenOverlay']}[type];
 const clean=Object.fromEntries(fields.filter(key=>payload[key]!==undefined).map(key=>[key,payload[key]]));
 if(type==='share') {clean.title=String(clean.title||'').slice(0,150);clean.description=String(clean.description||'').slice(0,1000);if(clean.mode!=='treatment'){delete clean.planId;delete clean.clientId;delete clean.goals;}}
 if(type==='drawing') {
  if(!payload.points.length)throw fail(400,'Draw a stroke first.');
  clean.width=[2,4,8,14].includes(payload.width)?payload.width:4;
  clean.highlight=payload.highlight===true;
  if(payload.targetId!=null)clean.targetId=payload.targetId;
 }
 if(type==='share'&&payload.screenOverlay!==undefined){if(context.role!=='provider'||payload.mode!=='whiteboard'||typeof payload.screenOverlay!=='boolean')throw fail(403,'Only the host can prepare screen annotations.');}
 if(type==='share'&&payload.boardId!==undefined)clean.boardId=payload.boardId;
 return {type,payload:clean};
}
// Serialize authorization and content access against the same row as end/revoke.
async function authorizedWorkspace(context, operation, suppliedDb) {
 const db=suppliedDb||await pool.getConnection();
 try {
  if(!suppliedDb)await db.beginTransaction();
  let session;
  if(context.kind==='tutoring'&&context.learningWorkspace===true) {
   const [[appointment]]=await db.execute('SELECT status,provider_user_id,agency_id FROM appointments WHERE id=? FOR UPDATE',[context.appointmentId]);
   if(!appointment||Number(appointment.agency_id)!==Number(context.agencyId)||Number(appointment.provider_user_id)!==Number(context.providerId))throw fail(403,'This Learning Hub assignment changed. Reopen the current appointment.');
   if(context.historical!==true&&!['scheduled','confirmed','client_confirmed','in_progress'].includes(appointment.status))throw fail(410,'This appointment is closed.');
   const [[lesson]]=await db.execute('SELECT s.status,s.actual_ended_at FROM learning_class_sessions s JOIN learning_program_classes p ON p.id=s.learning_class_id WHERE s.id=? AND p.organization_id=? FOR UPDATE',[context.sessionId,context.agencyId]);
   if(!lesson)throw fail(404,'Learning session not found.');
   session={state:lesson.actual_ended_at||lesson.status==='ended'?'ended':'active'};
  }else{
   const [sessions]=await db.execute('SELECT * FROM clinical_video_sessions WHERE session_kind=? AND session_id=? AND generation=? AND agency_id=? FOR UPDATE',scope(context));
   session=sessions[0];
  }
  if(!session&&!(context.historical===true&&context.role==='provider'))throw fail(404,'Encounter not found.');
  if(context.historical!==true && session?.state!=='active')throw fail(410,'This encounter has ended.');
  if(context.historical && context.role!=='provider')throw fail(403,'Provider access is required.');
  if(context.role==='client' && !context.boardDevice) {
   const table=context.kind==='office'?'private_virtual_office_visits':context.kind==='tutoring'?'tutoring_session_visits':'counseling_session_visits';
   const office=context.kind==='office';
   const [visits]=await db.execute(`SELECT id FROM ${table} WHERE id=? AND status='admitted' AND ${office?'room_id=? AND generation=?':'session_id=? AND actor=?'}`,[context.visitId||0,context.sessionId,office?context.generation:context.actor]);
   if(!visits[0])throw fail(403,'Admission is required.');
  }
  const result=await operation(db);
  if(!suppliedDb)await db.commit();
  return result;
 }catch(error){if(!suppliedDb)await db.rollback();throw error;}finally{if(!suppliedDb)db.release();}
}
export async function readWorkspace(context, suppliedDb) {
 return authorizedWorkspace(context,async db=>{
 const afterId=Number(context.afterId)||0;
 if(!Number.isSafeInteger(afterId)||afterId<0)throw fail(400,'Invalid content cursor.');
 // Paired screens can read only their tutor-selected page. Private lesson ratings and chat stay in the Hub.
 const boardFilter=context.boardDevice?" AND board_id=? AND artifact_type IN ('drawing','board_prompt','board_lock','board_surface','board_clear','board_restore','board_tool_action','board_move','board_visibility','board_answer')":"";
 const [rows]=await db.execute(`SELECT id,actor,actor_role,artifact_type,payload_envelope,created_at FROM therapy_session_artifacts WHERE session_kind=? AND session_id=? AND generation=? AND agency_id=? AND id>?${boardFilter} ORDER BY id LIMIT 100`,[...scope(context),afterId,...(context.boardDevice?[context.boardId]:[])]);
 if(rows.length)await clinicalAudit(context,'clinical_content_read',{artifactIds:rows.map(r=>r.id)},db);
 return {actor:context.actor,hasMore:rows.length===100,nextCursor:rows.at(-1)?.id||afterId,artifacts:rows.filter(r=>context.role==='provider'||r.artifact_type!=='board_review').map(r=>({id:r.id,actor:r.actor,role:r.actor_role,type:r.artifact_type,payload:unpack(r),createdAt:r.created_at}))};
 },suppliedDb);
}
export async function appendWorkspace(context,body,suppliedDb) {
 const historical=context.closedLessonReview===true && context.kind==='tutoring' && context.role==='provider' && body?.type==='board_review';
 return authorizedWorkspace({...context,historical},async db=>{
 let {type,payload}=validateArtifact(context,body);
 const boardAction=boardTypes.has(type)||type==='drawing'||type==='share'&&['whiteboard','worksheet'].includes(payload.mode);
 const key=body.requestId||null;
 if(key){const prior=await priorBoardRequest(db,context,key);if(prior){if(prior.artifact_type!==type)throw fail(409,'This action has already been used.');return {artifact:{id:prior.id,actor:prior.actor,role:prior.actor_role,type,payload:unpack(prior)}};}}
 if(boardAction||type==='share'&&context.role!=='provider')payload=await authorizeBoard(db,context,type,payload);
 if(type==='board_prompt'&&payload.goalId&&context.validateBoardGoal)await context.validateBoardGoal(db,payload.goalId);
 if(['response','viewed','rating','drawing','download'].includes(type)) {
  const [rows]=await db.execute(`SELECT payload_envelope FROM therapy_session_artifacts WHERE session_kind=? AND session_id=? AND generation=? AND agency_id=? AND id=? AND artifact_type='share'`,[...scope(context),payload.shareId]);
  if(!rows[0])throw fail(404,'Shared item not found in this session.');
  const shared=JSON.parse(decryptChatText(JSON.parse(rows[0].payload_envelope)));
  if(type==='rating'&&(shared.mode!=='treatment'||Number(shared.clientId)!==Number(context.clientId)||!Number.isInteger(payload.value)||payload.value<1||payload.value>10))throw fail(400,'Rate your shared plan from 1 to 10.');
  if(type==='drawing'&&shared.mode!=='whiteboard')throw fail(400,'Open a shared whiteboard first.');
  if(type==='response'&&(!['assessment','activity'].includes(shared.mode)||!Array.isArray(payload.answers)||payload.answers.length!==(shared.questions||[]).length||payload.answers.some(a=>typeof a!=='string'||a.length>4000)))throw fail(400,'Complete the shared questions.');
 }
 const values=[...scope(context),context.actor,context.role,type,JSON.stringify(encryptChatText(JSON.stringify(payload)))];
 const [r]=(boardAction||key)?await db.execute('INSERT INTO therapy_session_artifacts (session_kind,session_id,generation,agency_id,actor,actor_role,artifact_type,payload_envelope,board_id,board_target_id,board_request_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[...values,payload.shareId||null,payload.targetId||null,key]):await db.execute('INSERT INTO therapy_session_artifacts (session_kind,session_id,generation,agency_id,actor,actor_role,artifact_type,payload_envelope) VALUES (?,?,?,?,?,?,?,?)',values);
 if(type==='board_review' && context.recordBoardReview)await context.recordBoardReview(db,payload,r.insertId);
 await clinicalAudit(context,type==='download'?'clinical_download_requested':'clinical_content_saved',{artifactId:r.insertId,artifactType:type},db);
 return {artifact:{id:r.insertId,actor:context.actor,role:context.role,type,payload,createdAt:new Date().toISOString()}};
 },suppliedDb);
}

export async function recordWorkspaceDownload(context,artifactId,suppliedDb) {
 if(!Number.isSafeInteger(artifactId)||artifactId<1)throw fail(400,'Choose a session attachment.');
 return authorizedWorkspace(context,async db=>{
  const [[artifact]]=await db.execute('SELECT id FROM therapy_session_artifacts WHERE session_kind=? AND session_id=? AND generation=? AND agency_id=? AND id=?',[...scope(context),artifactId]);
  if(!artifact)throw fail(404,'Attachment not found in this encounter.');
  await clinicalAudit(context,'clinical_download_requested',{artifactId},db);
  return {ok:true};
 },suppliedDb);
}
