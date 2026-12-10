import {buildTutoringMissedNotice, providerTutoringOutcomeUrl} from './tutoringMissedNotice.js';
import { appointmentNoticeKind, batchAppointmentNoticeKind } from '../utils/appointmentNoticeKind.js';
import { isLaterRecurringBooking } from '../utils/recurringBookingNotice.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';
import pool from '../config/database.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { futureAppointment, scheduleNoticeDeadline, buildScheduleNoticeMessage } from './scheduleNoticeMessage.service.js';
import { cancellationEmailReceipts, needsCancellationReceipt, appendCancellationReceipt } from './cancellationEmailReceipt.service.js';
import { serviceNotificationBlocked } from './clientServiceNotificationPolicy.service.js';
import {appointmentEmailLinks,appointmentActionsHtml,appointmentPortalActionHtml} from '../utils/appointmentEmailContent.js';

const sqlDate = d => d.toISOString().slice(0, 19).replace('T', ' ');
function reviewedLetterMessage(message, letter, link) {
  const text=String(letter.text);
  const html=`<p>${text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])).replaceAll('\n','<br>')}</p>`;
  return {...message,subject:letter.subject||message.subject,
    text:link?.url?`${text}\n\n${link.label}: ${link.url}`:text,
    html:html+appointmentPortalActionHtml(link||{})};
}

async function textOptedInParent(d, { agencyId, clientId, target, facts, portalUrl, actorUserId }) {
  const allowed = await d.reviewedRecipientAllowed(clientId, agencyId, target, 'sms', {
    reviewedCancellationToken: facts.reviewedCancellationToken, reviewedCancellationItemKey: facts.reviewedCancellationItemKey, actorUserId });
  if (!allowed || !target.phone) return;
  const to = await d.normalizePhone(target.phone);
  const from = await d.smsSender({ agencyId, purpose: 'reminders' });
  if (!to || !from) return;
  const { parentCancellationSms } = await import('./dayAbsenceNarrative.service.js');
  await d.sendSms({ agencyId, clientId, notificationCategory: 'schedule_changes', purpose: 'reminders', appointmentReplyIntent: 'cancel', from, to, body: parentCancellationSms(portalUrl) });
}
const active = a => ['scheduled', 'confirmed', 'client_confirmed'].includes(a?.status);
const canceled = a => ['canceled','cancelled','canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','canceled_by_agency','late_canceled','rescheduled','no_show'].includes(a?.status);
const defaults = {
  portalNotify:async input=>(await import('./appointmentPortalNotice.service.js')).publishAppointmentPortalNotice(input),
  database: pool, now: () => new Date(), encrypt: maybeEncryptNotePayload, decrypt: maybeDecryptNotePayload,
  receipts:cancellationEmailReceipts,
  appointment: async id => (await import('../models/Appointment.model.js')).default.findById(id),
  attendance: async a => (await import('./replacementBookingConfirmation.service.js')).replacementAttendanceDetails(a),
  participants: async id => (await import('../models/Appointment.model.js')).default.listParticipants(id),
  tenant: async id => (await import('./sessionNotification.service.js')).getTenantSettings(id),
  joinEmail: async input => (await import('./appointmentJoinEmail.service.js')).appointmentJoinEmail(input),
  portalAccess: async ({appointment, clientId, to}) => {
    const { clientEmailContext } = await import('./clientPortalEmail.service.js');
    const { clinicalEmailPortalLink } = await import('./clinicalPortalSetupEmail.service.js');
    return clinicalEmailPortalLink({ context: await clientEmailContext({ agencyId: appointment.agencyId, clientId }), to });
  },
  officeResponse: async input => (await import('./appointmentEmailActions.service.js')).scheduledOfficeAppointmentLinks(input),
  tutoringResponse: async input => (await import('./tutoringBookingResponse.service.js')).tutoringBookingResponseEmail(input),
  reviewedRecipientAllowed: async (...args) => (await import('./cancellationRecipients.service.js')).cancellationRecipients.permitted(...args),
  operational: async (...args) => (await import('./dayCancellationEmail.service.js')).reviewedDayCancellationContext(...args),
  individualReview: async (...args) => (await import('./appointmentCancellationEmail.service.js')).prepareIndividualCancellationReview(...args),
  individualRecipientAllowed: async (...args) => (await import('./cancellationRecipients.service.js')).cancellationRecipients.operationalEmailPermitted(...args),
  familyRecipients: async (...args) => (await import('./appointmentFamilyRecipients.service.js')).appointmentFamilyRecipients(...args),
  missedNoticeNames:async({clientId,providerId,recipientId})=>{const [[names]]=await pool.execute("SELECT SUBSTRING_INDEX(TRIM(c.full_name), ' ', 1) AS studentFirstName,p.first_name AS tutorFirstName,g.first_name AS parentFirstName FROM clients c JOIN users p ON p.id=? LEFT JOIN users g ON g.id=? WHERE c.id=?",[providerId,recipientId||null,clientId]);return names||{};},
  providerRecipient:async args=>(await import('./appointmentProviderNoticeRecipient.service.js')).appointmentProviderNoticeRecipient(args),
  medicaidAttendanceNotice: async args => (await import('./medicaidAttendance.service.js')).medicaidAttendanceNotice(args),
  textReminderSetup: async ({agencyId, clientId, userId}) => {
    const { guardianNotificationSetup } = await import('./guardianNotificationSetup.service.js');
    const { smsStatus } = await guardianNotificationSetup({userId, clientId, agencyId});
    if (smsStatus !== 'needs_consent') return null;
    const url = new URL('/guardian','https://auricwell.com');
    url.search = new URLSearchParams({ panel:'notifications', clientId:String(clientId), agencyId:String(agencyId) });
    return url.href;
  },
  consent: async (...args) => (await import('./sessionNotification.service.js')).loadClientConsent(...args),
  preferences: async (...args) => (await import('./sessionNotification.service.js')).getClientPreferences(...args),
  log: async args => (await import('./appointmentReminder.service.js')).logCommunication(args),
  communication: async args => (await import('../models/UserCommunication.model.js')).default.create(args),
  updateCommunication: async (...args) => (await import('../models/UserCommunication.model.js')).default.updateDeliveryStatus(...args),
  sendEmail: async args => (await import('./scheduleNotificationEmail.service.js')).sendScheduleNotificationEmail(args),
  sendSms: async args => (await import('./vonage.service.js')).default.sendSms(args),
  smsSender: async args => (await import('./smsCompliance.service.js')).resolveRegisteredSmsSender(args),
  normalizePhone: async v => (await import('../models/PhoneNumber.model.js')).default.normalizePhone(v),
  followUp: async () => (await import('./cancellationFollowUp.service.js')).cancellationFollowUp,
  offers: async () => (await import('./appointmentReplacementOffer.service.js')).replacementOffers,
  cancellationMessage: async (...args) => (await import('./appointmentCancellationNotification.service.js')).buildCancellationNotification(...args),
  portal: async (agencyId, clientId, appointmentId, appointment) => {
    const { listClientServices, serviceMatchesAppointment } = await import('./clientServiceEnrollment.service.js');
    const matches = appointment ? (await listClientServices(clientId, agencyId)).filter(service => serviceMatchesAppointment(service, appointment)) : [];
    // An ambiguous service must be selected in the authenticated portal. Do not
    // silently open the first (possibly clinical) service for a tutoring visit.
    const serviceQuery = matches.length === 1 ? `&serviceId=${matches[0].id}` : '';
    return (await import('./clientPortalContext.service.js')).clientFamilyPortalUrl({agencyId,clientId,
      path:`guardian?panel=appointments&clientId=${clientId}&appointmentId=${appointmentId}${serviceQuery}`});
  }
};

/** One final update per client/provider after a quiet editing window. Every edit
 * and every transport result remains attached to all affected appointment records. */
export function createAppointmentScheduleNoticeService(overrides = {}) {
  const d = { ...defaults, ...overrides }, db = d.database;
  d.serviceBlocked ||= input => serviceNotificationBlocked(input,db);
  const decode = value => JSON.parse(d.decrypt(typeof value === 'string' ? value : JSON.stringify(value)));
  async function lock(key, fn) {
    if (d.lock) return d.lock(key, fn);
    const conn = await db.getConnection(); let acquired = false;
    try {
      const [[result]] = await conn.execute('SELECT GET_LOCK(?, 15) AS acquired', [`schedule_notice:${key}`]);
      acquired = Number(result?.acquired) === 1;
      if (!acquired) throw new Error('Schedule notification queue is busy; retry shortly.');
      return await fn();
    } finally { try { if (acquired) await conn.execute('SELECT RELEASE_LOCK(?)', [`schedule_notice:${key}`]); } finally { conn.release(); } }
  }
  const isolatedNotice = payload => Boolean(payload.facts?.separateMoveNotice || payload.facts?.reviewedCancellation || payload.facts?.guardianCancellationOperationId
    || payload.individualCancellationReview || payload.facts?.noShowReviewFinalized || payload.immediateTutoringBooking || payload.eventType === 'rescheduled');
  const key = row => `${row.agency_id}:${row.provider_id}:${row.client_id}`;
  async function audit(row, status, message, extra = {}) {
    await d.log({ appointmentId: row.appointment_id, agencyId: row.agency_id, channel: extra.channel || 'in_app', kind: 'other',
      bodyPreview: message, createdByUserId: row.created_by_user_id,
      metadata: { scheduleNotice: true, operationId:row.operation_id || null,actorUserId:row.created_by_user_id || null,eventType: row.event_type || null, scheduleNoticeType: appointmentNoticeKind(row.event_type), scheduleNoticeId: row.id, clientId: row.client_id, deliveryStatus: status, body: message, ...extra } });
  }
  async function summary(appointmentId, {notificationMode=null}={}) {
    const [rows] = await db.execute('SELECT id,status,fire_at,payload_json FROM appointment_schedule_notices WHERE appointment_id=? ORDER BY id', [appointmentId]);
    const [history] = await db.execute(`SELECT DISTINCT d.id,d.channel,d.status,d.error_message,d.sent_at,d.recipient_address,uc.opened_at,uc.delivered_at,n.client_id,r.id AS receipt_id,r.confirmed_at FROM appointment_schedule_notice_deliveries d JOIN appointment_schedule_notices n ON n.batch_id=d.batch_id LEFT JOIN user_communications uc ON uc.id=d.communication_id LEFT JOIN cancellation_email_receipts r ON r.agency_id=n.agency_id AND r.delivery_type='appointment' AND r.delivery_key=CAST(d.id AS CHAR) WHERE n.appointment_id=?`, [appointmentId]);
    // A user's explicit no-send choice must never report a prior booking email
    // as sent by this action. The complete delivery history remains unchanged.
    const deliveryRows=notificationMode==='none'?[]:history;
    return { pending: rows.filter(r => r.status === 'pending').length, suppressed: rows.filter(r => r.status === 'suppressed').length,
      warnings: rows.map(r=>r.payload_json && decode(r.payload_json).offerUnavailableReason).filter(Boolean),
      queuedUntil: rows.filter(r => r.status === 'pending').map(r => r.fire_at).at(-1) || null, deliveries: deliveryRows.map(r=>({id:r.id,source:'schedule_notice',channel:r.channel,status:r.status,reason:r.error_message,sentAt:r.sent_at,recipient:r.recipient_address,openedAt:r.opened_at,deliveredAt:r.delivered_at,clientId:r.client_id,receiptRequired:!!r.receipt_id,receiptConfirmedAt:r.confirmed_at || null})),
      sent: deliveryRows.filter(r=>r.status==='sent').length, failed: deliveryRows.filter(r=>r.status==='failed').length, held: deliveryRows.filter(r=>['held','review','sending'].includes(r.status)).length, skipped: deliveryRows.filter(r=>r.status==='skipped').length };
  }
  async function queue(appointmentId, { eventType, before = null, facts = {}, actorUserId = null, channels = null, sendImmediately = false } = {}) {
    const a = await d.appointment(appointmentId);
    if (!a) return null;
    const providerId = Number(a.providerUserId) || 0;
    const retrospect = !futureAppointment(before || a, d.now()) || eventType === 'moved' && !futureAppointment(a, d.now());
    const attendanceOutcome = eventType === 'no_show' && facts.reviewedAttendanceOutcome === true
      && a.status === 'no_show' && parseUtcDate(a.endAt) && +parseUtcDate(a.endAt) <= +d.now();
    const serviceEnding=!!facts.guardianCancellationOperationId&&facts.guardianSummary?.endsService===true;
    const suppressed = (retrospect && !serviceEnding && facts.reviewedDeferredCancellation !== true && !attendanceOutcome)
      || (eventType === 'no_show' && !attendanceOutcome) || facts.notificationMode === 'none';
    const clientIds = [...new Set((await d.participants(a.id)).map(p => Number(p.clientId)).filter(Boolean))];
    const tenant = suppressed ? null : await d.tenant(a.agencyId);
    const allowedChannels = ['email', ...(tenant?.channelsEnabled?.sms === true && (channels?.includes('sms') || tenant?.changeNotify?.channels?.includes('sms')) ? ['sms'] : [])]
      .filter(ch => (!channels || channels.includes(ch)) && ((!facts.emailOnly&&!serviceEnding) || ch === 'email'));
    for (const clientId of clientIds) {
      const individualCancellationReview=!suppressed && eventType==='canceled' && actorUserId && !facts.guardianCancellationOperationId && !facts.reviewedCancellation && !facts.notificationRecipients
        ? await d.individualReview({appointment:a,clientId,actorUserId},{database:db}) : null;
      const selectedContacts = facts.notificationRecipients?.find(c => Number(c.clientId) === clientId);
      if (facts.reviewedCancellation && !selectedContacts) throw Object.assign(new Error('Appointment recipients changed. Review the cancellation emails again.'), { status: 409 });
      const serviceStopped=await d.serviceBlocked({appointment:a,clientId,facts});
      const clientSuppressed = suppressed || !allowedChannels.length || selectedContacts?.mode === 'none' || serviceStopped;
      const group = { agency_id: a.agencyId, provider_id: providerId, client_id: clientId };
      await lock(key(group), async () => {
        if (eventType === 'created') {
          const [existing] = await db.execute("SELECT id FROM appointment_schedule_notices WHERE appointment_id=? AND client_id=? AND event_type='created' LIMIT 1", [a.id, clientId]);
          if (existing.length) return;
        }
        if (eventType === 'reinstated' && facts.reinstatementOperationKey) {
          const [existing] = await db.execute("SELECT payload_json FROM appointment_schedule_notices WHERE appointment_id=? AND client_id=? AND event_type='reinstated'", [a.id, clientId]);
          if (existing.some(row => decode(row.payload_json).facts?.reinstatementOperationKey === facts.reinstatementOperationKey)) return;
        }
        // Signed cancellation retries cannot create another invitation or notice.
        if (['canceled','rescheduled','no_show'].includes(eventType)) {
          const [existing] = await db.execute("SELECT id,status,payload_json FROM appointment_schedule_notices WHERE appointment_id=? AND client_id=? AND event_type IN ('canceled','rescheduled','no_show')", [a.id, clientId]);
          const revision=eventType==='rescheduled'&&before?.startAt?JSON.stringify([before.startAt,before.endAt,a.startAt,a.endAt]):null;
          const same= facts.guardianCancellationOperationId ? existing.find(row=>decode(row.payload_json).facts?.guardianCancellationOperationId===facts.guardianCancellationOperationId) : facts.cancellationRevision ? existing.find(row=>decode(row.payload_json).facts?.cancellationRevision===facts.cancellationRevision) : revision ? existing.find(row=>decode(row.payload_json).changeRevision===revision) : existing[0];
          if (same) {
            const row = same;
            // Only the signed deferred-email review can release an explicitly held notice.
            if (facts.reviewedDeferredCancellation === true && facts.reviewedCancellation === true
                && facts.notificationMode === 'send' && row.status === 'suppressed'
                && decode(row.payload_json).facts?.notificationMode === 'none') {
              const payload = { eventType, facts, originalStartAt: a.startAt, initialBooking: false };
              await db.execute("UPDATE appointment_schedule_notices SET status='pending',payload_json=?,channels_json=?,fire_at=?,created_by_user_id=? WHERE id=? AND status='suppressed'",
                [d.encrypt(JSON.stringify(payload)), JSON.stringify(allowedChannels.filter(ch => !selectedContacts || selectedContacts.channels.includes(ch))), sqlDate(d.now()), actorUserId, row.id]);
              await audit({ ...group, id: row.id, appointment_id: a.id, created_by_user_id: actorUserId }, 'pending', 'Deferred cancellation email reviewed and approved for sending.');
            }
            return;
          }
        }
        const [previous] = await db.execute("SELECT * FROM appointment_schedule_notices WHERE agency_id=? AND provider_id=? AND client_id=? AND status='pending' ORDER BY id", [a.agencyId, providerId, clientId]);
        const prior = previous.filter(r => Number(r.appointment_id) === Number(a.id)).at(-1);
        const priorPayload = prior ? decode(prior.payload_json) : null;
        const immediateTutoringBooking = eventType==='created' && !facts.recurringBooking && ['tutoring','learning'].includes(a.businessType);
        const payload = { eventType, immediateTutoringBooking, ...(eventType==='rescheduled'&&before?.startAt?{changeRevision:JSON.stringify([before.startAt,before.endAt,a.startAt,a.endAt])}:{}), facts: { ...(priorPayload?.initialBooking && priorPayload.facts?.recurringBooking ? { recurringBooking: priorPayload.facts.recurringBooking } : {}), ...facts }, originalStartAt: priorPayload?.originalStartAt || before?.startAt || a.startAt,
          initialBooking: eventType === 'created' || priorPayload?.initialBooking === true,
          ...(individualCancellationReview?{individualCancellationReview}:{}) };
        if (!clientSuppressed && ['private_slots','portal_booking'].includes(facts.followUpAction)) {
          // Reserve private openings immediately, before their invitation is sent.
          try { await (await d.offers()).ensure(a, clientId, facts, actorUserId); }
          catch (e) {
            if (![400,409].includes(e.status)) throw e;
            payload.facts = { ...facts, followUpAction: 'keep_next_or_support' };
            payload.offerUnavailableReason = `Replacement times could not be secured: ${e.message}. The notice will keep the next appointment or direct the client to support.`;
          }
        }
        for (const row of previous.filter(r => Number(r.appointment_id) === Number(a.id))) {
          await db.execute("UPDATE appointment_schedule_notices SET status='superseded' WHERE id=? AND status='pending'", [row.id]);
          await audit(row, 'superseded', 'A later schedule edit replaced this queued notification.');
        }
        const peers = previous.filter(row => !isolatedNotice(decode(row.payload_json)));
        const isolated = isolatedNotice(payload);
        const firstQueuedAt = !isolated && peers.length ? parseUtcDate(peers[0].created_at) : d.now();
        const familyCancellation = eventType === 'canceled' && ['guardian','client_guardian','client'].includes(facts.cancellationActorRole);
        let due = (sendImmediately || familyCancellation || immediateTutoringBooking) ? d.now() : scheduleNoticeDeadline({ now: d.now(), firstQueuedAt,
          startAt: before?.startAt || a.startAt, bufferMinutes: tenant?.changeNotify?.bufferMinutes });
        // An imminent cancellation already queued for this client must not be delayed by a later booking.
        for (const row of isolated ? [] : peers) {
          const p = decode(row.payload_json);
          due = new Date(Math.min(+due, +scheduleNoticeDeadline({ now: d.now(), firstQueuedAt, startAt: p.originalStartAt })));
        }
        const laterOccurrence = eventType === 'created' && isLaterRecurringBooking(a.id, facts);
        const state = clientSuppressed ? 'suppressed' : laterOccurrence ? 'superseded' : 'pending';
        const [insert] = await db.execute(`INSERT INTO appointment_schedule_notices
          (appointment_id,agency_id,provider_id,client_id,event_type,status,payload_json,channels_json,fire_at,created_by_user_id)
          VALUES (?,?,?,?,?,?,?,?,?,?)`, [a.id,a.agencyId,providerId,clientId,eventType,state,d.encrypt(JSON.stringify(payload)),JSON.stringify(allowedChannels.filter(ch => !selectedContacts || selectedContacts.channels.includes(ch))),sqlDate(due),actorUserId]);
        if (state === 'pending' && !isolated) {
          for (const peer of peers.filter(row => Number(row.appointment_id) !== Number(a.id))) {
            await db.execute("UPDATE appointment_schedule_notices SET fire_at=? WHERE id=? AND status='pending'", [sqlDate(due),peer.id]);
          }
        }
        const row = { ...group, id: insert.insertId, appointment_id: a.id, event_type: eventType, created_by_user_id: actorUserId,
          operation_id:facts.notificationOperationId || facts.guardianCancellationOperationId || null };
        const explanation = laterOccurrence && !clientSuppressed ? 'Recurring appointment saved. Its booking confirmation is included with the next upcoming session; no separate message was queued for this future occurrence.'
          : serviceStopped ? 'This service has ended. Email and text notifications are disabled.'
          : serviceEnding ? 'One service-ending summary queued, including the complete future cancellation selection.'
          : retrospect && !attendanceOutcome ? 'Past appointment: record updated only. No cancellation notice, replacement offer, or rescheduling follow-up was sent.'
          : !allowedChannels.length ? 'The selected notification channel is disabled for this practice.'
          : facts.notificationMode === 'none' && eventType !== 'canceled' ? 'The provider turned off this move notice.'
          : clientSuppressed ? 'Provider chose no email or text. See the signed cancellation record.'
            : eventType === 'created' ? 'Booking confirmation queued for the next upcoming appointment. Current appointment details are checked before sending.'
            : 'Schedule update queued. Related edits for this client and provider will be combined; the final appointment details are checked before sending.';
        await audit(row, state, explanation, { scheduledFor: state === 'pending' ? due.toISOString() : null });
        if (state === 'pending' && channels?.includes('sms') && allowedChannels.includes('sms')
            && (!selectedContacts || selectedContacts.channels.includes('sms'))) {
          await audit(row, 'pending', 'Text update queued. The recipient’s current text enrollment is checked before sending.',
            { channel:'sms', scheduledFor:due.toISOString() });
        }
        if (payload.offerUnavailableReason) await audit(row, 'review', payload.offerUnavailableReason);
        // A skipped delivery is an audit event, not an email or family message.
        // The signed cancellation and notice journal retain actor, reason and affected visits.
      });
    }
    // Old confirmation and provider-push queues must not race this single schedule update.
    await db.execute("UPDATE appointment_reminders SET status='canceled' WHERE appointment_id=? AND status='pending' AND kind='confirmation'", [a.id]);
    await db.execute("UPDATE appointment_change_notification_queue SET status='canceled',canceled_at=NOW() WHERE appointment_id=? AND status='pending'", [a.id]);
    return summary(a.id,{notificationMode:facts.notificationMode});
  }
  async function process(id) {
    const [[seed]] = await db.execute('SELECT * FROM appointment_schedule_notices WHERE id=?', [id]);
    if (!seed || seed.status !== 'pending') return;
    return lock(key(seed), async () => {
      const [allPending] = await db.execute("SELECT * FROM appointment_schedule_notices WHERE agency_id=? AND provider_id=? AND client_id=? AND status='pending' ORDER BY id", [seed.agency_id,seed.provider_id,seed.client_id]);
      // Reviewed correspondence stays scoped to its exact session and recipients.
      const reviewed = isolatedNotice(decode(seed.payload_json));
      const pending = allPending.filter(r => reviewed ? Number(r.id) === Number(seed.id) : !isolatedNotice(decode(r.payload_json)));
      if (!pending.length || pending.some(r => +parseUtcDate(r.fire_at) > +d.now())) return;
      const entries = [];
      for (const row of pending) {
        const a = await d.appointment(row.appointment_id), payload = decode(row.payload_json);
        const linked = a && Number(a.agencyId) === Number(row.agency_id) && (await d.participants(a.id)).some(p => Number(p.clientId) === Number(row.client_id));
        if (!linked || (!active(a) && !canceled(a))) {
          await db.execute("UPDATE appointment_schedule_notices SET status='skipped' WHERE id=?", [row.id]);
          await audit(row,'skipped','Appointment or recipient is no longer eligible for this update.'); continue;
        }
        if ((payload.eventType === 'created' || payload.initialBooking) && active(a) && !futureAppointment(a,d.now())) {
          await db.execute("UPDATE appointment_schedule_notices SET status='skipped' WHERE id=?",[row.id]);
          await audit(row,'skipped','This booking is no longer upcoming. No booking confirmation was sent.');continue;
        }
        if(await d.serviceBlocked({appointment:a,clientId:row.client_id,facts:payload.facts})){
          await db.execute("UPDATE appointment_schedule_notices SET status='suppressed' WHERE id=?",[row.id]);
          await audit(row,'suppressed','This service has ended. Email and text notifications are disabled.');continue;
        }
        const portalUrl = await d.portal(a.agencyId,row.client_id,a.id,a);
        let cancellation;
        if (active(a) && payload.eventType === 'canceled') {
          await db.execute("UPDATE appointment_schedule_notices SET status='superseded' WHERE id=? AND status='pending'", [row.id]);
          await audit(row,'superseded','The appointment is active again. The cancellation notice was not sent.');
          continue;
        }
        if (canceled(a)) {
          if (!['canceled','rescheduled','no_show'].includes(payload.eventType)
              || (a.status === 'no_show' && (payload.eventType !== 'no_show' || payload.facts.reviewedAttendanceOutcome !== true))) {
            await db.execute("UPDATE appointment_schedule_notices SET status='superseded' WHERE id=?", [row.id]);
            await audit(row,'superseded','Appointment was canceled; its cancellation workflow controls notification.'); continue;
          }
          const followUp = await d.followUp();
          const nextAppointment = await followUp.nextAppointment(a,row.client_id,{afterAt:payload.facts.followUpAfterAt || null,excludeAppointmentIds:payload.facts.followUpExcludedAppointmentIds || []});
          const offer = ['private_slots','portal_booking'].includes(payload.facts.followUpAction) ? await (await d.offers()).view(a.id,row.client_id) : null;
          let replacement = null;
          if (payload.facts.replacementAppointmentId) {
            const candidate = await d.appointment(payload.facts.replacementAppointmentId);
            if (candidate && Number(candidate.agencyId) === Number(a.agencyId) && active(candidate)
              && (await d.participants(candidate.id)).some(p => Number(p.clientId) === Number(row.client_id))) replacement = candidate;
          }
          cancellation = await d.cancellationMessage(a,payload.facts,{nextAppointment,offer:offer ? {...offer,expires_at:offer.expiresAt} : null,portalUrl,replacement});
          if (!payload.facts?.absenceSource && !payload.facts?.guardianSummary) {
            const attendancePolicy = await d.medicaidAttendanceNotice({agencyId:a.agencyId,clientId:seed.client_id}).catch(() => '');
            if (attendancePolicy) cancellation = { ...cancellation, attendancePolicy };
          }
        }
        if (payload.facts?.replacementForAppointmentId && active(a)) a.attendanceDetails = await d.attendance(a);
        entries.push({row,appointment:a,payload,cancellation,portalUrl});
      }
      if (!entries.length) return;
      // Keep the quiet-window digest, but focus its main action on the latest
      // queued appointment and retain an exact link for every listed visit.
      const portalUrl = entries.at(-1).portalUrl;
      const message = buildScheduleNoticeMessage(entries,portalUrl);
      const noticeType = batchAppointmentNoticeKind(entries);
      const channels = [...new Set(entries.flatMap(e => typeof e.row.channels_json === 'string' ? JSON.parse(e.row.channels_json) : e.row.channels_json || []))];
      const batchId = entries[0].row.id;
      const selectedContacts = entries[0].payload.facts?.notificationRecipients?.find(c => Number(c.clientId) === Number(seed.client_id));
      const family = await d.familyRecipients(seed.client_id,seed.agency_id);
      const targets = selectedContacts ? (selectedContacts.recipients.length ? selectedContacts.recipients : [{ key: 'missing', email: '', phone: '', userId: null }]) : family.hasRelationships ? family.recipients : [null];
      const individualReview=entries.every(entry=>entry.payload.individualCancellationReview)
        ? entries[0].payload.individualCancellationReview : null;
      const individualTargets=individualReview?.recipients.length ? individualReview.recipients : [{key:'missing',email:'',userId:null}];
      const sentTargets = new Set();
      const copyProvider=entries.every(entry=>entry.payload.facts?.copyProvider===true&&entry.payload.facts?.noShowReviewFinalized===true);
      const providerTarget=copyProvider?await d.providerRecipient({providerId:seed.provider_id,agencyId:seed.agency_id}):null;
      const portalReceipt=await d.portalNotify({batchId,appointmentId:entries[0].appointment.id,agencyId:seed.agency_id,clientId:seed.client_id,recipients:family.recipients,message});
      for (const e of entries) {
        await db.execute("UPDATE appointment_schedule_notices SET status='sending',batch_id=? WHERE id=? AND status='pending'", [batchId,e.row.id]);
        await audit(e.row,'sending','Final schedule update prepared for delivery. Verify delivery status before resending.');
      }
      if(portalReceipt.created)for(const target of family.recipients)await d.log({appointmentId:entries[0].appointment.id,agencyId:seed.agency_id,channel:'in_app',direction:'outbound',kind:'other',bodyPreview:message.text,metadata:{deliveryStatus:'sent',portalNotice:true,guardianUserId:target.userId,clientId:seed.client_id,recipient:target.role==='client'?'Client portal':'Guardian portal'}});
      for (const channel of channels.filter(channel=>channel!=='in_app')) for (const target of [...(channel==='email' && individualReview ? individualTargets : targets),...(channel==='email'&&copyProvider?[providerTarget||{key:`provider:${seed.provider_id}`,role:'provider',userId:seed.provider_id,email:'',authorized:false}]:[])]) {
        const providerCopy=target?.role==='provider';
        let attempted = false, communication = null, recipient = null, externalId = null, status = 'failed', reason = null, receipt = null;
        let recipientMessage = buildScheduleNoticeMessage(entries,portalUrl,{recipientUserId:target?.userId || null});
        if(providerCopy){
          const appointment=entries[0].appointment,origin=new URL(portalUrl).origin;
          const url=appointment.businessType==='tutoring'?`${origin}/tutoring-session/appointment/${appointment.id}`:`${origin}/dashboard?tab=my_schedule`;
          const text=`Provider copy: appointment #${appointment.id} was recorded as a no-show. Its correction window has ended. Open the app to review the attendance record: ${url}`;
          recipientMessage={subject:`Provider copy · No-show for appointment #${appointment.id}`,text,html:`<p>${text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}</p>`};
        }
        if(entries.length===1&&entries[0].payload.eventType==='no_show'&&['tutoring','learning'].includes(entries[0].appointment.businessType)){const appointment=entries[0].appointment;const names=await d.missedNoticeNames({clientId:seed.client_id,providerId:seed.provider_id,recipientId:providerCopy?null:target?.userId}).catch(error=>{
            console.warn('[schedule-notice] missed-session greeting unavailable',seed.id,error.code||'lookup_failed');
            return {};
          });const url=providerCopy?providerTutoringOutcomeUrl(portalUrl,appointment.id):portalUrl;recipientMessage=buildTutoringMissedNotice(appointment,url,{...names,providerCopy,clientMessage:entries[0].cancellation?.clientFacingReason});}
        const signedLetter = entries[0]?.payload?.facts?.reviewedMessage?.[target?.role === 'client' ? 'client' : target?.role === 'guardian' ? 'guardian' : ''];
        if (signedLetter?.text) recipientMessage = reviewedLetterMessage(recipientMessage,signedLetter,{label:'Review my appointments',url:portalUrl});
        let body = channel === 'sms' ? recipientMessage.sms : recipientMessage.text;
        const [delivery] = await db.execute(`INSERT INTO appointment_schedule_notice_deliveries (batch_id,channel,message_json,recipient_key) VALUES (?,?,?,?)`, [batchId,channel,d.encrypt(JSON.stringify(recipientMessage)),target?.key || 'default']);
        try {
          const individualEmail=channel==='email' && !!individualReview;
          const providerAuthorized=providerCopy&&providerTarget?.authorized===true&&Number(providerTarget.userId)===Number(seed.provider_id);
          const consent = providerCopy?{email:providerAuthorized,emailAddress:target?.email||'',guardianUserId:target?.userId}:await d.consent(seed.client_id,seed.agency_id,individualEmail?null:target?.userId || null);
          if (target && (selectedContacts || individualEmail)) { consent.emailAddress=target.email;consent.phoneNumber=target.phone; }
          const prefs = providerCopy?{isDefault:true}:await d.preferences(seed.agency_id,seed.client_id,individualEmail?target?.userId:consent.guardianUserId);
          const tenant = await d.tenant(seed.agency_id);
          recipient = channel === 'sms' ? await d.normalizePhone(consent.phoneNumber) : consent.emailAddress;
          const targetKey = `${channel}:${recipient || target?.key || 'default'}`.toLowerCase();
          if (sentTargets.has(targetKey)) {
            await db.execute("UPDATE appointment_schedule_notice_deliveries SET status='skipped',error_message='Shared destination already processed' WHERE id=?",[delivery.insertId]);
            continue;
          }
          const portalGuardianAuthorized = !target?.userId || !family.hasRelationships || family.recipients.some(r => r.userId === Number(target.userId));
          const facts=entries[0].payload.facts || {};
          const review={reviewedCancellationToken:facts.reviewedCancellationToken,reviewedCancellationItemKey:facts.reviewedCancellationItemKey,actorUserId:seed.created_by_user_id};
          const operational=(portalGuardianAuthorized || target?.operationalOnly) && recipient && channel==='email' && entries.every(entry=>entry.payload.facts?.reviewedCancellationToken)
            ? await d.operational({agencyId:seed.agency_id,clientId:seed.client_id,to:recipient,templateType:'day_cancellation',
              ...review,generatedByUserId:seed.created_by_user_id},{database:db}) : null;
          const individualAllowed=individualEmail && target && await d.individualRecipientAllowed(seed.client_id,seed.agency_id,target,individualReview.contacts);
          const guardianAuthorized=providerCopy?providerAuthorized:portalGuardianAuthorized || individualAllowed || (!!operational && target?.operationalOnly === true);
          const serviceStopped=(await Promise.all(entries.map(entry=>d.serviceBlocked({appointment:entry.appointment,clientId:seed.client_id,facts:entry.payload.facts})))).some(Boolean);
          const permitted = !serviceStopped && guardianAuthorized && (!target || !selectedContacts || await d.reviewedRecipientAllowed(seed.client_id,seed.agency_id,target,channel,review)) && channel !== 'in_app' && recipient
            && (individualEmail ? individualAllowed : operational ? Object.hasOwn(consent,'emailAddress') : consent[channel]) && prefs.schedulingChangesEnabled !== false && prefs.providerPushedUpdatesEnabled !== false
            && (individualEmail || operational || prefs.isDefault || prefs.channels?.[channel] !== false)
            && (channel !== 'sms' || tenant?.channelsEnabled?.sms === true);
          if (permitted && channel === 'email' && !providerCopy && recipient
              && !target?.operationalOnly && entries.every(entry => !entry.payload.facts?.absenceSource && !entry.payload.facts?.guardianSummary)
              && (!target?.userId || family.recipients.some(member => Number(member.userId) === Number(target.userId)))) {
            let addedJoin=false,textReminderUrl=null;const recipientEntries=[];
            const portalLink=await d.portalAccess({appointment:entries[0].appointment,clientId:seed.client_id,to:recipient}).catch(()=>null);
            const deliveryPortalUrl=portalLink?.url||portalUrl;
            if(signedLetter?.text){
              if(portalLink)recipientMessage=reviewedLetterMessage(recipientMessage,signedLetter,portalLink);
            }else{
              for(const entry of entries){
                if (entry.cancellation) { recipientEntries.push(entry); continue; }
                const input={appointment:entry.appointment,clientId:seed.client_id,to:recipient,guardianUserId:target?.userId};
                const response=await d.tutoringResponse(input)||await d.officeResponse(input).catch(()=>null);
                const join=await d.joinEmail({appointment:entry.appointment,clientId:seed.client_id,to:recipient});
                if(response?.links){
                  const links=appointmentEmailLinks(entry.appointment,response.links,join,+d.now());
                  recipientEntries.push({...entry,schoolDetails:response.schoolDetails,portalUrl:response.reviewUrl,tutorName:response.tutorName,hasResponseActions:true,
                    actionText:links.map(link=>`${link.label}: ${link.url}`).join('\n')+(join?.detailsText?'\n'+join.detailsText:''),
                    actionHtml:appointmentActionsHtml(links,{tutoring:['learning','tutoring'].includes(entry.appointment.businessType)})+(join?.detailsHtml||'')});
                }else recipientEntries.push({...entry,actionText:[response?.text,join?.text].filter(Boolean).join('\n\n'),actionHtml:(response?.html||'')+(join?.html||'')});
                if(response||join)addedJoin=true;
              }
              textReminderUrl = target?.userId && !target.operationalOnly && entries.some(entry => entry.cancellation && !entry.payload.facts?.guardianSummary && !entry.payload.facts?.absenceSource)
                ? await d.textReminderSetup({agencyId:seed.agency_id,clientId:seed.client_id,userId:target.userId}).catch(() => null) : null;
              recipientMessage=buildScheduleNoticeMessage(recipientEntries,recipientEntries.at(-1)?.portalUrl||deliveryPortalUrl,{recipientUserId:target?.userId||null,portalLink,textReminderUrl});
            }
            body=recipientMessage.text;
            if(addedJoin||portalLink||textReminderUrl)await db.execute('UPDATE appointment_schedule_notice_deliveries SET message_json=? WHERE id=?',[d.encrypt(JSON.stringify(recipientMessage)),delivery.insertId]);
          }
          communication = await d.communication({agencyId:seed.agency_id,clientId:seed.client_id,userId:consent.guardianUserId || null,
            templateType:individualEmail?'session_cancellation':'session_change',channel,subject:recipientMessage.subject,body,recipientAddress:recipient,generatedByUserId:seed.created_by_user_id,
            metadata:{appointmentIds:entries.map(e=>e.appointment.id),scheduleNoticeBatchId:batchId,scheduleNoticeType:noticeType},deliveryStatus:'pending'});
          if (!permitted) {
            status='skipped';
            const detail = serviceStopped ? 'This service has ended. Email and text notifications are disabled.'
              : !guardianAuthorized ? 'The guardian is no longer authorized for this client.'
              : !recipient ? 'No recipient address is available for this channel.'
                : !consent[channel] ? 'Current contact permission does not allow this channel.'
                  : prefs.schedulingChangesEnabled === false ? 'Scheduling-change notifications are disabled in the recipient preferences.'
                    : prefs.providerPushedUpdatesEnabled === false ? 'Provider schedule updates are disabled in the recipient preferences.'
                      : !prefs.isDefault && prefs.channels?.[channel] === false ? 'This channel is disabled in the recipient preferences.'
                        : 'The selected contact or organization channel is no longer permitted.';
            reason=`No permitted contact channel. ${detail} Review and follow up with the client through an approved channel.`;
          }
          else {
            sentTargets.add(targetKey);
            let result;
            if (channel === 'email') {
              if (!providerCopy && entries.every(e => needsCancellationReceipt(e.payload.facts))) {
                receipt = await d.receipts.issue({agencyId:seed.agency_id,clientId:seed.client_id,providerId:seed.provider_id,
                  actorUserId:seed.created_by_user_id,appointmentId:entries[0].appointment.id,deliveryType:'appointment',deliveryKey:String(delivery.insertId),
                  recipient,recipientUserId:target?.userId || null,communicationId:communication.id});
                recipientMessage = appendCancellationReceipt(recipientMessage,receipt.url);
              }
              attempted = true;
              result = await d.sendEmail({agencyId:seed.agency_id,clientId:seed.client_id,userId:consent.guardianUserId || null,to:recipient,
                entries,
                subject:recipientMessage.subject,text:recipientMessage.text,html:recipientMessage.html,triggerKey:'session_change',templateType:individualEmail?'session_cancellation':'session_change',
                generatedByUserId:seed.created_by_user_id,source:'auto',existingCommunicationId:communication.id});
              if (target?.role === 'guardian' && entries.every(entry => entry.payload.facts?.absenceSource === 'cancel_day')) {
                textOptedInParent(d, { agencyId: seed.agency_id, clientId: seed.client_id, target, facts: entries[0].payload.facts, portalUrl, actorUserId: seed.created_by_user_id }).catch(() => {});
              }
            } else {
              const from = await d.smsSender({agencyId:seed.agency_id,purpose:'reminders'});
              if (!from) { status='held'; reason='No registered SMS sender. Review before contacting the client.'; }
              else { attempted=true; result=await d.sendSms({agencyId:seed.agency_id,clientId:seed.client_id,recipientUserId:target?.userId || null,
                appointmentReplyIntent: entries.every(entry => entry.payload.eventType === 'canceled') ? 'cancel' : null, notificationCategory:'schedule_changes',purpose:'reminders',from,to:recipient,body}); }
            }
            if (result) {
              const receipt = notificationTransportReceipt(result, seed.agency_id);
              externalId = receipt.externalId;
              if (receipt.accepted && receipt.redirectedTo) recipient = receipt.redirectedTo;
              status = receipt.accepted ? 'sent' : 'held';
              if(['school_session_email_opted_out','service_ended_notifications_disabled'].includes(result.reason)) status='skipped';
              reason = status === 'sent' ? null : result.reason || 'Transport held the message. Review before resending.';
            } else if (attempted) { status='review'; reason='Transport did not confirm acceptance. Verify before resending.'; }
          }
        } catch (e) {
          status = e.code === 'sms_appointment_reply_opted_out' ? 'skipped' : attempted ? 'review' : 'failed';
          reason = String(e?.message || 'Notification failed').slice(0,500);
        }
        const sentAt = status === 'sent' ? sqlDate(d.now()) : null;
        if (receipt) await d.receipts.sent(receipt.id,status,communication?.id);
        await db.execute('UPDATE appointment_schedule_notice_deliveries SET status=?,recipient_address=?,communication_id=?,external_message_id=?,error_message=?,sent_at=? WHERE id=?',
          [status,recipient,communication?.id || null,externalId,reason,sentAt,delivery.insertId]);
        if (communication?.id) await d.updateCommunication(communication.id,['review','held'].includes(status)?'flagged':status,externalId,null,reason);
        for (const e of entries) await audit(e.row,status,body,{channel,subject:recipientMessage.subject,recipient,reason,sentAt,
          scheduleNoticeType:noticeType,scheduleNoticeDeliveryId:delivery.insertId,communicationId:communication?.id || null,externalMessageId:externalId});
      }
      for (const e of entries) await db.execute("UPDATE appointment_schedule_notices SET status='processed' WHERE id=?",[e.row.id]);
    });
  }
  async function control(appointmentId, { cancel = false, sendImmediately = false } = {}) {
    const [rows]=await db.execute("SELECT * FROM appointment_schedule_notices WHERE appointment_id=? AND status='pending'",[appointmentId]);
    for(const seed of rows) {
      await lock(key(seed),async()=>{
        const [[row]]=await db.execute('SELECT * FROM appointment_schedule_notices WHERE id=?',[seed.id]);
        if(row?.status!=='pending')return;
        if(cancel){
          await db.execute("UPDATE appointment_schedule_notices SET status='suppressed' WHERE id=? AND status='pending'",[row.id]);
          await audit(row,'suppressed','Staff stopped this queued schedule notification.');
          await d.communication({agencyId:row.agency_id,clientId:row.client_id,channel:'in_app',templateType:'session_change',subject:'Schedule notice stopped',body:'Staff stopped the queued schedule notification.',deliveryStatus:'skipped',metadata:{appointmentId}});
        }else if(sendImmediately) await db.execute("UPDATE appointment_schedule_notices SET fire_at=? WHERE agency_id=? AND provider_id=? AND client_id=? AND status='pending'",[sqlDate(d.now()),row.agency_id,row.provider_id,row.client_id]);
      });
      if(sendImmediately && !cancel)await process(seed.id);
    }
    return {canceled:cancel};
  }
  async function processDue({limit=20, agencyId=null, appointmentId=null}={}) {
    const [rows] = await db.execute(`SELECT id FROM appointment_schedule_notices WHERE status='pending' AND fire_at<=UTC_TIMESTAMP() AND (? IS NULL OR agency_id=?)${appointmentId ? ' AND appointment_id=?' : ''} ORDER BY fire_at,id LIMIT ${Math.min(100,Math.max(1,Number(limit)||20))}`, [agencyId,agencyId,...(appointmentId ? [appointmentId] : [])]);
    let failed=0;
    for (const row of rows) { try { await process(row.id); } catch (e) { failed++; console.warn('[schedule-notice] delivery requires review',row.id,e.message); } }
    return {processed:rows.length,failed};
  }
  return {queue,process,processDue,summary,control};
}
export const appointmentScheduleNotices = createAppointmentScheduleNoticeService();
