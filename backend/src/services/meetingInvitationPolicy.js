import { dialInEmailHtml } from '../utils/meetingDialInEmail.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';
import { isAgencyOpenTeamMeeting, meetingRsvpEnabled, parseMeetingSettings } from './meetingSettingsPolicy.js';
import { trainingReminderDescription } from './meetingReminderPolicy.js';

import { emailActionButton } from '../utils/emailActionButton.js';

export const escapeMeetingHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function reminderMinutes(value) {
  if (value === null) return null;
  if (value === undefined) return 5;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 10080) {
    throw Object.assign(new Error('Choose a reminder from 1 minute to 7 days before, or no reminder.'), { status: 400 });
  }
  return n;
}
export function invitationKey(event) {
  return `${event.meeting_type || 'team_meeting'}:${event.agency_id}:${event.provider_id}:${event.recurrence_series_id ? `series:${event.recurrence_series_id}` : `event:${event.id}`}`;
}
export function meetingInvitationContent({ dialIn = null, events, joinUrl, hostName, participants = [], guest = false, details = '', recipientUserId = null, recipientRsvp = null, recipientRequired = null, finalOptionalReminder = false, requestRsvp = true, messageOverride = null }) {
  const first = events[0];
  const training = first.meeting_subtype === 'training';
  const acceptsRsvp = meetingRsvpEnabled(first);
  const agencyOpen = isAgencyOpenTeamMeeting(first);
  if (agencyOpen) details = ['Attendance is optional and open to agency staff.', details].filter(Boolean).join('\n');
  const recipient = participants.find(p=>Number(p.id)===Number(recipientUserId));
  const confirmed = (recipientRsvp || recipient?.rsvp)==='accepted';
  if(confirmed && acceptsRsvp)details=['Your attendance is confirmed.',details].filter(Boolean).join('\n');
  const isRequired = recipientRequired ?? (Number(recipient?.is_required)===1);
  const requirement = training ? (isRequired ? 'Mandatory training' : 'Optional training') : '';
  if (training) details = `${requirement}: ${!acceptsRsvp || !requestRsvp ? (isRequired ? 'Your attendance is required.' : 'You are welcome to attend.') : confirmed ? 'Your RSVP is confirmed. Use your personal join link below.' : isRequired ? 'Your attendance is required. Please RSVP. If you cannot attend, decline with a reason.' : 'You are welcome to attend. Please RSVP if you plan to join; no decline is required if you will not attend.'}\n${finalOptionalReminder && acceptsRsvp && requestRsvp ? 'This is your final reminder for this optional training. You will not receive further reminders unless you RSVP to attend.\n' : ''}${trainingReminderDescription(first,{isRequired,requestRsvp:requestRsvp && !confirmed})}\nTopic: ${first.description || first.title}\n${details}`;
  const recurring = !!first.recurrence_series_id;
  const title = first.title || 'Meeting';
  const modality = first.modality || parseMeetingSettings(first.meeting_settings_json).modality;
  const isInPerson = modality ? ['IN_PERSON','IN-PERSON'].includes(String(modality).toUpperCase())
    : first.platform_video_link != null && Number(first.platform_video_link)===0 && !first.google_meet_link;
  const settings = parseMeetingSettings(first.meeting_settings_json);
  const location = isInPerson ? `In person: ${first.location_text || settings.locationText || 'See the host for the meeting point.'}` : '';
  const message = String(messageOverride ?? settings.invitationMessage ?? '').trim();
  const action = isInPerson ? 'View your meeting' : 'Join your meeting';
  const tz = first.event_timezone || 'America/Denver';
  const dateLabel = e => e.all_day
    ? `${e.start_date instanceof Date ? e.start_date.toISOString().slice(0,10) : String(e.start_date).slice(0, 10)} (all day)`
    : new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(parseUtcDate(e.start_at));
  const frequency = {WEEKLY:'Weekly',BIWEEKLY:'Every 2 weeks',EVERY_3_WEEKS:'Every 3 weeks',EVERY_4_WEEKS:'Every 4 weeks',MONTHLY:'Monthly'}[first.recurrence_frequency] || 'Recurring';
  const heading = `${hostName || 'Your host'} invited you to ${recurring ? 'a recurring meeting' : 'a meeting'}: ${title}`;
  const when = training ? events.map(e=>`${dateLabel(e)} – ${new Intl.DateTimeFormat('en-US',{timeStyle:'short',timeZone:tz}).format(parseUtcDate(e.end_at))} (${tz})`).join('; ') : `${recurring ? `${frequency}. First scheduled date: ` : ''}${dateLabel(first)} (${tz}).`;
  const instructions = isInPerson ? 'Meet at the location above. A room reservation is optional and separate. Open your private invitation for details; no video call is required.' : guest ? 'This is your private interview link. It identifies you; do not share or forward it. Wait for the host to admit you.' : 'This is your private, personal join link and identifies you in the meeting. Do not share or forward it. Your attendance is recorded under your account when tracking is enabled. The waiting-room rules still apply. Calendar links join as a guest unless you are signed in.';
  const seriesNote = recurring ? 'Use this same personal link for the current or next scheduled occurrence. All dates are in My Schedule; reminders are sent separately for each date when enabled.' : '';
  const roster = participants.length ? `Attendees: ${participants.map(p => p.name || p.email || 'Guest').join(', ')}` : '';
  const rsvpEnabled = acceptsRsvp && requestRsvp && first.meeting_type !== 'supervision' && !confirmed;
  const rsvpUrl = guest ? joinUrl.replace('/join/team-meeting/','/interview-rsvp/') : `${joinUrl}?rsvp=1&eventId=${first.id}`;
  const rsvpLabel = agencyOpen || (training && !isRequired) ? 'RSVP if attending' : 'RSVP attending or decline';
  return {
    trainingRequirement: requirement,
    subject: training ? `${requirement} invitation: ${title}` : `${recurring ? 'Recurring meeting invitation' : 'Meeting invitation'}: ${title}`,
    text: `${heading}\n\n${message ? `Message from your host: ${message}\n\n` : ''}${location}\n${roster}\n${details}\n${rsvpEnabled ? `${rsvpLabel}: ${rsvpUrl}` : ''}\n\n${when}\n${seriesNote}\n\n${isInPerson ? 'Details' : 'Join'}: ${joinUrl}\n\n${dialIn ? `${dialIn.text}\n\n` : ''}${instructions}`,
    html: `<h2>${escapeMeetingHtml(title)}</h2>${message ? `<p><strong>Message from your host</strong><br>${escapeMeetingHtml(message).replace(/\n/g,'<br>')}</p>` : ''}<p>${escapeMeetingHtml(location)}</p><p>${escapeMeetingHtml(roster)}</p><p>${escapeMeetingHtml(details).replace(/\n/g,'<br>')}</p>${rsvpEnabled ? `${emailActionButton(rsvpLabel,rsvpUrl)}` : ''}<p>${escapeMeetingHtml(heading)}</p><p>${escapeMeetingHtml(when)}</p><p>${escapeMeetingHtml(seriesNote)}</p>${emailActionButton(action,joinUrl,true)}${dialInEmailHtml(dialIn)}<p>${escapeMeetingHtml(instructions)}</p><p>${escapeMeetingHtml(joinUrl)}</p>`
  };
}
