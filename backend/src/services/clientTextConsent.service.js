import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { contactReminderConsentLock, contactReminderPhoneHash } from '../utils/contactReminderConsent.js';
import { validateSmsRegistration } from '../utils/smsCompliancePolicy.js';
import { verbalClientTextDisclosure, verbalTextConfirmation } from '../utils/staffVerbalReminderConsent.js';
import { hasActiveClientTextSubscription } from '../utils/clientTextSubscription.js';
import { getSharedCareNumber, configuredReminderNumberId } from './sharedCareNumber.service.js';
import { latestIntakeCommunicationChoices } from './intakeCommunicationChoices.service.js';
import { clientSmsStartRecipients } from './clientSmsStartConsent.service.js';
import { smsTransport } from './notifyre.service.js';
import { utcMysqlToIso } from '../utils/zonedWallTime.util.js';

export const CLIENT_TEXT_CONSENT_VERSION = '2026-12-01.1';
export const COMBINED_ENROLLMENT_VERSION = '2026-12-01.1';

const coversGuardianAccount = input => Number(input.recipientUserId) > 0
  && input.version === CLIENT_TEXT_CONSENT_VERSION
  && (input.source === 'portal_preferences' || input.source === 'email_confirmation' || input.source === 'enrollment')
  && input.guardianAccountScope === true;
const sources = ['portal_preferences', 'email_confirmation', 'enrollment'];
const parse = value => typeof value === 'string' ? JSON.parse(value) : value || {};
const time = value => value instanceof Date ? +value : Date.parse(utcMysqlToIso(value) || value);
const fail = message => Object.assign(new Error(message), { status: 409 });
export const clientTextAgreementScope = (agencyId, purpose) => `agency:${agencyId}:affirmative-${purpose}`;

// Only the agency's configured lines participate. A care line is never guessed
// from another agency or an arbitrary registered number.
export async function clientTextPrograms(agencyId) {
  const sms = await import('./smsCompliance.service.js');
  const [reminderFrom, shared, reminderId] = await Promise.all([
    sms.resolveRegisteredSmsSender({ agencyId, purpose: 'reminders' }), getSharedCareNumber(agencyId), configuredReminderNumberId(agencyId)
  ]);
  const careFrom = shared && reminderId && shared.phone_number !== reminderFrom ? await sms.resolveRegisteredSmsSender({ agencyId, purpose: 'care', numberId: shared.id }) : null;
  const programs = {};
  for (const [purpose, from] of Object.entries({ reminders: reminderFrom, care: careFrom })) {
    if (!from) continue;
    const sender = await sms.getSmsSender(from);
    if (Number(sender.agency_id) !== Number(agencyId) || sender.registration?.provider !== 'notifyre'
        || !sender.registration.purposes?.includes(purpose) || validateSmsRegistration(sender.registration).length) continue;
    try { smsTransport({ registration: sender.registration, agencyId, purpose }); }
    catch (error) {
      if (['notifyre_not_ready','notifyre_agency_campaign_mismatch','notifyre_campaign_configuration_invalid'].includes(error.code)) continue;
      throw error;
    }
    programs[purpose] = sender;
  }
  return programs;
}

export function clientTextDisclosure(sender) {
  return verbalClientTextDisclosure({ name: sender.registration.brandName }, sender.registration)
    .replace('Do you control the phone shown and agree to receive both types of text', 'By confirming, I state that I control the phone shown and agree to receive both types of text').replace(/\?$/, '.')
    + ' This one campaign covers your own account and all current and future dependents linked to your account where this campaign is available. Replies to appointment reminders go to the support team.';
}

async function assertRecipient({ agencyId, clientId, recipientUserId, phone }, db) {
  if (!Number(recipientUserId)) {
    const [[adult]] = await db.execute('SELECT id FROM clients WHERE id=? AND TIMESTAMPDIFF(YEAR,date_of_birth,UTC_DATE())>=18', [clientId]);
    if (!adult) throw fail('A verified adult client or linked guardian is required.');
  }
  const recipients = await clientSmsStartRecipients({ agencyId, clientId, phone }, db);
  if (!recipients.some(r => Number(r.clientId) === Number(clientId) && Number(r.guardianUserId || 0) === Number(recipientUserId || 0))) {
    throw fail('The recipient, phone or client access changed. Reload before confirming.');
  }
}

async function laterDecline({ agencyId, clientId, recipientUserId, phone, purpose, collectedAt, guardianAccountScope }, db) {
  const intake = await latestIntakeCommunicationChoices(clientId, agencyId, recipientUserId || null);
  const own = intake && (Number(intake.guardianUserId || 0) === Number(recipientUserId || 0)
    || normalizeSmsPhone(intake.recipientPhone) === phone);
  const declined = purpose === 'reminders' ? intake?.smsPreference === 'no' : intake?.providerTextingOptIn === 'no';
  if (own && declined && (!Number.isFinite(time(intake.signedAt || intake.submittedAt)) || time(intake.signedAt || intake.submittedAt) >= time(collectedAt))) return true;
  if (purpose === 'reminders' && !guardianAccountScope) {
    const [[prefs]] = await db.execute(`SELECT channels_json,updated_at FROM client_session_notification_preferences
      WHERE agency_id=? AND client_id=? AND guardian_user_id=?`, [agencyId, clientId, recipientUserId || 0]);
    if (prefs && parse(prefs.channels_json).sms === false && (!Number.isFinite(time(prefs.updated_at)) || time(prefs.updated_at) > time(collectedAt))) return true;
  }
  return false;
}

// The caller supplies consent evidence from an authenticated portal action, a
// recipient-scoped email capability POST, or a verified signed enrollment.
// No human is used as the automation audit actor. STOP is never cleared here.
export async function recordAffirmativeClientTexts(input, {
  db = pool, loadPrograms = clientTextPrograms, checkRecipient = assertRecipient,
  beforeRecord = null, send = null, refresh = null
} = {}) {
  const phone = normalizeSmsPhone(input.phone), purposes = input.purposes || ['reminders', 'care'];
  if (!phone || !sources.includes(input.source) || !input.reference || !input.version || !input.disclosure
      || !Number(input.agencyId) || !Number(input.clientId) || !Number.isSafeInteger(Number(input.recipientUserId || 0))
      || !purposes.length || new Set(purposes).size !== purposes.length || purposes.some(p => !['reminders', 'care'].includes(p))
      || !Number.isFinite(time(input.collectedAt)) || time(input.collectedAt) > Date.now()) throw fail('Current affirmative text consent is required.');
  const guardianAccountScope = coversGuardianAccount(input);
  const context = { ...input, phone, recipientUserId: Number(input.recipientUserId || 0), guardianAccountScope };
  const programs = await loadPrograms(input.agencyId);
  if (purposes.some(p => !programs[p])) throw fail('The agency must finish configuring the selected texting numbers.');
  if (guardianAccountScope && purposes.length === 2 && programs.reminders.scope !== programs.care.scope) {
    throw fail('Both texting numbers must be registered to the same campaign.');
  }
  const sms = await import('./smsCompliance.service.js');
  const connection = await db.getConnection();
  const lock = contactReminderConsentLock({ registration: { provider: 'notifyre' } }, phone);
  let locked = false;
  const outcomes = {};
  try {
    const [[claim]] = await connection.execute('SELECT GET_LOCK(?,5) AS acquired', [lock]);
    if (Number(claim?.acquired) !== 1) throw fail('Consent is being updated. Please try again.');
    locked = true;
    await connection.beginTransaction();
    if (beforeRecord) await beforeRecord(connection);
    await checkRecipient(context, connection);
    for (const purpose of purposes) {
      const sender = programs[purpose];
      if (await sms.isSmsSuppressed(sender, phone)) throw fail('Texts are stopped. Send START from this phone through the registered program first.');
      const [[prior]] = await connection.execute(`SELECT status,evidence_json,updated_at,expires_at FROM sms_recipient_permissions
        WHERE scope_key=? AND phone=? AND purpose=? FOR UPDATE`, [sender.scope, phone, purpose]);
      if (prior?.status === 'opted_out' && !(input.restoreCategories === true && ['portal_preferences','email_confirmation','enrollment'].includes(input.source)
          && Number.isFinite(time(parse(prior.evidence_json).collectedAt || prior.updated_at))
          && time(parse(prior.evidence_json).collectedAt || prior.updated_at) < time(input.collectedAt))) {
        throw fail('This text category is stopped. Review the current agreement before restarting.');
      }
      if (await laterDecline({ ...context, purpose }, connection)) throw fail('A later communication choice declined these texts. Review your current preferences.');
      if (input.source === 'enrollment' && input.recoverSignedIntake && prior?.status === 'opted_in') {
        throw fail('This phone has an existing permission for these texts. Review its current status before making changes.');
      }
      const reference = createHash('sha256').update(`${input.source}:${input.reference}:${input.clientId}:${context.recipientUserId}:${purpose}`).digest('hex');
      const eventScope = clientTextAgreementScope(input.agencyId, purpose);
      const [[existing]] = await connection.execute('SELECT id,evidence_json FROM sms_permission_events WHERE scope_key=? AND phone=? AND purpose=? AND provider_message_id=?', [eventScope, phone, purpose, reference]);
      if (existing) {
        const saved = parse(existing.evidence_json);
        if (saved.source !== input.source || saved.reference !== input.reference || saved.version !== input.version || saved.disclosure !== input.disclosure
            || Number(saved.clientId) !== Number(input.clientId) || Number(saved.recipientUserId) !== context.recipientUserId
            || saved.phoneHash !== contactReminderPhoneHash(phone) || prior?.status !== 'opted_in') throw fail('This consent request changed. Reload before confirming again.');
        if(await laterDecline({...context,purpose,collectedAt:saved.collectedAt},connection))throw fail('A newer choice changed texting. Confirm a new agreement to restart.');
        outcomes[purpose] = { activated: true, duplicate: true, confirmation: 'not_repeated' };
        continue;
      }
      const evidence = { ...context, purpose, campaignId: sender.campaign_id, phoneHash: contactReminderPhoneHash(phone) };
      delete evidence.phone;
      delete evidence.purposes;
      const [event] = await connection.execute(`INSERT INTO sms_permission_events
        (scope_key,phone,purpose,status,evidence_json,provider_message_id) VALUES (?,?,?,'opted_in',?,?)`,
      [eventScope, phone, purpose, JSON.stringify(evidence), reference]);
      const previous = parse(prior?.evidence_json);
      const grants = previous.source === 'client_affirmative' ? (previous.grants || []).filter(g => Number(g.clientId) !== Number(input.clientId) || Number(g.recipientUserId) !== context.recipientUserId) : [];
      grants.push({ clientId: Number(input.clientId), recipientUserId: context.recipientUserId, consentEventId: event.insertId,
        ...(guardianAccountScope ? { guardianAccountScope: true, agencyId: Number(input.agencyId) } : {}) });
      const permission = { source: 'client_affirmative', reference: `sms_permission_events:${event.insertId}`, collectedAt: input.collectedAt, expiresAt: null, grants,
        ...(previous.source === 'client_affirmative' ? { previousConsent: previous.previousConsent || null } : prior?.status === 'opted_in' ? { previousConsent: previous } : {}) };
      await connection.execute(`INSERT INTO sms_recipient_permissions (scope_key,phone,purpose,status,evidence_json)
        VALUES (?,?,?,'opted_in',?) ON DUPLICATE KEY UPDATE status='opted_in',evidence_json=VALUES(evidence_json),expires_at=NULL,updated_at=CURRENT_TIMESTAMP`, [sender.scope, phone, purpose, JSON.stringify(permission)]);
      await connection.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES ('client_text_consent',NULL,?,?)`,
        [input.agencyId, JSON.stringify({ actor: { kind: 'automation', source: input.source }, clientId: input.clientId, recipientUserId: context.recipientUserId, consentEventId: event.insertId, purpose, phoneLastFour: phone.slice(-4) })]);
      outcomes[purpose] = { activated: true, consentEventId: event.insertId,
        confirmation: hasActiveClientTextSubscription(prior) ? 'not_repeated' : 'pending' };
    }
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { try { if (locked) await connection.execute('SELECT RELEASE_LOCK(?)', [lock]); } finally { connection.release(); } }
  const sendConfirmation = send || (options => import('./vonage.service.js').then(({ default: transport }) => transport.sendSms(options)));
  for (const [purpose, outcome] of Object.entries(outcomes)) {
    if (outcome.confirmation !== 'pending') continue;
    let receipt = null;
    try {
      const result = await sendConfirmation({ to: phone, from: programs[purpose].phone_number, agencyId: input.agencyId, clientId: input.clientId,
        recipientUserId: context.recipientUserId, purpose, body: purposes.length === 2 ? clientCampaignConfirmation(purpose, programs, input.entryPurpose)
          : verbalTextConfirmation(purpose, programs[purpose].registration.brandName, input.locale) });
      receipt = result?.sid || result?.id || null;
    } catch { /* Unknown delivery is reported for review, never blindly resent. */ }
    outcome.confirmation = receipt ? 'accepted' : 'review';
    try {
      await db.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES ('client_text_confirmation',NULL,?,?)`,
        [input.agencyId, JSON.stringify({ actor: { kind: 'automation', source: input.source }, consentEventId: outcome.consentEventId, purpose, confirmation: outcome.confirmation, receipt })]);
    } catch { outcome.confirmation = 'review'; }
  }
  let reminderSchedule = null;
  if (outcomes.reminders) {
    try {
      const refreshReminders = refresh || (await import('./sessionPreferenceSchedule.service.js')).refreshClientSessionNotifications;
      if (guardianAccountScope) {
        const [withCampaign] = await db.execute(`SELECT DISTINCT n.agency_id FROM sms_sender_registrations r
          JOIN twilio_numbers n ON n.id=r.number_id
          WHERE r.campaign_id=? AND n.agency_id<>? AND EXISTS (
            SELECT 1 FROM client_guardians cg JOIN clients c ON c.id=cg.client_id
            WHERE cg.guardian_user_id=? AND cg.access_enabled=1 AND (c.agency_id=n.agency_id OR EXISTS (
              SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=n.agency_id AND ca.is_active=1))
          )`, [programs.reminders.campaign_id, input.agencyId, context.recipientUserId]);
        for (const agencyId of [input.agencyId, ...withCampaign.map(row => Number(row.agency_id))]) {
          const recipients = await clientSmsStartRecipients({ agencyId, phone }, db);
          for (const recipient of recipients.filter(row => Number(row.guardianUserId) === context.recipientUserId)) {
            await refreshReminders(agencyId, recipient.clientId, recipient.guardianUserId);
          }
        }
      } else {
        await refreshReminders(input.agencyId, input.clientId, context.recipientUserId || null);
      }
      reminderSchedule = 'updated';
    } catch { reminderSchedule = 'review'; }
  }
  return { activated: true, outcomes, reminderSchedule };
}

// Recheck immutable evidence, current phone/relationship and later declines at
// the final delivery boundary, as well as when showing enrollment status.
export async function affirmativeClientTextGrant({ evidence, sender, phone, purpose, clientId, recipientUserId = null }, db = pool) {
  if (evidence?.source !== 'client_affirmative' || !Number(clientId)) return null;
  for (const grant of evidence.grants || []) {
    if ((!grant.guardianAccountScope && Number(grant.clientId) !== Number(clientId)) ||
        (recipientUserId != null && Number(grant.recipientUserId) !== Number(recipientUserId))) continue;
    const grantAgencyId = grant.guardianAccountScope ? Number(grant.agencyId) : Number(sender.agency_id);
    const [[event]] = await db.execute('SELECT evidence_json FROM sms_permission_events WHERE id=? AND scope_key=? AND phone=? AND purpose=? AND status=\'opted_in\'',
      [grant.consentEventId, clientTextAgreementScope(grantAgencyId, purpose), normalizeSmsPhone(phone), purpose]);
    const saved = parse(event?.evidence_json);
    if (!sources.includes(saved.source) || !saved.version || !saved.disclosure || !saved.reference || saved.campaignId !== sender.campaign_id
        || Number(saved.agencyId) !== grantAgencyId || Number(saved.clientId) !== Number(grant.clientId)
        || (grant.guardianAccountScope && (!saved.guardianAccountScope || !coversGuardianAccount(saved)))
        || Number(saved.recipientUserId) !== Number(grant.recipientUserId) || saved.purpose !== purpose
        || saved.phoneHash !== contactReminderPhoneHash(phone) || !Number.isFinite(time(saved.collectedAt)) || time(saved.collectedAt) > Date.now()) continue;
    try { await assertRecipient({ agencyId: sender.agency_id, clientId, recipientUserId: saved.recipientUserId, phone }, db); }
    catch (error) { if (error.status === 409) continue; throw error; }
    if (!await laterDecline({ ...saved, agencyId: sender.agency_id, clientId, phone, purpose }, db)) return saved;
  }
  // Preserve prior independently validated consent when a second recipient on
  // the same phone opts in. Never treat the wrapper itself as a signature.
  const prior = evidence.previousConsent;
  if (prior?.source === 'inbound_start') {
    const { clientSmsStartAllowed } = await import('./clientSmsStartConsent.service.js');
    if (await clientSmsStartAllowed({ sender, phone, purpose, evidence: prior, clientId, recipientUserId }, db)) return prior;
  } else if (prior?.source === 'staff_verbal') {
    const { reviewedVerbalReminderGrant } = await import('./staffVerbalReminderConsent.service.js');
    return reviewedVerbalReminderGrant({ evidence: prior, agencyId: sender.agency_id, sender, phone, purpose, clientId, recipientUserId });
  } else if (prior?.source === 'prior_ehr_contact') {
    const { importedGuardianSmsAllowed } = await import('./importedGuardianNotifications.service.js');
    if (await importedGuardianSmsAllowed({ evidence: prior, agencyId: sender.agency_id, phone, purpose, clientId, recipientUserId }, db)) return prior;
  } else if (prior?.signerVerified === true && prior.signatureReference && Number.isFinite(time(prior.collectedAt))) {
    try { await assertRecipient({ agencyId: sender.agency_id, clientId, recipientUserId, phone }, db); }
    catch (error) { if (error.status === 409) return null; throw error; }
    if (!await laterDecline({ agencyId: sender.agency_id, clientId, recipientUserId, phone, purpose, collectedAt: prior.collectedAt }, db)) return prior;
  }
  return null;
}

export function signedIntakeTextPurposes(cp) {
  const combined = [COMBINED_ENROLLMENT_VERSION, '2026-11-28.1'].includes(cp?.combinedTextVersion);
  if (!cp || cp.signatureAccepted !== true || !cp.signerName || !cp.disclosureHash || !cp.disclosure
      || !cp.termsUrl || !cp.privacyUrl || !normalizeSmsPhone(cp.recipientPhone)
      || !Number.isFinite(time(cp.signedAt)) || time(cp.signedAt) > Date.now()
      || (!combined && !cp.version)) return [];
  return [
    ...(['scheduling_only', 'yes_restricted'].includes(cp.smsPreference) ? ['reminders'] : []),
    ...(combined && cp.providerTextingOptIn === 'yes' ? ['care'] : [])
  ];
}

// Enrollment signatures are affirmative evidence, but must still match a current
// authorized account phone. Incomplete relationships wait for normal portal setup.
export async function activateEnrollmentClientTexts({ agencyId, clientIds, recipientUserId, submissionId = null, recovery = null }, overrides = {}) {
  const results = [];
  for (const clientId of new Set(clientIds.map(Number).filter(Boolean))) {
    const cp = await latestIntakeCommunicationChoices(clientId, agencyId, recipientUserId || null,
      recovery?.email || null, { matchUnlinkedSigner: !!recovery });
    if (!cp || (submissionId && Number(cp.submissionId) !== Number(submissionId))) continue;
    if (recovery && (normalizeSmsPhone(cp.recipientPhone) !== recovery.phone
        || (cp.guardianUserId && Number(cp.guardianUserId) !== Number(recipientUserId || 0)))) continue;
    const signedPurposes = signedIntakeTextPurposes(cp);
    const purposes = recovery?.purposes ? signedPurposes.filter(purpose => recovery.purposes.includes(purpose)) : signedPurposes;
    if (!purposes.length) continue;
    const recoveryChecks = recovery ? {
      ...overrides,
      beforeRecord: async connection => {
        await overrides.beforeRecord?.(connection);
        const latest = await latestIntakeCommunicationChoices(clientId, agencyId, recipientUserId || null,
          recovery.email || null, { matchUnlinkedSigner: true });
        if (Number(latest?.submissionId) !== Number(cp.submissionId)
            || normalizeSmsPhone(latest?.recipientPhone) !== recovery.phone
            || !purposes.every(purpose => signedIntakeTextPurposes(latest).includes(purpose))) {
          throw fail('The saved intake changed. Refresh and review the current consent.');
        }
      }
    } : overrides;
    try {
      results.push(await recordAffirmativeClientTexts({ agencyId, clientId, recipientUserId: recipientUserId || 0,
        phone: cp.recipientPhone, source: 'enrollment', reference: `intake_submission:${cp.submissionId}`, version: cp.combinedTextVersion || cp.version,
        guardianAccountScope: cp.combinedTextVersion === COMBINED_ENROLLMENT_VERSION,
        disclosure: `${cp.disclosure}\nTerms: ${cp.termsUrl}\nPrivacy: ${cp.privacyUrl}`, purposes, collectedAt: cp.signedAt, restoreCategories: !recovery && submissionId != null,
        recoverSignedIntake: !!recovery, ...(recovery?.staffUserId ? { requestedByStaffUserId: recovery.staffUserId } : {}) }, recoveryChecks));
    } catch (error) {
      results.push({ activated: false, reason: error.status === 409 ? error.message : 'Enrollment texting needs review.' });
    }
  }
  return results;
}

export function clientCampaignConfirmation(purpose, programs, entryPurpose = 'reminders') {
  const line = programs[purpose];
  const brand = line.registration.brandName;
  const instructions = 'NOREMIND stops reminders. NOPROVIDER stops provider texts. Reply STOP to stop all texts or HELP for help. Msg frequency varies. Msg & data rates may apply.';
  if (purpose === 'care') {
    const reminderLine = entryPurpose === 'care' ? ` at ${programs.reminders.phone_number}` : '';
    return `${brand}: Provider texting is on. Text this line for non-urgent provider messages. Reminder replies go to Support${reminderLine}. ${instructions}`;
  }
  const providerLine = entryPurpose === 'reminders' ? ` from ${programs.care.phone_number}` : '';
  return `${brand}: Appointment reminders and schedule texts are on. Replies go to Support. Provider texts come separately${providerLine}. ${instructions}`;
}

// The carrier owns its START acknowledgement. The app explains the purpose of
// each configured line for recipients whose phone grant is currently usable.
export async function confirmClientStartPrograms({ sender, phone, messageId, newlyEnabled }, send, { db = pool, loadPrograms = clientTextPrograms } = {}) {
  const { clientSmsStartAllowed } = await import('./clientSmsStartConsent.service.js');
  const recipients = await clientSmsStartRecipients({ agencyId: sender.agency_id, phone }, db);
  if (!recipients.length) return false;
  if (!newlyEnabled.size) return true;
  const programs = await loadPrograms(sender.agency_id);
  const eligible = {};
  for (const [purpose, line] of Object.entries(programs)) {
    if (line.scope !== sender.scope) continue;
    const [[permission]] = await db.execute(`SELECT evidence_json FROM sms_recipient_permissions
      WHERE scope_key=? AND phone=? AND purpose=? AND status='opted_in'`, [line.scope, phone, purpose]);
    const evidence = parse(permission?.evidence_json);
    for (const recipient of recipients) {
      if (!await clientSmsStartAllowed({ sender: line, phone, purpose, evidence, clientId: recipient.clientId, recipientUserId: recipient.guardianUserId }, db)) continue;
      eligible[purpose] = recipient;
      break;
    }
  }
  const entryPurpose = Object.keys(eligible).find(purpose => Number(programs[purpose].id) === Number(sender.id));
  const ordered = Object.keys(eligible).filter(purpose => newlyEnabled.has(purpose))
    .sort((a, b) => Number(b === entryPurpose) - Number(a === entryPurpose));
  for (const purpose of ordered) {
    const line = programs[purpose], recipient = eligible[purpose];
    const key = createHash('sha256').update(`${messageId}:${line.id}:${purpose}`).digest('hex');
    const [claim] = await db.execute(`INSERT IGNORE INTO sms_permission_events
      (scope_key,phone,purpose,status,evidence_json,provider_message_id) VALUES (?,?,?,'pending',?,?)`,
    [`agency:${sender.agency_id}:start-confirmation`, phone, purpose, JSON.stringify({ source: 'start_confirmation_attempt', messageId, numberId: line.id }), key]);
    if (!claim.affectedRows) continue;
    let receipt = null;
    try {
      const sent = await send({ to: phone, from: line.phone_number, agencyId: sender.agency_id, purpose,
        clientId: recipient.clientId, recipientUserId: recipient.guardianUserId, body: eligible.reminders && eligible.care
          ? clientCampaignConfirmation(purpose, programs, entryPurpose) : verbalTextConfirmation(purpose, line.registration.brandName) });
      receipt = sent?.sid || sent?.id || null;
    } catch { /* Preserve the START receipt; an uncertain send is not retried. */ }
    try {
      await db.execute(`INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES ('client_text_confirmation',NULL,?,?)`,
        [sender.agency_id, JSON.stringify({ actor: { kind: 'automation', source: 'verified_carrier_start' }, messageId, purpose, numberId: line.id, receipt, confirmation: receipt ? 'accepted' : 'review' })]);
    } catch { console.warn('[SMS] START confirmation receipt needs review'); }
  }
  return true;
}

// The campaign confirmation also requests appointment texts. Preserve existing
// email, billing and insurance choices; run inside the consent transaction.
export async function enableCampaignReminderPreferences({agencyId,clientId,recipientUserId,phone,source,reference,defaultEmail=true},db) {
  const key=createHash('sha256').update(`${source}:${reference}:${clientId}:${recipientUserId}:reminders`).digest('hex');
  const [[existing]]=await db.execute('SELECT id FROM sms_permission_events WHERE scope_key=? AND phone=? AND purpose=? AND provider_message_id=?',[clientTextAgreementScope(agencyId,'reminders'),phone,'reminders',key]);
  if(existing)return;
  const [[prior]]=await db.execute('SELECT channels_json FROM client_session_notification_preferences WHERE agency_id=? AND client_id=? AND guardian_user_id=? FOR UPDATE',[agencyId,clientId,recipientUserId]);
  const channels={in_app:true,email:defaultEmail,phone:false,...parse(prior?.channels_json),sms:true};
  await db.execute(`INSERT INTO client_session_notification_preferences (agency_id,client_id,guardian_user_id,channels_json,optional_reminders_enabled)
    VALUES (?,?,?,?,1) ON DUPLICATE KEY UPDATE channels_json=VALUES(channels_json),optional_reminders_enabled=1`,[agencyId,clientId,recipientUserId,JSON.stringify(channels)]);
  const [[saved]]=await db.execute('SELECT choices_json,revision FROM family_notification_choices WHERE agency_id=? AND client_id=? AND guardian_user_id=? FOR UPDATE',[agencyId,clientId,recipientUserId]);
  if(!saved)return;
  const [[client]]=await db.execute('SELECT client_type FROM clients WHERE id=?',[clientId]);
  const choices=parse(saved.choices_json);
  for(const key of ['appointments','schedule_changes',...(client?.client_type==='school'?['school_sessions']:[])])choices[key]=['email','both'].includes(choices[key])?'both':'sms';
  await db.execute('UPDATE family_notification_choices SET choices_json=?,phone_hash=?,revision=revision+1 WHERE agency_id=? AND client_id=? AND guardian_user_id=?',[JSON.stringify(choices),createHash('sha256').update(phone).digest('hex'),agencyId,clientId,recipientUserId]);
}
