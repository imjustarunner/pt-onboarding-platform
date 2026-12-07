import { expect,it } from 'vitest';
import { insuranceClaimPrimaryIssue } from '../insuranceClaimPrimaryDiagnosis.js';
import { evaluateTreatmentPlanForEncounter } from '../../../../frontend/src/utils/treatmentPlanEncounterEligibility.js';
import { resolveCurrentClinicalDiagnoses } from '../currentClinicalDiagnoses.service.js';
const prior={id:4,status:'superseded',was_active:1,effective_date:'2026-11-27'};
it('distinguishes a published historical version, a superseded draft and a provider default',()=>{
  const evaluate=(p,opts={})=>evaluateTreatmentPlanForEncounter({plans:[p],dateOfService:'2026-12-01',...opts});
  expect(evaluate(prior).eligible).toBe(false);
  expect(evaluate(prior,{selectedPlanId:4})).toMatchObject({eligible:true,planId:4});
  expect(evaluate({...prior,was_active:0},{selectedPlanId:4}).eligible).toBe(false);
  expect(evaluate({...prior,documentationDefault:true}).planId).toBe(4);
});
it('preserves an explicit chart correction when a previously approved plan is future-dated',()=>{
  const result=resolveCurrentClinicalDiagnoses({chartDiagnoses:[{icd10_code:'F41.1',justification:'Reviewed'}],
    chartContext:{diagnosesSelectedAt:'2026-12-07',diagnosesRecordedAt:'2026-12-07'},
    plans:[{id:2,status:'active',effective_date:'2026-12-09',updated_at:'2026-12-05',diagnoses:[{code:'H00',description:'Payer: example'}]}]});
  expect(result.source.kind).toBe('chart');expect(result.excluded[0].code).toBe('H00');
});
it.each([
  [['F41.1','Z63.4'],['90834'],true,true], [['F41.1','R45.82'],['90834'],false,true],
  [['Z63.4','F41.1'],['90834'],true,false], [['R69'],['H0002'],true,true],
  [['R69'],['H0002'],false,false], [['R69'],['H0002','90834'],true,false],
  [['F41.1'],['90834','H0002'],false,false], [['F41.1'],['90834','H0002'],true,true]
])('enforces insurance primary and Medicaid screening scope %j %j', (codes,services,medicaid,allowed)=>{
  expect(insuranceClaimPrimaryIssue({codes,services,medicaid})===null).toBe(allowed);
});

import { importedDiagnosisFindings } from '../importedDiagnosisAudit.service.js';
it('flags payer content, service code truncation and valid non-F/Z codes separately, without proposing a replacement',()=>{
  expect(importedDiagnosisFindings([{code:'H00',description:'Payer: Synthetic'}],{sourceText:'Intake service: H0031'})).toEqual(expect.arrayContaining(['possible_payer_content','H00_with_H0031_in_source_review','outside_F_or_Z_review']));
  expect(importedDiagnosisFindings([{code:'R45.82'}])).toEqual(['outside_F_or_Z_review']);
  expect(importedDiagnosisFindings([{code:'Z63.4'}])).toEqual([]);
});
