/**
 * Documentation Hub imports use source_tool_id = note_aid_plan_import.
 */

export const NOTE_AID_PLAN_IMPORT_TOOL = 'note_aid_plan_import';
export const INTAKE_PACKET_BOOTSTRAP_TOOL = 'intake_packet_bootstrap';

export function isNoteAidPlanImport(plan) {
  return String(plan?.source_tool_id || plan?.sourceToolId || '').trim() === NOTE_AID_PLAN_IMPORT_TOOL;
}

export function isIntakeAutoTreatmentPlan(plan) {
  const title = String(plan?.title || '');
  return /^Intake Treatment Plan/i.test(title);
}

export function isPacketBootstrapDraftPlan(plan) {
  const tool = String(plan?.source_tool_id || plan?.sourceToolId || '').trim();
  const status = String(plan?.status || '').toLowerCase();
  return tool === INTAKE_PACKET_BOOTSTRAP_TOOL && status === 'draft';
}

/**
 * Prefer Documentation Hub imported plans, then any non-intake / non-bootstrap draft, else null.
 * @param {Array<object>} plans
 * @returns {object|null}
 */
export function pickAuthoritativeTreatmentPlan(plans = []) {
  const list = (Array.isArray(plans) ? plans : [])
    .filter(Boolean)
    .filter((p) => {
      const status = String(p?.status || '').toLowerCase();
      return status !== 'superseded' && status !== 'inactive' && status !== 'discarded';
    });
  if (!list.length) return null;
  const active = list.filter(p => ['active','final','finalized'].includes(String(p.status || '').toLowerCase()))
    .sort((a,b) => String(b.created_at instanceof Date ? b.created_at.toISOString() : b.created_at || '').localeCompare(String(a.created_at instanceof Date ? a.created_at.toISOString() : a.created_at || '')) || Number(b.id || 0) - Number(a.id || 0));
  if (active.length) return active[0];
  const draft = list.find((p) => String(p.status || '').toLowerCase() === 'draft' && !isPacketBootstrapDraftPlan(p));
  if (draft) return draft;
  const nonIntake = list.find(
    (p) => !isIntakeAutoTreatmentPlan(p) && !isPacketBootstrapDraftPlan(p)
  );
  return nonIntake || null;
}

/** Extract Presenting Problem block from plan.discharge_plan text. */
export function presentingProblemFromPlan(plan) {
  if (plan?.presenting_problem || plan?.presentingProblem) return String(plan.presenting_problem || plan.presentingProblem).trim();
  const raw = String(plan?.discharge_plan || plan?.dischargePlan || '').trim();
  if (!raw) {
    return String(plan?.presenting_problem || plan?.presentingProblem || '').trim() || null;
  }
  const m = raw.match(/Presenting Problem\n([\s\S]*?)(?=\n\n(?:Prescribed Frequency|Discharge Criteria)|$)/i);
  if (m) return String(m[1] || '').trim() || null;
  return null;
}

/**
 * Resolve which diagnosis row should display as primary given an authoritative plan.
 * Prefer the current documented primary and preserve matching legacy plan rationale.
 */
export function resolvePrimaryDiagnosisForChart({ diagnoses = [], plan = null } = {}) {
  const list = (Array.isArray(diagnoses) ? diagnoses : []).filter(
    (d) => d && (d.is_active == null || Number(d.is_active) === 1)
  );
  const flagged = list.find((d) => Number(d.is_primary) === 1);
  if (flagged?.documentation_date) return flagged;
  const planId = Number(plan?.primary_diagnosis_id || plan?.primaryDiagnosisId || 0);
  const planJust = String(plan?.diagnostic_justification || plan?.diagnosticJustification || '').trim();
  if (planId) {
    const hit = list.find((d) => Number(d.id) === planId);
    if (hit) {
      return {
        ...hit,
        is_primary: 1,
        justification: planJust || hit.justification || null
      };
    }
  }
  return flagged || list[0] || null;
}


export function normalizeTreatmentPlanDiagnoses(rows) {
  const diagnoses = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const icd10Code = String(row?.icd10Code || row?.icd10_code || row?.code || '').trim().toUpperCase();
    if (!icd10Code || diagnoses.has(icd10Code)) continue;
    const month = row.stressorEventMonth || row.stressor_event_month || row.review?.stressor_event_month;
    diagnoses.set(icd10Code, {
      ...(/^F43\.2/.test(icd10Code) && month ? {stressorEventMonth:String(month)} : {}),
      icd10Code,
      description: String(row.description || '').trim().slice(0, 500),
      justification: String(row.justification || '').trim().slice(0, 16000),
      isPrimary: Number(row.isPrimary ?? row.is_primary) === 1
    });
  }
  const ordered = [...diagnoses.values()];
  const primary = ordered.findIndex(row => row.isPrimary);
  if (primary > 0) ordered.unshift(...ordered.splice(primary, 1));
  return ordered.map((row, index) => ({ ...row, isPrimary: index === 0 }));
}
