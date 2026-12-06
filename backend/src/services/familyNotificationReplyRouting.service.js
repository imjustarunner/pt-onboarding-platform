import pool from '../config/database.js';
import { authenticatedFamilySender } from './familyEmailPolicy.js';
import { stripQuotedEmailTail } from '../utils/gmailMessageParse.shared.js';
import { replyMessageIds } from '../utils/emailThreading.js';
import { emailClientCandidates, linkConversationClients } from './clientConversationRecord.service.js';
import { persistInboundEmail } from './inboundEmailPersistence.service.js';
import { readGmailBodyHtml } from '../utils/gmailMessageParse.shared.js';
import { prepareInboundAttachments } from './communicationAttachments.service.js';

// The login method does not decide where a family's reply is delivered. Existing
// SSO charts and portal users share the agency's staffed Messages inbox.

export function createFamilyNotificationReplyRouter({ db = pool, candidates = emailClientCandidates,
  persist = persistInboundEmail, link = linkConversationClients,
  attachments = prepareInboundAttachments, html = readGmailBodyHtml } = {}) {
  return async function ingest(input) {
    const { fromEmail, inReplyTo, referencesHeader, messageId, gmailPayload } = input;
    // In-Reply-To names the direct parent. References supplies context only when
    // that header is absent; it must never replace an ordinary direct parent.
    const hasDirectParent = !!String(inReplyTo || '').trim();
    const directIds = replyMessageIds(inReplyTo);
    if (hasDirectParent && directIds.length !== 1) return { ingested: false };
    const ids = hasDirectParent ? directIds : replyMessageIds(null, referencesHeader);
    if (!messageId || !ids.length || !authenticatedFamilySender(gmailPayload?.headers || [], fromEmail)) return { ingested: false };
    // Only an actual sent family notification can establish a chart association.
    // A name, subject, Gmail thread or sender alone is never sufficient.
    const [rows] = await db.execute(`SELECT id,agency_id,client_id,recipient_address,metadata
      FROM user_communications WHERE channel='email' AND client_id IS NOT NULL
        AND delivery_status IN ('sent','delivered')
        AND (JSON_EXTRACT(metadata,'$.familyNotification') IS NOT NULL
          OR JSON_EXTRACT(metadata,'$.cancellationReceiptId') IS NOT NULL
          OR template_type IN ('session_change','session_cancellation','session_confirmation','session_reminder','school_session_notice'))
        AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.internetMessageId')) IN (${ids.map(() => '?').join(',')})
      ORDER BY id DESC LIMIT 20`, ids);
    const sender = String(fromEmail || '').trim().toLowerCase();
    const matching = rows.filter(row => String(row.recipient_address || '').trim().toLowerCase() === sender);
    // Multiple notices remain ambiguous even when they concern the same child.
    if (matching.length !== 1) return { ingested: false };
    const delivery = matching[0];
    if (!(await candidates(delivery.agency_id, [sender])).some(client => Number(client.id) === Number(delivery.client_id))) return { ingested: false };
    const metadata = typeof delivery.metadata === 'string' ? JSON.parse(delivery.metadata) : delivery.metadata;
    const appointmentId = Number(metadata.familyNotification?.appointmentId) || (metadata.appointmentIds?.length===1?Number(metadata.appointmentIds[0]):null);
    const [[inbox]] = await db.execute(`SELECT i.id FROM communication_inboxes i JOIN email_sender_identities s ON s.id=i.sender_identity_id
      WHERE i.agency_id=? AND s.agency_id=i.agency_id AND s.identity_key='messages' AND s.is_active=1 AND i.is_active=1 LIMIT 1`, [delivery.agency_id]);
    if (!inbox) throw new Error('Configure the agency Messages inbox before processing family replies.');
    const [[provider]] = appointmentId ? await db.execute(`SELECT a.provider_user_id AS id FROM appointments a
      JOIN appointment_participants p ON p.appointment_id=a.id AND p.client_id=?
      JOIN users u ON u.id=a.provider_user_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
        AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
      JOIN user_agencies ua ON ua.user_id=a.provider_user_id AND ua.agency_id=a.agency_id AND ua.is_active=1
      WHERE a.id=? AND a.agency_id=? LIMIT 1`, [delivery.client_id, appointmentId, delivery.agency_id]) : await db.execute(`SELECT c.provider_id AS id FROM clients c
        JOIN users u ON u.id=c.provider_id AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
          AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
        JOIN user_agencies ua ON ua.user_id=c.provider_id AND ua.agency_id=c.agency_id AND ua.is_active=1
        WHERE c.id=? AND c.agency_id=? LIMIT 1`,[delivery.client_id,delivery.agency_id]);
    const body=stripQuotedEmailTail(String(input.bodyText || ''),{minimumReplyLength:0}).trim();
    const result = await persist({ inboxId: inbox.id, agencyId: delivery.agency_id, deliveryId: messageId,
      ownerUserId: provider?.id || null, fromEmail, subject: input.subject,
      bodyText: body,
      bodyHtml: await html(gmailPayload, { gmail: input.gmail, gmailMessageId: input.gmailMessageId }),
      inReplyTo, referencesHeader,
      verifiedParentMessageId: hasDirectParent ? directIds[0] : metadata.internetMessageId,
      receivedAt: input.receivedAt || new Date(),
      attachments: await attachments({ gmail: input.gmail, gmailMessageId: input.gmailMessageId, payload: gmailPayload, inboxId: inbox.id }),
      to: (input.to || []).map(email => ({ email })), cc: (input.cc || []).map(email => ({ email })) });
    // Retry this projection even after an idempotent message receipt. A transient
    // failure must not label the original Gmail delivery as processed.
    if (result.conversationId) {
      await link(result.conversationId, [Number(delivery.client_id)]);
      // Authentication, exact notification and current chart relationship were
      // checked above. Publish this filing immediately instead of waiting for
      // the generic unknown-sender worker. Keep inbox/agency access unchanged.
      await db.execute(`UPDATE communication_conversations SET is_unknown_sender=0
        WHERE id=? AND agency_id=? AND inbox_id=?`, [result.conversationId,delivery.agency_id,inbox.id]);
    }
    // A direct authenticated response proves receipt of that exact cancellation
    // notice. Opens, automated responses and unrelated family mail do not.
    if(hasDirectParent && metadata.cancellationReceiptId && body) {
      await db.execute(`UPDATE cancellation_email_receipts SET confirmed_at=COALESCE(confirmed_at,UTC_TIMESTAMP())
        WHERE id=? AND agency_id=? AND client_id=? AND communication_id=? AND delivery_status='sent'`,
      [metadata.cancellationReceiptId,delivery.agency_id,delivery.client_id,delivery.id]);
      await db.execute(`UPDATE user_communications uc JOIN cancellation_email_receipts r
        ON r.communication_id=uc.id AND r.agency_id=uc.agency_id AND r.client_id=uc.client_id
        AND r.id=? AND r.delivery_status='sent' AND r.confirmed_at IS NOT NULL
        SET uc.metadata=JSON_SET(COALESCE(uc.metadata,JSON_OBJECT()),
        '$.cancellationReceiptConfirmedAt',DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-%dT%H:%i:%sZ'),
        '$.cancellationReceiptMethod','authenticated_email_reply') WHERE uc.id=? AND uc.agency_id=?`,[metadata.cancellationReceiptId,delivery.id,delivery.agency_id]);
    }
    return result;
  };
}
export const ingestFamilyNotificationReply = createFamilyNotificationReplyRouter();
