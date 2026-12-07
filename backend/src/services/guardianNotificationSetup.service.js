import pool from '../config/database.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { authorizedClient, guardianReminderPreferences } from './guardianAppointments.service.js';
import { getSmsSender, isSmsSuppressed, recordedReminderConsent, recordedProviderTextConsent, resolveRegisteredSmsSender } from './smsCompliance.service.js';
import { CLIENT_TEXT_CONSENT_VERSION, clientTextPrograms, clientTextDisclosure, recordAffirmativeClientTexts, enableCampaignReminderPreferences } from './clientTextConsent.service.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';

async function setupContext(userId, clientId, selectedAgencyId) {
  const preferences = await guardianReminderPreferences({ userId, clientId, ...(selectedAgencyId ? {agencyId:selectedAgencyId} : {}) });
  const contacts = await ClientGuardian.listForClient(clientId);
  const contact = contacts.find(c => Number(c.guardian_user_id) === Number(userId));
  const phone = normalizeSmsPhone(contact?.phone);
  const agencyId = preferences.agencyId;
  const from = await resolveRegisteredSmsSender({ agencyId, purpose: 'reminders' });
  const sender = from ? await getSmsSender(from) : null;
  const [[saved]] = await pool.execute('SELECT choices_json FROM family_notification_choices WHERE agency_id=? AND client_id=? AND guardian_user_id=?', [agencyId, clientId, userId]);
  let choices = saved?.choices_json || {};
  if (typeof choices === 'string') { try { choices = JSON.parse(choices); } catch { choices = {}; } }
  const wantsTexts = saved ? Object.values(choices).some(choice => ['sms', 'both'].includes(choice)) : preferences.channels?.sms === true;
  return { preferences, contact, phone, agencyId, sender, wantsTexts };
}

export async function guardianNotificationSetup({ userId, clientId, agencyId: selectedAgencyId }) {
  const { preferences, phone, agencyId, sender, wantsTexts } = await setupContext(userId, clientId, selectedAgencyId);
  let smsStatus = 'needs_consent';
  if (!phone) smsStatus = 'needs_phone';
  else if (!sender) smsStatus = 'unavailable';
  else if (await isSmsSuppressed(sender, phone)) smsStatus = 'stopped';
  else if (await recordedReminderConsent(agencyId, phone, {clientId,recipientUserId:userId}) && await recordedProviderTextConsent(agencyId, phone, {clientId,recipientUserId:userId,requireActive:true})) smsStatus = 'enrolled';
  else {
    const [rows] = await pool.execute(`SELECT id FROM sms_consent_requests
      WHERE agency_id = ? AND number_id = ? AND phone = ? AND created_by_user_id = ?
        AND signed_at IS NOT NULL AND activation_json IS NULL AND expires_at > UTC_TIMESTAMP()
      ORDER BY id DESC LIMIT 1`, [agencyId, sender.id, phone, userId]);
    if (rows.length) smsStatus = 'awaiting_review';
  }
  const programs = await clientTextPrograms(agencyId);
  const paired = programs.reminders && programs.care && programs.reminders.scope === programs.care.scope;
  if (phone && smsStatus !== 'stopped' && !paired) smsStatus = 'unavailable';
  const textConsent = paired ? { version: CLIENT_TEXT_CONSENT_VERSION, disclosure: clientTextDisclosure(programs.reminders), phone, senderNumbers: Object.fromEntries(Object.entries(programs).map(([p,s]) => [p,s.phone_number])) } : null;
  const [permissions] = sender && phone ? await pool.execute("SELECT purpose,status FROM sms_recipient_permissions WHERE scope_key=? AND phone=? AND purpose IN ('reminders','care')",[sender.scope,phone]) : [[]];
  const programStatuses={};
  for(const purpose of ['reminders','care']) {
    const grant = smsStatus === 'enrolled' || (phone && sender && smsStatus !== 'stopped' && await (purpose==='reminders'?recordedReminderConsent:recordedProviderTextConsent)(agencyId,phone,{clientId,recipientUserId:userId,requireActive:true}));
    programStatuses[purpose]=smsStatus==='stopped'?'stopped':!programs[purpose]?'unavailable':permissions.find(p=>p.purpose===purpose)?.status==='opted_out'?'off':grant?'enrolled':'needs_consent';
  }
  const [[failureEmail]] = await pool.execute('SELECT enabled FROM guardian_sms_failure_email_preferences WHERE agency_id=? AND guardian_user_id=?', [agencyId,userId]);
  return { preferences, smsStatus, programStatuses, textConsent, failureEmailEnabled: Number(failureEmail?.enabled ?? 1) === 1, recipientPhone:phone, phoneLastFour: phone?.slice(-4) || null,
    complete: preferences.isDefault === false && (!wantsTexts || smsStatus === 'enrolled') };
}

export async function setGuardianFailureEmail({userId, clientId, agencyId, input}) {
  if (typeof input?.enabled !== 'boolean') throw Object.assign(new Error('Choose on or off.'), {status:400});
  const client = await authorizedClient(userId, clientId, null, {agencyId});
  await pool.execute(`INSERT INTO guardian_sms_failure_email_preferences (agency_id,guardian_user_id,enabled,locale,revision)
    VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE
    revision=revision+(enabled<>VALUES(enabled)),enabled=VALUES(enabled),locale=VALUES(locale)`,
  [client.agency_id,userId,input.enabled,input.locale === 'es' ? 'es' : 'en', input.enabled ? 0 : 1]);
  return {enabled:input.enabled};
}

export async function beginGuardianSmsConsent({ userId, clientId, agencyId: selectedAgencyId, input }) {
  const clientIds = input?.clientIds || [clientId];
  const purpose = input?.purpose;
  if (purpose != null && !['reminders','care'].includes(purpose)) {
    throw Object.assign(new Error('Choose an available texting category.'), {status:400});
  }
  if (!Array.isArray(clientIds) || !clientIds.length || clientIds.length > 100
      || !clientIds.includes(clientId) || clientIds.some(id => !Number.isSafeInteger(Number(id)) || Number(id) < 1)) {
    throw Object.assign(new Error('Choose the current client profiles before confirming.'), { status: 409 });
  }
  const contexts = [];
  for (const id of new Set(clientIds.map(Number))) {
    const context = await setupContext(userId, id, selectedAgencyId);
    const { phone, agencyId, sender, wantsTexts } = context;
    if (!wantsTexts && input?.campaignChoice !== true) throw Object.assign(new Error('Choose which text updates you want and save your choices first.'), { status: 409 });
    if (!phone || !sender) throw Object.assign(new Error('Ask your care team to check your phone number and text enrollment availability.'), { status: 409 });
    if (await isSmsSuppressed(sender, phone)) throw Object.assign(new Error('Texts are stopped. Contact your care team for help with the program’s re-enrollment instructions.'), { status: 409 });
    const programs = await clientTextPrograms(agencyId);
    if (!programs.reminders || !programs.care || programs.reminders.scope !== programs.care.scope || !/^[a-f0-9-]{36}$/i.test(input?.requestKey || '') || input?.confirm !== 'yes' || input.version !== CLIENT_TEXT_CONSENT_VERSION
        || input.disclosure !== clientTextDisclosure(programs.reminders) || normalizeSmsPhone(input.phone) !== phone
        || contexts.some(c => c.agencyId !== agencyId || c.phone !== phone)) {
      throw Object.assign(new Error('Reload and confirm the current texting disclosure for your saved phone.'), { status: 409 });
    }
    contexts.push({ ...context, clientId: id });
  }
  const collectedAt=new Date().toISOString();
  const evidence = c => ({ agencyId: c.agencyId, clientId: c.clientId, recipientUserId: userId, phone: c.phone, source: 'portal_preferences', guardianAccountScope:true,
    ...(purpose ? { purposes:[purpose] } : {}), reference: `${userId}:${c.clientId}:${input.requestKey}`, version: input.version, disclosure: input.disclosure, collectedAt, restoreCategories: true });
  const options = c => input.campaignChoice === true && (!purpose || purpose === 'reminders') ? {beforeRecord:db=>enableCampaignReminderPreferences({...evidence(c),defaultEmail:c.preferences.channels?.email!==false},db)} : {};
  if (contexts.length === 1) {
    const context = contexts[0];
    const overrides = options(context);
    return Object.keys(overrides).length ? recordAffirmativeClientTexts(evidence(context),overrides) : recordAffirmativeClientTexts(evidence(context));
  }
  // One agency agreement covers the displayed, individually authorized profiles.
  // Its purpose-specific confirmations contain no client details and are sent once.
  const receipts = new Map(), clients = [];
  const send = options => {
    const key = `${options.from}:${options.purpose}`;
    if (!receipts.has(key)) receipts.set(key, import('./vonage.service.js').then(({ default: transport }) => transport.sendSms(options)));
    return receipts.get(key);
  };
  for (const c of contexts) {
    try { clients.push({ clientId: c.clientId, ...await recordAffirmativeClientTexts(evidence(c), { ...options(c),send }) }); }
    catch (error) { clients.push({ clientId: c.clientId, activated: false, error: error.status === 409 ? error.message : 'This profile’s text consent needs review.' }); }
  }
  const outcomes = {};
  for (const client of clients) for (const [purpose, result] of Object.entries(client.outcomes || {})) {
    if (outcomes[purpose]?.confirmation !== 'review') outcomes[purpose] = result;
  }
  return { activated: clients.every(c => c.activated), clients, outcomes };
}

// A recipient can turn off either line without changing the other line, email,
// billing or insurance preferences. This never clears an account-wide STOP.
export async function stopGuardianTextCategory({userId,clientId,agencyId: selectedAgencyId,input}) {
  if(!['reminders','care'].includes(input?.purpose)||input?.confirm!=='yes'||!/^[a-f0-9-]{36}$/i.test(input?.requestKey||''))throw Object.assign(new Error('Confirm the texting category to turn off.'),{status:400});
  const {phone,agencyId}=await setupContext(userId,clientId,selectedAgencyId);
  if(!phone||normalizeSmsPhone(input.phone)!==phone)throw Object.assign(new Error('Your phone changed. Reload before changing texting choices.'),{status:409});
  const programs=await clientTextPrograms(agencyId),sender=programs[input.purpose];
  if(!sender)throw Object.assign(new Error('Texting is unavailable for this agency.'),{status:409});
  const {contactReminderConsentLock}=await import('../utils/contactReminderConsent.js');
  const {declineNotifyrePurpose}=await import('./notifyreRecipientState.service.js');
  const db=await pool.getConnection(),lock=contactReminderConsentLock(sender,phone);let locked=false;
  try{
    const [[claim]]=await db.execute('SELECT GET_LOCK(?,5) AS acquired',[lock]);
    if(Number(claim?.acquired)!==1)throw Object.assign(new Error('Your texting choices are being updated. Try again.'),{status:409});
    locked=true;await db.beginTransaction();
    const fresh=await setupContext(userId,clientId,selectedAgencyId);
    if(fresh.phone!==phone||fresh.agencyId!==agencyId)throw Object.assign(new Error('Your account changed. Reload before continuing.'),{status:409});
    const currentPrograms=await clientTextPrograms(agencyId);
    if(currentPrograms[input.purpose]?.scope!==sender.scope)throw Object.assign(new Error('The texting program changed. Reload before continuing.'),{status:409});
    await declineNotifyrePurpose({scope:sender.scope,phone,purpose:input.purpose,evidence:{source:'portal_text_category_off',messageId:`portal-off:${userId}:${input.requestKey}`,collectedAt:new Date().toISOString(),recipientUserId:userId}},db);
    await db.execute("INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES ('client_text_category_off',NULL,?,?)",[agencyId,JSON.stringify({actor:{kind:'automation',source:'recipient_portal_choice'},recipientUserId:userId,clientId,purpose:input.purpose,requestKey:input.requestKey,phoneLastFour:phone.slice(-4)})]);
    await db.commit();return {saved:true,purpose:input.purpose,status:'off'};
  }catch(error){await db.rollback();throw error;}finally{try{if(locked)await db.execute('SELECT RELEASE_LOCK(?)',[lock]);}finally{db.release();}}
}
