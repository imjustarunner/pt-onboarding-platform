import crypto from 'node:crypto';
import {appointmentJoinEmail} from './appointmentJoinEmail.service.js';
import pool from '../config/database.js';
import Appointment from '../models/Appointment.model.js';
import { applyAppointmentReply } from './appointmentReply.service.js';
import { resolveAppointmentServiceSetting, formatAppointmentTime } from './appointmentServiceSetting.service.js';
import { clientEmailContext, sendClientPortalEmail } from './clientPortalEmail.service.js';
import { appointmentActionsHtml,appointmentEmailLinks } from '../utils/appointmentEmailContent.js';
import {appointmentEmailTutorName} from './appointmentEmailDetails.service.js';
import { schoolAppointmentReminderText } from '../utils/schoolAppointmentReminder.js';
import { appointmentResponseUrl } from '../utils/appointmentResponseUrl.js';
import { sessionRsvpState } from './sessionReminderPolicy.js';
import { escapePortalHtml as e } from './portalEmailBranding.service.js';
import { dateToMysqlUtcDateTime, utcMysqlToIso } from '../utils/zonedWallTime.util.js';
import { isDobAdultLocked } from '../utils/guardianWaivers.utils.js';
import { createSchoolSessionEmailOptOutLink, schoolSessionEmailOptOutContent, isSchoolSessionEmailOptedOut, SCHOOL_EMAIL_TEMPLATE } from './schoolSessionEmailPreferences.service.js';
import { serviceNotificationBlocked } from './clientServiceNotificationPolicy.service.js';
import {authorizedAppointmentClient} from './guardianAppointments.service.js';
import {guardianContextAllowsAppointment} from './clientServiceEnrollment.service.js';
import {tutoringInvitationAllowed} from '../utils/tutoringGuestPermissions.js';
import {schoolSessionCancellationReason} from '../utils/schoolSessionCancellation.js';

const hash = text => crypto.createHash('sha256').update(String(text)).digest('hex');
const normalizeEmail = email => String(email || '').trim().toLowerCase();
const emailHash = email => hash(normalizeEmail(email));
const fail = (message,status=410) => Object.assign(new Error(message),{status});
const date = value => value instanceof Date ? value : new Date(utcMysqlToIso(value) || value);
export const appointmentEmailActions = school => school ? ['cancel'] : ['confirm','cancel','reschedule'];
export const actionLabels = {confirm:'Confirm appointment',cancel:'Cancel appointment',reschedule:'Request a new time',absence:'My child will miss school'};

export async function createAppointmentEmailLink({appointment,clientId,to,context,guardianUserId,isSchool = false}) {
  if (!appointment?.id || !clientId || !to) throw fail('An appointment and its recipient are required.',400);
  const [[participant]] = await pool.execute('SELECT id FROM appointment_participants WHERE appointment_id=? AND client_id=?',[appointment.id,clientId]);
  if (!participant) throw fail('Appointment unavailable.',404);
  const [guardians] = await pool.execute(`SELECT u.id,u.email,cg.relationship_type,cg.permissions_json,c.date_of_birth FROM users u
    JOIN client_guardians cg ON cg.guardian_user_id=u.id JOIN clients c ON c.id=cg.client_id
    WHERE cg.client_id=? AND (c.agency_id=? OR EXISTS (
      SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))
      AND cg.access_enabled=1 AND NULLIF(TRIM(u.email),'') IS NOT NULL AND u.is_active=1
      AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
      AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
      AND c.guardian_portal_enabled=1 AND c.status NOT IN ('ARCHIVED','INACTIVE','TERMINATED')
      AND NOT EXISTS (SELECT 1 FROM dependent_portal_access d WHERE d.client_id=cg.client_id AND d.user_id=u.id AND d.revoked_at IS NOT NULL)
    ORDER BY CASE
      WHEN cg.relationship_type='self' THEN 0
      WHEN JSON_UNQUOTE(JSON_EXTRACT(c.onboarding_docs_json,'$.paperProcessing.guardian1Id'))=CAST(u.id AS CHAR) THEN 1
      ELSE 2 END, cg.created_at, u.id`,[clientId,appointment.agencyId,appointment.agencyId]);
  const destination = normalizeEmail(to);
  const matches = guardians.filter(guardian => normalizeEmail(guardian.email) === destination);
  const recipient = matches.length === 1 ? matches[0] : null;
  if (!appointmentEmailAccessAllowed(recipient) || (guardianUserId && Number(guardianUserId) !== Number(recipient.id))) return null;

  // Evaluate the same order for every delivery, regardless of who is emailed first.
  // A contact-only recipient or a shared address cannot acquire response authority.
  const { loadClientConsent, getClientPreferences } = await import('./sessionNotification.service.js');
  const tutoring = ['learning','tutoring'].includes(String(appointment.businessType || appointment.business_type || '').toLowerCase());
  let selected;
  for (const guardian of guardians) {
    if (!appointmentEmailAccessAllowed(guardian)) continue;
    const email = normalizeEmail(guardian.email);
    if (guardians.filter(other => normalizeEmail(other.email) === email).length !== 1) continue;
    const consent = await loadClientConsent(clientId, appointment.agencyId, guardian.id);
    if (!consent.email || normalizeEmail(consent.emailAddress) !== email) continue;
    const prefs = await getClientPreferences(appointment.agencyId, clientId, guardian.id, consent);
    if (prefs.channels?.email === false) continue;
    if (isSchool) {
      if (await isSchoolSessionEmailOptedOut({agencyId:appointment.agencyId,clientId,to:email})) continue;
    } else if (prefs.optionalRemindersEnabled === false || prefs.confirmationRequestsEnabled === false) continue;
    if (tutoring && !await allowsTutoringEmailResponse(appointment,clientId,guardian.id)) continue;
    const { familyNotificationDeliveryGate } = await import('./familyNotificationChoices.service.js');
    const gate = await familyNotificationDeliveryGate({agencyId:appointment.agencyId,clientId,to:email,notificationCategory:isSchool?'school_sessions':'appointments'});
    if (!gate.allowed) continue;
    selected = guardian;
    break;
  }
  if (selected !== recipient) return null;
  const token=crypto.randomBytes(32).toString('hex'),start=date(appointment.startAt),end=date(appointment.endAt);
  const expires=new Date(Math.min(+end,Date.now()+30*86400000));
  if (!Number.isFinite(+expires) || +expires<=Date.now()) throw fail('This appointment has ended.');
  await pool.execute(`INSERT INTO appointment_email_actions(token_hash,appointment_id,agency_id,client_id,guardian_user_id,recipient_hash,appointment_start,appointment_end,expires_at)
    VALUES(?,?,?,?,?,?,?,?,?)`,[hash(token),appointment.id,appointment.agencyId,clientId,recipient.id,emailHash(to),dateToMysqlUtcDateTime(start),dateToMysqlUtcDateTime(end),dateToMysqlUtcDateTime(expires)]);
  // Backend-rendered form: no login and no changes on GET/link prefetch.
  context ||= await clientEmailContext({agencyId:appointment.agencyId,clientId,...(['learning','tutoring'].includes(String(appointment.businessType||appointment.business_type||'').toLowerCase())?{learning:true}: {})});
  return appointmentResponseUrl(token,context);
}

function appointmentEmailAccessAllowed(access) {
  if (!access) return false;
  let permissions;
  try { permissions = typeof access.permissions_json === 'string' ? JSON.parse(access.permissions_json) : access.permissions_json || {}; }
  catch { return false; }
  return permissions && typeof permissions === 'object' && !Array.isArray(permissions) &&
    !(permissions.noView || permissions.billingOnly || permissions.canViewAppointments === false || permissions.noViewOtherGuardian ||
      permissions.coGuardianInviteRestricted || permissions.relationshipRevoked || permissions.pendingGuardianVerification || permissions.noContact ||
      (access.relationship_type !== 'self' && isDobAdultLocked(access.date_of_birth)));
}

async function allowsTutoringEmailResponse(appointment,clientId,userId) {
  try {
    const current = await authorizedAppointmentClient(userId,clientId,{
      agencyId:appointment.agencyId,serviceId:appointment.learningContext?.serviceEnrollmentId
    });
    return tutoringInvitationAllowed(current,appointment,guardianContextAllowsAppointment);
  } catch (error) {
    if ([403,404].includes(error.status)) return false;
    throw error;
  }
}

export async function scheduledOfficeAppointmentLinks(input) {
  const { appointment, clientId, to } = input;
  if (!['scheduled','confirmed','client_confirmed'].includes(appointment.status) || +date(appointment.endAt) <= Date.now()) return null;
  if (['learning','tutoring'].includes(String(appointment.businessType || appointment.business_type || '').toLowerCase())) return null;
  const setting = await resolveAppointmentServiceSetting(appointment);
  const actionUrl = await createAppointmentEmailLink({...input,isSchool:setting.isSchool});
  if (!actionUrl) return null;
  const allowed = appointmentEmailActions(setting.isSchool).filter(action => action !== 'confirm' || sessionRsvpState(appointment) !== 'confirmed');
  const context=setting.isSchool?input.context||await clientEmailContext({agencyId:appointment.agencyId,clientId}):null;
  const schoolDetails=setting.isSchool?{childName:context.client?.full_name||context.client?.initials||'Your dependent',schoolName:setting.locationLabel,providerName:await appointmentEmailTutorName(appointment)}:null;
  return {schoolDetails, links: allowed.map(action => ({
    label: setting.isSchool ? 'Cancel school session' : actionLabels[action], url: `${actionUrl}?action=${action}`
  })) };
}

export async function appointmentEmailActionContext(token,db=pool) {
  if (!/^[a-f0-9]{64}$/.test(String(token))) throw fail('This appointment link is invalid.',404);
  const [[row]]=await db.execute('SELECT * FROM appointment_email_actions WHERE token_hash=?',[hash(token)]);
  if(!row || +date(row.expires_at)<=Date.now()) throw fail('This appointment link has expired. Please contact your team.');
  if(row.product==='auricwell') return (await import('./auricwell/appointmentEmailResponse.js')).nativeResponseContext(row);
  const [[access]]=await db.execute(`SELECT u.email,cg.relationship_type,cg.permissions_json,c.date_of_birth FROM users u JOIN client_guardians cg ON cg.guardian_user_id=u.id
    JOIN clients c ON c.id=cg.client_id WHERE u.id=? AND cg.client_id=? AND cg.access_enabled=1 AND u.is_active=1
    AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
    AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
    AND c.agency_id=? AND c.guardian_portal_enabled=1 AND c.status NOT IN ('ARCHIVED','INACTIVE','TERMINATED')
    AND NOT EXISTS (SELECT 1 FROM dependent_portal_access d WHERE d.client_id=cg.client_id AND d.user_id=u.id AND d.revoked_at IS NOT NULL)`,[row.guardian_user_id,row.client_id,row.agency_id]);
  if (!appointmentEmailAccessAllowed(access) || emailHash(access.email) !== row.recipient_hash) {
    throw fail('This link no longer has access. Please sign in or contact your team.',403);
  }
  const appt=await Appointment.findById(row.appointment_id);
  if (!appt || Number(appt.agencyId)!==Number(row.agency_id) || +date(appt.startAt)!==+date(row.appointment_start) || +date(appt.endAt)!==+date(row.appointment_end)) throw fail('This appointment changed. Please use the latest reminder.');
  const [[participant]]=await db.execute('SELECT id FROM appointment_participants WHERE appointment_id=? AND client_id=?',[appt.id,row.client_id]);
  if(!participant) throw fail('This appointment link is no longer available.');
  if(['learning','tutoring'].includes(appt.businessType)){
    if(!await allowsTutoringEmailResponse(appt,row.client_id,row.guardian_user_id))throw fail('This appointment link no longer has access. Please contact your team.',403);
  }
  const setting=await resolveAppointmentServiceSetting(appt);
  const context=await clientEmailContext({agencyId:row.agency_id,clientId:row.client_id,...(['learning','tutoring'].includes(String(appt.businessType||appt.business_type||'').toLowerCase())?{learning:true}: {})});
  return {row,appt,setting,context};
}

export async function submitAppointmentEmailAction(token,action,{reason,reasonDetail}={}) {
  if (!/^[a-f0-9]{64}$/.test(String(token))) throw fail('This appointment link is invalid.',404);
  const db=await pool.getConnection();let locked=false,lock;
  try {
    const [[target]]=await db.execute('SELECT appointment_id,native_appointment_id FROM appointment_email_actions WHERE token_hash=?',[hash(token)]);
    lock=`appointment-email:${target?.appointment_id || target?.native_appointment_id || hash(token).slice(0,40)}`;
    const [[result]]=await db.execute('SELECT GET_LOCK(?,0) AS acquired',[lock]);locked=Number(result.acquired)===1;
    if(!locked) throw fail('Your response is being saved. Please wait a moment.',409);
    const current=await appointmentEmailActionContext(token,db);
    const {row,appt,setting}=current;
    if(setting.isSchool && action==='absence') action='cancel'; // Older school reminder links remain usable.
    const changeConfirmation=row.status==='completed'&&row.chosen_action==='confirm'&&['cancel','reschedule'].includes(action);
    if(row.status==='completed'&&!changeConfirmation) return row.result_message;
    if(row.status!=='ready'&&!changeConfirmation) throw fail('Your response needs review. Please contact your team before trying again.',409);
    if(!appointmentEmailActions(setting.isSchool).includes(action)) throw fail('Choose an available response.',400);
    if(!['scheduled','confirmed','client_confirmed','reschedule_requested'].includes(appt.status)) throw fail('This appointment is no longer available for a response.');
    if(!setting.isSchool && +date(appt.startAt)<=Date.now()) throw fail('This appointment has started. Please contact your team.');
    const cancellationReason=setting.isSchool && action==='cancel' ? schoolSessionCancellationReason(reason,reasonDetail) : null;
    await db.execute("UPDATE appointment_email_actions SET status='processing',chosen_action=? WHERE id=? AND status IN ('ready','completed')",[action,row.id]);
    try {
      if(row.product==='auricwell') {
        const message=await (await import('./auricwell/appointmentEmailResponse.js')).applyNativeResponse(current,action);
        await db.execute("UPDATE appointment_email_actions SET status='completed',result_message=?,completed_at=UTC_TIMESTAMP() WHERE id=?",[message,row.id]);
        return message;
      }
      const rawBody={confirm:'Y',cancel:'N',reschedule:'R'}[action];
      const response=await applyAppointmentReply({appointmentId:appt.id,agencyId:row.agency_id,clientId:row.client_id,guardianUserId:row.guardian_user_id,channel:'email',rawBody,autoApply:true,cancellationReason});
      const message=response.ackMessage;
      await db.execute("UPDATE appointment_email_actions SET status='completed',result_message=?,completed_at=UTC_TIMESTAMP() WHERE id=?",[String(message).slice(0,1000),row.id]);
      return message;
    } catch(error) {await db.execute("UPDATE appointment_email_actions SET status='review' WHERE id=? AND status='processing'",[row.id]);throw error;}
  } finally {try {if(locked)await db.execute('SELECT RELEASE_LOCK(?)',[lock]);} finally {db.release();}}
}

export async function buildAppointmentEmail({appointment,clientId,to,guardianUserId,kind='reminder',actionUrl,schoolOptOut,message='',includeJoinLink=true,requireJoinLink=false}) {
  const context=await clientEmailContext({agencyId:appointment.agencyId,clientId,...(['learning','tutoring'].includes(String(appointment.businessType||appointment.business_type||'').toLowerCase())?{learning:true}: {})});
  if (requireJoinLink) {
    const join = await appointmentJoinEmail({ appointment, clientId, to, context, recipientUserId: guardianUserId, includeDialIn: false });
    if (!join) throw Object.assign(new Error('The recipient no longer has access to this virtual room.'), {status:409});
    return { context, subject: `${context.tenant.name}: Join your session`, text: join.text || `${join.label || 'Join your session'}: ${join.url}`,
      html: join.html || `<p><a href="${e(join.url)}">${e(join.label || 'Join your session')}</a></p>` };
  }
  const setting=await resolveAppointmentServiceSetting(appointment);
  if(setting.isSchool && schoolOptOut===undefined) schoolOptOut=await createSchoolSessionEmailOptOutLink({agencyId:appointment.agencyId,clientId,to});
  const optOut=setting.isSchool && schoolOptOut ? schoolSessionEmailOptOutContent(schoolOptOut.url) : {text:'',html:''};
  if(actionUrl===undefined) actionUrl=await createAppointmentEmailLink({appointment,clientId,to,context,guardianUserId,isSchool:setting.isSchool});
  const when=formatAppointmentTime(appointment),name=context.tenant.name;
  const rsvp = sessionRsvpState(appointment);
  const ask = rsvp === 'unanswered';
  const confirmed = rsvp === 'confirmed';
  const subject=setting.isSchool?`${name}: School session notice`:`${name}: ${ask && actionUrl && kind.startsWith('confirmation')?'Please confirm your appointment':'Appointment reminder'}`;
  const tutorName=context.learning||setting.isSchool?await appointmentEmailTutorName(appointment):'';
  const emailMessage=String(message).replace(/\s*Reply Y to confirm, N to cancel, R to request a reschedule\./gi,'').trim()
    .replace(/^Please confirm your appointment\b/i, ask && actionUrl ? 'Please confirm your appointment' : 'Reminder for your appointment');
  const intro=setting.isSchool?`${context.client?.full_name||context.client?.initials||'Your dependent'} will be seen at ${setting.locationLabel||'school'}${tutorName?` by ${tutorName}`:''} on ${when}. ${schoolAppointmentReminderText}`:(emailMessage || `${confirmed?'A friendly reminder: your':'Your'} ${context.learning?'tutoring session':'appointment'} with ${name} is scheduled for ${when}.${confirmed?' We look forward to seeing you.':''}`)+(tutorName?` Your tutor: ${tutorName}.`:'');
  const actions=appointmentEmailActions(setting.isSchool).filter(action=>action!=='confirm'||ask);
  const links=actionUrl?actions.map(action=>({label:setting.isSchool?'Cancel school session':actionLabels[action],action,url:`${actionUrl}?action=${action}`})):setting.isSchool?[]:[{label:ask?'Review and respond in your portal':'Review this appointment in your portal',url:context.url(`guardian?panel=appointments&clientId=${clientId}&appointmentId=${appointment.id}`)}];
  const join=includeJoinLink ? await appointmentJoinEmail({appointment,clientId,to,context,recipientUserId:guardianUserId}) : null;
  const portalLink = context.clinical && context.client
    ? await import('./clinicalPortalSetupEmail.service.js').then(({clinicalEmailPortalLink})=>clinicalEmailPortalLink({context,to})).catch(()=>null)
    : null;
  const accessLink=portalLink || (setting.isSchool?{label:'Sign in to AuricWell',url:context.url('login')}:null);
  const displayedLinks=appointmentEmailLinks(appointment,accessLink ? [...links, accessLink] : links,join);
  const footer=setting.isSchool?`${actionUrl?'If your dependent cannot attend, use the cancel button.':'This is an informational notice. Contact the guardian or care team about a cancellation.'} Please report school absences directly to the school as usual.`:actionUrl?context.learning?'Use the buttons to respond. No sign-in is needed to respond. Any cancellation policy still applies. For help, reply to this email to contact Support.':`${ask?'Confirm directly from this email. ':''}Cancellation and new-time requests open a review page. No sign-in is needed. Any cancellation policy will still apply.`:'Open the appointment in your portal to confirm, cancel, or request a new time. You can also reply to this email to reach Support.';
  return {context,subject,...(setting.isSchool?{templateType:SCHOOL_EMAIL_TEMPLATE,schoolSessionScopeKey:schoolOptOut?.scopeKey}:{}),text:`${intro}\n\n${displayedLinks.map(l=>`${l.label}:\n${l.url}`).join('\n\n')}${join?.detailsText?`\n\n${join.detailsText}`:''}\n\n${footer}${optOut.text}`,
    html:`<h2 style="font-size:22px">${setting.isSchool?'School session notice':'Your upcoming appointment'}</h2><p>${e(intro)}</p>${appointmentActionsHtml(displayedLinks,{tutoring:context.learning&&!setting.isSchool})}${join?.detailsHtml||''}<p>${e(footer)}</p>${optOut.html}`};
}

export async function sendAppointmentEmail(input) {
  if (sessionRsvpState(input.appointment) === 'declined') return {skipped:true,reason:'appointment_declined'};
  if(await serviceNotificationBlocked({appointment:input.appointment,clientId:input.clientId}))return {skipped:true,reason:'service_ended_notifications_disabled'};
  const setting=await resolveAppointmentServiceSetting(input.appointment);
  if(setting.isSchool && await isSchoolSessionEmailOptedOut({agencyId:input.appointment.agencyId,clientId:input.clientId,to:input.to})) return {skipped:true,reason:'school_session_email_opted_out'};
  const {context,...content}=await buildAppointmentEmail(input);
  const result = await sendClientPortalEmail({agencyId:input.appointment.agencyId,clientId:input.clientId,context,to:input.to,
    familyNotificationContext:{clientId:input.clientId,appointmentId:input.appointment.id},
    appointments:true,
    userId:input.userId || null,templateType:input.kind?.startsWith('confirmation')?'session_confirmation':'session_reminder',source:'auto',...content});
  if(setting.isSchool && result?.id && !result.redirected && !result.skipped && input.reminderId) {
    const {schoolSessionProviderNotices}=await import('./schoolSessionProviderNotice.service.js');
    await schoolSessionProviderNotices.queue({appointment:input.appointment,clientId:input.clientId,eventKey:`reminder:${input.reminderId}`});
  }
  return result;
}
