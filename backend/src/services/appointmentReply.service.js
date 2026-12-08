import { FAMILY_APPOINTMENT_LOGIN } from './appointmentCancellationCopy.js';
import { appointmentFamilyRecipients } from './appointmentFamilyRecipients.service.js';
import PhoneNumber from '../models/PhoneNumber.model.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';
/**
 * Interactive appointment reminder replies: Y confirm / N cancel / R reschedule.
 * School notices accept cancellation only; other school replies go to the team.
 */

import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import { logCommunication } from './appointmentReminder.service.js';

export const REPLY_PROMPT =
  'Reply Y to confirm, N to cancel, R to request a reschedule.';

/**
 * @returns {'confirm'|'cancel'|'reschedule'|'unknown'}
 */
export function interpretAppointmentReply(rawBody = '') {
  const raw = String(rawBody || '').trim();
  if (!raw) return 'unknown';
  const t = raw.toLowerCase();

  // Exact single-token shortcuts (preferred for SMS)
  if (/^(y|yes|c|confirm|confirmed|1)$/i.test(raw)) return 'confirm';
  if (/^(n|no|x|cancel|cancelled|canceled|2)$/i.test(raw)) return 'cancel';
  if (/^(r|reschedule|resched|move|3)$/i.test(raw)) return 'reschedule';

  // Short phrases
  if (/^(confirm(ed)?|yes)\b/.test(t)) return 'confirm';
  if (/^(cancel(led|ed)?|no)\b/.test(t)) return 'cancel';
  if (/^(reschedule|re-?schedule|move|change)\b/.test(t)) return 'reschedule';

  return 'unknown';
}

export function buildReminderMessage({ title, when, askConfirmation = true } = {}) {
  const label = title || 'Appointment';
  let body = `Reminder: ${label} on ${when}.`;
  if (askConfirmation) {
    body += ` ${REPLY_PROMPT}`;
  }
  return body.slice(0, 480);
}

export function buildConfirmationMessage({ title, when } = {}) {
  const label = title || 'Appointment';
  return `Please confirm your appointment "${label}" on ${when}. ${REPLY_PROMPT}`.slice(0, 480);
}

/**
 * Find the best upcoming appointment for a client to attach an inbound reply.
 * Prefers appointments that recently sent a confirmation-style reminder.
 */
export async function resolveAppointmentForClientReply({ agencyId, clientId } = {}) {
  const aid = Number(agencyId || 0);
  const cid = Number(clientId || 0);
  if (!aid || !cid) return null;

  const [withReminder] = await pool.execute(
    `SELECT a.*
     FROM appointments a
     JOIN appointment_participants p
       ON p.appointment_id = a.id AND p.client_id = ?
     WHERE a.agency_id = ?
       AND a.start_at > NOW()
       AND a.status NOT LIKE 'canceled%'
       AND a.status NOT IN ('completed', 'no_show', 'late_canceled', 'rescheduled')
       AND EXISTS (
         SELECT 1 FROM appointment_reminders r
         WHERE r.appointment_id = a.id
           AND r.status = 'sent'
           AND (
             r.requires_confirmation = 1
             OR r.kind LIKE 'confirmation%'
             OR r.kind LIKE '%reminder%'
           )
           AND r.sent_at >= (NOW() - INTERVAL 14 DAY)
       )
     ORDER BY a.start_at ASC
     LIMIT 2`,
    [cid, aid]
  ).catch(() => [[]]);

  if (withReminder?.length > 1) return null; // A one-letter reply must not select an arbitrary visit.
  if (withReminder?.[0]) return Appointment.mapRow(withReminder[0]);

  const [rows] = await pool.execute(
    `SELECT a.*
     FROM appointments a
     JOIN appointment_participants p
       ON p.appointment_id = a.id AND p.client_id = ?
     WHERE a.agency_id = ?
       AND a.start_at > NOW()
       AND a.status NOT LIKE 'canceled%'
       AND a.status NOT IN ('completed', 'no_show', 'late_canceled', 'rescheduled')
     ORDER BY a.start_at ASC
     LIMIT 2`,
    [cid, aid]
  );
  return rows?.length === 1 ? Appointment.mapRow(rows[0]) : null;
}

async function notifyProviderInApp(appt, title, message) {
  if (!appt?.providerUserId) return false;
  try {
    const NotificationDispatcher = (await import('./notificationDispatcher.service.js')).default;
    const notice = await NotificationDispatcher.createNotificationAndDispatch({
      userId: appt.providerUserId,
      agencyId: appt.agencyId,
      type: 'client_appointment_reply',
      title,
      message,
      relatedEntityType: 'appointment',
      relatedEntityId: appt.id
    },{context:{appointmentReply:{intent:appt.staffReplyIntent,startAt:appt.startAt,timeZone:appt.sourceTimezone||'America/Denver',applied:title==='Client canceled appointment'}}});
    return Boolean(notice?.id);
  } catch {
    console.warn('[appointment reply] Provider notification unavailable', { appointmentId: appt.id, agencyId: appt.agencyId });
    return false;
  }
}

/**
 * Apply Y/N/R to the appointment and record review + timeline.
 */
export async function applyAppointmentReply({
  appointmentId,
  agencyId = null,
  channel = 'sms',
  rawBody,
  clientId = null,
  guardianUserId = null,
  autoApply = true,
  cancellationReason = null
} = {}) {
  const intent = interpretAppointmentReply(rawBody);
  const appt = await Appointment.findById(appointmentId);
  if (!appt) {
    throw Object.assign(new Error('Appointment not found'), { status: 404 });
  }
  if (appt.productOrigin === 'auricwell_ehr') throw Object.assign(new Error('Manage this appointment in the secure AuricWell practice workspace.'), { status: 409 });
  const aid = Number(agencyId || appt.agencyId);
  if (aid !== Number(appt.agencyId)) throw Object.assign(new Error('Appointment not found'), { status: 404 });
  if (guardianUserId) await (await import('./guardianAppointments.service.js')).requireGuardianCancellation({userId:guardianUserId,clientId,appointment:appt});
  if (!['scheduled','confirmed','client_confirmed','reschedule_requested'].includes(appt.status)) {
    return { appointmentId:appt.id,intent,status:'already_resolved',clientReply:null,
      ackMessage:`This appointment is no longer scheduled. ${FAMILY_APPOINTMENT_LOGIN}` };
  }
  const serviceSetting = await resolveAppointmentServiceSetting(appt);

  const [ins] = await pool.execute(
    `INSERT INTO appointment_reply_reviews
      (appointment_id, agency_id, channel, raw_body, interpreted_intent, status)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      appt.id,
      aid,
      channel,
      String(rawBody || '').slice(0, 4000),
      intent,
      intent === 'unknown' || !autoApply ? 'pending_review' : 'pending_review'
    ]
  );
  const reviewId = Number(ins.insertId);
  appt.staffReplyIntent=intent;

  await logCommunication({
    appointmentId: appt.id,
    agencyId: aid,
    direction: 'inbound',
    channel,
    kind: intent === 'cancel' ? 'cancel_reply' : (intent === 'confirm' ? 'confirm_reply' : (intent === 'reschedule' ? 'other' : 'other')),
    bodyPreview: String(rawBody || '').slice(0, 500),
    metadata: { intent, reviewId, guardianUserId, shortcut: 'Y/N/R' }
  });

  if (serviceSetting.isSchool && (intent !== 'cancel' || !autoApply)) {
    await notifyProviderInApp(appt, 'School visit reply needs review',
      `A family replied about school visit #${appt.id}. Review the message in the app; no appointment or fee was changed.`);
    return { reviewId, intent, status: 'pending_review', appointmentId: appt.id, clientReply: null,
      ackMessage: 'Thanks. Our team received your school visit message and will review it. No confirmation is needed, and this reply has not canceled the visit. Please report school absences to the school as usual.' };
  }

  if (!autoApply || intent === 'unknown') {
    await notifyProviderInApp(appt, 'Appointment reply needs review', 'A client replied about an appointment. Review the response in the app.');
    return {
      reviewId,
      intent,
      status: 'pending_review',
      appointmentId: appt.id,
      clientReply: null,
      ackMessage: `Thanks — we received your message. A staff member will follow up. ${REPLY_PROMPT}`
    };
  }

  let clientReply = null;
  let ackMessage = '';

  if (intent === 'confirm') {
    const [confirmed] = await pool.execute("UPDATE appointments SET status='client_confirmed',updated_by_user_id=? WHERE id=? AND status IN ('scheduled','confirmed','client_confirmed','reschedule_requested')",[guardianUserId,appt.id]);
    if (!confirmed.affectedRows) return {appointmentId:appt.id,intent,status:'already_resolved',ackMessage:`This appointment is no longer scheduled. ${FAMILY_APPOINTMENT_LOGIN}`};
    // Store confirmation stamp on recommendation-style JSON if columns exist
    try {
      await pool.execute(
        `UPDATE appointments
         SET cancellation_recommendation_json = JSON_SET(
               COALESCE(cancellation_recommendation_json, JSON_OBJECT()),
               '$.clientReply', 'confirm',
               '$.clientRepliedAt', DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'),
               '$.clientReplyChannel', ?
             )
         WHERE id = ?`,
        [channel, appt.id]
      );
    } catch {
      /* status already updated */
    }
    await pool.execute(
      `UPDATE appointment_reply_reviews SET status = 'applied', reviewed_at = NOW() WHERE id = ?`,
      [reviewId]
    );
    clientReply = 'confirm';
    ackMessage = 'Thanks! Your appointment is confirmed. If you need to make any changes, please send us a message. A team member will get back to you during our regular business hours.';
    await notifyProviderInApp(
      appt,
      'Client confirmed appointment',
      `Client confirmed appointment #${appt.id} (${appt.title || 'session'} on ${appt.startAt}).`
    );
  } else if (intent === 'cancel') {
    // A request is not a completed cancellation. Keep the scheduled visit and
    // its reminders consistent until the cancellation service commits it.
    try {
      const { evaluateCancel } = await import('./bookingCancellationPolicy.service.js');
      const evaluation = await evaluateCancel({ appointment: appt, actorRole: 'client', clientId });
      if (!evaluation.allowed) throw new Error(evaluation.blockReason || 'Cancellation needs staff review.');
      if (Number(evaluation.recommendedFeeCents) > 0) {
        if (serviceSetting.isSchool) throw new Error('The school cancellation needs staff review before a fee can be assessed.');
        const {clientFamilyPortalUrl}=await import('./clientPortalContext.service.js');
        const portal=await clientFamilyPortalUrl({agencyId:aid,clientId,path:`guardian?panel=appointments&clientId=${Number(clientId)||''}&appointmentId=${appt.id}`});
        const amount = (evaluation.recommendedFeeCents / 100).toFixed(2);
        await notifyProviderInApp(appt, 'Cancellation awaiting fee acknowledgment',
          `The family requested cancellation of appointment #${appt.id}. They must acknowledge the $${amount} fee before it is canceled.`);
        return { reviewId, intent, status: 'pending_review', appointmentId: appt.id, clientReply: 'fee_ack_required',
          ackMessage: `Canceling now has a $${amount} fee. Your appointment is still scheduled. Review and confirm the fee in your secure account: ${portal}` };
      }
      const { cancelAppointment } = await import('./appointment.service.js');
      await cancelAppointment(appt.id, {
        status: guardianUserId ? 'canceled_by_guardian' : 'canceled_by_client',
        expectedFeeCents: 0,
        actorRole: guardianUserId ? 'guardian' : 'client',
        actorUserId: guardianUserId,
        clientId: clientId || null,
        reason: cancellationReason || `Client replied ${String(rawBody || '').trim().slice(0, 40)} via ${channel}`,
        notes: `Canceled via appointment reminder reply (${channel})`
      });
      await pool.execute(`UPDATE appointments SET cancellation_recommendation_json=JSON_SET(
        COALESCE(cancellation_recommendation_json,JSON_OBJECT()),'$.clientReply','declined',
        '$.clientReplyChannel',?,'$.clientRepliedAt',DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-%dT%H:%i:%sZ')) WHERE id=?`,[channel,appt.id]);
      await pool.execute("UPDATE appointment_reminders SET status='canceled',skip_reason='appointment_canceled' WHERE appointment_id=? AND status='pending'",[appt.id]);
      await pool.execute(
        `UPDATE appointment_reply_reviews SET status = 'applied', reviewed_at = NOW() WHERE id = ?`,
        [reviewId]
      );
      clientReply = 'cancel';
      ackMessage = serviceSetting.isSchool
        ? 'Your dependent’s school session has been canceled. Please also report school absences directly to the school.'
        : `Your appointment has been canceled. ${FAMILY_APPOINTMENT_LOGIN}`;
      await notifyProviderInApp(
        appt,
        'Client canceled appointment',
        `Client canceled appointment #${appt.id} (${appt.title || 'session'} on ${appt.startAt}) via ${channel}.`
      );
    } catch (e) {
      // A downstream calendar/notice failure may follow a committed cancellation.
      // Do not tell a family that this visit remains scheduled in that case.
      const saved=await Appointment.findById(appt.id).catch(()=>null);
      if(['canceled_by_client','canceled_by_guardian','late_canceled'].includes(saved?.status)) {
        await pool.execute("UPDATE appointment_reply_reviews SET status='applied',reviewed_at=NOW() WHERE id=?",[reviewId]);
        return {reviewId,intent,status:'applied',appointmentId:appt.id,clientReply:'cancel',needsReview:true,
          ackMessage:'The session has been canceled. The care team will review the remaining notification or calendar updates.'};
      }
      await pool.execute(
        `UPDATE appointment_reply_reviews SET status = 'pending_review' WHERE id = ?`,
        [reviewId]
      );
      clientReply = 'cancel_blocked';
      await notifyProviderInApp(appt, 'Cancellation reply needs review', 'A client requested a cancellation that could not be applied automatically. Review the appointment in the app.');
      ackMessage = serviceSetting.isSchool
        ? 'Your cancellation request was sent to the care team for review. This school session is still scheduled until the team responds. Please also report school absences directly to the school.'
        : e?.message
        ? `We could not cancel automatically (${e.message}). Staff will follow up.`
        : 'We could not cancel automatically. Staff will follow up.';
    }
  } else if (intent === 'reschedule') {
    const [changed] = await pool.execute("UPDATE appointments SET status='reschedule_requested',updated_by_user_id=? WHERE id=? AND status IN ('scheduled','confirmed','client_confirmed','reschedule_requested')",[guardianUserId,appt.id]);
    if (!changed.affectedRows) return {appointmentId:appt.id,intent,status:'already_resolved',ackMessage:`This appointment is no longer scheduled. ${FAMILY_APPOINTMENT_LOGIN}`};
    try {
      await pool.execute(
        `UPDATE appointments
         SET cancellation_recommendation_json = JSON_SET(
               COALESCE(cancellation_recommendation_json, JSON_OBJECT()),
               '$.clientReply', 'reschedule',
               '$.clientRepliedAt', DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'),
               '$.clientReplyChannel', ?
             )
         WHERE id = ?`,
        [channel, appt.id]
      );
    } catch { /* ignore */ }
    clientReply = 'reschedule';
    ackMessage = 'We received your reschedule request. Your current appointment stays scheduled until a new time is confirmed.';
    const notified = await notifyProviderInApp(
      appt,
      'Client requested reschedule',
      `Client requested to reschedule appointment #${appt.id} (${appt.title || 'session'} on ${appt.startAt}).`
    );
    // The inbound review was saved as pending. Keep it actionable if the provider inbox write failed.
    if (!notified) return { reviewId, intent, status: 'pending_review', appointmentId: appt.id, clientReply, ackMessage };
    await pool.execute(
      `UPDATE appointment_reply_reviews SET status = 'applied', reviewed_at = NOW() WHERE id = ?`,
      [reviewId]
    );
  }

  return {
    reviewId,
    intent,
    status: clientReply && clientReply !== 'cancel_blocked' ? 'applied' : 'pending_review',
    appointmentId: appt.id,
    clientReply,
    ackMessage
  };
}

/**
 * Client sent free-text (not Y/N/R) while they have an upcoming appointment /
 * recent reminder — queue for support engagement via the texting platform.
 */
export async function escalateUnknownAppointmentReply({
  appointmentId,
  agencyId,
  clientId = null,
  channel = 'sms',
  rawBody
} = {}) {
  const appt = await Appointment.findById(appointmentId);
  if (!appt) return null;

  const [ins] = await pool.execute(
    `INSERT INTO appointment_reply_reviews
      (appointment_id, agency_id, channel, raw_body, interpreted_intent, status)
     VALUES (?, ?, ?, ?, 'unknown', 'pending_review')`,
    [
      appt.id,
      Number(agencyId || appt.agencyId),
      channel,
      String(rawBody || '').slice(0, 4000)
    ]
  );
  const reviewId = Number(ins.insertId);
  appt.staffReplyIntent='unknown';

  await logCommunication({
    appointmentId: appt.id,
    agencyId: Number(agencyId || appt.agencyId),
    direction: 'inbound',
    channel,
    kind: 'other',
    bodyPreview: String(rawBody || '').slice(0, 500),
    metadata: {
      intent: 'unknown',
      reviewId,
      needsSupport: true,
      reason: 'non_ynr_reply'
    }
  });

  try {
    await pool.execute(
      `UPDATE appointments
       SET cancellation_recommendation_json = JSON_SET(
         COALESCE(cancellation_recommendation_json, JSON_OBJECT()),
         '$.clientReply', 'unknown',
         '$.clientRepliedAt', DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'),
         '$.clientReplyChannel', ?,
         '$.needsSupport', true,
         '$.supportReviewId', ?
       )
       WHERE id = ?`,
      [channel, reviewId, appt.id]
    );
  } catch { /* optional */ }

  await notifyProviderInApp(
    appt,
    'Client text needs support (appointment)',
    `Client sent a message that is not Y/N/R about appointment #${appt.id} (${appt.title || 'session'} on ${appt.startAt}). Open the texting inbox to reply.`
  );

  return {
    reviewId,
    intent: 'unknown',
    status: 'pending_review',
    appointmentId: appt.id,
    clientId: clientId || null,
    needsSupport: true,
    fallThroughToInbox: true,
    // Soft ACK — conversation continues in the texting platform
    ackMessage:
      'Thanks — we got your message. A team member will text you back shortly. '
      + `For quick replies you can still send Y (confirm), N (cancel), or R (reschedule).`
  };
}

/**
 * Vonage / SMS entry:
 * - Y/N/R → apply to booking and ACK (caller should return)
 * - unknown but appointment context → escalate to support + fall through to inbox
 * - no appointment context → null (normal SMS routing)
 */
export async function handleInboundSmsAppointmentReply({
  agencyId,
  clientId,
  rawBody,
  fromNumber = null,
  channel = 'sms'
} = {}) {
  const intent = interpretAppointmentReply(rawBody);
  const {resolveProfilePhoneMatch} = await import('./smsProfileAudit.service.js');
  const profile = await resolveProfilePhoneMatch(fromNumber,{agencyId});
  if (profile.ambiguous || profile.clients?.length > 1) return {status:'pending_review',needsSupport:true,fallThroughToInbox:true,
    ackMessage:`This phone is linked to more than one account. Please sign in to choose the appointment. ${FAMILY_APPOINTMENT_LOGIN}`};
  const appt = await resolveAppointmentForClientReply({ agencyId, clientId });
  if (!appt) return null;
  const family = await appointmentFamilyRecipients(clientId, agencyId);
  const {loadClientConsent} = await import('./sessionNotification.service.js');
  const from = PhoneNumber.normalizePhone(fromNumber);
  const matches = [];
  for (const recipient of family.recipients) {
    const contact = await loadClientConsent(clientId,agencyId,recipient.userId);
    if (from && from === PhoneNumber.normalizePhone(contact.phoneNumber)) matches.push(recipient);
  }
  let guardianUserId = null;
  if (family.hasRelationships) {
    if (matches.length !== 1) return {appointmentId:appt.id,status:'pending_review',needsSupport:true,fallThroughToInbox:true,
      ackMessage:`Please sign in to respond to this appointment so we can identify the correct account. ${FAMILY_APPOINTMENT_LOGIN}`};
    guardianUserId = matches[0].userId;
  } else {
    const contact = await loadClientConsent(clientId,agencyId);
    if (!from || from !== PhoneNumber.normalizePhone(contact.phoneNumber)) return null;
  }

  if (intent === 'unknown') {
    const escalated = await escalateUnknownAppointmentReply({
      appointmentId: appt.id,
      agencyId: appt.agencyId,
      clientId,
      channel,
      rawBody
    });
    return {
      ...escalated,
      appointment: { id: appt.id, startAt: appt.startAt, title: appt.title }
    };
  }

  const result = await applyAppointmentReply({
    appointmentId: appt.id,
    agencyId: appt.agencyId,
    channel,
    rawBody,
    clientId,
    guardianUserId,
    autoApply: true
  });

  return {
    ...result,
    needsSupport: result.status === 'pending_review',
    fallThroughToInbox: result.status === 'pending_review',
    appointment: { id: appt.id, startAt: appt.startAt, title: appt.title }
  };
}
