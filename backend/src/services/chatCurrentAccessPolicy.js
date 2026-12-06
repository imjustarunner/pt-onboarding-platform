import { assignedLegacyProviderSql, currentSecureProviderSql } from './secureProviderPredicate.js';
import { hasUsableCommunicationAgencyGrant } from '../utils/communicationAgencyGrant.js';

// A policy shared by ordinary chat readers and collection queries. Callers
// still enforce their existing folder, tenant, message-audience and QA scopes.
// Only database-derived IDs and code-owned aliases are interpolated into SQL.
export function chatAccessId(value) {
  const n = (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) ? Number(value) : NaN;
  if (!Number.isSafeInteger(n) || n < 1) throw Object.assign(new Error('Invalid chat access context'), { status: 400 });
  return n;
}
function checkedAlias(value) {
  if (!/^[a-z][a-z0-9_]*$/i.test(value)) throw new Error('Invalid chat access alias');
  return value;
}
function checkedUserExpression(value) {
  const text = String(value);
  if (/^[a-z][a-z0-9_]*\.user_id$/i.test(text)) return text;
  return String(chatAccessId(value));
}
const ids = values => [...new Set(values.map(chatAccessId))];
const inIds = (column, values) => values.length ? `${column} IN (${ids(values).join(',')})` : '0=1';

export function linkedInternalOrganizationSql(participantUserSql, alias = 't') {
  const t = checkedAlias(alias), uid = checkedUserExpression(participantUserSql);
  return `(${t}.message_channel='internal' AND ${t}.client_id IS NULL AND EXISTS (
    SELECT 1 FROM user_agencies organization_member
    JOIN agencies organization ON organization.id=organization_member.agency_id
      AND organization.is_active=1 AND COALESCE(organization.is_archived,0)=0
    WHERE organization_member.user_id=${uid}
      AND organization_member.agency_id=${t}.organization_id
      AND COALESCE(organization_member.is_active,1)=1
      AND (EXISTS (SELECT 1 FROM organization_affiliations affiliation
        WHERE affiliation.organization_id=${t}.organization_id AND affiliation.agency_id=${t}.agency_id AND affiliation.is_active=1)
        OR EXISTS (SELECT 1 FROM agency_schools school
          WHERE school.school_organization_id=${t}.organization_id AND school.agency_id=${t}.agency_id
            AND COALESCE(school.is_active,1)=1
            AND NOT EXISTS (SELECT 1 FROM organization_affiliations current_affiliation
              WHERE current_affiliation.organization_id=${t}.organization_id AND current_affiliation.is_active=1)))
  ))`;
}

export function activeChatActorSql(actorAlias = 'actor', threadAlias = 't') {
  const a = checkedAlias(actorAlias), t = checkedAlias(threadAlias);
  return `COALESCE(${a}.is_active,1)=1 AND COALESCE(${a}.is_archived,0)=0
    AND COALESCE(${a}.is_assistant_account,0)=0 AND LOWER(COALESCE(${a}.role,''))<>'assistant'
    AND UPPER(TRIM(COALESCE(${a}.status,''))) NOT IN ('INACTIVE','INACTIVE_EMPLOYEE','ARCHIVED','TERMINATED','TERMINATED_PENDING')
    AND (LOWER(COALESCE(${a}.role,''))<>'school_staff' OR COALESCE(${t}.message_channel,'internal')<>'secure')`;
}

export function directOrLinkedChatAgencySql(participantUserSql, alias = 't') {
  const t = checkedAlias(alias), uid = checkedUserExpression(participantUserSql);
  return `(EXISTS (SELECT 1 FROM user_agencies ua WHERE ua.user_id=${uid} AND ua.agency_id=${t}.agency_id AND COALESCE(ua.is_active,1)=1)
    OR ${linkedInternalOrganizationSql(uid, t)})`;
}

function hasSeparateConversationMappingSql(t) {
  return `(EXISTS (SELECT 1 FROM family_shared_conversations fs WHERE fs.thread_id=${t}.id)
    OR EXISTS (SELECT 1 FROM dependent_portal_threads dp WHERE dp.thread_id=${t}.id)
    OR EXISTS (SELECT 1 FROM dependent_private_conversations dp WHERE dp.thread_id=${t}.id))`;
}

function internalEventSql(t) {
  return `(COALESCE(${t}.thread_type,'direct')='group' AND ${t}.company_event_id IS NOT NULL
    AND COALESCE(${t}.message_channel,'internal')='internal')`;
}

export function ordinaryChatThreadSql(alias = 't') {
  const t = checkedAlias(alias);
  return `(COALESCE(${t}.thread_type,'direct') IN ('direct','group','channel')
    AND ${t}.client_id IS NULL AND COALESCE(${t}.message_channel,'internal')<>'secure'
    AND NOT ${internalEventSql(t)} AND NOT ${hasSeparateConversationMappingSql(t)})`;
}

// Only the owning-agency, unenrolled legacy case has this relational provider
// policy. Guardians (including a provider who also has a guardian link),
// mapped family/dependent threads, and mobile keep the dedicated reader.
function legacyProviderCaseSql(uid, t) {
  return `(${t}.client_id IS NOT NULL AND ${t}.message_channel='secure'
    AND COALESCE(${t}.service_enrollment_id,0)=0 AND NOT ${hasSeparateConversationMappingSql(t)}
    AND EXISTS (SELECT 1 FROM clients history_client WHERE history_client.id=${t}.client_id
      AND history_client.agency_id=${t}.agency_id)
    AND NOT EXISTS (SELECT 1 FROM client_guardians history_guardian
      WHERE history_guardian.client_id=${t}.client_id AND history_guardian.guardian_user_id=${uid}))`;
}

function currentLegacyProviderSql(uid, t) {
  return `EXISTS (SELECT 1 FROM clients c JOIN users u ON u.id=${uid}
    JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=c.agency_id AND ua.is_active=1
    WHERE c.id=${t}.client_id AND c.agency_id=${t}.agency_id
      AND ${currentSecureProviderSql}
      AND ${assignedLegacyProviderSql('c.provider_id', 'c.id')})`;
}

function ordinaryBaseSql(userId, alias) {
  const uid = chatAccessId(userId), t = checkedAlias(alias);
  return `EXISTS (SELECT 1 FROM agencies chat_owner JOIN users actor ON actor.id=${uid}
    WHERE chat_owner.id=${t}.agency_id AND chat_owner.is_active=1 AND COALESCE(chat_owner.is_archived,0)=0
    AND ${activeChatActorSql('actor', t)})`;
}

export function chatCollectionFilterSql({ userId, accessOnlyAgencyIds = [], specializedThreadIds = [], useLegacyProviderPredicate = false, strictAgencyIds = null, threadTypes = null, strictAgencyId = null, scopeAgencyId = null, includeCrossAgencyEvents = false, internalOnly = false }, alias = 't') {
  const uid = chatAccessId(userId), t = checkedAlias(alias);
  const ordinary = ordinaryChatThreadSql(t);
  return `(EXISTS (SELECT 1 FROM chat_thread_participants current_member WHERE current_member.thread_id=${t}.id AND current_member.user_id=${uid})
    ${candidateScopeSql(t, { strictAgencyIds, threadTypes, strictAgencyId, scopeAgencyId, includeCrossAgencyEvents, internalOnly })}
    AND ((${ordinary} AND ${ordinaryBaseSql(uid, t)} AND (${directOrLinkedChatAgencySql(uid, t)} OR ${inIds(`${t}.agency_id`, accessOnlyAgencyIds)}))
      OR (NOT ${ordinary} AND ${inIds(`${t}.id`, specializedThreadIds)}) OR ${useLegacyProviderPredicate ? `(${legacyProviderCaseSql(uid, t)} AND ${currentLegacyProviderSql(uid, t)})` : '0=1'}))`;
}

function candidateScopeSql(alias, { strictAgencyIds = null, threadTypes = null, strictAgencyId = null, scopeAgencyId = null, includeCrossAgencyEvents = false, internalOnly = false } = {}) {
  const t = checkedAlias(alias);
  const strict = strictAgencyId == null ? '' : `AND ${t}.agency_id=${chatAccessId(strictAgencyId)}`;
  const event = `(${t}.thread_type='group' AND ${t}.company_event_id IS NOT NULL AND ${t}.message_channel='internal')`;
  const scoped = scopeAgencyId == null ? '' : `AND (${t}.agency_id=${chatAccessId(scopeAgencyId)}${includeCrossAgencyEvents ? ` OR ${event}` : ''})`;
  const agencies = strictAgencyIds == null ? '' : `AND ${inIds(`${t}.agency_id`, strictAgencyIds)}`;
  const types = (threadTypes || []).map(type => {
    if (!['direct', 'team', 'group', 'channel'].includes(type)) throw new Error('Invalid chat thread type');
    return `'${type}'`;
  });
  const kind = types.length ? `AND ${t}.thread_type IN (${types.join(',')})` : '';
  return `${agencies} ${kind} ${strict} ${scoped} ${internalOnly ? `AND ${t}.message_channel='internal'` : ''}`;
}

// Access-only grants are resolved once per distinct agency per operation, not
// once per chat, message, preview or counter. Direct/link membership stays in
// the actual content SQL, so revoking it also blocks the final SELECT. No grant
// cache survives the operation. Specialized decisions use the existing reader.
export function createChatCollectionAccess({ db, readAccess, requireSpecialAccess, batchLegacyProviders = false }) {
  return async function prepareChatCollectionAccess(userId, { requireActiveAgency = false, strictAgencyIds = null, threadTypes = null, strictAgencyId = null, scopeAgencyId = null, includeCrossAgencyEvents = false, internalOnly = false } = {}) {
    const uid = chatAccessId(userId);
    const strict = strictAgencyId == null ? null : chatAccessId(strictAgencyId);
    const scopeOptions = { strictAgencyIds, threadTypes, strictAgencyId: strict, scopeAgencyId, includeCrossAgencyEvents, internalOnly };
    const within = candidateScopeSql('t', scopeOptions);
    const ordinary = ordinaryChatThreadSql('t');
    const [agencyRows] = await db.execute(`SELECT DISTINCT t.agency_id FROM chat_thread_participants p
      JOIN chat_threads t ON t.id=p.thread_id WHERE p.user_id=? ${within}
      AND ${ordinary} AND ${ordinaryBaseSql(uid, 't')}
      AND NOT ${directOrLinkedChatAgencySql(uid)}`, [uid]);
    const accessOnlyAgencyIds = [];
    for (const agencyId of ids(agencyRows.map(row => row.agency_id))) {
      if (hasUsableCommunicationAgencyGrant(await readAccess(uid, agencyId))) accessOnlyAgencyIds.push(agencyId);
    }
    const useLegacyProviderPredicate = batchLegacyProviders && !requireActiveAgency && !internalOnly;
    const [specialRows] = await db.execute(`SELECT DISTINCT t.id FROM chat_thread_participants p
      JOIN chat_threads t ON t.id=p.thread_id WHERE p.user_id=? ${within} AND NOT ${ordinary}
      ${useLegacyProviderPredicate ? `AND NOT ${legacyProviderCaseSql(uid, 't')}` : ''}`, [uid]);
    const specializedThreadIds = [];
    for (const id of ids(specialRows.map(row => row.id))) {
      try {
        await requireSpecialAccess(uid, id, { requireActiveAgency });
        specializedThreadIds.push(id);
      } catch (error) {
        // A denied resource is absent, not a successful grant. Infrastructure
        // errors abort the entire read; do not turn failures into empty badges.
        if (![403, 404, 409].includes(Number(error.status))) throw error;
      }
    }
    const scope = { userId: uid, accessOnlyAgencyIds, specializedThreadIds, useLegacyProviderPredicate, ...scopeOptions };
    return alias => chatCollectionFilterSql(scope, alias);
  };
}
