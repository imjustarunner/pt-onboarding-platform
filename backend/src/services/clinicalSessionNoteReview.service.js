import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalEligibilityService from './clinicalEligibility.service.js';
import { resolveClientRecordAccess } from './clientRecordAccess.service.js';
import { canReadClientCareContext } from './clientCareReadAccess.service.js';
import { maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
const object=value=>{try{return typeof value==='string'?JSON.parse(value):value || {};}catch{return {};}};
const fail=(status,message)=>Object.assign(new Error(message),{status});

/** Review a real provider's session as the authenticated reviewer. Never create
 * a draft, change ownership, or route a review through another user's writer.
 */
export function createClinicalSessionNoteReview({db=pool,clinical=clinicalPool,agencyAccess=ClinicalEligibilityService.ensureAgencyAccess.bind(ClinicalEligibilityService),clientAccess=resolveClientRecordAccess,careAccess=canReadClientCareContext,decrypt=maybeDecryptNotePayload}={}) {
  return async function review({actor,sessionId,agencyId}) {
    if(!Number(actor?.id))throw fail(401,'Sign in before reviewing a session note.');
    if(![sessionId,agencyId].every(id=>Number.isSafeInteger(Number(id))&&Number(id)>0))throw fail(400,'Choose a clinical session and practice.');
    await agencyAccess({reqUser:actor,agencyId:Number(agencyId)});
    const [[session]]=await clinical.execute('SELECT id,agency_id,client_id,provider_user_id,office_event_id FROM clinical_sessions WHERE id=? AND agency_id=?',[Number(sessionId),Number(agencyId)]);
    if(!session)throw fail(404,'Clinical session not found in this practice.');
    const access=await clientAccess({userId:actor.id,role:actor.role,clientId:session.client_id});
    const owner=Number(session.provider_user_id)===Number(actor.id);
    let relationship=owner?'assigned_provider':null;
    if(!relationship){
      const [[assignment]]=await db.execute("SELECT id FROM supervisor_assignments WHERE agency_id=? AND supervisor_id=? AND supervisee_id=? AND supervisor_type='clinical' LIMIT 1",[Number(agencyId),actor.id,session.provider_user_id]);
      if(assignment)relationship='supervisor';
      else if(['admin','super_admin'].includes(actor.role))relationship='administrator';
    }
    if(!relationship)throw fail(403,'Only the assigned provider, their supervisor, or an authorized administrator can review this session note.');
    if(!access.ok && !(relationship==='supervisor' && await careAccess({userId:actor.id,role:actor.role,client:access.client})))throw fail(access.status || 403,'Client record access is required.');
    const [[provider]]=await db.execute('SELECT first_name,last_name FROM users WHERE id=?',[session.provider_user_id]);
    const [notes]=await clinical.execute(`SELECT id,title,provider_signed_at,metadata_json FROM clinical_notes
      WHERE clinical_session_id=? AND agency_id=? AND client_id=? AND is_deleted=0
      ORDER BY (provider_signed_at IS NOT NULL) DESC,id DESC LIMIT 20`,[session.id,session.agency_id,session.client_id]);
    const privateEntry=row=>{const meta=object(row.metadata_json);return [true,1,'true','1'].includes(meta.restricted)||[true,1,'true','1'].includes(meta.privatePsychotherapyNote);};
    const note=notes.find(row=>owner || !privateEntry(row));
    if(!owner && notes.length && !note)throw fail(403,'This note has additional privacy restrictions.');
    let draft=null;
    if(!note){
      const [drafts]=await db.execute(`SELECT id,input_text,output_json,updated_at FROM clinical_note_drafts
        WHERE clinical_session_id=? AND agency_id=? AND client_id=? AND user_id=? AND archived_at IS NULL
        ORDER BY updated_at DESC,id DESC LIMIT 1`,[session.id,session.agency_id,session.client_id,session.provider_user_id]);
      const row=drafts[0];
      if(row){
        const output=object(decrypt(row.output_json));
        if(!owner && privateEntry({metadata_json:output.meta || {}}))throw fail(403,'This draft has additional privacy restrictions.');
        draft={id:row.id,inputText:decrypt(row.input_text),output,updatedAt:row.updated_at};
      }
    }
    let canDocumentForRenderer=false;
    if (!owner && !note && !draft && ['admin','super_admin'].includes(actor.role)) {
      try {
        const [[visit]]=await clinical.execute('SELECT * FROM clinical_sessions WHERE id=? AND agency_id=? AND client_id=?',[session.id,session.agency_id,session.client_id]);
        const {coveringNoteAuthority}=await import('./coveringNoteAttestation.service.js');
        await coveringNoteAuthority(actor,{created_by_user_id:actor.id,clinical_session_id:session.id,agency_id:session.agency_id,client_id:session.client_id},visit);
        canDocumentForRenderer=true;
      } catch { /* The session remains readable when clinical signing eligibility cannot be established. */ }
    }
    return {canDocumentForRenderer,sessionId:session.id,clientId:session.client_id,agencyId:session.agency_id,providerUserId:session.provider_user_id,
      providerName:[provider?.first_name,provider?.last_name].filter(Boolean).join(' ') || `Provider #${session.provider_user_id}`,
      relationship,readOnly:!owner || !!note,canAuthor:owner && !note,
      note:note?{id:note.id,title:note.title,signed:!!note.provider_signed_at}:null,draft};
  };
}
export const reviewClinicalSessionNote=createClinicalSessionNoteReview();
