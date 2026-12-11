import {guardianReminderSchedule} from './guardianReminderSchedule.service.js';
import {appointmentServiceLabel,appointmentAttendanceView} from '../utils/appointmentPresentation.js';
import { guardianAppointmentJoin } from './guardianVirtualJoin.js';
import { listPublishedTutoringSummaries } from './tutoringNotePublication.service.js';
import PhoneNumber from '../models/PhoneNumber.model.js';
import { resolveAppointmentServiceSetting } from './appointmentServiceSetting.service.js';
import pool from '../config/database.js';
import {guardianServiceContext,serviceMatchesAppointment,guardianContextAllowsAppointment,listClientServices} from './clientServiceEnrollment.service.js';
import {servicePortalAccess} from '../utils/clientServiceLifecycle.js';
import {assertClientServiceSchedulingActive} from './clientServiceSchedulingGuard.service.js';
import {guardianServiceRestrictions} from '../utils/guardianServiceRestrictions.js';
import ClientGuardian from '../models/ClientGuardian.model.js';
import { ageOn } from './guardianClinicalAccess.service.js';
import Appointment from '../models/Appointment.model.js';
import { encryptFamilyBilling, decryptFamilyBilling } from './familyBillingEncryption.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { sessionRsvpState } from './sessionReminderPolicy.js';
import { localDay } from './familyPolicy.js';
import { cancellationSeries, sameCancellationSeries, appointmentServiceKind } from '../utils/guardianCancellationScope.js';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const context = (agencyId, appointmentId) => `guardian-appointment:${agencyId}:${appointmentId}`;
export function validateGuardianAppointmentRequest(input) {
  if (!['cancel', 'reschedule'].includes(input.type)) throw fail('Choose cancellation or rescheduling.');
  const reason = String(input.reason || '').trim();
  if (!reason || reason.length > 2000) throw fail('Please give a reason, up to 2,000 characters.');
  return { type: input.type, reason };
}
export async function authorizedClient(userId, clientId, requiredClinicalScope = 'session_frequency', careContext = {}) {
  if(careContext.agencyId||careContext.serviceId)return guardianServiceContext({userId,clientId,scope:requiredClinicalScope,agencyId:careContext.agencyId,serviceId:careContext.serviceId,allowEndedServices:careContext.allowEndedServices===true});
  const clients = await ClientGuardian.listClientsForGuardian({ guardianUserId: userId, requiredClinicalScope });
  const client = clients.find(c => Number(c.client_id) === Number(clientId) && !ClientGuardian.isNoView(c.permissions_json));
  if (!client) throw fail('Appointment access is not authorized for this child. Contact the care team.', 403);
  if(guardianServiceRestrictions(client))return guardianServiceContext({userId,clientId,scope:requiredClinicalScope,agencyId:client.agency_id,allowEndedServices:careContext.allowEndedServices===true});
  const services=await listClientServices(clientId,client.agency_id);
  const access=servicePortalAccess(client,services);
  if(access.limited&&!careContext.allowEndedServices)throw Object.assign(fail('This service has ended. Billing, receipts, records, and account support remain available.',403),{code:'SERVICE_PORTAL_LIMITED'});
  return {...client,services,portal_access:access};
}
// Appointment logistics have their own relationship permission. Treatment-plan
// frequency and clinical documents continue to require a clinical disclosure grant.
export async function authorizedAppointmentClient(userId, clientId, careContext = {}) {
  const client = await authorizedClient(userId, clientId, null, {...careContext,allowEndedServices:true});
  let permissions = client.permissions_json || {};
  if (typeof permissions === 'string') {
    try { permissions = JSON.parse(permissions); } catch { throw fail('Appointment access requires an access review.', 403); }
  }
  if (permissions.noView || permissions.noViewOtherGuardian || permissions.coGuardianInviteRestricted || permissions.canViewAppointments === false) {
    throw fail('Appointment access is not enabled for this relationship. Contact the care team.', 403);
  }
  // An adult's own login may schedule; a related adult's access still needs
  // the existing disclosure review. Childhood enrollment alone is not enough.
  if (client.relationship_type !== 'self' && ageOn(client.date_of_birth) >= 18) {
    await authorizedClient(userId, clientId, 'session_frequency', { ...careContext, agencyId: careContext.agencyId || client.agency_id,allowEndedServices:true });
  }
  return client;
}
export async function requireGuardianCancellation({ userId, clientId, appointment }) {
  const client = await authorizedAppointmentClient(userId, clientId,{agencyId:appointment.agencyId});
  if (Number(client.agency_id) !== Number(appointment.agencyId)) throw fail('Appointment not found.', 404);
  if(!guardianContextAllowsAppointment(client,appointment))throw fail('This appointment is outside your learning portal access.',403);
  const participants = await Appointment.listParticipants(appointment.id);
  const clientIds = [...new Set(participants.map(p => Number(p.clientId)).filter(Boolean))];
  if (clientIds.length !== 1 || clientIds[0] !== Number(clientId)) throw fail('Contact your care team to leave a shared/group appointment.', 403);
  return client;
}

export async function cancelGuardianAppointments({ userId, clientId, appointmentId, scope = 'single', reason, confirmed, agencyId,serviceId, previewOnly = false, acknowledgedFees = [] }) {
  if (!previewOnly && confirmed !== true) throw fail('Review the cancellation fee and confirm cancellation.');
  if (!['single', 'future'].includes(scope)) throw fail('Choose this appointment or all future sessions in this series.');
  const clean = validateGuardianAppointmentRequest({ type: 'cancel', reason }).reason;
  const client = await authorizedAppointmentClient(userId, clientId,{agencyId,serviceId});
  const db = await pool.getConnection();
  const lock = `guardian-cancel:${client.agency_id}:${clientId}`;
  let locked = false;
  try {
    const [[result]] = await db.execute('SELECT GET_LOCK(?, 10) AS acquired', [lock]);
    if (Number(result?.acquired) !== 1) throw fail('Another cancellation is being processed. Please retry.', 409);
    locked = true;
    const anchor = await Appointment.findById(appointmentId);
    if (!anchor || Number(anchor.agencyId)!==Number(client.agency_id) || (client.service&&!serviceMatchesAppointment(client.service,anchor))) throw fail('Appointment not found.', 404);
    await requireGuardianCancellation({ userId, clientId, appointment: anchor });
    let ids = [appointmentId];
    let series = null;
    if (scope === 'future') {
      const [[row]] = await db.execute(`SELECT p.recurrence_series_id, e.booking_plan_id FROM appointments a
        LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id AND p.agency_id=a.agency_id
        LEFT JOIN office_events e ON e.id=a.office_event_id
        WHERE a.id=? AND a.agency_id=?`, [appointmentId, client.agency_id]);
      series = row;
      if (!series?.recurrence_series_id && !series?.booking_plan_id) throw fail('This appointment is not linked to a recurring series. Contact the care team.', 409);
      const [rows] = await db.execute(`SELECT DISTINCT a.id FROM appointments a
        JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.client_id=?
        LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id AND p.agency_id=a.agency_id
        LEFT JOIN office_events e ON e.id=a.office_event_id
        WHERE a.agency_id=? AND a.provider_user_id=? AND a.start_at>=UTC_TIMESTAMP()
          AND a.status IN ('scheduled','confirmed','client_confirmed')
          AND ((? IS NOT NULL AND p.recurrence_series_id=?) OR (? IS NOT NULL AND e.booking_plan_id=?))
        ORDER BY a.id`, [clientId, client.agency_id, anchor.providerUserId,
        series.recurrence_series_id || null, series.recurrence_series_id || null, series.booking_plan_id || null, series.booking_plan_id || null]);
      ids = rows.map(r => Number(r.id));
    }
    const { evaluateCancel } = await import('./bookingCancellationPolicy.service.js');
    const candidates = [];
    const fees = [];
    // Validate the entire selection before cancelling any appointment.
    for (const id of ids) {
      const appointment = await Appointment.findById(id);
      if (!['scheduled', 'confirmed', 'client_confirmed'].includes(appointment?.status)) continue;
      await requireGuardianCancellation({ userId, clientId, appointment });
      const start = parseUtcDate(appointment.startAt);
      if (!start || !Number.isFinite(+start) || start <= new Date()) throw fail('Only future appointments can be cancelled here.', 409);
      const evaluation = await evaluateCancel({ appointment, actorRole: 'guardian', clientId });
      if (!evaluation.allowed) throw fail(evaluation.blockReason || 'Cancellation is not allowed by the current policy.', 403);
      candidates.push(appointment);
      fees.push({ appointmentId: appointment.id, policyId: evaluation.policy?.id || null,
        feeCents: Number(evaluation.recommendedFeeCents || 0), noticeHours: evaluation.policy?.noticeHours ?? null });
    }
    const preview = { scope, fees, totalFeeCents: fees.reduce((total, fee) => total + fee.feeCents, 0) };
    if (previewOnly) return preview;
    if (fees.some(fee => fee.feeCents > 0 && !Array.isArray(acknowledgedFees)
      || fee.feeCents > 0 && !acknowledgedFees.some(ack => Number(ack.appointmentId) === Number(fee.appointmentId)
        && ack.feeCents === fee.feeCents && ack.policyId === fee.policyId))) {
      throw Object.assign(fail('Cancellation fees changed or have not been acknowledged. Review them before confirming.', 409),
        { code: 'CANCELLATION_FEE_ACK_REQUIRED' });
    }
    const { cancelAppointment } = await import('./appointment.service.js');
    if (scope === 'future' && series?.booking_plan_id) {
      // Stop only a plan explicitly owned by this patient. The standing office
      // assignment is a separate reservation and must remain untouched.
      await db.execute(`UPDATE office_booking_plans SET is_active=0
        WHERE id=? AND JSON_UNQUOTE(JSON_EXTRACT(session_context_json,'$.clientId'))=?`,
      [series.booking_plan_id, String(clientId)]);
    }
    const cancelled = [];
    for (const appointment of candidates) {
      await cancelAppointment(appointment.id, { actorUserId: userId, actorRole: 'guardian', clientId, reason: clean, expectedFeeCents: fees.find(fee => fee.appointmentId === appointment.id).feeCents });
      await db.execute("UPDATE guardian_appointment_requests SET status='approved',decided_by_user_id=?,decided_at=UTC_TIMESTAMP() WHERE appointment_id=? AND client_id=? AND status='pending'", [userId, appointment.id, clientId]);
      cancelled.push(appointment.id);
    }
    if (cancelled.length) await db.execute(`INSERT INTO notifications
      (type,severity,title,message,user_id,agency_id,related_entity_type,related_entity_id,actor_user_id,actor_source)
      VALUES ('public_appointment_request_received','info','Client appointments cancelled',?, ?,?,'appointment',?,?,'guardian_portal')`,
    [`${cancelled.length} appointment(s) cancelled by the client or authorized guardian. Open the appointment for the reason and policy outcome.`, anchor.providerUserId, client.agency_id, appointmentId, userId]);
    return { cancelledCount: cancelled.length, appointmentIds: cancelled, scope };
  } finally {
    try { if (locked) await db.execute('SELECT RELEASE_LOCK(?)', [lock]); }
    finally { db.release(); }
  }
}
export async function appointmentRequests(appointmentId, db = pool) {
  const [rows] = await db.execute(`SELECT r.*,CONCAT_WS(' ',u.first_name,u.last_name) AS requestedBy,CONCAT_WS(' ',d.first_name,d.last_name) AS decidedBy FROM guardian_appointment_requests r JOIN users u ON u.id=r.requested_by_user_id LEFT JOIN users d ON d.id=r.decided_by_user_id WHERE r.appointment_id=? ORDER BY r.id DESC`, [appointmentId]);
  return rows.map(row => ({ id: row.id, clientId: row.client_id, type: row.request_type, status: row.status, requestedBy: row.requestedBy, decidedBy: row.decidedBy, createdAt: row.created_at, decidedAt: row.decided_at,
    reason: decryptFamilyBilling(row.reason_encrypted, context(row.agency_id, appointmentId))?.reason || '',
    decisionReason: row.decision_reason_encrypted ? decryptFamilyBilling(row.decision_reason_encrypted, context(row.agency_id, appointmentId))?.reason || '' : '' }));
}
export async function listGuardianAppointments({ userId, clientId, agencyId, serviceId, responseToday = false, readOnly = false }) {
  const client = await authorizedAppointmentClient(userId, clientId,{agencyId,serviceId});
  if (responseToday && client.portal_access?.limited) return [];
  const params=[clientId,client.agency_id];
  let serviceFilter='';
  if(client.authorizedServices?.every(service=>service.service_kind==='tutoring')&&!client.service)serviceFilter+=" AND a.business_type IN ('learning','tutoring')";
  if(client.service){
    if(client.service.provider_user_id){serviceFilter+=' AND a.provider_user_id=?';params.push(client.service.provider_user_id);}
    if(client.service.service_kind==='tutoring')serviceFilter+=" AND a.business_type IN ('learning','tutoring')";
    else if(client.service.service_kind==='counseling')serviceFilter+=" AND (a.business_type IS NULL OR a.business_type IN ('mental_health','healthcare'))";
    else{serviceFilter+=' AND a.business_type=?';params.push(client.service.service_kind);}
  }
  const selection = `SELECT DISTINCT a.video_room_mode AS videoRoomMode,a.external_meeting_url AS externalMeetingUrl,a.provider_schedule_event_id AS providerScheduleEventId,a.source,se.recurrence_series_id AS recurrenceSeriesId,oe.booking_plan_id AS officeBookingPlanId,a.office_location_id AS officeLocationId,a.room_id AS roomId,a.business_type AS businessType,a.agency_id AS agencyId,a.service_location_id AS serviceLocationId,a.office_event_id AS officeEventId,a.clinical_session_id AS clinicalSessionId,a.id,a.provider_user_id AS providerUserId,a.start_at AS startAt,a.end_at AS endAt,a.status,a.modality,a.audio_only AS audioOnly,a.learning_context_json AS learningContext,a.service_code AS serviceCode,ls.status AS learningStatus,ls.actual_started_at AS learningStartedAt,ls.actual_ended_at AS learningEndedAt,a.source_timezone AS timeZone,a.cancellation_recommendation_json AS cancellationRecommendationJson,
  (SELECT COUNT(DISTINCT participant.client_id) FROM appointment_participants participant WHERE participant.appointment_id=a.id) AS responseRecipientCount,CASE WHEN a.video_room_mode='google_meet' THEN a.private_meet_url ELSE se.google_meet_link END AS googleMeetLink,a.cancellation_reason AS cancellationReason,CONCAT_WS(' ',p.first_name,p.last_name) AS providerName,CONCAT_WS(' ',u.first_name,u.last_name) AS canceledBy FROM appointments a JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.client_id=? LEFT JOIN provider_schedule_events se ON se.id=a.provider_schedule_event_id AND se.agency_id=a.agency_id LEFT JOIN office_events oe ON oe.id=a.office_event_id LEFT JOIN tutoring_appointment_sessions tl ON tl.appointment_id=a.id LEFT JOIN learning_class_sessions ls ON ls.id=tl.session_id AND ls.provider_user_id=a.provider_user_id AND EXISTS(SELECT 1 FROM learning_program_classes lc WHERE lc.id=ls.learning_class_id AND lc.organization_id=a.agency_id) LEFT JOIN users p ON p.id=a.provider_user_id LEFT JOIN users u ON u.id=a.canceled_by_user_id WHERE a.agency_id=? AND a.status<>'draft'${serviceFilter}`;
  // This is a display window only: keep the provider's future reservation intact.
  // Query upcoming and history independently, so far-future rows cannot crowd out either.
  const [upcoming] = await pool.execute(`${selection} AND a.start_at>=UTC_TIMESTAMP()
    AND a.status IN ('scheduled','confirmed','client_confirmed') AND ls.actual_ended_at IS NULL
    ${responseToday ? 'AND a.start_at<DATE_ADD(UTC_TIMESTAMP(),INTERVAL 26 HOUR)' : ''}
    ORDER BY a.start_at ASC,a.id ASC LIMIT ${responseToday ? 30 : 6}`, params);
  if (responseToday) {
    const now = new Date(), pending = [];
    for (const row of upcoming) {
      if (Number(row.responseRecipientCount) !== 1 || sessionRsvpState(row) !== 'unanswered' || !guardianContextAllowsAppointment(client,row)) continue;
      const setting = await resolveAppointmentServiceSetting(row);
      const timeZone = row.timeZone || setting.timeZone || 'America/Denver';
      if (setting.isSchool || localDay(parseUtcDate(row.startAt),timeZone) !== localDay(now,timeZone)) continue;
      if ((await appointmentRequests(row.id)).some(request => request.status === 'pending')) continue;
      pending.push({ id: row.id, startAt: row.startAt, providerName: row.providerName, timeZone });
    }
    return pending;
  }
  const { clinicalAccess } = await import('./guardianClinicalAccess.service.js');
  const commentAccess = await clinicalAccess({ userId, clientId, agencyId: client.agency_id });
  const [history] = await pool.execute(`${selection} AND (a.start_at<UTC_TIMESTAMP() OR ls.actual_ended_at IS NOT NULL OR a.status IN ('completed','ended','no_show','no_show_pending','canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','late_canceled','rescheduled'))
    AND a.start_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 YEAR) ORDER BY a.start_at DESC,a.id DESC LIMIT 100`, params);
  const rows = [...upcoming, ...history].filter(a=>guardianContextAllowsAppointment(client,a));
  const permissions=typeof client.permissions_json==='string'?JSON.parse(client.permissions_json):client.permissions_json||{};
  const summaries = permissions.canViewProgress!==false && rows.some(row=>['learning','tutoring'].includes(row.businessType))
    ? await listPublishedTutoringSummaries(clientId,{agencyId:client.agency_id,providerId:client.service?Number(client.service.provider_user_id)||0:null,serviceId:client.service?.id||null})
    : [];
  const summaryByAppointment = new Map(summaries.map(summary=>[summary.appointmentId,summary]));
  const recurring=rows.filter(a=>cancellationSeries(a));
  let cancelled=[],endedServices=[];
  if(recurring.length){
    [cancelled]=await pool.execute(`SELECT a.id,a.source,a.business_type AS businessType,a.provider_user_id AS providerUserId,p.recurrence_series_id AS recurrenceSeriesId,e.booking_plan_id AS officeBookingPlanId
      FROM appointments a JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.client_id=?
      LEFT JOIN provider_schedule_events p ON p.id=a.provider_schedule_event_id AND p.agency_id=a.agency_id
      LEFT JOIN office_events e ON e.id=a.office_event_id LEFT JOIN users actor ON actor.id=a.canceled_by_user_id
      WHERE a.agency_id=? AND a.canceled_at>=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 90 DAY)
      AND (a.status IN ('canceled_by_client','canceled_by_guardian') OR (a.status='late_canceled' AND actor.role IN ('client','guardian','client_guardian')))`,[clientId,client.agency_id]);
  }
  if(rows.length)[endedServices]=await pool.execute('SELECT provider_user_id,service_kind FROM client_service_enrollments WHERE client_id=? AND agency_id=? AND is_active=0',[clientId,client.agency_id]);
  for(const a of rows){
    a.isRecurring=!!cancellationSeries(a);
    a.serviceEnded=endedServices.some(service=>Number(service.provider_user_id)===Number(a.providerUserId)&&service.service_kind===appointmentServiceKind(a,client));
    a.canEndServices=!a.serviceEnded&&(appointmentServiceKind(a,client)!=='counseling'||commentAccess.scopes.includes('session_frequency'));
    const count=cancelled.filter(c=>Number(c.providerUserId)===Number(a.providerUserId)&&appointmentServiceKind(c,client)===appointmentServiceKind(a,client)&&sameCancellationSeries(c,a)).length;
    a.cancellationHint={cancelledCount:count,showEndServices:a.canEndServices&&a.isRecurring&&count>=2};
  }
  const [offers] = readOnly ? [[]] : await pool.execute(
    'SELECT appointment_id FROM appointment_replacement_offers WHERE client_id=? AND agency_id=?',
    [clientId, client.agency_id]
  );
  const offerIds = new Set(offers.map(o => Number(o.appointment_id)));
  for (const row of rows) {
    Object.assign(row,appointmentAttendanceView(row,{learningSession:{status:row.learningStatus,actual_started_at:row.learningStartedAt,actual_ended_at:row.learningEndedAt}}));
    row.serviceLabel=appointmentServiceLabel(row);
    row.makeupLinks=await (await import('./tutoringMakeup.service.js')).tutoringMakeupDetails(row);
    if(summaryByAppointment.has(Number(row.id))&&['completed','ended'].includes(row.status)){
      row.tutoringSummary=summaryByAppointment.get(Number(row.id));
    }
    row.secureCommentsAvailable = commentAccess.scopes.includes('clinical_messages') && client.permissions_json?.canMessage !== false;
    if (!readOnly) {
      row.hubUrl=['tutoring','learning'].includes(row.businessType)?`/tutoring-session/appointment/${row.id}?clientId=${Number(clientId)}&agencyId=${Number(client.agency_id)}${serviceId?'&serviceId='+Number(serviceId):''}`:null;
      row.joinUrl = await guardianAppointmentJoin(row,client,pool,{recipientUserId:userId});
    }
    if(['tutoring','learning'].includes(row.businessType)){const start=+parseUtcDate(row.startAt),end=+parseUtcDate(row.endAt);if(!start||!end||Date.now()<start-1800000||Date.now()>end+1800000)row.joinUrl=null;}
    delete row.externalMeetingUrl;
    delete row.videoRoomMode;
    delete row.googleMeetLink;
    row.requests = (await appointmentRequests(row.id)).filter(r => Number(r.clientId) === Number(clientId));
    row.serviceSetting = await resolveAppointmentServiceSetting(row);
    row.clientName=client.full_name || client.initials || 'Your dependent';
    row.rsvp = sessionRsvpState(row);
    row.canConfirm = Number(row.responseRecipientCount) === 1 && !row.serviceSetting.isSchool;
    delete row.responseRecipientCount;
    delete row.cancellationRecommendationJson;
    if (String(row.source || '').startsWith('replacement_offer:')) {
      row.attendanceDetails = await (await import('./replacementBookingConfirmation.service.js')).replacementAttendanceDetails(row);
    }
    if (offerIds.has(Number(row.id))) {
      const { replacementOffers } = await import('./appointmentReplacementOffer.service.js');
      row.replacementOffer = await replacementOffers.view(row.id, clientId, userId);
    }
  }
  return rows;
}
export async function requestGuardianAppointmentChange({ userId, clientId, appointmentId, agencyId,serviceId, ...input }) {
  const request = validateGuardianAppointmentRequest(input);
  const client = await authorizedAppointmentClient(userId, clientId,{agencyId,serviceId});
  const encrypted = encryptFamilyBilling({ reason: request.reason }, context(client.agency_id, appointmentId));
  const db = await pool.getConnection();
  try {
    await db.beginTransaction();
    const [[appointment]] = await db.execute('SELECT id,status,start_at,provider_user_id,agency_id,business_type FROM appointments WHERE id=? AND agency_id=? FOR UPDATE', [appointmentId, client.agency_id]);
    const [[participant]] = await db.execute('SELECT id FROM appointment_participants WHERE appointment_id=? AND client_id=?', [appointmentId, clientId]);
    if (!appointment || !participant) throw fail('Appointment not found.', 404);
    await assertClientServiceSchedulingActive({agencyId:appointment.agency_id,providerUserId:appointment.provider_user_id,clientId,businessType:appointment.business_type},db);
    if(!guardianContextAllowsAppointment(client,appointment))throw fail('This appointment is outside your learning portal access.',403);
    if (!appointment.provider_user_id) throw fail('The care team must assign a provider before a change can be requested.', 409);
    if (!['scheduled', 'confirmed', 'client_confirmed'].includes(appointment.status)) throw fail('This appointment can no longer receive a change request.', 409);
    const [[pending]] = await db.execute("SELECT id FROM guardian_appointment_requests WHERE appointment_id=? AND client_id=? AND status='pending'", [appointmentId, clientId]);
    if (pending) throw fail('A change request is already waiting for the provider’s approval.', 409);
    await db.execute('INSERT INTO guardian_appointment_requests (agency_id,appointment_id,client_id,requested_by_user_id,request_type,reason_encrypted) VALUES (?,?,?,?,?,?)', [client.agency_id, appointmentId, clientId, userId, request.type, encrypted]);
    await db.execute(`INSERT INTO notifications (type,severity,title,message,user_id,agency_id,related_entity_type,related_entity_id,actor_user_id,actor_source) VALUES ('public_appointment_request_received','info','Guardian appointment change needs approval',?, ?,?,'appointment',?,?,'guardian_portal')`, [
      'A guardian requested an appointment change. Open the appointment to review the shared request and reason.', appointment.provider_user_id, client.agency_id, appointmentId, userId
    ]);
    // Keep the reserved appointment and its reminders until the provider decides.
    await db.commit();
    return { pending: true };
  } catch (error) { await db.rollback(); throw error; } finally { db.release(); }
}
export async function requireAppointmentRequestProvider(appointmentId, userId, { onlyPending = false } = {}) {
  const appointment = await Appointment.findById(appointmentId);
  if (!appointment) throw fail('Appointment not found.', 404);
  if (onlyPending) {
    const [[pending]] = await pool.execute("SELECT id FROM guardian_appointment_requests WHERE appointment_id=? AND status='pending' LIMIT 1", [appointmentId]);
    if (!pending) return appointment;
  }
  if (Number(appointment.providerUserId) !== Number(userId)) throw fail('The assigned provider must approve or decline this guardian’s request.', 403);
  return appointment;
}
export async function declineGuardianAppointmentRequest({ appointmentId, requestId, userId, reason }) {
  const appointment = await requireAppointmentRequestProvider(appointmentId, userId);
  const clean = validateGuardianAppointmentRequest({ type: 'cancel', reason }).reason;
  const [result] = await pool.execute("UPDATE guardian_appointment_requests SET status='declined',decided_by_user_id=?,decided_at=NOW(),decision_reason_encrypted=? WHERE id=? AND appointment_id=? AND status='pending'", [userId, encryptFamilyBilling({ reason: clean }, context(appointment.agencyId, appointmentId)), requestId, appointmentId]);
  if (!result.affectedRows) throw fail('This request has already been decided.', 409);
  return { declined: true };
}
export async function recordGuardianAppointmentApproval(appointmentId, userId) {
  const appointment = await Appointment.findById(appointmentId);
  if (!appointment || Number(appointment.providerUserId) !== Number(userId)) return;
  if (!['canceled_by_provider','canceled_by_client','canceled_by_guardian','late_canceled','rescheduled'].includes(appointment.status)) return;
  await pool.execute("UPDATE guardian_appointment_requests SET status='approved',decided_by_user_id=?,decided_at=NOW() WHERE appointment_id=? AND status='pending'", [userId, appointmentId]);
}

export async function guardianReminderPreferences({ userId, clientId, agencyId, input = null }) {
  // Personal channel choices disclose no appointment data; viewing and delivery retain their clinical grants.
  const client = await authorizedClient(userId, clientId, null, {agencyId});
  const { getClientPreferences, putClientPreferences, getTenantSettings, resolveEffectiveChannels, loadClientConsent } = await import('./sessionNotification.service.js');
  const channelOptions=async()=>{try{
    const tenant=await getTenantSettings(client.agency_id),available=resolveEffectiveChannels(tenant.platform,tenant.channelsEnabled);
    const consent=await loadClientConsent(clientId,client.agency_id,userId);
    const {resolveRegisteredSmsSender}=await import('./smsCompliance.service.js');
    const text=available.sms && consent.sms && await resolveRegisteredSmsSender({agencyId:client.agency_id,purpose:'reminders'});
    return ['in_app','email','sms'].filter(channel=>channel==='in_app'?available.in_app:channel==='email'?available.email && consent.email:!!text);
  }catch{return [];}};
  if (!input) {
    const preferences = await getClientPreferences(client.agency_id, clientId, userId);
    if (preferences.isDefault) {
      const { latestIntakeCommunicationChoices, INTAKE_COMMUNICATION_VERSION } = await import('./intakeCommunicationChoices.service.js');
      const cp = await latestIntakeCommunicationChoices(clientId, client.agency_id);
      const guardians = await ClientGuardian.listForClient(clientId);
      const ownPhone = guardians.find(g => Number(g.guardian_user_id) === Number(userId))?.phone;
      const ownsChoice = Number(cp?.guardianUserId) === Number(userId) || (ownPhone && cp?.recipientPhone
        && PhoneNumber.normalizePhone(ownPhone) === PhoneNumber.normalizePhone(cp.recipientPhone));
      if (cp?.version === INTAKE_COMMUNICATION_VERSION && ownsChoice) {
        preferences.channels.email = cp.emailPreference !== 'no';
        preferences.channels.sms = cp.smsPreference === 'scheduling_only';
      }
    }
    return {...preferences,availableChannels:await channelOptions()};
  }
  // An account holder changes only their own reminder preferences. No campaign
  // enrollment, phone reassignment, or another guardian's preferences is implied.
  const existing=await getClientPreferences(client.agency_id,clientId,userId);
  if(input.reminderLead!=null && (typeof input.reminderLead!=='object' || !['inherit','off','custom'].includes(input.reminderLead.mode)))throw Object.assign(new Error('Choose a valid reminder schedule.'),{status:400});
  const reminderLead=Object.prototype.hasOwnProperty.call(input,'reminderLead') ? guardianReminderSchedule(input.reminderLead) : existing.reminderLead;
  const availableChannels=await channelOptions();
  if(reminderLead?.mode==='custom' && reminderLead.rules.some(rule=>(rule.channels || [rule.channel]).some(channel=>!availableChannels.includes(channel))))throw Object.assign(new Error('One of your selected reminder channels is unavailable. Review your notification choices and recorded text consent.'),{status:400});
  const clean = {
    reminderLead,
    channels: { in_app: true, email: input.channels?.email !== false, sms: input.channels?.sms === true, phone: false },
    optionalRemindersEnabled: input.optionalRemindersEnabled !== false,
    confirmationRequestsEnabled: input.confirmationRequestsEnabled !== false,
    providerPushedUpdatesEnabled: input.providerPushedUpdatesEnabled !== false,
    schedulingChangesEnabled: input.schedulingChangesEnabled !== false
  };
  return {...await putClientPreferences(client.agency_id,clientId,clean,userId),availableChannels};
}
