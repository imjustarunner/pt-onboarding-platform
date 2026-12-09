import { captureReadEpoch } from '../services/conversaReadEpoch.service.js';
import { makeConversaSendIntent, withConversaSendIntent, isConversaIntentError } from '../services/conversaSendIntent.service.js';
import { isClinicalSmsReviewError } from '../services/clinicalSmsAttempt.service.js';
import { conversaAgencyMemberships, readConversaAgencies, readConversaAgencyScopes } from '../services/conversaAgencyReads.service.js';
import { annotateManagedGroupEmailAvailability } from '../services/managedWorkspaceGroupAccess.service.js';
import { decodeMessageFeedCursor } from '../utils/messageFeedCursor.js';
import { openQueuedMessage } from '../services/secureQueuePayload.service.js';
import { resolveClientForSecureRecipients, ensureClientSecureConversation } from '../services/clientSecureConversation.service.js';
import { assertChatChannel, recordSecureThreadOpen } from '../services/secureMessageBoundary.service.js';
import { resolveChatTopic, findExistingTopicThread } from '../services/chatTopics.service.js';
import { normalizeSecureMessageSubject, resolveSecureSubjectReply } from '../services/secureMessageSubjects.service.js';
import {
  searchHubPeople,
  browseHubPeople,
  resolveHubPerson,
  getHubPersonTimeline,
  getHubPersonFiles,
  getHubPersonActivity,
  prepareHubSend,
  sendHubEmail,
  ensureHubChatThread,
  listHubMessageAliases,
  listHubSendAgencies,
  reactToHubMessage,
  getStartConversationDirectory,
  browseHubContacts,
  ensureHubExternalContact,
  lookupHubExternalIdentity,
  sendHubPortalInvitation,
  listHubUnreadFeed,
  listHubInboxFeed,
  markHubPersonRead,
  markHubPersonUnread,
  parsePersonKey,
  resolveHubClientSecureRecipient
} from '../services/messagesHub.service.js';
import { generateHubSmartReply } from '../services/hubSmartReply.service.js';
import {
  enqueueHubMessage,
  listHubQueuedMessages,
  listHubDeliveryReviews,
  cancelHubQueuedMessage,
  listDueHubQueue,
  claimHubQueueRow,
  markHubQueueSent,
  markHubQueueFailed,
  countHubQueuedMessages,
  clampSendDelaySeconds,
  DEFAULT_DELAY_SECONDS
} from '../services/hubMessageQueue.service.js';
import { getCommunicationPrefs } from '../services/inboxDigest.service.js';
import { sendMessage as sendChatMessage } from './chat.controller.js';
import { sendMessage as sendSmsMessage } from './message.controller.js';
import User from '../models/User.model.js';
import pool from '../config/database.js';
import CommunicationConversation from '../models/CommunicationConversation.model.js';

function parseAgencyId(req) {
  const n = parseInt(String(req.query?.agencyId || req.body?.agencyId || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function wantsAllAgencies(req) {
  const raw = String(req.query?.allAgencies ?? req.body?.allAgencies ?? 'true').toLowerCase();
  return raw !== '0' && raw !== 'false' && raw !== 'no';
}

const PROVIDER_ROLES = new Set(['provider', 'provider_plus', 'intern', 'clinical_practice_assistant']);

/**
 * Expand hub agency scope for providers: assigned school orgs + parent agencies.
 * Does not change global User.getAgencies inheritance.
 */
async function expandProviderHubAgencyIds(userId, baseIds = []) {
  const out = new Set((baseIds || []).map(Number).filter((n) => n > 0));
  if (!userId) return [...out];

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
      if (id > 0) out.add(id);
    }
  } catch {
    /* table/column variants */
  }

  try {
    const [caseloadSchools] = await pool.execute(
      `SELECT DISTINCT c.agency_id AS org_id
       FROM clients c
       WHERE c.agency_id IS NOT NULL
         AND (
           c.provider_id = ?
           OR EXISTS (
             SELECT 1 FROM client_provider_assignments cpa
             WHERE cpa.client_id = c.id
               AND cpa.provider_user_id = ?
               AND (cpa.is_active = 1 OR cpa.is_active IS TRUE)
           )
         )`,
      [userId, userId]
    );
    for (const r of caseloadSchools || []) {
      const id = Number(r.org_id);
      if (id > 0) out.add(id);
    }
  } catch {
    /* ignore */
  }

  const seedIds = [...out];
  if (!seedIds.length) return [];

  const ph = seedIds.map(() => '?').join(',');
  try {
    const [aff] = await pool.execute(
      `SELECT DISTINCT agency_id
       FROM organization_affiliations
       WHERE organization_id IN (${ph})
         AND agency_id IS NOT NULL
         AND (is_active = 1 OR is_active IS NULL OR is_active = TRUE)`,
      seedIds
    );
    for (const r of aff || []) {
      const id = Number(r.agency_id);
      if (id > 0) out.add(id);
    }
  } catch {
    try {
      const [aff] = await pool.execute(
        `SELECT DISTINCT active_agency_id AS agency_id
         FROM organization_affiliations
         WHERE organization_id IN (${ph})
           AND active_agency_id IS NOT NULL`,
        seedIds
      );
      for (const r of aff || []) {
        const id = Number(r.agency_id);
        if (id > 0) out.add(id);
      }
    } catch {
      /* ignore */
    }
  }

  try {
    const [schools] = await pool.execute(
      `SELECT DISTINCT agency_id
       FROM agency_schools
       WHERE school_organization_id IN (${ph})
         AND agency_id IS NOT NULL
         AND (is_active = 1 OR is_active IS NULL OR is_active = TRUE)`,
      seedIds
    );
    for (const r of schools || []) {
      const id = Number(r.agency_id);
      if (id > 0) out.add(id);
    }
  } catch {
    /* ignore */
  }

  return [...out];
}

/**
 * Agencies the viewer can message across. Defaults to all memberships so
 * multi-tenant staff see every DM in one hub, labeled by agency.
 */
async function resolveHubAgencyIds(req) {
  const preferred = parseAgencyId(req);
  const memberships = await User.getAgencies(req.user.id);
  const memberIds = (memberships || []).map((a) => Number(a.id)).filter((n) => n > 0);
  const role = String(req.user?.role || '').toLowerCase();

  let ids;
  if (!wantsAllAgencies(req)) {
    if (preferred && memberIds.includes(preferred)) ids = [preferred];
    else if (preferred && role === 'super_admin') ids = [preferred];
    else ids = preferred ? [preferred] : memberIds.slice(0, 1);
  } else if (memberIds.length) {
    if (preferred && memberIds.includes(preferred)) {
      ids = [preferred, ...memberIds.filter((id) => id !== preferred)];
    } else {
      ids = memberIds;
    }
  } else {
    ids = preferred ? [preferred] : [];
  }

  if (PROVIDER_ROLES.has(role)) {
    const expanded = await expandProviderHubAgencyIds(req.user.id, ids);
    if (preferred && expanded.includes(preferred)) {
      return [preferred, ...expanded.filter((id) => id !== preferred)];
    }
    return expanded.length ? expanded : ids;
  }

  return ids;
}

/**
 * GET /api/messages/hub/people?q=&agencyId=&browse=&allAgencies=&limit=
 */
export const searchMessagesHubPeople = async (req, res, next) => {
  try {
    const agencyIds = await resolveHubAgencyIds(req);
    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'agencyId is required (or join an agency)' } });
    }
    const q = String(req.query?.q || '').trim();
    const browse = String(req.query?.browse || '').trim().toLowerCase();
    const limit = parseInt(String(req.query?.limit || '40'), 10);
    if (browse === 'my_clients') res.set('Cache-Control', 'private, no-store');
    const primaryAgencyId = agencyIds[0];
    const directoryBrowse = ['staff', 'school_staff', 'guardians'].includes(browse);

    let results;
    // Directory browse modes support optional q (search within kind).
    if (directoryBrowse) {
      results = await browseHubPeople({
        agencyId: primaryAgencyId,
        agencyIds,
        userId: req.user.id,
        browse,
        limit,
        q,
        viewerRole: req.user.role
      });
      return res.json({
        results,
        browse,
        agencyIds,
        allAgencies: agencyIds.length > 1
      });
    }

    if (q.length >= 2 && !browse) {
      results = await searchHubPeople({
        agencyId: primaryAgencyId,
        agencyIds,
        userId: req.user.id,
        q,
        limit
      });
      return res.json({ results, browse: null, agencyIds, allAgencies: agencyIds.length > 1 });
    }

    results = await browseHubPeople({
      agencyId: primaryAgencyId,
      agencyIds,
      userId: req.user.id,
      browse: browse || 'suggested',
      limit,
      q,
      viewerRole: req.user.role
    });
    if (q.length === 1 && browse !== 'my_clients') {
      const needle = q.toLowerCase();
      results = results.filter((p) =>
        `${p.displayName} ${p.relationshipMeta || ''} ${p.agencyName || ''} ${p.email || ''} ${p.phone || ''}`
          .toLowerCase()
          .includes(needle)
      );
    }
    res.json({
      results,
      browse: browse || 'suggested',
      agencyIds,
      allAgencies: agencyIds.length > 1
    });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/people/:personKey
 */
async function resolveAppointmentText({ user, agencyId, personKey, appointmentId, selection = null }) {
  const key = parsePersonKey(personKey);
  if (key?.type !== 'client' || key.agencyId !== Number(agencyId)) {
    throw Object.assign(new Error('Choose a client on this appointment in its own agency.'), { status: 403 });
  }
  const { appointmentConversaText } = await import('../services/appointmentConversaSms.service.js');
  return appointmentConversaText({ user, agencyId, appointmentId, clientId: key.id, selection });
}

async function prepareAppointmentText({ user, agencyId, personKey, appointmentId, selection }) {
  if (!selection || !Number.isSafeInteger(selection.recipientId) || selection.recipientId < 0) {
    throw Object.assign(new Error('Review the appointment texting recipient before sending.'), { status: 409 });
  }
  const target = await resolveAppointmentText({ user, agencyId, personKey, appointmentId, selection });
  return {
    person: { agencyId, clientId: parsePersonKey(personKey).id, displayName: target.name, phone: target.phone },
    numberId: target.numberId,
    guardianUserId: target.id || null,
    appointmentText: { agencyId, destination: { from: target.from, to: target.phone, recipientId: target.id } }
  };
}

export const getMessagesHubPerson = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const personKey = decodeURIComponent(String(req.params.personKey || ''));
    const person = await resolveHubPerson({
      agencyId,
      userId: req.user.id,
      personKey
    });
    const text = req.query?.appointmentId != null
      ? await resolveAppointmentText({ user: req.user, agencyId, personKey, appointmentId: req.query.appointmentId })
      : null;
    if (!person && !text?.method.available) return res.status(404).json({ error: { message: text?.method.reason || 'Person not found' } });
    const base = person || { clientId: parsePersonKey(personKey).id, agencyId, displayName: text.displayName };
    res.json({ person: text ? { ...base, appointmentText: text, methods: [...(base.methods || []).filter(method => method.id !== 'sms'), text.method] } : base });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/people/:personKey/timeline?agencyId=
 */
const nativeDraftDispatchEnabled = () => process.env.CONVERSA_NATIVE_DRAFTS_ENABLED === 'true' && process.env.CONVERSA_NATIVE_DRAFTS_V2_ENABLED === 'true';
async function existingNativeHubDraftTarget(req, person, agencyId) {
  if (!nativeDraftDispatchEnabled() || req.quickView || req.guardianPreviewMode) return null;
  const { resolveHubNativeDraftTarget } = await import('../services/conversaNativeDraft.service.js');
  const { requireCurrentChatThreadAccess } = await import('../services/chatResourceAccess.service.js');
  return resolveHubNativeDraftTarget({db:pool,authorizeThread:requireCurrentChatThreadAccess,actor:req.user,person,agencyId});
}

export const getMessagesHubTimeline = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const personKey = decodeURIComponent(String(req.params.personKey || ''));
    const readEpoch = await captureReadEpoch(req.user.id);
    const data = await getHubPersonTimeline({
      agencyId,
      userId: req.user.id,
      personKey,
      conversationId: Number(req.query?.conversationId) || null,
      beforeId: Number(req.query?.beforeId) || null, channel: req.query?.channel || null, clientId: Number(req.query?.clientId) || null
    });
    if (!data.person) return res.status(404).json({ error: { message: 'Person not found' } });
    if (req.query?.channel === 'secure') {
      const threads = new Map();
      for (const item of data.items || []) {
        if (item.channel !== 'secure' || !item.meta?.messageId || !item.meta?.threadId) continue;
        const ids = threads.get(item.meta.threadId) || [];
        ids.push(item.meta.messageId); threads.set(item.meta.threadId, ids);
      }
      for (const [threadId, messageIds] of threads) await recordSecureThreadOpen({ threadId, messageIds, userId: req.user.id, req });
    }
    res.set?.('Cache-Control', 'no-store');
    const skipRead =
      req.query.markRead === '0' || req.query.markRead === 'false';
    if (!skipRead) {
      await markHubPersonRead({
        agencyId,
        userId: req.user.id,
        person: data.person, channel: req.query?.channel || 'internal', visibleItems: data.items || [], observedReadEpoch: readEpoch
      }).catch((e) => console.warn('[hub timeline] markRead:', e?.message || e));
    }
    let nativeDraftTarget;
    if (nativeDraftDispatchEnabled() && req.query?.nativeDraftTarget === '1' && req.query?.channel === 'internal' && !req.query?.beforeId) {
      // The displayed timeline may include authorized other-agency history.
      // Resolve the actual send destination, not the newest timeline message.
      // No new thread is created merely by reading a conversation.
      nativeDraftTarget = await existingNativeHubDraftTarget(req,data.person,agencyId);
    }
    res.json({...data,readEpoch,...(nativeDraftTarget!==undefined?{nativeDraftTarget}:{})});
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/people/:personKey/files?agencyId=
 */
export const getMessagesHubPersonFiles = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const personKey = decodeURIComponent(String(req.params.personKey || ''));
    const preview = req.auricwellPreview?.agencyId;
    if (preview != null && (Number(preview) !== agencyId ||
        Number(parsePersonKey(personKey)?.agencyId || agencyId) !== Number(preview))) return res.sendStatus(403);
    const data = await getHubPersonFiles({
      agencyId,
      userId: req.user.id,
      personKey,
      limit: req.query?.limit
    });
    if (!data.person) return res.status(404).json({ error: { message: 'Person not found' } });
    res.json(data);
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/people/:personKey/activity?agencyId=
 */
export const getMessagesHubPersonActivity = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const personKey = decodeURIComponent(String(req.params.personKey || ''));
    const data = await getHubPersonActivity({
      agencyId,
      userId: req.user.id,
      personKey,
      limit: req.query?.limit
    });
    if (!data.person) return res.status(404).json({ error: { message: 'Person not found' } });
    res.json(data);
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/aliases?agencyId=
 */
export const getMessagesHubAliases = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    const aliases = await listHubMessageAliases({ agencyId, userId: req.user.id });
    res.json({ aliases });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    next(e);
  }
};

/**
 * GET /api/messages/hub/send-agencies
 * Tenant agencies the current user may send Hub email as (not schools/programs).
 */
export const getMessagesHubSendAgencies = async (req, res, next) => {
  try {
    const agencies = await listHubSendAgencies({
      userId: req.user.id,
      role: req.user.role
    });
    res.json({ agencies });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    next(e);
  }
};

/**
 * GET /api/messages/hub/signature-preview?agencyId=
 * Live staff HTML signature for the logged-in sender (Hub compose).
 */
export const getMessagesHubSignaturePreview = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const { getStaffSignaturePreview } = await import('../services/staffHtmlEmailSignature.service.js');
    const preview = await getStaffSignaturePreview({
      userId: req.user.id,
      agencyId
    });
    res.json({ ok: true, ...(preview || { eligible: false, enabled: false, html: null }) });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    next(e);
  }
};

/**
 * POST /api/messages/hub/react
 * body: { agencyId, conversationId, messageId?, emoji? }
 */
export const postMessagesHubReact = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const conversationId = Number(req.body?.conversationId);
    const messageId = req.body?.messageId != null ? Number(req.body.messageId) : null;
    const emoji = String(req.body?.emoji || '❤️').slice(0, 32);
    if (!conversationId) {
      return res.status(400).json({ error: { message: 'conversationId is required' } });
    }
    const out = await reactToHubMessage({
      agencyId,
      userId: req.user.id,
      conversationId,
      messageId,
      emoji,
      notifyEmail: req.body?.notifyEmail !== false,
      active: req.body?.active !== false
    });
    res.json(out);
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    next(e);
  }
};

/**
 * POST /api/messages/hub/ensure-thread
 * body: { agencyId, personKey }
 * Ensures a direct chat thread exists for secure/internal messaging (needed before attachments).
 */
export const postMessagesHubEnsureThread = async (req, res, next) => {
  try {
    let agencyId = parseAgencyId(req);
    const personKey = String(req.body?.personKey || '').trim();
    if (!personKey) return res.status(400).json({ error: { message: 'personKey is required' } });

    const method = req.body?.method === 'secure' ? 'secure' : 'internal';
    let person = await prepareHubSend({
      agencyId,
      userId: req.user.id,
      personKey,
      method
    });
    agencyId = person.agencyId || agencyId;
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (method === 'secure' && !person.userId) {
      const selectedKey = parsePersonKey(personKey);
      if (selectedKey?.type === 'client' || person.kinds?.includes('client') || person.sharedSecureAvailable === true) {
        const selectedClientId = Number(person.clientId || (selectedKey?.type === 'client' ? selectedKey.id : null));
        if (req.body?.clientId && Number(req.body.clientId) !== selectedClientId) throw Object.assign(new Error('This secure message belongs to a different client'), { status: 403 });
        const target = await resolveHubClientSecureRecipient({ clientId: selectedClientId, agencyId, actorUserId: req.user.id, serviceId: req.body?.serviceId || null });
        person = { ...(await prepareHubSend({ agencyId, userId: req.user.id, personKey: target.personKey, method })), clientId: selectedClientId };
        req.body.clientId = selectedClientId;
        if (!req.body.serviceId && target.serviceId) req.body.serviceId = target.serviceId;
      }
    }
    if (!person.userId) {
      return res.status(400).json({
        error: { message: 'Secure/internal messaging requires a user account on the recipient' }
      });
    }
    const clientId = method === 'secure' ? await resolveClientForSecureRecipients({ agencyId, actorUserId: req.user.id, recipientUserId: person.userId, clientId: req.body?.clientId || person.clientId }) : null;
    const shared = clientId ? await ensureClientSecureConversation({ clientId, actorUserId: req.user.id, agencyId, serviceId: req.body?.serviceId || null }) : null;
    if (shared && !shared.audienceUserIds.includes(Number(person.userId))) return res.status(403).json({ error: { message: 'Recipient does not have access to this client conversation' } });
    const threadId = shared?.threadId || await ensureHubChatThread({ agencyId, userId: req.user.id, otherUserId: person.userId, messageChannel: method });
    return res.json({ ok: true, threadId, person,
      ...(shared?{shared:true,participants:shared.participants,sharingPolicy:'all_eligible_family',serviceId:Number(req.body?.serviceId)||null,clientId:shared.clientId,agencyId:shared.agencyId}: {}) });
  } catch (e) {
    if (e?.status) {
      return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.services ? { services:e.services } : {}), ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    }
    next(e);
  }
};

/**
 * POST /api/messages/hub/send
 * body: { agencyId, personKey, method, body, subject?, cc?, bcc?, attachments?, fromAliasIdentityId? }
 */
export const postMessagesHubPreviewSchedule = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const personKey = String(req.body?.personKey || '').trim();
    const requestedRaw = req.body?.scheduledSendAt;
    if (!personKey) return res.status(400).json({ error: { message: 'personKey is required' } });
    if (!requestedRaw) return res.status(400).json({ error: { message: 'scheduledSendAt is required' } });

    const person = await resolveHubPerson({
      agencyId,
      userId: req.user.id,
      personKey,
      role: req.user.role
    });
    if (!person) return res.status(404).json({ error: { message: 'Person not found' } });

    const { resolveScheduledSendAgainstAvailability } = await import(
      '../services/hubRecipientDelivery.service.js'
    );
    const snapped = await resolveScheduledSendAgainstAvailability({
      agencyId: person.agencyId || agencyId,
      userId: person.userId,
      requestedAt: requestedRaw
    });
    return res.json({
      ok: true,
      requestedAt: new Date(requestedRaw).toISOString(),
      scheduledSendAt: snapped.sendAt?.toISOString?.() || null,
      scheduledSendAtLabel: snapped.label,
      snapped: !!snapped.snapped,
      timezone: snapped.timezone,
      availableNow: person.deliveryGate?.availableNow !== false,
      deliveryGate: person.deliveryGate || null
    });
  } catch (e) {
    return next(e);
  }
};

export const postMessagesHubSend = async (req, res, next) => {
  try {
    let agencyId = parseAgencyId(req);
    const personKey = String(req.body?.personKey || '').trim();
    const method = String(req.body?.method || '').trim().toLowerCase();
    const bodyHtmlRaw = String(req.body?.bodyHtml || '').trim();
    const body =
      String(req.body?.body || '').trim() ||
      (bodyHtmlRaw ? bodyHtmlRaw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');
    const subject = String(req.body?.subject || '').trim();
    const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];

    if (req.body?.nativeDraftDispatch != null && (method !== 'internal' || req.body?.newTopic || req.body?.topicId || req.body?.legacyRootMessageId || req.body?.parentMessageId || req.body?.parent_message_id)) {
      return res.status(409).json({error:{code:'DRAFT_REVISION_CONFLICT',message:'The saved draft does not match this message type.'}});
    }
    if (!personKey) return res.status(400).json({ error: { message: 'personKey is required' } });
    if (!['secure', 'sms', 'email', 'internal'].includes(method)) {
      return res.status(400).json({ error: { message: 'method must be secure, sms, email, or internal' } });
    }
    if (method === 'secure' && (req.body?.newTopic || (!req.body?.parentMessageId && !req.body?.legacyRootMessageId && !req.body?.topicId))) normalizeSecureMessageSubject(req.body?.subject);
    if ((method === 'secure' || method === 'internal') && !body && !attachments.length) {
      return res.status(400).json({ error: { message: 'body or attachments required' } });
    }
    if (method === 'email' && !body && !bodyHtmlRaw) {
      return res.status(400).json({ error: { message: 'body is required' } });
    }
    if (method === 'sms' && !body) {
      return res.status(400).json({ error: { message: 'body is required' } });
    }

    const appointmentSms = method === 'sms' && req.body?.appointmentId != null
      ? await prepareAppointmentText({ user: req.user, agencyId, personKey,
        appointmentId: req.body.appointmentId, selection: req.body.appointmentTextRecipient })
      : null;
    let person = appointmentSms?.person || await prepareHubSend({
      agencyId,
      userId: req.user.id,
      personKey,
      method
    });
    // Prefer explicit compose "send as" agency; fall back to person's agency.
    const requestedAgencyId = parseAgencyId(req);
    let sendAgencyId = requestedAgencyId || person.agencyId || agencyId;
    if (!sendAgencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const sendAgencies = await listHubSendAgencies({
      userId: req.user.id,
      role: req.user.role
    });
    const allowed = new Set((sendAgencies || []).map((a) => Number(a.id)));
    if ((allowed.size || req.body?.conversaIntentId != null) && !allowed.has(Number(sendAgencyId))) {
      if (String(req.user.role || '').toLowerCase() !== 'super_admin') {
        return res.status(403).json({
          error: { message: 'You can only send as a tenant you are affiliated with' }
        });
      }
    }
    agencyId = sendAgencyId;
    // Sending does not establish that any incoming messages were displayed.
    // The reader acknowledges its own captured body separately.
    const submissionIntent = req.body?.conversaIntentId != null && ['email','sms'].includes(method) ? makeConversaSendIntent({
      key: req.body?.conversaIntentId, actorId: req.user.id, agencyId, operation: `hub_${method}`,
      payload: { ...req.body, personKey, method, resolvedPerson: { agencyId: person.agencyId || agencyId,
        userId: person.userId || null, clientId: person.clientId || null, contactId: person.contactId || null,
        email: person.email || null } } }) : null;

    // Per-channel undo delay / schedule → queue (email keeps communication_messages path)
    const prefs = await getCommunicationPrefs(req.user.id).catch(() => null);
    const delayKey =
      method === 'email'
        ? 'sendDelayEmailSeconds'
        : method === 'secure'
          ? 'sendDelaySecureSeconds'
          : method === 'internal'
            ? 'sendDelayInternalSeconds'
            : 'sendDelaySmsSeconds';
    const prefDelay = prefs?.[delayKey] ?? DEFAULT_DELAY_SECONDS;
    const explicitDelay =
      req.body?.undoDelaySeconds != null ? clampSendDelaySeconds(req.body.undoDelaySeconds) : null;
    if (method === 'internal' && person.userId && !['now', 'deliver_anyway'].includes(req.body?.deliveryChoice)) {
      const { resolveRecipientDeliveryGate } = await import('../services/hubRecipientDelivery.service.js');
      const gate = await resolveRecipientDeliveryGate({ agencyId, userId: person.userId }).catch(() => null);
      if (gate && gate.availableNow === false) {
        if (req.body?.deliveryChoice !== 'next_available') {
          const error = Object.assign(new Error(gate.message), { status: 409, code: 'RECIPIENT_AVAILABILITY_CHOICE_REQUIRED',
            availability: { ...gate, nextAvailableAt: gate.receiveAt, channel: 'internal', message: gate.message } });
          throw error;
        }
        req.body.scheduledSendAt = gate.receiveAt;
      }
    }
    const schedulePreset = String(req.body?.schedulePreset || '').toLowerCase();
    const hasSchedule =
      !!req.body?.scheduledSendAt ||
      (!!schedulePreset && schedulePreset !== 'null') ||
      req.body?.sendDuringNextAvailable === true;

    if (method === 'email') {
      let appointmentReplyRouting = false;
      if (Number(agencyId) === 2 && req.body?.appointmentId != null) {
        const appointmentId = Number(req.body.appointmentId);
        const { default: staffTools } = await import('../services/appointmentStaffTools.service.js');
        const appointment = await staffTools.authorize(req.user, appointmentId);
        const { default: Appointment } = await import('../models/Appointment.model.js');
        const clientId = Number(req.body.clientId || person.clientId || 0);
        const participants = await Appointment.listParticipants(appointmentId);
        if (Number(appointment.agencyId) !== Number(agencyId) || !clientId
          || (person.clientId && Number(person.clientId) !== clientId)
          || !participants.some(participant => Number(participant.clientId) === clientId)) {
          throw Object.assign(new Error('This email must use an authorized client on the selected appointment.'), { status: 403 });
        }
        appointmentReplyRouting = true;
      }
      const sendEmail = intentContext => sendHubEmail({
        intentContext,
        appointmentReplyRouting,
        deliveryChoice: req.body?.deliveryChoice,
        agencyId,
        userId: req.user.id,
        person: { ...person, clientId: req.body?.clientId || person.clientId || null },
        body,
        bodyHtml: bodyHtmlRaw || null,
        subject,
        cc: req.body?.cc ?? null,
        bcc: req.body?.bcc ?? null,
        attachments: attachments.length ? attachments : null,
        fromAliasIdentityId: req.body?.fromAliasIdentityId || null,
        schedulePreset: req.body?.schedulePreset || null,
        scheduledSendAt: req.body?.scheduledSendAt || null,
        conversationId: req.body?.conversationId != null ? Number(req.body.conversationId) : null,
        mode: ['new', 'reply', 'reply_all', 'forward'].includes(req.body?.mode) ? req.body.mode : 'reply',
        toOverride: req.body?.to || req.body?.forwardTo || null,
        undoDelaySeconds:
          explicitDelay != null ? explicitDelay : hasSchedule ? null : prefDelay,
        sendDuringNextAvailable: !!(
          req.body?.sendDuringNextAvailable === true ||
          req.body?.sendDuringNextAvailable === 1 ||
          req.body?.sendDuringNextAvailable === '1' ||
          schedulePreset === 'next_available'
        )
      });
      const out = submissionIntent ? await withConversaSendIntent(submissionIntent, sendEmail,
        { database: pool, summarize: result => ({ conversationId: result.threadRef?.conversationId, messageId: result.messageId }) }) : await sendEmail(null);
      return res.json({ ok: true, ...out, person });
    }

    let chatThreadId = null;
    let chatTopicId = null;
    let chatParentMessageId = null;
    if (method === 'secure' || method === 'internal') {
      if (method === 'secure' && !person.userId) {
        const selectedKey = parsePersonKey(personKey);
        const clientTile = selectedKey?.type === 'client' || person.kinds?.includes('client') || person.sharedSecureAvailable === true;
        if (clientTile) {
          const selectedClientId = Number(person.clientId || (selectedKey?.type === 'client' ? selectedKey.id : null));
          if (req.body?.clientId && Number(req.body.clientId) !== selectedClientId) throw Object.assign(new Error('This secure message belongs to a different client'), { status: 403 });
          const target = await resolveHubClientSecureRecipient({ clientId: selectedClientId, agencyId, actorUserId: req.user.id, serviceId: req.body?.serviceId || null });
          person = { ...(await prepareHubSend({ agencyId, userId: req.user.id, personKey: target.personKey, method })), clientId: selectedClientId };
          req.body.clientId = selectedClientId;
          if (!req.body.serviceId && target.serviceId) req.body.serviceId = target.serviceId;
        } else {
          const invited = await sendHubPortalInvitation({ agencyId, actorUserId: req.user.id, personKey, clientId: person.clientId, skipEmail: true });
          person = await prepareHubSend({ agencyId, userId: req.user.id, personKey: invited?.personKey || personKey, method });
        }
      }
      if (!person.userId) return res.status(400).json({ error: { message: 'Messaging requires a recipient account' } });
      const clientId = method === 'secure' ? await resolveClientForSecureRecipients({ agencyId, actorUserId: req.user.id, recipientUserId: person.userId, clientId: req.body?.clientId || person.clientId }) : null;
      if (method === 'secure' && clientId) {
        const reply = req.body?.newTopic ? null : await resolveSecureSubjectReply({ userId: req.user.id, recipientUserId: person.userId, agencyId, clientId,
          parentMessageId: req.body?.parentMessageId ?? req.body?.legacyRootMessageId ?? null, topicId: req.body?.topicId || null });
        if (reply) { chatThreadId = reply.threadId; chatParentMessageId = reply.rootMessageId; chatTopicId = reply.topicId; }
        else {
          const shared = await ensureClientSecureConversation({ clientId, actorUserId: req.user.id, agencyId, serviceId: req.body?.serviceId || null });
          if (!shared.audienceUserIds.includes(Number(person.userId))) return res.status(403).json({ error: { message: 'Recipient does not have access to this client conversation' } });
          chatThreadId = shared.threadId;
        }
        req.body.clientId = clientId;
      } else if (req.body?.nativeDraftDispatch != null) {
        const target = await existingNativeHubDraftTarget(req,person,agencyId);
        if (!target || target.threadId !== Number(req.body.nativeDraftDispatch.threadId)) throw Object.assign(new Error('The saved draft no longer matches the sending conversation. Reopen and review it.'),{status:409,code:'DRAFT_REVISION_CONFLICT'});
        chatThreadId = target.threadId;
      } else {
        chatThreadId = (!req.body?.newTopic && await findExistingTopicThread({ userId: req.user.id, otherUserId: person.userId, topicId: req.body?.topicId, legacyRootMessageId: req.body?.legacyRootMessageId, agencyId, messageChannel: method })) || await ensureHubChatThread({ agencyId, userId: req.user.id, otherUserId: person.userId, messageChannel: method });
      }
      await assertChatChannel(chatThreadId, method);
      if(method==='secure'){
        const {assertSharedGuardianSend}=await import('../services/guardianSharedMessages.service.js');
        await assertSharedGuardianSend(req.user.id,chatThreadId,{expectedRecipientUserIds:req.body?.expectedRecipientUserIds});
      }
      if (method === 'secure') {
        // Secure subjects belong inside the encrypted root message, never in
        // plaintext chat_topics. Replies use the same guarded root as portals.
        chatParentMessageId = req.body?.newTopic ? null : chatParentMessageId ?? req.body?.parentMessageId ?? req.body?.legacyRootMessageId ?? null;
      } else if (req.body?.topicId || req.body?.newTopic || req.body?.legacyRootMessageId) {
        chatTopicId = await resolveChatTopic({ threadId: chatThreadId, userId: req.user.id,
          topicId: req.body?.newTopic ? null : req.body?.topicId,
          legacyRootMessageId: req.body?.newTopic ? null : req.body?.legacyRootMessageId, subject });
      }
    }

    // Queue delayed secure / internal / SMS (unless skipUndo)
    const skipUndo = req.body?.skipUndo === true || req.body?.skipUndo === 1;
    if (!skipUndo && (hasSchedule || (explicitDelay ?? prefDelay) > 0)) {
      let when = null;
      let reason = 'undo_delay';
      if (req.body?.scheduledSendAt) {
        when = new Date(req.body.scheduledSendAt);
        reason = 'schedule';
      } else if (schedulePreset === 'in_1_hour') {
        when = new Date(Date.now() + 60 * 60 * 1000);
        reason = 'schedule';
      } else if (schedulePreset === 'tomorrow_9am' || schedulePreset === 'monday_9am') {
        // Reuse email schedule helper if available
        try {
          const { resolveScheduleAt } = await import('../services/unifiedInbox.service.js');
          when = resolveScheduleAt({ schedulePreset }) || new Date(Date.now() + 60 * 60 * 1000);
          reason = 'schedule';
        } catch {
          when = new Date(Date.now() + 60 * 60 * 1000);
          reason = 'schedule';
        }
      } else if (
        schedulePreset === 'next_available' ||
        req.body?.sendDuringNextAvailable === true
      ) {
        const gate = person.senderGate;
        when = gate?.sendAt ? new Date(gate.sendAt) : new Date(Date.now() + 60 * 60 * 1000);
        reason = 'availability';
      } else {
        const secs = explicitDelay != null ? explicitDelay : prefDelay;
        when = new Date(Date.now() + secs * 1000);
        reason = 'undo_delay';
      }
      if (when && !Number.isNaN(when.getTime()) && when.getTime() > Date.now() + 500) {
        const enqueue = intentContext => enqueueHubMessage({
          agencyId,
          userId: req.user.id,
          personKey,
          channel: method,
          body,
          subject: subject || null,
          payload: {
            clientId: req.body?.clientId || person.clientId || null, serviceId: req.body?.serviceId || null, topicId: chatTopicId, parentMessageId: chatParentMessageId, threadId: chatThreadId, smsThreadKey: req.body?.smsThreadKey || null,
            ...(req.body?.nativeDraftDispatch != null ? { nativeDraftBoundRecipientUserId:Number(person.userId) } : {}),
            ...(method === 'secure' ? { secureSubjectRequired: true } : {}),
            ...(method === 'secure' && person.userId ? { recipientPersonKey: `user:${Number(person.userId)}@${Number(agencyId)}` } : {}),
            expectedRecipientUserIds:req.body?.expectedRecipientUserIds || null,
            numberId: req.body?.numberId || null,
            ...(appointmentSms ? { appointmentId: req.body.appointmentId, appointmentTextRecipient: req.body.appointmentTextRecipient } : {}),
            startNewConversation: method === 'sms' && !req.body?.smsThreadKey,
            attachments: attachments.length ? attachments : null,
            ...(intentContext ? { conversaSubmissionIntentId: intentContext.intentId } : {}),
            cc: req.body?.cc || null,
            bcc: req.body?.bcc || null
          },
          scheduledSendAt: when,
          queueReason: reason
        });
        // The bound direct thread is already resolved. Reserve the revision
        // before accepting a queue row; the worker consumes that row, not the
        // browser's draft ticket. Existing queued history is never replayed.
        if (req.body?.nativeDraftDispatch != null) {
          const { claimNativeDraftDispatch } = await import('./conversaNativeDraft.controller.js');
          await claimNativeDraftDispatch(req,{threadId:chatThreadId,agencyId,body});
        }
        const queued = method === 'sms' && submissionIntent ? await withConversaSendIntent(submissionIntent, enqueue,
          { database: pool, summarize: row => ({ queueId: row.id }) }) : await enqueue(null);
        return res.json({
          ok: true,
          queued: true,
          scheduled: true,
          queueId: queued.id,
          scheduledSendAt: queued.scheduled_send_at,
          undoExpiresAt: queued.scheduled_send_at,
          queueReason: reason,
          channel: method,
          person,
          threadRef: { queueId: queued.id, threadId: chatThreadId, topicId: chatTopicId }
        });
      }
    }

    if (method === 'sms') {
      if (!person.clientId && !person.contactId) {
        return res.status(400).json({ error: { message: 'SMS requires a client or contact' } });
      }
      req.body = {
        ...req.body,
        startNewConversation: !req.body?.smsThreadKey,
        clientId: person.clientId || undefined,
        contactId: person.contactId || undefined,
        body
      };
      if (appointmentSms) {
        req.appointmentText = appointmentSms.appointmentText;
        Object.assign(req.body, { numberId: appointmentSms.numberId, guardianUserId: appointmentSms.guardianUserId,
          smsThreadKey: null, startNewConversation: true });
      }
      req.conversaSendIntent = submissionIntent;
      const originalJson = res.json.bind(res);
      res.json = (payload) => {
        if (payload?.error || (res.statusCode && res.statusCode >= 400)) {
          return originalJson(payload);
        }
        return originalJson({
          ok: true,
          channel: 'sms',
          threadRef: {
            clientId: person.clientId || null,
            contactId: person.contactId || null
          },
          person,
          sms: payload
        });
      };
      return sendSmsMessage(req, res, next);
    }

    if (method === 'secure' && !person.userId) {
      const invited = await sendHubPortalInvitation({
        agencyId,
        actorUserId: req.user.id,
        personKey,
        clientId: person.clientId || req.body?.clientId || null,
        guardianUserId: person.userId || null,
        skipEmail: true
      });
      person = await prepareHubSend({
        agencyId,
        userId: req.user.id,
        personKey: invited?.personKey || personKey,
        method
      });
    }

    if (!person.userId) {
      return res.status(400).json({
        error: { message: 'Secure/internal messaging requires a user account on the recipient' }
      });
    }
    const threadId = chatThreadId || await ensureHubChatThread({
      agencyId, userId: req.user.id, otherUserId: person.userId, messageChannel: method
    });
    req.params = { ...(req.params || {}), threadId: String(threadId) };
    // Chat attachments use filePath from prior upload; strip email-style base64 payloads.
    const chatAttachments = attachments
      .map((a) => {
        if (!a || typeof a !== 'object') return null;
        if (a.filePath || a.file_path) return a;
        return null;
      })
      .filter(Boolean);
    req.body = { ...req.body, clientId: req.body?.clientId || person.clientId || null, topicId: chatTopicId, ...(method === 'secure' ? { parentMessageId: chatParentMessageId } : {}), body, attachments: chatAttachments, subject: subject || req.body?.subject || null };

    const originalJson = res.json.bind(res);
    res.json = (payload) => {
      // Do not wrap error responses as ok:true — that clears the composer and hides the failure.
      if (payload?.error || (res.statusCode && res.statusCode >= 400)) {
        return originalJson(payload);
      }
      return originalJson({
        ok: true,
        channel: method,
        threadRef: { threadId, topicId: chatTopicId },
        person,
        chat: payload
      });
    };
    return sendChatMessage(req, res, next);
  } catch (e) {
    if (e?.status) {
      if (isConversaIntentError(e) || ['RECIPIENT_AVAILABILITY_CHOICE_REQUIRED','SUPPORT_EMAIL_STALE_THREAD','SMS_NOT_SUBMITTED','SMS_PROVIDER_REJECTED','DRAFT_ACCESS_DENIED','DRAFT_REVISION_CONFLICT','DRAFT_INVALID','DRAFT_NOT_SUPPORTED','DRAFT_UNAVAILABLE'].includes(e.code)) {
        return res.status(e.status).json({ error: { message: e.message, code: e.code,
          ...(e.availability ? { availability: e.availability } : {}), ...(e.details ? { details: e.details } : {}) } });
      }
      return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.services ? { services:e.services } : {}), ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    }
    next(e);
  }
};

/**
 * GET /api/messages/hub/start-directory?agencyId=&q=
 */
export const getMessagesHubStartDirectory = async (req, res, next) => {
  try {
    const agencyIds = await resolveHubAgencyIds(req);
    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'agencyId is required (or join an agency)' } });
    }
    const q = String(req.query?.q || '').trim();
    const directory = await getStartConversationDirectory({
      agencyId: agencyIds[0],
      agencyIds,
      userId: req.user.id,
      viewerRole: req.user.role,
      q,
      perSection: parseInt(String(req.query?.perSection || '3'), 10) || 3,
      recentLimit: parseInt(String(req.query?.recentLimit || '6'), 10) || 6
    });
    await annotateManagedGroupEmailAvailability(Object.values(directory.sections || {}).flat(), req.user.id);
    res.json(directory);
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/contacts?agencyId=&q=
 */
export const getMessagesHubContacts = async (req, res, next) => {
  try {
    const agencyIds = await resolveHubAgencyIds(req);
    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'agencyId is required (or join an agency)' } });
    }
    const q = String(req.query?.q || '').trim();
    const results = await browseHubContacts({
      agencyId: agencyIds[0],
      agencyIds,
      userId: req.user.id,
      viewerRole: req.user.role,
      q,
      limit: parseInt(String(req.query?.limit || '50'), 10) || 50
    });
    await annotateManagedGroupEmailAvailability(results, req.user.id);
    res.json({ results, browse: 'contacts' });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/external-lookup?email=&phone=&agencyId=
 */
export const getMessagesHubExternalLookup = async (req, res, next) => {
  try {
    const agencyIds = await resolveHubAgencyIds(req);
    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    const result = await lookupHubExternalIdentity({
      agencyId: agencyIds[0],
      agencyIds,
      userId: req.user.id,
      email: req.query?.email || null,
      phone: req.query?.phone || null
    });
    res.json(result);
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/messages/hub/external-contact
 * Body: { agencyId, channel, email?, phone?, fullName?, clientId?, relationshipType?, linkUserId?, existingContactId? }
 */
export const postMessagesHubExternalContact = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req) || (await resolveHubAgencyIds(req))[0];
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    const out = await ensureHubExternalContact({
      agencyId,
      userId: req.user.id,
      role: req.user.role,
      channel: req.body?.channel,
      email: req.body?.email,
      phone: req.body?.phone,
      fullName: req.body?.fullName,
      clientId: req.body?.clientId,
      relationshipType: req.body?.relationshipType,
      linkUserId: req.body?.linkUserId,
      existingContactId: req.body?.existingContactId
    });
    res.status(out.created ? 201 : 200).json(out);
  } catch (e) {
    if (e?.status) {
      return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    }
    next(e);
  }
};

/**
 * POST /api/messages/hub/portal-invite
 * Body: { agencyId, personKey?, clientId?, guardianUserId? }
 */
export const postMessagesHubPortalInvite = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req) || (await resolveHubAgencyIds(req))[0];
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    const out = await sendHubPortalInvitation({
      agencyId,
      actorUserId: req.user.id,
      personKey: req.body?.personKey || null,
      clientId: req.body?.clientId || null,
      guardianUserId: req.body?.guardianUserId || req.body?.userId || null
    });
    res.json(out);
  } catch (e) {
    if (e?.status) {
      return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    }
    next(e);
  }
};

/**
 * GET /api/messages/hub/smart-reply?agencyId=&personKey=&channel=
 */
export const getMessagesHubSmartReply = async (req, res, next) => {
  try {
    const agencyIds = await resolveHubAgencyIds(req);
    if (!agencyIds.length) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    const personKey = String(req.query?.personKey || '').trim();
    if (!personKey) return res.status(400).json({ error: { message: 'personKey is required' } });
    const channel = String(req.query?.channel || req.query?.method || 'secure').toLowerCase();
    const { person, items } = await getHubPersonTimeline({
      agencyId: agencyIds[0],
      userId: req.user.id,
      personKey,
      limit: 16
    });
    if (!person) return res.status(404).json({ error: { message: 'Person not found' } });
    const recent = Array.isArray(items) ? items.filter(item => item.channel === channel && !item.meta?.secureContentHidden) : [];
    const last = recent.length ? recent[recent.length - 1] : null;
    // Only suggest replies to the other person's latest message — not after our own send,
    // and not on an empty / brand-new thread.
    if (!last || String(last.direction || '').toLowerCase() !== 'inbound') {
      return res.json({ suggestion: null, personKey, channel, reason: 'awaiting_inbound' });
    }
    const suggestion = await generateHubSmartReply({
      channel,
      personName: person.displayName,
      recentMessages: recent
    });
    res.json({ suggestion: suggestion || null, personKey, channel });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/unread?agencyId=&sort=newest|oldest&limit=
 * Unified unread feed: email conversations + chat/channel threads.
 */
export const getMessagesHubUnread = (req, res, next) => getMessagesHubFeed(req, res, next, listHubUnreadFeed);

/** Running conversation list across email, secure, internal, SMS and groups. */
export const getMessagesHubInbox = (req, res, next) => getMessagesHubFeed(req, res, next, listHubInboxFeed);

async function getMessagesHubFeed(req, res, next, listFeed) {
  try {
    const sort = String(req.query.sort || 'newest').toLowerCase() === 'oldest' ? 'oldest' : 'newest';
    const limit = Math.min(Math.max(parseInt(String(req.query.limit || '80'), 10) || 80, 1), 120);
    const loadFeed = ({ agencyId, cursor, inboxId }, includeGlobal) => listFeed({
      agencyId, userId: req.user.id, viewer: req.user, strictAgencyId: req.auricwellPreview?.agencyId || null, limit, cursor: decodeMessageFeedCursor(cursor),
      channel: String(req.query.channel || 'all'), sort, inboxId,
      claimState: req.query.claimState, includeGlobal, category: String(req.query.category || '') || null
    });
    if (req.query.agencyScopes != null) {
      const scopes = readConversaAgencyScopes(req.query.agencyScopes);
      const pages = await readConversaAgencies({ scopes, userId: req.user.id, res, previewAgencyId: req.auricwellPreview?.agencyId }, loadFeed);
      if (!res.destroyed) res.json({ pages });
      return;
    }
    const agencyId = parseAgencyId(req);
    if (!agencyId) return res.status(400).json({ error: { message: 'agencyId is required' } });
    if (req.auricwellPreview?.agencyId != null && Number(req.auricwellPreview.agencyId) !== agencyId) return res.sendStatus(403);
    res.json(await loadFeed({ agencyId, cursor: req.query.cursor, inboxId: Number(req.query.inboxId) || null },
      req.query.includeGlobal !== '0'));
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/messages/hub/people/:personKey/unread?agencyId=
 * Mark this conversation unread again so it returns to Unread.
 */
export const postMessagesHubMarkUnread = async (req, res, next) => {
  try {
    const agencyId = parseAgencyId(req);
    const personKey = decodeURIComponent(String(req.params.personKey || ''));
    const person = await resolveHubPerson({
      agencyId,
      userId: req.user.id,
      personKey
    });
    if (!person) return res.status(404).json({ error: { message: 'Person not found' } });
    const result = await markHubPersonUnread({
      agencyId,
      userId: req.user.id,
      person
    });
    res.json({ ok: true, ...result });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/messages/hub/queued?agencyId=
 * Combines hub_message_queue + scheduled email messages for this user.
 */
export const getMessagesHubQueued = async (req, res, next) => {
  try {
    if (req.query.agencyScopes != null) {
      const scopes = readConversaAgencyScopes(req.query.agencyScopes);
      const pages = await readConversaAgencies({ scopes, userId: req.user.id, res, previewAgencyId: req.auricwellPreview?.agencyId },
        ({ agencyId }) => readMessagesHubQueued(req.user.id, agencyId, { batch: true }));
      if (!res.destroyed) res.json({ pages });
      return;
    }
    const memberships = await conversaAgencyMemberships(req.user.id, req.auricwellPreview?.agencyId);
    const agencyId = parseAgencyId(req);
    const reviewAgencyIds = [...memberships].filter(id => !agencyId || id === agencyId);
    res.json(await readMessagesHubQueued(req.user.id, agencyId, { reviewAgencyIds }));
  } catch (error) {
    next(error);
  }
};

async function readMessagesHubQueued(userId, agencyId, { batch = false, reviewAgencyIds = [agencyId] } = {}) {
  const hubRows = await listHubQueuedMessages({
    userId: userId,
    agencyId: agencyId || null,
    limit: 60
  });
  const items = (hubRows || []).map((r) => ({
    id: `hubq-${r.id}`,
    queueId: Number(r.id),
    source: 'hub_queue',
    channel: r.channel,
    personKey: r.person_key,
    bodyPreview: r.channel === 'secure' ? 'Secure message — open to read' : String(r.body || '').slice(0, 200),
    subject: r.channel === 'secure' ? 'Secure message' : r.subject || null,
    scheduledSendAt: r.scheduled_send_at,
    queueReason: r.queue_reason,
    agencyId: r.agency_id
  }));

  const reviews = await listHubDeliveryReviews({ userId, agencyIds: reviewAgencyIds });
  for (const row of reviews) {
    items.push({ id: `hubq-${row.id}`, source: 'hub_queue', channel: row.channel,
      agencyId: row.agency_id, scheduledSendAt: row.scheduled_send_at, requiresDeliveryReview: true });
  }

  // Scheduled / undo-delayed emails authored by this user
  try {
    const params = [userId];
    let agencyClause = '';
    if (agencyId) {
      agencyClause = 'AND c.agency_id = ?';
      params.push(agencyId);
    }
    const [emailRows] = await pool.execute(
      `SELECT m.id AS message_id, m.conversation_id, m.body_text, m.subject,
              m.scheduled_send_at, m.undo_expires_at, c.agency_id, c.channel
       FROM communication_messages m
       JOIN communication_conversations c ON c.id = m.conversation_id
       WHERE m.author_user_id = ?
         AND m.direction = 'outbound'
         AND m.send_status = 'scheduled'
         AND COALESCE(m.is_internal_note, 0) = 0
         ${agencyClause}
       ORDER BY COALESCE(m.scheduled_send_at, m.created_at) ASC
       LIMIT 60`,
      params
    );
    for (const r of emailRows || []) {
      items.push({
        id: `email-${r.message_id}`,
        source: 'email',
        channel: 'email',
        conversationId: Number(r.conversation_id),
        messageId: Number(r.message_id),
        bodyPreview: String(r.body_text || '').slice(0, 200),
        subject: r.subject || null,
        scheduledSendAt: r.scheduled_send_at || r.undo_expires_at,
        queueReason:
          r.undo_expires_at &&
          r.scheduled_send_at &&
          Math.abs(new Date(r.scheduled_send_at) - new Date(r.undo_expires_at)) < 2000
            ? 'undo_delay'
            : 'schedule',
        agencyId: r.agency_id
      });
    }
  } catch (e) {
    if (batch) throw e;
    console.warn('[getMessagesHubQueued] email:', e?.message || e);
  }

  items.sort(
    (a, b) =>
      new Date(a.scheduledSendAt || 0).getTime() - new Date(b.scheduledSendAt || 0).getTime()
  );
  if (batch) return { items };
  const hubCount = await countHubQueuedMessages({
    userId: userId,
    agencyId: agencyId || null
  }).catch(() => hubRows?.length || 0);
  return { items, count: items.length, hubCount: hubCount + reviews.length };
}

/**
 * POST /api/messages/hub/queued/:id/undo
 * Cancels hub queue item OR email scheduled message; returns body for composer restore.
 */
export const postMessagesHubQueuedUndo = async (req, res, next) => {
  try {
    const rawId = String(req.params?.id || '');
    if (rawId.startsWith('hubq-') || /^\d+$/.test(rawId)) {
      const queueId = Number(String(rawId).replace(/^hubq-/, ''));
      const out = await cancelHubQueuedMessage({ id: queueId, userId: req.user.id });
      return res.json({ ok: true, ...out });
    }
    if (rawId.startsWith('email-') || req.body?.conversationId) {
      const messageId = Number(String(rawId).replace(/^email-/, '') || req.body?.messageId);
      const conversationId = Number(req.body?.conversationId || 0);
      if (!messageId || !conversationId) {
        return res.status(400).json({ error: { message: 'conversationId and messageId required' } });
      }
      const { undoOutboundMessage } = await import('../services/unifiedInbox.service.js');
      const out = await undoOutboundMessage(conversationId, messageId, { userId: req.user.id });
      return res.json({ ok: true, ...out, channel: 'email' });
    }
    return res.status(400).json({ error: { message: 'Unknown queued item id' } });
  } catch (e) {
    if (e?.status) return res.status(e.status).json({ error: { message: e.message, ...(String(e.code || "").startsWith("FAMILY_") ? { code:e.code, ...(e.code === "FAMILY_SHARING_ACK_REQUIRED" ? {agencyId:e.agencyId,version:e.version} : {}) } : {}) } });
    next(e);
  }
};

/**
 * Worker: deliver due hub_message_queue rows (secure/internal/sms).
 * Claims each row (queued → sending) so overlapping ticks / processes cannot double-send.
 */
export async function processHubMessageQueue({ limit = 40 } = {}) {
  const due = await listDueHubQueue({ limit });
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let needsReview = 0;

  const runWithMockRes = (handler, reqLike) =>
    new Promise((resolve, reject) => {
      const res = {
        statusCode: 200,
        payload: null,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          this.payload = payload;
          if (this.statusCode >= 400 || payload?.error) {
            reject(Object.assign(new Error(payload?.error?.message || `HTTP ${this.statusCode}`), {
              status: this.statusCode, code: payload?.error?.code, details: payload?.error?.details
            }));
          } else {
            resolve(payload);
          }
          return this;
        }
      };
      Promise.resolve(handler(reqLike, res, (err) => (err ? reject(err) : resolve(res.payload)))).catch(
        reject
      );
    });

  for (let row of due) {
    let claimed = false;
    let dispatchCompleted = false;
    try {
      claimed = await claimHubQueueRow(row.id);
      if (!claimed) {
        skipped += 1;
        continue;
      }
      row = openQueuedMessage(row);
      const payload =
        row.payload_json && typeof row.payload_json === 'string'
          ? JSON.parse(row.payload_json)
          : row.payload_json || {};
      const user = await User.findById(row.user_id);
      if (!user) throw new Error('Sender user not found');
      const appointmentSms = row.channel === 'sms' && payload.appointmentId != null
        ? await prepareAppointmentText({ user, agencyId: row.agency_id, personKey: row.person_key,
          appointmentId: payload.appointmentId, selection: payload.appointmentTextRecipient })
        : null;
      let person = appointmentSms?.person || await prepareHubSend({
        agencyId: row.agency_id,
        userId: row.user_id,
        personKey: row.channel === 'secure' ? payload.recipientPersonKey || row.person_key : row.person_key,
        method: row.channel
      });
      if (row.channel === 'sms') {
        await runWithMockRes(sendSmsMessage, {
          user,
          conversaQueueDispatchId: row.id,
          conversaQueueDispatchAgencyId: row.agency_id,
          appointmentText: appointmentSms?.appointmentText,
          body: {
            clientId: person.clientId || undefined,
            contactId: person.contactId || undefined,
            body: row.body, smsThreadKey: appointmentSms ? null : payload.smsThreadKey || null,
            numberId: appointmentSms?.numberId || payload.numberId || null,
            guardianUserId: appointmentSms?.guardianUserId ?? null,
            startNewConversation: Boolean(appointmentSms) || payload.startNewConversation === true
          }
        });
      } else if (row.channel === 'secure' || row.channel === 'internal') {
        if (row.channel === 'secure' && !person.userId) {
          const selectedKey = parsePersonKey(row.person_key);
          if (selectedKey?.type === 'client' || person.kinds?.includes('client') || person.sharedSecureAvailable === true) {
            const selectedClientId = Number(person.clientId || (selectedKey?.type === 'client' ? selectedKey.id : null));
            if (payload.clientId && Number(payload.clientId) !== selectedClientId) throw Object.assign(new Error('Queued secure message belongs to a different client'), { status: 403 });
            const target = await resolveHubClientSecureRecipient({ clientId: selectedClientId, agencyId: row.agency_id, actorUserId: row.user_id, serviceId: payload.serviceId || null });
            person = { ...(await prepareHubSend({ agencyId: row.agency_id, userId: row.user_id, personKey: target.personKey, method: row.channel })), clientId: selectedClientId };
            payload.clientId = selectedClientId;
          } else {
            const invited = await sendHubPortalInvitation({ agencyId: row.agency_id, actorUserId: row.user_id, personKey: row.person_key, skipEmail: true });
            person = await prepareHubSend({ agencyId: row.agency_id, userId: row.user_id, personKey: invited?.personKey || row.person_key, method: row.channel });
          }
        }
        if (!person.userId) throw new Error('Recipient has no user account');
        const sharedClientId = row.channel === 'secure' ? await resolveClientForSecureRecipients({ agencyId: row.agency_id, actorUserId: row.user_id, recipientUserId: person.userId, clientId: payload.clientId || person.clientId }) : null;
        let shared = null;
        if(row.channel==='secure' && sharedClientId){
          const {familySharedConversations}=await import('../services/familySharedConversations.service.js');
          if(!payload.threadId)throw Object.assign(new Error('Review this queued family communication and its recipients before sending.'),{status:409,code:'FAMILY_SHARED_THREAD_REQUIRED'});
          shared=await familySharedConversations.requireAccess(row.user_id,Number(payload.threadId),{forSend:true});
          if(!shared||Number(shared.clientId)!==Number(sharedClientId)||Number(shared.agencyId)!==Number(row.agency_id))throw Object.assign(new Error('The queued family conversation no longer matches its reviewed audience.'),{status:409,code:'FAMILY_SHARED_AUDIENCE_CHANGED'});
          shared={...shared,threadId:Number(payload.threadId)};
        }
        if (shared && !shared.audienceUserIds.includes(Number(person.userId))) throw new Error('Recipient no longer has access to this client conversation');
        let boundDraftThreadId = null;
        if(payload.nativeDraftBoundRecipientUserId != null){
          const { resolveHubNativeDraftTarget } = await import('../services/conversaNativeDraft.service.js');
          const { requireCurrentChatThreadAccess } = await import('../services/chatResourceAccess.service.js');
          const target = await resolveHubNativeDraftTarget({db:pool,authorizeThread:requireCurrentChatThreadAccess,actor:user,person,agencyId:row.agency_id});
          if(row.channel!=='internal'||!target||target.threadId!==Number(payload.threadId)||target.recipientId!==Number(payload.nativeDraftBoundRecipientUserId))throw Object.assign(new Error('The queued draft no longer matches its reviewed direct conversation. Do not resend.'),{status:409,code:'CONVERSA_SEND_REVIEW_REQUIRED'});
          boundDraftThreadId=target.threadId;
        }
        const threadId = boundDraftThreadId || shared?.threadId || await findExistingTopicThread({ userId: row.user_id, otherUserId: person.userId, topicId: payload.topicId, threadId: payload.threadId, agencyId: row.agency_id, messageChannel: row.channel }) || await ensureHubChatThread({
          agencyId: row.agency_id,
          userId: row.user_id,
          otherUserId: person.userId, messageChannel: row.channel
        });
        await assertChatChannel(threadId, row.channel);
        const chatAttachments = Array.isArray(payload.attachments)
          ? payload.attachments.filter((a) => a && (a.filePath || a.file_path))
          : [];
        await runWithMockRes(sendChatMessage, {
          user,
          params: { threadId: String(threadId) },
          trustedLegacyQueuedSubject: row.channel === 'secure' && payload.secureSubjectRequired !== true && row.subject == null,
          body: { method: row.channel, clientId: payload.clientId || person.clientId || null, body: row.body || '', attachments: chatAttachments, subject: row.subject || null, topicId: payload.topicId || null, parentMessageId: payload.parentMessageId || null,expectedRecipientUserIds:payload.expectedRecipientUserIds || null }
        });
      } else {
        throw new Error(`Unsupported queue channel: ${row.channel}`);
      }
      dispatchCompleted = true;
      // Retry the queue-completion write only, not the dispatch itself.
      try { await markHubQueueSent(row.id); }
      catch { await markHubQueueSent(row.id); }
      sent += 1;
    } catch (e) {
      const review = dispatchCompleted || isClinicalSmsReviewError(e) || ['CONVERSA_INTENT_CONFLICT','CONVERSA_SEND_REVIEW_REQUIRED','CONVERSA_SEND_ALREADY_RECORDED'].includes(e?.code);
      const reason = dispatchCompleted
        ? 'Message accepted or saved; queue completion needs review. Do not resend.'
        : isClinicalSmsReviewError(e) ? e.message : e?.message || 'send failed';
      console.warn('[processHubMessageQueue]', row.id, review ? 'delivery_review_required' : (e?.code || 'send_failed'));
      if (claimed) await markHubQueueFailed(row.id, reason, { requiresReview: review }).catch(() => {});
      if (review) needsReview += 1; else failed += 1;
    }
  }
  return { sent, failed, skipped, needsReview, checked: due.length };
}
