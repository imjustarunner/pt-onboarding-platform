import {loadCurrentClinicalDiagnoses} from '../services/currentClinicalDiagnoses.service.js';
import { resolveClientRecordAccess } from '../services/clientRecordAccess.service.js';
import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import ClinicalEligibilityService from '../services/clinicalEligibility.service.js';
import { evaluateClientDiagnosisPolicy, loadClientDiagnosesWithReviews, listClientDiagnosisAlerts, saveDiagnosisReview, readSupervisorDiagnosisPermission, canManageSupervisorDiagnosisPermission, saveSupervisorDiagnosisPermission } from '../services/clinicalDiagnosisPolicy.service.js';
const id=value=>Number.isSafeInteger(Number(value)) && Number(value)>0 ? Number(value):null;
async function scope(req) {
  const agencyId=id(req.body?.agencyId || req.query.agencyId),clientId=id(req.body?.clientId || req.query.clientId || req.params.clientId);
  if(!agencyId)throw Object.assign(new Error('agencyId is required.'),{status:400});
  await ClinicalEligibilityService.ensureAgencyAccess({requireClinicalService:true,reqUser:req.user,agencyId});
  if(clientId){const [[client]]=await pool.execute('SELECT id FROM clients WHERE id=? AND agency_id=? LIMIT 1',[clientId,agencyId]);if(!client){const [[assignment]]=await pool.execute('SELECT client_id FROM client_agency_assignments WHERE client_id=? AND agency_id=? AND is_active=1 LIMIT 1',[clientId,agencyId]);if(!assignment)throw Object.assign(new Error('Client not found in this agency.'),{status:404});}}
  if(clientId){const access=await resolveClientRecordAccess({userId:req.user.id,role:req.user.role,clientId});if(!access.ok)throw Object.assign(new Error('Client record access is required.'),{status:403});}
  return {agencyId,clientId,actorUserId:req.user.id};
}
export async function getDiagnosisReview(req,res,next) {
  try {const context=await scope(req);if(!context.clientId)throw Object.assign(new Error('clientId is required.'),{status:400});
    const current=await loadCurrentClinicalDiagnoses(context);
    const diagnoses=await loadClientDiagnosesWithReviews(context,clinicalPool,{current}),alerts=await listClientDiagnosisAlerts({...context,diagnoses});
    const [documents]=await pool.execute('SELECT id,original_name,mime_type,uploaded_at FROM client_phi_documents WHERE agency_id=? AND client_id=? AND COALESCE(document_type,\'\') <> \'private_client_medical_history\' ORDER BY id DESC LIMIT 100',[context.agencyId,context.clientId]);
    const [history] = await clinicalPool.execute(`SELECT id,icd10_code,description,justification,documentation_date
      FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=0 AND clinical_note_id IS NULL AND clinical_session_id IS NULL
      ORDER BY COALESCE(documentation_date,DATE(created_at)) DESC,id DESC LIMIT 100`, [context.agencyId,context.clientId]);
    res.set('Cache-Control','no-store').json({diagnoses,alerts,documents,history,diagnosisSource:current.source,diagnosisImportWarnings:current.excluded});
  } catch(error){next(error);}
}
export async function postDiagnosisReview(req,res,next) {
  try {const context=await scope(req),diagnosisId=id(req.params.diagnosisId);if(!context.clientId||!diagnosisId)throw Object.assign(new Error('Client and diagnosis are required.'),{status:400});
    const db = await clinicalPool.getConnection();
    let review;
    try {
      await db.beginTransaction();
      await db.execute('SELECT id FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND id=? FOR UPDATE',[context.agencyId,context.clientId,diagnosisId]);
      review = await saveDiagnosisReview({...context,diagnosisId,input:req.body},db);
      await db.commit();
    } catch (error) { await db.rollback(); throw error; }
    finally { db.release(); }
    res.status(201).json({review,alerts:await listClientDiagnosisAlerts(context)});
  }catch(error){next(error);}
}
export async function checkNoteDiagnoses(req,res,next) {
  try {
    const context=await scope(req);
    const date=req.body.dateOfService;
    const validDate=typeof date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date+'T12:00:00Z')) && new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date;
    if(!context.clientId || !/^[A-Z0-9]{5}$/.test(req.body.serviceCode || '') || !validDate || !Array.isArray(req.body.diagnoses) || req.body.diagnoses.length>100) {
      throw Object.assign(new Error('Client, service, date of service and a diagnosis list are required.'),{status:400});
    }
    const result=await evaluateClientDiagnosisPolicy({...context,providerUserId:req.user.id,serviceCode:req.body.serviceCode,dateOfService:req.body.dateOfService,diagnoses:req.body.diagnoses,progressSignature:true});
    res.set('Cache-Control','no-store').json(result);
  } catch(error) { next(error); }
}
export async function getSupervisorDiagnosisPolicy(req,res,next) {
  try {const context=await scope(req),providerUserId=id(req.params.providerUserId);if(!providerUserId)throw Object.assign(new Error('Provider is required.'),{status:400});const canManage=await canManageSupervisorDiagnosisPermission({...context,providerUserId});const history=canManage?await readSupervisorDiagnosisPermission({...context,providerUserId}):[];res.json({canManage,history,current:history.find(entry=>Number(entry.supervisor_user_id)===Number(req.user.id)) || null});}catch(error){next(error);}
}
export async function putSupervisorDiagnosisPolicy(req,res,next) {
  try {const context=await scope(req),providerUserId=id(req.params.providerUserId);if(!providerUserId)throw Object.assign(new Error('Provider is required.'),{status:400});res.json(await saveSupervisorDiagnosisPermission({...context,providerUserId,input:req.body}));}catch(error){next(error);}
}
