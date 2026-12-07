import { maybeDecryptNotePayload, maybeEncryptNotePayload } from './clinicalNoteCrypto.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { upsertClinicalDiagnosis } from './clinicalDiagnosisAttach.service.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';

export async function readClientClinicalContext({agencyId,clientId}, db=clinicalPool) {
  const [[context]] = await db.execute('SELECT * FROM clinical_client_context WHERE agency_id=? AND client_id=?', [agencyId,clientId]);
  const [diagnoses] = await db.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id DESC', [agencyId,clientId]);
  const medications = context?.medications_json ? JSON.parse(maybeDecryptNotePayload(context.medications_json)) : null;
  return { revision:context?.revision || 0, presentingProblem:context?.presenting_problem ?? null, diagnoses, medications, diagnosesExplicitlySet: Number(context?.diagnoses_explicitly_set) === 1, diagnosesRecordedAt:context?.diagnoses_recorded_at || null };
}

export async function publishPresentingProblem({agencyId,clientId,presentingProblem,actorUserId}, db=clinicalPool) {
  if (typeof presentingProblem !== 'string') return;
  await db.execute(`INSERT INTO clinical_client_context (agency_id,client_id,presenting_problem,updated_by_user_id)
    VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE presenting_problem=VALUES(presenting_problem),
    updated_by_user_id=VALUES(updated_by_user_id),revision=revision+1`, [agencyId,clientId,presentingProblem.trim().slice(0,16000),actorUserId]);
}

export async function saveClientClinicalContext({agencyId,clientId,actorUserId,input}, database=clinicalPool) {
  const hasProblem = Object.hasOwn(input, 'presentingProblem');
  const hasDiagnoses = Object.hasOwn(input, 'diagnoses');
  const hasMedications = Object.hasOwn(input, 'medications');
  if (!Number.isInteger(input.revision) || input.revision < 0 || !(hasProblem || hasDiagnoses || hasMedications)
    || (hasProblem && (typeof input.presentingProblem !== 'string' || input.presentingProblem.length > 16000))
    || (hasDiagnoses && (!Array.isArray(input.diagnoses) || input.diagnoses.length > 20))) {
    throw Object.assign(new Error('Check the edited chart fields and try again.'), { status: 400 });
  }
  const diagnoses = hasDiagnoses ? normalizeTreatmentPlanDiagnoses(input.diagnoses) : null;
  if (diagnoses && (diagnoses.length !== input.diagnoses.length || diagnoses.some(row => !row.justification))) {
    throw Object.assign(new Error('Each diagnosis needs its code and clinical justification.'), { status: 400 });
  }
  const medications = hasMedications ? normalizeChartMedications(input.medications) : null;
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    await db.execute(`INSERT IGNORE INTO clinical_client_context (agency_id,client_id,presenting_problem,revision,updated_by_user_id) VALUES (?,?,NULL,0,?)`, [agencyId,clientId,actorUserId]);
    const [[current]] = await db.execute('SELECT revision FROM clinical_client_context WHERE agency_id=? AND client_id=? FOR UPDATE',[agencyId,clientId]);
    if (current.revision !== input.revision) throw Object.assign(new Error('The clinical context changed. Reload it before saving your edits.'),{status:409});
    if (diagnoses) {
      await publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses},db);
      await db.execute('UPDATE clinical_client_context SET diagnoses_explicitly_set=1,diagnoses_recorded_at=NOW(6) WHERE agency_id=? AND client_id=?', [agencyId, clientId]);
    }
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

export async function publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses},db) {
    await db.execute(`INSERT INTO clinical_client_context(agency_id,client_id,diagnoses_explicitly_set,diagnoses_recorded_at,updated_by_user_id) VALUES(?,?,1,NOW(6),?) ON DUPLICATE KEY UPDATE diagnoses_explicitly_set=1,diagnoses_recorded_at=NOW(6),updated_by_user_id=VALUES(updated_by_user_id)`,[agencyId,clientId,actorUserId]);
    await preserveChangedDiagnosisHistory({ agencyId, clientId, diagnoses }, db);
    const ids = [];
    for (const diagnosis of diagnoses) ids.push(await upsertClinicalDiagnosis({agencyId,clientId,createdByUserId:actorUserId,
      ...diagnosis,setPrimary:diagnosis.isPrimary,forceOverwrite:true}, {transaction:db,documentationDate:new Date().toISOString().slice(0,10)}));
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
