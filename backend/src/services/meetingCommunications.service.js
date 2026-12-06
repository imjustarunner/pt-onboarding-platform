import pool from '../config/database.js';
import UserCommunication from '../models/UserCommunication.model.js';
import { hasActiveMeetingMembership } from './meetingJoinPolicy.service.js';
import { canAccessHiringInterview } from './hiringInterviewAccess.service.js';
import HiringInterview from '../models/HiringInterview.model.js';
import { parseMeetingSettings, normalizeMeetingSettings, defaultMeetingSettings, meetingRsvpEnabled } from './meetingSettingsPolicy.js';
import { saveEventMeetingSettings } from './meetingSettings.service.js';
import { meetingParticipantRows } from './meetingParticipants.service.js';
import { supervisionEmailPeople } from './supervisionEmail.service.js';
import User from '../models/User.model.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

const sources={team:{table:'provider_schedule_events',host:'provider_id',invitationType:'team_meeting'},supervision:{table:'supervision_sessions',host:'supervisor_user_id',invitationType:'supervision'}};
const privileged=actor=>['admin','super_admin','superadmin','support'].includes(String(actor?.role || '').toLowerCase());
const fail=(status,message)=>Object.assign(new Error(message),{status});
export async function authorizeMeetingNotifications(type,id,actor) {
 const source=sources[type];if(!source || !Number.isSafeInteger(Number(id)) || Number(id)<1)throw fail(400,'Choose a valid meeting.');
 const [[event]]=await pool.execute(`SELECT * FROM ${source.table} WHERE id=?`,[id]);
 if(!event || (type==='team' && !['TEAM_MEETING','HUDDLE'].includes(event.kind)) || !await hasActiveMeetingMembership(event.agency_id,actor.id))throw fail(403,'Meeting notifications are not available for this account.');
 const owner=Number(event[source.host])===Number(actor.id) || (type==='supervision' && Number(event.co_facilitator_user_id)===Number(actor.id));
 if(!owner && !privileged(actor))throw fail(403,'Only the organizer or authorized scheduling staff can review meeting communications.');
 if(type==='team') {
  const interview=await HiringInterview.findByScheduleEventId(event.id);
  if(interview && !await canAccessHiringInterview(actor,interview))throw fail(403,'Interview communications are restricted to authorized hiring staff.');
 }
 return event;
}
const text=expr=>`CONVERT(${expr} USING utf8mb4) COLLATE utf8mb4_unicode_ci`;
function sourceQuery(type,table,join,fields,where,parameters) {
 const source=sources[type];
 const defaults={key:"''",kind:"'notification'",copy:"'work'",channel:"'email'",status:"'unknown'",communication:'NULL',sms:'NULL',notification:'NULL',providerRef:'NULL',address:'NULL',at:'NULL',scheduled:'NULL',user:'d.user_id'};
 const f={...defaults,...fields};
 return {sql:`SELECT ${text(`'${type}'`)} meetingType,e.id meetingId,e.agency_id agencyId,${text(type==='team'?'e.title':"'Supervision'")} meetingTitle,e.start_at meetingStartAt,
  ${text(f.key)} sourceKey,${text(f.kind)} kind,${text(f.copy)} copyKind,${text(f.channel)} channel,${text(f.status)} status,
  ${f.user} userId,${text("CONCAT_WS(' ',COALESCE(NULLIF(u.preferred_name,''),u.first_name),u.last_name)")} recipientName,
  ${text(f.address)} recordedAddress,${f.communication} communicationId,${f.sms} smsLogId,${f.notification} notificationId,${text(f.providerRef)} providerRef,${f.at} occurredAt,${f.scheduled} scheduledFor
  FROM ${table} d ${join} JOIN ${source.table} e ON ${fields.event || 'e.id=d.meeting_id'} LEFT JOIN users u ON u.id=${f.user}
  WHERE ${where}`,parameters};
}
export function meetingCommunicationQuery({type,event=null,agencyId,actor,search='',channel='',status='',from='',to='',offset=0,communicationId=null}) {
 const queries=[];
 for(const current of type?[type]:['team','supervision']) {
  const source=sources[current];let scope,args;
  if(event) {
   scope=`e.agency_id=? AND e.${source.host}=? AND (e.id=? OR (? IS NOT NULL AND e.recurrence_series_id=?))`;
   args=[event.agency_id,event[source.host],event.id,event.recurrence_series_id || null,event.recurrence_series_id || null];
  }else {
   scope=`e.agency_id=? AND (${privileged(actor)?'1=1':`e.${source.host}=?${current==='supervision'?' OR e.co_facilitator_user_id=?':''}`})`;
   args=[agencyId,...(privileged(actor)?[]:current==='supervision'?[actor.id,actor.id]:[actor.id])];
  }
  const add=(table,join,fields,extra='')=>queries.push(sourceQuery(current,table,join,fields,`${scope}${current==='team'?" AND e.kind IN ('TEAM_MEETING','HUDDLE')":''}${extra}`,args));
  add('meeting_email_invitations','',{event:'e.id=d.event_id',key:"CONCAT('invitation-',d.id)",kind:"'invitation'",status:'d.delivery_status',communication:'d.communication_id',at:'COALESCE(d.sent_at,d.created_at)',scheduled:'d.ready_at'},` AND d.meeting_type='${source.invitationType}' AND d.delivery_status<>'none'`);
  add('meeting_personal_invitation_copies','JOIN meeting_email_invitations i ON i.id=d.invitation_id',{event:'e.id=i.event_id',key:"CONCAT('personal-',d.invitation_id)",kind:"'invitation'",copy:"'personal'",address:'d.recipient_email',user:'i.user_id',status:'d.delivery_status',communication:'d.communication_id',at:'COALESCE(d.sent_at,d.created_at)',scheduled:'i.ready_at'},` AND i.meeting_type='${source.invitationType}'`);
  if(current==='team')add('meeting_change_deliveries','',{event:'e.id=d.event_id',key:"CONCAT('change-',d.batch_key,'-',d.snapshot_hash,'-',d.user_id)",kind:"'schedule_update'",status:'d.delivery_status',communication:'d.communication_id',at:'d.created_at'});
  if(current==='team')add('meeting_reminder_deliveries','',{event:'e.id=d.event_id',key:"CONCAT('reminder-',d.event_id,'-',d.user_id,'-',d.reminder_key,'-',d.start_at)",kind:"'reminder'",channel:"IF(d.reminder_key LIKE 'sms:%','sms','email')",status:'d.delivery_status',communication:'d.communication_id',sms:'d.sms_log_id',at:'d.sent_at'});
  add(current==='team'?'huddle_email_deliveries':'supervision_email_deliveries','',{event:'e.id=d.session_id',key:"CONCAT('branded-',d.id)",kind:"IF(d.delivery_kind='invitation','invitation','reminder')",status:'d.delivery_status',communication:'d.communication_id',at:'d.created_at'},current==='team'?" AND e.kind='HUDDLE'":'');
  add('meeting_notification_attempts','',{key:"CONCAT('attempt-',d.id)",kind:"IF(d.notification_key='invitation','invitation','reminder')",channel:'d.channel',address:'d.recipient_address',status:'d.delivery_status',communication:'d.communication_id',sms:'d.sms_log_id',notification:'d.notification_id',at:'COALESCE(d.sent_at,d.created_at)'},` AND d.meeting_type='${current}'`);
  add('meeting_followup_deliveries','',{key:"CONCAT('followup-',d.meeting_id,'-',d.user_id,'-',d.delivery_key)",kind:"'meeting_record'",status:'d.delivery_status',communication:'d.communication_id',at:'d.updated_at'},` AND d.meeting_type='${current}'`);
  add('meeting_followup_deliveries','',{key:"CONCAT('record-app-',d.notification_id)",kind:"'meeting_record'",channel:"'in_app'",status:"'delivered'",notification:'d.notification_id',at:'d.updated_at'},` AND d.meeting_type='${current}' AND d.notification_id IS NOT NULL`);
  add('meeting_schedule_change_deliveries','',{event:'JSON_CONTAINS(d.meeting_ids_json,CAST(e.id AS JSON))',key:"CONCAT('change-',d.change_key,'-',d.user_id)",kind:'d.action_kind',status:'d.delivery_status',communication:'d.communication_id',at:'d.created_at'},` AND d.meeting_type='${source.invitationType}'`);
  add('notifications','',{event:"e.id=d.related_entity_id",key:"CONCAT('in-app-',d.id)",kind:"'in_app_notice'",channel:"'in_app'",status:"IF(d.is_read=1,'read','delivered')",notification:'d.id',at:'d.created_at'},` AND d.related_entity_type IN (${current==='team'?"'provider_schedule_event','provider_schedule_events'":"'supervision_session','supervision_sessions'"}) AND d.user_id IS NOT NULL`);
  if(current==='supervision')add('supervision_rsvp_sms_deliveries','',{event:'e.id=d.session_id',key:"CONCAT('supervision-text-',d.id)",kind:"'reminder'",channel:"'sms'",status:'d.delivery_status',providerRef:'d.provider_ref',at:'d.created_at'});
 }
 const deliveryStatus="CASE WHEN h.status IN ('review','held','approval','sending','skipped','cancelled') THEN h.status ELSE COALESCE(uc.delivery_status,sl.status,h.status) END";
 const where=['1=1'],params=queries.flatMap(query=>query.parameters);
 if(channel){where.push('h.channel=?');params.push(channel);}
 if(status){where.push(`${deliveryStatus}=?`);params.push(status);}
 if(from){where.push('h.occurredAt>=?');params.push(from);}
 if(to){where.push('h.occurredAt<DATE_ADD(?,INTERVAL 1 DAY)');params.push(to);}
 if(search){where.push("CONCAT_WS(' ',h.meetingTitle,h.recipientName,uc.recipient_address,sl.to_number,h.recordedAddress,uc.subject,h.copyKind,h.status) LIKE ?");params.push(`%${search}%`);}
 if(communicationId){where.push('h.communicationId=?');params.push(communicationId);}
 const safeOffset=Math.max(0,Math.min(Number.parseInt(offset,10)||0,100000));
 return {sql:`SELECT h.*,${deliveryStatus} deliveryStatus,COALESCE(uc.recipient_address,sl.to_number,h.recordedAddress,IF(h.channel='in_app',CONCAT('account:',h.userId),NULL)) recipientAddress,
  uc.subject,uc.opened_at openedAt,uc.delivered_at deliveredAt,(uc.tracking_token IS NOT NULL) openTrackingAvailable,
  (uc.id IS NOT NULL AND NULLIF(uc.body,'') IS NOT NULL) emailRecordAvailable,COALESCE(uc.sent_at,h.occurredAt) sentAt,
  sl.body smsBody,n.message appBody
  FROM (${queries.map(query=>query.sql).join('\nUNION ALL\n')}) h
  LEFT JOIN user_communications uc ON uc.id=h.communicationId AND uc.user_id=h.userId AND uc.agency_id=h.agencyId AND uc.channel='email'
  LEFT JOIN notification_sms_logs sl ON (sl.id=h.smsLogId OR (h.providerRef IS NOT NULL AND sl.twilio_sid=h.providerRef)) AND sl.user_id=h.userId AND sl.agency_id=h.agencyId
  LEFT JOIN notifications n ON n.id=h.notificationId AND n.user_id=h.userId AND n.agency_id=h.agencyId
  WHERE ${where.join(' AND ')} ORDER BY h.occurredAt DESC,h.sourceKey DESC LIMIT ${communicationId?1:101} OFFSET ${safeOffset}`,params};
}
export async function readMeetingCommunications(options) {
 const query=meetingCommunicationQuery(options);
 const [rows]=await pool.execute(query.sql,query.params);
 const found=new Set(),items=[],interviewAccess=new Map();
 for(const row of rows) {
  if(row.meetingType==='team') {
   if(!interviewAccess.has(row.meetingId)){const interview=await HiringInterview.findByScheduleEventId(row.meetingId);interviewAccess.set(row.meetingId,!interview || await canAccessHiringInterview(options.actor,interview));}
   if(!interviewAccess.get(row.meetingId))continue;
  }
  const key=row.communicationId?`email-${row.communicationId}`:row.smsLogId?`sms-${row.smsLogId}`:row.notificationId?`app-${row.notificationId}`:`${row.meetingType}:${row.meetingId}:${row.sourceKey}`;
  if(found.has(key))continue;found.add(key);
  items.push({...row,id:key,label:`${row.kind==='invitation'?'Invitation':row.kind==='reminder'?'Meeting reminder':String(row.kind || 'notification').replaceAll('_',' ')}${row.channel==='email'?` · ${row.copyKind==='personal'?'personal copy':'work email'}`:''}`,
   status:row.deliveryStatus,bodyPreview:row.smsBody || row.appBody || '',
   sentAt:parseUtcDate(row.sentAt)?.toISOString(),openedAt:parseUtcDate(row.openedAt)?.toISOString() || null,
   openTrackingAvailable:!!Number(row.openTrackingAvailable),emailRecordAvailable:!!Number(row.emailRecordAvailable)});
 }
 return {items:items.slice(0,100),hasMore:rows.length>100};
}
export async function savedMeetingEmail(type,id,communicationId,actor) {
 if(!Number.isSafeInteger(Number(communicationId)) || Number(communicationId)<1)throw fail(400,'Choose a valid email receipt.');
 const event=await authorizeMeetingNotifications(type,id,actor);
 // Restrict the receipt lookup before loading any saved email body.
 const query=meetingCommunicationQuery({type,event,actor,communicationId});
 const [[linked]]=await pool.execute(query.sql,query.params);
 if(!linked)throw fail(404,'No saved email is linked to this meeting.');
 if(Number(linked.meetingId)!==Number(id))await authorizeMeetingNotifications(type,linked.meetingId,actor);
 const record=await UserCommunication.findById(communicationId);
 if(!record || record.channel!=='email' || Number(record.agency_id)!==Number(event.agency_id) || Number(record.user_id)!==Number(linked.userId))throw fail(404,'Saved email unavailable.');
 return {subject:record.subject,html:record.body || '',recipientAddress:record.recipient_address,openedAt:record.opened_at || null};
}
export async function meetingNotificationCenter(type,id,actor,filters={}) {
 const event=await authorizeMeetingNotifications(type,id,actor);
 const history=await readMeetingCommunications({type,event,actor,...filters});
 const people=type==='team'?await meetingParticipantRows(event,{resolveEmails:false,includeOpenResponses:true}):await supervisionEmailPeople(event);
 let smsAvailable=false;
 const attendees=[];
 for(const person of people) {
  const user=await User.findById(person.id);let textAvailable=false;
  try{textAvailable=!!(user && await (await import('./meetingNotificationDelivery.service.js')).meetingTextRoute(event,user));}catch{/* A missing approved route is not text availability. */}
  smsAvailable ||= textAvailable;
  attendees.push({id:Number(person.id),userId:Number(person.id),name:person.name,rsvp:person.rsvp || person.status || 'pending',hasPersonalEmail:!!user?.personal_email && String(user.personal_email).toLowerCase()!==String(user.work_email || user.email).toLowerCase(),textAvailable});
 }
 return {...history,title:event.title || 'Supervision',agencyId:event.agency_id,hostId:event[sources[type].host],settings:normalizeMeetingSettings(event.meeting_settings_json,defaultMeetingSettings(type==='supervision'?'supervision':event.meeting_subtype || 'general')),notifyParticipants:Number(event.notify_participants ?? 1)!==0,rsvpEnabled:meetingRsvpEnabled(event),attendees,availableChannels:['email','in_app',...(smsAvailable?['sms']:[])]};
}
export async function saveMeetingNotificationSettings(type,id,actor,body) {
 const event=await authorizeMeetingNotifications(type,id,actor);
 const allowed=['rsvpEnabled','invitationMessage','personalEmailInviteeIds','reminders','notificationRules','invitationChannels'];
 if(!body.settings || Object.keys(body.settings).some(key=>!allowed.includes(key)))throw fail(400,'Only notification settings can be changed here.');
 const input=normalizeMeetingSettings(body.settings,parseMeetingSettings(event.meeting_settings_json));
 const {validatePersonalInvitees}=await import('./meetingPersonalCopies.service.js');
 const people=type==='team'?await meetingParticipantRows(event,{resolveEmails:false}):await supervisionEmailPeople(event);await validatePersonalInvitees(input,people.map(person=>person.id));
 if(type==='team') {
  await saveEventMeetingSettings(event,{...input,...(body.settings.notificationRules===null?{notificationRules:null}:{})});
 }else await pool.execute('UPDATE supervision_sessions SET meeting_settings_json=?,updated_at=UTC_TIMESTAMP() WHERE id=?',[JSON.stringify(input),event.id]);
 if(typeof body.notifyParticipants==='boolean')await pool.execute(`UPDATE ${sources[type].table} SET notify_participants=? WHERE id=?`,[Number(body.notifyParticipants),event.id]);
 if(Number(body.notifyParticipants ?? event.notify_participants ?? 1)!==0) {
  const {queueMeetingInvitations}=await import('./meetingInvitations.service.js');
  await queueMeetingInvitations({...event,notify_participants:1,meeting_settings_json:input},people.map(person=>person.id));
 }
 return {ok:true};
}
