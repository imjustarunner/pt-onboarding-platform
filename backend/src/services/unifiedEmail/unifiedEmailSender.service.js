import {privateReferralFailureLog,PRIVATE_REFERRAL_EMAIL_BODY} from '../secureReferralEmailPrivacy.js';
import {referralUuid} from '../secureReferralPolicy.js';
import { QA_EMAIL_INBOX } from '../../utils/qaEmailPolicy.js';
import { maybeEncryptNotePayload as encryptPrivateRequest } from '../clinicalNoteCrypto.service.js';
import { blockDemoExchangeEmail } from '../clientExchangeDemo.service.js';
import { assertInternalEmailRecipients } from '../internalEmailRecipients.service.js';
import { resolveRecipientUserIdByEmail } from '../emailRecipientLookup.service.js';
import { isRequestedAccountEmail } from '../../utils/accountAccessEmail.js';
import { isRequiredProviderWorkEmail } from '../requiredProviderWorkEmail.service.js';
import { withSsoSenderCopy } from '../ssoEmailCopy.service.js';
import { assertFreshCardEmail } from '../insuranceCards/scope.js';
import { schoolSessionEmailDeliveryGate } from '../schoolSessionEmailPreferences.service.js';
import { routineParentEmailGate } from '../routineParentEmailPause.service.js';
import { reviewedDayCancellationContext } from '../dayCancellationEmail.service.js';
import { individualCancellationEmailContext } from '../appointmentCancellationEmail.service.js';
import { assertHireMonitorDelivery, HIRE_MONITOR_TEMPLATE } from '../hireMonitor.service.js';
import {assertApplicantAdminNotice} from '../applicantAdminNotices.service.js';
import {assertHiringMilestoneNotice} from '../hiringMilestoneNotices.service.js';
import {assertPeopleOperationsSubmissionRecipient} from '../peopleOperationsSubmissionNotifications.service.js';
import { assertReferenceReceiptRecipient } from '../hiringReferenceReceipt.service.js';
import {assertSchoolStatusEmailAudience} from '../../utils/schoolStatusEmailAudience.js';
import { isClinicalPortalIdentity, isPortalIdentity, portalSenderName, enrollmentMailBrand, renderPortalEmail } from '../portalEmailBranding.service.js';
import { messageLinkParts } from '../../../../frontend/src/navigation/messageLinks.js';
import { plainEmailHtml, splitEmailHistory } from '../../utils/emailReplyContent.js';
import { isSchoolCommunication } from '../schoolCommunicationContext.service.js';
import { compactSchoolCareBridgeEmail } from '../schoolCareBridgeEmail.service.js';
import { managedGroupEnvelope } from '../managedWorkspaceGroupAccess.service.js';
import { assertVerifiedGmailSender } from './verifiedSender.js';
import { deliverWorkspaceMime } from '../workspaceMimeDelivery.js';
import { eligibleClientAfterHoursReply, eligibleVacationReply } from '../afterHoursEmailPolicy.service.js';
import { priorityEventEmailRecipient, savePriorityEventInboxCopy, PRIORITY_EVENT_EMAILS } from '../priorityEventEmail.service.js';
import { protectOutboundEmail } from '../activityProtection.service.js';
import { assertMessageReminderRecipient } from '../messageReminderRecipient.service.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../../utils/perfIsolation.js';
async function guardSessionCommentNotice(input) {
  if (!String(input.templateType || '').startsWith('secure_session_comment_notice:')) return;
  const { assertSessionCommentEmailRecipient } = await import('../secureSessionCommentNotifications.service.js');
  await assertSessionCommentEmailRecipient(input);
}
async function finishSessionCommentNotice(input) {
  if (!String(input.templateType || '').startsWith('secure_session_comment_notice:')) return;
  const { recordSessionCommentEmailTransport } = await import('../secureSessionCommentNotifications.service.js');
  await recordSessionCommentEmailTransport(input);
}
import { randomUUID } from 'node:crypto';
import { getGmailClient, getImpersonatedUser } from './gmailClient.js';
import { base64UrlEncode, blindClientEmailEnvelope, buildMimeMessage } from './mime.js';
import pool from '../../config/database.js';
import EmailSenderIdentity from '../../models/EmailSenderIdentity.model.js';
import NotificationTrigger from '../../models/NotificationTrigger.model.js';
import AgencyNotificationTriggerSetting from '../../models/AgencyNotificationTriggerSetting.model.js';
import UserCommunication from '../../models/UserCommunication.model.js';
import CommunicationLoggingService from '../communicationLogging.service.js';
import { logContactCommunicationIfApplicable } from '../contactCommsLogging.service.js';
import { isAgencyTriggerChannelEnabled } from '../notificationTriggerSettings.service.js';
import {assertProviderUpdateReminderDelivery} from '../providerUpdateReminderGuard.service.js';
import { emailRequiresAdminApproval, getEmailSendingMode, isEmailNotificationsEnabled } from '../emailSettings.service.js';
import { isCredentialSecurityNotice } from '../../utils/securityNotification.js';
import {
  validateOutboundEmailQuality,
  formatQualityFlags,
  scanStoredCommunicationQuality
} from '../outboundEmailQuality.service.js';
import { buildFallbackSenderMetadata } from '../../constants/automatedEmailCatalog.js';
import { resolveSenderIdentityForSend } from '../emailSenderIdentityResolver.service.js';
import { rewriteHogwartsOutboundRecipient, buildTestInboxRedirectMetadata, extractEmailAddresses } from '../../utils/hogwartsTestEmail.js';
import { notifyTestingInboxOfHeldEmail } from '../automationEmailOpsNotify.service.js';
import {
  appendComplianceFooter,
  assertRecipientAllowsEmail
} from '../emailComplianceFooter.service.js';
import {
  createMissingAliasTaskAndBlock,
  isForbiddenFallbackFrom
} from '../emailAliasFallbackTask.service.js';

async function canSendEmail({ source, agencyId } = {}) {
  const mode = await getEmailSendingMode();
  if (mode === 'manual_only' && String(source || '').trim().toLowerCase() !== 'manual') {
    return { allowed: false, reason: 'manual_only' };
  }
  const notificationsAllowed = await isEmailNotificationsEnabled({ agencyId, source });
  if (!notificationsAllowed) {
    return { allowed: false, reason: 'notifications_disabled' };
  }
  return { allowed: true };
}

function pickFromHeader({ displayName, fromEmail }) {
  const email = String(fromEmail || '').trim();
  if (!email) throw new Error('Missing fromEmail');
  const name = String(displayName || '').trim();
  return name ? `${name} <${email}>` : email;
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveAbsoluteSignatureImageUrl(identity) {
  const rawUrl = String(identity?.signature_image_url || '').trim();
  const rawPath = String(identity?.signature_image_path || '').trim();
  const backendBase = String(
    process.env.BACKEND_PUBLIC_URL ||
    process.env.FRONTEND_URL ||
    process.env.CORS_ORIGIN ||
    ''
  ).replace(/\/$/, '');

  if (rawUrl && /^https?:\/\//i.test(rawUrl)) return rawUrl;
  if (rawUrl && rawUrl.startsWith('/') && backendBase) return `${backendBase}${rawUrl}`;
  if (rawUrl && rawUrl.startsWith('uploads/') && backendBase) return `${backendBase}/${rawUrl}`;

  if (rawPath && /^https?:\/\//i.test(rawPath)) return rawPath;
  if (rawPath && rawPath.startsWith('/') && backendBase) return `${backendBase}${rawPath}`;
  if (rawPath && rawPath.startsWith('uploads/') && backendBase) return `${backendBase}/${rawPath}`;

  return '';
}

function applySenderSignatureBlock({ identity, text = null, html = null }) {
  const imageUrl = resolveAbsoluteSignatureImageUrl(identity);
  if (!imageUrl) { const label=[identity?.display_name,identity?.from_email].filter(Boolean).join(' · '); return {text:`${text||''}\n\n${label}`,html:html?`${html}<p style="font-family:Arial;color:#334155">${escapeHtml(label)}</p>`:html}; }

  const alt = String(identity?.signature_alt_text || identity?.display_name || 'Signature').trim() || 'Signature';
  const label = String(identity?.display_name || '').trim();
  const textOut = `${String(text || '').trim()}\n\n${label ? `${label}\n` : ''}[Signature image: ${imageUrl}]`.trim();

  const imageBlock = `
    <div style="margin-top: 14px;">
      <img
        src="${escapeHtml(imageUrl)}"
        alt="${escapeHtml(alt)}"
        style="max-width: 360px; width: auto; height: auto; display: block; border: 0;"
      />
    </div>
  `.trim();

  const htmlOut = html
    ? `${String(html)}\n${imageBlock}`
    : `<div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111;">${
      String(text || '')
        .split('\n')
        .map((line) => `<p>${escapeHtml(line || '').trim() || '&nbsp;'}</p>`)
        .join('')
    }${imageBlock}</div>`;

  return { text: textOut, html: htmlOut };
}

async function applyUserEmailSignatureBlock({
  userId,
  agencyId = null,
  text = null,
  html = null,
  misdirectedReportUrl = null,
  force = false
}) {
  const uid = Number(userId || 0);
  if (!Number.isFinite(uid) || uid <= 0) return { text, html };

  // Preferred path: tenant HTML staff signature (providers).
  try {
    const { appendStaffHtmlSignature } = await import('../staffHtmlEmailSignature.service.js');
    const out = await appendStaffHtmlSignature({
      userId: uid,
      agencyId,
      text,
      html,
      force,
      misdirectedReportUrl
    });
    if (out.appended) return { text: out.text, html: out.html };
    // Eligible but disabled — do not fall back to legacy image upload.
    if (out.ctx?.eligible) return { text, html };
  } catch (e) {
    console.warn('[unifiedEmail] staff HTML signature:', e?.message || e);
  }

  // Legacy image signature (non-providers / older rows) — keep until fully retired.
  let path = '';
  let displayName = '';
  try {
    const [rows] = await pool.execute(
      `SELECT email_signature_path, first_name, last_name FROM users WHERE id = ? LIMIT 1`,
      [uid]
    );
    path = String(rows?.[0]?.email_signature_path || '').trim();
    displayName = [rows?.[0]?.first_name, rows?.[0]?.last_name].filter(Boolean).join(' ').trim();
  } catch {
    return { text, html };
  }
  if (!path) return { text, html };

  const imageUrl = resolveAbsoluteSignatureImageUrl({
    signature_image_path: path,
    signature_image_url: path.startsWith('http') || path.startsWith('/') ? path : null
  });
  if (!imageUrl) return { text, html };
  if (html && String(html).includes(imageUrl)) return { text, html };

  return applySenderSignatureBlock({
    identity: {
      signature_image_url: imageUrl,
      signature_alt_text: displayName ? `${displayName} signature` : 'Email signature',
      display_name: displayName || ''
    },
    text,
    html
  });
}

import { standardizeEmailButtons } from '../../utils/emailActionButton.js';
import { agencyActionColor } from '../../utils/agencyBrandColor.js';
import { renderProviderUpdateReceipt } from '../../utils/providerUpdateReceiptEmail.js';
import { refreshEmailBrandImageUrls } from '../../utils/emailBrandImageCache.js';
import { constrainPortalEmailLayout } from '../../utils/portalEmailLayout.js';
import { publicAppBaseUrl } from '../contactReminderToken.service.js';

export async function finalizeOutboundContent({
  identity,
  text = null,
  html = null,
  to = null,
  agencyId = null,
  userId = null,
  generatedByUserId = null,
  source = null,
  templateType = null,
  clientId = null,
  schoolOrganizationId = null,
  portalEmailBrand = null,
  previewOnly = false
}) {
  const schoolCommunication = await isSchoolCommunication({ templateType, clientId, userId, agencyId: agencyId || identity?.agency_id, schoolOrganizationId });
  ({ text, html } = compactSchoolCareBridgeEmail({ text, html, templateType, schoolCommunication }));
  const aid = Number(agencyId || identity?.agency_id || 0) || null;
  let misdirectedReportUrl = null;
  try {
    const { createMisdirectedEmailReportLink } = await import('../misdirectedEmailReport.service.js');
    if(!previewOnly)misdirectedReportUrl = await createMisdirectedEmailReportLink({
      agencyId: aid,
      // The recipient userId is not the author of an automated notice.
      senderUserId: generatedByUserId || (String(source || '').toLowerCase()==='auto' ? null : userId) || null,
      toEmail: to
    });
  } catch (e) {
    console.warn('[unifiedEmail] misdirected report link:', e?.message || e);
  }

  const src = String(source || '').trim().toLowerCase();
  const tt = String(templateType || '').trim().toLowerCase();
  if (!html && src === 'manual' && /https?:\/\//i.test(text || '') && messageLinkParts(text).some(part => part.url)) {
    html = plainEmailHtml(text);
  }
  const bonusEmail = ((tt === 'payroll_bonus_applied' && String(html || '').includes('data-payroll-bonus-email="1"')) || (tt === 'payroll_time_claim_added' && String(html || '').includes('data-payroll-time-claim-email="1"')));
  const providerUpdateReceipt = tt === 'provider_update_completion_receipt';
  // A mailbox is the transport, not the author. Human-authored Hub email gets
  // exactly the staff signature; department automations keep their own branding.
  const framedPortal = /data-portal-email="v[12]"/.test(String(html || ''));
  const portal = !!portalEmailBrand || isPortalIdentity(identity) || framedPortal;
  if (providerUpdateReceipt && !portal && !String(html || '').includes('data-pt-provider-update-receipt="1"')) {
    html = renderProviderUpdateReceipt({ text });
  }
  // A manual retry still belongs to Schools; its initiating user is audit data.
  const schoolPacketNotice = tt === 'school_enrollment_packet_status';
  const useStaffSignature = !schoolPacketNotice && !portal && generatedByUserId && (
    tt === 'hub_email' || (
      src === 'manual' &&
      tt !== 'support_ticket_reply_team' &&
      !tt.startsWith('provider_update_') &&
      !['compliance_digest', 'pre_hire_admin_review_access', 'prehire_portal_access'].includes(tt) &&
      !['billing', 'collections'].includes(identity?.identity_key)
    )
  );
  if (!['hub_email','plotline_email_verification','payroll_bonus_applied','payroll_time_claim_added'].includes(tt) && (src === 'auto' || tt) && typeof html==='string' && /<a\b[^>]+style\s*=/i.test(html)) {
    const {default:Agency}=await import('../../models/Agency.model.js');
    const agency=aid ? await Agency.findById(aid) : null;
    html=standardizeEmailButtons(html,agencyActionColor(agency));
  }
  const history = useStaffSignature && tt === 'hub_email' ? splitEmailHistory({html, text}) : {html, text, historyHtml:'', historyText:''};
  ({html, text} = history);
  let signed;
  const { usesDepartmentHtmlSignature, appendDepartmentHtmlSignature } = await import('../staffHtmlEmailSignature.service.js');
  const preferDepartmentHtml = usesDepartmentHtmlSignature(identity);

  if (bonusEmail) {
    signed = { text, html };
  } else if (portalEmailBrand) {
    signed = { text, html: renderPortalEmail({brand:portalEmailBrand,text,html}) };
  } else if (framedPortal) {
    // Approval-held messages already contain the reviewed portal frame.
    signed = { text, html };
  } else if (portal) {
    const { default: Agency } = await import('../../models/Agency.model.js');
    const agency = await Agency.findById(aid);
    if (!agency) throw new Error('A portal message requires its agency branding.');
    const domain = String(identity.reply_to || identity.from_email).split('@')[1];
    const brand = enrollmentMailBrand({ agency, domain, school: schoolCommunication,
      clinicalOverride: isClinicalPortalIdentity(identity) });
    brand.displayName = portalSenderName(identity);
    signed = { text, html: renderPortalEmail({ brand, text, html }) };
  } else if (useStaffSignature) {
    signed = await applyUserEmailSignatureBlock({
      userId: generatedByUserId,
      agencyId: aid,
      text,
      html,
      force: tt === 'support_ticket_reply',
      misdirectedReportUrl
    });
  } else if (preferDepartmentHtml) {
    try {
      const out = await appendDepartmentHtmlSignature({
        identity,
        agencyId: aid,
        text,
        html,
        misdirectedReportUrl
      });
      if (out.appended) {
        signed = { text: out.text, html: out.html };
      } else {
        // No HTML generated — fall back to plain label, never the old PNG photo signature.
        const label = [identity?.display_name, identity?.from_email].filter(Boolean).join(' · ');
        signed = {
          text: `${String(text || '').trim()}\n\n${label}`.trim(),
          html: html
            ? `${html}<p style="font-family:Arial;color:#334155">${escapeHtml(label)}</p>`
            : html
        };
      }
    } catch (e) {
      console.warn('[unifiedEmail] department HTML signature:', e?.message || e);
      signed = applySenderSignatureBlock({
        identity: { ...identity, signature_image_url: null, signature_image_path: null },
        text,
        html
      });
    }
  } else {
    if (!identity?.signature_image_url && !identity?.signature_image_path && identity?.agency_id) {
      const { ensureDepartmentSignature } = await import('../departmentSignature.service.js');
      try {
        identity = await ensureDepartmentSignature(identity);
      } catch {
        console.warn('[unifiedEmail] Department signature PNG unavailable; using a text signature.');
      }
    }
    signed = applySenderSignatureBlock({ identity, text, html });
  }
  if (history.historyHtml) signed = { ...signed,
    html: `${signed.html || ''}${history.historyHtml}`,
    text: `${signed.text || ''}${history.historyText}`
  };
  // Tenant HTML header/footer chrome (Email Settings assets; ITSCO seeded)
  try {
    if (!portal && aid && signed.html) {
      const { wrapOutboundHtmlWithTenantChrome } = await import('../tenantEmailChrome.service.js');
      const replyMailto = String(identity?.reply_to || identity?.from_email || '').trim();
      signed = {
        ...signed,
        html: await wrapOutboundHtmlWithTenantChrome({
          html: signed.html,
          agencyId: aid,
          opts: { replyMailto }
        })
      };
    }
  } catch (e) {
    console.warn('[unifiedEmail] tenant chrome wrap failed:', e?.message || e);
  }

  if (signed.html) signed.html = refreshEmailBrandImageUrls(signed.html, [
    publicAppBaseUrl(), process.env.BACKEND_PUBLIC_URL, process.env.BACKEND_URL
  ]);
  const finalized = await appendComplianceFooter({
    text: signed.text,
    html: signed.html,
    to,
    agencyId: aid,
    userId,
    misdirectedReportUrl,
    skipConfidentialityNotice: src==='auto' && portalEmailBrand?.learning===true && portalEmailBrand?.clinical===false && !schoolCommunication,
    skipOptOutLink: isCredentialSecurityNotice(identity, templateType) || isRequestedAccountEmail(templateType) || templateType==='school_session_notice'
      || await isRequiredProviderWorkEmail({templateType,to,userId,agencyId:aid})
  });
  return { ...finalized, html:constrainPortalEmailLayout(finalized.html) };
}

/**
 * Write a `user_communications` row for an email that was NOT sent because the
 * send gate blocked it (manual_only / notifications_disabled) or because
 * identity resolution failed. Without this row, admins looking at a client's
 * or guardian's Communications tab see "nothing happened" and have no way to
 * diagnose why a completion/confirmation email never arrived.
 *
 * Status values used:
 *   - 'skipped'  → send gate returned allowed=false (platform or agency disabled auto mail)
 *   - 'failed'   → we tried to send but the call threw before a provider ID was issued
 */
export async function logSkippedOrFailedEmail({
  to,
  subject,
  text,
  html,
  agencyId = null,
  userId = null,
  clientId = null,
  templateType = null,
  templateId = null,
  generatedByUserId = null,
  deliveryStatus = 'skipped',
  errorMessage = null,
  metadata = null
}) {
  try {
    let resolvedUserId = userId || null;
    if (!resolvedUserId && to) {
      resolvedUserId = await resolveRecipientUserIdByEmail(to);
    }
    const row = await UserCommunication.create({
      userId: resolvedUserId || null,
      clientId: clientId || null,
      agencyId: agencyId || null,
      templateType: templateType || 'auto_email',
      templateId: templateId || null,
      channel: 'email',
      subject: subject || null,
      body: html || text || '',
      recipientAddress: to || null,
      deliveryStatus,
      errorMessage: errorMessage ? String(errorMessage).slice(0, 500) : null,
      generatedByUserId: generatedByUserId || null,
      metadata: metadata || null
    });
    if(metadata?.reason!=='routine_parent_emails_paused') notifyTestingInboxOfHeldEmail({
      communicationId: row?.id || null,
      to,
      subject,
      deliveryStatus,
      errorMessage,
      reason: metadata?.reason || null,
      templateType: templateType || 'auto_email',
      agencyId,
      qualityFlags: metadata?.qualityFlags || null,
      metadata,
      bodyPreview: html || text || null
    }).catch(() => {});
    return row;
  } catch (e) {
    console.warn('[unifiedEmail] failed to log skipped/failed email attempt', e?.message || e);
    return null;
  }
}

async function blockSendForQualityIssues({
  flags,
  to,
  subject,
  text,
  html,
  agencyId,
  userId,
  clientId,
  templateType,
  templateId,
  generatedByUserId,
  existingCommunicationId = null,
  extraMetadata = null
}) {
  const errMsg = `Blocked — ${formatQualityFlags(flags)}`.slice(0, 500);
  const qualityMeta = {
    ...(extraMetadata || {}),
    qualityFlags: flags,
    qualityBlockedAt: new Date().toISOString()
  };
  if (existingCommunicationId) {
    try {
      const [existingRows] = await pool.execute(
        'SELECT metadata FROM user_communications WHERE id = ? LIMIT 1',
        [Number(existingCommunicationId)]
      );
      let mergedMeta = { ...(extraMetadata || {}) };
      const rawMeta = existingRows?.[0]?.metadata;
      if (rawMeta) {
        try {
          mergedMeta = { ...JSON.parse(rawMeta), ...mergedMeta };
        } catch {
          /* keep mergedMeta */
        }
      }
      mergedMeta.qualityFlags = flags;
      mergedMeta.qualityBlockedAt = new Date().toISOString();
      await pool.execute(
        `UPDATE user_communications
            SET delivery_status = 'failed', error_message = ?, metadata = ?
          WHERE id = ?`,
        [errMsg, JSON.stringify(mergedMeta), Number(existingCommunicationId)]
      );
    } catch {
      /* best effort */
    }
    notifyTestingInboxOfHeldEmail({
      communicationId: Number(existingCommunicationId),
      to,
      subject,
      deliveryStatus: 'flagged',
      errorMessage: errMsg,
      reason: 'quality_check_failed',
      templateType,
      agencyId,
      qualityFlags: flags,
      metadata: qualityMeta,
      bodyPreview: html || text || null
    }).catch(() => {});
    return {
      blocked: true,
      reason: 'quality_check_failed',
      qualityFlags: flags,
      communicationId: Number(existingCommunicationId)
    };
  }
  await logSkippedOrFailedEmail({
    to,
    subject,
    text,
    html,
    agencyId,
    userId,
    clientId,
    templateType,
    templateId,
    generatedByUserId,
    deliveryStatus: 'failed',
    errorMessage: errMsg,
    metadata: qualityMeta
  });
  return { blocked: true, reason: 'quality_check_failed', qualityFlags: flags };
}

/**
 * Inject a 1x1 transparent tracking pixel pointing at /api/email/track-open/:token
 * into the supplied HTML. Returns the (possibly unchanged) html.
 *
 * Notes:
 *   * If `html` is empty, we return null so the caller still sends a plain-text
 *     message — pixels can only be embedded in HTML.
 *   * The pixel is appended at the very end so it doesn't interfere with the
 *     visible body. It is `display:none` and 1x1 to avoid layout impact, but is
 *     still loaded by most clients (Gmail proxies images, which actually causes
 *     opens to register the moment the recipient first views the message).
 *   * If a public base URL is not configured we silently skip injection rather
 *     than embedding a broken/relative src.
 */
function injectTrackingPixel(html, token) {
  const safeToken = String(token || '').trim();
  if (!safeToken) return html;
  if (!html || !String(html).trim()) return html;
  const baseRaw = String(
    process.env.BACKEND_PUBLIC_URL ||
    process.env.PUBLIC_URL ||
    ''
  ).trim().replace(/\/$/, '');
  if (!baseRaw) return html;
  const pixelUrl = `${baseRaw}/api/email/track-open/${encodeURIComponent(safeToken)}.gif`;
  const pixel = `<img src="${pixelUrl}" alt="" width="1" height="1" style="display:none !important; width:1px; height:1px; border:0; max-height:1px; max-width:1px; opacity:0; overflow:hidden;" />`;
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `${pixel}</body>`);
  }
  return `${html}${pixel}`;
}

async function resolveTriggerDeliveryConfig({ agencyId, triggerKey, templateType = null }) {
  const a = Number(agencyId);
  const key = String(triggerKey || '').trim();
  if (!a) throw new Error('agencyId is required');
  if (!key) throw new Error('triggerKey is required');

  const trigger = await NotificationTrigger.findByKey(key);
  if (!trigger) {
    return { identity: null, subjectOverride: null, requireApproval: false, setting: null, trigger: null };
  }

  const settings = await AgencyNotificationTriggerSetting.listForAgency(a);
  const s = (settings || []).find((x) => x.triggerKey === key) || null;

  const senderIdentityId =
    s?.senderIdentityId !== null && s?.senderIdentityId !== undefined
      ? s.senderIdentityId
      : (trigger.defaultSenderIdentityId || null);

  let identity = senderIdentityId ? await EmailSenderIdentity.findById(senderIdentityId) : null;
  if (!identity?.id) {
    const resolved = await resolveSenderIdentityForSend({
      agencyId: a,
      templateType: templateType || key,
      triggerKey: key
    });
    identity = resolved?.identity || null;
  }

  const subjectOverride = s?.subjectOverride ? String(s.subjectOverride).trim() : null;
  const requireApproval = !!s?.requireApproval;
  return { identity, subjectOverride, requireApproval, setting: s, trigger };
}

async function resolveSenderIdentityForTrigger({ agencyId, triggerKey }) {
  const { identity } = await resolveTriggerDeliveryConfig({ agencyId, triggerKey });
  return identity;
}

/**
 * Send a notification email using the trigger matrix to select the correct From/Reply-To.
 *
 * Logging behaviour: every send attempts to write a `user_communications` row so the
 * recipient (and, when supplied, the related client) gets a full audit trail in their
 * Communications tab — including a tracking pixel so we can record `opened_at` later.
 *
 * @param {Object} params
 * @param {number} params.agencyId
 * @param {string} params.triggerKey - notification trigger key
 * @param {string} params.to
 * @param {string} params.subject
 * @param {string|null} params.text
 * @param {string|null} params.html
 * @param {number|null} params.generatedByUserId - admin/user who triggered the send (optional)
 * @param {number|null} params.userId - recipient userId; auto-resolved by email when omitted
 * @param {number|null} params.clientId - client this message concerns (e.g., guardian about client)
 * @param {string|null} params.templateType - user_communications.template_type (optional)
 * @param {number|null} params.templateId - user_communications.template_id (optional)
 */
export async function sendNotificationEmail({
  agencyId,
  triggerKey,
  to,
  subject,
  useProvidedSubject = false,
  text = null,
  html = null,
  attachments = null,
  generatedByUserId = null,
  userId = null,
  clientId = null,
  templateType = null,
  templateId = null,
  source = 'auto',
  senderIdentityId = null,
  replyToOverride = null,
  afterHoursReplyContext = null
}) {
  if (isPerfIsolationEnabled()) {
    return perfSyntheticBlockedResult('unified_notification_email', to);
  }
  if ((templateType || triggerKey) === HIRE_MONITOR_TEMPLATE) throw new Error('Hiring monitor notices require their saved delivery record.');
  if ((templateType || triggerKey) === 'portal_transition_campaign') throw new Error('Transition campaigns require their scheduled dispatcher.');
  assertSchoolStatusEmailAudience({templateType,triggerKey});
  await assertPeopleOperationsSubmissionRecipient({templateType:templateType || triggerKey,agencyId,to});
  if (templateType === 'vacation_auto_reply' && (!afterHoursReplyContext || !await eligibleVacationReply({...afterHoursReplyContext,ownerUserId:generatedByUserId,fromEmail:to}))) return {skipped:true,reason:'vacation_reply_not_allowed'};
  if (templateType === 'client_ooo_auto_reply' && (!afterHoursReplyContext || !await eligibleClientAfterHoursReply({ ...afterHoursReplyContext, ownerUserId: generatedByUserId, fromEmail: to }))) return { skipped: true, reason: 'after_hours_reply_not_allowed' };
  if(await blockDemoExchangeEmail({templateType:templateType || triggerKey,clientId,agencyId}))return {skipped:true,reason:'demo_exchange_provider_notifications_suppressed'};
  const eventDelivery = await priorityEventEmailRecipient({agencyId,userId,templateType:templateType || triggerKey,to,subject});
  to=eventDelivery.to; subject=eventDelivery.subject;
  await assertMessageReminderRecipient({ templateType, userId, agencyId, to });
  await guardSessionCommentNotice({ templateType, userId, agencyId, to });
  await managedGroupEnvelope({ to, actorUserId: generatedByUserId });
  const emailGate = await canSendEmail({ source, agencyId });
  const gate = emailGate.allowed ? await routineParentEmailGate({source,agencyId,to,templateType:templateType || triggerKey,clientId}) : emailGate;
  if (!gate.allowed) {
    // Gate blocked — write a visible audit row so admins can see that a send
    // was attempted but suppressed by platform/agency settings.
    await logSkippedOrFailedEmail({
      to,
      subject,
      text,
      html,
      agencyId,
      userId,
      clientId,
      templateType: templateType || `trigger:${triggerKey}`,
      templateId,
      generatedByUserId,
      deliveryStatus: 'skipped',
      errorMessage: `send skipped — ${gate.reason}`,
      metadata: { triggerKey, source, reason: gate.reason }
    });
    return { skipped: true, reason: gate.reason };
  }

  const isManual = String(source || '').trim().toLowerCase() === 'manual';
  if (triggerKey && agencyId && !isManual) {
    const emailAllowed = await isAgencyTriggerChannelEnabled({ agencyId, triggerKey, channel: 'email' });
    if (!emailAllowed) {
      await logSkippedOrFailedEmail({
        to,
        subject,
        text,
        html,
        agencyId,
        userId,
        clientId,
        templateType: templateType || `trigger:${triggerKey}`,
        templateId,
        generatedByUserId,
        deliveryStatus: 'skipped',
        errorMessage: 'send skipped — trigger email channel disabled',
        metadata: { triggerKey, source, reason: 'trigger_email_disabled' }
      });
      return { skipped: true, reason: 'trigger_email_disabled' };
    }
  }

  const delivery = await resolveTriggerDeliveryConfig({
    agencyId,
    triggerKey,
    templateType: templateType || triggerKey
  });
  let identity = delivery.identity;
  if (senderIdentityId) {
    identity = await EmailSenderIdentity.findById(senderIdentityId);
    if (!identity || Number(identity.agency_id) !== Number(agencyId) || !identity.is_active) throw new Error('Sender identity is not active for this organization');
  }
  if (!identity) {
    const block = await createMissingAliasTaskAndBlock({
      to,
      subject,
      agencyId,
      templateType: templateType || triggerKey,
      triggerKey,
      reason: 'missing_sender_identity'
    });
    await logSkippedOrFailedEmail({
      to,
      subject,
      text,
      html,
      agencyId,
      userId,
      clientId,
      templateType: templateType || `trigger:${triggerKey}`,
      templateId,
      generatedByUserId,
      deliveryStatus: 'failed',
      errorMessage:
        'Blocked — no sender identity configured. Task created for Michael; email was not sent (ai@ fallback forbidden).',
      metadata: {
        triggerKey,
        source,
        reason: 'missing_sender_alias_blocked',
        taskId: block.taskId || null
      }
    });
    return {
      blocked: true,
      skipped: true,
      reason: 'missing_sender_alias_blocked',
      taskId: block.taskId || null
    };
  }

  const requiredWorkNotice = await isRequiredProviderWorkEmail({templateType:templateType || triggerKey,to,userId,agencyId});
  const optGate = requiredWorkNotice || isRequestedAccountEmail(templateType || triggerKey) ? {allowed:true} : await assertRecipientAllowsEmail({ to, agencyId });
  if (!optGate.allowed) {
    await logSkippedOrFailedEmail({
      to,
      subject,
      text,
      html,
      agencyId,
      userId,
      clientId,
      templateType: templateType || `trigger:${triggerKey}`,
      templateId,
      generatedByUserId,
      deliveryStatus: 'skipped',
      errorMessage: 'send skipped — recipient opted out of emails',
      metadata: { triggerKey, source, reason: optGate.reason }
    });
    return { skipped: true, reason: optGate.reason };
  }

  const effectiveSubject = (await priorityEventEmailRecipient({agencyId,userId,templateType:templateType || triggerKey,to,subject:useProvidedSubject ? subject : delivery.subjectOverride || subject})).subject;

  if (isForbiddenFallbackFrom({ fromEmail: identity.from_email })) {
    const block = await createMissingAliasTaskAndBlock({
      to,
      subject: effectiveSubject,
      agencyId,
      templateType: templateType || triggerKey,
      triggerKey,
      fromEmail: identity.from_email,
      reason: 'platform_ai_mailbox_forbidden'
    });
    await logSkippedOrFailedEmail({
      to,
      subject: effectiveSubject,
      text,
      html,
      agencyId,
      userId,
      clientId,
      templateType: templateType || `trigger:${triggerKey}`,
      templateId,
      generatedByUserId,
      deliveryStatus: 'failed',
      errorMessage: 'Blocked — From resolves to ai@plottwistco.com. Configure a tenant alias; email was not sent.',
      metadata: {
        triggerKey,
        source,
        reason: 'missing_sender_alias_blocked',
        fromEmail: identity.from_email,
        taskId: block.taskId || null
      }
    });
    return {
      blocked: true,
      skipped: true,
      reason: 'missing_sender_alias_blocked',
      taskId: block.taskId || null
    };
  }

  const from = pickFromHeader({ displayName: portalSenderName(identity), fromEmail: identity.from_email });
  const replyTo = String(replyToOverride || '').trim() || identity.reply_to || null;
  const signedContent = await finalizeOutboundContent({
    clientId,
    identity,
    text,
    html,
    to,
    agencyId,
    userId,
    generatedByUserId,
    source,
    templateType: templateType || `trigger:${triggerKey}`
  });

  const quality = validateOutboundEmailQuality({
    subject: effectiveSubject,
    text: signedContent.text,
    html: signedContent.html,
    attachments,
    linkUrl: null,
    templateType: templateType || `trigger:${triggerKey}`,
    clientId
  });
  if (!quality.ok) {
    return blockSendForQualityIssues({
      flags: quality.flags,
      to,
      subject: effectiveSubject,
      text: signedContent.text,
      html: signedContent.html,
      agencyId,
      userId,
      clientId,
      templateType: templateType || `trigger:${triggerKey}`,
      templateId,
      generatedByUserId,
      extraMetadata: { triggerKey, source, senderIdentityId: identity.id }
    });
  }

  // Auto-resolve recipient user when the caller didn't supply one (so the row
  // still attributes to the right profile / guardian-as-client tab).
  let resolvedUserId = userId;
  if (!resolvedUserId && to) {
    resolvedUserId = await resolveRecipientUserIdByEmail(to);
  }

  // Generate a tracking token + inject the open pixel BEFORE we hand the HTML
  // to Gmail. We only persist the token after the row is created.
  const trackingToken = signedContent.html ? UserCommunication.generateTrackingToken() : null;
  const htmlWithPixel = signedContent.html ? injectTrackingPixel(signedContent.html, trackingToken) : signedContent.html;

  // Resolve demo/@example.com / demo-tenant redirect before approval so testing
  // inbox mail actually sends and appears as sent in automation.
  const redirected = await rewriteHogwartsOutboundRecipient({
    to,
    subject: effectiveSubject,
    agencyId,
    userId: resolvedUserId,
    clientId
  });
  const redirectMeta = redirected.redirected
    ? buildTestInboxRedirectMetadata({ originalTo: redirected.originalTo, deliveredTo: redirected.to })
    : {};

  // Best-effort pre-send log so we capture the body even if Gmail send fails.
  let comm = null;
  try {
    comm = await CommunicationLoggingService.logGeneratedCommunication({
      userId: resolvedUserId || null,
      clientId: clientId || null,
      agencyId,
      templateType: templateType || `trigger:${triggerKey}`,
      templateId: templateId || null,
      subject: redirected.subject || effectiveSubject,
      body: htmlWithPixel || signedContent.text || '',
      generatedByUserId: generatedByUserId || null,
      channel: 'email',
      recipientAddress: to,
      trackingToken,
      metadata: {
        triggerKey,
        senderIdentityId: identity.id,
        fromEmail: identity.from_email,
        replyTo: String(replyToOverride || '').trim() || identity.reply_to || null,
        source,
        ...redirectMeta
      }
    });
  } catch (logErr) {
    console.error('[unifiedEmail] failed to pre-log notification email', logErr?.message || logErr);
    comm = null;
  }

  if (!isManual && !redirected.redirected && comm?.id && delivery.requireApproval) {
    notifyTestingInboxOfHeldEmail({
      communicationId: comm.id,
      to,
      subject: redirected.subject || effectiveSubject,
      deliveryStatus: 'pending',
      reason: 'trigger_requires_approval',
      templateType: templateType || `trigger:${triggerKey}`,
      agencyId,
      metadata: { triggerKey, source, ...redirectMeta },
      bodyPreview: htmlWithPixel || signedContent.text || null
    }).catch(() => {});
    return {
      queued: true,
      pendingApproval: true,
      communicationId: comm.id,
      reason: 'trigger_requires_approval'
    };
  }

  const gmail = await getGmailClient();
  const deliveryBcc = redirected.redirected ? redirected.bcc : await withSsoSenderCopy({
    identity, generatedByUserId, source, to: redirected.to, cc: redirected.cc, bcc: redirected.bcc
  });
  const groupEnvelope = await managedGroupEnvelope({ to: redirected.to, cc: redirected.cc, bcc: deliveryBcc, actorUserId: generatedByUserId });
  const mime = buildMimeMessage({
    to: groupEnvelope.to,
    cc: groupEnvelope.cc,
    bcc: groupEnvelope.bcc,
    subject: redirected.subject,
    text: signedContent.text,
    html: htmlWithPixel,
    from,
    replyTo,
    attachments
  });
  const raw = base64UrlEncode((['client_ooo_auto_reply','vacation_auto_reply','unmonitored_mailbox_auto_reply','unsolicited_outreach_rejection'].includes(templateType) ? 'Auto-Submitted: auto-replied\r\nX-Auto-Response-Suppress: All\r\n' : ['payroll_bonus_applied','payroll_time_claim_added'].includes(templateType) ? 'Auto-Submitted: auto-generated\r\nX-Auto-Response-Suppress: All\r\n' : '') + mime);

  let result;
  try {
    await protectOutboundEmail({ ...groupEnvelope, actorUserId: generatedByUserId });
    await assertVerifiedGmailSender(gmail, identity.from_email);
    await guardSessionCommentNotice({ templateType, userId, agencyId, to, communicationId:comm?.id || null, claim:true });
    result = await deliverWorkspaceMime({ gmail, fromEmail: identity.from_email, requestBody: { raw }, communicationId: comm?.id });
  } catch (sendErr) {
    if (comm?.id) {
      await pool
        .execute(
          `UPDATE user_communications SET delivery_status = 'failed', error_message = ? WHERE id = ?`,
          [String(sendErr?.message || 'send failed').slice(0, 500), comm.id]
        )
        .catch(() => {});
      notifyTestingInboxOfHeldEmail({
        communicationId: comm.id,
        to,
        subject: redirected.subject || effectiveSubject,
        deliveryStatus: 'failed',
        errorMessage: String(sendErr?.message || 'send failed'),
        templateType: templateType || `trigger:${triggerKey}`,
        agencyId,
        metadata: { triggerKey, source, ...redirectMeta },
        bodyPreview: htmlWithPixel || signedContent.text || null
      }).catch(() => {});
    }
    throw sendErr;
  }

  const messageId = result.data?.id || null;
  await finishSessionCommentNotice({ templateType, communicationId:comm?.id || null, accepted:!!messageId, redirected:!!redirected.redirected });
  const threadId = result.data?.threadId || null;

  if (comm?.id && messageId) {
    await CommunicationLoggingService.markAsSent(comm.id, messageId, {
      threadId,
      impersonatedUser: getImpersonatedUser(),
      senderIdentityId: identity.id,
      fromEmail: identity.from_email,
      replyTo: String(replyToOverride || '').trim() || identity.reply_to || null,
      ...(result.data?.relay ? { relay: result.data.relay, internetMessageId: result.data.relay.messageId } : {}),
      ...redirectMeta
    }).catch(() => {});
  }

  if (eventDelivery.appOnly && messageId && !redirected.redirected && PRIORITY_EVENT_EMAILS.has(templateType || triggerKey)) {
    await savePriorityEventInboxCopy({agencyId,userId,templateType:templateType || triggerKey,messageId,threadId:result.data?.threadId,fromEmail:identity.from_email,replyToEmail:replyTo,subject:effectiveSubject,text:signedContent.text,html:signedContent.html,attachments}).catch(error=>console.warn('[event email] Inbox copy needs retry',userId,error.code||'persistence_failed'));
  }

  if (agencyId && to) {
    await logContactCommunicationIfApplicable({
      agencyId,
      channel: 'email',
      direction: 'outbound',
      recipient: to,
      body: html || text || '',
      externalRefId: messageId,
      metadata: { subject: effectiveSubject, threadId, ...redirectMeta }
    }).catch(() => {});
  }

  return {
    id: messageId,
    threadId,
    ...(result.data?.relay ? { relay: result.data.relay, internetMessageId: result.data.relay.messageId } : {}),
    senderIdentityId: identity.id,
    communicationId: comm?.id || null,
    redirected: !!redirected.redirected,
    testInboxRedirect: redirected.redirected ? { agencyId: Number(identity.agency_id), deliveredTo: extractEmailAddresses(redirected.to) } : null,
    originalTo: redirected.originalTo || null
  };
}

/**
 * Send a reply using an explicit sender identity (used by the inbound agent).
 *
 * Logs the send to `user_communications` (best-effort) so it shows up in the
 * recipient's profile and the related client's Communications tab when `clientId`
 * is supplied. Open tracking pixel is injected into the HTML body.
 */
export async function sendEmailFromIdentity({
  senderIdentityId,
  to,
  subject,
  text = null,
  html = null,
  attachments = null,
  cc = null,
  bcc = null,
  inReplyTo = null,
  references = null,
  threadId = null,
  source = 'auto',
  /** When set, replaces identity.display_name in the From header (and signature label) only. */
  fromDisplayNameOverride = null,
  /** Scoped transition guest: inbox ownership stays in the recipient's practice. */
  appInboxAgencyId = null,
  generatedByUserId = null,
  userId = null,
  clientId = null,
  templateType = null,
  templateId = null,
  linkUrl = null,
  schoolOrganizationId = null,
  intakeSubmissionId = null,
  intakeLinkId = null,
  jobDescriptionId = null,
  existingCommunicationId = null,
  preloggedReceipt = false,
  usedFallbackSender = false,
  fallbackReason = null,
  replyToOverride = null,
  /** Optional identity whose signature image is used when the From mailbox has none. */
  signatureIdentityId = null,
  internetMessageIdOverride = null,
  afterHoursReplyContext = null,
  portalEmailBrand = null,
  familyNotificationContext = null,
  schoolSessionScopeKey = null,
  reviewedCancellationToken = null,
  reviewedCancellationItemKey = null,
  blindClientRecipient = false,
  privateDocumentDeliveryId = null,
  privateReferralRequestId = null,
  qaDocumentRedirect = false,
  portalTransitionDeliveryId = null,
  guardianSmsFailureNoticeId = null,
  automationContext = null
}) {
  let payrollAudit = {};
  if (isPerfIsolationEnabled()) {
    return perfSyntheticBlockedResult('unified_identity_email', to);
  }
  if (automationContext) {
    if (!['payroll_bonus_applied','payroll_time_claim_added'].includes(templateType) || generatedByUserId
        || typeof automationContext.subject !== 'string' || !automationContext.subject || automationContext.subject.length > 100) {
      throw new Error('Payroll automation must identify itself separately from its human approver.');
    }
    payrollAudit = { actor: { kind: 'automation', source: 'codex_assistant_payroll', subject: automationContext.subject },
      approvedByName: automationContext.approvedByName, approvalReference: automationContext.approvalReference };
  }
  const isPrivateReferral=privateReferralRequestId!=null;
  if(isPrivateReferral&&!referralUuid(privateReferralRequestId))throw new Error('Invalid private referral delivery reference.');
  const logIdentityFailure=payload=>logSkippedOrFailedEmail(isPrivateReferral?privateReferralFailureLog(payload,{id:privateReferralRequestId,text,html}):{...payload,metadata:{...payload.metadata,...payrollAudit}});
  if (templateType === 'vacation_auto_reply' && (!afterHoursReplyContext || !await eligibleVacationReply({...afterHoursReplyContext,ownerUserId:generatedByUserId,fromEmail:to}))) return {skipped:true,reason:'vacation_reply_not_allowed'};
  if (templateType === 'client_ooo_auto_reply' && (!afterHoursReplyContext || !await eligibleClientAfterHoursReply({ ...afterHoursReplyContext, ownerUserId: generatedByUserId, fromEmail: to }))) return { skipped: true, reason: 'after_hours_reply_not_allowed' };
  assertSchoolStatusEmailAudience({templateType});
  assertFreshCardEmail({ templateType, existingCommunicationId });
  await managedGroupEnvelope({ to, cc, bcc, actorUserId: generatedByUserId });
  const identity = await EmailSenderIdentity.findById(senderIdentityId);
  if (!identity) throw new Error('Sender identity not found');
  const transitionCampaign = templateType === 'portal_transition_campaign';
  const guardianFailureNotice = templateType === 'guardian_sms_failure_notice';
  const checkGuardianFailureNotice = async () => {
    if (!guardianFailureNotice) return;
    const { assertGuardianFailureEmailEnvelope } = await import('../guardianSmsFailureTracking.service.js');
    await assertGuardianFailureEmailEnvelope({noticeId:guardianSmsFailureNoticeId,agencyId:identity.agency_id,clientId,userId,to,cc,bcc});
  };
  await checkGuardianFailureNotice();
  let transitionAudit = {};
  const checkTransition = async () => {
    if (!transitionCampaign) return;
    if (!preloggedReceipt) throw new Error('Transition delivery requires its reserved receipt.');
    const {assertTransitionTransport} = await import('../portalTransitionCampaign.service.js');
    const item = await assertTransitionTransport({queueId:portalTransitionDeliveryId,identity,to,userId,clientId,generatedByUserId,
      source,communicationId:existingCommunicationId,cc,bcc,replyTo:replyToOverride});
    transitionAudit = {source:'auto',actor:{kind:'automation',source:'auricwell_transition_campaign'},
      approvalReference:item.approval_reference,campaignQueueId:item.id,window:item.last_window};
  };
  await checkTransition();
  const inboxAgencyId=Number(appInboxAgencyId||identity.agency_id);
  if(appInboxAgencyId!=null&&inboxAgencyId!==Number(identity.agency_id)){
    const {transitionTrainingGuestHomeAgency}=await import('../transitionMeetingGuestAccess.service.js');
    if(Number(identity.agency_id)!==2||identity.from_email!=='transitions@auricwell.com'||source!=='auto'||inboxAgencyId!==6||await transitionTrainingGuestHomeAgency(userId)!==6)throw new Error('This recipient inbox practice is not authorized.');
  }
  if (['school_contact_plan', 'school_contact_example'].includes(templateType)) {
    const { assertSchoolContactMailRoute } = await import('../schoolContactPlan.service.js');
    await assertSchoolContactMailRoute({ identity, providerUserId: generatedByUserId, replyTo: replyToOverride });
  }

  const checkManualRecipients = source === 'manual' && !!identity.agency_id;
  await guardSessionCommentNotice({ templateType, userId, agencyId:identity.agency_id, to, cc, bcc, communicationId:existingCommunicationId });
  await assertPeopleOperationsSubmissionRecipient({templateType,agencyId:identity.agency_id,senderIdentityId:identity.id,to,cc,bcc,existingCommunicationId});
  await assertReferenceReceiptRecipient({templateType,agencyId:identity.agency_id,senderIdentityId:identity.id,userId,to,cc,bcc,existingCommunicationId});
  await assertApplicantAdminNotice({templateType,agencyId:identity.agency_id,senderIdentityId:identity.id,to,cc,bcc,existingCommunicationId});
  await assertHireMonitorDelivery({templateType,agencyId:identity.agency_id,senderIdentityId:identity.id,to,cc,bcc,existingCommunicationId});
  await assertHiringMilestoneNotice({templateType,agencyId:identity.agency_id,senderIdentityId:identity.id,to,cc,bcc,existingCommunicationId});
  const operational=await reviewedDayCancellationContext({agencyId:identity.agency_id,clientId,to,cc,bcc,templateType,
    reviewedCancellationToken,reviewedCancellationItemKey,existingCommunicationId,generatedByUserId},{verifyEnvelope:true})
    || await individualCancellationEmailContext({agencyId:identity.agency_id,clientId,to,cc,bcc,templateType,
      existingCommunicationId,generatedByUserId},{verifyEnvelope:true});
  if(operational) source='manual';
  const operationalMetadata=operational?.reviewedCancellationToken?{reviewedCancellationToken:operational.reviewedCancellationToken,
    reviewedCancellationItemKey:operational.reviewedCancellationItemKey}:{};
  if(await blockDemoExchangeEmail({templateType,linkUrl,clientId,agencyId:identity.agency_id})){
    if(existingCommunicationId)await pool.execute("UPDATE user_communications SET delivery_status='skipped',error_message='Demo Exchange provider notifications suppressed' WHERE id=?",[existingCommunicationId]);
    return {skipped:true,reason:'demo_exchange_provider_notifications_suppressed'};
  }
  await assertMessageReminderRecipient({ templateType, userId, agencyId: identity.agency_id, to, cc, bcc });
  if (templateType === 'treatment_goal_progress' && existingCommunicationId) {
    if (cc || bcc) throw new Error('Plan progress emails require an individual authorized recipient.');
    const { assertQueuedTreatmentGoalProgressRecipient } = await import('../treatmentGoalProgress.service.js');
    await assertQueuedTreatmentGoalProgressRecipient({ communicationId: existingCommunicationId, agencyId: identity.agency_id, clientId, userId, to });
  }
  const { enrollmentReminderDeliveryGate } = await import('../enrollmentReminderDelivery.service.js');
  const enrollmentGate = await enrollmentReminderDeliveryGate({ templateType, intakeSubmissionId, existingCommunicationId, agencyId: identity.agency_id, to, cc, bcc });
  if (!enrollmentGate.allowed) {
    if (existingCommunicationId) await pool.execute("UPDATE user_communications SET delivery_status='skipped',error_message=? WHERE id=?", [enrollmentGate.reason, existingCommunicationId]);
    return { skipped: true, reason: enrollmentGate.reason };
  }
  const schoolEmailGate=await schoolSessionEmailDeliveryGate({templateType,schoolSessionScopeKey,existingCommunicationId,to,agencyId:identity.agency_id,clientId});
  if(!schoolEmailGate.allowed) {
    if(existingCommunicationId) await pool.execute("UPDATE user_communications SET delivery_status='skipped',error_message=? WHERE id=?",[schoolEmailGate.reason,existingCommunicationId]);
    return {skipped:true,reason:schoolEmailGate.reason};
  }
  await assertProviderUpdateReminderDelivery({templateType,existingCommunicationId,userId,agencyId:identity.agency_id});
  const eventDelivery=await priorityEventEmailRecipient({agencyId:identity.agency_id,userId,templateType,to,subject});
  to=eventDelivery.to; subject=eventDelivery.subject;
  const emailGate = await canSendEmail({ source, agencyId: identity?.agency_id || null });
  const gate = emailGate.allowed ? await routineParentEmailGate({source,agencyId:identity.agency_id,to,cc,bcc,templateType,clientId,existingCommunicationId,
    reviewedCancellationToken,reviewedCancellationItemKey,generatedByUserId}) : emailGate;
  if (!gate.allowed) {
    if (existingCommunicationId) {
      await pool.execute("UPDATE user_communications SET delivery_status='skipped',error_message=? WHERE id=? AND agency_id=?", [`send skipped — ${gate.reason}`, existingCommunicationId, identity.agency_id]);
      return { skipped: true, reason: gate.reason, communicationId: Number(existingCommunicationId) };
    }
    // Gate blocked — log a visible skipped row on the recipient's / client's
    // Communications tab so an absent email is diagnosable instead of silent.
    await logIdentityFailure({
      to,
      subject,
      text,
      html,
      agencyId: identity?.agency_id || null,
      userId,
      clientId,
      templateType: templateType || 'identity_send',
      templateId,
      generatedByUserId,
      deliveryStatus: 'skipped',
      errorMessage: `send skipped — ${gate.reason}`,
      metadata: {
        senderIdentityId: identity.id,
        fromEmail: identity.from_email,
        source,
        reason: gate.reason
      }
    });
    return { skipped: true, reason: gate.reason };
  }

  if (
    isForbiddenFallbackFrom({
      fromEmail: identity.from_email,
      usedFallbackSender,
      reason: fallbackReason
    })
  ) {
    const block = await createMissingAliasTaskAndBlock({
      to,
      subject,
      agencyId: identity?.agency_id || null,
      templateType,
      fromEmail: identity.from_email,
      reason: fallbackReason || 'fallback_sender_identity',
      communicationId: existingCommunicationId || null
    });
    await logIdentityFailure({
      to,
      subject,
      text,
      html,
      agencyId: identity?.agency_id || null,
      userId,
      clientId,
      templateType: templateType || 'identity_send',
      templateId,
      generatedByUserId,
      deliveryStatus: 'failed',
      errorMessage:
        'Blocked — missing tenant sender alias / ai@ fallback forbidden. Task created for Michael; email was not sent.',
      metadata: {
        senderIdentityId: identity.id,
        fromEmail: identity.from_email,
        source,
        reason: 'missing_sender_alias_blocked',
        taskId: block.taskId || null
      }
    });
    return {
      blocked: true,
      skipped: true,
      reason: 'missing_sender_alias_blocked',
      taskId: block.taskId || null
    };
  }

  // Required credential alerts are independent of communication subscriptions.
  const securityNotice = isCredentialSecurityNotice(identity, templateType);
  const requiredWorkNotice = await isRequiredProviderWorkEmail({templateType,to,userId,agencyId:identity?.agency_id});
  const optGate = securityNotice || requiredWorkNotice || isRequestedAccountEmail(templateType) ? { allowed: true } : await assertRecipientAllowsEmail({ to, agencyId: identity?.agency_id || null });
  if (!optGate.allowed) {
    if (existingCommunicationId) {
      await pool.execute("UPDATE user_communications SET delivery_status='skipped',error_message=? WHERE id=? AND agency_id=?", [`send skipped — ${optGate.reason}`, existingCommunicationId, identity.agency_id]);
      return { skipped: true, reason: optGate.reason, communicationId: Number(existingCommunicationId) };
    }
    await logIdentityFailure({
      to,
      subject,
      text,
      html,
      agencyId: identity?.agency_id || null,
      userId,
      clientId,
      templateType: templateType || 'identity_send',
      templateId,
      generatedByUserId,
      deliveryStatus: 'skipped',
      errorMessage: 'send skipped — recipient opted out of emails',
      metadata: {
        senderIdentityId: identity.id,
        fromEmail: identity.from_email,
        source,
        reason: optGate.reason
      }
    });
    return { skipped: true, reason: optGate.reason };
  }

  // Preserve pause, privacy and opt-out gates before rechecking actual dispatch.
  // This also covers queued sends and callers outside the composer.
  if (checkManualRecipients) await assertInternalEmailRecipients({agencyId:identity.agency_id,to,cc,bcc});

  const overrideName = String(fromDisplayNameOverride || '').trim();
  const effectiveDisplayName = isPortalIdentity(identity) ? portalSenderName(identity) : overrideName || identity.display_name;
  const from = pickFromHeader({ displayName: effectiveDisplayName, fromEmail: identity.from_email });
  const replyTo = String(replyToOverride || '').trim() || identity.reply_to || null;
  let signatureSource = identity;
  const sigId = Number(signatureIdentityId || 0);
  if (!isPortalIdentity(identity) && sigId && sigId !== Number(identity.id)) {
    const sigIdentity = await EmailSenderIdentity.findById(sigId).catch(() => null);
    if (sigIdentity) signatureSource = sigIdentity;
  }
  const identityForSignature = {
    ...signatureSource,
    display_name: effectiveDisplayName || signatureSource.display_name,
    // Keep From mailbox fields for logging; signature art comes from signatureSource.
    from_email: identity.from_email,
    reply_to: replyTo || signatureSource.reply_to || identity.reply_to
  };
  const signedContent = await finalizeOutboundContent({
    clientId,
    schoolOrganizationId,
    identity: identityForSignature,
    portalEmailBrand,
    text,
    html,
    to,
    agencyId: identity?.agency_id || null,
    userId,
    generatedByUserId,
    source,
    templateType
  });

  const quality = validateOutboundEmailQuality({
    subject,
    text: signedContent.text,
    html: signedContent.html,
    attachments,
    linkUrl,
    templateType: templateType || 'identity_send',
    clientId,
    source
  });
  const schoolEnrollmentRecovery = templateType === 'enrollment_unfinished_reminder_recovery';
  const recoveryPreview = 'Private school enrollment resume link.';
  const isPrivateDocument=Number(privateDocumentDeliveryId)>0 || isPrivateReferral;
  const privateBody=isPrivateReferral?PRIVATE_REFERRAL_EMAIL_BODY:'Secure AuricWell document request. See Sharing activity for the delivery status.';
  const ttForQuality = String(templateType || 'identity_send').trim().toLowerCase();
  const skipQualityForLoginRecovery = [
    'password_reset',
    'admin_initiated_password_reset',
    'school_staff_account_recovery'
  ].includes(ttForQuality);
  if (!quality.ok && !skipQualityForLoginRecovery && !securityNotice) {
    return blockSendForQualityIssues({
      flags: quality.flags,
      to,
      subject,
      text: schoolEnrollmentRecovery ? recoveryPreview : isPrivateDocument ? privateBody : signedContent.text,
      html: schoolEnrollmentRecovery || isPrivateDocument ? null : signedContent.html,
      agencyId: identity?.agency_id || null,
      userId,
      clientId,
      templateType: templateType || 'identity_send',
      templateId,
      generatedByUserId,
      existingCommunicationId,
      extraMetadata: {
        senderIdentityId: identity.id,
        fromEmail: identity.from_email,
        ...(privateReferralRequestId?{privateReferralRequestId,privateDocumentEnvelope:encryptPrivateRequest(JSON.stringify({text:signedContent.text,html:signedContent.html}))}:{}),
        source
      }
    });
  }

  let resolvedUserId = userId;
  if (!resolvedUserId && to) {
    resolvedUserId = await resolveRecipientUserIdByEmail(to);
  }
  const trackingToken = signedContent.html && !isPrivateDocument && !schoolEnrollmentRecovery ? UserCommunication.generateTrackingToken() : null;
  const htmlWithPixel = signedContent.html ? injectTrackingPixel(signedContent.html, trackingToken) : signedContent.html;
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
  const fallbackMeta = usedFallbackSender
    ? buildFallbackSenderMetadata({
      reason: fallbackReason || 'fallback_sender_identity',
      fromEmail: identity.from_email
    })
    : {};

  // Resolve demo/fake redirect before approval so testing@itsco.health mail actually sends.
  const redirected = await rewriteHogwartsOutboundRecipient({
    to,
    cc,
    bcc,
    subject,
    agencyId: identity?.agency_id || null,
    userId: resolvedUserId,
    clientId
  });
  if (schoolEnrollmentRecovery && redirected.redirected) return { skipped: true, reason: 'private_resume_link_recipient_redirected' };
  if (guardianFailureNotice && redirected.redirected) return {skipped:true,reason:'guardian_notice_recipient_redirected'};
  if(isPrivateDocument&&(redirected.redirected||qaDocumentRedirect)){
    const expected=qaDocumentRedirect&&redirected.redirected&&Number(identity.agency_id)===450&&redirected.to===QA_EMAIL_INBOX
      &&!redirected.cc&&!redirected.bcc;
    if(!expected)return {skipped:true,reason:'document_link_recipient_redirect_blocked'};
  }
  const redirectMeta = redirected.redirected
    ? buildTestInboxRedirectMetadata({ originalTo: redirected.originalTo, deliveredTo: redirected.to })
    : {};

  let comm = null;
  if (existingCommunicationId) {
    comm = { id: Number(existingCommunicationId) };
    if(familyNotificationContext) await pool.execute(`UPDATE user_communications
      SET metadata=JSON_MERGE_PATCH(COALESCE(metadata,JSON_OBJECT()),CAST(? AS JSON)) WHERE id=? AND agency_id=? AND client_id=?`,
    [JSON.stringify({familyNotification:familyNotificationContext}),comm.id,identity.agency_id,clientId]);
    if(operational) await pool.execute(`UPDATE user_communications SET template_type=?,
      metadata=JSON_MERGE_PATCH(COALESCE(metadata,JSON_OBJECT()),CAST(? AS JSON)) WHERE id=? AND agency_id=?`,
    [templateType,JSON.stringify({...operationalMetadata,source:'manual',senderIdentityId:identity.id,
      fromEmail:identity.from_email,fromDisplayName:effectiveDisplayName,replyTo,...(cc?{cc}:{})}),comm.id,identity.agency_id]);
    if (preloggedReceipt || ['session_change','session_cancellation','session_confirmation','session_reminder'].includes(templateType)) {
      await pool.execute(`UPDATE user_communications SET subject=?,body=?,
        metadata=JSON_MERGE_PATCH(COALESCE(metadata,JSON_OBJECT()),CAST(? AS JSON)) WHERE id=? AND agency_id=? AND sent_at IS NULL AND delivered_at IS NULL`,
      [redirected.subject || subject, (isPrivateDocument?privateBody:(templateType==='session_cancellation'||schoolEnrollmentRecovery)?encryptPrivateRequest(htmlWithPixel || signedContent.text || ''):htmlWithPixel || signedContent.text || ''), JSON.stringify({senderIdentityId:identity.id,
        fromEmail:identity.from_email,fromDisplayName:effectiveDisplayName,replyTo,source,
        ...(cc ? {cc} : {}),...(schoolSessionScopeKey ? {schoolSessionScopeKey} : {}),
        ...(hasAttachments ? {hadAttachments:true,attachmentCount:attachments.length} : {}),...fallbackMeta,...redirectMeta}), comm.id,identity.agency_id]);
    }
    // Buffered schedule notices create their receipt before transport. Attach
    // the actual pixel token to that receipt, just as for newly logged mail.
    if (trackingToken) await UserCommunication.setTrackingToken(comm.id, identity.agency_id, trackingToken);
    if (redirected.redirected) {
      try {
        const [existingRows] = await pool.execute(
          'SELECT metadata FROM user_communications WHERE id = ? LIMIT 1',
          [comm.id]
        );
        let prev = {};
        try {
          prev = existingRows?.[0]?.metadata
            ? typeof existingRows[0].metadata === 'string'
              ? JSON.parse(existingRows[0].metadata)
              : existingRows[0].metadata
            : {};
        } catch {
          prev = {};
        }
        await pool.execute(
          `UPDATE user_communications SET metadata = ?, subject = COALESCE(?, subject) WHERE id = ?`,
          [
            JSON.stringify({ ...(prev || {}), ...redirectMeta }),
            redirected.subject || subject,
            comm.id
          ]
        );
      } catch {
        /* best effort */
      }
    }
  } else {
    try {
      comm = await CommunicationLoggingService.logGeneratedCommunication({
        userId: resolvedUserId || null,
        clientId: clientId || null,
        agencyId: identity?.agency_id || null,
        templateType: templateType || 'identity_send',
        templateId: templateId || null,
        subject: redirected.subject || subject,
        body: isPrivateDocument?privateBody:(htmlWithPixel || signedContent.text || ''),
        generatedByUserId: generatedByUserId || null,
        channel: 'email',
        recipientAddress: to,
        trackingToken,
        metadata: {
          ...(isPrivateDocument?{
            ...(privateReferralRequestId?{privateReferralRequestId}:{privateDocumentDeliveryId:Number(privateDocumentDeliveryId)}),
            privateDocumentEnvelope:encryptPrivateRequest(JSON.stringify({text:signedContent.text,html:signedContent.html}))
          }:{}),
          senderIdentityId: identity.id,
          ...(familyNotificationContext ? {familyNotification: familyNotificationContext} : {}),
          fromEmail: identity.from_email,
          fromDisplayName: effectiveDisplayName,
          replyTo: replyToOverride || identity.reply_to || null,
          ...(cc ? {cc} : {}),
          ...(schoolSessionScopeKey ? {schoolSessionScopeKey} : {}),
          ...operationalMetadata,
          ...payrollAudit,
          ...(internetMessageIdOverride ? { internetMessageIdOverride } : {}),
          ...(['payroll_bonus_applied','payroll_time_claim_added'].includes(templateType) && bcc ? { bcc } : {}),
          source,
          threadId,
          ...(linkUrl ? { linkUrl } : {}),
          ...(intakeSubmissionId ? { intakeSubmissionId: Number(intakeSubmissionId) } : {}),
          ...(intakeLinkId ? { intakeLinkId: Number(intakeLinkId) } : {}),
          ...(jobDescriptionId ? { jobDescriptionId: Number(jobDescriptionId) } : {}),
          ...(hasAttachments ? { hadAttachments: true, attachmentCount: attachments.length } : {}),
          ...fallbackMeta,
          ...redirectMeta
        }
      });
    } catch (logErr) {
      console.error('[unifiedEmail] failed to pre-log identity email', logErr?.message || logErr);
      comm = null;
    }
  }

  const resolvedTemplateType = templateType || 'identity_send';
  const ttNorm = String(resolvedTemplateType).trim().toLowerCase();
  const isLoginRecoveryEmail = isRequestedAccountEmail(ttNorm);
  // Internal testing inbox redirects and login recovery must not sit in the approval queue.
  const needsApproval =
    !operational &&
    !redirected.redirected &&
    (!existingCommunicationId || preloggedReceipt) &&
    !isLoginRecoveryEmail &&
    !securityNotice &&
    comm?.id &&
    (await emailRequiresAdminApproval({
      agencyId: identity?.agency_id,
      templateType: resolvedTemplateType,
      usedFallbackSender
    }));
  if (needsApproval && (transitionCampaign || guardianFailureNotice)) {
    await pool.execute(
      guardianFailureNotice
        ? "UPDATE user_communications SET delivery_status='skipped',error_message='SMS failure notice held: approval required' WHERE id=? AND sent_at IS NULL"
        : "UPDATE user_communications SET delivery_status='skipped',error_message='Campaign held: approval required' WHERE id=? AND sent_at IS NULL",
      [comm.id]
    );
    return {skipped:true,reason:'requires_approval',communicationId:comm.id};
  }
  if (needsApproval) {
    notifyTestingInboxOfHeldEmail({
      communicationId: comm.id,
      to,
      subject: redirected.subject || subject,
      deliveryStatus: 'pending',
      reason: usedFallbackSender ? 'fallback_sender_requires_approval' : 'requires_approval',
      templateType: resolvedTemplateType,
      agencyId: identity?.agency_id || null,
      metadata: { source, ...fallbackMeta, ...redirectMeta },
      bodyPreview: schoolEnrollmentRecovery ? recoveryPreview : isPrivateDocument ? privateBody : (htmlWithPixel || signedContent.text || null)
    }).catch(() => {});
    return {
      queued: true,
      pendingApproval: true,
      communicationId: comm.id,
      reason: usedFallbackSender ? 'fallback_sender_requires_approval' : 'requires_approval',
      bodyText: schoolEnrollmentRecovery ? recoveryPreview : isPrivateDocument ? privateBody : signedContent.text,
      bodyHtml: schoolEnrollmentRecovery || isPrivateDocument ? null : signedContent.html
    };
  }

  if (templateType === 'treatment_goal_progress' && existingCommunicationId) {
    const { assertQueuedTreatmentGoalProgressRecipient } = await import('../treatmentGoalProgress.service.js');
    await assertQueuedTreatmentGoalProgressRecipient({ communicationId: existingCommunicationId, agencyId: identity.agency_id, clientId, userId, to, claim: true });
  }
  await checkGuardianFailureNotice();
  const gmail = await getGmailClient();
  if (internetMessageIdOverride && !/^<[^<>\s]+@[^<>\s]+>$/.test(internetMessageIdOverride)) throw new Error('Invalid RFC Message-ID');
  let internetMessageId = internetMessageIdOverride || `<${randomUUID()}@${String(identity.from_email).split('@').pop()}>`;
  const deliveryBcc = redirected.redirected ? redirected.bcc : await withSsoSenderCopy({
    identity, generatedByUserId, source, to: redirected.to, cc: redirected.cc, bcc: redirected.bcc,
    ...(operational ? { optionalMailboxCopy: true } : {})
  });
  const groupEnvelope = await managedGroupEnvelope({ to: redirected.to, cc: redirected.cc, bcc: deliveryBcc, actorUserId: generatedByUserId });
  const deliveryEnvelope = blindClientRecipient ? blindClientEmailEnvelope(groupEnvelope) : groupEnvelope;
  const mime = buildMimeMessage({
    messageId: internetMessageId,
    to: deliveryEnvelope.to,
    subject: redirected.subject,
    text: signedContent.text,
    html: htmlWithPixel,
    from,
    replyTo,
    cc: deliveryEnvelope.cc,
    bcc: deliveryEnvelope.bcc,
    inReplyTo,
    references,
    attachments
  });
  const raw = base64UrlEncode((['client_ooo_auto_reply','vacation_auto_reply','unmonitored_mailbox_auto_reply','unsolicited_outreach_rejection'].includes(templateType) ? 'Auto-Submitted: auto-replied\r\nX-Auto-Response-Suppress: All\r\n' : ['payroll_bonus_applied','payroll_time_claim_added'].includes(templateType) ? 'Auto-Submitted: auto-generated\r\nX-Auto-Response-Suppress: All\r\n' : '') + mime);

  const requestBody = threadId ? { raw, threadId } : { raw };
  let result;
  try {
    await protectOutboundEmail({ ...deliveryEnvelope, actorUserId: generatedByUserId });
    await assertVerifiedGmailSender(gmail, identity.from_email);
    if (source === 'manual' && templateType === 'hub_email' && generatedByUserId && !redirected.redirected
        && identity.identity_key === `personal_${generatedByUserId}`) {
      const { ensureAffiliatedSchoolEmailPosting } = await import('../affiliatedSchoolEmail.service.js');
      await ensureAffiliatedSchoolEmailPosting({identity,userId:generatedByUserId,recipients:[deliveryEnvelope.to,deliveryEnvelope.cc,deliveryEnvelope.bcc]});
    }
    await guardSessionCommentNotice({ templateType, userId, agencyId:identity.agency_id, to, cc, bcc, communicationId:comm?.id || null, claim:true });
    await checkTransition();
    result = await deliverWorkspaceMime({ gmail, fromEmail: identity.from_email, requestBody, communicationId: comm?.id });
  } catch (sendErr) {
    const agencyIdForFail = identity?.agency_id || null;
    if (comm?.id) {
      sendErr.communicationId = comm.id;
      await pool
        .execute(
          `UPDATE user_communications SET delivery_status = 'failed', error_message = ? WHERE id = ?`,
          [String(sendErr?.message || 'send failed').slice(0, 500), comm.id]
        )
        .catch(() => {});
      notifyTestingInboxOfHeldEmail({
        communicationId: comm.id,
        to,
        subject: redirected.subject || subject,
        deliveryStatus: 'failed',
        errorMessage: String(sendErr?.message || 'send failed'),
        templateType: resolvedTemplateType,
        agencyId: agencyIdForFail,
        metadata: { source, ...fallbackMeta, ...redirectMeta },
        bodyPreview: htmlWithPixel || signedContent.text || null
      }).catch(() => {});
    }
    throw sendErr;
  }

  const messageId = result.data?.id || null;
  const finalThreadId = result.data?.threadId || threadId || null;
  await finishSessionCommentNotice({ templateType, communicationId:comm?.id || null, accepted:!!messageId, redirected:!!redirected.redirected });
  if (result.data?.relay?.messageId) internetMessageId = result.data.relay.messageId;
  // Gmail may replace the supplied RFC Message-ID for a send-as alias. Persist
  // the delivered header so replies can be matched to the original app thread.
  if (messageId && !result.data?.relay) {
    try {
      const delivered = await gmail.users.messages.get({ userId: 'me', id: messageId, format: 'metadata', metadataHeaders: ['Message-ID'] });
      const header = delivered.data?.payload?.headers?.find(h => String(h.name).toLowerCase() === 'message-id')?.value;
      if (/^<[^<>\s]+@[^<>\s]+>$/.test(header || '')) internetMessageId = header;
    } catch (error) { console.warn('[email] Delivered message header unavailable', error?.code || 'lookup_failed'); }
  }

  const agencyId = identity?.agency_id || null;

  if (comm?.id && messageId) {
    await CommunicationLoggingService.markAsSent(comm.id, messageId, {
      ...transitionAudit,
      threadId: finalThreadId,
      internetMessageId,
      ...(result.data?.relay ? { relay: result.data.relay } : {}),
      impersonatedUser: getImpersonatedUser(),
      senderIdentityId: identity.id,
      fromEmail: identity.from_email,
      replyTo,
      ...(intakeSubmissionId ? { intakeSubmissionId: Number(intakeSubmissionId) } : {}),
      ...(intakeLinkId ? { intakeLinkId: Number(intakeLinkId) } : {}),
      ...(cc ? { cc } : {}),
      ...redirectMeta
    }).catch(() => {});
  }

  if (eventDelivery.appOnly && messageId && !redirected.redirected && PRIORITY_EVENT_EMAILS.has(templateType)) {
    await savePriorityEventInboxCopy({agencyId:inboxAgencyId,userId,templateType,messageId,threadId:result.data?.threadId,fromEmail:identity.from_email,replyToEmail:replyTo,subject,text:signedContent.text,html:signedContent.html,attachments}).catch(error=>console.warn('[event email] Inbox copy needs retry',userId,error.code||'persistence_failed'));
  }

  if (agencyId && to) {
    await logContactCommunicationIfApplicable({
      agencyId,
      channel: 'email',
      direction: 'outbound',
      recipient: to,
      body: schoolEnrollmentRecovery ? recoveryPreview : (html || text || ''),
      externalRefId: messageId,
      metadata: { subject, threadId: finalThreadId, ...(cc ? { cc } : {}), ...redirectMeta }
    }).catch(() => {});
  }

  if(agencyId && messageId && !redirected.redirected && !eventDelivery.appOnly && ['auto','automation'].includes(source) && /^school_/.test(String(templateType || ''))){
    const {recordSentSchoolGroupEmail}=await import('../schoolGroupEmailInbox.service.js');
    await recordSentSchoolGroupEmail({agencyId,to,cc,subject,senderIdentityId:identity.id,
      result:{id:messageId,internetMessageId,threadId:finalThreadId,bodyText:signedContent.text,bodyHtml:signedContent.html}})
      .catch(error=>console.warn('[school group email] inbox projection pending',error?.code || 'projection_failed'));
  }

  return {
    id: messageId,
    internetMessageId,
    threadId: finalThreadId,
    ...(result.data?.relay ? { relay: result.data.relay } : {}),
    communicationId: comm?.id || null,
    redirected: !!redirected.redirected,
    testInboxRedirect: redirected.redirected ? { agencyId: Number(identity.agency_id), deliveredTo: extractEmailAddresses(redirected.to) } : null,
    originalTo: redirected.originalTo || null,
    bodyText: schoolEnrollmentRecovery ? recoveryPreview : isPrivateDocument ? privateBody : signedContent.text,
    deliveredTo: deliveryEnvelope.to,
    bodyHtml: schoolEnrollmentRecovery || isPrivateDocument ? null : signedContent.html
  };
}
