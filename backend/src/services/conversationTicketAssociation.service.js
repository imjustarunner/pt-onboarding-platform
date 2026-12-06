const associationError = (message, status = 409) => Object.assign(new Error(message), {
  status, code: 'CONVERSATION_TICKET_ASSOCIATION'
});
const positiveId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const ticketSummary = ticket => Object.fromEntries([
  'id', 'agency_id', 'school_organization_id', 'client_id', 'subject', 'status', 'priority',
  'source_channel', 'claimed_by_user_id', 'claimed_at'
].filter(key => Object.hasOwn(ticket, key)).map(key => [key, ticket[key]]));

// An app follow-up is related work. Only the existing email/public-web ticket
// contract owns email transport, encrypted ticket history, status and claimant.
export const isEmailWorkTicket = ticket => !!ticket && ['email', 'public_web'].includes(ticket.source_channel)
  && ticket.created_by_source_key !== 'office_kiosk_support';

export async function resolveConversationEmailTicket(conversation, database) {
  if (conversation?.channel !== 'email' || !conversation.support_ticket_id) return null;
  const [[ticket]] = await database.execute(`SELECT id,agency_id,source_channel,created_by_source_key
    FROM support_tickets WHERE id=? AND agency_id <=> ? LIMIT 1`,
  [conversation.support_ticket_id, conversation.agency_id ?? null]);
  if (!ticket) throw associationError('The linked ticket is unavailable. Reload the conversation before replying.');
  if (isEmailWorkTicket(ticket)) return ticket;
  if (isLegacyEmailAppTicket(conversation, ticket)) return null;
  throw associationError('This ticket association requires review before email can be sent.');
}

/**
 * Preserve the existing nonemail ticket action, or return an existing link on
 * retry. Email threads already are work items and do not need an extra ticket.
 * The conversation row lock serializes retries and simultaneous browser tabs.
 * Every write uses the same connection and transaction; a link failure rolls back
 * the new ticket as well. Existing canonical/legacy associations remain intact.
 * Callers must first authorize the actor against this conversation.
 */
export async function ensureConversationFollowupTicket(conversationId,
  { userId, schoolOrganizationId, subject, question, clientId, priority } = {}, { database } = {}) {
  if (!positiveId(conversationId) || !positiveId(userId)) {
    throw associationError('A conversation and acting user are required.', 400);
  }
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    const [[conversation]] = await db.execute('SELECT * FROM communication_conversations WHERE id=? FOR UPDATE', [conversationId]);
    if (!conversation) throw associationError('Conversation not found.', 404);

    if (conversation.support_ticket_id) {
      const [[ticket]] = await db.execute('SELECT * FROM support_tickets WHERE id=? AND agency_id <=> ? FOR UPDATE',
        [conversation.support_ticket_id, conversation.agency_id ?? null]);
      if (!ticket) throw associationError('The existing ticket association needs review. No new ticket was created.');
      await db.commit();
      return { ticket: ticketSummary(ticket), created: false, relationship: isEmailWorkTicket(ticket) ? 'email_workflow' : 'related_followup' };
    }

    const [links] = await db.execute('SELECT * FROM communication_links WHERE conversation_id=? ORDER BY id', [conversationId]);
    const linkedTicketIds = [...new Set(links.filter(link => link.entity_type === 'ticket')
      .map(link => Number(link.entity_id)))];
    if (linkedTicketIds.length > 1) {
      throw associationError('Multiple tickets are already linked. Review their relationships before creating another.');
    }
    if (linkedTicketIds.length === 1) {
      const [[ticket]] = await db.execute('SELECT * FROM support_tickets WHERE id=? AND agency_id <=> ? FOR UPDATE',
        [linkedTicketIds[0], conversation.agency_id ?? null]);
      if (!ticket) throw associationError('The existing ticket association needs review. No new ticket was created.');
      await db.commit();
      return { ticket: ticketSummary(ticket), created: false, relationship: 'related_followup' };
    }

    if (conversation.channel === 'email') {
      throw associationError('Assign or manage this email conversation in the inbox. A separate ticket is not required.');
    }

    if (!positiveId(conversation.agency_id)) {
      throw associationError('A tenant-scoped conversation is required to create this follow-up.', 400);
    }
    const schoolId = Number(schoolOrganizationId || links.find(link => link.entity_type === 'school')?.entity_id);
    if (!positiveId(schoolId)) throw associationError('schoolOrganizationId is required (attach a school first or pass one).', 400);
    const [[school]] = await db.execute(`SELECT s.id FROM agencies s
      WHERE s.id=? AND s.organization_type='school' AND (
        s.id=? OR s.parent_agency_id=?
        OR EXISTS (SELECT 1 FROM agency_schools a WHERE a.school_organization_id=s.id AND a.agency_id=? AND a.is_active=1)
        OR EXISTS (SELECT 1 FROM organization_affiliations a WHERE a.organization_id=s.id AND a.agency_id=? AND a.is_active=1)
      ) LIMIT 1`, [schoolId, conversation.agency_id, conversation.agency_id, conversation.agency_id, conversation.agency_id]);
    if (!school) throw associationError('The school is not available in this conversation’s organization.', 400);
    const rawClientId = clientId || links.find(link => link.entity_type === 'client')?.entity_id;
    const cid = rawClientId == null ? null : Number(rawClientId);
    if (cid != null) {
      if (!positiveId(cid)) throw associationError('A valid client association is required.', 400);
      const [[client]] = await db.execute(`SELECT id FROM clients c WHERE c.id=? AND (c.agency_id=?
        OR EXISTS (SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1)) LIMIT 1`,
      [cid, conversation.agency_id, conversation.agency_id]);
      if (!client) throw associationError('The client is not available in this conversation’s organization.', 400);
    }
    const text = String(question || '').trim() || [
      `Created from Communications Inbox conversation #${conversation.id}`,
      conversation.subject ? `Subject: ${conversation.subject}` : null,
      conversation.last_message_preview || null
    ].filter(Boolean).join('\n\n');
    const title = String(subject || conversation.subject || 'Inbox follow-up').trim().slice(0, 255);
    const selectedPriority = String(priority || '').toLowerCase();
    const pri = ['low', 'medium', 'high'].includes(selectedPriority) ? selectedPriority : 'medium';
    const [inserted] = await db.execute(`INSERT INTO support_tickets
      (school_organization_id,agency_id,client_id,subject,question,status,priority,
        source_channel,created_by_user_id,created_at,updated_at)
      VALUES (?,?,?,?,?,'open',?,'app',?,NOW(),NOW())`,
    [schoolId, conversation.agency_id, cid, title, text, pri, userId]);
    const ticketId = inserted.insertId;
    const upsertLink = (type, id, label) => db.execute(`INSERT INTO communication_links
      (conversation_id,entity_type,entity_id,label) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE label=COALESCE(VALUES(label),label)`, [conversation.id, type, id, label]);
    // Preserve the existing nonemail ticket workflow. Email creation was refused
    // above; it must never acquire an app ticket as its transport owner.
    const [associated] = await db.execute(`UPDATE communication_conversations SET support_ticket_id=?
      WHERE id=? AND support_ticket_id IS NULL`, [ticketId, conversation.id]);
    if (Number(associated.affectedRows) !== 1) throw associationError('The conversation association changed. Please reload.');
    await upsertLink('ticket', ticketId, title);
    if (cid) await upsertLink('client', cid, null);
    await upsertLink('school', schoolId, null);
    const [[ticket]] = await db.execute('SELECT * FROM support_tickets WHERE id=? AND agency_id <=> ? LIMIT 1', [ticketId, conversation.agency_id]);
    if (!ticket) throw associationError('The new follow-up could not be read back. Please retry.');
    await db.commit();
    return { ticket: ticketSummary(ticket), created: true, relationship: 'related_followup' };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}
import { isLegacyEmailAppTicket } from './conversationTicketPolicy.js';
