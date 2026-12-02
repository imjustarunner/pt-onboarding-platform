import { releaseMovedAppointmentOffice } from '../services/appointmentRoomFreeMove.service.js';
import { appointmentAttendanceView } from '../utils/appointmentPresentation.js';
import {assertAppointmentOutcomePreserved} from '../utils/appointmentOutcomeGuard.js';
import {assertLearningScheduleEditable} from '../utils/learningScheduleGuard.js';
import { resolveClientProviderHolds } from '../services/publicProviderHold.service.js';
import pool from '../config/database.js';
import { utcMysqlToIso } from '../utils/zonedWallTime.util.js';
import { visibleClinicalWork, assertClinicalWorkActive } from '../services/clinicalWorkArchiveRead.service.js';
import {ensureClientService} from '../services/clientServiceEnrollment.service.js';
import { withAppointmentWindow, appointmentOccupiesTime, assertAppointmentWindowAvailable } from '../services/appointmentConflict.service.js';

const LIVE_STATUSES = new Set([
  'draft',
  'scheduled',
  'confirmed',
  'client_confirmed',
  'in_progress',
  'completed',
  'canceled_by_provider',
  'canceled_by_client',
  'canceled_by_guardian',
  'canceled_by_organization',
  'late_canceled',
  'no_show',
  'no_show_pending',
  'rescheduled',
  'reschedule_requested',
  'cancellation_requested',
  'voided'
]);

const VIDEO_ROOM_MODES = new Set(['unique_session', 'my_room', 'external', 'google_meet', 'none']);
const NOTIFICATION_MODES = new Set(['default', 'customizable', 'in_app', 'off']);

function parseJsonSafe(raw, fallback = null) {
  if (raw == null) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

function normalizeVideoRoomMode(raw, fallback = 'unique_session') {
  const s = String(raw || fallback).trim().toLowerCase();
  return VIDEO_ROOM_MODES.has(s) ? s : fallback;
}

function normalizeNotificationMode(raw, fallback = 'default') {
  const s = String(raw || fallback).trim().toLowerCase();
  return NOTIFICATION_MODES.has(s) ? s : fallback;
}

class Appointment {
  static normalizeStatus(raw, fallback = 'scheduled') {
    const s = String(raw || fallback).trim().toLowerCase();
    return LIVE_STATUSES.has(s) ? s : fallback;
  }

  static mapRow(r) {
    if (!r) return null;
    return {
      id: Number(r.id),
      agencyId: Number(r.agency_id),
      parentAgencyId: r.parent_agency_id == null ? null : Number(r.parent_agency_id),
      businessType: r.business_type ? String(r.business_type) : null,
      tenantServiceId: r.tenant_service_id == null ? null : Number(r.tenant_service_id),
      providerUserId: r.provider_user_id == null ? null : Number(r.provider_user_id),
      startAt: r.start_at || null,
      endAt: r.end_at || null,
      modality: r.modality ? String(r.modality).toUpperCase() : null,
      officeLocationId: r.office_location_id == null ? null : Number(r.office_location_id),
      roomId: r.room_id == null ? null : Number(r.room_id),
      status: String(r.status || 'scheduled'),
      participantMode: String(r.participant_mode || 'individual'),
      officeEventId: r.office_event_id == null ? null : Number(r.office_event_id),
      officeBookingRequestId: r.office_booking_request_id == null ? null : Number(r.office_booking_request_id),
      providerScheduleEventId: r.provider_schedule_event_id == null ? null : Number(r.provider_schedule_event_id),
      serviceLocationId: r.service_location_id == null ? null : Number(r.service_location_id),
      sourceTimezone: r.source_timezone || 'America/Denver',
      persistedSourceTimezone:r.source_timezone||null,
      clinicalSessionId: r.clinical_session_id == null ? null : Number(r.clinical_session_id),
      packageEntitlementId: r.package_entitlement_id == null ? null : Number(r.package_entitlement_id),
      cancellationPolicyId: r.cancellation_policy_id == null ? null : Number(r.cancellation_policy_id),
      cancelDeadlineAt: r.cancel_deadline_at || null,
      cancellationReason: r.cancellation_reason != null ? String(r.cancellation_reason) : null,
      cancellationFeeCents: r.cancellation_fee_cents == null ? null : Number(r.cancellation_fee_cents),
      cancellationRecommendationJson: parseJsonSafe(r.cancellation_recommendation_json, null),
      canceledAt: r.canceled_at || null,
      canceledByUserId: r.canceled_by_user_id == null ? null : Number(r.canceled_by_user_id),
      source: String(r.source || 'staff_grid'),
      productOrigin: String(r.product_origin || 'full_suite'),
      locationLabel: r.location_label || null,
      title: r.title != null ? String(r.title) : null,
      notes: r.notes != null ? String(r.notes) : null,
      ...(r.learning_context_json!==undefined?{learningContext:parseJsonSafe(r.learning_context_json,null)}:{}),
      othersPresentNames: r.others_present_names != null ? String(r.others_present_names) : null,
      audioOnly: Number(r.audio_only) === 1,
      videoRoomMode: normalizeVideoRoomMode(r.video_room_mode, 'unique_session'),
      externalMeetingUrl:r.external_meeting_url || null,
      includeGoogleDialIn:Number(r.include_google_dial_in)===1,
      notificationMode: normalizeNotificationMode(r.notification_mode, 'default'),
      serviceCode: r.service_code ? String(r.service_code).toUpperCase() : null,
      addonServiceCodes: (() => {
        const raw = parseJsonSafe(r.addon_service_codes_json, []);
        return Array.isArray(raw)
          ? raw.map((c) => String(c || '').toUpperCase().trim()).filter(Boolean)
          : [];
      })(),
      createdByUserId: r.created_by_user_id == null ? null : Number(r.created_by_user_id),
      updatedByUserId: r.updated_by_user_id == null ? null : Number(r.updated_by_user_id),
      createdAt: r.created_at || null,
      updatedAt: r.updated_at || null
    };
  }

  static async findById(id, { executor = pool, agencyId = null } = {}) {
    const [rows] = await executor.execute(`SELECT * FROM appointments WHERE id = ?${agencyId ? ' AND agency_id = ?' : ''} LIMIT 1`, [Number(id), ...(agencyId ? [Number(agencyId)] : [])]);
    return this.mapRow(rows?.[0]);
  }

  static async findByOfficeEventId(officeEventId) {
    const oid = Number(officeEventId || 0);
    if (!oid) return null;
    const [rows] = await pool.execute(
      `SELECT * FROM appointments WHERE office_event_id = ? ORDER BY id DESC LIMIT 1`,
      [oid]
    );
    return this.mapRow(rows?.[0]);
  }

  static async findByProviderScheduleEventId(pseId) {
    const pid = Number(pseId || 0);
    if (!pid) return null;
    const [rows] = await pool.execute(
      `SELECT * FROM appointments WHERE provider_schedule_event_id = ? ORDER BY id DESC LIMIT 1`,
      [pid]
    );
    return this.mapRow(rows?.[0]);
  }

  static async listForAgencyInWindow({ agencyId, windowStart, windowEnd, providerUserId = null, clientId = null, order = 'history' }) {
    const cid = Number(clientId || 0);
    if (cid) {
      const p = [cid, Number(agencyId), windowEnd, windowStart];
      let q = `
        SELECT DISTINCT a.* FROM appointments a
        INNER JOIN appointment_participants ap ON ap.appointment_id = a.id AND ap.client_id = ?
        WHERE a.agency_id = ?
          AND a.start_at < ?
          AND a.end_at > ?
      `;
      if (providerUserId) {
        q += ` AND a.provider_user_id = ?`;
        p.push(Number(providerUserId));
      }
      q += order === 'upcoming' ? ` ORDER BY a.start_at ASC,a.id ASC LIMIT 100` : ` ORDER BY a.start_at DESC LIMIT 100`;
      const [rows] = await pool.execute(q, p);
      return (await visibleClinicalWork(rows || [], { db: pool, kind: 'appointment' })).map((r) => this.mapRow(r));
    }

    const plainParams = [Number(agencyId), windowEnd, windowStart];
    let sql = `
      SELECT * FROM appointments
      WHERE agency_id = ?
        AND start_at < ?
        AND end_at > ?
    `;
    if (providerUserId) {
      sql += ` AND provider_user_id = ?`;
      plainParams.push(Number(providerUserId));
    }
    sql += ` ORDER BY start_at ASC LIMIT 500`;
    const [rows] = await pool.execute(sql, plainParams);
    return (await visibleClinicalWork(rows || [], { db: pool, kind: 'appointment' })).map((r) => this.mapRow(r));
  }

  static async listIdsByOfficeEventIds(officeEventIds = []) {
    const ids = Array.from(new Set((officeEventIds || []).map((n) => Number(n)).filter((n) => n > 0)));
    if (!ids.length) return new Map();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT id, office_event_id FROM appointments
       WHERE office_event_id IN (${placeholders})`,
      ids
    );
    const map = new Map();
    for (const r of rows || []) {
      const oid = Number(r.office_event_id || 0);
      if (oid) map.set(oid, Number(r.id));
    }
    return map;
  }

  static async listOfficeCalendarMetadata(ids = []) {
    return this.listIdsByProviderScheduleEventIds(ids, { linkColumn: 'office_event_id' });
  }

  static async listIdsByProviderScheduleEventIds(pseIds = [], { linkColumn = 'provider_schedule_event_id' } = {}) {
    if (!['provider_schedule_event_id', 'office_event_id'].includes(linkColumn)) throw new Error('Invalid appointment calendar link');
    const ids = Array.from(new Set((pseIds || []).map((n) => Number(n)).filter((n) => n > 0)));
    if (!ids.length) return new Map();
    const placeholders = ids.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT ap.id, ap.agency_id AS appointment_agency_id, ap.${linkColumn} AS provider_schedule_event_id, ap.status, ap.notes, ap.modality, ap.audio_only, ap.video_room_mode,
              ap.clinical_session_id, ap.service_code, ap.tenant_service_id, ap.office_event_id, ap.source_timezone,ap.business_type,ap.learning_context_json, ap.start_at, ap.end_at,
              (SELECT CASE WHEN COUNT(DISTINCT p.client_id)=1 THEN MIN(p.client_id) ELSE NULL END
               FROM appointment_participants p WHERE p.appointment_id=ap.id) AS client_id,
              (SELECT COALESCE(NULLIF(c.full_name, ''), c.initials) FROM appointment_participants p
               JOIN clients c ON c.id=p.client_id AND c.agency_id=ap.agency_id
               WHERE p.appointment_id=ap.id ORDER BY p.client_id LIMIT 1) AS client_name,
              ap.office_location_id, ap.room_id, ap.service_location_id,
              sl.school_organization_id, COALESCE(s.name, sl.name) AS service_location_name,
              ls.status AS learning_status,ls.actual_started_at AS learning_started_at,ls.actual_ended_at AS learning_ended_at
       FROM appointments ap
       LEFT JOIN agency_service_locations sl ON sl.id=ap.service_location_id AND sl.agency_id=ap.agency_id
       LEFT JOIN agencies s ON s.id=sl.school_organization_id
       LEFT JOIN tutoring_appointment_sessions tb ON tb.appointment_id=ap.id
       LEFT JOIN learning_class_sessions ls ON ls.id=tb.session_id AND ls.provider_user_id=ap.provider_user_id
         AND EXISTS (SELECT 1 FROM learning_program_classes lc WHERE lc.id=ls.learning_class_id AND lc.organization_id=ap.agency_id)
       WHERE ap.${linkColumn} IN (${placeholders})`,
      ids
    );
    const map = new Map();
    for (const r of rows || []) {
      const pid = Number(r.provider_schedule_event_id || 0);
      if (pid) {
        map.set(pid, {
          id: Number(r.id),
          agencyId: Number(r.appointment_agency_id || 0) || null,
          status: appointmentAttendanceView({
            status:r.status,endAt:r.end_at
          },{learningSession:{status:r.learning_status,actual_started_at:r.learning_started_at,actual_ended_at:r.learning_ended_at}}).status,
          notes: r.notes != null ? String(r.notes) : null,
          clinicalSessionId:Number(r.clinical_session_id || 0) || null,
          serviceCode:r.service_code ? String(r.service_code) : null,
          businessType:r.business_type||null,learningContext:parseJsonSafe(r.learning_context_json),
          tenantServiceId:Number(r.tenant_service_id || 0) || null,
          officeEventId:Number(r.office_event_id || 0) || null,
          clientId:Number(r.client_id || 0) || null,
          clientName: Number(r.client_id || 0) ? r.client_name || null : null,
          sourceTimezone:r.source_timezone || 'America/Denver',
          persistedSourceTimezone:r.source_timezone||null,
          startAt:utcMysqlToIso(r.start_at),endAt:utcMysqlToIso(r.end_at),
          audioOnly: Number(r.audio_only) === 1, videoRoomMode: r.video_room_mode || null,
          modality:r.modality || null, officeLocationId:Number(r.office_location_id || 0) || null,
          roomId:Number(r.room_id || 0) || null, serviceLocationId:Number(r.service_location_id || 0) || null,
          schoolOrganizationId:Number(r.school_organization_id || 0) || null,
          schoolName:r.school_organization_id ? r.service_location_name : null,
          locationLabel:r.service_location_name || null
        });
      }
    }
    return map;
  }

  static async create(row, { executor = pool } = {}) {
    if (executor !== pool) {
      await assertAppointmentWindowAvailable(executor, row);
      return this.createInAvailableWindow(row, { executor });
    }
    return withAppointmentWindow(pool, row, null, () => this.createInAvailableWindow(row));
  }

  static async createInAvailableWindow(row, { executor = pool } = {}) {
    const othersPresentNames = row.othersPresentNames != null
      ? String(row.othersPresentNames).trim().slice(0, 500) || null
      : null;
    const videoRoomMode = normalizeVideoRoomMode(row.videoRoomMode, 'unique_session');
    const notificationMode = normalizeNotificationMode(row.notificationMode, 'default');
    const learningColumns=row.learningContext?', learning_context_json':'';
    const learningValues=row.learningContext?', ?':'';
    const learningParams=row.learningContext?[JSON.stringify(row.learningContext)]:[];
    const externalColumns = videoRoomMode === 'external' ? ', external_meeting_url' : '';
    const externalValues = videoRoomMode === 'external' ? ', ?' : '';
    const externalParams = videoRoomMode === 'external' ? [row.externalMeetingUrl || null] : [];
    const dialInColumn=row.includeGoogleDialIn===true?', include_google_dial_in':'';
    const dialInValue=row.includeGoogleDialIn===true?', ?':'';
    const dialInParams=row.includeGoogleDialIn===true?[1]:[];
    const audioColumn = row.audioOnly ? ', audio_only' : '';
    const audioValue = row.audioOnly ? ', 1' : '';
    const baseParams = [
      Number(row.agencyId),
      row.parentAgencyId || null,
      row.businessType || null,
      row.tenantServiceId || null,
      row.providerUserId || null,
      row.startAt,
      row.endAt,
      row.modality || null,
      row.officeLocationId || null,
      row.roomId || null,
      this.normalizeStatus(row.status),
      row.participantMode === 'multi' ? 'multi' : 'individual',
      row.officeEventId || null,
      row.officeBookingRequestId || null,
      row.providerScheduleEventId || null,
      row.clinicalSessionId || null,
      row.packageEntitlementId || null,
      row.cancellationPolicyId || null,
      row.cancelDeadlineAt || null,
      String(row.source || 'staff_grid').slice(0, 64),
      row.title || null,
      row.notes || null,
      row.createdByUserId || null,
      row.updatedByUserId || row.createdByUserId || null
    ];
    try {
      const [result] = await executor.execute(
        `INSERT INTO appointments (
           agency_id, parent_agency_id, business_type, tenant_service_id, provider_user_id,
           start_at, end_at, modality, office_location_id, room_id, status, participant_mode,
           office_event_id, office_booking_request_id, provider_schedule_event_id, clinical_session_id, package_entitlement_id,
           cancellation_policy_id, cancel_deadline_at,
           source, title, notes, others_present_names, video_room_mode, notification_mode,
           created_by_user_id, updated_by_user_id${learningColumns}${externalColumns}${dialInColumn}${audioColumn}
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${learningValues}${externalValues}${dialInValue}${audioValue})`,
        [
          ...baseParams.slice(0, 22),
          othersPresentNames,
          videoRoomMode,
          notificationMode,
          baseParams[22],
          baseParams[23],
          ...learningParams,
          ...externalParams,
          ...dialInParams
        ]
      );
      return this.findById(result.insertId, { executor });
    } catch (e) {
      if(videoRoomMode==='external'||videoRoomMode==='google_meet'||row.audioOnly||row.includeGoogleDialIn===true)throw e;
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      const [result] = await executor.execute(
        `INSERT INTO appointments (
           agency_id, parent_agency_id, business_type, tenant_service_id, provider_user_id,
           start_at, end_at, modality, office_location_id, room_id, status, participant_mode,
           office_event_id, office_booking_request_id, provider_schedule_event_id, clinical_session_id, package_entitlement_id,
           cancellation_policy_id, cancel_deadline_at,
           source, title, notes, created_by_user_id, updated_by_user_id${learningColumns}
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${learningValues})`,
        [...baseParams,...learningParams]
      );
      return this.findById(result.insertId, { executor });
    }
  }

  static async setServiceCodes(id, { serviceCode = null, addonServiceCodes = [] } = {}, { executor = pool } = {}) {
    const aid = Number(id || 0);
    if (!aid) return null;
    const code = serviceCode ? String(serviceCode).trim().toUpperCase().slice(0, 32) : null;
    const addons = Array.isArray(addonServiceCodes)
      ? addonServiceCodes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
      : [];
    const json = addons.length ? JSON.stringify(addons) : null;
    try {
      await executor.execute(
        `UPDATE appointments
         SET service_code = COALESCE(?, service_code),
             addon_service_codes_json = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [code, json, aid]
      );
    } catch (e) {
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      return this.findById(aid, { executor });
    }
    return this.findById(aid, { executor });
  }

  static async update(id, patch = {}, { executor = pool, agencyId = null, expectedSchedule = null } = {}) {
    await assertClinicalWorkActive({ id, archiveResourceType: 'appointment' });
    if (executor !== pool) {
      const existing = await this.findById(id, { executor, agencyId });
      if (!existing) return null;
      const next = { ...existing, ...patch };
      await assertAppointmentWindowAvailable(executor, next, Number(id));
      return this.updateInAvailableWindow(id, patch, expectedSchedule || existing, { executor, agencyId });
    }
    const existing = await this.findById(id);
    if (!existing) return null;
    const next = { ...existing, ...patch };
    const instant = value => value instanceof Date ? +value : Date.parse(String(value).replace(' ', 'T').replace(/Z?$/, 'Z'));
    const changed = Number(existing.providerUserId) !== Number(next.providerUserId)
      || instant(existing.startAt) !== instant(next.startAt) || instant(existing.endAt) !== instant(next.endAt)
      || (!appointmentOccupiesTime(existing.status) && appointmentOccupiesTime(next.status));
    return changed ? withAppointmentWindow(pool, next, Number(id), () => this.updateInAvailableWindow(id, patch, expectedSchedule || existing))
      : this.updateInAvailableWindow(id, patch, expectedSchedule);
  }

  static async updateInAvailableWindow(id, patch = {}, expected = null, { executor = pool, agencyId = null } = {}) {
    if(executor===pool){const db=await pool.getConnection();try{await db.beginTransaction();const saved=await this.updateInAvailableWindow(id,patch,expected,{executor:db,agencyId});await db.commit();return saved;}catch(error){await db.rollback();throw error;}finally{db.release();}}
    const existing = await this.findById(id, { executor });
    if (!existing) return null;
    assertAppointmentOutcomePreserved(existing,patch);
    await assertLearningScheduleEditable(executor,existing,patch);
    const instant = value => value instanceof Date ? +value : Date.parse(String(value).replace(' ', 'T').replace(/Z?$/, 'Z'));
    if (expected && (Number(existing.providerUserId) !== Number(expected.providerUserId)
        || instant(existing.startAt) !== instant(expected.startAt) || instant(existing.endAt) !== instant(expected.endAt)
        || existing.status !== expected.status)) {
      throw Object.assign(new Error('This appointment changed while you were editing. Refresh before saving.'), { status: 409 });
    }
    const next = { ...existing, ...patch };
    const recJson = next.cancellationRecommendationJson != null
      ? JSON.stringify(next.cancellationRecommendationJson)
      : null;
    const othersPresentNames = next.othersPresentNames != null
      ? String(next.othersPresentNames).trim().slice(0, 500) || null
      : null;
    const videoRoomMode = normalizeVideoRoomMode(next.videoRoomMode, existing.videoRoomMode || 'unique_session');
    const roomAccessChanged = existing.videoRoomMode === 'google_meet'
      && (videoRoomMode !== 'google_meet' || Number(existing.providerUserId) !== Number(next.providerUserId) || patch.participants !== undefined);
    const resetGoogleRoom = roomAccessChanged ? ', private_meet_url = NULL' : '';
    const audioUpdate = patch.audioOnly === undefined ? '' : ', audio_only = ?';
    const audioParams = patch.audioOnly === undefined ? [] : [patch.audioOnly ? 1 : 0];
    const notificationMode = normalizeNotificationMode(next.notificationMode, existing.notificationMode || 'default');
    const writesExternalLink = videoRoomMode === 'external' || existing.videoRoomMode === 'external';
    const externalUpdate = writesExternalLink ? ', external_meeting_url = ?' : '';
    const externalParams = writesExternalLink ? [videoRoomMode === 'external' ? next.externalMeetingUrl || null : null] : [];
    const dialInUpdate=patch.includeGoogleDialIn!==undefined?', include_google_dial_in = ?':'';
    const dialInParams=patch.includeGoogleDialIn!==undefined?[patch.includeGoogleDialIn===true?1:0]:[];
    // Compare the reviewed schedule in the UPDATE itself. This also rejects a
    // writer that changed the row after the shared provider lock's read.
    const participantCompare = expected?.expectedParticipantClientId ? ' AND (SELECT COUNT(*) FROM appointment_participants p WHERE p.appointment_id=appointments.id AND p.client_id IS NOT NULL)=1 AND EXISTS (SELECT 1 FROM appointment_participants p WHERE p.appointment_id=appointments.id AND p.client_id=?)' : '';
    const compare = expected ? ' AND provider_user_id <=> ? AND start_at = ? AND end_at = ? AND status = ? AND clinical_session_id <=> ? AND provider_schedule_event_id <=> ? AND office_event_id <=> ? AND package_entitlement_id <=> ? AND service_location_id <=> ? AND tenant_service_id <=> ? AND modality <=> ?' + participantCompare : '';
    const compareParams = expected ? [expected.providerUserId || null, expected.startAt, expected.endAt, expected.status,
      expected.clinicalSessionId || null, expected.providerScheduleEventId || null, expected.officeEventId || null, expected.packageEntitlementId || null,
      expected.serviceLocationId || null, expected.tenantServiceId || null, expected.modality || null,...(expected.expectedParticipantClientId?[expected.expectedParticipantClientId]:[])] : [];
    try {
      const [result] = await executor.execute(
        `UPDATE appointments SET
           business_type = ?, tenant_service_id = ?, provider_user_id = ?,
           start_at = ?, end_at = ?, modality = ?, office_location_id = ?, room_id = ?, service_location_id = ?,
           status = ?, participant_mode = ?, office_event_id = ?, provider_schedule_event_id = ?,
           clinical_session_id = ?, package_entitlement_id = ?,
           cancellation_policy_id = ?, cancel_deadline_at = ?, cancellation_reason = ?,
           cancellation_fee_cents = ?, cancellation_recommendation_json = ?,
           canceled_at = ?, canceled_by_user_id = ?,
           title = ?, notes = ?,
           others_present_names = ?, video_room_mode = ?, notification_mode = ?${externalUpdate}${dialInUpdate}${audioUpdate}${resetGoogleRoom},
           updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?${compare}`,
        [
          next.businessType || null,
          next.tenantServiceId || null,
          next.providerUserId || null,
          next.startAt,
          next.endAt,
          next.modality || null,
          next.officeLocationId || null,
          next.roomId || null,
          next.serviceLocationId || null,
          this.normalizeStatus(next.status),
          next.participantMode === 'multi' ? 'multi' : 'individual',
          next.officeEventId || null,
          next.providerScheduleEventId || null,
          next.clinicalSessionId || null,
          next.packageEntitlementId || null,
          next.cancellationPolicyId || null,
          next.cancelDeadlineAt || null,
          next.cancellationReason || null,
          next.cancellationFeeCents == null ? null : Number(next.cancellationFeeCents),
          recJson,
          next.canceledAt || null,
          next.canceledByUserId || null,
          next.title || null,
          next.notes || null,
          othersPresentNames,
          videoRoomMode,
          notificationMode,
          ...externalParams,
          ...dialInParams,
          ...audioParams,
          next.updatedByUserId || null,
          Number(id), ...compareParams
        ]
      );
      if (expected && result.affectedRows === 0) throw Object.assign(new Error('This appointment changed while you were editing. Refresh before saving.'), { status: 409 });
    } catch (e) {
      if(videoRoomMode==='external'||videoRoomMode==='google_meet'||existing.videoRoomMode==='external'||roomAccessChanged||patch.audioOnly!==undefined||patch.includeGoogleDialIn!==undefined)throw e;
      if (e?.code !== 'ER_BAD_FIELD_ERROR') throw e;
      const [result] = await executor.execute(
        `UPDATE appointments SET
           business_type = ?, tenant_service_id = ?, provider_user_id = ?,
           start_at = ?, end_at = ?, modality = ?, office_location_id = ?, room_id = ?, service_location_id = ?,
           status = ?, participant_mode = ?, office_event_id = ?, provider_schedule_event_id = ?,
           clinical_session_id = ?, package_entitlement_id = ?,
           cancellation_policy_id = ?, cancel_deadline_at = ?, cancellation_reason = ?,
           cancellation_fee_cents = ?, cancellation_recommendation_json = ?,
           canceled_at = ?, canceled_by_user_id = ?,
           title = ?, notes = ?,
           updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?${compare}`,
        [
          next.businessType || null,
          next.tenantServiceId || null,
          next.providerUserId || null,
          next.startAt,
          next.endAt,
          next.modality || null,
          next.officeLocationId || null,
          next.roomId || null,
          next.serviceLocationId || null,
          this.normalizeStatus(next.status),
          next.participantMode === 'multi' ? 'multi' : 'individual',
          next.officeEventId || null,
          next.providerScheduleEventId || null,
          next.clinicalSessionId || null,
          next.packageEntitlementId || null,
          next.cancellationPolicyId || null,
          next.cancelDeadlineAt || null,
          next.cancellationReason || null,
          next.cancellationFeeCents == null ? null : Number(next.cancellationFeeCents),
          recJson,
          next.canceledAt || null,
          next.canceledByUserId || null,
          next.title || null,
          next.notes || null,
          next.updatedByUserId || null,
          Number(id), ...compareParams
        ]
      );
      if (expected && result.affectedRows === 0) throw Object.assign(new Error('This appointment changed while you were editing. Refresh before saving.'), { status: 409 });
    }
    if((patch.status!==undefined&&next.status!==existing.status)||patch.startAt!==undefined&&instant(next.startAt)!==instant(existing.startAt)){
      const {reactivateConfirmedAppointmentClients}=await import('../services/appointmentClientReactivation.service.js');
      await reactivateConfirmedAppointmentClients(id,{executor,actorUserId:patch.updatedByUserId});
    }
    if (patch.status !== undefined || patch.startAt !== undefined || patch.endAt !== undefined) {
      const {reconcileAppointmentEnrollmentStatuses}=await import('../services/clientEnrollmentStatus.service.js');
      await reconcileAppointmentEnrollmentStatuses(id,{db:executor,actorUserId:patch.updatedByUserId || null});
    }
    if (patch.releaseOfficeLink && existing.officeEventId && next.officeEventId == null) {
      await releaseMovedAppointmentOffice(executor,Number(id),existing.officeEventId);
    }
    return this.findById(id, { executor });
  }

  static async listParticipants(appointmentId, { executor = pool } = {}) {
    const [rows] = await executor.execute(
      `SELECT * FROM appointment_participants WHERE appointment_id = ? ORDER BY sort_order ASC, id ASC`,
      [Number(appointmentId)]
    );
    return (rows || []).map((r) => ({
      id: Number(r.id),
      appointmentId: Number(r.appointment_id),
      role: String(r.role || 'client'),
      clientId: r.client_id == null ? null : Number(r.client_id),
      userId: r.user_id == null ? null : Number(r.user_id),
      displayName: r.display_name != null ? String(r.display_name) : null,
      isBillingResponsible: Number(r.is_billing_responsible) === 1,
      receivesReminders: Number(r.receives_reminders) === 1,
      sortOrder: Number(r.sort_order || 0)
    }));
  }

  static async replaceParticipants(appointmentId, participants = [], { executor = pool } = {}) {
    if(executor===pool){const db=await pool.getConnection();try{await db.beginTransaction();const saved=await this.replaceParticipants(appointmentId,participants,{executor:db});await db.commit();return saved;}catch(error){await db.rollback();throw error;}finally{db.release();}}
    const aid = Number(appointmentId);
    const [previous]=await executor.execute('SELECT client_id FROM appointment_participants WHERE appointment_id=?',[aid]);
    const previousIds=new Set(previous.map(row=>Number(row.client_id)));
    await executor.execute(`DELETE FROM appointment_participants WHERE appointment_id = ?`, [aid]);
    let i = 0;
    for (const p of participants || []) {
      const clientId = Number(p.clientId || p.client_id || 0) || null;
      const userId = Number(p.userId || p.user_id || 0) || null;
      if (!clientId && !userId && !String(p.displayName || p.display_name || '').trim()) continue;
      await executor.execute(
        `INSERT INTO appointment_participants (
           appointment_id, role, client_id, user_id, display_name,
           is_billing_responsible, receives_reminders, sort_order
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          aid,
          String(p.role || 'client').slice(0, 32),
          clientId,
          userId,
          p.displayName || p.display_name || null,
          p.isBillingResponsible || p.is_billing_responsible ? 1 : 0,
          p.receivesReminders === false || p.receives_reminders === 0 ? 0 : 1,
          Number(p.sortOrder ?? p.sort_order ?? i)
        ]
      );
      i += 1;
    }
    const [scheduled]=await executor.execute("SELECT created_by_user_id,agency_id,provider_user_id,business_type FROM appointments WHERE id=? AND status IN ('scheduled','confirmed','client_confirmed') AND end_at>UTC_TIMESTAMP()",[aid]);
    if(scheduled.length) {
      const newIds=participants.map(p=>Number(p.clientId||p.client_id||0)).filter(id=>id&&!previousIds.has(id));
      if(newIds.length){const {reactivateConfirmedAppointmentClients}=await import('../services/appointmentClientReactivation.service.js');await reactivateConfirmedAppointmentClients(aid,{executor,clientIds:newIds});}
      for(const clientId of new Set(participants.map(p=>Number(p.clientId || p.client_id || 0)).filter(Boolean))) {
        await resolveClientProviderHolds(executor,{clientId,userId:scheduled[0].created_by_user_id,reason:'PLACED_ON_SCHEDULE'});
        const a=scheduled[0],serviceKind=['learning','tutoring'].includes(a.business_type)?'tutoring':['mental_health','healthcare'].includes(a.business_type)?'counseling':a.business_type;
        if(a.agency_id)await ensureClientService({clientId,agencyId:a.agency_id,providerUserId:a.provider_user_id,serviceKind,userId:a.created_by_user_id},executor);
      }
    }
    return this.listParticipants(aid, { executor });
  }

  static async upsertBilling(appointmentId, billing = {}) {
    const aid = Number(appointmentId);
    const settlementMode = String(billing.settlementMode || billing.settlement_mode || 'self_pay').slice(0, 64);
    const [existing] = await pool.execute(
      `SELECT id FROM appointment_billing WHERE appointment_id = ? LIMIT 1`,
      [aid]
    );
    if (existing?.[0]?.id) {
      await pool.execute(
        `UPDATE appointment_billing SET
           settlement_mode = ?,
           responsible_party_type = ?,
           responsible_client_id = ?,
           amount_cents = ?,
           package_entitlement_id = ?,
           payment_status = ?,
           notes = ?,
           updated_at = CURRENT_TIMESTAMP
         WHERE appointment_id = ?`,
        [
          settlementMode,
          billing.responsiblePartyType || billing.responsible_party_type || null,
          billing.responsibleClientId || billing.responsible_client_id || null,
          billing.amountCents ?? billing.amount_cents ?? null,
          billing.packageEntitlementId || billing.package_entitlement_id || null,
          String(billing.paymentStatus || billing.payment_status || 'none').slice(0, 64),
          billing.notes || null,
          aid
        ]
      );
    } else {
      await pool.execute(
        `INSERT INTO appointment_billing (
           appointment_id, settlement_mode, responsible_party_type, responsible_client_id,
           amount_cents, package_entitlement_id, payment_status, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          aid,
          settlementMode,
          billing.responsiblePartyType || billing.responsible_party_type || null,
          billing.responsibleClientId || billing.responsible_client_id || null,
          billing.amountCents ?? billing.amount_cents ?? null,
          billing.packageEntitlementId || billing.package_entitlement_id || null,
          String(billing.paymentStatus || billing.payment_status || 'none').slice(0, 64),
          billing.notes || null
        ]
      );
    }
    const [rows] = await pool.execute(
      `SELECT * FROM appointment_billing WHERE appointment_id = ? LIMIT 1`,
      [aid]
    );
    const r = rows?.[0];
    if (!r) return null;
    return {
      id: Number(r.id),
      appointmentId: Number(r.appointment_id),
      settlementMode: String(r.settlement_mode),
      responsiblePartyType: r.responsible_party_type,
      responsibleClientId: r.responsible_client_id == null ? null : Number(r.responsible_client_id),
      amountCents: r.amount_cents == null ? null : Number(r.amount_cents),
      packageEntitlementId: r.package_entitlement_id == null ? null : Number(r.package_entitlement_id),
      paymentStatus: String(r.payment_status || 'none'),
      notes: r.notes
    };
  }

  static async getBilling(appointmentId) {
    const [rows] = await pool.execute(
      `SELECT * FROM appointment_billing WHERE appointment_id = ? LIMIT 1`,
      [Number(appointmentId)]
    );
    const r = rows?.[0];
    if (!r) return null;
    return {
      id: Number(r.id),
      appointmentId: Number(r.appointment_id),
      settlementMode: String(r.settlement_mode),
      responsiblePartyType: r.responsible_party_type,
      responsibleClientId: r.responsible_client_id == null ? null : Number(r.responsible_client_id),
      amountCents: r.amount_cents == null ? null : Number(r.amount_cents),
      packageEntitlementId: r.package_entitlement_id == null ? null : Number(r.package_entitlement_id),
      paymentStatus: String(r.payment_status || 'none'),
      notes: r.notes
    };
  }
}

export default Appointment;
