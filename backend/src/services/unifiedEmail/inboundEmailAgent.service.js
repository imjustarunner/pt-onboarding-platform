import { filterSharedMailboxOutreach } from '../unsolicitedOutreach.service.js';
import { listDedicatedSchoolMailboxes, schoolContextForAddresses } from './schoolMailboxContext.service.js';
import { isSchoolWelcomeSupportReply, isTechnologyIdentity, ingestTechnologyEmail, prioritizeTechnologyAddresses, ignoreOutboundTechnologyCopy } from '../technologySupport.service.js';
import { deferredInboundMessages, deferInboundMessage, clearInboundRetry } from './gmailInboundRetry.js';
import { resolvePersonalMailRecipients } from '../groupMailboxRouting.service.js';
import { findDirectSchoolGroup, packetNotificationSubject, recordDirectSchoolGroupEmail, recordSchoolGroupEmail, schoolGroupPersonalAddresses } from '../schoolGroupEmailInbox.service.js';
import pool from '../../config/database.js';
import { googleAuthenticationResults } from '../schoolGmailOwnership.service.js';
import { isExternalTestingMailHeaders } from '../../utils/externalTestingEmail.js';
import { getGmailClient, getImpersonatedUser } from './gmailClient.js';
import { ensureLabelId } from './gmailLabels.js';
import EmailSenderIdentity from '../../models/EmailSenderIdentity.model.js';
import Agency from '../../models/Agency.model.js';
import User from '../../models/User.model.js';
import { sendEmailFromIdentity } from './unifiedEmailSender.service.js';
import { callGeminiText } from '../geminiText.service.js';
import { resolveEffectiveEmailAiPolicy } from '../emailSettings.service.js';
import {
  extractClientReferenceHeuristic,
  isSenderAllowedForPolicy,
  isStatusIntentHeuristic,
  matchSchoolClient,
  normalizeEmailAiPolicyMode
} from './inboundEmailPolicy.service.js';
import {
  applyReinitPatchesFromEmail,
  classifyReinitIntent
} from './schoolReinitEmailIntake.service.js';
import { suggestActionsForTicket } from './ticketActionSuggestion.service.js';
import { persistGmailAttachmentsForTicket } from './ticketInboundAttachments.service.js';
import {
  buildReplyLibraryPromptBlock,
  matchReplyLibraryForTicket,
  recordReplyLibraryUsage
} from '../schoolSupportReplyLibrary.service.js';
import { buildAgencyPromptGuardrailsBlock, listActivePromptNotes } from '../schoolSupportReplyLearning.service.js';
import {
  buildInboundStatusDraftSources
} from '../../utils/schoolSupportDraftSources.shared.js';
import {
  handlePresenceTimeInbound,
  isPresenceTimeIdentity
} from '../presenceEmailInbound.service.js';
import {
  handleAppEmailInbound,
  isAppEmailIdentity
} from '../appEmail/index.js';
import {
  ingestPersonalMailboxInbound,
  isPersonalMailboxIdentity
} from '../personalMailbox.service.js';
import { ingestSupportTicketEmail } from '../supportTicketEmailInbound.service.js';
import { isDepartmentalStaffCopy, isManagedSupportIdentity, isSupportEmailResponderRole } from '../supportTicketEmailPolicy.js';
import { DEPARTMENTAL_GROUPS, groupKeyForIdentity, listUserDepartmentalGroupKeys } from '../departmentalGroupAccess.service.js';

function headerMap(headers = []) {
  const m = new Map();
  for (const h of headers || []) {
    if (!h?.name) continue;
    m.set(String(h.name).toLowerCase(), String(h.value || ''));
  }
  return m;
}

function decodeBase64Url(data) {
  if (!data) return '';
  const s = String(data).replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s + pad, 'base64').toString('utf8');
}

function extractEmails(headerValue) {
  const v = String(headerValue || '').trim();
  if (!v) return [];
  const parts = v.split(',').map((p) => p.trim()).filter(Boolean);
  const emails = [];
  for (const p of parts) {
    const m = p.match(/<([^>]+)>/);
    const raw = (m?.[1] || p).trim();
    const cleaned = raw.replace(/^mailto:/i, '').trim();
    if (cleaned.includes('@')) emails.push(cleaned.toLowerCase());
  }
  return Array.from(new Set(emails));
}

function isAutoReply(hdrs) {
  const autoSubmitted = String(hdrs.get('auto-submitted') || '').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return true;
  const suppress = String(hdrs.get('x-auto-response-suppress') || '').toLowerCase();
  if (suppress.includes('all')) return true;
  return false;
}

async function listOurFromEmailsLower() {
  // agencyId:null in Identity.list means platform defaults only, not all tenants.
  const [identities] = await pool.execute('SELECT from_email FROM email_sender_identities WHERE is_active=1');
  const froms = (identities || []).map((i) => String(i?.from_email || '').toLowerCase()).filter(Boolean);
  froms.push(String(getImpersonatedUser() || '').toLowerCase());
  // School group addresses (e.g. sabin@itsco.health) are our mailboxes — mail "From"
  // those addresses is usually staff send-as / group posts and must not create tickets
  // attributed to a fallback admin.
  try {
    const [rows] = await pool.execute(
      `SELECT LOWER(TRIM(itsco_email)) AS email
       FROM school_profiles
       WHERE itsco_email IS NOT NULL AND TRIM(itsco_email) <> ''`
    );
    for (const r of rows || []) {
      if (r?.email) froms.push(String(r.email).toLowerCase());
    }
  } catch { /* ignore */ }
  try {
    const [routes] = await pool.execute(
      `SELECT LOWER(TRIM(address)) AS email
       FROM email_inbound_routes
       WHERE is_active = TRUE AND address IS NOT NULL AND TRIM(address) <> ''`
    );
    for (const r of routes || []) {
      if (r?.email) froms.push(String(r.email).toLowerCase());
    }
  } catch { /* ignore */ }
  return Array.from(new Set(froms)).filter(Boolean);
}

/**
 * When From is a school group / our identity, prefer Reply-To / Sender /
 * X-Original-Sender so counselor mail isn't stored as sabin@itsco.health.
 */
export function resolveInboundSenderEmail({ hdrs, fromEmail, ourFromEmails = [] }) {
  const from = String(fromEmail || '').trim().toLowerCase();
  const ours = new Set((ourFromEmails || []).map((e) => String(e || '').toLowerCase()).filter(Boolean));
  const candidates = [];
  const pushHeader = (name) => {
    const raw = hdrs?.get?.(name) || '';
    for (const e of extractEmails(raw)) {
      const lower = String(e || '').trim().toLowerCase();
      if (lower) candidates.push(lower);
    }
  };
  pushHeader('x-original-sender');
  pushHeader('x-google-original-from');
  pushHeader('reply-to');
  pushHeader('sender');
  pushHeader('x-google-original-from');

  if (from && ours.has(from)) {
    const original = extractEmails(hdrs?.get?.('x-original-sender'))[0] || extractEmails(hdrs?.get?.('x-google-original-from'))[0];
    if (original) return original;
    // A real staff From address may intentionally have a different Reply-To
    // (calendar invitations, for example). Only unwrap a rewritten Group From.
    const rewritten = /\bvia\b/i.test(hdrs?.get?.('from') || '') || !!hdrs?.get?.('list-id');
    const external = candidates.find((e) => e && !ours.has(e));
    if (rewritten && external) return external;
  }
  // Even when From is external, prefer Reply-To if From looks like a noreply group alias
  if (from && /noreply|no-reply|donotreply/i.test(from)) {
    const external = candidates.find((e) => e && !ours.has(e));
    if (external) return external;
  }
  return from || candidates[0] || '';
}

function extractDisplayNameFromFromHeader(fromHeader) {
  const raw = String(fromHeader || '').trim();
  if (!raw) return null;
  const angle = raw.match(/^"?([^"<]+)"?\s*<[^>]+>/);
  if (angle?.[1]) return String(angle[1]).trim().replace(/^["']|["']$/g, '') || null;
  return null;
}

function subjectForReply(originalSubject) {
  const s = String(originalSubject || '').trim();
  if (!s) return 'Re:';
  return /^re:/i.test(s) ? s : `Re: ${s}`;
}

export function pickBodyText(payload) {
  if (!payload) return '';

  // If single-part body
  if (payload?.body?.data) return decodeBase64Url(payload.body.data);

  const stack = [payload];
  const textParts = [];
  const htmlParts = [];
  while (stack.length) {
    const node = stack.pop();
    if (node?.filename) continue; // Attached text files are attachments, not the email body.
    const mimeType = String(node?.mimeType || '').toLowerCase();
    const data = node?.body?.data ? decodeBase64Url(node.body.data) : '';
    if (data) {
      if (mimeType === 'text/plain') textParts.push(data);
      if (mimeType === 'text/html') htmlParts.push(data);
    }
    const parts = node?.parts || [];
    for (const p of parts) stack.push(p);
  }

  if (textParts.length) return textParts.join('\n\n').trim();
  if (htmlParts.length) {
    // crude html->text: strip tags
    const joined = htmlParts.join('\n\n');
    return joined.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

async function compileGeminiDecision({ agencyName, fromEmail, subject, bodyText }) {
  const prompt = [
    `You are an assistant for "${agencyName}".`,
    `Decide if this email needs a human. If you can answer, write a concise helpful reply.`,
    ``,
    `Return ONLY valid JSON with this shape:`,
    `{"needsHuman": boolean, "replyText": string}`,
    ``,
    `Email:`,
    `From: ${fromEmail}`,
    `Subject: ${subject}`,
    `Body:`,
    bodyText
  ].join('\n');

  const { text } = await callGeminiText({ prompt, temperature: 0.2, maxOutputTokens: 400 });
  const trimmed = String(text).trim();
  // Model may wrap in ```json ... ```
  const jsonText = trimmed.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(jsonText);
  const needsHuman = !!parsed?.needsHuman;
  const replyText = String(parsed?.replyText || '').trim();
  return { needsHuman, replyText };
}

function parseTruthy(value) {
  const s = String(value || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
}

function isIntentAllowedByPolicy({ intentClass, allowedIntentClasses }) {
  const list = Array.isArray(allowedIntentClasses) ? allowedIntentClasses : [];
  if (!list.length) return true;
  return list.includes(String(intentClass || '').trim().toLowerCase());
}

async function routeSenderIdentityFromHeaders(hdrs) {
  const to = extractEmails(hdrs.get('to'));
  const cc = extractEmails(hdrs.get('cc'));
  const deliveredTo = extractEmails(hdrs.get('delivered-to'));
  const xOriginalTo = extractEmails(hdrs.get('x-original-to'));
  const envelopeTo = extractEmails(hdrs.get('envelope-to'));
  // A reply-all may include Schools or a school group. Technology must own it.
  const all = prioritizeTechnologyAddresses([...to, ...cc, ...deliveredTo, ...xOriginalTo, ...envelopeTo]);
  const { stripPlusAddress } = await import('../hubEmailInbound.service.js');
  let fallback = null;
  for (const addr of all) {
    let identity = await EmailSenderIdentity.findByInboundAddress(addr);
    if (!identity?.id) {
      const base = stripPlusAddress(addr);
      if (base && base !== addr) {
        identity =
          (await EmailSenderIdentity.findByInboundAddress(base)) ||
          (await EmailSenderIdentity.findByFromEmail(base));
      }
    }
    if (!identity?.id) {
      identity = await EmailSenderIdentity.findByFromEmail(addr);
    }
    if (identity?.id) {
      const route = { senderIdentityId: identity.id, matchedAddress: addr, to, cc, deliveredTo, technology: isTechnologyIdentity(identity), targetScope: identity.inbound_target_scope === 'platform' ? 'platform' : 'tenant' };
      // Personal copies are persisted separately. An explicitly addressed team
      // must still receive its ticket when a person's mailbox appears first.
      if (groupKeyForIdentity(identity) || isTechnologyIdentity(identity)) return route;
      if (!fallback) fallback = route;
    }
  }
  return fallback || { senderIdentityId: null, matchedAddress: null, to, cc, deliveredTo };
}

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

async function hasClientPaperworkItemsTable() {
  try {
    const [rows] = await pool.execute(
      "SELECT COUNT(*) AS cnt FROM information_schema.tables WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'client_paperwork_items'"
    );
    return Number(rows?.[0]?.cnt || 0) > 0;
  } catch {
    return false;
  }
}

async function findSchoolContextByInboundAddresses({ agencyId, addresses }) {
  return schoolContextForAddresses(await listDedicatedSchoolMailboxes(agencyId), addresses);
}

// Roles considered internal employees / providers — emails from these senders
// should NOT generate support tickets (they are our own staff or therapists).
const EMPLOYEE_PROVIDER_ROLES = new Set([
  'admin', 'support', 'staff', 'super_admin', 'provider', 'provider_plus',
  'clinical_practice_assistant', 'supervisor', 'scheduler', 'billing'
]);

async function findKnownSender({ schoolOrganizationId, fromEmail }) {
  const email = String(fromEmail || '').trim().toLowerCase();
  if (!email) {
    return {
      isKnownContact: false,
      isKnownAccount: false,
      accountUserId: null,
      senderRole: null,
      senderDisplayName: null,
      isSchoolGroupMailbox: false,
      isEmployeeOrProvider: false
    };
  }

  let isKnownContact = false;
  try {
    const [rows] = await pool.execute(
      `SELECT id
       FROM school_contacts
       WHERE school_organization_id = ?
         AND LOWER(COALESCE(email, '')) = ?
       LIMIT 1`,
      [Number(schoolOrganizationId), email]
    );
    isKnownContact = !!rows?.[0];
  } catch {
    isKnownContact = false;
  }

  let accountUserId = null;
  let senderRole = null;
  let senderDisplayName = null;
  let isSchoolGroupMailbox = false;
  try {
    const direct = await User.findByEmail(email);
    if (direct?.id) {
      accountUserId = Number(direct.id);
      senderRole = String(direct.role || '').toLowerCase();
      senderDisplayName = [direct.first_name, direct.last_name].filter(Boolean).join(' ').trim() || null;
    }
  } catch {
    accountUserId = null;
  }
  if (!accountUserId) {
    try {
      const [rows] = await pool.execute(
        `SELECT id, role, first_name, last_name
         FROM users
         WHERE LOWER(COALESCE(email, '')) = ?
            OR LOWER(COALESCE(work_email, '')) = ?
            OR LOWER(COALESCE(personal_email, '')) = ?
         LIMIT 1`,
        [email, email, email]
      );
      if (rows?.[0]?.id) {
        accountUserId = Number(rows[0].id);
        senderRole = String(rows[0].role || '').toLowerCase();
        senderDisplayName = [rows[0].first_name, rows[0].last_name].filter(Boolean).join(' ').trim() || null;
      }
    } catch {
      accountUserId = null;
    }
  }

  // School site Google Groups (sabin@itsco.health, etc.) listed on school_profiles.itsco_email
  if (!isKnownContact && !accountUserId) {
    try {
      const sid = Number(schoolOrganizationId || 0);
      const [siteRows] = await pool.execute(
        `SELECT sp.school_organization_id, a.name AS school_name
         FROM school_profiles sp
         LEFT JOIN agencies a ON a.id = sp.school_organization_id
         WHERE LOWER(TRIM(COALESCE(sp.itsco_email, ''))) = ?
           AND (? = 0 OR sp.school_organization_id = ?)
         LIMIT 1`,
        [email, sid, sid]
      );
      if (siteRows?.[0]) {
        isKnownContact = true;
        isSchoolGroupMailbox = true;
        senderDisplayName = siteRows[0].school_name
          ? `${siteRows[0].school_name} (site mailbox)`
          : email;
      }
    } catch {
      // ignore
    }
  }

  const isEmployeeOrProvider = !!senderRole && EMPLOYEE_PROVIDER_ROLES.has(senderRole);

  return {
    isKnownContact,
    isKnownAccount: !!accountUserId,
    accountUserId: accountUserId || null,
    senderRole: senderRole || null,
    senderDisplayName: senderDisplayName || null,
    isSchoolGroupMailbox,
    isEmployeeOrProvider
  };
}

/** Return true if a support ticket for this Gmail message-id already exists. */
async function ticketAlreadyExistsForMessageId(messageId) {
  const mid = String(messageId || '').trim();
  if (!mid) return false;
  try {
    const [rows] = await pool.execute(
      `SELECT id FROM support_tickets WHERE source_email_message_id = ? LIMIT 1`,
      [mid]
    );
    return !!rows?.[0];
  } catch {
    return false;
  }
}

async function findFallbackCreatorUserId(agencyId) {
  const aid = Number(agencyId || 0);
  if (!aid) return null;
  try {
    const [rows] = await pool.execute(
      `SELECT u.id
       FROM users u
       JOIN user_agencies ua ON ua.user_id = u.id
       WHERE ua.agency_id = ?
         AND LOWER(COALESCE(u.role, '')) IN ('admin', 'support', 'staff', 'super_admin')
         AND (u.is_archived = FALSE OR u.is_archived IS NULL)
         AND UPPER(COALESCE(u.status, '')) <> 'ARCHIVED'
       ORDER BY FIELD(LOWER(COALESCE(u.role,'')), 'admin', 'support', 'staff', 'super_admin'), u.id ASC
       LIMIT 1`,
      [aid]
    );
    return rows?.[0]?.id ? Number(rows[0].id) : null;
  } catch {
    return null;
  }
}

async function resolvePreferredReplyAlias({ agencyId, fallbackFromEmail }) {
  const aid = Number(agencyId || 0);
  try {
    const [rows] = await pool.execute(
      `SELECT from_email
       FROM email_sender_identities
       WHERE is_active = TRUE
         AND LOWER(identity_key) IN ('schoolreply', 'school_reply')
         AND (? = 0 OR agency_id = ? OR agency_id IS NULL)
       ORDER BY agency_id IS NULL ASC, id ASC
       LIMIT 1`,
      [aid, aid]
    );
    if (rows?.[0]?.from_email) return String(rows[0].from_email).trim().toLowerCase();
  } catch {
    // Ignore and fall back to routed sender identity.
  }
  return String(fallbackFromEmail || '').trim().toLowerCase() || null;
}

async function classifyStatusIntent({ subject, bodyText }) {
  const heuristicIntent = isStatusIntentHeuristic({ subject, bodyText });
  const heuristicRef = extractClientReferenceHeuristic({ subject, bodyText });
  try {
    const prompt = [
      'Classify if the email is asking for a client status update.',
      'Return JSON only with keys:',
      '{"isStatusIntent": boolean, "clientReference": string|null, "confidence": number}',
      '',
      `Subject: ${String(subject || '')}`,
      'Body:',
      String(bodyText || '')
    ].join('\n');
    const { text } = await callGeminiText({ prompt, temperature: 0.1, maxOutputTokens: 220 });
    const jsonText = String(text || '').trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(jsonText);
    const aiIntent = parsed?.isStatusIntent === true;
    const aiRef = parsed?.clientReference ? String(parsed.clientReference).trim() : null;
    const aiConfidence = Number(parsed?.confidence || 0);
    return {
      isStatusIntent: aiIntent || heuristicIntent,
      clientReference: aiRef || heuristicRef,
      confidence: Number.isFinite(aiConfidence) ? Math.max(0, Math.min(1, aiConfidence)) : (heuristicIntent ? 0.65 : 0)
    };
  } catch {
    return {
      isStatusIntent: heuristicIntent,
      clientReference: heuristicRef,
      confidence: heuristicIntent ? 0.6 : 0
    };
  }
}

async function listSchoolClientsForStatusReply({ schoolOrganizationId }) {
  const sid = Number(schoolOrganizationId || 0);
  if (!sid) return [];
  try {
    const [rows] = await pool.execute(
      `SELECT c.id,
              c.organization_id,
              c.agency_id,
              c.identifier_code,
              c.initials,
              c.full_name,
              c.first_name,
              c.last_name,
              c.status,
              c.document_status,
              GROUP_CONCAT(DISTINCT cpa.service_day ORDER BY FIELD(cpa.service_day,'Monday','Tuesday','Wednesday','Thursday','Friday') SEPARATOR ', ') AS service_day,
              GROUP_CONCAT(DISTINCT CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')) ORDER BY u.last_name ASC, u.first_name ASC SEPARATOR ', ') AS provider_name,
              c.parents_contacted_at,
              c.parents_contacted_successful,
              c.intake_at,
              c.first_service_at,
              c.checklist_updated_at,
              c.checklist_updated_by_name,
              cs.label AS client_status_label,
              ps.label AS paperwork_status_label
       FROM clients c
       JOIN client_organization_assignments coa
         ON coa.client_id = c.id
        AND coa.organization_id = ?
        AND coa.is_active = TRUE
       LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
       LEFT JOIN paperwork_statuses ps ON ps.id = c.paperwork_status_id
       LEFT JOIN client_provider_assignments cpa
         ON cpa.client_id = c.id
        AND cpa.organization_id = coa.organization_id
        AND cpa.is_active = TRUE
       LEFT JOIN users u ON u.id = cpa.provider_user_id
       WHERE (c.status IS NULL OR UPPER(c.status) <> 'ARCHIVED')
       GROUP BY c.id
       ORDER BY c.id DESC`,
      [sid]
    );
    return rows || [];
  } catch {
    try {
      const [rows] = await pool.execute(
        `SELECT c.id,
                c.organization_id,
                c.agency_id,
                c.identifier_code,
                c.initials,
                c.full_name,
                c.first_name,
                c.last_name,
                c.status,
                c.document_status,
                c.service_day,
                c.parents_contacted_at,
                c.parents_contacted_successful,
                c.intake_at,
                c.first_service_at,
                c.checklist_updated_at,
                c.checklist_updated_by_name,
                cs.label AS client_status_label,
                ps.label AS paperwork_status_label,
                CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, '')) AS provider_name
         FROM clients c
         LEFT JOIN client_statuses cs ON cs.id = c.client_status_id
         LEFT JOIN paperwork_statuses ps ON ps.id = c.paperwork_status_id
         LEFT JOIN users u ON u.id = c.provider_id
         WHERE c.organization_id = ?
         AND UPPER(COALESCE(c.status, '')) <> 'ARCHIVED'
         ORDER BY c.id DESC`,
        [sid]
      );
      return rows || [];
    } catch {
      return [];
    }
  }
}

async function getClientChecklistDetailsForStatusReply({ clientId, agencyId }) {
  const cid = Number(clientId || 0);
  const aid = Number(agencyId || 0);
  if (!cid || !aid) return [];
  if (!(await hasClientPaperworkItemsTable())) return [];
  try {
    const [rows] = await pool.execute(
      `SELECT ps.status_key, ps.label, cpi.is_needed, cpi.received_at
       FROM client_paperwork_items cpi
       INNER JOIN paperwork_statuses ps ON ps.id = cpi.paperwork_status_id
       WHERE cpi.client_id = ?
         AND ps.agency_id = ?
       ORDER BY cpi.is_needed DESC, cpi.received_at DESC, ps.label ASC`,
      [cid, aid]
    );
    return (rows || []).map((r) => ({
      statusKey: String(r.status_key || '').toLowerCase(),
      label: r.label || r.status_key || 'Item',
      isNeeded: r.is_needed === 1 || r.is_needed === true,
      receivedAt: r.received_at || null
    }));
  } catch {
    return [];
  }
}

function buildClientChecklistSummary(client) {
  const parts = [];
  if (client?.parents_contacted_at) {
    parts.push(`Parents contacted: yes (${String(client.parents_contacted_at).slice(0, 10)})`);
  } else {
    parts.push('Parents contacted: no');
  }
  if (client?.intake_at) parts.push(`Intake date: ${String(client.intake_at).slice(0, 10)}`);
  else parts.push('Intake date: pending');
  if (client?.first_service_at) parts.push(`First service: ${String(client.first_service_at).slice(0, 10)}`);
  else parts.push('First service: pending');
  return parts.join('; ');
}

async function generateStatusDraft({
  agencyId,
  schoolOrganizationId,
  schoolName,
  subject,
  bodyText,
  senderEmail,
  replyAlias,
  client,
  checklistItems
}) {
  const checklistSummary = buildClientChecklistSummary(client);
  const neededItems = (checklistItems || []).filter((x) => x.isNeeded).slice(0, 6).map((x) => x.label);
  const receivedItems = (checklistItems || []).filter((x) => !x.isNeeded).slice(0, 4).map((x) => x.label);

  let libraryMatches = [];
  let promptNotes = [];
  if (agencyId) {
    try {
      libraryMatches = await matchReplyLibraryForTicket({
        agencyId,
        schoolOrganizationId,
        subject,
        question: bodyText,
        intentKey: 'school_status_request'
      });
    } catch {
      libraryMatches = [];
    }
    try {
      promptNotes = await listActivePromptNotes(agencyId);
    } catch {
      promptNotes = [];
    }
  }

  const draftSources = buildInboundStatusDraftSources({
    schoolName,
    schoolOrganizationId,
    client,
    checklistItems,
    libraryMatches,
    promptNotes,
    intentKey: 'school_status_request'
  });

  const prompt = [
    'Write a concise school-facing email reply.',
    'Use plain language and do not include PHI beyond what is provided.',
    'Keep it short (3-6 sentences), polite, and operational.',
    'Do not promise dates you cannot confirm.',
    '',
    `School: ${schoolName || 'School organization'}`,
    `Incoming subject: ${String(subject || '').trim()}`,
    `Sender: ${senderEmail || 'Unknown'}`,
    `Reply alias: ${replyAlias || 'schoolreply@itsco.health'}`,
    '',
    'Incoming message:',
    String(bodyText || ''),
    '',
    'Client context:',
    `- Client reference: ${client.full_name || client.initials || client.identifier_code || `Client #${client.id}`}`,
    `- Client status: ${client.client_status_label || client.status || 'Unknown'}`,
    `- Document status: ${client.paperwork_status_label || client.document_status || 'Unknown'}`,
    `- Assigned provider/day: ${client.provider_name || 'Unassigned'}${client.service_day ? ` (${client.service_day})` : ''}`,
    `- Checklist: ${checklistSummary}`,
    `- Needed checklist items: ${neededItems.length ? neededItems.join(', ') : 'None listed'}`,
    `- Recently received checklist items: ${receivedItems.length ? receivedItems.join(', ') : 'None listed'}`,
    buildReplyLibraryPromptBlock(libraryMatches),
    agencyId ? await buildAgencyPromptGuardrailsBlock(agencyId) : '',
    '',
    'Return only the reply body text.'
  ].join('\n');
  const { text } = await callGeminiText({ prompt, temperature: 0.2, maxOutputTokens: 2200 });
  if (libraryMatches.length) {
    recordReplyLibraryUsage(libraryMatches.map((m) => m.id)).catch(() => {});
  }
  return {
    text: String(text || '').trim(),
    draftSources
  };
}

function truncate(value, max = 1000) {
  const s = String(value || '').trim();
  if (!s) return '';
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

async function createEmailDraftSupportTicket({
  schoolOrganizationId,
  agencyId,
  createdByUserId = null,
  subject,
  bodyText,
  fromEmail,
  fromDisplayName = null,
  messageId,
  threadId,
  receivedAt,
  recipients,
  matchedClient,
  draftResponse,
  draftConfidence,
  draftStatus,
  escalationReason,
  metadata,
  gmailClient = null,
  gmailMessageId = null,
  payload = null
}) {
  // Deduplication: skip if a ticket for this exact Gmail message already exists.
  if (messageId && (await ticketAlreadyExistsForMessageId(messageId))) {
    console.log(`[EmailAgent] Skipping duplicate ticket for message-id: ${messageId}`);
    return 0;
  }

  const recipientsJson = Array.isArray(recipients) && recipients.length
    ? JSON.stringify(recipients.map((r) => String(r).trim().toLowerCase()).filter(Boolean))
    : null;
  const metadataWithGmail = {
    ...(metadata && typeof metadata === 'object' ? metadata : {}),
    ...(gmailMessageId ? { gmailMessageId: String(gmailMessageId) } : {}),
    ...(fromDisplayName ? { fromDisplayName: String(fromDisplayName).trim() } : {}),
    ...(fromEmail ? { fromEmail: String(fromEmail).trim().toLowerCase() } : {})
  };

  const creatorId = Number(createdByUserId || 0) || null;
  const sourceKey = creatorId ? null : 'inbound_email';

  let result;
  try {
    [result] = await pool.execute(
      `INSERT INTO support_tickets
        (school_organization_id, client_id, created_by_user_id, created_by_source_key, agency_id, source_channel,
         source_email_from, source_email_subject, source_email_message_id, source_email_thread_id, source_email_received_at,
         email_ingested_at, source_email_recipients,
         subject, question, status, ai_draft_response, ai_draft_confidence, ai_draft_status, ai_draft_metadata_json,
         ai_draft_generated_at, draft_generated_at, ai_draft_review_state, escalation_reason)
       VALUES (?, ?, ?, ?, ?, 'email', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'pending', ?)`,
      [
        Number(schoolOrganizationId),
        matchedClient?.id ? Number(matchedClient.id) : null,
        creatorId,
        sourceKey,
        agencyId ? Number(agencyId) : null,
        String(fromEmail || '').trim() || null,
        truncate(subject, 255) || null,
        String(messageId || '').trim() || null,
        String(threadId || '').trim() || null,
        receivedAt || null,
        receivedAt || null,
        recipientsJson,
        truncate(subject || 'Inbound school status request', 255) || 'Inbound school status request',
        truncate(bodyText, 4000),
        draftResponse ? truncate(draftResponse, 6000) : null,
        Number.isFinite(Number(draftConfidence)) ? Number(draftConfidence) : null,
        draftStatus || null,
        Object.keys(metadataWithGmail).length ? JSON.stringify(metadataWithGmail) : null,
        escalationReason || null
      ]
    );
  } catch (err) {
    // Older schema without created_by_source_key — retry without it.
    if (err?.code === 'ER_BAD_FIELD_ERROR' || /created_by_source_key/i.test(String(err?.message || ''))) {
      [result] = await pool.execute(
        `INSERT INTO support_tickets
          (school_organization_id, client_id, created_by_user_id, agency_id, source_channel,
           source_email_from, source_email_subject, source_email_message_id, source_email_thread_id, source_email_received_at,
           email_ingested_at, source_email_recipients,
           subject, question, status, ai_draft_response, ai_draft_confidence, ai_draft_status, ai_draft_metadata_json,
           ai_draft_generated_at, draft_generated_at, ai_draft_review_state, escalation_reason)
         VALUES (?, ?, ?, ?, 'email', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 'pending', ?)`,
        [
          Number(schoolOrganizationId),
          matchedClient?.id ? Number(matchedClient.id) : null,
          creatorId,
          agencyId ? Number(agencyId) : null,
          String(fromEmail || '').trim() || null,
          truncate(subject, 255) || null,
          String(messageId || '').trim() || null,
          String(threadId || '').trim() || null,
          receivedAt || null,
          receivedAt || null,
          recipientsJson,
          truncate(subject || 'Inbound school status request', 255) || 'Inbound school status request',
          truncate(bodyText, 4000),
          draftResponse ? truncate(draftResponse, 6000) : null,
          Number.isFinite(Number(draftConfidence)) ? Number(draftConfidence) : null,
          draftStatus || null,
          Object.keys(metadataWithGmail).length ? JSON.stringify(metadataWithGmail) : null,
          escalationReason || null
        ]
      );
    } else if (err?.code === 'ER_DUP_ENTRY') {
      console.log(`[EmailAgent] Duplicate key — ticket already exists for message-id: ${messageId}`);
      return 0;
    } else {
      throw err;
    }
  }
  const ticketId = Number(result?.insertId || 0);
  if (ticketId && (await hasSupportTicketMessagesTable())) {
    // Do not attribute inbound email bodies to a fallback admin user.
    await pool.execute(
      `INSERT INTO support_ticket_messages (ticket_id, parent_message_id, author_user_id, author_role, body)
       VALUES (?, NULL, ?, 'system_email', ?)`,
      [ticketId, creatorId, truncate(bodyText, 8000)]
    );
  }

  // Sync into unified inbox + classify / OOO / intent as soon as the ticket exists
  if (ticketId && agencyId) {
    try {
      const { syncEmailTicketsToInbox } = await import('../ticketEmailInboxAdapter.service.js');
      await syncEmailTicketsToInbox({ agencyId: Number(agencyId), limit: 5, forceRefresh: false });
    } catch (e) {
      console.warn('[EmailAgent] unified inbox sync after ingest failed:', e?.message || e);
    }
  }

  if (ticketId) {
    if (payload && gmailMessageId) {
      await persistGmailAttachmentsForTicket({
        ticketId,
        gmail: gmailClient,
        gmailMessageId,
        payload
      }).catch((err) => {
        console.warn(
          `[EmailAgent] persistGmailAttachmentsForTicket failed for ticket #${ticketId}:`,
          err?.message || err
        );
        return null;
      });
    }
    // Propose staff/contact actions (create contact, staff account + temp password, etc.)
    // Best-effort — never fail ticket creation if suggestion analysis fails.
    await suggestActionsForTicket({
      ticketId,
      schoolOrganizationId,
      schoolName: metadata?.schoolName || null,
      fromEmail,
      recipients: Array.isArray(recipients) ? recipients : [],
      subject,
      bodyText
    }).catch((err) => {
      console.warn(
        `[EmailAgent] suggestActionsForTicket failed for ticket #${ticketId}:`,
        err?.message || err
      );
      return null;
    });
  }

  return ticketId;
}

export async function runInboundEmailAgentOnce({ maxMessages = 10 } = {}) {
  const gmail = await getGmailClient();
  const processedLabelId = await ensureLabelId('AI_PROCESSED');
  const needsHumanLabelId = await ensureLabelId('AI_NEEDS_HUMAN');
  const ignoredLabelId = await ensureLabelId('AI_IGNORED');

  const ourFromEmails = await listOurFromEmailsLower();

  const mailbox=getImpersonatedUser(),msgs=[],limit=Math.max(1,Math.min(10,Number(maxMessages)||10));
  let pageToken;
  // Skip deferred failures without fetching their bodies; page past them so a
  // broken mapping cannot block newer/other recipients' mail indefinitely.
  for(let page=0;page<4&&msgs.length<limit;page++) {
    const list=await gmail.users.messages.list({userId:'me',q:'-label:AI_PROCESSED -in:spam -in:trash newer_than:30d',maxResults:50,...(pageToken?{pageToken}:{})});
    const candidates=list.data?.messages||[];
    const deferred=await deferredInboundMessages(mailbox,candidates.map(m=>m.id).filter(Boolean));
    msgs.push(...candidates.filter(m=>m.id&&!deferred.has(m.id)).slice(0,limit-msgs.length));
    pageToken=list.data?.nextPageToken;if(!pageToken)break;
  }
  const statusDraftsEnabled = parseTruthy(process.env.EMAIL_AI_STATUS_DRAFTS_ENABLED);
  const reinitIntakeEnabled = statusDraftsEnabled && String(process.env.EMAIL_AI_REINIT_ENABLED || 'true').toLowerCase() !== 'false';
  const results = {
    scanned: msgs.length,
    replied: 0,
    draftedToTickets: 0,
    inboxDeliveries: 0,
    reinitUpdated: 0,
    needsHuman: 0,
    ignored: 0,
    unroutable: 0
  };

  for (const m of msgs) {
    const id = m.id;
    if (!id) continue;

    let failed=false;
    try {
    const full = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
    const payload = full.data?.payload || null;
    const hdrs = headerMap(payload?.headers || []);
    if (isExternalTestingMailHeaders(hdrs)) {
      await gmail.users.messages.modify({ userId: 'me', id,
        requestBody: { addLabelIds: [processedLabelId, ignoredLabelId] } });
      results.ignored += 1;
      continue;
    }
    const { reconcileGuardianDeliveryReport } = await import('../coGuardianBounce.service.js');
    await reconcileGuardianDeliveryReport(payload);
    const fromHeader = hdrs.get('from') || '';
    const rawFromEmail = extractEmails(fromHeader)[0] || '';
    const fromEmail = resolveInboundSenderEmail({
      hdrs,
      fromEmail: rawFromEmail,
      ourFromEmails
    });
    // When Google Groups rewrites From to sabin@ (etc.), prefer Reply-To display name
    // so Ticket Desk shows the counselor, not the school group alias.
    const fromWasUnwrapped = !!(fromEmail && rawFromEmail
      && String(fromEmail).toLowerCase() !== String(rawFromEmail).toLowerCase());
    let fromDisplayName = (
      (fromWasUnwrapped ? extractDisplayNameFromFromHeader(hdrs.get('reply-to') || '') : null)
      || extractDisplayNameFromFromHeader(fromHeader)
      || extractDisplayNameFromFromHeader(hdrs.get('reply-to') || '')
      || null
    );
    const subject = hdrs.get('subject') || '';

    const routed = await routeSenderIdentityFromHeaders(hdrs);
    const outreachIdentity = routed.senderIdentityId ? await EmailSenderIdentity.findById(routed.senderIdentityId) : null;
    const { routeAccountSecurityMail } = await import('../accountSecurityMailRouting.service.js');
    const accountMail = await routeAccountSecurityMail({
      identity: outreachIdentity, matchedAddress: routed.matchedAddress, fromEmail, subject,
      payload, receivedAt: Number(full.data?.internalDate) ? new Date(Number(full.data.internalDate)) : null, gmail
    });
    if (accountMail.handled) {
      const labels = accountMail.review ? [processedLabelId, needsHumanLabelId] : [processedLabelId];
      await gmail.users.messages.modify({ userId: 'me', id, requestBody: { addLabelIds: labels } });
      if (accountMail.review) results.needsHuman++;
      else results.inboxDeliveries++;
      continue;
    }
    const outreach = await filterSharedMailboxOutreach({
      identity: outreachIdentity, fromEmail, subject, bodyText: pickBodyText(payload), headers: hdrs, ourFromEmails
    });
    if (outreach.filtered) {
      await gmail.users.messages.modify({ userId: 'me', id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, ignoredLabelId] } });
      results.ignored += 1;
      continue;
    }

    const { ingestEnrollmentFollowupReply } = await import('../enrollmentFollowupReply.service.js');
    const enrollmentReply = await ingestEnrollmentFollowupReply({
      fromEmail: rawFromEmail, headers: hdrs,
      authenticationResults: googleAuthenticationResults(payload?.headers || []),
      addresses: [...routed.to, ...routed.cc, ...routed.deliveredTo],
      inReplyTo: hdrs.get('in-reply-to'), referencesHeader: hdrs.get('references'),
      messageId: hdrs.get('message-id') || `gmail:${id}`
    });
    if (enrollmentReply.matched) {
      // This is an existing enrollment, never a new-client intake. Keep the
      // family's reply in the shared inbox for staff review after reopening.
      const saved = await ingestSupportTicketEmail({
        agencyId: enrollmentReply.agencyId, enrollmentClientId: enrollmentReply.clientId, fromEmail: rawFromEmail, subject,
        bodyText: pickBodyText(payload), messageId: hdrs.get('message-id') || `gmail:${id}`,
        threadId: full.data?.threadId || null, inReplyTo: hdrs.get('in-reply-to'), referencesHeader: hdrs.get('references'),
        recipients: [...routed.to, ...routed.cc, ...routed.deliveredTo],
        gmail, gmailMessageId: id, payload, authenticationResults: googleAuthenticationResults(payload?.headers || []),
        receivedAt: new Date(Number(full.data?.internalDate) || Date.now()), generateDraft: false
      });
      if (!saved?.handled || !saved.ticketId) throw Object.assign(new Error('Enrollment reply inbox persistence needs retry'), { code: 'ENROLLMENT_REPLY_INBOX_PENDING' });
      await gmail.users.messages.modify({ userId: 'me', id, requestBody: { addLabelIds: [processedLabelId, needsHumanLabelId] } });
      results.inboxDeliveries++;
      continue;
    }

    const { ingestSessionNotificationEmailReply } = await import('../sessionNotificationEmailReplies.service.js');
    const { extractFamilyEmailText: extractSessionReplyText } = await import('../familyEmailPolicy.js');
    const sessionNotificationReply = isAutoReply(hdrs) ? null : await ingestSessionNotificationEmailReply({fromEmail:rawFromEmail,
      inReplyTo:hdrs.get('in-reply-to'),referencesHeader:hdrs.get('references'),messageId:hdrs.get('message-id')||`gmail:${id}`,
      subject,bodyText:await extractSessionReplyText(payload),gmailPayload:payload});
    const {ingestFamilyNotificationReply}=await import('../familyNotificationReplyRouting.service.js');
    const familyReply=isAutoReply(hdrs)?null:await ingestFamilyNotificationReply({fromEmail:rawFromEmail,
      inReplyTo:hdrs.get('in-reply-to'),referencesHeader:hdrs.get('references'),messageId:hdrs.get('message-id')||`gmail:${id}`,
      subject,bodyText:await extractSessionReplyText(payload),gmailPayload:payload,gmail,gmailMessageId:id,
      to:routed.to,cc:routed.cc,receivedAt:new Date(Number(full.data?.internalDate)||Date.now())});
    if(familyReply?.ingested){
      await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});
      results.inboxDeliveries++;continue;
    }
    const {handleUnmonitoredMailboxReply}=await import('../unmonitoredMailbox.service.js');
    const unmonitored=sessionNotificationReply?.matched ? {handled:false} : await handleUnmonitoredMailboxReply({headers:hdrs,fromEmail,gmailMessageId:id});
    if(unmonitored.handled){
      await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});
      continue;
    }
    const { ingestCredentialingEmail } = await import('../credentialingOperations.service.js');
    const credentialing = await ingestCredentialingEmail({
      addresses: ['to','cc','delivered-to','x-original-to','envelope-to'].flatMap(key => extractEmails(hdrs.get(key))),
      fromEmail, subject, bodyText: pickBodyText(payload), messageId: hdrs.get('message-id'),
      threadId: full.data?.threadId, inReplyTo: hdrs.get('in-reply-to'), referencesHeader: hdrs.get('references'),
      receivedAt: new Date(Number(full.data?.internalDate) || Date.now()), gmail, gmailMessageId: id, payload
    });
    if (credentialing.ingested) {
      await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});
      results.inboxDeliveries++; continue;
    }
    if (await isSchoolWelcomeSupportReply({ addresses: [...routed.to, ...routed.cc, ...routed.deliveredTo], inReplyTo: hdrs.get('in-reply-to'), references: hdrs.get('references') })) {
      const support = await EmailSenderIdentity.findByAgencyAndIdentityKey(2, 'support');
      if (!support?.id) throw new Error('Support identity missing for school welcome reply');
      routed.senderIdentityId = support.id;
      routed.technology = true;
    }
    const automated = isAutoReply(hdrs);
    if (!automated && routed.senderIdentityId && !routed.technology) {
      const {ingestSchoolContactWorkReply}=await import('../schoolContactReplyRouting.service.js');
      const schoolContactReply=await ingestSchoolContactWorkReply({identityId:routed.senderIdentityId,fromEmail,
        toAddresses:[...routed.to,...routed.deliveredTo,...extractEmails(hdrs.get('x-original-to')),...extractEmails(hdrs.get('envelope-to'))],ccAddresses:routed.cc,
        inReplyTo:hdrs.get('in-reply-to'),referencesHeader:hdrs.get('references'),messageIdHeader:hdrs.get('message-id'),
        subject,bodyText:pickBodyText(payload),gmail,gmailMessageId:id,gmailPayload:payload,receivedAt:new Date(Number(full.data?.internalDate)||Date.now())});
      if(schoolContactReply.ingested){
        await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});
        results.inboxDeliveries++;continue;
      }
      const {resolvePersonalReminderMailbox}=await import('../personalThreadReminder.service.js');
      const reminderMailbox=await resolvePersonalReminderMailbox({identityId:routed.senderIdentityId,fromEmail,
        addresses:[...routed.to,...routed.cc,...routed.deliveredTo,...extractEmails(hdrs.get('x-original-to')),...extractEmails(hdrs.get('envelope-to'))],
        inReplyTo:hdrs.get('in-reply-to'),referencesHeader:hdrs.get('references')});
      if(reminderMailbox){
        const delivered=await ingestPersonalMailboxInbound({gmail,gmailMessageId:id,gmailPayload:payload,agencyId:reminderMailbox.agency_id,
          identity:reminderMailbox,reminderId:reminderMailbox.reminder_id,fromEmail,subject,bodyText:pickBodyText(payload),
          messageIdHeader:hdrs.get('message-id')||`gmail:${id}`,inReplyTo:hdrs.get('in-reply-to'),referencesHeader:hdrs.get('references'),
          receivedAt:new Date(Number(full.data?.internalDate)||Date.now()),to:routed.to,cc:routed.cc});
        if(!delivered?.ingested)throw new Error('Personal reminder reply could not be saved');
        await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});
        results.inboxDeliveries++;continue;
      }

      const { ingestSupervisionReply } = await import('../supervisionEmailReplies.service.js');
      const supervisionReply = await ingestSupervisionReply({gmail,gmailMessageId:id,gmailPayload:payload,identityId:routed.senderIdentityId,fromEmail:rawFromEmail,
        inReplyTo:hdrs.get('in-reply-to'),referencesHeader:hdrs.get('references'),threadId:full.data?.threadId,
        messageId:hdrs.get('message-id') || `gmail:${id}`,subject,bodyText:pickBodyText(payload),
        receivedAt:new Date(Number(full.data?.internalDate)||Date.now()),authenticationResults:hdrs.get('authentication-results')||''});
      if(supervisionReply.ingested){
        await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});
        results.inboxDeliveries += 1;
        continue;
      }

      const { resolvePersonalReplyMailbox } = await import('../personalMailboxReplyRouting.service.js');
      const personalReply = await resolvePersonalReplyMailbox({ identityId: routed.senderIdentityId, fromEmail,
        inReplyTo: hdrs.get('in-reply-to'), referencesHeader: hdrs.get('references'), threadId: full.data?.threadId });
      if (personalReply) {
        const replyDelivery = await ingestPersonalMailboxInbound({ gmail, gmailMessageId: id, gmailPayload: payload,
          agencyId: personalReply.agency_id, identity: personalReply, conversationId:personalReply.reply_conversation_id, fromEmail, subject, bodyText: pickBodyText(payload),
          messageIdHeader: hdrs.get('message-id'), threadId: full.data?.threadId,
          inReplyTo: hdrs.get('in-reply-to'), referencesHeader: hdrs.get('references'),
          receivedAt: new Date(Number(full.data?.internalDate) || Date.now()), to: routed.to, cc: routed.cc, replyToEmail:extractEmails(hdrs.get('reply-to'))[0]||null });
        if(!replyDelivery?.ingested)throw new Error('Shared mailbox reply could not be saved');
        await gmail.users.messages.modify({ userId: 'me', id, requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] } });
        results.inboxDeliveries += 1;
        continue;
      }
    }
    // Human inboxes receive receipts, notifications and staff mail too. Suppress
    // automated *responses*, not delivery. Each recipient has an inbox-scoped receipt.
    const routedIdentity = Number(routed.senderIdentityId) === Number(outreachIdentity?.id) ? outreachIdentity
      : (routed.senderIdentityId ? await EmailSenderIdentity.findById(routed.senderIdentityId) : null);
    if (routedIdentity) {
      const { captureGroupOperationalNotice } = await import('../groupOperationalNotices.service.js');
      const notice = await captureGroupOperationalNotice({ identity: routedIdentity, fromEmail, fromDisplayName, subject,
        messageId: hdrs.get('message-id') || `gmail:${id}`, threadId: full.data?.threadId || null,
        receivedAt: new Date(Number(full.data?.internalDate) || Date.now()), bodyText: pickBodyText(payload), to: routed.to, cc: routed.cc, gmail, gmailMessageId: id, payload });
      if (notice.ingested) {
        await gmail.users.messages.modify({ userId: 'me', id, requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] } });
        results.inboxDeliveries += 1;
        continue;
      }
    }
    const routedGroup = groupKeyForIdentity(routedIdentity);
    const schoolDestination = !routed.technology && (!routedGroup || routedGroup === 'schools')
      ? await findDirectSchoolGroup(routed.to, routed.cc) : null;
    const directSchool = !routedGroup || Number(routedIdentity.agency_id) === schoolDestination?.agencyId
      ? schoolDestination : null;
    // Explicit department mail and existing department replies keep their
    // ticket route. A school-addressed post gets an agency-owned copy.
    const visibleDepartment = [...routed.to, ...routed.cc].includes(String(routedIdentity?.from_email || '').toLowerCase());
    const hasReplyHeaders = !!(hdrs.get('in-reply-to') || hdrs.get('references'));
    const saveAsSchoolGroup = directSchool && (!routedGroup || (!visibleDepartment && !hasReplyHeaders));
    if (saveAsSchoolGroup) {
      const schoolMail = {
        school: directSchool, to: routed.to, cc: routed.cc, fromEmail, subject,
        bodyText: pickBodyText(payload), messageId: hdrs.get('message-id') || `gmail:${id}`,
        threadId: full.data?.threadId, receivedAt: new Date(Number(full.data?.internalDate) || Date.now()),
        gmail, gmailMessageId: id, payload
      };
      let notice;
      if (automated || packetNotificationSubject(subject)) {
        const { readGmailBodyHtml } = await import('../../utils/gmailMessageParse.shared.js');
        notice = await recordSchoolGroupEmail({ ...schoolMail, agencyId: directSchool.agencyId, automated,
          messageId: hdrs.get('x-original-message-id') || schoolMail.messageId,
          bodyHtml: await readGmailBodyHtml(payload, { gmail, gmailMessageId: id }) });
      }
      if (!notice?.handled) await recordDirectSchoolGroupEmail(schoolMail);
      results.inboxDeliveries += 1;
    }
    let personalRecipients;
    try {
      personalRecipients = await resolvePersonalMailRecipients(schoolGroupPersonalAddresses({
        to: routed.to, cc: routed.cc, school: directSchool,
        deliveryAddresses: [...routed.deliveredTo, ...extractEmails(hdrs.get('x-original-to')), ...extractEmails(hdrs.get('envelope-to'))]
      }), {
        sentFromEmail: (full.data?.labelIds || []).includes('SENT') ? rawFromEmail : null,
        bccAddresses: (full.data?.labelIds || []).includes('SENT') ? extractEmails(hdrs.get('bcc')) : []
      });
      for (const recipient of personalRecipients) {
        const result = await ingestPersonalMailboxInbound({
          gmail, gmailMessageId: id, gmailPayload: payload, agencyId: recipient.agency_id,
          identity: recipient, fromEmail, subject, bodyText: pickBodyText(payload),
          messageIdHeader: hdrs.get('message-id') || null, threadId: full.data?.threadId || null,
          inReplyTo: hdrs.get('in-reply-to') || null, referencesHeader: hdrs.get('references') || null,
          receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now()),
          to: routed.to, cc: routed.cc, allowAutomation: !automated && !routed.technology, replyToEmail: extractEmails(hdrs.get('reply-to'))[0] || null
        });
        if (result?.ignored) { results.ignored += 1; continue; }
        if (!result?.ingested) throw new Error('Personal recipient could not be persisted');
        results.inboxDeliveries += 1;
      }
    } catch (e) {
      throw e; // Never acknowledge partial fan-out; outer retry preserves successful copies.
    }
    if (saveAsSchoolGroup) {
      await gmail.users.messages.modify({ userId: 'me', id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] } });
      continue;
    }
    if(routedIdentity?.agency_id && (automated || !/^\s*(?:re|fw|fwd):/i.test(subject) && / - (?:Paper Enrollment Packet Uploaded|Digital Enrollment Packet)$/i.test(subject))){
      const packetEmail=await recordSchoolGroupEmail({agencyId:routedIdentity.agency_id,fromEmail,subject,automated,gmail,gmailMessageId:id,payload,
        messageId:hdrs.get('x-original-message-id') || hdrs.get('message-id') || `gmail:${id}`,threadId:full.data?.threadId,
        bodyText:pickBodyText(payload),bodyHtml:await (await import('../../utils/gmailMessageParse.shared.js')).readGmailBodyHtml(payload,{gmail,gmailMessageId:id}),
        to:routed.to,cc:routed.cc,deliveredTo:routed.deliveredTo,receivedAt:new Date(Number(full.data?.internalDate) || Date.now())});
      if(packetEmail.handled){await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});results.inboxDeliveries++;continue;}
    }

    if ((automated && (!groupKeyForIdentity(routedIdentity) || groupKeyForIdentity(routedIdentity)==='schools')) || (personalRecipients.length && (!routed.senderIdentityId ||
        personalRecipients.some((r) => Number(r.id) === Number(routed.senderIdentityId))))) {
      await gmail.users.messages.modify({ userId: 'me', id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] } });
      if (!personalRecipients.length) results.ignored += 1;
      continue;
    }

    const senderIdentityId = routed.senderIdentityId;
    if (!senderIdentityId) {
      results.unroutable += 1;
      await gmail.users.messages.modify({
        userId: 'me',
        id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, ignoredLabelId] }
      });
      continue;
    }

    const identity = routedIdentity;
    const agencyId = identity?.agency_id || null;
    const agency = agencyId ? await Agency.findById(agencyId) : null;
    const agencyName = agency?.name || 'your organization';

    const bodyText = pickBodyText(payload);
    if(identity?.identity_key==='transition_sequence'&&Number(agencyId)===2){
      try{
        const {authenticatedFamilySender}=await import('../familyEmailPolicy.js');
        const result=await (await import('../transitionMeetingSequenceLive.service.js')).handleTransitionInbound({agencyId,senderIdentityId,fromEmail:rawFromEmail,bodyText,headers:payload?.headers||[],gmailMessageId:id,inReplyTo:hdrs.get('in-reply-to'),automated:!!hdrs.get('auto-submitted')&&hdrs.get('auto-submitted')!=='no',authenticatedSender:authenticatedFamilySender(payload?.headers||[],rawFromEmail)});
        if(result?.retry||result?.busy)continue;
        if(result?.handled){
          if(result.review)continue; // Keep unusual replies visible and unread for Rachel.
          await gmail.users.messages.modify({userId:'me',id,requestBody:{removeLabelIds:['UNREAD'],addLabelIds:[processedLabelId]}});continue;
        }
      }catch(error){console.warn('[Transition inbound] Review needed',error.code||error.status||'reply_failed');continue;}
    }

    // Private family commands precede the outbound-identity filter: a parent may also
    // have a personal sending identity. Use the actual From, never a rewritten Reply-To.
    if (isAppEmailIdentity(identity)) {
      const { handleFamilyEmailInbound } = await import('../familyEmail.service.js');
      const { extractFamilyEmailText } = await import('../familyEmailPolicy.js');
      try {
        const familyResult = await handleFamilyEmailInbound({ fromEmail: rawFromEmail, subject, bodyText: await extractFamilyEmailText(payload), agencyId,
          senderIdentityId, headers: payload?.headers || [], gmailMessageId: id,
          messageIdHeader: hdrs.get('message-id') || null });
        if (familyResult.handled) {
          if (familyResult.retry) continue;
          if (familyResult.replied) results.replied += 1; else results.ignored += 1;
          await gmail.users.messages.modify({ userId: 'me', id,
            requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] } });
          continue;
        }
      } catch (error) {
        // Leave unread for retry; never send private family text to workplace support queues.
        console.warn('[EmailAgent] family command will retry:', error?.code || error?.status || 'processing_failed');
        continue;
      }
    }

    // School/support mail is a human conversation. Save both sides in one
    // canonical ticket before legacy own-sender filters discard staff copies.
    // This path only drafts; every external response requires an explicit send.
    if (agencyId && !routed.technology && !isTechnologyIdentity(identity)) {
      const schoolContext = await findSchoolContextByInboundAddresses({ agencyId,
        addresses: [routed.matchedAddress, ...routed.to, ...routed.cc, ...(routed.deliveredTo || [])] });
      const managed = isManagedSupportIdentity(identity, { agencyId,
        schoolAddresses: schoolContext?.mailboxAddress ? [schoolContext.mailboxAddress] : [] });
      if (managed) {
        const [[staffSender]] = await pool.execute(`SELECT u.id,u.role FROM users u
          WHERE (LOWER(TRIM(u.email))=? OR LOWER(TRIM(u.username))=? OR LOWER(TRIM(u.work_email))=? OR LOWER(TRIM(u.personal_email))=?)
            AND u.role NOT IN ('school_staff','client_guardian')
            AND COALESCE(u.is_active,1)=1 AND COALESCE(u.is_archived,0)=0
            AND (u.role='super_admin' OR EXISTS (SELECT 1 FROM user_agencies ua
              WHERE ua.user_id=u.id AND ua.agency_id=? AND COALESCE(ua.is_active,1)=1)) LIMIT 1`,
        [fromEmail, fromEmail, fromEmail, fromEmail, agencyId]);
        const [[sharedSender]] = await pool.execute(`SELECT * FROM email_sender_identities
          WHERE agency_id=? AND LOWER(TRIM(from_email))=? AND is_active=1 LIMIT 1`, [agencyId, fromEmail]);
        const departmentKey = groupKeyForIdentity(identity);
        if (departmentKey === 'payroll') {
          const { default: payrollReportInbox } = await import('../payrollReportInbox.service.js');
          const report = await payrollReportInbox.syncGmailReceipt({ agencyId, gmail, message: full.data });
          if (report.handled) {
            await gmail.users.messages.modify({ userId: 'me', id,
              requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] } });
            results.inboxDeliveries++;
            continue;
          }
        }
        const departmentResponder = departmentKey && staffSender?.id
          ? (await listUserDepartmentalGroupKeys({ agencyId, userId: staffSender.id })).includes(departmentKey) : false;
        const replying = !!(hdrs.get('in-reply-to') || hdrs.get('references'));
        const sharedStaffSender = isManagedSupportIdentity(sharedSender, { agencyId,
          schoolAddresses: schoolContext?.mailboxAddress ? [schoolContext.mailboxAddress] : [] });
        const schoolSender = !!(schoolContext?.mailboxAddress && String(schoolContext.mailboxAddress).toLowerCase() === fromEmail);
        const staffCopy = departmentKey ? isDepartmentalStaffCopy({ identity, departmentResponder, replying,
          sharedSender: sharedStaffSender, schoolSender, recipients: [...routed.to, ...routed.cc] })
          : isSupportEmailResponderRole(staffSender?.role) || sharedStaffSender || schoolSender;
        const saved = await ingestSupportTicketEmail({ agencyId, targetScope:routed.targetScope,
          topic: DEPARTMENTAL_GROUPS[departmentKey]?.topic || 'general',
          schoolOrganizationId: schoolContext?.schoolOrganizationId || null,
          fromEmail, fromDisplayName, subject, bodyText,
          messageId: hdrs.get('message-id') || `gmail:${id}`, threadId: full.data?.threadId || null,
          inReplyTo: hdrs.get('in-reply-to') || null, referencesHeader: hdrs.get('references') || null,
          gmailMessageId: id, gmail, payload, recipients: [...new Set([routed.matchedAddress, ...(routed.to || []), ...(routed.cc || [])].filter(Boolean))], cc: routed.cc || [],
          headers: { autoSubmitted: hdrs.get('auto-submitted') || null,
            listId: String(hdrs.get('list-id') || '').slice(0, 200), listUnsubscribe: !!hdrs.get('list-unsubscribe') },
          receivedAt: new Date(Number(full.data?.internalDate) || Date.now()),
          staffCopy, staffUserId: staffCopy ? staffSender?.id || null : null,
          authenticationResults: googleAuthenticationResults(payload?.headers),
          createdByUserId: !staffCopy ? staffSender?.id || null : null, generateDraft: !staffCopy, autoPacketIntake: !staffCopy });
        if (saved.handled) {
          results.draftedToTickets += staffCopy ? 0 : 1;
          if (departmentKey === 'payroll' && !staffCopy) {
            const { notifyPayrollTicket } = await import('../payrollTicketNotifications.service.js');
            await notifyPayrollTicket({ agencyId, ticketId: saved.ticketId, mailbox: identity.from_email,
              actorUserId: staffSender?.id || null });
          }
        }
        else results.ignored += 1;
        await gmail.users.messages.modify({ userId: 'me', id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId,
            ...(saved.handled && !staffCopy ? [needsHumanLabelId] : [])] } });
        continue;
      }
    }

    // Loop protection: ignore our own sent mail (identities + school group addresses)
    if (ignoreOutboundTechnologyCopy(fromEmail, ourFromEmails, routed.technology)) {
      results.ignored += 1;
      await gmail.users.messages.modify({
        userId: 'me',
        id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, ignoredLabelId] }
      });
      continue;
    }

    if (routed.technology || isTechnologyIdentity(identity)) {
      const result = await ingestTechnologyEmail({ identity, fromEmail, subject, bodyText,
        messageId: hdrs.get('message-id') || `gmail:${id}`, threadId: full.data?.threadId,
        gmailMessageId: id, gmail, payload, recipients: [...routed.to, ...routed.cc],
        receivedAt: new Date(Number(full.data?.internalDate) || Date.now()) });
      if (!result.ingested) throw new Error('Technology email could not be saved');
      await gmail.users.messages.modify({ userId: 'me', id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] } });
      results.needsHuman += 1;
      continue;
    }

    // Presence Time mailbox (time@plottwistco.com) — status / planned-out for Team Board staff
    if (isPresenceTimeIdentity(identity)) {
      try {
        const messageIdHeader = hdrs.get('message-id') || null;
        const presenceResult = await handlePresenceTimeInbound({
          fromEmail,
          subject,
          bodyText,
          senderIdentityId,
          messageIdHeader
        });
        if (presenceResult?.replied) results.replied += 1;
        else results.ignored += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] }
        });
      } catch (presenceErr) {
        console.error('[EmailAgent] Presence Time handler failed:', presenceErr);
        results.needsHuman += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
        });
      }
      continue;
    }

    // Email App Assistant (app@tenant) — office/school/task Q&A scoped to the tenant mailbox
    if (isAppEmailIdentity(identity)) {
      try {
        const messageIdHeader = hdrs.get('message-id') || null;
        const appResult = await handleAppEmailInbound({
          fromEmail,
          subject,
          bodyText,
          senderIdentityId,
          agencyId,
          messageIdHeader
        });
        if (appResult?.replied) results.replied += 1;
        else results.ignored += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] }
        });
      } catch (appErr) {
        console.error('[EmailAgent] App Email Assistant failed:', appErr);
        results.needsHuman += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
        });
      }
      continue;
    }

    // Hub messages@ replies (messages+token@domain) → same communication conversation
    {
      const { isMessagesIdentity, ingestHubEmailReply } = await import('../hubEmailInbound.service.js');
      if (isMessagesIdentity(identity)) {
        try {
          const hubResult = await ingestHubEmailReply({
            gmail, gmailMessageId: id, gmailPayload: full.data?.payload,
            agencyId,
            identity,
            fromEmail,
            subject,
            bodyText,
            toAddresses: routed.to || [],
            ccAddresses: routed.cc || [],
            threadId: full.data?.threadId || null,
            messageIdHeader: hdrs.get('message-id') || null,
            inReplyTo: hdrs.get('in-reply-to') || null,
            referencesHeader: hdrs.get('references') || null,
            receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now())
          });
          if (hubResult?.ingested) {
            results.inboxDeliveries += 1;
            await gmail.users.messages.modify({
              userId: 'me',
              id,
              requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] }
            });
            continue;
          }
        } catch (hubErr) {
          throw hubErr; // Preserve unread reply and defer it without blocking other messages.
        }
      }
    }

    // Hire / personal My Inbox (group work email) — deliver into the owner's app inbox
    if (isPersonalMailboxIdentity(identity)) {
      try {
        const ingested = await ingestPersonalMailboxInbound({
          gmail, gmailMessageId: id, gmailPayload: full.data?.payload,
          agencyId,
          identity,
          fromEmail,
          subject,
          bodyText,
          messageIdHeader: hdrs.get('message-id') || null,
          threadId: full.data?.threadId || null,
          inReplyTo: hdrs.get('in-reply-to') || null,
          referencesHeader: hdrs.get('references') || null,
          receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now()),
          to: routed.to || [],
          cc: routed.cc || []
        });
        if (ingested?.ingested) results.inboxDeliveries += 1;
        else results.ignored += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] }
        });
      } catch (personalErr) {
        throw personalErr; // Preserve unread message and apply bounded retry backoff.
      }
      continue;
    }

    if (statusDraftsEnabled) {
      const schoolContext = await findSchoolContextByInboundAddresses({
        agencyId,
        addresses: [routed.matchedAddress, ...routed.to, ...routed.cc, ...(routed.deliveredTo || [])]
      });
      if (!schoolContext?.schoolOrganizationId) {
        results.needsHuman += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
        });
        continue;
      }

      const policy = await resolveEffectiveEmailAiPolicy({
        agencyId,
        schoolOrganizationId: schoolContext.schoolOrganizationId
      });
      const sender = await findKnownSender({
        schoolOrganizationId: schoolContext.schoolOrganizationId,
        fromEmail
      });
      if (sender.senderDisplayName) {
        fromDisplayName = sender.senderDisplayName;
      }

      // Skip ticket creation if sender is an internal employee or provider.
      // School contacts and external senders (school accounts) should still create tickets.
      if (sender.isEmployeeOrProvider) {
        console.log(`[EmailAgent] Ignoring email from employee/provider (role: ${sender.senderRole}): ${fromEmail}`);
        results.ignored += 1;
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, ignoredLabelId] }
        });
        continue;
      }

      const senderAllowed = isSenderAllowedForPolicy({
        policyMode: normalizeEmailAiPolicyMode(policy.mode),
        isKnownContact: sender.isKnownContact,
        isKnownAccount: sender.isKnownAccount
      });

      const creatorUserId = sender.accountUserId || null;
      // Actor for mutations that require a user id (reinit patches) — not used for ticket attribution.
      const actorUserId = sender.accountUserId || (await findFallbackCreatorUserId(agencyId));

      // Unknown / not-yet-allowed senders still become support tickets so staff
      // can review (e.g. "please add our new social worker") instead of silently
      // dropping with only a Gmail label.
      if (!senderAllowed) {
        results.needsHuman += 1;
        {
          const ticketId = await createEmailDraftSupportTicket({
            schoolOrganizationId: schoolContext.schoolOrganizationId,
            agencyId,
            createdByUserId: creatorUserId,
            subject,
            bodyText,
            fromEmail,
            fromDisplayName,
            messageId: hdrs.get('message-id') || null,
            gmailClient: gmail,
            gmailMessageId: id,
            payload,
            threadId: full.data?.threadId || null,
            receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now()),
            recipients: Array.from(new Set([...(routed.to || []), ...(routed.cc || [])])),
            matchedClient: null,
            draftResponse: null,
            draftConfidence: null,
            draftStatus: 'needs_review',
            escalationReason: 'unknown_sender_needs_human',
            metadata: {
              policyMode: policy.mode,
              policySource: policy.source,
              knownContact: sender.isKnownContact,
              knownAccount: sender.isKnownAccount,
              detectedIntentClasses: ['other'],
              recommendation: 'needs_review'
            }
          }).catch(() => 0);
          if (ticketId) results.draftedToTickets += 1;
        }
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
        });
        continue;
      }

      const allowedSenderIdentityKeys = Array.isArray(policy.allowedSenderIdentityKeys)
        ? policy.allowedSenderIdentityKeys
        : [];
      if (allowedSenderIdentityKeys.length > 0) {
        const identityKeyNorm = String(identity?.identity_key || '').trim().toLowerCase();
        if (!allowedSenderIdentityKeys.includes(identityKeyNorm)) {
          results.needsHuman += 1;
          {
            const ticketId = await createEmailDraftSupportTicket({
              schoolOrganizationId: schoolContext.schoolOrganizationId,
              agencyId,
              createdByUserId: creatorUserId,
              subject,
              bodyText,
              fromEmail,
              fromDisplayName,
              messageId: hdrs.get('message-id') || null,
              gmailClient: gmail,
              gmailMessageId: id,
              payload,
              threadId: full.data?.threadId || null,
              receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now()),
              recipients: Array.from(new Set([...(routed.to || []), ...(routed.cc || [])])),
              matchedClient: null,
              draftResponse: null,
              draftConfidence: null,
              draftStatus: 'needs_review',
              escalationReason: 'sender_identity_not_allowed_by_policy',
              metadata: {
                policyMode: policy.mode,
                policySource: policy.source,
                allowedSenderIdentityKeys,
                identityKey: identityKeyNorm,
                knownContact: sender.isKnownContact,
                knownAccount: sender.isKnownAccount,
                detectedIntentClasses: ['other'],
                recommendation: 'needs_review'
              }
            }).catch(() => 0);
            if (ticketId) results.draftedToTickets += 1;
          }
          await gmail.users.messages.modify({
            userId: 'me',
            id,
            requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
          });
          continue;
        }
      }

      // External senders (no users-table account) still create tickets with
      // created_by_user_id NULL + created_by_source_key = inbound_email.

      const intent = await classifyStatusIntent({ subject, bodyText });
      const reinitIntent = reinitIntakeEnabled
        ? await classifyReinitIntent({ subject, bodyText })
        : { isReinitIntent: false, confidence: 0, summary: null };

      const detectedIntents = [];
      if (intent.isStatusIntent) detectedIntents.push('school_status_request');
      if (reinitIntent.isReinitIntent) detectedIntents.push('school_reinit_update');
      const allowedDetected = detectedIntents.filter((intentClass) =>
        isIntentAllowedByPolicy({
          intentClass,
          allowedIntentClasses: policy.allowedIntentClasses
        })
      );

      if (!allowedDetected.length) {
        results.needsHuman += 1;
        await createEmailDraftSupportTicket({
          schoolOrganizationId: schoolContext.schoolOrganizationId,
          agencyId,
          createdByUserId: creatorUserId,
          subject,
          bodyText,
          fromEmail,
          fromDisplayName,
          messageId: hdrs.get('message-id') || null,
          gmailClient: gmail,
          gmailMessageId: id,
          payload,
          threadId: full.data?.threadId || null,
          inReplyTo: hdrs.get('in-reply-to') || null,
          referencesHeader: hdrs.get('references') || null,
          receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now()),
          recipients: Array.from(new Set([...(routed.to || []), ...(routed.cc || [])])),
          matchedClient: null,
          draftResponse: null,
          draftConfidence: Math.max(Number(intent.confidence || 0), Number(reinitIntent.confidence || 0)),
          draftStatus: 'needs_review',
          escalationReason: 'intent_not_allowed_by_policy',
          metadata: {
            policyMode: policy.mode,
            policySource: policy.source,
            allowedIntentClasses: policy.allowedIntentClasses || [],
            detectedIntentClasses: detectedIntents.length ? detectedIntents : ['other']
          }
        }).catch(() => {});
        await gmail.users.messages.modify({
          userId: 'me',
          id,
          requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
        });
        continue;
      }

      let reinitResult = null;
      if (allowedDetected.includes('school_reinit_update')) {
        reinitResult = await applyReinitPatchesFromEmail({
          agencyId,
          schoolOrganizationId: schoolContext.schoolOrganizationId,
          subject,
          bodyText,
          schoolName: schoolContext.schoolName,
          actorUserId
        }).catch((e) => ({
          applied: false,
          reason: `error:${e?.message || 'unknown'}`,
          cycle: null,
          patches: {},
          updatedSections: []
        }));
        if (reinitResult?.applied) results.reinitUpdated += 1;
      }

      const statusAllowed = allowedDetected.includes('school_status_request');
      const clients = statusAllowed
        ? await listSchoolClientsForStatusReply({ schoolOrganizationId: schoolContext.schoolOrganizationId })
        : [];
      let match = statusAllowed && intent.isStatusIntent
        ? matchSchoolClient({ query: intent.clientReference, clients })
        : { match: null, confidence: 0, reason: 'not_status_intent', candidates: [] };

      // If the student isn't on this school's roster yet, search the agency
      // (prior schools) by name/initials so staff can add them to Russell.
      let crossSchoolCandidates = [];
      if (
        statusAllowed
        && intent.isStatusIntent
        && !match.match
        && (intent.clientReference || true)
      ) {
        try {
          const { rematchTicketClientsAcrossSchools } = await import('./crossSchoolClientMatch.service.js');
          const rematch = await rematchTicketClientsAcrossSchools({
            agencyId,
            schoolOrganizationId: schoolContext.schoolOrganizationId,
            schoolName: schoolContext.schoolName,
            subject,
            bodyText,
            existingExtracted: intent.clientReference || null
          });
          crossSchoolCandidates = rematch.candidates || [];
          if (rematch.primaryReference && !intent.clientReference) {
            intent.clientReference = rematch.primaryReference;
          }
          // Auto-link only when already affiliated at this school with high confidence.
          if (rematch.match?.atTargetSchool && rematch.confidence >= 0.85) {
            const schoolClients = clients.length
              ? clients
              : await listSchoolClientsForStatusReply({ schoolOrganizationId: schoolContext.schoolOrganizationId });
            const found = schoolClients.find((c) => Number(c.id) === Number(rematch.match.clientId));
            if (found) {
              match = {
                match: found,
                confidence: rematch.confidence,
                reason: rematch.reason || 'cross_school_at_target',
                candidates: rematch.candidates.slice(0, 3).map((c) => ({
                  client: { id: c.clientId, initials: c.initials, full_name: c.fullName, identifier_code: c.identifierCode },
                  score: c.score,
                  reason: c.reason
                }))
              };
            }
          } else if (crossSchoolCandidates.length && (!match.candidates || !match.candidates.length)) {
            match = {
              match: null,
              confidence: rematch.confidence || 0,
              reason: rematch.reason || 'prior_school_candidates',
              candidates: crossSchoolCandidates.slice(0, 3).map((c) => ({
                client: {
                  id: c.clientId,
                  initials: c.initials,
                  full_name: c.fullName,
                  identifier_code: c.identifierCode,
                  at_target_school: c.atTargetSchool,
                  priorSchoolName: c.priorSchoolName,
                  organization_name: c.priorSchoolName
                },
                score: c.score,
                reason: c.reason
              }))
            };
          }
        } catch (err) {
          console.warn('[inbound] cross-school rematch failed:', err?.message || err);
        }
      }

      let draftResponse = null;
      let draftSources = [];
      let draftStatus = 'needs_review';
      let escalationReason = statusAllowed
        ? (intent.isStatusIntent ? 'no_client_match' : 'not_status_intent')
        : (reinitResult?.applied ? null : (reinitResult?.reason || 'reinit_only'));
      let checklistItems = [];
      const proposedReplyFrom = await resolvePreferredReplyAlias({
        agencyId,
        fallbackFromEmail: identity?.from_email || 'schoolreply@itsco.health'
      });

      if (statusAllowed && intent.isStatusIntent && match.match) {
        const threshold = Number(policy.matchConfidenceThreshold || 0.75);
        if (Number(match.confidence || 0) < threshold) {
          draftStatus = 'needs_review';
          escalationReason = 'low_confidence_client_match';
        }
        checklistItems = await getClientChecklistDetailsForStatusReply({
          clientId: match.match.id,
          agencyId: match.match.agency_id || agencyId
        });
        if (escalationReason !== 'low_confidence_client_match') {
          const draftResult = await generateStatusDraft({
            agencyId: match.match.agency_id || agencyId,
            schoolOrganizationId: schoolContext.schoolOrganizationId,
            schoolName: schoolContext.schoolName,
            subject,
            bodyText,
            senderEmail: fromEmail,
            replyAlias: proposedReplyFrom,
            client: match.match,
            checklistItems
          }).catch(() => null);
          draftResponse = draftResult?.text || null;
          draftSources = draftResult?.draftSources || [];
          if (draftResponse) {
            draftStatus = 'safe_to_send';
            escalationReason = null;
          } else {
            draftStatus = 'needs_review';
            escalationReason = 'draft_generation_failed';
          }
        }
      } else if (statusAllowed && intent.isStatusIntent) {
        if (match.reason === 'ambiguous') escalationReason = 'ambiguous_client_match';
        else if (match.reason === 'low_confidence') escalationReason = 'low_confidence_client_match';
        else escalationReason = 'no_client_match';
      } else if (reinitResult?.applied) {
        draftStatus = 'needs_review';
        escalationReason = null;
        draftResponse = [
          `Thanks for the update${schoolContext.schoolName ? ` for ${schoolContext.schoolName}` : ''}.`,
          reinitResult.updatedSections?.length
            ? `We captured details for: ${reinitResult.updatedSections.join(', ').replace(/_/g, ' ')}.`
            : 'We received your year-update information.',
          'Our team will review this in the collaborative year update and follow up if anything else is needed.',
          '',
          `— ${proposedReplyFrom || 'schoolreply@itsco.health'}`
        ].join('\n');
      }

      await createEmailDraftSupportTicket({
        schoolOrganizationId: schoolContext.schoolOrganizationId,
        agencyId,
        createdByUserId: creatorUserId,
        subject,
        bodyText,
        fromEmail,
        fromDisplayName,
        messageId: hdrs.get('message-id') || null,
        gmailClient: gmail,
        gmailMessageId: id,
        payload,
        threadId: full.data?.threadId || null,
        receivedAt: new Date(full.data?.internalDate ? Number(full.data.internalDate) : Date.now()),
        recipients: Array.from(new Set([...(routed.to || []), ...(routed.cc || [])])),
        matchedClient: match.match,
        draftResponse,
        draftConfidence: Math.max(
          Number(match.confidence || 0),
          Number(intent.confidence || 0),
          Number(reinitIntent.confidence || 0)
        ),
        draftStatus,
        escalationReason,
        metadata: {
          policyMode: policy.mode,
          policySource: policy.source,
          allowedIntentClasses: policy.allowedIntentClasses || [],
          detectedIntentClasses: detectedIntents,
          allowedDetectedIntents: allowedDetected,
          matchConfidenceThreshold: policy.matchConfidenceThreshold || 0.75,
          allowedSenderIdentityKeys: policy.allowedSenderIdentityKeys || [],
          knownContact: sender.isKnownContact,
          knownAccount: sender.isKnownAccount,
          extractedClientReference: intent.clientReference || null,
          matchReason: match.reason || null,
          recommendation: draftStatus,
          matchCandidates: (match.candidates || []).map((c) => ({
            clientId: c?.client?.id || null,
            initials: c?.client?.initials || null,
            identifierCode: c?.client?.identifier_code || null,
            fullName: c?.client?.full_name || null,
            score: c?.score || 0,
            reason: c?.reason || null,
            atTargetSchool: Boolean(c?.client?.at_target_school),
            priorSchoolName: c?.client?.priorSchoolName || c?.client?.organization_name || null,
            needsSchoolTransfer: c?.client?.at_target_school === false
              || Boolean(c?.client?.priorSchoolName && !c?.client?.at_target_school),
            targetSchoolName: schoolContext.schoolName || null
          })),
          targetSchoolName: schoolContext.schoolName || null,
          checklistItems: (checklistItems || []).map((item) => ({
            statusKey: item.statusKey,
            label: item.label,
            isNeeded: item.isNeeded,
            receivedAt: item.receivedAt
          })),
          proposedReplyFrom,
          reinit: reinitResult
            ? {
                applied: !!reinitResult.applied,
                reason: reinitResult.reason || null,
                cycleId: reinitResult.cycle?.id || null,
                cycleStatus: reinitResult.cycle?.status || null,
                schoolYear: reinitResult.cycle?.schoolYear || null,
                updatedSections: reinitResult.updatedSections || [],
                patches: reinitResult.patches || {},
                summary: reinitIntent.summary || null
              }
            : null,
          draftSources,
          lastDraftOrigin: 'inbound_status_email'
        }
      }).catch(() => {});

      results.draftedToTickets += 1;
      await gmail.users.messages.modify({
        userId: 'me',
        id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
      });
      continue;
    }

    const decision = await compileGeminiDecision({ agencyName, fromEmail, subject, bodyText }).catch((e) => {
      return { needsHuman: true, replyText: '', error: e.message };
    });

    if (decision.needsHuman || !decision.replyText) {
      results.needsHuman += 1;
      await gmail.users.messages.modify({
        userId: 'me',
        id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
      });
      continue;
    }

    const msgIdHeader = hdrs.get('message-id') || null;
    const references = hdrs.get('references') || msgIdHeader || null;
    const threadId = full.data?.threadId || null;

    const sendResult = await sendEmailFromIdentity({
      senderIdentityId,
      to: fromEmail,
      subject: subjectForReply(subject),
      text: decision.replyText,
      html: null,
      inReplyTo: msgIdHeader,
      references,
      threadId,
      source: 'auto'
    });

    if (sendResult?.skipped) {
      results.needsHuman += 1;
      await gmail.users.messages.modify({
        userId: 'me',
        id,
        requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId, needsHumanLabelId] }
      });
      continue;
    }

    results.replied += 1;
    await gmail.users.messages.modify({
      userId: 'me',
      id,
      requestBody: { removeLabelIds: ['UNREAD'], addLabelIds: [processedLabelId] }
    });
    } catch (error) {
      // Leave the failed delivery unacknowledged for retry without starving
      // every other provider's mail in this poll.
      failed=true;
      if(['GMAIL_MAILBOX_THROTTLED','GMAIL_MAILBOX_BUSY','EMAIL_SENDER_TEMPORARY'].includes(error.code))throw error;
      results.needsHuman += 1;
      await deferInboundMessage(mailbox,id,error);
      console.warn('[EmailAgent] message deferred:',error?.code || 'delivery_failed');
    } finally { if(!failed)await clearInboundRetry(mailbox,id); }
  }

  return results;
}
