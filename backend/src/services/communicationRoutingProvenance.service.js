import { agencyAssignableProviderSql } from './clientAssignmentScope.service.js';
import { appointmentServiceKind } from '../utils/guardianCancellationScope.js';
import { serviceStatus, terminalProfile } from '../utils/clientServiceLifecycle.js';

const fail = (message, status = 409) => Object.assign(new Error(message), { status, code: 'COMMUNICATION_ROUTING_REVIEW_REQUIRED' });
const id = value => {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw fail('A valid communication routing context is required.', 400);
  return n;
};
const optionalId = value => value == null || value === '' || value === 0 ? null : id(value);
const equalId = (a, b) => (Number(a) || null) === (Number(b) || null);
const uniqueIds = values => [...new Set(values.map(Number).filter(value => Number.isSafeInteger(value) && value > 0))];
const parse = value => typeof value === 'string' ? JSON.parse(value) : value || {};

/** Decide the current care context without treating the historical sender as owner. */
export function currentFamilyRoutingCandidates({ client, agencyId, appointment = null, services = [], assignments = [] }) {
  if (!client || terminalProfile(client)) return { ids: [], reason: 'client_care_unavailable' };
  const aid = Number(agencyId);
  const context = parse(appointment?.learning_context_json);
  const selectedId = Number(context.serviceEnrollmentId) || null;
  const schoolId = Number(appointment?.school_organization_id) || null;
  const kind = appointment ? appointmentServiceKind(appointment, client) : null;
  const relevant = services.filter(service => Number(service.agency_id) === aid
    && (!selectedId || Number(service.id) === selectedId)
    && (!kind || service.service_kind === kind)
    && (!schoolId || Number(service.organization_id) === schoolId));
  if (services.length || selectedId) {
    const active = relevant.filter(service => serviceStatus(service) === 'active');
    if (!active.length) return { ids: [], reason: 'current_service_unavailable' };
    if (active.some(service => !Number(service.provider_user_id))) return { ids: [], reason: 'current_service_unassigned' };
    return { ids: uniqueIds(active.map(service => service.provider_user_id)), reason: null };
  }
  // Legacy ownership can be used only in the chart's exact owning agency.
  // An ended assignment prevents resurrection from the old provider_id column.
  if (Number(client.agency_id) !== aid || (kind && kind !== 'counseling')) return { ids: [], reason: 'current_service_unavailable' };
  const relevantAssignments = assignments.filter(row => !schoolId || Number(row.organization_id) === schoolId);
  const candidates = relevantAssignments.filter(row => Number(row.is_active) === 1).map(row => row.provider_user_id);
  if (Number(client.provider_id) && !assignments.some(row => equalId(row.provider_user_id, client.provider_id))
    && (!schoolId || Number(client.organization_id) === schoolId)) candidates.push(client.provider_id);
  return { ids: uniqueIds(candidates), reason: candidates.length ? null : 'current_provider_unassigned' };
}

async function currentEligibleProvider(database, { clientId, agencyId, appointmentId }) {
  // This is inside the inbound persistence transaction. Care-assignment writers
  // also lock the chart; lock current assignment rows before choosing a recipient.
  const [[client]] = await database.execute(`SELECT c.* FROM clients c JOIN agencies a ON a.id=?
    AND a.is_active=1 AND COALESCE(a.is_archived,0)=0
    WHERE c.id=? AND (c.agency_id=? OR EXISTS (SELECT 1 FROM client_agency_assignments ca
      WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1)) FOR UPDATE`, [agencyId, clientId, agencyId, agencyId]);
  if (!client) return { ownerUserId: null, reason: 'client_agency_unavailable' };
  let appointment = null;
  if (appointmentId) {
    const [[row]] = await database.execute(`SELECT a.business_type,a.learning_context_json,sl.school_organization_id
      FROM appointments a LEFT JOIN service_locations sl ON sl.id=a.service_location_id
      WHERE a.id=? AND a.agency_id=? AND EXISTS (SELECT 1 FROM appointment_participants p
        WHERE p.appointment_id=a.id AND p.client_id=?) FOR UPDATE`, [appointmentId, agencyId, clientId]);
    if (!row) return { ownerUserId: null, reason: 'appointment_context_unavailable' };
    appointment = row;
  }
  const [services] = await database.execute(`SELECT e.* FROM client_service_enrollments e
    WHERE e.client_id=? AND e.agency_id=? FOR UPDATE`, [clientId, agencyId]);
  const [assignments] = await database.execute(`SELECT p.* FROM client_provider_assignments p
    WHERE p.client_id=? AND (p.organization_id=? OR EXISTS (SELECT 1 FROM organization_affiliations oa
      WHERE oa.organization_id=p.organization_id AND oa.agency_id=? AND oa.is_active=1)) FOR UPDATE`, [clientId, agencyId, agencyId]);
  const selected = currentFamilyRoutingCandidates({ client, agencyId, appointment, services, assignments });
  if (!selected.ids.length) return { ownerUserId: null, reason: selected.reason || 'current_provider_unassigned' };
  // Multiple current assignments are a routing decision for support, even if one
  // assignee is absent/inactive. Do not silently move all work to the other one.
  if (selected.ids.length !== 1) return { ownerUserId: null, reason: 'multiple_current_providers' };
  const [[provider]] = await database.execute(`SELECT u.id FROM users u
    JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1
    LEFT JOIN provider_public_profiles profile ON profile.user_id=u.id
    WHERE u.id=? AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND u.terminated_at IS NULL
      AND LOWER(u.status) IN ('active','active_employee','ehr_only')
      AND (u.status_expires_at IS NULL OR u.status_expires_at>UTC_TIMESTAMP())
      AND ${agencyAssignableProviderSql()} FOR UPDATE`, [agencyId, selected.ids[0]]);
  return provider ? { ownerUserId: Number(provider.id), reason: null }
    : { ownerUserId: null, reason: 'current_provider_ineligible' };
}

async function lockedConversation(database, conversationId, agencyId) {
  const [[conversation]] = await database.execute(`SELECT c.id,c.agency_id,c.channel,c.owner_user_id,c.support_ticket_id
    FROM communication_conversations c
    WHERE c.id=? AND c.agency_id=? FOR UPDATE`, [conversationId, agencyId]);
  if (!conversation || conversation.channel !== 'email') throw fail('Email conversation not found.', 404);
  if (conversation.support_ticket_id) {
    // Native intake already holds this conversation. Never acquire a canonical
    // ticket lock here: canonical work takes ticket -> conversation, and a
    // locking join in the opposite order would deadlock competing commands.
    // The source classification is read-only; no canonical owner is changed.
    const [[ticket]] = await database.execute(`SELECT id,source_channel FROM support_tickets
      WHERE id=? AND agency_id=?`, [conversation.support_ticket_id, agencyId]);
    if (!ticket) throw fail('The existing ticket association needs review before this reply can be routed.');
    conversation.ticket_source_channel = ticket.source_channel;
  }
  return conversation;
}

async function lockedAssignment(database, conversationId, agencyId) {
  const [[row]] = await database.execute('SELECT * FROM communication_routing_assignments WHERE conversation_id=? FOR UPDATE', [conversationId]);
  if (row && Number(row.agency_id) !== agencyId) throw fail('Routing context does not match the conversation agency.');
  return row || null;
}

async function writeEvent(database, { conversationId, agencyId, clientId = null, action, oldOwner, newOwner,
  actorUserId = null, actorKind = 'family_reply_router', reason = null, sourceCommunicationId = null }) {
  await database.execute(`INSERT INTO communication_routing_events
    (conversation_id,agency_id,client_id,action,old_owner_user_id,new_owner_user_id,actor_user_id,actor_kind,reason,source_communication_id)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, [conversationId, agencyId, clientId, action, oldOwner || null, newOwner || null,
    actorUserId, actorKind, reason, sourceCommunicationId]);
}

/** Caller owns the transaction and has already authorized/updated the exact email. */
export async function recordExplicitAssignment({ database, conversationId, agencyId, ownerUserId, actorUserId, previousOwnerUserId }) {
  const cid = id(conversationId), aid = id(agencyId), uid = id(actorUserId), owner = optionalId(ownerUserId);
  if (previousOwnerUserId === undefined) throw fail('The previous assignment is required for the audit record.', 400);
  const previousOwner = optionalId(previousOwnerUserId);
  const conversation = await lockedConversation(database, cid, aid);
  if (!equalId(conversation.owner_user_id, owner)) throw fail('Assignment changed. Refresh the conversation before assigning it again.');
  const previous = await lockedAssignment(database, cid, aid);
  await database.execute(`INSERT INTO communication_routing_assignments
    (conversation_id,agency_id,source,owner_user_id,revision,needs_review) VALUES (?,?,'explicit_support',?,1,0)
    ON DUPLICATE KEY UPDATE source='explicit_support',owner_user_id=VALUES(owner_user_id),revision=revision+1,
      needs_review=0,review_reason=NULL,updated_at=UTC_TIMESTAMP(6)`, [cid, aid, owner]);
  await writeEvent(database, { conversationId: cid, agencyId: aid, clientId: previous?.client_id || null,
    action: 'explicit_assignment', oldOwner: previousOwner, newOwner: owner,
    actorUserId: uid, actorKind: 'user' });
}

/** Called only for a newly persisted, authenticated exact-family-notice reply. */
export async function reconcileFamilyConversationOwner({ database, conversationId, agencyId, clientId,
  appointmentId = null, sourceCommunicationId = null }) {
  const cid = id(conversationId), aid = id(agencyId), client = id(clientId);
  const appointment = optionalId(appointmentId), sourceId = optionalId(sourceCommunicationId);
  const conversation = await lockedConversation(database, cid, aid);
  const previous = await lockedAssignment(database, cid, aid);
  if (previous?.client_id && Number(previous.client_id) !== client) throw fail('The existing conversation has a different verified client context.');
  const [links] = await database.execute(`SELECT entity_id FROM communication_links
    WHERE conversation_id=? AND entity_type='client' FOR UPDATE`, [cid]);
  if (links.some(link => Number(link.entity_id) !== client)) throw fail('The existing conversation has an ambiguous client filing context.');
  const oldOwner = Number(conversation.owner_user_id) || null;
  let owner = oldOwner, source = previous?.source || (oldOwner ? 'legacy_unknown' : 'automatic_clinical');
  let reason = null;
  const canonicalTicket = Number(conversation.support_ticket_id) && conversation.ticket_source_channel !== 'app';
  if (canonicalTicket) {
    // Canonical ticket ownership already has its own explicit claim/audit path.
    // Do not add a second routing decision or an unresolvable clinical hold.
    source = 'explicit_support';
  } else if (source === 'explicit_support') {
    if (!equalId(previous.owner_user_id, oldOwner)) reason = 'ownership_changed_outside_workflow';
  } else if (source !== 'automatic_clinical' || (previous && !equalId(previous.owner_user_id, oldOwner))) {
    source = 'legacy_unknown';
    reason = 'unverified_existing_assignment';
  } else {
    const current = await currentEligibleProvider(database, { clientId: client, agencyId: aid, appointmentId: appointment });
    owner = current.ownerUserId;
    reason = current.reason;
    if (!equalId(owner, oldOwner)) {
      const [changed] = await database.execute(`UPDATE communication_conversations SET owner_user_id=?
        WHERE id=? AND agency_id=? AND owner_user_id <=> ?`, [owner, cid, aid, oldOwner]);
      if (changed.affectedRows !== 1) throw fail('Assignment changed while routing the family reply.');
    }
  }
  const needsReview = !!reason;
  const changed = !previous || !equalId(previous.owner_user_id, owner) || previous.source !== source
    || Number(previous.needs_review) !== Number(needsReview) || (previous.review_reason || null) !== reason;
  if (changed) {
    await database.execute(`INSERT INTO communication_routing_assignments
      (conversation_id,agency_id,client_id,source,owner_user_id,revision,needs_review,review_reason,source_communication_id)
      VALUES (?,?,?,?,?,1,?,?,?) ON DUPLICATE KEY UPDATE client_id=VALUES(client_id),source=VALUES(source),
        owner_user_id=VALUES(owner_user_id),revision=revision+1,needs_review=VALUES(needs_review),
        review_reason=VALUES(review_reason),source_communication_id=VALUES(source_communication_id),updated_at=UTC_TIMESTAMP(6)`,
    [cid, aid, client, source, owner, needsReview ? 1 : 0, reason, sourceId]);
    await writeEvent(database, { conversationId: cid, agencyId: aid, clientId: client,
      action: needsReview ? 'routing_review_required' : equalId(owner, oldOwner) ? 'routing_confirmed' : 'automatic_assignment',
      oldOwner, newOwner: owner, reason, sourceCommunicationId: sourceId });
  }
  return { ownerUserId: owner, source, needsReview, reviewReason: reason };
}
