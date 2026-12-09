import { saveDiagnosisReview } from './clinicalDiagnosisPolicy.service.js';
import { appendDiagnosisSet, diagnosisSetHistory, diagnosisFingerprint } from './clinicalDiagnosisSets.service.js';
import { maybeDecryptNotePayload, maybeEncryptNotePayload } from './clinicalNoteCrypto.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { upsertClinicalDiagnosis } from './clinicalDiagnosisAttach.service.js';
import { isAdministrativeDiagnosis } from '../../../frontend/src/utils/diagnosisContent.js';
import { isBillableDiagnosisCode } from './clinicalDiagnosisCatalog.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';

export async function readClientClinicalContext({agencyId,clientId}, db=clinicalPool) {
  const [[context]] = await db.execute('SELECT * FROM clinical_client_context WHERE agency_id=? AND client_id=?', [agencyId,clientId]);
  const [diagnoses] = await db.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id DESC', [agencyId,clientId]);
  const medications = context?.medications_json ? JSON.parse(maybeDecryptNotePayload(context.medications_json)) : null;
  return { revision:context?.revision || 0, presentingProblem:context?.presenting_problem ?? null, diagnoses, medications, diagnosesExplicitlySet: Number(context?.diagnoses_explicitly_set) === 1, diagnosesRecordedAt:context?.diagnoses_recorded_at || null, diagnosesSelectedAt:context?.diagnoses_selected_at || null };
}

export async function publishPresentingProblem({agencyId,clientId,presentingProblem,actorUserId}, db=clinicalPool) {
  if (typeof presentingProblem !== 'string') return;
  await db.execute(`INSERT INTO clinical_client_context (agency_id,client_id,presenting_problem,updated_by_user_id)
    VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE presenting_problem=VALUES(presenting_problem),
    updated_by_user_id=VALUES(updated_by_user_id),revision=revision+1`, [agencyId,clientId,presentingProblem.trim().slice(0,16000),actorUserId]);
}

export async function saveClientClinicalContext({agencyId,clientId,actorUserId,input}, database=clinicalPool) {
  const selection = Object.hasOwn(input, 'diagnosisSetKey');
  if (selection && (typeof input.diagnosisSetKey !== 'string' || input.diagnosisSetKey.length > 128 || Object.hasOwn(input,'diagnoses'))) throw Object.assign(new Error('Choose one recorded diagnosis set.'), {status:400});
  const hasProblem = Object.hasOwn(input, 'presentingProblem');
  const hasDiagnoses = Object.hasOwn(input, 'diagnoses');
  const hasMedications = Object.hasOwn(input, 'medications');
  if (!Number.isInteger(input.revision) || input.revision < 0 || !(selection || hasProblem || hasDiagnoses || hasMedications)
    || (hasProblem && (typeof input.presentingProblem !== 'string' || input.presentingProblem.length > 16000))
    || (hasDiagnoses && (!Array.isArray(input.diagnoses) || input.diagnoses.length > 20))) {
    throw Object.assign(new Error('Check the edited chart fields and try again.'), { status: 400 });
  }
  let diagnoses = hasDiagnoses ? normalizeTreatmentPlanDiagnoses(input.diagnoses) : null;
  if (diagnoses && (diagnoses.length !== input.diagnoses.length || diagnoses.some(row => !row.justification))) {
    throw Object.assign(new Error('Each diagnosis needs its code and clinical justification.'), { status: 400 });
  }
  if (diagnoses) validateClinicalCodes(diagnoses);
  const medications = hasMedications ? normalizeChartMedications(input.medications) : null;
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    await db.execute(`INSERT IGNORE INTO clinical_client_context (agency_id,client_id,presenting_problem,revision,updated_by_user_id) VALUES (?,?,NULL,0,?)`, [agencyId,clientId,actorUserId]);
    const [[current]] = await db.execute('SELECT revision FROM clinical_client_context WHERE agency_id=? AND client_id=? FOR UPDATE',[agencyId,clientId]);
    if (current.revision !== input.revision) throw Object.assign(new Error('The clinical context changed. Reload it before saving your edits.'),{status:409});
    if (selection) {
      const history = await diagnosisSetHistory({agencyId,clientId}, db);
      const chosen = history.find(set => set.key === input.diagnosisSetKey);
      if (!chosen) throw Object.assign(new Error('That source changed or is unavailable. Reload the chart.'), {status:409});
      if (!chosen.selectable) throw Object.assign(new Error('Review the codes and enter a justification for each diagnosis in the chart editor.'), {status:422});
      diagnoses = chosen.diagnoses;
    }
    let baseline;
    if (hasDiagnoses && input.baseFingerprint) {
      baseline = await reviewedBaseline({agencyId,clientId},input.baseFingerprint,db);
    }
    if (diagnoses) await publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses,sourceRef:selection ? input.diagnosisSetKey : null,removalReasons:input.removalReasons,baseline},db);
    if (medications) {
      await db.execute('UPDATE clinical_client_context SET medications_json=? WHERE agency_id=? AND client_id=?',
        [maybeEncryptNotePayload(JSON.stringify(medications)), agencyId, clientId]);
    }
    if (hasProblem) await publishPresentingProblem({agencyId,clientId,presentingProblem:input.presentingProblem,actorUserId},db);
    else await touchClinicalContext({agencyId,clientId,actorUserId},db);
    const result = await readClientClinicalContext({agencyId,clientId},db);
    await db.commit();
    return result;
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}

export function normalizeChartMedications(value) {
  if (!value || !Array.isArray(value.items) || value.items.length > 50 || value.items.some(row => !String(row?.name || '').trim())) {
    throw Object.assign(new Error('Enter a name for each medication and keep the list to 50 entries.'), { status: 400 });
  }
  const fields = ['name', 'dose', 'frequency', 'route', 'prescriber'];
  return {
    items: value.items.map(row => Object.fromEntries(fields.map(field => [field, String(row[field] || '').trim().slice(0, 300)]))),
    commentsHtml: String(value.commentsHtml || '').trim().slice(0, 4000)
  };
}

async function preserveChangedDiagnosisHistory({ agencyId, clientId, diagnoses }, db) {
  const [current] = await db.execute(`SELECT id,icd10_code,description,justification,is_primary,clinical_note_id,clinical_session_id
    FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 FOR UPDATE`, [agencyId, clientId]);
  const nextByCode = new Map(diagnoses.map(diagnosis => [diagnosis.icd10Code, diagnosis]));
  const changed = current.filter(row => {
    const next = nextByCode.get(row.icd10_code);
    return next ? (row.justification || '') !== next.justification
      || (row.description || '') !== next.description || Boolean(row.is_primary) !== Boolean(next.isPrimary)
      : Boolean(row.clinical_note_id || row.clinical_session_id);
  });
  if (!changed.length) return;
  // Keep the active row and its evidence reviews intact. A chart history copy
  // has no note or session link and cannot change the original signed record.
  await db.execute(`INSERT INTO clinical_diagnoses
    (agency_id,client_id,icd10_code,description,concern_kind,justification,onset_date,
     is_primary,is_active,created_by_user_id,created_at,documentation_date)
    SELECT agency_id,client_id,icd10_code,description,concern_kind,justification,onset_date,
     is_primary,0,created_by_user_id,created_at,documentation_date
    FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND id IN (${changed.map(() => '?').join(',')})`,
  [agencyId, clientId, ...changed.map(row => row.id)]);
}

// Resolve document attribution on the server while the chart edit lock is held.
async function reviewedBaseline(scope, expected, db) {
  const {loadCurrentClinicalDiagnoses} = await import('./currentClinicalDiagnoses.service.js');
  const current = await loadCurrentClinicalDiagnoses(scope,{clinical:db});
  if (diagnosisFingerprint(current.diagnoses) !== expected) throw Object.assign(new Error('Diagnoses on file changed. Review the newer set before updating the chart.'),{status:409});
  const history = await diagnosisSetHistory(scope,db);
  const kind = {treatment_plan:'plan',intake:current.source?.reference?.split(':')[0],chart:'chart'}[current.source?.kind];
  const existing = history.find(set => diagnosisFingerprint(set.diagnoses) === expected && (
    current.source?.setId ? set.source==='chart' && set.id===current.source.setId :
    kind === 'chart' ? ['chart','reviewed_chart'].includes(set.source) :
    (set.source === kind && Number(set.id) === Number(current.source?.id)) || set.changes?.event?.source === kind+':'+current.source?.id
  ));
  if (existing?.changes) return existing;
  const diagnoses = normalizeTreatmentPlanDiagnoses(current.diagnoses);
  const reference = existing && !['chart','reviewed_chart'].includes(existing.source) ? {source:existing.source+':'+existing.id,at:existing.recordedAt} : null;
  // A legacy document establishes the last observable source, not the date of first addition.
  return {diagnoses,changes:{lineage:Object.fromEntries(diagnoses.map(row=>[row.icd10Code,{added:null,changed:reference}]))}};
}

export async function publishProgressDiagnosisChange({note, chart, actorUserId, confirmed}, db) {
  const change=chart?.diagnosisChange;
  if (!change?.publish) return;
  if (confirmed !== true || Number(change.clientId) !== Number(note.client_id) || !Number.isInteger(change.revision)) {
    throw Object.assign(new Error('Review and confirm the diagnosis update before signing.'),{status:422});
  }
  const scope={agencyId:note.agency_id,clientId:note.client_id,actorUserId};
  await db.execute('INSERT IGNORE INTO clinical_client_context (agency_id,client_id,revision,updated_by_user_id) VALUES (?,?,0,?)',[scope.agencyId,scope.clientId,actorUserId]);
  const [[context]]=await db.execute('SELECT revision FROM clinical_client_context WHERE agency_id=? AND client_id=? FOR UPDATE',[scope.agencyId,scope.clientId]);
  if (context.revision !== change.revision) throw Object.assign(new Error('The chart changed since this note was drafted. Review the current set before signing.'),{status:409});
  const baseline=await reviewedBaseline(scope,change.baseFingerprint,db);
  const diagnoses=normalizeTreatmentPlanDiagnoses(chart.diagnoses);
  if (!Array.isArray(chart.diagnoses) || diagnoses.length!==chart.diagnoses.length || diagnoses.length>20 || diagnoses.some(row=>!row.justification)) throw Object.assign(new Error('Review every diagnosis and justification before signing.'),{status:422});
  validateClinicalCodes(diagnoses);
  if (diagnosisFingerprint(diagnoses)===diagnosisFingerprint(baseline.diagnoses)) return;
  await publishReviewedDiagnoses({...scope,diagnoses,sourceRef:'progress_note:'+note.id,removalReasons:change.removalReasons,baseline},db);
  await touchClinicalContext(scope,db);
}

function validateClinicalCodes(diagnoses) {
    if (diagnoses.some(row=>!isBillableDiagnosisCode(row.icd10Code) || isAdministrativeDiagnosis(row))) {
      throw Object.assign(new Error('Select a clinical diagnosis from the ICD-10-CM catalog for each entry.'),{status:422});
    }
}

export async function publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses,sourceRef=null,removalReasons,baseline},db) {
    const [[prior]] = await db.execute('SELECT diagnoses_recorded_at FROM clinical_client_context WHERE agency_id=? AND client_id=? FOR UPDATE',[agencyId,clientId]);
    if (prior?.diagnoses_recorded_at) {
      const [[existing]] = await db.execute('SELECT id FROM clinical_diagnosis_sets WHERE agency_id=? AND client_id=? LIMIT 1',[agencyId,clientId]);
      if (!existing) {
        const [rows] = await db.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id DESC',[agencyId,clientId]);
        await appendDiagnosisSet({agencyId,clientId,actorUserId:null},rows,db,{sourceRef:'legacy_chart',recordedAt:prior.diagnoses_recorded_at});
      }
    }
    await db.execute(`INSERT INTO clinical_client_context(agency_id,client_id,diagnoses_explicitly_set,diagnoses_recorded_at,updated_by_user_id) VALUES(?,?,1,NOW(6),?) ON DUPLICATE KEY UPDATE diagnoses_explicitly_set=1,diagnoses_recorded_at=NOW(6),updated_by_user_id=VALUES(updated_by_user_id)`,[agencyId,clientId,actorUserId]);
    await appendDiagnosisSet({agencyId,clientId,actorUserId},diagnoses,db,{sourceRef,removalReasons,baseline});
    await db.execute('UPDATE clinical_client_context SET diagnoses_selected_at=diagnoses_recorded_at WHERE agency_id=? AND client_id=?',[agencyId,clientId]);
    await preserveChangedDiagnosisHistory({ agencyId, clientId, diagnoses }, db);
    const ids = [];
    for (const diagnosis of diagnoses) {
      const id = await upsertClinicalDiagnosis({agencyId,clientId,createdByUserId:actorUserId,
        ...diagnosis,setPrimary:diagnosis.isPrimary,forceOverwrite:true}, {transaction:db,documentationDate:new Date().toISOString().slice(0,10)});
      ids.push(id);
      if (diagnosis.stressorEventMonth) await saveDiagnosisReview({agencyId,clientId,diagnosisId:id,actorUserId,
        input:{stressorEventMonth:diagnosis.stressorEventMonth,reason:'Precipitating month recorded with the reviewed chart diagnosis set.'}},db);
    }
    await db.execute(`UPDATE clinical_diagnoses SET is_active=0,is_primary=0 WHERE agency_id=? AND client_id=? AND is_active=1
      ${ids.length ? `AND id NOT IN (${ids.map(()=>'?').join(',')})` : ''}`, [agencyId,clientId,...ids]);
}

/** Publish only clinical context sections that actually changed in an approved version. */
export async function publishAmendedClinicalSections({agencyId,clientId,actorUserId,before={},after={},diagnoses},db) {
  const entries=Object.entries(after);
  const problem=entries.find(([key,value])=>/^presenting[ _](?:problem|concerns?)$/i.test(key) && value!==before[key]);
  if(problem)await publishPresentingProblem({agencyId,clientId,actorUserId,presentingProblem:problem[1]},db);
  const rationale=entries.find(([key,value])=>/^diagnostic[ _](?:justification|rationale)$/i.test(key) && value!==before[key]);
  if(rationale && Array.isArray(diagnoses) && diagnoses.length===1){
    const code=diagnoses[0].icd10_code || diagnoses[0].icd10Code || diagnoses[0].code;
    const [current]=await db.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id',[agencyId,clientId]);
    if(current.some(row=>Number(row.is_primary)===1 && row.icd10_code===code)) {
      const revised=current.map(row=>({icd10Code:row.icd10_code,description:row.description,justification:row.icd10_code===code?rationale[1]:row.justification,isPrimary:Number(row.is_primary)===1}));
      await publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses:revised},db);
      await touchClinicalContext({agencyId,clientId,actorUserId},db);
    }
  }
}

export async function touchClinicalContext({agencyId,clientId,actorUserId},db=clinicalPool) {
 await db.execute(`INSERT INTO clinical_client_context (agency_id,client_id,presenting_problem,updated_by_user_id)
  VALUES (?,?,NULL,?) ON DUPLICATE KEY UPDATE revision=revision+1,updated_by_user_id=VALUES(updated_by_user_id)`,[agencyId,clientId,actorUserId]);
}
