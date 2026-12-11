import pool from '../config/database.js';
import HiringInterview from '../models/HiringInterview.model.js';
import { canAccessHiringInterview } from './hiringInterviewAccess.service.js';

const deny = () => { throw Object.assign(new Error('Meeting not found or you did not attend it'), { status: 403 }); };
export const sources = {
  team: { table: 'provider_schedule_events', rollup: 'agency_meeting_attendance_rollups', key: 'event_id', presence: 'provider_schedule_event_join_presence', admission: 'provider_schedule_event_video_admissions', host: 'provider_id' },
  supervision: { table: 'supervision_sessions', rollup: 'supervision_session_attendance_rollups', key: 'session_id', presence: 'supervision_session_join_presence', admission: 'supervision_session_video_admissions', host: 'supervisor_user_id' }
};
export function attendedSql(type) {
  const s = sources[type];
  return `(EXISTS (SELECT 1 FROM ${s.rollup} ar WHERE ar.${s.key}=m.id AND ar.user_id=? AND ar.total_seconds>0)
    OR EXISTS (SELECT 1 FROM ${s.presence} jp WHERE jp.${s.key}=m.id AND jp.join_identity=?
      AND (m.${s.host}=? OR EXISTS (SELECT 1 FROM ${s.admission} va WHERE va.${s.key}=m.id AND va.user_id=?))))`;
}
export function invitedRecordSql(type,userId) {
  const uid=Number(userId); if(!Number.isSafeInteger(uid) || uid<1)deny();
  return type === 'team'
    ? `(m.kind IN ('TEAM_MEETING','HUDDLE') AND (m.provider_id=${uid} OR EXISTS(SELECT 1 FROM provider_schedule_event_attendees invited WHERE invited.event_id=m.id AND invited.user_id=${uid})))`
    : `(m.supervisor_user_id=${uid} OR m.supervisee_user_id=${uid} OR EXISTS(SELECT 1 FROM supervision_session_attendees invited WHERE invited.session_id=m.id AND invited.user_id=${uid} AND invited.status NOT IN ('REMOVED','CANCELLED','WITHDRAWN')))`;
}
export const attendanceArgs = userId => [Number(userId), `user-${userId}`, Number(userId), Number(userId)];
export const ADMIN_CATEGORIES = ['admin', 'cpa', 'mentorship', 'huddle', 'leadership_circle', 'supervisors_meeting'];
export function meetingCategory(type, meeting) {
  if (type === 'supervision') return String(meeting.session_type).toLowerCase() === 'group' ? 'group_supervision' : 'supervision';
  if (meeting.interview_id) return 'interview';
  const subtype = String(meeting.meeting_subtype || meeting.category || '').trim().toLowerCase();
  return meeting.kind === 'HUDDLE' && (!subtype || subtype === 'general') ? 'huddle' : subtype || 'general';
}
export async function allowedInterview(eventId, actor) {
  const interview = await HiringInterview.findByScheduleEventId(eventId);
  return interview && await canAccessHiringInterview(actor, interview);
}
// A linked interview is restricted even if its schedule subtype was later changed.
export const interviewJoin = type => type === 'team' ? 'LEFT JOIN hiring_interviews hi ON hi.id=(SELECT MIN(linked.id) FROM hiring_interviews linked WHERE linked.provider_schedule_event_id=m.id)' : '';
export const interviewColumn = type => type === 'team' ? 'hi.id AS interview_id,' : '';

export async function participantRecords(type, ids) {
  const s = sources[type], placeholders = ids.map(() => '?').join(',');
  const [rows] = await pool.execute(`SELECT ar.${s.key} AS meeting_id, ar.user_id, CONVERT(CONCAT('user-',ar.user_id) USING utf8mb4) COLLATE utf8mb4_unicode_ci AS identity, CONVERT(CONCAT_WS(' ',COALESCE(NULLIF(u.preferred_name,''),u.first_name),u.last_name) USING utf8mb4) COLLATE utf8mb4_unicode_ci AS name
    FROM ${s.rollup} ar JOIN users u ON u.id=ar.user_id WHERE ar.${s.key} IN (${placeholders}) AND ar.total_seconds>0
    UNION
    SELECT jp.${s.key} AS meeting_id, u.id AS user_id, CONVERT(jp.join_identity USING utf8mb4) COLLATE utf8mb4_unicode_ci AS identity, CONVERT(COALESCE(NULLIF(CONCAT_WS(' ',COALESCE(NULLIF(u.preferred_name,''),u.first_name),u.last_name),''),jp.display_name) USING utf8mb4) COLLATE utf8mb4_unicode_ci AS name
    FROM ${s.presence} jp JOIN ${s.table} m ON m.id=jp.${s.key}
    LEFT JOIN users u ON jp.join_identity=CONCAT('user-',u.id)
    WHERE jp.${s.key} IN (${placeholders}) AND (jp.join_identity=CONCAT('user-',m.${s.host}) OR EXISTS
      (SELECT 1 FROM ${s.admission} va WHERE va.${s.key}=jp.${s.key} AND (CONCAT('user-',va.user_id)=jp.join_identity OR va.join_identity COLLATE utf8mb4_unicode_ci=jp.join_identity COLLATE utf8mb4_unicode_ci)))`, [...ids,...ids]);
  return rows;
}
