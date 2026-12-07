import { isAdministrativeDiagnosis } from '../../../frontend/src/utils/diagnosisContent.js';
import { createHash } from 'node:crypto';
import clinicalPool from '../config/clinicalDatabase.js';
import { maybeDecryptNotePayload, maybeEncryptNotePayload } from './clinicalNoteCrypto.service.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';
import { isBillableDiagnosisCode } from './clinicalDiagnosisCatalog.js';

const stamp = value => value instanceof Date ? value.toISOString() : String(value || '');
const scopeArgs = ({ agencyId, clientId }) => [agencyId, clientId];
const chartHistorySql = `SELECT id,recorded_at,source_ref,diagnoses_enc FROM clinical_diagnosis_sets
  WHERE agency_id=? AND client_id=? ORDER BY recorded_at DESC,id DESC LIMIT 10`;

function entry(source, id, recordedAt, diagnoses, selectedFrom = null) {
  const rows = normalizeTreatmentPlanDiagnoses(diagnoses);
  const date = stamp(recordedAt);
  const digest = createHash('sha256').update(JSON.stringify([source, id, date, rows])).digest('hex').slice(0, 32);
  return { key: source + ':' + id + ':' + digest, id, source, recordedAt: date, diagnoses: rows, selectedFrom,
    selectable: rows.length <= 20 && rows.every(row => isBillableDiagnosisCode(row.icd10Code) && row.justification && !isAdministrativeDiagnosis(row)) };
}

export async function appendDiagnosisSet(scope, diagnoses, db, { sourceRef = null, recordedAt = null } = {}) {
  await db.execute(`INSERT INTO clinical_diagnosis_sets
    (agency_id,client_id,recorded_by_user_id,diagnoses_enc,source_ref,recorded_at)
    VALUES (?,?,?,?,?,COALESCE(?,CURRENT_TIMESTAMP(6)))`,
    [...scopeArgs(scope), scope.actorUserId, maybeEncryptNotePayload(JSON.stringify(normalizeTreatmentPlanDiagnoses(diagnoses))), sourceRef, recordedAt]);
}

export async function chartDiagnosisSets(scope, db = clinicalPool) {
  const [sets] = await db.execute(chartHistorySql, scopeArgs(scope));
  return sets.map(set => entry('chart', set.id, set.recorded_at, JSON.parse(maybeDecryptNotePayload(set.diagnoses_enc)), set.source_ref));
}

// Each source supplies its own membership. Equal dates alone never establish a clinical update.
export async function diagnosisSetHistory(scope, db = clinicalPool) {
  const chart = await chartDiagnosisSets(scope, db);
  if (!chart.length) {
    const [[context]] = await db.execute('SELECT diagnoses_recorded_at FROM clinical_client_context WHERE agency_id=? AND client_id=?', scopeArgs(scope));
    if (context?.diagnoses_recorded_at) {
      const [active] = await db.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id DESC', scopeArgs(scope));
      chart.push(entry('reviewed_chart', 0, context.diagnoses_recorded_at, active));
    }
  }
  // Published plan-to-diagnosis links retain each version's own rationale.
  const [plans] = await db.execute(`SELECT p.id,COALESCE(p.effective_date,DATE(p.created_at)) AS dated,
    pd.is_primary,pd.stressor_event_month,d.icd10_code,d.description,pd.justification FROM (
      SELECT p.id,p.effective_date,p.created_at FROM clinical_treatment_plans p WHERE p.agency_id=? AND p.client_id=?
      AND (p.status IN ('active','final','finalized') OR (p.status='superseded' AND p.was_active=1))
      AND EXISTS(SELECT 1 FROM clinical_treatment_plan_diagnoses m WHERE m.treatment_plan_id=p.id)
      ORDER BY COALESCE(p.effective_date,DATE(p.created_at)) DESC,p.id DESC LIMIT 10
    ) p JOIN clinical_treatment_plan_diagnoses pd ON pd.treatment_plan_id=p.id
    JOIN clinical_diagnoses d ON d.id=pd.diagnosis_id AND d.agency_id=? AND d.client_id=?
    ORDER BY p.id,pd.sort_order,pd.id`, [...scopeArgs(scope), ...scopeArgs(scope)]);
  const grouped = new Map();
  for (const row of plans) {
    if (!grouped.has(row.id)) grouped.set(row.id, []);
    grouped.get(row.id).push(row);
  }
  const { loadTreatmentPlanIntakeContext } = await import('./treatmentPlanIntakeContext.service.js');
  const intakes = await loadTreatmentPlanIntakeContext(scope, { clinical: db, history: true });
  const sets = [...chart, ...Array.from(grouped, ([id, rows]) => entry('plan', id, rows[0].dated, rows))];
  for (const intake of intakes) {
    if (!intake.diagnoses.length && !intake.diagnosesExplicitlyCleared) continue;
    sets.push(entry(intake.sourceIntakeNoteId ? 'signed_intake' : 'approved_import',
      intake.sourceIntakeNoteId || intake.sourceImportedIntakeId, intake.diagnosisDocumentedAt || intake.diagnosisApprovedAt, intake.diagnoses));
  }
  return sets.sort((a,b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt)
    || (a.source===b.source ? Number(b.id)-Number(a.id) : a.source.localeCompare(b.source))).slice(0,10);
}
