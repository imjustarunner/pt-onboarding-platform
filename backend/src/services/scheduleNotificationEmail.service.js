import {clinicalFamilyPortalContent} from '../utils/familyPortalLinks.js';
import pool from '../config/database.js';
import { nluTutoringQaMailDomain } from '../utils/nluTutoringQaPolicy.js';
import { renderPortalEmail } from './portalEmailBranding.service.js';
import { resolveWaitlistMailboxes } from './providerWaitlistEmail.service.js';
import { sendNotificationEmail, sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { clientEmailContext, sendClientPortalEmail } from './clientPortalEmail.service.js';
import { resolveDayCancellationEmail, reviewedDayCancellationContext } from './dayCancellationEmail.service.js';
import { individualCancellationEmailContext } from './appointmentCancellationEmail.service.js';
import { serviceNotificationBlocked } from './clientServiceNotificationPolicy.service.js';
import { familyNotificationReplyTo } from './familyNotificationReplyPolicy.js';
import {resolveAppointmentServiceSetting,formatAppointmentTime} from './appointmentServiceSetting.service.js';
import {appointmentEmailTutorName} from './appointmentEmailDetails.service.js';
import {escapePortalHtml as e} from './portalEmailBranding.service.js';

async function scheduleMailboxes(agencyId) {
  try { return await resolveWaitlistMailboxes(pool, agencyId); }
  catch (error) {
    if (error?.code !== 'WAITLIST_MAILBOX_NOT_CONFIGURED') throw error;
    throw Object.assign(new Error('Configure this agency’s notifications sender and support Reply-To before sending appointment updates.'), { code: 'SCHEDULE_MAILBOX_NOT_CONFIGURED' });
  }
}

/** Require the tenant's configured notifications sender and staffed support reply mailbox. */
export async function sendScheduleNotificationEmail({ agencyId, appointment = null, entries = null, ...message }) {
  if(message.clientId) {
    const items=entries || (appointment ? [{appointment}] : []);
    if((await Promise.all(items.map(item=>serviceNotificationBlocked({appointment:item.appointment,clientId:message.clientId,facts:item.payload?.facts})))).some(Boolean))return {skipped:true,reason:'service_ended_notifications_disabled'};
    const learning=items.length>0 && items.every(item=>['learning','tutoring'].includes(String(item.appointment?.businessType||item.appointment?.business_type||'').toLowerCase()));
    const context=await clientEmailContext({agencyId,clientId:message.clientId,...(learning?{learning:true}: {})});
    const schoolEntries=await Promise.all(items.map(async item=>({item,setting:await resolveAppointmentServiceSetting(item.appointment)})));
    if(schoolEntries.length && schoolEntries.every(entry=>entry.setting.isSchool)) {
      context.brand={...context.brand,products:[...new Set([...(context.brand?.products||[]),'SchoolCareBridge · school coordination'])]};
      const lines=await Promise.all(schoolEntries.map(async({item,setting})=>`${context.client?.full_name||context.client?.initials||'Your dependent'} · ${setting.locationLabel} · ${await appointmentEmailTutorName(item.appointment)||'Your provider'} · ${formatAppointmentTime(item.appointment)}`));
      message={...message,text:`${lines.join('\n')}\n\n${message.text||''}`,html:`${lines.map(line=>`<p><strong>${e(line)}</strong></p>`).join('')}${message.html||''}`};
      if(!/Sign in to AuricWell|Create your AuricWell account/i.test(`${message.text} ${message.html}`)) {
        const login=context.url('login');message={...message,text:`${message.text}\n\nSign in to AuricWell: ${login}`,html:`${message.html}<p><a href="${e(login)}">Sign in to AuricWell</a></p>`};
      }
    }
    message.familyNotificationContext={clientId:message.clientId,...(items.length===1?{appointmentId:items[0].appointment.id}:{})};
    message=clinicalFamilyPortalContent(message,context);
    const reviewed=items.filter(item=>item.payload?.facts?.reviewedCancellationToken);
    if(reviewed.length) {
      if(reviewed.length!==items.length) throw new Error('Review the mixed schedule notices separately before sending this cancellation.');
      const facts=reviewed[0].payload.facts;
      const input={...message,agencyId,templateType:'day_cancellation',
        reviewedCancellationToken:facts.reviewedCancellationToken,reviewedCancellationItemKey:facts.reviewedCancellationItemKey};
      const proof=await reviewedDayCancellationContext(input);
      const envelope=await resolveDayCancellationEmail({agencyId,providerId:proof.providerId,
        providerAuthored:proof.plan.facts.providerAuthored,actorUserId:proof.actorUserId,
        reviewedCancellationToken:proof.reviewedCancellationToken,reviewedCancellationItemKey:proof.reviewedCancellationItemKey});
      const brand={...envelope.portalEmailBrand,...context.brand,replyTo:envelope.replyToOverride,displayName:envelope.fromDisplayNameOverride};
      return sendEmailFromIdentity({...input,...envelope,portalEmailBrand:brand,html:renderPortalEmail({brand,...message})});
    }
    if(items.length && items.every(item=>item.payload?.individualCancellationReview)) {
      const input={...message,agencyId,templateType:'session_cancellation'};
      const proof=await individualCancellationEmailContext(input);
      if(!proof)throw new Error('The signed cancellation email is missing its persisted recipient review.');
      const envelope=await resolveDayCancellationEmail({agencyId,providerId:proof.providerId,
        providerAuthored:proof.plan.facts.providerAuthored,actorUserId:proof.actorUserId});
      const brand={...envelope.portalEmailBrand,...context.brand,replyTo:envelope.replyToOverride,displayName:envelope.fromDisplayNameOverride};
      return sendEmailFromIdentity({...input,...envelope,portalEmailBrand:brand,html:renderPortalEmail({brand,...message})});
    }
    // These are booking/cancellation updates. The morning reminder preference is
    // checked by the reminder senders, while these retain schedule_changes and
    // global/confidential contact choices in the shared delivery gates.
    message.templateType ||= 'session_change';
    if (items.some(item => item.payload?.facts?.reasonCategory)) {
      let mailboxes;
      try {
        mailboxes = await scheduleMailboxes(agencyId);
      } catch (error) {
        // The synthetic NLU tenant can use the same verified, QA-redirected
        // notifications identity as its booking confirmation.
        const tutoringNoShow = learning && items.every(item =>
          item.payload?.eventType === 'no_show' && item.payload?.facts?.noShowReviewFinalized === true);
        if (error.code !== 'SCHEDULE_MAILBOX_NOT_CONFIGURED' || !tutoringNoShow || !nluTutoringQaMailDomain(context.tenant)) throw error;
        return sendClientPortalEmail({ ...message, agencyId, context });
      }
      const replyTo=familyNotificationReplyTo(context);
      const brand = { ...context.brand, replyTo, displayName: `${context.tenant.name} Notifications` };
      return sendEmailFromIdentity({ ...message, agencyId, senderIdentityId: mailboxes.senderIdentityId,
        replyToOverride: replyTo, fromDisplayNameOverride: brand.displayName, portalEmailBrand: brand,
        html: renderPortalEmail({ brand, ...message }) });
    }
    return sendClientPortalEmail({...message,agencyId,context});
  }
  const mailboxes = await scheduleMailboxes(agencyId);
  const send = message.existingCommunicationId ? sendEmailFromIdentity : sendNotificationEmail;
  return send({ ...message, agencyId, senderIdentityId: mailboxes.senderIdentityId,
    replyToOverride: mailboxes.support });
}
