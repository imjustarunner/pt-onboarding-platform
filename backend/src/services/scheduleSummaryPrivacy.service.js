import { utcMysqlToIso, wallMysqlToUtcMysql } from '../utils/zonedWallTime.util.js';
import { addDaysYmd } from '../utils/scheduleRecurrence.js';

/**
 * Schedule summary detail levels and create-for-others auth helpers.
 * busy = anonymous intervals only
 * typed = activity type + office + provider identity (no client PII) — default for peer overlays
 * full = current rich payload
 */

export const SCHEDULE_DETAIL_FULL_ROLES = new Set([
  'super_admin',
  'superadmin',
  'admin',
  'support',
  'clinical_practice_assistant'
]);

/** Roles that may create/edit another user's calendar (plus supervisor→supervisee). */
export const SCHEDULE_MANAGE_OTHERS_ROLES = new Set([
  'super_admin',
  'superadmin',
  'admin',
  'support',
  'clinical_practice_assistant',
  'staff',
  'provider_plus'
]);

export function normalizeScheduleRole(role) {
  return String(role || '').trim().toLowerCase();
}

/** Retry identities are stored with the event, but are never clinical/calendar reasons. */
export function publicScheduleReasonCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return code.startsWith('AW_AGENDA:') ? null : code || null;
}

export function canViewFullScheduleDetails(role) {
  return SCHEDULE_DETAIL_FULL_ROLES.has(normalizeScheduleRole(role));
}

export function canManageOthersSchedule(role) {
  return SCHEDULE_MANAGE_OTHERS_ROLES.has(normalizeScheduleRole(role));
}

/**
 * Resolve detailLevel from query + actor privileges.
 * Privileged / supervisor-of-target may request full; peers default to typed (not anonymous busy).
 */
export function resolveScheduleDetailLevel({
  requestedLevel,
  isSelf,
  actorRole,
  isSupervisorOfTarget = false
}) {
  const raw = String(requestedLevel || '').trim().toLowerCase();
  if (raw === 'availability') return 'availability';
  if (isSelf) return raw === 'busy' ? 'busy' : 'full';
  const canFull = canViewFullScheduleDetails(actorRole) || isSupervisorOfTarget;
  if (raw === 'full' && canFull) return 'full';
  if (raw === 'busy') return 'busy';
  if (raw === 'typed') return 'typed';
  // Default: privileged get full, peers get typed activity (type + office + provider, no client PII)
  return canFull ? 'full' : 'typed';
}

export function canViewPeerSchedule(role) {
  return ['super_admin', 'superadmin', 'admin', 'assistant_admin', 'support', 'staff', 'provider', 'provider_plus', 'supervisor', 'clinical_practice_assistant', 'intern', 'intern_plus', 'facilitator', 'tutor', 'clinician'].includes(normalizeScheduleRole(role));
}

export function canIncludeAllScheduleAgencies({ isSelf, actorRole }) {
  return isSelf || ['super_admin', 'superadmin'].includes(normalizeScheduleRole(actorRole));
}

/** Minimal coworker availability. Never serialize event identities, people, locations or notes. */
export function toPeerAvailabilitySummary(payload = {}) {
  const typed = toTypedPeerScheduleSummary(payload);
  const seen = new Set();
  const busyBlocks = [];
  for (const block of typed.busyBlocks) {
    if (block.activityType === 'opening') continue;
    const kind = String(block.eventKind || '').toUpperCase();
    const activityType = block.activityType === 'session' || ['CLIENT_SESSION', 'VIRTUAL_SESSION', 'SESSION'].includes(kind)
      ? 'session' : ['supervision', 'team_meeting', 'meeting', 'huddle', 'admin_meeting', 'town_hall'].includes(block.activityType) || ['TEAM_MEETING', 'HUDDLE'].includes(kind)
        ? 'meeting' : 'busy';
    const key = `${block.startAt}|${block.endAt}|${activityType}`;
    if (seen.has(key)) continue;
    seen.add(key);
    busyBlocks.push({ startAt: block.startAt, endAt: block.endAt, activityType, title: { session: 'Session', meeting: 'Meeting', busy: 'Busy' }[activityType] });
  }
  return { ok: true, ...(payload.scheduleSubject ? {scheduleSubject:payload.scheduleSubject} : {}), detailLevel: 'availability', weekStart: payload.weekStart, weekEnd: payload.weekEnd, busyBlocks };
}

function intervalFromRow(row, startKeys = ['startAt', 'start_at', 'start'], endKeys = ['endAt', 'end_at', 'end']) {
  let startAt = null;
  let endAt = null;
  for (const k of startKeys) {
    if (row?.[k] != null && String(row[k]).trim()) {
      startAt = row[k];
      break;
    }
  }
  for (const k of endKeys) {
    if (row?.[k] != null && String(row[k]).trim()) {
      endAt = row[k];
      break;
    }
  }
  if (!startAt || !endAt) return null;
  return { startAt, endAt };
}

function officeLabelFromRow(row = {}) {
  const building = String(row.buildingName || row.building_name || '').trim();
  const roomNumber = String(row.roomNumber || row.room_number || '').trim();
  const roomLabel = String(row.roomLabel || row.room_label || row.roomName || row.room_name || '').trim();
  const roomShort = roomNumber ? `#${roomNumber}` : roomLabel;
  if (building && roomShort) return `${building} ${roomShort}`;
  return building || roomShort || '';
}

function activityFromOfficeRow(row = {}) {
  const slotState = String(row.slotState || row.slot_state || '').toUpperCase();
  const apptType = String(row.appointmentType || row.appointment_type || '').toUpperCase();
  const officeLabel = officeLabelFromRow(row);
  if (slotState === 'ASSIGNED_BOOKED' || apptType === 'SESSION' || apptType.includes('SESSION')) {
    return {
      activityType: 'session',
      title: officeLabel ? `Session · ${officeLabel}` : 'Session',
      officeLabel
    };
  }
  if (slotState === 'ASSIGNED_TEMPORARY') {
    return {
      activityType: 'hold',
      title: officeLabel ? `Temp hold · ${officeLabel}` : 'Temporary hold',
      officeLabel
    };
  }
  if (slotState === 'ASSIGNED_AVAILABLE' || apptType === 'AVAILABLE_SLOT') {
    return {
      activityType: 'opening',
      title: officeLabel ? `Open · ${officeLabel}` : 'Open',
      officeLabel
    };
  }
  if (slotState === 'COMPANY_HOLD') {
    return {
      activityType: 'hold',
      title: officeLabel ? `Hold · ${officeLabel}` : 'Hold',
      officeLabel
    };
  }
  return {
    activityType: 'office',
    title: officeLabel ? `Office · ${officeLabel}` : 'Office',
    officeLabel
  };
}

function activityFromScheduleEvent(row = {}) {
  const kind = String(row.kind || row.eventKind || '').toUpperCase();
  const agencyId = Number(row.agencyId || row._agencyId || row.agency_id || 0) || null;
  if (kind === 'PRIVATE_REPLACEMENT_OFFER') return { activityType: 'hold', title: 'Offered for rescheduling', agencyId };
  if (kind === 'SCHEDULE_HOLD') {
    return { activityType: 'hold', title: 'Schedule hold', agencyId };
  }
  if (kind === 'INDIRECT_SERVICES') {
    return { activityType: 'indirect', title: 'Indirect', agencyId };
  }
  if (kind === 'TEAM_MEETING') {
    const subtype = String(row.meetingSubtype || row.meeting_subtype || '').trim().toLowerCase();
    if (subtype === 'admin') return { activityType: 'team_meeting', title: 'Admin meeting', agencyId };
    if (subtype === 'town_hall') return { activityType: 'team_meeting', title: 'Town hall', agencyId };
    return { activityType: 'team_meeting', title: 'Team meeting', agencyId };
  }
  if (kind === 'HUDDLE') {
    return { activityType: 'huddle', title: 'Huddle', agencyId };
  }
  if (kind === 'OUTREACH_TRIP') {
    return { activityType: 'outreach_trip', title: 'Outreach trip', agencyId };
  }
  if (kind === 'PERSONAL_EVENT') {
    return { activityType: 'personal', title: 'Personal', agencyId };
  }
  // Program / session-like titles without exposing private client names
  const rawTitle = String(row.title || '').trim().toLowerCase();
  if (rawTitle.includes('session') || rawTitle.includes('virtual')) {
    return { activityType: 'session', title: 'Session', agencyId };
  }
  return { activityType: 'event', title: 'Schedule event', agencyId };
}

function pushTyped(out, {
  startAt,
  endAt,
  source,
  activityType,
  title,
  officeLabel = null,
  roomLabel = null,
  roomNumber = null,
  buildingName = null,
  slotState = null,
  eventKind = null,
  appointmentType = null,
  agencyId = null,
  eventId = null,
  buildingId = null,
  roomId = null,
  blocksScheduling = true
}) {
  if (!startAt || !endAt) return;
  out.push({
    startAt,
    endAt,
    source: source || 'busy',
    ...(blocksScheduling === false ? { blocksScheduling: false } : {}),
    activityType: activityType || 'busy',
    title: title || 'Busy',
    displayStatus: activityType === 'opening' ? 'AVAILABLE' : (activityType === 'session' ? 'BOOKED' : 'BUSY'),
    officeLabel: officeLabel || null,
    roomLabel: roomLabel || null,
    roomNumber: roomNumber || null,
    buildingName: buildingName || null,
    slotState: slotState || null,
    eventKind: eventKind || null,
    appointmentType: appointmentType || null,
    agencyId: agencyId || null,
    eventId: eventId || null,
    buildingId: buildingId || null,
    roomId: roomId || null
  });
}

function pushBusy(out, startAt, endAt, source, blocksScheduling = true) {
  if (!startAt || !endAt) return;
  out.push({
    startAt,
    endAt,
    source: source || 'busy',
    ...(blocksScheduling === false ? { blocksScheduling: false } : {}),
    activityType: 'busy',
    title: 'Busy',
    displayStatus: 'BUSY'
  });
}

/**
 * Peer-safe typed summary: activity type + office labels, no client names/ids.
 */
export function toTypedPeerScheduleSummary(payload = {}) {
  const busyBlocks = [];
  const agencyId = Number(payload.agencyId || 0) || null;

  for (const row of payload.officeEvents || []) {
    const iv = intervalFromRow(row);
    if (!iv) continue;
    const act = activityFromOfficeRow(row);
    pushTyped(busyBlocks, {
      ...iv,
      source: 'office',
      ...act,
      roomLabel: String(row.roomLabel || row.room_label || '').trim() || null,
      roomNumber: String(row.roomNumber || row.room_number || '').trim() || null,
      buildingName: String(row.buildingName || row.building_name || '').trim() || null,
      slotState: String(row.slotState || '').toUpperCase() || null,
      appointmentType: String(row.appointmentType || '').toUpperCase() || null,
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      eventId: Number(row.id || 0) || null,
      buildingId: Number(row.buildingId || 0) || null,
      roomId: Number(row.roomId || 0) || null
    });
  }

  for (const row of payload.schoolAssignments || []) {
    const iv = intervalFromRow(row);
    if (!iv) continue;
    pushTyped(busyBlocks, {
      ...iv,
      source: 'school',
      activityType: 'school',
      title: 'School',
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null
    });
  }

  for (const row of payload.schoolRequests || []) {
    const st = String(row?.status || '').toUpperCase();
    if (st && st !== 'APPROVED' && st !== 'ACTIVE') continue;
    const iv = intervalFromRow(row);
    if (!iv) continue;
    pushTyped(busyBlocks, {
      ...iv,
      source: 'school',
      activityType: 'school',
      title: 'School',
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null
    });
  }

  for (const row of payload.supervisionSessions || []) {
    const iv = intervalFromRow(row);
    if (!iv) continue;
    pushTyped(busyBlocks, {
      ...iv,
      source: 'meeting',
      activityType: 'supervision',
      title: 'Supervision',
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      eventId: Number(row.id || 0) || null
    });
  }

  for (const row of payload.scheduleEvents || []) {
    const iv = intervalFromRow(row);
    if (!iv) continue;
    const act = activityFromScheduleEvent(row);
    pushTyped(busyBlocks, {
      ...iv,
      source: 'meeting',
      ...act,
      eventKind: String(row.kind || '').toUpperCase() || null,
      agencyId: act.agencyId || Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      eventId: Number(row.id || 0) || null
    });
  }

  for (const row of payload.googleBusy || []) {
    const iv = intervalFromRow(row, ['start', 'startAt'], ['end', 'endAt']);
    if (!iv) continue;
    pushTyped(busyBlocks, { ...iv, source: 'external', blocksScheduling: false, activityType: 'external', title: 'External busy' });
  }
  for (const row of payload.googleEvents || []) {
    const startAt = row?.start?.dateTime || row?.start?.date || row?.start || row?.startAt;
    const endAt = row?.end?.dateTime || row?.end?.date || row?.end || row?.endAt;
    if (!startAt || !endAt) continue;
    pushTyped(busyBlocks, {
      startAt,
      endAt,
      source: 'external', blocksScheduling: false,
      activityType: 'external',
      title: 'External busy'
    });
  }
  for (const row of payload.externalBusy || []) {
    const iv = intervalFromRow(row, ['start', 'startAt'], ['end', 'endAt']);
    if (!iv) continue;
    pushTyped(busyBlocks, { ...iv, source: 'external', activityType: 'external', title: 'External busy' });
  }
  for (const cal of payload.externalCalendars || []) {
    for (const row of cal?.busy || []) {
      const iv = intervalFromRow(row, ['start', 'startAt'], ['end', 'endAt']);
      if (!iv) continue;
      pushTyped(busyBlocks, { ...iv, source: 'external', activityType: 'external', title: 'External busy' });
    }
  }

  // Office stubs for peers: keep provider identity (who holds/booked the room).
  // Strip client PII only (clientId / client-identifying titles stay out).
  const officeEvents = (payload.officeEvents || []).map((row) => {
    const act = activityFromOfficeRow(row);
    const assignedProviderId = Number(row.assignedProviderId || row.assigned_provider_id || 0) || null;
    const bookedProviderId = Number(row.bookedProviderId || row.booked_provider_id || 0) || null;
    const assignedProviderName = String(
      row.assignedProviderFullName || row.assignedProviderName || row.assigned_provider_name || ''
    ).trim() || null;
    const bookedProviderName = String(
      row.bookedProviderFullName || row.bookedProviderName || row.booked_provider_name || ''
    ).trim() || null;
    return {
      id: Number(row.id || 0) || null,
      startAt: row.startAt || row.start_at || null,
      endAt: row.endAt || row.end_at || null,
      buildingId: Number(row.buildingId || 0) || null,
      buildingName: String(row.buildingName || '').trim() || null,
      roomId: Number(row.roomId || 0) || null,
      roomNumber: String(row.roomNumber || '').trim() || null,
      roomLabel: String(row.roomLabel || '').trim() || null,
      slotState: String(row.slotState || '').toUpperCase() || null,
      appointmentType: String(row.appointmentType || '').toUpperCase() || null,
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      assignedProviderId,
      bookedProviderId,
      providerId: bookedProviderId || assignedProviderId || Number(row.providerId || 0) || null,
      assignedProviderName,
      bookedProviderName,
      assignedProviderFullName: assignedProviderName,
      bookedProviderFullName: bookedProviderName,
      activityType: act.activityType,
      title: act.title,
      officeLabel: act.officeLabel || null
    };
  });

  const scheduleEvents = (payload.scheduleEvents || []).map((row) => {
    const act = activityFromScheduleEvent(row);
    return {
      id: Number(row.id || 0) || null,
      startAt: row.startAt || row.start_at || null,
      endAt: row.endAt || row.end_at || null,
      kind: String(row.kind || '').toUpperCase() || null,
      agencyId: act.agencyId || Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      activityType: act.activityType,
      title: act.title,
      allDay: !!row.allDay
    };
  });

  return {
    ok: true,
    detailLevel: 'typed',
    providerId: payload.providerId,
    scheduleSubject:payload.scheduleSubject,
    agencyId: payload.agencyId,
    includeAllAgencies: !!payload.includeAllAgencies,
    scheduleAgencyIds: payload.scheduleAgencyIds || [],
    weekStart: payload.weekStart,
    weekEnd: payload.weekEnd,
    windowStart: payload.windowStart,
    windowEnd: payload.windowEnd,
    busyBlocks,
    officeEvents,
    scheduleEvents,
    schoolAssignments: (payload.schoolAssignments || []).map((row) => ({
      startAt: row.startAt || row.start_at || null,
      endAt: row.endAt || row.end_at || null,
      dayOfWeek: row.dayOfWeek || null,
      startTime: row.startTime || null,
      endTime: row.endTime || null,
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      activityType: 'school',
      title: 'School'
    })),
    supervisionSessions: (payload.supervisionSessions || []).map((row) => ({
      id: Number(row.id || 0) || null,
      startAt: row.startAt || row.start_at || null,
      endAt: row.endAt || row.end_at || null,
      agencyId: Number(row.agencyId || row._agencyId || agencyId || 0) || null,
      activityType: 'supervision',
      title: 'Supervision'
    })),
    officeRequests: [],
    schoolRequests: [],
    virtualWorkingHours: payload.virtualWorkingHours || [],
    externalCalendarsAvailable: [],
    videoConfigured: !!payload.videoConfigured,
    googleBusy: busyBlocks.filter((b) => b.source === 'external').map((b) => ({ start: b.startAt, end: b.endAt })),
    externalBusy: []
  };
}

/**
 * Collapse a full schedule-summary payload into busy-only intervals.
 */
export function toBusyOnlyScheduleSummary(payload = {}) {
  const busyBlocks = [];

  for (const row of payload.officeEvents || []) {
    const iv = intervalFromRow(row);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'office');
  }
  for (const row of payload.schoolAssignments || []) {
    const iv = intervalFromRow(row);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'school');
  }
  for (const row of payload.schoolRequests || []) {
    const st = String(row?.status || '').toUpperCase();
    if (st && st !== 'APPROVED' && st !== 'ACTIVE') continue;
    const iv = intervalFromRow(row);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'school');
  }
  for (const row of payload.supervisionSessions || []) {
    const iv = intervalFromRow(row);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'meeting');
  }
  for (const row of payload.scheduleEvents || []) {
    const iv = intervalFromRow(row);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'meeting');
  }
  for (const row of payload.googleBusy || []) {
    const iv = intervalFromRow(row, ['start', 'startAt'], ['end', 'endAt']);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'external', false);
  }
  for (const row of payload.googleEvents || []) {
    const startAt = row?.start?.dateTime || row?.start?.date || row?.start || row?.startAt;
    const endAt = row?.end?.dateTime || row?.end?.date || row?.end || row?.endAt;
    if (startAt && endAt) pushBusy(busyBlocks, startAt, endAt, 'external', false);
  }
  for (const row of payload.externalBusy || []) {
    const iv = intervalFromRow(row, ['start', 'startAt'], ['end', 'endAt']);
    if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'external');
  }
  for (const cal of payload.externalCalendars || []) {
    for (const row of cal?.busy || []) {
      const iv = intervalFromRow(row, ['start', 'startAt'], ['end', 'endAt']);
      if (iv) pushBusy(busyBlocks, iv.startAt, iv.endAt, 'external');
    }
  }

  return {
    ok: true,
    detailLevel: 'busy',
    providerId: payload.providerId,
    scheduleSubject:payload.scheduleSubject,
    agencyId: payload.agencyId,
    includeAllAgencies: !!payload.includeAllAgencies,
    scheduleAgencyIds: payload.scheduleAgencyIds || [],
    weekStart: payload.weekStart,
    weekEnd: payload.weekEnd,
    windowStart: payload.windowStart,
    windowEnd: payload.windowEnd,
    busyBlocks,
    officeRequests: [],
    schoolRequests: [],
    schoolAssignments: [],
    officeEvents: [],
    supervisionSessions: [],
    scheduleEvents: [],
    virtualWorkingHours: payload.virtualWorkingHours || [],
    externalCalendarsAvailable: [],
    videoConfigured: !!payload.videoConfigured,
    googleBusy: busyBlocks.filter((b) => b.source === 'external').map((b) => ({ start: b.startAt, end: b.endAt })),
    externalBusy: []
  };
}

export function redactPrivatePersonalCalendarEvent(event) {
  if (!event.isPrivate || event.kind !== 'PERSONAL_EVENT' || event.appointmentId || event.clientId) return event;
  const { id, agencyId, providerId, startAt, endAt, startDate, endDate, allDay, timeZone, status, isCancelled } = event;
  return { id, agencyId, providerId, startAt, endAt, startDate, endDate, allDay, timeZone, status, isCancelled,
    kind: 'PERSONAL_EVENT', title: 'Busy', isPrivate: true, canEdit: false, canReschedule: false };
}

const teamCalendarFields = ['scheduleEvents', 'officeEvents', 'supervisionSessions', 'schoolAssignments',
  'officeRequests', 'schoolRequests', 'virtualWorkingHours'];
const nonOccupyingStatuses = new Set(['cancelled', 'canceled', 'canceled_by_provider', 'canceled_by_client',
  'canceled_by_guardian', 'canceled_by_organization', 'late_canceled', 'no_show', 'rescheduled', 'voided', 'draft']);

function occupiesTime(row) {
  return !row.isCancelled && !row.canonicalOutcome
    && !nonOccupyingStatuses.has(String(row.appointmentStatus || row.status || '').toLowerCase());
}

function anonymousTeamTimes(payload, timeZone) {
  const seen = new Set();
  const blocks = [];
  function add(start, end, activityType = 'busy') {
    const startAt = utcMysqlToIso(start), endAt = utcMysqlToIso(end);
    if (!startAt || !endAt || startAt >= endAt) return;
    const key = `${startAt}|${endAt}`;
    if (seen.has(key)) return;
    seen.add(key);
    blocks.push({ startAt, endAt, activityType, title: { busy: 'Busy', session: 'Session', meeting: 'Meeting' }[activityType] });
  }

  for (const row of payload.scheduleEvents || []) {
    if (!occupiesTime(row) || ['COMPANY_EVENT_OPEN', 'FALL_CHECKIN_PRESLOT'].includes(row.kind)) continue;
    const type = row.appointmentId || row.clientId ? 'session' : ['TEAM_MEETING', 'HUDDLE'].includes(row.kind) ? 'meeting' : 'busy';
    if (row.allDay && row.startDate) {
      const zone = row.timeZone || timeZone;
      add(wallMysqlToUtcMysql(`${row.startDate} 00:00:00`, zone),
        wallMysqlToUtcMysql(`${row.endDate || addDaysYmd(row.startDate, 1)} 00:00:00`, zone), type);
    } else {
      add(row.startAt, row.endAt, type);
    }
  }
  for (const row of payload.officeEvents || []) {
    if (!occupiesTime(row)) continue;
    if (row.appointmentStartAt && row.appointmentEndAt) {
      add(row.appointmentStartAt, row.appointmentEndAt, 'session');
    } else if (['BOOKED', 'BLOCKED'].includes(String(row.status || '').toUpperCase())
      || ['ASSIGNED_BOOKED', 'COMPANY_HOLD'].includes(row.slotState)) {
      add(row.startAt, row.endAt, row.clientId || row.hasAppointment ? 'session' : 'busy');
    }
  }
  for (const row of payload.supervisionSessions || []) {
    if (occupiesTime(row) && (row.viewerSignedUp || (!row.isOpenJoinOffering && row.enrollmentMode !== 'signup_only')
      || Number(row.supervisorUserId) === Number(payload.providerId))) add(row.startAt, row.endAt, 'meeting');
  }
  for (const row of payload.schoolAssignments || []) {
    const weekStart = payload.weekStart;
    if (!weekStart || !row.startTime || !row.endTime) continue;
    const weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(String(row.dayOfWeek).toLowerCase());
    if (weekday < 0) continue;
    const anchor = new Date(`${weekStart}T00:00:00Z`).getUTCDay();
    const date = addDaysYmd(weekStart, (weekday - anchor + 7) % 7);
    const zone = row.timeZone || timeZone;
    add(wallMysqlToUtcMysql(`${date} ${row.startTime}`, zone), wallMysqlToUtcMysql(`${date} ${row.endTime}`, zone));
  }
  for (const row of payload.googleBusy || []) add(row.startAt, row.endAt);
  return blocks;
}

/** Apply team-calendar privacy after the authorized coworker lookup, before any full payload is returned. */
export function projectTeamCalendar(payload, { detailLevel, allowedDetailAgencies, timeZone }) {
  const allowed = allowedDetailAgencies === null ? null : new Set(allowedDetailAgencies);
  const visible = row => allowed === null || (allowed.has(Number(row.agencyId))
    && (!row.appointmentId || allowed.has(Number(row.appointmentAgencyId ?? row.agencyId))));
  if (detailLevel === 'full' && allowed === null) return payload;
  const scoped = { ...payload, scheduleAgencyIds: (payload.scheduleAgencyIds || []).filter(id => allowed === null || allowed.has(Number(id))) };
  const hidden = { providerId: payload.providerId, weekStart: payload.weekStart };
  for (const field of teamCalendarFields) {
    const rows = payload[field] || [];
    scoped[field] = rows.filter(visible);
    hidden[field] = rows.filter(row => !visible(row));
  }
  const hiddenTimes = anonymousTeamTimes(hidden, timeZone).map(({ startAt, endAt }) => ({ startAt, endAt, activityType: 'busy', title: 'Busy' }));
  if (detailLevel === 'full') {
    scoped.crossOrganizationBusy = hiddenTimes.map(({ startAt, endAt }) => ({ startAt, endAt }));
    return scoped;
  }
  const visibleTimes = anonymousTeamTimes(scoped, timeZone);
  const busyBlocks = new Map();
  for (const block of [...hiddenTimes, ...visibleTimes]) {
    const { startAt, endAt } = block;
    busyBlocks.set(`${startAt}|${endAt}`, detailLevel === 'busy' ? { startAt, endAt, activityType: 'busy', title: 'Busy' } : block);
  }
  return { ok: true, ...(payload.scheduleSubject ? {scheduleSubject:payload.scheduleSubject} : {}), detailLevel: 'availability', weekStart: payload.weekStart, weekEnd: payload.weekEnd, busyBlocks: [...busyBlocks.values()] };
}
