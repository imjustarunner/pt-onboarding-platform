import pool from '../config/database.js';
import User from '../models/User.model.js';
import Notification from '../models/Notification.model.js';
import SmsLog from '../models/NotificationSmsLog.model.js';
import Gatekeeper from './notificationGatekeeper.service.js';
import { canJoinTeamMeeting, canJoinSupervision } from './meetingJoinPolicy.service.js';
import { resolveMeetingRecipient } from './meetingRecipientIdentity.service.js';
import { meetingParticipantRows, meetingReplyTo } from './meetingParticipants.service.js';
import { personalMeetingInvitation } from './meetingInvitations.service.js';
import { meetingInvitationContent } from './meetingInvitationPolicy.js';
import { prepareSupervisionEmail, supervisionEmailPeople } from './supervisionEmail.service.js';
import { sendNotificationEmail, sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';
import { customMeetingNotificationRules, meetingNotificationDecision } from './meetingNotificationPolicy.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { staffCommunicationKey, phoneFingerprint } from '../utils/staffCommunicationChoices.js';
import { resolveRegisteredSmsSender, getSmsSender, prepareSmsDelivery } from './smsCompliance.service.js';
import { assertCompanyEventSmsCampaign } from '../utils/companyEventSms.js';
import { withStaffReminderOptOut } from './staffReminderSmsPreference.service.js';

const json=value=>{try{return typeof value==='string'?JSON.parse(value):value || {};}catch{return {};}};
const sources={team:{table:'provider_schedule_events',host:'provider_id'},supervision:{table:'supervision_sessions',host:'supervisor_user_id'}};
export async function meetingTextRoute(event,user) {
 const [[prefs]]=await pool.execute('SELECT sms_enabled,notification_categories FROM user_preferences WHERE user_id=?',[user.id]);
 const to=normalizeSmsPhone(user.personal_phone || user.work_phone || user.phone_number);
 const choice=json(prefs?.notification_categories)[staffCommunicationKey(event.agency_id)];
 if(!to || !Number(prefs?.sms_enabled) || choice?.choices?.notifications!==true || choice.phoneHash!==phoneFingerprint(to))return null;
 const from=await resolveRegisteredSmsSender({agencyId:event.agency_id,purpose:'workforce',requiredPurpose:'polling'});
 if(!from)return null;
 assertCompanyEventSmsCampaign(await getSmsSender(from),'staff','workforce');
 return {to,from};
}
async function liveContext(type,eventId,userId,rule) {
 const source=sources[type];if(!source)return null;
 const [[event]]=await pool.execute(`SELECT * FROM ${source.table} WHERE id=?`,[eventId]);
 if(!event || Number(event.notify_participants ?? 1)===0 || event.meeting_completed_at || event.live_ended_at || event.finalized_at
  || !['ACTIVE','SCHEDULED','IN_PROGRESS','COMPLETED_PENDING_FINALIZE'].includes(event.status) || parseUtcDate(event.start_at)<=new Date())return null;
 let interviewCandidate=null;
 if(type==='team' && event.meeting_subtype==='interview'){const interview=await (await import('../models/HiringInterview.model.js')).default.findByScheduleEventId(event.id);if(interview && Number(interview.candidate_user_id)===Number(userId) && interview.guest_join_token && !interview.guest_access_ended_at && ['scheduled','in_progress'].includes(interview.status)){const [[agency]]=await pool.execute('SELECT id FROM agencies WHERE id=? AND is_active=1 AND COALESCE(is_archived,0)=0',[event.agency_id]);if(agency)interviewCandidate=interview;}}
 if(!interviewCandidate && !await (type==='team'?canJoinTeamMeeting(event,userId):canJoinSupervision(event,userId)))return null;
 let currentRule=rule;
 if(String(rule.id).startsWith('custom_')){currentRule=customMeetingNotificationRules(event)?.find(item=>`custom_${item.id}`===rule.id);if(!currentRule || currentRule.offsetMinutes!==rule.offsetMinutes || !currentRule.channels.includes(rule.deliveryChannel) || currentRule.message!==rule.message)return null;}
 const people=type==='team'?await meetingParticipantRows(event,{resolveEmails:false,includeOpenResponses:true}):await supervisionEmailPeople(event);
 const person=people.find(row=>Number(row.id)===Number(userId));
 if(!person || !meetingNotificationDecision(event,person,currentRule).send)return null;
 const user=await User.findById(userId);if(!user)return null;
 return {event,user,person,people,interviewCandidate,decision:meetingNotificationDecision(event,person,currentRule)};
}
// The unique receipt is claimed before transport. A crash or uncertain failure is
// retained for review, never silently retried as a second delivery.
export async function sendMeetingNotificationAttempt(type,eventId,userId,rule,channel) {
 rule={...rule,deliveryChannel:channel};
 let context=await liveContext(type,eventId,userId,rule);if(!context)return {skipped:true};
 const key=[type,eventId,context.event.agency_id,userId,rule.id,context.event.start_at,channel];
 const [claim]=await pool.execute(`INSERT IGNORE INTO meeting_notification_attempts
  (meeting_type,meeting_id,agency_id,user_id,notification_key,start_at,channel) VALUES (?,?,?,?,?,?,?)`,key);
 if(!claim.affectedRows)return {skipped:true,reason:'already_recorded'};
 const id=claim.insertId;let communicationId=null,smsLogId=null,recipientAddress=null,requestedRsvp=false;
 const finish=(status,extra={})=>pool.execute(`UPDATE meeting_notification_attempts SET delivery_status=?,recipient_address=?,requested_rsvp=?,communication_id=?,sms_log_id=?,notification_id=?,error_code=?,sent_at=IF(? IN ('sent','delivered'),UTC_TIMESTAMP(),NULL) WHERE id=?`,
  [status,extra.address || recipientAddress,Number(extra.requestRsvp ?? requestedRsvp),extra.communicationId || communicationId,extra.smsLogId || smsLogId,extra.notificationId || null,extra.reason || null,status,id]);
 try {
  context=await liveContext(type,eventId,userId,rule);if(!context){await finish('skipped',{reason:'no_longer_attending'});return {skipped:true};}
  const {event,user,interviewCandidate}=context;let {decision}=context;
  const permitted=interviewCandidate?{email:true,sms:true,inApp:false}:await Gatekeeper.decideChannels({userId,context:{severity:'info',isMeetingReminder:true}});
  if(!({email:permitted.email,sms:permitted.sms,in_app:permitted.inApp}[channel])){await finish('skipped',{reason:'recipient_preferences'});return {skipped:true};}
  if(interviewCandidate && channel==='in_app'){await finish('skipped',{reason:'candidate_uses_interview_portal'});return {skipped:true};}
  const invitation=interviewCandidate?{url:await (await import('../utils/tenantMeetingUrl.js')).tenantInterviewJoinUrl(event.agency_id,interviewCandidate.guest_join_token)}:await personalMeetingInvitation(event,userId);
  const beforeDelivery=await liveContext(type,eventId,userId,rule);if(!beforeDelivery){await finish('skipped',{reason:'no_longer_attending'});return {skipped:true};}decision=beforeDelivery.decision;
  const when=new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeStyle:'short',timeZone:event.event_timezone || 'America/Denver'}).format(parseUtcDate(event.start_at));
  const title=event.title || (type==='supervision'?'Supervision':'Meeting');
  const message=[rule.message || `${rule.kind==='invitation'?'Invitation':'Reminder'}: ${title} — ${when}.`,decision.requestRsvp?'Please RSVP using your private invitation.':decision.response==='accepted'?'Your attendance is confirmed.':''].filter(Boolean).join('\n');
  if(channel==='in_app') {
   if(rule.kind==='invitation'){const [[existing]]=await pool.execute("SELECT id FROM notifications WHERE user_id=? AND agency_id=? AND related_entity_id=? AND related_entity_type IN (?,?) AND type IN ('team_meeting_scheduled','supervision_session_scheduled') LIMIT 1",[userId,event.agency_id,event.id,type==='team'?'provider_schedule_event':'supervision_session',type==='team'?'provider_schedule_events':'supervision_sessions']);if(existing?.id){await finish('delivered',{address:`account:${userId}`,notificationId:existing.id});return {ok:true};}}
   const note=await Notification.create({type:'meeting_reminder',severity:'info',title:`Meeting reminder: ${title}`,message:`${message}\n${decision.requestRsvp ? `${invitation.url}?rsvp=1&eventId=${event.id}` : invitation.url}`,
    userId,agencyId:event.agency_id,audienceJson:{navigationUrl:decision.requestRsvp?`${invitation.url}?rsvp=1&eventId=${event.id}`:invitation.url,requestRsvp:decision.requestRsvp},relatedEntityType:type==='team'?'provider_schedule_events':'supervision_sessions',relatedEntityId:event.id,linkUrl:invitation.url});
   if(!note?.id)throw new Error('notification_not_recorded');
   await finish('delivered',{address:`account:${userId}`,requestRsvp:decision.requestRsvp,notificationId:note.id});return {ok:true};
  }
  if(channel==='sms' && interviewCandidate){
   const {sendHiringInterviewSmsReminder}=await import('./hiringInterviewSms.service.js');const result=await sendHiringInterviewSmsReminder(event,user,{requestRsvp:decision.requestRsvp,messageOverride:rule.message || null,record:true});smsLogId=result?.smsLogId || null;recipientAddress=result?.recipientAddress || null;await finish(result?.sid?'sent':result?.skipped?'skipped':'review',{requestRsvp:decision.requestRsvp,reason:result?.skipped?'candidate_text_unavailable':null});return result;
  }
  if(channel==='sms') {
   const route=await meetingTextRoute(event,user);if(!route){await finish('skipped',{reason:'text_unavailable_or_no_consent'});return {skipped:true};}
   const options={...route,purpose:'workforce',agencyId:event.agency_id,staffNotificationKind:'notifications',reminderFooter:'noremind',body:withStaffReminderOptOut(`${message}\n${decision.requestRsvp?`${invitation.url}?rsvp=1&eventId=${event.id}`:invitation.url}`)};
   recipientAddress=route.to;requestedRsvp=decision.requestRsvp;
   await prepareSmsDelivery(options);
   const entry=await SmsLog.create({userId,agencyId:event.agency_id,toNumber:route.to,fromNumber:route.from,body:options.body});smsLogId=entry.id;
   // A response while a provider was being selected must still stop delivery.
   const latest=await liveContext(type,eventId,userId,rule);if(!latest){await finish('skipped',{address:route.to,reason:'no_longer_attending'});return {skipped:true};}
   if(!latest.decision.requestRsvp && decision.requestRsvp) {
    options.body=withStaffReminderOptOut(`${rule.message || `${rule.kind==='invitation'?'Invitation':'Reminder'}: ${title} — ${when}.`}${latest.decision.response==='accepted'?'\nYour attendance is confirmed.':''}\n${invitation.url}`);
    await pool.execute("UPDATE notification_sms_logs SET body=? WHERE id=? AND status='pending'",[options.body,smsLogId]);
   }
   const result=await (await import('./vonage.service.js')).default.sendSms(options);
   await SmsLog.updateStatus(smsLogId,{status:result?.sid?'sent':'failed',providerRef:result?.sid || null});
   await finish(result?.sid?'sent':'review',{address:route.to,requestRsvp:latest.decision.requestRsvp});return result;
  }
  const recipient=await resolveMeetingRecipient({agencyId:event.agency_id,user,guest:!!interviewCandidate});
  recipientAddress=recipient.email;requestedRsvp=decision.requestRsvp;
  const renderEmail=async ({event,user,person,people,decision,interviewCandidate})=>{
   let email;
  if(event.meeting_subtype==='interview') {
   const {prepareStaffInterviewEmail,prepareHiringInterviewReminder}=await import('./hiringInterviewReminder.service.js');
   if(interviewCandidate)email=await prepareHiringInterviewReminder(event,user,{requestRsvp:decision.requestRsvp,messageOverride:rule.message || null});
   else email=await prepareStaffInterviewEmail(event,user,invitation.url,{reminder:true,requestRsvp:decision.requestRsvp,messageOverride:rule.message || null});
  }
  else if(type==='supervision' || event.kind==='HUDDLE')email=await prepareSupervisionEmail({session:event,user,joinUrl:invitation.url,kind:rule.kind==='invitation'?'invitation':`reminder:${rule.id}`,requestRsvp:decision.requestRsvp,messageOverride:rule.message || null,customAttempt:rule.id.startsWith('custom_')});
  else email={...meetingInvitationContent({events:[event],joinUrl:invitation.url,recipientUserId:userId,recipientRsvp:person.rsvp,participants:people,requestRsvp:decision.requestRsvp,messageOverride:rule.message || null}),
   subject:`Meeting reminder: ${title}`,to:recipient.email,replyToOverride:await meetingReplyTo(event),agencyId:event.agency_id,userId,templateType:'meeting_join_reminder',triggerKey:'meeting_join_reminder',source:'auto'};
   return email;
  };
  const latest=await liveContext(type,eventId,userId,rule);if(!latest){await finish('skipped',{reason:'no_longer_attending'});return {skipped:true};}
  let email=await renderEmail(latest);
  if(email.skipped){await finish('skipped',{reason:email.reason});return email;}
  const atSend=await liveContext(type,eventId,userId,rule);if(!atSend){await finish('skipped',{reason:'no_longer_attending'});return {skipped:true};}
  if(atSend.decision.requestRsvp!==latest.decision.requestRsvp)email=await renderEmail(atSend);
  if(email.skipped){await finish('skipped',{reason:email.reason});return email;}
  requestedRsvp=atSend.decision.requestRsvp;
  const result=await (email.senderIdentityId?sendEmailFromIdentity(email):sendNotificationEmail(email));communicationId=result?.communicationId || null;
  await finish(notificationTransportReceipt(result,event.agency_id).accepted?'sent':result?.pendingApproval?'approval':'held',{address:recipient.email,requestRsvp:requestedRsvp});return result;
 }catch(error){communicationId=error.communicationId || communicationId;smsLogId=error.smsLogId || smsLogId;recipientAddress=error.recipientAddress || recipientAddress;await finish('review',{reason:String(error.code || 'delivery_failed').slice(0,100)});return {skipped:true,reason:'delivery_needs_review'};}
}
export async function sendCustomMeetingNotifications(type,event,now=new Date()) {
 const rules=customMeetingNotificationRules(event);if(rules===null)return false;
 const people=type==='team'?await meetingParticipantRows(event,{resolveEmails:false,includeOpenResponses:true}):await supervisionEmailPeople(event);
 for(const rule of rules) {
  const at=+parseUtcDate(event.start_at)-rule.offsetMinutes*60000;
  if(at>+now || +now-at>180000)continue;
  for(const person of people)for(const channel of rule.channels)await sendMeetingNotificationAttempt(type,event.id,Number(person.id),{...rule,id:`custom_${rule.id}`},channel);
 }
 return true;
}
