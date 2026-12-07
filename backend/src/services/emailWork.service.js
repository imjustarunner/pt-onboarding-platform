import pool from '../config/database.js';
import { requireConversationAccess } from './communicationAccess.service.js';
import { resolveCommunicationResourcePrincipal } from './communicationResourcePrincipal.service.js';
import { resolveConversationEmailTicket } from './conversationTicketAssociation.service.js';
import { resolveSupportTicketEmailThread } from './supportTicketEmail.service.js';
import { canWorkDepartmentTicket, ticketDepartmentKeys } from './supportTicketDepartmentAccess.service.js';
import { listEligibleTicketAssignees, recordTicketAssignment } from './ticketAssignment.service.js';
import { recordExplicitAssignment } from './communicationRoutingProvenance.service.js';
import { EMAIL_WORK_STATUSES, TICKET_EMAIL_WORK_STATUSES, activityId, emailWorkRevision, emailWorkStatus, ticketStatusForEmailWork } from './emailWorkPolicy.js';
import { isCommunicationReviewerRole } from '../utils/communicationReviewerPolicy.js';

const managers = new Set(['admin', 'support', 'super_admin']);
const id = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const fail = (message, status = 409, code = 'EMAIL_WORK_STALE') => Object.assign(new Error(message), { status, code });
const stale = () => fail('This email changed. Refresh the conversation before updating its work.');
const sortedRow = row => row ? Object.fromEntries(Object.keys(row).sort().map(key => [key, row[key]])) : null;
function permissionSnapshot({ conversation, ticket, mailbox, routing }) {
  // These are the resource facts used by the preflight access checks. Include
  // the complete canonical audience and mailbox rows so a changed topic,
  // clinical association, private owner or sender identity cannot inherit an
  // authorization decision made for the old resource.
  return JSON.stringify({
    conversation: ['id','agency_id','inbox_id','channel','support_ticket_id','owner_user_id',
      'is_unknown_sender','external_thread_id'].map(key => conversation[key] ?? null),
    ticket: sortedRow(ticket), mailbox: sortedRow(mailbox), routing: sortedRow(routing)
  });
}

async function ticketAccess(user, ticket, database) {
  // Reuse the exact ticket audience (department, clinical scope, private requester
  // restrictions and platform support) instead of inventing an inbox shortcut.
  const { authorizeSupportTicketConversation } = await import('../controllers/supportTickets.controller.js');
  const access = await authorizeSupportTicketConversation({ user }, ticket);
  if (access.peopleOperationsRequesterOnly || access.restrictToOwnTicket || !managers.has(user.role)) return false;
  const keys = await ticketDepartmentKeys(ticket, database);
  return !keys.length || await canWorkDepartmentTicket({ ticket, userId: user.id, departmentKeys: keys, db: database });
}

function dependencies(overrides) {
  return { database: pool, authorize: requireConversationAccess, principal: resolveCommunicationResourcePrincipal,
    resolveTicket: resolveConversationEmailTicket, canonicalTicket: resolveSupportTicketEmailThread,
    ticketAccess, assignees: listEligibleTicketAssignees, recordTicketAssignment, recordExplicitAssignment,
    ...overrides };
}

async function loadWork(conversationId, user, database, deps, lock = false, preflight = null) {
  // Existing access helpers use the shared pool internally. They must finish
  // before a command checks out its transaction connection, otherwise a pool
  // full of work commands can each wait forever for a second connection.
  if (lock && !preflight) throw new Error('Email work mutations require an authorization preflight.');
  const authorized = preflight?.authorized || await deps.authorize(user, conversationId);
  if (authorized.channel !== 'email') throw fail('Email work is available for email conversations.', 404, 'EMAIL_WORK_UNAVAILABLE');
  const principal = preflight?.principal || (await deps.principal(user, authorized.agency_id)).principal;
  let conversation = authorized;
  let ticket = await deps.resolveTicket(conversation, database);
  if (ticket) {
    // The canonical ticket lock precedes its projection lock, as in intake.
    [[ticket]] = await database.execute(`SELECT * FROM support_tickets WHERE id=? AND agency_id=?${lock ? ' FOR UPDATE' : ''}`,
      [ticket.id, authorized.agency_id]);
    if (!ticket) throw stale();
    const canonical = await deps.canonicalTicket(ticket, database);
    if (Number(canonical.canonicalTicketId) !== Number(ticket.id)) throw fail('Open the current email conversation to manage its work.', 409, 'EMAIL_WORK_CANONICAL');
  }
  // Do not lock an inbox through this join. Native intake locks inbox then
  // conversation; locking a joined inbox after its conversation would invert it.
  [[conversation]] = await database.execute(`SELECT c.*${lock ? '' : ',i.kind AS inbox_kind,i.owner_user_id AS inbox_owner_user_id'}
    FROM communication_conversations c${lock ? '' : ' LEFT JOIN communication_inboxes i ON i.id=c.inbox_id AND i.agency_id=c.agency_id'}
    WHERE c.id=? AND c.agency_id=?${lock ? ' FOR UPDATE' : ''}`, [conversationId, authorized.agency_id]);
  if (!conversation || conversation.channel !== 'email' || Number(conversation.inbox_id || 0) !== Number(authorized.inbox_id || 0)
    || Number(conversation.support_ticket_id || 0) !== Number(authorized.support_ticket_id || 0)) throw stale();
  const [[mailbox]] = await database.execute('SELECT * FROM communication_inboxes WHERE id=? AND agency_id=?',
    [conversation.inbox_id, conversation.agency_id]);
  const [[routing]] = await database.execute(`SELECT source,needs_review,review_reason FROM communication_routing_assignments
    WHERE agency_id=? AND conversation_id=?`, [conversation.agency_id, conversation.id]);
  if ((Number(conversation.is_unknown_sender) || Number(routing?.needs_review)) && !isCommunicationReviewerRole(principal.role)) {
    throw fail('Email conversation not found.', 404, 'EMAIL_WORK_UNAVAILABLE');
  }
  const permissions = permissionSnapshot({ conversation, ticket, mailbox, routing });
  if (preflight && permissions !== preflight.permissionSnapshot) throw stale();
  const [[latest]] = await database.execute(ticket
    ? `SELECT id FROM support_ticket_messages WHERE ticket_id=? AND COALESCE(is_deleted,0)=0 ORDER BY id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`
    : `SELECT id FROM communication_messages WHERE conversation_id=? AND COALESCE(send_status,'sent') NOT IN ('cancelled','preparing') ORDER BY id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
  [ticket?.id || conversation.id]);
  const latestActivityId = activityId(latest?.id ?? 0);
  if (latestActivityId === null) throw fail('Email activity could not be verified.', 503, 'EMAIL_WORK_UNAVAILABLE');
  const ownerUserId = id(ticket ? ticket.claimed_by_user_id : conversation.owner_user_id);
  const manager = managers.has(principal.role);
  const privateMailbox = authorized.inbox_kind === 'personal' || conversation.inbox_kind === 'personal' || !!authorized.inbox_owner_user_id || !!conversation.inbox_owner_user_id;
  const ownsMailbox = privateMailbox && Number(authorized.inbox_owner_user_id || conversation.inbox_owner_user_id) === Number(principal.id);
  if (privateMailbox && (!ownsMailbox || (mailbox?.owner_user_id && Number(mailbox.owner_user_id) !== Number(principal.id)))) {
    throw fail('Email conversation not found.', 404, 'EMAIL_WORK_UNAVAILABLE');
  }
  const ticketCanWork = ticket ? preflight?.ticketCanWork ?? await deps.ticketAccess(principal, ticket, database) : false;
  const canWork = !Number(conversation.is_unknown_sender) && (ticket ? ticketCanWork
    : manager || ownsMailbox || ownerUserId === Number(principal.id));
  const status = emailWorkStatus(ticket?.status ?? conversation.status);
  const [[review]] = await database.execute(`SELECT CAST(activity_id AS CHAR) AS activity_id,reviewed_at FROM communication_work_reviews
    WHERE agency_id=? AND conversation_id=? AND user_id=?`, [conversation.agency_id, conversation.id, principal.id]);
  return { conversation, ticket, principal, authorized, permissionSnapshot: permissions, ticketCanWork, work: {
    conversationId: Number(conversation.id), ticketId: ticket ? Number(ticket.id) : null,
    ownerUserId, status, activityId: latestActivityId,
    allowedStatuses: ticket ? TICKET_EMAIL_WORK_STATUSES : EMAIL_WORK_STATUSES,
    revision: emailWorkRevision({ conversation, ticket, latestActivityId }),
    canClaim: canWork && !ownerUserId && status !== 'resolved' && !privateMailbox,
    canAssign: canWork && manager && !privateMailbox,
    canResolve: canWork && (!ticket || !ownerUserId || ownerUserId === Number(principal.id) || ['admin','super_admin'].includes(principal.role)),
    canReview: manager && !privateMailbox && !Number(conversation.is_unknown_sender) && (!ticket || canWork),
    review: { reviewedAt: review?.reviewed_at || null,
      isCurrent: !!review && BigInt(review.activity_id) >= BigInt(latestActivityId) },
    routing: routing ? { source: routing.source, needsReview: !!routing.needs_review, reason: routing.review_reason || null } : null
  } };
}

async function eligibleAssignees(state, database, deps) {
  if (!state.work.canAssign) return [];
  const candidates = await deps.assignees(state.conversation.agency_id, database);
  const result = [];
  for (const candidate of candidates) {
    try {
      const { principal } = await deps.principal({ ...candidate, id: candidate.id }, state.conversation.agency_id);
      if (!managers.has(principal.role)) continue;
      await deps.authorize(principal, state.conversation.id);
      if (state.ticket && !await deps.ticketAccess(principal, state.ticket, database)) continue;
      result.push({ id: Number(candidate.id), name: [candidate.first_name, candidate.last_name].filter(Boolean).join(' ') || 'Team member' });
    } catch (error) {
      if (![403,404].includes(error.status)) throw error;
    }
  }
  return result;
}

export async function getEmailWorkState({ conversationId, user }, overrides = {}) {
  if (!id(conversationId) || !id(user?.id)) throw fail('Email conversation not found.', 404, 'EMAIL_WORK_UNAVAILABLE');
  const deps = dependencies(overrides);
  const state = await loadWork(conversationId, user, deps.database, deps);
  return { work: state.work, assignees: await eligibleAssignees(state, deps.database, deps) };
}

export async function changeEmailWork({ conversationId, user, action, ownerUserId = null, status,
  expectedRevision, expectedActivityId }, overrides = {}) {
  if (!id(conversationId) || !id(user?.id)) throw fail('Email conversation not found.', 404, 'EMAIL_WORK_UNAVAILABLE');
  if (!['claim','assign','status','review'].includes(action)) throw fail('Choose an email work action.', 400, 'EMAIL_WORK_INVALID');
  if (!/^[a-f0-9]{64}$/.test(String(expectedRevision || ''))) throw stale();
  if (action === 'status' && !EMAIL_WORK_STATUSES.includes(status)) throw fail('Choose an email work status.', 400, 'EMAIL_WORK_INVALID');
  if (action === 'assign' && ownerUserId !== null && !id(ownerUserId)) throw fail('Choose an available team member.', 400, 'EMAIL_WORK_INVALID');
  const deps = dependencies(overrides);
  const preflight = await loadWork(conversationId, user, deps.database, deps);
  if (process.env.CONVERSA_EMAIL_WORK_WRITE_HOLD === 'true') {
    throw fail('Email work updates are temporarily paused. Refresh before retrying.', 503, 'EMAIL_WORK_PAUSED');
  }
  // A candidate's eligibility uses the same exact mailbox/ticket audience as
  // the actor. Keep these pooled policy calls outside the transaction too.
  const assignees = action === 'assign' && ownerUserId !== null && Number(ownerUserId) !== Number(preflight.principal.id)
    ? await eligibleAssignees(preflight, deps.database, deps) : [];
  const db = await deps.database.getConnection();
  try {
    await db.beginTransaction();
    const state = await loadWork(conversationId, user, db, deps, true, preflight);
    const { conversation, ticket, principal, work } = state;
    if (work.revision !== expectedRevision) throw stale();
    if (action === 'status' && !work.allowedStatuses.includes(status)) throw fail('Choose a supported status for this email.', 400, 'EMAIL_WORK_INVALID');
    if (['review','status'].includes(action) && activityId(expectedActivityId) !== work.activityId) throw stale();
    if (!work[{ claim:'canClaim', assign:'canAssign', status:'canResolve', review:'canReview' }[action]]) {
      throw fail('Your current access or this email’s ownership does not allow that action.', 403, 'EMAIL_WORK_FORBIDDEN');
    }
    let nextOwner = work.ownerUserId, nextStatus = work.status;
    if (action === 'assign' || action === 'claim') {
      nextOwner = action === 'claim' ? Number(principal.id) : id(ownerUserId);
      if (nextOwner && nextOwner !== Number(principal.id) && !assignees.some(row => row.id === nextOwner)) {
        throw fail('Choose an active, authorized team member for this mailbox.', 400, 'EMAIL_WORK_INVALID_ASSIGNEE');
      }
      if (ticket) {
        await db.execute(`UPDATE support_tickets SET claimed_by_user_id=?,claimed_at=CASE WHEN ? IS NULL THEN NULL ELSE CURRENT_TIMESTAMP END WHERE id=? AND agency_id=?`,
          [nextOwner, nextOwner, ticket.id, conversation.agency_id]);
        await deps.recordTicketAssignment({ ticketId: ticket.id, agencyId: conversation.agency_id, actorUserId: principal.id,
          assigneeUserId: nextOwner, previousUserId: work.ownerUserId, kind: action === 'claim' ? 'claimed' : nextOwner ? 'assigned' : 'unassigned', reason: 'Email work ownership' }, db);
      }
      await db.execute('UPDATE communication_conversations SET owner_user_id=? WHERE id=? AND agency_id=?', [nextOwner, conversation.id, conversation.agency_id]);
      if (!ticket) await deps.recordExplicitAssignment({ database: db, conversationId: conversation.id,
        agencyId: conversation.agency_id, ownerUserId: nextOwner, previousOwnerUserId: work.ownerUserId, actorUserId: principal.id });
    } else if (action === 'status') {
      nextStatus = status;
      if (ticket) await db.execute('UPDATE support_tickets SET status=?,close_on_read=0 WHERE id=? AND agency_id=?',
        [ticketStatusForEmailWork(status), ticket.id, conversation.agency_id]);
      await db.execute('UPDATE communication_conversations SET status=?,archived_at=NULL WHERE id=? AND agency_id=?', [status, conversation.id, conversation.agency_id]);
    } else {
      await db.execute(`INSERT INTO communication_work_reviews (agency_id,conversation_id,user_id,activity_id,reviewed_at)
        VALUES (?,?,?,?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE
        reviewed_at=IF(VALUES(activity_id)>=activity_id,VALUES(reviewed_at),reviewed_at),activity_id=GREATEST(activity_id,VALUES(activity_id))`,
      [conversation.agency_id, conversation.id, principal.id, work.activityId]);
    }
    await db.execute(`INSERT INTO communication_work_events (agency_id,conversation_id,ticket_id,actor_user_id,action,
      prior_status,next_status,prior_owner_user_id,next_owner_user_id,activity_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [conversation.agency_id,conversation.id,ticket?.id || null,principal.id,action,work.status,nextStatus,work.ownerUserId,nextOwner,work.activityId]);
    // Review and work commands never write a personal read receipt.
    await db.commit();
  } catch (error) { await db.rollback(); throw error; } finally { db.release(); }
  return getEmailWorkState({ conversationId, user }, overrides);
}
