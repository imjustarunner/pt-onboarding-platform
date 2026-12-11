import { staffReminderConsentContext } from './staffVerbalReminderConsent.service.js';
import { guardianNotificationSetup } from './guardianNotificationSetup.service.js';
import { clientFamilyPortalUrl } from './clientPortalContext.service.js';
import { clientEmailContext, sendClientPortalEmail } from './clientPortalEmail.service.js';
import { escapePortalHtml } from './portalEmailBranding.service.js';

const conflict = message => Object.assign(new Error(message), {status:409});
const normalizeEmail = value => String(value || '').trim().toLowerCase();

export function createProviderTextConsentRequest({
  staffConsent = staffReminderConsentContext,
  portalSetup = guardianNotificationSetup,
  portalUrl = clientFamilyPortalUrl,
  emailContext = clientEmailContext,
  sendEmail = sendClientPortalEmail
} = {}) {
  return async function requestProviderTextConsent({actor, clientId, agencyId, recipientId, expectedEmail}) {
    if (!Number.isSafeInteger(recipientId) || recipientId <= 0) throw conflict('Choose the client’s linked personal account.');
    const context = await staffConsent(actor,clientId,{agencyId,guardianId:recipientId});
    const recipient = context.recipients.find(person => person.id === recipientId && person.relationship === 'self');
    if (!recipient?.email || normalizeEmail(recipient.email) !== normalizeEmail(expectedEmail)) {
      throw conflict('The client’s portal email could not be verified. Refresh their account and try again.');
    }
    if (!recipient.textChoices?.care?.canEnroll || recipient.stopped) {
      throw conflict('Provider texting is unavailable for this recipient. Review the phone, texting permission and opt-out status.');
    }
    const scope = {agencyId:context.agencyId,clientId};
    const setup = await portalSetup({...scope,userId:recipientId});
    if (!setup.categoryConsents?.care || !['off','needs_consent','awaiting_review'].includes(setup.programStatuses?.care)) {
      throw conflict('The client has no provider-texting agreement available to send. Refresh their texting status.');
    }
    const url = new URL(await portalUrl({...scope,path:'guardian'}));
    url.searchParams.set('panel','notifications');
    url.searchParams.set('clientId',String(clientId));
    url.hash = `provider-texting-${context.agencyId}`;
    const mail = await emailContext({agencyId:context.agencyId,clinical:url.hostname === 'auricwell.com'});
    const text = 'Your care team invited you to review the optional provider-texting agreement in your secure portal. Sign in to review the agreement and make your own choice.';
    const result = await sendEmail({...scope,context:mail,to:recipient.email,userId:recipient.id,generatedByUserId:actor.id,
      source:'manual',templateType:'family_notification_invitation',subject:'Review your texting choice',
      text:`${text}\n\n${url}`,html:`<p>${text}</p><p><a href="${escapePortalHtml(url.href)}">Review my provider-texting agreement</a></p>`});
    const status = result?.redirected ? 'redirected' : result?.queued || result?.pendingApproval ? 'queued'
      : result?.skipped || result?.blocked ? 'skipped' : result?.id ? 'submitted' : 'unconfirmed';
    return {status,communicationId:result?.id || null,agencyId:context.agencyId};
  };
}
export const requestProviderTextConsent = createProviderTextConsentRequest();
