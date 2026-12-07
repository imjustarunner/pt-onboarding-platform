import {it,expect} from 'vitest';
import {extractDiagnosisEvidence} from '../importedDiagnosisEvidence.service.js';
import {parseIntakeSections} from '../intakeImport.service.js';
import {parseTreatmentPlanText} from '../treatmentPlanImport.service.js';

const source = ['Coverage/condition: Meridian','Family History: Parent has F41.1.','Past diagnosis: F32.9','Reported concern: anxiety',
  'Diagnosis','F43.2','Synthetic source condition','Payer: F99','Objective: providers discussed F41.1','Diagnostic justification: Documented impairment.'].join('\r\n');
it('preserves ambiguous, historical, payer and narrative lines separately from the explicit candidate',()=>{
 const result=extractDiagnosisEvidence(source);
 expect(result.diagnoses).toEqual([{code:'F43.2',description:'Synthetic source condition',isPrimary:true,justification:'Documented impairment.',sourceLine:6,sourceEndLine:7}]);
 expect(result.unresolved.map(x=>x.line)).toEqual([1,2,3,4,8,9]);
 expect(parseIntakeSections(source).diagnoses).toEqual(result.diagnoses);
 expect(parseTreatmentPlanText(source).diagnoses[0].icd10Code).toBe('F43.2');
});
it.each(['No diagnosis heading. F41.1 was discussed.','Insurance\nF41.1','Prior diagnosis: F41.1','Diagnosis: rule out F41.1',
  'Diagnosis: F41.1 ruled out','Diagnosis: F41.1 Payer: Meridian','Coverage/condition: Meridian','Family history: Diagnosis: F41.1'])('keeps %s out of proposed current diagnoses',line=>{
 expect(extractDiagnosisEvidence(line).diagnoses).toEqual([]);expect(parseTreatmentPlanText(line).diagnoses).toEqual([]);
});
it('binds per-code rationales and preserves reordered labeled sections',()=>{
 const dx=extractDiagnosisEvidence('Plan: Follow up\nDiagnosis: F99 First\nJustification: First evidence\nDiagnosis: Z60.0 Second\nJustification: Second evidence\nPayer: Carrier').diagnoses;
 expect(dx.map(x=>[x.code,x.justification])).toEqual([['F99','First evidence'],['Z60.0','Second evidence']]);
});
it('preserves missing effective dates when only birth, upload or signature dates exist',()=>{
 expect(parseTreatmentPlanText('Upload date: 2025-05-12\nDate of birth: 2010-11-12\nGoal 1: Read').effectiveDate).toBe(null);
});
it.each(['Plan Date: February 31, 2024','Effective Date: 2026-02-10\nPlan Date: 2026-02-20'])('leaves impossible or conflicting plan dates unresolved',text=>{
 expect(parseTreatmentPlanText(text).effectiveDate).toBeNull();
});
