import {describe,it,expect,vi} from 'vitest';
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
import {resolveCurrentClinicalDiagnoses,loadCurrentClinicalDiagnoses} from '../currentClinicalDiagnoses.service.js';
const dx=(code,justification='Reviewed evidence',extra={})=>({icd10_code:code,justification,...extra});
const plan=(extra={})=>({id:9,status:'active',effective_date:'2026-12-05',updated_at:'2026-12-05T14:00:00Z',planDiagnoses:[dx('F91.8','Current plan rationale',{diagnosis_id:44,id:999,is_primary:1})],approval:{ready:true,providerSignedAt:'2026-12-05T14:00:00Z'},...extra});
describe('one current approved diagnostic presentation',()=>{
 it('uses the newer plan over an older intake finalized later and excludes administrative payer entries',()=>{
  const result=resolveCurrentClinicalDiagnoses({plans:[plan()],intake:{sourceImportedIntakeId:7,diagnosisDocumentedAt:'2024-06-06',diagnosisApprovedAt:'2026-12-06',diagnoses:[dx('O36','',{description:'Payer: Colorado Community Health Alliance, 9923'}),dx('F41.9','Old rationale')]}});
  expect(result.source).toMatchObject({kind:'treatment_plan',id:9});expect(result.diagnoses).toMatchObject([{id:44,icd10_code:'F91.8',justification:'Current plan rationale',is_primary:1}]);expect(result.excluded).toContainEqual(expect.objectContaining({code:'O36',source:'intake'}));
 });
 it('uses approval time to distinguish revisions on the same date and retains all per-code justifications',()=>{
  const result=resolveCurrentClinicalDiagnoses({plans:[plan(),plan({id:10,approval:{ready:true,supervisorApprovedAt:'2026-12-05T15:00:00Z'},planDiagnoses:[dx('F41.1','Anxiety evidence',{diagnosis_id:45,is_primary:1}),dx('Z63.4','Context evidence',{diagnosis_id:46})]})]});
  expect(result.source.id).toBe(10);expect(result.diagnoses.map(d=>[d.icd10_code,d.justification])).toEqual([['F41.1','Anxiety evidence'],['Z63.4','Context evidence']]);
 });
 it('does not let a medication update make older chart diagnoses newer than the plan',()=>{
  const result=resolveCurrentClinicalDiagnoses({chartDiagnoses:[dx('F41.9','Old',{created_at:'2026-11-01',documentation_date:'2026-11-01'})],chartContext:{updatedAt:'2026-12-06'},plans:[plan()]});expect(result.source.kind).toBe('treatment_plan');
 });
 it('uses a later reviewed chart correction and honors an explicit removal',()=>{
  const scope={chartContext:{diagnosesExplicitlySet:true,diagnosesRecordedAt:'2026-12-06T16:00:00Z'},plans:[plan()]};
  expect(resolveCurrentClinicalDiagnoses({...scope,chartDiagnoses:[dx('F41.1','Corrected')]}).diagnoses[0].justification).toBe('Corrected');
  expect(resolveCurrentClinicalDiagnoses(scope)).toMatchObject({diagnoses:[],source:{kind:'chart'}});
 });
 it('never uses draft or hash-invalid plan diagnoses and never treats a plan link ID as a chart diagnosis ID',()=>{
  const result=resolveCurrentClinicalDiagnoses({plans:[plan({status:'draft'}),plan({approval:{ready:false}}),plan({id:12,planDiagnoses:[dx('F91.8','Reviewed',{id:1000,diagnosis_id:null})]})]});expect(result.source.id).toBe(12);expect(result.diagnoses[0].id).toBeNull();
 });
 it('promotes a diagnosis-specific approved intake amendment and preserves an explicit clear',()=>{
  expect(resolveCurrentClinicalDiagnoses({plans:[plan()],intake:{sourceImportedIntakeId:7,diagnosisDocumentedAt:'2026-12-06',diagnosisApprovedAt:'2026-12-06T16:00:00Z',diagnosesExplicitlyCleared:true,diagnoses:[]}})).toMatchObject({diagnoses:[],source:{kind:'intake'}});
 });
 it('loads scoped persisted sources and validates plan approval before resolving without any writes',async()=>{
  const clinical={execute:vi.fn(async sql=>[(sql.includes('clinical_client_context') || sql.includes('clinical_diagnosis_set_uses'))?[]:[dx('F41.9','Earlier',{documentation_date:'2026-11-01'})]])};
  const full=plan();const model={listByClient:vi.fn(async()=>[{id:9,status:'active'}]),findById:vi.fn(async()=>full)};const approval=vi.fn(async()=>full.approval);
  const result=await loadCurrentClinicalDiagnoses({agencyId:2,clientId:7},{clinical,planModel:model,getApproval:approval,intake:null});expect(result.source.kind).toBe('treatment_plan');expect(model.listByClient).toHaveBeenCalledWith({agencyId:2,clientId:7});expect(approval).toHaveBeenCalledWith(full);expect(clinical.execute.mock.calls.every(([sql,args])=>sql.startsWith('SELECT')&&args[0]===2&&args[1]===7)).toBe(true);
 });
});
