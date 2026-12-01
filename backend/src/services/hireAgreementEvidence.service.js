import {createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {isStaffAccount} from '../utils/staffEligibility.js';
import {isEmploymentContract} from '../utils/contractSignatureFields.js';
import pool from '../config/database.js';
import StorageService from './storage.service.js';
import {hiringWorkspaceCompanies} from './hiringWorkspace.service.js';
import {encryptGuardianIntake} from './guardianIntakeEncryption.service.js';
import {PREHIRE_OVERRIDE_PREFIX} from '../utils/hirePrehireStepOverrides.js';
const fail=(status,message)=>Object.assign(new Error(message),{status});
export async function authorizeHireEvidence({actorUserId,agencyId,companyId,userId},d={}){
 if(![actorUserId,agencyId,userId].every(id=>Number.isSafeInteger(Number(id))&&Number(id)>0))throw fail(400,'Choose a company and applicant.');
 if(companyId&&Number(companyId)!==Number(agencyId))throw fail(403,'Choose the current company.');
 if(!(await(d.companies||hiringWorkspaceCompanies)(actorUserId,d)).some(a=>Number(a.id)===Number(agencyId)))throw fail(403,'Hiring access is required for this company.');
 const [[member]]=await(d.db||pool).execute('SELECT u.role,u.is_assistant_account FROM users u JOIN user_agencies ua ON ua.user_id=u.id WHERE u.id=? AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1',[userId,agencyId]);
 if(!member||!isStaffAccount(member))throw fail(404,'Staff applicant not found in this company.');
}
export async function signedAgreementChoices(input,d={}){
 await authorizeHireEvidence(input,d);
 const [rows]=await(d.db||pool).execute(`SELECT sd.id,t.title,sd.signed_at,sd.audit_trail,t.metadata FROM signed_documents sd JOIN tasks t ON t.id=sd.task_id
  WHERE sd.user_id=? AND t.assigned_to_user_id=? AND t.assigned_to_agency_id=? AND sd.signed_pdf_path IS NOT NULL

  ORDER BY sd.id DESC`,[input.userId,input.userId,input.agencyId]);
 return rows.filter(row=>{let audit=row.audit_trail;try{if(typeof audit==='string')audit=JSON.parse(audit);}catch{return false;}return isEmploymentContract(row.metadata)&&!!audit?.adminCountersign?.signedAt;}).map(({metadata,audit_trail,...row})=>row);
}
export async function recordHireAgreementEvidence(input,d={}){
 await authorizeHireEvidence(input,d);
 if(input.reviewed!==true)throw fail(400,'Confirm that you reviewed the signed agreement for this applicant.');
 const note=String(input.note||'').trim();
 if(note.length<8||note.length>2000)throw fail(400,'Describe the signed agreement and where it came from.');
 if(input.signedDocumentId&&input.file)throw fail(400,'Choose either an uploaded agreement or an agreement signed in the app.');
 let file=null,evidence;
 if(input.signedDocumentId){
  const match=(await signedAgreementChoices(input,d)).find(doc=>Number(doc.id)===Number(input.signedDocumentId));
  if(!match)throw fail(404,'Choose a signed employment agreement belonging to this applicant and company.');
  evidence={source:'signed_in_app',signedDocumentId:Number(match.id),title:match.title};
 }else{
  if(!input.file?.buffer||input.file.buffer.length>10*1024*1024||input.file.mimetype!=='application/pdf'||!input.file.buffer.subarray(0,1024).includes(Buffer.from('%PDF-')))throw fail(400,'Attach a signed PDF up to 10 MB.');
  try{const pdf=await PDFDocument.load(input.file.buffer,{updateMetadata:false});if(!pdf.getPageCount())throw new Error();}catch{throw fail(400,'The PDF could not be opened. Upload a readable signed copy.');}
  const signingDate=new Date(input.signedDate+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(input.signedDate||'')||!Number.isFinite(signingDate.getTime())||signingDate.toISOString().slice(0,10)!==input.signedDate||input.signedDate>new Date().toISOString().slice(0,10))throw fail(400,'Enter the actual signing date, no later than today.');
  evidence={source:'externally_signed',signedDate:input.signedDate,sha256:createHash('sha256').update(input.file.buffer).digest('hex')};
 }
 const db=await(d.db||pool).getConnection();let saved=false;
 try{
  await db.beginTransaction();
  const [[user]]=await db.execute('SELECT id,role,status,is_active,is_archived FROM users WHERE id=? FOR UPDATE',[input.userId]);
  if(!user||!isStaffAccount(user)||!Number(user.is_active)||Number(user.is_archived)||!['PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW'].includes(user.status))throw fail(409,'Open the applicant’s pre-hire process before recording an agreement. Existing employee records are not changed here.');
  const state=await(d.state|| (async id=>(await import('../controllers/prehirePortal.controller.js')).portalStateForUser(id)))(input.userId);
  if(Number(state.agency.id)!==Number(input.agencyId)||state.journey?.prehireCompletedAt)throw fail(409,'This pre-hire process is closed or belongs to another company.');
  const agreements=state.workflow.steps.pre_hire.filter(step=>step.key==='agreement'||step.task?.metadata?.contractGeneration||step.task?.metadata?.employmentContract||step.task?.metadata?.autoFromSendPreHire);
  if(!agreements.length)throw fail(409,'Refresh the pre-hire checklist before attaching agreement evidence.');
  if(input.file){
   file=await(d.saveFile||StorageService.saveAdminDoc.bind(StorageService))(input.file.buffer,input.file.originalname,'application/pdf');
   const [doc]=await db.execute(`INSERT INTO user_admin_docs(user_id,title,doc_type,note_text,storage_path,original_name,mime_type,created_by_user_id)
     VALUES (?,?,'employment_contract',?,?,?,'application/pdf',?)`,[input.userId,'Externally signed employment agreement',JSON.stringify({agencyId:input.agencyId,...evidence}),file.relativePath,input.file.originalname,input.actorUserId]);
   evidence.documentId=doc.insertId;
  }
  const [[actor]]=await db.execute('SELECT first_name,last_name FROM users WHERE id=?',[input.actorUserId]);
  if(!actor)throw fail(403,'Staff reviewer unavailable.');
  const event={actorUserId:Number(input.actorUserId),actorName:`${actor.first_name||''} ${actor.last_name||''}`.trim(),reason:note,at:new Date().toISOString(),active:true,evidence};
  for(const step of agreements){
   const key=PREHIRE_OVERRIDE_PREFIX+step.key;
   const [[old]]=await db.execute("SELECT step_key FROM hire_portal_submissions WHERE user_id=? AND phase='pre_hire' AND step_key=? FOR UPDATE",[input.userId,key]);
   if(old)throw fail(409,'Agreement evidence is already recorded for this step. Review the saved evidence instead of replacing it.');
   await db.execute(`INSERT INTO hire_portal_submissions(user_id,phase,step_key,encrypted_value,completed_at) VALUES (?,'pre_hire',?,?,CURRENT_TIMESTAMP)`,
    [input.userId,key,JSON.stringify((d.encrypt||encryptGuardianIntake)(JSON.stringify({type:'staff_pre_hire_override',...event,history:[event]})))]);
  }
  await db.execute(`INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES ('prehire_agreement_evidence_recorded',?,?,?)`,[input.actorUserId,input.agencyId,JSON.stringify({candidateUserId:input.userId,evidence,signatureCreated:false,steps:agreements.map(s=>s.key)})]);
  await db.commit();saved=true;return{ok:true,evidence,signatureCreated:false,message:'Signed agreement recorded. Finish any remaining pre-hire requirements, then review and move to onboarding.'};
 }catch(error){await db.rollback();throw error;}finally{db.release();if(file&&!saved){try{await(d.deleteFile||StorageService.deleteAdminDoc.bind(StorageService))(file.relativePath);}catch{console.error('Uncommitted agreement upload needs storage cleanup.');}}}
}

export async function readAgreementEvidence(input,d={}) {
 await authorizeHireEvidence(input,d);
 if(!Number.isSafeInteger(Number(input.documentId))||Number(input.documentId)<1)throw fail(400,'Choose a saved agreement.');
 const [[doc]]=await(d.db||pool).execute("SELECT storage_path,note_text,mime_type FROM user_admin_docs WHERE id=? AND user_id=? AND doc_type='employment_contract'",[input.documentId,input.userId]);
 let details;try{details=JSON.parse(doc?.note_text||'{}');}catch{}
 if(!doc||Number(details?.agencyId)!==Number(input.agencyId))throw fail(404,'Agreement evidence not found in this company.');
 await(d.db||pool).execute("INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES ('prehire_agreement_evidence_viewed',?,?,?)",[input.actorUserId,input.agencyId,JSON.stringify({candidateUserId:input.userId,documentId:input.documentId})]);
 return(d.readFile||StorageService.readObject.bind(StorageService))(doc.storage_path);
}
