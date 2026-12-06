import pool from '../config/database.js';
import { parseMeetingSettings } from './meetingSettingsPolicy.js';
import { resolveMeetingRecipient } from './meetingRecipientIdentity.service.js';
import { escapeMeetingHtml, meetingInvitationContent } from './meetingInvitationPolicy.js';
import { sendNotificationEmail, sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';
import { tenantMeetingBase } from '../utils/tenantMeetingUrl.js';
import { meetingParticipantRows, meetingEmailDetails, meetingReplyTo } from './meetingParticipants.service.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

const selected = (event, userId) => (parseMeetingSettings(event.meeting_settings_json).personalEmailInviteeIds || []).map(Number).includes(Number(userId));
export function personalCopyContent(content, workEmail) {
  const note = `Your meeting organizer requested this additional invitation at your personal email address. Your work invitation is addressed to ${workEmail}. Meeting details are also available in My Schedule and My Meetings in the app. Both copies belong to the same account; do not forward your private invitation link.`;
  return {...content, text:`${note}\n\n${content.text}`, html:`<p>${escapeMeetingHtml(note)}</p>${content.html}`};
}
export async function validatePersonalInvitees(settings, rosterIds) {
  const ids = settings?.personalEmailInviteeIds || [];
  const roster = new Set(rosterIds.map(Number));
  if (ids.some(id => !roster.has(Number(id)))) throw Object.assign(new Error('Personal email copies must belong to selected participants.'),{status:400});
  if (!ids.length) return;
  const [rows] = await pool.execute(`SELECT id,personal_email FROM users WHERE id IN (${ids.map(()=>'?').join(',')})`,ids);
  if (ids.some(id=>!String(rows.find(row=>Number(row.id)===Number(id))?.personal_email || '').trim())) throw Object.assign(new Error('A selected participant has no personal email on file.'),{status:400});
}
export async function queuePersonalMeetingCopy(event, invitation) {
  if (!(parseMeetingSettings(event.meeting_settings_json).invitationChannels || ['email']).includes('email') || !selected(event, invitation.user_id) || Number(event.notify_participants ?? 1) === 0) return;
  await pool.execute('INSERT IGNORE INTO meeting_personal_invitation_copies (invitation_id) VALUES (?)',[invitation.id]);
}

// Primary and extra copies have independent receipts. Once transport starts, an
// uncertain result is held for review rather than sending either copy again.
export async function sendDuePersonalMeetingCopies() {
  const [rows] = await pool.execute(`SELECT i.*,c.delivery_status AS copy_status FROM meeting_personal_invitation_copies c
    JOIN meeting_email_invitations i ON i.id=c.invitation_id
    WHERE c.delivery_status='pending' AND i.ready_at<=UTC_TIMESTAMP() ORDER BY i.id LIMIT 100`);
  for (const invitation of rows) {
    const db=await pool.getConnection(),lock=`meeting-personal-copy:${invitation.id}`;
    let acquired=false,claimed=false;
    try {
      const [[held]]=await db.execute('SELECT GET_LOCK(?,0) acquired',[lock]); acquired=!!Number(held?.acquired); if(!acquired)continue;
      const [[fresh]]=await db.execute("SELECT invitation_id FROM meeting_personal_invitation_copies WHERE invitation_id=? AND delivery_status='pending'",[invitation.id]); if(!fresh)continue;
      const { invitationEvents }=await import('./meetingInvitations.service.js');
      const events=(await invitationEvents(invitation)).filter(event=>selected(event,invitation.user_id) && (parseMeetingSettings(event.meeting_settings_json).invitationChannels || ['email']).includes('email') && Number(event.notify_participants ?? 1)!==0 && !event.meeting_completed_at && parseUtcDate(event.end_at)>new Date());
      const [[user]]=await db.execute(`SELECT id,email,work_email,personal_email,COALESCE(NULLIF(TRIM(preferred_name),''),first_name) first_name,last_name
        FROM users WHERE id=? AND COALESCE(is_active,1)=1 AND COALESCE(is_archived,0)=0 AND COALESCE(is_demo,0)=0`,[invitation.user_id]);
      const event=events[0],address=String(user?.personal_email || '').trim();
      const identity=user && event ? await resolveMeetingRecipient({agencyId:event.agency_id,user}) : null;
      const roster=event ? await meetingParticipantRows(event) : [];
      if (!event || !address || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || address.toLowerCase()===String(identity?.email || '').toLowerCase() || roster.find(person=>Number(person.id)===Number(user.id))?.rsvp==='declined') {
        await db.execute("UPDATE meeting_personal_invitation_copies SET delivery_status='cancelled' WHERE invitation_id=?",[invitation.id]); continue;
      }
      const joinUrl=`${await tenantMeetingBase(event.agency_id)}/join/invitation/${invitation.join_token}`;
      let email;
      if(event.kind==='HUDDLE' || invitation.meeting_type==='supervision') {
        const { prepareSupervisionEmail }=await import('./supervisionEmail.service.js');
        email=await prepareSupervisionEmail({session:event,user,joinUrl,kind:'invitation'});
      } else {
        const [[host]]=await db.execute("SELECT CONCAT_WS(' ',first_name,last_name) name FROM users WHERE id=?",[event.provider_id]);
        email={...meetingInvitationContent({events,joinUrl,hostName:host?.name,participants:roster,details:await meetingEmailDetails(event),recipientUserId:user.id,recipientRsvp:roster.find(person=>Number(person.id)===Number(user.id))?.rsvp}),
          agencyId:event.agency_id,userId:user.id,replyToOverride:await meetingReplyTo(event),templateType:'meeting_invited',source:'auto'};
      }
      if(email.skipped) { await db.execute("UPDATE meeting_personal_invitation_copies SET delivery_status='cancelled' WHERE invitation_id=?",[invitation.id]);continue; }
      email={...personalCopyContent(email,identity.email),agencyId:event.agency_id,to:address};
      await db.execute("UPDATE meeting_personal_invitation_copies SET delivery_status='sending',recipient_email=? WHERE invitation_id=?",[address,invitation.id]); claimed=true;
      const result=await (email.senderIdentityId ? sendEmailFromIdentity(email) : sendNotificationEmail(email));
      const status=notificationTransportReceipt(result,event.agency_id).accepted?'sent':result?.pendingApproval?'approval':'held';
      await db.execute('UPDATE meeting_personal_invitation_copies SET delivery_status=?,communication_id=?,sent_at=IF(?=\'sent\',UTC_TIMESTAMP(),NULL) WHERE invitation_id=?',[status,result?.communicationId || null,status,invitation.id]);
    } catch(error) {
      if(claimed)await db.execute("UPDATE meeting_personal_invitation_copies SET delivery_status='review',communication_id=COALESCE(?,communication_id) WHERE invitation_id=?",[error.communicationId || null,invitation.id]);
      console.warn('[Meeting personal copy]',invitation.id,error.code || 'delivery_failed');
    } finally { if(acquired)await db.execute('SELECT RELEASE_LOCK(?)',[lock]);db.release(); }
  }
}
