import { isAdministrativeDiagnosis } from '../../../frontend/src/utils/diagnosisContent.js';
import { createHash, randomUUID } from 'node:crypto';
import clinicalPool from '../config/clinicalDatabase.js';
import { maybeDecryptNotePayload, maybeEncryptNotePayload } from './clinicalNoteCrypto.service.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';
import { isBillableDiagnosisCode } from './clinicalDiagnosisCatalog.js';

const stamp = value => value instanceof Date ? value.toISOString() : String(value || '');
const scopeArgs = ({ agencyId, clientId }) => [agencyId, clientId];
const chartHistorySql = `SELECT id,recorded_at,recorded_by_user_id,source_ref,effective_date,diagnoses_enc,change_details_enc FROM clinical_diagnosis_sets
  WHERE agency_id=? AND client_id=? ORDER BY recorded_at DESC,id DESC LIMIT 10`;

function entry(source, id, recordedAt, diagnoses, selectedFrom = null) {
  const normalized = normalizeTreatmentPlanDiagnoses(diagnoses);
  const duplicate = normalized.length < diagnoses.length;
  // Preserve every source occurrence for review. Reusing an ambiguous set requires an explicit correction.
  const rows = duplicate ? diagnoses.flatMap((row,index)=>normalizeTreatmentPlanDiagnoses([row]).map(item=>({...item,isPrimary:Number(row.isPrimary ?? row.is_primary ?? (index===0))===1}))) : normalized;
  const date = stamp(recordedAt);
  const digest = createHash('sha256').update(JSON.stringify([source, id, date, rows])).digest('hex').slice(0, 32);
  return { key: source + ':' + id + ':' + digest, id, source, recordedAt: date, diagnoses: rows, selectedFrom,
    selectable: !duplicate && rows.length <= 20 && rows.every(row => isBillableDiagnosisCode(row.icd10Code) && row.justification && !isAdministrativeDiagnosis(row)) };
}

// The fingerprint compares reviewed clinical content, independently of chart row IDs.
export function diagnosisFingerprint(rows) {
  return createHash('sha256').update(JSON.stringify(normalizeTreatmentPlanDiagnoses(rows))).digest('hex');
}

const unpack = value => value ? JSON.parse(maybeDecryptNotePayload(value)) : null;
const pack = value => maybeEncryptNotePayload(JSON.stringify(value));

export function diagnosisSetChanges(rows, previous, event, removalReasons = {}) {
  const priorRows = new Map((previous?.diagnoses || []).map(row => [row.icd10Code, row]));
  const lineage = {};
  for (const row of rows) {
    const code = row.icd10Code;
    const before = priorRows.get(code);
    const known = previous?.changes?.lineage?.[code];
    const same = before && diagnosisFingerprint([before]) === diagnosisFingerprint([row]) && before.isPrimary === row.isPrimary;
    lineage[code] = {
      entryId: known?.entryId || randomUUID(),
      added: before ? known?.added || null : event,
      changed: same ? known?.changed || null : event
    };
    priorRows.delete(code);
  }
  const removed = [...priorRows.values()].map(row => ({
    ...row, entryId: previous?.changes?.lineage?.[row.icd10Code]?.entryId || null,
    reason: ['Resolved','Entered in error'].includes(removalReasons?.[row.icd10Code]) ? removalReasons[row.icd10Code] : null
  }));
  return {lineage, removed, event};
}

function savedEntry(set) {
  return {...entry('chart', set.id, set.recorded_at, unpack(set.diagnoses_enc), set.source_ref),
    effectiveDate:stamp(set.effective_date).slice(0,10) || null, actorUserId:set.recorded_by_user_id, changes:unpack(set.change_details_enc)};
}
export async function appendDiagnosisSet(scope, diagnoses, db, { sourceRef = null, recordedAt = null, effectiveDate = null, removalReasons, baseline } = {}) {
  const rows = normalizeTreatmentPlanDiagnoses(diagnoses);
  const [[last]] = await db.execute(chartHistorySql.replace('LIMIT 10','LIMIT 1'), scopeArgs(scope));
  const previous = baseline || (last?.diagnoses_enc ? savedEntry(last) : null);
  const [insert] = await db.execute(`INSERT INTO clinical_diagnosis_sets
    (agency_id,client_id,recorded_by_user_id,diagnoses_enc,source_ref,recorded_at,effective_date)
    VALUES (?,?,?,?,?,COALESCE(?,CURRENT_TIMESTAMP(6)),COALESCE(?,DATE(?),CURRENT_DATE()))`,
    [...scopeArgs(scope), scope.actorUserId, pack(rows), sourceRef, recordedAt,effectiveDate,recordedAt]);
  if (sourceRef === 'legacy_chart') return insert.insertId;
  const [[saved]] = await db.execute('SELECT recorded_at FROM clinical_diagnosis_sets WHERE id=?',[insert.insertId]);
  const event = {source:sourceRef || 'chart',setId:insert.insertId,at:stamp(saved?.recorded_at),actorUserId:scope.actorUserId};
  const changes = diagnosisSetChanges(rows,previous,event,removalReasons);
  await db.execute('UPDATE clinical_diagnosis_sets SET change_details_enc=? WHERE id=?',[pack(changes),insert.insertId]);
  return insert.insertId;
}

export async function latestChartDiagnosisSet(scope,db=clinicalPool) {
  const [[last]]=await db.execute(chartHistorySql.replace('LIMIT 10','LIMIT 1'),scopeArgs(scope));
  return last?.diagnoses_enc ? savedEntry(last) : null;
}

export async function documentedDiagnosisSet(scope,reference,db) {
  const [[row]]=await db.execute(`SELECT s.* FROM clinical_diagnosis_set_uses u
    JOIN clinical_diagnosis_sets s ON s.id=u.diagnosis_set_id AND s.agency_id=u.agency_id AND s.client_id=u.client_id
    WHERE u.agency_id=? AND u.client_id=? AND u.source_ref=?`,[...scopeArgs(scope),reference]);
  return row ? savedEntry(row) : null;
}

// An approved intake or plan can establish chart diagnoses without the chart editor.
// Capture the actual clinical delta and retain entries first documented elsewhere.
export async function recordDocumentDiagnoses(scope, before, after, sourceRef, db) {
  const diagnoses = normalizeTreatmentPlanDiagnoses(after);
  const last = await latestChartDiagnosisSet(scope,db);
  const previous = normalizeTreatmentPlanDiagnoses(before);
  let setId = last?.id || null;
  if (diagnosisFingerprint(last?.diagnoses || previous) !== diagnosisFingerprint(diagnoses)) {
    const baseline = last || {diagnoses:previous};
    setId = await appendDiagnosisSet(scope,diagnoses,db,{sourceRef,baseline,effectiveDate:scope.documentationDate});
  }
  await db.execute(`INSERT INTO clinical_diagnosis_set_uses (agency_id,client_id,source_ref,diagnosis_set_id)
    VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE diagnosis_set_id=VALUES(diagnosis_set_id)`, [...scopeArgs(scope),sourceRef,setId]);
}
export async function encounterDiagnosisSet(scope,day,db=clinicalPool) {
  const [[set]]=await db.execute(chartHistorySql.replace('ORDER BY recorded_at DESC,id DESC LIMIT 10',
    'AND COALESCE(effective_date,DATE(recorded_at))<=? ORDER BY COALESCE(effective_date,DATE(recorded_at)) DESC,recorded_at DESC,id DESC LIMIT 1'),[...scopeArgs(scope),day]);
  return set ? savedEntry(set) : null;
}
export async function chartDiagnosisSets(scope, db = clinicalPool) {
  const [sets] = await db.execute(chartHistorySql, scopeArgs(scope));
  return sets.map(savedEntry);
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
  const [plans] = await db.execute(`SELECT p.id,CAST(p.effective_date AS CHAR) AS effective_date,COALESCE(p.effective_date,DATE(p.created_at)) AS dated,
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
  const sets = [...chart, ...Array.from(grouped, ([id, rows]) => ({...entry('plan', id, rows[0].dated, rows), effectiveDate: rows[0].effective_date || null}))];
  for (const intake of intakes) {
    if (!intake.diagnoses.length && !intake.diagnosesExplicitlyCleared) continue;
    const source = intake.sourceIntakeNoteId ? 'signed_intake' : 'approved_import';
    const id = intake.sourceIntakeNoteId || intake.sourceImportedIntakeId;
    const details = {serviceDate:intake.serviceDate, approvedAt:stamp(intake.diagnosisApprovedAt)};
    sets.push({...entry(source, id, intake.diagnosisDocumentedAt || intake.diagnosisApprovedAt, intake.diagnoses),
      ...details, actorUserId:intake.intakeSignerId});
    for (const saved of chart) {
      if (saved.changes?.event?.source === source + ':' + id) Object.assign(saved, {serviceDate:details.serviceDate, intakeApprovedAt:details.approvedAt});
    }
  }
  const documentKeys=sets.filter(set=>set.source!=='chart').map(set=>set.source+':'+set.id);
  const [uses]=documentKeys.length ? await db.execute(`SELECT source_ref FROM clinical_diagnosis_set_uses WHERE agency_id=? AND client_id=? AND source_ref IN (${documentKeys.map(()=>'?').join(',')}) AND diagnosis_set_id IS NOT NULL`,[...scopeArgs(scope),...documentKeys]) : [[]];
  const represented=new Set([...uses.map(row=>row.source_ref),...chart.map(set=>set.changes?.event?.source)]);
  return sets.filter(set=>!represented.has(set.source+':'+set.id)).sort((a,b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt)
    || (a.source===b.source ? Number(b.id)-Number(a.id) : a.source.localeCompare(b.source))).slice(0,10);
}
