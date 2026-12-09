/**
 * Agency-scoped Unfinished Digital Forms report (school + office enrollment packets).
 * Never returns session_token or deletion_token_hash.
 */
import pool from '../config/database.js';
import { listAffiliatedSchools, safeInt } from './schoolCoverageMetrics.service.js';
import { decryptIntakeSubmissionRows, INTAKE_PAYLOAD_ENCRYPTED_COLUMNS_SQL } from './intakeResponsesEncryption.service.js';
import { NON_CLIENT_INTAKE_FORM_TYPES } from '../utils/officeIntakeLink.js';

const EXCLUDED_FORM_TYPES = [...NON_CLIENT_INTAKE_FORM_TYPES];

function isMissingSchemaError(e) {
  const code = e?.code || '';
  if (code === 'ER_NO_SUCH_TABLE' || code === 'ER_BAD_FIELD_ERROR') return true;
  const msg = String(e?.message || '');
  return msg.includes("doesn't exist") || msg.includes('Unknown column');
}

export function normalizeReportScope(scope) {
  const s = String(scope || 'all').trim().toLowerCase();
  if (s === 'school' || s === 'office') return s;
  return 'all';
}

export function resolveRowScope(row) {
  const st = String(row?.scope_type || row?.scopeType || '').toLowerCase();
  if (st === 'school' || st === 'program') return 'school';
  if (safeInt(row?.school_organization_id || row?.schoolOrganizationId)) return 'school';
  if (Number(row?.inherits_school_master || row?.inheritsSchoolMaster || 0) === 1) return 'school';
  if (Number(row?.is_school_master || row?.isSchoolMaster || 0) === 1) return 'school';
  if (st === 'agency' || Number(row?.inherits_office_master || row?.inheritsOfficeMaster || 0) === 1) {
    return 'office';
  }
  return st === 'school' ? 'school' : 'office';
}

export function resolveCurrentStage(row, now = Date.now()) {
  if (row?.reminder_opt_out_at && !row?.has_session) return 'ended_without_submission';
  if (row?.draft_expires_at && new Date(row.draft_expires_at).getTime() <= now) return 'access_expired';
  if (row?.reminder_opt_out_at) return 'reminders_stopped';
  const consent = String(row?.reminder_consent_status || row?.reminderConsentStatus || '').toLowerCase();
  if (!consent) return 'awaiting_consent';
  if (consent === 'declined') return 'declined_no_reminders';
  if (row?.has_session === 0) return 'resume_unavailable';
  if ('signer_email' in row && !String(row.signer_email || '').trim()) return 'missing_email';
  if (!['failed','skipped','queued'].includes(row?.reminder3_event_status) && (row?.reminder_7d_sent_at || row?.reminder3SentAt)) return 'reminder_3_sent';
  if (!['failed','skipped','queued'].includes(row?.reminder2_event_status) && (row?.reminder_72h_sent_at || row?.reminder2SentAt)) return 'reminder_2_sent';
  if (!['failed','skipped','queued'].includes(row?.reminder1_event_status) && (row?.reminder_24h_sent_at || row?.reminder1SentAt)) return 'reminder_1_sent';
  return 'in_reminder_sequence';
}

export function isEnrollmentPacketFormType(formType) {
  const ft = String(formType || 'intake').trim().toLowerCase();
  if (!ft || ft === 'intake' || ft === 'public_form') return true;
  return !EXCLUDED_FORM_TYPES.includes(ft);
}

function excludedFormTypeSql(alias = 'il') {
  if (!EXCLUDED_FORM_TYPES.length) return '1=1';
  const list = EXCLUDED_FORM_TYPES.map((t) => `'${t.replace(/'/g, "''")}'`).join(', ');
  return `LOWER(COALESCE(${alias}.form_type, 'intake')) NOT IN (${list})`;
}

export function agencyMatchSql() {
  return `(
    CASE
      WHEN il.scope_type = 'agency' THEN il.organization_id
      ELSE COALESCE(
        CASE WHEN il.scope_type = 'school' THEN (
          SELECT af.agency_id FROM agency_schools af
          WHERE af.school_organization_id = il.organization_id AND af.is_active = 1
          ORDER BY af.updated_at DESC, af.id DESC LIMIT 1
        ) END,
        (
          SELECT oa.agency_id FROM organization_affiliations oa
          WHERE oa.organization_id = il.organization_id AND oa.is_active = 1
          ORDER BY oa.updated_at DESC, oa.id DESC LIMIT 1
        )
      )
    END
  ) = ?`;
}

function scopeFilterSql(scope) {
  if (scope === 'school') {
    return `(
      LOWER(COALESCE(il.scope_type, '')) IN ('school', 'program')
      OR COALESCE(il.inherits_school_master, 0) = 1
      OR COALESCE(il.is_school_master, 0) = 1
      OR s.school_organization_id IS NOT NULL
    )`;
  }
  if (scope === 'office') {
    return `(
      LOWER(COALESCE(il.scope_type, '')) = 'agency'
      AND COALESCE(il.inherits_school_master, 0) = 0
      AND COALESCE(il.is_school_master, 0) = 0
      AND s.school_organization_id IS NULL
    )`;
  }
  return `(
    (
      LOWER(COALESCE(il.scope_type, '')) IN ('school', 'program')
      OR COALESCE(il.inherits_school_master, 0) = 1
      OR COALESCE(il.is_school_master, 0) = 1
    )
    OR (
      LOWER(COALESCE(il.scope_type, '')) = 'agency'
      AND COALESCE(il.inherits_school_master, 0) = 0
    )
  )`;
}

function unfinishedWhereSql(scope) {
  return `
    LOWER(COALESCE(s.status, '')) IN ('started', 'consented')
    AND LOWER(COALESCE(s.status, '')) <> 'submitted'
    AND s.submitted_at IS NULL
    AND ${excludedFormTypeSql('il')}
    AND ${scopeFilterSql(scope)}
    AND ${agencyMatchSql()}
  `;
}

function isoOrNull(v) {
  if (!v) return null;
  try {
    const d = v instanceof Date ? v : new Date(v);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch {
    return null;
  }
}

function displayNameFromRow(row) {
  const first = String(row.reminder_first_name || '').trim();
  const signer = String(row.signer_name || '').trim();
  return first || signer || null;
}

function buildTimeline(row) {
  const events = [];
  const startedAt = isoOrNull(row.created_at || row.started_at);
  if (startedAt) {
    events.push({
      id: 'started',
      label: 'Form started',
      at: startedAt,
      status: 'info'
    });
  }
  const consentAt = isoOrNull(row.reminder_consent_at);
  const consent = String(row.reminder_consent_status || '').toLowerCase();
  if (consentAt && consent) {
    events.push({
      id: 'consent',
      label: consent === 'agreed' ? 'Reminders agreed' : 'Reminders declined',
      at: consentAt,
      status: consent === 'agreed' ? 'ok' : 'warn'
    });
  }
  const slots = [
    { key: '24h', at: row.reminder_24h_sent_at, status: row.reminder1_event_status, label: 'Reminder 1 (24h)' },
    { key: '72h', at: row.reminder_72h_sent_at, status: row.reminder2_event_status, label: 'Reminder 2 (72h)' },
    { key: '7d', at: row.reminder_7d_sent_at, status: row.reminder3_event_status, label: 'Reminder 3 (7d)' }
  ];
  for (const slot of slots) {
    const at = isoOrNull(slot.at);
    if (!at && !slot.status) continue;
    events.push({
      id: `reminder_${slot.key}`,
      label: slot.label,
      at: at || null,
      status: String(slot.status || (at ? 'sent' : 'pending')).toLowerCase()
    });
  }
  const expiresAt = isoOrNull(row.draft_expires_at);
  if (expiresAt) {
    events.push({
      id: 'expires',
      label: 'Resume access expires (answers retained)',
      at: expiresAt,
      status: 'info'
    });
  }
  if (row.reminder_opt_out_at) events.push({ id: 'reminders_stopped', label: 'Automatic reminders stopped', at: isoOrNull(row.reminder_opt_out_at), status: 'warn' });
  for (const notification of row.notifications || []) events.push({
    id: `communication_${notification.id}`,
    label: /_(manual|recovery)$/.test(notification.template_type) ? 'Support recovery email' : 'Enrollment reminder email',
    at: isoOrNull(notification.sent_at || notification.created_at),
    status: notification.delivery_status,
  });
  return events.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
}

const progressLabels = {
  school_enrollment_review: 'Final enrollment review',
  insurance_info: 'Insurance', communications: 'Communication choices',
  enrollment_communications: 'Communication choices', school_roi: 'School release',
  smart_school_roi: 'School release', smart_disclosure: 'Disclosure',
  packet_informed_group_consent: 'Informed consent', packet_policy_services: 'Policy and services',
  packet_hipaa_notice: 'Privacy notice', guardian_waiver: 'Family waivers',
  child_review: 'Child details', family_roster: 'Family details', questions: 'Questions'
};
function stepsArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
  }
  return [];
}
export function describeSavedEnrollmentProgress(data, steps = []) {
  const saved = data.progressSnapshot || {};
  const id = String(saved.currentFlowStepId || '');
  const flowId = id.replace(/__c\d+$/, '');
  const current = steps.find(step => String(step.id) === flowId);
  const label = current?.label || current?.title || progressLabels[flowId] || progressLabels[current?.type];
  const child = id.match(/__c(\d+)$/);
  const stage = saved.step ?? data.progressStep;
  const isPacketPage = Number(stage) === 2 || (stage == null && !!id);
  const stepIndex = saved.currentFlowIndex ?? data.currentFlowIndex;
  const currentPage = Number(saved.flowProgress?.page ?? (isPacketPage && Number.isInteger(stepIndex) ? stepIndex + 1 : 0));
  const totalPages = Number(saved.flowProgress?.total || 0);
  let pageName = isPacketPage && label ? String(label).slice(0, 160) : null;
  if (pageName && child) pageName += ` (child ${Number(child[1]) + 1})`;
  const atFinalReview = isPacketPage && flowId === 'school_enrollment_review';
  const started = !isPacketPage && !stage && !data.guardian?.email && !saved.guardian?.email
    && !(data.clients?.length || saved.clients?.length);
  if (!pageName && !isPacketPage && Number(stage) === 1) pageName = 'Parent details and consent';
  const completed = data.responses?.submission?.completedSchoolChildSteps || saved.intakeResponses?.submission?.completedSchoolChildSteps;
  const childPageCounts = {};
  for (const completedId of new Set(Array.isArray(completed) ? completed : [])) {
    const match = String(completedId).match(/__c(\d+)$/);
    if (match) childPageCounts[Number(match[1])] = (childPageCounts[Number(match[1])] || 0) + 1;
  }
  return {
    status: atFinalReview ? 'final_review' : started ? 'started' : 'in_progress',
    pageName,
    pageNumber: isPacketPage && currentPage > 0 && currentPage <= 500 ? currentPage : null,
    pageTotal: isPacketPage && currentPage > 0 && totalPages >= currentPage && totalPages <= 500 ? totalPages : null,
    ...(Object.keys(childPageCounts).length ? { childPageCounts } : {})
  };
}

export function mapUnfinishedRow(raw) {
  const scope = resolveRowScope(raw);
  let data = raw.intake_data || {};
  if (typeof data === 'string') { try { data = JSON.parse(data); } catch { data = {}; } }
  const saved = data.progressSnapshot || {};
  const guardian = data.guardian || saved.guardian || {};
  const parentName = [guardian.firstName, guardian.lastName].filter(Boolean).join(' ').trim();
  const notifications = (raw.notifications || []).map(n => ({
    id: Number(n.id), status: n.delivery_status, sentAt: isoOrNull(n.sent_at),
    manual: /_(manual|recovery)$/.test(n.template_type)
  }));
  const sentNotifications = notifications.filter(n => ['sent', 'delivered'].includes(n.status) && n.sentAt);
  const lastNotifiedAt = [...sentNotifications.map(n => n.sentAt),
    ...['24h','72h','7d'].map((slot, i) => ['failed','skipped','queued'].includes(raw[`reminder${i+1}_event_status`])
      ? null : isoOrNull(raw[`reminder_${slot}_sent_at`]))].filter(Boolean).sort().at(-1) || null;
  const reminder1SentAt = ['failed','skipped','queued'].includes(raw.reminder1_event_status) ? null : isoOrNull(raw.reminder_24h_sent_at);
  const reminder2SentAt = ['failed','skipped','queued'].includes(raw.reminder2_event_status) ? null : isoOrNull(raw.reminder_72h_sent_at);
  const reminder3SentAt = ['failed','skipped','queued'].includes(raw.reminder3_event_status) ? null : isoOrNull(raw.reminder_7d_sent_at);
  const reminder1Status = raw.reminder1_event_status
    ? String(raw.reminder1_event_status)
    : (reminder1SentAt ? 'sent' : null);
  const reminder2Status = raw.reminder2_event_status
    ? String(raw.reminder2_event_status)
    : (reminder2SentAt ? 'sent' : null);
  const reminder3Status = raw.reminder3_event_status
    ? String(raw.reminder3_event_status)
    : (reminder3SentAt ? 'sent' : null);

  const flat = {
    id: Number(raw.id) || null,
    displayName: parentName || displayNameFromRow(raw),
    enrollmentProgress: describeSavedEnrollmentProgress(data, raw.progressSteps || stepsArray(raw.intake_steps)),
    linkedClientId: safeInt(raw.linked_client_id) || null,
    staffFollowUp: raw.staffFollowUp || null,
    canEmailResume: raw.scope_type === 'school' && (raw.form_type || 'intake') === 'intake'
      && Number(raw.link_active) === 1 && !!raw.has_session && !raw.co_guardian_invite_id && !data.portalEnrollment
      && (data.responses?.submission?.communicationPreferences || data.submission?.communicationPreferences)?.noAutomaticEmail !== true,
    email: raw.signer_email ? String(raw.signer_email).trim().toLowerCase() : null,
    schoolName: raw.school_name ? String(raw.school_name) : null,
    schoolOrganizationId: safeInt(raw.school_organization_id) || null,
    scope,
    formType: String(raw.form_type || 'intake').toLowerCase() || 'intake',
    linkTitle: raw.link_title ? String(raw.link_title) : null,
    startedAt: isoOrNull(raw.created_at),
    lastSavedAt: isoOrNull(saved.savedAt || raw.created_at),
    childNames: (data.clients?.length ? data.clients : saved.clients || []).map(c =>
      c.fullName || c.full_name || [c.firstName || c.first_name, c.lastName || c.last_name].filter(Boolean).join(' ')).filter(Boolean),
    remindersStoppedAt: isoOrNull(raw.reminder_opt_out_at),
    resumeAvailable: !!raw.has_session && (!raw.draft_expires_at || new Date(raw.draft_expires_at).getTime() > Date.now()),
    lastNotifiedAt,
    notifications,
    draftExpiresAt: isoOrNull(raw.draft_expires_at),
    reminderConsentStatus: raw.reminder_consent_status
      ? String(raw.reminder_consent_status).toLowerCase()
      : null,
    reminderConsentAt: isoOrNull(raw.reminder_consent_at),
    reminder1SentAt,
    reminder1Status,
    reminder2SentAt,
    reminder2Status,
    reminder3SentAt,
    reminder3Status,
    currentStage: resolveCurrentStage({
      ...raw,
      reminder1SentAt,
      reminder2SentAt,
      reminder3SentAt
    })
  };

  const timeline = buildTimeline(raw);
  if (flat.staffFollowUp) timeline.push({ id: 'staff-follow-up', label: 'Staff recorded follow-up',
    at: flat.staffFollowUp.recordedAt, status: 'info' });
  return { ...flat, timeline: timeline.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0)) };
}

async function countDeletedLast30Days(agencyId, { scope, schoolOrganizationId }) {
  try {
    const params = [agencyId];
    let sql = `
      SELECT COUNT(*) AS cnt
      FROM unfinished_form_deletion_audits
      WHERE agency_id = ?
        AND deleted_at >= (NOW() - INTERVAL 30 DAY)
    `;
    if (scope === 'school') {
      sql += ` AND scope_type = 'school'`;
      if (schoolOrganizationId) {
        sql += ` AND school_organization_id = ?`;
        params.push(schoolOrganizationId);
      }
    } else if (scope === 'office') {
      sql += ` AND scope_type = 'office'`;
    }
    const [rows] = await pool.execute(sql, params);
    return Number(rows?.[0]?.cnt || 0);
  } catch (e) {
    if (isMissingSchemaError(e)) return 0;
    throw e;
  }
}

async function countCompletedLast30Days(agencyId, { scope, schoolOrganizationId }) {
  try {
    const params = [agencyId];
    let sql = `
      SELECT COUNT(*) AS cnt
      FROM intake_submissions s
      INNER JOIN intake_links il ON il.id = s.intake_link_id
      WHERE LOWER(COALESCE(s.status, '')) = 'submitted'
        AND s.submitted_at IS NOT NULL
        AND s.submitted_at >= (NOW() - INTERVAL 30 DAY)
        AND ${excludedFormTypeSql('il')}
        AND ${scopeFilterSql(scope)}
        AND ${agencyMatchSql()}
    `;
    if (schoolOrganizationId && scope !== 'office') {
      sql += ` AND COALESCE(
        s.school_organization_id,
        CASE WHEN il.scope_type IN ('school','program') THEN il.organization_id ELSE NULL END
      ) = ?`;
      params.push(schoolOrganizationId);
    }
    const [rows] = await pool.execute(sql, params);
    return Number(rows?.[0]?.cnt || 0);
  } catch (e) {
    if (isMissingSchemaError(e)) return 0;
    throw e;
  }
}

async function loadUnfinishedRows(agencyId, { scope, schoolOrganizationId }) {
  const params = [agencyId, agencyId];
  let sql = `
    SELECT
      s.id,
      s.status,
      s.created_at,
      s.co_guardian_invite_id,
      chart.id AS linked_client_id,
      s.intake_data,
      (NULLIF(s.session_token,'') IS NOT NULL) AS has_session,
      s.draft_expires_at,
      s.reminder_consent_status,
      s.reminder_consent_at,
      s.reminder_first_name,
      s.signer_name,
      s.signer_email,
      s.reminder_24h_sent_at,
      s.reminder_72h_sent_at,
      s.reminder_7d_sent_at,
      s.school_organization_id,
      s.reminder_opt_out_at,
      ${INTAKE_PAYLOAD_ENCRYPTED_COLUMNS_SQL},
      il.scope_type,
      il.form_type,
      il.is_active AS link_active,
      il.language_code,
      il.intake_steps,
      il.title AS link_title,
      il.inherits_office_master,
      il.inherits_school_master,
      il.is_school_master,
      school.name AS school_name,
      (
        SELECT e.status FROM unfinished_form_reminder_events e
        WHERE e.intake_submission_id = s.id AND e.reminder_slot = '24h'
        ORDER BY e.sent_at DESC, e.id DESC LIMIT 1
      ) AS reminder1_event_status,
      (
        SELECT e.status FROM unfinished_form_reminder_events e
        WHERE e.intake_submission_id = s.id AND e.reminder_slot = '72h'
        ORDER BY e.sent_at DESC, e.id DESC LIMIT 1
      ) AS reminder2_event_status,
      (
        SELECT e.status FROM unfinished_form_reminder_events e
        WHERE e.intake_submission_id = s.id AND e.reminder_slot = '7d'
        ORDER BY e.sent_at DESC, e.id DESC LIMIT 1
      ) AS reminder3_event_status
    FROM intake_submissions s
    INNER JOIN intake_links il ON il.id = s.intake_link_id
    LEFT JOIN clients chart ON chart.id=s.client_id AND chart.agency_id=?
    LEFT JOIN agencies school ON school.id = COALESCE(
      s.school_organization_id,
      CASE WHEN il.scope_type IN ('school','program') THEN il.organization_id ELSE NULL END
    )
    WHERE ${unfinishedWhereSql(scope)}
  `;

  if (schoolOrganizationId && scope !== 'office') {
    sql += ` AND COALESCE(
      s.school_organization_id,
      CASE WHEN il.scope_type IN ('school','program') THEN il.organization_id ELSE NULL END
    ) = ?`;
    params.push(schoolOrganizationId);
  }

  sql += ` ORDER BY s.created_at DESC, s.id DESC LIMIT 2000`;

  try {
    const [rows] = await pool.execute(sql, params);
    const ids = (rows || []).map(r => Number(r.id));
    const [notifications] = ids.length ? await pool.execute(`
      SELECT id, delivery_status, sent_at, generated_at AS created_at, template_type,
        JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.intakeSubmissionId')) AS submission_id
      FROM user_communications WHERE agency_id=?
        AND template_type LIKE 'enrollment_unfinished_reminder%'
        AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.intakeSubmissionId')) IN (${ids.map(() => '?').join(',')})
      ORDER BY id ASC`, [agencyId, ...ids.map(String)]) : [[]];
    const [activity, masters] = ids.length ? await Promise.all([
      pool.execute(`SELECT created_at, metadata FROM user_activity_log WHERE agency_id=?
        AND action_type='school_enrollment_follow_up'
        AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.submissionId')) IN (${ids.map(() => '?').join(',')})
        ORDER BY id ASC`, [agencyId, ...ids.map(String)]).then(([values]) => values),
      pool.execute('SELECT language_code,intake_steps FROM agency_school_intake_masters WHERE agency_id=?', [agencyId])
        .then(([values]) => values).catch(error => { if (isMissingSchemaError(error)) return []; throw error; })
    ]) : [[], []];
    const followUp = new Map();
    for (const event of activity) {
      const meta = typeof event.metadata === 'string' ? JSON.parse(event.metadata) : event.metadata;
      if (meta?.submissionId) followUp.set(Number(meta.submissionId), { reason: meta.reason, recordedAt: isoOrNull(event.created_at) });
    }
    const notificationsById = new Map();
    for (const notification of notifications) {
      const id = Number(notification.submission_id);
      if (!notificationsById.has(id)) notificationsById.set(id, []);
      notificationsById.get(id).push(notification);
    }
    const byLanguage = new Map(masters.map(master => [master.language_code, stepsArray(master.intake_steps)]));
    return decryptIntakeSubmissionRows(rows || []).map(row => {
      const data = row.intake_data || {};
      const locale = data.formLocale || data.progressSnapshot?.embeddedSmartSchoolRoi?.locale || row.language_code || 'en';
      const masterSteps = row.scope_type === 'school' ? byLanguage.get(String(locale).slice(0, 2)) || [] : [];
      return { ...row, progressSteps: [...masterSteps, ...stepsArray(row.intake_steps)],
        notifications: notificationsById.get(Number(row.id)) || [], staffFollowUp: followUp.get(Number(row.id)) || null };
    });
  } catch (e) {
    if (isMissingSchemaError(e)) {
      throw new Error('Unfinished enrollment reporting is unavailable: required database fields are missing.', { cause: e });
    }
    throw e;
  }
}

/**
 * @param {number} agencyId
 * @param {{ scope?: string, schoolOrganizationId?: number|null }} [opts]
 */
export async function getUnfinishedDigitalFormsSnapshot(agencyId, opts = {}) {
  const id = safeInt(agencyId);
  if (!id) {
    return {
      agencyId: null,
      scope: 'all',
      refreshedAt: new Date().toISOString(),
      totals: {
        unfinished: 0,
        inReminderSequence: 0,
        completedLast30Days: 0,
        deletedExpiredLast30Days: 0
      },
      schools: [],
      rows: []
    };
  }

  const scope = normalizeReportScope(opts.scope);
  const schoolOrganizationId = safeInt(opts.schoolOrganizationId);

  const [rawRows, schools, deletedExpiredLast30Days, completedLast30Days] = await Promise.all([
    loadUnfinishedRows(id, { scope, schoolOrganizationId }),
    listAffiliatedSchools(id, { orgType: 'school' }).catch(() => []),
    countDeletedLast30Days(id, { scope, schoolOrganizationId }),
    countCompletedLast30Days(id, { scope, schoolOrganizationId })
  ]);

  const rows = (rawRows || [])
    .filter((r) => isEnrollmentPacketFormType(r.form_type))
    .map(mapUnfinishedRow)
    // Defense in depth: never leak tokens
    .map((row) => {
      const { session_token, deletion_token_hash, ...safe } = row;
      void session_token;
      void deletion_token_hash;
      return safe;
    });

  const inReminderSequence = rows.filter((r) => {
    const consent = String(r.reminderConsentStatus || '').toLowerCase();
    return consent === 'agreed' && ['in_reminder_sequence','reminder_1_sent','reminder_2_sent'].includes(r.currentStage);
  }).length;

  return {
    agencyId: id,
    scope,
    schoolOrganizationId: schoolOrganizationId || null,
    refreshedAt: new Date().toISOString(),
    totals: {
      unfinished: rows.length,
      needsAttention: rows.filter(r => ['ended_without_submission','access_expired','reminders_stopped','resume_unavailable','missing_email'].includes(r.currentStage)).length,
      inReminderSequence,
      completedLast30Days,
      deletedExpiredLast30Days: deletedExpiredLast30Days
    },
    schools: (schools || []).map((s) => ({
      id: safeInt(s.id),
      name: s.name || null
    })).filter((s) => s.id),
    rows
  };
}

export default {
  getUnfinishedDigitalFormsSnapshot,
  resolveCurrentStage,
  resolveRowScope,
  normalizeReportScope,
  mapUnfinishedRow,
  isEnrollmentPacketFormType
};
