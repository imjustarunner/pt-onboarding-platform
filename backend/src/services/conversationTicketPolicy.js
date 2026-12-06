const alias = value => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) throw new Error('Invalid conversation ticket SQL alias');
  return value;
};

// Historical Create Ticket attached app work to an email's mirror column. That
// one legacy case is related work, not the owner of its email. Preserve every
// other existing canonical and nonemail interpretation until explicitly migrated.
export const isLegacyEmailAppTicket = (conversation, ticket) => conversation?.channel === 'email'
  && ticket?.source_channel === 'app';

export function authoritativeConversationTicketSql(conversationAlias = 'c', ticketAlias = 't') {
  return `NOT (${alias(conversationAlias)}.channel <=> 'email' AND ${alias(ticketAlias)}.source_channel <=> 'app')`;
}

export function legacyEmailAppTicketSql(conversationAlias = 'c') {
  const c = alias(conversationAlias);
  return `(${c}.channel='email' AND EXISTS (SELECT 1 FROM support_tickets related_ticket
    WHERE related_ticket.id=${c}.support_ticket_id AND related_ticket.agency_id <=> ${c}.agency_id
      AND related_ticket.source_channel='app'))`;
}

export function conversationTicketRelationshipSql(conversationAlias = 'c') {
  return `CASE WHEN ${legacyEmailAppTicketSql(conversationAlias)} THEN 'related_followup' ELSE NULL END`;
}
