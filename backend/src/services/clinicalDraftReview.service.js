import pool from '../config/database.js';
import {requireNarrivaClient} from './narrivaAccess.service.js';
import {isFullyLicensedCredentialText} from '../utils/credentialNormalization.js';
import {maybeDecryptNotePayload} from './clinicalNoteCrypto.service.js';
import {isQuickCopyDraft} from '../utils/therapyNotesQuickGenerator.js';

const parse=value=>{try{return typeof value==='string'?JSON.parse(value):value || {};}catch{return {};}};
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function createClinicalDraftReview({db=pool,clientAccess=requireNarrivaClient,decrypt=maybeDecryptNotePayload}={}) {
  return async function review({draftId,user}) {
    if(!Number.isSafeInteger(Number(draftId)) || Number(draftId)<=0) throw fail(400,'Select a saved clinical draft.');
    const [[reference]]=await db.execute('SELECT id,user_id,agency_id,client_id,archived_at FROM clinical_note_drafts WHERE id=?',[Number(draftId)]);
    if(!reference || reference.archived_at || !reference.client_id) throw fail(404,'The saved clinical draft is unavailable.');
    await clientAccess(user,reference.agency_id,reference.client_id);
    if(Number(user.id)!==Number(reference.user_id)) {
      const [[supervisor]]=await db.execute("SELECT u.credential FROM supervisor_assignments sa JOIN users u ON u.id=sa.supervisor_id WHERE sa.agency_id=? AND sa.supervisee_id=? AND sa.supervisor_id=? AND sa.supervisor_type='clinical' LIMIT 1",[reference.agency_id,reference.user_id,user.id]);
      if(!supervisor || !isFullyLicensedCredentialText(supervisor.credential)) throw fail(403,'Only this draft’s author or assigned licensed clinical supervisor may review it.');
    }
    const [[draft]]=await db.execute('SELECT * FROM clinical_note_drafts WHERE id=? AND user_id=? AND agency_id=? AND client_id=? AND archived_at IS NULL',[reference.id,reference.user_id,reference.agency_id,reference.client_id]);
    if(!draft || isQuickCopyDraft(draft)) throw fail(404,'The saved clinical draft is unavailable.');
    const output=parse(decrypt(draft.output_json));
    if(output.meta?.restricted || output.meta?.privatePsychotherapyNote) throw fail(403,'This restricted draft is outside the shared clinical review.');
    const sections={...(output.sections || {}),...(output.meta?.sectionOverrides || {})};
    return {id:draft.id,agencyId:draft.agency_id,clientId:draft.client_id,authorUserId:draft.user_id,updatedAt:draft.updated_at,serviceCode:draft.service_code,dateOfService:draft.date_of_service,sections,structuredChart:output.meta?.structuredChart || null,readOnly:true,signed:false};
  };
}
export const reviewClinicalDraft=createClinicalDraftReview();
