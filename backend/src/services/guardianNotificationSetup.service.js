import pool from '../config/database.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { authorizedClient, guardianReminderPreferences } from './guardianAppointments.service.js';
import { getSmsSender, isSmsSuppressed, recordedReminderConsent, recordedProviderTextConsent, resolveRegisteredSmsSender } from './smsCompliance.service.js';
import { CLIENT_TEXT_CONSENT_VERSION, clientTextAgreementScope, clientTextPrograms, clientTextDisclosure, recordAffirmativeClientTexts, enableCampaignReminderPreferences } from './clientTextConsent.service.js';
import { verbalProviderDisclosure, verbalReminderDisclosure } from '../utils/staffVerbalReminderConsent.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';

function categoryDisclosure(sender, purpose, locale) {
  const registration = sender.registration;
  const brand = registration.brandName;
  if (locale !== 'es') {
    const build = purpose === 'care' ? verbalProviderDisclosure : verbalReminderDisclosure;
    return build({name:brand}, registration);
  }
  const offer = purpose === 'care'
    ? 'ofrece mensajes opcionales con su proveedor o equipo de atención para coordinar servicios y resolver preguntas no urgentes.'
    : 'ofrece recordatorios de citas, avisos de cambios y cancelaciones y enlaces para acceder a las sesiones por mensaje de texto.';
  const keyword = purpose === 'care' ? 'NOPROVIDER' : 'NOREMIND';
  return `${brand} ${offer} La frecuencia varía. Pueden aplicarse tarifas de mensajes y datos. Responda ${keyword} para dejar de recibir esta categoría, STOP para detener todos los mensajes o HELP para obtener ayuda. Rechazar los mensajes no afecta su atención. Los mensajes pueden verse en la pantalla bloqueada y no tienen cifrado de extremo a extremo. Use el portal seguro para información clínica privada. Los mensajes no se monitorean para emergencias. Este consentimiento excluye publicidad, facturación y números de otras personas. Términos: ${registration.termsUrl || 'Consulte con su agencia'}. Privacidad: ${registration.privacyUrl || 'Consulte con su agencia'}. ¿Tiene control de este teléfono y acepta recibir esta categoría de mensajes?`;
}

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

async function savedPortalTextAgreements({ agencyId, clientId, userId, phone, purpose = null }) {
  if (!phone) return [];
  const purposes = purpose ? [purpose] : ['reminders', 'care'];
  const scopes = purposes.map(key => clientTextAgreementScope(agencyId, key));
  const [rows] = await pool.execute(`SELECT purpose,evidence_json FROM sms_permission_events WHERE id IN (
      SELECT MAX(id) FROM sms_permission_events
    WHERE scope_key IN (${scopes.map(() => '?').join(',')}) AND phone=? AND status='opted_in'
      AND JSON_UNQUOTE(JSON_EXTRACT(evidence_json,'$.source'))='portal_preferences'
      AND JSON_UNQUOTE(JSON_EXTRACT(evidence_json,'$.clientId'))=?
      AND JSON_UNQUOTE(JSON_EXTRACT(evidence_json,'$.recipientUserId'))=?
    GROUP BY purpose)`, [...scopes, phone, String(clientId), String(userId)]);
  return rows.filter(row => purposes.includes(row.purpose) && scopes.includes(clientTextAgreementScope(agencyId, row.purpose)));
}

export async function renderPortalTextAgreement({ userId, clientId, agencyId: selectedAgencyId, purpose }) {
  if (!['reminders','care'].includes(purpose)) throw Object.assign(new Error('Choose a texting category.'),{ status: 400 });
  const { agencyId, phone } = await setupContext(userId, clientId, selectedAgencyId);
  const [agreement] = await savedPortalTextAgreements({agencyId, clientId, userId, phone, purpose});
  const evidence = typeof agreement?.evidence_json === 'string' ? JSON.parse(agreement.evidence_json) : agreement?.evidence_json;
  if (!evidence?.disclosure) throw Object.assign(new Error('No saved text agreement for this number.'),{ status: 404 });
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const es = evidence.locale === 'es';
  const title = purpose === 'care'
    ? es ? 'Acuerdo de mensajes con su proveedor' : 'Provider texting agreement'
    : es ? 'Acuerdo de recordatorios por mensaje de texto' : 'Appointment texting agreement';
  const signer = evidence.recipientName;
  const html = `<!doctype html><html lang="${es ? 'es' : 'en'}"><head><meta charset="utf-8"><style>
    body{font:12pt Arial,sans-serif;line-height:1.5}h1{font-size:22pt}p{white-space:pre-wrap}
    </style></head><body><h1>${title}</h1><p>${escape(evidence.disclosure)}</p>
    <p>${es ? 'Aceptado en el portal seguro' : 'Accepted in the secure portal'}
    ${signer ? ` · ${escape(signer)}` : ''} · ${escape(evidence.collectedAt)} · •••• ${escape(phone.slice(-4))}</p>
    <p>${es ? 'Versión' : 'Version'} ${escape(evidence.version)}</p></body></html>`;
  const { default: DocumentSigningService } = await import('./documentSigning.service.js');
  return DocumentSigningService.convertHTMLToPDF(html,{disableFallback:true});
}

export async function guardianNotificationSetup({ userId, clientId, agencyId: selectedAgencyId, locale }) {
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
  const categoryConsents = Object.fromEntries(Object.entries(programs).filter(([, program]) => program.registration).map(([purpose, program]) => [purpose, {
    version: CLIENT_TEXT_CONSENT_VERSION, disclosure: categoryDisclosure(program, purpose, locale), locale: locale === 'es' ? 'es' : 'en'
  }]));
  const purposes = ['reminders', 'care'];
  const scopes = [...new Set(Object.values(programs).map(program => program.scope).filter(Boolean))];
  const [permissions] = phone && scopes.length
    ? await pool.execute(`SELECT scope_key,purpose,status FROM sms_recipient_permissions
      WHERE scope_key IN (${scopes.map(() => '?').join(',')}) AND phone=? AND purpose IN ('reminders','care')`, [...scopes,phone])
    : [[]];
  const programStatuses = Object.fromEntries(await Promise.all(purposes.map(async purpose => {
    const program = programs[purpose];
    if (!phone) return [purpose, 'needs_phone'];
    if (!program) return [purpose, 'unavailable'];
    if (await isSmsSuppressed(program, phone)) return [purpose, 'stopped'];
    const permission = permissions.find(row => row.scope_key === program.scope && row.purpose === purpose);
    if (permission?.status === 'opted_out') return [purpose, 'off'];
    const consent = purpose === 'reminders' ? recordedReminderConsent : recordedProviderTextConsent;
    const grant = smsStatus === 'enrolled' || await consent(agencyId, phone, { clientId, recipientUserId: userId, requireActive: true });
    return [purpose, grant ? 'enrolled' : 'needs_consent'];
  })));
  const [[[failureEmail]], agreements] = await Promise.all([
    pool.execute('SELECT enabled FROM guardian_sms_failure_email_preferences WHERE agency_id=? AND guardian_user_id=?', [agencyId,userId]),
    savedPortalTextAgreements({agencyId,clientId,userId,phone})
  ]);
  return { preferences, smsStatus, programStatuses, textConsent, categoryConsents,
    agreementPurposes: [...new Set(agreements.map(agreement => agreement.purpose))], failureEmailEnabled: Number(failureEmail?.enabled ?? 1) === 1, recipientPhone:phone, phoneLastFour: phone?.slice(-4) || null,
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
    if (!phone) throw Object.assign(new Error('Ask your care team to check your phone number and text enrollment availability.'), { status: 409 });
    const programs = await clientTextPrograms(agencyId);
    const consentSender = purpose ? programs[purpose] : sender;
    if (!consentSender || (!purpose && (!programs.reminders || !programs.care || programs.reminders.scope !== programs.care.scope))) {
      throw Object.assign(new Error('Text enrollment is unavailable for the selected program.'), { status: 409 });
    }
    if (await isSmsSuppressed(consentSender, phone)) throw Object.assign(new Error('Texts are stopped. Contact your care team for help with the program’s re-enrollment instructions.'), { status: 409 });
    const disclosure = purpose && input.locale
      ? categoryDisclosure(consentSender, purpose, input.locale) : programs.reminders && clientTextDisclosure(programs.reminders);
    if (!/^[a-f0-9-]{36}$/i.test(input?.requestKey || '') || input?.confirm !== 'yes' || input.version !== CLIENT_TEXT_CONSENT_VERSION
        || input.disclosure !== disclosure || normalizeSmsPhone(input.phone) !== phone
        || contexts.some(c => c.agencyId !== agencyId || c.phone !== phone)) {
      throw Object.assign(new Error('Reload and confirm the current texting disclosure for your saved phone.'), { status: 409 });
    }
    contexts.push({ ...context, clientId: id });
  }
  const collectedAt=new Date().toISOString();
  const evidence = c => ({ agencyId: c.agencyId, clientId: c.clientId, recipientUserId: userId, phone: c.phone, source: 'portal_preferences', guardianAccountScope:true,
    ...(purpose ? {
      purposes:[purpose], locale:input.locale === 'es' ? 'es' : 'en',
      recipientName:[c.contact?.first_name,c.contact?.last_name].filter(Boolean).join(' ').slice(0,255)
    } : {}), reference: `${userId}:${c.clientId}:${input.requestKey}`, version: input.version, disclosure: input.disclosure, collectedAt, restoreCategories: true });
  const options = c => input.campaignChoice === true && (!purpose || purpose === 'reminders') ? {beforeRecord:db=>enableCampaignReminderPreferences({...evidence(c),defaultEmail:c.preferences.channels?.email!==false},db)} : {};
  if (contexts.length === 1) {
    const context = contexts[0];
    const overrides = options(context);
    return Object.keys(overrides).length ? recordAffirmativeClientTexts(evidence(context),overrides) : recordAffirmativeClientTexts(evidence(context));
  }
  // The consent transaction limits welcomes across profiles and entry points.
  const clients = [];
  for (const c of contexts) {
    try { clients.push({ clientId: c.clientId, ...await recordAffirmativeClientTexts(evidence(c), options(c)) }); }
    catch (error) { clients.push({ clientId: c.clientId, activated: false, error: error.status === 409 ? error.message : 'This profile’s text consent needs review.' }); }
  }
  const outcomes = {};
  for (const client of clients) for (const [purpose, result] of Object.entries(client.outcomes || {})) {
    if (!outcomes[purpose] || (outcomes[purpose].confirmation !== 'review' && result.confirmation !== 'not_repeated')) outcomes[purpose] = result;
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
