import pool from '../config/database.js';
import { familyNotificationInvitationContext, familyContactHash, currentRecipient, persistFamilyNotificationChoices } from './familyNotificationChoices.service.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { encryptChatText, decryptChatText } from './chatEncryption.service.js';

import { CLIENT_TEXT_CONSENT_VERSION, clientTextPrograms, clientTextDisclosure, recordAffirmativeClientTexts } from './clientTextConsent.service.js';
export const QUICK_TEXT_VERSION = CLIENT_TEXT_CONSENT_VERSION;
export const QUICK_TEXT_DISCLOSURE = 'I request email updates for this client and agree to appointment reminders and direct provider texting at my saved phone. One configured number sends reminders; the other connects me with my provider for non-urgent matters. Frequency varies; message and data rates may apply. NOREMIND stops reminders, NOPROVIDER stops provider texts, STOP stops all texts, and HELP provides help. Texting is optional and does not affect care. No marketing is included. Private clinical information belongs in the secure portal. This confirmation does not change my phone or another recipient’s choices.';
const LEGACY_QUICK_TEXT_VERSION = '2026-11-18.1';
const LEGACY_QUICK_TEXT_DISCLOSURE = 'I request email and text updates about forms, secure messages, schedule changes and appointment reminders for this client from this agency. I control the phone number entered here. Texting is optional and does not affect care. No marketing is included. Frequency varies; message and data rates may apply. Reply STOP to stop or HELP for help. Send START from this phone to confirm and activate this agency’s appointment-reminder and care texting program across my current authorized guardian relationships. My account phone is updated only after that confirmation. Email choices change only for the displayed client. Other guardians’ accounts are separate. I can change each client’s notification choices in the portal.';
const fail = (message, status=400) => Object.assign(new Error(message),{status});
const parse = value => typeof value === 'string' ? JSON.parse(value) : value;

export async function quickTextContext(token, {loadContext=familyNotificationInvitationContext,loadPrograms=clientTextPrograms}={}) {
  const context=await loadContext(token);
  const programs=await loadPrograms(context.scope.agency_id);
  if (!programs.reminders || !programs.care || !normalizeSmsPhone(context.recipient.phone)) {
    throw fail('Text enrollment requires your saved phone and the agency’s configured texting numbers. Your care team can help.',409);
  }
  return {...context,sender:programs.reminders,programs,disclosure:clientTextDisclosure(programs.reminders)};
}

// GET is read-only. Only this affirmative POST enrolls the exact recipient at
// their saved phone; the email capability never changes account contact details.
export async function requestQuickFamilyTexts({token,input}, {db=pool,loadContext=quickTextContext,record=recordAffirmativeClientTexts}={}) {
  if (input?.confirm!=='yes' || input.version!==QUICK_TEXT_VERSION) throw fail('Review and confirm the opt-in disclosure.');
  const current=await loadContext(token),s=current.scope;
  const phone=normalizeSmsPhone(current.recipient.phone);
  if (!phone || normalizeSmsPhone(input.phone)!==phone || Number(input.revision)!==current.revision) throw fail('Your phone or choices changed. Open your email link again.',409);
  return record({agencyId:s.agency_id,clientId:s.client_id,recipientUserId:s.guardian_user_id,phone,
    source:'email_confirmation',guardianAccountScope:true,restoreCategories:true,reference:`invitation:${s.id}:revision:${current.revision}`,version:QUICK_TEXT_VERSION,
    disclosure:`${QUICK_TEXT_DISCLOSURE}\n${current.disclosure}`,collectedAt:new Date().toISOString()}, {
    db, loadPrograms:async()=>current.programs,
    beforeRecord:async connection=>{
      await connection.execute('SELECT id FROM family_notification_invitations WHERE id=? FOR UPDATE',[s.id]);
      await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[s.guardian_user_id]);
      const fresh=await familyNotificationInvitationContext(token,connection);
      if (fresh.revision!==current.revision || normalizeSmsPhone(fresh.recipient.phone)!==phone) throw fail('Your phone or choices changed. Open your email link again.',409);
      const choices={...fresh.choices,appointments:'both',schedule_changes:'both',messages:'both',documents:'both',school_sessions:fresh.recipient.client_type==='school'?'both':'off'};
      await persistFamilyNotificationChoices({scope:s,recipient:fresh.recipient,choices,revision:fresh.revision+1,version:QUICK_TEXT_VERSION,disclosure:QUICK_TEXT_DISCLOSURE},connection);
    }
  });
}

// Runs inside the authenticated START transaction and phone consent lock.
export async function activateQuickFamilyTexts({sender,phone,messageId,receivedAt},db) {
  const [rows]=await db.execute(`SELECT id,signed_payload_json FROM sms_consent_requests WHERE agency_id=? AND number_id=? AND phone=?
    AND JSON_UNQUOTE(JSON_EXTRACT(disclosure_json,'$.enrollmentCategory'))='family_quick_start'
    AND signed_at IS NOT NULL AND activation_json IS NULL AND expires_at>UTC_TIMESTAMP() ORDER BY id DESC LIMIT 20 FOR UPDATE`,
    [sender.agency_id,sender.id,phone]);
  for (const row of rows) {
    const payload=JSON.parse(decryptChatText(parse(row.signed_payload_json))),s=payload.scope;
    if (receivedAt<Date.parse(payload.requestedAt) || payload.phone!==phone || Number(s.agency_id)!==Number(sender.agency_id)) continue;
    const [[invitation]]=await db.execute('SELECT id FROM family_notification_invitations WHERE id=? AND token_hash=? AND expires_at>UTC_TIMESTAMP()',[s.id,s.token_hash]);
    if (!invitation) continue;
    await db.execute('SELECT id FROM clients WHERE id=? FOR UPDATE',[s.client_id]);
    let recipient;
    try { recipient=await currentRecipient(s,db,{lock:true}); } catch(error) { if(error.status===410)continue;throw error; }
    // Lock preferences and the account before checking for a later decline or
    // contact correction. An old email request never replaces either one.
    const [[account]]=await db.execute('SELECT phone_number,personal_phone,work_phone FROM users WHERE id=? FOR UPDATE',[s.guardian_user_id]);
    const existingPhone=normalizeSmsPhone(account?.phone_number||account?.personal_phone||account?.work_phone);
    const [[saved]]=await db.execute('SELECT revision FROM family_notification_choices WHERE agency_id=? AND client_id=? AND guardian_user_id=? FOR UPDATE',[s.agency_id,s.client_id,s.guardian_user_id]);
    if ((Number(saved?.revision)||0)!==payload.revision || familyContactHash(existingPhone)!==payload.priorPhoneHash) continue;
    const choices={...payload.choices,appointments:'both',schedule_changes:'both',messages:'both',documents:'both',
      school_sessions:recipient.client_type==='school'?'both':'off'};
    await db.execute('UPDATE users SET phone_number=? WHERE id=?',[phone,s.guardian_user_id]);
    await persistFamilyNotificationChoices({scope:s,recipient:{...recipient,phone},choices,revision:payload.revision+1,
      version:LEGACY_QUICK_TEXT_VERSION,disclosure:LEGACY_QUICK_TEXT_DISCLOSURE},db);
    await db.execute('UPDATE sms_consent_requests SET activation_json=? WHERE id=? AND activation_json IS NULL',
      [JSON.stringify({activated:true,actor:'carrier-confirmed family opt-in automation',messageId,activatedAt:new Date(receivedAt).toISOString(),guardianUserId:s.guardian_user_id,clientId:s.client_id}),row.id]);
    await db.execute(`INSERT INTO user_activity_log (action_type,user_id,user_agent,agency_id,metadata)
      VALUES ('guardian_text_opt_in',NULL,'Carrier-confirmed family opt-in automation',?,?)`,
      [s.agency_id,JSON.stringify({actor:{kind:'automation',source:'verified_carrier_start'},clientId:s.client_id,guardianUserId:s.guardian_user_id,consentRequestId:row.id,messageId,phoneLastFour:phone.slice(-4)})]);
  }
}
