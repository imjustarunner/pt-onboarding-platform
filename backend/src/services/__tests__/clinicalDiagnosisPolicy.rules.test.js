import {describe,it,expect} from 'vitest';
import {ageOnDate,primaryDiagnosisAllowed,evaluateDiagnosisRules,diagnosisAlerts,inDiagnosisRange} from '../clinicalDiagnosisPolicy.rules.js';
const diagnosis=(code,extra={})=>({code,justification:'Documented symptoms, duration and functional impairment reviewed by clinician.',...extra});
describe('organization primary diagnosis and documentation policy',()=>{
  it.each(['F20.0','F69','F90.0','F98.4','F98.8','F99','F10.10','F19.99','R45.1','R45.82'])('permits the supplied covered primary boundary %s',code=>expect(primaryDiagnosisAllowed(code,{age:40,serviceCode:'90834'})).toBe(true));
  it.each(['F09','F10.0','F70','F89','F98.5','Z99.89','R45.3'])('rejects gaps/outside ranges as primary %s',code=>expect(primaryDiagnosisAllowed(code,{age:40,serviceCode:'90834'})).toBe(false));
  it('compares ICD categories without treating decimal suffixes as numeric fractions',()=>{expect(inDiagnosisRange('Z59.811','Z59.811','Z59.9')).toBe(true);expect(inDiagnosisRange('Z59.8','Z59.811','Z59.9')).toBe(false);});
  it('restricts autism primary to under21 psychotherapy and exact age on service date',()=>{expect(ageOnDate('2005-11-04','2026-11-03')).toBe(20);expect(ageOnDate('2005-11-03','2026-11-03')).toBe(21);expect(primaryDiagnosisAllowed('F84.0',{age:20,serviceCode:'90834'})).toBe(true);expect(primaryDiagnosisAllowed('F84.9',{age:21,serviceCode:'90834'})).toBe(false);expect(primaryDiagnosisAllowed('F84.0',{age:12,serviceCode:'H0031'})).toBe(false);expect(primaryDiagnosisAllowed('F84.0',{age:null,serviceCode:'90791'})).toBe(false);});
  it('uses the verified HCPF SDOH service list and age boundary',()=>{expect(primaryDiagnosisAllowed('Z55.0',{age:20,serviceCode:'90834'})).toBe(true);expect(primaryDiagnosisAllowed('Z55.0',{age:20,serviceCode:'S9480'})).toBe(false);expect(primaryDiagnosisAllowed('Z55.0',{age:21,serviceCode:'90834'})).toBe(false);expect(primaryDiagnosisAllowed('Z55.0',{age:20,serviceCode:'90834',sdohServiceEligible:false})).toBe(false);});
  it('retains the documented screening R69 exception',()=>expect(evaluateDiagnosisRules({diagnoses:[{code:'R69'}],serviceCode:'H0002',credentialTier:'bachelors',supervised:true}).ready).toBe(true));
  it('blocks every F code for bachelors even when secondary or supervisor-approved',()=>{const result=evaluateDiagnosisRules({diagnoses:[diagnosis('R45.1'),diagnosis('F41.1')],serviceCode:'H0004',credentialTier:'bachelors',supervised:true,nonFAllowed:true});expect(result.blockers.join(' ')).toContain('require a verified diagnosing clinician');});
  it('applies an explicitly enabled supervisor restriction for Medicaid only',()=>{const args={diagnoses:[diagnosis('R45.1'),diagnosis('Z99.89')],serviceCode:'90834',credentialTier:'intern_plus',supervised:true,payerProgram:'medicaid'};expect(evaluateDiagnosisRules(args).ready).toBe(true);expect(evaluateDiagnosisRules({...args,nonFAllowed:false}).issues).toContainEqual(expect.objectContaining({code:'diagnosis_supervisor_restriction',icd10Code:'R45.1',field:'supervisorPermission'}));});
  it('requires each diagnosis justification, not one shared paragraph',()=>{const result=evaluateDiagnosisRules({diagnoses:[diagnosis('F41.1'),{code:'Z63.4'}],serviceCode:'90834'});expect(result.blockers).toContain('Z63.4: a separate clinical justification is required.');});
  it('requires supporting evidence without substituting a clinical code',()=>{const source=[diagnosis('F90.2',{is_primary:1})];const result=evaluateDiagnosisRules({diagnoses:source,serviceCode:'90791'});expect(result.alerts[0].code).toBe('diagnosis_supporting_evidence_required');expect(source[0].code).toBe('F90.2');expect(evaluateDiagnosisRules({diagnoses:[{...source[0],review:{evidenceVerified:true}}],serviceCode:'90791'}).ready).toBe(true);});
  it('keeps an unspecified diagnosis flagged after90days even after a documented review',()=>{const d=diagnosis('F41.9',{description:'Anxiety disorder, unspecified',created_at:'2026-08-04'});expect(diagnosisAlerts([d],{asOfDate:'2026-11-02'})).toHaveLength(0);expect(diagnosisAlerts([d],{asOfDate:'2026-11-03'})[0].code).toBe('diagnosis_unspecified_90_days');expect(diagnosisAlerts([{...d,review:{last_reviewed_at:'2026-11-03'}}],{asOfDate:'2026-11-03'})).toHaveLength(1);});
  it('requires the precipitating month and blocks adjustment diagnoses at six months',()=>{const d=diagnosis('F43.21');expect(diagnosisAlerts([d],{asOfDate:'2026-11-03'})[0].code).toBe('adjustment_event_month_required');expect(diagnosisAlerts([{...d,review:{stressor_event_month:'2026-06'}}],{asOfDate:'2026-11-03'})).toHaveLength(0);expect(diagnosisAlerts([{...d,review:{stressor_event_month:'2026-05'}}],{asOfDate:'2026-11-03'})[0]).toMatchObject({code:'adjustment_six_month_review',blocking:true});});
});

it('rejects invented and nonbillable ICD categories while accepting valid non-F secondary codes',()=>{const good=evaluateDiagnosisRules({diagnoses:[diagnosis('F41.1'),diagnosis('U07.1')],serviceCode:'90834',asOfDate:'2026-11-03'});expect(good.ready).toBe(true);for(const code of ['F41','F41.123','Z99.999'])expect(evaluateDiagnosisRules({diagnoses:[diagnosis('F41.1'),diagnosis(code)],serviceCode:'90834',asOfDate:'2026-11-03'}).ready).toBe(false);});
it('recognizes unspecified codes from CMS even when the entered label omits unspecified',()=>{expect(diagnosisAlerts([diagnosis('F90.9',{description:'ADHD',created_at:'2026-07-01'})],{asOfDate:'2026-11-03'}).some(a=>a.code==='diagnosis_unspecified_90_days')).toBe(true);expect(diagnosisAlerts([diagnosis('F90.2',{description:'ADHD combined',created_at:'2026-07-01'})],{asOfDate:'2026-11-03'}).some(a=>a.code==='diagnosis_unspecified_90_days')).toBe(false);});

it('allows listed SDOH diagnoses for under21 assessment exceptions without claiming H0031 is a blue treatment code',()=>{expect(primaryDiagnosisAllowed('Z63.4',{age:17,serviceCode:'H0031'})).toBe(true);expect(primaryDiagnosisAllowed('Z63.4',{age:21,serviceCode:'H0031'})).toBe(false);});

it('keeps diagnosis evidence and secondary rationale at diagnosis and billing review while signing progress',()=>{
 const options={diagnoses:[{code:'F90.2',justification:'Established primary rationale.'},{code:'Z55.3'}],credentialTier:'licensed',age:14,serviceCode:'90837'};
 expect(evaluateDiagnosisRules({...options,progressSignature:true}).ready).toBe(true);
 expect(evaluateDiagnosisRules(options).blockers.join(' ')).toContain('supporting medical records');
 expect(evaluateDiagnosisRules(options).blockers.join(' ')).toContain('separate clinical justification');
 expect(evaluateDiagnosisRules({...options,progressSignature:true,diagnoses:[{code:'F90.2'}]}).ready).toBe(false);
});

it('permits carrying a professionally established F diagnosis without authorizing a new disorder for a bachelor',()=>{
 const diagnosis={icd10_code:'F41.1',is_primary:1,justification:'Documented prior professional diagnosis with source evidence.',establishedByQualifiedClinician:true,review:{evidenceVerified:true}};
 const result=evaluateDiagnosisRules({diagnoses:[diagnosis],credentialTier:'bachelors',age:14,serviceCode:'H0031',asOfDate:'2026-11-24'});
 expect(result.blockers.some(message=>message.includes('verified diagnosing clinician'))).toBe(false);
 const unsupported=evaluateDiagnosisRules({diagnoses:[{...diagnosis,establishedByQualifiedClinician:false,review:{evidenceVerified:false}}],credentialTier:'bachelors',age:14,serviceCode:'H0031',asOfDate:'2026-11-24'});
 expect(unsupported.blockers.some(message=>message.includes('verified diagnosing clinician'))).toBe(true);
});


it.each(['commercial','medicare','tricare',null])('rejects non-F primary with %s coverage even with supervisor permission',payerProgram=>{
 const result=evaluateDiagnosisRules({diagnoses:[diagnosis('R45.82')],serviceCode:'H0004',credentialTier:'intern_plus',supervised:true,nonFAllowed:true,payerProgram,asOfDate:'2026-12-06'});
 expect(result.ready).toBe(false);
 expect(result.issues).toContainEqual(expect.objectContaining({code:'diagnosis_non_f_medicaid_only',field:'coverage',icd10Code:'R45.82'}));
});
it('identifies an invalid secondary entry without claiming the covered primary is invalid',()=>{
 const result=evaluateDiagnosisRules({diagnoses:[diagnosis('R45.82'),diagnosis('P49')],payerProgram:'medicaid',serviceCode:'H0004',credentialTier:'intern_plus',supervised:true,asOfDate:'2026-12-06'});
 expect(result.issues).toEqual([expect.objectContaining({code:'diagnosis_code_invalid',icd10Code:'P49',diagnosisIndex:1,field:'code',section:'Diagnoses'})]);
});
it('keeps F-code coverage and credential limits for every payer',()=>{
 for(const payerProgram of ['medicaid','commercial']) {
  expect(evaluateDiagnosisRules({diagnoses:[diagnosis('F09')],serviceCode:'90834',credentialTier:'intern_plus',payerProgram}).issues.some(i=>i.code==='diagnosis_primary_coverage')).toBe(true);
  expect(evaluateDiagnosisRules({diagnoses:[diagnosis('F41.1')],serviceCode:'H0004',credentialTier:'bachelors',payerProgram}).issues.some(i=>i.code==='diagnosis_qualified_clinician_required')).toBe(true);
  expect(evaluateDiagnosisRules({diagnoses:[diagnosis('F41.1')],serviceCode:'90834',credentialTier:'intern_plus',payerProgram}).ready).toBe(true);
 }
});
