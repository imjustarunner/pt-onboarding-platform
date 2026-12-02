import {randomBytes} from 'node:crypto';
import pool from '../config/database.js';
import {transitionHash,permittedTransitionRelationship} from './portalTransitionCampaignPolicy.js';
import {normalizeSmsPhone} from '../utils/smsThreadIdentity.js';
import {CLIENT_TEXT_CONSENT_VERSION,clientTextPrograms,clientTextDisclosure,recordAffirmativeClientTexts} from './clientTextConsent.service.js';

const fail = (message,status=409) => Object.assign(new Error(message),{status});
const tokenPattern=/^[a-f0-9]{64}$/;
export async function createTransitionTextLink(item,recipient,db=pool) {
  const token=randomBytes(32).toString('hex');
  const phone=normalizeSmsPhone(recipient.phone);
  await db.execute(`INSERT INTO portal_transition_text_links
    (token_hash,queue_id,agency_id,client_id,guardian_user_id,recipient_hash,phone_hash,expires_at)
    VALUES (?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 DAY))`,
  [transitionHash(token),item.id,item.agency_id,item.client_id,item.guardian_user_id,item.recipient_hash,phone?transitionHash(phone):null]);
  return `https://auricwell.com/api/public/portal-transition-texts/${token}`;
}

export async function transitionTextContext(token,{db=pool,loadPrograms=clientTextPrograms,lock=false}={}) {
  if (!tokenPattern.test(String(token||''))) throw fail('This private link is unavailable. Use your portal or contact your care team.',404);
  const [[link]]=await db.execute(`SELECT t.*,u.email,
      COALESCE(NULLIF(u.phone_number,''),NULLIF(u.personal_phone,''),NULLIF(u.work_phone,'')) AS phone,
      cg.access_enabled,cg.permissions_json,a.name AS agency_name
    FROM portal_transition_text_links t
    JOIN portal_transition_campaign_queue q ON q.id=t.queue_id
    JOIN user_communications comm ON comm.id=q.communication_id AND ((q.sent_at IS NOT NULL AND q.external_message_id IS NOT NULL)
      OR comm.sent_at IS NOT NULL OR comm.external_message_id IS NOT NULL)
    JOIN users u ON u.id=t.guardian_user_id JOIN clients c ON c.id=t.client_id AND c.agency_id=t.agency_id
    JOIN agencies a ON a.id=t.agency_id JOIN client_guardians cg ON cg.client_id=t.client_id AND cg.guardian_user_id=t.guardian_user_id
    WHERE t.token_hash=? AND t.expires_at>UTC_TIMESTAMP() AND cg.access_enabled=1
      AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
      AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
      AND UPPER(u.status) IN ('ACTIVE','PENDING','PENDING_SETUP','INVITED') AND u.role IN ('client','client_guardian','guardian')
      AND c.status='ACTIVE' AND c.compliance_archived_at IS NULL AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
      AND NOT EXISTS (SELECT 1 FROM client_portal_independence i WHERE i.client_id=c.id AND i.status='active' AND i.user_id<>u.id AND cg.relationship_type<>'self')
      ${lock?'FOR UPDATE':''}`,[transitionHash(token)]);
  const phone=normalizeSmsPhone(link?.phone);
  if (!link || !permittedTransitionRelationship(link) || link.recipient_hash!==transitionHash(link.email)
    || link.phone_hash!==(phone?transitionHash(phone):null)) throw fail('This link expired or your contact details or access changed. Use your portal or contact your care team.',410);
  const programs=await loadPrograms(link.agency_id);
  if (!programs.reminders || !programs.care || programs.reminders.scope!==programs.care.scope) throw fail('Text enrollment is temporarily unavailable. Please contact your care team.');
  const disclosure=clientTextDisclosure(programs.reminders);
  const revision=transitionHash(JSON.stringify([link.token_hash,link.phone_hash,CLIENT_TEXT_CONSENT_VERSION,disclosure,
    programs.reminders.phone_number,programs.care.phone_number,programs.reminders.scope]));
  return {link,phone,programs,disclosure,revision,version:CLIENT_TEXT_CONSENT_VERSION};
}

export async function confirmTransitionTexts({token,input},{db=pool,context=transitionTextContext,record=recordAffirmativeClientTexts,now=()=>new Date()}={}) {
  const current=await context(token,{db});
  if (input?.confirm!=='yes' || input?.version!==current.version || input?.revision!==current.revision) throw fail('Review the current agreement before confirming.');
  if (!current.phone) throw fail('Use START from your phone or contact your care team to save your phone number.');
  if (current.link.consent_at) return {alreadySaved:true};
  const collectedAt=now().toISOString();
  return record({agencyId:current.link.agency_id,clientId:current.link.client_id,recipientUserId:current.link.guardian_user_id,
    phone:current.phone,source:'email_confirmation',reference:`portal-transition:${current.link.token_hash}`,version:current.version,
    disclosure:current.disclosure,collectedAt,purposes:['reminders','care'],guardianAccountScope:true,restoreCategories:true},
  {db,beforeRecord:async connection=>{
    // Stored with consent in the same transaction. GET is read-only; duplicate
    // POSTs cannot restore categories declined after the original agreement.
    const fresh=await context(token,{db:connection,lock:true});
    if (fresh.revision!==current.revision || fresh.link.consent_at) throw fail('Your consent was already saved or the agreement changed. Reopen this link to review.');
    await connection.execute('UPDATE portal_transition_text_links SET consent_at=? WHERE token_hash=? AND consent_at IS NULL',[new Date(collectedAt),current.link.token_hash]);
  }});
}
