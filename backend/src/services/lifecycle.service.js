import { latestEmploymentAgreementDate, probationEndDate } from './employmentAgreementPolicy.service.js';
/**
 * lifecycle.service.js
 *
 * Aggregates all data for the Lifecycle tab:
 *   - Employee summary bar
 *   - Employment milestone dates (from user_info_values EAV)
 *   - Key dates timeline
 *   - Onboarding checklist groups + progress
 *   - Offboarding checklist + separation info
 *
 * Reads existing app data (status, supervisor_assignments, tasks, user_info_values)
 * and the new lifecycle_checklist_definitions / user_lifecycle_checklist_items tables.
 */
import pool from '../config/database.js';
import LifecycleChecklistDefinition from '../models/LifecycleChecklistDefinition.model.js';
import UserLifecycleChecklistItem from '../models/UserLifecycleChecklistItem.model.js';
import UserSeparationInfo from '../models/UserSeparationInfo.model.js';
import UserLifecycleScopedItem from '../models/UserLifecycleScopedItem.model.js';
import { getLeaveInfoForUserIds } from './leaveOfAbsence.service.js';
import { backfillScopeFromExistingAssignments } from './lifecycleScope.service.js';
import {
  FEDERAL_BG_ITEM_KEY,
  expirationStatus,
  getExpirationYearsForUser,
  syncFederalBackgroundExpiration,
} from './federalBackgroundCheck.service.js';
import { ensureD11ComplianceForProvider } from './d11Compliance.service.js';
import { listProviderDistrictFlags } from '../utils/districtCompliance.js';

// Share the editable fields with the endpoint so new dates cannot be dropped on save.
export const EDITABLE_MILESTONE_FIELD_KEYS = Object.freeze([
  'start_date',
  'first_client_date',
  'employment_agreement_date',
]);
const MILESTONE_FIELD_KEYS = [
  ...EDITABLE_MILESTONE_FIELD_KEYS,
  'probation_end_date',
  'orientation_date',
];

/**
 * Normalize MySQL DATE/DATETIME (Date object or string) to YYYY-MM-DD.
 * NEVER use String(date).slice(0, 10) — that yields "Tue Jun 09", which breaks
 * <input type="date"> bindings and makes termination dates look unsaved.
 */
function toYmd(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return toYmd(parsed);
}

// ─────────────────────────────────────────────────────────────────────────────
// Internal helpers
// ─────────────────────────────────────────────────────────────────────────────

async function fetchUser(userId) {
  const [rows] = await pool.execute(
    `SELECT id, first_name, last_name, status, role, has_provider_access,
            provider_start_date, hired_at, completed_at, termination_date,
            terminated_at, status_expires_at, is_active
     FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function fetchDateOfBirth(userId) {
  // Checks both canonical and legacy field keys; birthday automation uses the same EAV
  const [rows] = await pool.execute(
    `SELECT uiv.value
     FROM user_info_values uiv
     JOIN user_info_field_definitions uifd ON uifd.id = uiv.field_definition_id
     WHERE uiv.user_id = ? AND uifd.field_key IN ('date_of_birth', 'provider_birthdate', 'birthdate')
       AND NULLIF(TRIM(uiv.value), '') IS NOT NULL
     ORDER BY (uifd.field_key = 'date_of_birth') DESC, (uifd.field_key = 'provider_birthdate') DESC, uiv.updated_at DESC
     LIMIT 1`,
    [userId]
  );
  return rows[0]?.value || null;
}

async function fetchFirstSupervisionDate(userId) {
  try {
    const [rows] = await pool.execute(
      `SELECT session_finalized_at
       FROM supervision_sessions
       WHERE supervisee_id = ? AND session_finalized_at IS NOT NULL
       ORDER BY session_finalized_at ASC
       LIMIT 1`,
      [userId]
    );
    const raw = rows[0]?.session_finalized_at;
    return toYmd(raw);
  } catch {
    // Table may not exist in all environments
    return null;
  }
}

async function fetchPrimarySupervisor(userId) {
  const [rows] = await pool.execute(
    `SELECT u.first_name, u.last_name, u.email, sa.is_primary
     FROM supervisor_assignments sa
     JOIN users u ON u.id = sa.supervisor_id
     WHERE sa.supervisee_id = ?
     ORDER BY sa.is_primary DESC, sa.created_at ASC
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function fetchMilestoneDates(userId) {
  if (!MILESTONE_FIELD_KEYS.length) return {};

  const placeholders = MILESTONE_FIELD_KEYS.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT uifd.field_key, uiv.value
     FROM user_info_values uiv
     JOIN user_info_field_definitions uifd ON uifd.id = uiv.field_definition_id
     WHERE uiv.user_id = ? AND uifd.field_key IN (${placeholders})`,
    [userId, ...MILESTONE_FIELD_KEYS]
  );

  const map = {};
  for (const r of rows) {
    map[r.field_key] = r.value || null;
  }
  const agreementDate = await latestEmploymentAgreementDate(userId);
  if (agreementDate && (!map.employment_agreement_date || agreementDate > map.employment_agreement_date)) map.employment_agreement_date = agreementDate;
  return map;
}

function buildTimeline(user, dates, firstSupervisionDate) {
  const events = [];
  const add = (label, value) => {
    const ymd = toYmd(value);
    if (ymd) events.push({ label, date: ymd });
  };

  // hired_at is the hiring pipeline timestamp — label it "Hired / Pre-Hire Started"
  if (user.hired_at) {
    add('Hired / Pre-Hire Started', user.hired_at);
  }
  add('Start Date', dates.start_date || user.provider_start_date || dates.first_client_date);
  add('New hire orientation', dates.orientation_date);
  add('First Supervision', firstSupervisionDate);
  add('First Client Seen', dates.first_client_date);
  add('Employment Agreement', dates.employment_agreement_date);
  add('Probation End', probationEndDate(dates.start_date || user.provider_start_date || dates.first_client_date));
  add('Became Active Employee', user.completed_at);

  // Sort chronologically
  events.sort((a, b) => (a.date > b.date ? 1 : -1));

  const today = new Date().toISOString().slice(0, 10);
  for (const ev of events) {
    ev.status = ev.date <= today ? 'past' : 'upcoming';
  }
  return events;
}

function isProviderLike(user) {
  return (
    ['provider', 'provider_plus'].includes(String(user.role || '')) ||
    user.has_provider_access === 1 ||
    user.has_provider_access === true ||
    user.has_provider_access === '1'
  );
}

function definitionApplies(definition, isProvider) {
  const at = definition.applies_to;
  if (at === 'all') return true;
  if (at === 'provider') return isProvider;
  if (at === 'staff') return !isProvider;
  return true;
}

function definitionIsVisible(definition, scopedKeys, state) {
  // Auto-integrated items (document tasks, training, user_info fields, etc.) always
  // appear on the checklist. Scoping only gates purely manual HR steps — and for now
  // those are also set to scope_mode='always' until package-level scoping is re-enabled.
  const integrationType = String(definition.integration_type || 'manual').trim();
  if (integrationType !== 'manual') return true;

  if (definition.scope_mode === 'always') return true;
  if (scopedKeys.has(definition.item_key)) return true;
  if (state?.is_completed) return true;
  if (state?.manually_overridden) return true;
  if (state?.is_not_applicable) return true;
  if (state?.notes) return true;
  return false;
}

function computeOffboardingStatus(terminationDate, offboardItems) {
  if (!terminationDate) return 'N/A';
  const required = offboardItems.filter((i) => i.isRequired && !i.isNotApplicable);
  if (!required.length) return 'Not Started';
  const done = required.filter((i) => i.isCompleted).length;
  if (done === 0) return 'Not Started';
  if (done >= required.length) return 'Complete';
  return 'In Progress';
}

function resolveLabelTemplate(definition, supervisor) {
  if (!definition.label_template) return definition.item_label;
  const supName = supervisor
    ? `${supervisor.first_name} ${supervisor.last_name}`.trim()
    : 'Supervisor';
  return definition.label_template.replace('{{supervisor_name}}', supName);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Main aggregator. Ensures checklist rows exist, returns full lifecycle payload.
 */
export async function getLifecycleData(userId) {
  const user = await fetchUser(userId);
  if (!user) throw Object.assign(new Error('User not found'), { status: 404 });

  const isProvider = isProviderLike(user);
  const [supervisor, milestones, separation, allDefinitions, dateOfBirth, leaveMap, firstSupervisionDate] = await Promise.all([
    fetchPrimarySupervisor(userId),
    fetchMilestoneDates(userId),
    UserSeparationInfo.findByUser(userId),
    LifecycleChecklistDefinition.findAll(),
    fetchDateOfBirth(userId),
    getLeaveInfoForUserIds([userId]),
    fetchFirstSupervisionDate(userId),
  ]);

  const leaveInfo = leaveMap.get(userId) || null;

  try {
    await backfillScopeFromExistingAssignments(userId);
  } catch {
    // non-fatal
  }
  try {
    await ensureD11ComplianceForProvider(userId);
  } catch {
    // non-fatal
  }
  const districtFlags = await listProviderDistrictFlags(userId).catch(() => ({
    hasD11: false,
    hasD12: false,
    hasDps: false,
    schoolDistricts: [],
  }));
  const d11Applicable = !!districtFlags.hasD11;

  const scopedKeys = await UserLifecycleScopedItem.findKeysByUser(userId);
  const scopedItems = await UserLifecycleScopedItem.findDetailsByUser(userId);

  // Filter definitions applicable to this user's role
  const applicable = allDefinitions.filter((d) => definitionApplies(d, isProvider));

  const userItems = await UserLifecycleChecklistItem.findByUser(userId);
  const stateByDefId = new Map(userItems.map((i) => [i.definition_id, i]));

  const visibleApplicable = applicable.filter((d) => {
    if (d.phase === 'offboarding') return !!user.termination_date;
    return definitionIsVisible(d, scopedKeys, stateByDefId.get(d.id));
  });
  if (visibleApplicable.length) {
    await UserLifecycleChecklistItem.ensureRows(userId, visibleApplicable.map((d) => d.id));
  }

  // Build enriched items grouped by phase → category
  const onboardingGroups = {};
  const offboardingGroups = {};
  let onboardTotal = 0;
  let onboardDone = 0;
  const missingItems = [];

  const federalBgYears = d11Applicable ? 3 : await getExpirationYearsForUser(userId);
  try {
    await syncFederalBackgroundExpiration(userId);
  } catch {
    // non-fatal
  }
  // Re-read state after expiration sync so expires_at is current
  const userItemsFresh = await UserLifecycleChecklistItem.findByUser(userId);
  for (const row of userItemsFresh) {
    stateByDefId.set(row.definition_id, row);
  }

  // Pre-fetch completed document tasks for this user (used to attach download links below)
  let completedDocTasksByRef = new Map();
  try {
    const [docTaskRows] = await pool.execute(
      `SELECT t.id AS taskId, t.title, t.reference_id, t.completed_at,
              dt.title AS templateTitle, dt.document_type, dt.name AS templateName,
              dt.lifecycle_item_key,
              sd.id AS signedDocId
       FROM tasks t
       LEFT JOIN document_templates dt ON dt.id = t.reference_id
       LEFT JOIN signed_documents sd ON sd.task_id = t.id
       WHERE t.assigned_to_user_id = ?
         AND t.task_type = 'document'
         AND t.status = 'completed'`,
      [userId]
    );
    for (const row of docTaskRows) {
      const keys = [
        String(row.lifecycle_item_key || '').toLowerCase(),
        String(row.templateTitle || '').toLowerCase(),
        String(row.templateName || '').toLowerCase(),
        String(row.document_type || '').toLowerCase(),
        String(row.title || '').toLowerCase()
      ].filter(Boolean);
      for (const k of keys) {
        if (!completedDocTasksByRef.has(k)) {
          completedDocTasksByRef.set(k, row);
        }
      }
    }
  } catch { /* non-fatal */ }

  for (const def of applicable) {
    const state = stateByDefId.get(def.id) || { is_completed: 0, completed_at: null, completion_method: 'manual' };

    if (def.phase === 'onboarding' && !definitionIsVisible(def, scopedKeys, state)) {
      continue;
    }

    const expiresAt =
      def.item_key === FEDERAL_BG_ITEM_KEY && d11Applicable ? toYmd(state.expires_at) : null;
    const expMeta =
      def.item_key === FEDERAL_BG_ITEM_KEY && d11Applicable ? expirationStatus(expiresAt) : null;
    const scheduledAt =
      def.item_key === FEDERAL_BG_ITEM_KEY ? toYmd(state.scheduled_at) : null;

    const item = {
      id: state.id || null,
      definitionId: def.id,
      itemKey: def.item_key,
      label: resolveLabelTemplate(def, supervisor),
      isRequired: !!def.is_required,
      isCompleted: !!state.is_completed,
      isNotApplicable: !!state.is_not_applicable,
      notApplicableAt: state.not_applicable_at || null,
      completedAt: state.completed_at || null,
      previousCompletedAt: state.previous_completed_at || null,
      expiresAt: def.item_key === FEDERAL_BG_ITEM_KEY && d11Applicable ? expiresAt : null,
      scheduledAt,
      expirationStatus: expMeta?.status || null,
      expirationLabel: expMeta?.label || null,
      completionMethod: state.completion_method || 'manual',
      integrationTypeInfo: def.integration_type,
      integrationRef: def.integration_ref || null,
      documentTaskId: null,
      hasSignedDocument: false,
      supportsAttachment:
        def.category === 'compliance_documents'
        && ['document_task', 'manual'].includes(String(def.integration_type || '').toLowerCase()),
      attachment: state.attachment_storage_path
        ? {
            hasAttachment: true,
            originalName: state.attachment_original_name || null,
            uploadedAt: state.attachment_uploaded_at || null,
            isEncrypted: !!state.attachment_is_encrypted,
          }
        : { hasAttachment: false },
    };

    // For completed document_task items, attach the signed document task ID for download links
    if (def.integration_type === 'document_task' && item.isCompleted) {
      const ref = String(def.item_key || def.integration_ref || '').toLowerCase();
      if (ref) {
        for (const [key, row] of completedDocTasksByRef) {
          if (key === ref || key.includes(ref) || ref.includes(key)) {
            item.documentTaskId = row.taskId || null;
            item.hasSignedDocument = !!row.signedDocId;
            break;
          }
        }
      }
    }

    if (def.phase === 'onboarding') {
      // Not-applicable items stay visible for restore, but never count toward progress.
      if (def.is_required && !item.isNotApplicable) {
        onboardTotal++;
        if (item.isCompleted) {
          onboardDone++;
        } else {
          missingItems.push(item.label);
        }
      }
      if (!onboardingGroups[def.category]) {
        onboardingGroups[def.category] = {
          category: def.category,
          label: LifecycleChecklistDefinition.categoryLabel(def.category),
          items: [],
        };
      }
      onboardingGroups[def.category].items.push(item);

      // Synthetic expiration row under Federal Background/Fingerprint Check (D11 only)
      if (def.item_key === FEDERAL_BG_ITEM_KEY && d11Applicable) {
        onboardingGroups[def.category].items.push({
          id: null,
          definitionId: null,
          itemKey: 'federal_background_fingerprint_expiration',
          label: 'Federal Background/Fingerprint Check Expiration',
          isRequired: false,
          isCompleted: !!expiresAt,
          isNotApplicable: false,
          notApplicableAt: null,
          completedAt: expiresAt,
          expiresAt,
          scheduledAt,
          expirationStatus: expMeta?.status || null,
          expirationLabel: expMeta?.label || null,
          completionMethod: 'auto',
          integrationTypeInfo: 'computed',
          integrationRef: null,
          documentTaskId: null,
          hasSignedDocument: false,
          supportsAttachment: false,
          attachment: { hasAttachment: false },
          isExpirationRow: true,
          readOnly: true,
        });
      }
    } else if (def.phase === 'offboarding') {
      if (!offboardingGroups[def.category]) {
        offboardingGroups[def.category] = {
          category: def.category,
          label: LifecycleChecklistDefinition.categoryLabel(def.category),
          items: [],
        };
      }
      offboardingGroups[def.category].items.push(item);
    }
  }

  const onboardingCategoryOrder = LifecycleChecklistDefinition.categoryOrder('onboarding');
  const offboardingCategoryOrder = LifecycleChecklistDefinition.categoryOrder('offboarding');

  const onboardingGroupList = onboardingCategoryOrder
    .filter((c) => onboardingGroups[c])
    .map((c) => onboardingGroups[c]);
  const offboardingGroupList = offboardingCategoryOrder
    .filter((c) => offboardingGroups[c])
    .map((c) => offboardingGroups[c]);

  const onboardingProgress = onboardTotal > 0 ? Math.round((onboardDone / onboardTotal) * 100) : 0;

  const allOffboardItems = offboardingGroupList.flatMap((g) => g.items);
  const offboardingStatus = computeOffboardingStatus(user.termination_date, allOffboardItems);

  return {
    dates: {...milestones, start_date: milestones.start_date || toYmd(user.provider_start_date) || milestones.first_client_date || null, probation_end_date: probationEndDate(milestones.start_date || user.provider_start_date || milestones.first_client_date)},
    summary: {
      employeeStatus: user.status,
      isActive: user.is_active,
      startDate: milestones.start_date || toYmd(user.provider_start_date) || milestones.first_client_date || null,
      firstClientDate: milestones.first_client_date || null,
      supervisorName: supervisor ? `${supervisor.first_name} ${supervisor.last_name}`.trim() : null,
      supervisorEmail: supervisor?.email || null,
      lastDayWorked: toYmd(separation?.last_day_worked),
      terminationDate: toYmd(user.termination_date),
      offboardingStatus,
      // Birthday — read-only mirror; source of truth is Provider Info EAV.
      // Anniversary announcements continue to use the original first_client_date.
      dateOfBirth: dateOfBirth || null,
      // Leave of absence — read-only mirror; edit via header "Record leave" button.
      leave: leaveInfo
        ? {
            leaveType: leaveInfo.leaveType,
            departureDate: leaveInfo.departureDate,
            returnDate: leaveInfo.returnDate,
            isOnLeave: leaveInfo.isOnLeave,
            leaveLabel: leaveInfo.leaveLabel,
          }
        : null,
    },
    federalBackgroundCheck: {
      expirationYears: federalBgYears,
      soonDays: 90,
      applies: d11Applicable,
      expirationYearsSource: d11Applicable ? 'district_11' : 'tenant',
    },
    d11Compliance: {
      applies: d11Applicable,
      hasD11: !!districtFlags.hasD11,
      hasD12: !!districtFlags.hasD12,
      hasDps: !!districtFlags.hasDps,
      schoolDistricts: districtFlags.schoolDistricts || [],
    },
    onboarding: {
      progress: onboardingProgress,
      missingItems,
      timeline: buildTimeline(user, milestones, firstSupervisionDate),
      firstSupervisionDate,
      employmentDates: {
        startDate: milestones.start_date || toYmd(user.provider_start_date) || milestones.first_client_date || null,
        firstClientDate: milestones.first_client_date || null,
        probationEndDate: probationEndDate(milestones.start_date || user.provider_start_date || milestones.first_client_date),
        employmentAgreementDate: milestones.employment_agreement_date || null,
        // Read-only: stamped by hiring pipeline, not editable on profile
        hiredAt: toYmd(user.hired_at),
        // Read-only: set when status becomes ACTIVE_EMPLOYEE
        completedAt: toYmd(user.completed_at),
      },
      credentials: await (async () => {
        try {
          const { getLifecycleCredentials } = await import('./onboardingCredentialPacket.service.js');
          return await getLifecycleCredentials(userId);
        } catch {
          return null;
        }
      })(),
      groups: onboardingGroupList,
    },
    // Audit: why items were scoped (visibility no longer gated by this — see definitionIsVisible)
    scopedItems: scopedItems.map((r) => ({
      itemKey: r.item_key,
      source: r.source,
      sourceId: r.source_id,
      createdAt: r.created_at
    })),
    offboarding: {
      enabled: !!user.termination_date,
      terminationDate: toYmd(user.termination_date),
      // Exact timestamp when Mark Terminated was pressed (separate from the date field)
      terminatedAt: toYmd(user.terminated_at),
      // 7-day grace period expiry
      statusExpiresAt: toYmd(user.status_expires_at),
      separation: {
        lastDayWorked: toYmd(separation?.last_day_worked),
        separationType: separation?.separation_type || null,
        resignationReceivedDate: toYmd(separation?.resignation_received_date),
        rehireEligible: separation?.rehire_eligible != null ? !!separation.rehire_eligible : null,
        exitInterviewCompleted: !!separation?.exit_interview_completed,
        offboardingNotes: separation?.offboarding_notes || null,
      },
      groups: offboardingGroupList,
    },
  };
}

/**
 * Save employment milestone dates back via user_info_values EAV.
 */
export async function saveMilestoneDates(userId, dates) {
  const uid = Number(userId);
  const allowed = new Set(EDITABLE_MILESTONE_FIELD_KEYS);
  for (const [key,value] of Object.entries(dates)) {
    if (allowed.has(key) && value && (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || !Number.isFinite(Date.parse(`${value}T12:00:00Z`)) || new Date(`${value}T12:00:00Z`).toISOString().slice(0,10) !== value)) throw Object.assign(new Error('Use a valid date.'), {status:400});
  }

  for (const [key, value] of Object.entries(dates)) {
    if (!allowed.has(key)) continue;

    // Resolve definition id for this field key
    const [defRows] = await pool.execute(
      `SELECT id FROM user_info_field_definitions
       WHERE field_key = ? AND agency_id IS NULL
       LIMIT 1`,
      [key]
    );
    const defId = defRows?.[0]?.id;
    if (!defId) {
      throw Object.assign(new Error('Employment date settings are not ready. Your date was not saved; please try again after the database update.'), { status: 503 });
    }

    const v = value || null;
    if (v) {
      await pool.execute(
        `INSERT INTO user_info_values (user_id, field_definition_id, value)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE value = VALUES(value)`,
        [uid, defId, v]
      );
    } else {
      await pool.execute(
        `DELETE FROM user_info_values WHERE user_id = ? AND field_definition_id = ?`,
        [uid, defId]
      );
    }
  }

  // Also update users.provider_start_date if start_date supplied
  if (dates.start_date !== undefined) {
    await pool.execute(
      `UPDATE users SET provider_start_date = ? WHERE id = ? LIMIT 1`,
      [dates.start_date || null, uid]
    );
  }
}
