import pool from '../config/database.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { guardianReminderPreferences } from './guardianAppointments.service.js';
import { getSmsSender, isSmsSuppressed, recordedReminderConsent, recordedProviderTextConsent, resolveRegisteredSmsSender } from './smsCompliance.service.js';
import { CLIENT_TEXT_CONSENT_VERSION, clientTextPrograms, clientTextDisclosure, recordAffirmativeClientTexts } from './clientTextConsent.service.js';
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
  if (phone && smsStatus !== 'stopped' && (!programs.reminders || !programs.care)) smsStatus = 'unavailable';
  const textConsent = programs.reminders && programs.care ? { version: CLIENT_TEXT_CONSENT_VERSION, disclosure: clientTextDisclosure(programs.reminders), phone, senderNumbers: Object.fromEntries(Object.entries(programs).map(([p,s]) => [p,s.phone_number])) } : null;
  return { preferences, smsStatus, textConsent, phoneLastFour: phone?.slice(-4) || null,
    complete: preferences.isDefault === false && (!wantsTexts || smsStatus === 'enrolled') };
}

export async function beginGuardianSmsConsent({ userId, clientId, agencyId: selectedAgencyId, input }) {
  const clientIds = input?.clientIds || [clientId];
  if (!Array.isArray(clientIds) || !clientIds.length || clientIds.length > 100
      || !clientIds.includes(clientId) || clientIds.some(id => !Number.isSafeInteger(Number(id)) || Number(id) < 1)) {
    throw Object.assign(new Error('Choose the current client profiles before confirming.'), { status: 409 });
  }
  const contexts = [];
  for (const id of new Set(clientIds.map(Number))) {
    const context = await setupContext(userId, id, selectedAgencyId);
    const { phone, agencyId, sender, wantsTexts } = context;
    if (!wantsTexts) throw Object.assign(new Error('Choose which text updates you want and save your choices first.'), { status: 409 });
    if (!phone || !sender) throw Object.assign(new Error('Ask your care team to check your phone number and text enrollment availability.'), { status: 409 });
    if (await isSmsSuppressed(sender, phone)) throw Object.assign(new Error('Texts are stopped. Contact your care team for help with the program’s re-enrollment instructions.'), { status: 409 });
    const programs = await clientTextPrograms(agencyId);
    if (!programs.reminders || !programs.care || !/^[a-f0-9-]{36}$/i.test(input?.requestKey || '') || input?.confirm !== 'yes' || input.version !== CLIENT_TEXT_CONSENT_VERSION
        || input.disclosure !== clientTextDisclosure(programs.reminders) || normalizeSmsPhone(input.phone) !== phone
        || contexts.some(c => c.agencyId !== agencyId || c.phone !== phone)) {
      throw Object.assign(new Error('Reload and confirm the current texting disclosure for your saved phone.'), { status: 409 });
    }
    contexts.push({ ...context, clientId: id });
  }
  const evidence = c => ({ agencyId: c.agencyId, clientId: c.clientId, recipientUserId: userId, phone: c.phone, source: 'portal_preferences',
    reference: `${userId}:${c.clientId}:${input.requestKey}`, version: input.version, disclosure: input.disclosure, collectedAt: new Date().toISOString() });
  if (contexts.length === 1) return recordAffirmativeClientTexts(evidence(contexts[0]));
  // One agency agreement covers the displayed, individually authorized profiles.
  // Its purpose-specific confirmations contain no client details and are sent once.
  const receipts = new Map(), clients = [];
  const send = options => {
    const key = `${options.from}:${options.purpose}`;
    if (!receipts.has(key)) receipts.set(key, import('./vonage.service.js').then(({ default: transport }) => transport.sendSms(options)));
    return receipts.get(key);
  };
  for (const c of contexts) {
    try { clients.push({ clientId: c.clientId, ...await recordAffirmativeClientTexts(evidence(c), { send }) }); }
    catch (error) { clients.push({ clientId: c.clientId, activated: false, error: error.status === 409 ? error.message : 'This profile’s text consent needs review.' }); }
  }
  const outcomes = {};
  for (const client of clients) for (const [purpose, result] of Object.entries(client.outcomes || {})) {
    if (outcomes[purpose]?.confirmation !== 'review') outcomes[purpose] = result;
  }
  return { activated: clients.every(c => c.activated), clients, outcomes };
}
