import crypto from 'node:crypto';
import pool from '../config/database.js';
import { reminderRecipientPreferences, additionalReminderRecipients } from './staffReminderRecipientPreferences.service.js';
import { requireStaffTextConsentAccess } from './staffTextConsentAccess.service.js';
import { authorizedAppointmentNoticeRecipient } from './appointmentFamilyRecipients.service.js';
import { hasTerminalClientStatus } from './clientTerminationRoster.service.js';
import { ageOn } from './guardianClinicalAccess.service.js';
import { getSmsSender, resolveRegisteredSmsSender, isSmsSuppressed } from './smsCompliance.service.js';
import { clientStartPurposes, clientSmsStartAllowed } from './clientSmsStartConsent.service.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { contactReminderConsentLock, contactReminderPhoneHash } from '../utils/contactReminderConsent.js';
import { VERBAL_CLIENT_TEXT_CONSENT_VERSION, VERBAL_TEXT_PROGRAMS, verbalClientTextDisclosure, staffVerbalProgramReadyForSender, verbalReminderDisclosure, verbalProviderDisclosure, verbalTextConfirmation } from '../utils/staffVerbalReminderConsent.js';
import { hasActiveClientTextSubscription } from '../utils/clientTextSubscription.js';
import { validateSmsRegistration } from '../utils/smsCompliancePolicy.js';
import { smsTransport } from './notifyre.service.js';
import { latestIntakeCommunicationChoices } from './intakeCommunicationChoices.service.js';
import { configuredReminderNumberId, getSharedCareNumber } from './sharedCareNumber.service.js';
import { resolveRelayFamily } from './providerSmsRelayIdentity.service.js';
import { utcMysqlToIso } from '../utils/zonedWallTime.util.js';
import { notifyrePhoneStopped } from './notifyreRecipientState.service.js';

const parse = value => typeof value === 'string' ? JSON.parse(value) : value || {};
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
const recipientId = value => value === 'client' ? 0 : Number(value);
const eventScope = (agencyId, purpose) => `agency:${agencyId}:verbal-${purpose}`;
const consentTime = value => value instanceof Date ? +value : Date.parse(utcMysqlToIso(value) || value);
const pastConsent = time => Number.isFinite(time) && time <= Date.now();
const recentConsent = time => pastConsent(time) && time >= Date.now() - 7 * 86400000;
const hash = value => crypto.createHash('sha256').update(String(value || '').trim().toLowerCase()).digest('hex');

async function recipients(client, db = pool) {
  const [[clientContact]] = await db.execute(`SELECT c.full_name,c.date_of_birth,c.contact_phone,c.email,c.status,
    c.compliance_archived_at,s.status_key AS client_status_key,s.label AS client_status_label,
    EXISTS(SELECT 1 FROM client_guardians cg WHERE cg.client_id=c.id) AS has_relationships
    FROM clients c LEFT JOIN client_statuses s ON s.id=c.client_status_id
    WHERE c.id=? AND (c.agency_id=? OR EXISTS (SELECT 1 FROM client_agency_assignments ca
      WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))`,[client.id,client.agency_id,client.agency_id]);
  if (!clientContact || clientContact.compliance_archived_at || hasTerminalClientStatus(clientContact)
      || ['ARCHIVED', 'TERMINATED', 'DELETED', 'DEAD', 'DISCHARGED', 'INACTIVE'].includes(String(clientContact.status).toUpperCase())) return [];
  const [rows] = await db.execute(`SELECT u.id,u.first_name,u.last_name,u.email,
    COALESCE(NULLIF(u.phone_number,''),NULLIF(u.personal_phone,''),u.work_phone) phone,cg.relationship_type
    FROM client_guardians cg JOIN users u ON u.id=cg.guardian_user_id
    WHERE cg.client_id=? AND cg.access_enabled=1 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
      AND u.terminated_at IS NULL
      AND UPPER(COALESCE(u.status,'')) NOT IN ('INACTIVE','INACTIVE_EMPLOYEE','ARCHIVED','TERMINATED','DELETED')
      AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())`,[client.id]);
  const result=[];
  for(const row of rows){
    try { await authorizedAppointmentNoticeRecipient(row.id,client.id,{agencyId:client.agency_id},{database:db}); }
    catch(error){if([403,404].includes(error.status))continue;throw error;}
    result.push({id:Number(row.id),name:[row.first_name,row.last_name].filter(Boolean).join(' ')||'Account holder',email:row.email,phone:normalizeSmsPhone(row.phone),relationship:row.relationship_type});
  }
  if (ageOn(clientContact.date_of_birth) >= 18 && !rows.some(row=>row.relationship_type==='self')) {
    result.push({ id:0,name:clientContact.full_name||'Adult client',email:clientContact.email,
      phone:normalizeSmsPhone(clientContact.contact_phone),relationship:'self',reminderEligible:!Number(clientContact.has_relationships) });
  }
  return result;
}
async function program(agency, purpose, sharedNumber, reminderFrom) {
  const { label, version } = VERBAL_TEXT_PROGRAMS[purpose];
  const from = purpose === 'reminders' ? reminderFrom
    : sharedNumber && reminderFrom && sharedNumber.phone_number !== reminderFrom
      ? await resolveRegisteredSmsSender({ agencyId: agency.id, purpose, numberId: sharedNumber.id }) : null;
  const sender = from ? await getSmsSender(from) : null;
  const registration = sender?.registration;
  let reason = null;
  if (!sender || validateSmsRegistration(registration).length) {
    reason = `A platform administrator needs to configure the sending number for ${label}.`;
  } else {
    try {
      smsTransport({ registration, agencyId: agency.id, purpose });
    } catch (error) {
      if (!['notifyre_not_ready', 'notifyre_agency_campaign_mismatch', 'notifyre_campaign_configuration_invalid'].includes(error.code)) throw error;
      reason = 'The agency’s texting service is awaiting activation. A platform administrator needs to finish texting setup.';
    }
  }
  const deliveryReady = !reason;
  if (deliveryReady && !staffVerbalProgramReadyForSender(sender, purpose, version)) {
    reason = `A platform administrator needs to record that the carrier approved the verbal script for ${label} in SMS Numbers.`;
  }
  const disclosure = (purpose === 'reminders' ? verbalReminderDisclosure : verbalProviderDisclosure)(agency, registration);
  return { sender, reason, deliveryReady, disclosure, version, deliveryBlocked: deliveryReady ? null : reason };
}

async function programsFor(agencyId) {
  const [[[agency]], sharedNumber, reminderFrom, reminderNumberId] = await Promise.all([
    pool.execute('SELECT id,name,official_name FROM agencies WHERE id=?', [agencyId]),
    getSharedCareNumber(agencyId),
    resolveRegisteredSmsSender({ agencyId, purpose: 'reminders' }),
    configuredReminderNumberId(agencyId)
  ]);
  const [reminders, care] = await Promise.all([
    program(agency, 'reminders', sharedNumber, reminderFrom),
    program(agency, 'care', reminderNumberId ? sharedNumber : null, reminderFrom)
  ]);
  const combinedDisclosure = verbalClientTextDisclosure(agency, reminders.sender?.registration || care.sender?.registration);
  const programs = { reminders, care };
  for (const [purpose, entry] of Object.entries(programs)) {
    const version = VERBAL_CLIENT_TEXT_CONSENT_VERSION;
    entry.combined = {
      ...entry, version, disclosure: combinedDisclosure,
      reason: entry.deliveryBlocked || (staffVerbalProgramReadyForSender(entry.sender, purpose, version)
        ? null : 'The combined verbal texting script needs carrier approval recorded in SMS Numbers.')
    };
  }
  return programs;
}

async function latestConsent(db, client, person, purpose) {
  const [[event]] = await db.execute(`SELECT id,evidence_json,created_at FROM sms_permission_events
    WHERE scope_key=? AND purpose='${purpose}' AND phone=?
    AND JSON_EXTRACT(evidence_json,'$.clientId')=? AND JSON_EXTRACT(evidence_json,'$.recipientUserId')=?
    AND JSON_UNQUOTE(JSON_EXTRACT(evidence_json,'$.source'))='staff_verbal_attestation'
    ORDER BY id DESC LIMIT 1`, [eventScope(client.agency_id, purpose), person.phone, client.id, person.id]);
  return event ? { ...event, evidence: parse(event.evidence_json) } : null;
}

async function currentAuthorization(client, person, purpose, db = pool) {
  if (purpose === 'reminders') return person.reminderEligible !== false;
  const [[identity]] = await db.execute('SELECT contact_phone,compliance_archived_at FROM clients WHERE id=?', [client.id]);
  const family = await resolveRelayFamily(identity && { ...identity, id: client.id }, person.phone);
  return family?.guardianUserId === person.id;
}

async function textChoice(client, person, purpose, program, row, stopped) {
  const evidence = parse(row?.evidence_json);
  const last = person.phone && await latestConsent(pool, client, person, purpose);
  const lastConsent = last ? { id: last.id, collectedAt: last.evidence.collectedAt, actorUserId: last.evidence.actorUserId, version: last.evidence.version } : null;
  const canEnroll = !!person.phone && await currentAuthorization(client, person, purpose);
  let state = lastConsent ? 'pending' : 'no_consent';
  let at = lastConsent?.collectedAt || null;
  let confirmation = null, source = null;
  if (stopped) state = 'stopped';
  else if (row?.status === 'opted_out') { state = 'opted_out'; at = evidence.collectedAt || null; }
  else if (canEnroll && row?.status === 'opted_in') {
    if (evidence.source === 'inbound_start') {
      const allowed = program.deliveryReady && await clientSmsStartAllowed({
        sender: program.sender, phone: person.phone, purpose, evidence, clientId: client.id, recipientUserId: person.id
      });
      state = allowed ? 'on' : 'inactive';
      at = evidence.collectedAt;
      if (allowed) source = 'inbound_start';
    } else if (evidence.source === 'staff_verbal' && program.deliveryReady) {
      const grant = await reviewedVerbalReminderGrant({ evidence, agencyId: client.agency_id, clientId: client.id, phone: person.phone, recipientUserId: person.id, purpose, sender: program.sender });
      if (grant) {
        state = grant.source === 'staff_verbal' ? 'verbal' : 'on_other';
        at = grant.collectedAt;
        source = grant.source;
        const matched = evidence.grants?.find(item => item.clientId === Number(client.id) && item.recipientUserId === person.id);
        if (state === 'verbal' && matched) {
          const [[receipt]] = await pool.execute(`SELECT metadata FROM user_activity_log
            WHERE action_type='staff_verbal_reminder_confirmation' AND agency_id=?
              AND JSON_EXTRACT(metadata,'$.consentEventId')=?
              ORDER BY JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.confirmation')) IN ('accepted','review') DESC, id DESC LIMIT 1`, [client.agency_id, matched.consentEventId]);
          confirmation = parse(receipt?.metadata).confirmation || 'review';
        }
      }
    } else if (program.deliveryReady && evidence.source === 'client_affirmative') {
      const { affirmativeClientTextGrant } = await import('./clientTextConsent.service.js');
      const grant = await affirmativeClientTextGrant({ evidence, sender: program.sender, phone: person.phone, purpose, clientId: client.id, recipientUserId: person.id });
      if (grant) { state = 'on_other'; at = grant.collectedAt; source = grant.source; }
    } else if (program.deliveryReady && evidence.signerVerified === true && evidence.signatureReference) {
      state = 'on_other';
      source = evidence.source;
      at = evidence.collectedAt || null;
    } else if (program.deliveryReady && evidence.source === 'prior_ehr_contact') {
      const { importedGuardianSmsAllowed } = await import('./importedGuardianNotifications.service.js');
      if (await importedGuardianSmsAllowed({ evidence, agencyId: client.agency_id, clientId: client.id, recipientUserId: person.id, phone: person.phone, purpose })) {
        state = 'on_other';
        source = evidence.source;
        at = evidence.collectedAt || null;
      }
    }
  }
  if (state === 'no_consent' && row?.status === 'opted_in') state = 'inactive';
  const savedProgram = last?.evidence.version === VERBAL_CLIENT_TEXT_CONSENT_VERSION ? program.combined : program;
  let canActivateSaved = state === 'pending' && canEnroll && !savedProgram.reason
    && last.evidence.version === savedProgram.version && last.evidence.disclosure === savedProgram.disclosure
    && pastConsent(consentTime(last.evidence.collectedAt));
  if (canActivateSaved) {
    try { await assertNoLaterDecline(client, person, purpose, consentTime(last.evidence.collectedAt)); }
    catch (error) { if (error.status !== 409) throw error; canActivateSaved = false; }
  }
  let lastDelivery = null;
  if (person.id && person.phone && program.sender?.id) {
    const [[delivery]] = await pool.execute(`SELECT sms_status AS status, failure_reason AS reason, state AS emailState, created_at AS sentAt
      FROM guardian_sms_failure_notices WHERE agency_id=? AND client_id=? AND guardian_user_id=? AND number_id=?
      AND phone_hash=UNHEX(SHA2(?,256)) ORDER BY id DESC LIMIT 1`,
    [client.agency_id,client.id,person.id,program.sender.id,normalizeSmsPhone(person.phone)]);
    lastDelivery = delivery || null;
  }
  return {
    state, at, source, canEnroll, canActivateSaved, lastConsent, confirmation, lastDelivery,
    ...(state === 'opted_out' ? { keyword: /^inbound_(noremind|noprovider)$/.test(evidence.source || '') ? evidence.source.slice(8).toUpperCase() : null } : {})
  };
}

async function intakeRecovery(client, person) {
  if (!person.phone) return null;
  const intake = await latestIntakeCommunicationChoices(client.id, client.agency_id, person.id || null, person.email,
    { matchUnlinkedSigner: true });
  if (!intake || (intake.guardianUserId && Number(intake.guardianUserId) !== person.id)
      || (!person.id && (!person.email || String(intake.recipientEmail || '').toLowerCase() !== person.email.toLowerCase()))) return null;
  const { signedIntakeTextPurposes } = await import('./clientTextConsent.service.js');
  const recordedChoices = [
    ...(['scheduling_only', 'yes_restricted'].includes(intake.smsPreference) ? ['reminders'] : []),
    ...(intake.providerTextingOptIn === 'yes' ? ['care'] : [])
  ];
  if (!recordedChoices.length) return null;
  const documentMatches = normalizeSmsPhone(intake.recipientPhone) === person.phone;
  const signed = documentMatches ? signedIntakeTextPurposes(intake) : [];
  const choices = person.textChoices;
  return {
    signedAt: intake.signedAt || intake.submittedAt || null,
    submissionId: Number(intake.submissionId),
    purposes: signed.filter(purpose => !person.stopped && choices[purpose]?.canEnroll
      && ['pending', 'no_consent', 'inactive'].includes(choices[purpose].state)),
    reviewPurposes: recordedChoices.filter(purpose => !signed.includes(purpose)
      && ['pending', 'no_consent', 'inactive'].includes(choices[purpose]?.state))
  };
}

export async function recoverStaffIntakeTextConsent({ user, clientId, input, sendConfirmation, refreshReminders }) {
  const { agencyId, recipients } = await staffReminderConsentContext(user, clientId, { agencyId: input.agencyId,
    guardianId: input.recipientId === 'client' ? null : input.recipientId });
  const person = recipients.find(row => row.id === recipientId(input.recipientId));
  const recovery = person?.intakeTextRecovery;
  if (!recovery?.purposes?.length || recovery.submissionId !== Number(input.submissionId)
      || person.phone !== normalizeSmsPhone(input.phone)) {
    throw fail('No eligible signed intake is available for this recipient and phone. Refresh and review the saved choices.', 409);
  }
  const { activateEnrollmentClientTexts } = await import('./clientTextConsent.service.js');
  const [result] = await activateEnrollmentClientTexts({
    agencyId, clientIds: [Number(clientId)], recipientUserId: person.id, submissionId: recovery.submissionId,
    recovery: { phone: person.phone, email: person.email, purposes: recovery.purposes, staffUserId: Number(user.id) }
  }, { send: sendConfirmation, refresh: refreshReminders });
  if (!result?.activated) throw fail(result?.reason || 'The saved intake changed. Refresh and review the current consent.', 409);
  return result;
}

export async function staffReminderConsentContext(user, clientId, { guardianId = null, agencyId = null } = {}) {
  const client = await requireStaffTextConsentAccess(user, clientId, agencyId);
  if (guardianId != null && (!Number.isSafeInteger(Number(guardianId)) || Number(guardianId) < 1)) throw fail('Choose a linked guardian.');
  const [programs, people] = await Promise.all([programsFor(client.agency_id), recipients(client)]);
  const selected = people.filter(person => guardianId == null || person.id === Number(guardianId));
  for (const person of selected) {
    const senders = [...new Map(Object.values(programs).filter(p => p.sender).map(p => [p.sender.id, p.sender])).values()];
    const stopped = !!person.phone && (await notifyrePhoneStopped(person.phone)
      || (await Promise.all(senders.map(sender => isSmsSuppressed(sender, person.phone)))).some(Boolean));
    const scopes = [...new Set(senders.map(sender => sender.scope))];
    const [permissions] = scopes.length && person.phone ? await pool.execute(
      `SELECT scope_key,purpose,status,evidence_json FROM sms_recipient_permissions
        WHERE scope_key IN (${scopes.map(() => '?').join(',')}) AND phone=? AND purpose IN ('reminders','care')
          AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())`, [...scopes, person.phone]
    ) : [[]];
    person.stopped = stopped;
    person.textChoices = {};
    for (const [purpose, p] of Object.entries(programs)) {
      const row = permissions.find(r => r.purpose === purpose && r.scope_key === p.sender?.scope);
      person.textChoices[purpose] = await textChoice(client, person, purpose, p, row, stopped);
    }
    person.intakeTextRecovery = await intakeRecovery(client, person);
    if (person.intakeTextRecovery) {
      person.intakeTextRecovery.purposes = person.intakeTextRecovery.purposes.filter(purpose => programs[purpose].deliveryReady);
    }
    person.reminderPreferences = await reminderRecipientPreferences(client, person, {smsReady:programs.reminders.deliveryReady});
    person.lastConsent = person.textChoices.reminders.lastConsent;
    person.enabled = ['on','on_other','verbal'].includes(person.textChoices.reminders.state);
  }
  const publicPrograms = Object.fromEntries(Object.entries(programs).map(([purpose, p]) => [purpose, {
    version: p.version, disclosure: p.disclosure, activationBlocked: p.reason, combinedActivationBlocked: p.combined.reason, senderNumber: p.sender?.phone_number || null,
    canStart: p.deliveryReady && clientStartPurposes(p.sender).includes(purpose)
  }]));
  return {
    agencyId: client.agency_id, ...publicPrograms.reminders, programs: publicPrograms, recipients: selected,
    additionalRecipients: guardianId == null ? await additionalReminderRecipients(client, programs.reminders.deliveryReady ? programs.reminders.sender : null) : [],
    combinedProgram: { version: VERBAL_CLIENT_TEXT_CONSENT_VERSION, disclosure: programs.reminders.combined.disclosure }
  };
}

async function assertNoLaterDecline(client, person, purpose, collectedAt, db = pool) {
  const intake = await latestIntakeCommunicationChoices(client.id, client.agency_id, person.id || null, person.id ? null : person.email);
  const ownsChoice = person.id || (intake && !intake.guardianUserId && normalizeSmsPhone(intake.recipientPhone) === person.phone);
  const declined = purpose === 'reminders' ? intake?.smsPreference === 'no' : intake?.providerTextingOptIn === 'no';
  const signedAt = consentTime(intake?.signedAt || intake?.submittedAt);
  if (ownsChoice && declined && (!Number.isFinite(signedAt) || signedAt >= collectedAt)) {
    throw fail('The recipient declined texts after this consent. Obtain a new verbal agreement.', 409);
  }
  if (purpose === 'reminders') {
    const [[prefs]] = await db.execute(`SELECT channels_json,UNIX_TIMESTAMP(updated_at) AS updated_epoch FROM client_session_notification_preferences
      WHERE agency_id=? AND client_id=? AND guardian_user_id=?${db === pool ? '' : ' FOR UPDATE'}`,[client.agency_id,client.id,person.id]);
    if (parse(prefs?.channels_json).sms === false && Number(prefs.updated_epoch) * 1000 >= collectedAt) {
      throw fail('The recipient turned off reminder texts after this consent. Obtain a new verbal agreement.', 409);
    }
  }
}

function attest(user, client, person, input, p) {
  if (input.attested !== true || input.authorityConfirmed !== true || input.phoneConfirmed !== true) {
    throw fail('Confirm the recipient’s verbal agreement, authority and control of this exact phone.');
  }
  if (input.version !== p.version || input.disclosure !== p.disclosure) throw fail('The disclosure changed. Reload and read the current script.', 409);
  if (!['phone', 'in_person'].includes(input.method)) throw fail('Choose phone call or in person.');
  if (!/^[a-f0-9-]{36}$/i.test(input.requestKey || '')) throw fail('Reload before recording this consent.');
  const collected = new Date(input.collectedAt);
  if (!recentConsent(+collected)) throw fail('Record the actual consent time within the last seven days. Older evidence needs review.');
  return {
    source: 'staff_verbal_attestation', version: p.version, clientId: Number(client.id), recipientUserId: person.id,
    phoneHash: contactReminderPhoneHash(person.phone), actorUserId: Number(user.id), attested: true, authorityConfirmed: true,
    phoneConfirmed: true, method: input.method, collectedAt: collected.toISOString(), recordedAt: new Date().toISOString(), disclosure: p.disclosure
  };
}

function matchesAttestation(evidence, { client, person, version }) {
  return evidence.source === 'staff_verbal_attestation' && evidence.version === version
    && evidence.attested === true && evidence.authorityConfirmed === true && evidence.phoneConfirmed === true && !!evidence.actorUserId
    && evidence.clientId === Number(client.id) && evidence.recipientUserId === person.id
    && evidence.phoneHash === contactReminderPhoneHash(person.phone);
}

async function activateConsent(db, { client, person, purpose, p, prior, eventId, evidence }) {
  const previous = parse(prior?.evidence_json);
  if (previous.grants?.some(grant => grant.consentEventId === eventId)) return false;
  if (prior?.status === 'opted_in' && previous.source === 'inbound_start' && await clientSmsStartAllowed({
    sender: p.sender, phone: person.phone, purpose, evidence: previous, clientId: client.id, recipientUserId: person.id
  })) return false;

  const grants = previous.source === 'staff_verbal' ? (previous.grants || []).filter(
    grant => grant.clientId !== Number(client.id) || grant.recipientUserId !== person.id
  ) : [];
  if (previous.grants?.some(grant => grant.clientId === Number(client.id) && grant.recipientUserId === person.id
    && consentTime(grant.collectedAt) >= consentTime(evidence.collectedAt))) return false;
  grants.push({ clientId: Number(client.id), recipientUserId: person.id, consentEventId: eventId, collectedAt: evidence.collectedAt, actorUserId: evidence.actorUserId });
  const previousSignedConsent = previous.previousSignedConsent || (previous.signerVerified === true && previous.signatureReference ? previous : null);
  const previousPhoneConsent = previous.previousPhoneConsent || (['inbound_start', 'prior_ehr_contact', 'client_affirmative'].includes(previous.source) ? previous : null);
  const permission = {
    source: 'staff_verbal', reference: `sms_permission_events:${eventId}`, version: p.version, grants, collectedAt: evidence.collectedAt, expiresAt: null,
    ...(previousSignedConsent ? { previousSignedConsent } : {}),
    ...(previousPhoneConsent ? { previousPhoneConsent } : {})
  };
  await db.execute(`INSERT INTO sms_recipient_permissions (scope_key,phone,purpose,status,evidence_json)
    VALUES (?,?,'${purpose}','opted_in',?) ON DUPLICATE KEY UPDATE status='opted_in',evidence_json=VALUES(evidence_json),expires_at=NULL,updated_at=CURRENT_TIMESTAMP`,
  [p.sender.scope, person.phone, JSON.stringify(permission)]);
  await db.execute(`INSERT INTO sms_permission_events (scope_key,phone,purpose,status,evidence_json,provider_message_id)
    VALUES (?,?,'${purpose}','opted_in',?,?)`, [p.sender.scope, person.phone, JSON.stringify(permission), `verbal-activate:${eventId}`]);
  if (purpose === 'reminders') await enableReminderPreferences(db, client, person);
  return true;
}

// The immutable attestation and activation have separate audit events. The same
// phone lock serializes both with carrier keywords and other enrollment methods.
export async function recordStaffVerbalReminderConsent({ user, clientId, agencyId = null, input, sendConfirmation, refreshReminders }) {
  if (user?.demoMode || user?.switchedFromUserId) throw fail('Use your own authorized staff account to attest to consent.', 403);
  const purpose = input.purpose ?? 'reminders';
  if (typeof purpose !== 'string' || !Object.hasOwn(VERBAL_TEXT_PROGRAMS, purpose)) throw fail('Choose appointment reminders or provider texting.');
  const client = await requireStaffTextConsentAccess(user, clientId, agencyId);
  const program = (await programsFor(client.agency_id))[purpose];
  let p = input.version === VERBAL_CLIENT_TEXT_CONSENT_VERSION ? program.combined : program;
  const person = (await recipients(client)).find(record => record.id === recipientId(input.recipientId));
  if (!person?.phone) throw fail('Choose a current eligible client or guardian with a saved phone number.');
  if (!await currentAuthorization(client, person, purpose)) throw fail('This recipient is not eligible for these texts.', 409);
  if (normalizeSmsPhone(input.phone) !== person.phone) throw fail('The phone number changed. Reload and verify it with the recipient.', 409);
  const resume = input.resumeConsentEventId != null;
  let evidence = resume ? null : attest(user, client, person, input, p);
  const db = await pool.getConnection();
  const lock = contactReminderConsentLock({ registration: { provider: 'notifyre' } }, person.phone);
  let locked = false, eventId, activated = false, duplicate = false, sendWelcome = false;
  try {
    const [[acquired]] = await db.execute('SELECT GET_LOCK(?,5) acquired', [lock]);
    if (!Number(acquired?.acquired)) throw fail('Consent is being updated. Please retry.', 409);
    locked = true;
    await requireStaffTextConsentAccess(user, clientId, agencyId, db);
    const fresh = (await recipients(client, db)).find(r => r.id === person.id && r.phone === person.phone);
    if (!fresh || !await currentAuthorization(client, person, purpose, db)) throw fail('This recipient does not currently have access for these texts.', 409);
    if (await notifyrePhoneStopped(person.phone, db) || (p.sender && await isSmsSuppressed(p.sender, person.phone))) {
      throw fail('This number selected STOP. The recipient must restart through the registered program.', 409);
    }
    await db.beginTransaction();
    const scope = eventScope(client.agency_id, purpose);
    if (resume) {
      const saved = await latestConsent(db, client, person, purpose);
      p = saved?.evidence.version === VERBAL_CLIENT_TEXT_CONSENT_VERSION ? program.combined : program;
      if (!saved || Number(saved.id) !== Number(input.resumeConsentEventId)
        || !matchesAttestation(saved.evidence, { client, person, version: p.version }) || saved.evidence.disclosure !== p.disclosure
        || !pastConsent(consentTime(saved.evidence.collectedAt))) {
        throw fail('To activate texting, record fresh consent using the current disclosure.', 409);
      }
      eventId = saved.id;
      evidence = saved.evidence;
      duplicate = true;
    } else {
      const [[saved]] = await db.execute('SELECT id,evidence_json FROM sms_permission_events WHERE scope_key=? AND provider_message_id=?',
        [scope, `verbal:${input.requestKey}`]);
      if (saved) {
        const previous = parse(saved.evidence_json);
        if (!matchesAttestation(previous, { client, person, version: p.version }) || previous.disclosure !== evidence.disclosure
          || previous.collectedAt !== evidence.collectedAt || previous.method !== evidence.method) {
          throw fail('This consent request belongs to a different contact or disclosure. Reload.', 409);
        }
        eventId = saved.id;
        evidence = previous;
        duplicate = true;
      }
    }
    await assertNoLaterDecline(client, person, purpose, consentTime(evidence.collectedAt), db);
    let current = null;
    if (p.sender) {
      [[current]] = await db.execute(`SELECT evidence_json,status,expires_at FROM sms_recipient_permissions WHERE scope_key=? AND phone=? AND purpose='${purpose}' FOR UPDATE`, [p.sender.scope, person.phone]);
      if (current?.status === 'opted_out') {
        throw fail(`This recipient opted out of ${VERBAL_TEXT_PROGRAMS[purpose].label}. They must restart through the registered program.`, 409);
      }
    }
    if (!eventId) {
      const [saved] = await db.execute(`INSERT INTO sms_permission_events (scope_key,phone,purpose,status,evidence_json,provider_message_id)
        VALUES (?,?,'${purpose}','pending',?,?)`, [scope, person.phone, JSON.stringify(evidence), `verbal:${input.requestKey}`]);
      eventId = saved.insertId;
    }
    if (!p.reason) activated = await activateConsent(db, { client, person, purpose, p, prior: current, eventId, evidence });
    sendWelcome = activated && !hasActiveClientTextSubscription(current);
    await db.execute('INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
      ['staff_record_verbal_reminder_consent', user.id, client.agency_id, JSON.stringify({ clientId: Number(client.id), targetUserId: person.id || null,
        consentEventId: eventId, purpose, phoneLastFour: person.phone.slice(-4), activated, duplicate, pendingReason: p.reason })]);
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    try { if (locked) await db.execute('SELECT RELEASE_LOCK(?)', [lock]); } finally { db.release(); }
  }
  let confirmation = 'not_sent';
  let reminderSchedule = null;
  if (activated) {
    let receiptId = null;
    confirmation = 'not_repeated';
    if (sendWelcome) {
      try {
        const result = await sendConfirmation({ to: person.phone, from: p.sender.phone_number, agencyId: client.agency_id,
          clientId: Number(client.id), recipientUserId: person.id, purpose, body: verbalTextConfirmation(purpose, p.sender.registration.brandName) });
        receiptId = result?.sid || result?.id || null;
      } catch { /* Unknown delivery must not result in a duplicate welcome. */ }
      confirmation = receiptId ? 'accepted' : 'review';
    }
    try {
      await pool.execute('INSERT INTO user_activity_log (action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
        ['staff_verbal_reminder_confirmation', user.id, client.agency_id, JSON.stringify({ clientId: Number(client.id), consentEventId: eventId, purpose, confirmation, receiptId })]);
    } catch { console.warn('[SMS] Verbal consent confirmation receipt could not be recorded'); }
    if (purpose === 'reminders' && refreshReminders) {
      try {
        await refreshReminders(client.agency_id, client.id, person.id || null);
        reminderSchedule = 'updated';
      } catch {
        reminderSchedule = 'review';
      }
    }
  }
  return { recorded: true, purpose, consentEventId: eventId, activated, duplicate, pendingReason: p.reason, confirmation, reminderSchedule };
}

export async function recordStaffCombinedTextConsent(options) {
  if (options.input.version !== VERBAL_CLIENT_TEXT_CONSENT_VERSION || options.input.resumeConsentEventId != null) {
    throw fail('Reload and read the current combined disclosure.', 409);
  }
  const outcomes = {};
  // Each registered line has independent authorization, evidence and delivery.
  // The same request key retries both without duplicating either welcome text.
  for (const purpose of Object.keys(VERBAL_TEXT_PROGRAMS)) {
    try {
      outcomes[purpose] = await recordStaffVerbalReminderConsent({
        ...options, input: { ...options.input, purpose }
      });
    } catch (error) {
      if (error.status === 403 || error.status === 404) {
        if (!Object.keys(outcomes).length) throw error;
        outcomes[purpose]={error:'Authorization changed for this recipient. Review their account permissions before retrying.'};
        break;
      }
      outcomes[purpose] = { error: error.status && error.status < 500
        ? error.message : 'The request could not be confirmed. Check its status before retrying.' };
    }
  }
  return { outcomes };
}

async function enableReminderPreferences(db,client,person){
  const [[row]]=await db.execute('SELECT channels_json FROM client_session_notification_preferences WHERE agency_id=? AND client_id=? AND guardian_user_id=? FOR UPDATE',[client.agency_id,client.id,person.id]);
  const channels={in_app:true,email:true,phone:false,...parse(row?.channels_json),sms:true};
  await db.execute(`INSERT INTO client_session_notification_preferences (agency_id,client_id,guardian_user_id,channels_json,optional_reminders_enabled)
    VALUES (?,?,?,?,1) ON DUPLICATE KEY UPDATE channels_json=VALUES(channels_json),optional_reminders_enabled=1`,[client.agency_id,client.id,person.id,JSON.stringify(channels)]);
  if(!person.id){await db.execute('UPDATE clients SET session_sms_opt_in=1 WHERE id=? AND agency_id=?',[client.id,client.agency_id]);return;}
  const [[saved]]=await db.execute('SELECT choices_json,revision FROM family_notification_choices WHERE agency_id=? AND client_id=? AND guardian_user_id=? FOR UPDATE',[client.agency_id,client.id,person.id]);
  // Do not create a family preference row that would reinterpret an existing
  // intake email choice. With no row, the normal channel/consent gates apply.
  if(!saved)return;
  const choices=parse(saved.choices_json);
  for(const key of ['appointments','schedule_changes',...(client.client_type==='school'?['school_sessions']:[])])choices[key]=['both','email'].includes(choices[key])?'both':'sms';
  await db.execute(`INSERT INTO family_notification_choices (agency_id,client_id,guardian_user_id,recipient_hash,phone_hash,choices_json,revision) VALUES (?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE phone_hash=VALUES(phone_hash),choices_json=VALUES(choices_json),revision=VALUES(revision)`,[client.agency_id,client.id,person.id,hash(person.email),hash(person.phone),JSON.stringify(choices),Number(saved?.revision||0)+1]);
}

// Called both by reminder preference readers and by the final send boundary.
export async function reviewedVerbalReminderGrant({ evidence, agencyId, clientId, phone, recipientUserId = null, purpose = 'reminders', sender = null }) {
  if (evidence?.source !== 'staff_verbal' || !Number(clientId) || typeof purpose !== 'string' || !Object.hasOwn(VERBAL_TEXT_PROGRAMS, purpose)) return null;
  const normalized = normalizeSmsPhone(phone);
  const client = { id: Number(clientId), agency_id: Number(agencyId) };
  for (const grant of evidence.grants || []) {
    if (grant.clientId !== client.id || (recipientUserId != null && grant.recipientUserId !== Number(recipientUserId))) continue;
    const [[event]] = await pool.execute(`SELECT evidence_json FROM sms_permission_events WHERE id=? AND scope_key=? AND phone=? AND purpose='${purpose}'`,
      [grant.consentEventId, eventScope(agencyId, purpose), normalized]);
    const recorded = parse(event?.evidence_json);
    const identity = { id: grant.recipientUserId, phone: normalized };
    const validVersion = sender
      ? !!recorded.version && staffVerbalProgramReadyForSender(sender, purpose, recorded.version)
      : recorded.version === VERBAL_TEXT_PROGRAMS[purpose].version;
    if (!validVersion || !matchesAttestation(recorded, { client, person: identity, version: recorded.version })) continue;
    const person = (await recipients(client)).find(r => r.id === grant.recipientUserId && r.phone === normalized);
    if (!person || !await currentAuthorization(client, person, purpose)) continue;
    try {
      await assertNoLaterDecline(client, person, purpose, consentTime(recorded.collectedAt));
    } catch (error) {
      if (error.status === 409) continue;
      throw error;
    }
    return { source: 'staff_verbal', reference: `sms_permission_events:${grant.consentEventId}`, collectedAt: recorded.collectedAt, actorUserId: recorded.actorUserId };
  }
  const signed = evidence.previousSignedConsent;
  if (signed?.signerVerified === true && signed.signatureReference && signed.collectedAt) return signed;
  const previous = evidence.previousPhoneConsent;
  if (previous?.source === 'inbound_start' && sender && await clientSmsStartAllowed({ sender, phone: normalized, purpose, evidence: previous, clientId, recipientUserId })) return previous;
  if (previous?.source === 'client_affirmative' && sender) {
    const { affirmativeClientTextGrant } = await import('./clientTextConsent.service.js');
    const grant = await affirmativeClientTextGrant({ evidence: previous, sender, phone: normalized, purpose, clientId, recipientUserId });
    if (grant) return grant;
  }
  if (previous?.source === 'prior_ehr_contact') {
    const { importedGuardianSmsAllowed } = await import('./importedGuardianNotifications.service.js');
    if (await importedGuardianSmsAllowed({ evidence: previous, agencyId, clientId, recipientUserId, phone: normalized, purpose })) return previous;
  }
  return null;
}
