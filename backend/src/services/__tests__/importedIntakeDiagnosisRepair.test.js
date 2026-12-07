import { describe,it,expect } from 'vitest';
import { proposeImportedIntakeRepair } from '../importedIntakeDiagnosisRepair.service.js';
const code=(code,more={})=>({code,description:'Synthetic clinical entry',justification:'Documented synthetic rationale for '+code,...more});
const members=[{code:'H0031'},code('Z63.5'),code('F43.21',{stressorEventMonth:'2026-11'})];
function check(list=members, opts={}) {
  const row={id:1,client_id:2,agency_id:3,status:'ready',service_code:'H0031',confirmed_dx_json:{...list[0],diagnoses:list}};
  return proposeImportedIntakeRepair({source:'confirmed',date:'2026-12-01',program:'medicaid',payerLabel:'synthetic',imported:true,...opts,row:{...row,...opts.row}});
}
describe('reviewed intake diagnosis repair',()=>{
  it('preserves all surviving members, their order, diagnostic evidence and primary mirror',()=>{
    const plan=check();
    expect(plan.disposition).toBe('draft_correction');
    expect(plan.diagnoses.map(d=>d.code)).toEqual(['Z63.5','F43.21']);
    expect(plan.replacement).toMatchObject({code:'Z63.5',justification:members[1].justification,diagnoses:[members[1],members[2]]});
    expect(plan.replacement.diagnoses).toEqual(members.slice(1));
    expect(plan.diagnoses.map(row=>row.isPrimary)).toEqual([true,false]);
    expect(members[1].isPrimary).toBeUndefined();
  });
  it.each(['commercial',null,'unknown'])('holds an R/Z primary without verified Medicaid on that date (%s)',program=>{
    expect(check(members,{program})).toEqual({disposition:'review',reason:'medicaid_coverage_required_on_service_date'});
  });
  it('never raises a later F over an earlier R, or converts a suggestion into a confirmation',()=>{
    const list=[members[0],code('R69'),members[2]];
    expect(check(list,{source:'suggested',row:{suggested_dx_json:list}})).toMatchObject({disposition:'suggestion_only',diagnoses:[{code:'R69',isPrimary:true},{code:'F43.21'}]});
  });
  it('holds a primary mirror with an independent historical justification', () => {
    const original = {...members[0], diagnoses: members, primary: {...members[0], justification:'Separate synthetic history'}};
    expect(check(members, {row:{confirmed_dx_json:original}})).toEqual({disposition:'review', reason:'conflicting_primary_justification'});
  });
  it('reserves finalized intake changes for a signed amendment',()=>{
    expect(check(members,{row:{status:'final'}}).disposition).toBe('signed_amendment_required');
  });
  it.each([[code('H00'),members[1]],[code('F43.21',{description:'Payer: synthetic carrier'}),members[1]],[members[0],code('F43.21',{justification:''})],[members[0],members[1],members[1]],[members[0],{...members[1],icd10Code:'F43.21'}]])('holds ambiguous evidence %j',(...args)=>{
    expect(check(args).disposition).toBe('review');
  });
  it('removes corroborated H00 or a payer label in the code field only',()=>{
    const plan=check([{code:'H00',description:'Intake code: H0031'},{code:'Payer: synthetic'},members[2]]);
    expect(plan.removedPositions).toEqual([1,2]);
    expect(plan.diagnoses[0]).toMatchObject(members[2]);
  });
  it('binds a preview to the current chart, list, eligibility and justification',()=>{
    const hash=check().sourceHash;
    expect(check(members,{row:{client_id:8}}).sourceHash).not.toBe(hash);
    expect(check([members[0],{...members[1],justification:'Updated synthetic history'},members[2]]).sourceHash).not.toBe(hash);
  });
  it('requires affirmative import provenance and a service-date-specific catalog',()=>{
    expect(check(members,{imported:false}).disposition).toBe('review');
    expect(check(members,{date:null}).disposition).toBe('review');
  });
});

it.each([
  { code:'90791', description:'Intake service', origin:'import' },
  { primary:{code:'H0031'}, historicalLabel:'intake' },
  [{code:'H0031'},{code:'Payer: synthetic',description:'Payer: synthetic'}],
  { diagnoses:[{code:'90791'}],primary:{code:'90791'} }
].map(raw=>[raw]))('removes demonstrated invalid entries with no replacement and explicitly flags the intake', raw=>{
  const plan=check(members,{row:{confirmed_dx_json:raw},program:null});
  expect(plan.disposition).toBe('draft_correction');
  expect(plan.replacement).toMatchObject({diagnoses:[],importedDiagnosisReviewRequired:true});
  expect(plan.replacement.code).toBeUndefined();
  expect(plan.replacement.primary ?? null).toBeNull();
  expect(plan.requiresClinicalReview).toBe(true);
});
it('holds a lone H00 without administrative corroboration',()=>{
  expect(check(members,{row:{confirmed_dx_json:{code:'H00'}}}).disposition).toBe('review');
});

it('keeps H00 for clinical review when a payer description and intake procedure are the only corroboration',()=>{
  expect(check([code('H00',{description:'Payer: synthetic'}),members[2]]).disposition).toBe('review');
});

it('retains an unclassified free-text code for review when only its description is administrative',()=>{
  expect(check([code('Synthetic clinical term',{description:'Payer: synthetic carrier'}),members[2]]).disposition).toBe('review');
  expect(check([{code:'Synthetic carrier',description:'Payer: synthetic carrier'},members[2]],{payerLabel:'Synthetic carrier'}).disposition).toBe('draft_correction');
});

it('retains source aliases, arbitrary clinical fields and rank type for surviving members',()=>{
  const next={icd10_code:'F41.9',justification:'Synthetic clinical rationale',is_primary:'0',assessment:{score:8}};
  expect(check(members,{row:{confirmed_dx_json:[{code:'90791'},next]}}).replacement).toEqual([{...next,is_primary:'1'}]);
});
it('holds service or payer rows with an embedded clinical code and leaves source intact',()=>{
  for(const row of [{code:'H0031',description:'intake; F41.9'},{code:'Payer: synthetic F41.9'}]){
    expect(check([row,members[2]]).disposition).toBe('review');
  }
});

it.each([
 {description:'Generalized anxiety disorder',justification:'Persistent anxiety and difficulty controlling worry documented by the clinician.',assessment:{clinicianRationale:'Retain this documented history.'}},
 {description:'Generalized anxiety disorder'},
 {justification:'Independent documented functional impairment.'},
 {assessment:{clinicianRationale:'Keep signed original history'}},
 {label:'Payer: synthetic; generalized anxiety disorder'},
 {evaluationScore:5}
])('preserves an entire source list when a service entry carries free-form or nested clinical evidence %j', ancillary=>{
  const original=[{code:'H0031',...ancillary},{code:'F43.21',justification:'Synthetic source justification.'}];
  const snapshot=structuredClone(original),result=check(original);
  expect(result).toEqual({disposition:'review',reason:'mixed_clinical_and_administrative_entry'});
  expect(original).toEqual(snapshot);
});
it('holds distinct clinical details attached only to the primary mirror',()=>{
  const original={diagnoses:members,primary:{code:'H0031',assessment:{note:'Preserve original evidence'}}};
  expect(check(members,{row:{confirmed_dx_json:original}}).disposition).toBe('review');
});
it('requires an independent matching coverage name for payer text',()=>{
  expect(check([{code:'Payer: synthetic'},{code:'90791'}],{payerLabel:'different insurer'}).disposition).toBe('review');
});
