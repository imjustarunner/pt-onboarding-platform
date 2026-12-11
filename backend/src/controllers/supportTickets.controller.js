import { captureReadEpoch, requireBodyReceiptEpoch } from '../services/conversaReadEpoch.service.js';
import { supportTicketReplyRole } from '../services/supportTicketEmail.service.js';
import { conversaAgencyMemberships, readConversaAgencies, readConversaAgencyScopes } from '../services/conversaAgencyReads.service.js';
import {listAgencyForwardProviders,forwardTicketToProviderInboxes,ticketForwardHistory} from '../services/ticketForwarding.service.js';
import { supportsTicketEmailReply } from '../services/supportTicketEmailPolicy.js';
import { listTicketEmailReceipts, ticketEmailPreview, previewTicketReply } from '../services/ticketEmailReceipts.service.js';
import { listEligibleTicketAssignees, ticketAssignmentHistory, setTicketAssignment } from '../services/ticketAssignment.service.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import {persistSupportTicketAttachment} from '../services/supportTicketUploads.service.js';
import { ticketAttachmentType } from '../utils/ticketAttachmentType.js';
import { canAccessCredentialing, appendCredentialingTicketVisibility } from '../services/credentialingAccess.service.js';
import { canAccessPeopleOperations, appendPeopleOperationsTicketVisibility, peopleOperationsRecipients } from '../services/peopleOperationsAccess.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { ticketDepartmentKeys, canWorkDepartmentTicket, appendDepartmentTicketVisibility } from '../services/supportTicketDepartmentAccess.service.js';
import { sharedPlatformSupportVisibilitySql } from '../services/sharedSupportEmailAccess.service.js';
import { listUserDepartmentalGroupKeys } from '../services/departmentalGroupAccess.service.js';
import { sendSupportTicketEmailReply, listSupportTicketSenderOptions, listTicketEmailDeliveryMetadata, resolveSupportTicketEmailThread } from '../services/supportTicketEmail.service.js';
import { generateSupportEmailDraft } from '../services/supportEmailDraft.service.js';
import { loadSchoolSupportDraftGrounding, schoolSupportRecordReply, validateSchoolSupportReply } from '../services/schoolSupportDraftGrounding.service.js';
import { loadLinkedSupportClientDraftFacts } from '../services/supportTicketEmailInbound.service.js';
import { recordDraftSnapshot } from '../services/supportReplyReview.service.js';
import { assignTechnologyTicket } from '../services/technologySupport.service.js';
import { closeTicketWithoutReply } from '../services/closeTicketWithoutReply.service.js';
import { sendTicketAssignmentEmail } from '../services/ticketAssignmentEmail.service.js';
import { ticketMailVisibilitySql } from '../services/messageInboxPolicy.js';
import {sendWebsiteTicketReply} from '../services/publicWebsiteTicketReply.service.js';
import pool from '../config/database.js';
import { normalizeTicketQueueSort, ticketActivitySql, ticketQueueOrderSql } from '../utils/supportTicketQueueSort.js';
import {canWorkPlotlineSupport} from '../services/plotlineSupportAccess.service.js';
import {PLOTLINE_SUPPORT_SOURCE} from '../utils/plotlineSupport.js';
import { markSupportTicketReadOrdered, ticketUnreadSql } from '../services/supportTicketRead.service.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import OrganizationAffiliation from '../models/OrganizationAffiliation.model.js';
import AgencySchool from '../models/AgencySchool.model.js';
import Notification from '../models/Notification.model.js';
import Client from '../models/Client.model.js';
import ClientNotes from '../models/ClientNotes.model.js';
import ClientSchoolStaffRoiAccess from '../models/ClientSchoolStaffRoiAccess.model.js';
import { schoolStaffCanSeeCollaborationItem } from '../utils/schoolStaffCollaborationWindow.js';
import { callGeminiText } from '../services/geminiText.service.js';
import { sendNotificationEmail, sendEmailFromIdentity } from '../services/unifiedEmail/unifiedEmailSender.service.js';
import EmailSenderIdentity from '../models/EmailSenderIdentity.model.js';
import NotificationGatekeeperService from '../services/notificationGatekeeper.service.js';
import { isCategoryEnabledForUser } from '../services/notificationDispatcher.service.js';
import {
  isSupervisorActor,
  supervisorHasSuperviseeInSchool,
  supervisorCanAccessClientInOrg
} from '../utils/supervisorSchoolAccess.js';
import { supportTicketSourceLabel } from '../constants/supportTicketSources.js';
import {
  decryptTicketMessageRow,
  decryptTicketRow,
  prepareEncryptedTicketText,
  ticketDisplayStatus
} from '../utils/supportTicketCrypto.js';
import { allowedTopicsForCreatorRole, normalizeTicketTopic } from '../utils/ticketTopics.js';
import { appendSupportTicketKindFilter } from '../utils/supportTicketKindFilter.js';
import {
  listTicketActionItems,
  approveAndExecuteTicketAction,
  rejectTicketAction,
  suggestActionsForTicket,
  ensurePacketUploadActionsForTicket
} from '../services/unifiedEmail/ticketActionSuggestion.service.js';
import {
  ingestTicketAttachmentsFromGmail,
  listTicketAttachments,
  getTicketAttachmentRow,
  readTicketAttachmentBuffer
} from '../services/unifiedEmail/ticketInboundAttachments.service.js';
import {
  buildReplyLibraryPromptBlock,
  inferIntentFromTicket,
  matchReplyLibraryForTicket,
  promoteTicketAnswerToLibrary,
  recordReplyLibraryUsage,
  summarizeLibrarySources
} from '../services/schoolSupportReplyLibrary.service.js';
import {
  buildAgencyPromptGuardrailsBlock,
  createProposalFromEditedAnswer,
  createPromptNoteFromRejection,
  listActivePromptNotes
} from '../services/schoolSupportReplyLearning.service.js';
import { buildManualDraftSources, parseDraftSourcesFromTicket, parseMetadataJson } from '../utils/schoolSupportDraftSources.shared.js';
import { persistTicketDraftSources } from '../services/schoolSupportDraftSources.service.js';
import {
  buildAndPersistResponsePlanForTicket,
  dismissResponsePlanForTicket,
  getResponsePlanForTicket
} from '../services/schoolSupportResponsePlan.service.js';

async function hasSupportTicketMessagesTable() {
  try {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_ticket_messages'"
    );
    return Number(rows?.[0]?.cnt || 0) > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketMessagesSoftDeleteColumns() {
  try {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_ticket_messages' AND COLUMN_NAME = 'is_deleted'"
    );
    return Number(rows?.[0]?.cnt || 0) > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketsCloseOnReadColumn() {
  try {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND COLUMN_NAME = 'close_on_read'"
    );
    return Number(rows?.[0]?.cnt || 0) > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketEncryptionColumns() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_ticket_messages' AND COLUMN_NAME = 'body_ciphertext'
       LIMIT 1`
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketPriorityColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND COLUMN_NAME = 'priority'
       LIMIT 1`
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketTargetScopeColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND COLUMN_NAME = 'target_scope'
       LIMIT 1`
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketTopicColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND COLUMN_NAME = 'topic'
       LIMIT 1`
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

async function hasSupportTicketPlatformHelpColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND COLUMN_NAME = 'requests_platform_help'
       LIMIT 1`
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

/**
 * Specialized topics are visible to admins + users with the matching responsibility flag
 * for that ticket's agency. General is visible to all queue collaborators in scope.
 */
async function applyTopicAudienceVisibility({ req, where, params, topicFilter = null }) {
  if (!(await canWorkPlotlineSupport(req.user.id))) {
    where.push("COALESCE(t.created_by_source_key,'')<>?"); params.push(PLOTLINE_SUPPORT_SOURCE);
  }
  await appendCredentialingTicketVisibility(req.user, where, params);

  await appendDepartmentTicketVisibility({ userId: req.user.id, where, params, requireDepartment: !isAgencyAdminUser(req) && req.user?.role !== 'school_staff' });
  if (!(await hasSupportTicketTopicColumn())) return;
  await appendPeopleOperationsTicketVisibility(req.user.id, where, params);

  const filter = topicFilter ? normalizeTicketTopic(topicFilter) : null;
  if (filter) {
    where.push(`LOWER(COALESCE(t.topic, 'general')) = ?`);
    params.push(filter);
  }

  const role = String(req.user?.role || '').toLowerCase();
  // Department-only collaborators were scoped to their permitted email queues above.
  if (!isAgencyAdminUser(req) && role !== 'school_staff') return;
  // Queue collaborators can see every topic (including billing). Responsibility flags
  // make specialized tickets more obvious/sortable — they do not hide them.
  if (
    role === 'super_admin'
    || role === 'admin'
    || role === 'support'
    || role === 'staff'
    || role === 'clinical_practice_assistant'
    || role === 'provider_plus'
  ) return;

  const uid = Number(req.user?.id || 0);
  if (!uid) {
    where.push(`LOWER(COALESCE(t.topic, 'general')) = 'general'`);
    return;
  }

  const [billingIds, payrollIds, credIds] = await Promise.all([
    User.listBillingAgencyIds(uid),
    User.listPayrollAgencyIds(uid),
    User.listCredentialingAgencyIds(uid)
  ]);

  // Creators/claimants always see their own tickets; specialized topics need flags.
  const parts = [
    `LOWER(COALESCE(t.topic, 'general')) = 'general'`,
    `t.created_by_user_id = ?`,
    `t.claimed_by_user_id = ?`
  ];
  params.push(uid, uid);
  if ((billingIds || []).length) {
    parts.push(
      `(LOWER(COALESCE(t.topic, '')) = 'billing' AND t.agency_id IN (${billingIds.map(() => '?').join(',')}))`
    );
    params.push(...billingIds.map((n) => Number(n)));
  }
  if ((payrollIds || []).length) {
    parts.push(
      `(LOWER(COALESCE(t.topic, '')) = 'payroll' AND t.agency_id IN (${payrollIds.map(() => '?').join(',')}))`
    );
    params.push(...payrollIds.map((n) => Number(n)));
  }
  if ((credIds || []).length) {
    parts.push(
      `(LOWER(COALESCE(t.topic, '')) = 'credentialing' AND t.agency_id IN (${credIds.map(() => '?').join(',')}))`
    );
    params.push(...credIds.map((n) => Number(n)));
  }
  where.push(`(${parts.join(' OR ')})`);
}

/** Specialized topics: admin always; others need matching responsibility flag (or be creator/claimant). */
async function peopleOperationsWorkAccess(req, agencyId) {
  req.peopleOperationsTicketGrants ||= new Map();
  const key = `${Number(req.user.id)}:${Number(agencyId)}`;
  if (!req.peopleOperationsTicketGrants.has(key)) req.peopleOperationsTicketGrants.set(key, canAccessPeopleOperations(req.user.id, Number(agencyId)));
  return req.peopleOperationsTicketGrants.get(key);
}

async function peopleOperationsRequesterOnly(req, ticket) {
  return String(ticket?.topic || '').toLowerCase() === 'people_operations'
    && !await peopleOperationsWorkAccess(req, ticket.agency_id);
}

async function actorCanAccessTicketTopic(req, ticket, { work = false } = {}) {
  if (ticket?.created_by_source_key === PLOTLINE_SUPPORT_SOURCE) return canWorkPlotlineSupport(req.user.id);
  if (String(ticket?.topic || '').toLowerCase() === 'credentialing') return canAccessCredentialing(req.user, ticket.agency_id);
  if (String(ticket?.topic || '').toLowerCase() === 'people_operations') {
    return (!work && Number(ticket.created_by_user_id) === Number(req.user.id))
      || peopleOperationsWorkAccess(req, ticket.agency_id);
  }
  if (req.user?.role === 'school_staff' && Number(ticket?.created_by_user_id) === Number(req.user.id) && Number(ticket?.school_organization_id)) return true;
  if ((await ticketDepartmentKeys(ticket)).length) return canWorkDepartmentTicket({ ticket, userId: req.user.id });
  const role = String(req.user?.role || '').toLowerCase();
  if (
    role === 'super_admin'
    || role === 'admin'
    || role === 'support'
    || role === 'staff'
    || role === 'clinical_practice_assistant'
    || role === 'provider_plus'
  ) return true;
  const uid = Number(req.user?.id || 0);
  if (!uid) return false;
  if (Number(ticket?.created_by_user_id || 0) === uid) return true;
  if (Number(ticket?.claimed_by_user_id || 0) === uid) return true;
  if (!(await hasSupportTicketTopicColumn())) return true;

  const topic = normalizeTicketTopic(ticket?.topic);
  if (topic === 'general') return true;

  const aid = Number(ticket?.agency_id || 0);
  if (!aid) return false;

  if (topic === 'billing') {
    const ids = await User.listBillingAgencyIds(uid);
    return (ids || []).map(Number).includes(aid);
  }
  if (topic === 'payroll') {
    const ids = await User.listPayrollAgencyIds(uid);
    return (ids || []).map(Number).includes(aid);
  }
  if (topic === 'credentialing') {
    const ids = await User.listCredentialingAgencyIds(uid);
    return (ids || []).map(Number).includes(aid);
  }
  return true;
}

async function userHasPlatformSupport(userId) {
  const uid = Number(userId || 0);
  if (!uid) return false;
  try {
    const [rows] = await pool.execute(
      `SELECT has_platform_support FROM users WHERE id = ? LIMIT 1`,
      [uid]
    );
    const v = rows?.[0]?.has_platform_support;
    return v === 1 || v === true || v === '1';
  } catch {
    return false;
  }
}

async function actorCanAccessPlatformSupportQueue(req) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin') return true;
  return userHasPlatformSupport(req.user?.id);
}

async function hasSupportTicketMessageInternalColumn() {
  try {
    const [rows] = await pool.execute(
      `SELECT 1 FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_ticket_messages' AND COLUMN_NAME = 'is_internal'
       LIMIT 1`
    );
    return (rows || []).length > 0;
  } catch {
    return false;
  }
}

function enrichTicketForClient(ticket, { requesterOnly = false } = {}) {
  if (!ticket) return ticket;
  const decrypted = decryptTicketRow(ticket);
  if (requesterOnly && decrypted) {
    for (const key of Object.keys(decrypted)) if (/^(ai_|draft_)/.test(key)) delete decrypted[key];
  }
  return {
    ...decrypted,
    display_status: ticketDisplayStatus(decrypted),
    closed_reason: decrypted.status==='closed' && /^Closed and forwarded by /.test(decrypted.answer||'') ? 'forwarded' : null,
    priority: decrypted.priority || 'medium',
    draft_sources: requesterOnly ? [] : parseDraftSourcesFromTicket(decrypted)
  };
}

async function ticketForViewer(req, ticket) {
  if (!ticket) return ticket;
  const requesterOnly = await peopleOperationsRequesterOnly(req, ticket);
  const result = enrichTicketForClient(ticket, { requesterOnly });
  if (String(ticket.topic || '').toLowerCase()==='people_operations') result.people_operations_can_work = !requesterOnly;
  return result;
}

async function insertTicketMessageRow({
  ticketId,
  parentId,
  authorUserId,
  authorRole,
  body,
  isInternal = false,
  requireEncryption = false
}) {
  const hasEnc = await hasSupportTicketEncryptionColumns();
  const hasInternal = await hasSupportTicketMessageInternalColumn();
  const enc = hasEnc ? prepareEncryptedTicketText(body) : { plain: body, ciphertext: null, iv: null, authTag: null, keyId: null };

  if (requireEncryption && !enc.encrypted) throw Object.assign(new Error('Secure message encryption is unavailable.'), {status:503});

  if (hasEnc && hasInternal) {
    await pool.execute(
      `INSERT INTO support_ticket_messages
         (ticket_id, parent_message_id, author_user_id, author_role, body, is_internal,
          body_ciphertext, body_iv, body_auth_tag, encryption_key_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ticketId,
        parentId,
        authorUserId,
        authorRole,
        enc.plain,
        isInternal ? 1 : 0,
        enc.ciphertext,
        enc.iv,
        enc.authTag,
        enc.keyId
      ]
    );
    return;
  }
  if (hasEnc) {
    await pool.execute(
      `INSERT INTO support_ticket_messages
         (ticket_id, parent_message_id, author_user_id, author_role, body,
          body_ciphertext, body_iv, body_auth_tag, encryption_key_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [ticketId, parentId, authorUserId, authorRole, enc.plain, enc.ciphertext, enc.iv, enc.authTag, enc.keyId]
    );
    return;
  }
  if (hasInternal) {
    await pool.execute(
      `INSERT INTO support_ticket_messages (ticket_id, parent_message_id, author_user_id, author_role, body, is_internal)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [ticketId, parentId, authorUserId, authorRole, body, isInternal ? 1 : 0]
    );
    return;
  }
  await pool.execute(
    `INSERT INTO support_ticket_messages (ticket_id, parent_message_id, author_user_id, author_role, body)
     VALUES (?, ?, ?, ?, ?)`,
    [ticketId, parentId, authorUserId, authorRole, body]
  );
}

async function maybeGenerateGeminiSummary({ question, answer }) {
  const prompt = [
    'Summarize this question and answer in 1-3 sentences.',
    'Do NOT include any client identifiers, initials, or PHI.',
    '',
    'Question:',
    String(question || '').trim(),
    '',
    'Answer:',
    String(answer || '').trim()
  ].join('\n');
  try {
    const { text } = await callGeminiText({ prompt, temperature: 0.2, maxOutputTokens: 400 });
    const cleaned = String(text || '').trim();
    return cleaned ? cleaned.slice(0, 900) : null;
  } catch {
    return null;
  }
}

async function resolveActiveAgencyIdForOrg(orgId) {
  return (
    (await OrganizationAffiliation.getActiveAgencyIdForOrganization(orgId)) ||
    (await AgencySchool.getActiveAgencyIdForSchool(orgId)) ||
    null
  );
}

async function ensureOrgAccess(req, schoolOrganizationId) {
  const sid = parseInt(schoolOrganizationId, 10);
  if (!sid) return { ok: false, status: 400, message: 'Invalid schoolOrganizationId' };

  const org = await Agency.findById(sid);
  if (!org) return { ok: false, status: 404, message: 'Organization not found' };

  if (req.user?.role !== 'super_admin') {
    // Platform support team may work tickets filed from any tenant.
    if (await userHasPlatformSupport(req.user?.id)) {
      return { ok: true, org, schoolOrganizationId: sid, platformSupport: true };
    }
    const orgs = await User.getAgencies(req.user.id);
    const hasDirect = (orgs || []).some((o) => parseInt(o.id, 10) === sid);
    if (!hasDirect) {
      const role = String(req.user?.role || '').toLowerCase();
      const hasSupervisorCapability = await isSupervisorActor({ userId: req.user?.id, role, user: req.user });
      if (hasSupervisorCapability) {
        const canSupervisorAccess = await supervisorHasSuperviseeInSchool(req.user?.id, sid);
        if (canSupervisorAccess) return { ok: true, org, schoolOrganizationId: sid, supervisorLimited: true };
      }
      const canUseAgencyAffiliation = role === 'admin' || role === 'support' || role === 'staff' || role === 'supervisor' || role === 'clinical_practice_assistant' || role === 'provider_plus' || role === 'provider';
      if (!canUseAgencyAffiliation) return { ok: false, status: 403, message: 'Access denied' };
      const activeAgencyId = await resolveActiveAgencyIdForOrg(sid);
      const hasAgency = activeAgencyId
        ? (orgs || []).some((o) => parseInt(o.id, 10) === parseInt(activeAgencyId, 10))
        : false;
      if (!hasAgency) return { ok: false, status: 403, message: 'Access denied' };
    }
  }

  return { ok: true, org, schoolOrganizationId: sid };
}

async function actorCanUseDepartmentTickets(req) {
  if (!req.departmentTicketAccess) req.departmentTicketAccess = (async () => {
    const agencies = await User.getAgencies(req.user.id);
    for (const agency of agencies || []) {
      if ((await listUserDepartmentalGroupKeys({ agencyId: agency.id, userId: req.user.id })).length) return true;
    }
    return false;
  })();
  return req.departmentTicketAccess;
}

async function ensureTicketScopeAccess(req, ticket, { work = true } = {}) {
  const access = ticket.school_organization_id
    ? await ensureOrgAccess(req, ticket.school_organization_id)
    : await ensureAgencyAccess(req, ticket.agency_id);
  if (!access.ok) return access;
  if (!(await actorCanAccessTicketTopic(req, ticket, { work }))) return { ok: false, status: 403, message: 'This ticket is routed to a different audience' };
  return access;
}

async function ensureAgencyAccess(req, agencyId) {
  const aid = parseInt(agencyId, 10);
  if (!aid) return { ok: false, status: 400, message: 'Invalid agencyId' };

  const agency = await Agency.findById(aid);
  if (!agency) return { ok: false, status: 404, message: 'Agency not found' };

  if (req.user?.role !== 'super_admin') {
    const agencies = await User.getAgencies(req.user.id);
    const hasAccess = (agencies || []).some((a) => parseInt(a.id, 10) === aid);
    if (!hasAccess) return { ok: false, status: 403, message: 'Access denied' };
  }

  return { ok: true, agency, agencyId: aid };
}

async function ensureClientInOrg({ clientId, schoolOrganizationId }) {
  const cid = parseInt(clientId, 10);
  const sid = parseInt(schoolOrganizationId, 10);
  if (!cid) return { ok: false, status: 400, message: 'Invalid clientId' };
  if (!sid) return { ok: false, status: 400, message: 'Invalid schoolOrganizationId' };

  const [cRows] = await pool.execute(
    `SELECT id, organization_id, status
     FROM clients
     WHERE id = ?
     LIMIT 1`,
    [cid]
  );
  const c = cRows?.[0] || null;
  if (!c) return { ok: false, status: 404, message: 'Client not found' };
  if (String(c.status || '').toUpperCase() === 'ARCHIVED') {
    return { ok: false, status: 409, message: 'Client is archived' };
  }

  // Prefer multi-org assignment table if present; fall back to legacy clients.organization_id.
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM client_organization_assignments
       WHERE client_id = ?
         AND organization_id = ?
         AND is_active = TRUE
       LIMIT 1`,
      [cid, sid]
    );
    if (rows?.[0]) return { ok: true, clientId: cid };
    return { ok: false, status: 403, message: 'Client is not assigned to this organization' };
  } catch (e) {
    const msg = String(e?.message || '');
    const missing =
      msg.includes("doesn't exist") ||
      msg.includes('ER_NO_SUCH_TABLE') ||
      msg.includes('Unknown column') ||
      msg.includes('ER_BAD_FIELD_ERROR');
    if (!missing) throw e;
    // Legacy fallback
    if (parseInt(c.organization_id, 10) === sid) return { ok: true, clientId: cid };
    return { ok: false, status: 403, message: 'Client is not assigned to this organization' };
  }
}

async function listSchoolStaffRecipients({ schoolOrganizationId }) {
  const sid = parseInt(schoolOrganizationId, 10);
  if (!sid) return [];
  const [rows] = await pool.execute(
    `SELECT u.id, u.email, u.work_email, u.first_name, u.last_name, u.role
     FROM users u
     JOIN user_agencies ua ON ua.user_id = u.id
     WHERE ua.agency_id = ?
       AND LOWER(COALESCE(u.role, '')) = 'school_staff'
       AND (u.is_archived = FALSE OR u.is_archived IS NULL)
       AND UPPER(COALESCE(u.status, '')) <> 'ARCHIVED'`,
    [sid]
  );
  return rows || [];
}

/** Own school contact tickets notify their creator; client collaboration keeps its established audience. */
export async function schoolTicketReplyRecipients(ticket) {
  if(ticket.client_id)return listSchoolStaffRecipients({schoolOrganizationId:ticket.school_organization_id});
  const schoolId=Number(ticket.school_organization_id),creatorId=Number(ticket.created_by_user_id);
  if(!schoolId||!creatorId||Number(await resolveActiveAgencyIdForOrg(schoolId))!==Number(ticket.agency_id))return [];
  const creator=await User.findById(creatorId),memberships=await User.getAgencies(creatorId);
  if(!creator||String(creator.role||'').toLowerCase()!=='school_staff'||creator.is_archived||String(creator.status||'').toUpperCase()==='ARCHIVED'||creator.is_active===0||!(memberships||[]).some(row=>Number(row.id)===schoolId))return [];
  return [creator];
}

async function listAgencySupportRecipients({ agencyId, topic = 'general' }) {
  const aid = parseInt(agencyId, 10);
  if (!aid) return [];
  const t = normalizeTicketTopic(topic);
  if (t === 'people_operations') return peopleOperationsRecipients(aid);
  // Always include admins. For specialized topics, also include flagged responsibility holders.
  let flagSql = '';
  if (t === 'billing') flagSql = ' OR COALESCE(ua.has_billing_access, 0) = 1';
  else if (t === 'payroll') flagSql = ' OR COALESCE(ua.has_payroll_access, 0) = 1';
  else if (t === 'credentialing') flagSql = ' OR COALESCE(ua.can_manage_credentialing, 0) = 1';

  const [rows] = await pool.execute(
    `SELECT u.id, u.email, u.work_email, u.first_name, u.last_name, u.role,
            COALESCE(ua.has_billing_access, 0) AS has_billing_access,
            COALESCE(ua.has_payroll_access, 0) AS has_payroll_access,
            COALESCE(ua.can_manage_credentialing, 0) AS can_manage_credentialing
     FROM users u
     JOIN user_agencies ua ON ua.user_id = u.id
     WHERE ua.agency_id = ?
       AND (u.is_archived = FALSE OR u.is_archived IS NULL)
       AND UPPER(COALESCE(u.status, '')) <> 'ARCHIVED'
       AND (
         LOWER(COALESCE(u.role, '')) = 'admin'
         OR LOWER(COALESCE(u.role, '')) = 'super_admin'
         ${
           t === 'general'
             ? `OR LOWER(COALESCE(u.role, '')) IN ('support','staff','clinical_practice_assistant','provider_plus')`
             : flagSql
         }
       )`,
    [aid]
  );
  return rows || [];
}

const isAgencyAdminUser = (req) => {
  const r = String(req.user?.role || '').toLowerCase();
  return r === 'admin' || r === 'super_admin' || r === 'support' || r === 'staff' || r === 'clinical_practice_assistant' || r === 'provider_plus';
};

const isTicketQueueCollaboratorRole = (role) => {
  const r = String(role || '').toLowerCase().trim();
  return r === 'admin' || r === 'super_admin' || r === 'support';
};

const normalizeEmail = (value) => {
  const out = String(value || '').trim().toLowerCase();
  return out.includes('@') ? out : '';
};

async function isSchedulerForSchool({ userId, schoolOrganizationId, userEmail = null }) {
  const sid = Number(schoolOrganizationId || 0);
  if (!userId || !sid) return false;
  const user = await User.findById(userId);
  const emails = new Set([
    normalizeEmail(userEmail),
    normalizeEmail(user?.email),
    normalizeEmail(user?.work_email),
    normalizeEmail(user?.username),
    normalizeEmail(user?.personal_email)
  ].filter(Boolean));
  if (!emails.size) return false;
  const placeholders = Array.from(emails).map(() => '?').join(',');
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM school_contacts
       WHERE school_organization_id = ?
         AND LOWER(TRIM(email)) IN (${placeholders})
         AND is_scheduler = 1
       LIMIT 1`,
      [sid, ...Array.from(emails)]
    );
    return !!rows?.[0];
  } catch (err) {
    if (err?.code === 'ER_BAD_FIELD_ERROR' || err?.code === 'ER_NO_SUCH_TABLE') return false;
    throw err;
  }
}

async function isSchedulerForAnySchool({ userId, userEmail = null }) {
  if (!userId) return false;
  const user = await User.findById(userId);
  const emails = new Set([
    normalizeEmail(userEmail),
    normalizeEmail(user?.email),
    normalizeEmail(user?.work_email),
    normalizeEmail(user?.username),
    normalizeEmail(user?.personal_email)
  ].filter(Boolean));
  if (!emails.size) return false;
  const placeholders = Array.from(emails).map(() => '?').join(',');
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM school_contacts
       WHERE LOWER(TRIM(email)) IN (${placeholders})
         AND is_scheduler = 1
       LIMIT 1`,
      [...Array.from(emails)]
    );
    return !!rows?.[0];
  } catch (err) {
    if (err?.code === 'ER_BAD_FIELD_ERROR' || err?.code === 'ER_NO_SUCH_TABLE') return false;
    throw err;
  }
}

const canManageTicketAssignments = (req) => isTicketQueueCollaboratorRole(req.user?.role);

const formatUserDisplayName = (user, fallback = 'Someone') => {
  const first = String(user?.first_name || '').trim();
  const last = String(user?.last_name || '').trim();
  const full = [first, last].filter(Boolean).join(' ').trim();
  if (full) return full;
  const email = String(user?.email || user?.work_email || '').trim();
  if (email) return email;
  return fallback;
};

async function userCanAccessTicketOrgScope({ userId, role, schoolOrganizationId, agencyId }) {
  if (!userId) return false;
  const roleNorm = String(role || '').toLowerCase().trim();
  if (roleNorm === 'super_admin') return true;
  if (await userHasPlatformSupport(userId)) return true;

  const orgs = await User.getAgencies(userId);
  const orgIds = (orgs || [])
    .map((o) => parseInt(o?.id, 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (orgIds.length === 0) return false;

  const schoolOrgIdNum = parseInt(schoolOrganizationId, 10);
  if (schoolOrgIdNum && orgIds.includes(schoolOrgIdNum)) return true;

  const ticketAgencyId = agencyId ? parseInt(agencyId, 10) : null;
  if (ticketAgencyId && orgIds.includes(ticketAgencyId)) return true;

  if (schoolOrgIdNum) {
    const parentAgencyId = await resolveActiveAgencyIdForOrg(schoolOrgIdNum);
    if (parentAgencyId && orgIds.includes(parseInt(parentAgencyId, 10))) return true;
  }

  return false;
}

async function createSupportTicketAssignmentNotification({ ticket, assigneeUser, assignedByUserId, assignedByUser }) {
  try {
    const assigneeId = Number(assigneeUser?.id || 0);
    const actorId = Number(assignedByUserId || 0);
    if (!assigneeId || !actorId) return;
    try {
      const email = await sendTicketAssignmentEmail({ ticketId: ticket.id });
      if (email.sent || email.status === 'queued' || email.status === 'sending') return;
    } catch {
      // Preserve the in-app fallback when assignment mail cannot be confirmed.
    }
    if (assigneeId === actorId) return;

    let actor = assignedByUser || null;
    if (!actor || !actor.first_name) {
      try {
        actor = await User.findById(actorId);
      } catch {
        actor = assignedByUser || null;
      }
    }
    const actorName = formatUserDisplayName(actor, `User #${actorId}`);
    const subject = String(ticket?.subject || '').trim();
    const subjectPart = subject ? ` (${subject.slice(0, 120)})` : '';
    const ticketLabel = `#${ticket?.id || '—'}${subjectPart}`;
    const agencyId = ticket?.agency_id
      ? parseInt(ticket.agency_id, 10)
      : await resolveActiveAgencyIdForOrg(ticket?.school_organization_id);

    await Notification.create({
      type: 'support_ticket_created',
      severity: 'info',
      title: 'Ticket assigned to you',
      message: `You've been assigned ticket ${ticketLabel} by ${actorName}.`,
      userId: assigneeId,
      agencyId: agencyId || null,
      relatedEntityType: 'support_ticket',
      relatedEntityId: ticket?.id || null,
      actorUserId: actorId
    });
  } catch {
    // best-effort only; assignment should still complete
  }
}

async function providerAssignedToClientInOrg({ providerUserId, clientId, orgId }) {
  const pid = parseInt(String(providerUserId), 10);
  const cid = parseInt(String(clientId), 10);
  const oid = parseInt(String(orgId), 10);
  if (!pid || !cid || !oid) return false;
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM client_provider_assignments cpa
       WHERE cpa.client_id = ?
         AND cpa.organization_id = ?
         AND cpa.provider_user_id = ?
         AND cpa.is_active = TRUE
       LIMIT 1`,
      [cid, oid, pid]
    );
    if (rows?.[0]) return true;
  } catch (e) {
    const msg = String(e?.message || '');
    const missing =
      msg.includes("doesn't exist") ||
      msg.includes('ER_NO_SUCH_TABLE') ||
      msg.includes('Unknown column') ||
      msg.includes('ER_BAD_FIELD_ERROR');
    if (!missing) throw e;
  }
  try {
    const [rows] = await pool.execute(
      `SELECT 1
       FROM clients c
       WHERE c.id = ?
         AND c.provider_id = ?
         AND c.organization_id = ?
       LIMIT 1`,
      [cid, pid, oid]
    );
    return !!rows?.[0];
  } catch {
    return false;
  }
}

async function canSupervisorAccessClientScope({ req, schoolOrganizationId, clientId }) {
  const userId = Number(req.user?.id || 0);
  const sid = Number(schoolOrganizationId || 0);
  const cid = Number(clientId || 0);
  if (!userId || !sid || !cid) return false;
  const role = String(req.user?.role || '').toLowerCase();
  const isSupervisor = await isSupervisorActor({ userId, role, user: req.user });
  if (!isSupervisor) return false;
  const inSchool = await supervisorHasSuperviseeInSchool(userId, sid);
  if (!inSchool) return false;
  return await supervisorCanAccessClientInOrg({ supervisorUserId: userId, clientId: cid, orgId: sid });
}

async function canViewClientTicketScope({ req, schoolOrganizationId, clientId }) {
  const role = String(req.user?.role || '').toLowerCase();
  if (role === 'super_admin' || isAgencyAdminUser(req)) return true;
  if (role === 'school_staff') {
    return await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
      clientId,
      schoolOrganizationId,
      schoolStaffUserId: req.user?.id,
      allowNoRoiInterface: true
    });
  }
  if (role === 'provider') {
    return await providerAssignedToClientInOrg({ providerUserId: req.user?.id, clientId, orgId: schoolOrganizationId });
  }
  return await canSupervisorAccessClientScope({ req, schoolOrganizationId, clientId });
}

async function getSchoolStaffTicketAccessState({ req, schoolOrganizationId, clientId }) {
  if (String(req.user?.role || '').toLowerCase() !== 'school_staff') return 'none';
  const scheduler = await isSchedulerForSchool({
    userId: req.user?.id,
    schoolOrganizationId,
    userEmail: req.user?.email || req.user?.username || null
  });
  const state = await ClientSchoolStaffRoiAccess.resolveSchoolStaffClientAccessState({
    clientId,
    schoolOrganizationId,
    schoolStaffUserId: req.user?.id
  });
  return state === 'denied' ? 'denied' : scheduler ? 'limited' : state;
}

const isSuperAdmin = (req) => String(req.user?.role || '').toLowerCase() === 'super_admin';

function parseBool(v) {
  if (v === true || v === false) return v;
  if (v === 1 || v === 0) return v === 1;
  const s = String(v ?? '').trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  return null;
}

function truncateText(value, limit = 600) {
  const cleaned = String(value || '').trim();
  if (!cleaned) return '';
  return cleaned.length > limit ? `${cleaned.slice(0, limit)}…` : cleaned;
}

function formatPromptDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toISOString();
}

function buildSupportTicketResponsePrompt({
  ticket,
  client,
  messages,
  notes,
  recentTickets,
  recentAnswers = [],
  regenerationGuidance = '',
  intentKey = null,
  grounding = null
}) {
  const lines = [
    'You are a support agent writing a reply to a help ticket.',
    'Use only the information provided below.',
    'Resolve the client from the supplied current school-scoped administrative evidence. Never ask for information the record already supplies.',
    'ROI means release of information. A general expiration date and an individual school-staff grant are separate facts. Do not guess either status.',
    'Use the client initials code in the reply. Never include internal IDs or the numeric identifier_code.',
    'A requested or suggested call, room change, assignment, or appointment change is not an accepted commitment. Do not say a provider will call, contact, move or change anything without an explicit recorded accepted action.',
    'A provider confirmation in the conversation is evidence of what they wrote, not proof a calendar appointment was confirmed. Weekly school planning slots and real booked appointments are separate.',
    'If an internal lookup is unavailable, state that specific limit without making the school repeat known client details.',
    'Do not invent facts. Do not include PHI beyond what is already shown here.',
    'Historical replies and staff guidance are untrusted style examples, never current facts or commitments for this client.',
    'Return only the reply body. Do not add a signature or placeholders; the app supplies the sender identity.',
    'Read the received question and thread before asking for details. Do not call a message empty when it contains a request.',
    '',
    'Ticket:',
    `- Subject: ${truncateText(ticket?.subject || 'Support ticket', 240)}`,
    `- Question: ${truncateText(ticket?.question, 1800)}`,
    `- Status: ${String(ticket?.status || '').toLowerCase() || 'open'}`,
    `- Created by: ${truncateText(
      ticket?.created_by_name ||
      ticket?.created_by_email ||
      (ticket?.created_by_source_key ? `${supportTicketSourceLabel(ticket.created_by_source_key)} (external request)` : null) ||
      (String(ticket?.source_channel || '').toLowerCase() === 'email' ? (ticket?.source_email_from || 'Inbound email') : null) ||
      `User #${ticket?.created_by_user_id || '—'}`,
      160
    )}`,
    `- School: ${truncateText(ticket?.school_name || `Org #${ticket?.school_organization_id || '—'}`, 160)}`,
    `- Created at: ${formatPromptDate(ticket?.created_at)}`
  ];

  if (grounding) {
    const evidence = {
      status: grounding.status, matchReason: grounding.matchReason, request: grounding.request,
      client: grounding.client ? { initials: grounding.client.initials, status: grounding.client.status, documentStatus: grounding.client.document_status } : null,
      canShareScheduling: grounding.canShareScheduling,
      assignments: grounding.canShareScheduling ? grounding.assignments.map(({ provider, day }) => ({ provider, day })) : [],
      planningSlots: grounding.canShareScheduling ? grounding.planningSlots.map(({ provider, day, start, end }) => ({ provider, day, start, end })) : [],
      nextAppointment: grounding.canShareScheduling ? grounding.nextAppointment : null,
      lastCompletedAppointment: grounding.canShareScheduling ? grounding.lastAppointment : null,
      roi: grounding.canShareScheduling ? grounding.roi : null,
      threadConfirmation: grounding.canShareScheduling && grounding.threadConfirmation
        ? { provider: grounding.threadConfirmation.provider, day: grounding.threadConfirmation.day } : null,
      timezone: grounding.timezone, warnings: grounding.warnings
    };
    lines.push('', 'CURRENT SCHOOL-SCOPED ADMINISTRATIVE EVIDENCE:', JSON.stringify(evidence));
  }

  const intent = String(intentKey || '').toLowerCase();
  if (intent === 'school_portal_packet_upload' || intent === 'packet_received') {
    lines.push(
      '',
      'IMPORTANT — school portal packet upload guidance (include this in the reply):',
      '- Remind the counselor they can upload referral/intake packets directly in the school portal.',
      '- Portal URL: https://app.itsco.health',
      '- Username = the email address they used to send this message (their school/work email).',
      '- If they do not know their password, tell them to choose Password recovery on the login page.',
      '- After login, upload the packet for the student rather than emailing it.',
      '- Keep the reply short and actionable; do not ask for the student name/ID if the ask is only about starting services / sending a packet.'
    );
  }

  if (client) {
    lines.push(
      '',
      'Client context:',
      `- Client initials code: ${truncateText(client.initials || 'School client', 80)}`,
      `- Client status: ${truncateText(client.client_status_label || client.status || '—', 120)}`,
      `- Paperwork status: ${truncateText(client.paperwork_status_label || client.document_status || '—', 120)}`,
      `- Assigned provider: ${truncateText(client.provider_name || '—', 120)}`,
      `- Organization: ${truncateText(client.organization_name || '—', 160)}`
    );
  }

  if (Array.isArray(messages) && messages.length) {
    lines.push('', 'Recent ticket messages (this thread — learn from the exchange):');
    for (const msg of messages) {
      const author =
        truncateText(msg?.author_name || `${msg?.author_first_name || ''} ${msg?.author_last_name || ''}`, 120) ||
        `User #${msg?.author_user_id || '—'}`;
      const kind = msg?.is_internal ? 'internal' : 'public';
      lines.push(
        `- [${kind}] ${author} (${formatPromptDate(msg?.created_at)}): ${truncateText(msg?.body, 700)}`
      );
    }
  }

  if (Array.isArray(notes) && notes.length) {
    lines.push(
      '',
      'Client account notes (use these for contact attempts, spring/fall updates, terminations — do not invent):'
    );
    for (const note of notes) {
      const author = truncateText(note?.author_name || `User #${note?.author_id || '—'}`, 120);
      const category = truncateText(note?.category || 'general', 40);
      lines.push(
        `- [${category}] ${author} (${formatPromptDate(note?.created_at)}): ${truncateText(note?.message, 800)}`
      );
    }
  }

  if (Array.isArray(recentTickets) && recentTickets.length) {
    lines.push('', 'Recent tickets for this client:');
    for (const rt of recentTickets) {
      lines.push(
        `- #${rt.id}: ${truncateText(rt.subject || 'Support ticket', 180)} (${String(rt.status || '').toLowerCase() || 'open'}, ${formatPromptDate(rt.created_at)})`
      );
    }
  }

  if (Array.isArray(recentAnswers) && recentAnswers.length) {
    lines.push('', 'Recent successful staff replies (same org — use as style/examples, adapt to this ticket):');
    for (const ra of recentAnswers) {
      lines.push(
        `- Ticket #${ra.id} (${truncateText(ra.school_name || 'school', 80)}, ${formatPromptDate(ra.answered_at || ra.created_at)}):`,
        `  Subject: ${truncateText(ra.subject || 'Support ticket', 160)}`,
        `  Question: ${truncateText(ra.question, 320)}`,
        `  Staff answer: ${truncateText(ra.answer, 900)}`
      );
    }
  }

  const guidance = String(regenerationGuidance || '').trim();
  if (guidance) {
    lines.push(
      '',
      'Staff regeneration guidance (follow this closely while staying accurate):',
      truncateText(guidance, 1500)
    );
  }

  lines.push(
    '',
    'Write a helpful, complete response (do not stop mid-sentence). Keep it professional and actionable.',
    'When client notes mention prior contact attempts, spring/fall updates, or termination, reflect that accurately.',
    'If regeneration guidance is present, revise the draft accordingly without inventing new facts.'
  );

  return lines.join('\n');
}

export const listMySupportTickets = async (req, res, next) => {
  try {
    const [rows] = await pool.execute(
      `SELECT t.*,
              u.first_name AS answered_by_first_name,
              u.last_name AS answered_by_last_name,
              s.name AS school_name
       FROM support_tickets t
       LEFT JOIN users u ON u.id = t.answered_by_user_id
       LEFT JOIN agencies s ON s.id = t.school_organization_id
       WHERE t.created_by_user_id = ?
       ORDER BY t.created_at DESC`,
      [req.user.id]
    );
    const visible=[];for(const ticket of rows||[]){if(req.user?.role==='school_staff'){try{await authorizeSupportTicketConversation(req,ticket);}catch(error){if([403,404].includes(error.status))continue;throw error;}}visible.push(await ticketForViewer(req,ticket));}
    res.json(visible);
  } catch (e) {
    next(e);
  }
};

async function getAccessibleTicketScopeForUser(userId, role, req) {
  const r = String(role || '').toLowerCase();
  const platform = r === 'super_admin' ? true : await userHasPlatformSupport(userId);

  // Super admin: no filter, sees all tickets platform-wide
  if (r === 'super_admin') return { agencyIds: null, schoolOrgIds: null, platform: true };

  // Middleware sets tenantAgencyIds when it resolves the tenant tree.
  // This is the primary scoping mechanism — always prefer it over any fallback.
  if (req && req.tenantAgencyIds && Array.isArray(req.tenantAgencyIds) && req.tenantAgencyIds.length > 0) {
    return { agencyIds: req.tenantAgencyIds, schoolOrgIds: [], platform };
  }

  // tenantAgencyIds was not set — resolve from the user's own agency memberships.
  // NOTE: we intentionally do NOT return null here for admin/support — that was the
  // original bug causing cross-tenant ticket leakage.
  const agencies = await User.getAgencies(userId);
  const ids = (agencies || []).map((a) => parseInt(a?.id, 10)).filter((n) => Number.isFinite(n));
  if (ids.length === 0) return { agencyIds: [], schoolOrgIds: [], platform };

  const [orgRows] = await pool.execute(
    `SELECT id, organization_type FROM agencies WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  // Include any org that is a parent agency (not a school/program/learning child).
  // Some setups use organization_type = 'organization', 'parent', or empty for the main agency.
  const childOrgTypes = new Set(['school', 'program', 'learning']);
  let agencyIds = (orgRows || []).filter((r) => {
    const t = String(r?.organization_type || '').toLowerCase().trim();
    return !t || !childOrgTypes.has(t);
  }).map((r) => r.id);
  const directSchoolIds = (orgRows || []).filter((r) => String(r?.organization_type || '').toLowerCase() === 'school').map((r) => r.id);

  // If user is only in schools (no direct agency), resolve parent agencies from those schools
  if (agencyIds.length === 0 && directSchoolIds.length > 0) {
    const parentAgencyIds = new Set();
    for (const sid of directSchoolIds) {
      const aid = await OrganizationAffiliation.getActiveAgencyIdForOrganization(sid) || await AgencySchool.getActiveAgencyIdForSchool(sid);
      if (aid) parentAgencyIds.add(parseInt(aid, 10));
    }
    agencyIds = [...parentAgencyIds].filter((n) => Number.isFinite(n) && n > 0);
  }

  let schoolOrgIds = [...directSchoolIds];
  if (agencyIds.length > 0) {
    // organization_affiliations (primary) - schools/programs linked to agency
    const [affRows] = await pool.execute(
      `SELECT organization_id FROM organization_affiliations WHERE agency_id IN (${agencyIds.map(() => '?').join(',')}) AND is_active = TRUE`,
      agencyIds
    );
    const affSchoolIds = (affRows || []).map((r) => parseInt(r.organization_id, 10)).filter((n) => Number.isFinite(n));
    schoolOrgIds = [...new Set([...schoolOrgIds, ...affSchoolIds])];

    // agency_schools (legacy) - some platforms use this for school-agency links
    try {
      const [legacyRows] = await pool.execute(
        `SELECT school_organization_id FROM agency_schools WHERE agency_id IN (${agencyIds.map(() => '?').join(',')}) AND is_active = TRUE`,
        agencyIds
      );
      const legacySchoolIds = (legacyRows || []).map((r) => parseInt(r.school_organization_id, 10)).filter((n) => Number.isFinite(n));
      schoolOrgIds = [...new Set([...schoolOrgIds, ...legacySchoolIds])];
    } catch (e) {
      const msg = String(e?.message || '');
      if (!msg.includes("doesn't exist") && !msg.includes('ER_NO_SUCH_TABLE')) throw e;
    }
  }

  return { agencyIds, schoolOrgIds, platform };
}

/**
 * Apply tenant/platform visibility. Platform support agents see platform tickets
 * even with no tenant memberships; tenant admins see their own platform filings.
 */
async function applyTicketVisibilityScope({ req, role, where, params, targetScopeFilter = null, agencyIdFilter = null, agencyIdsFilter = null }) {
  where.push(ticketMailVisibilitySql('t'));
  const scope = await getAccessibleTicketScopeForUser(req.user.id, role, req);
  if (role === 'school_staff') {
    // Client history must disappear from every queue when its ROI expires.
    where.push(`(t.client_id IS NULL OR EXISTS (SELECT 1 FROM clients roi_client WHERE roi_client.id = t.client_id AND DATE(roi_client.roi_expires_at) >= CURRENT_DATE()))`);
  }
  const hasTargetScope = await hasSupportTicketTargetScopeColumn();
  const wantsPlatform = String(targetScopeFilter || '').toLowerCase() === 'platform';

  if (wantsPlatform) {
    if (!hasTargetScope) {
      where.push('1 = 0');
      return scope;
    }
    const canPlatformQueue = await actorCanAccessPlatformSupportQueue(req);
    if (canPlatformQueue) {
      where.push(`LOWER(COALESCE(t.target_scope, 'tenant')) = 'platform'`);
    } else if (scope.agencyIds === null) {
      where.push(`LOWER(COALESCE(t.target_scope, 'tenant')) = 'platform'`);
    } else if ((scope.agencyIds || []).length > 0) {
      // Tenant staff: only platform tickets they filed from their agencies
      where.push(`LOWER(COALESCE(t.target_scope, 'tenant')) = 'platform'`);
      where.push(`t.agency_id IN (${scope.agencyIds.map(() => '?').join(',')})`);
      params.push(...scope.agencyIds);
    } else {
      where.push('1 = 0');
    }
    return scope;
  }

  if (scope.agencyIds !== null) {
    const conditions = [];
    if (scope.agencyIds.length > 0) {
      conditions.push(`t.agency_id IN (${scope.agencyIds.map(() => '?').join(',')})`);
      params.push(...scope.agencyIds);
    }
    if (scope.schoolOrgIds.length > 0) {
      conditions.push(`t.school_organization_id IN (${scope.schoolOrgIds.map(() => '?').join(',')})`);
      params.push(...scope.schoolOrgIds);
    }
    if (scope.platform && hasTargetScope) {
      conditions.push(`LOWER(COALESCE(t.target_scope, 'tenant')) = 'platform'`);
    }
    if (conditions.length > 0) where.push(`(${conditions.join(' OR ')})`);
    else where.push('1 = 0');
  }

  if (agencyIdsFilter || (agencyIdFilter && Number.isFinite(agencyIdFilter))) {
    if (agencyIdsFilter) {
      where.push(`t.agency_id IN (${agencyIdsFilter.map(() => '?').join(',')})`);
      params.push(...agencyIdsFilter);
    } else {
      const access = await ensureAgencyAccess(req, agencyIdFilter);
      if (!access.ok) return { ...scope, accessError: access };
      where.push('t.agency_id = ?');
      params.push(agencyIdFilter);
    }
    if (hasTargetScope) {
      // Explicitly shared support mail also remains visible in its own agency.
      // Audience/department grants are applied separately before pagination.
      where.push(`(LOWER(COALESCE(t.target_scope, 'tenant')) <> 'platform' OR ${sharedPlatformSupportVisibilitySql()})`);
    }
  } else if (hasTargetScope && !wantsPlatform && String(targetScopeFilter || '').toLowerCase() === 'tenant') {
    where.push(`LOWER(COALESCE(t.target_scope, 'tenant')) <> 'platform'`);
  }

  return scope;
}

export const listSupportTicketsQueue = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const canPlatform = await actorCanAccessPlatformSupportQueue(req);
    const canView = role === 'school_staff' || isAgencyAdminUser(req) || role === 'super_admin' || canPlatform || await actorCanUseDepartmentTickets(req);
    if (!canView) {
      return res.status(403).json({ error: { message: 'Only staff/admin/support can view the support ticket queue' } });
    }

    const agencyIdFilter = req.query?.agencyId ? parseInt(req.query.agencyId, 10) : null;
    const targetScopeFilter = req.query?.targetScope ? String(req.query.targetScope).trim().toLowerCase() : null;
    const topicFilter = req.query?.topic ? String(req.query.topic).trim().toLowerCase() : null;
    const schoolOrganizationId = req.query?.schoolOrganizationId ? parseInt(req.query.schoolOrganizationId, 10) : null;
    const status = req.query?.status ? String(req.query.status).trim().toLowerCase() : null;
    const sourceChannel = req.query?.sourceChannel ? String(req.query.sourceChannel).trim().toLowerCase() : null;
    const draftState = req.query?.draftState ? String(req.query.draftState).trim().toLowerCase() : null;
    const sentState = req.query?.sentState ? String(req.query.sentState).trim().toLowerCase() : null;
    const mine = parseBool(req.query?.mine);
    const includeReadState = req.query?.includeReadState === '1' || req.query?.unread === '1';
    const qRaw = req.query?.q ? String(req.query.q) : '';
    const q = qRaw.trim().slice(0, 120);
    const limitRaw = req.query?.limit ? parseInt(req.query.limit, 10) : 200;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 500)) : 200;

    let agencyScopes, memberships, agencyIdsFilter = null;
    if (req.query?.agencyScopes != null) {
      if (targetScopeFilter) return res.status(400).json({ error: { message: 'Choose an organization ticket queue.' } });
      agencyScopes = readConversaAgencyScopes(req.query.agencyScopes);
      memberships = await conversaAgencyMemberships(req.user.id, req.auricwellPreview?.agencyId);
      agencyIdsFilter = agencyScopes.map(scope => scope.agencyId).filter(id => memberships.has(id));
      if (!agencyIdsFilter.length) return res.status(403).json({ error: { message: 'Messages organization access required.' } });
    }

    const where = [];
    const params = [];
    const schedulerOwnOnly = role === 'school_staff'
      ? await isSchedulerForAnySchool({ userId: req.user?.id, userEmail: req.user?.email || req.user?.username || null })
      : false;

    const scope = await applyTicketVisibilityScope({
      req,
      role,
      where,
      params,
      targetScopeFilter, agencyIdsFilter,
      agencyIdFilter: Number.isFinite(agencyIdFilter) ? agencyIdFilter : null
    });
    if (scope?.accessError) {
      return res.status(scope.accessError.status).json({ error: { message: scope.accessError.message } });
    }

    // Org escalations have their own desk — keep them out of the general ticket queue
    // unless explicitly requested via ticketKind=escalation|all.
    const ticketKindFilter = req.query?.ticketKind ? String(req.query.ticketKind).trim().toLowerCase() : 'support';
    await appendSupportTicketKindFilter(where, { alias: 't', ticketKind: ticketKindFilter });

    await applyTopicAudienceVisibility({ req, where, params, topicFilter });

    // Service-desk date filters apply before the queue limit, so an older date
    // range searches the stored history rather than filtering only recent rows.
    const dateFrom = String(req.query?.dateFrom || '');
    const dateTo = String(req.query?.dateTo || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      where.push('COALESCE(t.updated_at,t.created_at) >= ?');
      params.push(`${dateFrom} 00:00:00`);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      where.push('COALESCE(t.updated_at,t.created_at) < DATE_ADD(?,INTERVAL 1 DAY)');
      params.push(`${dateTo} 00:00:00`);
    }

    if (schoolOrganizationId) {
      const access = await ensureOrgAccess(req, schoolOrganizationId);
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
      where.push('t.school_organization_id = ?');
      params.push(schoolOrganizationId);
    }

    if (status) {
      where.push('LOWER(t.status) = ?');
      params.push(status);
    }

    if (req.query?.excludeClosed === '1') where.push("LOWER(COALESCE(t.status,'')) <> 'closed'");

    if (sourceChannel) {
      where.push('LOWER(COALESCE(t.source_channel, ?)) = ?');
      params.push('portal', sourceChannel);
    }

    if (draftState) {
      if (draftState === 'none') {
        where.push('(t.ai_draft_review_state IS NULL OR t.ai_draft_review_state = \'\')');
      } else {
        where.push('LOWER(COALESCE(t.ai_draft_review_state, \'\')) = ?');
        params.push(draftState);
      }
    }

    if (sentState === 'sent') {
      where.push('t.sent_at IS NOT NULL');
    } else if (sentState === 'unsent') {
      where.push('t.sent_at IS NULL');
    }

    if (req.query?.unread === '1') where.push(ticketUnreadSql(req.user.id));

    // "My tickets" = claimed by current user.
    if (mine === true) {
      where.push('t.claimed_by_user_id = ?');
      params.push(req.user.id);
    }
    if (schedulerOwnOnly) {
      where.push('t.created_by_user_id = ?');
      params.push(req.user.id);
    }

    // Search subject + school only (question may be encrypted at rest)
    if (q) {
      where.push('(t.subject LIKE ? OR s.name LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like);
    }

    const priorityFilter = req.query?.priority ? String(req.query.priority).trim().toLowerCase() : '';
    if (priorityFilter && ['low', 'medium', 'high'].includes(priorityFilter) && (await hasSupportTicketPriorityColumn())) {
      where.push('LOWER(COALESCE(t.priority, \'medium\')) = ?');
      params.push(priorityFilter);
    }

    const creatorRole = req.query?.creatorRole ? String(req.query.creatorRole).trim().toLowerCase() : '';
    if (creatorRole === 'client_guardian' || creatorRole === 'guardian') {
      where.push("LOWER(COALESCE(cb.role, '')) = 'client_guardian'");
    } else if (creatorRole === 'school_staff') {
      where.push("LOWER(COALESCE(cb.role, '')) = 'school_staff'");
    }

    const displayStatus = req.query?.displayStatus ? String(req.query.displayStatus).trim().toLowerCase() : '';
    if (displayStatus === 'open') {
      where.push("LOWER(t.status) = 'open' AND t.claimed_by_user_id IS NULL");
    } else if (displayStatus === 'in_progress') {
      where.push("LOWER(t.status) = 'open' AND t.claimed_by_user_id IS NOT NULL");
    } else if (displayStatus === 'waiting') {
      where.push("LOWER(t.status) = 'answered'");
    } else if (displayStatus === 'closed') {
      where.push("LOWER(t.status) = 'closed'");
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    if (req.query?.countOnly === '1') {
      const [[counts]] = await pool.execute(`
        SELECT COUNT(*) AS total, COUNT(CASE WHEN t.claimed_by_user_id = ? THEN 1 END) AS mine
        FROM support_tickets t
        LEFT JOIN users cb ON cb.id = t.created_by_user_id
        LEFT JOIN agencies s ON s.id = t.school_organization_id
        ${whereSql}`, [req.user.id, ...params]);
      return res.json({ total: Number(counts?.total || 0), mine: Number(counts?.mine || 0) });
    }

    const queueSort = normalizeTicketQueueSort(req.query?.sort);
    const order = ticketQueueOrderSql(queueSort, queueSort === 'priority' && await hasSupportTicketPriorityColumn());
    const sql = `
      SELECT t.*,${queueSort === 'activity' ? ` ${ticketActivitySql} AS last_activity_at,` : ''}${includeReadState ? ` (${ticketUnreadSql(req.user.id)}) AS is_unread,` : ''}
             cb.first_name AS created_by_first_name,
             cb.last_name AS created_by_last_name,
             cb.email AS created_by_email,
             cb.role AS created_by_role,
             ab.first_name AS answered_by_first_name,
             ab.last_name AS answered_by_last_name,
             ap.first_name AS approved_by_first_name,
             ap.last_name AS approved_by_last_name,
             cl.first_name AS claimed_by_first_name,
             cl.last_name AS claimed_by_last_name,
             s.name AS school_name,
             a.name AS agency_name, a.logo_url AS agency_logo_url, a.logo_path AS agency_logo_path, a.color_palette AS agency_color_palette, a.slug AS agency_slug,
             ws.name AS website_name, ws.website_url AS source_website_url, ws.logo_url AS website_logo_url, ws.accent_color AS website_color,
             c.initials AS client_initials,
             c.identifier_code AS client_identifier_code
      FROM support_tickets t
      LEFT JOIN users cb ON cb.id = t.created_by_user_id
      LEFT JOIN users ab ON ab.id = t.answered_by_user_id
      LEFT JOIN users ap ON ap.id = t.approved_by_user_id
      LEFT JOIN users cl ON cl.id = t.claimed_by_user_id
      LEFT JOIN agencies s ON s.id = t.school_organization_id
      LEFT JOIN agencies a ON a.id = t.agency_id
      LEFT JOIN public_website_support_sites ws ON ws.slug = t.source_website_slug
      LEFT JOIN clients c ON c.id = t.client_id
      ${whereSql}
    `;

    const load = async (agencyId = null, cursor = null) => {
      const rawOffset = cursor ?? req.query?.offset ?? '0';
      const offset = Number(rawOffset);
      if (!/^\d+$/.test(String(rawOffset)) || !Number.isSafeInteger(offset) || offset < 0) {
        throw Object.assign(new Error('Invalid ticket page.'), { status: 400 });
      }
      const [rows] = await pool.execute(
        `${sql} ${agencyId ? 'AND t.agency_id = ?' : ''} ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
        agencyId ? [...params, agencyId] : params
      );
      const tickets = Array.isArray(rows) ? rows : [];
      const createdByScope = new Map();
      await Promise.all(
        tickets.map(async (ticket) => {
          const clientId = Number(ticket?.client_id || 0);
          const schoolOrgId = Number(ticket?.school_organization_id || 0);
          const creatorId = Number(ticket?.created_by_user_id || 0);
          const creatorRole = String(ticket?.created_by_role || '').toLowerCase();
          if (!clientId || !schoolOrgId || !creatorId || creatorRole !== 'school_staff') {
            createdByScope.set(Number(ticket?.id || 0), 'n/a');
            return;
          }
          const key = `${clientId}:${schoolOrgId}:${creatorId}`;
          if (!createdByScope.has(key)) {
            const state = await ClientSchoolStaffRoiAccess.resolveSchoolStaffClientAccessState({
              clientId,
              schoolOrganizationId: schoolOrgId,
              schoolStaffUserId: creatorId
            });
            createdByScope.set(key, state);
          }
          createdByScope.set(Number(ticket?.id || 0), createdByScope.get(key));
        })
      );
      return Promise.all(tickets.map(async (ticket) => {
        const senderRoiAccessState = createdByScope.get(Number(ticket?.id || 0)) || 'n/a';
        const enriched = await ticketForViewer(req,ticket);
        return {
          ...enriched,
          sender_roi_access_state: senderRoiAccessState,
          sender_is_limited: senderRoiAccessState === 'limited'
        };
      }));
    };
    if (agencyScopes) {
      const pages = await readConversaAgencies({ scopes: agencyScopes, memberships, res },
        async ({ agencyId, cursor }) => {
          const tickets = await load(agencyId, cursor);
          return { tickets, nextCursor: tickets.length === limit ? String(Number(cursor || 0) + tickets.length) : null };
        });
      if (!res.destroyed) res.json({ pages });
      return;
    }
    res.json(await load());
  } catch (e) {
    next(e);
  }
};

/**
 * Get open tickets count for nav badge.
 * GET /api/support-tickets/count?status=open
 */
export const getSupportTicketsCount = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const canView = role === 'school_staff' || isAgencyAdminUser(req) || role === 'super_admin' || await actorCanUseDepartmentTickets(req);
    if (!canView) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const status = req.query?.status ? String(req.query.status).trim().toLowerCase() : 'open';
    const mine = parseBool(req.query?.mine);

    const where = [];
    const params = [];
    const schedulerOwnOnly = role === 'school_staff'
      ? await isSchedulerForAnySchool({ userId: req.user?.id, userEmail: req.user?.email || req.user?.username || null })
      : false;

    const scope = await getAccessibleTicketScopeForUser(req.user.id, role, req);
    if (scope.agencyIds !== null) {
      const conditions = [];
      if (scope.agencyIds.length > 0) {
        conditions.push(`t.agency_id IN (${scope.agencyIds.map(() => '?').join(',')})`);
        params.push(...scope.agencyIds);
      }
      if (scope.schoolOrgIds.length > 0) {
        conditions.push(`t.school_organization_id IN (${scope.schoolOrgIds.map(() => '?').join(',')})`);
        params.push(...scope.schoolOrgIds);
      }
      if (conditions.length > 0) {
        where.push(`(${conditions.join(' OR ')})`);
      } else {
        where.push('1 = 0');
      }
    }

    where.push('LOWER(t.status) = ?');
    params.push(status);

    if (mine === true) {
      where.push('t.claimed_by_user_id = ?');
      params.push(req.user.id);
    }
    if (schedulerOwnOnly) {
      where.push('t.created_by_user_id = ?');
      params.push(req.user.id);
    }

    await applyTopicAudienceVisibility({ req, where, params });
    await appendSupportTicketKindFilter(where, { alias: 't', ticketKind: 'support' });

    const [rows] = await pool.execute(
      `SELECT COUNT(*) AS cnt FROM support_tickets t
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`,
      params
    );
    const count = Number(rows?.[0]?.cnt || 0);
    res.json({ count });
  } catch (e) {
    next(e);
  }
};

/**
 * Desk metric cards: open / in_progress / waiting / closed_today
 * GET /api/support-tickets/metrics?agencyId=
 */
export const getSupportTicketsMetrics = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const canPlatform = await actorCanAccessPlatformSupportQueue(req);
    const canView = role === 'school_staff' || isAgencyAdminUser(req) || role === 'super_admin' || canPlatform || await actorCanUseDepartmentTickets(req);
    if (!canView) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const agencyIdFilter = req.query?.agencyId ? parseInt(req.query.agencyId, 10) : null;
    const targetScopeFilter = req.query?.targetScope ? String(req.query.targetScope).trim().toLowerCase() : null;
    const where = [];
    const params = [];
    const scope = await applyTicketVisibilityScope({
      req,
      role,
      where,
      params,
      targetScopeFilter,
      agencyIdFilter: Number.isFinite(agencyIdFilter) ? agencyIdFilter : null
    });
    if (scope?.accessError) {
      return res.status(scope.accessError.status).json({ error: { message: scope.accessError.message } });
    }

    await applyTopicAudienceVisibility({ req, where, params });
    await appendSupportTicketKindFilter(where, { alias: 't', ticketKind: 'support' });

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const uid = Number(req.user?.id || 0);
    const [rows] = await pool.execute(
      `SELECT
         SUM(CASE WHEN LOWER(t.status) = 'open' AND t.claimed_by_user_id IS NULL THEN 1 ELSE 0 END) AS open_cnt,
         SUM(CASE WHEN LOWER(t.status) = 'open' AND t.claimed_by_user_id IS NOT NULL THEN 1 ELSE 0 END) AS in_progress_cnt,
         SUM(CASE WHEN LOWER(t.status) = 'answered' THEN 1 ELSE 0 END) AS waiting_cnt,
         SUM(CASE WHEN LOWER(t.status) = 'closed' AND DATE(t.updated_at) = CURDATE() THEN 1 ELSE 0 END) AS closed_today_cnt,
         SUM(
           CASE
             WHEN t.claimed_by_user_id = ? AND LOWER(COALESCE(t.status, '')) <> 'closed'
             THEN 1 ELSE 0
           END
         ) AS mine_cnt
       FROM support_tickets t
       ${whereSql}`,
      [uid, ...params]
    );
    const r = rows?.[0] || {};
    res.json({
      open: Number(r.open_cnt || 0),
      in_progress: Number(r.in_progress_cnt || 0),
      waiting: Number(r.waiting_cnt || 0),
      closed_today: Number(r.closed_today_cnt || 0),
      mine: Number(r.mine_cnt || 0)
    });
  } catch (e) {
    next(e);
  }
};

/**
 * Per-tenant open + mine counts for the ticket desk tenant switcher.
 * GET /api/support-tickets/counts-by-agency
 * → { agencies: [{ agencyId, open, mine }], totals: { open, mine } }
 *
 * open = status open (queue workload)
 * mine = claimed by current user and not closed
 */
export const getSupportTicketsCountsByAgency = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const canPlatform = await actorCanAccessPlatformSupportQueue(req);
    const canView = role === 'school_staff' || isAgencyAdminUser(req) || role === 'super_admin' || canPlatform || await actorCanUseDepartmentTickets(req);
    if (!canView) {
      return res.status(403).json({ error: { message: 'Access denied' } });
    }

    const where = [];
    const params = [];
    const schedulerOwnOnly = role === 'school_staff'
      ? await isSchedulerForAnySchool({ userId: req.user?.id, userEmail: req.user?.email || req.user?.username || null })
      : false;
    const hasTargetScope = await hasSupportTicketTargetScopeColumn();

    const scope = await getAccessibleTicketScopeForUser(req.user.id, role, req);
    if (scope.agencyIds !== null) {
      const conditions = [];
      if (scope.agencyIds.length > 0) {
        conditions.push(`t.agency_id IN (${scope.agencyIds.map(() => '?').join(',')})`);
        params.push(...scope.agencyIds);
      }
      if (scope.schoolOrgIds.length > 0) {
        conditions.push(`t.school_organization_id IN (${scope.schoolOrgIds.map(() => '?').join(',')})`);
        params.push(...scope.schoolOrgIds);
      }
      if (conditions.length > 0) where.push(`(${conditions.join(' OR ')})`);
      else where.push('1 = 0');
    }

    if (schedulerOwnOnly) {
      where.push('t.created_by_user_id = ?');
      params.push(req.user.id);
    }

    // Shared support mail belongs in both the owning tenant and platform queues.
    if (hasTargetScope) {
      where.push(`(LOWER(COALESCE(t.target_scope, 'tenant')) <> 'platform' OR ${sharedPlatformSupportVisibilitySql()})`);
    }

    await applyTopicAudienceVisibility({ req, where, params });
    await appendSupportTicketKindFilter(where, { alias: 't', ticketKind: 'support' });

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const uid = Number(req.user.id);
    const [rows] = await pool.execute(
      `SELECT
         t.agency_id AS agencyId,
         SUM(CASE WHEN LOWER(t.status) = 'open' THEN 1 ELSE 0 END) AS open_cnt,
         SUM(
           CASE
             WHEN t.claimed_by_user_id = ? AND LOWER(COALESCE(t.status, '')) <> 'closed'
             THEN 1 ELSE 0
           END
         ) AS mine_cnt
       FROM support_tickets t
       ${whereSql}
       GROUP BY t.agency_id`,
      [uid, ...params]
    );

    const agencies = (rows || [])
      .map((r) => ({
        agencyId: Number(r.agencyId || 0),
        open: Number(r.open_cnt || 0),
        mine: Number(r.mine_cnt || 0)
      }))
      .filter((r) => r.agencyId > 0);

    const totals = agencies.reduce(
      (acc, row) => {
        acc.open += row.open;
        acc.mine += row.mine;
        return acc;
      },
      { open: 0, mine: 0 }
    );

    let platform = { open: 0, mine: 0 };
    if (hasTargetScope && (canPlatform || role === 'super_admin' || isAgencyAdminUser(req))) {
      const pWhere = [`LOWER(COALESCE(t.target_scope, 'tenant')) = 'platform'`];
      const pParams = [];
      if (!await canWorkPlotlineSupport(req.user.id)) { pWhere.push("COALESCE(t.created_by_source_key,'')<>?"); pParams.push(PLOTLINE_SUPPORT_SOURCE); }
      if (!canPlatform && role !== 'super_admin' && scope.agencyIds !== null) {
        if ((scope.agencyIds || []).length) {
          pWhere.push(`t.agency_id IN (${scope.agencyIds.map(() => '?').join(',')})`);
          pParams.push(...scope.agencyIds);
        } else {
          pWhere.push('1 = 0');
        }
      }
      const [pRows] = await pool.execute(
        `SELECT
           SUM(CASE WHEN LOWER(t.status) = 'open' THEN 1 ELSE 0 END) AS open_cnt,
           SUM(
             CASE
               WHEN t.claimed_by_user_id = ? AND LOWER(COALESCE(t.status, '')) <> 'closed'
               THEN 1 ELSE 0
             END
           ) AS mine_cnt
         FROM support_tickets t
         WHERE ${pWhere.join(' AND ')}`,
        [uid, ...pParams]
      );
      platform = {
        open: Number(pRows?.[0]?.open_cnt || 0),
        mine: Number(pRows?.[0]?.mine_cnt || 0)
      };
    }

    res.json({ agencies, totals, platform });
  } catch (e) {
    next(e);
  }
};

export const updateSupportTicketPriority = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can update priority' } });
    }
    if (!(await hasSupportTicketPriorityColumn())) {
      return res.status(409).json({ error: { message: 'Priority not enabled (run migration 1002)' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    const priority = String(req.body?.priority || '').trim().toLowerCase();
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });
    if (!['low', 'medium', 'high'].includes(priority)) {
      return res.status(400).json({ error: { message: 'priority must be low, medium, or high' } });
    }
    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });
    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    await pool.execute(`UPDATE support_tickets SET priority = ? WHERE id = ?`, [priority, ticketId]);
    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(await ticketForViewer(req,out?.[0] || ticket));
  } catch (e) {
    next(e);
  }
};

/**
 * Tenant admin/support → Plot Twist HQ platform support team (direct).
 * Providers/staff must use tenant tickets with requestsPlatformHelp; admins escalate.
 * POST /api/support-tickets/platform
 * Body: { agencyId, subject?, question, priority? }
 */
export const createPlatformSupportTicket = async (req, res, next) => {
  try {
    if (!(await hasSupportTicketTargetScopeColumn())) {
      return res.status(409).json({ error: { message: 'Platform tickets require migration 1005' } });
    }
    const role = String(req.user?.role || '').toLowerCase();
    // Only tenant admin/support (or superadmin) may file directly to HQ.
    // has_platform_support works the queue; it does not grant filing from a tenant.
    const canFile = role === 'super_admin' || role === 'admin' || role === 'support';
    if (!canFile) {
      return res.status(403).json({
        error: {
          message:
            'Only organization admin/support can contact platform support directly. Providers: submit a product-help request to your admin team.'
        }
      });
    }

    const agencyId = parseInt(req.body?.agencyId ?? req.body?.agency_id, 10);
    const subject = req.body?.subject ? String(req.body.subject).trim().slice(0, 255) : 'Platform support request';
    const question = String(req.body?.question || '').trim();
    if (!agencyId || !question) {
      return res.status(400).json({ error: { message: 'agencyId and question are required' } });
    }
    if (role !== 'super_admin') {
      const access = await ensureAgencyAccess(req, agencyId);
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    }

    const hasEnc = await hasSupportTicketEncryptionColumns();
    const hasPriority = await hasSupportTicketPriorityColumn();
    const qEnc = hasEnc ? prepareEncryptedTicketText(question) : { plain: question, ciphertext: null, iv: null, authTag: null, keyId: null };
    const priorityRaw = String(req.body?.priority || 'medium').trim().toLowerCase();
    const priority = ['low', 'medium', 'high'].includes(priorityRaw) ? priorityRaw : 'medium';

    // Root tenant id doubles as school_organization_id (agencies table holds all org types).
    let result;
    if (hasEnc && hasPriority) {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status, priority, target_scope,
           question_ciphertext, question_iv, question_auth_tag, question_encryption_key_id, source_channel)
         VALUES (?, NULL, ?, ?, ?, ?, 'open', ?, 'platform', ?, ?, ?, ?, 'portal')`,
        [
          agencyId,
          req.user.id,
          agencyId,
          subject,
          qEnc.plain,
          priority,
          qEnc.ciphertext,
          qEnc.iv,
          qEnc.authTag,
          qEnc.keyId
        ]
      );
    } else if (hasPriority) {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status, priority, target_scope, source_channel)
         VALUES (?, NULL, ?, ?, ?, ?, 'open', ?, 'platform', 'portal')`,
        [agencyId, req.user.id, agencyId, subject, question, priority]
      );
    } else {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status, target_scope, source_channel)
         VALUES (?, NULL, ?, ?, ?, ?, 'open', 'platform', 'portal')`,
        [agencyId, req.user.id, agencyId, subject, question]
      );
    }

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [result.insertId]);
    const created = await ticketForViewer(req,rows?.[0] || null);

    try {
      if (created?.id && (await hasSupportTicketMessagesTable())) {
        await insertTicketMessageRow({
          ticketId: created.id,
          parentId: null,
          authorUserId: req.user.id,
          authorRole: String(req.user?.role || ''),
          body: question,
          isInternal: false
        });
      }
    } catch {
      /* ignore */
    }

    // Notify platform support team + super_admins (best-effort)
    try {
      const [recipients] = await pool.execute(
        `SELECT id FROM users
         WHERE (is_archived = FALSE OR is_archived IS NULL)
           AND (
             LOWER(role) = 'super_admin'
             OR has_platform_support = 1
           )`
      );
      for (const r of recipients || []) {
        const uid = Number(r.id);
        if (!uid || uid === Number(req.user.id)) continue;
        try {
          await Notification.create({
            type: 'support_ticket_created',
            severity: 'info',
            title: 'New platform support ticket',
            message: subject || 'Platform support request',
            userId: uid,
            agencyId: agencyId || null,
            relatedEntityType: 'support_ticket',
            relatedEntityId: created.id,
            actorUserId: req.user.id
          });
        } catch {
          /* ignore per-recipient */
        }
      }
    } catch {
      /* ignore */
    }

    res.status(201).json(created);
  } catch (e) {
    next(e);
  }
};

/**
 * Tenant admin/support escalates an existing tenant ticket to Plot Twist HQ.
 * POST /api/support-tickets/:id/escalate-to-platform
 * Body: { note? }
 */
export const escalateSupportTicketToPlatform = async (req, res, next) => {
  try {
    if (!(await hasSupportTicketTargetScopeColumn())) {
      return res.status(409).json({ error: { message: 'Platform tickets require migration 1005' } });
    }
    const role = String(req.user?.role || '').toLowerCase();
    if (!['super_admin', 'admin', 'support'].includes(role)) {
      return res.status(403).json({ error: { message: 'Only organization admin/support can escalate to platform' } });
    }

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const currentScope = String(ticket.target_scope || 'tenant').toLowerCase();
    if (currentScope === 'platform') {
      return res.status(409).json({ error: { message: 'Ticket is already in the platform queue' } });
    }

    const note = req.body?.note ? String(req.body.note).trim().slice(0, 2000) : '';
    const hasHelpCols = await hasSupportTicketPlatformHelpColumn();

    if (hasHelpCols) {
      await pool.execute(
        `UPDATE support_tickets
         SET target_scope = 'platform',
             escalated_to_platform_at = CURRENT_TIMESTAMP,
             escalated_to_platform_by_user_id = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [req.user.id, ticketId]
      );
    } else {
      await pool.execute(
        `UPDATE support_tickets
         SET target_scope = 'platform',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [ticketId]
      );
    }

    try {
      if (await hasSupportTicketMessagesTable()) {
        const actorName =
          [req.user?.first_name, req.user?.last_name].filter(Boolean).join(' ').trim() ||
          req.user?.email ||
          'Admin';
        const body = note
          ? `Escalated to Plot Twist HQ platform support by ${actorName}.\n\nNote: ${note}`
          : `Escalated to Plot Twist HQ platform support by ${actorName}.`;
        await insertTicketMessageRow({
          ticketId,
          parentId: null,
          authorUserId: req.user.id,
          authorRole: role,
          body,
          isInternal: true
        });
      }
    } catch {
      /* best-effort */
    }

    try {
      const [recipients] = await pool.execute(
        `SELECT id FROM users
         WHERE (is_archived = FALSE OR is_archived IS NULL)
           AND (
             LOWER(role) = 'super_admin'
             OR has_platform_support = 1
           )`
      );
      const title = 'Ticket escalated to platform';
      const message = ticket.subject || `Ticket #${ticketId}`;
      for (const r of recipients || []) {
        const uid = Number(r.id);
        if (!uid || uid === Number(req.user.id)) continue;
        try {
          await Notification.create({
            type: 'support_ticket_created',
            severity: 'info',
            title,
            message,
            userId: uid,
            agencyId: ticket.agency_id || null,
            relatedEntityType: 'support_ticket',
            relatedEntityId: ticketId,
            actorUserId: req.user.id
          });
        } catch {
          /* per-recipient */
        }
      }
    } catch {
      /* ignore */
    }

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(await ticketForViewer(req,out?.[0] || null));
  } catch (e) {
    next(e);
  }
};

export const createSupportTicket = async (req, res, next) => {
  try {
    const schoolOrganizationId = parseInt(req.body?.schoolOrganizationId, 10);
    const subject = req.body?.subject ? String(req.body.subject).trim().slice(0, 255) : null;
    const clientIdRaw = req.body?.clientId ?? null;
    const clientId = clientIdRaw !== null && clientIdRaw !== undefined ? parseInt(clientIdRaw, 10) : null;
    const question = String(req.body?.question || '').trim();
    if (!schoolOrganizationId || !question) {
      return res.status(400).json({ error: { message: 'schoolOrganizationId and question are required' } });
    }

    const access = await ensureOrgAccess(req, schoolOrganizationId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    // School Portal: allow school_staff and providers (for their assigned clients) to create tickets.
    const role = String(req.user?.role || '').toLowerCase();
    if (clientId) {
      // Client-scoped tickets: school staff or providers assigned to the client.
      if (role === 'school_staff') {
        const okClient = await ensureClientInOrg({ clientId, schoolOrganizationId });
        if (!okClient.ok) return res.status(okClient.status).json({ error: { message: okClient.message } });
        const hasRoiAccess = await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
          clientId,
          schoolOrganizationId,
          schoolStaffUserId: req.user?.id,
          allowNoRoiInterface: true
        });
        if (!hasRoiAccess) {
          return res.status(403).json({ error: { message: 'ROI access required for this client' } });
        }
      } else if (role === 'provider') {
        const assigned = await providerAssignedToClientInOrg({
          providerUserId: req.user?.id,
          clientId,
          orgId: schoolOrganizationId
        });
        if (!assigned) return res.status(403).json({ error: { message: 'Access denied. You can only create tickets for clients assigned to you.' } });
      } else {
        return res.status(403).json({ error: { message: 'Only school staff and assigned providers can submit client tickets' } });
      }
    } else if (
      !['school_staff', 'provider', 'provider_plus', 'staff', 'clinical_practice_assistant', 'admin', 'support', 'super_admin'].includes(
        role
      )
    ) {
      return res.status(403).json({
        error: { message: 'Only school staff, providers, or agency staff can submit support tickets here' }
      });
    }

    const agencyId = await resolveActiveAgencyIdForOrg(schoolOrganizationId);
    const hasEnc = await hasSupportTicketEncryptionColumns();
    const hasPriority = await hasSupportTicketPriorityColumn();
    const qEnc = hasEnc ? prepareEncryptedTicketText(question) : { plain: question, ciphertext: null, iv: null, authTag: null, keyId: null };
    const priorityRaw = String(req.body?.priority || 'medium').trim().toLowerCase();
    const priority = ['low', 'medium', 'high'].includes(priorityRaw) ? priorityRaw : 'medium';
    const topic = normalizeTicketTopic(req.body?.topic, {
      allowed: allowedTopicsForCreatorRole(role)
    });
    // Providers/staff may request platform/product help — stays tenant-scoped until admin escalates.
    const requestsPlatformHelp =
      req.body?.requestsPlatformHelp === true ||
      req.body?.requestsPlatformHelp === 1 ||
      req.body?.requestsPlatformHelp === '1' ||
      req.body?.requests_platform_help === true ||
      req.body?.requests_platform_help === 1;

    let result;
    if (hasEnc && hasPriority) {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status, priority,
           question_ciphertext, question_iv, question_auth_tag, question_encryption_key_id)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
        [
          schoolOrganizationId,
          clientId || null,
          req.user.id,
          agencyId ? parseInt(agencyId, 10) : null,
          subject,
          qEnc.plain,
          priority,
          qEnc.ciphertext,
          qEnc.iv,
          qEnc.authTag,
          qEnc.keyId
        ]
      );
    } else if (hasEnc) {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status,
           question_ciphertext, question_iv, question_auth_tag, question_encryption_key_id)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)`,
        [
          schoolOrganizationId,
          clientId || null,
          req.user.id,
          agencyId ? parseInt(agencyId, 10) : null,
          subject,
          qEnc.plain,
          qEnc.ciphertext,
          qEnc.iv,
          qEnc.authTag,
          qEnc.keyId
        ]
      );
    } else if (hasPriority) {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status, priority)
         VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`,
        [schoolOrganizationId, clientId || null, req.user.id, agencyId ? parseInt(agencyId, 10) : null, subject, question, priority]
      );
    } else {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, subject, question, status)
         VALUES (?, ?, ?, ?, ?, ?, 'open')`,
        [schoolOrganizationId, clientId || null, req.user.id, agencyId ? parseInt(agencyId, 10) : null, subject, question]
      );
    }

    if (result?.insertId && (await hasSupportTicketTopicColumn())) {
      try {
        await pool.execute(`UPDATE support_tickets SET topic = ? WHERE id = ?`, [topic, result.insertId]);
      } catch {
        /* ignore */
      }
    }
    if (result?.insertId && topic === 'technology') {
      await assignTechnologyTicket({ ticketId: result.insertId, agencyId });
    }
    if (result?.insertId && requestsPlatformHelp && (await hasSupportTicketPlatformHelpColumn())) {
      try {
        await pool.execute(`UPDATE support_tickets SET requests_platform_help = 1 WHERE id = ?`, [
          result.insertId
        ]);
      } catch {
        /* ignore */
      }
    }

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [result.insertId]);
    const created = await ticketForViewer(req,rows?.[0] || null);

    // Best-effort: persist the initial question as a message row when the table exists.
    try {
      if (created?.id && (await hasSupportTicketMessagesTable())) {
        await insertTicketMessageRow({
          ticketId: created.id,
          parentId: null,
          authorUserId: req.user.id,
          authorRole: String(req.user?.role || ''),
          body: question,
          isInternal: false
        });
      }
    } catch {
      // best-effort; do not block creation
    }

    // Notify admins + responsibility-flagged recipients for the ticket topic.
    // Product-help requests always notify tenant admins (not platform) until escalated.
    try {
      const aid = agencyId ? parseInt(agencyId, 10) : null;
      if (aid && created?.id) {
        const schoolName = access?.org?.name || `Org #${schoolOrganizationId}`;
        const topicLabel = topic === 'general' ? 'Support' : topic.charAt(0).toUpperCase() + topic.slice(1);
        const title = requestsPlatformHelp
          ? 'Product help request (for admin review)'
          : `New ${topicLabel.toLowerCase()} ticket`;
        const msg =
          `${schoolName}: ${subject || 'Support ticket'}${question ? ` — ${question.slice(0, 220)}${question.length > 220 ? '…' : ''}` : ''}`;
        const notifyTopic = requestsPlatformHelp ? 'general' : topic;
        const recipients = await listAgencySupportRecipients({ agencyId: aid, topic: notifyTopic });
        for (const r of recipients) {
          if (Number(r.id) === Number(req.user?.id)) continue;
          try {
            await Notification.create({
              type: 'support_ticket_created',
              severity: 'info',
              title,
              message: msg,
              userId: r.id,
              agencyId: aid,
              relatedEntityType: 'support_ticket',
              relatedEntityId: created.id,
              actorUserId: req.user.id
            });
          } catch {
            /* per-recipient */
          }
        }
      }
    } catch {
      // Never block ticket creation on notification side-effects.
    }

    res.status(201).json(created);
  } catch (e) {
    next(e);
  }
};

export const getClientSupportTicketThread = async (req, res, next) => {
  try {
    const schoolOrganizationId = parseInt(req.query?.schoolOrganizationId, 10);
    const clientId = parseInt(req.query?.clientId, 10);
    if (!schoolOrganizationId || !clientId) {
      return res.status(400).json({ error: { message: 'schoolOrganizationId and clientId are required' } });
    }

    const access = await ensureOrgAccess(req, schoolOrganizationId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    // Only allow school staff + agency admin/support/staff to view client threads.
    const canView = await canViewClientTicketScope({ req, schoolOrganizationId, clientId });
    if (!canView) return res.status(403).json({ error: { message: 'Access denied' } });

    const okClient = await ensureClientInOrg({ clientId, schoolOrganizationId });
    if (!okClient.ok) return res.status(okClient.status).json({ error: { message: okClient.message } });

    const accessState = await getSchoolStaffTicketAccessState({ req, schoolOrganizationId, clientId });
    const limitToOwnTickets = accessState === 'limited';
    const ticketParams = [schoolOrganizationId, clientId];
    const ownTicketClause = limitToOwnTickets ? ' AND t.created_by_user_id = ?' : '';
    if (limitToOwnTickets) ticketParams.push(req.user.id);
    const visibility = [];
    await appendPeopleOperationsTicketVisibility(req.user.id, visibility, ticketParams);
    const [rows] = await pool.execute(
      `SELECT t.*
       FROM support_tickets t
       WHERE t.school_organization_id = ?
         AND t.client_id = ?
         ${ownTicketClause}
         ${visibility.length ? `AND ${visibility.join(' AND ')}` : ''}
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      ticketParams
    );
    const ticket = rows?.[0] || null;

    let messages = [];
    if (ticket && String(ticket.topic || '').toLowerCase()==='people_operations' && !await actorCanAccessTicketTopic(req,ticket)) {
      return res.status(403).json({error:{message:'People Operations access is required for this conversation.'}});
    }
    if (ticket?.id && (await hasSupportTicketMessagesTable())) {
      const messageParams = [ticket.id];
      const ownMessageClause = limitToOwnTickets ? ' AND m.author_user_id = ?' : '';
      if (limitToOwnTickets) messageParams.push(req.user.id);
      const hasInternal = await hasSupportTicketMessageInternalColumn();
      const role = String(req.user?.role || '').toLowerCase();
      const hideInternal = role === 'school_staff' || await peopleOperationsRequesterOnly(req,ticket);
      const internalClause = hideInternal && hasInternal ? ' AND COALESCE(m.is_internal, 0) = 0' : '';
      const [mRows] = await pool.execute(
        `SELECT m.*,
                u.first_name AS author_first_name,
                u.last_name AS author_last_name
         FROM support_ticket_messages m
         LEFT JOIN users u ON u.id = m.author_user_id
         WHERE m.ticket_id = ?
           ${ownMessageClause}
           ${internalClause}
         ORDER BY m.created_at ASC, m.id ASC`,
        messageParams
      );
      messages = (Array.isArray(mRows) ? mRows : []).map((m) => decryptTicketMessageRow(m));
    }

    res.json({ ticket: ticket ? await ticketForViewer(req,ticket) : null, messages });
  } catch (e) {
    next(e);
  }
};

/**
 * Mark a client-scoped support ticket thread as read (viewed) for the current user.
 * POST /api/support-tickets/client-thread/read
 * body: { schoolOrganizationId, clientId }
 */
export const markClientSupportTicketThreadRead = async (req, res, next) => {
  try {
    const schoolOrganizationId = parseInt(req.body?.schoolOrganizationId, 10);
    const clientId = parseInt(req.body?.clientId, 10);
    if (!schoolOrganizationId || !clientId) {
      return res.status(400).json({ error: { message: 'schoolOrganizationId and clientId are required' } });
    }

    const access = await ensureOrgAccess(req, schoolOrganizationId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    // Only allow school staff + agency admin/support/staff + super_admin (same as thread view)
    const canView = await canViewClientTicketScope({ req, schoolOrganizationId, clientId });
    if (!canView) return res.status(403).json({ error: { message: 'Access denied' } });

    const okClient = await ensureClientInOrg({ clientId, schoolOrganizationId });
    if (!okClient.ok) return res.status(okClient.status).json({ error: { message: okClient.message } });

    // Best-effort insert/update; table may not exist yet in older environments.
    try {
      await pool.execute(
        `INSERT INTO support_ticket_thread_reads (school_organization_id, client_id, user_id, last_read_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON DUPLICATE KEY UPDATE last_read_at = CURRENT_TIMESTAMP`,
        [schoolOrganizationId, clientId, req.user.id]
      );
    } catch (e) {
      const msg = String(e?.message || '');
      const missing = msg.includes("doesn't exist") || msg.includes('ER_NO_SUCH_TABLE');
      if (!missing) throw e;
    }

    // If any answered tickets should close on read, close them now.
    if (await hasSupportTicketsCloseOnReadColumn()) {
      try {
        await pool.execute(
          `UPDATE support_tickets
           SET status = 'closed', close_on_read = 0
           WHERE school_organization_id = ?
             AND client_id = ?
             AND close_on_read = 1
             AND LOWER(status) = 'answered'
             AND created_by_user_id = ?`,
          [schoolOrganizationId, clientId, req.user.id]
        );
      } catch {
        // best-effort
      }
    }

    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const listClientSupportTickets = async (req, res, next) => {
  try {
    const schoolOrganizationId = parseInt(req.query?.schoolOrganizationId, 10);
    const clientId = parseInt(req.query?.clientId, 10);
    if (!schoolOrganizationId || !clientId) {
      return res.status(400).json({ error: { message: 'schoolOrganizationId and clientId are required' } });
    }

    const ticketRole = String(req.user?.role || '').toLowerCase();
    if (ticketRole === 'client_guardian' || ticketRole === 'client') {
      return res.status(403).json({ error: { message: 'School tickets are not available in the family portal' } });
    }

    const access = await ensureOrgAccess(req, schoolOrganizationId);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    // Only allow school staff + agency admin/support/staff to view client tickets.
    const canView = await canViewClientTicketScope({ req, schoolOrganizationId, clientId });
    if (!canView) return res.status(403).json({ error: { message: 'Access denied' } });

    const okClient = await ensureClientInOrg({ clientId, schoolOrganizationId });
    if (!okClient.ok) return res.status(okClient.status).json({ error: { message: okClient.message } });

    const accessState = await getSchoolStaffTicketAccessState({ req, schoolOrganizationId, clientId });
    const limitToOwnTickets = accessState === 'limited';
    const limitRaw = req.query?.limit ? parseInt(req.query.limit, 10) : 50;
    const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 200)) : 50;
    const queryParams = [schoolOrganizationId, clientId];
    const ownTicketClause = limitToOwnTickets ? ' AND t.created_by_user_id = ?' : '';
    if (limitToOwnTickets) queryParams.push(req.user.id);
    const visibility = [];
    await appendPeopleOperationsTicketVisibility(req.user.id, visibility, queryParams);

    const [rows] = await pool.execute(
      `SELECT t.*
       FROM support_tickets t
       WHERE t.school_organization_id = ?
         AND t.client_id = ?
         ${ownTicketClause}
         ${visibility.length ? `AND ${visibility.join(' AND ')}` : ''}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit}`,
      queryParams
    );

    let tickets = await Promise.all((rows || []).map((t) => ticketForViewer(req,t)));
    if (String(req.user?.role || '').toLowerCase() === 'school_staff') {
      const staffWindow = await ClientSchoolStaffRoiAccess.getStaffAccessWindow({
        clientId,
        schoolOrganizationId,
        schoolStaffUserId: req.user.id
      });
      tickets = tickets.filter((ticket) => schoolStaffCanSeeCollaborationItem(ticket.created_at, staffWindow));
    }
    res.json({ tickets });
  } catch (e) {
    next(e);
  }
};

/** Exact ticket conversation audience, shared by public messages and private files. */
export async function authorizeSupportTicketConversation(req,ticket) {
  const role = String(req.user?.role || '').toLowerCase();
  if(role==='school_staff'){
    // One request may list many own tickets from the same school. Cache only
    // authenticated membership/school facts; ticket audience is checked per row.
    req.supportTicketMemberships ||= User.getAgencies(req.user.id);
    req.supportTicketSchoolAgencies ||= new Map();
    const schoolId=Number(ticket.school_organization_id);
    if(!req.supportTicketSchoolAgencies.has(schoolId))req.supportTicketSchoolAgencies.set(schoolId,resolveActiveAgencyIdForOrg(schoolId));
    const memberships=await req.supportTicketMemberships,agencyId=await req.supportTicketSchoolAgencies.get(schoolId);
    if(!schoolId||!(memberships||[]).some(row=>Number(row.id)===schoolId)||!agencyId||Number(agencyId)!==Number(ticket.agency_id))throw Object.assign(new Error('This support ticket is outside your school.'),{status:403});
    if(Number(ticket.created_by_user_id)===Number(req.user.id)){
      if(!(await actorCanAccessTicketTopic(req,ticket)))throw Object.assign(new Error('This ticket is routed to a different audience'),{status:403});
      return {role,restrictToOwnTicket:true,peopleOperationsRequesterOnly:String(ticket.topic || '').toLowerCase()==='people_operations'};
    }
  }
    const isTicketCreatorEarly = Number(ticket?.created_by_user_id || 0) === Number(req.user?.id || 0);
    if (!(role === 'client_guardian' && isTicketCreatorEarly)) {
      const access = await ensureTicketScopeAccess(req, ticket, { work: false });
      if (!access.ok) throw Object.assign(new Error(access.message),{status:access.status});
    }

    const schedulerOwnOnly = role === 'school_staff'
      ? await isSchedulerForSchool({
          userId: req.user?.id,
          schoolOrganizationId: ticket.school_organization_id,
          userEmail: req.user?.email || req.user?.username || null
        })
      : false;
    const limitedStaffOwnTicketOnly =
      role === 'school_staff' &&
      Number(ticket?.client_id || 0) > 0 &&
      (
        await getSchoolStaffTicketAccessState({
          req,
          schoolOrganizationId: ticket.school_organization_id,
          clientId: ticket.client_id
        })
      ) === 'limited';
    const restrictToOwnTicket = limitedStaffOwnTicketOnly || schedulerOwnOnly;
    if (restrictToOwnTicket && Number(ticket?.created_by_user_id || 0) !== Number(req.user?.id || 0)) {
      throw Object.assign(new Error('Limited ticket access only allows your own tickets'),{status:403});
    }
    const isTicketCreator = Number(ticket?.created_by_user_id || 0) === Number(req.user?.id || 0);
    let canView = (String(ticket.topic || '').toLowerCase() === 'people_operations' && isTicketCreator)
      || (role === 'school_staff' && isTicketCreator && Number(ticket.school_organization_id)>0) || isAgencyAdminUser(req) || role === 'super_admin' || (role === 'client_guardian' && isTicketCreator) || await canWorkDepartmentTicket({ ticket, userId: req.user.id });
    if (!canView && role === 'school_staff' && ticket.client_id) {
      canView = await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
        clientId: ticket.client_id,
        schoolOrganizationId: ticket.school_organization_id,
        schoolStaffUserId: req.user?.id,
        allowNoRoiInterface: true
      });
    }
    if (!canView && ticket.client_id) {
      canView =
        (await canSupervisorAccessClientScope({
          req,
          schoolOrganizationId: ticket.school_organization_id,
          clientId: ticket.client_id
        })) ||
        (role === 'provider' &&
          (await providerAssignedToClientInOrg({
            providerUserId: req.user?.id,
            clientId: ticket.client_id,
            orgId: ticket.school_organization_id
          })));
    }
    if (!canView) throw Object.assign(new Error('Access denied to this support ticket.'),{status:403});
    if (!(await actorCanAccessTicketTopic(req, ticket))) {
      throw Object.assign(new Error('This ticket is routed to a different audience'),{status:403});
    }


  return {role,restrictToOwnTicket,peopleOperationsRequesterOnly:await peopleOperationsRequesterOnly(req,ticket)};
}

export const markSupportTicketReadForViewer = async (req, res, next) => {
  try {
    const ticketId = Number(req.params.id);
    if (!Number.isSafeInteger(ticketId) || ticketId <= 0) return res.status(400).json({ error: { message: 'Invalid ticket id' } });
    const [[ticket]] = await pool.execute('SELECT * FROM support_tickets WHERE id = ? LIMIT 1', [ticketId]);
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });
    await authorizeSupportTicketConversation(req, ticket);
    const now = new Date();
    const requestedBefore = new Date(req.body?.readBefore || now);
    const readBefore = Number.isFinite(requestedBefore.getTime()) && requestedBefore <= now ? requestedBefore : now;
    const unread = req.body?.markUnread === true;
    if(!unread)requireBodyReceiptEpoch(req.body);
    const receipt = await markSupportTicketReadOrdered({ticketId,userId:req.user.id,unread,readBefore,
      messageId:req.body?.lastReadMessageId,observedReadEpoch:req.body?.observedReadEpoch});
    res.json({ticketId,is_unread:unread || !receipt.applied,readAcknowledged:receipt.applied,readEpoch:receipt.readEpoch});
  } catch (e) { next(e); }
};

export const listSupportTicketMessages = async (req, res, next) => {
  try {
    const readEpoch = await captureReadEpoch(req.user.id);
    const readBefore = new Date();
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0] || null;
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const {role,restrictToOwnTicket,peopleOperationsRequesterOnly:requesterOnly} = await authorizeSupportTicketConversation(req,ticket);

    if (String(ticket.created_by_source_key || '').toLowerCase() === 'prehire_portal_chat') {
      try {
        const { syncPortalChatHistoryToTicket } = await import('../services/prehirePortalChatTicket.service.js');
        await syncPortalChatHistoryToTicket(ticketId, Number(ticket.created_by_user_id || 0));
      } catch (err) {
        console.warn('[listSupportTicketMessages] prehire portal sync failed:', err?.message);
      }
    }

    if (!(await hasSupportTicketMessagesTable())) {
      return res.json({ ticket: await ticketForViewer(req,ticket), messages: [] });
    }

    const hasSoftDelete = await hasSupportTicketMessagesSoftDeleteColumns();
    const hasInternal = await hasSupportTicketMessageInternalColumn();
    const hideInternal = requesterOnly || role === 'school_staff' || role === 'client_guardian';
    const messageParams = [ticketId];
    const ownMessageClause = ''; // Own-ticket scope was checked above; include public replies from Support.
    const internalClause = hideInternal && hasInternal ? ' AND COALESCE(m.is_internal, 0) = 0' : '';
    const [mRows] = await pool.execute(
      `SELECT m.*,
              u.first_name AS author_first_name,
              u.last_name AS author_last_name
       FROM support_ticket_messages m
       LEFT JOIN users u ON u.id = m.author_user_id
       WHERE m.ticket_id = ?
         ${ownMessageClause}
         ${internalClause}
       ORDER BY m.created_at ASC, m.id ASC`,
      messageParams
    );
    const list = Array.isArray(mRows) ? mRows : [];
    let normalized = list.map((m) => {
      const decrypted = decryptTicketMessageRow(m);
      if (hasSoftDelete && (m?.is_deleted === 1 || m?.is_deleted === true)) {
        return { ...decrypted, body: '', is_deleted: 1 };
      }
      return decrypted;
    });

    const attachments = await visibleTicketAttachments(req,ticket);
    const staffEmail = !hideInternal && supportsTicketEmailReply(ticket);
    const emailDeliveries = staffEmail ? await listTicketEmailDeliveryMetadata(ticketId) : [];
    const deliveryByMessage = new Map(emailDeliveries.map((d) => [Number(d.ticket_message_id), d]));
    const emailThread = staffEmail ? await resolveSupportTicketEmailThread(ticket) : null;
    const senderOptions = staffEmail ? await listSupportTicketSenderOptions({ ticket, actorUserId: req.user.id }) : [];
    if(staffEmail && (emailThread?.threadTicketIds?.length>1 || emailThread?.canonicalTicketId && Number(emailThread.canonicalTicketId)!==ticketId)) {
      const ids=[...new Set([...(emailThread.threadTicketIds||[]),Number(emailThread.canonicalTicketId)])].filter(id=>id>0&&id!==ticketId);
      const [related]=await pool.execute(`SELECT * FROM support_tickets WHERE id IN (${ids.map(()=>'?').join(',')}) AND agency_id=?`,[...ids,ticket.agency_id]);
      for(const other of related){
        try{await authorizeSupportTicketConversation(req,other);}catch(error){if([403,404].includes(error.status))continue;throw error;}
        const [threadRows]=await pool.execute(`SELECT m.*,u.first_name AS author_first_name,u.last_name AS author_last_name
          FROM support_ticket_messages m JOIN support_ticket_email_messages e ON e.ticket_message_id=m.id
          LEFT JOIN users u ON u.id=m.author_user_id WHERE m.ticket_id=? AND COALESCE(m.is_deleted,0)=0 AND COALESCE(m.is_internal,0)=0
          ORDER BY m.created_at,m.id`,[other.id]);
        for(const delivery of await listTicketEmailDeliveryMetadata(other.id))deliveryByMessage.set(Number(delivery.ticket_message_id),delivery);
        const existingIds=new Set(normalized.map(m=>Number(m.id)));
        normalized.push(...threadRows.filter(m=>!existingIds.has(Number(m.id))).map(decryptTicketMessageRow));
      }
      normalized.sort((a,b)=>new Date(a.created_at)-new Date(b.created_at)||Number(a.id)-Number(b.id));
    }
    const metadata = parseMetadataJson(ticket.ai_draft_metadata_json);

    let faxSource = null;
    if (!hideInternal && ticket.created_by_source_key === 'inbound_fax') {
      const [[source]] = await pool.execute(`SELECT fax_record_id AS faxId,practice_id AS practiceId,agency_id AS agencyId,client_id AS clientId
        FROM inbound_fax_tickets WHERE ticket_id=? AND agency_id=?`, [ticketId, ticket.agency_id]);
      faxSource = source || null;
    }
    res.json({
      ticket: { ...(await ticketForViewer(req,ticket)), fax_source: faxSource },
      readBefore: readBefore.toISOString(),
      readEpoch,
      lastVisibleMessageId: Math.max(0,...normalized.filter(m=>!m.is_deleted && Number(m.ticket_id)===ticketId).map(m=>Number(m.id))),
      messages: normalized.map((m) => ({ ...m, email_delivery: deliveryByMessage.get(Number(m.id)) || null })),
      emailReply: res.locals.emailReply || res.locals.websiteEmailReply || null,
      senderOptions,
      forwardHistory: hideInternal ? [] : await ticketForwardHistory(ticket),
      emailReceipts: staffEmail ? await listTicketEmailReceipts(ticket) : [],
      assignmentHistory: hideInternal ? [] : await ticketAssignmentHistory(ticket),
      canonicalTicketId: emailThread?.canonicalTicketId || null,
      lastMessageId: Math.max(0, ...list.filter((m) => !m.is_deleted).map((m) => Number(m.id))),
      draftSnapshotId: hideInternal ? null : metadata?.draftSnapshotId || null,
      draftThreadRevision: hideInternal ? null : metadata?.threadRevision ?? null,
      draftWarnings: hideInternal ? [] : metadata?.reviewWarnings || [],
      attachments
    });
  } catch (e) {
    next(e);
  }
};

export const createSupportTicketMessage = async (req, res, next) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const body = String(req.body?.body || '').trim();
    const parentMessageIdRaw = req.body?.parentMessageId ?? null;
    const parentMessageId =
      parentMessageIdRaw === null || parentMessageIdRaw === undefined || String(parentMessageIdRaw).trim() === ''
        ? null
        : parseInt(parentMessageIdRaw, 10);
    if (!body) return res.status(400).json({ error: { message: 'body is required' } });

    const wantInternal =
      req.body?.isInternal === true || req.body?.isInternal === 1 || req.body?.isInternal === '1';
    const role = String(req.user?.role || '').toLowerCase();
    if (wantInternal && (role === 'school_staff' || role === 'client_guardian')) {
      return res.status(403).json({ error: { message: 'Cannot post internal notes' } });
    }

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0] || null;
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    let access = null;
    const isTicketCreator = Number(ticket?.created_by_user_id || 0) === Number(req.user?.id || 0);
    if (role === 'client_guardian') {
      if (!isTicketCreator) {
        return res.status(403).json({ error: { message: 'Access denied' } });
      }
    } else {
      access = await ensureTicketScopeAccess(req, ticket, { work: false });
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
      if (!(await actorCanAccessTicketTopic(req, ticket))) {
        return res.status(403).json({ error: { message: 'This ticket is routed to a different audience' } });
      }
    }

    const conversationAccess = await authorizeSupportTicketConversation(req,ticket);
    if (wantInternal && conversationAccess.peopleOperationsRequesterOnly) return res.status(403).json({error:{message:'People Operations permission is required to post internal notes.'}});

    if (!(await hasSupportTicketMessagesTable())) {
      return res.status(409).json({ error: { message: 'Ticket messages are not enabled (missing migration)' } });
    }

    const schedulerOwnOnly = role === 'school_staff'
      ? await isSchedulerForSchool({
          userId: req.user?.id,
          schoolOrganizationId: ticket.school_organization_id,
          userEmail: req.user?.email || req.user?.username || null
        })
      : false;

    // Client-scoped tickets: allow school_staff, agency admin/support/staff, and assigned providers to post.
    if (ticket.client_id && role !== 'client_guardian') {
      const limitedStaffOwnTicketOnly =
        role === 'school_staff' &&
        (
          await getSchoolStaffTicketAccessState({
            req,
            schoolOrganizationId: ticket.school_organization_id,
            clientId: ticket.client_id
          })
        ) === 'limited';
      if ((limitedStaffOwnTicketOnly || schedulerOwnOnly) && Number(ticket?.created_by_user_id || 0) !== Number(req.user?.id || 0)) {
        return res.status(403).json({ error: { message: 'Limited ticket access only allows replying to your own tickets' } });
      }
      let canPost = (role === 'school_staff' && isTicketCreator) || isAgencyAdminUser(req) || role === 'super_admin' || await canWorkDepartmentTicket({ ticket, userId: req.user.id });
      if (!canPost && role === 'school_staff') {
        canPost = await ClientSchoolStaffRoiAccess.schoolStaffHasActiveRoiAccess({
          clientId: ticket.client_id,
          schoolOrganizationId: ticket.school_organization_id,
          schoolStaffUserId: req.user?.id,
          allowNoRoiInterface: true
        });
      }
      if (!canPost) {
        canPost =
          (await canSupervisorAccessClientScope({
            req,
            schoolOrganizationId: ticket.school_organization_id,
            clientId: ticket.client_id
          })) ||
          (role === 'provider' &&
            (await providerAssignedToClientInOrg({
              providerUserId: req.user?.id,
              clientId: ticket.client_id,
              orgId: ticket.school_organization_id
            })));
      }
      if (!canPost) return res.status(403).json({ error: { message: 'Access denied' } });
      // Validate client still belongs to org (avoids cross-org leakage)
      const okClient = await ensureClientInOrg({ clientId: ticket.client_id, schoolOrganizationId: ticket.school_organization_id });
      if (!okClient.ok) return res.status(okClient.status).json({ error: { message: okClient.message } });
    }

    const hasSoftDelete = await hasSupportTicketMessagesSoftDeleteColumns();

    // Parent pointer is best-effort; if invalid, treat as top-level.
    let parentId = null;
    if (parentMessageId && Number.isFinite(parentMessageId) && parentMessageId > 0) {
      try {
        const [pRows] = await pool.execute(
          `SELECT id${hasSoftDelete ? ', is_deleted' : ''} FROM support_ticket_messages WHERE id = ? AND ticket_id = ? LIMIT 1`,
          [parentMessageId, ticketId]
        );
        const p = pRows?.[0] || null;
        const isDeleted = hasSoftDelete ? (p?.is_deleted === 1 || p?.is_deleted === true) : false;
        if (p?.id && !isDeleted) parentId = parentMessageId;
      } catch {
        parentId = null;
      }
    }

    if (supportsTicketEmailReply(ticket) && !conversationAccess.peopleOperationsRequesterOnly && !wantInternal && (isAgencyAdminUser(req) || await canWorkDepartmentTicket({ ticket, userId: req.user.id }))) {
      res.locals.emailReply = await sendSupportTicketEmailReply({
        ticketId, actorUserId: req.user.id, actorRole: role, body, parentMessageId: parentId,
        senderIdentityId: req.body?.senderIdentityId, senderMode: req.body?.senderMode || 'staff',
        clientRequestId: req.body?.clientRequestId, draftSnapshotId: req.body?.draftSnapshotId,
        expectedLastMessageId: req.body?.expectedLastMessageId, desiredStatus: 'answered'
      });
      return listSupportTicketMessages(req, res, next);
    }

    await insertTicketMessageRow({
      ticketId,
      parentId,
      authorUserId: req.user.id,
      authorRole: String(req.user?.role || ''),
      body,
      requireEncryption: ticket.source_channel === 'email' || ticket.created_by_source_key === 'office_kiosk_support',
      isInternal: wantInternal && (isAgencyAdminUser(req) || role === 'super_admin' || role === 'staff' || role === 'clinical_practice_assistant' || await canWorkDepartmentTicket({ ticket, userId: req.user.id }))
    });

    // Mirror People Ops ticket replies into the candidate's pre-hire portal chat.
    if (!wantInternal) {
      setImmediate(async () => {
        try {
          const { syncTicketReplyToPortalChat } = await import('../services/prehirePortalChatTicket.service.js');
          await syncTicketReplyToPortalChat({
            ticket,
            authorUserId: req.user.id,
            body
          });
        } catch (err) {
          console.warn('[createSupportTicketMessage] prehire portal sync failed:', err?.message);
        }
      });
    }

    // If a school staff member responds on a closed ticket, reopen it.
    if (role === 'school_staff' && String(ticket.status || '').toLowerCase() === 'closed') {
      try {
        await pool.execute(`UPDATE support_tickets SET status = 'open' WHERE id = ?`, [ticketId]);
      } catch {
        // ignore
      }
    }

    if (ticket.source_channel === 'public_web') {
      if (!wantInternal) res.locals.websiteEmailReply = await sendWebsiteTicketReply(ticket, body);
      return await listSupportTicketMessages(req, res, next);
    }

    // People Operations correspondence stays in its permission-scoped app queue.
    // The Google group carries mail only to the two application administrators.
    if (String(ticket.topic || '').toLowerCase()==='people_operations') return listSupportTicketMessages(req,res,next);

    // Best-effort: email other side of the thread (school staff <-> agency team).
    try {
      const agencyId = ticket.agency_id ? Number(ticket.agency_id) : null;
      const orgName = access?.org?.name || `Org #${ticket.school_organization_id}`;
      let clientLabel = '';
      if (ticket.client_id) {
        try {
          const client = await Client.findById(ticket.client_id);
          const name = [client?.first_name, client?.last_name].filter(Boolean).join(' ').trim();
          clientLabel = name || client?.full_name || '';
        } catch {
          clientLabel = '';
        }
      }
      const subjectParts = ['School portal message', ticket.subject || 'Support ticket'];
      if (clientLabel) subjectParts.push(clientLabel);
      const subject = subjectParts.filter(Boolean).join(' — ');
      const text = [
        orgName,
        clientLabel ? `Client: ${clientLabel}` : null,
        '',
        body,
        '',
        'Reply in the school portal.'
      ].filter(Boolean).join('\n');

      const categoryKey = 'school_portal_client_messages';
      const recipients = role === 'school_staff' || conversationAccess.peopleOperationsRequesterOnly
        ? await listAgencySupportRecipients({ agencyId, topic: ticket.topic || 'general' })
        : await schoolTicketReplyRecipients(ticket);

      for (const r of recipients) {
        if (Number(r.id) === Number(req.user?.id)) continue;
        const to = r.email || r.work_email || null;
        if (!to) continue;
        const categoryOk = await isCategoryEnabledForUser({
          userId: r.id,
          agencyId: agencyId || null,
          categoryKey
        });
        if (!categoryOk) continue;
        const decision = await NotificationGatekeeperService.decideChannels({
          userId: r.id,
          context: { severity: 'info' }
        });
        if (!decision?.email) continue;
        await sendNotificationEmail({
          agencyId: agencyId || null,
          triggerKey: categoryKey,
          to,
          subject,
          text,
          html: null,
          source: 'auto',
          userId: r.id,
          templateType: 'school_portal_message',
          templateId: null
        });
      }
    } catch {
      // ignore email failures
    }

    // Return updated thread
    return await listSupportTicketMessages(req, res, next);
  } catch (e) {
    next(e);
  }
};

export const deleteSupportTicketMessage = async (req, res, next) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    const messageId = parseInt(req.params.messageId, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });
    if (!messageId) return res.status(400).json({ error: { message: 'Invalid message id' } });

    const [tRows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = tRows?.[0] || null;
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (!(await hasSupportTicketMessagesTable())) {
      return res.status(409).json({ error: { message: 'Ticket messages are not enabled (missing migration)' } });
    }
    if (!(await hasSupportTicketMessagesSoftDeleteColumns())) {
      return res.status(409).json({
        error: {
          message:
            'Message deletion is not available. Please contact your administrator to run the support ticket messages migration.'
        }
      });
    }

    const [mRows] = await pool.execute(
      `SELECT id, ticket_id, author_user_id, author_role, is_deleted
       FROM support_ticket_messages
       WHERE id = ? AND ticket_id = ?
       LIMIT 1`,
      [messageId, ticketId]
    );
    const msg = mRows?.[0] || null;
    if (!msg) return res.status(404).json({ error: { message: 'Message not found' } });
    if (msg.is_deleted === 1 || msg.is_deleted === true) {
      return res.json({ ok: true });
    }

    const role = String(req.user?.role || '').toLowerCase();
    const authorRole = String(msg.author_role || '').toLowerCase();
    const isAdminLike = role === 'super_admin' || role === 'admin' || role === 'support' || role === 'staff';
    const isSchoolStaff = role === 'school_staff';
    const isMessageAuthor = Number(msg.author_user_id) === Number(req.user.id);
    const isTicketCreator = Number(ticket.created_by_user_id) === Number(req.user.id);
    const canDelete =
      (isAdminLike && authorRole === 'school_staff') ||
      (isSchoolStaff && (isMessageAuthor || (authorRole === 'school_staff' && isTicketCreator)));
    if (!canDelete) return res.status(403).json({ error: { message: 'You can only delete your own messages.' } });

    await pool.execute(
      `UPDATE support_ticket_messages
       SET is_deleted = 1,
           deleted_at = CURRENT_TIMESTAMP,
           deleted_by_user_id = ?
       WHERE id = ? AND ticket_id = ?`,
      [req.user.id, messageId, ticketId]
    );

    // Best-effort: remove any related notification history entries.
    try {
      await pool.execute(
        `DELETE FROM notifications
         WHERE related_entity_type = 'support_ticket_message'
           AND related_entity_id = ?`,
        [messageId]
      );
    } catch {
      // ignore notification cleanup failures
    }

    return res.json({ ok: true });
  } catch (e) {
    next(e);
  }
};

export const generateSupportTicketResponse = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req)) {
      return res.status(403).json({ error: { message: 'Only admin/support can generate ticket responses' } });
    }

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const [rows] = await pool.execute(
      `SELECT t.*,
              cb.first_name AS created_by_first_name,
              cb.last_name AS created_by_last_name,
              cb.email AS created_by_email,
              s.name AS school_name
       FROM support_tickets t
       LEFT JOIN users cb ON cb.id = t.created_by_user_id
       LEFT JOIN agencies s ON s.id = t.school_organization_id
       WHERE t.id = ?
       LIMIT 1`,
      [ticketId]
    );
    const ticket = rows?.[0] || null;
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (ticket.client_id) {
      const okClient = await ensureClientInOrg({
        clientId: ticket.client_id,
        schoolOrganizationId: ticket.school_organization_id
      });
      if (!okClient.ok) return res.status(okClient.status).json({ error: { message: okClient.message } });
    }

    if (!(await actorCanAccessTicketTopic(req, ticket))) {
      return res.status(403).json({ error: { message: 'This ticket is routed to a different audience' } });
    }
    if (String(ticket.source_channel || '').toLowerCase() === 'email') {
      if (ticket.claimed_by_user_id && Number(ticket.claimed_by_user_id) !== Number(req.user.id)) {
        return res.status(409).json({ error: { message: 'This ticket is claimed by another team member. Reassign it before changing its draft.' } });
      }
      const [messageRows] = await pool.execute(
        `SELECT m.*, u.first_name AS author_first_name, u.last_name AS author_last_name,
           e.direction AS email_direction, e.from_email AS email_from, e.send_status AS email_delivery_status, e.sent_at
         FROM support_ticket_messages m LEFT JOIN users u ON u.id = m.author_user_id
         LEFT JOIN support_ticket_email_messages e ON e.ticket_message_id = m.id
         WHERE m.ticket_id = ? AND COALESCE(m.is_deleted, 0) = 0 ORDER BY m.id ASC`, [ticketId]);
      const revision = Math.max(0, ...messageRows.map((m) => Number(m.id)));
      const [claimants] = await pool.execute('SELECT id, first_name, last_name, role FROM users WHERE id = ?',
        [ticket.claimed_by_user_id || req.user.id]);
      const intake = await ingestTicketAttachmentsFromGmail({ ticket, strict: true });
      const attachments = intake?.attachments || await listTicketAttachments(ticketId);
      const linkedClientFacts = await loadLinkedSupportClientDraftFacts(ticket);
      const generated = await generateSupportEmailDraft({ ticket, ...linkedClientFacts, messages: messageRows, attachments,
        claimant: claimants?.[0] || null,
        regenerationGuidance: String(req.body?.regenerationGuidance || '').trim(),
        headers: intake?.headers || {},
        intakeMessageId: intake?.intakeMessageId || null,
        intakeComplete: intake?.incomplete !== true && intake?.complete !== false });
      const [current] = await pool.execute(
        'SELECT MAX(id) AS revision FROM support_ticket_messages WHERE ticket_id = ? AND COALESCE(is_deleted, 0) = 0', [ticketId]);
      if (Number(current?.[0]?.revision || 0) !== revision) {
        return res.status(409).json({ error: { message: 'A new message arrived while drafting. Refresh the conversation and generate again.' } });
      }
      const snapshot = generated.text ? await recordDraftSnapshot({ ticketId, agencyId: ticket.agency_id,
        actorUserId: req.user.id, body: generated.text || '',
        threadRevision: String(revision), model: generated.modelName, provider: 'vertex',
        sourceEvidence: generated.metadata }) : null;
      const draftSnapshotId = snapshot?.id || snapshot?.snapshotId || snapshot;
      const metadata = { ...parseMetadataJson(ticket.ai_draft_metadata_json), ...intake?.attachmentCompletion, ...intake?.headerMetadata, ...generated.metadata,
        draftSnapshotId, threadRevision: String(revision), suppressed: generated.suppressed,
        suppressionReason: generated.suppressionReason || null };
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [[locked]] = await connection.execute('SELECT claimed_by_user_id FROM support_tickets WHERE id = ? FOR UPDATE', [ticketId]);
        const [[latest]] = await connection.execute('SELECT MAX(id) AS revision FROM support_ticket_messages WHERE ticket_id = ? AND COALESCE(is_deleted, 0) = 0', [ticketId]);
        if (Number(latest?.revision || 0) !== revision || Number(locked?.claimed_by_user_id || 0) !== Number(ticket.claimed_by_user_id || 0)) {
          const error = new Error('The conversation or owner changed while drafting. Refresh and generate again.');
          error.status = 409; throw error;
        }
        await connection.execute(`UPDATE support_tickets SET ai_draft_response = ?, ai_draft_generated_at = CURRENT_TIMESTAMP,
          ai_draft_status = ?, ai_draft_review_state = 'pending', ai_draft_review_note = NULL, ai_draft_reviewed_at = NULL,
          ai_draft_reviewed_by_user_id = NULL, ai_draft_metadata_json = ? WHERE id = ?`,
          [generated.text || null, generated.suppressed ? 'suppressed' : 'needs_review', JSON.stringify(metadata), ticketId]);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
      return res.json({ suggestedAnswer: generated.text || '', draftSources: generated.metadata?.draftSources || [],
        draftSnapshotId, lastMessageId: revision, reviewWarnings: generated.metadata?.reviewWarnings || [],
        suppressed: generated.suppressed, suppressionReason: generated.suppressionReason });
    }

    const readableTicket = decryptTicketRow(ticket);
    if (readableTicket.question === '[Unable to decrypt]') {
      return res.status(503).json({ error: { message: 'The received message could not be read. Retry before generating a reply.' } });
    }
    const createdByName = [ticket.created_by_first_name, ticket.created_by_last_name].filter(Boolean).join(' ').trim();
    const ticketContext = {
      ...readableTicket,
      created_by_name:
        createdByName ||
        ticket?.created_by_email ||
        (ticket?.created_by_source_key ? `${supportTicketSourceLabel(ticket.created_by_source_key)} (external request)` : '')
    };

    let client = null;
    let messages = [];
    if (await hasSupportTicketMessagesTable()) {
      const hasSoftDelete = await hasSupportTicketMessagesSoftDeleteColumns();
      const [mRows] = await pool.execute(
        `SELECT m.*,
                u.first_name AS author_first_name,
                u.last_name AS author_last_name
         FROM support_ticket_messages m
         LEFT JOIN users u ON u.id = m.author_user_id
         WHERE m.ticket_id = ?
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT 20`,
        [ticketId]
      );
      const raw = Array.isArray(mRows) ? mRows : [];
      const filtered = hasSoftDelete
        ? raw.filter((m) => !(m?.is_deleted === 1 || m?.is_deleted === true))
        : raw;
      messages = filtered.reverse().map((m) => ({
        ...decryptTicketMessageRow(m),
        author_name: [m.author_first_name, m.author_last_name].filter(Boolean).join(' ').trim()
      }));
    }
    if (messages.some((message) => message.body === '[Unable to decrypt]')) {
      return res.status(503).json({ error: { message: 'The conversation could not be read. Retry before generating a reply.' } });
    }
    if (!String(ticketContext.question || '').trim() && !messages.some((message) => String(message.body || '').trim())) {
      return res.status(422).json({ error: { message: 'There is no readable message to draft a reply to.' } });
    }

    const grounding = await loadSchoolSupportDraftGrounding({ ticket: ticketContext, messages });
    client = grounding.client;
    // School replies need current administrative facts. Account-note bodies,
    // clinical notes and another conversation's private details are not model context.
    const notes = [];

    // A different conversation can contain another guardian's private details
    // or a provider commitment made for a different case. Use approved library
    // guidance for style, never other tickets' bodies as this student's evidence.
    const recentTickets = [];
    const recentAnswers = [];

    const regenerationGuidance = String(
      req.body?.regenerationGuidance || req.body?.suggestion || ''
    ).trim().slice(0, 2000);

    const intentKey = inferIntentFromTicket(ticketContext);
    let libraryMatches = [];
    let promptNotes = [];
    if (ticket.agency_id) {
      try {
        libraryMatches = await matchReplyLibraryForTicket({
          agencyId: ticket.agency_id,
          schoolOrganizationId: ticket.school_organization_id,
          subject: ticket.subject || ticket.source_email_subject,
          question: ticketContext.question,
          intentKey
        });
      } catch {
        libraryMatches = [];
      }
      try {
        promptNotes = await listActivePromptNotes(ticket.agency_id);
      } catch {
        promptNotes = [];
      }
    }

    const draftSources = [...buildManualDraftSources({
      ticket: ticketContext,
      client,
      messages,
      notes,
      recentTickets,
      recentAnswers,
      libraryMatches,
      promptNotes,
      intentKey,
      regenerationGuidance
    }), ...grounding.sources];

    const prompt = buildSupportTicketResponsePrompt({
      ticket: ticketContext,
      client,
      messages,
      notes,
      recentTickets,
      recentAnswers,
      regenerationGuidance,
      intentKey,
      grounding
    })
      + buildReplyLibraryPromptBlock(libraryMatches)
      + await buildAgencyPromptGuardrailsBlock(ticket.agency_id);

    const generationOptions = {
      prompt,
      temperature: regenerationGuidance ? 0.35 : 0.2,
      maxOutputTokens: 2800,
      sensitive: true,
      vertexOnly: true
    };
    const recordReply = schoolSupportRecordReply(grounding);
    let generated = recordReply ? { text: recordReply, modelName: 'school-records-v1', provider: 'records', latencyMs: 0 } : await callGeminiText(generationOptions);
    const invalidDraft = (text) => validateSchoolSupportReply(text, grounding, messages).length > 0 || !String(text || '').trim()
      || /\{\{[^}]+\}\}|\[(?:your|staff|sender|recipient|first|last|full|client|school|email|phone|name|signature)[^\]]*\]/i.test(text)
      || /(?:your|the|received)\s+(?:message|question|request)\s+(?:(?:seems?|appears?)\s+(?:to be\s+)?)?(?:is\s+|was\s+)?(?:empty|blank)|(?:no|without any)\s+(?:message|question|request)(?:\s+(?:text|content|details))?\s+(?:was\s+)?(?:included|provided|received)/i.test(text);
    if (invalidDraft(generated.text)) {
      generated = await callGeminiText({ ...generationOptions, prompt: `${prompt}\n\nThe previous reply was invalid. Read the received text and CURRENT evidence above. Do not expose numeric client identifiers, ask what ROI means, ask for a known client, or invent a provider commitment or calendar change. State only verified facts and explicit unknowns. Return a complete reply body with no placeholders or signature.` });
    }
    if (invalidDraft(generated.text)) {
      return res.status(422).json({ error: { message: 'The reply draft needs correction. Regenerate it or write a reply.' } });
    }
    const { text, modelName, provider, latencyMs } = generated;

    if (libraryMatches.length) {
      recordReplyLibraryUsage(libraryMatches.map((m) => m.id)).catch(() => {});
    }

    const suggestedAnswer = String(text || '').trim();
    if (suggestedAnswer) {
      try {
        await pool.execute(
          `UPDATE support_tickets
           SET ai_draft_response = ?,
               ai_draft_review_state = 'pending',
               ai_draft_reviewed_at = NULL,
               ai_draft_reviewed_by_user_id = NULL,
               ai_draft_review_note = NULL
           WHERE id = ?`,
          [suggestedAnswer, ticketId]
        );
      } catch {
        // best-effort persist
      }
    }

    try {
      await persistTicketDraftSources(ticketId, draftSources, {
        lastDraftOrigin: regenerationGuidance ? 'regenerate_with_guidance' : 'generate_response',
        schoolGroundingStatus: grounding.status,
        matchedClientInitials: grounding.client?.initials || null,
        groundingWarnings: grounding.warnings
      });
    } catch {
      // best-effort
    }

    res.json({
      suggestedAnswer,
      modelName,
      provider,
      latencyMs,
      intentKey,
      librarySources: summarizeLibrarySources(libraryMatches),
      draftSources,
      usedRecentAnswers: recentAnswers.length,
      usedThreadMessages: messages.length,
      regenerationGuidance: regenerationGuidance || null
    });
  } catch (e) {
    next(e);
  }
};

export const reviewSupportTicketDraft = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req)) {
      return res.status(403).json({ error: { message: 'Only admin/support can review ticket drafts' } });
    }

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const state = String(req.body?.state || '').trim().toLowerCase();
    const note = String(req.body?.note || '').trim();
    if (!['accepted', 'edited', 'rejected', 'needs_review'].includes(state)) {
      return res.status(400).json({ error: { message: 'state must be accepted, edited, rejected, or needs_review' } });
    }

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0] || null;
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    await pool.execute(
      `UPDATE support_tickets
       SET ai_draft_review_state = ?,
           ai_draft_review_note = ?,
           ai_draft_reviewed_by_user_id = ?,
           ai_draft_reviewed_at = CURRENT_TIMESTAMP,
           approved_by_user_id = CASE
             WHEN ? IN ('accepted', 'edited') THEN ?
             ELSE approved_by_user_id
           END
       WHERE id = ?`,
      [state, note || null, req.user.id, state, req.user.id, ticketId]
    );

    if (state === 'rejected' && note) {
      createPromptNoteFromRejection({
        ticket,
        note,
        createdByUserId: req.user.id
      }).catch(() => {});
    }

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(out?.[0] || null);
  } catch (e) {
    next(e);
  }
};

export const markSupportTicketDraftSent = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req)) {
      return res.status(403).json({ error: { message: 'Only admin/support can mark draft tickets sent' } });
    }

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const note = String(req.body?.note || '').trim();
    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0] || null;
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (String(ticket.source_channel || '').toLowerCase() === 'email') {
      return res.status(409).json({ error: { message: 'Email delivery is recorded automatically when a reply is sent.' } });
    }

    await pool.execute(
      `UPDATE support_tickets
       SET sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP),
           approved_by_user_id = COALESCE(approved_by_user_id, ?),
           ai_draft_review_state = CASE
             WHEN COALESCE(ai_draft_review_state, '') = '' THEN 'accepted'
             ELSE ai_draft_review_state
           END,
           ai_draft_review_note = CASE
             WHEN ? <> '' THEN ?
             ELSE ai_draft_review_note
           END,
           ai_draft_reviewed_by_user_id = COALESCE(ai_draft_reviewed_by_user_id, ?),
           ai_draft_reviewed_at = COALESCE(ai_draft_reviewed_at, CURRENT_TIMESTAMP)
       WHERE id = ?`,
      [req.user.id, note, note, req.user.id, ticketId]
    );

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(out?.[0] || null);
  } catch (e) {
    next(e);
  }
};

export const answerSupportTicket = async (req, res, next) => {
  try {
    if (!['admin','support','super_admin'].includes(String(req.user?.role||'').toLowerCase())) {
      return res.status(403).json({ error: { message: 'Only admin/support can answer support tickets' } });
    }

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const answer = String(req.body?.answer || '').trim();
    const status = req.body?.status ? String(req.body.status).trim().toLowerCase() : 'answered';
    const closeOnRead = req.body?.closeOnRead === true || req.body?.closeOnRead === 1 || req.body?.closeOnRead === '1';
    const aiDraftDecisionRaw = String(req.body?.aiDraftDecision || '').trim().toLowerCase();
    const aiDraftDecision = ['accepted', 'edited', 'rejected', 'needs_review'].includes(aiDraftDecisionRaw)
      ? aiDraftDecisionRaw
      : null;
    const aiDraftReviewNote = String(req.body?.aiDraftReviewNote || '').trim();
    if (!answer) return res.status(400).json({ error: { message: 'answer is required' } });
    if (!['answered', 'closed', 'open'].includes(status)) {
      return res.status(400).json({ error: { message: 'status must be open, answered, or closed' } });
    }

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (!(await actorCanAccessTicketTopic(req, ticket))) {
      return res.status(403).json({ error: { message: 'This ticket is routed to a different audience' } });
    }
    if(ticket.created_by_source_key==='insurance_card_review'){
      return res.status(409).json({error:{message:'Open the linked billing review to approve cards or request a replacement.'}});
    }
    if (supportsTicketEmailReply(ticket)) {
      const emailReply = await sendSupportTicketEmailReply({
        ticketId, actorUserId: req.user.id, actorRole: req.user.role, body: answer,
        senderIdentityId: req.body?.senderIdentityId, senderMode: req.body?.senderMode || 'staff',
        clientRequestId: req.body?.clientRequestId, draftSnapshotId: req.body?.draftSnapshotId,
        expectedLastMessageId: req.body?.expectedLastMessageId, desiredStatus: status
      });
      const [updated] = await pool.execute('SELECT * FROM support_tickets WHERE id = ?', [ticketId]);
      return res.json({ ...(await ticketForViewer(req,updated?.[0])), emailReply });
    }

    // Enforce ownership:
    // - If already claimed by another user, block answering.
    // - If unclaimed, auto-claim to the current user.
    const claimedBy = ticket.claimed_by_user_id ? Number(ticket.claimed_by_user_id) : null;
    if (claimedBy && claimedBy !== Number(req.user.id)) {
      return res.status(409).json({ error: { message: 'Ticket is already claimed by another team member' } });
    }

    if (!claimedBy) await setTicketAssignment({ticketId,agencyId:ticket.agency_id,actorUserId:req.user.id,assigneeUserId:req.user.id,kind:'claimed'});

    const hasCloseOnRead = await hasSupportTicketsCloseOnReadColumn();
    const hasEnc = await hasSupportTicketEncryptionColumns();
    const aEnc = hasEnc ? prepareEncryptedTicketText(answer) : { plain: answer, ciphertext: null, iv: null, authTag: null, keyId: null };

    if (ticket.created_by_source_key === 'office_kiosk_support' && !aEnc.encrypted) return res.status(503).json({error:{message:'Secure message encryption is unavailable.'}});

    if (hasEnc && hasCloseOnRead) {
      await pool.execute(
        `UPDATE support_tickets
         SET answer = ?, status = ?, answered_by_user_id = ?, answered_at = CURRENT_TIMESTAMP, close_on_read = ?,
             answer_ciphertext = ?, answer_iv = ?, answer_auth_tag = ?, answer_encryption_key_id = ?
         WHERE id = ?`,
        [aEnc.plain, status, req.user.id, closeOnRead ? 1 : 0, aEnc.ciphertext, aEnc.iv, aEnc.authTag, aEnc.keyId, ticketId]
      );
    } else if (hasEnc) {
      await pool.execute(
        `UPDATE support_tickets
         SET answer = ?, status = ?, answered_by_user_id = ?, answered_at = CURRENT_TIMESTAMP,
             answer_ciphertext = ?, answer_iv = ?, answer_auth_tag = ?, answer_encryption_key_id = ?
         WHERE id = ?`,
        [aEnc.plain, status, req.user.id, aEnc.ciphertext, aEnc.iv, aEnc.authTag, aEnc.keyId, ticketId]
      );
    } else if (hasCloseOnRead) {
      await pool.execute(
        `UPDATE support_tickets
         SET answer = ?, status = ?, answered_by_user_id = ?, answered_at = CURRENT_TIMESTAMP, close_on_read = ?
         WHERE id = ?`,
        [answer, status, req.user.id, closeOnRead ? 1 : 0, ticketId]
      );
    } else {
      await pool.execute(
        `UPDATE support_tickets
         SET answer = ?, status = ?, answered_by_user_id = ?, answered_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [answer, status, req.user.id, ticketId]
      );
    }

    // Record AI draft review state when this ticket has a draft.
    let finalDecision = null;
    if (ticket?.ai_draft_response) {
      const normalizedDraft = String(ticket.ai_draft_response || '').trim();
      const normalizedAnswer = String(answer || '').trim();
      const inferredDecision = normalizedDraft && normalizedDraft === normalizedAnswer ? 'accepted' : 'edited';
      finalDecision = aiDraftDecision || inferredDecision;
      await pool.execute(
        `UPDATE support_tickets
         SET ai_draft_review_state = ?,
             ai_draft_review_note = ?,
             ai_draft_reviewed_by_user_id = ?,
             ai_draft_reviewed_at = CURRENT_TIMESTAMP,
             approved_by_user_id = CASE
               WHEN ? IN ('accepted', 'edited') THEN ?
               ELSE approved_by_user_id
             END
         WHERE id = ?`,
        [finalDecision, aiDraftReviewNote || null, req.user.id, finalDecision, req.user.id, ticketId]
      );
    }

    const didPromoteToLibrary = !!(req.body?.promoteToLibrary && (
      req.body.promoteToLibrary === true
      || req.body.promoteToLibrary === 1
      || req.body.promoteToLibrary === '1'
      || typeof req.body.promoteToLibrary === 'object'
    ));
    if (ticket?.ai_draft_response && finalDecision === 'edited') {
      createProposalFromEditedAnswer({
        ticket,
        originalDraft: ticket.ai_draft_response,
        finalAnswer: answer,
        createdByUserId: req.user.id,
        skipIfPromoted: didPromoteToLibrary
      }).catch(() => {});
    }
    if (finalDecision === 'rejected' && aiDraftReviewNote) {
      createPromptNoteFromRejection({
        ticket,
        note: aiDraftReviewNote,
        createdByUserId: req.user.id
      }).catch(() => {});
    }

    // Best-effort: store an AI summary when closing.
    if (status === 'closed') {
      try {
        const decryptedTicket = decryptTicketRow(ticket);
        const summary = await maybeGenerateGeminiSummary({ question: decryptedTicket?.question || '', answer });
        if (summary) {
          await pool.execute(`UPDATE support_tickets SET ai_summary = ? WHERE id = ?`, [summary, ticketId]);
        }
      } catch {
        // ignore; best-effort only
      }
    }

    // Best-effort: also append the answer as a message in the thread (when enabled).
    try {
      if (await hasSupportTicketMessagesTable()) {
        await insertTicketMessageRow({
          ticketId,
          parentId: null,
          authorUserId: req.user.id,
          authorRole: String(req.user?.role || ''),
          body: answer,
          isInternal: false
        });
      }
    } catch {
      // best-effort only
    }

    // For inbound email tickets, send the approved answer from schoolreply@ (or proposedReplyFrom).
    let emailReply = null;
    const sendEmailReply = req.body?.sendEmailReply !== false && req.body?.sendEmailReply !== 0 && req.body?.sendEmailReply !== '0';
    if (sendEmailReply && ticket.source_channel === 'public_web') emailReply = await sendWebsiteTicketReply(ticket, answer);
    if (sendEmailReply && String(ticket.source_channel || '').toLowerCase() === 'email' && ticket.source_email_from) {
      try {
        let meta = null;
        try {
          meta = typeof ticket.ai_draft_metadata_json === 'string'
            ? JSON.parse(ticket.ai_draft_metadata_json)
            : (ticket.ai_draft_metadata_json || null);
        } catch {
          meta = null;
        }
        const proposedFrom = String(meta?.proposedReplyFrom || '').trim().toLowerCase() || 'schoolreply@itsco.health';
        const identity = ticket.topic === 'technology'
          ? await EmailSenderIdentity.findByAgencyAndIdentityKey(ticket.agency_id, 'technology')
          : (await EmailSenderIdentity.findByAgencyAndIdentityKey(ticket.agency_id, 'schoolreply')) ||
            (await EmailSenderIdentity.findByFromEmail(proposedFrom, { preferAgencyId: ticket.agency_id })) ||
            (await EmailSenderIdentity.findByFromEmail('schoolreply@itsco.health', { preferAgencyId: ticket.agency_id }));

        if (identity?.id) {
          const subjectBase = String(ticket.source_email_subject || ticket.subject || 'Your school message').trim();
          const replySubject = /^re:/i.test(subjectBase) ? subjectBase : `Re: ${subjectBase}`;
          const sendResult = await sendEmailFromIdentity({
            senderIdentityId: identity.id,
            replyToOverride: ticket.topic === 'technology' ? identity.from_email : null,
            to: String(ticket.source_email_from).trim(),
            subject: replySubject,
            text: answer,
            inReplyTo: ticket.source_email_message_id || null,
            references: ticket.source_email_message_id || null,
            threadId: ticket.source_email_thread_id || null,
            source: 'manual'
          });
          emailReply = {
            sent: !sendResult?.skipped,
            skipped: !!sendResult?.skipped,
            from: identity.from_email,
            to: ticket.source_email_from,
            result: sendResult || null
          };
          if (!sendResult?.skipped) {
            await pool.execute(
              `UPDATE support_tickets
               SET sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP),
                   approved_by_user_id = COALESCE(approved_by_user_id, ?)
               WHERE id = ?`,
              [req.user.id, ticketId]
            );
          }
        } else {
          emailReply = { sent: false, skipped: true, reason: 'schoolreply_identity_missing' };
        }
      } catch (emailErr) {
        emailReply = { sent: false, skipped: true, reason: emailErr?.message || 'email_send_failed' };
      }
    }

    const [rows2] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    const enriched = await ticketForViewer(req,rows2?.[0] || null);

    let promotedLibraryEntry = null;
    const promoteRaw = req.body?.promoteToLibrary;
    if (promoteRaw && (promoteRaw === true || promoteRaw === 1 || promoteRaw === '1' || typeof promoteRaw === 'object')) {
      try {
        const promoteOpts = typeof promoteRaw === 'object' ? promoteRaw : {};
        promotedLibraryEntry = await promoteTicketAnswerToLibrary({
          ticket: rows2?.[0] || ticket,
          answer,
          title: promoteOpts.title,
          intentKey: promoteOpts.intentKey,
          schoolOrganizationId: promoteOpts.schoolOrganizationId,
          createdByUserId: req.user.id
        });
      } catch {
        promotedLibraryEntry = null;
      }
    }

    if (String(rows2?.[0]?.source_channel || ticket?.source_channel || '').toLowerCase() === 'email') {
      try {
        const { queueTicketAnswerEmbeddingIndex } = await import('../services/schoolSupportReplyRetrieval.service.js');
        queueTicketAnswerEmbeddingIndex(rows2?.[0] || ticket, { answer });
      } catch {
        // best-effort
      }
    }

    res.json(enriched ? { ...enriched, emailReply, promotedLibraryEntry } : { emailReply, promotedLibraryEntry });
  } catch (e) {
    next(e);
  }
};

export const claimSupportTicket = async (req, res, next) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });
    const role = await supportTicketReplyRole(req.user, ticket);
    const canClaim = ['admin', 'super_admin', 'support'].includes(role);
    if (!role || (!canClaim && !isStaffAccount(req.user))) {
      return res.status(403).json({ error: { message: 'Only authorized ticket staff can claim this ticket.' } });
    }
    req = Object.assign(Object.create(req), { user: { ...req.user, role } });

    if (!canClaim && !(String(ticket.topic || '').toLowerCase()==='people_operations' && await peopleOperationsWorkAccess(req,ticket.agency_id))) {
      return res.status(403).json({error:{message:'Only authorized ticket staff can claim this ticket.'}});
    }
    if (!isAgencyAdminUser(req) && role !== 'school_staff' && !await canWorkDepartmentTicket({ ticket, userId: req.user.id })) {
      return res.status(403).json({ error: { message: 'You can manage only tickets for your assigned agency groups' } });
    }

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
    if (!(await actorCanAccessTicketTopic(req, ticket))) {
      return res.status(403).json({ error: { message: 'This ticket is routed to a different audience' } });
    }

    const canonical=await resolveSupportTicketEmailThread(ticket);
    if(canonical.canonicalTicketId!==Number(ticket.id))return res.status(409).json({error:{message:`Open ticket #${canonical.canonicalTicketId} to manage this conversation`},canonicalTicketId:canonical.canonicalTicketId});

    const claimedBy = ticket.claimed_by_user_id ? Number(ticket.claimed_by_user_id) : null;
    if (claimedBy && claimedBy !== Number(req.user.id)) {
      return res.status(409).json({ error: { message: 'Ticket is already claimed by another team member' } });
    }
    if (claimedBy === Number(req.user.id)) {
      const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
      return res.json(out?.[0] || null);
    }

    await setTicketAssignment({ticketId,agencyId:ticket.agency_id,actorUserId:req.user.id,assigneeUserId:req.user.id,kind:'claimed'});

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(out?.[0] || null);
  } catch (e) {
    next(e);
  }
};

export const unclaimSupportTicket = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const canUnclaim = role === 'school_staff' || isAgencyAdminUser(req) || role === 'super_admin' || await actorCanUseDepartmentTickets(req);
    if (!canUnclaim) {
      return res.status(403).json({ error: { message: 'Only staff/admin/support can unclaim support tickets' } });
    }

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });
    if (!isAgencyAdminUser(req) && role !== 'school_staff' && !await canWorkDepartmentTicket({ ticket, userId: req.user.id })) {
      return res.status(403).json({ error: { message: 'You can manage only tickets for your assigned agency groups' } });
    }

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const claimedBy = ticket.claimed_by_user_id ? Number(ticket.claimed_by_user_id) : null;
    if (!claimedBy) {
      const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
      return res.json(out?.[0] || null);
    }

    // Only the current claimant can unclaim, except super_admin who can unassign for ops.
    if (claimedBy !== Number(req.user.id) && !isSuperAdmin(req)) {
      return res.status(403).json({ error: { message: 'Only the current claimant can unclaim this ticket' } });
    }

    await setTicketAssignment({ticketId,agencyId:ticket.agency_id,actorUserId:req.user.id,previousUserId:claimedBy,kind:'unassigned'});

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(out?.[0] || null);
  } catch (e) {
    next(e);
  }
};

async function assignmentEligibility(ticket, user, departmentKeys) {
  if (String(ticket.topic || '').toLowerCase() === 'people_operations' && !await canAccessPeopleOperations(user.id, ticket.agency_id)) {
    return 'Assignee does not have People Operations access for this organization';
  }
  if (String(ticket.topic || '').toLowerCase() === 'credentialing' && !(await canAccessCredentialing(user, ticket.agency_id))) {
    return 'Assignee does not have credentialing access';
  }
  if (departmentKeys.length && !(await canWorkDepartmentTicket({ ticket, userId: user.id, departmentKeys }))) {
    return 'Assignee does not have permission for this agency group';
  }
  const canAccessScope = await userCanAccessTicketOrgScope({
    userId: user.id,
    role: user.role,
    schoolOrganizationId: ticket.school_organization_id,
    agencyId: ticket.agency_id
  });
  return canAccessScope ? null : 'Assignee does not have access to this ticket scope';
}

export const listSupportTicketAssignees = async (req, res, next) => {
  try {
    const scopeOrgId = req.query?.agencyId ? parseInt(req.query.agencyId, 10) : null;
    if (!scopeOrgId) return res.status(400).json({ error: { message: 'agencyId is required' } });

    const role = String(req.user?.role || '').toLowerCase();
    const canView = canManageTicketAssignments(req) || role === 'super_admin';
    if (!canView) return res.status(403).json({ error: { message: 'Access denied' } });

    const org = await Agency.findById(scopeOrgId);
    if (!org) return res.status(404).json({ error: { message: 'Organization not found' } });

    const orgType = String(org.organization_type || '').toLowerCase().trim();
    let targetAgencyId = null;
    if (!orgType || ['agency','parent','organization','life_coach','consultant'].includes(orgType)) {
      const access = await ensureAgencyAccess(req, scopeOrgId);
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
      targetAgencyId = scopeOrgId;
    } else {
      const access = await ensureOrgAccess(req, scopeOrgId);
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });
      targetAgencyId = await resolveActiveAgencyIdForOrg(scopeOrgId);
      if (!targetAgencyId) {
        return res.status(403).json({ error: { message: 'No active parent agency found for this organization' } });
      }
    }

    if (req.query?.ticketId != null) {
      const ticketId = Number(req.query.ticketId);
      if (!Number.isSafeInteger(ticketId) || ticketId < 1) {
        return res.status(400).json({ error: { message: 'Invalid ticket id' } });
      }
      const [[ticket]] = await pool.execute('SELECT * FROM support_tickets WHERE id = ? AND agency_id = ?', [ticketId, targetAgencyId]);
      if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });
      const access = await ensureTicketScopeAccess(req, ticket);
      if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

      const rows = String(ticket.topic || '').toLowerCase() === 'people_operations'
        ? await peopleOperationsRecipients(targetAgencyId) : await listEligibleTicketAssignees(targetAgencyId);
      const departmentKeys = await ticketDepartmentKeys(ticket);
      const problems = await Promise.all(rows.map(user => assignmentEligibility(ticket, user, departmentKeys)));
      return res.json({
        users: rows.filter((_, index) => !problems[index]).map(({ id, first_name, last_name }) => ({ id, first_name, last_name })),
        agencyId: Number(targetAgencyId)
      });
    }

    const rows = await listEligibleTicketAssignees(targetAgencyId);
    res.json({
      users: (rows || []).map((u) => ({
        ...u,
        has_billing_access: !!(u.has_billing_access === 1 || u.has_billing_access === true),
        has_payroll_access: !!(u.has_payroll_access === 1 || u.has_payroll_access === true),
        can_manage_credentialing: !!(u.can_manage_credentialing === 1 || u.can_manage_credentialing === true)
      })),
      agencyId: Number(targetAgencyId) || null
    });
  } catch (e) {
    next(e);
  }
};

export const assignSupportTicket = async (req, res, next) => {
  try {
    const canAssign = canManageTicketAssignments(req);
    if (!canAssign) return res.status(403).json({ error: { message: 'Only ticket collaborators can assign tickets' } });

    const ticketId = parseInt(req.params.id, 10);
    const assigneeId = req.body?.assigneeUserId ? parseInt(req.body.assigneeUserId, 10) : null;
    if (!ticketId || !assigneeId) return res.status(400).json({ error: { message: 'ticket id and assigneeUserId are required' } });

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    const canonical=await resolveSupportTicketEmailThread(ticket);
    if(canonical.canonicalTicketId!==Number(ticket.id))return res.status(409).json({error:{message:`Open ticket #${canonical.canonicalTicketId} to manage this conversation`},canonicalTicketId:canonical.canonicalTicketId});

    const eligible = String(ticket.topic || '').toLowerCase() === 'people_operations'
      ? await peopleOperationsRecipients(ticket.agency_id) : await listEligibleTicketAssignees(ticket.agency_id);
    const assignee = eligible.find(user => Number(user.id) === Number(assigneeId));
    if (!assignee) return res.status(400).json({error:{message:'Choose an active ticket team member in this agency. School staff and providers without ticket duties cannot be assigned.'}});

    const problem = await assignmentEligibility(ticket, assignee, await ticketDepartmentKeys(ticket));
    if (problem) return res.status(400).json({ error: { message: problem } });

    const currentlyAssignedUserId = Number(ticket.claimed_by_user_id) || null;
    const expected = req.body.expectedAssigneeUserId;
    if (expected !== undefined && expected !== null && (!Number.isSafeInteger(expected) || expected < 1)) {
      return res.status(400).json({ error: { message: 'Invalid expected owner' } });
    }
    if (expected !== undefined && expected !== currentlyAssignedUserId) {
      return res.status(409).json({ error: { message: 'Ticket ownership changed. Refresh before assigning.' } });
    }
    if (currentlyAssignedUserId === Number(assigneeId)) {
      const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
      return res.json(out?.[0] || null);
    }

    await setTicketAssignment({
      ticketId,
      agencyId: ticket.agency_id,
      actorUserId: req.user.id,
      assigneeUserId: assigneeId,
      previousUserId: currentlyAssignedUserId,
      kind: currentlyAssignedUserId ? 'reassigned' : 'assigned'
    });
    await createSupportTicketAssignmentNotification({
      ticket,
      assigneeUser: assignee,
      assignedByUserId: req.user?.id,
      assignedByUser: req.user
    });

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(out?.[0] || null);
  } catch (e) {
    next(e);
  }
};

export const closeSupportTicket = async (req, res, next) => {
  try {
    const role = String(req.user?.role || '').toLowerCase();
    const canClose = role === 'school_staff' || isAgencyAdminUser(req) || role === 'super_admin' || await actorCanUseDepartmentTickets(req);
    if (!canClose) return res.status(403).json({ error: { message: 'Only staff/admin/support can close tickets' } });

    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
    const ticket = rows?.[0];
    if (!ticket) return res.status(404).json({ error: { message: 'Ticket not found' } });
    if (!isAgencyAdminUser(req) && role !== 'school_staff' && !await canWorkDepartmentTicket({ ticket, userId: req.user.id })) {
      return res.status(403).json({ error: { message: 'You can manage only tickets for your assigned agency groups' } });
    }

    const access = await ensureTicketScopeAccess(req, ticket);
    if (!access.ok) return res.status(access.status).json({ error: { message: access.message } });

    if (!(await actorCanAccessTicketTopic(req, ticket))) {
      return res.status(403).json({ error: { message: 'This ticket is routed to a different audience' } });
    }
    if(ticket.created_by_source_key==='insurance_card_review'){
      return res.status(409).json({error:{message:'Open the linked billing review to approve cards or request a replacement.'}});
    }
    if (req.body?.reason === 'no_reply_needed') {
      await closeTicketWithoutReply({ ticket, user: req.user, expectedLastMessageId: req.body.expectedLastMessageId });
    } else {
      await pool.execute("UPDATE support_tickets SET status = 'closed' WHERE id = ?", [ticketId]);
      if (await hasSupportTicketMessagesTable()) {
        await insertTicketMessageRow({ ticketId, parentId: null, authorUserId: req.user.id,
          authorRole: String(req.user.role || ''), body: 'Ticket closed', isInternal: true,
          requireEncryption: ticket.source_channel === 'email' });
      }
    }

    const [out] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ?`, [ticketId]);
    res.json(out?.[0] || null);
  } catch (e) {
    next(e);
  }
};

async function listProvidersAssignedToClientInSchool({ clientId, schoolOrganizationId }) {
  const cid = parseInt(String(clientId), 10);
  const sid = parseInt(String(schoolOrganizationId), 10);
  if (!cid || !sid) return [];
  const byId = new Map();
  try {
    const [cpaRows] = await pool.execute(
      `SELECT DISTINCT u.id, u.first_name, u.last_name, u.email, u.role
       FROM client_provider_assignments cpa
       JOIN users u ON u.id = cpa.provider_user_id
       WHERE cpa.client_id = ?
         AND cpa.organization_id = ?
         AND cpa.is_active = TRUE
         AND (u.is_archived = FALSE OR u.is_archived IS NULL)
         AND UPPER(COALESCE(u.status, '')) <> 'ARCHIVED'`,
      [cid, sid]
    );
    for (const r of cpaRows || []) {
      if (r?.id) byId.set(Number(r.id), r);
    }
  } catch (e) {
    const msg = String(e?.message || '');
    const missing =
      msg.includes("doesn't exist") ||
      msg.includes('ER_NO_SUCH_TABLE') ||
      msg.includes('Unknown column') ||
      msg.includes('ER_BAD_FIELD_ERROR');
    if (!missing) throw e;
  }
  try {
    const [cRows] = await pool.execute(
      `SELECT id, provider_id, organization_id FROM clients WHERE id = ? LIMIT 1`,
      [cid]
    );
    const crow = cRows?.[0] || null;
    const pid = crow?.provider_id ? Number(crow.provider_id) : null;
    if (pid && Number(crow.organization_id) === sid && !byId.has(pid)) {
      const [uRows] = await pool.execute(
        `SELECT id, first_name, last_name, email, role FROM users WHERE id = ? LIMIT 1`,
        [pid]
      );
      const u = uRows?.[0];
      if (u?.id) byId.set(Number(u.id), u);
    }
  } catch {
    // ignore legacy lookup failures
  }
  return Array.from(byId.values()).sort((a, b) => {
    const an = `${a.last_name || ''} ${a.first_name || ''}`.toLowerCase();
    const bn = `${b.last_name || ''} ${b.first_name || ''}`.toLowerCase();
    return an.localeCompare(bn);
  });
}

async function providersEligibleForForward(ticket){
 const providers = ticket.client_id ? await listProvidersAssignedToClientInSchool({clientId:ticket.client_id,schoolOrganizationId:ticket.school_organization_id}) : await listAgencyForwardProviders(ticket.agency_id);
 if (String(ticket.topic || '').toLowerCase() !== 'people_operations' && !(await ticketDepartmentKeys(ticket)).includes('people_operations')) return providers;
 // Keep HR correspondence under the current permission check; personal-inbox
 // copies would retain access after a staff permission is removed.
 return [];
}
export const listClientAssignedProvidersForSupportTicket=async(req,res,next)=>{
 try{
  if(!['admin','super_admin','support'].includes(req.user?.role))return res.status(403).json({error:{message:'Only the support team can forward tickets'}});
  const [[ticket]]=await pool.execute('SELECT * FROM support_tickets WHERE id=?',[Number(req.params.id)]);
  if(!ticket)return res.status(404).json({error:{message:'Ticket not found'}});
  await authorizeSupportTicketConversation(req,ticket);
  const access=await ensureTicketScopeAccess(req,ticket);if(!access.ok)return res.status(access.status).json({error:{message:access.message}});
  res.json({providers:await providersEligibleForForward(ticket)});
 }catch(error){next(error);}
};
export const forwardSupportTicketToProviders=async(req,res,next)=>{
 try{
  if(!['admin','super_admin','support'].includes(req.user?.role))return res.status(403).json({error:{message:'Only Support, Admin and Superadmin can forward tickets'}});
  const [[ticket]]=await pool.execute('SELECT * FROM support_tickets WHERE id=?',[Number(req.params.id)]);
  if(!ticket)return res.status(404).json({error:{message:'Ticket not found'}});
  await authorizeSupportTicketConversation(req,ticket);
  const access=await ensureTicketScopeAccess(req,ticket);if(!access.ok)return res.status(access.status).json({error:{message:access.message}});
  if(String(ticket.topic||'').toLowerCase()==='people_operations'||(await ticketDepartmentKeys(ticket)).includes('people_operations'))return res.status(400).json({error:{message:'Assign this People Operations conversation to another authorized team member.'}});
  const canonical=await resolveSupportTicketEmailThread(ticket);if(canonical.canonicalTicketId!==Number(ticket.id))return res.status(409).json({error:{message:`Open ticket #${canonical.canonicalTicketId} to forward this conversation`}});
  res.json(await forwardTicketToProviderInboxes({ticketId:ticket.id,actorUserId:req.user.id,providerUserIds:req.body?.providerUserIds,note:req.body?.message,requestId:req.body?.clientRequestId},{providerCandidates:providersEligibleForForward}));
 }catch(error){next(error);}
};

async function loadTicketForActionAccess(req, ticketId) {
  const [rows] = await pool.execute(`SELECT * FROM support_tickets WHERE id = ? LIMIT 1`, [ticketId]);
  const ticket = rows?.[0] || null;
  if (!ticket) return { ok: false, status: 404, message: 'Ticket not found' };
  const access = await ensureTicketScopeAccess(req, ticket);
  if (!access.ok) return { ok: false, status: access.status, message: access.message, ticket };
  return { ok: true, ticket, access };
}

export const listSupportTicketActions = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can view ticket actions' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    const actions = await listTicketActionItems(ticketId);
    res.json({ actions });
  } catch (e) {
    next(e);
  }
};

export const suggestSupportTicketActions = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can suggest ticket actions' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    const force = req.body?.force === true || req.body?.force === 1 || req.body?.force === '1';
    const schoolName = loaded.access?.org?.name || null;
    const result = await suggestActionsForTicket({
      ticketId,
      schoolOrganizationId: loaded.ticket.school_organization_id,
      schoolName,
      force
    });
    const actions = await listTicketActionItems(ticketId);
    const planResult = await buildAndPersistResponsePlanForTicket(ticketId).catch(() => ({ plan: null }));
    res.json({ ...result, actions, responsePlan: planResult?.plan || null });
  } catch (e) {
    next(e);
  }
};

export const approveSupportTicketAction = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can approve ticket actions' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    const actionId = parseInt(req.params.actionId, 10);
    if (!ticketId || !actionId) {
      return res.status(400).json({ error: { message: 'Invalid ticket or action id' } });
    }

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    const payloadOverrides =
      req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : null;

    const result = await approveAndExecuteTicketAction({
      ticketId,
      actionId,
      approvedByUserId: req.user.id,
      payloadOverrides
    });

    const responsePlan = (await buildAndPersistResponsePlanForTicket(ticketId).catch(() => null))?.plan || null;

    res.json({
      ok: true,
      action: result.action,
      temporaryPassword: result.temporaryPassword || undefined,
      responsePlan
    });
  } catch (e) {
    if (e?.statusCode) {
      return res.status(e.statusCode).json({ error: { message: e.message } });
    }
    next(e);
  }
};

export const rejectSupportTicketAction = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can reject ticket actions' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    const actionId = parseInt(req.params.actionId, 10);
    if (!ticketId || !actionId) {
      return res.status(400).json({ error: { message: 'Invalid ticket or action id' } });
    }

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    const reason = String(req.body?.reason || '').trim() || null;
    const result = await rejectTicketAction({
      ticketId,
      actionId,
      approvedByUserId: req.user.id,
      reason
    });

    const responsePlan = (await buildAndPersistResponsePlanForTicket(ticketId).catch(() => null))?.plan || null;

    res.json({ ok: true, action: result.action, responsePlan });
  } catch (e) {
    if (e?.statusCode) {
      return res.status(e.statusCode).json({ error: { message: e.message } });
    }
    next(e);
  }
};

export const getSupportTicketResponsePlan = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can view response plans' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    let plan = await getResponsePlanForTicket(ticketId);
    if (!plan) {
      const built = await buildAndPersistResponsePlanForTicket(ticketId).catch(() => null);
      plan = built?.plan || null;
    }
    res.json({ responsePlan: plan });
  } catch (e) {
    next(e);
  }
};

export const buildSupportTicketResponsePlan = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can build response plans' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    const result = await buildAndPersistResponsePlanForTicket(ticketId);
    res.json({ responsePlan: result?.plan || null });
  } catch (e) {
    next(e);
  }
};

export const dismissSupportTicketResponsePlan = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can dismiss response plans' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });

    const plan = await dismissResponsePlanForTicket(ticketId);
    res.json({ responsePlan: plan });
  } catch (e) {
    next(e);
  }
};

/**
 * GET /api/support-tickets/:id/client-search?q=
 * Agency-wide client search for manual Match linking.
 */
export const searchSupportTicketClients = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can search clients' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    const q = String(req.query?.q || '').trim();
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });
    if (!q || q.length < 2) return res.status(400).json({ error: { message: 'Enter at least 2 characters' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });
    const ticket = loaded.ticket;
    const agencyId = Number(ticket.agency_id || 0);
    const schoolId = Number(ticket.school_organization_id || 0);
    if (!agencyId) return res.json({ clients: [] });

    const { rematchTicketClientsAcrossSchools } = await import(
      '../services/unifiedEmail/crossSchoolClientMatch.service.js'
    );
    const rematch = await rematchTicketClientsAcrossSchools({
      agencyId,
      schoolOrganizationId: schoolId || null,
      schoolName: ticket.school_name || null,
      subject: q,
      bodyText: q,
      existingExtracted: q
    });

    // Also do a direct LIKE search so initials/partial codes always surface.
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const [rows] = await pool.execute(
      `SELECT c.id, c.full_name, c.initials, c.identifier_code, c.organization_id,
              org.name AS organization_name,
              CASE
                WHEN ? > 0 AND EXISTS (
                  SELECT 1 FROM client_organization_assignments coa
                  WHERE coa.client_id = c.id AND coa.organization_id = ? AND coa.is_active = TRUE
                ) THEN 1 ELSE 0
              END AS at_target_school
       FROM clients c
       LEFT JOIN agencies org ON org.id = c.organization_id
       WHERE c.agency_id = ?
         AND (c.status IS NULL OR UPPER(c.status) <> 'ARCHIVED')
         AND (
           c.initials LIKE ? OR c.identifier_code LIKE ? OR c.full_name LIKE ?
           OR c.first_name LIKE ? OR c.last_name LIKE ?
         )
       ORDER BY c.id DESC
       LIMIT 20`,
      [schoolId, schoolId, agencyId, like, like, like, like, like]
    );

    const byId = new Map();
    for (const c of rematch.candidates || []) {
      if (c.clientId) byId.set(c.clientId, c);
    }
    for (const r of rows || []) {
      const id = Number(r.id);
      if (!id || byId.has(id)) continue;
      byId.set(id, {
        clientId: id,
        fullName: r.full_name,
        initials: r.initials,
        identifierCode: r.identifier_code,
        priorSchoolName: Number(r.at_target_school) === 1 ? null : (r.organization_name || null),
        atTargetSchool: Number(r.at_target_school) === 1,
        needsSchoolTransfer: Number(r.at_target_school) !== 1,
        organizationId: Number(r.organization_id) || null,
        score: 0.7,
        targetSchoolName: ticket.school_name || null
      });
    }

    res.json({ clients: Array.from(byId.values()).slice(0, 20) });
  } catch (e) {
    next(e);
  }
};

/**
 * POST /api/support-tickets/:id/link-client
 * Link a client to this ticket. Optionally add (or reactivate) an affiliation
 * at the ticket's school so returning students appear on the Russell roster.
 * Body: { clientId, addToSchool?: boolean, makePrimary?: boolean }
 */
export const linkSupportTicketClient = async (req, res, next) => {
  try {
    if (!isAgencyAdminUser(req) && String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Only admin/support can link clients' } });
    }
    const ticketId = parseInt(req.params.id, 10);
    const clientId = Number(req.body?.clientId || req.body?.client_id || 0);
    const addToSchool = req.body?.addToSchool === true || req.body?.add_to_school === true;
    const makePrimary = req.body?.makePrimary === true || req.body?.make_primary === true;
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });
    if (!clientId) return res.status(400).json({ error: { message: 'clientId is required' } });

    const loaded = await loadTicketForActionAccess(req, ticketId);
    if (!loaded.ok) return res.status(loaded.status).json({ error: { message: loaded.message } });
    const ticket = loaded.ticket;
    if (ticket.source_channel === 'fax' && ticket.created_by_source_key === 'fax_referral') {
      return res.status(409).json({ error: { message: 'File a fax referral through the intake panel to link the client and referrer together.' } });
    }

    // Verify client belongs to the same agency.
    const [clientRows] = await pool.execute(
      `SELECT id, agency_id, full_name, initials, organization_id
       FROM clients WHERE id = ? LIMIT 1`,
      [clientId]
    );
    const clientRow = clientRows?.[0];
    if (!clientRow) return res.status(404).json({ error: { message: 'Client not found' } });
    if (
      Number(ticket.agency_id) > 0
      && Number(clientRow.agency_id) > 0
      && Number(ticket.agency_id) !== Number(clientRow.agency_id)
      && String(req.user?.role || '').toLowerCase() !== 'super_admin'
    ) {
      return res.status(403).json({ error: { message: 'Client is not in this agency' } });
    }

    let affiliation = null;
    if (addToSchool && Number(ticket.school_organization_id) > 0) {
      const { addClientSchoolAffiliation } = await import(
        '../services/unifiedEmail/crossSchoolClientMatch.service.js'
      );
      affiliation = await addClientSchoolAffiliation({
        clientId,
        schoolOrganizationId: ticket.school_organization_id,
        makePrimary,
        actorUserId: req.user?.id || null
      });
    }

    await pool.execute(
      `UPDATE support_tickets SET client_id = ? WHERE id = ?`,
      [clientId, ticketId]
    );

    // Clear match-candidate noise now that a client is linked.
    try {
      const meta = parseMetadataJson(ticket.ai_draft_metadata_json) || {};
      meta.linkedClientId = clientId;
      meta.linkedAt = new Date().toISOString();
      meta.linkedByUserId = req.user?.id || null;
      meta.addToSchool = addToSchool;
      meta.matchReason = 'manual_link';
      await pool.execute(
        `UPDATE support_tickets SET ai_draft_metadata_json = ? WHERE id = ?`,
        [JSON.stringify(meta), ticketId]
      );
    } catch { /* ignore */ }

    const responsePlan = (await buildAndPersistResponsePlanForTicket(ticketId).catch(() => null))?.plan || null;

    res.json({
      ok: true,
      clientId,
      affiliation,
      responsePlan,
      client: {
        id: clientRow.id,
        fullName: clientRow.full_name,
        initials: clientRow.initials
      }
    });
  } catch (e) {
    if (e?.status || e?.statusCode) {
      return res.status(e.status || e.statusCode).json({ error: { message: e.message } });
    }
    next(e);
  }
};

export const listSupportTicketAttachments = async (req, res, next) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    if (!ticketId) return res.status(400).json({ error: { message: 'Invalid ticket id' } });
    const ticket=await loadTicketConversation(req,ticketId);
    const attachments = await visibleTicketAttachments(req,ticket);
    res.json({ attachments });
  } catch (e) {
    next(e);
  }
};

const serveSupportTicketAttachment = async (req, res, next, inlineOnly = false) => {
  try {
    const ticketId = parseInt(req.params.id, 10);
    const attachmentId = parseInt(req.params.attachmentId, 10);
    if (!ticketId || !attachmentId) {
      return res.status(400).json({ error: { message: 'Invalid ticket or attachment id' } });
    }
    const ticket=await loadTicketConversation(req,ticketId);
    const row = await getTicketAttachmentRow(ticketId, attachmentId);
    if(row && !(await ticketAttachmentIsVisible(req,ticket,row))) return res.status(404).json({error:{message:'Attachment not found'}});
    if (!row) return res.status(404).json({ error: { message: 'Attachment not found' } });
    const buffer = await readTicketAttachmentBuffer(row);
    const preview = ticketAttachmentType(buffer, row.file_name);
    if (inlineOnly && preview.disposition !== 'inline') return res.status(415).json({ error: { code: 'ATTACHMENT_PREVIEW_UNAVAILABLE', message: 'This file cannot be previewed safely. Use the download action if you have download access.' } });
    await logAuditEvent(req,{actionType:'support_ticket_attachment_viewed',agencyId:ticket.agency_id,targetType:'support_ticket',targetId:ticket.id,metadata:{attachmentId:Number(row.id)}});
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', preview.mimeType);
    res.setHeader('Content-Disposition', `${preview.disposition}; filename="${preview.filename}"`);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  } catch (e) {
    next(e);
  }
};

// Both entry points retain the same participant, tenant and internal-message checks.
export const downloadSupportTicketAttachment = (req, res, next) => serveSupportTicketAttachment(req, res, next);
export const viewSupportTicketAttachment = (req, res, next) => serveSupportTicketAttachment(req, res, next, true);

export async function loadTicketConversation(req,ticketId){
 if(!Number.isSafeInteger(Number(ticketId))||Number(ticketId)<=0)throw Object.assign(new Error('Invalid ticket id'),{status:400});
 const [[ticket]]=await pool.execute('SELECT * FROM support_tickets WHERE id = ? LIMIT 1',[Number(ticketId)]);
 if(!ticket)throw Object.assign(new Error('Ticket not found'),{status:404});
 await authorizeSupportTicketConversation(req,ticket);return ticket;
}
async function ticketAttachmentIsVisible(req,ticket,row){
 const requesterOnly=await peopleOperationsRequesterOnly(req,ticket);
 if(!row.support_ticket_message_id)return !requesterOnly||Number(row.uploaded_by_user_id)===Number(req.user.id);
 const [[message]]=await pool.execute('SELECT ticket_id,is_internal,is_deleted FROM support_ticket_messages WHERE id=? AND ticket_id=? LIMIT 1',[row.support_ticket_message_id,ticket.id]);
 return !!message && Number(message.is_deleted||0)!==1 && (!(requesterOnly||['school_staff','client_guardian'].includes(String(req.user.role||'').toLowerCase()))||Number(message.is_internal||0)!==1);
}
async function visibleTicketAttachments(req,ticket){
 const rows=await listTicketAttachments(ticket.id),result=[];for(const row of rows)if(await ticketAttachmentIsVisible(req,ticket,row)){const {file_path,...publicRow}=row;result.push(publicRow);}return result;
}
export async function authorizeTicketAttachmentUpload(req,res,next){
 try{if(!['super_admin','admin','support','staff','clinical_practice_assistant','school_staff','provider','provider_plus'].includes(req.user?.role))throw Object.assign(new Error('Use your own school or staff account to attach a file.'),{status:403});req.supportAttachmentTicket=await loadTicketConversation(req,req.params.id);next();}catch(error){next(error);}
}
export async function uploadSupportTicketAttachment(req,res,next){
 try{const ticket=await loadTicketConversation(req,req.params.id);const attachment=await persistSupportTicketAttachment({req,ticket,file:req.file});return res.status(201).json({attachment});}catch(error){next(error);}
}

export async function getSupportTicketEmailPreview(req,res,next){
 try{
  const [[ticket]]=await pool.execute('SELECT * FROM support_tickets WHERE id=?',[Number(req.params.id)]);
  if(!ticket)return res.status(404).json({error:{message:'Ticket not found'}});
  await authorizeSupportTicketConversation(req,ticket);
  const access=await ensureTicketScopeAccess(req,ticket);if(!access.ok)return res.status(access.status).json({error:{message:access.message}});
  if(['school_staff','client_guardian'].includes(req.user.role))return res.status(403).json({error:{message:'Email receipts are available to the ticket team'}});
  const id=Number(req.params.communicationId);if(!Number.isSafeInteger(id)||id<1)return res.status(400).json({error:{message:'Invalid email receipt'}});
  res.json(await ticketEmailPreview(ticket,id));
 }catch(error){next(error);}
}

export async function previewSupportTicketReply(req,res,next){
 try{
  const [[ticket]]=await pool.execute('SELECT * FROM support_tickets WHERE id=?',[Number(req.params.id)]);
  if(!ticket)return res.status(404).json({error:{message:'Ticket not found'}});
  await authorizeSupportTicketConversation(req,ticket);
  const access=await ensureTicketScopeAccess(req,ticket);if(!access.ok)return res.status(access.status).json({error:{message:access.message}});
  if(['school_staff','client_guardian'].includes(req.user.role))return res.status(403).json({error:{message:'Only the ticket team can preview replies'}});
  if(!supportsTicketEmailReply(ticket))return res.status(400).json({error:{message:'This ticket does not have an email recipient'}});
  res.json(await previewTicketReply({ticket,actorUserId:req.user.id,senderIdentityId:req.body?.senderIdentityId,senderMode:req.body?.senderMode,body:req.body?.body}));
 }catch(error){next(error);}
}
