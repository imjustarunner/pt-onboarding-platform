import pool from '../config/database.js';
import { cancelMeetingOccurrences } from './recurringScheduleCancellation.service.js';
import { sendMeetingScheduleChange } from './meetingInvitations.service.js';

// Apply the same eligibility check under the event write lock used by a single-date RSVP.
const due = `FROM provider_schedule_events e JOIN scheduled_trainings t ON t.event_id=e.id
  WHERE e.kind='TEAM_MEETING' AND e.meeting_subtype='training' AND e.status='ACTIVE'
    AND e.client_id IS NULL AND e.meeting_completed_at IS NULL
    AND e.start_at>UTC_TIMESTAMP() AND e.start_at<=DATE_ADD(UTC_TIMESTAMP(),INTERVAL 30 MINUTE)
    AND JSON_CONTAINS(e.meeting_settings_json,'true','$.autoCancelEmptyTraining')
    AND JSON_CONTAINS(e.meeting_settings_json,'30','$.trainingRsvpLeadMinutes')
    AND NOT COALESCE(JSON_CONTAINS(e.meeting_settings_json,'false','$.rsvpEnabled'),0)
    AND NOT EXISTS (SELECT 1 FROM meeting_participant_preferences p
      JOIN provider_schedule_event_attendees a ON a.event_id=p.event_id AND a.user_id=p.user_id
      WHERE p.event_id=e.id AND p.rsvp='accepted' AND p.user_id<>e.provider_id AND COALESCE(p.is_cohost,0)=0)
    AND NOT EXISTS (SELECT 1 FROM provider_schedule_event_join_presence j WHERE j.event_id=e.id)
    AND NOT EXISTS (SELECT 1 FROM scheduled_training_logs l WHERE l.event_id=e.id)`;

export async function cancelEmptyTrainingSessions({notify=sendMeetingScheduleChange}={}) {
  const [events]=await pool.execute(`SELECT e.id ${due} ORDER BY e.start_at,e.id LIMIT 100`);
  const reason='Automatically cancelled because no participant had RSVPed Yes 30 minutes before this training.';
  let cancelled=0;
  for (const event of events) {
    const result=await cancelMeetingOccurrences({kind:'meeting',eventId:event.id,cancelReason:reason,
      confirmSingle:async db=>{
        const [eligible]=await db.execute(`SELECT e.id ${due} AND e.id=? FOR UPDATE`,[event.id]);
        return eligible.length===1;
      }});
    if (!result.cancelledCount) continue;
    cancelled++;
    if (Number(result.rows[0].notify_participants ?? 1)) await notify(result.rows,'cancelled',{scope:'single',changeReason:reason});
  }
  return cancelled;
}
