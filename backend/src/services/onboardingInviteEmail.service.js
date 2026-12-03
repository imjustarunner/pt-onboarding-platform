import Agency from '../models/Agency.model.js';
import { sendHiringPortalInvitation } from './hiringInviteDelivery.service.js';
import { ONBOARDING_INVITE_TEMPLATE } from './hiringInviteMailPolicy.js';
import { referenceEmailFrame } from './hiringReferenceEmail.service.js';

const escape = value => String(value).replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

export async function sendOnboardingPortalInviteEmail({
  agencyId, user, portalLink, generatedByUserId, promoted = false
}) {
  if (!Number(agencyId) || !Number(user?.id)) {
    throw new Error('An organization and candidate are required for an onboarding invitation.');
  }
  const to = String(user.personal_email || user.email || '').trim();
  if (!to) return { status: 'failed', skipped: true, reason: 'no_recipient_email' };

  const agency = await Agency.findById(agencyId);
  const firstName = user.first_name || 'there';
  const introduction = promoted
    ? 'Your pre-hire package is complete. You can now continue with employee onboarding.'
    : 'Continue completing your employee onboarding in Plotline.';
  const nextStep = 'Sign in with your private link, complete the required forms and training, and submit your onboarding for People Operations to review.';
  const submissions = 'You can find your completed pre-hire package in My Submissions.';
  const expiration = 'This link is valid for 14 days. Contact People Operations if you need a new one.';
  const subject = promoted ? 'Your onboarding portal is ready' : 'Continue your onboarding';
  const html = referenceEmailFrame({
    agency,
    heading: subject,
    marketing: false,
    portal: true,
    body: `<!-- hire-invitation-body --><p>Hi ${escape(firstName)},</p><p>${introduction}</p><p>${nextStep}</p>
      <p style="margin:28px 0"><a href="${escape(portalLink)}" style="display:block;text-align:center;background:#143e33;color:#fff;padding:14px 24px;border-radius:8px;text-decoration:none;font-weight:bold">Open your onboarding portal →</a></p>
      <p style="font-size:13px;overflow-wrap:anywhere;word-break:break-all">Or copy this private link. <a style="color:#176b53" href="${escape(portalLink)}">${escape(portalLink)}</a></p>
      <p>${submissions}</p><p style="font-size:13px;color:#546c62">${expiration}</p>`
  });
  return sendHiringPortalInvitation({
    agencyId: Number(agencyId),
    templateType: ONBOARDING_INVITE_TEMPLATE,
    to,
    subject,
    useProvidedSubject: true,
    html,
    text: `Hi ${firstName},\n\n${introduction}\n\n${nextStep}\n\n${portalLink}\n\n${submissions}\n\n${expiration}`,
    userId: Number(user.id),
    generatedByUserId,
    source: 'manual'
  }, { user });
}
