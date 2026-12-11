import pool from '../config/database.js';
import { EMPLOYEE_ROSTER_SQL } from '../utils/staffEligibility.js';
import { supervisionDisplayTitle } from '../utils/supervisionDisplayTitle.js';
import { canManageMeetingCompensation } from './meetingClaimRate.service.js';
import { hasActiveMeetingMembership } from './meetingJoinPolicy.service.js';
import { inPersonMeeting, meetingLocation } from './staffMeetingPolicy.js';
import {
  ADMIN_CATEGORIES, allowedInterview, attendanceArgs, attendedSql, interviewColumn, interviewJoin,
  invitedRecordSql, meetingCategory, participantRecords, sources
} from './meetingHistoryRead.service.js';

const roles = new Set(['admin', 'support', 'super_admin', 'superadmin']);
const historySources = ['team', 'supervision'];
const pageSize = 50;
const name = alias => `CONCAT_WS(' ', COALESCE(NULLIF(${alias}.preferred_name,''), ${alias}.first_name), ${alias}.last_name)`;
const fail = (status, message) => Object.assign(new Error(message), { status });
const idOf = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;

async function requireStaffHistory(actor, agencyId) {
  if (!agencyId) throw fail(400, 'Choose an organization.');
  if (!roles.has(String(actor?.role || '').toLowerCase()) || Number(actor.scopedAgencyId) !== agencyId
      || !await hasActiveMeetingMembership(agencyId, actor.id)) {
    throw fail(403, 'Staff meeting history requires admin or support access in this organization.');
  }
}

async function meetingEmployees(agencyId, search, employeeId) {
  const [rows] = await pool.execute(`SELECT DISTINCT u.id, ${name('u')} AS name,
      u.first_name, u.last_name,
      (COALESCE(ua.is_active,1)=0 OR COALESCE(u.is_active,1)=0 OR COALESCE(u.is_archived,0)=1
        OR UPPER(COALESCE(u.status,'')) IN ('INACTIVE','INACTIVE_EMPLOYEE','ARCHIVED','TERMINATED','TERMINATED_PENDING')) AS inactive
    FROM user_agencies ua JOIN users u ON u.id=ua.user_id
    WHERE ua.agency_id=? AND ${EMPLOYEE_ROSTER_SQL}
      AND (? IS NULL OR u.id=?)
      AND (?='' OR LOCATE(LOWER(?),LOWER(CONCAT_WS(' ', ${name('u')},u.first_name,u.last_name)))>0)
    ORDER BY u.last_name,u.first_name,u.id LIMIT 50`, [agencyId, employeeId, employeeId, search, search]);
  return rows.map(row => ({ id: row.id, name: row.name, inactive: !!row.inactive }));
}

export async function listStaffMeetingEmployees(actor, query) {
  const agencyId = idOf(query.agencyId);
  await requireStaffHistory(actor, agencyId);
  return { employees: await meetingEmployees(agencyId, String(query.search || '').trim().slice(0, 160), null) };
}

function dateFilter(value) {
  const date = String(value || '');
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date)) throw fail(400, 'Choose a valid meeting date.');
  return date;
}

async function readMeetings(type, actor, { agencyId, employeeId, meetingId, from, to }) {
  const source = sources[type];
  const team = type === 'team';
  const fields = team
    ? 'm.title,m.kind,m.meeting_subtype,m.meeting_settings_json,m.platform_video_link,m.google_meet_link,m.meeting_completed_at'
    : `m.session_type,m.supervisee_user_id,m.supervisor_time_claim_id,m.modality,m.location_text,m.finalized_at,${name('supervisee')} AS supervisee_first_name`;
  const [rows] = await pool.execute(`SELECT m.id,m.event_timezone,m.status,m.start_at,m.end_at,m.${source.host} AS host_id,
      ${name('host')} AS host_name, ${name('creator')} AS creator_name, ${interviewColumn(type)} ${fields}
    FROM ${source.table} m
    LEFT JOIN users host ON host.id=m.${source.host}
    LEFT JOIN users creator ON creator.id=m.created_by_user_id
    ${interviewJoin(type)}
    ${team ? 'LEFT JOIN manual_meeting_logs ml ON ml.event_id=m.id' : 'LEFT JOIN users supervisee ON supervisee.id=m.supervisee_user_id'}
    WHERE m.agency_id=?
      ${team ? "AND m.kind IN ('TEAM_MEETING','HUDDLE')" : ''}
      ${meetingId ? 'AND m.id=?' : ''}
      ${employeeId ? `AND (${attendedSql(type)} OR ${invitedRecordSql(type, employeeId)}
        ${team ? 'OR EXISTS (SELECT 1 FROM manual_meeting_log_attendees ma WHERE ma.log_id=ml.id AND ma.user_id=?)' : ''})` : ''}
      ${from ? 'AND m.start_at>=?' : ''} ${to ? 'AND m.start_at<DATE_ADD(?,INTERVAL 1 DAY)' : ''}`,
    [agencyId, ...(meetingId ? [meetingId] : []),
      ...(employeeId ? [...attendanceArgs(employeeId), ...(team ? [employeeId] : [])] : []),
      ...(from ? [from] : []), ...(to ? [to] : [])]);
  const visible = [];
  for (const row of rows) {
    const category = meetingCategory(type, row);
    if (category === 'interview' && !await allowedInterview(row.id, actor)) continue;
    const inPerson = team ? inPersonMeeting(row) : ['IN_PERSON', 'IN-PERSON'].includes(String(row.modality).toUpperCase());
    visible.push({
      id: row.id, type, category, title: row.title || supervisionDisplayTitle(row, row.supervisee_first_name),
      status: row.status, startAt: row.start_at, endAt: row.end_at, timeZone: row.event_timezone,
      hostId: row.host_id, hostName: row.host_name, scheduledBy: row.creator_name, inPerson,
      location: inPerson ? meetingLocation(row) : '',
      completedAt: row.meeting_completed_at || row.finalized_at || null,
      superviseeId: row.supervisee_user_id, supervisorClaimId: row.supervisor_time_claim_id
    });
  }
  return visible;
}

function historyRow({ supervisorClaimId, superviseeId, ...row }) {
  return row;
}

export async function listStaffMeetingHistory(actor, query) {
  const agencyId = idOf(query.agencyId);
  await requireStaffHistory(actor, agencyId);
  const employeeId = query.employeeId ? idOf(query.employeeId) : null;
  const employee = employeeId ? (await meetingEmployees(agencyId, '', employeeId))[0] : null;
  if (query.employeeId && !employee) throw fail(404, 'Employee not found in this organization.');
  const from = dateFilter(query.from);
  const to = dateFilter(query.to);
  if (from && to && from > to) throw fail(400, 'The end date must be on or after the start date.');
  const search = String(query.search || '').trim().toLowerCase().slice(0, 160);
  const category = String(query.category || '').trim().toLowerCase();
  const offset = Math.max(0, idOf(query.offset) || 0);
  const lists = await Promise.all(historySources.map(type => readMeetings(type, actor, { agencyId, employeeId, from, to })));
  const filtered = lists.flat().filter(row =>
    (!category || row.category === category || (category === 'administrative' && ADMIN_CATEGORIES.includes(row.category)))
    && (!search || `${row.title} ${row.hostName || ''} ${row.scheduledBy || ''} ${row.location}`.toLowerCase().includes(search))
  );
  filtered.sort((a, b) => new Date(b.startAt) - new Date(a.startAt) || b.id - a.id || a.type.localeCompare(b.type));
  return { employee, meetings: filtered.slice(offset, offset + pageSize).map(historyRow),
    total: filtered.length, hasMore: filtered.length > offset + pageSize };
}

async function readParticipants(type, meeting) {
  const source = sources[type];
  const team = type === 'team';
  const invited = team ? 'provider_schedule_event_attendees' : 'supervision_session_attendees';
  const [people] = await pool.execute(`SELECT u.id AS user_id,${name('u')} AS name, ar.total_seconds,
      EXISTS (SELECT 1 FROM ${invited} a WHERE a.${source.key}=? AND a.user_id=u.id
        ${team ? '' : "AND a.status NOT IN ('REMOVED','CANCELLED','WITHDRAWN')"}) AS invited,
      ${team ? 'ma.minutes AS manual_minutes, ma.claim_policy AS manual_claim_policy' : "NULL AS manual_minutes,NULL AS manual_claim_policy"}
    FROM users u LEFT JOIN ${source.rollup} ar ON ar.${source.key}=? AND ar.user_id=u.id
    ${team ? 'LEFT JOIN manual_meeting_logs ml ON ml.event_id=? LEFT JOIN manual_meeting_log_attendees ma ON ma.log_id=ml.id AND ma.user_id=u.id' : ''}
    WHERE u.id IN (?,?) OR ar.total_seconds>0 ${team ? 'OR ma.user_id IS NOT NULL' : ''}
      OR u.id IN (SELECT a.user_id FROM ${invited} a WHERE a.${source.key}=?
        ${team ? '' : "AND a.status NOT IN ('REMOVED','CANCELLED','WITHDRAWN')"})
    ORDER BY name,u.id`, [meeting.id, meeting.id, ...(team ? [meeting.id] : []), meeting.hostId, meeting.superviseeId || meeting.hostId, meeting.id]);
  const attendance = await participantRecords(type, [meeting.id]);
  const participants = new Map(people.map(person => [`user-${person.user_id}`, {
    userId: person.user_id,
    name: person.name,
    role: Number(person.user_id) === Number(meeting.hostId) ? (team ? 'Host' : 'Supervisor')
      : Number(person.user_id) === Number(meeting.superviseeId) ? 'Supervisee' : 'Participant',
    invited: !!person.invited,
    attended: Number(person.total_seconds) > 0 || Number(person.manual_minutes) > 0,
    attendanceMinutes: person.manual_minutes != null ? Number(person.manual_minutes)
      : person.total_seconds > 0 ? Math.round(Number(person.total_seconds) / 6) / 10 : null,
    coverage: person.manual_claim_policy || null,
    claims: []
  }]));
  for (const person of attendance) {
    const key = person.user_id ? `user-${person.user_id}` : person.identity;
    if (!participants.has(key)) participants.set(key, {
      userId: person.user_id, name: person.name, role: 'Participant', invited: false, attendanceMinutes: null, claims: []
    });
    participants.get(key).attended = true;
  }
  return participants;
}

async function readClaims(type, meeting, agencyId, canSeeAmount) {
  const team = type === 'team';
  const jsonField = team ? '$.scheduleEventId' : '$.supervisionSessionId';
  const explicitLink = team
    ? 'OR EXISTS (SELECT 1 FROM manual_meeting_logs ml JOIN manual_meeting_log_attendees ma ON ma.log_id=ml.id WHERE ml.event_id=? AND ma.user_id=c.user_id AND ma.covered_claim_id=c.id)'
    : 'OR c.id=?';
  const [rows] = await pool.execute(`SELECT c.id,c.user_id,${name('u')} AS name,c.status,c.claim_date,
    JSON_UNQUOTE(JSON_EXTRACT(c.payload_json,'$.totalMinutes')) AS minutes
    ${canSeeAmount ? ', c.applied_amount' : ''}
    FROM payroll_time_claims c JOIN users u ON u.id=c.user_id
    WHERE c.agency_id=? AND (JSON_UNQUOTE(JSON_EXTRACT(c.payload_json,'${jsonField}'))=?
      ${explicitLink})
    ORDER BY c.id DESC`, [agencyId, String(meeting.id), team ? meeting.id : meeting.supervisorClaimId || null]);
  return rows;
}

export async function getStaffMeetingHistory(actor, query, type, rawId) {
  const agencyId = idOf(query.agencyId);
  await requireStaffHistory(actor, agencyId);
  const meetingId = idOf(rawId);
  if (!historySources.includes(type) || !meetingId) throw fail(404, 'Meeting not found.');
  const [meeting] = await readMeetings(type, actor, { agencyId, meetingId });
  if (!meeting) throw fail(404, 'Meeting not found.');
  const canSeeAmount = canManageMeetingCompensation(actor);
  const [participants, claims] = await Promise.all([
    readParticipants(type, meeting), readClaims(type, meeting, agencyId, canSeeAmount)
  ]);
  for (const claim of claims) {
    const key = `user-${claim.user_id}`;
    if (!participants.has(key)) participants.set(key, {
      userId: claim.user_id, name: claim.name, role: 'Participant', invited: false, attended: false, attendanceMinutes: null, claims: []
    });
    participants.get(key).claims.push({
      id: claim.id, status: claim.status, date: claim.claim_date,
      minutes: claim.minutes != null && Number.isFinite(Number(claim.minutes)) ? Number(claim.minutes) : null,
      ...(canSeeAmount ? { appliedAmount: claim.applied_amount } : {})
    });
  }
  let reviewUnavailable=false;
  if(canSeeAmount && type==='team' && meeting.category==='cpa') {
    try {
      const {previewCpaCompensation}=await import('./meetingCompensationClaims.service.js');
      const preview=await previewCpaCompensation(meeting.id,agencyId);
      reviewUnavailable=!preview.ok;
      for(const row of preview.results) {
        const person=participants.get('user-'+row.userId);
        if(person)person.compensationReview=row;
      }
    } catch { reviewUnavailable=true; }
  }
  return { meeting: historyRow(meeting), participants: [...participants.values()], canSeeAmount, ...(reviewUnavailable?{reviewUnavailable:true}:{}) };
}
