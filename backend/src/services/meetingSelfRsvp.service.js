import pool from '../config/database.js';
import { isAgencyOpenTeamMeeting, meetingRsvpEnabled } from './meetingSettingsPolicy.js';
import { canJoinAgencyOpenTeamMeeting } from './meetingJoinPolicy.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

export async function saveMeetingSelfRsvp(event,userId,response,{database=pool,now=()=>new Date(),authorizeOpen=canJoinAgencyOpenTeamMeeting,training=async(...args)=>(await import('./scheduledTrainingRsvp.service.js')).saveTrainingRsvp(...args)}={}) {
  const fail = (message,status=403)=>{throw Object.assign(new Error(message),{status});};
  if (!['accepted','declined','maybe'].includes(response)) fail('Choose Yes, No, or Maybe.',400);
  if (!event || !['TEAM_MEETING','HUDDLE'].includes(event.kind) || event.status === 'CANCELLED' || event.meeting_completed_at || !parseUtcDate(event.start_at) || +parseUtcDate(event.start_at) <= +now()) fail('This meeting is no longer open for RSVP changes.',409);
  if (!meetingRsvpEnabled(event)) fail('RSVP is turned off for this meeting.', 409);
  const [[linked]] = await database.execute('SELECT 1 AS linked FROM provider_schedule_event_attendees WHERE event_id=? AND user_id=?',[event.id,userId]);
  if (!linked && Number(event.provider_id) !== Number(userId)
    && !await authorizeOpen(event, userId, database)) fail('Only eligible participants can change their own RSVP.');
  if (event.meeting_subtype === 'training') {
    if (response === 'maybe') fail('Choose attending or not attending for this training.',400);
    return training(event,userId,response);
  }
  return persistMeetingRsvp(event,userId,response,database);
}

export async function persistMeetingRsvp(event,userId,response,database=pool) {
  if (!meetingRsvpEnabled(event)) throw Object.assign(new Error('RSVP is turned off for this meeting.'), { status:409 });
  const [result] = await database.execute(`INSERT INTO meeting_participant_preferences (event_id,user_id,rsvp,is_required,rsvp_at)
    SELECT id,?,?,?,UTC_TIMESTAMP() FROM provider_schedule_events WHERE id=?
      AND NOT COALESCE(JSON_CONTAINS(meeting_settings_json,'false','$.rsvpEnabled'),0)
    ON DUPLICATE KEY UPDATE rsvp=VALUES(rsvp),rsvp_at=UTC_TIMESTAMP()`,
  [userId,response,isAgencyOpenTeamMeeting(event) ? 0 : 1,event.id]);
  if (result?.affectedRows === 0) {
    const [[latest]] = await database.execute('SELECT meeting_settings_json FROM provider_schedule_events WHERE id=?',[event.id]);
    if (!latest || !meetingRsvpEnabled(latest)) throw Object.assign(new Error('RSVP is no longer available for this meeting.'), { status:409 });
  }
  if(isAgencyOpenTeamMeeting(event) && response==='accepted')await database.execute('INSERT IGNORE INTO provider_schedule_event_attendees (event_id,user_id) VALUES (?,?)',[event.id,userId]);
  return {ok:true,response};
}
