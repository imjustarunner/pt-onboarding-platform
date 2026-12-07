import { withReadEpoch, markUnreadEpoch } from './conversaReadEpoch.service.js';
import { currentChatCollectionFilterSql } from './chatResourceAccess.service.js';
import { chatUnreadPredicate } from './conversaReadState.service.js';
import { personalChatArchiveSql } from './conversaChatArchive.service.js';
import { resolveCommunicationResourcePrincipal } from './communicationResourcePrincipal.service.js';
import { messageFeedBoundary, messageFeedPosition } from '../utils/messageFeedCursor.js';
import { pruneUserCompanyEventConversations } from './companyEventConversation.service.js';
import { familyMessageVisibilitySql } from './familySecureMessageAccess.service.js';
import { resolveClientForSecureRecipients, refreshClientSecureAccess } from './clientSecureConversation.service.js';
import { protectSecurePreview } from './secureMessageBoundary.service.js';
import { messageSender } from '../utils/messageSender.js';
import { hasChatMessagesAnnouncementColumn, chatAttachmentAccessFields } from '../utils/chatAttachmentPolicy.js';
/**
 * People-first Messaging Hub: search, method availability, timeline merge, send dispatch helpers.
 */
import pool from '../config/database.js';
import { chatInboxVisibilitySql, CLAIMED_TICKET_NOTICE_CATEGORY } from './messageInboxPolicy.js';
import { privateMailboxVisibilitySql } from './privateMailboxPolicy.js';
import { ownClientCaseloadScope } from './myClientCaseload.service.js';
import { hubClientScope, hubContactScope, scopeHubPeople, canAccessHubClient, canAccessHubContact, ownEmailCorrespondent } from './hubPeopleAccess.service.js';
import { enrichHubSchoolStaff } from './hubSchoolProfiles.service.js';
import { listMessageReactions } from './hubMessageReactions.service.js';
import { searchCommunicationDirectory, listCommunicationDirectoryByKind } from './communicationDirectory.service.js';
import { findPersonalInbox } from './personalMailbox.service.js';
import {
  shouldDefaultToSecureMessage
} from './secureMessagingPolicy.service.js';
import { composeNewEmail } from './unifiedInbox.service.js';
import { findOrCreateDirectThread, findExistingDirectThreadBetweenUsers, assertThreadAccess } from '../controllers/chat.controller.js';
import { decryptChatText, isChatEncryptionConfigured, readChatMessageContent } from './chatEncryption.service.js';
import { listHubQueuedForPerson } from './hubMessageQueue.service.js';

const TEAM_ROLES = new Set([
  'admin',
  'super_admin',
  'support',
  'staff',
  'provider',
  'provider_plus',
  'clinical_practice_assistant',
  'schedule_manager',
  'supervisor',
  'intern'
]);

function likeParam(q) {
  return `%${String(q || '').trim().replace(/[%_]/g, '')}%`;
}

/** Full tenants only — never schools, programs, Hogwarts houses, or other nested orgs. */
const HUB_SEND_AGENCY_TYPES = new Set(['agency', 'life_coach', 'consultant']);

export function isHubSendAgencyType(organizationType) {
  const t = String(organizationType || '').trim().toLowerCase();
  return !t || HUB_SEND_AGENCY_TYPES.has(t);
}

function mapHubSendAgency(a) {
  return {
    id: Number(a.id),
    name: a.name || a.official_name || `Agency ${a.id}`,
    portalUrl: a.portal_url || a.portalUrl || null,
    customDomain: a.custom_domain || a.customDomain || null
  };
}

/** Conversations this user actually sent or received — not the shared mailbox dump. */
const HUB_EMAIL_ACTOR_SCOPE_SQL = `(
  c.owner_user_id = ?
  OR m.author_user_id = ?
  OR EXISTS (
    SELECT 1 FROM communication_inboxes pi
    WHERE pi.id = c.inbox_id
      AND pi.kind = 'personal'
      AND pi.owner_user_id = ?
  )
)`;

const HUB_EMAIL_CONV_ACTOR_SCOPE_SQL = `(
  c.owner_user_id = ?
  OR EXISTS (
    SELECT 1 FROM communication_inboxes pi
    WHERE pi.id = c.inbox_id
      AND pi.kind = 'personal'
      AND pi.owner_user_id = ?
  )
)`;

function compactEmailPreview(text, max = 400) {
  const raw = String(text || '').replace(/<[^>]+>/g, ' ');
  const lines = raw
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const short = lines.filter((l) => l.split(/\s+/).length <= 2).length;
  const collapsed =
    lines.length > 8 && lines.length && short / lines.length > 0.5
      ? raw.replace(/\s+/g, ' ')
      : raw.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
  return collapsed.trim().slice(0, max);
}

function normalizeSearchText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9@+.\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Substring + ordered-char fuzzy score (higher = better). */
export function scoreNameMatch(haystack, needle) {
  const hay = normalizeSearchText(haystack);
  const n = normalizeSearchText(needle);
  if (!n || !hay) return 0;
  if (hay === n) return 100;
  if (hay.includes(n)) return 80;
  const tokens = n.split(' ').filter(Boolean);
  if (tokens.length > 1 && tokens.every((t) => hay.includes(t))) return 70;
  const compactHay = hay.replace(/\s+/g, '');
  const compactN = n.replace(/\s+/g, '');
  if (compactN.length < 2) return 0;
  let i = 0;
  for (const ch of compactHay) {
    if (ch === compactN[i]) i += 1;
    if (i >= compactN.length) {
      // reward shorter gaps
      return Math.max(25, 55 - Math.abs(compactHay.length - compactN.length));
    }
  }
  // allow one missing char for typos (len >= 4)
  if (compactN.length >= 4) {
    for (let skip = 0; skip < compactN.length; skip += 1) {
      const variant = compactN.slice(0, skip) + compactN.slice(skip + 1);
      if (compactHay.includes(variant)) return 40;
    }
  }
  return 0;
}

function rankPeopleByQuery(people, q) {
  const scored = (people || [])
    .map((p) => {
      const blob = `${p.displayName || ''} ${p.relationshipMeta || ''} ${p.email || ''} ${p.phone || ''}`;
      return { p, score: scoreNameMatch(blob, q) };
    })
    .filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score || String(a.p.displayName).localeCompare(String(b.p.displayName)));
  return scored.map((x) => x.p);
}

export function parsePersonKey(personKey) {
  const raw = String(personKey || '').trim();
  // user:123@2 | client:45@2 | contact:67@2  (agency-scoped)
  const scoped = raw.match(/^(user|client|contact):(\d+)@(\d+)$/i);
  if (scoped) {
    const type = scoped[1].toLowerCase();
    const id = Number(scoped[2]);
    const agencyId = Number(scoped[3]);
    if (!Number.isFinite(id) || id <= 0 || !Number.isFinite(agencyId) || agencyId <= 0) return null;
    return { type, id, value: String(id), agencyId };
  }
  const m = raw.match(/^(user|client|contact|email|phone):(.+)$/i);
  if (!m) return null;
  const type = m[1].toLowerCase();
  const value = m[2].trim();
  if (type === 'user' || type === 'client' || type === 'contact') {
    const id = Number(value);
    if (!Number.isFinite(id) || id <= 0) return null;
    return { type, id, value, agencyId: null };
  }
  return { type, id: null, value, agencyId: null };
}

export function formatPersonKey(type, idOrValue, agencyId = null) {
  const t = String(type || '').toLowerCase();
  if (t === 'email' || t === 'phone') {
    return `${t}:${idOrValue}`;
  }
  const id = Number(idOrValue);
  if (agencyId) return `${t}:${id}@${agencyId}`;
  return `${t}:${id}`;
}

async function loadAgencyNameMap(agencyIds) {
  const ids = [...new Set((agencyIds || []).map(Number).filter((n) => n > 0))];
  if (!ids.length) return new Map();
  const ph = ids.map(() => '?').join(',');
  const { resolveOrgLogoUrl } = await import('./publicFormBranding.service.js');
  const baseUrl = String(
    process.env.FRONTEND_URL ||
      process.env.CORS_ORIGIN ||
      process.env.BACKEND_PUBLIC_URL ||
      ''
  )
    .split(',')[0]
    .trim()
    .replace(/\/$/, '');
  try {
    const [rows] = await pool.execute(
      `SELECT id, name, organization_type, logo_url, logo_path FROM agencies WHERE id IN (${ph})`,
      ids
    );
    return new Map(
      (rows || []).map((r) => [
        Number(r.id),
        {
          name: r.name || `Agency #${r.id}`,
          organizationType: String(r.organization_type || '').toLowerCase(),
          iconUrl: resolveOrgLogoUrl(r, { baseUrl }) || r.logo_url || null
        }
      ])
    );
  } catch {
    try {
      const [rows] = await pool.execute(
        `SELECT id, name, organization_type FROM agencies WHERE id IN (${ph})`,
        ids
      );
      return new Map(
        (rows || []).map((r) => [
          Number(r.id),
          {
            name: r.name || `Agency #${r.id}`,
            organizationType: String(r.organization_type || '').toLowerCase(),
            iconUrl: null
          }
        ])
      );
    } catch {
      return new Map();
    }
  }
}

function agencyDisplayName(nameMap, agencyId) {
  const v = nameMap.get(Number(agencyId));
  if (!v) return null;
  return typeof v === 'string' ? v : v.name || null;
}

function agencyIconUrl(nameMap, agencyId) {
  const v = nameMap.get(Number(agencyId));
  if (!v || typeof v === 'string') return null;
  return v.iconUrl || null;
}

/**
 * School-staff browse: only school orgs the viewer is assigned to
 * (provider_school_assignments + school-type user_agencies). Never parent agency.
 */
async function resolveAssignedSchoolAgencyIds(userId, hubAgencyIds = []) {
  const assigned = new Set();
  if (!userId) return [];

  try {
    const [psa] = await pool.execute(
      `SELECT DISTINCT school_organization_id AS org_id
       FROM provider_school_assignments
       WHERE provider_user_id = ?
         AND school_organization_id IS NOT NULL
         AND (is_active = 1 OR is_active IS NULL OR is_active = TRUE)`,
      [userId]
    );
    for (const r of psa || []) {
      const id = Number(r.org_id);
      if (id > 0) assigned.add(id);
    }
  } catch {
    /* ignore */
  }

  try {
    const [rows] = await pool.execute(
      `SELECT a.id
       FROM user_agencies ua
       JOIN agencies a ON a.id = ua.agency_id
       WHERE ua.user_id = ?
         AND (ua.is_active = 1 OR ua.is_active IS NULL)
         AND LOWER(COALESCE(a.organization_type, '')) IN ('school', 'district')`,
      [userId]
    );
    for (const r of rows || []) {
      const id = Number(r.id);
      if (id > 0) assigned.add(id);
    }
  } catch {
    /* ignore */
  }

  // Assigned schools are authoritative (PSA + school memberships).
  // Do not require parent-agency hub membership — that incorrectly listed
  // every school_staff on ITSCO for people who only share the parent agency.
  return [...assigned];
}

/** Platform SMS outbound is not live yet — keep the channel visible but unavailable. */
const HUB_SMS_PLATFORM_READY = false;

function method(id, available, reason, recommended = false) {
  return { id, available: !!available, reason: reason || null, recommended: !!recommended };
}

function isPendingPortalSetupStatus(status) {
  const s = String(status || '').trim().toUpperCase();
  return s === 'PENDING_SETUP' || s === 'PENDING' || s === 'INVITED';
}

/** Active portal = linked with access + finished/initiated account (not pending setup). */
function hasActivePortalAccess({ portalAccess = false, userStatus = null, hasUserId = false } = {}) {
  if (!portalAccess || !hasUserId) return false;
  if (isPendingPortalSetupStatus(userStatus)) return false;
  return true;
}

function buildMethods({
  kinds = [],
  hasUserId = false,
  hasPhone = false,
  smsOk = false,
  hasEmail = false,
  hasAppInbox = false,
  clientStatusKey = null,
  clientType = null,
  portalAccess = false,
  userStatus = null,
  sharedSecureAvailable = false,
  sharedSecureReason = null
}) {
  const isClientish = kinds.includes('client') || kinds.includes('guardian');
  const isSchoolStaff = kinds.includes('school_staff');
  const isStaffish =
    kinds.includes('employee') || kinds.includes('staff') || isSchoolStaff || kinds.includes('team');
  const isExternal = kinds.includes('external') || kinds.includes('school_contact');

  const activeSecureClient = shouldDefaultToSecureMessage({
    clientStatusKey,
    clientType,
    isClientOrGuardian: isClientish
  });

  const portalReady =
    isStaffish || isSchoolStaff
      ? !!hasUserId
      : hasActivePortalAccess({ portalAccess, userStatus, hasUserId });

  // Secure is in-app messaging with clients/guardians. Sending it is also how
  // they start the portal when they do not have a password yet.
  const secureOk = isSchoolStaff
    ? !!hasUserId
    : isClientish
      ? !!(hasEmail || hasUserId || sharedSecureAvailable)
      : !!hasUserId;

  const internalAvailable = hasUserId && (isStaffish || isSchoolStaff) && !isClientish;
  // SMS: platform not shipping yet — always unavailable with clear copy.
  const smsAvailable =
    HUB_SMS_PLATFORM_READY && hasPhone && smsOk && (isClientish || isExternal || kinds.includes('contact'));
  const emailAvailable = hasEmail;

  let preferred = null;
  if (isClientish && secureOk) preferred = 'secure';
  else if (isClientish && emailAvailable) preferred = 'email';
  else if (isSchoolStaff && emailAvailable) preferred = 'email';
  else if (isSchoolStaff && secureOk) preferred = 'secure';
  else if (isSchoolStaff && internalAvailable) preferred = 'internal';
  else if (isStaffish && internalAvailable) preferred = 'internal';
  else if (smsAvailable) preferred = 'sms';
  else if (emailAvailable) preferred = 'email';
  else if (secureOk) preferred = 'secure';
  else if (internalAvailable) preferred = 'internal';

  let secureReason;
  if (secureOk && isClientish && sharedSecureAvailable) {
    secureReason = 'Shared with all eligible family portal participants and the authorized care team; retained in this client’s record. No separate client account is created.';
  } else if (secureOk && isClientish && !portalReady) {
    secureReason =
      'Secure message is their portal invite — they set a password (and confirm the client’s date of birth) from the link';
  } else if (secureOk) {
    secureReason = isClientish ? 'Shared with all guardians who have access and the authorized care team; retained in the client record' : 'Protected in-app conversation with an access log';
  } else if (isClientish && !hasEmail && !hasUserId && sharedSecureReason) {
    secureReason = sharedSecureReason;
  } else if (isClientish && !hasEmail && !hasUserId) {
    secureReason = 'Add an email on the client or guardian record to send a secure message';
  } else {
    secureReason = isStaffish
      ? 'Use Direct message for staff-to-staff chat'
      : 'Needs a client or guardian to message securely';
  }

  const smsReason = !HUB_SMS_PLATFORM_READY
    ? 'Provider texting is awaiting activation by your administrator'
    : smsAvailable
      ? 'SMS to their phone'
      : !hasPhone
        ? 'No phone on file'
        : 'SMS not available (opt-in / permissions)';

  const emailReason = !emailAvailable
    ? kinds.includes('client')
      ? 'No email on the client record — message a guardian, or add email on the client profile'
      : 'No email on file'
    : isSchoolStaff
      ? 'Email via messages@ — they can reply by email or respond in the app'
      : 'Regular email via messages@ (looks like normal email — reply as usual)';

  const internalReason = internalAvailable
    ? isSchoolStaff
      ? 'Direct message in the app; Email also lets them reply from outside'
      : 'Encrypted direct message'
    : isClientish
      ? 'Secure is the in-app channel for clients and guardians'
      : 'Direct messages require a staff or school user';

  const canInviteToPortal =
    isClientish &&
    emailAvailable &&
    (!portalReady || isPendingPortalSetupStatus(userStatus));

  const methods = [];
  methods.push(method('secure', secureOk, secureReason, preferred === 'secure'));
  methods.push(method('sms', smsAvailable, smsReason, preferred === 'sms'));
  methods.push(
    method(
      'email',
      emailAvailable,
      emailReason,
      preferred === 'email' || (isSchoolStaff && emailAvailable)
    )
  );
  if (!isClientish) {
    methods.push(
      method(
        'internal',
        internalAvailable,
        internalReason,
        preferred === 'internal'
      )
    );
  }

  return {
    methods,
    preferredMethod: preferred,
    secureDefault: preferred === 'secure',
    isActiveClient: activeSecureClient,
    canInviteToPortal,
    portalReady
  };
}

async function actorHasAppInbox(agencyId, userId) {
  try {
    // Directory/reader lookups must never provision mailboxes or wait on Workspace.
    const inbox = await findPersonalInbox({ agencyId, userId });
    return !!inbox?.id;
  } catch {
    return false;
  }
}

async function listGuardians({ agencyId, limit, q = '', viewerUserId = null } = {}) {
  const query = String(q || '').trim();
  const like = query.length >= 2 ? likeParam(query) : null;
  const nameWords = query.split(/\s+/).filter(Boolean).slice(0, 6);
  const childNameMatch = nameWords.length > 1 && nameWords.every(word => /^[\p{L}.'’-]+$/u.test(word))
    ? nameWords.map(() => 'c.full_name LIKE ?').join(' AND ')
    : '';
  try {
    const searchClause = like
      ? `AND (
           u.first_name LIKE ? OR u.last_name LIKE ? OR u.email LIKE ?
           OR COALESCE(u.phone_number, u.personal_phone, u.work_phone) LIKE ?
           OR CONCAT(u.first_name, ' ', u.last_name) LIKE ?
           OR c.full_name LIKE ? OR c.initials LIKE ?
           ${childNameMatch ? `OR (${childNameMatch})` : ''}
         )`
      : '';
    const searchParams = like ? [...Array(7).fill(like), ...(childNameMatch ? nameWords.map(likeParam) : [])] : [];
    const scope = hubClientScope(viewerUserId);
    const caseloadClause = `AND ${scope.sql}`;
    const caseloadParams = scope.params;
    // Include all linked guardians (portal on or off). Messaging needs parents
    // even when they have no portal access yet.
    const [rows] = await pool.execute(
      `SELECT u.id, u.first_name, u.last_name, u.email, u.status,
              COALESCE(u.phone_number, u.personal_phone, u.work_phone) AS phone,
              u.role,
              cg.access_enabled AS portal_access,
              cg.relationship_type, cg.relationship_title,
              c.id AS client_id, c.full_name AS client_name, c.initials AS client_initials,
              c.client_type, cs.status_key AS client_status_key
       FROM users u
       INNER JOIN client_guardians cg ON cg.guardian_user_id = u.id
       INNER JOIN clients c ON c.id = cg.client_id AND c.agency_id = ?
       LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
       WHERE COALESCE(u.is_archived, 0) = 0
         AND UPPER(COALESCE(u.status, '')) NOT IN (
           'ARCHIVED', 'INACTIVE', 'INACTIVE_EMPLOYEE', 'TERMINATED', 'TERMINATED_PENDING', 'DELETED'
         )
         AND (
           LOWER(COALESCE(u.role, '')) IN ('client_guardian', 'guardian')
           OR cg.guardian_user_id IS NOT NULL
         )
         ${caseloadClause}
         ${searchClause}
       ORDER BY u.last_name ASC, u.first_name ASC
       LIMIT ${limit}`,
      [agencyId, ...caseloadParams, ...searchParams]
    );
    return rows || [];
  } catch {
    return [];
  }
}

async function searchGuardians({ agencyId, q, limit, viewerUserId = null }) {
  return listGuardians({ agencyId, limit, q, viewerUserId });
}

async function searchClients({ agencyId, q, limit, userId }) {
  const like = likeParam(q);
  const scope = hubClientScope(userId);
  try {
    const [rows] = await pool.execute(
      `SELECT ${CLIENT_SELECT_CORE}, c.provider_id
       ${CLIENT_FROM_JOIN}
       WHERE c.agency_id = ? AND ${scope.sql}
         AND (
           c.full_name LIKE ? OR c.initials LIKE ? OR c.identifier_code LIKE ?
           OR c.contact_phone LIKE ? OR c.email LIKE ?
         )
       ORDER BY c.full_name ASC
       LIMIT ${limit}`,
      [agencyId, ...scope.params, like, like, like, like, like]
    );
    return rows || [];
  } catch {
    return [];
  }
}


function upsertPerson(map, key, patch) {
  const existing = map.get(key) || {
    personKey: key,
    displayName: '',
    kinds: [],
    userId: null,
    clientId: null,
    contactId: null,
    email: null,
    phone: null,
    relationshipMeta: null,
    portalAccess: false,
    smsOptIn: false,
    agencyId: null,
    agencyName: null,
    clientStatusKey: null,
    clientType: null,
    userStatus: null
  };
  const kinds = new Set([...(existing.kinds || []), ...(patch.kinds || [])]);
  map.set(key, {
    ...existing,
    ...patch,
    kinds: [...kinds],
    displayName: patch.displayName || existing.displayName,
    userId: patch.userId ?? existing.userId,
    clientId: patch.clientId ?? existing.clientId,
    contactId: patch.contactId ?? existing.contactId,
    email: patch.email || existing.email,
    phone: patch.phone || existing.phone,
    relationshipMeta: patch.relationshipMeta || existing.relationshipMeta,
    portalAccess: !!(patch.portalAccess || existing.portalAccess),
    smsOptIn: !!(patch.smsOptIn || existing.smsOptIn),
    agencyId: patch.agencyId ?? existing.agencyId,
    agencyName: patch.agencyName || existing.agencyName,
    clientStatusKey: patch.clientStatusKey ?? existing.clientStatusKey,
    clientType: patch.clientType ?? existing.clientType,
    userStatus: patch.userStatus || existing.userStatus || null
  });
}

function clientDisplayName(c) {
  return c.full_name || c.initials || `Client #${c.id}`;
}

function clientGuardianAccessLabel(c) {
  const self =
    Number(c.self_portal_count) > 0 ||
    !!(c.user_id && Number(c.user_id) > 0);
  const guardianLinks = Number(c.guardian_link_count) || 0;
  const portalGuardians = Number(c.portal_guardian_count) || 0;
  if (self && portalGuardians > 0) return 'Self + guardian portal';
  if (self) return 'Self account';
  if (portalGuardians > 0) {
    return portalGuardians === 1 ? 'Guardian portal' : `${portalGuardians} guardian portals`;
  }
  if (guardianLinks > 0) {
    return guardianLinks === 1 ? 'Guardian linked' : `${guardianLinks} guardians linked`;
  }
  return null;
}

function clientMeta(c) {
  const bits = [];
  if (c.school_name) bits.push(String(c.school_name).trim());
  else if (c.initials) bits.push(String(c.initials).trim());
  bits.push(clientGuardianAccessLabel(c));
  return bits.filter(Boolean).join(' · ') || 'Client';
}

function upsertClientRow(map, c, agencyId, agencyName, agencyIcon = null) {
  const smsDenied = c.session_sms_opt_in === 0 || c.session_sms_opt_in === false;
  const smsOk = !!c.contact_phone && !smsDenied;
  const key = formatPersonKey('client', c.id, agencyId);
  upsertPerson(map, key, {
    displayName: clientDisplayName(c),
    kinds: ['client'],
    clientId: c.id,
    email: c.email,
    phone: c.contact_phone,
    relationshipMeta: clientMeta(c),
    schoolName: c.school_name || null,
    guardianAccessLabel: clientGuardianAccessLabel(c),
    portalAccess: !!(c.user_id || c.guardian_portal_enabled === 1 || c.guardian_portal_enabled === true),
    guardianPortalEnabled: !!(c.guardian_portal_enabled === 1 || c.guardian_portal_enabled === true),
    smsOptIn: smsOk,
    occurredAt: c.last_at || null,
    agencyId,
    agencyName,
    agencyIconUrl: agencyIcon || null,
    clientStatusKey: c.client_status_key || null,
    clientType: c.client_type || null,
    userId: c.user_id || null
  });
}

async function finalizePeople(map, inboxByAgency, lim, { sortRecent = false, userId, ownCaseload = false } = {}) {
  const people = [];
  const userIds = [...new Set([...map.values()].map((p) => Number(p.userId)).filter((n) => n > 0))];
  const photoByUser = new Map();
  if (userIds.length) {
    try {
      const ph = userIds.map(() => '?').join(',');
      const [photoRows] = await pool.execute(
        `SELECT id, profile_photo_path, title FROM users WHERE id IN (${ph})`,
        userIds
      );
      const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
      for (const r of photoRows || []) {
        photoByUser.set(Number(r.id), {
          photoUrl: publicUploadsUrlFromStoredPath(r.profile_photo_path) || null,
          title: r.title || null
        });
      }
    } catch {
      /* ignore */
    }
  }

  const visiblePeople = await scopeHubPeople([...map.values()], userId);
  for (const person of await enrichHubSchoolStaff(visiblePeople)) {
    const aid = person.agencyId;
    const hasAppInbox = aid ? !!inboxByAgency.get(Number(aid)) : [...inboxByAgency.values()].some(Boolean);
    const { methods, preferredMethod, secureDefault, isActiveClient, canInviteToPortal, portalReady } =
      buildMethods({
      kinds: person.kinds,
      hasUserId: !!person.userId,
      hasPhone: !!person.phone,
      smsOk: person.smsOptIn || (person.kinds.includes('contact') && !!person.phone),
      hasEmail: !!person.email,
      hasAppInbox,
      clientStatusKey: person.clientStatusKey,
      clientType: person.clientType,
      portalAccess: !!person.portalAccess,
      userStatus: person.userStatus || null
    });
    const photoMeta = person.userId ? photoByUser.get(Number(person.userId)) : null;
    people.push({
      ...person,
      ...(ownCaseload ? { accessLabel: 'Your client', relationshipMeta: [map.get(person.personKey)?.relationshipMeta, 'Your client'].filter(Boolean).join(' · ') } : {}),
      methods,
      preferredMethod,
      secureDefault,
      isActiveClient,
      canInviteToPortal,
      portalReady,
      photoUrl: person.photoUrl || photoMeta?.photoUrl || null,
      title: person.title || photoMeta?.title || null,
      agencyNames: person.agencyNames || (person.agencyName ? [person.agencyName] : [])
    });
  }
  if (sortRecent) {
    people.sort((a, b) => {
      const ta = a.occurredAt ? new Date(a.occurredAt).getTime() : 0;
      const tb = b.occurredAt ? new Date(b.occurredAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return String(a.displayName).localeCompare(String(b.displayName));
    });
  } else {
    people.sort((a, b) => String(a.displayName).localeCompare(String(b.displayName)));
  }
  const sliced = dedupePeopleByUser(people).slice(0, lim);
  return enrichPeopleWithTalkingTo(sliced);
}

/** One row per user across agencies — keep newest activity, list all agency names. */
function dedupePeopleByUser(people) {
  const byUser = new Map();
  const rest = [];
  for (const p of people || []) {
    const uid = Number(p.userId || 0);
    if (!uid || p.personKey?.startsWith('client:')) {
      rest.push(p);
      continue;
    }
    const existing = byUser.get(uid);
    if (!existing) {
      byUser.set(uid, {
        ...p,
        agencyNames: [...new Set([...(p.agencyNames || []), p.agencyName].filter(Boolean))]
      });
      continue;
    }
    const names = new Set([
      ...(existing.agencyNames || []),
      ...(p.agencyNames || []),
      existing.agencyName,
      p.agencyName
    ].filter(Boolean));
    const existingTs = existing.occurredAt ? new Date(existing.occurredAt).getTime() : 0;
    const nextTs = p.occurredAt ? new Date(p.occurredAt).getTime() : 0;
    const keepNewer = nextTs > existingTs ? p : existing;
    const keepOlder = nextTs > existingTs ? existing : p;
    byUser.set(uid, {
      ...keepNewer,
      kinds: [...new Set([...(keepNewer.kinds || []), ...(keepOlder.kinds || [])])],
      agencyNames: [...names],
      agencyName: keepNewer.agencyName || keepOlder.agencyName || [...names][0] || null,
      photoUrl: keepNewer.photoUrl || keepOlder.photoUrl || null,
      title: keepNewer.title || keepOlder.title || null,
      email: keepNewer.email || keepOlder.email || null,
      phone: keepNewer.phone || keepOlder.phone || null
    });
  }
  return [...byUser.values(), ...rest];
}

async function buildInboxMap(agencyIds, userId) {
  const map = new Map();
  await Promise.all(
    (agencyIds || []).map(async (aid) => {
      map.set(Number(aid), await actorHasAppInbox(aid, userId));
    })
  );
  return map;
}

/** Resolve delivery without opening a conversation or creating a portal account. */
async function currentSharedClientMessaging({ clientId, agencyId, actorUserId }) {
  const cid = Number(clientId);
  const aid = Number(agencyId);
  const actor = Number(actorUserId);
  const unavailable = {
    available: false,
    familyUserIds: [],
    reason: 'Shared secure messaging is not available to this account.'
  };
  if (![cid, aid, actor].every((id) => Number.isSafeInteger(id) && id > 0)) return unavailable;
  try {
    const { familySharedConversations } = await import('./familySharedConversations.service.js');
    const audience = await familySharedConversations.currentAudience({ clientId: cid, agencyId: aid });
    const ids = new Set((audience.audienceIds || []).map(Number));
    if (Number(audience.clientId) !== cid || Number(audience.agencyId) !== aid || !ids.has(actor)) {
      return unavailable;
    }
    const familyUserIds = (audience.participants || [])
      .filter((person) =>
        ['client', 'client_guardian'].includes(String(person.role).toLowerCase()) && ids.has(Number(person.id))
      )
      .map((person) => Number(person.id));
    return familyUserIds.length ? { available: true, familyUserIds, reason: null } : unavailable;
  } catch (error) {
    const expected = [403, 404, 409].includes(Number(error?.status)) &&
      String(error?.code || '').startsWith('FAMILY_SHARED_');
    return {
      ...unavailable,
      reason: expected
        ? error.message
        : 'Secure messaging availability could not be checked. Refresh and try again.'
    };
  }
}

/** A client tile can send to an existing family portal without owning an account. */
export async function resolveHubClientSecureRecipient({ clientId, agencyId, actorUserId, serviceId = null }) {
  const cid = Number(clientId), aid = Number(agencyId), actor = Number(actorUserId);
  if (![cid, aid, actor].every(id => Number.isSafeInteger(id) && id > 0)) throw Object.assign(new Error('Choose the client and practice for this secure message'), { status: 400 });
  const { familySharedConversations } = await import('./familySharedConversations.service.js');
  const audience = await familySharedConversations.currentAudience({ clientId: cid, agencyId: aid, serviceId: serviceId || 0, resolveCurrentService: true });
  const eligibleIds = new Set((audience.audienceIds || []).map(Number));
  if (Number(audience.clientId) !== cid || Number(audience.agencyId) !== aid || !eligibleIds.has(actor)) {
    throw Object.assign(new Error('This shared secure conversation is not available to your account'), { status: 403, code: 'FAMILY_SHARED_ACCESS' });
  }
  const recipient = (audience.participants || []).filter(person => ['client', 'client_guardian'].includes(String(person.role).toLowerCase()) &&
    eligibleIds.has(Number(person.id)) && Number(person.id) !== actor).sort((a, b) => Number(a.id) - Number(b.id))[0];
  if (!recipient) throw Object.assign(new Error('No eligible family portal account can receive this secure message'), { status: 403, code: 'FAMILY_SHARED_ACCESS' });
  return { personKey: formatPersonKey('user', recipient.id, aid), clientId: cid, agencyId: aid, serviceId: Number(audience.serviceId) || null };
}

/** Linked guardians + client portal flags for client-centric Hub threads. */
export async function buildClientThreadContext({
  clientId,
  agencyId,
  actorUserId,
  clientSeed = null
} = {}) {
  const cid = Number(clientId);
  const aid = Number(agencyId);
  if (!cid || !aid) {
    return {
      linkedGuardians: [],
      portalGuardians: [],
      clientParticipant: null,
      clientHasPortal: false,
      clientNoPortalBanner: true,
      defaultTalkingToPersonKey: null
    };
  }

  const ClientGuardian = (await import('../models/ClientGuardian.model.js')).default;
  const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
  const rows = await ClientGuardian.listForClient(cid);
  const hasAppInbox = actorUserId ? await actorHasAppInbox(aid, actorUserId) : false;
  const shared = await currentSharedClientMessaging({ clientId: cid, agencyId: aid, actorUserId });

  const linkedGuardians = [];
  for (const r of rows || []) {
    const uid = Number(r.guardian_user_id);
    if (!uid || r.permissions_json?.relationshipRevoked) continue;
    const relType = ClientGuardian.normalizeRelationshipType(r.relationship_type);
    const portalAccess = r.access_enabled === 1 || r.access_enabled === true;
    const displayName =
      [r.first_name, r.last_name].filter(Boolean).join(' ') || r.email || `User #${uid}`;
    const kinds = relType === 'self' ? ['guardian', 'client'] : ['guardian'];
    const { methods, preferredMethod, secureDefault, isActiveClient, canInviteToPortal, portalReady } =
      buildMethods({
      kinds: ['guardian'],
      hasUserId: true,
      hasPhone: !!r.phone,
      smsOk: !!r.phone,
      hasEmail: !!r.email,
      hasAppInbox,
      clientStatusKey: clientSeed?.clientStatusKey || null,
      clientType: clientSeed?.clientType || null,
      portalAccess,
      userStatus: r.status || null
    });
    linkedGuardians.push({
      personKey: formatPersonKey('user', uid, aid),
      userId: uid,
      displayName,
      email: r.email || null,
      phone: r.phone || null,
      relationshipType: relType,
      relationshipTitle: r.relationship_title || (relType === 'self' ? 'Self' : 'Guardian'),
      portalAccess: portalReady,
      portalAccessEnabled: portalAccess,
      sharedSecureEligible: portalAccess && shared.familyUserIds.includes(uid),
      userStatus: r.status || null,
      canInviteToPortal,
      isSelf: relType === 'self',
      photoUrl: publicUploadsUrlFromStoredPath(r.profile_photo_path) || null,
      methods,
      preferredMethod,
      secureDefault,
      isActiveClient
    });
  }

  const portalGuardians = linkedGuardians.filter((g) => g.portalAccess && !g.isSelf);
  const selfPortal = linkedGuardians.find((g) => g.isSelf && g.portalAccess) || null;
  const clientHasOwnUser = !!(clientSeed?.userId);
  const clientHasPortal = !!(clientHasOwnUser || selfPortal);

  let clientParticipant = null;
  if (clientSeed) {
    const clientPersonKey = clientHasOwnUser
      ? formatPersonKey('user', clientSeed.userId, aid)
      : selfPortal?.personKey || formatPersonKey('client', cid, aid);
    const { methods, preferredMethod, secureDefault, isActiveClient, canInviteToPortal, portalReady } =
      buildMethods({
      kinds: ['client'],
      hasUserId: clientHasOwnUser || !!selfPortal,
      hasPhone: !!clientSeed.phone,
      smsOk: !!clientSeed.smsOptIn,
      hasEmail: !!clientSeed.email,
      hasAppInbox,
      clientStatusKey: clientSeed.clientStatusKey || null,
      clientType: clientSeed.clientType || null,
      portalAccess: clientHasPortal,
      userStatus: clientSeed.userStatus || selfPortal?.userStatus || null,
      sharedSecureAvailable: shared.available,
      sharedSecureReason: shared.reason
    });
    clientParticipant = {
      personKey: clientPersonKey,
      userId: clientSeed.userId || selfPortal?.userId || null,
      displayName: clientSeed.displayName || 'Client',
      email: clientSeed.email || null,
      phone: clientSeed.phone || null,
      portalAccess: portalReady,
      canInviteToPortal,
      isClient: true,
      isSelf: !!selfPortal,
      sharedSecureAvailable: shared.available,
      sharedSecureReason: shared.reason,
      methods,
      preferredMethod,
      secureDefault,
      isActiveClient
    };
  }

  const eligibleGuardians = linkedGuardians.filter((guardian) => guardian.sharedSecureEligible);
  const defaultTalkingToPersonKey =
    (clientHasPortal ? clientParticipant?.personKey : null) ||
    eligibleGuardians.find((g) => g.email)?.personKey ||
    eligibleGuardians[0]?.personKey ||
    null;

  return {
    linkedGuardians,
    portalGuardians,
    clientParticipant,
    clientHasPortal,
    clientNoPortalBanner: !clientHasPortal,
    sharedSecureAvailable: shared.available,
    sharedSecureReason: shared.reason,
    defaultTalkingToPersonKey,
    talkingToName:
      linkedGuardians.find((g) => g.personKey === defaultTalkingToPersonKey)?.displayName ||
      (clientHasPortal ? clientParticipant?.displayName : null) ||
      null
  };
}

async function enrichPeopleWithTalkingTo(people = []) {
  const clients = (people || []).filter((p) => (p.kinds || []).includes('client') && p.clientId);
  if (!clients.length) return people;
  try {
    const ClientGuardian = (await import('../models/ClientGuardian.model.js')).default;
    const byClient = await ClientGuardian.primaryTalkingToByClientIds(clients.map((p) => p.clientId));
    return (people || []).map((p) => {
      if (!(p.kinds || []).includes('client') || !p.clientId) return p;
      const hint = byClient.get(Number(p.clientId));
      if (!hint) return { ...p, talkingToName: null };
      return {
        ...p,
        talkingToName: hint.displayName,
        talkingToUserId: hint.userId,
        talkingToPortalAccess: hint.portalAccess
      };
    });
  } catch (e) {
    console.warn('[enrichPeopleWithTalkingTo]', e?.message || e);
    return people;
  }
}

const CLIENT_SELECT_CORE = `c.id, c.agency_id, c.organization_id, c.full_name, c.initials, c.contact_phone, c.email,
                c.session_sms_opt_in, c.guardian_portal_enabled, c.client_type,
                CASE WHEN org.organization_type = 'school' THEN org.name END AS school_name,
                (
                  SELECT cg.guardian_user_id
                  FROM client_guardians cg
                  WHERE cg.client_id = c.id
                    AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json, '$.relationshipRevoked')), 'false') <> 'true'
                    AND cg.access_enabled = 1
                    AND LOWER(COALESCE(cg.relationship_type, cg.relationship_title, '')) = 'self'
                  LIMIT 1
                ) AS user_id,
                (
                  SELECT COUNT(*)
                  FROM client_guardians cg
                  WHERE cg.client_id = c.id
                    AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json, '$.relationshipRevoked')), 'false') <> 'true'
                ) AS guardian_link_count,
                (
                  SELECT COUNT(*)
                  FROM client_guardians cg
                  WHERE cg.client_id = c.id
                    AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json, '$.relationshipRevoked')), 'false') <> 'true'
                    AND cg.access_enabled = 1
                    AND LOWER(COALESCE(cg.relationship_type, cg.relationship_title, '')) = 'self'
                ) AS self_portal_count,
                (
                  SELECT COUNT(*)
                  FROM client_guardians cg
                  WHERE cg.client_id = c.id
                    AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json, '$.relationshipRevoked')), 'false') <> 'true'
                    AND cg.access_enabled = 1
                    AND LOWER(COALESCE(cg.relationship_type, cg.relationship_title, '')) <> 'self'
                ) AS portal_guardian_count,
                cs.status_key AS client_status_key`;
const CLIENT_FROM_JOIN = `FROM clients c
         LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
         LEFT JOIN agencies org ON org.id = c.organization_id`;

/**
 * Browse people without knowing a name: caseload and/or recent activity.
 * Supports multiple agencies so staff see DMs/clients across every tenant they belong to.
 * browse: 'caseload' | 'recent' | 'suggested' | 'sent' | 'staff' | 'school_staff' | 'guardians'
 */
export async function browseHubPeople({
  agencyId,
  agencyIds = null,
  userId,
  browse = 'suggested',
  limit = 30,
  q = '',
  viewerRole = null
} = {}) {
  const ids = [...new Set((agencyIds?.length ? agencyIds : [agencyId]).map(Number).filter((n) => n > 0))];
  if (!ids.length || !userId) return [];
  const lim = Math.min(Math.max(Number(limit) || 30, 1), 80);
  const mode = String(browse || 'suggested').toLowerCase();
  const nameMap = await loadAgencyNameMap(ids);
  const inboxByAgency = await buildInboxMap(ids, userId);
  const map = new Map();
  const ph = ids.map(() => '?').join(',');
  const query = String(q || '').trim();

  if (mode === 'contacts') {
    const contacts = await listMyAgencyContactsAsPeople({ agencyIds: ids, userId, limit: lim, q: query });
    for (const contact of contacts) upsertPerson(map, contact.personKey, contact);
    return finalizePeople(map, inboxByAgency, lim, { userId });
  }

  if (mode === 'staff' || mode === 'school_staff') {
    const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
    let browseIds = ids;
    if (mode === 'school_staff') {
      // Only school orgs the viewer is assigned to — never parent agency memberships
      // (avoids ITSCO-wide school_staff like duplicate Emmie accounts appearing for everyone).
      browseIds = await resolveAssignedSchoolAgencyIds(userId, ids);
      if (!browseIds.length) {
        return [];
      }
    }
    const schoolNameMap = mode === 'school_staff' ? await loadAgencyNameMap(browseIds) : nameMap;
    for (const aid of browseIds) {
      const agencyName = agencyDisplayName(schoolNameMap, aid);
      const rows = await listCommunicationDirectoryByKind({
        agencyId: aid,
        kind: mode,
        limit: lim,
        q: query
      });
      for (const d of rows || []) {
        if (d.id === userId) continue;
        const kinds = mode === 'school_staff' ? ['school_staff'] : ['employee', 'staff', 'team'];
        const roleMeta = mode === 'school_staff'
          ? (agencyName ? `School staff · ${agencyName}` : 'School staff')
          : (d.meta || d.role || null);
        upsertPerson(map, formatPersonKey('user', d.id, aid), {
          displayName: d.name,
          kinds,
          userId: d.id,
          email: d.email,
          phone: d.workPhone || null,
          workEmail: d.workEmail || d.email || null,
          workPhone: d.workPhone || null,
          workPhoneExtension: d.workPhoneExtension || null,
          workLocation: d.workLocation || null,
          relationshipMeta: roleMeta,
          title: d.title || null,
          photoUrl: publicUploadsUrlFromStoredPath(d.profilePhotoPath) || null,
          portalAccess: true,
          agencyId: aid,
          agencyName
        });
      }
    }
    const people = await finalizePeople(map, inboxByAgency, lim, { userId, sortRecent: false });
    return query.length >= 2 ? rankPeopleByQuery(people, query).slice(0, lim) : people;
  }

  if (mode === 'guardians') {
    for (const aid of ids) {
      const agencyName = agencyDisplayName(nameMap, aid);
      const rows = await listGuardians({
        agencyId: aid,
        limit: lim,
        q: query,
        viewerUserId: userId
      });
      for (const g of rows || []) {
        const clientLabel = g.client_name || g.client_initials || `Client #${g.client_id}`;
        const portalOn = g.portal_access === 1 || g.portal_access === true;
        upsertPerson(map, formatPersonKey('user', g.id, aid), {
          displayName: [g.first_name, g.last_name].filter(Boolean).join(' ') || g.email,
          kinds: ['guardian'],
          userId: g.id,
          clientId: g.client_id,
          email: g.email,
          phone: g.phone,
          relationshipMeta: `Guardian of ${clientLabel}${portalOn ? '' : ' · no portal'}`,
          portalAccess: portalOn,
          userStatus: g.status || null,
          smsOptIn: !!g.phone,
          agencyId: aid,
          agencyName,
          clientStatusKey: g.client_status_key || null,
          clientType: g.client_type || null
        });
      }
    }
    const people = await finalizePeople(map, inboxByAgency, lim, { userId, sortRecent: false });
    return query.length >= 2 ? rankPeopleByQuery(people, query).slice(0, lim) : people;
  }

  const wantCaseload = mode === 'caseload' || mode === 'my_clients' || mode === 'suggested';
  const wantRecent = mode === 'recent' || mode === 'suggested';
  const wantSent = mode === 'sent';

  if (wantSent) {
    try {
      const [rows] = await pool.execute(
        `SELECT c.agency_id,
                LOWER(COALESCE(p.email, '')) AS email,
                COALESCE(p.display_name, p.email) AS display_name,
                MAX(COALESCE(m.sent_at, m.scheduled_send_at, m.created_at)) AS last_at
         FROM communication_messages m
         JOIN communication_conversations c ON c.id = m.conversation_id
         JOIN communication_participants p ON p.conversation_id = c.id AND p.is_primary = 1
         WHERE c.agency_id IN (${ph})
           AND c.channel = 'email'
           AND m.direction = 'outbound'
           AND m.author_user_id = ?
           AND COALESCE(m.is_internal_note, 0) = 0
           AND COALESCE(m.send_status, 'sent') IN ('sent', 'scheduled', 'failed')
           AND COALESCE(p.email, '') <> ''
         GROUP BY c.agency_id, LOWER(COALESCE(p.email, '')), COALESCE(p.display_name, p.email)
         ORDER BY last_at DESC
         LIMIT ${lim}`,
        [...ids, userId]
      );
      for (const r of rows || []) {
        const email = String(r.email || '').trim().toLowerCase();
        if (!email) continue;
        const aid = Number(r.agency_id);
        const agencyName = agencyDisplayName(nameMap, aid);
        let matched = false;
        try {
          const [users] = await pool.execute(
            `SELECT u.id, u.first_name, u.last_name, u.email, u.role, u.profile_photo_path, u.title
             FROM users u
             JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id = ?
             WHERE LOWER(u.email) = ?
             LIMIT 1`,
            [aid, email]
          );
          const u = users?.[0];
          if (u) {
            const role = String(u.role || '').toLowerCase();
            const kinds =
              role === 'school_staff'
                ? ['school_staff']
                : ['client_guardian','guardian'].includes(role)
                  ? ['guardian']
                  : ['employee', 'staff', 'team'];
            const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
            upsertPerson(map, formatPersonKey('user', u.id, aid), {
              displayName: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
              kinds,
              userId: u.id,
              email: u.email,
              relationshipMeta: role || null,
              title: u.title || null,
              photoUrl: publicUploadsUrlFromStoredPath(u.profile_photo_path) || null,
              portalAccess: true,
              occurredAt: r.last_at,
              agencyId: aid,
              agencyName
            });
            matched = true;
          }
        } catch {
          /* ignore */
        }
        if (!matched) {
          upsertPerson(map, `email:${email}@${aid}`, {
            displayName: r.display_name || email,
            kinds: ['external'],
            email,
            relationshipMeta: 'Sent email',
            occurredAt: r.last_at,
            agencyId: aid,
            agencyName
          });
        }
      }
    } catch (e) {
      console.warn('[browseHubPeople] sent:', e?.message || e);
    }

    // Also include internal/secure chat recipients you messaged recently.
    try {
      const currentAccess = await currentChatCollectionFilterSql(userId, 't', { strictAgencyIds: ids, threadTypes: ['direct'] });
      const [chatRows] = await pool.execute(
        `SELECT t.agency_id,
                p_other.user_id AS other_user_id,
                MAX(m.created_at) AS last_at
         FROM chat_messages m
         JOIN chat_threads t ON t.id = m.thread_id AND t.thread_type = 'direct'
         JOIN chat_thread_participants p_me
           ON p_me.thread_id = t.id AND p_me.user_id = ?
         JOIN chat_thread_participants p_other
           ON p_other.thread_id = t.id AND p_other.user_id <> ?
         WHERE m.sender_user_id = ?
           AND ${currentAccess} AND ${familyMessageVisibilitySql(userId)}
           AND t.agency_id IN (${ph})
         GROUP BY t.agency_id, p_other.user_id
         ORDER BY last_at DESC
         LIMIT ${lim}`,
        [userId, userId, userId, ...ids]
      );
      for (const r of chatRows || []) {
        const otherId = Number(r.other_user_id);
        const aid = Number(r.agency_id);
        if (!otherId || !aid) continue;
        const [users] = await pool.execute(
          `SELECT u.id, u.first_name, u.last_name, u.email, u.role, u.profile_photo_path, u.title
           FROM users u WHERE u.id = ? LIMIT 1`,
          [otherId]
        );
        const u = users?.[0];
        if (!u) continue;
        const role = String(u.role || '').toLowerCase();
        const kinds =
          role === 'school_staff'
            ? ['school_staff']
            : ['client_guardian','guardian'].includes(role)
              ? ['guardian']
              : role === 'client'
                ? ['client']
                : ['employee', 'staff', 'team'];
        const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
        upsertPerson(map, formatPersonKey('user', u.id, aid), {
          displayName: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
          kinds,
          userId: u.id,
          email: u.email,
          relationshipMeta: 'Direct message',
          title: u.title || null,
          photoUrl: publicUploadsUrlFromStoredPath(u.profile_photo_path) || null,
          portalAccess: true,
          occurredAt: r.last_at,
          agencyId: aid,
          agencyName: agencyDisplayName(nameMap, aid)
        });
      }
    } catch (e) {
      console.warn('[browseHubPeople] sent chat:', e?.message || e);
    }

    return finalizePeople(map, inboxByAgency, lim, { userId, sortRecent: true });
  }

  if (mode === 'my_clients') {
    const scope = ownClientCaseloadScope(userId);
    const [rows] = await pool.execute(`SELECT ${CLIENT_SELECT_CORE}
      ${CLIENT_FROM_JOIN} WHERE c.agency_id IN (${ph}) AND ${scope.sql}`, [...ids, ...scope.params]);
    for (const row of rows) {
      const aid = Number(row.agency_id);
      upsertClientRow(map, row, aid, agencyDisplayName(nameMap, aid), agencyIconUrl(nameMap, aid));
    }
    // This list is already restricted to direct assignments and active tenant memberships.
    return finalizePeople(map, inboxByAgency, rows.length, { userId, ownCaseload: true });
  }

  if (wantCaseload) {
    const clientSearch = query ? 'AND (c.full_name LIKE ? OR c.initials LIKE ? OR c.identifier_code LIKE ? OR c.email LIKE ? OR org.name LIKE ?)' : '';
    const searchParams = query ? Array(5).fill(likeParam(query)) : [];
    try {
      const scope = hubClientScope(userId);
      const caseloadFilter = `AND ${scope.sql}`;
      const [rows] = await pool.execute(
        `SELECT ${CLIENT_SELECT_CORE}
         ${CLIENT_FROM_JOIN}
         WHERE c.agency_id IN (${ph})
           AND (c.compliance_archived_at IS NULL)
           ${caseloadFilter}
           ${clientSearch}
           ORDER BY COALESCE(c.full_name, c.initials) ASC
           LIMIT ${lim}`,
          [...ids, ...scope.params, ...searchParams]
        );
        for (const c of rows || []) {
          const aid = Number(c.agency_id);
          upsertClientRow(map, c, aid, agencyDisplayName(nameMap, aid), agencyIconUrl(nameMap, aid));
        }
    } catch {
      try {
        const scope = hubClientScope(userId);
        const fallbackFilter = `AND ${scope.sql}`;
        const [rows] = await pool.execute(
          `SELECT ${CLIENT_SELECT_CORE}
           ${CLIENT_FROM_JOIN}
           WHERE c.agency_id IN (${ph})
             ${fallbackFilter}
             ${clientSearch}
           ORDER BY COALESCE(c.full_name, c.initials, c.identifier_code) ASC
           LIMIT ${lim}`,
          [...ids, ...scope.params, ...searchParams]
        );
        for (const c of rows || []) {
          const aid = Number(c.agency_id);
          upsertClientRow(map, c, aid, agencyDisplayName(nameMap, aid), agencyIconUrl(nameMap, aid));
        }
      } catch {
        /* ignore */
      }
    }
  }

  if (wantRecent) {
    try {
      const [smsRows] = await pool.execute(
        `SELECT ml.client_id, ml.agency_contact_id, ml.agency_id, MAX(ml.created_at) AS last_at
         FROM message_logs ml
         WHERE ml.agency_id IN (${ph})
           AND (ml.user_id = ? OR ml.assigned_user_id = ?)
           AND (ml.client_id IS NOT NULL OR ml.agency_contact_id IS NOT NULL)
         GROUP BY ml.client_id, ml.agency_contact_id, ml.agency_id
         ORDER BY last_at DESC
         LIMIT ${lim}`,
        [...ids, userId, userId]
      );
      for (const r of smsRows || []) {
        const aid = Number(r.agency_id);
        const agencyName = agencyDisplayName(nameMap, aid);
        if (r.client_id) {
          const [clients] = await pool.execute(
            `SELECT ${CLIENT_SELECT_CORE}
             ${CLIENT_FROM_JOIN}
             WHERE c.id = ? AND c.agency_id = ? LIMIT 1`,
            [r.client_id, aid]
          );
          if (clients?.[0]) {
            upsertClientRow(
              map,
              { ...clients[0], last_at: r.last_at },
              aid,
              agencyName,
              agencyIconUrl(nameMap, aid)
            );
          }
        } else if (r.agency_contact_id) {
          const [contacts] = await pool.execute(
            `SELECT id, full_name, email, phone, client_id FROM agency_contacts
             WHERE id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1`,
            [r.agency_contact_id, aid]
          );
          const c = contacts?.[0];
          if (c) {
            upsertPerson(map, formatPersonKey('contact', c.id, aid), {
              displayName: c.full_name || c.email || c.phone || `Contact #${c.id}`,
              kinds: ['contact', 'external'],
              contactId: c.id,
              clientId: c.client_id || null,
              email: c.email,
              phone: c.phone,
              relationshipMeta: 'Agency contact',
              smsOptIn: !!c.phone,
              occurredAt: r.last_at,
              agencyId: aid,
              agencyName
            });
          }
        }
      }
    } catch {
      /* ignore */
    }

    try {
      const currentAccess = await currentChatCollectionFilterSql(userId, 't', { strictAgencyIds: ids, threadTypes: ['direct'] });
      const [dmRows] = await pool.execute(
        `SELECT other.user_id AS other_user_id, t.agency_id, MAX(lm.created_at) AS last_at
         FROM chat_threads t
         INNER JOIN chat_thread_participants me ON me.thread_id = t.id AND me.user_id = ?
         INNER JOIN chat_thread_participants other ON other.thread_id = t.id AND other.user_id <> ?
         LEFT JOIN chat_messages lm ON lm.id = (
           SELECT m.id FROM chat_messages m WHERE m.thread_id = t.id AND ${familyMessageVisibilitySql(userId)} ORDER BY m.id DESC LIMIT 1
         )
         WHERE t.agency_id IN (${ph}) AND t.thread_type = 'direct' AND ${currentAccess}
         GROUP BY other.user_id, t.agency_id
         ORDER BY last_at DESC
         LIMIT ${lim}`,
        [userId, userId, ...ids]
      );
      for (const r of dmRows || []) {
        if (!r.other_user_id) continue;
        const aid = Number(r.agency_id);
        const person = await resolveHubPerson({
          agencyId: aid,
          userId,
          personKey: formatPersonKey('user', r.other_user_id, aid)
        });
        if (person) {
          map.set(person.personKey, {
            ...person,
            occurredAt: r.last_at,
            agencyId: aid,
            agencyName: agencyDisplayName(nameMap, aid) || person.agencyName || null
          });
        }
      }
    } catch {
      /* ignore */
    }
  }

  return finalizePeople(map, inboxByAgency, lim, {
    userId, sortRecent: mode === 'recent' || mode === 'suggested' || mode === 'sent'
  });
}

/**
 * Search people across directory, guardians, clients, contacts.
 * Matches name, initials, identifier code, email, phone.
 * When agencyIds is provided, searches every tenant the viewer belongs to.
 */
export async function searchHubPeople({ agencyId, agencyIds = null, userId, q, limit = 20 }) {
  const query = String(q || '').trim();
  const ids = [...new Set((agencyIds?.length ? agencyIds : [agencyId]).map(Number).filter((n) => n > 0))];
  if (!ids.length || query.length < 2) return [];

  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const nameMap = await loadAgencyNameMap(ids);
  const inboxByAgency = await buildInboxMap(ids, userId);
  const map = new Map();

  for (const aid of ids) {
    const agencyName = agencyDisplayName(nameMap, aid);
    const [dir, guardians, clients, contacts] = await Promise.all([
      searchCommunicationDirectory({ agencyId: aid, q: query, limit: lim }),
      searchGuardians({ agencyId: aid, q: query, limit: lim, viewerUserId: userId }),
      searchClients({ agencyId: aid, q: query, limit: lim, userId }),
      listMyAgencyContactsAsPeople({ agencyIds: [aid], q: query, limit: lim, userId })
    ]);

    for (const d of dir || []) {
      const kinds =
        d.kind === 'school_staff'
          ? ['school_staff']
          : d.kind === 'school_contact'
            ? ['external', 'school_contact']
            : ['employee', 'staff', 'team'];
      const key =
        d.kind === 'school_contact'
          ? `email:${String(d.email || '').toLowerCase()}@${aid}`
          : formatPersonKey('user', d.id, aid);
      upsertPerson(map, key, {
        displayName: d.name,
        kinds,
        userId: d.kind === 'school_contact' ? null : d.id,
        email: d.email,
        relationshipMeta: d.meta || d.role || null,
        portalAccess: d.kind !== 'school_contact',
        agencyId: aid,
        agencyName
      });
    }

    for (const g of guardians) {
      const clientLabel = g.client_name || g.client_initials || `Client #${g.client_id}`;
      upsertPerson(map, formatPersonKey('user', g.id, aid), {
        displayName: [g.first_name, g.last_name].filter(Boolean).join(' ') || g.email,
        kinds: ['guardian'],
        userId: g.id,
        clientId: g.client_id,
        email: g.email,
        phone: g.phone,
        relationshipMeta: `Guardian of ${clientLabel}`,
        portalAccess: true,
        smsOptIn: !!g.phone,
        agencyId: aid,
        agencyName,
        clientStatusKey: g.client_status_key || null,
        clientType: g.client_type || null
      });
    }

    for (const c of clients) {
      upsertClientRow(map, c, aid, agencyName, agencyIconUrl(nameMap, aid));
    }

    for (const contact of contacts) upsertPerson(map, contact.personKey, contact);
  }

  return rankPeopleByQuery(await finalizePeople(map, inboxByAgency, lim * 2, { userId }), query).slice(0, lim);
}

/**
 * Resolve a personKey to hydrated person + methods (for selection / send).
 */
export async function resolveHubPerson({ agencyId, userId, personKey }) {
  const parsed = parsePersonKey(personKey);
  if (!parsed) return null;
  const resolvedAgencyId = parsed.agencyId || agencyId;
  if (!resolvedAgencyId) return null;

  const nameMap = await loadAgencyNameMap([resolvedAgencyId]);
  const agencyName = agencyDisplayName(nameMap, resolvedAgencyId);
  const scopedKey =
    parsed.type === 'email' || parsed.type === 'phone'
      ? `${parsed.type}:${parsed.value}`
      : formatPersonKey(parsed.type, parsed.id, resolvedAgencyId);

  let seed = {
    personKey: scopedKey,
    displayName: '',
    kinds: [],
    userId: null,
    clientId: null,
    contactId: null,
    email: null,
    phone: null,
    relationshipMeta: null,
    portalAccess: false,
    smsOptIn: false,
    agencyId: resolvedAgencyId,
    agencyName
  };

  if (parsed.type === 'user') {
    const [rows] = await pool.execute(
      `SELECT id, first_name, last_name, email, work_email, work_phone, work_phone_extension, work_location,
              COALESCE(phone_number, personal_phone, work_phone) AS phone,
              role, status, is_archived
       FROM users WHERE id = ? LIMIT 1`,
      [parsed.id]
    );
    const u = rows?.[0];
    if (!u) return null;
    const status = String(u.status || '').toUpperCase();
    const archived =
      u.is_archived === 1 ||
      u.is_archived === true ||
      ['ARCHIVED', 'INACTIVE', 'INACTIVE_EMPLOYEE', 'TERMINATED', 'TERMINATED_PENDING', 'DELETED'].includes(status) ||
      status.includes('ARCHIV') ||
      status.startsWith('INACTIVE');
    if (archived) return null;
    const role = String(u.role || '').toLowerCase();
    const kinds =
      role === 'client_guardian' || role === 'guardian'
        ? ['guardian']
        : role === 'client'
          ? ['client']
          : role === 'school_staff'
            ? ['school_staff']
            : TEAM_ROLES.has(role)
              ? ['employee', 'staff', 'team']
              : ['employee'];
    const isAgencyStaff = TEAM_ROLES.has(role) || role === 'school_staff';
    seed = {
      ...seed,
      displayName: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
      kinds,
      userId: u.id,
      email: u.work_email || u.email,
      phone: isAgencyStaff ? u.work_phone || null : u.phone,
      workEmail: isAgencyStaff ? u.work_email || u.email || null : null,
      workPhone: isAgencyStaff ? u.work_phone || null : null,
      workPhoneExtension: isAgencyStaff ? u.work_phone_extension || null : null,
      workLocation: isAgencyStaff ? u.work_location || null : null,
      relationshipMeta:
        role === 'school_staff' && agencyName
          ? `School staff · ${agencyName}`
          : role,
      portalAccess: true
    };
    if (role === 'client') {
      try {
        const [links] = await pool.execute(
          `SELECT c.id, c.full_name, c.initials, c.client_type, c.contact_phone, c.email AS client_email,
                  cs.status_key AS client_status_key
           FROM clients c
           LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
           INNER JOIN client_guardians cg
             ON cg.client_id = c.id
            AND cg.guardian_user_id = ?
            AND cg.access_enabled = 1
            AND LOWER(COALESCE(cg.relationship_type, cg.relationship_title, '')) = 'self'
           WHERE c.agency_id = ?
           LIMIT 2`,
          [u.id, resolvedAgencyId]
        );
        if (links?.length === 1) {
          seed.clientId = links[0].id;
          seed.clientType = links[0].client_type || null;
          seed.clientStatusKey = links[0].client_status_key || null;
          seed.email = seed.email || links[0].client_email || null;
          seed.phone = seed.phone || links[0].contact_phone || null;
          seed.relationshipMeta = clientMeta(links[0]);
          seed.smsOptIn = !!seed.phone;
        }
      } catch {
        /* ignore */
      }
    } else if (role === 'client_guardian' || role === 'guardian') {
      try {
        const [links] = await pool.execute(
          `SELECT c.id, c.full_name, c.initials, c.client_type, cs.status_key AS client_status_key,
                  cg.access_enabled
           FROM client_guardians cg
           INNER JOIN clients c ON c.id = cg.client_id
           LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
           WHERE cg.guardian_user_id = ? AND c.agency_id = ? AND cg.access_enabled = 1
           ORDER BY cg.access_enabled DESC, c.id ASC
           LIMIT 2`,
          [u.id, resolvedAgencyId]
        );
        if (links?.length === 1) {
          seed.clientId = links[0].id;
          seed.clientType = links[0].client_type || null;
          seed.clientStatusKey = links[0].client_status_key || null;
          seed.portalAccess = links[0].access_enabled === 1 || links[0].access_enabled === true;
          seed.relationshipMeta = `Guardian of ${links[0].full_name || links[0].initials || links[0].id}`;
        } else if (links?.length > 1) {
          seed.relationshipMeta = 'Guardian of multiple clients — choose a client to message securely';
        }
      } catch {
        /* ignore */
      }
      seed.smsOptIn = !!seed.phone;
    }
  } else if (parsed.type === 'client') {
    const [rows] = await pool.execute(
      `SELECT ${CLIENT_SELECT_CORE}
       ${CLIENT_FROM_JOIN}
       WHERE c.id = ? AND c.agency_id = ? LIMIT 1`,
      [parsed.id, resolvedAgencyId]
    );
    const c = rows?.[0];
    if (!c) return null;
    const smsDenied = c.session_sms_opt_in === 0 || c.session_sms_opt_in === false;
    seed = {
      ...seed,
      displayName: clientDisplayName(c),
      kinds: ['client'],
      clientId: c.id,
      userId: c.user_id || null,
      email: c.email,
      phone: c.contact_phone,
      relationshipMeta: clientMeta(c),
      schoolName: c.school_name || null,
      guardianAccessLabel: clientGuardianAccessLabel(c),
      agencyIconUrl: agencyIconUrl(nameMap, resolvedAgencyId),
      portalAccess: !!(c.user_id || c.guardian_portal_enabled === 1 || c.guardian_portal_enabled === true),
      guardianPortalEnabled: !!(c.guardian_portal_enabled === 1 || c.guardian_portal_enabled === true),
      smsOptIn: !!c.contact_phone && !smsDenied,
      clientStatusKey: c.client_status_key || null,
      clientType: c.client_type || null
    };
  } else if (parsed.type === 'contact') {
    let c = null;
    try {
      const [rows] = await pool.execute(
        `SELECT id, full_name, email, phone, client_id, relationship_type FROM agency_contacts
         WHERE id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1`,
        [parsed.id, resolvedAgencyId]
      );
      c = rows?.[0] || null;
    } catch {
      const [rows] = await pool.execute(
        `SELECT id, full_name, email, phone, client_id FROM agency_contacts
         WHERE id = ? AND agency_id = ? AND is_active = TRUE LIMIT 1`,
        [parsed.id, resolvedAgencyId]
      );
      c = rows?.[0] || null;
    }
    if (!c) return null;
    seed = {
      ...seed,
      displayName: c.full_name || c.email || c.phone,
      kinds: ['contact', 'external'],
      contactId: c.id,
      clientId: c.client_id,
      email: c.email,
      phone: c.phone,
      relationshipMeta: c.relationship_type
        ? `Contact · ${String(c.relationship_type).replace(/_/g, ' ')}`
        : 'Agency contact',
      smsOptIn: !!c.phone
    };
  } else if (parsed.type === 'email') {
    seed = {
      ...seed,
      displayName: parsed.value,
      kinds: ['external'],
      email: parsed.value,
      relationshipMeta: 'External email'
    };
  } else if (parsed.type === 'phone') {
    seed = {
      ...seed,
      displayName: parsed.value,
      kinds: ['external'],
      phone: parsed.value,
      relationshipMeta: 'External phone',
      smsOptIn: true
    };
  }

  const originalPerson = seed;
  [seed] = await scopeHubPeople([seed], userId);
  if (!seed) seed = await ownEmailCorrespondent(originalPerson, userId);
  if (!seed) return null;
  [seed] = await enrichHubSchoolStaff([seed]);
  let photoUrl = null;
  let title = seed.title || null;
  if (seed.userId) {
    try {
      const [pr] = await pool.execute(
        `SELECT profile_photo_path, title, status FROM users WHERE id = ? LIMIT 1`,
        [seed.userId]
      );
      const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
      photoUrl = publicUploadsUrlFromStoredPath(pr?.[0]?.profile_photo_path) || null;
      title = title || pr?.[0]?.title || null;
      if (pr?.[0]?.status) seed.userStatus = pr[0].status;
    } catch {
      /* ignore */
    }
  }

  const hasAppInbox = await actorHasAppInbox(resolvedAgencyId, userId);
  let { methods, preferredMethod, secureDefault, isActiveClient, canInviteToPortal, portalReady } =
    buildMethods({
    kinds: seed.kinds,
    hasUserId: !!seed.userId,
    hasPhone: !!seed.phone,
    smsOk: seed.smsOptIn,
    hasEmail: !!seed.email,
    hasAppInbox,
    clientStatusKey: seed.clientStatusKey,
    clientType: seed.clientType,
    portalAccess: !!seed.portalAccess,
    userStatus: seed.userStatus || null
  });

  const [actors] = await pool.execute('SELECT role FROM users WHERE id = ? LIMIT 1', [userId]);
  if (['client', 'client_guardian'].includes(String(actors[0]?.role).toLowerCase())) {
    methods = methods.filter((m) => m.id !== 'internal');
    if (methods.some((m) => m.id === 'secure' && m.available)) { preferredMethod = 'secure'; secureDefault = true; }
  }

  // Received work messages are always accessible. Recipient availability is
  // consulted only for an explicit send-at-next-availability request.
  const deliveryGate = null;

  let senderGate = null;
  try {
    const { resolveSenderDeliveryGate } = await import('./hubRecipientDelivery.service.js');
    senderGate = await resolveSenderDeliveryGate({
      agencyId: resolvedAgencyId,
      userId
    });
  } catch (e) {
    console.warn('[resolveHubPerson] senderGate:', e?.message || e);
  }

  let clientMessaging = null;
  if (seed.clientId) {
    try {
      clientMessaging = await loadClientMessagingContext({
        clientId: seed.clientId,
        agencyId: resolvedAgencyId,
        actorUserId: userId,
        selectedUserId: (seed.kinds || []).includes('guardian') ? seed.userId || null : null
      });
    } catch (e) {
      console.warn('[resolveHubPerson] clientMessaging:', e?.message || e);
    }
  }

  if ((seed.kinds || []).includes('client') && clientMessaging) {
    // A guardian-enabled record is not an account owned by the child. Shared
    // delivery is independent of the client's own portal/email availability.
    seed.portalAccess = clientMessaging.clientHasPortal === true;
    ({ methods, preferredMethod, secureDefault, isActiveClient, canInviteToPortal, portalReady } =
      buildMethods({
        kinds: seed.kinds,
        hasUserId: !!seed.userId,
        hasPhone: !!seed.phone,
        smsOk: seed.smsOptIn,
        hasEmail: !!seed.email,
        hasAppInbox,
        clientStatusKey: seed.clientStatusKey,
        clientType: seed.clientType,
        portalAccess: seed.portalAccess,
        userStatus: seed.userStatus || null,
        sharedSecureAvailable: clientMessaging.sharedSecureAvailable === true,
        sharedSecureReason: clientMessaging.sharedSecureReason || null
      }));
  }
  return {
    ...seed,
    methods,
    preferredMethod,
    secureDefault,
    isActiveClient,
    canInviteToPortal,
    portalReady,
    photoUrl,
    title,
    deliveryGate,
    senderGate,
    clientMessaging
  };
}

async function loadClientMessagingContext({ clientId, agencyId, actorUserId, selectedUserId = null } = {}) {
  const cid = Number(clientId || 0);
  if (!cid) return null;

  const [clientRows] = await pool.execute(
    `SELECT c.id, c.agency_id, c.full_name, c.initials, c.email, c.contact_phone, c.guardian_portal_enabled,
            c.client_type, c.session_sms_opt_in, cs.status_key AS client_status_key,
            (
              SELECT cg.guardian_user_id
              FROM client_guardians cg
              WHERE cg.client_id = c.id
                AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(cg.permissions_json, '$.relationshipRevoked')), 'false') <> 'true'
                AND cg.access_enabled = 1
                AND LOWER(COALESCE(cg.relationship_type, cg.relationship_title, '')) = 'self'
              LIMIT 1
            ) AS user_id
     FROM clients c
     LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
     WHERE c.id = ? AND (? IS NULL OR c.agency_id = ?)
     LIMIT 1`,
    [cid, agencyId || null, agencyId || null]
  );
  const client = clientRows?.[0] || null;
  if (!client) return null;

  const resolvedAgencyId = Number(agencyId || client.agency_id) || null;
  const smsDenied = client.session_sms_opt_in === 0 || client.session_sms_opt_in === false;
  const thread = await buildClientThreadContext({
    clientId: cid,
    agencyId: resolvedAgencyId,
    actorUserId,
    clientSeed: {
      displayName: client.full_name || client.initials || `Client #${cid}`,
      userId: client.user_id || null,
      email: client.email || null,
      phone: client.contact_phone || null,
      smsOptIn: !!client.contact_phone && !smsDenied,
      portalAccess: !!(client.user_id || client.guardian_portal_enabled),
      clientStatusKey: client.client_status_key || null,
      clientType: client.client_type || null
    }
  });

  const guardians = thread.linkedGuardians || [];
  const portalGuardians = thread.portalGuardians || [];
  const selfPortal = guardians.find((g) => g.isSelf && g.portalAccess) || null;

  const eligibleGuardians = guardians.filter((guardian) => guardian.sharedSecureEligible);
  let talkingToUserId = selectedUserId ? Number(selectedUserId) : null;
  if (talkingToUserId && !eligibleGuardians.some((g) => Number(g.userId) === talkingToUserId)) {
    talkingToUserId = null;
  }
  if (!talkingToUserId) {
    const fromKey = thread.defaultTalkingToPersonKey
      ? parsePersonKey(thread.defaultTalkingToPersonKey)
      : null;
    talkingToUserId =
      (fromKey?.type === 'user' && eligibleGuardians.some((g) => Number(g.userId) === Number(fromKey.id))
        ? fromKey.id
        : null) ||
      eligibleGuardians.find((g) => g.email)?.userId ||
      eligibleGuardians[0]?.userId ||
      (thread.clientHasPortal ? Number(client.user_id) || selfPortal?.userId : null) ||
      null;
  }

  const talkingTo = talkingToUserId
    ? guardians.find((g) => Number(g.userId) === Number(talkingToUserId)) ||
      (thread.clientParticipant && Number(thread.clientParticipant.userId) === Number(talkingToUserId)
        ? thread.clientParticipant
        : null)
    : null;

  return {
    clientId: cid,
    clientName: client.full_name || client.initials || `Client #${cid}`,
    clientEmail: client.email || null,
    clientUserId: thread.clientParticipant?.userId || (client.user_id ? Number(client.user_id) : null),
    clientPersonKey:
      thread.clientParticipant?.personKey || formatPersonKey('client', cid, resolvedAgencyId),
    clientHasPortal: !!thread.clientHasPortal,
    clientNoPortalBanner: !!thread.clientNoPortalBanner,
    sharedSecureAvailable: thread.sharedSecureAvailable === true,
    sharedSecureReason: thread.sharedSecureReason || null,
    guardianPortalEnabled: !!(client.guardian_portal_enabled === 1 || client.guardian_portal_enabled === true),
    clientStatusKey: client.client_status_key || null,
    guardians,
    portalGuardians,
    selfPortal,
    clientParticipant: thread.clientParticipant,
    talkingToUserId,
    talkingToName: talkingTo?.displayName || thread.talkingToName || null,
    defaultTalkingToPersonKey: talkingTo?.personKey || thread.defaultTalkingToPersonKey || null
  };
}

export async function loadChatTimeline({ agencyId, actorUserId, otherUserId, limit = 40, beforeId = null, channel = null, clientId = null }) {
  if (!otherUserId) return [];
  const targetAgencyId = Number(agencyId);
  if (!Number.isSafeInteger(targetAgencyId) || targetAgencyId < 1) {
    throw Object.assign(new Error('Choose an organization for this conversation'), { status: 400 });
  }
  try {
    // Keep authorized history within the selected person's organization. The
    // all-organizations inbox aggregates rows, not one person's private threads.
    const [threadRows] = await pool.execute(
      `SELECT t.id AS thread_id
       FROM chat_threads t
       INNER JOIN chat_thread_participants p_me
         ON p_me.thread_id = t.id AND p_me.user_id = ?
       INNER JOIN chat_thread_participants p_other
         ON p_other.thread_id = t.id AND p_other.user_id = ?
       WHERE t.thread_type IN ('direct', 'client_secure')
         AND t.agency_id = ?
         AND (t.thread_type <> 'direct' OR (SELECT COUNT(*) FROM chat_thread_participants all_members WHERE all_members.thread_id=t.id) = 2)
         AND (t.client_id IS NULL OR t.client_id = ?)
         AND NOT EXISTS(SELECT 1 FROM family_shared_conversations fs WHERE fs.thread_id=t.id AND (fs.client_id<>${Number(clientId)||0} OR fs.agency_id<>${Number(agencyId)||0}))
         AND NOT EXISTS(SELECT 1 FROM dependent_portal_threads dp WHERE dp.thread_id=t.id AND (dp.client_id<>${Number(clientId)||0} OR dp.agency_id<>${Number(agencyId)||0}))
       ORDER BY COALESCE(
         (SELECT MAX(m.created_at) FROM chat_messages m WHERE m.thread_id = t.id AND ${familyMessageVisibilitySql(actorUserId)}),
         t.updated_at,
         t.created_at
       ) DESC`,
      [actorUserId, otherUserId, targetAgencyId, clientId]
    );
    let threadIds = (threadRows || []).map((r) => Number(r.thread_id)).filter(Boolean);
    if (!threadIds.length && agencyId) {
      const [fallback] = await pool.execute(
        `SELECT tp.thread_id
         FROM chat_threads t
         JOIN chat_thread_participants tp ON tp.thread_id = t.id
         WHERE t.agency_id = ?
           AND t.thread_type IN ('direct', 'client_secure') AND (t.client_id IS NULL OR t.client_id = ?)
           AND (t.thread_type <> 'direct' OR (SELECT COUNT(*) FROM chat_thread_participants all_members WHERE all_members.thread_id=t.id) = 2)
           AND NOT EXISTS(SELECT 1 FROM family_shared_conversations fs WHERE fs.thread_id=t.id AND fs.client_id<>${Number(clientId)||0})
           AND NOT EXISTS(SELECT 1 FROM dependent_portal_threads dp WHERE dp.thread_id=t.id AND dp.client_id<>${Number(clientId)||0})
           AND tp.user_id IN (?, ?)
         GROUP BY tp.thread_id
         HAVING COUNT(DISTINCT tp.user_id) = 2
         LIMIT 1`,
        [agencyId, clientId, actorUserId, otherUserId]
      );
      threadIds = (fallback || []).map((r) => Number(r.thread_id)).filter(Boolean);
    }
    if (!threadIds.length) return [];

    const allowedThreadIds = [];
    for (const id of threadIds) {
      try { await assertThreadAccess(actorUserId, id); allowedThreadIds.push(id); } catch (e) { if (![403, 404].includes(e.status)) throw e; }
    }
    threadIds = allowedThreadIds;
    if (!threadIds.length) return [];
    const ph = threadIds.map(() => '?').join(',');
    const [rows] = await pool.execute(
      `SELECT m.id, m.thread_id, m.body, m.body_ciphertext, m.body_iv, m.body_auth_tag, m.created_at, m.sender_user_id,
              m.subject, m.topic_id, m.parent_message_id, m.encryption_key_id, t.message_channel,
              u.first_name AS sender_first_name, u.last_name AS sender_last_name,
              u.profile_photo_path AS sender_profile_photo_path, u.role AS sender_role, u.title AS sender_title
       FROM chat_messages m JOIN chat_threads t ON t.id = m.thread_id LEFT JOIN users u ON u.id = m.sender_user_id
       WHERE m.thread_id IN (${ph}) AND ${familyMessageVisibilitySql(actorUserId)}
         AND (t.message_channel<>'secure' OR t.agency_id=${Number(agencyId)||0})
         ${clientId ? `AND NOT EXISTS(SELECT 1 FROM client_secure_message_records other_child WHERE other_child.message_id=m.id AND other_child.client_id<>${Number(clientId)})` : ''}
         ${['secure', 'internal'].includes(channel) ? `AND t.message_channel = '${channel}'` : ''}
         ${Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0 ? 'AND m.id < ' + Number(beforeId) : ''}
         AND NOT EXISTS (SELECT 1 FROM chat_message_deletes d WHERE d.message_id = m.id AND d.user_id = ?)
       ORDER BY m.id DESC LIMIT ${Math.min(Math.max(Number(limit) || 40, 1), 200)}`, [...threadIds, actorUserId]
    );
    const messageIds = (rows || []).map((m) => Number(m.id)).filter(Boolean);

    // Other participants' read watermarks (for face-style read receipts on outbound).
    const readersByThread = new Map();
    try {
      const [readRows] = await pool.execute(
        `SELECT r.thread_id, r.user_id, r.last_read_message_id,
                u.first_name, u.last_name, u.profile_photo_path
         FROM chat_thread_reads r
         INNER JOIN users u ON u.id = r.user_id
         WHERE r.thread_id IN (${ph})
           AND r.user_id <> ?
           AND r.last_read_message_id IS NOT NULL`,
        [...threadIds, actorUserId]
      );
      for (const r of readRows || []) {
        const tid = Number(r.thread_id);
        const arr = readersByThread.get(tid) || [];
        arr.push({
          userId: Number(r.user_id),
          lastReadMessageId: Number(r.last_read_message_id) || 0,
          firstName: r.first_name || '',
          lastName: r.last_name || '',
          photoPath: r.profile_photo_path || null
        });
        readersByThread.set(tid, arr);
      }
    } catch {
      /* best-effort */
    }

    const attachmentsByMessage = new Map();
    const reactionsByMessage = new Map();
    if (messageIds.length) {
      try {
        const placeholders = messageIds.map(() => '?').join(',');
        const hasAnnouncementCol = await hasChatMessagesAnnouncementColumn(pool);
        const [attRows] = await pool.execute(
          `SELECT a.id, a.message_id, a.file_path, a.mime_type, a.file_kind, a.width, a.height,
                  a.byte_size, a.original_filename, t.message_channel, ${hasAnnouncementCol ? 'm.announcement_id' : 'NULL AS announcement_id'}
           FROM chat_message_attachments a
           JOIN chat_messages m ON m.id=a.message_id JOIN chat_threads t ON t.id=m.thread_id
           WHERE a.message_id IN (${placeholders})
           ORDER BY a.id ASC`,
          messageIds
        );
        for (const r of attRows || []) {
          const mid = Number(r.message_id);
          const arr = attachmentsByMessage.get(mid) || [];
          arr.push({
            id: Number(r.id),
            file_path: r.file_path,
            ...chatAttachmentAccessFields(r),
            mime_type: r.mime_type || null,
            file_kind: r.file_kind || 'file',
            original_filename: r.original_filename || null
          });
          attachmentsByMessage.set(mid, arr);
        }
      } catch {
        /* table may not exist on older deploys */
      }
      try {
        const placeholders = messageIds.map(() => '?').join(',');
        const [rxRows] = await pool.execute(
          `SELECT message_id, reaction_code, user_id
           FROM chat_message_reactions
           WHERE message_id IN (${placeholders})`,
          messageIds
        );
        const buckets = new Map();
        for (const r of rxRows || []) {
          const mid = Number(r.message_id);
          const code = String(r.reaction_code || '');
          if (!code) continue;
          let per = buckets.get(mid);
          if (!per) {
            per = new Map();
            buckets.set(mid, per);
          }
          let entry = per.get(code);
          if (!entry) {
            entry = { code, count: 0, mineActive: false };
            per.set(code, entry);
          }
          entry.count += 1;
          if (Number(r.user_id) === Number(actorUserId)) entry.mineActive = true;
        }
        for (const [mid, per] of buckets.entries()) {
          reactionsByMessage.set(mid, [...per.values()].sort((a, b) => b.count - a.count));
        }
      } catch {
        /* ignore */
      }
    }
    const schoolSenders = await enrichHubSchoolStaff((rows || []).filter(m => m.sender_role === 'school_staff')
      .map(m => ({ userId: m.sender_user_id, agencyId, kinds: ['school_staff'] })));
    const schoolsBySender = new Map(schoolSenders.map(p => [Number(p.userId), p.schoolNames]));
    const items = [];
    for (const m of rows || []) {
      let content;
      try { content = readChatMessageContent(m); }
      catch { content = { body: '[Encrypted message]', subject: null }; }
      const mid = Number(m.id);
      const senderId = Number(m.sender_user_id) || null;
      const direction = senderId === Number(actorUserId) ? 'outbound' : 'inbound';
      const senderName = [m.sender_first_name, m.sender_last_name].filter(Boolean).join(' ').trim() || null;
      const readers = readersByThread.get(Number(m.thread_id)) || [];
      const readBy =
        direction === 'outbound'
          ? readers
              .filter((r) => r.lastReadMessageId >= mid && r.userId !== senderId)
              .map((r) => ({
                userId: r.userId,
                firstName: r.firstName,
                lastName: r.lastName,
                displayName: [r.firstName, r.lastName].filter(Boolean).join(' ').trim() || 'Read',
                photoPath: r.photoPath
              }))
          : [];
      items.push({
        id: `chat-${m.id}`,
        channel: m.message_channel || 'internal',
        bodyPreview: String(content.body || ''),
        createdAt: m.created_at,
        direction,
        attachments: attachmentsByMessage.get(mid) || [],
        reactions: reactionsByMessage.get(mid) || [],
        sender: senderId
          ? {
              userId: senderId,
              firstName: m.sender_first_name || '',
              lastName: m.sender_last_name || '',
              displayName: senderName,
              title: m.sender_title || null,
              schoolNames: schoolsBySender.get(senderId) || [],
              photoPath: m.sender_profile_photo_path || null
            }
          : null,
        readBy,
        meta: { threadId: Number(m.thread_id), messageId: mid, topicId: m.topic_id || null, legacyRootMessageId: Number(m.parent_message_id || m.id), subject: content.subject }
      });
    }
    return items;
  } catch {
    return [];
  }
}

async function loadSmsTimeline({ agencyId, actorUserId, clientId, contactId, limit = 40, beforeId = null }) {
  if (!clientId && !contactId) return [];
  try {
    await resolveCommunicationResourcePrincipal({ id: actorUserId, role: 'provider' }, agencyId, { restrictBroadMailboxRole: true });
    const conversationId = `(SELECT c.id FROM communication_conversations c
      WHERE c.agency_id=message_logs.agency_id AND c.channel='sms'
        AND c.external_thread_id=message_logs.sms_thread_key
      ORDER BY c.id LIMIT 1) AS conversation_id`;
    let sql;
    let params;
    if (clientId) {
      sql = `SELECT id, body, direction, created_at, sms_thread_key, from_number, to_number, delivery_status, ${conversationId}
             FROM message_logs
             WHERE client_id = ?
               AND agency_id = ?
               AND (user_id = ? OR assigned_user_id = ? OR number_id IN (SELECT number_id FROM twilio_number_assignments WHERE user_id = ? AND is_active = 1 AND sms_access_enabled = 1))
             ${Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0 ? 'AND id < ' + Number(beforeId) : ''}
             ORDER BY id DESC
             LIMIT ${Math.min(Math.max(Number(limit) || 40, 1), 200)}`;
      params = [clientId, agencyId, actorUserId, actorUserId, actorUserId];
    } else {
      sql = `SELECT id, body, direction, created_at, sms_thread_key, from_number, to_number, delivery_status, ${conversationId}
             FROM message_logs
             WHERE agency_contact_id = ?
               AND agency_id = ?
               AND (user_id = ? OR assigned_user_id = ? OR number_id IN (SELECT number_id FROM twilio_number_assignments WHERE user_id = ? AND is_active = 1 AND sms_access_enabled = 1))
             ${Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0 ? 'AND id < ' + Number(beforeId) : ''}
             ORDER BY id DESC
             LIMIT ${Math.min(Math.max(Number(limit) || 40, 1), 200)}`;
      params = [contactId, agencyId, actorUserId, actorUserId, actorUserId];
    }
    const [rows] = await pool.execute(sql, params);
    return (rows || []).map((r) => ({
      id: `sms-${r.id}`,
      channel: 'sms',
      bodyPreview: String(r.body || ''),
      createdAt: r.created_at,
      direction: String(r.direction || '').toLowerCase().includes('in') ? 'inbound' : 'outbound',
      meta: { messageLogId: r.id, conversationId: r.conversation_id, smsThreadKey: r.sms_thread_key, fromNumber: r.from_number, toNumber: r.to_number, clientId, contactId, sendStatus: r.delivery_status || 'unknown' }
    }));
  } catch {
    return [];
  }
}

/**
 * Normalize email subject for thread matching (strip Re:/Fwd: prefixes).
 */
export function normalizeHubEmailSubjectKey(subject) {
  let s = String(subject || '')
    .trim()
    .toLowerCase();
  while (/^(re|fw|fwd)\s*:/i.test(s)) {
    s = s.replace(/^(re|fw|fwd)\s*:\s*/i, '');
  }
  return s || '(no subject)';
}

async function hubDepartmentEmailScope({ agencyId, userId }) {
  await resolveCommunicationResourcePrincipal({ id: userId, role: 'provider' }, agencyId, { restrictBroadMailboxRole: true });
  const [{ loadGroupEmailInboxScope }, { groupEmailConversationSql }] = await Promise.all([
    import('./unifiedInbox.service.js'), import('./groupEmailConversationPolicy.js')
  ]);
  const scope = groupEmailConversationSql(await loadGroupEmailInboxScope({ agencyId, userId }));
  return { ...scope, access: `(${scope.access} AND (c.inbox_id IS NULL OR EXISTS (SELECT 1 FROM communication_inboxes private_i WHERE private_i.id=c.inbox_id AND ${privateMailboxVisibilitySql(userId, 'private_i')})))` };
}

/**
 * Prior email messages for Hub outbound history (greyed quotes under the latest body).
 * Strictly scoped to the same subject thread (and optional conversation) — never all mail
 * for the participant (that mixed unrelated tickets into the quote).
 * Newest prior first; oldest last (marked original by the email HTML builder).
 */
export async function loadHubEmailHistoryForPerson({
  agencyId,
  actorUserId,
  email,
  agencyName = 'Team',
  subject = null,
  conversationId = null,
  limit = 8
} = {}) {
  if (!email) return [];
  const normalized = String(email).trim().toLowerCase();
  const cid = Number(conversationId || 0) || null;
  // No explicit conversation means new compose: never include earlier mail.
  if (!cid) return [];
  try {
    const groupScope = await hubDepartmentEmailScope({ agencyId, userId: actorUserId });
    const { stripEmailHistoryBody } = await import('./hubBrandedEmail.service.js');
    const [rows] = await pool.execute(
      `SELECT m.id AS message_id, m.conversation_id, m.direction, m.body_text, m.body_html, m.subject,
              m.from_json, m.sent_at, m.created_at, m.author_user_id,
              c.subject AS conv_subject,
              u.first_name AS author_first_name, u.last_name AS author_last_name
       FROM communication_messages m
       JOIN communication_conversations c ON c.id = m.conversation_id
       LEFT JOIN users u ON u.id = m.author_user_id
       WHERE c.agency_id = ?
         AND c.channel = 'email'
         AND c.id = ?
         AND EXISTS (
           SELECT 1 FROM communication_participants p
           WHERE p.conversation_id = c.id
             AND LOWER(COALESCE(p.email, '')) = ?
         )
         AND ${groupScope.access} AND (${groupScope.allowedGroup} OR ${HUB_EMAIL_ACTOR_SCOPE_SQL})
         AND COALESCE(m.is_internal_note, 0) = 0
         AND COALESCE(m.send_status, 'sent') = 'sent'
       ORDER BY COALESCE(m.sent_at, m.created_at) DESC, m.id DESC
       LIMIT 80`,
      [agencyId, cid, normalized, actorUserId, actorUserId, actorUserId]
    );

    const parseFrom = (raw) => {
      if (!raw) return null;
      if (typeof raw === 'object') return raw;
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    };

    const filtered = (rows || []).filter((r) => Number(r.conversation_id) === cid);

    const sliced = filtered.slice(0, Math.min(Math.max(Number(limit) || 8, 1), 12));
    return sliced.map((r, idx, arr) => {
      const from = parseFrom(r.from_json);
      const authorFromUser = [r.author_first_name, r.author_last_name].filter(Boolean).join(' ');
      const dir = String(r.direction || '').toLowerCase() === 'inbound' ? 'inbound' : 'outbound';
      const authorName =
        authorFromUser ||
        from?.name ||
        (dir === 'outbound' ? agencyName || 'Team' : from?.email || 'Participant');
      return {
        authorName,
        createdAt: r.sent_at || r.created_at,
        bodyText: stripEmailHistoryBody(r.body_html, r.body_text || r.subject),
        direction: dir,
        isOriginal: idx === arr.length - 1
      };
    });
  } catch (e) {
    console.warn('[loadHubEmailHistoryForPerson]', e?.message || e);
    return [];
  }
}

/**
 * Resolve an explicit Hub reply after checking recipient, tenant, and ownership.
 */
export async function resolveHubEmailReplyConversation({
  agencyId, email, explicitConversationId = null, actorUserId = null
} = {}) {
  // Only an explicit Reply continues a thread. New compose always creates one,
  // including when a previous conversation has the same subject and recipients.
  const cid = Number(explicitConversationId || 0);
  if (!cid) return null;
  const groupScope = await hubDepartmentEmailScope({ agencyId, userId: actorUserId });
  const [rows] = await pool.execute(
    `SELECT c.id FROM communication_conversations c
     WHERE c.id = ? AND c.agency_id = ? AND c.channel = 'email'
       AND EXISTS (SELECT 1 FROM communication_participants p
         WHERE p.conversation_id = c.id AND LOWER(p.email) = ?)
       AND ${groupScope.access} AND (${groupScope.allowedGroup} OR ${HUB_EMAIL_CONV_ACTOR_SCOPE_SQL})
     LIMIT 1`,
    [cid, agencyId, String(email || '').trim().toLowerCase(), actorUserId, actorUserId]
  );
  if (!rows?.length) {
    throw Object.assign(new Error('Conversation not found for this recipient'), { status: 404 });
  }
  return Number(rows[0].id);
}

export async function loadEmailTimeline({ agencyId, actorUserId, email, limit = 40, conversationId = null, beforeId = null }) {
  if (!email) return [];
  const normalized = String(email).trim().toLowerCase();
  const uid = Number(actorUserId || 0);
  if (!uid) return [];
  try {
    const groupScope = await hubDepartmentEmailScope({ agencyId, userId: uid });
    // Only this user's own mail to/from this address — never the shared mailbox dump.
    const [rows] = await pool.execute(
      `SELECT m.id AS message_id, m.conversation_id, m.direction, m.body_text, m.subject,
              m.from_json, m.to_json, m.cc_json, i.from_email AS inbox_from_email,
              m.sent_at, m.created_at, m.send_status, m.scheduled_send_at, m.undo_expires_at,
              c.subject AS conv_subject, c.agency_id AS conversation_agency_id,
              c.starred AS conversation_starred,
              i.identity_key AS inbox_key,
              (
                SELECT uc.opened_at FROM user_communications uc
                WHERE (uc.external_message_id = m.internet_message_id
                  OR JSON_UNQUOTE(JSON_EXTRACT(uc.metadata, '$.internetMessageId')) = m.internet_message_id)
                  AND m.internet_message_id IS NOT NULL
                ORDER BY uc.id DESC LIMIT 1
              ) AS opened_at,
              (
                SELECT uc.delivered_at FROM user_communications uc
                WHERE (uc.external_message_id = m.internet_message_id
                  OR JSON_UNQUOTE(JSON_EXTRACT(uc.metadata, '$.internetMessageId')) = m.internet_message_id)
                  AND m.internet_message_id IS NOT NULL
                ORDER BY uc.id DESC LIMIT 1
              ) AS delivered_at,
              (
                SELECT uc.id FROM user_communications uc
                WHERE (uc.external_message_id = m.internet_message_id
                  OR JSON_UNQUOTE(JSON_EXTRACT(uc.metadata, '$.internetMessageId')) = m.internet_message_id)
                  AND m.internet_message_id IS NOT NULL
                ORDER BY uc.id DESC LIMIT 1
              ) AS user_communication_id
       FROM communication_messages m
       JOIN communication_conversations c ON c.id = m.conversation_id
       LEFT JOIN communication_inboxes i ON i.id = c.inbox_id
       WHERE c.channel = 'email'
         AND c.agency_id = ?
         ${Number(conversationId) > 0 ? 'AND c.id = ' + Number(conversationId) : ''}
         AND EXISTS (
           SELECT 1 FROM communication_participants p
           WHERE p.conversation_id = c.id
             AND LOWER(COALESCE(p.email, '')) = ?
         )
         AND ${groupScope.access} AND (${groupScope.allowedGroup} OR ${HUB_EMAIL_ACTOR_SCOPE_SQL})
         AND COALESCE(m.is_internal_note, 0) = 0
         AND COALESCE(m.send_status, 'sent') <> 'cancelled'
       ${Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0 ? 'AND m.id < ' + Number(beforeId) : ''}
       ORDER BY m.id DESC
       LIMIT ${Math.min(Math.max(Number(limit) || 40, 1), 200)}`,
      [agencyId, normalized, uid, uid, uid]
    );
    const parseAddressJson = (raw, fallback) => {
      if (typeof raw !== 'string') return raw || fallback;
      try { return JSON.parse(raw); } catch { return fallback; }
    };
    const reactions = await listMessageReactions((rows || []).map((r) => r.message_id), uid);
    const attachments = new Map();
    if (rows.length) {
      const [atts] = await pool.execute(`SELECT a.*, m.conversation_id FROM communication_attachments a JOIN communication_messages m ON m.id = a.message_id WHERE a.message_id IN (${rows.map(() => '?').join(',')})`, rows.map((r) => r.message_id));
      for (const a of atts) { const list = attachments.get(Number(a.message_id)) || []; list.push({ id: a.id, original_filename: a.filename, mime_type: a.content_type, downloadPath: `/communications/conversations/${a.conversation_id}/attachments/${a.id}` }); attachments.set(Number(a.message_id), list); }
    }
    return (rows || []).map((r) => {
      const dir = String(r.direction || '').toLowerCase() === 'inbound' ? 'inbound' : 'outbound';
      const preview = compactEmailPreview(r.body_text || r.subject || r.conv_subject || '', Number.MAX_SAFE_INTEGER);
      const sendStatus = String(r.send_status || 'sent').toLowerCase();
      return {
        id: `email-msg-${r.message_id}`,
        channel: 'email',
        attachments: attachments.get(Number(r.message_id)) || [],
        reactions: reactions.get(Number(r.message_id)) || [],
        from: parseAddressJson(r.from_json, null),
        to: parseAddressJson(r.to_json, []),
        cc: parseAddressJson(r.cc_json, []),
        bodyPreview: preview,
        createdAt: r.sent_at || r.scheduled_send_at || r.created_at,
        direction: dir,
        meta: {
          conversationId: r.conversation_id,
          agencyId: r.conversation_agency_id,
          messageId: r.message_id,
          subject: r.subject || r.conv_subject,
          openedAt: r.opened_at || null,
          deliveredAt: r.delivered_at || null,
          userCommunicationId: r.user_communication_id || null,
          inboxKey: r.inbox_key || null,
          inboxEmail: r.inbox_from_email || null,
          sendStatus,
          scheduledSendAt: r.scheduled_send_at || null,
          undoExpiresAt: r.undo_expires_at || null,
          starred: !!(r.conversation_starred === 1 || r.conversation_starred === true)
        }
      };
    });
  } catch (e) {
    console.warn('[loadEmailTimeline]', e?.message || e);
    return [];
  }
}

/**
 * Mark a chat thread read through its latest message for this user.
 */
export async function markChatThreadReadToLatest({ threadId, userId, messageId, observedReadEpoch } = {}) {
  const tid=Number(threadId||0),uid=Number(userId||0),mid=Number(messageId||0);
  if (![tid,uid,mid].every(value=>Number.isSafeInteger(value)&&value>0)) return false;
  await assertThreadAccess(uid,tid);
  const receipt=await withReadEpoch(uid,observedReadEpoch,async db=>{
    const [[message]]=await db.execute(`SELECT m.id FROM chat_messages m WHERE m.thread_id=? AND m.id=?
      AND ${familyMessageVisibilitySql(uid)} AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`,[tid,mid,uid]);
    if(!message)return false;
    await db.execute(`INSERT INTO chat_thread_reads(thread_id,user_id,last_read_message_id,last_read_at,forced_unread)
      VALUES(?,?,?,NOW(),0) ON DUPLICATE KEY UPDATE
        last_read_message_id=GREATEST(COALESCE(last_read_message_id,0),VALUES(last_read_message_id)),last_read_at=NOW(),forced_unread=0`,[tid,uid,mid]);
    return true;
  });
  return receipt.applied && receipt.value===true;
}

/** Acknowledge the returned ordinary chat body; secure subjects use exact-message receipts. */
export async function markHubPersonRead({ userId, channel = 'internal', visibleItems = [], observedReadEpoch } = {}) {
  const uid=Number(userId||0);
  if(!uid || channel!=='internal')return {chat:0,email:0};
  const positions=new Map();
  for(const item of visibleItems){
    const tid=Number(item?.meta?.threadId),mid=Number(item?.meta?.messageId);
    if(item?.channel!==channel || ![tid,mid].every(value=>Number.isSafeInteger(value)&&value>0))continue;
    positions.set(tid,Math.max(positions.get(tid)||0,mid));
  }
  let chat=0;
  for(const [threadId,messageId] of positions) if(await markChatThreadReadToLatest({threadId,userId:uid,messageId,observedReadEpoch}))chat++;
  return {chat,email:0};
}

/** Rewind only the viewer's latest visible incoming message. */
export async function markChatThreadUnread({ threadId, userId } = {}) {
  const tid=Number(threadId||0),uid=Number(userId||0);
  if(!tid || !uid)return false;
  await assertThreadAccess(uid,tid);
  const receipt=await markUnreadEpoch(uid,async db=>{
    const [[last]]=await db.execute(`SELECT MAX(m.id) AS last_inbound FROM chat_messages m WHERE thread_id=?
      AND ${familyMessageVisibilitySql(uid)} AND sender_user_id<>?
      AND NOT EXISTS(SELECT 1 FROM chat_message_deletes d WHERE d.message_id=m.id AND d.user_id=?)`,[tid,uid,uid]);
    const lastInbound=Number(last?.last_inbound||0);
    if(!lastInbound)return false;
    await db.execute(`INSERT INTO chat_thread_reads(thread_id,user_id,last_read_message_id,last_read_at,forced_unread)
      VALUES(?,?,?,NOW(),1) ON DUPLICATE KEY UPDATE last_read_message_id=VALUES(last_read_message_id),last_read_at=NOW(),forced_unread=1`,[tid,uid,Math.max(0,lastInbound-1)]);
    await db.execute('DELETE FROM chat_message_views WHERE user_id=? AND message_id=?',[uid,lastInbound]);
    return true;
  });
  return receipt.value===true;
}

/**
 * Mark this person's Hub conversation unread again (chat + email).
 */
export async function markHubPersonUnread({ agencyId, userId, person } = {}) {
  const uid = Number(userId || 0);
  if (!uid || !person) return { chat: 0, email: 0 };
  const aid = Number(person.agencyId || agencyId || 0);
  if (!Number.isSafeInteger(aid) || aid < 1) throw Object.assign(new Error('Choose an organization for this conversation'), { status: 400 });
  let chat = 0;
  let email = 0;

  if (person.userId) {
    try {
      const currentAccess = await currentChatCollectionFilterSql(uid, 't', { strictAgencyId: aid });
      const [threadRows] = await pool.execute(
        `SELECT t.id AS thread_id
         FROM chat_threads t
         INNER JOIN chat_thread_participants p_me
           ON p_me.thread_id = t.id AND p_me.user_id = ?
         INNER JOIN chat_thread_participants p_other
           ON p_other.thread_id = t.id AND p_other.user_id = ?
         WHERE t.thread_type = 'direct' AND t.agency_id = ? AND ${currentAccess}`,
        [uid, Number(person.userId), aid]
      );
      for (const row of threadRows || []) {
        const ok = await markChatThreadUnread({ threadId: row.thread_id, userId: uid });
        if (ok) chat += 1;
      }
    } catch (e) {
      console.warn('[markHubPersonUnread] chat:', e?.message || e);
    }
  }

  const addr = String(person.email || '').trim().toLowerCase();
  if (addr) {
    try {
      const groupScope = await hubDepartmentEmailScope({ agencyId: aid, userId: uid });
      const CommunicationConversation = (await import('../models/CommunicationConversation.model.js'))
        .default;
      const params = [addr, uid, uid];
      const agencyClause = aid ? 'AND c.agency_id = ?' : '';
      if (aid) params.push(aid);
      const [convs] = await pool.execute(
        `SELECT DISTINCT c.id
         FROM communication_conversations c
         WHERE c.channel = 'email'
           AND NOT (${groupScope.isGroup})
           AND ${groupScope.access}
           AND c.archived_at IS NULL
           AND EXISTS (
             SELECT 1 FROM communication_participants p
             WHERE p.conversation_id = c.id
               AND LOWER(COALESCE(p.email, '')) = ?
           )
           AND ${HUB_EMAIL_CONV_ACTOR_SCOPE_SQL}
           ${agencyClause}`,
        params
      );
      for (const row of convs || []) {
        await CommunicationConversation.markUnread(row.id, uid);
        email += 1;
      }
    } catch (e) {
      console.warn('[markHubPersonUnread] email:', e?.message || e);
    }
  }

  return { chat, email };
}

/**
 * Merge-on-read timeline for a person.
 */
export async function getHubPersonTimeline({ agencyId, userId, personKey, limit = 60, conversationId = null, beforeId = null, channel = null, clientId = null }) {
  const person = await resolveHubPerson({ agencyId, userId, personKey });
  if (!person) return { person: null, items: [] };
  const aid = person.agencyId || agencyId;
  const secureClientId = channel === 'secure' && person.userId ? await resolveClientForSecureRecipients({ agencyId: aid, actorUserId: userId, recipientUserId: person.userId, clientId: clientId || person.clientId }) : clientId || person.clientId || null;

  if (Number.isSafeInteger(Number(beforeId)) && Number(beforeId) > 0) {
    let items = [];
    const args = { agencyId: aid, actorUserId: userId, beforeId, limit: 200, clientId: secureClientId };
    if (channel === 'email') items = await loadEmailTimeline({ ...args, email: person.email, conversationId });
    else if (channel === 'sms') items = await loadSmsTimeline({ ...args, clientId: person.clientId, contactId: person.contactId });
    else if (['internal', 'secure'].includes(channel)) items = await loadChatTimeline({ ...args, channel, otherUserId: person.userId });
    else throw Object.assign(new Error('Invalid history channel'), { status: 400 });
    return { person, items, hasMore: items.length === 200 };
  }
  const [chat, sms, email, pendingQueue, selectedEmail] = await Promise.all([
    loadChatTimeline({
      agencyId: aid,
      actorUserId: userId,
      otherUserId: person.userId, clientId: secureClientId, channel,
      limit
    }),
    loadSmsTimeline({
      agencyId: aid,
      actorUserId: userId,
      clientId: person.clientId,
      contactId: person.contactId,
      limit
    }),
    loadEmailTimeline({
      agencyId: aid,
      actorUserId: userId,
      email: person.email,
      limit
    }),
    listHubQueuedForPerson({
      userId,
      personKey,
      agencyId: aid,
      limit: 20
    }).catch(() => []),
    Number(conversationId) > 0
      ? loadEmailTimeline({ agencyId: aid, actorUserId: userId, email: person.email, conversationId, limit: 200 })
      : []
  ]);

  const normalizedChat = chat.map((item) => protectSecurePreview(item, channel));

  const pendingItems = (pendingQueue || []).map((r) => {
    const channel = String(r.channel || 'internal').toLowerCase();
    const resolvedChannel = channel;
    return {
      id: `hubq-${r.id}`,
      channel: resolvedChannel,
      bodyPreview: String(r.body || '').slice(0, 500),
      subject: r.subject || null,
      createdAt: r.scheduled_send_at || r.created_at,
      direction: 'outbound',
      attachments: [],
      reactions: [],
      sender: null,
      readBy: [],
      meta: {
        topicId: (typeof r.payload_json === 'string' ? JSON.parse(r.payload_json || '{}') : r.payload_json)?.topicId || null,
        subject: r.subject || null,
        queueId: Number(r.id),
        queueReason: r.queue_reason || 'undo_delay',
        scheduledSendAt: r.scheduled_send_at,
        sendStatus: 'scheduled'
      }
    };
  });

  const emailItems = [...new Map([...email, ...selectedEmail].map((m) => [m.id, m])).values()];
  const items = [...normalizedChat, ...sms, ...emailItems, ...pendingItems.map((item) => protectSecurePreview(item, channel))].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  return { person, items };
}

/**
 * Recent files for a person — attachments from email messages + chat file markers.
 */
export async function getHubPersonFiles({ agencyId, userId, personKey, limit = 20 }) {
  const { person, items } = await getHubPersonTimeline({ agencyId, userId, personKey, limit: 80 });
  if (!person) return { person: null, files: [] };
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const files = [];

  // Pull attachments from communication_attachments for this person's email threads
  if (person.email) {
    try {
      const email = String(person.email).trim().toLowerCase();
      const uid = Number(userId || 0);
      if (uid) {
        const aid = Number(person.agencyId || agencyId);
        const groupScope = await hubDepartmentEmailScope({ agencyId: aid, userId: uid });
        const [rows] = await pool.execute(
        `SELECT a.id, a.filename, m.conversation_id, a.content_type, a.created_at, m.id AS message_id, m.subject
         FROM communication_attachments a
         JOIN communication_messages m ON m.id = a.message_id
         JOIN communication_conversations c ON c.id = m.conversation_id
         WHERE c.channel = 'email' AND c.agency_id = ?
           AND EXISTS (
             SELECT 1 FROM communication_participants p
             WHERE p.conversation_id = c.id
               AND LOWER(COALESCE(p.email, '')) = ?
           )
           AND ${groupScope.access} AND (${groupScope.allowedGroup} OR ${HUB_EMAIL_ACTOR_SCOPE_SQL})
           AND COALESCE(m.is_internal_note, 0)=0 AND COALESCE(m.send_status,'sent')<>'cancelled'
         ORDER BY COALESCE(a.created_at, m.created_at) DESC, a.id DESC
         LIMIT 40`,
        [aid, email, uid, uid, uid]
      );
      for (const r of rows || []) {
        files.push({
          id: `att-${r.id}`,
          name: r.filename || 'Attachment',
          downloadPath: `/communications/conversations/${r.conversation_id}/attachments/${r.id}`,
          channel: 'email',
          createdAt: r.created_at,
          subject: r.subject || null
        });
      }
      }
    } catch (e) {
      console.warn('[getHubPersonFiles] attachments:', e?.message || e);
    }
  }

  // Real attachments from chat/internal timeline + email rows already collected above
  for (const item of items || []) {
    const channel = item.channel || 'internal';
    const atts = Array.isArray(item.attachments) ? item.attachments : [];
    for (const a of atts) {
      const name =
        a.original_filename ||
        a.filename ||
        (a.file_path ? String(a.file_path).split('/').pop() : null) ||
        'Attachment';
      files.push({
        id: `chat-att-${a.id || `${item.id}-${name}`}`,
        name,
        url: a.file_url || a.url || null,
        downloadPath: a.downloadPath || null,
        channel,
        createdAt: item.createdAt,
        mimeType: a.mime_type || a.content_type || null
      });
    }
    // Fallback heuristic only when timeline had no structured attachments
    if (atts.length) continue;
    const preview = String(item.bodyPreview || '');
    const fileLike =
      /\.(pdf|docx?|xlsx?|pptx?|png|jpe?g|gif|webp|zip)\b/i.test(preview) ||
      /uploaded|attachment|shared a file/i.test(preview);
    if (!fileLike) continue;
    files.push({
      id: `tl-${item.id}`,
      name: preview.slice(0, 80) || 'Shared file',
      url: null,
      channel,
      createdAt: item.createdAt
    });
  }

  // Dedupe by name+createdAt
  const seen = new Set();
  const out = [];
  for (const f of files) {
    const key = `${f.name}|${f.createdAt}|${f.channel}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(f);
    if (out.length >= lim) break;
  }
  return { person, files: out };
}

/**
 * Compact activity feed from the merged timeline.
 */
export async function getHubPersonActivity({ agencyId, userId, personKey, limit = 20 }) {
  const { person, items } = await getHubPersonTimeline({ agencyId, userId, personKey, limit: 60 });
  if (!person) return { person: null, activity: [] };
  const lim = Math.min(Math.max(Number(limit) || 20, 1), 50);
  const activity = (items || [])
    .slice()
    .reverse()
    .slice(0, lim)
    .map((item) => {
      const dir = item.direction === 'inbound' ? 'They' : 'You';
      const channel = item.channel || 'message';
      const opened = item.meta?.openedAt ? ' · Opened' : '';
      return {
        id: item.id,
        label: `${dir}: ${channel}${opened}`,
        channel,
        createdAt: item.createdAt,
        preview: String(item.bodyPreview || item.meta?.subject || '').slice(0, 120)
      };
    });
  return { person, activity };
}

/**
 * Send via the chosen method. Returns threadRef for UI refresh.
 * Chat/SMS actual posting is done by controller invoking existing handlers;
 * email is sent here via composeNewEmail.
 */
export async function prepareHubSend({ agencyId, userId, personKey, method }) {
  const person = await resolveHubPerson({ agencyId, userId, personKey });
  if (!person) {
    const err = new Error('Person not found');
    err.status = 404;
    throw err;
  }
  const m = (person.methods || []).find((x) => x.id === method);
  if (!m?.available) {
    const err = new Error(m?.reason || `Method ${method} is not available for this person`);
    err.status = 400;
    throw err;
  }
  return person;
}

export async function sendHubEmail({
  agencyId,
  userId,
  person,
  body,
  bodyHtml = null,
  subject,
  cc = null,
  bcc = null,
  attachments = null,
  fromAliasIdentityId = null,
  schedulePreset = null,
  scheduledSendAt = null,
  undoDelaySeconds = null,
  sendDuringNextAvailable = false,
  conversationId = null,
  mode = 'reply',
  toOverride = null,
  deliveryChoice = null,
  appointmentReplyRouting = false,
  intentContext = null
}) {
  if (!person.email) {
    const err = new Error('Person has no email address');
    err.status = 400;
    throw err;
  }
  const aid = Number(agencyId || person.agencyId || 0);
  if (!aid) {
    const err = new Error('agencyId is required to send email');
    err.status = 400;
    throw err;
  }
  const sendMode = ['new', 'reply', 'reply_all', 'forward'].includes(mode) ? mode : 'reply';
  const { ensureTenantMessageMailboxes } = await import('./tenantMessageMailboxes.service.js');
  const { buildNormalOutboundEmailHtml } = await import('./hubBrandedEmail.service.js');
  const EmailSenderIdentity = (await import('../models/EmailSenderIdentity.model.js')).default;
  const mailboxes = await ensureTenantMessageMailboxes(aid);
  let inbox = await findPersonalInbox({ agencyId: aid, userId }) || mailboxes.messagesInbox;
  let selectedIdentity = null;
  const aliasId = fromAliasIdentityId != null ? Number(fromAliasIdentityId) : null;
  if (aliasId) {
    selectedIdentity = await EmailSenderIdentity.findById(aliasId).catch(() => null);
    if (!selectedIdentity || selectedIdentity.is_active === 0 || Number(selectedIdentity.agency_id) !== aid || (/^personal_/.test(selectedIdentity.identity_key || '') && selectedIdentity.identity_key !== `personal_${userId}`)) {
      throw Object.assign(new Error('You cannot send from this mailbox'), { status: 403 });
    }
  }
  if (selectedIdentity) {
    const [selectedInboxes] = await pool.execute('SELECT * FROM communication_inboxes WHERE agency_id = ? AND sender_identity_id = ? AND is_active = 1 LIMIT 1', [aid, selectedIdentity.id]);
    if (!selectedInboxes[0] || (selectedInboxes[0].kind === 'personal' && Number(selectedInboxes[0].owner_user_id) !== Number(userId))) throw Object.assign(new Error('Selected work mailbox is not available'), { status: 400 });
    inbox = selectedInboxes[0];
  }
  if (!inbox?.id && mailboxes.messages?.id) {
    // Fallback: create minimal inbox row if ensure missed columns
    const [ins] = await pool.execute(
      `INSERT INTO communication_inboxes
        (agency_id, sender_identity_id, kind, identity_key, display_name, from_email, is_active)
       VALUES (?, ?, 'shared', 'messages', 'Messages', ?, 1)
       ON DUPLICATE KEY UPDATE sender_identity_id = VALUES(sender_identity_id), from_email = VALUES(from_email), is_active = 1`,
      [aid, mailboxes.messages.id, mailboxes.messages.from_email]
    );
    inbox = await (await import('../models/CommunicationInbox.model.js')).default.findById(
      ins.insertId ||
        (
          await pool.execute(
            `SELECT id FROM communication_inboxes WHERE agency_id = ? AND identity_key = 'messages' LIMIT 1`,
            [aid]
          )
        )[0]?.[0]?.id
    );
  }
  if (!inbox?.id) {
    const err = new Error('Could not provision messages@ mailbox for this agency');
    err.status = 400;
    throw err;
  }

  const { resolveEmailSendMailbox } = await import('./emailSendMailbox.service.js');
  const senderMailbox = await resolveEmailSendMailbox({ agencyId: aid, userId, inbox, appointmentReplyRouting });
  inbox = senderMailbox.inbox;
  const replyTo = senderMailbox.replyTo;

  const [agencyRows] = await pool.execute(
    `SELECT name, logo_url, logo_path, color_palette FROM agencies WHERE id = ? LIMIT 1`,
    [aid]
  );
  const agency = agencyRows?.[0] || {};
  const agencyName = agency.name || person.agencyName || 'Your care team';
  let logoUrl = null;
  try {
    const { resolveOrgLogoUrl } = await import('./publicFormBranding.service.js');
    logoUrl = resolveOrgLogoUrl(agency);
  } catch {
    logoUrl = agency.logo_url || null;
  }
  const [senderRows] = await pool.execute(
    `SELECT first_name, last_name, title, profile_photo_path FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  const su = senderRows?.[0] || {};
  const senderDisplayName = [su.first_name, su.last_name].filter(Boolean).join(' ') || 'Team member';
  const senderTitle = su.title || '';
  let senderPhotoUrl = null;
  try {
    const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');
    const { publicAppBaseUrl } = await import('./contactReminderToken.service.js');
    senderPhotoUrl = publicUploadsUrlFromStoredPath(su.profile_photo_path) || null;
    if (senderPhotoUrl?.startsWith('/')) {
      const base = publicAppBaseUrl();
      if (base) senderPhotoUrl = `${base}${senderPhotoUrl}`;
    }
  } catch {
    senderPhotoUrl = null;
  }

  const effectiveSubject = subject || `Message from ${agencyName}`;
  const replyConversationId = appointmentReplyRouting ? null : await resolveHubEmailReplyConversation({
    agencyId: aid,
    inboxId: inbox.id,
    email: person.email,
    subject: effectiveSubject,
    explicitConversationId: sendMode === 'new' ? null : conversationId,
    actorUserId: userId
  });

  let history = [];
  try {
    history = await loadHubEmailHistoryForPerson({
      agencyId: aid,
      actorUserId: userId,
      email: person.email,
      agencyName,
      subject: effectiveSubject,
      conversationId: sendMode === 'new' ? null : replyConversationId,
      limit: 8
    });
  } catch (e) {
    console.warn('[sendHubEmail] history:', e?.message || e);
    history = [];
  }

  const normalizeList = (list) => {
    if (!list) return [];
    let raw = [];
    if (typeof list === 'string') {
      raw = list
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((email) => ({ email }));
    } else if (Array.isArray(list)) {
      raw = list
        .map((item) => {
          if (typeof item === 'string') return { email: item.trim() };
          if (item?.email) return { email: String(item.email).trim(), name: item.name || null };
          return null;
        })
        .filter((x) => x?.email);
    }
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      const email = String(item.email || '')
        .trim()
        .toLowerCase();
      if (!email || seen.has(email)) continue;
      seen.add(email);
      out.push({ email: String(item.email).trim(), name: item.name || null });
    }
    return out;
  };

  const toListEarly = (() => {
    if (toOverride) {
      const list = normalizeList(toOverride);
      if (list.length) return list;
    }
    if (sendMode === 'forward') throw Object.assign(new Error('Forward recipient is required'), { status: 400 });
    return [{ email: person.email, name: person.displayName }];
  })();
  const primaryToEmailEarly = String(toListEarly[0]?.email || person.email || '')
    .trim()
    .toLowerCase();
  const ccListForHtml = normalizeList(cc).filter(
    (c) => String(c.email || '').toLowerCase() !== primaryToEmailEarly
  );

  // The send pipeline appends the author’s signature once. Do not embed it here.
  const html = buildNormalOutboundEmailHtml({
    agencyName,
    senderDisplayName,
    senderTitle,
    senderPhotoUrl,
    subject: effectiveSubject,
    toDisplayName: person.displayName || person.email,
    toEmail: person.email,
    ccList: ccListForHtml,
    bodyText: body,
    bodyHtml: bodyHtml || null,
    colorPalette: agency.color_palette,
    logoUrl,
    history,
    sentAt: new Date()
  });

  // Stable work/group Reply-To — Google Groups often mishandle plus-addresses.
  // Inbound routing uses RFC reply headers or an unambiguous provider thread ID.
  const crypto = await import('crypto');
  const replyRaw = crypto.randomBytes(24).toString('hex');
  const replyHash = crypto.createHash('sha256').update(replyRaw).digest('hex');

  const deliveryGate = null;

  let senderGate = person.senderGate || null;
  if (!senderGate) {
    try {
      const { resolveSenderDeliveryGate } = await import('./hubRecipientDelivery.service.js');
      senderGate = await resolveSenderDeliveryGate({ agencyId: aid, userId });
    } catch {
      senderGate = null;
    }
  }

  const resolvePresetDate = async (preset) => {
    const { resolveSchedulePresetAt } = await import('./availabilityWindow.service.js');
    const { DEFAULT_SCHEDULE_TZ } = await import('../utils/zonedWallTime.util.js');
    return resolveSchedulePresetAt(preset, {
      timeZone: senderGate?.timezone || deliveryGate?.timezone || DEFAULT_SCHEDULE_TZ
    });
  };

  // Explicit schedule vs undo delay (default 20s). Recipient hold / sender next-available win if later.
  let effectiveScheduledAt = null;
  let holdReason = null;
  if (scheduledSendAt) {
    const d = new Date(scheduledSendAt);
    if (!Number.isNaN(d.getTime()) && d.getTime() > Date.now() + 5000) effectiveScheduledAt = d;
  }
  if (!effectiveScheduledAt && schedulePreset) {
    effectiveScheduledAt = await resolvePresetDate(schedulePreset);
  }

  const wantSenderHold =
    !!sendDuringNextAvailable ||
    String(schedulePreset || '').toLowerCase() === 'next_available';
  if (wantSenderHold && senderGate?.sendAt) {
    const hold = new Date(senderGate.sendAt);
    if (!Number.isNaN(hold.getTime())) {
      if (!effectiveScheduledAt || hold > effectiveScheduledAt) {
        effectiveScheduledAt = hold;
        holdReason = holdReason || 'sender';
      }
    }
  }

  const toList = (() => {
    if (toOverride) {
      const list = normalizeList(toOverride);
      if (list.length) return list;
    }
    if (sendMode === 'forward') throw Object.assign(new Error('Forward recipient is required'), { status: 400 });
    return [{ email: person.email, name: person.displayName }];
  })();
  const primaryToEmail = String(toList[0]?.email || person.email || '')
    .trim()
    .toLowerCase();
  const ccList = normalizeList(cc).filter(
    (c) => String(c.email || '').toLowerCase() !== primaryToEmail
  );
  const bccList = normalizeList(bcc).filter((c) => {
    const e = String(c.email || '').toLowerCase();
    return e !== primaryToEmail && !ccList.some((x) => String(x.email || '').toLowerCase() === e);
  });

  let forwardedAttachments = [];
  if (sendMode === 'forward' && replyConversationId) {
    const [source] = await pool.execute("SELECT id FROM communication_messages WHERE conversation_id = ? AND COALESCE(is_internal_note, 0) = 0 AND send_status = 'sent' ORDER BY id DESC LIMIT 1", [replyConversationId]);
    if (source[0]) { const { loadOutboundAttachments } = await import('./communicationAttachments.service.js'); forwardedAttachments = await loadOutboundAttachments(source[0].id); }
  }
  const payload = {
    to: toList,
    cc: ccList,
    bcc: bccList,
    subject: effectiveSubject,
    text: body,
    html,
    attachments: [...forwardedAttachments, ...(Array.isArray(attachments) ? attachments : [])],
    fromDisplayName: senderDisplayName,
    replyTo,
    clientId: person.clientId || null,
    templateType: 'hub_email',
    mode: sendMode,
    availabilityChoiceRequired: true,
    deliveryChoice
  };

  if (effectiveScheduledAt) {
    payload.scheduledSendAt = effectiveScheduledAt.toISOString();
  } else {
    const secs =
      undoDelaySeconds != null && undoDelaySeconds !== ''
        ? Number(undoDelaySeconds)
        : 20;
    payload.undoDelaySeconds = Number.isFinite(secs) ? secs : 20;
  }

  const { composeNewEmail, replyToConversation } = await import('./unifiedInbox.service.js');
  let result;
  if (replyConversationId && sendMode !== 'forward') {
    result = await replyToConversation(replyConversationId, payload, { userId, intentContext });
    result = { ...result, id: replyConversationId, conversation: { id: replyConversationId } };
  } else {
    result = await composeNewEmail({
      agencyId: aid,
      inboxId: inbox.id,
      userId,
      payload,
      appointmentReplyRouting, intentContext
    });
  }

  const outConversationId = result?.id || result?.conversation?.id || replyConversationId || null;
  if (outConversationId) {
    try {
      const CommunicationConversation = (await import('../models/CommunicationConversation.model.js'))
        .default;
      await CommunicationConversation.markRead(outConversationId, userId);
    } catch (e) {
      console.warn('[sendHubEmail] markRead:', e?.message || e);
    }
  }
  if (outConversationId && replyHash) {
    try {
      await pool.execute(
        `INSERT INTO hub_email_reply_tokens (token_hash, agency_id, conversation_id, person_key, created_by_user_id, expires_at)
         VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 180 DAY))`,
        [replyHash, aid, outConversationId, person.personKey || null, userId]
      );
    } catch (e) {
      console.warn('[sendHubEmail] reply token:', e?.message || e);
    }
  }

  if (deliveryChoice === 'next_available' && result?.scheduledSendAt) {
    effectiveScheduledAt = new Date(result.scheduledSendAt);
    holdReason = 'recipient';
  }

  // Scheduling one outbound message must not snooze the whole conversation:
  // received replies remain readable while that send is queued.

  let scheduledSendAtLabel = null;
  if (effectiveScheduledAt) {
    try {
      const { formatReturnAt } = await import('./availabilityWindow.service.js');
      const { DEFAULT_SCHEDULE_TZ } = await import('../utils/zonedWallTime.util.js');
      scheduledSendAtLabel = formatReturnAt(
        effectiveScheduledAt,
        deliveryGate?.timezone || senderGate?.timezone || DEFAULT_SCHEDULE_TZ
      );
    } catch {
      scheduledSendAtLabel = null;
    }
  }

  return {
    channel: 'email',
    threadRef: { conversationId: outConversationId, messageId: result?.messageId || null },
    fromEmail: senderMailbox.fromEmail,
    replyTo: senderMailbox.replyTo,
    scheduled: !!result?.scheduled,
    sent: result?.sent === true,
    scheduledSendAt: result?.scheduledSendAt || effectiveScheduledAt?.toISOString() || null,
    scheduledSendAtLabel,
    undoExpiresAt: result?.undoExpiresAt || null,
    messageId: result?.messageId || null,
    deliveryGate: deliveryGate || null,
    senderGate: senderGate || null,
    holdReason
  };
}

export async function listHubMessageAliases({ agencyId, userId = null }) {
  const { listMessageAliasesForAgency } = await import('./tenantMessageMailboxes.service.js');
  return listMessageAliasesForAgency(agencyId, { userId });
}

/**
 * Agencies the sender may choose as "Send as / From tenant" in Hub compose.
 * Tenant agencies only (not schools, programs, or other nested orgs).
 * Super-admins: all active tenant agencies. Everyone else: memberships.
 */
export async function listHubSendAgencies({ userId, role = null } = {}) {
  const uid = Number(userId || 0);
  if (!uid) return [];
  const roleNorm = String(role || '').toLowerCase();
  const tenantTypeSql = `(
    organization_type IS NULL
    OR TRIM(organization_type) = ''
    OR LOWER(organization_type) IN ('agency', 'life_coach', 'consultant')
  )`;
  try {
    if (roleNorm === 'super_admin') {
      const [rows] = await pool.execute(
        `SELECT id, name, official_name, portal_url, custom_domain, logo_url, logo_path
         FROM agencies
         WHERE COALESCE(is_active, 1) = 1
           AND ${tenantTypeSql}
         ORDER BY name ASC
         LIMIT 500`
      );
      return (rows || []).map(mapHubSendAgency);
    }
    const User = (await import('../models/User.model.js')).default;
    const agencies = await User.getAgencies(uid);
    return (agencies || []).filter((a) => isHubSendAgencyType(a.organization_type || a.organizationType)).map(mapHubSendAgency);
  } catch (e) {
    console.warn('[listHubSendAgencies]', e?.message || e);
    return [];
  }
}

/**
 * Emoji/like on a communication message; notify other party in-app + optional messages@ ping.
 */
export { reactToHubMessage } from './hubMessageReactions.service.js';

export async function ensureHubChatThread({ agencyId, userId, otherUserId, messageChannel = 'internal' }) {
  const targetAgencyId = Number(agencyId);
  if (!Number.isSafeInteger(targetAgencyId) || targetAgencyId < 1) {
    throw Object.assign(new Error('Choose an organization for this conversation'), { status: 400 });
  }
  if (!otherUserId) {
    const err = new Error('Chat requires a user account on the other person');
    err.status = 400;
    throw err;
  }
  if (Number(userId) === Number(otherUserId)) {
    const err = new Error('You cannot send a direct message to yourself');
    err.status = 400;
    throw err;
  }
  // A new compose context may reuse only this organization's direct thread.
  // Unread activity in another organization must never choose the destination.
  const existing = await findExistingDirectThreadBetweenUsers(userId, otherUserId, {
    requestedAgencyId: targetAgencyId, strictAgencyId: targetAgencyId, messageChannel
  });
  if (existing?.threadId) return existing.threadId;
  return findOrCreateDirectThread(targetAgencyId, null, userId, otherUserId, messageChannel);
}

const HUB_CONTACT_RELATIONSHIPS = new Set([
  'parent',
  'school_staff',
  'case_manager',
  'referral_source',
  'other'
]);

function looksLikeEmail(q) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(q || '').trim());
}

function looksLikePhone(q) {
  const digits = String(q || '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

async function listHubChatGroups({ agencyIds, userId, limit = 8, q = '' } = {}) {
  const ids = [...new Set((agencyIds || []).map(Number).filter((n) => n > 0))];
  if (!ids.length || !userId) return [];
  await pruneUserCompanyEventConversations(userId);
  const lim = Math.min(Math.max(Number(limit) || 8, 1), 40);
  const query = String(q || '').trim();
  const like = query.length >= 2 ? likeParam(query) : null;
  try {
    const ph = ids.map(() => '?').join(',');
    const currentAccess = await currentChatCollectionFilterSql(userId, 't', { threadTypes: ['group', 'channel', 'team'] });
    const [rows] = await pool.execute(
      `SELECT t.id, t.name, t.agency_id, t.thread_type, COUNT(DISTINCT p.user_id) AS member_count,
       EXISTS (SELECT 1 FROM chat_messages gm WHERE gm.thread_id=t.id AND ${familyMessageVisibilitySql(userId, 'gm')} AND NOT EXISTS (SELECT 1 FROM chat_message_deletes hd WHERE hd.message_id=gm.id AND hd.user_id=${Number(userId) || 0})) AS has_messages,
       (SELECT COUNT(*) FROM chat_messages gm LEFT JOIN chat_thread_reads gr ON gr.thread_id=gm.thread_id AND gr.user_id=${Number(userId) || 0}
         WHERE gm.thread_id=t.id AND ${familyMessageVisibilitySql(userId, 'gm')} AND ${chatUnreadPredicate({ messageAlias: 'gm', readAlias: 'gr', userId })}
           AND NOT EXISTS (SELECT 1 FROM chat_message_deletes gd WHERE gd.message_id=gm.id AND gd.user_id=${Number(userId) || 0})) AS unread_count
       FROM chat_threads t
       INNER JOIN chat_thread_participants me ON me.thread_id = t.id AND me.user_id = ?
       LEFT JOIN chat_thread_participants p ON p.thread_id = t.id
       LEFT JOIN chat_thread_deletes td ON td.thread_id=t.id AND td.user_id=${Number(userId) || 0}
       WHERE t.thread_type IN ('group', 'channel', 'team')
         AND ${currentAccess} AND ${chatInboxVisibilitySql(userId)}
         AND td.deleted_at IS NULL AND NOT ${personalChatArchiveSql({ userId })}
         AND t.archived_at IS NULL
         AND (t.agency_id IN (${ph}) OR t.agency_id IS NULL OR (t.thread_type='group' AND t.company_event_id IS NOT NULL AND t.message_channel='internal'))
         ${like ? 'AND t.name LIKE ?' : ''}
       GROUP BY t.id, t.name, t.agency_id, t.thread_type
       ORDER BY COALESCE(t.updated_at, t.created_at) DESC
       LIMIT ${lim}`,
      like ? [userId, ...ids, like] : [userId, ...ids]
    );
    return (rows || []).map((r) => ({
      personKey: `group:${r.id}@${r.agency_id || ids[0]}`,
      displayName: r.name || `Group #${r.id}`,
      kinds: r.thread_type === 'channel' ? ['group', 'channel'] : ['group'],
      threadType: r.thread_type,
      groupId: Number(r.id),
      hasMessages: !!Number(r.has_messages),
      unreadCount: Number(r.unread_count || 0),
      agencyId: Number(r.agency_id) || ids[0],
      relationshipMeta: `${r.thread_type === 'channel' ? '# Channel' : 'Group chat'} · ${Number(r.member_count) || 0} members`,
      methods: [],
      preferredMethod: null
    }));
  } catch {
    return [];
  }
}

/**
 * People-first Start conversation directory: Recent + top N per category.
 * Category rows prioritize people you messaged recently within that kind.
 */
export async function getStartConversationDirectory({
  agencyId,
  agencyIds = null,
  userId,
  viewerRole = null,
  q = '',
  perSection = 3,
  recentLimit = 8
} = {}) {
  const ids = [...new Set((agencyIds?.length ? agencyIds : [agencyId]).map(Number).filter((n) => n > 0))];
  if (!ids.length || !userId) {
    return { query: '', sections: {}, externalHint: null };
  }
  const query = String(q || '').trim();
  const n = Math.min(Math.max(Number(perSection) || 3, 1), 12);
  const groupLimit = Math.min(Math.max(Number(perSection) || 3, 1), 40);
  const recentN = Math.min(Math.max(Number(recentLimit) || 8, 1), 24);
  const fillN = Math.max(n * 4, 16);
  const common = { agencyId: ids[0], agencyIds: ids, userId, viewerRole, q: query };

  const isClient = (p) => (p.kinds || []).includes('client');
  const isGuardian = (p) => (p.kinds || []).includes('guardian');
  const isStaff = (p) =>
    (p.kinds || []).some((k) => ['employee', 'staff', 'team'].includes(k)) &&
    !(p.kinds || []).includes('school_staff');
  const isSchoolStaff = (p) => (p.kinds || []).includes('school_staff');

  function mergeRecentFirst(recentPool, fillPool, pred, limit) {
    const seen = new Set();
    const out = [];
    const push = (p) => {
      if (!p || !pred(p)) return;
      const key = p.personKey || `u:${p.userId}` || p.displayName;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(p);
    };
    for (const p of recentPool || []) {
      push(p);
      if (out.length >= limit) return out;
    }
    for (const p of fillPool || []) {
      push(p);
      if (out.length >= limit) break;
    }
    return out;
  }

  if (query.length >= 2) {
    const [people, groups] = await Promise.all([
      searchHubPeople({ ...common, limit: 40 }),
      listHubChatGroups({ agencyIds: ids, userId, limit: groupLimit, q: query })
    ]);
    return {
      query,
      searching: true,
      sections: {
        recent: [],
        clients: people.filter(isClient).slice(0, n),
        guardians: people.filter(isGuardian).slice(0, n),
        staff: people.filter(isStaff).slice(0, n),
        school_staff: people.filter(isSchoolStaff).slice(0, n),
        groups: groups.slice(0, groupLimit),
        matches: people.slice(0, 25)
      },
      externalHint: looksLikeEmail(query)
        ? { channel: 'email', value: query.toLowerCase() }
        : looksLikePhone(query)
          ? { channel: 'sms', value: query }
          : null
    };
  }

  const [recent, clients, guardians, staff, schoolStaff, contacts, groups] = await Promise.all([
    browseHubPeople({ ...common, browse: 'recent', limit: Math.max(recentN, fillN) }),
    browseHubPeople({ ...common, browse: 'caseload', limit: fillN }),
    browseHubPeople({ ...common, browse: 'guardians', limit: fillN }),
    browseHubPeople({ ...common, browse: 'staff', limit: fillN }),
    browseHubPeople({ ...common, browse: 'school_staff', limit: fillN }),
    browseHubPeople({ ...common, browse: 'contacts', limit: fillN }),
    listHubChatGroups({ agencyIds: ids, userId, limit: Math.max(groupLimit, 12) })
  ]);

  const recentList = recent || [];

  return {
    query: '',
    searching: false,
    sections: {
      recent: recentList.slice(0, recentN),
      clients: mergeRecentFirst(recentList, clients, isClient, n),
      guardians: mergeRecentFirst(recentList, guardians, isGuardian, n),
      staff: mergeRecentFirst(recentList, staff, isStaff, n),
      school_staff: mergeRecentFirst(recentList, schoolStaff, isSchoolStaff, n),
      contacts: contacts.slice(0, n),
      groups: (groups || []).slice(0, groupLimit)
    },
    externalHint: null
  };
}

/**
 * Contacts rail: search-first list of affiliated people + emailed recipients + saved contacts.
 */
export async function browseHubContacts({
  agencyId,
  agencyIds = null,
  userId,
  viewerRole = null,
  q = '',
  limit = 40
} = {}) {
  const ids = [...new Set((agencyIds?.length ? agencyIds : [agencyId]).map(Number).filter((n) => n > 0))];
  if (!ids.length || !userId) return [];
  const lim = Math.min(Math.max(Number(limit) || 40, 1), 80);
  const query = String(q || '').trim();

  if (query.length >= 2) {
    const people = await searchHubPeople({
      agencyId: ids[0],
      agencyIds: ids,
      userId,
      q: query,
      limit: lim
    });
    return people;
  }

  const map = new Map();
  const push = (list) => {
    for (const p of list || []) {
      if (!p?.personKey || map.has(p.personKey)) continue;
      map.set(p.personKey, p);
    }
  };

  const [clients, guardians, staff, schoolStaff, sent, contacts] = await Promise.all([
    browseHubPeople({ agencyId: ids[0], agencyIds: ids, userId, viewerRole, browse: 'caseload', limit: 30 }),
    browseHubPeople({ agencyId: ids[0], agencyIds: ids, userId, viewerRole, browse: 'guardians', limit: 30 }),
    browseHubPeople({ agencyId: ids[0], agencyIds: ids, userId, viewerRole, browse: 'staff', limit: 20 }),
    browseHubPeople({ agencyId: ids[0], agencyIds: ids, userId, viewerRole, browse: 'school_staff', limit: 20 }),
    browseHubPeople({ agencyId: ids[0], agencyIds: ids, userId, viewerRole, browse: 'sent', limit: 30 }),
    listMyAgencyContactsAsPeople({ agencyIds: ids, userId, limit: 40 })
  ]);

  push(clients);
  push(guardians);
  push(staff);
  push(schoolStaff);
  push(sent);
  push(contacts);

  return [...map.values()].slice(0, lim);
}

async function listMyAgencyContactsAsPeople({ agencyIds, userId, limit = 40, q = '' } = {}) {
  const ids = [...new Set((agencyIds || []).map(Number).filter((n) => n > 0))];
  if (!ids.length || !userId) return [];
  const lim = Math.min(Math.max(Number(limit) || 40, 1), 80);
  const ph = ids.map(() => '?').join(',');
  const scope = hubContactScope(userId);
  const search = String(q || '').trim();
  const searchSql = search ? 'AND (ac.full_name LIKE ? OR ac.email LIKE ? OR ac.phone LIKE ?)' : '';
  const searchArgs = search ? [likeParam(search), likeParam(search), likeParam(search)] : [];
  try {
    const [rows] = await pool.execute(
      `SELECT ac.id, ac.agency_id, ac.full_name, ac.email, ac.phone, ac.client_id, ac.relationship_type
       FROM agency_contacts ac
       WHERE ac.agency_id IN (${ph})
         AND ac.is_active = TRUE
         AND ${scope.sql}
       ${searchSql}
       ORDER BY COALESCE(ac.updated_at, ac.created_at) DESC
       LIMIT ${lim}`,
      [...ids, ...scope.params, ...searchArgs]
    );
    return (rows || []).map((c) => ({
      personKey: formatPersonKey('contact', c.id, c.agency_id),
      displayName: c.full_name || c.email || c.phone || `Contact #${c.id}`,
      kinds: ['contact', 'external'],
      contactId: Number(c.id),
      clientId: c.client_id ? Number(c.client_id) : null,
      email: c.email || null,
      phone: c.phone || null,
      relationshipMeta: c.relationship_type
        ? `Contact · ${String(c.relationship_type).replace(/_/g, ' ')}`
        : 'Saved contact',
      agencyId: Number(c.agency_id),
      methods: [],
      preferredMethod: c.email ? 'email' : c.phone ? 'sms' : null
    }));
  } catch {
    try {
      const [rows] = await pool.execute(
        `SELECT ac.id, ac.agency_id, ac.full_name, ac.email, ac.phone, ac.client_id
         FROM agency_contacts ac
         WHERE ac.agency_id IN (${ph})
           AND ac.is_active = TRUE
           AND ${scope.sql}
         ${searchSql}
       ORDER BY COALESCE(ac.updated_at, ac.created_at) DESC
         LIMIT ${lim}`,
        [...ids, ...scope.params, ...searchArgs]
      );
      return (rows || []).map((c) => ({
        personKey: formatPersonKey('contact', c.id, c.agency_id),
        displayName: c.full_name || c.email || c.phone || `Contact #${c.id}`,
        kinds: ['contact', 'external'],
        contactId: Number(c.id),
        clientId: c.client_id ? Number(c.client_id) : null,
        email: c.email || null,
        phone: c.phone || null,
        relationshipMeta: 'Saved contact',
        agencyId: Number(c.agency_id),
        methods: [],
        preferredMethod: c.email ? 'email' : c.phone ? 'sms' : null
      }));
    } catch {
      return [];
    }
  }
}

/**
 * Create or link an agency contact before external Hub email/SMS.
 * Providers may create contacts for themselves (assigned + owned).
 */
export async function ensureHubExternalContact({
  agencyId,
  userId,
  role = null,
  channel = 'email',
  email = null,
  phone = null,
  fullName = null,
  clientId = null,
  relationshipType = null,
  linkUserId = null,
  existingContactId = null
} = {}) {
  const aid = Number(agencyId);
  const uid = Number(userId);
  if (!aid || !uid) {
    const err = new Error('agencyId and user are required');
    err.status = 400;
    throw err;
  }

  const AgencyContact = (await import('../models/AgencyContact.model.js')).default;
  const ch = String(channel || 'email').toLowerCase() === 'sms' ? 'sms' : 'email';
  const normEmail = email ? String(email).trim().toLowerCase() : null;
  const normPhone = phone ? AgencyContact.normalizePhone(phone) || String(phone).trim() : null;
  if (ch === 'email' && !normEmail && !existingContactId && !linkUserId) {
    const err = new Error('Email is required');
    err.status = 400;
    throw err;
  }
  if (ch === 'sms' && !normPhone && !existingContactId && !linkUserId) {
    const err = new Error('Phone is required');
    err.status = 400;
    throw err;
  }

  const rel = HUB_CONTACT_RELATIONSHIPS.has(String(relationshipType || '').toLowerCase())
    ? String(relationshipType).toLowerCase()
    : relationshipType
      ? 'other'
      : null;

  let allowedClientId = null;
  if (clientId) {
    if (!(await canAccessHubClient({userId: uid, clientId: Number(clientId), agencyId: aid}))) {
      throw Object.assign(new Error('You do not have access to attach this contact to that client'), {status:403});
    }
    allowedClientId = Number(clientId);
  }

  // Link to an existing platform user → prefer messaging that user, also ensure a contact row
  if (linkUserId) {
    const linked = Number(linkUserId);
    const person = await resolveHubPerson({
      agencyId: aid,
      userId: uid,
      personKey: formatPersonKey('user', linked, aid)
    });
    if (!person) {
      const err = new Error('That user was not found in this agency');
      err.status = 404;
      throw err;
    }
    // Best-effort contact bookkeeping
    try {
      let contact =
        (normEmail && (await AgencyContact.findByEmail(normEmail, aid))) ||
        (normPhone && (await AgencyContact.findByPhone(normPhone, aid))) ||
        null;
      if (!contact) {
        contact = await AgencyContact.create({
          agencyId: aid,
          createdByUserId: uid,
          shareWithAll: false,
          clientId: allowedClientId,
          fullName: fullName || person.displayName,
          email: normEmail || person.email || null,
          phone: normPhone || person.phone || null,
          source: 'manual',
          relationshipType: rel
        });
      }
      if (contact?.id) {
        await AgencyContact.addProviderAssignment(contact.id, uid).catch(() => {});
      }
    } catch (e) {
      console.warn('[ensureHubExternalContact] link user contact:', e?.message || e);
    }
    return { person, created: false, linkedUser: true };
  }

  let contact = null;

  if (existingContactId) {
    contact = await AgencyContact.findById(Number(existingContactId));
    if (!contact || Number(contact.agency_id) !== aid || !contact.is_active) {
      const err = new Error('Contact not found');
      err.status = 404;
      throw err;
    }
    if (!(await canAccessHubContact({userId:uid,contactId:contact.id,agencyId:aid}))) {
      const err = new Error(
        'That contact is not available to you. Create a new personal contact instead.'
      );
      err.status = 403;
      throw err;
    }
  }


  if (!contact) {
    const byEmail = normEmail ? await AgencyContact.findByEmail(normEmail, aid) : null;
    const byPhone = !byEmail && normPhone ? await AgencyContact.findByPhone(normPhone, aid) : null;
    const candidate = byEmail || byPhone;
    if (candidate && (await canAccessHubContact({userId:uid,contactId:candidate.id,agencyId:aid}))) {
      contact = candidate;
    }
    // Invisible agency match → create a personal duplicate below
  }

  let created = false;
  if (!contact) {
    contact = await AgencyContact.create({
      agencyId: aid,
      createdByUserId: uid,
      shareWithAll: false,
      clientId: allowedClientId,
      fullName: fullName || normEmail || normPhone,
      email: normEmail,
      phone: normPhone,
      source: 'manual',
      relationshipType: rel
    });
    created = true;
  } else {
    const patch = {};
    if (fullName && !contact.full_name) patch.full_name = fullName;
    if (allowedClientId && !contact.client_id) patch.client_id = allowedClientId;
    if (rel && !contact.relationship_type) patch.relationship_type = rel;
    if (Object.keys(patch).length) {
      try {
        contact = await AgencyContact.update(contact.id, patch);
      } catch {
        /* ignore */
      }
    }
  }

  try {
    await AgencyContact.addProviderAssignment(contact.id, uid);
  } catch {
    /* ignore */
  }

  const person = await resolveHubPerson({
    agencyId: aid,
    userId: uid,
    personKey: formatPersonKey('contact', contact.id, aid)
  });
  if (!person) {
    const err = new Error('Could not resolve contact for messaging');
    err.status = 500;
    throw err;
  }
  // Prefer the channel they asked for
  if (ch === 'email' && person.methods?.some((m) => m.id === 'email' && m.available)) {
    person.preferredMethod = 'email';
  } else if (ch === 'sms' && person.methods?.some((m) => m.id === 'sms' && m.available)) {
    person.preferredMethod = 'sms';
  }
  return { person, created, contactId: contact.id };
}

/**
 * Find existing users/contacts matching an email or phone (for "Add to existing").
 */
export async function lookupHubExternalIdentity({
  agencyId,
  agencyIds = null,
  userId,
  email = null,
  phone = null
} = {}) {
  const ids = [...new Set((agencyIds?.length ? agencyIds : [agencyId]).map(Number).filter((n) => n > 0))];
  if (!ids.length) return { users: [], contacts: [] };
  const AgencyContact = (await import('../models/AgencyContact.model.js')).default;
  const normEmail = email ? String(email).trim().toLowerCase() : null;
  const normPhone = phone ? AgencyContact.normalizePhone(phone) || String(phone).trim() : null;
  const users = [];
  const contacts = [];

  if (normEmail) {
    try {
      const ph = ids.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT u.id, u.first_name, u.last_name, u.email, u.work_email, u.role, ua.agency_id
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id IN (${ph})
         WHERE LOWER(COALESCE(u.work_email, u.email, '')) = ?
            OR LOWER(COALESCE(u.email, '')) = ?
         LIMIT 10`,
        [...ids, normEmail, normEmail]
      );
      for (const u of rows || []) {
        users.push({
          userId: Number(u.id),
          agencyId: Number(u.agency_id),
          displayName: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
          email: u.work_email || u.email,
          role: u.role,
          personKey: formatPersonKey('user', u.id, u.agency_id)
        });
      }
    } catch {
      /* ignore */
    }
    for (const aid of ids) {
      const c = await AgencyContact.findByEmail(normEmail, aid);
      if (c && await canAccessHubContact({userId,contactId:c.id,agencyId:aid})) {
        contacts.push({
          contactId: Number(c.id),
          agencyId: Number(c.agency_id),
          displayName: c.full_name || c.email,
          email: c.email,
          phone: c.phone,
          personKey: formatPersonKey('contact', c.id, c.agency_id)
        });
      }
    }
  }

  if (normPhone) {
    try {
      const digits = normPhone.replace(/\D/g, '');
      const ph = ids.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT u.id, u.first_name, u.last_name, u.email, u.role, ua.agency_id,
                COALESCE(u.phone_number, u.personal_phone, u.work_phone) AS phone
         FROM users u
         JOIN user_agencies ua ON ua.user_id = u.id AND ua.agency_id IN (${ph})
         WHERE REPLACE(REPLACE(REPLACE(COALESCE(u.phone_number, u.personal_phone, u.work_phone, ''), '+', ''), '-', ''), ' ', '') LIKE ?
         LIMIT 10`,
        [...ids, `%${digits.slice(-10)}`]
      );
      for (const u of rows || []) {
        users.push({
          userId: Number(u.id),
          agencyId: Number(u.agency_id),
          displayName: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email,
          email: u.email,
          phone: u.phone,
          role: u.role,
          personKey: formatPersonKey('user', u.id, u.agency_id)
        });
      }
    } catch {
      /* ignore */
    }
    for (const aid of ids) {
      const c = await AgencyContact.findByPhone(normPhone, aid);
      if (c && await canAccessHubContact({userId,contactId:c.id,agencyId:aid})) {
        contacts.push({
          contactId: Number(c.id),
          agencyId: Number(c.agency_id),
          displayName: c.full_name || c.phone,
          email: c.email,
          phone: c.phone,
          personKey: formatPersonKey('contact', c.id, c.agency_id)
        });
      }
    }
  }

  const scopedUsers = await scopeHubPeople(users.map(u=>({...u,kinds:['client','guardian','client_guardian'].includes(u.role) ? [u.role==='client' ? 'client' : 'guardian'] : ['staff']})), userId);
  return { users: scopedUsers, contacts };
}

/**
 * Send branded portal invitation from Messages Hub.
 * Issues an invitation for a verified relationship with portal access.
 */
export async function sendHubPortalInvitation({
  agencyId,
  actorUserId,
  personKey = null,
  clientId = null,
  guardianUserId = null,
  skipEmail = false,
  expectedRecipientEmail = null,
  selectedClientIds = null,
  paperPacketProcessed = false,
  migration = false,
  migrationClientIds = null,
  migrationDocuments = [],
  locale = null
} = {}) {
  const aid = Number(agencyId);
  const actorId = Number(actorUserId);
  if (!aid || !actorId) {
    const err = new Error('agencyId and user are required');
    err.status = 400;
    throw err;
  }

  let person = null;
  if (personKey) {
    person = await resolveHubPerson({ agencyId: aid, userId: actorId, personKey });
  }

  let cid = Number(clientId || person?.clientId || 0) || null;
  const uid = Number(guardianUserId || person?.userId || 0) || null;
  if (!uid || (person?.userId && Number(person.userId) !== uid)) {
    throw Object.assign(new Error('Select an existing portal account with access to this client. Review the relationship on the client’s Portal tab first.'), { status: 409 });
  }

  const Client = (await import('../models/Client.model.js')).default;
  const ClientGuardian = (await import('../models/ClientGuardian.model.js')).default;
  const User = (await import('../models/User.model.js')).default;
  const { resolveClientRecordAccess } = await import('./clientRecordAccess.service.js');

  if (!cid && uid) {
    const [linkRows] = await pool.execute(
      `SELECT cg.client_id
       FROM client_guardians cg
       JOIN clients c ON c.id = cg.client_id
       WHERE cg.guardian_user_id = ? AND c.agency_id = ?
       ORDER BY cg.access_enabled DESC, cg.created_at ASC
       LIMIT 1`,
      [uid, aid]
    );
    cid = linkRows?.[0]?.client_id || null;
  }

  if (!cid) {
    const err = new Error('Select a client or guardian to invite to the portal');
    err.status = 400;
    throw err;
  }

  const [actorRows] = await pool.execute(`SELECT role, first_name, last_name, title, credential FROM users WHERE id = ? LIMIT 1`, [actorId]);
  const access = await resolveClientRecordAccess({
    userId: actorId,
    role: actorRows?.[0]?.role,
    clientId: cid
  });
  if (!access?.ok) {
    const err = new Error(access?.message || 'You do not have access to this client');
    err.status = access?.status || 403;
    throw err;
  }

  const client = await Client.findById(cid, { includeSensitive: true });
  if (!client) {
    const err = new Error('Client not found');
    err.status = 404;
    throw err;
  }

  const { resolveClientPortalContext, clientPortalInviteUrl } = await import('./clientPortalContext.service.js');
  const portalContext = await resolveClientPortalContext(client);
  const inviteAgencyId = Number(portalContext.tenant.id);

  const selected = Array.isArray(selectedClientIds) ? [...new Set(selectedClientIds.map(Number))] : [cid];
  if (!selected.length || !selected.includes(cid) || selected.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw Object.assign(new Error('The selected clients changed. Refresh the invitation preview.'), { status:409,code:'PORTAL_INVITATION_PREVIEW_CHANGED' });
  }
  for (const selectedId of selected) {
    const selectedClient = selectedId === cid ? client : await Client.findById(selectedId);
    const link = (await ClientGuardian.listForClient(selectedId)).find(g => Number(g.guardian_user_id) === uid);
    let permissions;
    try { permissions = typeof link?.permissions_json === 'string' ? JSON.parse(link.permissions_json) : link?.permissions_json || {}; } catch { permissions = null; }
    const access = selectedId === cid ? {ok:true} : await resolveClientRecordAccess({userId:actorId,role:actorRows?.[0]?.role,clientId:selectedId});
    if (Number(selectedClient?.agency_id) !== aid || !access?.ok || !link || ![1, true].includes(link.access_enabled)
      || !permissions || typeof permissions !== 'object' || Array.isArray(permissions)
      || permissions.pendingGuardianVerification || permissions.noView || permissions.noViewOtherGuardian || permissions.noContact || permissions.no_contact
      || permissions.contactRestricted || permissions.revoked || permissions.relationshipRevoked) {
      throw Object.assign(new Error('Portal contact access changed. Refresh the invitation preview.'), { status:409,code:'PORTAL_INVITATION_PREVIEW_CHANGED' });
    }
  }

  const guardian = await User.findById(uid);
  if (!guardian || !['client_guardian', 'guardian', 'client'].includes(String(guardian.role).toLowerCase())
    || guardian.is_active === 0 || guardian.is_active === false
    || ['ARCHIVED','INACTIVE','INACTIVE_EMPLOYEE','TERMINATED','SUSPENDED'].includes(String(guardian.status).toUpperCase())) {
    throw Object.assign(new Error('This portal account is no longer available. Refresh the invitation preview.'), {status:409,code:'PORTAL_INVITATION_PREVIEW_CHANGED'});
  }
  const email = guardian.email || guardian.personal_email;
  const firstName = guardian.first_name;
  if (!email || !String(email).includes('@') ||
      (expectedRecipientEmail && String(email).trim().toLowerCase() !== String(expectedRecipientEmail).trim().toLowerCase())) {
    throw Object.assign(new Error('The recipient’s email changed or is unavailable. Refresh the invitation preview.'), {status:409,code:'PORTAL_INVITATION_PREVIEW_CHANGED'});
  }

  if (client.organization_id) {
    await User.assignToAgency(guardian.id, parseInt(client.organization_id, 10)).catch(() => {});
  }
  await User.assignToAgency(guardian.id, inviteAgencyId).catch(() => {});

  try {
    if (client.guardian_portal_enabled !== 1 && client.guardian_portal_enabled !== true) {
      await Client.update(cid, { guardian_portal_enabled: 1 }, actorId);
    }
  } catch {
    /* best effort */
  }

  try {
    const st = String(guardian.status || '').toUpperCase();
    if (!st || st === 'PENDING_SETUP' || st === 'PENDING' || st === 'INVITED') {
      await pool.execute(`UPDATE users SET status = 'PENDING_SETUP' WHERE id = ?`, [guardian.id]);
    }
  } catch {
    /* ignore */
  }

  const { preparePortalInvitationAccess } = await import('./portalInvitationAccess.service.js');
  const { existingAccount, tokenResult } = await preparePortalInvitationAccess(guardian);
  const agency = portalContext.tenant;
  const {familyEnrollmentContext,portalUrlWithLocale}=await import('./familyPortalLocale.service.js');
  const enrollmentLocale=locale || (await familyEnrollmentContext(guardian.id,inviteAgencyId)).locale;
  const setupUrl = portalUrlWithLocale(clientPortalInviteUrl({ portal: portalContext.portal, token: tokenResult?.token, existingAccount }),enrollmentLocale);
  const setupDisplayUrl = setupUrl;

  let delivery = null;
  if (!skipEmail) {
    const { clientEmailContext, sendClientPortalEmail } = await import('./clientPortalEmail.service.js');
    const { buildClientEnrollmentEmail, buildPaperPacketPortalEmail } = await import('./clientPortalEmailContent.js');
    const emailContext = await clientEmailContext({ agencyId: inviteAgencyId, clientId: cid });
    let built;
    if (paperPacketProcessed) {
      const { default: Agency } = await import('../models/Agency.model.js');
      const school = client.organization_id ? await Agency.findById(client.organization_id) : null;
      built = buildPaperPacketPortalEmail({
        firstName: firstName || guardian.first_name,
        agencyName: agency.name,
        schoolName: school?.name,
        existingAccount,
        url: setupUrl,
        locale: enrollmentLocale
      });
    } else {
      const [siblings] = await pool.execute(`SELECT c.id,c.full_name,c.initials,c.client_type,c.agency_id,c.organization_id,cg.permissions_json,o.organization_type
        FROM clients c JOIN client_guardians cg ON cg.client_id=c.id LEFT JOIN agencies o ON o.id=c.organization_id
        WHERE cg.guardian_user_id=? AND cg.access_enabled=1 AND c.agency_id=?
          AND c.status NOT IN ('ARCHIVED','INACTIVE','TERMINATED')`,[guardian.id,inviteAgencyId]);
      const included = [];
      for (const sibling of siblings) {
        const permissions=ClientGuardian.parsePermissions(sibling.permissions_json);
        if((sibling.permissions_json&&!permissions)||permissions?.noView||permissions?.noViewOtherGuardian)continue;
        if(migration&&Array.isArray(migrationClientIds)&&!migrationClientIds.map(Number).includes(Number(sibling.id)))continue;
        if(Array.isArray(selectedClientIds)&&!selected.includes(Number(sibling.id)))continue;
        const siblingContext = await resolveClientPortalContext(sibling);
        if (siblingContext.learning === portalContext.learning) included.push(sibling);
      }
      if(migration){
        const {familyNotificationDeliveryGate}=await import('./familyNotificationChoices.service.js');
        for(const profile of included.length?included:[client]){
          const gate=await familyNotificationDeliveryGate({agencyId:inviteAgencyId,clientId:profile.id,to:email,templateType:'portal_migration_invite'});
          if(!gate.allowed)return {ok:false,delivery:{blocked:true,reason:gate.reason},guardianUserId:guardian.id,clientId:cid};
        }
      }

      built = migration
        ? (await import('./portalMigrationContent.js')).buildPortalMigrationEmail({username:guardian.email || guardian.username,firstName:firstName || guardian.first_name,
          agencyName:agency.name,agencySlug:agency.portal_url || agency.slug,clients:included.length ? included : [client],existingAccount,url:setupUrl,
          portalUrl:emailContext.url('guardian'),school:included.some(c=>c.organization_type==='school'),locale:enrollmentLocale,documents:migrationDocuments})
        : buildClientEnrollmentEmail({username:guardian.email || guardian.username,firstName:firstName || guardian.first_name,
          agencyName:agency.name,clients:Array.isArray(selectedClientIds) && included.length ? included : [client],learning:portalContext.learning,existingAccount,url:setupUrl});
    }
    delivery = await sendClientPortalEmail({
      agencyId: inviteAgencyId,
      clientId: cid,
      context: emailContext,
      to: email,
      ...built,
      source: 'auto',
      templateType: migration && !paperPacketProcessed ? 'portal_migration_invite' : 'hub_portal_invite',
      userId: guardian.id
    });
  }

  return {
    ok: true,
    delivery,
    emailed: skipEmail ? null : email,
    guardianUserId: guardian.id,
    clientId: cid,
    setupUrl,
    personKey: formatPersonKey('user', guardian.id, aid)
  };
}

/**
 * Unified Hub conversation feed (email + chat/groups).
 * mode='unread' → inbound you haven't seen only
 * mode='inbox'  → running list of recent conversations (read + unread)
 */
export async function listHubConversationFeed({
  agencyId,
  userId,
  limit = 60,
  sort = 'newest',
  channel: channelFilter = 'all',
  mode = 'inbox', inboxId = null, category = null, claimState = null, includeGlobal = true, cursor = null, viewer = null, strictAgencyId = null,
  includePhotos = true
} = {}) {
  const aid = Number(agencyId || 0) || null;
  const uid = Number(userId || 0);
  if (viewer && Number(viewer.id) !== uid) throw Object.assign(new Error('Invalid viewer'), { status: 403 });
  const lim = Math.min(Math.max(Number(limit) || 60, 1), 120);
  const sortNewest = String(sort || 'newest').toLowerCase() !== 'oldest';
  const claimedTicketNotices = category === CLAIMED_TICKET_NOTICE_CATEGORY;
  const unreadOnly = String(mode || 'inbox').toLowerCase() === 'unread';
  const assignedOnly = String(mode || '').toLowerCase() === 'assigned';
  if (!uid) {
    return {
      items: [],
      counts: { total: 0, email: 0, chat: 0, unread: 0 },
      sort: sortNewest ? 'newest' : 'oldest',
      mode: unreadOnly ? 'unread' : 'inbox'
    };
  }

  await pruneUserCompanyEventConversations(uid);
  const CLIENT_FACING_ROLES = new Set(['client', 'client_guardian', 'guardian']);
  const { publicUploadsUrlFromStoredPath } = await import('../utils/uploads.js');

  // Email / SMS / call conversations (personal-scoped like hubScope)
  const loadEmailBranch = async () => {
    const emailItems = [];
    try {
      const { listConversations } = await import('./unifiedInbox.service.js');
      const { principal: mailViewer } = await resolveCommunicationResourcePrincipal(viewer || { id: uid, role: 'provider' }, aid, { restrictBroadMailboxRole: !viewer });
      const emailRows = await listConversations({
        viewer: mailViewer,
        agencyId: aid,
        filter: assignedOnly ? 'assigned' : unreadOnly ? 'unread' : 'all',
        channel: channelFilter === 'calls' ? 'call' : ['group','groups','email'].includes(channelFilter) ? 'email' : channelFilter === 'sms' ? 'sms' : null,
        groupOnly: ['group','groups'].includes(channelFilter) && (!category || claimedTicketNotices),
        excludeGroup: channelFilter === 'email',
        syncTickets: false,
        hideSupportReminderSms: true,
        userId: uid,
        scopeToUserId: uid,
        inboxId, category, sort, claimState, includeGlobal: strictAgencyId == null && includeGlobal,
        limit: lim + 1,
        offset: 0,
        isAdminViewer: false, feedCursor: cursor
      });
      const photoByEmail = new Map();
      if (includePhotos) {
        const emailAddrs = [
          ...new Set(
            (emailRows || [])
              .map((c) => String(!unreadOnly && c.last_message_direction === 'outbound'
                ? c.primary_participant_email || ''
                : messageSender(unreadOnly ? c.last_inbound_sender_json : c.last_sender_json)?.email || c.primary_participant_email || '').trim().toLowerCase())
              .filter(Boolean)
          )
        ];
        if (emailAddrs.length) {
          try {
            const ph = emailAddrs.map(() => '?').join(',');
            const [[userPhotos], [altPhotos]] = await Promise.all([
              pool.execute(
                `SELECT LOWER(email) AS email, profile_photo_path
                 FROM users
                 WHERE LOWER(email) IN (${ph})
                   AND profile_photo_path IS NOT NULL
                   AND TRIM(profile_photo_path) <> ''
                 LIMIT 200`,
                emailAddrs
              ),
              pool.execute(
                `SELECT LOWER(COALESCE(work_email, '')) AS work_email,
                        LOWER(COALESCE(personal_email, '')) AS personal_email,
                        profile_photo_path
                 FROM users
                 WHERE profile_photo_path IS NOT NULL
                   AND TRIM(profile_photo_path) <> ''
                   AND (
                     LOWER(COALESCE(work_email, '')) IN (${ph})
                     OR LOWER(COALESCE(personal_email, '')) IN (${ph})
                   )
                 LIMIT 200`,
                [...emailAddrs, ...emailAddrs]
              )
            ]);
            for (const u of userPhotos || []) {
              const url = publicUploadsUrlFromStoredPath(u.profile_photo_path);
              if (url) photoByEmail.set(String(u.email || '').toLowerCase(), url);
            }
            for (const u of altPhotos || []) {
              const url = publicUploadsUrlFromStoredPath(u.profile_photo_path);
              if (!url) continue;
              if (u.work_email) photoByEmail.set(u.work_email, url);
              if (u.personal_email) photoByEmail.set(u.personal_email, url);
            }
          } catch (e) {
            console.warn('[listHubConversationFeed] email photos:', e?.message || e);
          }
        }
      }
      for (const c of emailRows || []) {
        const channel = String(c.channel || 'email').toLowerCase();
        const resolvedChannel = ['sms', 'call', 'voicemail'].includes(channel) ? channel : 'email';
        const isUnread = !!c.is_unread;
        if (unreadOnly && !isUnread) continue;
        const primaryEmail = c.primary_participant_email || null;
        const sender = messageSender(unreadOnly ? c.last_inbound_sender_json : c.last_sender_json);
        const latestMessageDirection = unreadOnly ? 'inbound' : c.last_message_direction || null;
        const photoEmail = latestMessageDirection === 'outbound' ? primaryEmail : sender?.email || primaryEmail;
        const photoUrl = includePhotos && photoEmail
          ? photoByEmail.get(String(photoEmail).toLowerCase()) || null
          : null;
        emailItems.push({
          id: `email-${c.id}`,
          kind: resolvedChannel === 'sms' ? 'sms' : 'email',
          channel: resolvedChannel,
          sortAt: c.last_message_at || c.updated_at || c.created_at,
          unreadCount: isUnread ? 1 : 0,
          is_unread: isUnread,
          conversationId: Number(c.id),
          agencyId: c.agency_id || aid,
          sms: c.sms || null,
          inbox_id: c.inbox_id || null,
          message_category: c.message_category || 'correspondence', is_review_notice: !!c.is_review_notice,
          subject: c.subject || null,
          preview: unreadOnly
            ? c.last_inbound_preview || c.last_message_preview || c.subject || ''
            : c.last_message_preview || c.last_inbound_preview || c.subject || '',
          displayName: c.primary_participant_name || primaryEmail || c.subject || 'Conversation',
          latestSenderName: sender?.name || null,
          latestMessageDirection,
          primaryEmail,
          photoUrl,
          personKey: null,
          threadId: null,
          starred: !!c.starred,
          snoozedUntil: c.snoozed_until || null,
          senderTrust: c.sender_trust || null,
          isUnknownSender: !!c.is_unknown_sender,
          group_key: c.group_key || null,
          group_name: c.group_name || null,
          inbox_identity_key: c.inbox_identity_key || null,
          school_group_email: c.school_group_email || null,
          school_group_logo_url: c.school_group_logo_url || null,
          is_group_email: !!c.is_group_email, is_ticketed_group: !!c.is_ticketed_group,
          support_ticket_id: c.support_ticket_id || null, ticket_status: c.ticket_status || null,
          ticket_claimed_by_user_id: c.ticket_claimed_by_user_id || null, ticket_replied: !!c.ticket_replied,
          can_claim_ticket: !!c.can_claim_ticket,
          inbox_from_email: c.inbox_from_email || null, inbox_display_name: c.inbox_display_name || null
        });
      }
    } catch (e) {
      console.warn('[listHubConversationFeed] email:', e?.code || 'load_failed');
      if ([401,403,404].includes(Number(e.status))) {
        if (['email', 'sms', 'calls'].includes(channelFilter)) throw e;
      } else if (['all', 'email', 'sms', 'calls', 'group', 'groups'].includes(channelFilter)) {
        const failure = new Error('Could not load your conversations. Please try Refresh.');
        failure.status = 503;
        throw failure;
      }
    }
    return emailItems;
  };

  // Chat threads (direct + channels / team / club)
  const loadChatBranch = async () => {
    const chatItems = [];
    if (['email', 'sms', 'calls'].includes(channelFilter) || (inboxId || category || claimState)) return chatItems;
    try {
      const currentAccess = await currentChatCollectionFilterSql(uid, 't', { strictAgencyId, scopeAgencyId: aid, includeCrossAgencyEvents: includeGlobal });
      const globalEvent = "(t.thread_type='group' AND t.company_event_id IS NOT NULL AND t.message_channel='internal')";
      const agencyClause = aid ? (strictAgencyId != null ? 'AND t.agency_id = ?' : includeGlobal
        ? `AND (t.agency_id = ? OR ${globalEvent})`
        : `AND t.agency_id = ? AND NOT ${globalEvent}`) : '';
      // unread(2) + other(1) + tp/r/td(3) + lm delete(1) + ou(1) [+ agency]
      // For inbox, last message is any sender; for unread, prefer unread inbound preview.
      const params = unreadOnly
        ? [uid, uid, uid, uid, uid, uid, uid, uid, uid]
        : [uid, uid, uid, uid, uid, uid, uid, uid];
      if (aid) params.push(aid);
      const activitySql = 'COALESCE(lm.created_at,t.updated_at)';
      const boundary = messageFeedBoundary(cursor, 0, activitySql, 't.id', !sortNewest);
      params.push(...boundary.params);
      const chatFilter = {
        secure: "AND t.message_channel='secure'",
        internal: "AND t.message_channel='internal' AND t.thread_type IN ('direct','group','client_secure')",
        channel: "AND t.thread_type='channel'",
        group: "AND t.thread_type NOT IN ('direct','client_secure')",
        groups: "AND t.thread_type NOT IN ('direct','client_secure')"
      }[channelFilter] || '';

      const lastMessageSql = unreadOnly
        ? `LEFT JOIN chat_messages lm ON lm.id = (
             SELECT m.id
             FROM chat_messages m
             LEFT JOIN chat_message_deletes d ON d.message_id = m.id AND d.user_id = ?
             WHERE m.thread_id = t.id AND ${familyMessageVisibilitySql(uid)}
               AND d.message_id IS NULL
               AND m.sender_user_id <> ?
               AND ${chatUnreadPredicate({ messageAlias: 'm', readAlias: 'r', userId: uid })}
             ORDER BY m.id DESC
             LIMIT 1
           )`
        : `LEFT JOIN chat_messages lm ON lm.id = (
             SELECT m.id
             FROM chat_messages m
             LEFT JOIN chat_message_deletes d ON d.message_id = m.id AND d.user_id = ?
             WHERE m.thread_id = t.id AND ${familyMessageVisibilitySql(uid)} AND d.message_id IS NULL
             ORDER BY m.id DESC
             LIMIT 1
           )`;

      const havingClause = unreadOnly ? 'HAVING unread_count > 0' : 'HAVING last_message_id IS NOT NULL';

      const [chatRows] = await pool.execute(
        `SELECT t.id AS thread_id,
                t.agency_id,
                t.thread_type,
                t.message_channel, t.client_id,
                (SELECT COALESCE(c.full_name, c.initials) FROM clients c WHERE c.id = t.client_id) AS client_name,
                t.name AS channel_name,
                lm.id AS last_message_id,
                lm.body AS last_message_body,
                lm.body_ciphertext,
                lm.body_iv,
                lm.body_auth_tag,
                lm.encryption_key_id,
                ${activitySql} AS last_message_at,
                lm.sender_user_id AS last_sender_id,
                (
                  SELECT COUNT(*)
                  FROM chat_messages m2
                  WHERE m2.thread_id = t.id AND ${familyMessageVisibilitySql(uid, 'm2')}
                    AND ${chatUnreadPredicate({ messageAlias: 'm2', readAlias: 'r', userId: uid })}
                    AND m2.sender_user_id <> ?
                    AND NOT EXISTS (
                      SELECT 1 FROM chat_message_deletes d2
                      WHERE d2.user_id = ? AND d2.message_id = m2.id
                    )
                ) AS unread_count,
                (
                  SELECT tp2.user_id
                  FROM chat_thread_participants tp2
                  WHERE tp2.thread_id = t.id AND tp2.user_id <> ?
                  ORDER BY tp2.user_id ASC
                  LIMIT 1
                ) AS other_user_id,
                ou.first_name AS other_first_name,
                ou.last_name AS other_last_name,
                ou.profile_photo_path AS other_photo,
                ou.role AS other_role
         FROM chat_threads t
         JOIN chat_thread_participants tp ON tp.thread_id = t.id AND tp.user_id = ?
         LEFT JOIN chat_thread_reads r ON r.thread_id = t.id AND r.user_id = ?
         LEFT JOIN chat_thread_deletes td ON td.thread_id = t.id AND td.user_id = ?
         ${lastMessageSql}
         LEFT JOIN users ou ON ou.id = (
           SELECT tp2.user_id
           FROM chat_thread_participants tp2
           WHERE tp2.thread_id = t.id AND tp2.user_id <> ?
           ORDER BY tp2.user_id ASC
           LIMIT 1
         )
         WHERE td.deleted_at IS NULL AND ${currentAccess} AND NOT ${personalChatArchiveSql({ userId: uid })}
           AND ${inboxId || category || claimState ? '0=1' : chatInboxVisibilitySql(uid)}
           ${agencyClause} ${chatFilter} ${boundary.sql}
         ${havingClause}
         ORDER BY COALESCE(last_message_at, t.updated_at) ${sortNewest ? 'DESC' : 'ASC'},t.id ${sortNewest ? 'DESC' : 'ASC'}
         LIMIT ${lim + 1}`,
        params
      );

      for (const row of chatRows || []) {
        if (row.client_id || row.thread_type === 'client_secure' || row.message_channel === 'secure') {
          try { await refreshClientSecureAccess(row.thread_id, userId); }
          catch (e) { if ([403, 404].includes(e.status)) continue; throw e; }
        }
        const unreadCount = Number(row.unread_count || 0);
        if (unreadOnly && unreadCount <= 0) continue;
        const threadType = String(row.thread_type || 'direct').toLowerCase();
        const isDirect = threadType === 'direct' || threadType === 'client_secure';
        const isChannel = threadType === 'channel';
        let preview = includePhotos ? String(row.last_message_body || '').trim() : '';
        if (includePhotos && row.message_channel !== 'secure' && !preview && row.body_ciphertext && isChatEncryptionConfigured()) {
          try {
            preview = decryptChatText({
              ciphertextB64: row.body_ciphertext,
              ivB64: row.body_iv,
              authTagB64: row.body_auth_tag,
              keyId: row.encryption_key_id
            });
          } catch {
            preview = '[encrypted message]';
          }
        }
        const otherId = row.other_user_id ? Number(row.other_user_id) : null;
        let displayName;
        let kind;
        let channel;
        if (isDirect) {
          displayName =
            [row.other_first_name, row.other_last_name].filter(Boolean).join(' ').trim() ||
            `User #${otherId || '?'}`;
          kind = 'chat';
          if (threadType === 'client_secure') displayName = `${row.client_name || 'Client'} · Shared care`;
          channel = row.message_channel || 'internal';
          if (channel === 'secure') preview = 'Secure message — open to read';
        } else if (isChannel) {
          displayName = row.channel_name || 'Channel';
          kind = 'channel';
          channel = 'channel';
        } else if (threadType === 'skill_builders_event') {
          displayName = row.channel_name || 'Event chat';
          kind = 'group';
          channel = 'group';
        } else {
          displayName = row.channel_name || (threadType === 'team' ? 'Team chat' : 'Group chat');
          kind = 'group';
          channel = 'group';
        }
        chatItems.push({
          id: `chat-${row.thread_id}`,
          kind,
          channel,
          sortAt: row.last_message_at || null,
          unreadCount,
          is_unread: unreadCount > 0,
          conversationId: null,
          subject: null,
          preview: String(preview || '').slice(0, 200),
          displayName,
          primaryEmail: null,
          personKey: isDirect && otherId ? formatPersonKey('user', otherId, row.agency_id || aid) : null,
          threadId: Number(row.thread_id),
          threadType, isGroupDirect: threadType === 'group' && row.message_channel === 'internal', clientId: row.client_id || null,
          photoUrl: includePhotos && isDirect
            ? publicUploadsUrlFromStoredPath(row.other_photo) || row.other_photo || null
            : null,
          otherUserId: isDirect ? otherId : null,
          agencyId: row.agency_id ? Number(row.agency_id) : aid,
          starred: false,
          snoozedUntil: null,
          senderTrust: null,
          isUnknownSender: false
        });
      }
    } catch (e) {
      console.warn('[listHubConversationFeed] chat:', e?.code || 'load_failed');
      if (!['email', 'sms', 'calls'].includes(channelFilter)) {
        const failure = new Error('Could not load your messages. Please try Refresh.');
        failure.status = 503;
        throw failure;
      }
    }
    return chatItems;
  };

  const [emailItems, chatItems] = await Promise.all([loadEmailBranch(), loadChatBranch()]);
  const items = [...emailItems, ...chatItems];

  // Person browsing for direct chat; each email conversation keeps its own identity.
  const byPerson = new Map();
  const byEmailThread = new Map();
  const collapsed = [];
  for (const item of items) {
    if (item.kind === 'chat' && item.personKey) {
      const prev = byPerson.get(item.personKey);
      if (prev) {
        prev.unreadCount = Number(prev.unreadCount || 0) + Number(item.unreadCount || 0);
        prev.is_unread = prev.unreadCount > 0;
        if (new Date(item.sortAt || 0).getTime() > new Date(prev.sortAt || 0).getTime()) {
          prev.sortAt = item.sortAt;
          prev.preview = item.preview;
          prev.threadId = item.threadId;
          prev.channel = item.channel;
          if (item.photoUrl) prev.photoUrl = item.photoUrl;
        }
        if (!prev.photoUrl && item.photoUrl) prev.photoUrl = item.photoUrl;
        continue;
      }
      byPerson.set(item.personKey, item);
      collapsed.push(item);
      continue;
    }
    if (item.kind === 'email' && item.primaryEmail) {
      const threadKey = String(item.conversationId || item.id);
      const prev = byEmailThread.get(threadKey);
      if (prev) {
        prev.unreadCount = Number(prev.unreadCount || 0) + Number(item.unreadCount || 0);
        prev.is_unread = prev.unreadCount > 0 || prev.is_unread;
        if (new Date(item.sortAt || 0).getTime() > new Date(prev.sortAt || 0).getTime()) {
          prev.sortAt = item.sortAt;
          prev.preview = item.preview;
          prev.conversationId = item.conversationId;
          prev.id = item.id;
          prev.subject = item.subject || prev.subject;
          prev.starred = prev.starred || item.starred;
          prev.snoozedUntil = item.snoozedUntil || prev.snoozedUntil;
          if (item.photoUrl) prev.photoUrl = item.photoUrl;
        }
        if (!prev.photoUrl && item.photoUrl) prev.photoUrl = item.photoUrl;
        continue;
      }
      byEmailThread.set(threadKey, item);
      collapsed.push(item);
      continue;
    }
    collapsed.push(item);
  }

  collapsed.sort((a, b) => {
    const ta = new Date(a.sortAt || 0).getTime();
    const tb = new Date(b.sortAt || 0).getTime();
    const left = messageFeedPosition(a), right = messageFeedPosition(b);
    const order = ta - tb || left.source - right.source || left.id - right.id;
    return sortNewest ? -order : order;
  });

  const matching = collapsed.filter(item => (!assignedOnly || ['email','sms','call','voicemail'].includes(item.channel)) && (channelFilter === 'all'
    || (['group','groups'].includes(channelFilter) ? (claimedTicketNotices ? item.is_group_email : category ? item.is_review_notice : item.is_ticketed_group || ['group','channel'].includes(item.channel))
      : channelFilter === 'email' ? item.channel === 'email' && !item.is_ticketed_group
      : channelFilter === 'calls' ? ['call', 'voicemail'].includes(item.channel) : item.channel === channelFilter || (channelFilter === 'internal' && item.isGroupDirect))));
  const sliced = matching.slice(0, lim);
  const nextCursor = matching.length > lim ? Buffer.from(JSON.stringify(messageFeedPosition(sliced.at(-1)))).toString('base64url') : null;
  const emailCount = sliced.filter((i) => i.kind === 'email' || i.channel === 'email').length;
  const smsCount = sliced.filter((i) => i.channel === 'sms').length;
  const chatCount = sliced.filter((i) =>
    ['chat', 'channel', 'group'].includes(i.kind) || ['internal', 'secure', 'channel', 'group'].includes(i.channel)
  ).length;
  const unreadCount = sliced.filter((i) => i.is_unread).length;

  return {
    items: sliced, nextCursor,
    counts: {
      total: sliced.length,
      email: emailCount,
      sms: smsCount,
      chat: chatCount,
      unread: unreadCount
    },
    sort: sortNewest ? 'newest' : 'oldest',
    mode: assignedOnly ? 'assigned' : unreadOnly ? 'unread' : 'inbox'
  };
}

/**
 * Unified Hub Unread: inbound you haven't seen (email + chat/groups).
 */
export async function listHubUnreadFeed(opts = {}) {
  return listHubConversationFeed({ ...opts, mode: 'unread' });
}

/**
 * Unified Hub Inbox: running list of recent conversations (read + unread).
 */
export async function listHubInboxFeed(opts = {}) {
  return listHubConversationFeed({ ...opts, mode: 'inbox' });
}

/**
 * Count unread chat threads only (for Hub badge merge with email unread).
 */
export async function countHubChatUnreadThreads({ agencyId, userId, byChannel = false, strictAgencyId = null, includeGlobal = true } = {}) {
  const aid = Number(agencyId || 0) || null;
  const uid = Number(userId || 0);
  if (!uid) return byChannel ? {} : 0;
  try {
    await pruneUserCompanyEventConversations(uid);
    const globalEvent = "(t.thread_type='group' AND t.company_event_id IS NOT NULL AND t.message_channel='internal')";
    // Global event conversations are counted in one organization partition only,
    // even when the same event also carries that later organization's agency ID.
    const agencyClause = aid ? (strictAgencyId != null ? 'AND t.agency_id = ?' : includeGlobal
      ? `AND (t.agency_id = ? OR ${globalEvent})`
      : `AND t.agency_id = ? AND NOT ${globalEvent}`) : '';
    const currentAccess=await currentChatCollectionFilterSql(uid, 't', { strictAgencyId, scopeAgencyId: aid, includeCrossAgencyEvents: includeGlobal });
    const params = [uid, uid, uid, uid, uid];
    if (aid) params.push(aid);
    const [rows] = await pool.execute(
      `SELECT channel, COUNT(*) AS n FROM (
         SELECT t.id,
                CASE WHEN t.thread_type IN ('direct','client_secure') THEN COALESCE(t.message_channel,'internal')
                     WHEN t.thread_type='channel' THEN 'channel' ELSE 'group' END AS channel,
                (
                  SELECT COUNT(*)
                  FROM chat_messages m2
                  WHERE m2.thread_id = t.id AND ${familyMessageVisibilitySql(uid, 'm2')}
                    AND ${chatUnreadPredicate({ messageAlias: 'm2', readAlias: 'r', userId: uid })}
                    AND m2.sender_user_id <> ?
                    AND NOT EXISTS (
                      SELECT 1 FROM chat_message_deletes d2
                      WHERE d2.user_id = ? AND d2.message_id = m2.id
                    )
                ) AS unread_count
         FROM chat_threads t
         JOIN chat_thread_participants tp ON tp.thread_id = t.id AND tp.user_id = ?
         LEFT JOIN chat_thread_reads r ON r.thread_id = t.id AND r.user_id = ?
         LEFT JOIN chat_thread_deletes td ON td.thread_id = t.id AND td.user_id = ?
         WHERE td.deleted_at IS NULL AND ${currentAccess} AND ${chatInboxVisibilitySql(userId)} AND NOT ${personalChatArchiveSql({ userId: uid })}
           ${agencyClause}
         HAVING unread_count > 0
       ) x GROUP BY channel`,
      params
    );
    const counts = Object.fromEntries(rows.map(row => [row.channel, Number(row.n || 0)]));
    return byChannel ? counts : Object.values(counts).reduce((total, n) => total + n, 0);
  } catch (e) {
    console.warn('[countHubChatUnreadThreads]', e?.code || 'read_failed');
    throw e;
  }
}

/**
 * Count unread email conversations + unread chat threads for Hub badge.
 */
export async function countHubUnreadTotal({ agencyId, userId, viewer = null } = {}) {
  const feed = await listHubUnreadFeed({
    agencyId,
    userId,
    viewer,
    limit: 200,
    sort: 'newest',
    includePhotos: false
  });
  return feed.counts;
}
