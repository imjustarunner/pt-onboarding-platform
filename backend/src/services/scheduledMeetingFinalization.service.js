import pool from '../config/database.js';
import { hasActiveMeetingMembership } from './meetingJoinPolicy.service.js';
import { meetingLocation, staffMeetingNeedsFinalization, inPersonMeetingSql } from './staffMeetingPolicy.js';
import { previewManualMeeting, saveManualMeeting } from './manualMeetingLog.service.js';
import { utcToZonedMysqlWall } from '../utils/officeEventDateTime.util.js';

const fail=(status,message)=>Object.assign(new Error(message),{status});
export async function listInPersonFinalizations(userId) {
  const [events]=await pool.execute(`SELECT e.* FROM provider_schedule_events e
    JOIN users host ON host.id=e.provider_id
    JOIN user_agencies ua ON ua.user_id=host.id AND ua.agency_id=e.agency_id AND ua.is_active=1
    JOIN agencies org ON org.id=e.agency_id AND org.is_active=1
    WHERE e.provider_id=? AND e.kind='HUDDLE' AND e.meeting_subtype IN ('cpa','mentorship')
      AND ${inPersonMeetingSql('e')}
      AND e.status='ACTIVE' AND e.meeting_completed_at IS NULL AND e.start_at<=UTC_TIMESTAMP()
      AND COALESCE(host.is_active,1)=1 AND COALESCE(host.is_archived,0)=0
      AND NOT EXISTS(SELECT 1 FROM manual_meeting_logs l WHERE l.event_id=e.id)
    ORDER BY e.start_at DESC LIMIT 100`,[userId]);
  return events.filter(event=>staffMeetingNeedsFinalization(event)).map(event=>({id:event.id,agencyId:event.agency_id,title:event.title,
    startAt:event.start_at,endAt:event.end_at,timeZone:event.event_timezone || 'America/Denver',location:meetingLocation(event)}));
}
export async function scheduledFinalizationContext(eventId,userId) {
  const [[event]]=await pool.execute(`SELECT e.*,COALESCE(NULLIF(ua.agency_role,''),u.role) host_role,u.email host_email
    FROM provider_schedule_events e JOIN users u ON u.id=e.provider_id
    JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=e.agency_id AND ua.is_active=1 WHERE e.id=?`,[eventId]);
  if(!event || Number(event.provider_id)!==Number(userId) || !await hasActiveMeetingMembership(event.agency_id,userId)) throw fail(403,'Only this meeting’s host can confirm in-person attendance. Sign in with your own account.');
  if(!staffMeetingNeedsFinalization(event)) throw fail(409,'This meeting is not awaiting in-person time confirmation. Refresh the meeting.');
  if((event.meeting_subtype==='cpa' && event.host_role!=='clinical_practice_assistant') || (event.meeting_subtype==='mentorship' && event.host_role!=='provider_plus')) throw fail(403,'This meeting requires its assigned CPA or internship mentor host.');
  const [[logged]]=await pool.execute('SELECT id FROM manual_meeting_logs WHERE event_id=?',[event.id]);
  if(logged)throw fail(409,'Time was already recorded for this meeting. Review its existing payroll claims for corrections.');
  const [people]=await pool.execute(`SELECT u.id,COALESCE(NULLIF(ua.agency_role,''),u.role) role,u.credential,u.title,u.employment_type,
    u.has_supervisor_privileges AS is_supervisor,CONCAT_WS(' ',COALESCE(NULLIF(u.preferred_name,''),u.first_name),u.last_name) name
    FROM users u LEFT JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND ua.is_active=1
    WHERE (u.id=? OR EXISTS(SELECT 1 FROM provider_schedule_event_attendees a WHERE a.event_id=? AND a.user_id=u.id))
      AND (ua.user_id IS NOT NULL OR u.role IN ('super_admin','superadmin'))
      AND COALESCE(u.is_active,1)=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_demo,0)=0
      AND UPPER(COALESCE(u.status,'')) NOT IN ('INACTIVE','INACTIVE_EMPLOYEE','ARCHIVED','TERMINATED','DELETED')`,[event.agency_id,userId,event.id]);
  const timeZone=event.event_timezone || 'America/Denver';
  return {event, options:{allowed:true,actorId:Number(userId),actorRole:event.host_role,people,scheduledEventId:Number(event.id)},
    public:{eventId:Number(event.id),agencyId:event.agency_id,title:event.title,location:meetingLocation(event),timeZone,
      start:utcToZonedMysqlWall(event.start_at,timeZone).slice(0,16).replace(' ','T'),end:utcToZonedMysqlWall(event.end_at,timeZone).slice(0,16).replace(' ','T'),
      people:people.map(person=>({userId:Number(person.id),name:person.name,isHost:Number(person.id)===Number(userId)}))}};
}
export function scheduledFinalizationInput(body,context) {
  if(body.notes != null && (typeof body.notes!=='string' || body.notes.length>19000))throw fail(400,'Use up to 19,000 characters for optional shared notes.');
  return {agencyId:context.event.agency_id,eventId:context.event.id,timeZone:context.public.timeZone,
    title:context.event.title || (context.event.meeting_subtype==='cpa'?'CPA meeting':'Mentorship meeting'),
    type:'primary',platform:'in_person',reason:'offline',requestId:body.requestId,start:body.start,end:body.end,
    summary:['The host confirmed the actual in-person meeting time and attendance.',String(body.notes || '').trim()].filter(Boolean).join('\n\n'),
    transcript:'',attested:body.attested,people:body.people};
}
export async function finalizeScheduledMeeting(eventId,userId,body,{preview=false}={}) {
  // Return the original receipt for a repeated completed request; never change its time or create another log.
  const trusted={scheduledEventId:Number(eventId),load:async()=>scheduledFinalizationContext(eventId,userId)};
  if(!preview && /^[\w-]{16,64}$/.test(String(body.requestId || ''))) {
    const [[prior]]=await pool.execute('SELECT event_id,agency_id FROM manual_meeting_logs WHERE event_id=? AND submitted_by_user_id=? AND request_id=?',[eventId,userId,body.requestId]);
    if(prior) { if(!await hasActiveMeetingMembership(prior.agency_id,userId))throw fail(403,'Current agency membership is required.');return {eventId:Number(eventId),alreadySaved:true}; }
  }
  const context=await trusted.load();
  const input=scheduledFinalizationInput(body,context);
  if(preview)return previewManualMeeting(input,userId,trusted);
  const receipt=await saveManualMeeting(input,userId,userId,trusted);
  if(context.event.google_event_id && context.event.host_email) {
    try {
      const {default:GoogleCalendarService}=await import('./googleCalendar.service.js');
      const sync=await GoogleCalendarService.upsertProviderPrimaryCalendarEvent({subjectEmail:context.event.host_email,existingGoogleEventId:context.event.google_event_id,summary:context.event.title,location:context.public.location,
        startAt:input.start.replace('T',' ')+':00',endAt:input.end.replace('T',' ')+':00',timeZone:input.timeZone,sendUpdates:'none',disableReminders:true});
      receipt.calendarSyncPending=sync?.ok!==true && !sync?.skipped;
    }catch { receipt.calendarSyncPending=true; }
  }
  return receipt;
}
