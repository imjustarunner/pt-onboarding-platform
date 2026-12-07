import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { notifyreDeliveryOutcome } from '../utils/notifyreDeliveryOutcome.js';
import { validateSmsRegistration } from '../utils/smsCompliancePolicy.js';
import { authorizedAppointmentNoticeRecipient } from './appointmentFamilyRecipients.service.js';
import { resolveRelayFamily } from './providerSmsRelayIdentity.service.js';
import { hasTerminalClientStatus } from './clientTerminationRoster.service.js';
import { authorizedClient } from './guardianAppointments.service.js';
import { getSmsSender, isSmsSuppressed } from './smsCompliance.service.js';
import { clientEmailContext, sendClientPortalEmail } from './clientPortalEmail.service.js';
import { applyNotifyreLookup } from './notifyreDeliveryReconciliation.service.js';
import { portalMessageHtml } from './portalEmailBranding.service.js';

const digest = value => createHash('sha256').update(value).digest();
const sameHash = (value, expected) => Boolean(value && expected && digest(value).equals(expected));
const validEmail = value => /^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(value);

export async function lookupGuardianSmsOutcome(row, {fetchImpl=fetch, token=process.env.NOTIFYRE_API_TOKEN} = {}) {
  if (!token) return null;
  const sid = String(row.provider_sid);
  if (!sid.startsWith('notifyre:')) return null;
  const id = sid.slice('notifyre:'.length);
  if (!/^[a-zA-Z0-9-]{1,128}$/.test(id)) return null;
  const response = await fetchImpl(`https://api.notifyre.com/sms/send/${encodeURIComponent(id)}`, {
    headers:{'x-api-token':token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) return null;
  const data = await response.json();
  const report = data.payload ?? data.Payload;
  const recipients = report?.recipients ?? report?.Recipients;
  if ((data.success ?? data.Success) !== true || (report?.id ?? report?.ID) !== id ||
      !Array.isArray(recipients) || recipients.length !== 1) return null;
  const recipient = recipients[0];
  if (normalizeSmsPhone(recipient.fromNumber ?? recipient.FromNumber) !== row.sender_number ||
      !sameHash(normalizeSmsPhone(recipient.toNumber ?? recipient.ToNumber),row.phone_hash)) return null;
  const status = recipient.deliveryStatus || recipient.DeliveryStatus || recipient.status || recipient.Status;
  return notifyreDeliveryOutcome(status);
}

export function guardianFailureMessage({senderNumber, allowRestart, reason, portalUrl, locale}) {
  const spanish = locale === 'es';
  const intro = spanish ? 'Tenía activados los mensajes de texto cuando intentamos enviarle uno. El servicio de mensajería informó que no se pudo entregar.'
    : 'Texting was on for your account when we tried to send you a message. Our texting service reported that it could not be delivered.';
  let detail = '';
  if (reason === 'invalid_number') detail = spanish ? 'El servicio indicó que el número no es válido.' : 'The texting service reported that the phone number is invalid.';
  if (reason === 'unsubscribed') detail = spanish ? 'El servicio indicó que su número está dado de baja.' : 'The texting service reported that your number is unsubscribed.';
  const help = spanish ? 'Revise el número de teléfono en su cuenta o contacte con su equipo si necesita ayuda.'
    : 'Check the phone number on your account or contact your team for help.';
  let restart = '';
  if (allowRestart && reason !== 'invalid_number' && /^\+[1-9]\d{7,14}$/.test(senderNumber)) {
    const condition = reason === 'unsubscribed'
      ? (spanish ? 'Si desea reactivar los mensajes' : 'If you want to resume texts')
      : (spanish ? 'Si antes respondió STOP y desea volver a recibir mensajes' : 'If you previously sent STOP and want texts again');
    restart = spanish
      ? `${condition}, envíe START desde su teléfono registrado al ${senderNumber}. Esto puede restablecer los mensajes tras una baja.`
      : `${condition}, text START from your enrolled phone to ${senderNumber}. This can restore texting after an opt-out.`;
  }
  const linkLabel = spanish ? 'Abrir mi portal' : 'Open my portal';
  const text = [intro,detail,restart,help,portalUrl].filter(Boolean).join('\n\n');
  const body = portalMessageHtml({text,linkUrl:portalUrl,linkLabel});
  return {subject:spanish ? 'No se pudo entregar un mensaje de texto' : 'A text message could not be delivered',
    text,html:restart ? body.replace(senderNumber,`<a href="sms:${senderNumber}?body=START">${senderNumber}</a>`) : body,
    linkUrl:portalUrl,linkLabel,locale:spanish ? 'es' : 'en'};
}

async function prepareFailureNotice(row, db) {
  const [[preference]] = await db.execute('SELECT enabled,revision,locale FROM guardian_sms_failure_email_preferences WHERE agency_id=? AND guardian_user_id=?',
    [row.agency_id,row.guardian_user_id]);
  if (!Number(preference?.enabled ?? 1) || Number(preference?.revision ?? 0) !== Number(row.preference_revision)) return null;
  try {
    const scope = {agencyId:row.agency_id};
    if (['reminders','care'].includes(row.purpose)) {
      // Staff can record approved family contact before the parent has a portal login.
      await authorizedAppointmentNoticeRecipient(row.guardian_user_id, row.client_id, scope);
    } else {
      await authorizedClient(row.guardian_user_id, row.client_id, null, scope);
    }
  } catch (error) {
    if ([403,404].includes(error.status)) return null;
    throw error;
  }
  const links = await ClientGuardian.listForClient(row.client_id);
  const matches = links.filter(link => sameHash(normalizeSmsPhone(link.phone),row.phone_hash));
  const guardian = matches[0];
  const email = String(guardian?.email || '').trim().toLowerCase();
  if (matches.length !== 1 || Number(guardian.guardian_user_id) !== Number(row.guardian_user_id) ||
      guardian.relationship_type === 'self' || !Number(guardian.is_active) || !Number(guardian.access_enabled) ||
      Number(guardian.is_archived) || guardian.terminated_at || guardian.permissions_json?.noContact ||
      (guardian.status_expires_at && new Date(guardian.status_expires_at) <= new Date()) ||
      ['INACTIVE','INACTIVE_EMPLOYEE','DELETED','ARCHIVED','TERMINATED'].includes(String(guardian.status).toUpperCase()) ||
      !validEmail(email) || !sameHash(email,row.email_hash)) return null;
  const sender = await getSmsSender(row.sender_number);
  if (Number(sender.id) !== Number(row.number_id) || Number(sender.agency_id) !== Number(row.agency_id) ||
      sender.registration?.provider !== 'notifyre' || await isSmsSuppressed(sender,normalizeSmsPhone(guardian.phone))) return null;
  const [[permission]] = await db.execute(`SELECT status FROM sms_recipient_permissions
    WHERE scope_key=? AND phone=? AND purpose=? AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())`,
  [sender.scope,normalizeSmsPhone(guardian.phone),row.purpose]);
  if (permission?.status !== 'opted_in') return null;
  const context = await clientEmailContext({agencyId:row.agency_id,clientId:row.client_id});
  const client = context.client;
  if (!client || client.compliance_archived_at || hasTerminalClientStatus(client) ||
      ['ARCHIVED','TERMINATED','DELETED','DEAD','DISCHARGED','INACTIVE'].includes(String(client.status).toUpperCase())) return null;
  if (row.purpose === 'care') {
    const recipient = await resolveRelayFamily(client, guardian.phone, links);
    if (Number(recipient?.guardianUserId) !== Number(row.guardian_user_id)) return null;
  }
  const portalUrl = client.guardian_portal_enabled == null || Number(client.guardian_portal_enabled) ? context.url('login') : null;
  const message = guardianFailureMessage({senderNumber:row.sender_number,reason:row.failure_reason,
    allowRestart:sender.registration.allowRestart === true && !validateSmsRegistration(sender.registration).length,
    portalUrl,locale:preference?.locale || client.portal_language});
  return {agencyId:row.agency_id,clientId:row.client_id,userId:row.guardian_user_id,to:email,
    templateType:'guardian_sms_failure_notice',guardianSmsFailureNoticeId:row.id,context,...message};
}

async function processNotice(row, db, lookup, send) {
  if (row.state === 'waiting') {
    const [events] = await db.execute(`SELECT provider_status FROM notifyre_delivery_events
      WHERE agency_id=? AND number_id=? AND provider_sid=? AND sender_number=? AND (recipient_hash IS NULL OR recipient_hash=?)`,
    [row.agency_id,row.number_id,row.provider_sid,row.sender_number,row.phone_hash]);
    const outcomes = events.map(event => notifyreDeliveryOutcome(event.provider_status)).filter(Boolean);
    let source = 'webhook', outcome = outcomes.find(value => value.reason) || outcomes[0];
    if (new Set(outcomes.map(value => value.status)).size > 1) outcome = {status:'review'};
    if (!outcome && row.age_seconds >= 120) {
      source = 'provider_lookup';
      try { outcome = await lookup(row); }
      catch (error) {
        if (row.age_seconds < 7 * 86400) throw error;
      }
      if (outcome && outcome.status !== 'review') {
        const native = await applyNotifyreLookup(row, outcome.status, db);
        const previous = notifyreDeliveryOutcome(native.previous);
        if (native.disposition === 'review' || (previous && previous.status !== outcome.status)) {
          outcome = {status:'review'};
        }
      }
    }
    if (!outcome && row.age_seconds >= 7 * 86400) outcome = {status:'review'};
    if (!outcome) return;
    const [settled] = await db.execute(`UPDATE guardian_sms_failure_notices SET state=?,sms_status=?,status_source=?,failure_reason=?
      WHERE id=? AND state='waiting'`,[outcome.status,outcome.status,source,outcome.reason || null,row.id]);
    if (!settled.affectedRows || outcome.status !== 'failed') return;
    row.failure_reason = outcome.reason;
  }
  const message = await prepareFailureNotice(row, db);
  if (!message) {
    await db.execute("UPDATE guardian_sms_failure_notices SET state='suppressed' WHERE id=? AND state='failed'", [row.id]);
    return;
  }
  // Commit the claim before contacting the email transport. A lost response
  // or process exit is for review, never grounds for a second external email.
  const [claim] = await db.execute("UPDATE guardian_sms_failure_notices SET state='sending' WHERE id=? AND state='failed'",[row.id]);
  if (!claim.affectedRows) return;
  let emailState = 'review', communicationId = null;
  try {
    const result = await send(message);
    communicationId = result?.communicationId || null;
    if (result?.skipped || result?.blocked) emailState = 'suppressed';
    else if (result?.id && !result.redirected && !result.queued) emailState = 'accepted';
  } catch {
    // The provider may have accepted the email before the connection failed.
  }
  await db.execute("UPDATE guardian_sms_failure_notices SET state=?,communication_id=? WHERE id=? AND state='sending'",
    [emailState, communicationId, row.id]);
}

export async function processGuardianSmsFailures({db=pool, lookup=lookupGuardianSmsOutcome, send=sendClientPortalEmail} = {}) {
  const [rows] = await db.execute(`SELECT *,TIMESTAMPDIFF(SECOND,created_at,UTC_TIMESTAMP(6)) age_seconds
    FROM guardian_sms_failure_notices WHERE state IN ('waiting','failed') AND next_check_at<=UTC_TIMESTAMP(6)
    ORDER BY next_check_at,id LIMIT 25`);
  for (const row of rows) {
    const [lease] = await db.execute(`UPDATE guardian_sms_failure_notices SET
      next_check_at=TIMESTAMPADD(SECOND,LEAST(3600,30*POW(2,LEAST(checks,7))),UTC_TIMESTAMP(6)),checks=checks+1
      WHERE id=? AND state=? AND next_check_at<=UTC_TIMESTAMP(6)`,[row.id,row.state]);
    if (lease.affectedRows) {
      try { await processNotice(row,db,lookup,send); }
      catch { console.warn('[guardian-sms] Delivery check will need another attempt.'); }
    }
  }
}
