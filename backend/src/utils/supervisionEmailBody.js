import { dialInEmailHtml } from './meetingDialInEmail.js';
import { supervisionDisplayTitle } from './supervisionDisplayTitle.js';
import { emailActionButton } from './emailActionButton.js';
import { escapeMeetingHtml as esc } from '../services/meetingInvitationPolicy.js';
import { meetingRsvpEnabled, parseMeetingSettings } from '../services/meetingSettingsPolicy.js';
import { meetingNotificationDecision } from '../services/meetingNotificationPolicy.js';
import { supervisionAttendance, pendingOptionalSupervision } from '../services/supervisionAttendancePolicy.js';

export function supervisionEmailBody({dialIn=null,session,recipientName,hostNames,people,calendar,joinUrl,rsvpUrl,presentationUrl,detailsUrl,isRequired,isPresenter,isHost,kind='invitation',meetingTitle=null,hostLabel=null,leadershipReplyTo=null,preparationComplete=false,recipient={},requestRsvp=true,messageOverride=null}) {
 const group=String(session.session_type).toLowerCase()==='group';
 const attendance=supervisionAttendance(session,{...recipient,is_required:isRequired == null ? (isHost ? 1 : 0) : Number(isRequired),isPresenter});
 const pendingOptional = pendingOptionalSupervision(session,{...recipient,is_required:isRequired == null ? (isHost ? 1 : 0) : Number(isRequired),isPresenter});
 const finalOptional = pendingOptional && kind==='join:4320';
 const optionalReminderNote = pendingOptional && meetingRsvpEnabled(session) && requestRsvp ? finalOptional ? 'This is your final reminder for this optional session. No response is needed if you will not attend. You will receive no further reminders for this date unless you RSVP to attend.' : 'This session is optional. Unanswered invitations receive a reminder one week before and one final reminder three days before. No response is needed if you will not attend, and reminders then stop for this date.' : '';
 const supervisee=people.find(p=>Number(p.id)===Number(session.supervisee_user_id)) || people.find(p=>p.participant_role==='supervisee');
 const title=meetingTitle || supervisionDisplayTitle(session,supervisee?.first_name || supervisee?.name?.split(' ')[0]);
 const supervisees=meetingTitle?[]:people.filter(p=>Number(p.id)===Number(session.supervisee_user_id)||p.participant_role==='supervisee').map(p=>p.name).filter(Boolean);
 const frequency = session.recurrence_series_id ? ({WEEKLY:'Weekly',BIWEEKLY:'Every two weeks',EVERY_3_WEEKS:'Every three weeks',MONTHLY:'Monthly',EVERY_4_WEEKS:'Every four weeks'}[session.recurrence_frequency] || 'Recurring — see your schedule for dates') : 'One-time';
 const signup=session.enrollment_mode==='signup_only';
 const decision=meetingNotificationDecision(session,recipient,{askConfirmation:requestRsvp});
 const rsvpEnabled=decision.requestRsvp;
 const confirmed=decision.response==='accepted';
 const accepted=people.filter(p=>['SIGNED_UP','JOINED','LEFT'].includes(p.status)&&p.participant_role==='supervisee');
 const presenters=people.filter(p=>p.isPresenter).map(p=>p.name);
 const presentationAgenda = [...presenters.map(name => `Presentation — ${name}`), ...(presenters.length ? ['Open group processing'] : [])];
 const status=isPresenter?'You’re presenting':isHost?'You’re hosting this session':signup?(['SIGNED_UP','JOINED','LEFT'].includes(recipient.status)?'Your place is reserved':'Sign up to reserve your place'):isRequired?'Your attendance is required':group?'Optional session':meetingTitle?'Your meeting appointment':'Your supervision appointment';
 const replyInstructions=!rsvpEnabled ? '' : meetingTitle ? 'Use the RSVP button to update your attendance.' : attendance?.tier === 'mandatory' ? 'Use the RSVP button to accept or decline. Include a reason when declining required supervision. Email replies do not update your RSVP.' : 'RSVP only if you plan to attend. No response or reason is needed if you will not attend. Email replies do not update your RSVP.';
 const intro=meetingTitle?`A time to connect with your ${hostLabel.toLowerCase()}, ask questions, and work toward your goals.`:isPresenter?(preparationComplete ? 'Your presentation preparation is marked complete. Thank you — we look forward to your presentation on the date below.' : 'You are presenting on the date below. Open the scheduled event and select the Presentation tab at the top to add your slides or presentation information. When finished, select Mark preparation complete to stop preparation prompts.'):group?'Join us for case discussion, shared perspectives, and supportive professional growth.':'A dedicated time to connect with your supervisor, ask questions, and continue your professional growth.';
 const message=messageOverride!=null ? String(messageOverride).trim() : kind==='invitation' ? String(parseMeetingSettings(session.meeting_settings_json).invitationMessage || '').trim() : '';
 const inPerson=['IN_PERSON','IN-PERSON'].includes(String(session.modality).toUpperCase());
 const button=emailActionButton;
 const row=(label,value)=>`<tr><td style="padding:10px 20px;"><div style="font-size:13px;color:#53655e;">${esc(label)}</div><div style="font-size:18px;font-weight:bold;color:#183d31;">${esc(value)}</div></td></tr>`;
 const html=`<div style="font:16px/1.6 Arial,Helvetica,sans-serif;color:#33443d;">
 ${!meetingTitle ? '<p style="font-size:13px;letter-spacing:1px;color:#175b48;">Supervision</p>' : ''}
 <p style="margin:0 0 14px;">Hi ${esc(recipientName)},</p><p style="font-size:12px;letter-spacing:2px;font-weight:bold;color:#34734f;">${kind==='invitation'?'YOU’RE INVITED':'YOUR UPCOMING SESSION'}</p>
 <h1 style="font-size:32px;line-height:1.2;color:#103e2f;margin:0 0 15px;">${esc(title)}</h1>
 <p style="font-size:20px;font-weight:bold;color:#34734f;">${status}</p><p>${intro}</p>${confirmed && meetingRsvpEnabled(session)?'<p>Your attendance is confirmed.</p>':''}${message?`<p><strong>Message from your host</strong><br>${esc(message).replace(/\n/g,'<br>')}</p>`:''}
 ${attendance?`<p><strong>${esc(attendance.label)}</strong><br>${esc(attendance.description)}</p>`:''}
 ${optionalReminderNote?`<p>${esc(optionalReminderNote)}</p>`:''}
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f1f6f2" style="border-radius:14px;background:#f1f6f2;margin:20px 0;">
 ${row('Date',calendar.dateLabel)}${row('Time',calendar.timeLabel)}${row('Frequency',frequency)}${row('Time zone',session.event_timezone||'America/Denver')}${row('Format',inPerson?session.location_text||'In person':meetingTitle?'Virtual meeting':'Virtual supervision')}${row(hostLabel||(group?'Host':'Supervisor'),hostNames.join(', '))}${!group&&supervisees.length?row('Supervisee',supervisees.join(', ')):''}${presenters.length?row('Case conceptualization presenter',presenters.join(', ')):''}</table>
 ${presentationAgenda.length ? `<h2 style="font-size:18px;color:#183d31;">Presentation schedule for ${esc(calendar.dateLabel)}</h2><ol>${presentationAgenda.map(item => `<li>${esc(item)}</li>`).join('')}</ol>` : ''}
 ${rsvpEnabled && session.recurrence_series_id?'<p style="color:#53655e;">This is part of a recurring meeting series. This reminder and your RSVP apply to the date shown above. See your schedule for all dates.</p>':''}
 ${button(inPerson?'View session details':meetingTitle?`Join ${meetingTitle}`:group?'Join Group Supervision':'Join Supervision',inPerson?detailsUrl:joinUrl,true)}
 ${dialInEmailHtml(dialIn)}
 ${inPerson?'<p>Meet at the location above. A room reservation is optional and separate. The host confirms actual time and attendance afterward. Your private invitation is for your account; do not forward it.</p>':"<p><strong>Your email join link is personal. Do not share or forward it.</strong> It identifies you without signing in. Calendar links join as a guest unless you are signed in.</p>"}
 ${isPresenter?button(preparationComplete ? 'View Your Presentation' : 'Edit Your Presentation',presentationUrl):''}
 ${rsvpEnabled ? button(attendance?.tier === 'optional' ? 'RSVP · I’m attending' : 'RSVP · Attending or not attending',rsvpUrl) : ''}
 ${group && rsvpEnabled?`<div style="padding:16px 20px;border-radius:12px;background:#f1f6f2;margin:20px 0;"><strong>${accepted.length} confirmed ${accepted.length===1?'attendee':'attendees'}</strong><p style="margin:5px 0;">${accepted.length?accepted.map(p=>esc(p.name)).join(', '):'Be the first to confirm.'}</p><small>As of this email.</small>${signup&&Number(session.auto_cancel_if_empty)?'<p style="margin:10px 0 0;">This session needs at least one participant to sign up before registration closes to take place.</p>':''}</div>`:''}
 <h2 style="font-size:18px;color:#183d31;">Add to your calendar</h2>${button('Google Calendar',calendar.googleUrl)}${button('Outlook Calendar',calendar.outlookUrl)}${button('Apple Calendar / iCal',calendar.downloadUrl)}
 <p style="font-size:13px;color:#63736b;">You can also open the attached ${meetingTitle?'huddle.ics':'supervision.ics'} file in your calendar app.</p>${button('View Meeting Details',detailsUrl)}
 <p style="border-top:1px solid #dce7df;padding-top:18px;margin-top:24px;">${esc(replyInstructions)}</p>
 ${rsvpEnabled&&!isRequired&&group&&!isHost&&!isPresenter?'<p style="color:#63736b;">You’re welcome to attend if it fits your schedule. Please RSVP so we know who to expect.</p>':''}
 </div>`;
 const text=[!meetingTitle ? 'Supervision' : '',`Hi ${recipientName},`,title,status,intro,confirmed && meetingRsvpEnabled(session)?'Your attendance is confirmed.':'',message?`Message from your host: ${message}`:'',inPerson?`In person: ${session.location_text || 'See the host for the meeting point.'}`:'',presentationAgenda.length ? `Presentation schedule for ${calendar.dateLabel}:\n${presentationAgenda.join('\n')}` : '',`${calendar.dateLabel}, ${calendar.timeLabel} (${session.event_timezone||'America/Denver'})`,`Frequency: ${frequency}`,`Supervisor / hosts: ${hostNames.join(', ')}`,!group&&supervisees.length?`Supervisee: ${supervisees.join(', ')}`:'',`${inPerson?'Details':'Join'}: ${inPerson?detailsUrl:joinUrl}`,dialIn?.text || '',inPerson?'A room reservation is optional and separate. The host confirms actual time and attendance afterward. Your private invitation is for your account; do not forward it.':'Your email join link is personal and identifies you without signing in. Do not share or forward it. Calendar links join as a guest unless you are signed in.',rsvpEnabled&&!isHost?`RSVP: ${rsvpUrl}`:'',isPresenter?`${preparationComplete ? 'View' : 'Edit'} presentation: ${presentationUrl}`:'',rsvpEnabled?`Confirmed: ${accepted.map(p=>p.name).join(', ')||'None yet'}`:'',`Google Calendar: ${calendar.googleUrl}`,`Outlook: ${calendar.outlookUrl}`,`Apple Calendar / iCal: ${calendar.downloadUrl}`,`Details: ${detailsUrl}`,replyInstructions].filter(Boolean).join('\n\n');
 const rsvpText=rsvpEnabled && isHost ? `${text}\n\nRSVP: ${rsvpUrl}` : text;
 const attendanceText=attendance ? `${attendance.label}\n${attendance.description}\n${optionalReminderNote}\n\n${rsvpText}` : rsvpText;
 return {subject:`${attendance ? `[${attendance.tier === 'mandatory' ? 'Mandatory' : 'Optional'}] ` : ''}${kind.startsWith('presenter:')?'You’re presenting — reminder':kind==='invitation'?'Invitation':finalOptional?'Final reminder':'Reminder'}: ${title}${!group&&supervisees.length?' — '+supervisees.join(', '):''} with ${hostNames.join(' and ')}`,html,text:attendanceText};
}
