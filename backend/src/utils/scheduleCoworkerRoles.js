import { isPrivateFamilyProfile } from './workplacePeople.js';

/**
 * Roles excluded from schedule coworker pickers (peer busy overlay, team meetings, etc.).
 * Aligns with /staff/coworkers — not guardians, school portal users, clients, or kiosk accounts.
 * Platform superadmins are included so operators can schedule meetings with each other.
 */
export const SCHEDULE_COWORKER_EXCLUDED_ROLES = Object.freeze([
  'client_guardian',
  'guardian',
  'school_staff',
  'school_support',
  'client',
  'parent',
  'kiosk'
]);

export function isPlatformSuperadminRole(role) {
  const r = String(role || '').trim().toLowerCase();
  return r === 'super_admin' || r === 'superadmin';
}

export function isScheduleCoworkerRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (!r) return false;
  return !SCHEDULE_COWORKER_EXCLUDED_ROLES.includes(r);
}

export function isMeetingAttendeeEligible({
  attendeeRow,
  agencyId,
  actorRole,
  hostRole = null
} = {}) {
  if (!attendeeRow || isPrivateFamilyProfile(attendeeRow) || !isScheduleCoworkerRole(attendeeRow.role)) return false;
  if (Number(attendeeRow.is_active ?? 1)!==1 || Number(attendeeRow.is_archived || 0) || Number(attendeeRow.is_demo || 0) || ['INACTIVE','INACTIVE_EMPLOYEE','ARCHIVED','TERMINATED','DELETED'].includes(String(attendeeRow.status || '').toUpperCase())) return false;
  if (Number(attendeeRow?.in_agency || 0) === 1) return true;
  if (!agencyId) return false;
  // A selected platform operator may be invited by ordinary authorized staff.
  // The meeting's normal roster check still applies when the invitee joins.
  return isPlatformSuperadminRole(attendeeRow.role);
}

export function scheduleCoworkerRoleSqlClause(columnExpr = 'u.role') {
  const placeholders = SCHEDULE_COWORKER_EXCLUDED_ROLES.map(() => '?').join(', ');
  return `LOWER(COALESCE(${columnExpr}, '')) <> '' AND LOWER(COALESCE(${columnExpr}, '')) NOT IN (${placeholders})`;
}

export function scheduleCoworkerRoleSqlParams() {
  return [...SCHEDULE_COWORKER_EXCLUDED_ROLES];
}
