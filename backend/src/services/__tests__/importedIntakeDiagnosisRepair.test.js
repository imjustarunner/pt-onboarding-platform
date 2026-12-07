import { describe,it,expect } from 'vitest';
import { proposeImportedIntakeRepair } from '../importedIntakeDiagnosisRepair.service.js';
const code=(code,more={})=>({code,description:'Synthetic clinical entry',justification:'Documented synthetic rationale for '+code,...more});
const members=[code('H0031'),code('Z63.5'),code('F43.21',{stressorEventMonth:'2026-11'})];
function check(list=members, opts={}) {
  const row={id:1,client_id:2,agency_id:3,status:'ready',service_code:'H0031',confirmed_dx_json:{...list[0],diagnoses:list}};
  return proposeImportedIntakeRepair({source:'confirmed',date:'2026-12-01',program:'medicaid',imported:true,...opts,row:{...row,...opts.row}});
}
describe('reviewed intake diagnosis repair',()=>{
  it('preserves all surviving members, their order, diagnostic evidence and primary mirror',()=>{
    const plan=check();
    expect(plan.disposition).toBe('draft_correction');
    expect(plan.diagnoses.map(d=>d.code)).toEqual(['Z63.5','F43.21']);
    expect(plan.replacement).toMatchObject({code:'Z63.5',justification:members[1].justification,diagnoses:[{...members[1],is_primary:1},{...members[2],is_primary:0}]});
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
    const plan=check([code('H00',{description:'Intake code: H0031'}),code('Payer: synthetic'),members[2]]);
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
