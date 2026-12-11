import Notification from '../../models/Notification.model.js';
import {
  cardReviewTeam
} from './scope.js';

// The caller holds the profile row lock. Card data never enters the ticket desk.
export async function syncReviewTicket(db, profile, progress, teamFor = cardReviewTeam) {
  const key = [profile.agency_id, profile.id, progress.cycle_hash];
  // A changed policy cannot be approved from a ticket for a previous cycle.
  await db.execute(`UPDATE support_tickets t JOIN insurance_card_review_receipts r ON r.ticket_id=t.id AND r.agency_id=t.agency_id
    SET t.status='closed' WHERE r.agency_id=? AND r.profile_id=? AND r.cycle_hash<>? AND t.status<>'closed'`, key);
  const [
    [receipt]
  ] = await db.execute(
    'SELECT ticket_id FROM insurance_card_review_receipts WHERE agency_id=? AND profile_id=? AND cycle_hash=?', key);
  if (receipt) {
    const status = ['complete', 'waived', 'not_required'].includes(progress.state) ? 'closed' : 'open';
    await db.execute('UPDATE support_tickets SET status=? WHERE id=? AND agency_id=? AND status<>?',
      [status, receipt.ticket_id, profile.agency_id, status]);
    return receipt.ticket_id;
  }
  if (progress.state !== 'review') return null;
  const team = await teamFor(profile.agency_id, db);
  // Stable distribution among the practice's current eligible reviewers.
  const assignee = team.length ? team[(Number(profile.id) - 1) % team.length] : null;
  const [ticket] = await db.execute(`INSERT INTO support_tickets
    (school_organization_id,agency_id,created_by_user_id,created_by_source_key,subject,question,status,target_scope,claimed_by_user_id,claimed_at)
    VALUES (?,?,NULL,'insurance_card_review','Insurance card review','Open the linked review in Billing Workspace.','open','tenant',?,IF(? IS NULL,NULL,UTC_TIMESTAMP()))`,
    [profile.agency_id, profile.agency_id, assignee?.id || null, assignee?.id || null]);
  await db.execute('INSERT INTO insurance_card_review_receipts(agency_id,profile_id,cycle_hash,ticket_id) VALUES(?,?,?,?)',
    [...key, ticket.insertId]);
  if (assignee) {
    await Notification.create({
      type: 'support_ticket_created',
      severity: 'info',
      title: 'Insurance card review',
      message: 'A card submission is ready for the designated review team.',
      userId: assignee.id,
      agencyId: profile.agency_id,
      relatedEntityType: 'support_ticket',
      relatedEntityId: ticket.insertId,
      actorSource: 'insurance_card_review'
    }, db);
  }
  return ticket.insertId;
}