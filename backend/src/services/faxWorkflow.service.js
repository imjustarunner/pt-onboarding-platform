import { encryptChatText } from './chatEncryption.service.js';
import { get, update, audit } from './auricwell/repository.js';
import { owningAgency } from './auricwell/sharedPatients.js';
import { linkedStaffMessagingContext } from './auricwell/clientMessaging.js';
import { staffIdentity } from './auricwell/sharedProviders.js';
import { requireFaxSupport } from './auricwell/faxPolicy.js';

const fail = (message, status = 409) => Object.assign(new Error(message), { status, safe: true });

// Called with the practice lock held, in the same transaction as the fax receipt.
// Automated ingestion has no human ticket creator or notification actor.
export async function ensureFaxTicket(ctx, record, db) {
  if (record.data.direction !== 'received') return record;
  const agencyId = await owningAgency(ctx, db);
  const [[existing]] = await db.execute('SELECT ticket_id FROM inbound_fax_tickets WHERE fax_record_id=? AND agency_id=?', [record.id, agencyId]);
  if (existing) return record;
  const enc = encryptChatText('An inbound fax needs staff review. Open Agency texts and faxes in Communications Hub to review the original, then create a client with referral attribution or link this ticket to an existing client.');
  const [ticket] = await db.execute(`INSERT INTO support_tickets
    (school_organization_id,agency_id,created_by_user_id,created_by_source_key,source_channel,subject,question,
     status,priority,target_scope,topic,question_ciphertext,question_iv,question_auth_tag,question_encryption_key_id)
    VALUES (?,?,NULL,'inbound_fax','fax','Incoming fax',NULL,'open','medium','tenant','general',?,?,?,?)`,
  [agencyId, agencyId, enc.ciphertextB64, enc.ivB64, enc.authTagB64, enc.keyId]);
  await db.execute('INSERT INTO inbound_fax_tickets (fax_record_id,practice_id,agency_id,ticket_id) VALUES (?,?,?,?)',
    [record.id, ctx.practiceId, agencyId, ticket.insertId]);
  await db.execute(`INSERT INTO notifications
    (type,severity,title,message,user_id,agency_id,related_entity_type,related_entity_id,actor_user_id,actor_source)
    SELECT DISTINCT 'support_ticket_created','info','Incoming fax',?,u.id,?,'support_ticket',?,NULL,'notifyre_fax'
    FROM users u JOIN user_agencies ua ON ua.user_id=u.id
    WHERE ua.agency_id=? AND ua.is_active=TRUE AND COALESCE(u.is_active,1)=1 AND COALESCE(u.is_archived,0)=0
    AND UPPER(COALESCE(u.status,'')) NOT IN ('TERMINATED','TERMINATED_PENDING','ARCHIVED','INACTIVE_EMPLOYEE')
    AND u.role IN ('admin','support','clinical_practice_assistant')`,
  [`Ticket #${ticket.insertId} needs fax review. Open the ticket to review and claim it.`, agencyId, ticket.insertId, agencyId]);
  await audit(ctx, 'fax.support_ticket_created', record.id, { ticketId: ticket.insertId }, db);
  return update(ctx, record, { ...record.data, supportTicketId: ticket.insertId }, db);
}

// Every draft from the same fax locks this row before creating a chart.
export async function lockFaxIntakeSource(source, agencyId, userId, db) {
  const ctx = await linkedStaffMessagingContext(source.practiceId, source.accountId, db);
  requireFaxSupport(ctx);
  const identity = await staffIdentity(ctx, ctx.accountId, db);
  if (!identity?.active || identity.userId !== Number(userId) || await owningAgency(ctx, db) !== Number(agencyId))
    throw fail('The received fax is not accessible in this agency.', 403);
  const [[link]] = await db.execute(`SELECT f.*,t.client_id AS ticket_client_id FROM inbound_fax_tickets f
    JOIN support_tickets t ON t.id=f.ticket_id AND t.agency_id=f.agency_id
    WHERE f.fax_record_id=? AND f.practice_id=? AND f.agency_id=? FOR UPDATE`, [source.faxId, ctx.practiceId, agencyId]);
  if (!link) throw fail('The received fax support ticket is unavailable.');
  if (link.ticket_client_id && Number(link.ticket_client_id) !== Number(link.client_id))
    throw fail('This fax ticket is already linked to a client. Review that client before creating another.');
  const record = await get(ctx, 'fax', source.faxId, db, true);
  if (record.data.direction !== 'received') throw fail('Only received faxes can create clients.');
  return { ctx, record, link };
}

export async function completeFaxIntakeSource(locked, clientId, documentId, entryId, db) {
  const { ctx, record, link } = locked;
  await db.execute('UPDATE inbound_fax_tickets SET client_id=? WHERE fax_record_id=?', [clientId, record.id]);
  await db.execute('UPDATE support_tickets SET client_id=? WHERE id=? AND agency_id=?', [clientId, link.ticket_id, link.agency_id]);
  await update(ctx, record, { ...record.data, clientId, phiDocumentId: documentId, referralEntryId: entryId,
    reviewedAt: new Date().toISOString(), reviewedBy: ctx.accountId }, db);
  await audit(ctx, 'fax.client_created', record.id, { clientId, documentId, entryId, ticketId: link.ticket_id }, db);
}
