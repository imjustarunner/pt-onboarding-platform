import { isRequestedAccountEmail } from '../utils/accountAccessEmail.js';
import { schoolSessionEmailDeliveryGate } from './schoolSessionEmailPreferences.service.js';
import { routineParentEmailGate } from './routineParentEmailPause.service.js';
import { isSchoolCommunication } from './schoolCommunicationContext.service.js';
import { compactSchoolCareBridgeEmail } from './schoolCareBridgeEmail.service.js';
import GoogleWorkspaceEmailService from './googleWorkspaceEmail.service.js';
import { getEmailSendingMode, isEmailNotificationsEnabled, emailRequiresAdminApproval } from './emailSettings.service.js';
import { validateOutboundEmailQuality, formatQualityFlags } from './outboundEmailQuality.service.js';
import { buildFallbackSenderMetadata } from '../constants/automatedEmailCatalog.js';
import {
  rewriteHogwartsOutboundRecipient,
  buildTestInboxRedirectMetadata,
  shouldRedirectHogwartsOutboundEmail,
  shouldRedirectForDemoAttachment
} from '../utils/hogwartsTestEmail.js';
import { notifyTestingInboxOfHeldEmail } from './automationEmailOpsNotify.service.js';
import {
  appendComplianceFooter,
  assertRecipientAllowsEmail
} from './emailComplianceFooter.service.js';
import {
  createMissingAliasTaskAndBlock,
  isForbiddenFallbackFrom
} from './emailAliasFallbackTask.service.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';

/**
 * Look up a user_id by email address, best-effort. Used when callers don't
 * pass a userId so the resulting user_communications row can still be tied
 * to the recipient's user account (and therefore appear on their profile).
 */
async function resolveUserIdByEmail(email) {
  try {
    if (!email) return null;
    const { default: pool } = await import('../config/database.js');
    const [rows] = await pool.execute(
      `SELECT id FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1`,
      [String(email).trim()]
    );
    return rows?.[0]?.id || null;
  } catch {
    return null;
  }
}

class EmailService {
  static isConfigured() {
    return GoogleWorkspaceEmailService.isConfigured();
  }

  static async getSendingMode() {
    return await getEmailSendingMode();
  }

  static async canSend({ source, agencyId } = {}) {
    const mode = await this.getSendingMode();
    if (mode === 'manual_only' && String(source || '').trim().toLowerCase() !== 'manual') {
      return { allowed: false, reason: 'manual_only' };
    }
    const notificationsAllowed = await isEmailNotificationsEnabled({ agencyId, source });
    if (!notificationsAllowed) {
      return { allowed: false, reason: 'notifications_disabled' };
    }
    return { allowed: true };
  }

  /**
   * Send an email AND auto-log the send to user_communications.
   *
   * Logging is best-effort: a logging failure must NEVER block the email
   * itself. Callers may pass clientId / userId / templateType to enrich the
   * log row so it surfaces on the right profile/Communications tab. If they
   * don't, we still resolve the recipient user_id by email when possible so
   * the email shows up on that user's profile.
   *
   * Note: For Google Workspace group "From" addresses to work, the impersonated
   * user must have "Send mail as" permission for that group/address.
   */
  static async sendEmail({
    to,
    cc = null,
    subject,
    text = null,
    html = null,
    fromName = null,
    fromAddress = null,
    replyTo = null,
    attachments = null,
    source = 'auto',
    agencyId = null,
    // Logging hints (all optional — sane defaults if omitted):
    userId = null,
    clientId = null,
    templateType = null,
    templateId = null,
    generatedByUserId = null,
    existingCommunicationId = null,
    linkUrl = null,
    usedFallbackSender = null,
    schoolSessionScopeKey = null
  }) {
    if (templateType === 'portal_transition_campaign') throw new Error('Transition campaigns require their scheduled dispatcher.');
    const isManual = String(source || '').trim().toLowerCase() === 'manual';
    const resolvedUserIdEarly = userId || null;
    const willRedirectToTestInbox =
      (await shouldRedirectHogwartsOutboundEmail(to).catch(() => false)) ||
      (await shouldRedirectForDemoAttachment({
        agencyId,
        userId: resolvedUserIdEarly,
        clientId
      }).catch(() => false));
    const treatAsFallback =
      !willRedirectToTestInbox &&
      (usedFallbackSender === true || (usedFallbackSender !== false && !isManual));
    const fallbackMeta = treatAsFallback
      ? buildFallbackSenderMetadata({
        reason: 'env_or_unconfigured_from',
        fromEmail: fromAddress || null
      })
      : {};
    const senderMetadata = {
      source,
      fromEmail: fromAddress || process.env.GOOGLE_WORKSPACE_FROM_ADDRESS || process.env.GOOGLE_WORKSPACE_DEFAULT_FROM || null,
      ...(fromName ? { fromName } : {}),
      ...(replyTo ? { replyTo } : {}),
      ...(cc ? { cc } : {}),
      ...(schoolSessionScopeKey ? { schoolSessionScopeKey } : {}),
      ...(usedFallbackSender === false ? { usedFallbackSender: false } : {}),
      ...(linkUrl ? { linkUrl } : {}),
      ...fallbackMeta
    };
    const emailGate = await this.canSend({ source, agencyId });
    const schoolGate = emailGate.allowed ? await schoolSessionEmailDeliveryGate({
      templateType, schoolSessionScopeKey, existingCommunicationId, to, agencyId, clientId
    }) : emailGate;
    const gate = schoolGate.allowed ? await routineParentEmailGate({source,agencyId,to,cc,templateType,clientId,existingCommunicationId}) : schoolGate;
    if (!gate.allowed) {
      // Write a visible "skipped" row so the attempted send shows up on the
      // recipient/client Communications tab. Without this, a platform or
      // agency-level notifications-disabled setting silently eats the email
      // and admins see "no emails sent" with no explanation.
      try {
        const { default: CommunicationLoggingService } = await import('./communicationLogging.service.js');
        const resolvedUserId = userId || await resolveUserIdByEmail(to);
        const { default: pool } = await import('../config/database.js');
        const comm = existingCommunicationId
          ? { id: Number(existingCommunicationId) }
          : await CommunicationLoggingService.logGeneratedCommunication({
              userId: resolvedUserId || null,
              clientId: clientId ? Number(clientId) : null,
              agencyId: agencyId ? Number(agencyId) : null,
              templateType: templateType || 'transactional_email',
              templateId: templateId || null,
              subject: subject || null,
              body: html || text || '',
              generatedByUserId: generatedByUserId || null,
              channel: 'email',
              recipientAddress: to,
              metadata: senderMetadata
            });
        if (comm?.id) {
          await pool.execute(
            `UPDATE user_communications
                SET delivery_status = 'skipped', error_message = ?
              WHERE id = ?`,
            [`send skipped — ${gate.reason}`, comm.id]
          ).catch(() => {});
          if(gate.reason!=='routine_parent_emails_paused') notifyTestingInboxOfHeldEmail({
            communicationId: comm.id,
            to,
            subject,
            deliveryStatus: 'skipped',
            reason: gate.reason,
            templateType: templateType || 'transactional_email',
            agencyId,
            bodyPreview: html || text || null
          }).catch(() => {});
        }
      } catch (logErr) {
        console.warn('[EmailService] failed to log skipped send', logErr?.message || logErr);
      }
      return { skipped: true, reason: gate.reason };
    }

    let outboundText = text;
    let outboundHtml = html;

    // Never send through the platform ai@ mailbox when a tenant From is missing.
    const resolvedFromPreview =
      fromAddress ||
      process.env.GOOGLE_WORKSPACE_FROM_ADDRESS ||
      process.env.GOOGLE_WORKSPACE_DEFAULT_FROM ||
      null;
    if (!resolvedFromPreview || isForbiddenFallbackFrom({ fromEmail: resolvedFromPreview })) {
      // Retain the original content as failed, never as a sendable pending item.
      // The alert alone cannot recover an invitation body or its event context.
      let blockedCommunicationId = existingCommunicationId ? Number(existingCommunicationId) : null;
      const errorMessage = 'Blocked — configure a tenant sender alias; email was not sent (ai@ fallback forbidden).';
      const blockedMetadata = { ...senderMetadata, reason: 'missing_sender_alias_blocked',
        ...(attachments?.length ? { hadAttachments: true, attachmentCount: attachments.length } : {}) };
      try {
        if (!blockedCommunicationId) {
          const { default: UserCommunication } = await import('../models/UserCommunication.model.js');
          const comm = await UserCommunication.create({
            userId: userId || await resolveUserIdByEmail(to), clientId: clientId ? Number(clientId) : null,
            agencyId: agencyId ? Number(agencyId) : null, templateType: templateType || 'transactional_email',
            templateId: templateId || null, subject, body: html || text || '', recipientAddress: to,
            generatedByUserId: generatedByUserId || null, channel: 'email', deliveryStatus: 'failed',
            errorMessage, metadata: blockedMetadata
          });
          blockedCommunicationId = comm?.id || null;
        } else {
          const { default: pool } = await import('../config/database.js');
          await pool.execute(`UPDATE user_communications SET delivery_status = 'failed', error_message = ?,
            metadata = JSON_MERGE_PATCH(COALESCE(metadata, JSON_OBJECT()), CAST(? AS JSON))
            WHERE id = ? AND delivery_status NOT IN ('sent', 'delivered')`,
          [errorMessage, JSON.stringify(blockedMetadata), blockedCommunicationId]);
        }
      } catch (logErr) {
        console.warn('[EmailService] failed to retain alias-blocked email', logErr?.message || logErr);
      }
      const block = await createMissingAliasTaskAndBlock({
        to,
        subject,
        agencyId,
        templateType: templateType || 'transactional_email',
        fromEmail: resolvedFromPreview,
        reason: 'missing_sender_alias_or_ai_fallback',
        communicationId: blockedCommunicationId
      });
      if (blockedCommunicationId && block.taskId) {
        try {
          const { default: pool } = await import('../config/database.js');
          await pool.execute(`UPDATE user_communications SET metadata = JSON_SET(COALESCE(metadata, JSON_OBJECT()), '$.taskId', ?)
            WHERE id = ? AND delivery_status = 'failed'`, [block.taskId, blockedCommunicationId]);
        } catch (logErr) {
          console.warn('[EmailService] failed to link alias-blocked email task', logErr?.message || logErr);
        }
      }
      return {
        blocked: true,
        skipped: true,
        reason: 'missing_sender_alias_blocked',
        taskId: block.taskId || null,
        communicationId: blockedCommunicationId
      };
    }

    const optGate = isRequestedAccountEmail(templateType) ? { allowed: true } : await assertRecipientAllowsEmail({ to, agencyId });
    if (!optGate.allowed) {
      return { skipped: true, reason: optGate.reason };
    }

    if (!this.isConfigured()) {
      throw new Error('EmailService is not configured (Google Workspace sender missing env vars)');
    }

    const schoolCommunication = await isSchoolCommunication({ templateType, clientId, userId, agencyId });
    ({ text: outboundText, html: outboundHtml } = compactSchoolCareBridgeEmail({ text: outboundText, html: outboundHtml, templateType, schoolCommunication }));

    const footered = await appendComplianceFooter({
      text: outboundText,
      html: outboundHtml,
      to,
      agencyId,
      userId,
      skipOptOutLink: isRequestedAccountEmail(templateType)
    });
    outboundText = footered.text;
    outboundHtml = footered.html;

    const quality = validateOutboundEmailQuality({
      subject,
      text: outboundText,
      html: outboundHtml,
      attachments,
      linkUrl,
      templateType: templateType || 'transactional_email',
      clientId
    });
    if (!quality.ok) {
      const errMsg = `Blocked — ${formatQualityFlags(quality.flags)}`.slice(0, 500);
      let blockedCommId = existingCommunicationId ? Number(existingCommunicationId) : null;
      if (existingCommunicationId) {
        try {
          const { default: pool } = await import('../config/database.js');
          await pool.execute(
            `UPDATE user_communications SET delivery_status = 'failed', error_message = ? WHERE id = ?`,
            [errMsg, Number(existingCommunicationId)]
          );
        } catch {
          /* best effort */
        }
      } else {
        try {
          const { default: CommunicationLoggingService } = await import('./communicationLogging.service.js');
          const resolvedUserId = userId || await resolveUserIdByEmail(to);
          const { default: pool } = await import('../config/database.js');
          const comm = await CommunicationLoggingService.logGeneratedCommunication({
            userId: resolvedUserId || null,
            clientId: clientId ? Number(clientId) : null,
            agencyId: agencyId ? Number(agencyId) : null,
            templateType: templateType || 'transactional_email',
            templateId: templateId || null,
            subject: subject || null,
            body: outboundHtml || outboundText || '',
            generatedByUserId: generatedByUserId || null,
            channel: 'email',
            recipientAddress: to,
            metadata: senderMetadata
          });
          if (comm?.id) {
            blockedCommId = comm.id;
            await pool.execute(
              `UPDATE user_communications SET delivery_status = 'failed', error_message = ? WHERE id = ?`,
              [errMsg, comm.id]
            );
          }
        } catch {
          /* best effort */
        }
      }
      notifyTestingInboxOfHeldEmail({
        communicationId: blockedCommId,
        to,
        subject,
        deliveryStatus: 'flagged',
        errorMessage: errMsg,
        reason: 'quality_check_failed',
        templateType: templateType || 'transactional_email',
        agencyId,
        qualityFlags: quality.flags,
        bodyPreview: outboundHtml || outboundText || null
      }).catch(() => {});
      return {
        blocked: true,
        reason: 'quality_check_failed',
        qualityFlags: quality.flags,
        ...(blockedCommId ? { communicationId: blockedCommId } : {})
      };
    }

    // Pre-log as 'pending' so any failure during the actual send is still
    // visible on the Communications tab as a failed/pending row.
    const resolvedUserId = userId || await resolveUserIdByEmail(to);
    const redirectedPreview = await rewriteHogwartsOutboundRecipient({
      to,
      cc,
      subject,
      agencyId,
      userId: resolvedUserId,
      clientId
    });
    const redirectMeta = redirectedPreview.redirected
      ? buildTestInboxRedirectMetadata({
          originalTo: redirectedPreview.originalTo,
          deliveredTo: redirectedPreview.to
        })
      : {};
    let comm = null;
    if (existingCommunicationId) {
      comm = { id: Number(existingCommunicationId) };
      if (redirectedPreview.redirected) {
        try {
          const { default: pool } = await import('../config/database.js');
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
              redirectedPreview.subject || subject,
              comm.id
            ]
          );
        } catch {
          /* best effort */
        }
      }
    } else {
      try {
        const { default: CommunicationLoggingService } = await import('./communicationLogging.service.js');
        comm = await CommunicationLoggingService.logGeneratedCommunication({
          userId: resolvedUserId || null,
          clientId: clientId ? Number(clientId) : null,
          agencyId: agencyId ? Number(agencyId) : null,
          templateType: templateType || 'transactional_email',
          templateId: templateId || null,
          subject: redirectedPreview.subject || subject || null,
          body: outboundHtml || outboundText || '',
          generatedByUserId: generatedByUserId || null,
          channel: 'email',
          recipientAddress: to,
          metadata: {
            ...senderMetadata,
            ...redirectMeta
          }
        });
      } catch (logErr) {
        console.warn('[EmailService] pre-log to user_communications failed', logErr?.message || logErr);
      }
    }

    const resolvedTemplateType = templateType || 'transactional_email';
    if (
      !redirectedPreview.redirected &&
      !existingCommunicationId &&
      !isRequestedAccountEmail(resolvedTemplateType) &&
      comm?.id &&
      (await emailRequiresAdminApproval({
        agencyId,
        templateType: resolvedTemplateType,
        usedFallbackSender: treatAsFallback
      }))
    ) {
      notifyTestingInboxOfHeldEmail({
        communicationId: comm.id,
        to,
        subject: redirectedPreview.subject || subject,
        deliveryStatus: 'pending',
        reason: treatAsFallback ? 'fallback_sender_requires_approval' : 'requires_approval',
        templateType: resolvedTemplateType,
        agencyId,
        metadata: { ...fallbackMeta, ...redirectMeta },
        bodyPreview: outboundHtml || outboundText || null
      }).catch(() => {});
      return {
        queued: true,
        pendingApproval: true,
        communicationId: comm.id,
        reason: treatAsFallback ? 'fallback_sender_requires_approval' : 'requires_approval'
      };
    }

    let sendResult;
    try {
      if (isPerfIsolationEnabled()) {
        sendResult = perfSyntheticBlockedResult('email_service', to);
      } else {
        sendResult = await GoogleWorkspaceEmailService.sendEmail({
          to: redirectedPreview.to || to,
          cc: redirectedPreview.cc || null,
          subject: redirectedPreview.subject || subject,
          text: outboundText,
          html: outboundHtml,
          fromName,
          fromAddress,
          replyTo,
          attachments,
          agencyId,
          userId: resolvedUserId,
          clientId,
          communicationId: comm?.id || null
        });
      }
    } catch (sendErr) {
      // Mark the comm row as failed so it shows up as such instead of stuck "pending".
      if (comm?.id) {
        try {
          const { default: CommunicationLoggingService } = await import('./communicationLogging.service.js');
          await CommunicationLoggingService.markAsFailed(
            comm.external_message_id || `comm-${comm.id}`,
            String(sendErr?.message || 'send failed').slice(0, 500),
            'failed'
          ).catch(() => {});
          // markAsFailed looks up by external_message_id; if not set yet, do a direct update.
          const { default: pool } = await import('../config/database.js');
          await pool.execute(
            `UPDATE user_communications SET delivery_status = 'failed', error_message = ? WHERE id = ?`,
            [String(sendErr?.message || 'send failed').slice(0, 500), comm.id]
          ).catch(() => {});
          notifyTestingInboxOfHeldEmail({
            communicationId: comm.id,
            to,
            subject,
            deliveryStatus: 'failed',
            errorMessage: String(sendErr?.message || 'send failed'),
            templateType: resolvedTemplateType,
            agencyId,
            bodyPreview: outboundHtml || outboundText || null
          }).catch(() => {});
        } catch {
          /* best effort */
        }
      }
      throw sendErr;
    }

    if (comm?.id) {
      try {
        const { default: CommunicationLoggingService } = await import('./communicationLogging.service.js');
        await CommunicationLoggingService.markAsSent(
          comm.id,
          sendResult?.id || null,
          { threadId: sendResult?.threadId || null, source, ...(sendResult?.relay ? { relay: sendResult.relay, internetMessageId: sendResult.internetMessageId } : {}), ...redirectMeta }
        );
      } catch (logErr) {
        console.warn('[EmailService] markAsSent failed', logErr?.message || logErr);
      }
    }

    return {
      ...sendResult,
      communicationId: comm?.id || null,
      redirected: !!redirectedPreview.redirected,
      originalTo: redirectedPreview.originalTo || null
    };
  }
}

export default EmailService;
