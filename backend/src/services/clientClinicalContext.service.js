import clinicalPool from '../config/clinicalDatabase.js';
import { upsertClinicalDiagnosis } from './clinicalDiagnosisAttach.service.js';
import { normalizeTreatmentPlanDiagnoses } from './treatmentPlanPrecedence.service.js';

export async function readClientClinicalContext({agencyId,clientId}, db=clinicalPool) {
  const [[context]] = await db.execute('SELECT * FROM clinical_client_context WHERE agency_id=? AND client_id=?', [agencyId,clientId]);
  const [diagnoses] = await db.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id DESC', [agencyId,clientId]);
  return { revision:context?.revision || 0, presentingProblem:context?.presenting_problem ?? null, diagnoses };
}

export async function publishPresentingProblem({agencyId,clientId,presentingProblem,actorUserId}, db=clinicalPool) {
  if (typeof presentingProblem !== 'string') return;
  await db.execute(`INSERT INTO clinical_client_context (agency_id,client_id,presenting_problem,updated_by_user_id)
    VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE presenting_problem=VALUES(presenting_problem),
    updated_by_user_id=VALUES(updated_by_user_id),revision=revision+1`, [agencyId,clientId,presentingProblem.trim().slice(0,16000),actorUserId]);
}

export async function saveClientClinicalContext({agencyId,clientId,actorUserId,input}, database=clinicalPool) {
  if (!Number.isInteger(input.revision) || typeof input.presentingProblem !== 'string' || input.presentingProblem.length > 16000
    || !Array.isArray(input.diagnoses) || input.diagnoses.length > 20) throw Object.assign(new Error('Review the presenting problem and up to 20 diagnoses.'),{status:400});
  const diagnoses = normalizeTreatmentPlanDiagnoses(input.diagnoses);
  if (diagnoses.length !== input.diagnoses.length || diagnoses.some(row => !row.justification)) throw Object.assign(new Error('Each diagnosis needs its code and clinical justification.'),{status:400});
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    await db.execute(`INSERT IGNORE INTO clinical_client_context (agency_id,client_id,presenting_problem,revision,updated_by_user_id) VALUES (?,?,NULL,0,?)`, [agencyId,clientId,actorUserId]);
    const [[current]] = await db.execute('SELECT revision FROM clinical_client_context WHERE agency_id=? AND client_id=? FOR UPDATE',[agencyId,clientId]);
    if (current.revision !== input.revision) throw Object.assign(new Error('The clinical context changed. Reload it before saving your edits.'),{status:409});
    await publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses},db);
    await publishPresentingProblem({agencyId,clientId,presentingProblem:input.presentingProblem,actorUserId},db);
    const result = await readClientClinicalContext({agencyId,clientId},db);
    await db.commit();
    return result;
  } catch (error) { await db.rollback(); throw error; }
  finally { db.release(); }
}

export async function publishReviewedDiagnoses({agencyId,clientId,actorUserId,diagnoses},db) {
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
    await db.execute('UPDATE clinical_diagnoses SET justification=? WHERE agency_id=? AND client_id=? AND is_active=1 AND is_primary=1 AND icd10_code=?',
      [rationale[1],agencyId,clientId,code]);
    await touchClinicalContext({agencyId,clientId,actorUserId},db);
  }
}

export async function touchClinicalContext({agencyId,clientId,actorUserId},db=clinicalPool) {
 await db.execute(`INSERT INTO clinical_client_context (agency_id,client_id,presenting_problem,updated_by_user_id)
  VALUES (?,?,NULL,?) ON DUPLICATE KEY UPDATE revision=revision+1,updated_by_user_id=VALUES(updated_by_user_id)`,[agencyId,clientId,actorUserId]);
}
