import { latestChartDiagnosisSet, documentedDiagnosisSet, diagnosisFingerprint } from './clinicalDiagnosisSets.service.js';
import clinicalPool from '../config/clinicalDatabase.js';
import {isBillableDiagnosisCode} from './clinicalDiagnosisCatalog.js';
import {reviewedDiagnosisRows} from '../../../frontend/src/utils/diagnosisContent.js';

const stamp=value=>value instanceof Date?value.toISOString():String(value || '');
const time=value=>Date.parse(stamp(value)) || 0;
const day=value=>stamp(value).slice(0,10);
const latest=values=>values.filter(Boolean).sort((a,b)=>time(b)-time(a))[0] || null;
/** The latest approved clinical source wins; imports, payer fields and drafts never acquire authority by display order. */
export function resolveCurrentClinicalDiagnoses({chartDiagnoses=[],chartContext={},plans=[],intake=null}={}) {
  const candidates=[];
  const active=chartDiagnoses.filter(row=>row.is_active==null || Number(row.is_active)===1);
  if(active.length || chartContext.diagnosesExplicitlySet) {
    const recordedAt=latest([chartContext.diagnosesRecordedAt,...active.map(row=>row.updated_at || row.created_at)]);
    candidates.push({kind:'chart',id:null,documentedAt:latest([chartContext.diagnosesRecordedAt,...active.map(row=>row.documentation_date)]) || recordedAt,recordedAt,rows:active,priority:3});
  }
  for(const plan of plans) {
    if(!['active','final','finalized'].includes(String(plan.status).toLowerCase()) || plan.approval && !plan.approval.ready && !plan.approval.legacyRecordOnFile) continue;
    const rows=(plan.planDiagnoses || plan.diagnoses || []).map(row=>({...row,id:Object.hasOwn(row,'diagnosis_id') ? row.diagnosis_id : row.id || null,created_by_user_id:row.created_by_user_id || plan.created_by_user_id}));
    if(!rows.length) continue;
    const recordedAt=plan.approval?.supervisorApprovedAt || plan.approval?.providerSignedAt || plan.providerSignedAt || plan.updated_at || plan.created_at;
    candidates.push({kind:'treatment_plan',id:plan.id,documentedAt:plan.effective_date || plan.effectiveDate || recordedAt,recordedAt,rows,priority:2});
  }
  if(intake && (intake.diagnoses?.length || intake.diagnosesExplicitlyCleared)) candidates.push({kind:'intake',id:intake.sourceIntakeNoteId || intake.sourceImportedIntakeId,documentedAt:intake.diagnosisDocumentedAt || intake.diagnosisApprovedAt,recordedAt:intake.diagnosisApprovedAt,rows:intake.diagnoses || [],priority:1});
  candidates.sort((a,b)=>day(b.documentedAt).localeCompare(day(a.documentedAt)) || time(b.recordedAt)-time(a.recordedAt) || b.priority-a.priority || Number(b.id || 0)-Number(a.id || 0));
  const chartSelection = time(chartContext.diagnosesSelectedAt);
  const candidate = candidates.find(source => (source.kind === 'chart' || !chartSelection || time(source.recordedAt) > chartSelection)
    && (!source.rows.length || reviewedDiagnosisRows(source.rows,code=>isBillableDiagnosisCode(code)).diagnoses.length));
  const cleaned=reviewedDiagnosisRows(candidate?.rows || [],code=>isBillableDiagnosisCode(code));
  const excluded=candidates.flatMap(source=>reviewedDiagnosisRows(source.rows,code=>isBillableDiagnosisCode(code)).excluded.map(row=>({...row,source:source.kind,sourceId:source.id})));
  return {diagnoses:cleaned.diagnoses.map(row=>({...row,is_active:1})),source:candidate?{kind:candidate.kind,id:candidate.id,documentedAt:day(candidate.documentedAt),approvedAt:stamp(candidate.recordedAt)}:null,excluded};
}

/** Call after exact-client chart authorization. This is a read; signed originals and chart history are never rewritten. */
export async function loadCurrentClinicalDiagnoses(scope,options={}) {
  const clinical=options.clinical || clinicalPool;
  let chartDiagnoses=options.chartDiagnoses,chartContext=options.chartContext;
  if(!chartDiagnoses) [chartDiagnoses]=await clinical.execute('SELECT * FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 ORDER BY is_primary DESC,id DESC',[scope.agencyId,scope.clientId]);
  if(!chartContext) {
    const [[context]]=await clinical.execute('SELECT * FROM clinical_client_context WHERE agency_id=? AND client_id=?',[scope.agencyId,scope.clientId]);
    chartContext={diagnosesExplicitlySet:Number(context?.diagnoses_explicitly_set)===1,diagnosesRecordedAt:context?.diagnoses_recorded_at || null,diagnosesSelectedAt:context?.diagnoses_selected_at || null};
  }
  const model=options.planModel || (await import('../models/clinical/ClinicalTreatmentPlan.model.js')).default;
  const summaries=options.plans || await model.listByClient(scope);
  const getApproval=options.getApproval || (await import('./treatmentPlanApproval.service.js')).getTreatmentPlanApproval;
  const plans=await Promise.all(summaries.filter(plan=>['active','final','finalized'].includes(String(plan.status).toLowerCase())).map(async row=>{
    const full=row.planDiagnoses ? row : await model.findById(row.id);
    return full?{...full,approval:row.approval || await getApproval(full)}:null;
  }));
  const intake=Object.hasOwn(options,'intake') ? options.intake : await (await import('./treatmentPlanIntakeContext.service.js')).loadTreatmentPlanIntakeContext(scope,{clinical});
  const result=resolveCurrentClinicalDiagnoses({chartDiagnoses,chartContext,plans:plans.filter(Boolean),intake});
  if (!result.source) return result;
  const source=result.source;
  if (source.kind==='intake') source.reference=(intake.sourceIntakeNoteId?'signed_intake:':'approved_import:')+source.id;
  if (source.kind==='treatment_plan') source.reference='plan:'+source.id;
  if (source.kind === 'intake') {
    source.serviceDate = intake.serviceDate || null;
    source.actorUserId = intake.intakeSignerId || null;
  }
  if (source.kind === 'treatment_plan') {
    const plan = plans.find(row => row && Number(row.id) === Number(source.id));
    source.effectiveDate = day(plan?.effective_date || plan?.effectiveDate) || null;
    source.signedAt = plan?.approval?.providerSignedAt || plan?.providerSignedAt || null;
  }
  const saved=source.reference
    ? await documentedDiagnosisSet(scope,source.reference,clinical)
    : await latestChartDiagnosisSet(scope,clinical);
  if (!saved) return result;
  const index=new Map(saved.diagnoses.map((row,i)=>[row.icd10Code,i]));
  const ordered=[...result.diagnoses].sort((a,b)=>b.is_primary-a.is_primary || (index.get(a.icd10_code) ?? Infinity)-(index.get(b.icd10_code) ?? Infinity));
  // The chart projection stores months separately. Only restore them from a
  // matching set, and never assign a version to divergent clinical content.
  const projected=ordered.map(row=>{
    const month=saved.diagnoses[index.get(row.icd10_code)]?.stressorEventMonth;
    return source.kind==='chart' && month && !row.stressor_event_month && !row.stressorEventMonth
      ? {...row,stressorEventMonth:month} : row;
  });
  if (diagnosisFingerprint(projected)===diagnosisFingerprint(saved.diagnoses)) {
    result.diagnoses=projected;
    source.setId=saved.id;
    source.effectiveDate = saved.effectiveDate || source.effectiveDate || null;
    if (source.kind==='chart') {
      source.reference=saved.changes?.event?.source || saved.selectedFrom;
      source.recordedAt=saved.recordedAt;
      source.actorUserId=saved.actorUserId;
      const intakeRef=intake && (intake.sourceIntakeNoteId?'signed_intake:'+intake.sourceIntakeNoteId:'approved_import:'+intake.sourceImportedIntakeId);
      if (intakeRef && source.reference===intakeRef) {
        source.serviceDate=intake.serviceDate || null;
        source.intakeApprovedAt=intake.diagnosisApprovedAt || null;
      }
    }
  }
  return result;
}
