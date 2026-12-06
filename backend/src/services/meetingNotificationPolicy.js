import { meetingRsvpEnabled, parseMeetingSettings } from './meetingSettingsPolicy.js';

export const MEETING_NOTIFICATION_CHANNELS = ['email','sms','in_app'];
export function meetingResponse(value) {
 const status=String(value || '').toUpperCase();
 if(['ACCEPTED','SIGNED_UP','JOINED','LEFT','YES','CONFIRMED'].includes(status))return 'accepted';
 if(['DECLINED','WITHDRAWN','REMOVED','CANCELLED','NO'].includes(status))return 'declined';
 return 'pending';
}
export function meetingNotificationDecision(event,person,rule={}) {
 const response=meetingResponse(person?.rsvp || person?.status);
 return {send:response!=='declined',response,requestRsvp:meetingRsvpEnabled(event) && rule.askConfirmation!==false && response==='pending'};
}
export function normalizeMeetingNotificationRules(value) {
 const fail=message=>{throw Object.assign(new Error(message),{status:400});};
 if(!Array.isArray(value) || value.length>12)fail('Choose up to 12 meeting notification attempts.');
 const seen=new Set();
 return value.map((raw,index)=>{
  if(!raw || typeof raw!=='object' || Array.isArray(raw))fail('Choose a valid notification attempt.');
  const id=String(raw.id || `meeting-${index+1}`);
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || seen.has(id))fail('Give each notification a distinct identifier.');
  seen.add(id);
  if(!Number.isInteger(raw.offsetMinutes) || raw.offsetMinutes<1 || raw.offsetMinutes>10080)fail('Choose notification times from 1 minute to 7 days before the meeting.');
  if(!Array.isArray(raw.channels) || !raw.channels.length || raw.channels.some(channel=>!MEETING_NOTIFICATION_CHANNELS.includes(channel)))fail('Choose email, available text, or in-app for every notification.');
  if(raw.askConfirmation!==undefined && typeof raw.askConfirmation!=='boolean')fail('Choose whether this notification requests an RSVP.');
  if(raw.message!==undefined && (typeof raw.message!=='string' || raw.message.length>1000))fail('Keep notification messages within 1,000 characters.');
  return {id,offsetMinutes:raw.offsetMinutes,channels:[...new Set(raw.channels)],askConfirmation:raw.askConfirmation!==false,message:String(raw.message || '').trim()};
 });
}
export function customMeetingNotificationRules(event) {
 const settings=parseMeetingSettings(event.meeting_settings_json);
 return Array.isArray(settings.notificationRules) ? normalizeMeetingNotificationRules(settings.notificationRules) : null;
}
