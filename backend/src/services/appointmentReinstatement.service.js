import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import staffTools from './appointmentStaffTools.service.js';
import { assertAppointmentWindowAvailable } from './appointmentConflict.service.js';
import { assertAppointmentClients } from './appointmentClinicalLink.service.js';
import { assertClientServiceSchedulingActive } from './clientServiceSchedulingGuard.service.js';
import { withClientSchedulingLock } from './clientSchedulingGuard.service.js';
import { withRecurringScheduleEdit } from './recurringScheduleCancellation.service.js';
import { assertClinicalWorkActive } from './clinicalWorkArchiveRead.service.js';
import { getAppointmentChangeWorkflow } from './appointmentChangeWorkflow.service.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { reviewReinstatementOffice, restoreReinstatementOffice } from './appointmentReinstatementOffice.service.js';
import { reviewReinstatementClinical, applyReinstatementClinical } from './appointmentReinstatementClinical.service.js';

const canceled = new Set(['canceled_by_client', 'canceled_by_guardian', 'canceled_by_provider', 'canceled_by_organization', 'late_canceled']);
const marks = rows => rows.map(() => '?').join(',');
const json = value => (typeof value === 'string' ? JSON.parse(value) : value) || {};
const stamp = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const sqlDate = value => parseUtcDate(value)?.toISOString().slice(0, 19).replace('T', ' ');
const fail = (message, status = 409) => Object.assign(new Error(message), { status });
const activeSql = "'draft','canceled_by_client','canceled_by_guardian','canceled_by_provider','canceled_by_organization','late_canceled','rescheduled','voided'";
const selectableIds = items => [...new Set(items.map(Number))].sort((a, b) => a - b);
const eventSeries = event => event?.recurrence_series_id || null;

async function acquire(db, key, held) {
  const [[row]] = await db.execute('SELECT GET_LOCK(?,0) AS acquired', [key]);
  if (!Number(row?.acquired)) throw fail('A booking or notice is being updated. Refresh and try again.');
  held.push(key);
}

async function reviewConsequences(db, a, workflow, sessions) {
  const result = workflow?.result;
  const facts = workflow?.facts;
  if (a.packageEntitlementId || result?.settlement || facts?.useSchoolSupportHour || result?.preview?.waiverRequested
      || result?.strike || Number(a.cancellationFeeCents) > 0 || a.cancellationRecommendationJson?.packageAction === 'forfeit') {
    throw fail('This cancellation affected a fee, package credit, attendance, or paid time. Ask Billing or Support to review it.');
  }
  const [[record]] = await db.execute(
    `SELECT id FROM appointment_billing WHERE appointment_id=? AND
       (payment_status IN ('fee_pending','paid','review') OR package_entitlement_id IS NOT NULL)
     UNION ALL SELECT appointment_id FROM appointment_change_waivers WHERE appointment_id=? AND agency_id=?
     UNION ALL SELECT id FROM client_medicaid_attendance_strikes WHERE appointment_id=? AND agency_id=?
     UNION ALL SELECT id FROM school_session_attendance_events WHERE appointment_id=? AND agency_id=? LIMIT 1`,
    [a.id, a.id, a.agencyId, a.id, a.agencyId, a.id, a.agencyId]);
  if (record) throw fail('A payment, waiver, or attendance consequence needs review before this visit can be reinstated.');
  if (sessions.length) {
    const [[copay]] = await db.execute(
      `SELECT clinical_session_id FROM family_copay_attendance WHERE agency_id=? AND clinical_session_id IN (${marks(sessions)})
       AND (receivable_id IS NOT NULL OR collection_status IN ('paid','review') OR attendance='occurred') LIMIT 1`,
      [a.agencyId, ...sessions.map(row => row.id)]);
    if (copay) throw fail('A copay or attendance record needs review before this visit can be reinstated.');
  }
  const [[offer]] = await db.execute(
    `SELECT id FROM appointment_replacement_offers WHERE appointment_id=? AND agency_id=?
     AND status IN ('open','requested','booking','booked') LIMIT 1`, [a.id, a.agencyId]);
  if (offer) throw fail('An active replacement offer or booking exists. Review it before reinstating this visit.');
}

async function noticeHistory(db, a) {
  const [queued] = await db.execute(
    `SELECT n.id,n.status,d.status AS delivery_status FROM appointment_schedule_notices n
     LEFT JOIN appointment_schedule_notice_deliveries d ON d.batch_id=COALESCE(n.batch_id,n.id)
     WHERE n.appointment_id=? AND n.agency_id=? AND n.event_type='canceled'
       AND n.created_at>=DATE_SUB(?,INTERVAL 2 SECOND) ORDER BY n.id,d.id`, [a.id, a.agencyId, a.canceledAt]);
  const [direct] = await db.execute(
    `SELECT id,delivery_status FROM appointment_cancellation_deliveries
     WHERE appointment_id=? AND agency_id=? AND created_at>=DATE_SUB(?,INTERVAL 2 SECOND) ORDER BY id`,
    [a.id, a.agencyId, a.canceledAt]);
  const delivered = [...queued, ...direct].some(row => row.delivery_status === 'sent');
  const uncertain = [...queued, ...direct].some(row => ['sending','held','review'].includes(row.delivery_status)
    || (['sending','processed'].includes(row.status) && !row.delivery_status));
  return { queued, direct, delivered, uncertain };
}

async function suppressCancellationNotices(db, appointment) {
  const { id, agencyId } = appointment;
  await db.execute(
    `UPDATE appointment_schedule_notices SET status='superseded'
     WHERE appointment_id=? AND agency_id=? AND event_type='canceled' AND status='pending'`, [id, agencyId]);
  await db.execute(
    `UPDATE appointment_cancellation_deliveries SET delivery_status='suppressed',error_message='Appointment reinstated'
     WHERE appointment_id=? AND agency_id=? AND delivery_status='pending'`, [id, agencyId]);
  await db.execute(
    `UPDATE school_session_provider_notices SET status='skipped'
     WHERE appointment_id=? AND agency_id=? AND event_key='canceled' AND status='pending'`, [id, agencyId]);
}

export function createAppointmentReinstatement(overrides = {}) {
  const d = { db: pool, authorize: staffTools.authorizeEdit, find: Appointment.findById.bind(Appointment),
    participants: (id, db) => Appointment.listParticipants(id, { executor: db }), workflow: getAppointmentChangeWorkflow,
    clinical: reviewReinstatementClinical, office: reviewReinstatementOffice, restoreOffice: restoreReinstatementOffice,
    restoreClinical: applyReinstatementClinical, clientLock: withClientSchedulingLock, seriesLock: withRecurringScheduleEdit,
    archive: assertClinicalWorkActive, clientsActive: assertAppointmentClients, activeService: assertClientServiceSchedulingActive,
    providerConflict: assertAppointmentWindowAvailable, consequences: reviewConsequences, notices: noticeHistory,
    suppressNotices: suppressCancellationNotices, encrypt: maybeEncryptNotePayload, decrypt: maybeDecryptNotePayload,
    reminders: async id => (await import('./sessionNotification.service.js')).scheduleSessionNotifications(id, { replace: true }),
    correction: async (id, actorId, operationKey) => (await import('./appointmentScheduleNotice.service.js')).appointmentScheduleNotices.queue(id, {
      eventType: 'reinstated', actorUserId: actorId, facts: { reinstatementOperationKey: operationKey }
    }),
    recoverCalendar: async (appointment, actorId) => (await import('./appointmentCalendarRecovery.service.js')).recoverAppointmentCalendarCopy(appointment, actorId),
    now: () => new Date(), ...overrides };

  async function seriesOperation(db, a, workflow) {
    const id = workflow?.facts?.staffSeriesOperationId;
    if (!id) return null;
    const [[row]] = await db.execute(
      `SELECT id,appointment_id,client_id,series_kind,series_key,scope,status,review_json,confirmed_at
       FROM guardian_service_cancellations WHERE id=? AND agency_id=? AND provider_user_id=?`,
      [id, a.agencyId, a.providerUserId]);
    if (!row) throw fail('The original series cancellation could not be verified.');
    const review = json(row.review_json);
    if (review.staffAppointmentChange !== true || row.scope !== 'future' || !Array.isArray(review.items)
        || !review.items.some(item => Number(item.id) === a.id)) throw fail('The original series cancellation could not be verified.');
    return { ...row, review };
  }

  async function context(actor, id, db = d.db) {
    const appointment = await d.authorize(actor, id);
    const workflow = await d.workflow(id, db);
    const series = await seriesOperation(db, appointment, workflow);
    return { appointment, workflow, series };
  }

  async function reviewVisit(db, a, workflow, series, alternateStartAt) {
    const originalStart = sqlDate(a.startAt);
    const originalEnd = sqlDate(a.endAt);
    const timeZone = a.sourceTimezone || 'America/Denver';
    const publicRow = { id: a.id, originalStartAt: originalStart, startAt: originalStart, endAt: originalEnd, timeZone,
      canChooseTime: ['VIRTUAL','TELEHEALTH'].includes(String(a.modality).toUpperCase()) && !a.roomId && !a.officeEventId };
    try {
      if (!canceled.has(a.status) || !a.canceledAt) throw fail('This visit is no longer canceled.');
      if (+parseUtcDate(originalStart) <= +d.now()) throw fail('This visit has already started. Review its attendance record instead.');
      if (a.productOrigin === 'auricwell_ehr') throw fail('Use the practice EHR workflow to review this appointment.');
      if (series && series.status !== 'completed') throw fail('The series cancellation is still processing or needs review.');
      if (workflow && (workflow.status !== 'completed' || workflow.facts?.eventType !== 'canceled')) {
        throw fail('This appointment has another change in progress or a different final outcome.');
      }
      if (workflow && (Number(workflow.agency_id) !== Number(a.agencyId)
          || Number(workflow.preview?.appointment?.id) !== Number(a.id)
          || sqlDate(workflow.preview?.appointment?.startAt) !== originalStart
          || Number(workflow.preview?.appointment?.providerUserId) !== Number(a.providerUserId))) {
        throw fail('The saved cancellation no longer matches the original booking.');
      }
      if (series && workflow?.facts?.staffSeriesOperationId !== series.id) throw fail('This visit was canceled separately.');
      await d.archive({ id: a.id, archiveResourceType: 'appointment' }, { db, currentRead: true });
      const participants = await d.participants(a.id, db);
      const clients = selectableIds(participants.map(row => row.clientId).filter(Boolean));
      if (!a.providerUserId || !clients.length || (series && (clients.length !== 1 || clients[0] !== Number(series.client_id)))) {
        throw fail('The original provider or client association needs review.');
      }
      const [[provider]] = await db.execute('SELECT id FROM users WHERE id=? AND is_active=1 AND COALESCE(is_archived,0)=0', [a.providerUserId]);
      if (!provider) throw fail('The original provider is inactive. Rebook with an available provider.');
      await d.clientsActive(a.agencyId, participants, { providerUserId: a.providerUserId, serviceLocationId: a.serviceLocationId });
      for (const clientId of clients) await d.activeService({ ...a, clientId, ignoreCancellationOperationId: series?.id || null }, db);
      const startAt = alternateStartAt ? sqlDate(alternateStartAt) : originalStart;
      if (alternateStartAt && (!publicRow.canChooseTime || !/(?:Z|[+-]\d\d:\d\d)$/i.test(alternateStartAt)
          || !startAt || +parseUtcDate(startAt) <= +d.now()
          || +parseUtcDate(startAt) > +d.now() + 366 * 86400000)) {
        throw fail('Choose a future time within one year for this virtual visit.', 400);
      }
      const duration = +parseUtcDate(originalEnd) - +parseUtcDate(originalStart);
      if (!(duration > 0)) throw fail('The original appointment duration needs review.');
      const endAt = alternateStartAt ? sqlDate(new Date(+parseUtcDate(startAt) + duration)) : originalEnd;
      const event = a.providerScheduleEventId ? (await db.execute(
        `SELECT id,agency_id,provider_id,status,recurrence_series_id,recurrence_stopped,google_event_id,updated_at
         FROM provider_schedule_events WHERE id=?`, [a.providerScheduleEventId]))[0][0] : null;
      if (a.providerScheduleEventId && (!event || Number(event.agency_id) !== Number(a.agencyId)
          || Number(event.provider_id) !== Number(a.providerUserId) || event.status !== 'CANCELLED')) {
        throw fail('The original calendar event changed since cancellation.');
      }
      if (alternateStartAt && !event) throw fail('This visit has no calendar occurrence to move. Book a replacement instead.');
      const sessions = await d.clinical(a, clients, workflow);
      await d.consequences(db, a, workflow, sessions);
      const notices = await d.notices(db, a);
      Object.assign(publicRow, { startAt, endAt, cancellationSent: notices.delivered, cancellationUncertain: notices.uncertain });
      if (notices.direct.some(row => row.delivery_status === 'sending')) throw fail('The cancellation notice is being sent. Wait for its delivery result and review again.');
      const office = await d.office(db, a, workflow, startAt, endAt);
      publicRow.roomName = office?.roomName || null;
      await d.providerConflict(db, { ...a, status: 'scheduled', startAt, endAt }, a.id);
      const [[overlap]] = await db.execute(
        `SELECT a.id FROM appointments a JOIN appointment_participants p ON p.appointment_id=a.id
         WHERE p.client_id IN (${marks(clients)}) AND a.id<>? AND a.start_at<? AND a.end_at>?
           AND a.status NOT IN (${activeSql}) LIMIT 1`, [...clients, a.id, endAt, startAt]);
      if (overlap) throw Object.assign(fail('A client already has an overlapping appointment.'), { code: 'REINSTATEMENT_CLIENT_CONFLICT' });
      const cancellationKey = stamp([a.id,a.status,sqlDate(a.canceledAt),a.canceledByUserId,workflow?.signed_at,workflow?.facts?.cancellationRevision]);
      const fingerprint = stamp([cancellationKey,a.agencyId,a.providerUserId,originalStart,originalEnd,startAt,endAt,clients,event,office,sessions,notices]);
      return { publicRow: { ...publicRow, available: true }, a, workflow, clients, event, office, sessions, cancellationKey, fingerprint, notices };
    } catch (error) {
      if (![400,409].includes(error.status)) throw error;
      const canBookReplacement = ['REINSTATEMENT_ROOM_UNAVAILABLE','PROVIDER_TIME_CONFLICT','REINSTATEMENT_CLIENT_CONFLICT'].includes(error.code)
        && ['VIRTUAL','TELEHEALTH','IN_PERSON'].includes(String(a.modality).toUpperCase());
      return { publicRow: { ...publicRow, available: false, canBookReplacement, reason: error.message }, a };
    }
  }

  async function plan(actor, id, input = {}, db = d.db) {
    const c = await context(actor, id, db);
    const scope = input.scope || 'single';
    if (!['single','series'].includes(scope)) throw fail('Choose this appointment or the canceled series.', 400);
    if (scope === 'series' && (!c.series || input.alternateStartAt)) throw fail('Choose original times when reviewing a series.', 400);
    const list = scope === 'series' ? c.series.review.items : [{ id }];
    const visits = [];
    for (const item of list) {
      const otherId = Number(item.id);
      const a = otherId === Number(id) ? c.appointment : await d.find(otherId);
      if (!a || Number(a.agencyId) !== Number(c.appointment.agencyId) || Number(a.providerUserId) !== Number(c.appointment.providerUserId)) {
        throw fail('A series visit no longer belongs to the original provider and agency.');
      }
      const workflow = otherId === Number(id) ? c.workflow : await d.workflow(otherId, db);
      if (scope === 'series' && (!canceled.has(a.status) || +parseUtcDate(a.startAt) <= +d.now())) {
        visits.push({ a, publicRow: { id: a.id, startAt: sqlDate(a.startAt), timeZone: a.sourceTimezone,
          available: false, reason: canceled.has(a.status) ? 'This date has passed.' : 'This date is already active or has a different outcome.' } });
        continue;
      }
      visits.push(await reviewVisit(db, a, workflow, c.series, input.alternateStartAt));
    }
    return { ...c, scope, visits };
  }

  function publicPlan(actor, id, p, input) {
    const visited = p.visits.map(row => row.publicRow);
    const token = stamp([Number(actor.id), Number(id), p.scope, p.series?.id, input.alternateStartAt || null,
      p.visits.map(visit => [visit.publicRow.id, visit.fingerprint || visit.publicRow.reason])]);
    return { scope: p.scope, seriesAvailable: !!p.series && p.series.status === 'completed',
      seriesCount: p.series?.review.items.length || null, appointments: visited, reviewToken: token };
  }

  async function preview(actor, id, input = {}) {
    return publicPlan(actor, id, await plan(actor, id, input), input);
  }

  function chosenVisits(p, ids) {
    if (!ids.length || ids.some(id => !Number.isSafeInteger(id) || !p.visits.some(v => v.publicRow.id === id && v.publicRow.available))) {
      throw fail('Choose the available appointments to reinstate.', 400);
    }
    const chosen = p.visits.filter(v => ids.includes(v.publicRow.id));
    for (const [index, visit] of chosen.entries()) {
      if (chosen.slice(index+1).some(other => visit.publicRow.startAt < other.publicRow.endAt
          && visit.publicRow.endAt > other.publicRow.startAt)) throw fail('Two selected appointments overlap. Select dates that can be restored together.');
    }
    return chosen;
  }

  async function persist(db, actor, visit, p, key, reason, sendCorrection) {
    const { a, workflow, publicRow: when, event, office, sessions, cancellationKey, notices } = visit;
    const [saved] = await db.execute(
      `UPDATE appointments SET status='scheduled',start_at=?,end_at=?,canceled_at=NULL,canceled_by_user_id=NULL,
      cancellation_reason=NULL,cancellation_fee_cents=NULL,cancellation_recommendation_json=NULL,updated_by_user_id=?
      WHERE id=? AND agency_id=? AND status=? AND canceled_at=?`,
      [when.startAt, when.endAt, actor.id, a.id, a.agencyId, a.status, sqlDate(a.canceledAt)]);
    if (saved.affectedRows !== 1) throw fail('This cancellation changed. Review the appointment again.');
    const moved = when.startAt !== when.originalStartAt;
    if (event) await db.execute(
      `UPDATE provider_schedule_events SET status='ACTIVE',start_at=?,end_at=?,recurrence_horizon_held=0,
       recurrence_calendar_pending=IF(google_event_id IS NULL,0,1),
       recurrence_calendar_generation=recurrence_calendar_generation+1,updated_by_user_id=?
       ${moved ? ',recurrence_series_id=NULL,recurrence_frequency=NULL,recurrence_policy=NULL,recurrence_index=NULL,recurrence_stopped=0' : ''}
       WHERE id=? AND agency_id=? AND provider_id=? AND status='CANCELLED'`,
      [when.startAt, when.endAt, actor.id, event.id, a.agencyId, a.providerUserId]);
    await d.restoreOffice(db, office, a);
    await d.suppressNotices(db, a);
    for (const { id } of sessions) {
      const [reset] = await db.execute(
        `UPDATE family_copay_attendance SET attendance='pending',collection_status='pending',
         clinical_note_id=NULL,decided_by_user_id=?,decision_source='appointment_change'
         WHERE agency_id=? AND clinical_session_id=? AND attendance='did_not_occur'
           AND decision_source='appointment_change' AND receivable_id IS NULL AND collection_status='suppressed'`,
        [actor.id, a.agencyId, id]);
      if (reset.affectedRows) await db.execute(
        `INSERT INTO family_copay_attendance_events(agency_id,clinical_session_id,actor_user_id,attendance,decision_source)
         VALUES (?,?,?,'pending','appointment_change')`, [a.agencyId, id, actor.id]);
    }
    const followUp = { sessionsEncrypted: d.encrypt(JSON.stringify(sessions)), oldStartAt: sqlDate(a.startAt), oldEndAt: sqlDate(a.endAt), endAt: when.endAt,
      calendarCopy: Boolean(event?.google_event_id || office?.hasGoogleCopy),
      correction: sendCorrection && (notices.delivered || notices.uncertain) };
    const snapshot = { workflow, status: a.status, canceledAt: a.canceledAt, canceledByUserId: a.canceledByUserId,
      reason: a.cancellationReason, feeCents: a.cancellationFeeCents, recommendation: a.cancellationRecommendationJson, office };
    await db.execute(
      `INSERT INTO appointment_reinstatements(operation_key,cancellation_key,appointment_id,agency_id,actor_user_id,
        cancellation_operation_id,canceled_status,original_start_at,restored_start_at,signed_cancellation,reason_encrypted,follow_up_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [key,cancellationKey,a.id,a.agencyId,actor.id,p.series?.id || null,a.status,
        sqlDate(a.startAt),when.startAt,d.encrypt(JSON.stringify(snapshot)),d.encrypt(reason),JSON.stringify(followUp)]);
    if (workflow) await db.execute(
      "DELETE FROM appointment_change_workflows WHERE appointment_id=? AND agency_id=? AND status='completed'", [a.id, a.agencyId]);
    await db.execute(
      `INSERT INTO appointment_communications(appointment_id,agency_id,direction,channel,kind,body_preview,metadata_json,created_by_user_id)
       VALUES (?,?,'system','in_app','appointment_reinstated',?,?,?)`,
      [a.id,a.agencyId,d.encrypt('Appointment reinstated. Original cancellation retained in history.'),
        d.encrypt(JSON.stringify({ operationKey: key, cancellationOperationId:p.series?.id || null,
          originalStartAt: when.originalStartAt, restoredStartAt: when.startAt })), actor.id]);
  }

  async function complete(actor, id, input) {
    const ids = selectableIds(Array.isArray(input.appointmentIds) ? input.appointmentIds : []);
    const reason = String(input.reason || '').trim();
    if (!ids.length || ids.length > 500 || !reason || reason.length > 2000 || !/^[a-f0-9]{64}$/.test(input.reviewToken || '')) {
      throw fail('Review the selected dates and enter a short reason for reinstating them.', 400);
    }
    const key = stamp([actor.id,id,input.reviewToken,ids,reason,input.sendCorrection === true]);
    await d.authorize(actor, id);
    const existing = await receipt(actor, key, d.db);
    if (existing) return existing;
    const initial = await plan(actor, id, input);
    if (publicPlan(actor,id,initial,input).reviewToken !== input.reviewToken) throw fail('The dates, room or notification status changed. Review them again.');
    const selected = chosenVisits(initial, ids);
    const output = await d.seriesLock(() => d.clientLock(selected.flatMap(v => v.clients), async () => {
      const db = await d.db.getConnection();
      const held = [];
      try {
        const prior = await receipt(actor, key, db);
        if (prior) return prior;
        for (const appointmentId of ids) await acquire(db, `appointment_change:${appointmentId}`, held);
        await acquire(db, `public-provider-selection:${Number(initial.appointment.providerUserId)}`, held);
        for (const roomId of selectableIds(selected.map(v => v.office?.roomId).filter(Boolean))) {
          await acquire(db, OfficeEvent.lockNameForSlot({ roomId }), held);
        }
        for (const clientId of selectableIds(selected.flatMap(v => v.clients))) {
          await acquire(db, `schedule_notice:${initial.appointment.agencyId}:${initial.appointment.providerUserId}:${clientId}`, held);
        }
        await db.beginTransaction();
        const current = await plan(actor, id, input, db);
        if (publicPlan(actor,id,current,input).reviewToken !== input.reviewToken) throw fail('The dates, room or notification status changed. Review them again.');
        const visits = chosenVisits(current, ids);
        for (const visit of visits) await persist(db, actor, visit, current, key, reason, input.sendCorrection === true);
        await resumeSeries(db, current, visits, actor, key, d.now());
        await db.commit();
        return await receipt(actor, key, db);
      } catch (error) {
        await db.rollback();
        throw error;
      } finally {
        for (const lock of held.reverse()) await db.execute('SELECT RELEASE_LOCK(?)', [lock]).catch(() => {});
        db.release();
      }
    }));
    // The durable row is also drained by the schedule worker if this request stops.
    for (const row of output.appointments.slice(0, 8)) {
      if (row.calendarCopyPending) continue;
      await processFollowUp(row.reinstatementId).catch(error => {
        console.warn('[appointment-reinstatement] Follow-up deferred.', row.reinstatementId, error.code || 'retry');
      });
    }
    return await receipt(actor, key, d.db);
  }

  async function receipt(actor, key, db) {
    const [rows] = await db.execute(
      `SELECT id,appointment_id,restored_start_at,follow_up_state,follow_up_json FROM appointment_reinstatements
       WHERE operation_key=? AND actor_user_id=? ORDER BY restored_start_at,appointment_id`, [key, actor.id]);
    if (!rows.length) return null;
    return { ok: true, appointments: rows.map(row => ({ appointmentId: Number(row.appointment_id), reinstatementId: Number(row.id),
      startAt: sqlDate(row.restored_start_at), followUpState: row.follow_up_state,
      calendarCopyPending: row.follow_up_state === 'pending' && json(row.follow_up_json).calendarCopy === true,
      correctionRequested: json(row.follow_up_json).correction === true })) };
  }

  async function processFollowUp(id) {
    const db = await d.db.getConnection();
    const held = [];
    try {
      const [[row]] = await db.execute("SELECT * FROM appointment_reinstatements WHERE id=? AND follow_up_state='pending'", [id]);
      if (!row) return;
      await acquire(db, `appointment_change:${row.appointment_id}`, held);
      const [[current]] = await db.execute("SELECT id,follow_up_state FROM appointment_reinstatements WHERE appointment_id=? ORDER BY id DESC LIMIT 1", [row.appointment_id]);
      if (Number(current?.id) !== Number(id) || current.follow_up_state !== 'pending') return;
      const a = await d.find(row.appointment_id);
      const data = json(row.follow_up_json);
      if (!a || Number(a.agencyId) !== Number(row.agency_id)
          || !['scheduled','confirmed','client_confirmed','checked_in'].includes(a.status)
          || sqlDate(a.startAt) !== sqlDate(row.restored_start_at) || sqlDate(a.endAt) !== data.endAt || +parseUtcDate(a.startAt) <= +d.now()) {
        await db.execute("UPDATE appointment_reinstatements SET follow_up_state='superseded' WHERE id=?", [id]);
        return;
      }
      await d.restoreClinical(a, JSON.parse(d.decrypt(data.sessionsEncrypted)), { startAt: data.oldStartAt,endAt: data.oldEndAt });
      await d.reminders(a.id);
      if (data.correction) await d.correction(a.id, row.actor_user_id, row.operation_key);
      if (data.calendarCopy) {
        await d.recoverCalendar(a, row.actor_user_id);
        if (a.providerScheduleEventId) await db.execute(
          'UPDATE provider_schedule_events SET recurrence_calendar_pending=0 WHERE id=? AND agency_id=? AND provider_id=? AND status=\'ACTIVE\'',
          [a.providerScheduleEventId,a.agencyId,a.providerUserId]);
      }
      await db.execute("UPDATE appointment_reinstatements SET follow_up_state='complete' WHERE id=?", [id]);
    } catch (error) {
      // The committed booking remains valid and the worker can finish the exact
      // same repair. A persistent mismatch requires review instead of rewriting it.
      if (!held.length) return;
      const state = error.status === 409 ? 'review' : 'pending';
      await db.execute(
        `UPDATE appointment_reinstatements SET follow_up_state=IF(attempts>=4,'review',?),attempts=attempts+1,
         next_attempt_at=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 2 MINUTE) WHERE id=? AND follow_up_state='pending'`,
        [state,id]);
      console.warn('[appointment-reinstatement] Follow-up needs review or retry.', id, error.code || error.status || 'failed');
    } finally {
      for (const lock of held.reverse()) await db.execute('SELECT RELEASE_LOCK(?)', [lock]).catch(() => {});
      db.release();
    }
  }

  async function processDue({ agencyId = null, limit = 20 } = {}) {
    const batchSize = Math.max(1,Math.min(50,Math.trunc(Number(limit)) || 20));
    const [rows] = await d.db.execute(
      `SELECT id FROM appointment_reinstatements WHERE follow_up_state='pending' AND next_attempt_at<=UTC_TIMESTAMP()
       AND (? IS NULL OR agency_id=?) ORDER BY next_attempt_at,id LIMIT ${batchSize}`, [agencyId, agencyId]);
    for (const row of rows) await processFollowUp(row.id);
  }
  return { preview, complete, processDue };
}

async function resumeSeries(db, plan, visits, actor, key, now) {
  const series = plan.series;
  if (plan.scope !== 'series' || !series || series.review.reinstatement || !series.review.recurrenceBefore) return;
  // Only restart generation when every still-upcoming canceled date is back.
  // Past visits and separately canceled dates remain historical exceptions.
  const restored = new Set(visits.map(v => v.a.id));
  for (const {a} of plan.visits) {
    if (+parseUtcDate(a.startAt) <= +now || restored.has(a.id)) continue;
    if (!['scheduled','confirmed','client_confirmed'].includes(a.status)) return;
    const [[prior]] = await db.execute(
      `SELECT cancellation_operation_id,restored_start_at FROM appointment_reinstatements
       WHERE appointment_id=? AND agency_id=? ORDER BY id DESC LIMIT 1`, [a.id,a.agencyId]);
    if (prior?.cancellation_operation_id !== series.id || sqlDate(prior.restored_start_at) !== sqlDate(a.startAt)) return;
  }
  const [[newer]] = await db.execute(
    `SELECT id FROM guardian_service_cancellations WHERE id<>? AND agency_id=? AND provider_user_id=?
       AND client_id=? AND (scope='end_services' OR (series_kind <=> ? AND series_key <=> ?))
       AND confirmed_at>=? AND JSON_EXTRACT(review_json,'$.reinstatement') IS NULL LIMIT 1`,
    [series.id,plan.appointment.agencyId,plan.appointment.providerUserId,series.client_id,series.series_kind,series.series_key,series.confirmed_at]);
  if (newer) return;
  const [[endDate]] = await db.execute(
    'SELECT cancellation_operation_id FROM appointment_series_end_dates WHERE agency_id=? AND provider_user_id=? AND cancellation_operation_id=?',
    [plan.appointment.agencyId,plan.appointment.providerUserId,series.id]);
  if (endDate) return; // An explicitly shortened series has its own end-date setting.
  const previous = series.review.recurrenceBefore;
  for (const event of previous.events) {
    const [[current]] = await db.execute(
      'SELECT recurrence_series_id FROM provider_schedule_events WHERE id=? AND agency_id=? AND provider_id=? FOR UPDATE',
      [event.id,plan.appointment.agencyId,plan.appointment.providerUserId]);
    if (eventSeries(current) !== event.seriesId) return;
  }
  for (const office of previous.plans) {
    const [[current]] = await db.execute('SELECT session_context_json FROM office_booking_plans WHERE id=? FOR UPDATE',[office.id]);
    const value = json(current?.session_context_json);
    if (Number(value.clientId) !== Number(series.client_id) || Number(value.agencyId) !== Number(plan.appointment.agencyId)
        || value.clientUnscheduleFromDate !== office.stoppedAt || value.officeReservationDisposition !== series.review.officeReservationDisposition) return;
  }
  for (const event of previous.events) await db.execute(
    'UPDATE provider_schedule_events SET recurrence_stopped=? WHERE id=? AND agency_id=? AND provider_id=? AND recurrence_series_id=?',
    [event.stopped,event.id,plan.appointment.agencyId,plan.appointment.providerUserId,event.seriesId]);
  for (const office of previous.plans) {
    const [[row]] = await db.execute('SELECT session_context_json FROM office_booking_plans WHERE id=?', [office.id]);
    const value = json(row.session_context_json);
    for (const field of ['clientUnscheduleFromDate','officeReservationDisposition']) {
      if (office.before[field] === undefined) delete value[field];
      else value[field] = office.before[field];
    }
    await db.execute('UPDATE office_booking_plans SET session_context_json=? WHERE id=?', [JSON.stringify(value),office.id]);
  }
  await db.execute("UPDATE guardian_service_cancellations SET review_json=JSON_SET(review_json,'$.reinstatement',CAST(? AS JSON)) WHERE id=?",
    [JSON.stringify({operationKey:key,actorUserId:actor.id}),series.id]);
}

export const appointmentReinstatement = createAppointmentReinstatement();
