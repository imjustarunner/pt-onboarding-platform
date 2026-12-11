import { isOfficeAutomaticApproval, officeAutomaticScope } from '../services/officeAutomaticApprovalIdentity.js';
import { reviewBookingConflicts } from '../services/bookingConflictReview.service.js';
import { officeSessionGapSql } from '../utils/officeSessionGap.js';
import { officeOccupancy } from '../utils/officeRoomOccupancy.js';
import { isAvailableOfficeRelease } from '../utils/officeClientCancellation.js';
import { randomUUID } from 'node:crypto';
import { roomBlockForSession, sessionWindowInRoom } from '../utils/officeSessionWindow.js';
import { approvePreciseOfficeSessions } from '../services/preciseOfficeSession.service.js';
import { assertAppointmentClients } from '../services/appointmentClinicalLink.service.js';
import { resolvePolicyRuleForServiceCode } from '../services/billingPolicy.service.js';
import { clinicalBookingContextIssue } from '../services/clientServiceContext.service.js';
import { queueOfficeEventGoogleSync } from '../services/providerAssignmentGoogleSync.service.js';
import { schedulingResponseForUser } from '../services/schedulingBillingAccess.service.js';
import { bookSessionInOwnedOffice, reviewOwnedOfficeRoom, findOwnedOfficeSessionReservation } from '../services/ownedOfficeSession.service.js';
import {bookImmediateTutoringOffice} from '../services/immediateTutoringOffice.service.js';
import { queueOwnedOfficeSession, existingOwnedOfficeSessionJob } from '../services/ownedOfficeSessionJobs.service.js';
import { normalizeCustomSessionReminders, validateCustomReminderChannels } from '../services/appointmentNotificationCustomization.service.js';
import { runOfficeDecision } from './officeApprovalWorkflow.controller.js';
import { bookingServiceDuration } from '../utils/bookingServiceDuration.js';
import { requireClientSessionBooking } from '../services/clientSessionBookingRollout.service.js';
import { tutoringSessionPriceBilling } from '../services/tutoringSessionPrice.service.js';
import { resolveOfficeSessionAgency } from '../services/officeSessionAgency.service.js';
import { activeOfficeProviderSql } from '../utils/officeProviderEligibility.js';
import {indexPendingRoomRequest,pendingBookingOccurrences} from '../utils/officePendingRequests.js';
import {listPendingOfficeBookingRequests as readPendingOfficeBookingRequests} from '../services/pendingOfficeBookingRequests.service.js';
import {readPreferredRooms} from '../services/officeRequestPreferences.service.js';
import { withClientSchedulingLock } from '../services/clientSchedulingGuard.service.js';
import { findBookableOfficeRooms, roomCategory } from '../services/officeRoomAllocation.service.js';
import {officeAvailabilityWindows} from '../services/officeAvailabilityWindow.service.js';
import { reviewGroupSupervisionOverlap } from '../services/appointmentConflict.service.js';
import { confirmSameDayServiceWarnings } from '../services/sameDayServiceWarning.service.js';
import { expandAppointmentRecurrence } from '../utils/appointmentRecurrence.js';
import { rescheduleStandingAssignment, rescheduleOfficeEvent } from './officeSlotActions.controller.js';
import { attachOfficeSchedulingPolicies } from '../services/officeSchedulingPolicy.service.js';
import { utcToZonedMysqlWall as officePolicyLocalWall } from '../utils/officeEventDateTime.util.js';
import { officePlanHasClient, withinOfficeRecordWindow } from '../utils/officeRecordWindow.js';
import { officeBookingAgencyId } from '../utils/officeBookingAgency.js';
import {officeBookingNeedsSession} from '../utils/officeBookingSessionLink.js';
import { bookOfficeForAppointmentRequest } from '../services/officeAppointmentBinding.service.js';
import pool from '../config/database.js';
import {externalMeetingPolicy} from '../services/appointmentExternalMeeting.service.js';
import OfficeLocation from '../models/OfficeLocation.model.js';
import OfficeLocationAgency from '../models/OfficeLocationAgency.model.js';
import OfficeRoom from '../models/OfficeRoom.model.js';
import OfficeRoomRequest from '../models/OfficeRoomRequest.model.js';
import OfficeRoomAssignment from '../models/OfficeRoomAssignment.model.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import OfficeStandingAssignment from '../models/OfficeStandingAssignment.model.js';
import OfficeBookingPlan from '../models/OfficeBookingPlan.model.js';
import OfficeBookingRequest from '../models/OfficeBookingRequest.model.js';
import ProviderVirtualSlotAvailability from '../models/ProviderVirtualSlotAvailability.model.js';
import AdminAuditLog from '../models/AdminAuditLog.model.js';
import User from '../models/User.model.js';
import UserComplianceDocument from '../models/UserComplianceDocument.model.js';
import OfficeScheduleMaterializer, {
  shouldBookOnDate,
  isAssignmentActiveOnDate
} from '../services/officeScheduleMaterializer.service.js';
import GoogleCalendarService from '../services/googleCalendar.service.js';
import {
  refreshLocationBookingsFromEhr,
  getEhrSyncHealth,
  auditIcsCoverageForLocation,
  auditIcsCoverageAllLocations,
  ICS_COVERAGE_WINDOW_DAYS
} from '../services/officeScheduleEhrSync.service.js';
import { getSchedulingBookingMetadata, validateSchedulingSelection } from '../services/schedulingTaxonomy.service.js';
import { ensureAppointmentContext } from '../services/appointmentContext.service.js';
import AgencyMedicalServiceCode from '../models/AgencyMedicalServiceCode.model.js';
import AgencyServiceLocation from '../models/AgencyServiceLocation.model.js';
import TenantService from '../models/TenantService.model.js';
import {
  ensureAgencyMedicalBillingDefaults,
  filterCodesForProviderTier,
  parseAllowedCredentialTiers
} from '../services/medicalBillingDefaults.service.js';
import { ensureTenantServiceSuitesForAgency } from '../services/tenantServiceSuiteDefaults.service.js';
import { createNotificationAndDispatch } from '../services/notificationDispatcher.service.js';
import { OfficeScheduleWatchdogService } from '../services/officeScheduleWatchdog.service.js';
import { validateOfficeSlotSeries, generateOccurrenceDates, recurrenceLabel as officeRecurrenceLabel, normalizeOfficeRequestRecurrence } from '../services/officeSlotSeries.service.js';
import {
  ALL_RECURRENCE_FREQUENCIES,
  RECURRING_FREQUENCIES,
  normalizeRecurrenceFrequency,
  stepDaysForRecurrence,
  recurrenceLabel as sharedRecurrenceLabel,
  generateOccurrenceDates as sharedGenerateOccurrenceDates,
  isRecurringFrequency
} from '../utils/scheduleRecurrence.js';
import {
  materializeOfficeWeeks,
  assignOneTimeOfficeBlock,
  assignRecurringOfficeBlock,
  upsertBookingPlanAndMaterialize
} from '../services/officeAssignmentOrchestrator.service.js';
import {
  scanIntegrityIssues,
  autoResolveIntegrityIssues
} from '../services/officeScheduleIntegrity.service.js';
import { hasPendingSoftHoldAt } from '../services/officeRequestSoftHold.service.js';
import {
  mysqlDateTimeForDateHour as mysqlDateTimeForDateHourZoned,
  parseUtcDate
} from '../utils/officeEventDateTime.util.js';
import { utcDateToZonedParts, clientScheduleInstantToUtcMysql, utcMysqlToIso } from '../utils/zonedWallTime.util.js';

const canManageSchedule = (role) =>
  role === 'clinical_practice_assistant' || role === 'provider_plus' || role === 'admin' || role === 'super_admin' || role === 'superadmin' || role === 'support' || role === 'staff';

const DELETE_EVENT_REQUEST_TYPE = 'DELETE_EVENT';
const DROP_ASSIGNMENT_REQUEST_TYPE = 'DROP_ASSIGNMENT';

function parseSlotEndHour(startAt, endAt, tz) {
  // Prefer office-zone wall clock (UTC storage) over raw DATETIME digits.
  const startWh = weekdayHourInTz(startAt, tz) || weekdayHourFromSqlDateTime(startAt);
  const endWh = weekdayHourInTz(endAt, tz) || weekdayHourFromSqlDateTime(endAt);
  if (!startWh) return null;
  const startHour = Number(startWh.hour);
  let endHour = endWh ? Number(endWh.hour) : startHour + 1;
  if (endHour <= startHour) endHour = startHour + 1;
  const date = startWh.date || parseSlotDateHour(startAt, tz)?.date || null;
  return { date, startHour, endHour };
}

function parseJsonSafely(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(String(value));
  } catch {
    return null;
  }
}

async function resolveAuditAgencyIdForOffice(officeLocationId, actorUserId) {
  const officeAgencies = await OfficeLocationAgency.listAgenciesForOffice(officeLocationId);
  const officeAgencyId = Number(officeAgencies?.[0]?.id || 0) || null;
  if (officeAgencyId) return officeAgencyId;
  const actorAgencies = await User.getAgencies(actorUserId);
  return Number(actorAgencies?.[0]?.id || 0) || null;
}

function bookingSelectionFromBody(body = {}) {
  const rawAddons = body?.addonServiceCodes ?? body?.addon_service_codes ?? null;
  const addonServiceCodes = Array.isArray(rawAddons)
    ? rawAddons.map((c) => String(c || '').toUpperCase().trim()).filter(Boolean)
    : [];
  return {
    appointmentTypeCode: body?.appointmentTypeCode || body?.appointment_type_code || null,
    appointmentSubtypeCode: body?.appointmentSubtypeCode || body?.appointment_subtype_code || null,
    serviceCode: body?.serviceCode || body?.service_code || null,
    addonServiceCodes,
    modality: body?.modality || null,
    serviceLocationId: Number(body?.serviceLocationId || body?.service_location_id || 0) || null
  };
}

// A room request retains the selected service's own scheduling eligibility.
// Clinical services still require their reviewed clinical transition; academic
// tutoring checks the active tutoring assignment in this exact agency instead.
function requireOfficeSessionBooking(agencyId, providerId, serviceCode, actorUserId = null) {
  return String(serviceCode || '').trim().toUpperCase() === 'TUTORING'
    ? requireClientSessionBooking(agencyId, providerId, undefined, {businessType:'tutoring'})
    : requireClientSessionBooking(agencyId, providerId, undefined, { actorUserId });
}

async function resolveOfficeClientSelection(selection, agencyId, tenantServiceId, clientId) {
  if (!clientId || !tenantServiceId) return selection;
  const service = await TenantService.findById(tenantServiceId, agencyId);
  if (!service || service.isActive === false) throw Object.assign(new Error('Choose an active service in this organization.'), {status:400});
  if (service.businessType !== 'tutoring') return selection;
  if (service.serviceCode !== 'TUTORING' || (selection.serviceCode && String(selection.serviceCode).trim().toUpperCase() !== 'TUTORING'))
    throw Object.assign(new Error('The selected tutoring service does not match this office request.'), {status:400});
  // The academic form sends its configured service ID instead of clinical-only
  // taxonomy fields. A client-linked tutoring request is a session, not an opening.
  return {...selection,appointmentTypeCode:'SESSION',serviceCode:'TUTORING'};
}

async function resolvePolicyAgencyForProvider({ providerId, fallbackActorUserId = null }) {
  const agencies = await User.getAgencies(providerId);
  const primary = Number(agencies?.[0]?.id || 0) || null;
  if (primary) return primary;
  if (fallbackActorUserId) {
    const actorAgencies = await User.getAgencies(fallbackActorUserId);
    return Number(actorAgencies?.[0]?.id || 0) || null;
  }
  return null;
}

async function resolveProviderTimeZone({ providerId, fallbackTimeZone }) {
  const fallback = isValidTimeZone(fallbackTimeZone) ? String(fallbackTimeZone) : 'America/New_York';
  const pid = Number(providerId || 0);
  if (!pid) return fallback;
  try {
    const [cols] = await pool.execute(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'users'
         AND COLUMN_NAME IN ('timezone', 'time_zone', 'preferred_timezone', 'availability_timezone')`
    );
    const candidates = (cols || []).map((r) => String(r.COLUMN_NAME || '').trim()).filter(Boolean);
    if (!candidates.length) return fallback;
    const selectExpr = candidates.map((c) => `\`${c}\``).join(', ');
    const [rows] = await pool.execute(`SELECT ${selectExpr} FROM users WHERE id = ? LIMIT 1`, [pid]);
    const row = rows?.[0] || null;
    if (!row) return fallback;
    for (const c of candidates) {
      const v = String(row[c] || '').trim();
      if (isValidTimeZone(v)) return v;
    }
  } catch {
    // fallback below
  }
  return fallback;
}

function formatClinicianName(firstName, lastName) {
  const li = (lastName || '').trim().slice(0, 1);
  const ln = li ? `${li}.` : '';
  return `${firstName || ''} ${ln}`.trim();
}

function formatFullName(firstName, lastName) {
  const f = String(firstName || '').trim();
  const l = String(lastName || '').trim();
  return `${f} ${l}`.trim();
}

function toDisplayStatus({ status, slotState }) {
  const st = String(status || '').trim().toUpperCase();
  const ss = String(slotState || '').trim().toUpperCase();
  if (st === 'BOOKED' || ss === 'ASSIGNED_BOOKED') return 'BOOKED';
  if (ss === 'ASSIGNED_TEMPORARY') return 'AVAILABLE';
  if (st === 'RELEASED' || ss === 'ASSIGNED_AVAILABLE') return 'AVAILABLE';
  if (st === 'CANCELLED') return 'CANCELED';
  return 'UNKNOWN';
}

function defaultAppointmentTypeForSlot({ status, slotState }) {
  const displayStatus = toDisplayStatus({ status, slotState });
  if (displayStatus === 'BOOKED') return 'SESSION';
  if (displayStatus === 'AVAILABLE') return 'AVAILABLE_SLOT';
  return 'EVENT';
}

function localYmdInTz(dateLike, timeZone) {
  try {
    const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
    if (Number.isNaN(d.getTime())) return '';
    // en-CA yields YYYY-MM-DD
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  } catch {
    return '';
  }
}

function isValidTimeZone(tz) {
  const s = String(tz || '').trim();
  if (!s) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: s }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function parseMySqlDateTimeParts(value) {
  const raw = String(value || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  return {
    year: Number(m[1]),
    month: Number(m[2]),
    day: Number(m[3]),
    hour: Number(m[4]),
    minute: Number(m[5]),
    second: Number(m[6] || 0)
  };
}

function getTimeZoneOffsetMs(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  const parts = dtf.formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const asUtc = new Date(Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second)
  ));
  return date.getTime() - asUtc.getTime();
}

function zonedWallTimeToUtc({ year, month, day, hour, minute, second = 0, timeZone }) {
  const tz = isValidTimeZone(timeZone) ? String(timeZone) : 'America/New_York';
  let guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  for (let i = 0; i < 2; i += 1) {
    const offset = getTimeZoneOffsetMs(guess, tz);
    guess = new Date(Date.UTC(year, month - 1, day, hour, minute, second) + offset);
  }
  return guess;
}

function utcMsForWallMySqlDateTime(value, timeZone) {
  const p = parseMySqlDateTimeParts(value);
  if (!p) return NaN;
  return zonedWallTimeToUtc({ ...p, timeZone }).getTime();
}

function intervalsOverlap(startA, endA, startB, endB) {
  return Number.isFinite(startA) && Number.isFinite(endA) && Number.isFinite(startB) && Number.isFinite(endB) &&
    endA > startB && startA < endB;
}

function mysqlDateTimeForDateHour(dateStr, hour24, timeZone = 'America/Denver') {
  return mysqlDateTimeForDateHourZoned(dateStr, hour24, timeZone);
}

function normalizeMysqlDateTime(value) {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(raw)) return raw.slice(0, 19);
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 19).replace('T', ' ');
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 19).replace('T', ' ');
}

function parseSlotDateHour(value, timeZone = null) {
  if (!value) return null;
  if (timeZone) {
    const d = value instanceof Date ? value : parseUtcDate(value);
    const parts = d ? utcDateToZonedParts(d, timeZone) : null;
    if (parts) {
      const pad = (n) => String(n).padStart(2, '0');
      return {
        date: `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`,
        hour: parts.hour
      };
    }
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      date: value.toISOString().slice(0, 10),
      hour: value.getUTCHours()
    };
  }
  const raw = String(value).trim();
  const m = raw.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2})/);
  if (!m) return null;
  const hour = Number(m[2]);
  if (!Number.isInteger(hour)) return null;
  return { date: m[1], hour };
}

function timeMs(value) {
  if (!value) return NaN;
  if (value instanceof Date) return value.getTime();
  const raw = String(value).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const d = Number(m[3]);
    const hh = Number(m[4]);
    const mm = Number(m[5]);
    const ss = Number(m[6]);
    return Date.UTC(y, mo, d, hh, mm, ss);
  }
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : NaN;
}

function normalizeYmd(value) {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return value.toISOString().slice(0, 10);
  }
  const m = String(value || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const parsed = new Date(String(value || '').trim());
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function dayDiffYmd(startYmd, endYmd) {
  const s = normalizeYmd(startYmd);
  const e = normalizeYmd(endYmd);
  if (!s || !e) return NaN;
  const sm = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const em = e.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sm || !em) return NaN;
  const sMs = Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]));
  const eMs = Date.UTC(Number(em[1]), Number(em[2]) - 1, Number(em[3]));
  return Math.floor((eMs - sMs) / 86400000);
}

function recurrenceMatchesDate({ recurrence, occurrenceCount, startDateYmd, targetDateYmd }) {
  const freq = normalizeRecurrenceFrequency(recurrence);
  const count = Math.max(1, Number(occurrenceCount || 1));
  const dates = sharedGenerateOccurrenceDates({
    startDate: startDateYmd,
    recurrence: freq,
    occurrenceCount: count
  });
  const target = normalizeYmd(targetDateYmd);
  return dates.includes(target);
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function weekdayHourInTz(dateLike, timeZone) {
  const d = dateLike instanceof Date ? dateLike : (parseUtcDate(dateLike) || new Date(dateLike));
  if (!d || Number.isNaN(d.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'long',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false
    }).formatToParts(d);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const weekday = map.weekday || '';
    const hour = parseInt(map.hour || '', 10);
    const normalizedHour = hour === 24 ? 0 : hour;
    const idx = WEEKDAY_NAMES.indexOf(weekday);
    if (idx < 0 || !Number.isInteger(normalizedHour)) return null;
    const date = map.year && map.month && map.day
      ? `${map.year}-${String(map.month).padStart(2, '0')}-${String(map.day).padStart(2, '0')}`
      : null;
    return { weekdayName: weekday, weekdayIndex: idx, hour: normalizedHour, date };
  } catch {
    return null;
  }
}

export async function isRoomOpenAt({ officeLocationId, roomId, startAt, endAt, officeTimeZone }) {
  // Block on BOOKED/ASSIGNED_BOOKED events and company holds. RELEASED and CANCELLED do not block.
  const [eventRows] = await pool.execute(
    `SELECT 1
     FROM office_events e
     WHERE room_id = ?
       AND start_at < ?
       AND end_at > ?
       AND (status IS NULL OR UPPER(status) <> 'CANCELLED')
       AND (
         UPPER(COALESCE(status, '')) = 'BOOKED'
         OR UPPER(COALESCE(slot_state, '')) IN ('ASSIGNED_BOOKED', 'COMPANY_HOLD')
         OR ${officeSessionGapSql()}
       )
     LIMIT 1`,
    [roomId, endAt, startAt]
  );
  if (eventRows?.[0]) return false;

  // If a legacy assignment overlaps, treat as not open.
  const [assignRows] = await pool.execute(
    `SELECT 1
     FROM office_room_assignments
     WHERE room_id = ?
       AND start_at < ?
       AND (end_at IS NULL OR end_at > ?)
     LIMIT 1`,
    [roomId, endAt, startAt]
  );
  if (assignRows?.[0]) return false;

  // A standing assignment remains reserved unless the dated occurrence was explicitly released.
  const wh = weekdayHourInTz(startAt, officeTimeZone || 'America/New_York') || weekdayHourFromSqlDateTime(startAt);
  if (wh) {
    const parsedEnd = parseSlotEndHour(startAt, endAt, officeTimeZone || 'America/New_York');
    for (let hour = Number(wh.hour); hour < (parsedEnd?.endHour || Number(wh.hour) + 1); hour++) {
      const standing = await OfficeStandingAssignment.listActiveAtDate({ officeLocationId, roomId, date: wh.date, hour });
      if (standing.length) {
        const slotStart = mysqlDateTimeForDateHour(wh.date, hour, officeTimeZone);
        const released = await OfficeEvent.findByRoomAndStart(roomId, slotStart);
        if (!isAvailableOfficeRelease(released) || standing.some(owner => Number(owner.id) !== Number(released.standing_assignment_id))) return false;
      }
    }

    // Soft hold: pending office request for this room+weekday+hour blocks kiosk/same-day book.
    const startHour = Number(wh.hour);
    const endParsed = parseSlotEndHour(startAt, endAt, officeTimeZone || 'America/New_York');
    const endHour = endParsed?.endHour || (startHour + 1);
    const softHeld = await hasPendingSoftHoldAt({
      officeLocationId,
      roomId,
      weekdayIndex: wh.weekdayIndex,
      date: wh.date, timeZone: officeTimeZone || 'America/Denver',
      startHour,
      endHour
    });
    if (softHeld) return false;
  }

  return true;
}

function weekdayHourFromSqlDateTime(value) {
  const p = parseSlotDateHour(value);
  if (!p) return null;
  const ymd = String(p.date || '').slice(0, 10);
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const weekdayIndex = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return {
    date: ymd,
    weekdayIndex,
    weekdayName: WEEKDAY_NAMES[weekdayIndex] || String(weekdayIndex),
    hour: Number(p.hour)
  };
}

function addHoursToMysqlDateTime(value, hours) {
  const normalized = normalizeMysqlDateTime(value);
  if (!normalized) return '';
  const ms = timeMs(normalized);
  if (!Number.isFinite(ms)) return normalized;
  return new Date(ms + Number(hours || 0) * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
}

function eventProviderSummary(e = {}) {
  const booked = formatFullName(e.booked_provider_first_name, e.booked_provider_last_name);
  const assigned = formatFullName(e.assigned_provider_first_name, e.assigned_provider_last_name);
  const standing = formatFullName(e.standing_provider_first_name, e.standing_provider_last_name);
  return booked || assigned || standing || null;
}

function eventContextRow(e = {}) {
  return {
    id: Number(e.id || 0) || null,
    officeLocationId: Number(e.office_location_id || 0) || null,
    roomId: Number(e.room_id || 0) || null,
    roomName: e.room_name || null,
    roomNumber: e.room_number || null,
    roomLabel: e.room_label || e.room_name || null,
    startAt: normalizeMysqlDateTime(e.start_at) || String(e.start_at || ''),
    endAt: normalizeMysqlDateTime(e.end_at) || String(e.end_at || ''),
    status: String(e.status || '').toUpperCase() || null,
    slotState: String(e.slot_state || '').toUpperCase() || null,
    roomOccupancy: Number(e.office_gap_blocked) ? 'occupied' : officeOccupancy(e),
    standingAssignmentId: Number(e.standing_assignment_id || 0) || null,
    bookingPlanId: Number(e.booking_plan_id || 0) || null,
    assignedProviderId: Number(e.assigned_provider_id || e.standing_assignment_provider_id || 0) || null,
    bookedProviderId: Number(e.booked_provider_id || 0) || null,
    providerName: eventProviderSummary(e),
    appointmentType: String(e.appointment_type_code || '').toUpperCase() || null,
    appointmentSubtype: String(e.appointment_subtype_code || '').toUpperCase() || null,
    serviceCode: String(e.service_code || '').toUpperCase() || null,
    modality: String(e.modality || '').toUpperCase() || null,
    clientId: Number(e.client_id || 0) || null
  };
}

function recurrenceLabelForRequest(row = {}) {
  return sharedRecurrenceLabel(row.recurrence || 'ONCE');
}

function occurrencePreviewForRequest(row = {}) {
  const recurrence = normalizeRecurrenceFrequency(row.recurrence || 'ONCE');
  const startYmd = normalizeYmd(row.start_at);
  const count = Math.max(1, Math.min(12, Number(row.booked_occurrence_count || (recurrence === 'ONCE' ? 1 : 6))));
  if (!startYmd) return [];
  return sharedGenerateOccurrenceDates({
    startDate: startYmd,
    recurrence,
    occurrenceCount: count
  });
}

async function buildRoomTimelineContext({ officeLocationId, roomId, startAt, endAt }) {
  if (!officeLocationId || !roomId || !startAt || !endAt) {
    return { events: [], sameSlotBlockers: [], previous: null, next: null };
  }
  const windowStart = addHoursToMysqlDateTime(startAt, -3);
  const windowEnd = addHoursToMysqlDateTime(endAt, 3);
  const events = await OfficeEvent.listForOfficeWindow({
    officeLocationId,
    startAt: windowStart,
    endAt: windowEnd
  });
  const sameRoom = (events || [])
    .filter((e) => Number(e.room_id) === Number(roomId))
    .map(eventContextRow)
    .sort((a, b) => String(a.startAt).localeCompare(String(b.startAt)) || Number(a.id || 0) - Number(b.id || 0));
  const requestStartMs = timeMs(startAt);
  const requestEndMs = timeMs(endAt);
  const sameSlotBlockers = sameRoom.filter((e) =>
    String(e.status || '').toUpperCase() !== 'CANCELLED'
    && intervalsOverlap(timeMs(e.startAt), timeMs(e.endAt), requestStartMs, requestEndMs)
  );
  const previous = [...sameRoom].reverse().find((e) => timeMs(e.endAt) <= requestStartMs) || null;
  const next = sameRoom.find((e) => timeMs(e.startAt) >= requestEndMs) || null;
  return { events: sameRoom, sameSlotBlockers, previous, next };
}

async function buildProviderBookingContext({ providerId, officeLocationId, startAt, endAt }) {
  const pid = Number(providerId || 0);
  if (!pid || !startAt || !endAt) return { sameTimeEvents: [], nearbyEvents: [], activeAssignments: [] };
  const windowStart = addHoursToMysqlDateTime(startAt, -3);
  const windowEnd = addHoursToMysqlDateTime(endAt, 3);
  const [events] = await pool.execute(
    `SELECT
       e.*,
       r.name AS room_name,
       r.room_number,
       r.label AS room_label,
       bu.first_name AS booked_provider_first_name,
       bu.last_name AS booked_provider_last_name,
       au.first_name AS assigned_provider_first_name,
       au.last_name AS assigned_provider_last_name,
       sa.provider_id AS standing_assignment_provider_id,
       su.first_name AS standing_provider_first_name,
       su.last_name AS standing_provider_last_name
     FROM office_events e
     JOIN office_rooms r ON r.id = e.room_id
     LEFT JOIN users bu ON bu.id = e.booked_provider_id
     LEFT JOIN users au ON au.id = e.assigned_provider_id
     LEFT JOIN office_standing_assignments sa ON sa.id = e.standing_assignment_id
     LEFT JOIN users su ON su.id = sa.provider_id
     WHERE e.start_at < ?
       AND e.end_at > ?
       AND (e.status IS NULL OR UPPER(e.status) <> 'CANCELLED')
       AND (
         e.booked_provider_id = ?
         OR e.assigned_provider_id = ?
         OR sa.provider_id = ?
       )
     ORDER BY e.start_at ASC, r.sort_order ASC, r.name ASC`,
    [windowEnd, windowStart, pid, pid, pid]
  );
  const nearbyEvents = (events || []).map(eventContextRow);
  const requestStartMs = timeMs(startAt);
  const requestEndMs = timeMs(endAt);
  const sameTimeEvents = nearbyEvents.filter((e) =>
    intervalsOverlap(timeMs(e.startAt), timeMs(e.endAt), requestStartMs, requestEndMs)
  );
  const location = await OfficeLocation.findById(officeLocationId);
  const wh = weekdayHourInTz(startAt, location?.timezone || 'America/Denver');
  let activeAssignments = [];
  if (wh) {
    const [rows] = await pool.execute(
      `SELECT
         a.id,
         a.office_location_id,
         a.room_id,
         a.weekday,
         a.hour,
         a.assigned_frequency,
         a.availability_mode,
         r.name AS room_name,
         r.room_number,
         r.label AS room_label,
         ol.name AS office_name
       FROM office_standing_assignments a
       JOIN office_rooms r ON r.id = a.room_id
       JOIN office_locations ol ON ol.id = a.office_location_id
       WHERE a.provider_id = ?
         AND a.is_active = TRUE
         AND a.weekday = ?
         AND a.hour = ?
       ORDER BY ol.name ASC, r.sort_order ASC, r.name ASC`,
      [pid, wh.weekdayIndex, wh.hour]
    );
    activeAssignments = rows || [];
  }
  return { sameTimeEvents, nearbyEvents, activeAssignments };
}

async function buildAlternativeRoomContext({ officeLocationId, requestedRoomId, startAt, endAt, officeTimeZone }) {
  if (!officeLocationId || !startAt || !endAt) return [];
  const rooms = await OfficeRoom.findByLocation(officeLocationId);
  const out = [];
  for (const room of rooms || []) {
    const roomId = Number(room.id || 0);
    if (!roomId) continue;
    // eslint-disable-next-line no-await-in-loop
    const open = await isRoomOpenAt({
      officeLocationId,
      roomId,
      startAt,
      endAt,
      officeTimeZone
    });
    out.push({
      roomId,
      roomName: room.name || null,
      roomNumber: room.room_number || null,
      roomLabel: room.label || room.name || null,
      requested: requestedRoomId ? Number(requestedRoomId) === roomId : false,
      open
    });
  }
  return out;
}

async function buildSpecialRequestContext(row = {}) {
  const type = String(row.request_type || '').toUpperCase();
  const meta = parseJsonSafely(row.requester_notes) || {};
  if (type === DELETE_EVENT_REQUEST_TYPE) {
    const eventId = Number(meta.eventId || 0) || 0;
    const event = eventId ? await OfficeEvent.findById(eventId) : null;
    return { type, meta, targetEvent: event ? eventContextRow(event) : null };
  }
  if (type === DROP_ASSIGNMENT_REQUEST_TYPE) {
    const assignmentId = Number(meta.standingAssignmentId || 0) || 0;
    if (!assignmentId) return { type, meta, assignment: null, bookingPlan: null };
    const assignment = await OfficeStandingAssignment.findById(assignmentId);
    const plan = assignment?.id ? await OfficeBookingPlan.findActiveByAssignmentId(assignment.id) : null;
    return { type, meta, assignment: assignment || null, bookingPlan: plan || null };
  }
  return { type, meta: null };
}

async function buildOfficeBookingRequestDecisionContext(row = {}) {
  const officeLocationId = Number(row.office_location_id || 0);
  const requestedRoomId = Number(row.room_id || 0) || null;
  const startAt = normalizeMysqlDateTime(row.start_at) || String(row.start_at || '');
  const endAt = normalizeMysqlDateTime(row.end_at) || String(row.end_at || '');
  const officeTimeZone = String(row.office_timezone || 'America/New_York');
  const wh = weekdayHourInTz(startAt, officeTimeZone);
  const selectedRoomIds = requestedRoomId
    ? [requestedRoomId]
    : (await OfficeRoom.findByLocation(officeLocationId)).map((r) => Number(r.id)).filter((n) => n > 0);
  const roomContexts = [];
  for (const roomId of selectedRoomIds.slice(0, 12)) {
    // eslint-disable-next-line no-await-in-loop
    const timeline = await buildRoomTimelineContext({
      officeLocationId,
      roomId,
      startAt,
      endAt
    });
    roomContexts.push({ roomId, ...timeline });
  }
  const primaryTimeline = requestedRoomId
    ? roomContexts.find((ctx) => Number(ctx.roomId) === Number(requestedRoomId)) || roomContexts[0] || null
    : roomContexts[0] || null;
  const provider = await buildProviderBookingContext({
    providerId: row.requested_provider_id,
    officeLocationId,
    startAt,
    endAt
  });
  const alternatives = await buildAlternativeRoomContext({
    officeLocationId,
    requestedRoomId,
    startAt,
    endAt,
    officeTimeZone
  });
  const blockers = roomContexts.flatMap((ctx) =>
    (ctx.sameSlotBlockers || []).map((b) => ({ ...b, roomId: ctx.roomId }))
  );
  const openAlternativeCount = alternatives.filter((a) => a.open).length;
  return {
    requested: {
      startAt,
      endAt,
      date: normalizeYmd(startAt),
      weekday: wh?.weekdayName || null,
      hour: wh?.hour ?? null,
      timeZone: officeTimeZone,
      recurrence: String(row.recurrence || 'ONCE').toUpperCase(),
      recurrenceLabel: recurrenceLabelForRequest(row),
      occurrenceCount: Number(row.booked_occurrence_count || 0) || null,
      occurrencePreview: occurrencePreviewForRequest(row),
      openToAlternativeRoom: Boolean(row.open_to_alternative_room)
    },
    client: {
      id: Number(row.client_id || 0) || null,
      name: String(row.client_full_name || row.client_initials || '').trim() || null
    },
    taxonomy: {
      appointmentTypeCode: String(row.appointment_type_code || '').trim().toUpperCase() || null,
      appointmentSubtypeCode: String(row.appointment_subtype_code || '').trim().toUpperCase() || null,
      serviceCode: String(row.service_code || '').trim().toUpperCase() || null,
      modality: String(row.modality || '').trim().toUpperCase() || null
    },
    roomTimeline: primaryTimeline,
    roomContexts,
    provider,
    alternatives,
    blockers,
    conflictCount: blockers.length + provider.sameTimeEvents.length,
    availabilityStatus: blockers.length === 0 && (requestedRoomId ? alternatives.find((a) => a.requested)?.open !== false : openAlternativeCount > 0)
      ? 'AVAILABLE'
      : 'CONFLICT',
    special: await buildSpecialRequestContext(row)
  };
}

async function userHasBlockingExpiredCredential(userId) {
  // Model method is findByUser (not findByUserId)
  const docs = await UserComplianceDocument.findByUser(userId);
  const today = new Date(new Date().toISOString().slice(0, 10));
  return (docs || []).some((d) => {
    if (!d.is_blocking) return false;
    if (!d.expiration_date) return false;
    return new Date(d.expiration_date) < today;
  });
}

const startOfWeekISO = OfficeScheduleMaterializer.startOfWeekISO;
const addDays = OfficeScheduleMaterializer.addDays;

function parseYmdPartsOfficeMandatory(dateStr) {
  const raw = String(dateStr || '').slice(0, 10);
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) };
}

function weekIndexFromAnchorOfficeMandatory(dateStr, anchorStr) {
  const ap = parseYmdPartsOfficeMandatory(anchorStr);
  const dp = parseYmdPartsOfficeMandatory(dateStr);
  if (!ap || !dp) return 0;
  const a = Date.UTC(ap.y, ap.mo - 1, ap.d);
  const d = Date.UTC(dp.y, dp.mo - 1, dp.d);
  const diffDays = Math.floor((d - a) / (1000 * 60 * 60 * 24));
  return Math.floor(diffDays / 7);
}

function weekdayIndexFromYmdOfficeMandatory(ymd) {
  const p = parseYmdPartsOfficeMandatory(ymd);
  if (!p) return null;
  return new Date(Date.UTC(p.y, p.mo - 1, p.d)).getUTCDay();
}

function computeSuggestedBookingStartDateMandatory(assignment) {
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 56; i += 1) {
    const date = addDays(today, i);
    if (isAssignmentActiveOnDate(assignment,date)) return date;
  }
  return today;
}

export const listLocations = async (req, res, next) => {
  try {
    // Compliance gate: blocking expired credential => no scheduling access
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    if (req.user.role === 'super_admin') {
      const rows = await OfficeLocation.listAll({ includeInactive: false, physicalOnly: true });
      return res.json(rows || []);
    }

    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = userAgencies.map((a) => a.id);
    if (agencyIds.length === 0) return res.json([]);

    const all = [];
    for (const agencyId of agencyIds) {
      const rows = await OfficeLocation.findByAgencyMembership(agencyId, { physicalOnly: true });
      all.push(...rows);
    }
    // De-dupe (multi-agency users will see shared offices)
    const byId = new Map();
    for (const r of all) byId.set(r.id, r);
    res.json(Array.from(byId.values()).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))));
  } catch (e) {
    next(e);
  }
};

export const listLocationProviders = async (req, res, next) => {
  try {
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can view building provider options' } });
    }

    const { locationId } = req.params;
    const officeLocationId = parseInt(locationId, 10);
    if (!officeLocationId) return res.status(400).json({ error: { message: 'Invalid location id' } });

    const loc = await OfficeLocation.findById(officeLocationId);
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    // Standing assigns should target providers by default. Staff/admin holds pollute
    // the office-availability report (Super Admin × many rooms). Opt in via includeStaff=1.
    const includeStaffAssignTargets = String(req.query?.includeStaff || 'false').toLowerCase() === 'true' ? 1 : 0;

    // Phase 2 foundation: if explicit user_office_locations links exist, include them as canonical.
    // Backward compatible fallback to agency-based linkage when the table is not present yet.
    try {
      const [rows] = await pool.execute(
        `SELECT DISTINCT
            u.id,
            u.first_name,
            u.last_name,
            u.email,
            u.role,
            u.has_provider_access,
            u.is_active,
            u.status,
            u.is_archived
         FROM users u
         LEFT JOIN user_office_locations uol
           ON uol.user_id = u.id
          AND uol.office_location_id = ?
          AND (uol.is_active IS NULL OR uol.is_active = TRUE)
         LEFT JOIN user_agencies ua ON ua.user_id = u.id
         LEFT JOIN office_location_agencies ola
           ON ola.agency_id = ua.agency_id
          AND ola.office_location_id = ?
         WHERE (uol.user_id IS NOT NULL OR ola.office_location_id IS NOT NULL)
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND (
             u.role IN ('provider', 'provider_plus', 'supervisor', 'clinical_practice_assistant')
             OR (u.has_provider_access = TRUE)
             OR (? = 1 AND u.role IN ('admin', 'super_admin', 'superadmin', 'staff', 'support'))
           )
           AND LOWER(COALESCE(u.role, '')) NOT IN ('guardian', 'school_support')
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [officeLocationId, officeLocationId, includeStaffAssignTargets]
      );
      return res.json(rows || []);
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
      const [rows] = await pool.execute(
        `SELECT DISTINCT
            u.id,
            u.first_name,
            u.last_name,
            u.email,
            u.role,
            u.has_provider_access,
            u.is_active,
            u.status,
            u.is_archived
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id
         JOIN office_location_agencies ola ON ola.agency_id = ua.agency_id
         WHERE ola.office_location_id = ?
           AND (u.is_active IS NULL OR u.is_active = TRUE)
           AND (u.is_archived IS NULL OR u.is_archived = FALSE)
           AND (u.status IS NULL OR UPPER(u.status) NOT IN ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING'))
           AND (
             u.role IN ('provider', 'provider_plus', 'supervisor', 'clinical_practice_assistant')
             OR (u.has_provider_access = TRUE)
             OR (? = 1 AND u.role IN ('admin', 'super_admin', 'superadmin', 'staff', 'support'))
           )
           AND LOWER(COALESCE(u.role, '')) NOT IN ('guardian', 'school_support')
         ORDER BY u.last_name ASC, u.first_name ASC`,
        [officeLocationId, includeStaffAssignTargets]
      );
      return res.json(rows || []);
    }
  } catch (e) {
    next(e);
  }
};

// Weekly room grid: Mon–Sun hourly 7am–9pm (end hour exclusive in UI)
export const getWeeklyGrid = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control','no-store');
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    const { locationId } = req.params;
    const weekStartRaw = String(req.query.weekStart || new Date().toISOString().slice(0, 10)); // YYYY-MM-DD
    const requestedWeekStart = normalizeYmd(weekStartRaw);
    if (!requestedWeekStart) {
      return res.status(400).json({ error: { message: 'weekStart must be YYYY-MM-DD' } });
    }
    // Treat weekStart as the exact visible window anchor from the client (Mon->Sun in UI).
    // Materialization can still normalize to Sunday internally.
    const weekStart = requestedWeekStart;

    const loc = await OfficeLocation.findById(parseInt(locationId));
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const officeTz = loc.timezone || 'America/Denver';
    const windowStart = mysqlDateTimeForDateHour(weekStart, 0, officeTz) || `${weekStart} 00:00:00`;
    const windowEnd = mysqlDateTimeForDateHour(addDays(weekStart, 7), 0, officeTz) || `${addDays(weekStart, 7)} 00:00:00`;

    // Normalize slots for each room/day/hour
    const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    const hours = Array.from({ length: 15 }, (_, i) => 7 + i); // 7..21

    const rooms = await OfficeRoom.findByLocation(parseInt(locationId));

    // Materialize office_events rows for assigned slots in this week (so kiosk has stable event IDs).
    // Must complete before reading events — otherwise the response can include rows that background
    // materialization immediately cancels, causing bookings to appear then vanish on refresh.
    try {
      await OfficeScheduleMaterializer.materializeWeek({
        officeLocationId: parseInt(locationId),
        weekStartRaw: weekStart,
        useExactWeekStart: true,
        createdByUserId: req.user.id
      });
    } catch (materializeErr) {
      console.warn('[getWeeklyGrid] materializeWeek failed (DB hiccup?); loading existing events:', materializeErr?.message || materializeErr);
    }

    const officeLocationIdNum = parseInt(locationId);
    const events = await OfficeEvent.listForOfficeWindow({ officeLocationId: officeLocationIdNum, startAt: windowStart, endAt: windowEnd });
    console.info('[getWeeklyGrid]', JSON.stringify({
      locationId: officeLocationIdNum,
      weekStart,
      eventCount: (events || []).length
    }));
    const learningByOfficeEventId = new Map();
    try {
      const eventIds = (events || []).map((e) => Number(e.id)).filter((n) => Number.isInteger(n) && n > 0);
      if (eventIds.length) {
        const [rows] = await pool.execute(
          `SELECT id, office_event_id
           FROM learning_program_sessions
           WHERE office_event_id IN (${eventIds.map(() => '?').join(',')})`,
          eventIds
        );
        for (const r of rows || []) {
          const eid = Number(r.office_event_id || 0);
          if (!eid) continue;
          learningByOfficeEventId.set(eid, Number(r.id || 0) || null);
        }
      }
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }
    // Legacy assignments (office_room_assignments) are treated as assigned_available for now.
    const assignments = await OfficeRoomAssignment.findAssignmentsForLocationWindow({
      locationId: parseInt(locationId),
      startAt: windowStart,
      endAt: windowEnd
    });
    const cancelledLegacyBySlotProvider = new Set();
    const cancelledLegacyBySlotAnyProvider = new Set();
    try {
      const [cancelledRows] = await pool.execute(
        `SELECT
           e.room_id,
           e.start_at,
           e.assigned_provider_id,
           e.booked_provider_id,
           sa.provider_id AS standing_provider_id
         FROM office_events e
         LEFT JOIN office_standing_assignments sa ON sa.id = e.standing_assignment_id
         WHERE e.office_location_id = ?
           AND e.start_at < ?
           AND e.end_at > ?
           AND UPPER(COALESCE(e.status, '')) = 'CANCELLED'`,
        [officeLocationIdNum, windowEnd, windowStart]
      );
      for (const row of cancelledRows || []) {
        const slot = parseSlotDateHour(row.start_at, officeTz);
        if (!slot) continue;
        const roomId = Number(row.room_id || 0);
        if (!roomId) continue;
        cancelledLegacyBySlotAnyProvider.add(`${roomId}:${slot.date}:${slot.hour}`);
        const providerId = Number(row.assigned_provider_id || row.booked_provider_id || row.standing_provider_id || 0);
        if (providerId) cancelledLegacyBySlotProvider.add(`${roomId}:${slot.date}:${slot.hour}:${providerId}`);
      }
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }
    const virtualIntakeSlotKeys = new Set();
    try {
      let virtualRows;
      try {
        const [rows] = await pool.execute(
          `SELECT provider_id, start_at, end_at
           FROM provider_virtual_slot_availability
           WHERE office_location_id = ?
             AND is_active = TRUE
             AND (
               available_for_intake = 1
               OR (available_for_intake IS NULL AND session_type IN ('INTAKE', 'BOTH'))
             )
             AND start_at < ?
             AND end_at > ?`,
          [officeLocationIdNum, windowEnd, windowStart]
        );
        virtualRows = rows;
      } catch (colErr) {
        if (!String(colErr?.message || '').includes('available_for_intake')) throw colErr;
        const [rows] = await pool.execute(
          `SELECT provider_id, start_at, end_at
           FROM provider_virtual_slot_availability
           WHERE office_location_id = ?
             AND is_active = TRUE
             AND session_type IN ('INTAKE', 'BOTH')
             AND start_at < ?
             AND end_at > ?`,
          [officeLocationIdNum, windowEnd, windowStart]
        );
        virtualRows = rows;
      }
      for (const row of virtualRows || []) {
        const providerId = Number(row.provider_id || 0);
        const startAt = normalizeMysqlDateTime(row.start_at);
        const endAt = normalizeMysqlDateTime(row.end_at);
        if (!providerId || !startAt || !endAt) continue;
        virtualIntakeSlotKeys.add(`${providerId}:${startAt}:${endAt}`);
      }
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }
    const inPersonIntakeSlotKeys = new Set();
    try {
      const [inPersonRows] = await pool.execute(
        `SELECT provider_id, start_at, end_at
         FROM provider_in_person_slot_availability
         WHERE office_location_id = ?
           AND is_active = TRUE
           AND start_at < ?
           AND end_at > ?`,
        [officeLocationIdNum, windowEnd, windowStart]
      );
      for (const row of inPersonRows || []) {
        const providerId = Number(row.provider_id || 0);
        const startAt = normalizeMysqlDateTime(row.start_at);
        const endAt = normalizeMysqlDateTime(row.end_at);
        if (!providerId || !startAt || !endAt) continue;
        inPersonIntakeSlotKeys.add(`${providerId}:${startAt}:${endAt}`);
      }
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }

    // Index events by room+date+hour (hourly grid; pick state with highest precedence)
    const key = (roomId, date, hour) => `${roomId}:${date}:${hour}`;
    const eventBySlot = new Map();
    const eventsBySlot = new Map();
    const conflictSlotsByKey = new Map();
    for (const e of events || []) {
      const slot = parseSlotDateHour(e.start_at, officeTz);
      if (!slot) continue;
      const date = slot.date;
      const hour = slot.hour;
      const k = key(e.room_id, date, hour);
      if (!eventsBySlot.has(k)) eventsBySlot.set(k, []);
      eventsBySlot.get(k).push(e);
      // Precedence: assigned_booked over assigned_temporary over assigned_available
      const prev = eventBySlot.get(k);
      if (!prev) {
        eventBySlot.set(k, e);
      } else {
        const rank = (x) => {
          const st = x?.slot_state || null;
          if (st === 'ASSIGNED_BOOKED' || x?.status === 'BOOKED') return 3;
          if (st === 'COMPANY_HOLD') return 2;
          if (st === 'ASSIGNED_TEMPORARY') return 2;
          if (st === 'ASSIGNED_AVAILABLE' || x?.status === 'RELEASED') return 1;
          return 0;
        };
        if (rank(e) > rank(prev)) eventBySlot.set(k, e);
      }
    }
    for (const [slotKey, slotEvents] of eventsBySlot.entries()) {
      const active = (slotEvents || []).filter((e) => String(e.status || '').toUpperCase() !== 'CANCELLED');
      if (active.length <= 1) continue;
      conflictSlotsByKey.set(slotKey, active.map((e) => {
        const bookedName = formatFullName(e.booked_provider_first_name, e.booked_provider_last_name);
        const assignedName = formatFullName(e.assigned_provider_first_name, e.assigned_provider_last_name);
        const standingName = formatFullName(e.standing_provider_first_name, e.standing_provider_last_name);
        return {
          eventId: Number(e.id || 0) || null,
          status: String(e.status || '').toUpperCase() || null,
          slotState: String(e.slot_state || '').toUpperCase() || null,
          providerId: Number(e.booked_provider_id || e.assigned_provider_id || e.standing_assignment_provider_id || 0) || null,
          providerName: bookedName || assignedName || standingName || 'Unknown provider',
          standingAssignmentId: Number(e.standing_assignment_id || 0) || null,
          bookingPlanId: Number(e.booking_plan_id || 0) || null
        };
      }));
    }

    // Active standing owners for this office — used when materializer left a hole
    // (cancelled occurrence / off-week / upsert skipped) so approve conflicts match the grid.
    const standingByRoomWeekdayHour = new Map();
    const planByStandingId = new Map();
    try {
      const [standingRows] = await pool.execute(
        `SELECT a.*,
                u.first_name, u.last_name, u.role AS provider_role
         FROM office_standing_assignments a
         JOIN users u ON u.id = a.provider_id
         WHERE a.office_location_id = ?
           AND a.is_active = TRUE AND ${activeOfficeProviderSql('u')}`,
        [officeLocationIdNum]
      );
      for (const row of await attachOfficeSchedulingPolicies(standingRows || [])) {
        const weekdays = row.assigned_frequency === 'MONTHLY' && !Number(row.legacy_monthly_four_weeks) ? [0,1,2,3,4,5,6] : [Number(row.weekday)];
        for (const weekday of weekdays) {
          const sk = `${Number(row.room_id)}:${weekday}:${Number(row.hour)}`;
          if (!standingByRoomWeekdayHour.has(sk)) standingByRoomWeekdayHour.set(sk, []);
          standingByRoomWeekdayHour.get(sk).push(row);
        }
      }
      const standingIdsForPlans = (standingRows || []).map((r) => Number(r.id)).filter((n) => n > 0);
      if (standingIdsForPlans.length) {
        const ph = standingIdsForPlans.map(() => '?').join(',');
        const [planRows] = await pool.execute(
          `SELECT *
           FROM office_booking_plans
           WHERE standing_assignment_id IN (${ph})
             AND is_active = TRUE`,
          standingIdsForPlans
        );
        for (const p of planRows || []) {
          planByStandingId.set(Number(p.standing_assignment_id), p);
        }
      }
    } catch (e) {
      if (e?.code !== 'ER_NO_SUCH_TABLE') throw e;
    }

    // Index assignments by room+date+hour (treat as "assigned" if overlapping the hour slot)
    const assignedBySlot = new Map();
    const reconciliationConflicts = [];
    for (const a of assignments || []) {
      const assignmentStartMs = timeMs(a.start_at);
      let assignmentEndMs = a.end_at ? timeMs(a.end_at) : null;
      const assignmentType = String(a.assignment_type || '').trim().toUpperCase();
      // Legacy guardrail: ONE_TIME rows with NULL end_at should never fan out forever.
      // Treat them as one-hour windows anchored at start_at.
      if (assignmentType === 'ONE_TIME' && !Number.isFinite(assignmentEndMs) && Number.isFinite(assignmentStartMs)) {
        assignmentEndMs = assignmentStartMs + (60 * 60 * 1000);
      }
      if (!Number.isFinite(assignmentStartMs)) continue;
      for (const date of days) {
        for (const hour of hours) {
          const slotStart = mysqlDateTimeForDateHour(date, hour, officeTz);
          const slotEnd = mysqlDateTimeForDateHour(date, Number(hour) + 1, officeTz);
          const slotStartMs = timeMs(slotStart);
          const slotEndMs = timeMs(slotEnd);
          if (!Number.isFinite(slotStartMs) || !Number.isFinite(slotEndMs)) continue;
          const overlaps = assignmentStartMs < slotEndMs && (assignmentEndMs === null || assignmentEndMs > slotStartMs);
          if (!overlaps) continue;
          const cancelledLegacyAnyKey = `${Number(a.room_id || 0)}:${date}:${hour}`;
          if (cancelledLegacyBySlotAnyProvider.has(cancelledLegacyAnyKey)) continue;
          const cancelledLegacyKey = `${Number(a.room_id || 0)}:${date}:${hour}:${Number(a.assigned_user_id || 0)}`;
          if (cancelledLegacyBySlotProvider.has(cancelledLegacyKey)) continue;
          const k = key(a.room_id, date, hour);
          const existingEvent = eventBySlot.get(k);
          if (existingEvent) {
            const eventProviderId = Number(
              existingEvent.assigned_provider_id
              || existingEvent.booked_provider_id
              || existingEvent.standing_assignment_provider_id
              || 0
            ) || null;
            const assignmentProviderId = Number(a.assigned_user_id || 0) || null;
            if (assignmentProviderId && eventProviderId && assignmentProviderId !== eventProviderId) {
              reconciliationConflicts.push({
                roomId: Number(a.room_id || 0) || null,
                date,
                hour,
                eventId: Number(existingEvent.id || 0) || null,
                eventProviderId,
                assignmentProviderId
              });
            }
          }
          if (!assignedBySlot.has(k)) assignedBySlot.set(k, a);
        }
      }
    }

    const slots = [];

    // Remove null/undefined/false fields to shrink JSON payload.
    // The frontend treats any missing key as null/false already.
    const compact = (obj) => {
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        if (v !== null && v !== undefined && v !== false) out[k] = v;
      }
      return out;
    };
    for (const room of rooms) {
      for (const date of days) {
        for (const hour of hours) {
          const k = key(room.id, date, hour);
          const slotConflicts = conflictSlotsByKey.get(k) || [];
          if (slotConflicts.length > 1) {
            slots.push({
              roomId: room.id,
              date,
              hour,
              state: 'conflict',
              displayStatus: 'CONFLICT',
              eventId: slotConflicts[0]?.eventId || null,
              learningSessionId: null,
              learningLinked: false,
              standingAssignmentId: null,
              bookingPlanId: null,
              recurrenceGroupId: null,
              providerId: null,
              providerInitials: '!',
              assignedProviderId: null,
              bookedProviderId: null,
              assignedProviderName: null,
              assignedProviderFullName: null,
              bookedProviderName: null,
              bookedProviderFullName: null,
              conflictCount: slotConflicts.length,
              conflictEvents: slotConflicts,
              appointmentType: 'CONFLICT',
              appointmentSubtype: null,
              serviceCode: null,
              modality: null,
              statusOutcome: null,
              cancellationReason: null,
              clientId: null,
              clinicalSessionId: null,
              noteContextId: null,
              billingContextId: null,
              virtualIntakeEnabled: false,
              inPersonIntakeEnabled: false
            });
            continue;
          }
          const e = eventBySlot.get(k);
          if (e) {
            const statusUpper = String(e.status || '').toUpperCase();
            const slotStateUpper = String(e.slot_state || '').toUpperCase();
            if (slotStateUpper === 'COMPANY_HOLD') {
              const holdTitle = String(e.notes || '').trim() || 'Company hold';
              slots.push({
                roomId: room.id,
                date,
                hour,
                state: 'company_hold',
                displayStatus: 'COMPANY HOLD',
                holdTitle,
                eventId: e.id,
                bookingAgencyId: officeBookingAgencyId(e),
                learningSessionId: null,
                learningLinked: false,
                standingAssignmentId: null,
                bookingPlanId: null,
                recurrenceGroupId: e.recurrence_group_id || null,
                providerId: null,
                providerInitials: null,
                assignedProviderId: null,
                bookedProviderId: null,
                assignedProviderName: null,
                assignedProviderFullName: null,
                bookedProviderName: null,
                bookedProviderFullName: null,
                appointmentType: null,
                appointmentSubtype: null,
                serviceCode: null,
                modality: null,
                statusOutcome: null,
                cancellationReason: null,
                clientId: null,
                clinicalSessionId: null,
                noteContextId: null,
                billingContextId: null,
                virtualIntakeEnabled: false,
                inPersonIntakeEnabled: false
              });
              continue;
            }
            const st = statusUpper === 'BOOKED'
              ? 'ASSIGNED_BOOKED'
              : (slotStateUpper || 'ASSIGNED_AVAILABLE');
            const state =
              st === 'ASSIGNED_BOOKED'
                ? 'assigned_booked'
                : 'assigned_available';
            const bookedFirst = String(e.booked_provider_first_name || '').trim();
            const bookedLast = String(e.booked_provider_last_name || '').trim();
            const bookedLi = bookedLast.slice(0, 1);
            const bookedInitials = `${bookedFirst.slice(0, 1)}${bookedLi}`.toUpperCase();

            const assignedFirst = String(e.assigned_provider_first_name || '').trim();
            const assignedLast = String(e.assigned_provider_last_name || '').trim();
            const assignedLi = assignedLast.slice(0, 1);
            const assignedInitials = `${assignedFirst.slice(0, 1)}${assignedLi}`.toUpperCase();
            const standingFirst = String(e.standing_provider_first_name || '').trim();
            const standingLast = String(e.standing_provider_last_name || '').trim();
            const standingLi = standingLast.slice(0, 1);
            const standingInitials = `${standingFirst.slice(0, 1)}${standingLi}`.toUpperCase();
            const effectiveProviderId =
              Number(e.assigned_provider_id || e.booked_provider_id || e.standing_assignment_provider_id || 0) || null;

            const assignedProviderName = assignedFirst || assignedLast
              ? formatClinicianName(assignedFirst, assignedLast)
              : (standingFirst || standingLast ? formatClinicianName(standingFirst, standingLast) : '');
            const assignedProviderFullName = assignedFirst || assignedLast
              ? formatFullName(assignedFirst, assignedLast)
              : (standingFirst || standingLast ? formatFullName(standingFirst, standingLast) : '');
            const bookedProviderName = bookedFirst || bookedLast ? formatClinicianName(bookedFirst, bookedLast) : '';
            const bookedProviderFullName = bookedFirst || bookedLast ? formatFullName(bookedFirst, bookedLast) : '';
            const displayInitials = bookedInitials || assignedInitials || standingInitials || null;
            const slotStartAt = mysqlDateTimeForDateHour(date, hour, officeTz);
            const slotEndAt = mysqlDateTimeForDateHour(date, Number(hour) + 1, officeTz);
            const virtualIntakeEnabled =
              Boolean(effectiveProviderId) &&
              Boolean(slotStartAt) &&
              Boolean(slotEndAt) &&
              virtualIntakeSlotKeys.has(
                `${Number(effectiveProviderId)}:${slotStartAt}:${slotEndAt}`
              );
            const inPersonIntakeEnabled =
              Boolean(effectiveProviderId) &&
              Boolean(slotStartAt) &&
              Boolean(slotEndAt) &&
              inPersonIntakeSlotKeys.has(
                `${Number(effectiveProviderId)}:${slotStartAt}:${slotEndAt}`
              );
            const unclearedIcsFlag =
              e.ics_flag_type && !e.ics_flag_cleared_at
                ? String(e.ics_flag_type)
                : null;
            slots.push({
              roomId: room.id,
              date,
              hour,
              state,
              officeGapBlocked: Number(e.office_gap_blocked) === 1,
              roomOccupancy: Number(e.office_gap_blocked) ? 'occupied' : officeOccupancy(e),
              displayStatus: Number(e.office_gap_blocked) === 1 ? 'BLOCKED' : toDisplayStatus({ status: e.status, slotState: st }),
              eventId: e.id,
              bookingAgencyId: officeBookingAgencyId(e),
              learningSessionId: learningByOfficeEventId.get(Number(e.id)) || null,
              learningLinked: learningByOfficeEventId.has(Number(e.id)),
              standingAssignmentId: e.standing_assignment_id || null,
              bookingPlanId: e.booking_plan_id || null,
              recurrenceGroupId: e.recurrence_group_id || null,
              providerId: effectiveProviderId,
              providerInitials: displayInitials,
              assignedProviderId: e.assigned_provider_id || e.standing_assignment_provider_id || null,
              bookedProviderId: e.booked_provider_id || null,
              assignedProviderName: assignedProviderName || null,
              assignedProviderFullName: assignedProviderFullName || null,
              bookedProviderName: bookedProviderName || null,
              bookedProviderFullName: bookedProviderFullName || null,
              appointmentType: String(e.appointment_type_code || '').trim().toUpperCase() || defaultAppointmentTypeForSlot({ status: e.status, slotState: st }),
              appointmentSubtype: String(e.appointment_subtype_code || '').trim().toUpperCase() || null,
              serviceCode: String(e.service_code || '').trim().toUpperCase() || null,
              modality: String(e.modality || '').trim().toUpperCase() || null,
              statusOutcome: String(e.status_outcome || '').trim().toUpperCase() || null,
              cancellationReason: String(e.cancellation_reason || '').trim() || null,
              clientId: Number(e.client_id || 0) || null,
              clinicalSessionId: Number(e.clinical_session_id || 0) || null,
              noteContextId: Number(e.note_context_id || 0) || null,
              billingContextId: Number(e.billing_context_id || 0) || null,
              virtualIntakeEnabled,
              inPersonIntakeEnabled,
              // Precomputed audit flags only — no live ICS fetch on grid load.
              icsFlagType: unclearedIcsFlag,
              lastIcsOverlapAt: e.last_ics_overlap_at || null
            });
            continue;
          }
          const a = assignedBySlot.get(k);
          if (a) {
            // Display-only legacy overlay. Do NOT create office_events without a
            // standing_assignment_id (that parallel write path caused grid drift).
            const slotStartAt = `${date} ${String(hour).padStart(2, '0')}:00:00`;
            const slotEndAt = `${date} ${String(hour + 1).padStart(2, '0')}:00:00`;
            const assignmentEventId = null;

            const initials = `${String(a.first_name || '').slice(0, 1)}${String(a.last_name || '').slice(0, 1)}`.toUpperCase();
            const virtualIntakeEnabled =
              Boolean(a.assigned_user_id) &&
              Boolean(slotStartAt) &&
              Boolean(slotEndAt) &&
              virtualIntakeSlotKeys.has(`${Number(a.assigned_user_id)}:${slotStartAt}:${slotEndAt}`);
            const inPersonIntakeEnabled =
              Boolean(a.assigned_user_id) &&
              Boolean(slotStartAt) &&
              Boolean(slotEndAt) &&
              inPersonIntakeSlotKeys.has(`${Number(a.assigned_user_id)}:${slotStartAt}:${slotEndAt}`);
            slots.push({
              roomId: room.id,
              date,
              hour,
              state: 'assigned_available',
              displayStatus: 'AVAILABLE',
              eventId: assignmentEventId,
              legacyAssignmentOnly: true,
              learningSessionId: null,
              learningLinked: false,
              recurrenceGroupId: null,
              providerId: a.assigned_user_id,
              providerInitials: initials || null,
              assignedProviderId: a.assigned_user_id,
              bookedProviderId: null,
              assignedProviderName: formatClinicianName(a.first_name, a.last_name) || null,
              assignedProviderFullName: formatFullName(a.first_name, a.last_name) || null,
              bookedProviderName: null,
              bookedProviderFullName: null,
              appointmentType: 'AVAILABLE_SLOT',
              appointmentSubtype: null,
              serviceCode: null,
              modality: null,
              statusOutcome: null,
              cancellationReason: null,
              clientId: null,
              clinicalSessionId: null,
              noteContextId: null,
              billingContextId: null,
              virtualIntakeEnabled,
              inPersonIntakeEnabled
            });
            continue;
          }

          // Standing owner with no materialized event for this day — still show on the grid
          // so approve conflicts and the Daily Schedule agree.
          const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
          const standingCandidates = standingByRoomWeekdayHour.get(`${Number(room.id)}:${dow}:${Number(hour)}`) || [];
          const standingHit = standingCandidates.find((sa) => isAssignmentActiveOnDate(sa, date));
          if (standingHit && !cancelledLegacyBySlotProvider.has(`${Number(room.id)}:${date}:${hour}:${Number(standingHit.provider_id)}`)) {
            const storedPlan = planByStandingId.get(Number(standingHit.id)) || null;
            const plan = officePlanHasClient(storedPlan) ? storedPlan : null;
            // The assignment remains reserved even between appointment occurrences.
            {
              const bookedToday = !!(plan && shouldBookOnDate(plan, standingHit, date));
              // Best-effort heal: recreate the missing materialization so approve + grid stay in sync.
              let healedEventId = null;
              try {
                const slotStartAt = mysqlDateTimeForDateHour(date, hour, officeTz);
                const slotEndAt = mysqlDateTimeForDateHour(date, Number(hour) + 1, officeTz);
                if (slotStartAt && slotEndAt && date >= officePolicyLocalWall(new Date(), officeTz).slice(0, 10) && withinOfficeRecordWindow(date, officeTz)) {
                  // eslint-disable-next-line no-await-in-loop
                  const healed = await OfficeEvent.upsertSlotState({
                    officeLocationId: officeLocationIdNum,
                    roomId: room.id,
                    startAt: slotStartAt,
                    endAt: slotEndAt,
                    slotState: bookedToday ? 'ASSIGNED_BOOKED' : 'ASSIGNED_AVAILABLE',
                    standingAssignmentId: standingHit.id,
                    bookingPlanId: bookedToday ? (plan?.id || null) : null,
                    assignedProviderId: Number(standingHit.provider_id),
                    bookedProviderId: bookedToday ? Number(standingHit.provider_id) : null,
                    createdByUserId: req.user?.id || 1,
                    replaceCancelled: false
                  });
                  healedEventId = Number(healed?.id || 0) || null;
                }
              } catch (healErr) {
                console.warn('[getWeeklyGrid] standing overlay heal failed', healErr?.message || healErr);
              }
              const state = bookedToday ? 'assigned_booked' : 'assigned_available';
              const first = String(standingHit.first_name || '').trim();
              const last = String(standingHit.last_name || '').trim();
              const initials = `${first.slice(0, 1)}${last.slice(0, 1)}`.toUpperCase();
              const freq = String(standingHit.assigned_frequency || plan?.booked_frequency || 'WEEKLY').toUpperCase();
              slots.push(compact({
                roomId: room.id,
                date,
                hour,
                state,
                displayStatus: bookedToday ? 'BOOKED' : 'AVAILABLE',
                eventId: healedEventId,
                bookingAgencyId: officeBookingAgencyId(standingHit),
                standingOverlayOnly: !healedEventId,
                learningSessionId: null,
                learningLinked: false,
                standingAssignmentId: Number(standingHit.id) || null,
                bookingPlanId: plan ? Number(plan.id) || null : null,
                recurrenceGroupId: standingHit.recurrence_group_id || null,
                providerId: Number(standingHit.provider_id) || null,
                providerInitials: initials || null,
                assignedProviderId: Number(standingHit.provider_id) || null,
                bookedProviderId: bookedToday ? Number(standingHit.provider_id) || null : null,
                assignedProviderName: formatClinicianName(first, last) || null,
                assignedProviderFullName: formatFullName(first, last) || null,
                bookedProviderName: bookedToday ? (formatClinicianName(first, last) || null) : null,
                bookedProviderFullName: bookedToday ? (formatFullName(first, last) || null) : null,
                frequency: freq,
                frequencyLabel: sharedRecurrenceLabel(freq) || freq,
                frequencyBadge: sharedRecurrenceLabel(freq) || freq,
                appointmentType: bookedToday ? 'BOOKED_SLOT' : 'AVAILABLE_SLOT',
                virtualIntakeEnabled: false,
                inPersonIntakeEnabled: false
              }));
              continue;
            }
          }

          slots.push({
            roomId: room.id,
            date,
            hour,
            state: 'open',
            displayStatus: 'OPEN',
            eventId: null,
            learningSessionId: null,
            learningLinked: false,
            recurrenceGroupId: null,
            providerId: null,
            providerInitials: null,
            assignedProviderId: null,
            bookedProviderId: null,
            assignedProviderName: null,
            assignedProviderFullName: null,
            bookedProviderName: null,
            bookedProviderFullName: null,
            appointmentType: 'AVAILABLE_SLOT',
            appointmentSubtype: null,
            serviceCode: null,
            modality: null,
            statusOutcome: null,
            cancellationReason: null,
            clientId: null,
            clinicalSessionId: null,
            noteContextId: null,
            billingContextId: null,
            virtualIntakeEnabled: false,
            inPersonIntakeEnabled: false
          });
        }
      }
    }

    // Attach recurrence/frequency metadata to support modern office layout UIs.
    // - standingAssignmentId => office_standing_assignments.assigned_frequency (WEEKLY/BIWEEKLY)
    // - bookingPlanId => office_booking_plans.booked_frequency (WEEKLY/BIWEEKLY/MONTHLY)
    const standingIds = Array.from(
      new Set((slots || []).map((s) => parseInt(s?.standingAssignmentId, 10)).filter((n) => Number.isInteger(n) && n > 0))
    );
    const planIds = Array.from(
      new Set((slots || []).map((s) => parseInt(s?.bookingPlanId, 10)).filter((n) => Number.isInteger(n) && n > 0))
    );

    const assignedFrequencyByStandingId = new Map();
    const assignmentMetaByStandingId = new Map();
    if (standingIds.length) {
      const placeholders = standingIds.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT
           a.id,
           a.assigned_frequency,
           a.availability_mode,
           a.temporary_until_date,
           a.temporary_extension_count,
           a.available_since_date,
           a.last_two_week_confirmed_at,
           a.last_six_week_checked_at,
           a.created_by_user_id,
           a.created_at,
           cb.first_name AS created_by_first_name,
           cb.last_name AS created_by_last_name
         FROM office_standing_assignments a
         LEFT JOIN users cb ON cb.id = a.created_by_user_id
         WHERE a.id IN (${placeholders})`,
        standingIds
      );
      const todayYmd = new Date().toISOString().slice(0, 10);
      const dayMs = 24 * 60 * 60 * 1000;
      for (const r of rows || []) {
        const sid = Number(r.id);
        const assignedFrequency = String(r.assigned_frequency || '').toUpperCase();
        assignedFrequencyByStandingId.set(sid, assignedFrequency);

        const availableSinceDate = normalizeYmd(r.available_since_date);
        const lastTwoWeekConfirmedAt = normalizeMysqlDateTime(r.last_two_week_confirmed_at) || null;
        const lastSixWeekCheckedAt = normalizeMysqlDateTime(r.last_six_week_checked_at) || null;
        const assignmentCreatedAt = normalizeMysqlDateTime(r.created_at) || null;
        const createdByUserId = Number(r.created_by_user_id || 0) || null;
        const createdByName = formatFullName(r.created_by_first_name, r.created_by_last_name) || null;

        const confirmAnchorYmd = String(lastTwoWeekConfirmedAt || availableSinceDate || assignmentCreatedAt || '').slice(0, 10) || null;
        const confirmationExpiresAt = confirmAnchorYmd ? addDays(confirmAnchorYmd, 42) : null;
        const expiresMs = confirmationExpiresAt ? Date.parse(`${confirmationExpiresAt}T00:00:00Z`) : NaN;
        const todayMs = Date.parse(`${todayYmd}T00:00:00Z`);
        const remainingDays = Number.isFinite(expiresMs) ? Math.max(0, Math.floor((expiresMs - todayMs) / dayMs)) : null;
        const twoWeekWindowsRemaining = Number.isInteger(remainingDays)
          ? Math.max(0, Math.min(3, Math.ceil(remainingDays / 14)))
          : null;

        assignmentMetaByStandingId.set(sid, {
          assignmentCreatedAt,
          assignmentCreatedByUserId: createdByUserId,
          assignmentCreatedByName: createdByName,
          assignmentAvailabilityMode: String(r.availability_mode || '').toUpperCase() || null,
          assignmentTemporaryUntilDate: normalizeYmd(r.temporary_until_date),
          assignmentTemporaryExtensionCount: Number(r.temporary_extension_count || 0),
          assignmentAvailableSinceDate: availableSinceDate,
          assignmentLastTwoWeekConfirmedAt: lastTwoWeekConfirmedAt,
          assignmentLastSixWeekCheckedAt: lastSixWeekCheckedAt,
          assignmentConfirmationExpiresAt: confirmationExpiresAt,
          assignmentTwoWeekWindowsRemaining: twoWeekWindowsRemaining
        });
      }
    }

    const bookingMetaByPlanId = new Map();
    if (planIds.length) {
      const placeholders = planIds.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT
           p.id,
           p.booked_frequency,
           p.booking_start_date,
           p.active_until_date,
           p.booked_occurrence_count,
           p.last_confirmed_at,
           p.created_at,
           p.created_by_user_id,
           cb.first_name AS created_by_first_name,
           cb.last_name AS created_by_last_name
         FROM office_booking_plans p
         LEFT JOIN users cb ON cb.id = p.created_by_user_id
         WHERE p.id IN (${placeholders})`,
        planIds
      );
      for (const r of rows || []) {
        const pid = Number(r.id);
        bookingMetaByPlanId.set(pid, {
          bookedFrequency: String(r.booked_frequency || '').toUpperCase() || null,
          bookingStartDate: r.booking_start_date ? String(r.booking_start_date).slice(0, 10) : null,
          bookingActiveUntilDate: r.active_until_date ? String(r.active_until_date).slice(0, 10) : null,
          bookingOccurrenceCount: Number.isInteger(Number(r.booked_occurrence_count)) ? Number(r.booked_occurrence_count) : null,
          bookingLastConfirmedAt: normalizeMysqlDateTime(r.last_confirmed_at) || null,
          bookingCreatedAt: normalizeMysqlDateTime(r.created_at) || null,
          bookingCreatedByUserId: Number(r.created_by_user_id || 0) || null,
          bookingCreatedByName: formatFullName(r.created_by_first_name, r.created_by_last_name) || null
        });
      }
    }

    const frequencyMeta = ({ assignedFrequency, bookedFrequency, state, assignmentMeta }) => {
      const normalize = (v) => String(v || '').trim().toUpperCase();
      const oneTimeByTemporaryWindow =
        String(assignmentMeta?.assignmentAvailableSinceDate || '').slice(0, 10)
        && String(assignmentMeta?.assignmentTemporaryUntilDate || '').slice(0, 10)
        && String(assignmentMeta?.assignmentAvailableSinceDate || '').slice(0, 10)
          === String(assignmentMeta?.assignmentTemporaryUntilDate || '').slice(0, 10)
        && normalize(assignedFrequency) === 'WEEKLY'
        && !normalize(bookedFrequency);
      if (oneTimeByTemporaryWindow) {
        return { frequency: 'ONCE', frequencyLabel: 'Once', frequencyBadge: '1x' };
      }
      const f = normalize(bookedFrequency) || normalize(assignedFrequency);
      if (f === 'WEEKLY') return { frequency: f, frequencyLabel: 'Weekly', frequencyBadge: 'W' };
      if (f === 'BIWEEKLY') return { frequency: f, frequencyLabel: 'Every 2 weeks', frequencyBadge: '2W' };
      if (f === 'EVERY_3_WEEKS') return { frequency: f, frequencyLabel: 'Every 3 weeks', frequencyBadge: '3W' };
      if (f === 'EVERY_4_WEEKS') return { frequency: f, frequencyLabel: 'Every 4 weeks', frequencyBadge: '4W' };
      if (f === 'MONTHLY') return { frequency: f, frequencyLabel: 'Monthly', frequencyBadge: 'M' };
      // If a slot is booked/assigned but not tied to a standing assignment or booking plan,
      // treat it as a one-off occurrence for display purposes.
      const st = String(state || '');
      if (st === 'assigned_booked' || st === 'assigned_temporary' || st === 'assigned_available') {
        return { frequency: 'ONCE', frequencyLabel: 'Once', frequencyBadge: '1x' };
      }
      return { frequency: null, frequencyLabel: null, frequencyBadge: null };
    };

    // Specific-room requests retain their soft hold; requests needing a room appear once in the building queue.
    const officeAgencies = await OfficeLocationAgency.listAgenciesForOffice(officeLocationIdNum);
    const officeAgencyIds = (officeAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    const pendingBySlot = new Map();
    const unassignedRoomRequests = new Map();
    if (officeAgencyIds.length > 0) {
      const [reqRows] = await pool.execute(
        `SELECT r.*, u.first_name, u.last_name
         FROM provider_office_availability_requests r
         JOIN users u ON u.id = r.provider_id
         WHERE r.agency_id IN (${officeAgencyIds.map(() => '?').join(',')})
           AND r.status = 'PENDING'`,
        officeAgencyIds
      );
      for (const req of reqRows || []) {
        const prefIds = parseJsonSafely(req.preferred_office_ids_json);
        const includesOffice =
          !prefIds || !Array.isArray(prefIds) || prefIds.length === 0
            ? true
            : prefIds.some((id) => Number(id) === officeLocationIdNum);
        if (!includesOffice) continue;
        const requestedFrequency = String(req.requested_frequency || 'ONCE').trim().toUpperCase();
        const requestedOccurrenceCount = Math.max(1, Number(req.requested_occurrence_count || 1));
        const requestedStartDate = normalizeYmd(req.requested_start_date || req.created_at);
        const providerName = `${String(req.first_name || '').trim()} ${String(req.last_name || '').trim()}`.trim() || `Provider #${req.provider_id}`;
        const [slotRows] = await pool.execute(
          `SELECT weekday, start_hour, end_hour, room_id
           FROM provider_office_availability_request_slots
           WHERE request_id = ?
           ORDER BY weekday, start_hour`,
          [req.id]
        );
        for (const row of slotRows || []) {
          const wd = Number(row.weekday);
          const sh = Number(row.start_hour);
          const eh = Number(row.end_hour);
          const roomId = Number(row.room_id || 0) || null;
          if (!(wd >= 0 && wd <= 6) || !Number.isFinite(sh) || !Number.isFinite(eh) || eh <= sh) continue;
          const mondayFirstIdx = ((wd + 6) % 7); // 0=Sun..6=Sat -> Monday-first index
          const dateForWeekday = days[mondayFirstIdx];
          if (!dateForWeekday) continue;
          if (!recurrenceMatchesDate({
            recurrence: requestedFrequency,
            occurrenceCount: requestedOccurrenceCount,
            startDateYmd: requestedStartDate,
            targetDateYmd: dateForWeekday
          })) {
            continue;
          }
          indexPendingRoomRequest(pendingBySlot,unassignedRoomRequests,{
            key:`intake:${req.id}`,id:Number(req.id),providerId:Number(req.provider_id),providerName,roomId,
            date:dateForWeekday,startHour:sh,endHour:eh,frequency:requestedFrequency,
            preferredRooms:readPreferredRooms(req.preferred_rooms_json)
          });
        }
      }
    }
    const bookingRequests = await readPendingOfficeBookingRequests(pool, {agencyIds:officeAgencyIds,officeLocationId:officeLocationIdNum});
    for (const request of pendingBookingOccurrences(bookingRequests, days)) {
      indexPendingRoomRequest(pendingBySlot, unassignedRoomRequests, request);
    }
    for (const s of slots) {
      const roomId = Number(s.roomId || 0) || null;
      const pkSpecific = `${s.date}:${s.hour}:${roomId}`;
      const pending = pendingBySlot.get(pkSpecific) || [];
      const uniqueNames = [...new Set(pending.map((p) => p.providerName))];
      s.pendingRequests = pending;
      s.pendingRequestCount = pending.length;
      s.pendingRequestNames = uniqueNames.length > 0 ? uniqueNames : null;
    }

    const linkedEventIds = [...new Set(slots.map(s => Number(s.eventId)).filter(Boolean))];
    if (linkedEventIds.length) {
      const [linked] = await pool.query(`SELECT e.id event_id,e.start_at,e.end_at,a.id appointment_id,
        EXISTS(SELECT 1 FROM appointments allocated WHERE allocated.room_id=e.room_id
          AND allocated.office_location_id=e.office_location_id AND allocated.provider_user_id=e.booked_provider_id
          AND allocated.start_at>=e.start_at AND allocated.end_at<=e.end_at
          AND allocated.status IN ('scheduled','confirmed','client_confirmed','completed')) AS has_linked_appointment
        FROM office_events e LEFT JOIN appointments a ON a.office_event_id=e.id
        WHERE e.id IN (?)`, [linkedEventIds]);
      const byEvent = new Map(linked.map(row => [Number(row.event_id), row]));
      for (const slot of slots) {
        const event = byEvent.get(Number(slot.eventId));
        slot.appointmentId = event?.appointment_id || null;
        slot.hasAppointment = !!event?.appointment_id || Number(event?.has_linked_appointment)===1;
        slot.eventStartAt = event?.start_at || null;
        slot.eventEndAt = event?.end_at || null;
      }
    }

    for (const s of slots) {
      const standingId = Number(s.standingAssignmentId || 0) || null;
      const planId = Number(s.bookingPlanId || 0) || null;
      const assignedFrequency = standingId ? assignedFrequencyByStandingId.get(standingId) || null : null;
      const assignmentMeta = standingId ? assignmentMetaByStandingId.get(standingId) || null : null;
      const bookingMeta = planId ? bookingMetaByPlanId.get(planId) || null : null;
      const bookedFrequency = bookingMeta?.bookedFrequency || null;
      const bookingStartDate = bookingMeta?.bookingStartDate || null;
      const bookingActiveUntilDate = bookingMeta?.bookingActiveUntilDate || null;
      const bookingOccurrenceCount = bookingMeta?.bookingOccurrenceCount || null;
      const meta = frequencyMeta({ assignedFrequency, bookedFrequency, state: s.state, assignmentMeta });
      s.assignedFrequency = assignedFrequency;
      s.bookedFrequency = bookedFrequency;
      s.bookingStartDate = bookingStartDate;
      s.bookingActiveUntilDate = bookingActiveUntilDate;
      s.bookingOccurrenceCount = bookingOccurrenceCount;
      s.bookingLastConfirmedAt = bookingMeta?.bookingLastConfirmedAt || null;
      s.bookingCreatedAt = bookingMeta?.bookingCreatedAt || null;
      s.bookingCreatedByUserId = bookingMeta?.bookingCreatedByUserId || null;
      s.bookingCreatedByName = bookingMeta?.bookingCreatedByName || null;
      s.assignmentCreatedAt = assignmentMeta?.assignmentCreatedAt || null;
      s.assignmentCreatedByUserId = assignmentMeta?.assignmentCreatedByUserId || null;
      s.assignmentCreatedByName = assignmentMeta?.assignmentCreatedByName || null;
      s.assignmentAvailabilityMode = assignmentMeta?.assignmentAvailabilityMode || null;
      s.assignmentTemporaryUntilDate = assignmentMeta?.assignmentTemporaryUntilDate || null;
      s.assignmentTemporaryExtensionCount = assignmentMeta?.assignmentTemporaryExtensionCount ?? 0;
      s.assignmentAvailableSinceDate = assignmentMeta?.assignmentAvailableSinceDate || null;
      s.assignmentLastTwoWeekConfirmedAt = assignmentMeta?.assignmentLastTwoWeekConfirmedAt || null;
      s.assignmentLastSixWeekCheckedAt = assignmentMeta?.assignmentLastSixWeekCheckedAt || null;
      s.assignmentConfirmationExpiresAt = assignmentMeta?.assignmentConfirmationExpiresAt || null;
      s.assignmentTwoWeekWindowsRemaining = assignmentMeta?.assignmentTwoWeekWindowsRemaining ?? null;
      s.frequency = meta.frequency;
      s.frequencyLabel = meta.frequencyLabel;
      s.frequencyBadge = meta.frequencyBadge;
    }

    // Auto-dismiss cancelled events that have no Google event ID — nothing to clean up in Google.
    // This prevents them from accumulating in the cleanup queue across weeks.
    try {
      await pool.execute(
        `UPDATE office_events
         SET google_sync_status = 'SYNCED',
             google_sync_error  = NULL,
             google_synced_at   = NOW()
         WHERE office_location_id = ?
           AND UPPER(COALESCE(status, '')) = 'CANCELLED'
           AND (google_provider_event_id IS NULL OR TRIM(google_provider_event_id) = '')
           AND UPPER(COALESCE(google_sync_status, '')) IN ('FAILED', 'PENDING')`,
        [officeLocationIdNum]
      );
    } catch (_e) { /* non-critical — best effort */ }

    const [cancelledGoogleRows] = await pool.execute(
      `SELECT
         e.id,
         e.start_at,
         e.end_at,
         e.google_provider_event_id,
         e.google_provider_calendar_id,
         e.google_room_resource_email,
         e.google_sync_status,
         e.google_sync_error,
         r.id AS room_id,
         r.room_number,
         r.label AS room_label,
         r.name AS room_name
       FROM office_events e
       JOIN office_rooms r ON r.id = e.room_id
       WHERE e.office_location_id = ?
         AND e.start_at < ?
         AND e.end_at > ?
         AND UPPER(COALESCE(e.status, '')) = 'CANCELLED'
         AND (
           e.google_provider_event_id IS NOT NULL
           OR UPPER(COALESCE(e.google_sync_status, '')) IN ('FAILED', 'PENDING')
         )
       ORDER BY e.start_at ASC`,
      [officeLocationIdNum, windowEnd, windowStart]
    );
    const cancelledGoogleEvents = (cancelledGoogleRows || []).map((r) => ({
      id: Number(r.id),
      roomId: Number(r.room_id),
      roomNumber: r.room_number ?? null,
      roomLabel: r.room_label ?? r.room_name ?? null,
      startAt: normalizeMysqlDateTime(r.start_at),
      endAt: normalizeMysqlDateTime(r.end_at),
      googleProviderEventId: String(r.google_provider_event_id || '').trim() || null,
      googleProviderCalendarId: String(r.google_provider_calendar_id || '').trim() || null,
      googleRoomResourceEmail: String(r.google_room_resource_email || '').trim() || null,
      googleSyncStatus: String(r.google_sync_status || '').trim() || null,
      googleSyncError: String(r.google_sync_error || '').trim() || null
    }));

    // Peer privacy: providers may see that a peer occupies a room / has a session type,
    // but not client identifiers. Managers keep clientId for clinical workflows.
    const actorRole = String(req.user?.role || '').toLowerCase();
    const actorId = Number(req.user?.id || 0);
    const canSeeClientIds = [
      'super_admin',
      'superadmin',
      'admin',
      'support',
      'staff',
      'clinical_practice_assistant'
    ].includes(actorRole);
    const privacySlots = (slots || []).map((s) => {
      const out = { ...s, bookingNeedsSession: officeBookingNeedsSession(s) };
      const isOwn = actorId > 0 && (
        Number(out.assignedProviderId || 0) === actorId
        || Number(out.bookedProviderId || 0) === actorId
        || Number(out.providerId || 0) === actorId
      );
      if (!canSeeClientIds && !isOwn) {
        out.appointmentId = null;
        out.clientId = null;
        out.clinicalSessionId = null;
        out.noteContextId = null;
        out.billingContextId = null;
      }
      return out;
    });

    res.json({
      location: { id: loc.id, name: loc.name, timezone: loc.timezone },
      weekStart,
      days,
      hours,
      rooms: rooms.map((r) => ({
        id: r.id,
        name: r.name,
        roomNumber: r.room_number ?? null,
        label: r.label ?? null,
        roomType: r.room_type || null,
        photoUrl: r.photo_url || null,
        photo_url: r.photo_url || null
      })),
      slots: privacySlots.map(compact),
      unassignedRoomRequests: [...unassignedRoomRequests.values()],
      cancelledGoogleEvents,
      diagnostics: {
        duplicateRoomSlotConflictCount: conflictSlotsByKey.size,
        duplicateRoomSlotConflictSample: Array.from(conflictSlotsByKey.entries()).slice(0, 25).map(([slotKey, conflictEvents]) => ({
          slotKey,
          conflictEvents
        })),
        reconciliationConflictCount: reconciliationConflicts.length,
        reconciliationConflictSample: reconciliationConflicts.slice(0, 25)
      }
    });
  } catch (e) {
    next(e);
  }
};

export const refreshEhrAssignedRoomBookings = async (req, res, next) => {
  try {
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }
    if (!canManageSchedule(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can refresh Therapy Notes-linked room bookings' } });
    }

    const officeLocationId = parseInt(req.params.locationId, 10);
    if (!officeLocationId) return res.status(400).json({ error: { message: 'Invalid location id' } });
    const loc = await OfficeLocation.findById(officeLocationId);
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const result = await refreshLocationBookingsFromEhr({
      officeLocationId,
      actorUserId: req.user.id
    });
    return res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
 * Slots the provider must resolve in-app:
 *  - AVAILABLE without an active booking plan (needs_booking)
 *  - AVAILABLE with a pre-forfeit warning already sent (forfeit_warning — act within 14 days)
 *  - TEMPORARY assignment nearing end with extensions remaining (temporary_expiring)
 */
export const getMyOpenForBookingReview = async (req, res, next) => {
  try {
    const uid = req.user.id;
    let rows = [];
    try {
      const [r] = await pool.query(
        `SELECT osa.id AS standing_assignment_id,
                osa.office_location_id,
                osa.room_id,
                osa.weekday,
                osa.hour,
                osa.assigned_frequency,
                osa.availability_mode,
                osa.available_since_date,
                osa.created_at,
                osa.temporary_until_date,
                osa.temporary_extension_count,
                ol.name AS office_name,
                ol.timezone AS office_timezone,
                r.name AS room_name,
                r.label AS room_label
         FROM office_standing_assignments osa
         JOIN office_locations ol ON ol.id = osa.office_location_id
         JOIN office_rooms r ON r.id = osa.room_id
         WHERE osa.provider_id = ?
           AND osa.is_active = TRUE
           AND EXISTS (
             SELECT 1 FROM office_location_agencies ola
             JOIN user_agencies ua ON ua.agency_id = ola.agency_id AND ua.user_id = ?
             WHERE ola.office_location_id = osa.office_location_id
           )
           AND (
             (osa.availability_mode = 'AVAILABLE' AND NOT EXISTS (
               SELECT 1 FROM office_booking_plans bp
               WHERE bp.standing_assignment_id = osa.id AND bp.is_active = TRUE
                 AND (bp.active_until_date IS NULL OR bp.active_until_date >= CURDATE())
             ))
             OR
             (osa.availability_mode = 'TEMPORARY'
               AND osa.temporary_until_date IS NOT NULL
               AND osa.temporary_until_date <= DATE_ADD(CURDATE(), INTERVAL 14 DAY))
           )
         ORDER BY osa.weekday ASC, osa.hour ASC
         LIMIT 80`,
        [uid, uid]
      );
      rows = r || [];
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') {
        return res.json({ items: [], reason: 'tables_missing' });
      }
      throw e;
    }

    const weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const items = (rows || []).map((row) => {
      const mode = String(row.availability_mode || '').toUpperCase();
      const wd = Number(row.weekday);
      const hour = Number(row.hour);
      const needsOpen = mode === 'AVAILABLE' || mode === 'TEMPORARY';
      return {
        id: Number(row.standing_assignment_id),
        standingAssignmentId: Number(row.standing_assignment_id),
        officeLocationId: Number(row.office_location_id),
        roomId: Number(row.room_id),
        title: `${String(row.office_name || 'Office').trim()} · ${String(row.room_label || row.room_name || 'Room').trim()}`,
        when: `${weekdayNames[wd] || `Day ${wd}`} · ${hour}:00 · ${String(row.assigned_frequency || 'WEEKLY').toUpperCase()}`,
        availabilityMode: mode,
        needsOpen,
        reason: mode === 'TEMPORARY' ? 'temporary_expiring' : 'needs_open_for_booking'
      };
    });

    res.json({ items, reason: 'ok' });
  } catch (e) {
    next(e);
  }
};

export const getMyMandatoryOfficeReview = async (req, res, next) => {
  try {
    // Retired: blocking provider splash was unreliable; admin review handles stale slots instead.
    return res.json({ blocking: false, items: [], reason: 'retired' });

    const uid = req.user.id;
    const blocked = await userHasBlockingExpiredCredential(uid);
    if (blocked) {
      return res.json({ blocking: false, items: [], reason: 'credential_blocked' });
    }

    let rows = [];
    try {
      const [r] = await pool.query(
        `SELECT osa.id AS standing_assignment_id,
                osa.office_location_id,
                osa.room_id,
                osa.weekday,
                osa.hour,
                osa.assigned_frequency,
                osa.availability_mode,
                osa.available_since_date,
                osa.created_at,
                osa.temporary_until_date,
                osa.temporary_extension_count,
                osa.last_forfeit_warning_at,
                ol.name AS office_name,
                ol.timezone AS office_timezone,
                r.name AS room_name,
                r.label AS room_label
         FROM office_standing_assignments osa
         JOIN office_locations ol ON ol.id = osa.office_location_id
         JOIN office_rooms r ON r.id = osa.room_id
         WHERE osa.provider_id = ?
           AND osa.is_active = TRUE
           AND EXISTS (
             SELECT 1 FROM office_location_agencies ola
             JOIN user_agencies ua ON ua.agency_id = ola.agency_id AND ua.user_id = ?
             WHERE ola.office_location_id = osa.office_location_id
           )
           AND (
             (osa.availability_mode = 'AVAILABLE' AND NOT EXISTS (
               SELECT 1 FROM office_booking_plans bp
               WHERE bp.standing_assignment_id = osa.id AND bp.is_active = TRUE
                 AND (bp.active_until_date IS NULL OR bp.active_until_date >= CURDATE())
             ))
             OR
             (osa.availability_mode = 'TEMPORARY'
               AND osa.temporary_until_date IS NOT NULL
               AND osa.temporary_until_date <= DATE_ADD(CURDATE(), INTERVAL 14 DAY)
               AND (osa.temporary_extension_count IS NULL OR osa.temporary_extension_count < 2))
           )`,
        [uid, uid]
      );
      rows = r || [];
    } catch (e) {
      if (e?.code === 'ER_NO_SUCH_TABLE') {
        return res.json({ blocking: false, items: [], reason: 'tables_missing' });
      }
      throw e;
    }

    const items = (rows || []).map((row) => {
      const mode = String(row.availability_mode || '').toUpperCase();
      const warnedAt = row.last_forfeit_warning_at ? new Date(row.last_forfeit_warning_at) : null;
      const daysUntilForfeit = warnedAt
        ? Math.max(0, 14 - Math.floor((Date.now() - warnedAt.getTime()) / 86400000))
        : null;

      let reason;
      if (warnedAt && mode === 'AVAILABLE') {
        reason = 'forfeit_warning';
      } else if (mode === 'TEMPORARY' && row.temporary_until_date) {
        reason = 'temporary_expiring';
      } else {
        reason = 'needs_booking';
      }

      const suggestedBookingStartDate = computeSuggestedBookingStartDateMandatory({
        weekday: row.weekday,
        assigned_frequency: row.assigned_frequency,
        available_since_date: row.available_since_date,
        created_at: row.created_at
      });
      return {
        standingAssignmentId: Number(row.standing_assignment_id),
        officeLocationId: Number(row.office_location_id),
        roomId: Number(row.room_id),
        officeName: String(row.office_name || '').trim() || 'Office',
        roomLabel: String(row.room_label || row.room_name || '').trim() || 'Room',
        officeTimezone: String(row.office_timezone || 'America/New_York'),
        weekday: Number(row.weekday),
        hour: Number(row.hour),
        assignedFrequency: String(row.assigned_frequency || 'WEEKLY').toUpperCase(),
        availabilityMode: mode,
        reason,
        temporaryUntilDate: row.temporary_until_date ? String(row.temporary_until_date).slice(0, 10) : null,
        extensionsUsed: Number(row.temporary_extension_count || 0),
        suggestedBookingStartDate,
        daysUntilForfeit
      };
    });

    res.json({
      blocking: items.length > 0,
      items
    });
  } catch (e) {
    next(e);
  }
};

export const getLocation = async (req, res, next) => {
  try {
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    const { id } = req.params;
    const loc = await OfficeLocation.findById(parseInt(id));
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    // Verify user belongs to an agency assigned to the office (unless super_admin)
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    res.json(loc);
  } catch (e) {
    next(e);
  }
};

export const listRooms = async (req, res, next) => {
  try {
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    const { locationId } = req.params;
    const loc = await OfficeLocation.findById(parseInt(locationId));
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const rooms = await OfficeRoom.findByLocation(parseInt(locationId));
    res.json(rooms);
  } catch (e) {
    next(e);
  }
};

export const getAvailability = async (req, res, next) => {
  try {
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    const { locationId } = req.params;
    const { startAt, endAt } = req.query;

    if (!startAt || !endAt) {
      return res.status(400).json({ error: { message: 'startAt and endAt are required (ISO datetime)' } });
    }

    const loc = await OfficeLocation.findById(parseInt(locationId));
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const rooms = await OfficeRoom.findByLocation(parseInt(locationId));
    const assignments = await OfficeRoomAssignment.findAssignmentsForLocationWindow({
      locationId: parseInt(locationId),
      startAt,
      endAt
    });

    // pending requests = yellow (office-scoped; office may be shared across agencies)
    const pending = await OfficeRoomRequest.listPendingForLocation(parseInt(locationId));
    const pendingByRoom = new Map();
    for (const r of pending) {
      if (r.start_at < endAt && r.end_at > startAt) {
        pendingByRoom.set(r.room_id, true);
      }
    }

    const assignmentByRoom = new Map();
    for (const a of assignments) {
      // Only one display per room for now; pick first (any overlap implies occupied)
      if (!assignmentByRoom.has(a.room_id)) {
        assignmentByRoom.set(a.room_id, a);
      }
    }

    const status = rooms.map((room) => {
      const a = assignmentByRoom.get(room.id);
      if (a) {
        return {
          roomId: room.id,
          roomName: room.name,
          svgRoomId: room.svg_room_id,
          status: 'occupied', // red
          clinicianDisplayName: formatClinicianName(a.first_name, a.last_name)
        };
      }
      if (pendingByRoom.get(room.id)) {
        return {
          roomId: room.id,
          roomName: room.name,
          svgRoomId: room.svg_room_id,
          status: 'pending', // yellow
          clinicianDisplayName: null
        };
      }
      return {
        roomId: room.id,
        roomName: room.name,
        svgRoomId: room.svg_room_id,
        status: 'available', // green
        clinicianDisplayName: null
      };
    });

    res.json({
      location: {
        id: loc.id,
        name: loc.name,
        timezone: loc.timezone,
        svg_markup: loc.svg_markup
      },
      window: { startAt, endAt },
      rooms: status
    });
  } catch (e) {
    next(e);
  }
};

export const createBookingRequest = async (req, res, next) => {
  try {
    const { locationId, roomId, notes } = req.body;
    let { startAt, endAt } = req.body;
    if (!locationId || !roomId || !startAt || !endAt) {
      return res.status(400).json({ error: { message: 'locationId, roomId, startAt, endAt are required' } });
    }

    // Compliance gate: blocking expired credential => cannot request
    const blocked = await userHasBlockingExpiredCredential(req.user.id);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    const loc = await OfficeLocation.findById(parseInt(locationId));
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    const toUtc = value => clientScheduleInstantToUtcMysql(value, loc.timezone || 'America/Denver');
    startAt = toUtc(startAt); endAt = toUtc(endAt);
    if (!startAt || !endAt || endAt <= startAt) return res.status(400).json({ error: { message: 'Choose a valid office time' } });

    // Must belong to an agency assigned to the office (unless super_admin)
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const room = await OfficeRoom.findById(parseInt(roomId));
    if (!room || room.location_id !== loc.id) {
      return res.status(400).json({ error: { message: 'Invalid room for location' } });
    }

    const reqRow = await OfficeRoomRequest.create({
      userId: req.user.id,
      locationId: loc.id,
      roomId: room.id,
      requestType: 'ONE_TIME',
      startAt,
      endAt,
      notes: notes || null
    });

    res.status(201).json(reqRow);
  } catch (e) {
    next(e);
  }
};

export const listPendingRequests = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can view pending requests' } });
    }

    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = userAgencies.map((a) => a.id);
    if (req.user.role === 'super_admin' && agencyIds.length === 0) {
      // super_admin without explicit agencies: allow none (avoid global blast by default)
      return res.json([]);
    }

    const { locationId } = req.query;
    const rows = await OfficeRoomRequest.listPendingForAgencies(agencyIds, {
      locationId: locationId ? parseInt(locationId) : null
    });
    res.json(rows);
  } catch (e) {
    next(e);
  }
};

export const approveRequest = (req,res,next) => runOfficeDecision(req,res,next,{source:'legacy',action:'approve',handler:approveRequestImpl});
const approveRequestImpl = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can approve requests' } });
    }

    const { id } = req.params;
    const reqRow = await OfficeRoomRequest.findById(parseInt(id));
    if (reqRow && req.officeApprovalWindow) {
      const w=req.officeApprovalWindow;
      reqRow.start_at=mysqlDateTimeForDateHour(w.startDate,w.startHour,w.timezone);
      reqRow.end_at=mysqlDateTimeForDateHour(w.startDate,w.endHour,w.timezone);
      reqRow.room_id=Number(req.body.roomId);
      reqRow.booked_occurrence_count=w.occurrenceCount;
    }
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (reqRow.status !== 'PENDING') {
      return res.status(400).json({ error: { message: 'Request is not pending' } });
    }

    // Verify approver has access to an agency assigned to the office (unless super_admin)
    const loc = await OfficeLocation.findById(reqRow.location_id);
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    // Canonical path: temporary standing assignments + booked events (no legacy office_room_assignments).
    const slotWindow = parseSlotEndHour(reqRow.start_at, reqRow.end_at, loc.timezone || 'America/New_York');
    if (!slotWindow) {
      return res.status(400).json({ error: { message: 'Invalid request time window' } });
    }

    const { standingAssignments, events: createdEvents } = await assignOneTimeOfficeBlock({
      officeLocationId: loc.id,
      roomId: reqRow.room_id,
      providerId: reqRow.user_id,
      dateYmd: slotWindow.date,
      startHour: slotWindow.startHour,
      endHour: slotWindow.endHour,
      createdByUserId: req.user.id,
      markBooked: true,
      eventExtras: {
        source: 'PROVIDER_REQUEST',
        notes: reqRow.notes || null
      }
    });

    const createdEvent = createdEvents?.[0] || null;
    if (createdEvent?.id) {
      try {
        await queueOfficeEventGoogleSync(createdEvent.id);
      } catch {
        // ignore
      }
    }

    const updatedReq = await OfficeRoomRequest.markDecided({
      requestId: reqRow.id,
      status: 'APPROVED',
      decidedByUserId: req.user.id
    });

    res.json({
      request: updatedReq,
      standingAssignments,
      events: createdEvents
    });
  } catch (e) {
    next(e);
  }
};

export const denyRequest = (req,res,next) => runOfficeDecision(req,res,next,{source:'legacy',action:'deny',handler:denyRequestImpl});
const denyRequestImpl = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can deny requests' } });
    }

    const { id } = req.params;
    const reqRow = await OfficeRoomRequest.findById(parseInt(id));
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (reqRow.status !== 'PENDING') {
      return res.status(400).json({ error: { message: 'Request is not pending' } });
    }

    const loc = await OfficeLocation.findById(reqRow.location_id);
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const updatedReq = await OfficeRoomRequest.markDecided({
      requestId: reqRow.id,
      status: 'DENIED',
      decidedByUserId: req.user.id
    });

    res.json({ request: updatedReq });
  } catch (e) {
    next(e);
  }
};

export const createOfficeBookingRequest = async (req, res, next) => {
  try {
    const requestedProviderIdRaw = req.body?.requestedProviderId || req.body?.requested_provider_id || req.user.id;
    const requestedProviderId = Number(requestedProviderIdRaw || 0) || Number(req.user.id || 0);
    if (!requestedProviderId) {
      return res.status(400).json({ error: { message: 'requestedProviderId is required' } });
    }
    const actingAsOtherProvider = requestedProviderId !== Number(req.user.id);
    if (actingAsOtherProvider && !canManageSchedule(req.user.role)) {
      // Supervisors may book office slots for their supervisees only.
      let asSupervisor = false;
      try {
        const actor = await User.findById(req.user.id);
        if (actor && User.isSupervisor(actor)) {
          asSupervisor = !!(await User.supervisorHasAccess(req.user.id, requestedProviderId, null));
        }
      } catch {
        asSupervisor = false;
      }
      if (!asSupervisor) {
        return res.status(403).json({ error: { message: 'Only staff/admin can book on behalf of another provider' } });
      }
    }

    const blocked = await userHasBlockingExpiredCredential(requestedProviderId);
    if (blocked) {
      return res.status(403).json({ error: { message: 'Scheduling is restricted due to an expired blocking credential' } });
    }

    const officeLocationId = req.body?.officeLocationId ? parseInt(req.body.officeLocationId, 10) : null;
    const roomId = req.body?.roomId ? parseInt(req.body.roomId, 10) : null;
    const clientId = req.body?.clientId ? parseInt(req.body.clientId, 10) : null;
    let startAt = req.body?.startAt || null;
    let endAt = req.body?.endAt || null;
    const recurrence = String(req.body?.recurrence || 'ONCE').trim().toUpperCase();
    const openToAlternativeRoom = req.body?.openToAlternativeRoom === true || req.body?.open_to_alternative_room === true;
    const notes = String(req.body?.notes || req.body?.requesterNotes || '').trim().slice(0, 2000) || null;
    let rawSelection = bookingSelectionFromBody(req.body);

    const allowedRecurrence = new Set([...ALL_RECURRENCE_FREQUENCIES]);
    const normalizedRecurrence = allowedRecurrence.has(recurrence) ? recurrence : 'ONCE';
    const recurringRecurrences = new Set([...RECURRING_FREQUENCIES]);
    const rawOccurrenceCount = req.body?.bookedOccurrenceCount ?? req.body?.booked_occurrence_count;
    const bookedOccurrenceCount = recurringRecurrences.has(normalizedRecurrence)
      ? (Number.isInteger(Number(rawOccurrenceCount)) && Number(rawOccurrenceCount) > 0 ? Number(rawOccurrenceCount) : 6)
      : null;

    if (!officeLocationId || !startAt || !endAt) {
      return res.status(400).json({ error: { message: 'officeLocationId, startAt, and endAt are required' } });
    }

    const loc = await OfficeLocation.findById(parseInt(officeLocationId));
    if (!loc) return res.status(404).json({ error: { message: 'Office location not found' } });
    const toUtc = value => clientScheduleInstantToUtcMysql(value, loc.timezone || 'America/Denver');
    startAt = toUtc(startAt);
    endAt = toUtc(endAt);
    if (!startAt || !endAt || endAt <= startAt) return res.status(400).json({ error: { message: 'Choose a valid session time' } });


    // Must belong to an agency assigned to the office (unless super_admin)
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }
    // When booking on behalf of another provider, ensure the target provider is affiliated
    // with at least one agency attached to this office.
    if (actingAsOtherProvider) {
      const providerAgencies = await User.getAgencies(requestedProviderId);
      const providerHasOfficeAccess = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: (providerAgencies || []).map((a) => Number(a.id)).filter((n) => Number.isFinite(n) && n > 0)
      });
      if (!providerHasOfficeAccess) {
        return res.status(403).json({ error: { message: 'Selected provider is not affiliated with this office organization' } });
      }
    }

    const requestedProvider = await User.findById(requestedProviderId);
    if (!requestedProvider) {
      return res.status(404).json({ error: { message: 'Requested provider not found' } });
    }

    const policyAgencyId = await resolveOfficeSessionAgency({ providerId: requestedProviderId, officeLocationId: loc.id, agencyId: req.body?.agencyId });
    rawSelection = await resolveOfficeClientSelection(rawSelection, policyAgencyId, Number(req.body?.tenantServiceId || 0), clientId);
    if (clientId && !['super_admin', 'superadmin'].includes(req.user.role)) {
      const actorAgencies = await User.getAgencies(req.user.id);
      if (!actorAgencies.some(row => Number(row.id) === policyAgencyId)) return res.status(403).json({ error: { message: 'Scheduling access to the selected agency is required.' } });
    }
    if (clientId) await requireOfficeSessionBooking(policyAgencyId, requestedProviderId, rawSelection.serviceCode, req.user.id);
    if (clientId) await assertAppointmentClients(policyAgencyId, [{ clientId }], {
      providerUserId: requestedProviderId, serviceLocationId: req.body?.serviceLocationId
    });
    const allowRoomExtension = req.body?.reviewReservedRoom === true;
    if (req.body?.backgroundBooking === true && clientId && !req.body?.appointmentId && !req.body?.appointmentSeriesId) {
      const {appointmentBookingJobs}=await import('../services/appointmentBookingJobs.service.js');
      const body={...req.body,agencyId:policyAgencyId,providerUserId:requestedProviderId};
      const prior=await appointmentBookingJobs.existing(req.user,body,{operation:'office_request'});
      if(prior)return res.status(202).json(prior);
      // Review explicit use of a held room before queueing. An unavailable
      // first date should still let staff review the other recurring dates.
      if (!allowRoomExtension) {
        const owned = await findOwnedOfficeSessionReservation({ office: loc, roomId, clientId, providerId: requestedProviderId,
          startAt, endAt, recurrence: normalizedRecurrence, occurrenceCount: bookedOccurrenceCount || 1 });
        if (!owned) return res.status(202).json(await appointmentBookingJobs.queue(req.user, body, bookedOccurrenceCount || 1, { operation:'office_request' }));
      }
    }
    if (req.body?.reviewBookingConflicts === true && req.body?.asyncOwnedSession === true
      && clientId && roomId && !req.body?.appointmentId && !req.body?.appointmentSeriesId) {
      const previous = await existingOwnedOfficeSessionJob({
        agencyId:policyAgencyId,actorUserId:req.user.id,providerId:requestedProviderId,clientId,roomId,
        startAt,endAt,recurrence:normalizedRecurrence,occurrenceCount:bookedOccurrenceCount || 1
      });
      if (previous) return res.status(202).json(await schedulingResponseForUser(req.user,policyAgencyId,previous));
    }
    let acknowledgedGroupSupervision = [];
    let conflictReview = null;
    if (clientId && !req.body?.appointmentId && !req.body?.appointmentSeriesId) {
      let occurrences = expandAppointmentRecurrence({ startAt: `${startAt.replace(' ', 'T')}Z`, endAt: `${endAt.replace(' ', 'T')}Z`,
        recurrence: normalizedRecurrence, occurrenceCount: bookedOccurrenceCount || 1, timeZone: loc.timezone || 'America/Denver' });
      conflictReview = await reviewBookingConflicts(req,res,{
        providerId: requestedProviderId, agencyId: policyAgencyId, occurrences,
        timeZone: loc.timezone || 'America/Denver',
        // A new room request is still subject to the office approval workflow.
        // Only book a subset here when using an existing room reservation.
        allowAvailableDates: req.body?.reviewReservedRoom === true,
        checkRoom: roomId && req.body?.reviewReservedRoom === true ? occurrence => reviewOwnedOfficeRoom({
          office:loc,roomId,providerId:requestedProviderId,actorUserId:req.user.id, recurrence:normalizedRecurrence, allowRoomExtension
        },occurrence) : undefined
      });
      if (!conflictReview) return;
      occurrences = conflictReview.occurrences;
      if (!await confirmSameDayServiceWarnings(req,res,{ agencyId: Number(req.body?.agencyId || policyAgencyId),
        tenantServiceId: Number(req.body?.tenantServiceId || 0) || null,
        participants:[{role:'client',clientId}],occurrences,timeZone:loc.timezone || 'America/Denver' })) return;
      acknowledgedGroupSupervision = await reviewGroupSupervisionOverlap(req, res, {
        providerId: requestedProviderId, occurrences, timeZone: loc.timezone || 'America/Denver'
      });
      if (acknowledgedGroupSupervision === null) return;
    }
    const validatedSelection = {
      ...(await validateSchedulingSelection({ enforceSessionRollout: true, actorUserId: req.user.id,
        agencyId: policyAgencyId,
        clientIds: clientId ? [clientId] : [],
        userRole: requestedProvider.role,
        providerCredentialText: requestedProvider.credential,
        providerId: requestedProvider.id,
        appointmentTypeCode: rawSelection.appointmentTypeCode,
        appointmentSubtypeCode: rawSelection.appointmentSubtypeCode,
        serviceCode: rawSelection.serviceCode,
        tenantServiceId: Number(req.body?.tenantServiceId || 0) || null,
        modality: rawSelection.modality,
        scheduledStartAt: startAt,
        scheduledEndAt: endAt
      })),
      addonServiceCodes: rawSelection.addonServiceCodes || []
    };

    // Room is optional (open-to-alternative). If provided it must match location.
    let room = null;
    if (roomId) {
      room = await OfficeRoom.findById(roomId);
      if (!room || Number(room.location_id) !== Number(loc.id)) {
        return res.status(400).json({ error: { message: 'Invalid room for office location' } });
      }
    }

    const customReminders = req.body?.notificationMode === 'off' ? [] : normalizeCustomSessionReminders(req.body?.customReminders || []);
    const sendBookingNotice = req.body?.sendBookingNotice !== false;
    const notificationMode = customReminders.length ? 'customizable' : req.body?.notificationMode || 'default';
    const individualPrice = await tutoringSessionPriceBilling({ actor:req.user, agencyId:policyAgencyId, providerId:requestedProviderId,
      tenantServiceId:req.body?.tenantServiceId, packageEntitlementId:req.body?.packageEntitlementId, price:req.body?.tutoringSessionPrice });
    if (individualPrice && (!clientId || req.body?.appointmentId || req.body?.appointmentSeriesId))
      return res.status(400).json({error:{message:'Set an individual price only while booking a new student session.'}});
    const roomBlock = clientId ? roomBlockForSession(startAt, endAt, loc.timezone || 'America/Denver') : { startAt, endAt };
    const roomReservation = clientId ? {
      startAt: utcMysqlToIso(roomBlock.startAt), endAt: utcMysqlToIso(roomBlock.endAt),
      timeZone: loc.timezone || 'America/Denver',
      includesBuffer: roomBlock.startAt !== startAt || roomBlock.endAt !== endAt
    } : undefined;
    const ownedInput = { allowRoomExtension, makeupForAppointmentId:req.body?.makeupForAppointmentId ?? null, learningSubjectKey:req.body?.learningSubjectKey ?? null, office: loc, roomId: room?.id || null,
      providerId: requestedProviderId, actorUserId: req.user.id, agencyId: policyAgencyId, clientId,
      startAt, endAt, recurrence: normalizedRecurrence, occurrenceCount: bookedOccurrenceCount || 1,
      ...validatedSelection, serviceLocationId: rawSelection.serviceLocationId || null, notes,
      tenantServiceId: Number(req.body?.tenantServiceId || 0) || null, packageEntitlementId: Number(req.body?.packageEntitlementId || 0) || null,
      appointmentId: req.body?.appointmentId, appointmentSeriesId: req.body?.appointmentSeriesId,
      occurrenceStarts: conflictReview && conflictReview.skippedDates.length ? conflictReview.occurrences.map(row =>
        clientScheduleInstantToUtcMysql(row.startAt,loc.timezone || 'America/Denver')) : undefined,
      skippedDates: conflictReview?.skippedDates || [],
      schedulingConflictDecision: conflictReview?.decision || null,
      acknowledgedTimeConflicts: conflictReview?.acknowledgedTimeConflicts || [],
      notificationMode, customReminders, sendBookingNotice, acknowledgedGroupSupervision, billing: individualPrice, othersPresentNames: String(req.body?.othersPresentNames || '').trim().slice(0, 500) || null };
    const ownedBooking = await (req.body?.asyncOwnedSession === true ? queueOwnedOfficeSession : bookSessionInOwnedOffice)(ownedInput);
    if (ownedBooking) return res.status(ownedBooking.kind === 'booking_job' ? 202 : 201).json(await schedulingResponseForUser(req.user, policyAgencyId, { ...ownedBooking, roomReservation }));
    if (ownedInput.occurrenceStarts) return res.status(409).json({error:{message:'The room reservation changed. Review the available dates again.'}});
    const immediateBooking=await bookImmediateTutoringOffice({...ownedInput,request:req,roomBlock});
    if(immediateBooking)return res.status(201).json(await schedulingResponseForUser(req.user,policyAgencyId,{ ...immediateBooking, roomReservation }));
    await validateCustomReminderChannels(policyAgencyId, customReminders);

    const preciseSession = clientId && (roomBlock.startAt !== startAt || roomBlock.endAt !== endAt);
    // Every new room request uses the same allocator and pending hold. Legacy
    // same-day allocation used a separate room scan and bypassed duplicate holds.
    const created = await OfficeBookingRequest.create({
      sessionContext: { makeupForAppointmentId:req.body?.makeupForAppointmentId ?? null, learningSubjectKey:req.body?.learningSubjectKey ?? null, appointmentId: Number(req.body?.appointmentId || 0) || null, appointmentSeriesId: req.body?.appointmentSeriesId || null, timestampsUtc: true, agencyId: policyAgencyId, initiatedByUserId: req.user.id, notificationMode, customReminders, sendBookingNotice, schedulingNotes: notes,
        tenantServiceId: Number(req.body?.tenantServiceId || 0) || null, packageEntitlementId: Number(req.body?.packageEntitlementId || 0) || null,
        othersPresentNames: String(req.body?.othersPresentNames || '').trim().slice(0, 500) || null,
        ...(preciseSession ? { sessionOffsets: roomBlock.offsets, officeSessionSeriesId: bookedOccurrenceCount > 1 ? randomUUID() : null } : {}),
        ...(individualPrice ? {billing:individualPrice} : {}) },
      requestType: 'PROVIDER_REQUEST',
      serviceLocationId: rawSelection.serviceLocationId || null,
      addonServiceCodes: validatedSelection.addonServiceCodes || [],
      roomType: validatedSelection.serviceCode === 'TUTORING' ? 'tutoring' : (req.body?.roomType || 'counseling'),
      officeLocationId: loc.id,
      roomId: room?.id || null,
      requestedProviderId,
      clientId,
      startAt: roomBlock.startAt,
      endAt: roomBlock.endAt,
      recurrence: normalizedRecurrence,
      bookedOccurrenceCount,
      appointmentTypeCode: validatedSelection.appointmentTypeCode,
      appointmentSubtypeCode: validatedSelection.appointmentSubtypeCode,
      serviceCode: validatedSelection.serviceCode,
      modality: validatedSelection.modality,
      openToAlternativeRoom: !!openToAlternativeRoom || !room?.id,
      requesterNotes: notes
    });
    if (rawSelection.serviceLocationId && created?.id) {
      try {
        await pool.execute(
          `UPDATE office_booking_requests SET service_location_id = ? WHERE id = ?`,
          [rawSelection.serviceLocationId, created.id]
        );
      } catch {
        // ignore until migration 974
      }
    }

    if (clientId && created.approvalConflict) return res.status(409).json({ ...(created.approvalResult || {}),
      error: { code: 'OFFICE_BOOKING_REVIEW', message: `The room booking did not finish. Review request #${created.id} before booking again. ${created.approvalConflict}` },
      officeBookingRequestId: created.id });
    res.status(201).json({ ...(created.approvalResult || {}), ok: true, kind: created.autoApproved ? 'auto_booked' : 'request', request: created, pendingApproval: !created.autoApproved, approvalConflict: created.approvalConflict || null, roomReservation });
  } catch (e) {
    next(e);
  }
};

export const listPendingOfficeBookingRequests = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can view pending booking requests' } });
    }

    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = userAgencies.map((a) => a.id);
    if (req.user.role === 'super_admin' && agencyIds.length === 0) {
      // super_admin without explicit agencies: return none by default
      return res.json([]);
    }

    const officeLocationId = req.query.officeLocationId ? parseInt(req.query.officeLocationId, 10) : null;
    const rows = await OfficeBookingRequest.listPendingForAgencies(agencyIds, { officeLocationId });
    const includeContext = String(req.query.includeContext ?? '1') !== '0';
    if (!includeContext) return res.json(rows);
    const enriched = [];
    for (const row of rows || []) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const approvalContext = await buildOfficeBookingRequestDecisionContext(row);
        enriched.push({ ...row, approvalContext });
      } catch (err) {
        enriched.push({
          ...row,
          approvalContext: {
            error: true,
            message: err?.message || 'Unable to build approval context'
          }
        });
      }
    }
    res.json(enriched);
  } catch (e) {
    next(e);
  }
};

export const getPendingOfficeQueueSummary = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = userAgencies.map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) {
      return res.json({ booking: 0, intake: 0, legacy: 0, total: 0 });
    }
    const placeholders = agencyIds.map(() => '?').join(',');
    const [bookingRows, legacyRows, intakeCountRows] = await Promise.all([
      OfficeBookingRequest.listPendingForAgencies(agencyIds, {}),
      OfficeRoomRequest.listPendingForAgencies(agencyIds, {}),
      pool.execute(
        `SELECT COUNT(*) AS c
         FROM provider_office_availability_requests
         WHERE agency_id IN (${placeholders})
           AND status = 'PENDING'`,
        agencyIds
      )
    ]);
    const booking = (bookingRows || []).length;
    const legacy = (legacyRows || []).length;
    const intake = Number(intakeCountRows?.[0]?.[0]?.c || 0);
    return res.json({ booking, intake, legacy, total: booking + intake + legacy });
  } catch (e) {
    next(e);
  }
};

export const listPendingIntakeOfficeRequests = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = userAgencies.map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) return res.json([]);

    const placeholders = agencyIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT r.*,
              u.first_name AS provider_first_name,
              u.last_name AS provider_last_name
       FROM provider_office_availability_requests r
       JOIN users u ON u.id = r.provider_id
       WHERE r.agency_id IN (${placeholders})
         AND r.status = 'PENDING'
       ORDER BY r.created_at DESC
       LIMIT 500`,
      agencyIds
    );

    const out = [];
    for (const r of rows || []) {
      let slotRows = [];
      try {
        [slotRows] = await pool.execute(
          `SELECT s.weekday, s.start_hour, s.end_hour, s.room_id,
                  rm.location_id AS room_office_location_id
           FROM provider_office_availability_request_slots s
           LEFT JOIN office_rooms rm ON rm.id = s.room_id
           WHERE s.request_id = ?
           ORDER BY s.weekday ASC, s.start_hour ASC`,
          [r.id]
        );
      } catch (slotErr) {
        if (slotErr?.code === 'ER_BAD_FIELD_ERROR' || slotErr?.errno === 1054) {
          [slotRows] = await pool.execute(
            `SELECT s.weekday, s.start_hour, s.end_hour
             FROM provider_office_availability_request_slots s
             WHERE s.request_id = ?
             ORDER BY s.weekday ASC, s.start_hour ASC`,
            [r.id]
          );
          slotRows = (slotRows || []).map((s) => ({ ...s, room_id: null, room_office_location_id: null }));
        } else {
          throw slotErr;
        }
      }
      const prefIds = (() => {
        const raw = r.preferred_office_ids_json;
        if (Array.isArray(raw)) return raw;
        if (!raw) return [];
        try {
          const parsed = JSON.parse(String(raw));
          return Array.isArray(parsed) ? parsed : [];
        } catch {
          return [];
        }
      })();
      const requestedRecurrence = normalizeOfficeRequestRecurrence({
        recurrenceRaw: r.requested_frequency,
        occurrenceCountRaw: r.requested_occurrence_count
      });
      out.push({
        queue: 'intake',
        id: r.id,
        agencyId: r.agency_id,
        providerId: r.provider_id,
        providerName: `${r.provider_first_name || ''} ${r.provider_last_name || ''}`.trim(),
        preferredOfficeIds: prefIds,
        notes: r.notes || '',
        status: r.status,
        createdAt: r.created_at,
        requestedFrequency: requestedRecurrence.recurrence,
        requestedOccurrenceCount: requestedRecurrence.occurrenceCount,
        requestedStartDate: normalizeYmd(r.requested_start_date || r.created_at) || null,
        slots: (slotRows || []).map((s) => ({
          weekday: s.weekday,
          startHour: s.start_hour,
          endHour: s.end_hour,
          roomId: s.room_id ? Number(s.room_id) : null,
          officeLocationId: s.room_office_location_id ? Number(s.room_office_location_id) : null
        }))
      });
    }
    res.json(out);
  } catch (e) {
    next(e);
  }
};

export const getOfficeBookingRequestContext = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can view booking request context' } });
    }
    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: { message: 'Invalid request id' } });
    const reqRow = await OfficeBookingRequest.findById(id);
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });

    const loc = await OfficeLocation.findById(reqRow.office_location_id);
    if (!loc) return res.status(404).json({ error: { message: 'Office location not found' } });
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const joinedRows = await OfficeBookingRequest.listPendingForAgencies(
      (await User.getAgencies(req.user.id)).map((a) => a.id),
      { officeLocationId: Number(reqRow.office_location_id) }
    );
    const displayRow = (joinedRows || []).find((r) => Number(r.id) === Number(id)) || {
      ...reqRow,
      office_location_name: loc.name,
      office_timezone: loc.timezone
    };
    const approvalContext = await buildOfficeBookingRequestDecisionContext(displayRow);
    return res.json({ request: displayRow, approvalContext });
  } catch (e) {
    next(e);
  }
};

export const approveOfficeBookingRequest = (req,res,next) => runOfficeDecision(req,res,next,{source:'booking',action:'approve',handler:approveOfficeBookingRequestImpl});
const approveOfficeBookingRequestImpl = async (req, res, next) => {
  try {
    const request = await OfficeBookingRequest.findById(req.params.requestId || req.params.id);
    return await withClientSchedulingLock([request?.client_id], () => approveOfficeBookingRequestLocked(req,res,next));
  } catch (error) { next(error); }
};
const approveOfficeBookingRequestLocked = async (req, res, next) => {
  try {
    if (!isOfficeAutomaticApproval(req.user) && !canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can approve booking requests' } });
    }

    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: { message: 'Invalid request id' } });

    const reqRow = await OfficeBookingRequest.findById(id);
    if (reqRow && req.officeApprovalWindow) {
      const w=req.officeApprovalWindow;
      reqRow.start_at=mysqlDateTimeForDateHour(w.startDate,w.startHour,w.timezone);
      reqRow.end_at=mysqlDateTimeForDateHour(w.startDate,w.endHour,w.timezone);
      reqRow.room_id=Number(req.body.roomId);
      reqRow.booked_occurrence_count=w.occurrenceCount;
    }
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending' } });
    }

    const loc = await OfficeLocation.findById(reqRow.office_location_id);
    if (!loc) return res.status(404).json({ error: { message: 'Office location not found' } });
    if (req.user.role !== 'super_admin') {
      const userAgencies = isOfficeAutomaticApproval(req.user) ? officeAutomaticScope(req.user).map(id => ({ id })) : await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    if (['MOVE_ASSIGNMENT', 'MOVE_OCCURRENCE'].includes(reqRow.request_type)) {
      const meta = parseJsonSafely(reqRow.requester_notes) || {};
      req.officeMoveApprovalId = reqRow.id;
      req.params = { officeId: String(loc.id), assignmentId: String(meta.assignmentId || ''), eventId: String(meta.eventId || '') };
      req.body = meta.body || {};
      return reqRow.request_type === 'MOVE_ASSIGNMENT'
        ? rescheduleStandingAssignment(req, res, next) : rescheduleOfficeEvent(req, res, next);
    }

    if (String(reqRow.request_type || '').toUpperCase() === DELETE_EVENT_REQUEST_TYPE) {
      const meta = parseJsonSafely(reqRow.requester_notes) || {};
      const targetEventId = Number(meta?.eventId || 0) || 0;
      if (!targetEventId) {
        return res.status(400).json({ error: { message: 'Delete request payload is missing eventId' } });
      }
      const targetEvent = await OfficeEvent.findById(targetEventId);
      if (!targetEvent || Number(targetEvent.office_location_id) !== Number(loc.id)) {
        return res.status(404).json({ error: { message: 'Target event not found for delete request' } });
      }

      const updatedEvent = await OfficeEvent.cancelOccurrence({ eventId: targetEventId });
      await ProviderVirtualSlotAvailability.deactivateBySourceEventId(targetEventId);
      try {
        await GoogleCalendarService.cancelBookedOfficeEvent({ officeEventId: targetEventId });
      } catch {
        // best-effort external sync
      }

      const updatedReq = await OfficeBookingRequest.markDecided({
        requestId: reqRow.id,
        status: 'APPROVED',
        decidedByUserId: req.user.id,
        approverComment: req.body?.approverComment ? String(req.body.approverComment).slice(0, 2000) : null
      });

      try {
        const auditAgencyId = await resolveAuditAgencyIdForOffice(loc.id, req.user.id);
        if (auditAgencyId) {
          await AdminAuditLog.logAction({
            actionType: 'OFFICE_EVENT_DELETE_APPROVED',
            actorUserId: Number(req.user?.id || 0) || null,
            targetUserId: Number(reqRow.requested_provider_id || targetEvent.booked_provider_id || targetEvent.assigned_provider_id || 0) || null,
            agencyId: auditAgencyId,
            metadata: {
              requestId: Number(reqRow.id || 0) || null,
              officeEventId: targetEventId,
              officeLocationId: Number(loc.id || 0) || null
            }
          });
        }
      } catch {
        // best-effort audit logging
      }

      return res.json({
        ok: true,
        request: updatedReq,
        event: updatedEvent
      });
    }

    if (String(reqRow.request_type || '').toUpperCase() === DROP_ASSIGNMENT_REQUEST_TYPE) {
      const meta = parseJsonSafely(reqRow.requester_notes) || {};
      const targetAssignmentId = Number(meta?.standingAssignmentId || 0) || 0;
      if (!targetAssignmentId) {
        return res.status(400).json({ error: { message: 'Drop request payload is missing standingAssignmentId' } });
      }

      await pool.execute(
        `UPDATE office_standing_assignments
         SET is_active = FALSE, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetAssignmentId]
      );

      const updatedReq = await OfficeBookingRequest.markDecided({
        requestId: reqRow.id,
        status: 'APPROVED',
        decidedByUserId: req.user.id,
        approverComment: req.body?.approverComment ? String(req.body.approverComment).slice(0, 2000) : null
      });

      const providerId = Number(reqRow.requested_provider_id || 0);
      if (providerId) {
        const auditAgencyId = await resolveAuditAgencyIdForOffice(loc.id, req.user.id);
        const slotLabel = String(meta?.slotLabel || loc.name || 'office slot');
        try {
          await createNotificationAndDispatch({
            type: 'office_schedule_unbooked_forfeit',
            severity: 'warning',
            title: 'Office slot released by admin',
            message: `An admin has reviewed and released your unbooked office slot (${slotLabel}).`,
            userId: providerId,
            agencyId: auditAgencyId || 0,
            relatedEntityType: 'office_standing_assignment',
            relatedEntityId: targetAssignmentId,
            actorSource: 'Office Scheduling'
          });
        } catch {
          // best-effort notification
        }
        try {
          if (auditAgencyId) {
            await AdminAuditLog.logAction({
              actionType: 'OFFICE_ASSIGNMENT_DROP_APPROVED',
              actorUserId: Number(req.user?.id || 0) || null,
              targetUserId: providerId,
              agencyId: auditAgencyId,
              metadata: {
                requestId: Number(reqRow.id || 0) || null,
                standingAssignmentId: targetAssignmentId,
                officeLocationId: Number(loc.id || 0) || null
              }
            });
          }
        } catch {
          // best-effort audit logging
        }
      }

      return res.json({ ok: true, request: updatedReq });
    }

    const recurrence = String(reqRow.recurrence || 'ONCE').toUpperCase();
    const allowedRecurrence = new Set([...ALL_RECURRENCE_FREQUENCIES]);
    const normalizedRecurrence = allowedRecurrence.has(recurrence) ? recurrence : 'ONCE';
    const requestedProvider = await User.findById(reqRow.requested_provider_id);
    if (!requestedProvider) {
      return res.status(404).json({ error: { message: 'Requested provider not found' } });
    }
    const policyAgencyId = await resolveOfficeSessionAgency({ providerId: requestedProvider.id, officeLocationId: loc.id, agencyId: parseJsonSafely(reqRow.session_context_json)?.agencyId || reqRow.agency_id });
    if (isOfficeAutomaticApproval(req.user) && !officeAutomaticScope(req.user).includes(Number(policyAgencyId))) return res.status(403).json({ error: { message: 'This session is outside the automatic approval agency scope.' } });
    const preciseContext = parseJsonSafely(reqRow.session_context_json) || {};
    if (isOfficeAutomaticApproval(req.user)) preciseContext.automationActor = { identity: req.user.automationIdentity, requestKey: req.user.requestKey };
    const requestedSession = sessionWindowInRoom(reqRow.start_at, reqRow.end_at, preciseContext.sessionOffsets, loc.timezone || 'America/Denver');
    const officeSelection = await resolveOfficeClientSelection({appointmentTypeCode:reqRow.appointment_type_code,
      appointmentSubtypeCode:reqRow.appointment_subtype_code,serviceCode:reqRow.service_code,modality:reqRow.modality},
      policyAgencyId, Number(parseJsonSafely(reqRow.session_context_json)?.tenantServiceId || 0), reqRow.client_id);
    if (reqRow.client_id) await requireOfficeSessionBooking(policyAgencyId, requestedProvider.id, officeSelection.serviceCode, req.user.id);
    if (reqRow.client_id) await assertAppointmentClients(policyAgencyId, [{ clientId: reqRow.client_id }], {
      providerUserId: requestedProvider.id, serviceLocationId: reqRow.service_location_id
    });
    const validatedSelection = {
      ...(await validateSchedulingSelection({ enforceSessionRollout: true, actorUserId: req.user.id,
        agencyId: policyAgencyId,
        clientIds: reqRow.client_id ? [reqRow.client_id] : [],
        userRole: requestedProvider.role,
        providerCredentialText: requestedProvider.credential,
        providerId: requestedProvider.id,
        appointmentTypeCode: officeSelection.appointmentTypeCode,
        appointmentSubtypeCode: officeSelection.appointmentSubtypeCode,
        serviceCode: officeSelection.serviceCode,
        tenantServiceId: Number(parseJsonSafely(reqRow.session_context_json)?.tenantServiceId || 0) || null,
        modality: reqRow.modality,
        scheduledStartAt: requestedSession.startAt,
        scheduledEndAt: requestedSession.endAt
      })),
      addonServiceCodes: (() => {
        try {
          const raw = reqRow.addon_service_codes_json;
          if (!raw) return [];
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          return Array.isArray(parsed)
            ? parsed.map((c) => String(c || '').toUpperCase().trim()).filter(Boolean)
            : [];
        } catch {
          return [];
        }
      })()
    };

    const requestedRoomId = reqRow.room_id ? Number(reqRow.room_id) : null;
    const rooms = await OfficeRoom.findByLocation(loc.id);
    const requestedRoom = requestedRoomId ? rooms.find((r) => Number(r.id) === requestedRoomId) : null;
    const allowAlt = !!reqRow.open_to_alternative_room;
    const candidates = req.officeApprovalWindow ? rooms.filter(r=>Number(r.id)===Number(req.body.roomId)) : requestedRoom && !allowAlt ? [requestedRoom] : rooms;

    // Ensure week events are materialized so standing assignments appear as occupied.
    try {
      const ymd = String(reqRow.start_at || '').slice(0, 10);
      const ws = OfficeScheduleMaterializer.startOfWeekMonday(ymd);
      if (ws) {
        await OfficeScheduleMaterializer.materializeWeek({
          officeLocationId: loc.id,
          weekStartRaw: ws,
          createdByUserId: req.user.id,
          useExactWeekStart: true
        });
      }
    } catch {
      // ignore
    }

    const linkedContext = typeof reqRow.session_context_json === 'string' ? JSON.parse(reqRow.session_context_json) : (reqRow.session_context_json || {});
    if (isOfficeAutomaticApproval(req.user)) {
      linkedContext.automationActor = { identity: req.user.automationIdentity, requestKey: req.user.requestKey };
      linkedContext.deferScheduleNotice = true;
    }
    if (linkedContext.appointmentId || linkedContext.appointmentSeriesId) {
      const linkedEventIds = await bookOfficeForAppointmentRequest({ request: reqRow, context: linkedContext,
        rooms: candidates, office: loc, selection: validatedSelection, actorUserId: req.user.id });
      const updatedRequest = await OfficeBookingRequest.markDecided({ requestId: reqRow.id, status: 'APPROVED', decidedByUserId: req.user.id,
        approverComment: req.body?.approverComment || null });
      return res.json({ ok: true, request: updatedRequest, linkedEventIds, event: await OfficeEvent.findById(linkedEventIds[0]) });
    }
    const tz = loc.timezone || 'America/New_York';
    let chosen = null;
    for (const r of candidates) {
      // eslint-disable-next-line no-await-in-loop
      // A reviewed approval has already checked every occurrence and standing
      // owner under the decision lock. Kiosk soft holds are pending requests,
      // not reservations; they must not override the approver's reviewed choice.
      const open = req.officeApprovalWindow ? true : await isRoomOpenAt({
        officeLocationId: loc.id,
        roomId: r.id,
        startAt: reqRow.start_at,
        endAt: reqRow.end_at,
        officeTimeZone: tz
      });
      if (open) {
        chosen = r;
        break;
      }
    }
    if (!chosen) {
      return res.status(409).json({ error: { message: 'No open room is available for that time.' } });
    }

    if (reqRow.client_id && (preciseContext.sessionOffsets || isOfficeAutomaticApproval(req.user))) {
      const linkedEventIds = await approvePreciseOfficeSessions({ request: reqRow, office: loc, room: chosen, context: { ...preciseContext, agencyId: policyAgencyId },
        selection: validatedSelection, recurrence: normalizedRecurrence, actorUserId: req.user.id,
        sendNotices: !(isOfficeAutomaticApproval(req.user) && req.user.suppressNotices) });
      const updatedRequest = await OfficeBookingRequest.markDecided({ requestId: reqRow.id, status: 'APPROVED', decidedByUserId: req.user.id,
        approverComment: req.body?.approverComment || null });
      return res.json({ ok: true, request: updatedRequest, linkedEventIds, event: await OfficeEvent.findById(linkedEventIds[0]) });
    }

    const wh = weekdayHourInTz(reqRow.start_at, tz) || weekdayHourFromSqlDateTime(reqRow.start_at);
    if (!wh) return res.status(400).json({ error: { message: 'Invalid start time' } });

    let createdEvent = null;
    let createdStandingAssignment = null;
    let createdBookingPlan = null;

    if (normalizedRecurrence === 'ONCE') {
      const slotWindow = parseSlotEndHour(reqRow.start_at, reqRow.end_at, tz);
      if (!slotWindow) return res.status(400).json({ error: { message: 'Invalid start time' } });

      const { events: createdEvents } = await assignOneTimeOfficeBlock({
        officeLocationId: loc.id,
        roomId: chosen.id,
        providerId: reqRow.requested_provider_id,
        dateYmd: slotWindow.date,
        startHour: slotWindow.startHour,
        endHour: slotWindow.endHour,
        createdByUserId: req.user.id,
        markBooked: true,
        eventExtras: {
          source: 'PROVIDER_REQUEST',
          notes: reqRow.requester_notes || null
        }
      });
      createdEvent = createdEvents?.[0] || null;

      if (createdEvent?.id) {
        try {
          const requestServiceLocationId = Number(reqRow.service_location_id || 0) || null;
          await OfficeEvent.markBooked({
            eventId: createdEvent.id,
            bookedProviderId: reqRow.requested_provider_id,
            appointmentTypeCode: validatedSelection.appointmentTypeCode,
            appointmentSubtypeCode: validatedSelection.appointmentSubtypeCode,
            serviceCode: validatedSelection.serviceCode,
            modality: validatedSelection.modality,
            serviceLocationId: requestServiceLocationId,
            addonServiceCodes: validatedSelection.addonServiceCodes || null
          });
          if (Number(reqRow.client_id || 0) > 0) {
            await OfficeEvent.setContextLinkage({
              eventId: createdEvent.id,
              clientId: Number(reqRow.client_id)
            });
          }
          createdEvent = await OfficeEvent.findById(createdEvent.id);
        } catch {
          // best-effort metadata patch
        }
      }

      if (Number(reqRow.client_id || 0) > 0 && createdEvent?.id) {
        try {
          await ensureAppointmentContext({
            officeEventId: createdEvent.id,
            sessionContext: typeof reqRow.session_context_json === 'string' ? JSON.parse(reqRow.session_context_json) : reqRow.session_context_json,
            clientId: Number(reqRow.client_id),
            sourceTimezone: String(loc.timezone || 'America/New_York'),
            actorUserId: req.user.id
          });
        } catch (error) {
          return res.status(409).json({ error: { code: 'BOOKING_INCOMPLETE', message: error.message }, officeEventId: createdEvent.id });
        }
      }
    } else if (!reqRow.client_id) {
      const window = parseSlotEndHour(reqRow.start_at, reqRow.end_at, tz);
      if (!window) return res.status(400).json({error:{message:'Invalid room request time range'}});
      const {assignments, plans} = await assignRecurringOfficeBlock({
        officeLocationId:loc.id, roomId:chosen.id, providerId:reqRow.requested_provider_id,
        weekday:wh.weekdayIndex, startHour:window.startHour, endHour:window.endHour,
        frequency:normalizedRecurrence, startDate:window.date,
        occurrenceCount:Number(reqRow.booked_occurrence_count) || null, createdByUserId:req.user.id
      });
      createdStandingAssignment = assignments[0] || null;
      createdBookingPlan = plans[0] || null;
    } else {
      const assignedFrequency = RECURRING_FREQUENCIES.includes(String(normalizedRecurrence || '').toUpperCase())
        ? String(normalizedRecurrence).toUpperCase()
        : 'WEEKLY';
      createdStandingAssignment = await OfficeStandingAssignment.create({
        officeLocationId: loc.id,
        roomId: chosen.id,
        providerId: reqRow.requested_provider_id,
        weekday: wh.weekdayIndex,
        hour: wh.hour,
        assignedFrequency,
        createdByUserId: req.user.id
      });
      const reqOccurrenceCount = Number.isInteger(Number(reqRow.booked_occurrence_count)) && Number(reqRow.booked_occurrence_count) > 0
        ? Number(reqRow.booked_occurrence_count)
        : null;
      // Normalize DATE objects from mysql2 — String(date).slice(0,10) yields "Sat Jun 27".
      const bookingStartDate = (() => {
        if (wh.date) return wh.date;
        const v = reqRow.start_at;
        if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
        const m = String(v || '').match(/^(\d{4}-\d{2}-\d{2})/);
        return m ? m[1] : new Date().toISOString().slice(0, 10);
      })();
      // Open-ended weekly: do not pass occurrence caps that recreate the Gini fall-off.
      const openEndedWeekly = String(normalizedRecurrence || '').toUpperCase() === 'WEEKLY' && !reqRow.client_id;
      await upsertBookingPlanAndMaterialize({
        standingAssignmentId: createdStandingAssignment.id,
        officeLocationId: loc.id,
        bookedFrequency: RECURRING_FREQUENCIES.includes(String(normalizedRecurrence || '').toUpperCase())
          ? String(normalizedRecurrence).toUpperCase()
          : 'WEEKLY',
        bookingStartDate,
        bookedOccurrenceCount: openEndedWeekly ? null : reqOccurrenceCount,
        createdByUserId: req.user.id,
        bookingOrigin: 'user',
        materializeWeeks: 12
      });
      createdBookingPlan = await OfficeBookingPlan.findActiveByAssignmentId(createdStandingAssignment.id);
      if (createdBookingPlan?.id && reqRow.client_id) {
        const context = typeof reqRow.session_context_json === 'string' ? JSON.parse(reqRow.session_context_json) : (reqRow.session_context_json || {});
        await OfficeBookingPlan.setSessionContext(createdBookingPlan.id, { ...context, agencyId: policyAgencyId,
          clientId: Number(reqRow.client_id), ...validatedSelection, serviceLocationId: reqRow.service_location_id || null });
        OfficeScheduleMaterializer.invalidateOffice(loc.id);
        for (let week = 0; week < 12; week += 1) {
          await OfficeScheduleMaterializer.materializeWeek({ officeLocationId: loc.id,
            weekStartRaw: OfficeScheduleMaterializer.addDays(bookingStartDate, week * 7), createdByUserId: req.user.id });
        }
      }
    }

    const updatedReq = await OfficeBookingRequest.markDecided({
      requestId: reqRow.id,
      status: 'APPROVED',
      decidedByUserId: req.user.id,
      approverComment: req.body?.approverComment ? String(req.body.approverComment).slice(0, 2000) : null
    });

    try {
      if (createdEvent?.id) await queueOfficeEventGoogleSync(createdEvent.id);
    } catch {
      // ignore
    }

    res.json({
      ok: true,
      request: updatedReq,
      event: createdEvent,
      standingAssignment: createdStandingAssignment,
      bookingPlan: createdBookingPlan
    });
  } catch (e) {
    next(e);
  }
};

export const getBookingLocations = async (req, res, next) => {
  try {
    const providerId = Number(req.query?.providerId || req.user.id);
    const agencyId = Number(req.query?.agencyId);
    if (!Number.isSafeInteger(providerId) || providerId < 1 || !Number.isSafeInteger(agencyId) || agencyId < 1) {
      return res.status(400).json({ error: { message: 'Choose an agency and provider.' } });
    }
    if (providerId !== Number(req.user.id) && !canManageSchedule(req.user.role)) return res.status(403).json({ error: { message: 'Access denied' } });
    if (providerId !== Number(req.user.id) && !['super_admin', 'superadmin'].includes(req.user.role)) {
      const actorAgencies = await User.getAgencies(req.user.id);
      if (!actorAgencies.some(row => Number(row.id) === agencyId)) return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const members = await User.getAgencies(providerId);
    if (!members.some(row => Number(row.id) === agencyId)) return res.status(403).json({ error: { message: 'Provider is not assigned to this agency.' } });
    const { filterServiceLocationsForProvider, listUserOfficeIds, listUserSchoolIds } = await import('../services/officeBillingSites.service.js');
    const [locations, offices, schools] = await Promise.all([
      AgencyServiceLocation.listByAgency(agencyId), listUserOfficeIds(providerId), listUserSchoolIds(providerId)
    ]);
    res.json({ providerId, agencyId, serviceLocations: filterServiceLocationsForProvider(locations, offices, schools) });
  } catch (error) { next(error); }
};

const bookingMetadataDefaultsSeededUntil = new Map();
const BOOKING_DEFAULTS_SEED_TTL_MS = 15 * 60 * 1000;

export const getBookingMetadata = async (req, res, next) => {
  try {
    const requestedProviderIdRaw = req.query?.providerId || req.query?.requestedProviderId || req.user.id;
    const requestedProviderId = Number(requestedProviderIdRaw || 0) || Number(req.user.id || 0);
    const requestedProvider = await User.findById(requestedProviderId);
    if (!requestedProvider) {
      return res.status(404).json({ error: { message: 'Provider not found' } });
    }
    if (requestedProviderId !== Number(req.user.id) && !canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can request metadata for another provider' } });
    }

    const requestedAgencyId = Number(req.query?.agencyId || req.body?.agencyId || 0) || null;
    const policyAgencyId = requestedAgencyId || await resolvePolicyAgencyForProvider({
      providerId: requestedProviderId,
      fallbackActorUserId: req.user.id
    });
    // Seed missing defaults once per agency per TTL window instead of writing on every schedule read.
    if (policyAgencyId && (bookingMetadataDefaultsSeededUntil.get(policyAgencyId) || 0) <= Date.now()) {
      await Promise.all([
        ensureAgencyMedicalBillingDefaults(policyAgencyId, { actorUserId: req.user.id }).catch(() => {}),
        ensureTenantServiceSuitesForAgency(policyAgencyId).catch(() => {})
      ]);
      bookingMetadataDefaultsSeededUntil.set(policyAgencyId, Date.now() + BOOKING_DEFAULTS_SEED_TTL_MS);
    }
    const metadata = await getSchedulingBookingMetadata({
      agencyId: policyAgencyId,
      businessType:String(req.query.businessType||'')||null,
      userRole: requestedProvider.role,
      providerCredentialText: requestedProvider.credential,
        providerId: requestedProvider.id
    });

    let serviceCodes = Array.isArray(metadata.eligibleServiceCodes) ? [...metadata.eligibleServiceCodes] : [];
    let serviceLocations = [];
    if (policyAgencyId) {
      try {
        let medicalCodes = await AgencyMedicalServiceCode.listByAgency(policyAgencyId);
        medicalCodes = filterCodesForProviderTier(medicalCodes, metadata.credentialTier);
        const byCode = new Map(
          serviceCodes.map((row) => [String(row?.code || row?.service_code || '').toUpperCase(), row])
        );
        for (const row of medicalCodes) {
          const code = String(row.service_code || row.serviceCode || '').toUpperCase();
          if (!code) continue;
          const existing = byCode.get(code) || {};
          const tiers = parseAllowedCredentialTiers(row.allowed_credential_tiers_json);
          const merged = {
            ...existing,
            code,
            label: (() => {
              const code = String(row.service_code || row.serviceCode || '').toUpperCase();
              const desc = String(row.description || existing.label || '').trim();
              if (code && desc && desc.toUpperCase() !== code) return `${code} — ${desc}`;
              return desc || code || existing.label || code;
            })(),
            minDurationMinutes: row.min_minutes ?? row.minMinutes ?? existing.minDurationMinutes ?? null,
            unitMinutes: row.unit_minutes ?? row.unitMinutes ?? existing.unitMinutes ?? null,
            maxUnitsPerDay: row.max_units_per_day ?? row.maxUnitsPerDay ?? existing.maxUnitsPerDay ?? null,
            maxUnitsPerSession: row.max_units_per_session ?? row.maxUnitsPerSession ?? null,
            unitCalcMode: row.unit_calc_mode || row.unitCalcMode || null,
            maxMinutes: row.max_minutes ?? row.maxMinutes ?? null,
            overflowServiceCode: row.overflow_service_code || row.overflowServiceCode || null,
            overflowAtMinutes: row.overflow_at_minutes ?? row.overflowAtMinutes ?? null,
            allowedCredentialTiers: tiers,
            allowedPlaceOfService: (() => {
              const raw = row.allowed_place_of_service_json;
              if (Array.isArray(raw)) return raw.map((p) => String(p || '').trim()).filter(Boolean);
              if (typeof raw === 'string' && raw.trim()) {
                try {
                  const parsed = JSON.parse(raw);
                  return Array.isArray(parsed)
                    ? parsed.map((p) => String(p || '').trim()).filter(Boolean)
                    : [];
                } catch {
                  return [];
                }
              }
              return [];
            })(),
            defaultPlaceOfService: row.default_place_of_service || row.defaultPlaceOfService || null,
            isAddon: Number(row.is_addon || row.isAddon || 0) === 1,
            sessionMode: String(row.session_mode || row.sessionMode || 'either').toLowerCase(),
            medical: true
          };
          byCode.set(code, merged);
        }

        // Union with tenant booking suite (mental health) so schedule sees the same codes.
        try {
          const tenantSvcs = await TenantService.listForAgency(policyAgencyId, { includeInactive: false });
          const clinicalTypes = new Set(['mental_health']);
          for (const svc of tenantSvcs || []) {
            if (!clinicalTypes.has(String(svc.businessType || ''))) continue;
            const code = String(svc.serviceCode || '').trim().toUpperCase();
            if (!code) continue;
            const existing = byCode.get(code) || {};
            byCode.set(code, {
              ...existing,
              code,
              label: existing.label || svc.name || code,
              tenantServiceId: svc.id,
              defaultDurationMinutes: svc.defaultDurationMinutes || existing.defaultDurationMinutes || null,
              fromTenantSuite: true,
              medical: !!existing.medical
            });
          }
        } catch {
          // tenant_services may not exist yet
        }

        serviceCodes = [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
      } catch {
        // medical service code table may not exist yet
      }
      try {
        serviceLocations = await AgencyServiceLocation.listByAgency(policyAgencyId);
        const {
          filterServiceLocationsForProvider,
          listUserOfficeIds,
          listUserSchoolIds
        } = await import('../services/officeBillingSites.service.js');
        const officeIds = await listUserOfficeIds(requestedProviderId || req.user.id);
        const schoolIds = await listUserSchoolIds(requestedProviderId || req.user.id);
        serviceLocations = filterServiceLocationsForProvider(serviceLocations, officeIds, schoolIds);
      } catch {
        serviceLocations = [];
      }
    }

    // Medical/tenant rows enrich labels and billing details; they cannot add
    // options rejected by the same eligibility check used to save a booking.
    const approvedCodes = new Map(metadata.eligibleServiceCodes.map(row => [row.code, row]));
    serviceCodes = metadata.careEligibility.canProvideCare ? serviceCodes
      .filter(row => approvedCodes.has(row.code))
      .map(row => ({ ...row,
        defaultDurationMinutes: bookingServiceDuration(row),
        minDurationMinutes: Math.max(Number(row.minDurationMinutes) || 0,
          Number(approvedCodes.get(row.code).minDurationMinutes) || 0) || null
      })) : [];

    const clientBookingIssue = await clinicalBookingContextIssue({ agencyId: policyAgencyId, providerId: requestedProviderId,
      clientIds: String(req.query.clientIds || req.query.clientId || '').split(',').map(Number).filter(id => id > 0).slice(0, 50),
      businessType: String(req.query.businessType || '') });
    let diagnosticBookingIssue = clientBookingIssue || (!metadata.careEligibility.canProvideCare ? metadata.careEligibility.reason : '');
    if (!diagnosticBookingIssue && !approvedCodes.has('90791')) {
      const rule = await resolvePolicyRuleForServiceCode({
        agencyId: policyAgencyId, serviceCode: '90791', credentialTier: metadata.credentialTier
      });
      if (rule?.enabledForAgency === false) diagnosticBookingIssue = '90791 is disabled in this agency’s scheduling catalog.';
      else if (rule?.allowedForCredentialTier === false) diagnosticBookingIssue = 'The provider’s credential tier is not eligible to book 90791.';
      else diagnosticBookingIssue = 'The agency’s scheduling catalog does not offer 90791 for this provider. Review the service-code and credential settings.';
    }

    return res.json({
      careEligibility: metadata.careEligibility,
      clientBookingIssue,
      diagnosticBookingIssue,
      meetingPolicy: await externalMeetingPolicy({agencyId:policyAgencyId,provider:requestedProvider}),
      providerId: requestedProviderId,
      agencyId: policyAgencyId,
      credentialTier: metadata.credentialTier,
      appointmentTypes: metadata.appointmentTypes,
      appointmentSubtypes: metadata.appointmentSubtypes,
      serviceCodes: clientBookingIssue ? [] : serviceCodes,
      serviceLocations
    });
  } catch (e) {
    next(e);
  }
};

export const denyOfficeBookingRequest = (req,res,next) => runOfficeDecision(req,res,next,{source:'booking',action:'deny',handler:denyOfficeBookingRequestImpl});
const denyOfficeBookingRequestImpl = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can deny booking requests' } });
    }

    const id = parseInt(req.params.id, 10);
    if (!id) return res.status(400).json({ error: { message: 'Invalid request id' } });

    const reqRow = await OfficeBookingRequest.findById(id);
    if (!reqRow) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(reqRow.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Request is not pending' } });
    }

    const loc = await OfficeLocation.findById(reqRow.office_location_id);
    if (!loc) return res.status(404).json({ error: { message: 'Office location not found' } });
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const updatedReq = await OfficeBookingRequest.markDecided({
      requestId: reqRow.id,
      status: 'DENIED',
      decidedByUserId: req.user.id,
      approverComment: req.body?.approverComment ? String(req.body.approverComment).slice(0, 2000) : null
    });
    if (String(reqRow.request_type || '').toUpperCase() === DELETE_EVENT_REQUEST_TYPE) {
      try {
        const meta = parseJsonSafely(reqRow.requester_notes) || {};
        const auditAgencyId = await resolveAuditAgencyIdForOffice(loc.id, req.user.id);
        if (auditAgencyId) {
          await AdminAuditLog.logAction({
            actionType: 'OFFICE_EVENT_DELETE_DENIED',
            actorUserId: Number(req.user?.id || 0) || null,
            targetUserId: Number(reqRow.requested_provider_id || 0) || null,
            agencyId: auditAgencyId,
            metadata: {
              requestId: Number(reqRow.id || 0) || null,
              officeEventId: Number(meta?.eventId || 0) || null,
              officeLocationId: Number(loc.id || 0) || null
            }
          });
        }
      } catch {
        // best-effort audit logging
      }
    }

    if (String(reqRow.request_type || '').toUpperCase() === DROP_ASSIGNMENT_REQUEST_TYPE) {
      // Admin kept the slot — reset the forfeit warning clock so the 42-day window restarts.
      const meta = parseJsonSafely(reqRow.requester_notes) || {};
      const targetAssignmentId = Number(meta?.standingAssignmentId || 0) || 0;
      if (targetAssignmentId) {
        try {
          await pool.execute(
            `UPDATE office_standing_assignments
             SET last_forfeit_warning_at = NULL, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [targetAssignmentId]
          );
        } catch {
          // best-effort reset
        }
        const providerId = Number(reqRow.requested_provider_id || 0);
        const auditAgencyId = await resolveAuditAgencyIdForOffice(loc.id, req.user.id);
        const slotLabel = String(meta?.slotLabel || loc.name || 'office slot');
        if (providerId && auditAgencyId) {
          try {
            await createNotificationAndDispatch({
              type: 'office_schedule_drop_review_kept',
              severity: 'info',
              title: 'Office slot kept by admin',
              message: `An admin has reviewed your office slot (${slotLabel}) and decided to keep it active. Please remember to book it when you have sessions.`,
              userId: providerId,
              agencyId: auditAgencyId,
              relatedEntityType: 'office_standing_assignment',
              relatedEntityId: targetAssignmentId,
              actorSource: 'Office Scheduling'
            });
          } catch {
            // best-effort notification
          }
          try {
            await AdminAuditLog.logAction({
              actionType: 'OFFICE_ASSIGNMENT_DROP_DENIED',
              actorUserId: Number(req.user?.id || 0) || null,
              targetUserId: providerId,
              agencyId: auditAgencyId,
              metadata: {
                requestId: Number(reqRow.id || 0) || null,
                standingAssignmentId: targetAssignmentId,
                officeLocationId: Number(loc.id || 0) || null
              }
            });
          } catch {
            // best-effort audit logging
          }
        }
      }
    }

    res.json({ ok: true, request: updatedReq });
  } catch (e) {
    next(e);
  }
};

// Public read-only board (no login). Requires ?key=ACCESS_KEY.
export const publicBoard = async (req, res, next) => {
  try {
    const { locationId } = req.params;
    const { key, startAt, endAt } = req.query;

    if (!key) {
      return res.status(403).json({ error: { message: 'Access key required' } });
    }

    const loc = await OfficeLocation.findById(parseInt(locationId));
    if (!loc || !loc.is_active) {
      return res.status(404).json({ error: { message: 'Location not found' } });
    }
    if (loc.access_key !== key) {
      return res.status(403).json({ error: { message: 'Invalid access key' } });
    }

    const windowStart = startAt || new Date().toISOString().slice(0, 10) + 'T00:00:00.000Z';
    const windowEnd = endAt || new Date().toISOString().slice(0, 10) + 'T23:59:59.000Z';

    const rooms = await OfficeRoom.findByLocation(parseInt(locationId));
    const assignments = await OfficeRoomAssignment.findAssignmentsForLocationWindow({
      locationId: parseInt(locationId),
      startAt: windowStart,
      endAt: windowEnd
    });

    const assignmentByRoom = new Map();
    for (const a of assignments) {
      if (!assignmentByRoom.has(a.room_id)) assignmentByRoom.set(a.room_id, a);
    }

    const pending = await OfficeRoomRequest.listPendingForLocation(parseInt(locationId));
    const pendingByRoom = new Map();
    for (const r of pending) {
      if (r.start_at < windowEnd && r.end_at > windowStart) pendingByRoom.set(r.room_id, true);
    }

    const status = rooms.map((room) => {
      const a = assignmentByRoom.get(room.id);
      if (a) {
        return {
          roomId: room.id,
          roomName: room.name,
          svgRoomId: room.svg_room_id,
          status: 'occupied',
          clinicianDisplayName: formatClinicianName(a.first_name, a.last_name)
        };
      }
      if (pendingByRoom.get(room.id)) {
        return { roomId: room.id, roomName: room.name, svgRoomId: room.svg_room_id, status: 'pending', clinicianDisplayName: null };
      }
      return { roomId: room.id, roomName: room.name, svgRoomId: room.svg_room_id, status: 'available', clinicianDisplayName: null };
    });

    res.json({
      location: { id: loc.id, name: loc.name, timezone: loc.timezone, svg_markup: loc.svg_markup },
      window: { startAt: windowStart, endAt: windowEnd },
      rooms: status
    });
  } catch (e) {
    next(e);
  }
};

// Admin utilities (create location/room + update svg)
export const createLocation = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can create locations' } });
    }

    const { agencyId, name, timezone, svgMarkup } = req.body;
    if (!agencyId || !name) return res.status(400).json({ error: { message: 'agencyId and name are required' } });

    // Must belong to agency unless super_admin
    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = userAgencies.some((a) => a.id === parseInt(agencyId));
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const loc = await OfficeLocation.create({ agencyId: parseInt(agencyId), name, timezone, svgMarkup: svgMarkup || null });
    // Ensure join table contains the creating agency (best-effort; OfficeLocation.create also does this).
    try {
      await OfficeLocationAgency.add({ officeLocationId: loc.id, agencyId: parseInt(agencyId) });
    } catch {
      // ignore
    }
    res.status(201).json(loc);
  } catch (e) {
    next(e);
  }
};

export const updateLocation = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Only CPA/admin can update locations' } });
    }

    const { id } = req.params;
    const loc = await OfficeLocation.findById(parseInt(id));
    if (!loc) return res.status(404).json({ error: { message: 'Location not found' } });

    if (req.user.role !== 'super_admin') {
      const userAgencies = await User.getAgencies(req.user.id);
      const ok = await OfficeLocationAgency.userHasAccess({
        officeLocationId: loc.id,
        agencyIds: userAgencies.map((a) => a.id)
      });
      if (!ok) return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const updated = await OfficeLocation.update(loc.id, {
      name: req.body.name,
      timezone: req.body.timezone,
      svg_markup: req.body.svgMarkup,
      is_active: req.body.isActive,
      street_address: req.body.streetAddress,
      city: req.body.city,
      state: req.body.state,
      postal_code: req.body.postalCode
    });
    res.json(updated);
  } catch (e) {
    next(e);
  }
};

// The older floor-plan URL uses the same numbered/type-aware room writer.
export const createRoom = async (req, res, next) => {
  const { createRoom: createConfiguredRoom } = await import('./officeSettings.controller.js');
  req.params.officeId = req.params.locationId;
  return createConfiguredRoom(req, res, next);
};

// ─── Slot-conflict resolver (booking reinstatement) ──────────────────────────

export const getOfficeScheduleIntegrityDiagnostics = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can view office schedule diagnostics' } });
    }
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) {
      return res.json({
        summary: { duplicateActiveEvents: 0, duplicateActiveStandingAssignments: 0, providerDoubleBookings: 0 },
        duplicateActiveEvents: [],
        duplicateActiveStandingAssignments: [],
        providerDoubleBookings: []
      });
    }
    const result = await scanIntegrityIssues({ agencyIds });
    return res.json(result);
  } catch (e) {
    next(e);
  }
};

export const autoResolveOfficeScheduleIntegrity = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can auto-resolve integrity issues' } });
    }
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) {
      return res.json({
        autoResolved: { events: 0, standingAssignments: 0 },
        summary: { duplicateActiveEvents: 0, duplicateActiveStandingAssignments: 0, providerDoubleBookings: 0 },
        duplicateActiveEvents: [],
        duplicateActiveStandingAssignments: [],
        providerDoubleBookings: []
      });
    }
    const result = await autoResolveIntegrityIssues({ agencyIds });
    return res.json(result);
  } catch (e) {
    next(e);
  }
};

export const resolveIntegrityConflict = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can resolve integrity conflicts' } });
    }

    const { action, eventId, assignmentId } = req.body;

    if (action === 'cancelEvent') {
      if (!eventId) return res.status(400).json({ error: { message: 'eventId required' } });
      const [result] = await pool.execute(
        `UPDATE office_events SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = ? AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
        [Number(eventId)]
      );
      if (!result.affectedRows) {
        return res.status(404).json({ error: { message: 'Event not found or already cancelled' } });
      }
      return res.json({ ok: true });
    }

    if (action === 'deactivateAssignment') {
      if (!assignmentId) return res.status(400).json({ error: { message: 'assignmentId required' } });
      await pool.execute(
        `UPDATE office_standing_assignments SET is_active = FALSE, updated_at = NOW()
         WHERE id = ? AND is_active = TRUE`,
        [Number(assignmentId)]
      );
      // Also cancel all future materialized events for this assignment so the
      // grid clears immediately without waiting for the next materializer run.
      await pool.execute(
        `UPDATE office_events
         SET status = 'CANCELLED', updated_at = NOW()
         WHERE standing_assignment_id = ?
           AND start_at >= NOW()
           AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
        [Number(assignmentId)]
      );
      return res.json({ ok: true });
    }

    return res.status(400).json({ error: { message: `Unknown action: ${action}` } });
  } catch (e) {
    next(e);
  }
};

export const cleanupInactiveProviderBookings = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Only schedule managers can run provider cleanup' } });
    }
    const result = await OfficeScheduleWatchdogService.cleanupInactiveProviderBookings();
    return res.json(result);
  } catch (e) {
    next(e);
  }
};

export const availableRoomsForSlot = async (req, res, next) => {
  try {
    // Any authenticated staff can check open rooms when requesting office space.
    if (!req.user?.id) {
      return res.status(401).json({ error: { message: 'Unauthorized' } });
    }
    const { locationId, startAt, endAt, excludeRoomId } = req.query;
    if (!locationId || !startAt || !endAt) {
      return res.status(400).json({ error: { message: 'locationId, startAt and endAt are required' } });
    }
    const locId = Number(locationId);
    const office = await OfficeLocation.findById(locId);
    if(!office)return res.status(404).json({error:{message:'Office location not found'}});
    if(req.user.role!=='super_admin'){
      const agencies=await User.getAgencies(req.user.id);
      if(!await OfficeLocationAgency.userHasAccess({officeLocationId:locId,agencyIds:agencies.map(a=>a.id)}))return res.status(403).json({error:{message:'Office access required'}});
    }
    const excludeId = excludeRoomId ? Number(excludeRoomId) : null;
    const recurrenceInfo = normalizeOfficeRequestRecurrence({
      recurrenceRaw: req.query?.recurrence || req.query?.frequency || 'ONCE',
      occurrenceCountRaw: req.query?.occurrenceCount ?? req.query?.bookedOccurrenceCount ?? null
    });
    if (req.query.sessionBooking === 'true') {
      const occurrenceCount = recurrenceInfo.recurrence === 'ONCE' ? 1
        : Math.min(104, Math.max(1, Number.parseInt(req.query.occurrenceCount, 10) || 6));
      const providerId = Number(req.query.providerId || req.user.id);
      if (!Number.isSafeInteger(providerId) || providerId < 1) {
        return res.status(400).json({ error: { message: 'Choose a valid provider.' } });
      }
      if (providerId !== Number(req.user.id)) {
        const actor = await User.findById(req.user.id);
        const permitted = canManageSchedule(req.user.role) || (actor && User.isSupervisor(actor)
          && await User.supervisorHasAccess(req.user.id, providerId, null));
        const agencies = permitted ? await User.getAgencies(providerId) : [];
        if (!permitted || !await OfficeLocationAgency.userHasAccess({ officeLocationId: locId, agencyIds: agencies.map(a => Number(a.id)) })) {
          return res.status(403).json({ error: { message: 'Scheduling access to this provider and office is required.' } });
        }
      }
      const timeZone = office.timezone || 'America/Denver';
      const sessionStart = clientScheduleInstantToUtcMysql(startAt, timeZone);
      const sessionEnd = clientScheduleInstantToUtcMysql(endAt, timeZone);
      const block = roomBlockForSession(sessionStart, sessionEnd, timeZone);
      const { rooms, dates, duplicate } = await findBookableOfficeRooms(pool, {
        officeId: locId, providerId, startAt: block.startAt, endAt: block.endAt,
        recurrence: recurrenceInfo.recurrence, occurrenceCount,
        excludeRoomId: excludeId, sessionBooking: true, preview: true
      });
      const roomType = req.query.roomType || 'counseling';
      return res.json({
        rooms: rooms.map(room => ({
          id: room.id, name: room.name, label: room.label, roomNumber: room.room_number,
          roomType: room.type_names, photoUrl: room.photo_url,
          ...(room.requiresSelection ? { stateLabel: 'Your office reservation' } : {})
        })),
        anyRoomAvailable: rooms.some(room => !room.requiresSelection && roomCategory(room) === roomType),
        checkedOccurrences: dates.length,
        roomBlock: { startAt: utcMysqlToIso(block.startAt), endAt: utcMysqlToIso(block.endAt), timeZone,
          includesBuffer: block.startAt !== sessionStart || block.endAt !== sessionEnd },
        ...(duplicate ? { availabilityMessage: 'You already have a pending office request for this time.' } : {})
      });
    }
    const windows = officeAvailabilityWindows(startAt,endAt,recurrenceInfo.recurrence,recurrenceInfo.occurrenceCount,office.timezone || 'America/Denver');
    if (!windows.length) {
      return res.status(400).json({ error: { message: 'Could not build occurrence windows' } });
    }

    // Single-window fast path (legacy SQL). Multi-window uses isRoomOpenAt so standing
    // assignments / soft holds on later occurrences also exclude the room.
    if (windows.length === 1) {
      const w = windows[0];
      const params = [locId, excludeId, locId, w.endAt, w.startAt];
      let rooms;
      try {
        const [rows] = await pool.execute(
          `SELECT r.id, r.name, r.label, r.room_number, (SELECT GROUP_CONCAT(t.name ORDER BY t.sort_order,t.name SEPARATOR ' · ') FROM office_room_type_links k JOIN office_room_types t ON t.id=k.room_type_id AND t.is_active=1 WHERE k.room_id=r.id) AS room_type, r.photo_url
           FROM office_rooms r
           WHERE r.location_id = ?
             AND (r.is_active = TRUE OR r.is_active IS NULL)
             AND r.id != COALESCE(?, -1)
             AND r.id NOT IN (
               SELECT DISTINCT e.room_id
               FROM office_events e
               WHERE e.office_location_id = ?
                 AND e.room_id IS NOT NULL
                 AND e.start_at < ?
                 AND e.end_at > ?
                 AND UPPER(COALESCE(e.status,'')) NOT IN ('CANCELLED','CANCELED','RELEASED')
                 AND (UPPER(COALESCE(e.status,''))='BOOKED' OR UPPER(COALESCE(e.slot_state,'')) IN ('ASSIGNED_BOOKED','COMPANY_HOLD'))
             )
           ORDER BY (r.room_number IS NULL) ASC, r.room_number ASC, r.name ASC`,
          params
        );
        rooms = rows;
      } catch (colErr) {
        if (!String(colErr?.message || '').includes('photo_url')) throw colErr;
        const [rows] = await pool.execute(
          `SELECT r.id, r.name, r.label, r.room_number, (SELECT GROUP_CONCAT(t.name ORDER BY t.sort_order,t.name SEPARATOR ' · ') FROM office_room_type_links k JOIN office_room_types t ON t.id=k.room_type_id AND t.is_active=1 WHERE k.room_id=r.id) AS room_type
           FROM office_rooms r
           WHERE r.location_id = ?
             AND (r.is_active = TRUE OR r.is_active IS NULL)
             AND r.id != COALESCE(?, -1)
             AND r.id NOT IN (
               SELECT DISTINCT e.room_id
               FROM office_events e
               WHERE e.office_location_id = ?
                 AND e.room_id IS NOT NULL
                 AND e.start_at < ?
                 AND e.end_at > ?
                 AND UPPER(COALESCE(e.status,'')) NOT IN ('CANCELLED','CANCELED','RELEASED')
                 AND (UPPER(COALESCE(e.status,''))='BOOKED' OR UPPER(COALESCE(e.slot_state,'')) IN ('ASSIGNED_BOOKED','COMPANY_HOLD'))
             )
           ORDER BY (r.room_number IS NULL) ASC, r.room_number ASC, r.name ASC`,
          params
        );
        rooms = rows;
      }
      // Still apply standing/soft-hold checks for the single window.
      const tz = office.timezone || 'America/Denver';
      const open = [];
      for (const r of rooms || []) {
        // eslint-disable-next-line no-await-in-loop
        const ok = await isRoomOpenAt({
          officeLocationId: locId,
          roomId: r.id,
          startAt: w.startAt,
          endAt: w.endAt,
          officeTimeZone: tz
        });
        if (ok) open.push(r);
      }
      rooms = open;
      return res.json({
        rooms: (rooms || []).map((r) => ({
          id: r.id,
          name: r.name,
          label: r.label,
          roomNumber: r.room_number ?? null,
          room_number: r.room_number ?? null,
          roomType: r.room_type || null,
          photoUrl: r.photo_url || null,
          photo_url: r.photo_url || null
        })),
        recurrence: recurrenceInfo.recurrence,
        occurrenceCount: recurrenceInfo.occurrenceCount,
        checkedOccurrences: windows.length
      });
    }

    const tz = office.timezone || 'America/Denver';
    const catalog = await OfficeRoom.findByLocation(locId);
    const openRooms = [];
    for (const r of catalog || []) {
      if (excludeId && Number(r.id) === excludeId) continue;
      if (r.is_active === false) continue;
      let allOpen = true;
      for (const w of windows) {
        // eslint-disable-next-line no-await-in-loop
        const ok = await isRoomOpenAt({
          officeLocationId: locId,
          roomId: r.id,
          startAt: w.startAt,
          endAt: w.endAt,
          officeTimeZone: tz
        });
        if (!ok) {
          allOpen = false;
          break;
        }
      }
      if (allOpen) openRooms.push(r);
    }
    openRooms.sort((a, b) => {
      const an = a.room_number == null ? 1 : 0;
      const bn = b.room_number == null ? 1 : 0;
      if (an !== bn) return an - bn;
      return Number(a.room_number || 0) - Number(b.room_number || 0)
        || String(a.name || '').localeCompare(String(b.name || ''));
    });
    return res.json({
      rooms: openRooms.map((r) => ({
        id: r.id,
        name: r.name,
        label: r.label,
        roomNumber: r.room_number ?? null,
        room_number: r.room_number ?? null,
        roomType: r.room_type || null,
        photoUrl: r.photo_url || null,
        photo_url: r.photo_url || null
      })),
      recurrence: recurrenceInfo.recurrence,
      occurrenceCount: recurrenceInfo.occurrenceCount,
      checkedOccurrences: windows.length
    });
  } catch (e) {
    next(e);
  }
};

/** Provider (or admin) withdraws their own PENDING booking request before replacing it. */
export const withdrawOfficeBookingRequest = async (req, res, next) => {
  try {
    if (!req.user?.id) {
      return res.status(401).json({ error: { message: 'Unauthorized' } });
    }
    const requestId = parseInt(req.params.id, 10);
    if (!requestId) return res.status(400).json({ error: { message: 'Invalid request id' } });
    const row = await OfficeBookingRequest.findById(requestId);
    if (!row) return res.status(404).json({ error: { message: 'Request not found' } });
    if (String(row.status || '').toUpperCase() !== 'PENDING') {
      return res.status(409).json({ error: { message: 'Only pending requests can be withdrawn' } });
    }
    const actorId = Number(req.user.id);
    const isOwner = Number(row.requested_provider_id) === actorId;
    if (!isOwner && !canManageSchedule(req.user.role)) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }
    const updated = await OfficeBookingRequest.markDecided({
      requestId,
      status: 'CANCELLED',
      decidedByUserId: actorId,
      approverComment: 'Withdrawn by requester — replaced by updated date/time/frequency'
    });
    return res.json({ ok: true, request: updated });
  } catch (e) {
    next(e);
  }
};

export const rebookEvent = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) {
      return res.status(403).json({ error: { message: 'Forbidden' } });
    }
    const { eventId, newRoomId } = req.body;
    if (!eventId || !newRoomId) {
      return res.status(400).json({ error: { message: 'eventId and newRoomId are required' } });
    }
    // Verify the target room is genuinely open (no active overlapping event).
    const [existingRows] = await pool.execute(
      `SELECT e2.id
       FROM office_events e
       JOIN office_events e2 ON e2.room_id = ?
         AND e2.start_at < e.end_at
         AND e2.end_at > e.start_at
         AND e2.id != e.id
         AND (e2.status IS NULL OR UPPER(e2.status) <> 'CANCELLED')
       WHERE e.id = ?
       LIMIT 1`,
      [Number(newRoomId), Number(eventId)]
    );
    if (existingRows.length) {
      return res.status(409).json({ error: { message: 'That room already has a booking in this time slot' } });
    }
    const [result] = await pool.execute(
      `UPDATE office_events SET room_id = ?, updated_at = NOW() WHERE id = ?`,
      [Number(newRoomId), Number(eventId)]
    );
    if (!result.affectedRows) {
      return res.status(404).json({ error: { message: 'Event not found' } });
    }
    return res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const getSlotConflicts = async (req, res, next) => {
  try {
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) return res.json({ conflicts: [] });

    const placeholders = agencyIds.map(() => '?').join(',');

    // ── Type 1: restored slots (RELEASED) that now clash with an active booking ─
    const [restoredRows] = await pool.execute(
      `SELECT
         'released_vs_booked'                                  AS conflict_type,
         oe_rel.id                                             AS released_event_id,
         oe_con.id                                             AS conflict_event_id,
         oe_rel.room_id,
         r.name                                                AS room_name,
         r.label                                               AS room_label,
         r.room_number,
         ol.name                                               AS office_name,
         oe_rel.office_location_id,
         oe_rel.start_at,
         oe_rel.end_at,
         oe_rel.assigned_provider_id                          AS original_provider_id,
         CONCAT(u_orig.first_name, ' ', u_orig.last_name)     AS original_provider_name,
         oe_con.assigned_provider_id                          AS current_provider_id,
         CONCAT(u_cur.first_name, ' ', u_cur.last_name)       AS current_provider_name,
         oe_con.slot_state                                     AS current_slot_state,
         oe_rel.standing_assignment_id,
         osa.assigned_frequency
       FROM office_events oe_rel
       JOIN office_standing_assignments osa
         ON osa.id = oe_rel.standing_assignment_id AND osa.is_active = TRUE
       JOIN office_location_agencies ola
         ON ola.office_location_id = oe_rel.office_location_id AND ola.agency_id IN (${placeholders})
       JOIN office_rooms r   ON r.id  = oe_rel.room_id
       JOIN office_locations ol ON ol.id = oe_rel.office_location_id
       LEFT JOIN users u_orig ON u_orig.id = oe_rel.assigned_provider_id
       JOIN office_events oe_con
         ON oe_con.room_id   = oe_rel.room_id
         AND oe_con.start_at = oe_rel.start_at
         AND oe_con.id      <> oe_rel.id
         AND oe_con.slot_state IN ('ASSIGNED_BOOKED','ASSIGNED_AVAILABLE')
         AND (oe_con.status IS NULL OR UPPER(oe_con.status) NOT IN ('CANCELLED','RELEASED'))
       LEFT JOIN users u_cur ON u_cur.id = oe_con.assigned_provider_id
       WHERE oe_rel.slot_state      = 'ASSIGNED_AVAILABLE'
         AND oe_rel.status          = 'RELEASED'
         AND oe_rel.booking_plan_id IS NULL
         AND oe_rel.start_at       >= NOW()
       ORDER BY oe_rel.start_at ASC, ol.name ASC, r.label ASC`,
      agencyIds
    );

    // ── Type 3: orphaned released — future RELEASED slot with no one else there ─
    // Provider's booking was dropped; the slot is empty now (no conflict with another
    // booked provider) but still needs to be either restored or dismissed.
    const [orphanedRows] = await pool.execute(
      `SELECT
         'orphaned_released'                                       AS conflict_type,
         oe.id                                                     AS released_event_id,
         NULL                                                      AS conflict_event_id,
         oe.room_id,
         r.name                                                    AS room_name,
         r.label                                                   AS room_label,
         r.room_number,
         ol.name                                                   AS office_name,
         oe.office_location_id,
         oe.start_at,
         oe.end_at,
         oe.assigned_provider_id                                   AS original_provider_id,
         CONCAT(u_orig.first_name, ' ', u_orig.last_name)         AS original_provider_name,
         NULL                                                      AS current_provider_id,
         NULL                                                      AS current_provider_name,
         oe.updated_at                                             AS released_at,
         oe.standing_assignment_id,
         osa.assigned_frequency
       FROM office_events oe
       JOIN office_standing_assignments osa
         ON osa.id = oe.standing_assignment_id
       JOIN office_location_agencies ola
         ON ola.office_location_id = oe.office_location_id AND ola.agency_id IN (${placeholders})
       JOIN office_rooms r   ON r.id  = oe.room_id
       JOIN office_locations ol ON ol.id = oe.office_location_id
       LEFT JOIN users u_orig ON u_orig.id = oe.assigned_provider_id
       WHERE oe.slot_state      = 'ASSIGNED_AVAILABLE'
         AND oe.status          = 'RELEASED'
         AND oe.booking_plan_id IS NULL
         AND oe.start_at       >= NOW()
         AND NOT EXISTS (
           SELECT 1 FROM office_events oe2
           WHERE oe2.room_id    = oe.room_id
             AND oe2.start_at   = oe.start_at
             AND oe2.id        <> oe.id
             AND oe2.slot_state = 'ASSIGNED_BOOKED'
             AND (oe2.status IS NULL OR UPPER(oe2.status) NOT IN ('CANCELLED','RELEASED'))
         )
       ORDER BY oe.start_at ASC, ol.name ASC, r.label ASC`,
      agencyIds
    );

    // ── Type 2: true double-bookings — two ASSIGNED_BOOKED events same room+time ─
    const [doubleRows] = await pool.execute(
      `SELECT
         'double_booked'                                        AS conflict_type,
         oe_a.id                                                AS event_a_id,
         oe_b.id                                                AS event_b_id,
         oe_a.room_id,
         r.name                                                 AS room_name,
         r.label                                                AS room_label,
         r.room_number,
         ol.name                                                AS office_name,
         oe_a.office_location_id,
         oe_a.start_at,
         oe_a.end_at,
         oe_a.booked_provider_id                               AS provider_a_id,
         CONCAT(ua.first_name, ' ', ua.last_name)              AS provider_a_name,
         oe_b.booked_provider_id                               AS provider_b_id,
         CONCAT(ub.first_name, ' ', ub.last_name)              AS provider_b_name,
         oe_a.booking_plan_id                                   AS plan_a_id,
         oe_b.booking_plan_id                                   AS plan_b_id
       FROM office_events oe_a
       JOIN office_events oe_b
         ON  oe_b.room_id    = oe_a.room_id
         AND oe_b.start_at   = oe_a.start_at
         AND oe_b.id         > oe_a.id
         AND oe_b.slot_state = 'ASSIGNED_BOOKED'
         AND (oe_b.status IS NULL OR UPPER(oe_b.status) NOT IN ('CANCELLED','RELEASED'))
         AND oe_b.booked_provider_id IS NOT NULL
         AND oe_b.booked_provider_id <> oe_a.booked_provider_id
       JOIN office_location_agencies ola
         ON ola.office_location_id = oe_a.office_location_id AND ola.agency_id IN (${placeholders})
       JOIN office_rooms r   ON r.id  = oe_a.room_id
       JOIN office_locations ol ON ol.id = oe_a.office_location_id
       JOIN users ua ON ua.id = oe_a.booked_provider_id
       JOIN users ub ON ub.id = oe_b.booked_provider_id
       WHERE oe_a.slot_state = 'ASSIGNED_BOOKED'
         AND (oe_a.status IS NULL OR UPPER(oe_a.status) NOT IN ('CANCELLED','RELEASED'))
         AND oe_a.booked_provider_id IS NOT NULL
         AND oe_a.start_at >= NOW()
       ORDER BY oe_a.start_at ASC, ol.name ASC, r.label ASC`,
      agencyIds
    );

    const conflicts = [
      ...(restoredRows || []),
      ...(orphanedRows || []),
      ...(doubleRows || [])
    ].sort((a, b) => new Date(a.start_at) - new Date(b.start_at));

    res.json({ conflicts });
  } catch (e) {
    next(e);
  }
};

export const resolveSlotConflict = async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { conflictType = 'released_vs_booked', action } = req.body || {};

    // ── Agency access helper ──────────────────────────────────────────────────
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    const checkAccess = async (officeLocationId) => {
      if (!agencyIds.length) return true;
      const ph = agencyIds.map(() => '?').join(',');
      const [[row]] = await conn.execute(
        `SELECT 1 FROM office_location_agencies WHERE office_location_id = ? AND agency_id IN (${ph}) LIMIT 1`,
        [officeLocationId, ...agencyIds]
      );
      return !!row;
    };

    await conn.beginTransaction();

    if (conflictType === 'orphaned_released') {
      // ── Restore or dismiss an orphaned RELEASED slot (no one else in the slot) ─
      const { releasedEventId } = req.body || {};
      if (!releasedEventId || !['restore', 'dismiss'].includes(action)) {
        await conn.rollback();
        return res.status(400).json({ error: { message: 'releasedEventId and action (restore|dismiss) are required for orphaned_released' } });
      }
      const relId = Number(releasedEventId);
      const [relRows] = await conn.execute(
        `SELECT oe.*, osa.provider_id AS assignment_provider_id, osa.is_active AS assignment_is_active
         FROM office_events oe
         JOIN office_standing_assignments osa ON osa.id = oe.standing_assignment_id
         WHERE oe.id = ? AND oe.slot_state = 'ASSIGNED_AVAILABLE' AND oe.status = 'RELEASED'
         LIMIT 1`,
        [relId]
      );
      const relRow = relRows?.[0] || null;
      if (!relRow) {
        await conn.rollback();
        return res.status(404).json({
          error: {
            message: 'Released event not found or already resolved. Refresh the conflict resolver and try again.'
          }
        });
      }
      if (!(await checkAccess(relRow.office_location_id))) { await conn.rollback(); return res.status(403).json({ error: { message: 'Access denied' } }); }
      if (!relRow.assignment_is_active) {
        await conn.execute(
          `UPDATE office_standing_assignments SET is_active = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [relRow.standing_assignment_id]
        );
      }

      if (action === 'restore') {
        // Find or create an active booking plan for this assignment
        let [[planRow]] = await conn.execute(
          `SELECT id FROM office_booking_plans WHERE standing_assignment_id = ? AND is_active = TRUE LIMIT 1`,
          [relRow.standing_assignment_id]
        );
        if (!planRow) {
          const [[latestPlan]] = await conn.execute(
            `SELECT id FROM office_booking_plans WHERE standing_assignment_id = ? ORDER BY id DESC LIMIT 1`,
            [relRow.standing_assignment_id]
          );
          if (latestPlan) {
            await conn.execute(`UPDATE office_booking_plans SET is_active = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [latestPlan.id]);
            [[planRow]] = await conn.execute(`SELECT id FROM office_booking_plans WHERE id = ? LIMIT 1`, [latestPlan.id]);
          }
        }
        const planId = planRow?.id || null;
        const providerId = Number(relRow.assignment_provider_id || relRow.assigned_provider_id || 0);
        // Restore the ENTIRE recurring series — all future orphaned events for this assignment.
        // Skip any individual occurrence that already has a different active booking (those
        // would become an immediate double-booking; they'll appear in the conflict resolver
        // as released_vs_booked and must be resolved individually).
        const [bulkResult] = await conn.execute(
          `UPDATE office_events oe
           SET oe.status = 'BOOKED', oe.slot_state = 'ASSIGNED_BOOKED',
               oe.booked_provider_id = ?, oe.booking_plan_id = ?, oe.updated_at = CURRENT_TIMESTAMP
           WHERE oe.standing_assignment_id = ?
             AND oe.slot_state = 'ASSIGNED_AVAILABLE'
             AND oe.status = 'RELEASED'
             AND oe.booking_plan_id IS NULL
             AND oe.start_at >= NOW()
             AND NOT EXISTS (
               SELECT 1 FROM (SELECT id, room_id, start_at, booked_provider_id, assigned_provider_id, status
                              FROM office_events) oe2
               WHERE oe2.room_id  = oe.room_id
                 AND oe2.start_at = oe.start_at
                 AND oe2.id      <> oe.id
                 AND (oe2.status IS NULL OR UPPER(oe2.status) NOT IN ('CANCELLED','RELEASED'))
                 AND COALESCE(oe2.booked_provider_id, oe2.assigned_provider_id) IS NOT NULL
                 AND COALESCE(oe2.booked_provider_id, oe2.assigned_provider_id) <> ?
             )`,
          [providerId || null, planId, relRow.standing_assignment_id, providerId || 0]
        );
        // Count how many occurrences were skipped due to a conflicting booking already in the slot.
        const [[skipRow]] = await conn.execute(
          `SELECT COUNT(*) AS skipped
           FROM office_events oe
           WHERE oe.standing_assignment_id = ?
             AND oe.slot_state = 'ASSIGNED_AVAILABLE'
             AND oe.status = 'RELEASED'
             AND oe.booking_plan_id IS NULL
             AND oe.start_at >= NOW()
             AND EXISTS (
               SELECT 1 FROM (SELECT id, room_id, start_at, booked_provider_id, assigned_provider_id, status
                              FROM office_events) oe2
               WHERE oe2.room_id  = oe.room_id
                 AND oe2.start_at = oe.start_at
                 AND oe2.id      <> oe.id
                 AND (oe2.status IS NULL OR UPPER(oe2.status) NOT IN ('CANCELLED','RELEASED'))
                 AND COALESCE(oe2.booked_provider_id, oe2.assigned_provider_id) IS NOT NULL
                 AND COALESCE(oe2.booked_provider_id, oe2.assigned_provider_id) <> ?
             )`,
          [relRow.standing_assignment_id, providerId || 0]
        );
        const skippedCount = Number(skipRow?.skipped || 0);
        await conn.commit();
        return res.json({
          ok: true, conflictType, action,
          releasedEventId: relId,
          standingAssignmentId: relRow.standing_assignment_id,
          restoredCount: bulkResult?.affectedRows || 0,
          skippedCount,
          skippedMessage: skippedCount > 0
            ? `${skippedCount} occurrence(s) were skipped because another provider is already booked in that slot. They will appear in the conflict resolver as individual conflicts to resolve.`
            : null
        });
      } else {
        // dismiss: mark as cancelled — the slot becomes open (single slot only)
        await conn.execute(
          `UPDATE office_events SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [relId]
        );
      }
      await conn.commit();
      return res.json({ ok: true, conflictType, action, releasedEventId: relId, standingAssignmentId: relRow.standing_assignment_id });
    }

    if (conflictType === 'double_booked') {
      // ── Two ASSIGNED_BOOKED events in same room+time. Pick which one to keep. ─
      const { eventAId, eventBId } = req.body || {};
      if (!eventAId || !eventBId || !['keep_a', 'keep_b'].includes(action)) {
        await conn.rollback();
        return res.status(400).json({ error: { message: 'eventAId, eventBId, and action (keep_a|keep_b) are required for double_booked' } });
      }
      const idA = Number(eventAId);
      const idB = Number(eventBId);

      const [[evA]] = await conn.execute(`SELECT id, office_location_id FROM office_events WHERE id = ? LIMIT 1`, [idA]);
      if (!evA) { await conn.rollback(); return res.status(404).json({ error: { message: 'Event A not found' } }); }
      if (!(await checkAccess(evA.office_location_id))) { await conn.rollback(); return res.status(403).json({ error: { message: 'Access denied' } }); }

      const cancelId = action === 'keep_a' ? idB : idA;
      await conn.execute(
        `UPDATE office_events SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [cancelId]
      );

      await conn.commit();
      return res.json({ ok: true, conflictType, action, eventAId: idA, eventBId: idB });
    }

    // ── released_vs_booked: restored slot clashing with an active booking ─────
    const { releasedEventId, conflictEventId } = req.body || {};
    if (!releasedEventId || !conflictEventId || !['restore_original', 'keep_current'].includes(action)) {
      await conn.rollback();
      return res.status(400).json({ error: { message: 'releasedEventId, conflictEventId, and action (restore_original|keep_current) are required' } });
    }

    const relId = Number(releasedEventId);
    const conId = Number(conflictEventId);
    if (!relId || !conId) { await conn.rollback(); return res.status(400).json({ error: { message: 'Invalid event IDs' } }); }

    const [relRowsList] = await conn.execute(
      `SELECT oe.*, osa.provider_id AS assignment_provider_id, osa.is_active AS assignment_is_active
       FROM office_events oe
       JOIN office_standing_assignments osa ON osa.id = oe.standing_assignment_id
       WHERE oe.id = ? AND oe.slot_state = 'ASSIGNED_AVAILABLE' AND oe.status = 'RELEASED' AND oe.booking_plan_id IS NULL
       LIMIT 1`,
      [relId]
    );
    const relRows = relRowsList?.[0] || null;
    if (!relRows) {
      await conn.rollback();
      return res.status(404).json({
        error: {
          message: 'Released event not found or already resolved. Refresh the conflict resolver and try again.'
        }
      });
    }
    if (!(await checkAccess(relRows.office_location_id))) { await conn.rollback(); return res.status(403).json({ error: { message: 'Access denied' } }); }
    if (!relRows.assignment_is_active) {
      await conn.execute(
        `UPDATE office_standing_assignments SET is_active = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [relRows.standing_assignment_id]
      );
    }

    if (action === 'restore_original') {
      let [[planRow]] = await conn.execute(
        `SELECT id FROM office_booking_plans WHERE standing_assignment_id = ? AND is_active = TRUE LIMIT 1`,
        [relRows.standing_assignment_id]
      );
      if (!planRow) {
        const [[latestPlan]] = await conn.execute(
          `SELECT id FROM office_booking_plans WHERE standing_assignment_id = ? AND is_active = FALSE ORDER BY id DESC LIMIT 1`,
          [relRows.standing_assignment_id]
        );
        if (latestPlan) {
          await conn.execute(`UPDATE office_booking_plans SET is_active = TRUE, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [latestPlan.id]);
          [[planRow]] = await conn.execute(`SELECT id FROM office_booking_plans WHERE id = ? LIMIT 1`, [latestPlan.id]);
        }
      }
      const planId = planRow?.id || null;
      const providerId = Number(relRows.assignment_provider_id || relRows.assigned_provider_id || 0);
      await conn.execute(
        `UPDATE office_events SET status = 'BOOKED', slot_state = 'ASSIGNED_BOOKED',
         booked_provider_id = ?, booking_plan_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [providerId || null, planId, relId]
      );
      await conn.execute(`UPDATE office_events SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [conId]);
    } else {
      await conn.execute(`UPDATE office_events SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [relId]);
    }

    await conn.commit();
    res.json({ ok: true, conflictType, action, releasedEventId: relId, conflictEventId: conId });
  } catch (e) {
    try { await conn.rollback(); } catch {}
    next(e);
  } finally {
    conn.release();
  }
};

// ── Schedule audit: full dump of all office events + standing assignments ──────
// Returns every future event (and ASSIGNED_AVAILABLE) for the next `weeks` weeks
// so an admin can review/print the entire schedule state manually.
export const getScheduleAudit = async (req, res, next) => {
  try {
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) return res.json({ rows: [] });

    // fromDate defaults to 6 months ago; toDate defaults to 12 weeks ahead
    const fromDate = req.query.fromDate
      ? req.query.fromDate
      : new Date(Date.now() - 180 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const toDate = req.query.toDate
      ? req.query.toDate
      : new Date(Date.now() + 84 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const placeholders = agencyIds.map(() => '?').join(',');

    const [eventRows] = await pool.execute(
      `SELECT
         oe.id                                                     AS event_id,
         ol.name                                                   AS office_name,
         r.name                                                    AS room_name,
         r.label                                                   AS room_label,
         r.room_number,
         oe.start_at,
         oe.end_at,
         oe.slot_state,
         oe.status,
         oe.updated_at                                             AS event_updated_at,
         oe.booking_plan_id,
         oe.standing_assignment_id,
         oe.assigned_provider_id,
         CONCAT(ua.first_name, ' ', ua.last_name)                 AS assigned_provider_name,
         oe.booked_provider_id,
         CONCAT(ub.first_name, ' ', ub.last_name)                 AS booked_provider_name,
         osa.assigned_frequency,
         osa.is_active                                             AS assignment_active,
         bp.is_active                                              AS plan_active
       FROM office_events oe
       JOIN office_rooms r    ON r.id  = oe.room_id
       JOIN office_locations ol ON ol.id = oe.office_location_id
       JOIN office_location_agencies ola
         ON ola.office_location_id = oe.office_location_id
         AND ola.agency_id IN (${placeholders})
       LEFT JOIN users ua ON ua.id = oe.assigned_provider_id
       LEFT JOIN users ub ON ub.id = oe.booked_provider_id
       LEFT JOIN office_standing_assignments osa ON osa.id = oe.standing_assignment_id
       LEFT JOIN office_booking_plans bp ON bp.id = oe.booking_plan_id
       WHERE oe.start_at >= ?
         AND oe.start_at <= ?
         AND (oe.status IS NULL OR UPPER(oe.status) NOT IN ('CANCELLED'))
       ORDER BY oe.start_at ASC, ol.name ASC, r.room_number ASC, r.name ASC`,
      [...agencyIds, fromDate, toDate]
    );

    res.json({ rows: eventRows || [], fromDate, toDate });
  } catch (e) {
    next(e);
  }
};

// ---------------------------------------------------------------------------
// ICS Coverage Flags
// ---------------------------------------------------------------------------

/**
 * GET /api/office-schedule/admin/coverage-flags
 * Returns uncleared ICS coverage flags with optional filters for booker triage.
 * Query: officeLocationId, providerId, flagType, dateFrom, dateTo (YYYY-MM-DD)
 */
export const getCoverageFlags = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });

    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) {
      return res.json({ flags: [], patterns: [], count: 0, filterOptions: { offices: [], providers: [] } });
    }

    // Drop one-time / non-recurring flags only. Past occurrences stay on the series
    // until audit clears them; the UI collapses by standing assignment and lists dates.
    try {
      await pool.execute(
        `UPDATE office_events e
         LEFT JOIN office_standing_assignments osa ON osa.id = e.standing_assignment_id
         SET e.ics_flag_type = NULL,
             e.ics_flagged_at = NULL,
             e.updated_at = CURRENT_TIMESTAMP
         WHERE e.ics_flag_type IS NOT NULL
           AND e.ics_flag_cleared_at IS NULL
           AND (
             e.standing_assignment_id IS NULL
             OR UPPER(COALESCE(osa.assigned_frequency, 'ONCE')) NOT IN ('WEEKLY', 'BIWEEKLY', 'EVERY_3_WEEKS', 'EVERY_4_WEEKS', 'MONTHLY')
           )`
      );
    } catch {
      // columns / tables may not exist yet
    }

    const ph = agencyIds.map(() => '?').join(',');
    const params = [...agencyIds];
    const filters = [];

    const officeLocationId = parseInt(req.query.officeLocationId, 10);
    if (officeLocationId) {
      filters.push('ol.id = ?');
      params.push(officeLocationId);
    }

    const providerId = parseInt(req.query.providerId, 10);
    if (providerId) {
      filters.push('e.assigned_provider_id = ?');
      params.push(providerId);
    }

    const flagType = String(req.query.flagType || '').trim();
    if (['no_coverage', 'non_clinical_busy', 'partial_coverage'].includes(flagType)) {
      filters.push('e.ics_flag_type = ?');
      params.push(flagType);
    }

    const reqWeekdays = String(req.query.weekdays || '').split(',').map((n) => parseInt(n, 10)).filter((n) => !isNaN(n));
    if (reqWeekdays.length) {
      filters.push(`osa.weekday IN (${reqWeekdays.map(() => '?').join(',')})`);
      params.push(...reqWeekdays);
    }

    const reqHours = String(req.query.hours || '').split(',').map((n) => parseInt(n, 10)).filter((n) => !isNaN(n));
    if (reqHours.length) {
      filters.push(`osa.hour IN (${reqHours.map(() => '?').join(',')})`);
      params.push(...reqHours);
    }

    // Recurring series only, today → +4 weeks (same window as the audit).
    const windowDays = Number(ICS_COVERAGE_WINDOW_DAYS) || 28;
    filters.push(`UPPER(COALESCE(osa.assigned_frequency, '')) IN ('WEEKLY', 'BIWEEKLY', 'EVERY_3_WEEKS', 'EVERY_4_WEEKS', 'MONTHLY')`);
    filters.push('osa.is_active = TRUE');
    filters.push('e.start_at >= CURDATE()');
    filters.push(`e.start_at < DATE_ADD(CURDATE(), INTERVAL ${windowDays} DAY)`);
    filters.push('(osa.ics_coverage_keep_until IS NULL OR osa.ics_coverage_keep_until < CURDATE())');
    // Weekly + only one conflict date in the window = one-off cancellation — hide.
    filters.push(`e.standing_assignment_id NOT IN (
      SELECT weekly_single.standing_assignment_id FROM (
        SELECT e2.standing_assignment_id
        FROM office_events e2
        JOIN office_standing_assignments osa2 ON osa2.id = e2.standing_assignment_id
        WHERE e2.ics_flag_type IS NOT NULL
          AND e2.ics_flag_cleared_at IS NULL
          AND (e2.status IS NULL OR UPPER(e2.status) <> 'CANCELLED')
          AND UPPER(COALESCE(osa2.assigned_frequency, '')) = 'WEEKLY'
          AND e2.start_at >= CURDATE()
          AND e2.start_at < DATE_ADD(CURDATE(), INTERVAL ${windowDays} DAY)
        GROUP BY e2.standing_assignment_id
        HAVING COUNT(DISTINCT DATE(e2.start_at)) <= 1
      ) weekly_single
    )`);

    const filterSql = filters.length ? ` AND ${filters.join(' AND ')}` : '';
    const countOnly = String(req.query.countOnly || '').trim() === '1';

    const baseFrom = `
       FROM office_events e
       JOIN office_rooms r ON r.id = e.room_id
       JOIN office_locations ol ON ol.id = e.office_location_id
       JOIN office_location_agencies ola ON ola.office_location_id = ol.id AND ola.agency_id IN (${ph})
       JOIN users u ON u.id = e.assigned_provider_id
       JOIN office_standing_assignments osa ON osa.id = e.standing_assignment_id
       WHERE e.ics_flag_type IS NOT NULL
         AND e.ics_flag_cleared_at IS NULL
         AND (e.status IS NULL OR UPPER(e.status) <> 'CANCELLED')
         ${filterSql}`;

    const runCoverageQuery = async (fromSql, selectList) => {
      try {
        return await pool.execute(
          `SELECT ${selectList} ${fromSql} ORDER BY ol.name ASC, e.assigned_provider_id ASC, e.start_at ASC`,
          params
        );
      } catch (e) {
        if (!String(e?.sqlMessage || e?.message || '').includes('ics_coverage_keep_until')) throw e;
        const filtersLegacy = filters.filter((f) => !String(f).includes('ics_coverage_keep_until'));
        const filterSqlLegacy = filtersLegacy.length ? ` AND ${filtersLegacy.join(' AND ')}` : '';
        const fromLegacy = `
       FROM office_events e
       JOIN office_rooms r ON r.id = e.room_id
       JOIN office_locations ol ON ol.id = e.office_location_id
       JOIN office_location_agencies ola ON ola.office_location_id = ol.id AND ola.agency_id IN (${ph})
       JOIN users u ON u.id = e.assigned_provider_id
       JOIN office_standing_assignments osa ON osa.id = e.standing_assignment_id
       WHERE e.ics_flag_type IS NOT NULL
         AND e.ics_flag_cleared_at IS NULL
         AND (e.status IS NULL OR UPPER(e.status) <> 'CANCELLED')
         ${filterSqlLegacy}`;
        return pool.execute(
          `SELECT ${selectList} ${fromLegacy} ORDER BY ol.name ASC, e.assigned_provider_id ASC, e.start_at ASC`,
          params
        );
      }
    };

    // Series count: standing assignments with actionable conflicts in the 4-week window.
    // Weekly series with only one conflict date are ignored (one-off cancellation).
    const countSqlFrom = (fromSql) => `
      SELECT COUNT(*) AS cnt FROM (
        SELECT e.standing_assignment_id
        ${fromSql}
        GROUP BY e.standing_assignment_id, osa.assigned_frequency
        HAVING UPPER(COALESCE(osa.assigned_frequency, '')) <> 'WEEKLY'
            OR COUNT(DISTINCT DATE(e.start_at)) > 1
      ) coverage_series`;

    if (countOnly) {
      try {
        const [[countRow]] = await pool.execute(countSqlFrom(baseFrom), params);
        return res.json({ count: Number(countRow?.cnt || 0) });
      } catch (e) {
        if (!String(e?.sqlMessage || e?.message || '').includes('ics_coverage_keep_until')) throw e;
        const filtersLegacy = filters.filter((f) => !String(f).includes('ics_coverage_keep_until'));
        const filterSqlLegacy = filtersLegacy.length ? ` AND ${filtersLegacy.join(' AND ')}` : '';
        const fromLegacy = `
           FROM office_events e
           JOIN office_rooms r ON r.id = e.room_id
           JOIN office_locations ol ON ol.id = e.office_location_id
           JOIN office_location_agencies ola ON ola.office_location_id = ol.id AND ola.agency_id IN (${ph})
           JOIN users u ON u.id = e.assigned_provider_id
           JOIN office_standing_assignments osa ON osa.id = e.standing_assignment_id
           WHERE e.ics_flag_type IS NOT NULL
             AND e.ics_flag_cleared_at IS NULL
             AND (e.status IS NULL OR UPPER(e.status) <> 'CANCELLED')
             ${filterSqlLegacy}`;
        const [[countRow]] = await pool.execute(countSqlFrom(fromLegacy), params);
        return res.json({ count: Number(countRow?.cnt || 0) });
      }
    }

    const [rows] = await runCoverageQuery(
      baseFrom,
      `e.id AS event_id,
       e.start_at,
       e.end_at,
       e.slot_state,
       e.ics_flag_type,
       e.ics_flagged_at,
       e.last_ics_overlap_at,
       e.standing_assignment_id,
       e.assigned_provider_id,
       CONCAT(u.first_name, ' ', u.last_name) AS provider_name,
       ol.id AS office_location_id,
       ol.name AS office_name,
       r.id AS room_id,
       r.name AS room_name,
       r.label AS room_label,
       r.room_number AS room_number,
       osa.weekday,
       osa.hour AS start_hour,
       osa.assigned_frequency,
       osa.available_since_date AS series_start_date`
    );

    // mysql2 returns DATETIME as Date-in-UTC; keep wall clock digits (no Z) for the client.
    const toWallDt = (value) => {
      if (value == null) return null;
      const pad2 = (n) => String(n).padStart(2, '0');
      if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(value.getUTCDate())} ${pad2(value.getUTCHours())}:${pad2(value.getUTCMinutes())}:${pad2(value.getUTCSeconds())}`;
      }
      const raw = String(value).trim();
      if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(raw)) {
        return raw.slice(0, 19).replace('T', ' ');
      }
      return raw || null;
    };
    const wallHour = (value) => {
      const wall = toWallDt(value);
      if (!wall) return null;
      const h = parseInt(wall.slice(11, 13), 10);
      return Number.isFinite(h) ? h : null;
    };

    const weekdayLabel = (n) =>
      ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][Number(n)] || String(n);
    const freqLabel = (f) => {
      const v = String(f || '').toUpperCase();
      if (v === 'WEEKLY') return 'Weekly';
      if (v === 'BIWEEKLY') return 'Every 2 weeks';
      if (v === 'EVERY_3_WEEKS') return 'Every 3 weeks';
      if (v === 'EVERY_4_WEEKS') return 'Every 4 weeks';
      if (v === 'MONTHLY') return 'Monthly';
      return v || 'Recurring';
    };

    const nowMs = Date.now();
    const isUpcoming = (startAt) => {
      const t = new Date(String(startAt).replace(' ', 'T')).getTime();
      return Number.isFinite(t) ? t >= nowMs : String(startAt) >= new Date().toISOString().slice(0, 19).replace('T', ' ');
    };

    // Collapse many weekly occurrences → one pattern per standing assignment.
    const byStanding = new Map();
    for (const row of rows || []) {
      const sid = Number(row.standing_assignment_id || 0);
      if (!sid) continue;
      if (!byStanding.has(sid)) {
        const startHour = Number(row.start_hour);
        const endFromWall = wallHour(row.end_at);
        const endHour = Number.isFinite(endFromWall) && endFromWall > startHour
          ? endFromWall
          : startHour + 1;
        const startWall = toWallDt(row.start_at);
        const endWall = toWallDt(row.end_at);
        byStanding.set(sid, {
          id: sid,
          standing_assignment_id: sid,
          event_id: Number(row.event_id), // representative id for single keep/release
          event_ids: [],
          occurrences: [],
          assigned_provider_id: row.assigned_provider_id,
          provider_name: row.provider_name,
          office_location_id: row.office_location_id,
          office_name: row.office_name,
          room_id: row.room_id,
          room_name: row.room_name,
          room_label: row.room_label,
          room_number: row.room_number != null ? Number(row.room_number) : null,
          weekday: Number(row.weekday),
          weekday_label: weekdayLabel(row.weekday),
          start_hour: startHour,
          end_hour: endHour,
          frequency: String(row.assigned_frequency || '').toUpperCase(),
          frequency_label: freqLabel(row.assigned_frequency),
          series_start_date: row.series_start_date,
          ics_flag_type: row.ics_flag_type,
          ics_flagged_at: row.ics_flagged_at,
          last_ics_overlap_at: row.last_ics_overlap_at,
          first_conflict_at: startWall,
          next_occurrence_at: null,
          upcoming_count: 0,
          flagged_occurrence_count: 0,
          // Compatibility fields used by existing UI formatters (wall clock, no Z)
          start_at: startWall,
          end_at: endWall
        });
      }
      const pat = byStanding.get(sid);
      const startWall = toWallDt(row.start_at);
      const endWall = toWallDt(row.end_at);
      const occ = {
        event_id: Number(row.event_id),
        start_at: startWall,
        end_at: endWall,
        ics_flag_type: row.ics_flag_type,
        is_past: !isUpcoming(startWall)
      };
      pat.occurrences.push(occ);
      pat.event_ids.push(Number(row.event_id));
      pat.flagged_occurrence_count += 1;
      if (String(startWall) < String(pat.first_conflict_at)) {
        pat.first_conflict_at = startWall;
      }
      if (isUpcoming(startWall)) {
        pat.upcoming_count += 1;
        if (!pat.next_occurrence_at || String(startWall) < String(pat.next_occurrence_at)) {
          pat.next_occurrence_at = startWall;
          pat.start_at = startWall;
          pat.end_at = endWall;
          pat.event_id = Number(row.event_id);
          pat.ics_flag_type = row.ics_flag_type;
        }
      }
      if (!pat.last_ics_overlap_at && row.last_ics_overlap_at) {
        pat.last_ics_overlap_at = row.last_ics_overlap_at;
      }
      if (row.ics_flagged_at && (!pat.ics_flagged_at || String(row.ics_flagged_at) > String(pat.ics_flagged_at))) {
        pat.ics_flagged_at = row.ics_flagged_at;
      }
    }

    // Only show series that still have at least one upcoming conflict.
    // Weekly + a single conflict date in the window = one-off cancellation — hide.
    const patterns = [...byStanding.values()]
      .filter((p) => {
        if (p.upcoming_count <= 0) return false;
        if (String(p.frequency || '').toUpperCase() !== 'WEEKLY') return true;
        const conflictDays = new Set(
          (p.occurrences || [])
            .map((o) => String(o.start_at || '').slice(0, 10))
            .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        );
        return conflictDays.size > 1;
      })
      .sort((a, b) =>
        String(a.provider_name).localeCompare(String(b.provider_name)) ||
        String(a.office_name).localeCompare(String(b.office_name))
      );

    // Filter option lists from patterns
    const officeMap = new Map();
    const providerMap = new Map();
    for (const p of patterns) {
      officeMap.set(Number(p.office_location_id), { id: p.office_location_id, name: p.office_name });
      providerMap.set(Number(p.assigned_provider_id), { id: p.assigned_provider_id, name: p.provider_name });
    }

    res.json({
      // `flags` kept as patterns for backward-compatible frontend consumers
      flags: patterns,
      patterns,
      count: patterns.length,
      filterOptions: {
        offices: [...officeMap.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))),
        providers: [...providerMap.values()].sort((a, b) => String(a.name).localeCompare(String(b.name)))
      }
    });
  } catch (e) {
    next(e);
  }
};

/** Resolve standing assignment + representative event for a coverage-flag action. */
async function resolveCoverageActionTarget(eventId) {
  const eid = parseInt(eventId, 10);
  if (!eid) return null;
  const [[row]] = await pool.execute(
    `SELECT id, standing_assignment_id, office_location_id
     FROM office_events
     WHERE id = ?
     LIMIT 1`,
    [eid]
  );
  if (!row) return null;
  return {
    eventId: Number(row.id),
    standingAssignmentId: Number(row.standing_assignment_id || 0) || null,
    officeLocationId: Number(row.office_location_id || 0) || null
  };
}

/**
 * Keep: clear flags for the series in the current window and suppress re-flagging
 * for 4 weeks (standing.ics_coverage_keep_until). Booking stays as-is.
 */
async function applyKeepCoverageFlag({ eventId, userId }) {
  const target = await resolveCoverageActionTarget(eventId);
  if (!target) return false;

  const keepDays = Number(ICS_COVERAGE_WINDOW_DAYS) || 28;
  const standingId = target.standingAssignmentId;

  if (standingId) {
    try {
      await pool.execute(
        `UPDATE office_standing_assignments
         SET ics_coverage_keep_until = DATE_ADD(CURDATE(), INTERVAL ? DAY),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [keepDays, standingId]
      );
    } catch (e) {
      if (!String(e?.sqlMessage || e?.message || '').includes('ics_coverage_keep_until')) throw e;
      // migration not applied — fall through to event-level keep markers
    }

    const [result] = await pool.execute(
      `UPDATE office_events
       SET ics_flag_type = NULL,
           ics_flag_cleared_by_user_id = ?,
           ics_flag_cleared_at = NOW(),
           updated_at = CURRENT_TIMESTAMP
       WHERE standing_assignment_id = ?
         AND ics_flag_type IS NOT NULL
         AND ics_flag_cleared_at IS NULL
         AND start_at >= CURDATE()
         AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
      [userId, standingId]
    );
    return true;
  }

  const [result] = await pool.execute(
    `UPDATE office_events
     SET ics_flag_type = NULL,
         ics_flag_cleared_by_user_id = ?,
         ics_flag_cleared_at = NOW(),
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?
       AND ics_flag_type IS NOT NULL
       AND ics_flag_cleared_at IS NULL`,
    [userId, target.eventId]
  );
  return Number(result?.affectedRows || 0) > 0;
}

/**
 * Release: free this recurring series forever from today —
 * deactivate booking plan and unbook all future booked occurrences.
 */
async function applyReleaseCoverageFlag({ eventId, userId }) {
  const target = await resolveCoverageActionTarget(eventId);
  if (!target) return false;

  const standingId = target.standingAssignmentId;

  if (standingId) {
    try {
      await OfficeBookingPlan.deactivateByAssignmentId(standingId);
    } catch {
      // best-effort
    }
    try {
      await pool.execute(
        `UPDATE office_standing_assignments
         SET ics_coverage_keep_until = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [standingId]
      );
    } catch {
      // column may not exist yet
    }
  }

  const [booked] = standingId
    ? await pool.execute(
      `SELECT id
       FROM office_events
       WHERE standing_assignment_id = ?
         AND slot_state = 'ASSIGNED_BOOKED'
         AND start_at >= CURDATE()
         AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
      [standingId]
    )
    : await pool.execute(
      `SELECT id
       FROM office_events
       WHERE id = ?
         AND slot_state = 'ASSIGNED_BOOKED'
         AND start_at >= CURDATE()
         AND (status IS NULL OR UPPER(status) <> 'CANCELLED')`,
      [target.eventId]
    );

  const ids = (booked || []).map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) {
    // Still clear any lingering flags on the representative event.
    await pool.execute(
      `UPDATE office_events
       SET ics_flag_type = NULL,
           ics_flag_cleared_by_user_id = ?,
           ics_flag_cleared_at = NOW(),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [userId, target.eventId]
    );
    return true;
  }

  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    await pool.execute(
      `UPDATE office_events
       SET status = 'RELEASED',
           slot_state = 'ASSIGNED_AVAILABLE',
           booked_provider_id = NULL,
           booking_plan_id = NULL,
           ics_flag_type = NULL,
           ics_flag_cleared_by_user_id = ?,
           ics_flag_cleared_at = NOW(),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [userId, id]
    );
    try {
      // eslint-disable-next-line no-await-in-loop
      await GoogleCalendarService.cancelBookedOfficeEvent({ officeEventId: id });
    } catch {
      // best-effort
    }
  }
  return true;
}

/**
 * POST /api/office-schedule/admin/coverage-flags/:eventId/keep
 * Keep the booking; suppress re-flagging this series for 4 weeks.
 */
export const keepCoverageFlag = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: 'Invalid event ID' });

    const ok = await applyKeepCoverageFlag({ eventId, userId: req.user.id });
    if (!ok) return res.status(404).json({ error: 'Flag not found or already cleared' });

    res.json({
      ok: true,
      eventId,
      action: 'kept',
      keepDays: Number(ICS_COVERAGE_WINDOW_DAYS) || 28
    });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/office-schedule/admin/coverage-flags/:eventId/release
 * Release the recurring series forever from today (all future booked occurrences).
 */
export const releaseCoverageFlag = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });
    const eventId = parseInt(req.params.eventId, 10);
    if (!eventId) return res.status(400).json({ error: 'Invalid event ID' });

    const ok = await applyReleaseCoverageFlag({ eventId, userId: req.user.id });
    if (!ok) return res.status(404).json({ error: 'Event not found' });

    res.json({ ok: true, eventId, action: 'released' });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/office-schedule/admin/coverage-flags/bulk
 * Body: { eventIds: number[], action: 'keep' | 'release' }
 */
export const bulkCoverageFlags = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });

    const action = String(req.body?.action || '').toLowerCase();
    if (action !== 'keep' && action !== 'release') {
      return res.status(400).json({ error: 'action must be keep or release' });
    }

    const rawIds = Array.isArray(req.body?.eventIds) ? req.body.eventIds : [];
    const eventIds = [...new Set(rawIds.map((id) => parseInt(id, 10)).filter((n) => n > 0))];
    if (!eventIds.length) return res.status(400).json({ error: 'eventIds required' });
    if (eventIds.length > 500) return res.status(400).json({ error: 'Max 500 eventIds per request' });

    // Scope to caller's agencies
    const userAgencies = await User.getAgencies(req.user.id);
    const agencyIds = (userAgencies || []).map((a) => Number(a.id)).filter((n) => n > 0);
    if (!agencyIds.length) return res.status(403).json({ error: 'Forbidden' });

    const agencyPh = agencyIds.map(() => '?').join(',');
    const idPh = eventIds.map(() => '?').join(',');
    const [allowedRows] = await pool.execute(
      `SELECT e.id
       FROM office_events e
       JOIN office_location_agencies ola ON ola.office_location_id = e.office_location_id
       WHERE e.id IN (${idPh})
         AND ola.agency_id IN (${agencyPh})`,
      [...eventIds, ...agencyIds]
    );
    const allowedIds = (allowedRows || []).map((r) => Number(r.id)).filter(Boolean);

    let processed = 0;
    for (const eventId of allowedIds) {
      // eslint-disable-next-line no-await-in-loop
      const ok = action === 'keep'
        ? await applyKeepCoverageFlag({ eventId, userId: req.user.id })
        : await applyReleaseCoverageFlag({ eventId, userId: req.user.id });
      if (ok) processed += 1;
    }

    res.json({ ok: true, action, requested: eventIds.length, processed, skipped: eventIds.length - processed });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/office-schedule/ehr-sync/health
 * Returns recent EHR sync run stats per location so admins can see if feeds are healthy.
 */
export const getEhrSyncHealthEndpoint = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });
    const officeLocationId = req.query.officeLocationId ? parseInt(req.query.officeLocationId, 10) : null;
    const result = await getEhrSyncHealth({ officeLocationId });
    res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
/**
 * GET /office-schedule/locations/:locationId/debug-events?weekStart=YYYY-MM-DD
 * Super-admin-only raw DB dump: standing assignments + office_events for the requested week.
 * Diagnoses "I assigned a slot but it doesn't show" without needing direct DB access.
 */
export const debugEventsForWeek = async (req, res, next) => {
  try {
    if (req.user?.role !== 'super_admin') return res.status(403).json({ error: 'super_admin only' });
    const locationId = parseInt(req.params.locationId, 10);
    if (!locationId) return res.status(400).json({ error: 'Invalid locationId' });
    const weekStartRaw = String(req.query.weekStart || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const weekStart = normalizeYmd(weekStartRaw);
    if (!weekStart) return res.status(400).json({ error: 'weekStart must be YYYY-MM-DD' });
    const weekEnd = addDays(weekStart, 7);
    const loc = await OfficeLocation.findById(locationId);
    const officeTz = loc?.timezone || 'America/Denver';
    const windowStart = mysqlDateTimeForDateHour(weekStart, 0, officeTz) || `${weekStart} 00:00:00`;
    const windowEnd = mysqlDateTimeForDateHour(weekEnd, 0, officeTz) || `${weekEnd} 00:00:00`;

    const [assignments] = await pool.execute(
      `SELECT a.id, a.provider_id, a.room_id, a.weekday, a.hour,
              a.assigned_frequency, a.availability_mode, a.is_active,
              a.available_since_date, a.temporary_until_date,
              a.recurrence_group_id,
              u.first_name, u.last_name, u.role AS user_role,
              u.is_active AS user_is_active, u.is_archived AS user_is_archived
       FROM office_standing_assignments a
       JOIN users u ON u.id = a.provider_id
       WHERE a.office_location_id = ?`,
      [locationId]
    );
    const [events] = await pool.execute(
      `SELECT e.id, e.room_id, e.start_at, e.end_at, e.status, e.slot_state,
              e.standing_assignment_id, e.booking_plan_id,
              e.assigned_provider_id, e.booked_provider_id,
              e.created_at, e.updated_at
       FROM office_events e
       WHERE e.office_location_id = ?
         AND e.start_at < ?
         AND e.end_at > ?
       ORDER BY e.start_at, e.room_id`,
      [locationId, windowEnd, windowStart]
    );
    const [cancelledThisWeek] = await pool.execute(
      `SELECT e.id, e.room_id, e.start_at, e.status, e.slot_state, e.standing_assignment_id
       FROM office_events e
       WHERE e.office_location_id = ?
         AND e.start_at < ?
         AND e.end_at > ?
         AND UPPER(COALESCE(e.status,'')) = 'CANCELLED'
       ORDER BY e.start_at`,
      [locationId, windowEnd, windowStart]
    );
    return res.json({
      weekStart,
      weekEnd,
      locationId,
      activeAssignments: (assignments || []).filter((a) => a.is_active),
      inactiveAssignments: (assignments || []).filter((a) => !a.is_active),
      activeEvents: events || [],
      cancelledEventsThisWeek: cancelledThisWeek || []
    });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/office-schedule/locations/:locationId/run-coverage-audit
 * Manually trigger the ICS coverage audit for one location.
 */
export const runCoverageAudit = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });
    const officeLocationId = parseInt(req.params.locationId, 10);
    if (!officeLocationId) return res.status(400).json({ error: 'Invalid location ID' });
    const result = await auditIcsCoverageForLocation({ officeLocationId, actorUserId: req.user.id });
    res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/office-schedule/watchdog/run-coverage-audit
 * Manually trigger the ICS coverage audit for all locations.
 */
export const runAllLocationsCoverageAudit = async (req, res, next) => {
  try {
    if (!canManageSchedule(req.user?.role)) return res.status(403).json({ error: 'Forbidden' });
    const result = await auditIcsCoverageAllLocations({ actorUserId: req.user.id });
    res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
 * GET /office-schedule/provider-schedule-list?userId=X
 * Returns all active standing office assignments for the given provider (list view).
 * Admins/staff can query any userId; regular users can only query themselves.
 */
export const getProviderScheduleList = async (req, res, next) => {
  try {
    const isManager = canManageSchedule(req.user?.role);
    let targetUserId = Number(req.query.userId || req.user.id);
    if (!isManager) targetUserId = Number(req.user.id);
    if (!targetUserId) return res.status(400).json({ error: 'Invalid userId' });

    const [[userRow], [assignments]] = await Promise.all([
      pool.execute(`SELECT first_name, last_name FROM users WHERE id = ? LIMIT 1`, [targetUserId]),
      pool.execute(
        `SELECT
           a.id,
           a.office_location_id,
           a.room_id,
           a.weekday,
           a.hour,
           a.assigned_frequency,
           a.availability_mode,
           a.available_since_date,
           a.temporary_until_date,
           a.is_active,
           r.name  AS room_name,
           r.room_number,
           r.label AS room_label,
           ol.name AS office_name
         FROM office_standing_assignments a
         JOIN office_rooms r         ON r.id  = a.room_id
         JOIN office_locations ol    ON ol.id = a.office_location_id
         WHERE a.provider_id = ?
           AND a.is_active   = TRUE
         ORDER BY ol.name ASC, a.weekday ASC, a.hour ASC`,
        [targetUserId]
      )
    ]);

    const user = userRow[0] || null;
    const userName = user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() : '';

    const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const freqLabel = (f) => {
      if (f === 'WEEKLY') return 'Weekly';
      if (f === 'BIWEEKLY') return 'Every 2 weeks';
      if (f === 'EVERY_3_WEEKS') return 'Every 3 weeks';
      if (f === 'EVERY_4_WEEKS') return 'Every 4 weeks';
      if (f === 'MONTHLY') return 'Monthly';
      return f || '';
    };
    const hourToLabel = (h) => {
      const n = Number(h);
      if (!Number.isFinite(n)) return '';
      if (n === 0) return '12 AM';
      if (n < 12) return `${n} AM`;
      if (n === 12) return '12 PM';
      return `${n - 12} PM`;
    };

    return res.json({
      userId: targetUserId,
      userName,
      assignments: (assignments || []).map((a) => ({
        id: a.id,
        officeLocationId: a.office_location_id,
        officeName: a.office_name || '',
        roomId: a.room_id,
        roomName: a.room_name || '',
        roomNumber: a.room_number || null,
        roomLabel: a.room_label || a.room_name || '',
        weekday: Number(a.weekday),
        weekdayName: WEEKDAY_NAMES[Number(a.weekday)] || `Day ${a.weekday}`,
        hour: Number(a.hour),
        hourLabel: hourToLabel(a.hour),
        assignedFrequency: String(a.assigned_frequency || '').toUpperCase(),
        frequencyLabel: freqLabel(String(a.assigned_frequency || '').toUpperCase()),
        availabilityMode: String(a.availability_mode || '').toUpperCase(),
        availableSinceDate: a.available_since_date ? new Date(a.available_since_date).toISOString().slice(0, 10) : null,
        temporaryUntilDate: a.temporary_until_date ? new Date(a.temporary_until_date).toISOString().slice(0, 10) : null,
        isActive: Boolean(a.is_active)
      }))
    });
  } catch (e) {
    next(e);
  }
};
