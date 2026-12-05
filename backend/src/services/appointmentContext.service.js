import { withClientSchedulingLock, assertClientNotTerminated } from './clientSchedulingGuard.service.js';
import { assertClientServiceSchedulingActive } from './clientServiceSchedulingGuard.service.js';
import pool from '../config/database.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import clinicalPool from '../config/clinicalDatabase.js';
import Client from '../models/Client.model.js';
import TenantService from '../models/TenantService.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import Appointment from '../models/Appointment.model.js';
import ClinicalSession from '../models/clinical/ClinicalSession.model.js';
import AgencyMedicalServiceCode from '../models/AgencyMedicalServiceCode.model.js';
import AgencyServiceLocation from '../models/AgencyServiceLocation.model.js';
import OfficeLocation from '../models/OfficeLocation.model.js';
import { bindOfficeEventToAppointment } from './officeAppointmentBinding.service.js';
import {
  resolveWithOverflowChain,
  ruleFromMedicalServiceCodeRow
} from './serviceCodeUnits.service.js';

function parseIntId(value) {
  const n = Number(value || 0);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function normalizeTimezone(value) {
  const tz = String(value || '').trim();
  return tz || 'America/New_York';
}

async function lookupBillingContextIdByOfficeEvent({ officeEventId }) {
  const eid = parseIntId(officeEventId);
  if (!eid) return null;
  try {
    const [rows] = await pool.execute(
      `SELECT id
       FROM learning_program_sessions
       WHERE office_event_id = ?
       ORDER BY id DESC
       LIMIT 1`,
      [eid]
    );
    return parseIntId(rows?.[0]?.id);
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') return null;
    throw e;
  }
}

export async function ensureAppointmentContext(input) {
  const event = input.clientId ? null : await OfficeEvent.findById(input.officeEventId);
  return withClientSchedulingLock([input.clientId || event?.client_id], () => ensureLockedAppointmentContext(input));
}
async function ensureLockedAppointmentContext({
  officeEventId,
  agencyId = null,
  clientId = null,
  sourceTimezone = null,
  actorUserId = null,
  syncAppointment = true,
  sessionContext = null
}) {
  const eid = parseIntId(officeEventId);
  if (!eid) {
    return { ok: false, reason: 'invalid_office_event_id', ensured: false };
  }
  const event = await OfficeEvent.findById(eid);
  if (!event) {
    return { ok: false, reason: 'event_not_found', ensured: false };
  }
  if (String(event.status || '').trim().toUpperCase() !== 'BOOKED') {
    return { ok: true, reason: 'not_booked', ensured: false, event };
  }

  const resolvedClientId = parseIntId(clientId) || parseIntId(event.client_id);
  if (!resolvedClientId) {
    return { ok: true, reason: 'missing_client', ensured: false, event };
  }

  const client = await Client.findById(resolvedClientId);
  if (!client) {
    return { ok: false, reason: 'client_not_found', ensured: false, event };
  }

  const eventStart = event.start_at instanceof Date ? event.start_at : new Date(String(event.start_at).replace(' ', 'T') + 'Z');
  if (eventStart >= new Date()) assertClientNotTerminated(client,{allowInactive:true});

  const savedContext = typeof event.session_context_json === 'string' ? JSON.parse(event.session_context_json) : (event.session_context_json || {});
  const resolvedAgencyId = parseIntId(agencyId) || parseIntId(sessionContext?.agencyId)
    || parseIntId(savedContext.agencyId) || parseIntId(client.agency_id);
  if (!resolvedAgencyId) {
    return { ok: false, reason: 'missing_agency', ensured: false, event };
  }
  if(eventStart>=new Date()&&!event.clinical_session_id)await assertClientServiceSchedulingActive({
    agencyId:resolvedAgencyId,providerUserId:event.booked_provider_id||event.assigned_provider_id,clientId:resolvedClientId,
    businessType:['learning','tutoring'].includes(client.client_type)?'learning':null,officeEventId:eid,
    source:savedContext.reservedSessionBookingKey?`reserved_office_session:${savedContext.reservedSessionBookingKey.slice(0,32)}`:null});

  if (Number(client.agency_id) !== resolvedAgencyId) {
    const [memberships] = await pool.execute(
      'SELECT 1 FROM client_agency_assignments WHERE client_id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1',
      [resolvedClientId, resolvedAgencyId]
    );
    if (!memberships.length) throw Object.assign(new Error('Client is not assigned to the booking agency'), { status: 403 });
  }
  let bookingContext = event.session_context_json || {};
  if (typeof bookingContext === 'string') bookingContext = JSON.parse(bookingContext);
  if (sessionContext) {
    bookingContext = { ...bookingContext, ...sessionContext };
    await pool.execute('UPDATE office_events SET session_context_json = ? WHERE id = ?', [JSON.stringify(bookingContext), eid]);
  }
  const boundAppointment = await bindOfficeEventToAppointment({ event, context: bookingContext,
    agencyId: resolvedAgencyId, clientId: resolvedClientId });
  // Room hours may be wider than the visit, especially on older bookings without
  // precise-time metadata. A room refresh must never reschedule its appointment.
  const savedAppointment = boundAppointment || await Appointment.findByOfficeEventId(eid);
  const startAt = savedAppointment?.startAt || bookingContext.sessionStartAt || event.start_at;
  const endAt = savedAppointment?.endAt || bookingContext.sessionEndAt || event.end_at;
  let actualServiceLocationId = parseIntId(event.service_location_id);
  const syncCanonicalAppointment = async (clinicalSessionId = null) => {
    if (!syncAppointment) return;
    const { upsertAppointmentForOfficeBook } = await import('./appointment.service.js');
    const canonical = await upsertAppointmentForOfficeBook({ agencyId: resolvedAgencyId, officeEventId: eid,
      providerUserId: parseIntId(event.booked_provider_id) || parseIntId(event.assigned_provider_id),
      clientId: resolvedClientId, startAt, endAt,
      modality: event.modality, officeLocationId: event.office_location_id, roomId: event.room_id,
      serviceLocationId: actualServiceLocationId,
      makeupForAppointmentId:bookingContext.makeupForAppointmentId ?? null, learningSubjectKey:bookingContext.learningSubjectKey ?? null, tenantServiceId: parseIntId(bookingContext.tenantServiceId), packageEntitlementId: parseIntId(bookingContext.packageEntitlementId),
      serviceCode: event.service_code, notificationMode: bookingContext.notificationMode, customReminders: bookingContext.customReminders, sendBookingNotice: bookingContext.sendBookingNotice, notes: bookingContext.schedulingNotes,
      clinicalSessionId, actorUserId, billing: bookingContext.billing || null, strict: true, preserveParticipants: !!boundAppointment,
      othersPresentNames: bookingContext.othersPresentNames, deferScheduleNotice: bookingContext.deferScheduleNotice === true });
    if (clinicalSessionId && ['self_pay_only', 'package'].includes(canonical?.billing?.settlementMode)) {
      await clinicalPool.execute("UPDATE clinical_sessions SET claim_blocked_reason = 'SELF_PAY_ONLY: Insurance claims are disabled for this appointment' WHERE id = ? AND agency_id = ?", [clinicalSessionId, resolvedAgencyId]);
    }
  };
  const packageService = bookingContext.packageEntitlementId && bookingContext.tenantServiceId
    ? await TenantService.findById(bookingContext.tenantServiceId, resolvedAgencyId) : null;
  const clinicalPackage = ['mental_health', 'healthcare'].includes(packageService?.businessType);
  if ((bookingContext.packageEntitlementId && !clinicalPackage) || !['clinical', 'school'].includes(String(client.client_type || '').trim().toLowerCase())) {
    const billingContextId = await lookupBillingContextIdByOfficeEvent({ officeEventId: eid });
    const updatedEvent = await OfficeEvent.setContextLinkage({
      eventId: eid,
      clientId: resolvedClientId,
      clinicalSessionId: null,
      noteContextId: null,
      billingContextId: billingContextId || parseIntId(event.billing_context_id) || null
    });
    await syncCanonicalAppointment();
    return {
      ok: true,
      reason: 'non_clinical_client',
      ensured: false,
      event: updatedEvent,
      context: {
        clinicalSessionId: null,
        noteContextId: null,
        billingContextId: billingContextId || null
      }
    };
  }

  let session = null;
  const office = event.office_location_id ? await OfficeLocation.findById(event.office_location_id) : null;
  try {
    session = await ClinicalSession.upsert({
      agencyId: resolvedAgencyId,
      clientId: resolvedClientId,
      officeEventId: eid,
      providerUserId: parseIntId(event.booked_provider_id) || parseIntId(event.assigned_provider_id) || null,
      sourceTimezone: normalizeTimezone(office?.timezone || sourceTimezone),
      scheduledStartAt: startAt || null,
      scheduledEndAt: endAt || null,
      metadataJson: null,
      createdByUserId: parseIntId(actorUserId)
    });
  } catch (e) {
    if (e?.code === 'ER_NO_SUCH_TABLE') {
      throw Object.assign(new Error('Clinical database migrations are required before this booking can be linked.'), { status: 409, officeEventId: eid });
    }
    throw e;
  }

  const clinicalSessionId = parseIntId(session?.id);
  const noteContextId = clinicalSessionId;
  const billingContextId =
    (await lookupBillingContextIdByOfficeEvent({ officeEventId: eid })) ||
    parseIntId(event.billing_context_id) ||
    clinicalSessionId;

  // Apply service code / location / units onto the encounter when medical codes exist.
  try {
    const serviceCode = String(event.service_code || '').trim().toUpperCase() || null;
    const startMs = startAt ? parseUtcDate(startAt)?.getTime() : 0;
    const endMs = endAt ? parseUtcDate(endAt)?.getTime() : 0;
    const durationMinutes =
      startMs && endMs && endMs > startMs ? Math.round((endMs - startMs) / 60000) : null;
    const officeLocationId = parseIntId(event.office_location_id);
    let serviceLocationId = parseIntId(event.service_location_id);

    let placeOfService = null;
    let billingOfficeLocationId = officeLocationId;

    // Client chart defaults (Assignments tab) fill gaps when the booking didn't pick POS/location.
    // Prefer per-tenant membership defaults for the encounter agency, then fall back to clients.*.
    if (resolvedClientId && (!serviceLocationId || !placeOfService || !billingOfficeLocationId)) {
      try {
        if (resolvedAgencyId) {
          const [mRows] = await pool.execute(
            `SELECT default_office_location_id, default_place_of_service, default_service_location_id
             FROM client_agency_assignments
             WHERE client_id = ? AND agency_id = ? AND is_active = TRUE
             LIMIT 1`,
            [resolvedClientId, resolvedAgencyId]
          );
          const m = mRows?.[0] || null;
          if (m) {
            if (!serviceLocationId) serviceLocationId = parseIntId(m.default_service_location_id);
            if (!placeOfService) {
              placeOfService = String(m.default_place_of_service || '').trim() || null;
            }
            if (!billingOfficeLocationId) {
              billingOfficeLocationId = parseIntId(m.default_office_location_id) || null;
            }
          }
        }
      } catch {
        // Columns may not exist until migration 1324; ignore.
      }
      try {
        const [cRows] = await pool.execute(
          `SELECT default_office_location_id, default_place_of_service, default_service_location_id
           FROM clients WHERE id = ? LIMIT 1`,
          [resolvedClientId]
        );
        const c = cRows?.[0] || null;
        if (c) {
          if (!serviceLocationId) serviceLocationId = parseIntId(c.default_service_location_id);
          if (!placeOfService) {
            placeOfService = String(c.default_place_of_service || '').trim() || null;
          }
          if (!billingOfficeLocationId) {
            billingOfficeLocationId = parseIntId(c.default_office_location_id) || null;
          }
        }
      } catch {
        // Columns may not exist until migration 1309; ignore.
      }
    }

    if (serviceLocationId) {
      const loc = await AgencyServiceLocation.findById(serviceLocationId);
      if (loc && Number(loc.agency_id) === resolvedAgencyId) {
        actualServiceLocationId = serviceLocationId;
        placeOfService = loc.place_of_service || placeOfService || null;
        billingOfficeLocationId = parseIntId(loc.billing_office_location_id) || billingOfficeLocationId || officeLocationId;
      }
    }
    if (!placeOfService && officeLocationId) {
      const office = await OfficeLocation.findById(officeLocationId);
      placeOfService = office?.default_place_of_service || null;
    }
    if (!billingOfficeLocationId) billingOfficeLocationId = officeLocationId;

    let effectiveCode = serviceCode;
    let billedUnits = null;
    let claimBlocked = null;
    if (serviceCode && durationMinutes) {
      const row = await AgencyMedicalServiceCode.findByAgencyAndCode(resolvedAgencyId, serviceCode);
      if (row) {
        const primary = ruleFromMedicalServiceCodeRow(row);
        const all = await AgencyMedicalServiceCode.listByAgency(resolvedAgencyId);
        const byCode = new Map(all.map((c) => [String(c.service_code).toUpperCase(), c]));
        const resolution = resolveWithOverflowChain(durationMinutes, primary, (code) => {
          const hit = byCode.get(String(code).toUpperCase());
          return hit ? ruleFromMedicalServiceCodeRow(hit) : null;
        });
        effectiveCode = resolution.effectiveServiceCode || serviceCode;
        billedUnits = resolution.claimable ? resolution.units : null;
        claimBlocked = resolution.claimable ? null : resolution.reason;
        placeOfService = placeOfService || primary.defaultPlaceOfService || null;
      }
    }

    if (clinicalSessionId) {
      await clinicalPool.execute(
        `UPDATE clinical_sessions SET
           service_code = COALESCE(?, service_code),
           effective_service_code = IF(JSON_EXTRACT(metadata_json, '$.actualTreatmentTime') IS NULL, COALESCE(?, effective_service_code), effective_service_code),
           service_location_id = COALESCE(?, service_location_id),
           billing_office_location_id = COALESCE(?, billing_office_location_id),
           place_of_service = COALESCE(?, place_of_service),
           duration_minutes = IF(JSON_EXTRACT(metadata_json, '$.actualTreatmentTime') IS NULL, COALESCE(?, duration_minutes), duration_minutes),
           billed_units = IF(JSON_EXTRACT(metadata_json, '$.actualTreatmentTime') IS NULL, COALESCE(?, billed_units), billed_units),
           claim_blocked_reason = CASE WHEN encounter_status IN ('no_show', 'cancelled', 'canceled', 'voided', 'rescheduled')
             OR JSON_EXTRACT(metadata_json, '$.actualTreatmentTime') IS NOT NULL OR claim_blocked_reason LIKE 'SELF_PAY_ONLY:%' THEN claim_blocked_reason ELSE ? END,
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          serviceCode,
          effectiveCode,
          serviceLocationId,
          billingOfficeLocationId,
          placeOfService,
          durationMinutes,
          billedUnits,
          claimBlocked,
          clinicalSessionId
        ]
      );
    }
  } catch (e) {
    throw Object.assign(new Error('The office is booked, but its clinical billing context could not be synchronized.'),
      { status: 409, code: 'CLINICAL_CONTEXT_SYNC_REQUIRED', officeEventId: eid, cause: e });
  }

  const secondaryGroupClient = !syncAppointment && event.client_id && Number(event.client_id) !== Number(resolvedClientId);
  const updatedEvent = secondaryGroupClient ? event : await OfficeEvent.setContextLinkage({
    eventId: eid,
    clientId: resolvedClientId,
    clinicalSessionId,
    noteContextId,
    billingContextId
  });

  await syncCanonicalAppointment(clinicalSessionId);
  const { reconcileClientEnrollmentStatus } = await import('./clientEnrollmentStatus.service.js');
  await reconcileClientEnrollmentStatus({clientId:resolvedClientId,agencyId:resolvedAgencyId,actorUserId});

  return {
    ok: true,
    ensured: true,
    reason: 'ensured',
    event: updatedEvent,
    context: {
      clinicalSessionId,
      noteContextId,
      billingContextId
    }
  };
}
