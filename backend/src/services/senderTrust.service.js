/**
 * Classify inbound email senders for unified inbox routing.
 * Known = an identity recorded in this tenant (including historical membership), plus
 * personal trust rows and agency contacts visible to the mailbox owner.
 * Personal / limited agency contacts do NOT make a sender known for other staff.
 */
import pool from '../config/database.js';
import UserCommunicationContact from '../models/UserCommunicationContact.model.js';
import { createHash } from 'node:crypto';

function normEmail(v) {
  return String(v || '').trim().toLowerCase();
}

const STAFF_ROLES = new Set([
  'admin', 'super_admin', 'support', 'staff', 'provider', 'provider_plus',
  'supervisor', 'clinical_practice_assistant', 'intern', 'intern_plus',
  'schedule_manager', 'facilitator'
]);

function trustFromUserRole(role) {
  const r = String(role || '').toLowerCase();
  if (r === 'school_staff') return 'school_staff';
  if (r === 'client_guardian') return 'guardian';
  if (r === 'client') return 'client';
  if (STAFF_ROLES.has(r)) return 'staff';
  return 'user';
}

export async function classifyInboundSender({
  agencyId,
  ownerUserId,
  fromEmail,
  now = new Date(),
  checkAvailability = true
}) {
  const email = normEmail(fromEmail);
  const aid = Number(agencyId || 0);
  const oid = Number(ownerUserId || 0);
  const result = {
    agencyId: aid,
    trust: 'unknown',
    isUnknownSender: true,
    blocked: null,
    linkedUserId: null,
    linkedClientId: null,
    linkedEntityType: null,
    linkedEntityId: null,
    displayName: null,
    visibleAfter: null,
    holdForAvailability: false
  };
  if (!email || !aid) return result;

  if (oid) {
    const blocked = await UserCommunicationContact.isBlocked({
      ownerUserId: oid,
      agencyId: aid,
      email
    });
    if (blocked) {
      return {
        ...result,
        trust: 'blocked',
        isUnknownSender: false,
        blocked,
        linkedUserId: blocked.linked_user_id || null,
        displayName: blocked.display_name || null
      };
    }
  }

  // A match in a different organization is not this tenant's known sender.
  // Guardian links are scoped to their enrolled client, not the first child.
  const [userRows] = await pool.execute(
    `SELECT u.id, u.first_name, u.last_name, u.role, u.is_archived,
            EXISTS (
              SELECT 1 FROM user_agencies ua
              WHERE ua.user_id = u.id AND ua.agency_id = ?
            ) AS in_agency
     FROM users u
     WHERE (LOWER(TRIM(COALESCE(u.email,''))) = ?
        OR LOWER(TRIM(COALESCE(u.work_email,''))) = ?
        OR LOWER(TRIM(COALESCE(u.personal_email,''))) = ?)
       AND (EXISTS (SELECT 1 FROM user_agencies ua WHERE ua.user_id=u.id AND ua.agency_id=?)
         OR EXISTS (SELECT 1 FROM client_guardians cg JOIN clients c ON c.id=cg.client_id
           WHERE cg.guardian_user_id=u.id AND cg.access_enabled=1 AND (c.agency_id=?
             OR EXISTS (SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))))
     ORDER BY in_agency DESC, (u.is_archived = TRUE) ASC, u.id ASC
     LIMIT 2`,
    [aid, email, email, email, aid, aid, aid]
  ).catch(() => [[]]);
  if (userRows.length > 1) return {...result,reason:'ambiguous_identity'};
  const appUser = userRows?.[0];
  if (appUser) {
    const trust = trustFromUserRole(appUser.role);
    result.trust = trust;
    result.isUnknownSender = false;
    result.linkedUserId = appUser.id;
    result.displayName =
      [appUser.first_name, appUser.last_name].filter(Boolean).join(' ') || email;
    result.linkedEntityType = trust === 'guardian' ? 'guardian' : 'user';
    result.linkedEntityId = appUser.id;
    if (trust === 'guardian') {
      const [gLink] = await pool.execute(
        `SELECT DISTINCT cg.client_id FROM client_guardians cg JOIN clients c ON c.id=cg.client_id
          WHERE cg.guardian_user_id=? AND cg.access_enabled=1 AND (c.agency_id=? OR EXISTS
            (SELECT 1 FROM client_agency_assignments ca WHERE ca.client_id=c.id AND ca.agency_id=? AND ca.is_active=1))
          ORDER BY cg.client_id LIMIT 2`,
        [appUser.id, aid, aid]
      ).catch(() => [[]]);
      result.linkedClientId = gLink.length === 1 ? gLink[0].client_id : null;
    }
  }

  if (result.trust === 'unknown') {
    const [scRows] = await pool.execute(
      `SELECT sc.id, sc.school_organization_id, sc.full_name, sc.email
       FROM school_contacts sc
       WHERE LOWER(TRIM(sc.email)) = ?
         AND (sc.school_organization_id=? OR EXISTS (SELECT 1 FROM organization_affiliations oa
           WHERE oa.organization_id=sc.school_organization_id AND oa.agency_id=? AND oa.is_active=1))
       LIMIT 2`,
      [email, aid, aid]
    ).catch(() => [[]]);
    if (scRows.length > 1) return {...result,reason:'ambiguous_identity'};
    if (scRows?.[0]) {
      result.trust = 'school_contact';
      result.isUnknownSender = false;
      result.displayName = scRows[0].full_name || email;
      result.linkedEntityType = 'school_contact';
      result.linkedEntityId = scRows[0].id;
    }
  }

  if(result.trust==='unknown'){
    const [groups]=await pool.execute('SELECT id,label FROM managed_workspace_groups WHERE agency_id=? AND LOWER(TRIM(email))=? LIMIT 1',[aid,email]);
    if(groups[0]){result.trust='staff';result.isUnknownSender=false;result.displayName=groups[0].label || email;result.linkedEntityType='managed_group';result.linkedEntityId=groups[0].id;}
  }
  if(result.trust==='unknown'){
    const [mailboxes]=await pool.execute('SELECT id,display_name FROM communication_inboxes WHERE agency_id=? AND is_active=1 AND LOWER(TRIM(from_email))=? LIMIT 1',[aid,email]);
    if(mailboxes[0]){result.trust='staff';result.isUnknownSender=false;result.displayName=mailboxes[0].display_name || email;result.linkedEntityType='app_mailbox';result.linkedEntityId=mailboxes[0].id;}
  }

  // ITSCO / tenant school-site Google Groups (russell@, north@, sabin@, …)
  if (result.trust === 'unknown') {
    const [siteRows] = await pool.execute(
      `SELECT sp.school_organization_id, sp.itsco_email, a.name AS school_name
       FROM school_profiles sp
       LEFT JOIN agencies a ON a.id = sp.school_organization_id
       WHERE LOWER(TRIM(COALESCE(sp.itsco_email,''))) = ?
         AND (sp.school_organization_id=? OR EXISTS (SELECT 1 FROM organization_affiliations oa
           WHERE oa.organization_id=sp.school_organization_id AND oa.agency_id=? AND oa.is_active=1))
       LIMIT 1`,
      [email, aid, aid]
    ).catch(() => [[]]);
    if (siteRows?.[0]) {
      result.trust = 'school_contact';
      result.isUnknownSender = false;
      result.displayName = siteRows[0].school_name
        ? `${siteRows[0].school_name} (site mailbox)`
        : email;
      result.linkedEntityType = 'school_site';
      result.linkedEntityId = siteRows[0].school_organization_id || null;
    }
  }

  // Agency sender identities + inbound routes (messages@, support@, schoolreply@, …)
  if (result.trust === 'unknown') {
    const [idRows] = await pool.execute(
      `SELECT esi.id, esi.from_email, esi.display_name, esi.identity_key
       FROM email_sender_identities esi
       WHERE esi.agency_id = ?
         AND esi.is_active = 1
         AND LOWER(TRIM(esi.from_email)) = ?
       LIMIT 1`,
      [aid, email]
    ).catch(() => [[]]);
    if (idRows?.[0]) {
      result.trust = 'staff';
      result.isUnknownSender = false;
      result.displayName = idRows[0].display_name || email;
      result.linkedEntityType = 'email_identity';
      result.linkedEntityId = idRows[0].id;
    }
  }
  if (result.trust === 'unknown') {
    const [routeRows] = await pool.execute(
      `SELECT r.id, r.email_address, esi.display_name, esi.id AS identity_id
       FROM email_inbound_routes r
       JOIN email_sender_identities esi ON esi.id = r.sender_identity_id
       WHERE esi.agency_id = ?
         AND r.is_active = 1
         AND esi.is_active = 1
         AND LOWER(TRIM(r.email_address)) = ?
       LIMIT 1`,
      [aid, email]
    ).catch(() => [[]]);
    if (routeRows?.[0]) {
      result.trust = 'school_contact';
      result.isUnknownSender = false;
      result.displayName = routeRows[0].display_name || email;
      result.linkedEntityType = 'inbound_route';
      result.linkedEntityId = routeRows[0].id;
    }
  }

  // A matching domain alone does not establish a known individual or mailbox.

  if (result.trust === 'unknown') {
    const [cRows] = await pool.execute(
      `SELECT id, initials, contact_email, agency_id
       FROM clients
       WHERE agency_id = ?
         AND LOWER(TRIM(COALESCE(contact_email,''))) = ?
       LIMIT 2`,
      [aid, email]
    ).catch(() => [[]]);
    if (cRows.length > 1) return {...result,reason:'ambiguous_identity'};
    if (cRows?.[0]) {
      result.trust = 'client';
      result.isUnknownSender = false;
      result.linkedClientId = cRows[0].id;
      result.displayName = cRows[0].initials || email;
      result.linkedEntityType = 'client';
      result.linkedEntityId = cRows[0].id;
    }
  }

  // An explicit tenant-support review persists independently from the reviewer's
  // personal address book. It grants known-sender classification, never mailbox
  // access or another contact's private name/client relationship.
  if (result.trust === 'unknown') {
    const [[review]] = await pool.execute(`SELECT id FROM communication_sender_review_events
      WHERE agency_id=? AND sender_email_hash=? AND action IN ('known_only','existing_contact','new_contact')
      ORDER BY id DESC LIMIT 1`, [aid, createHash('sha256').update(email).digest('hex')]);
    if (review) {
      result.trust='contact';result.isUnknownSender=false;result.displayName=email;
      result.linkedEntityType='sender_review';result.linkedEntityId=review.id;
    }
  }

  // Personal mailbox trust book (mark-known / resolve for this owner)
  if (result.trust === 'unknown' && oid) {
    const contact = await UserCommunicationContact.findByEmail({
      ownerUserId: oid,
      agencyId: aid,
      email
    });
    if (contact && contact.trust_status === 'safe') {
      result.trust = 'contact';
      result.isUnknownSender = false;
      result.linkedUserId = contact.linked_user_id || null;
      result.linkedClientId = contact.linked_client_id || null;
      result.displayName = contact.display_name || email;
      result.linkedEntityType = contact.linked_entity_type || 'contact';
      result.linkedEntityId = contact.linked_entity_id || contact.id;
    }
  }

  // Personal/limited contacts must not create an organization-wide trust grant.
  if (result.trust === 'unknown') {
    try {
      const [acRows] = await pool.execute(
        `SELECT ac.id, ac.full_name, ac.client_id, ac.relationship_type
         FROM agency_contacts ac
         WHERE ac.agency_id = ? AND ac.is_active = TRUE
           AND (ac.share_with_all=TRUE OR (? > 0 AND (ac.created_by_user_id=?
             OR EXISTS (SELECT 1 FROM contact_provider_assignments cp WHERE cp.contact_id=ac.id AND cp.provider_user_id=?)
             OR EXISTS (SELECT 1 FROM client_provider_assignments ca WHERE ca.client_id=ac.client_id AND ca.provider_user_id=? AND ca.is_active=1))))
           AND (
             LOWER(TRIM(COALESCE(ac.email,''))) = ?
             OR LOWER(TRIM(COALESCE(ac.email_alt,''))) = ?
           )
         ORDER BY
           CASE
             WHEN ac.relationship_type IN ('school_staff','school_contact','school','counselor','teacher') THEN 0
             WHEN ac.share_with_all = TRUE THEN 1
             ELSE 2
           END,
           ac.id ASC
         LIMIT 1`,
        [aid, oid, oid, oid, oid, email, email]
      );
      if (acRows?.[0]) {
        const rel = String(acRows[0].relationship_type || '').toLowerCase();
        result.trust = /school|counselor|teacher/.test(rel) ? 'school_contact' : 'contact';
        result.isUnknownSender = false;
        result.linkedClientId = acRows[0].client_id || null;
        result.displayName = acRows[0].full_name || email;
        result.linkedEntityType = 'agency_contact';
        result.linkedEntityId = acRows[0].id;
      }
    } catch (e) {
      if (String(e?.message || '').includes('email_alt')) {
        const [acRows] = await pool.execute(
          `SELECT ac.id, ac.full_name, ac.client_id
           FROM agency_contacts ac
           WHERE ac.agency_id = ? AND ac.is_active = TRUE
             AND (ac.share_with_all=TRUE OR (? > 0 AND (ac.created_by_user_id=?
               OR EXISTS (SELECT 1 FROM contact_provider_assignments cp WHERE cp.contact_id=ac.id AND cp.provider_user_id=?)
               OR EXISTS (SELECT 1 FROM client_provider_assignments ca WHERE ca.client_id=ac.client_id AND ca.provider_user_id=? AND ca.is_active=1))))
             AND LOWER(TRIM(COALESCE(ac.email,''))) = ?
           LIMIT 1`,
          [aid, oid, oid, oid, oid, email]
        ).catch(() => [[]]);
        if (acRows?.[0]) {
          result.trust = 'contact';
          result.isUnknownSender = false;
          result.linkedClientId = acRows[0].client_id || null;
          result.displayName = acRows[0].full_name || email;
          result.linkedEntityType = 'agency_contact';
          result.linkedEntityId = acRows[0].id;
        }
      }
    }
  }

  // The approved inbox contract retains unknown senders in restricted review.
  // A legacy preference cannot make an unrecognized identity ordinary mail.

  return result;
}

export async function applySenderClassificationToConversation(conversationId, classification) {
  if (!conversationId || !classification) return;
  const agencyId=Number(classification.agencyId);
  if(!Number.isSafeInteger(agencyId)||agencyId<1)throw Object.assign(new Error('Sender classification requires its agency context.'),{status:400});
  await pool.execute(
    `UPDATE communication_conversations
     SET sender_trust = ?,
         is_unknown_sender = ?,
         visible_after = ?,
         released_at = CASE
           WHEN ? IS NULL THEN COALESCE(released_at, CURRENT_TIMESTAMP)
           ELSE released_at
         END
     WHERE id = ? AND agency_id = ?`,
    [
      classification.trust || null,
      classification.isUnknownSender ? 1 : 0,
      classification.visibleAfter || null,
      classification.visibleAfter || null,
      conversationId, agencyId
    ]
  );
}

/**
 * Release held conversations whose visible_after has passed.
 */
export async function runConversationReleaseTick({ now = new Date() } = {}) {
  const [rows] = await pool.execute(
    `UPDATE communication_conversations
     SET released_at = ?,
         visible_after = NULL
     WHERE visible_after IS NOT NULL
       AND visible_after <= ?
       AND released_at IS NULL`,
    [now, now]
  ).catch(() => [{ affectedRows: 0 }]);
  return { released: rows?.affectedRows || 0 };
}

/** Recheck stored mail off the interactive read path, using its actual owner. */
async function reclassifyStoredSenders(rows) {
  let updated = 0;
  const classifications = new Map();
  for (const row of rows) {
    const fromEmail = normEmail(row.from_email);
    if (!fromEmail) continue;
    const ownerUserId = row.inbox_owner_user_id || row.owner_user_id || null;
    const key = `${row.agency_id}:${ownerUserId}:${fromEmail}`;
    let classification = classifications.get(key);
    if (!classification) {
      classification = await classifyInboundSender({ agencyId: row.agency_id, ownerUserId, fromEmail, checkAvailability: false });
      classifications.set(key, classification);
    }
    if (classification.isUnknownSender) continue;
    // Reclassification must not hold an already delivered conversation again.
    await pool.execute(
      `UPDATE communication_conversations SET sender_trust = ?, is_unknown_sender = 0
       WHERE id = ? AND agency_id = ? AND COALESCE(is_unknown_sender, 0) = 1`,
      [classification.trust, row.id, row.agency_id]
    );
    if (classification.displayName) {
      await pool.execute(
        `UPDATE communication_participants
         SET display_name = COALESCE(NULLIF(display_name, ''), ?),
             kind = CASE
               WHEN ? IN ('school_contact','school_staff') THEN 'school_contact'
               WHEN ? = 'staff' THEN 'staff'
               ELSE kind
             END
         WHERE conversation_id = ? AND is_primary = 1`,
        [classification.displayName, classification.trust, classification.trust, row.id]
      );
    }
    updated += 1;
  }
  return { checked: rows.length, updated };
}

const unknownSenderQuery = `SELECT c.id, c.agency_id, c.owner_user_id,
    CASE WHEN i.kind = 'personal' THEN i.owner_user_id ELSE NULL END AS inbox_owner_user_id,
    (SELECT p.email FROM communication_participants p WHERE p.conversation_id = c.id
     ORDER BY p.is_primary DESC, p.id ASC LIMIT 1) AS from_email
  FROM communication_conversations c
  LEFT JOIN communication_inboxes i ON i.id = c.inbox_id
  WHERE c.archived_at IS NULL AND c.channel = 'email'
    AND COALESCE(c.is_unknown_sender, 0) = 1`;

export async function reclassifyUnknownConversationsForAgency({ agencyId, limit = 80 } = {}) {
  const aid = Number(agencyId || 0);
  if (!aid) return { checked: 0, updated: 0 };
  const lim = Math.min(Math.max(Math.trunc(Number(limit)) || 80, 1), 200);
  const [rows] = await pool.execute(`${unknownSenderQuery} AND c.agency_id = ? ORDER BY c.id LIMIT ${lim}`, [aid]);
  return reclassifyStoredSenders(rows);
}

let unknownSenderCursor = 0;
let unknownSenderTickRunning = false;
export async function runUnknownSenderReclassificationTick() {
  if (unknownSenderTickRunning) return { checked: 0, updated: 0 };
  unknownSenderTickRunning = true;
  try {
    // Bounded, rotating batches prevent one agency or old sender starving others.
    const [rows] = await pool.execute(`${unknownSenderQuery} AND c.id > ? ORDER BY c.id LIMIT 50`, [unknownSenderCursor]);
    const result = await reclassifyStoredSenders(rows);
    unknownSenderCursor = rows.length === 50 ? Number(rows.at(-1).id) : 0;
    return result;
  } finally {
    unknownSenderTickRunning = false;
  }
}

export default {
  classifyInboundSender,
  applySenderClassificationToConversation,
  runConversationReleaseTick,
  runUnknownSenderReclassificationTick,
  reclassifyUnknownConversationsForAgency
};
