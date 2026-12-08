import {it,expect,vi} from 'vitest';
import {attachH0004} from '../signedH0004Claim.service.js';
vi.mock('../clinicalNoteVersionBilling.service.js',()=>({getApprovedClinicalContext:async context=>context}));
vi.mock('../../models/AgencyMedicalServiceCode.model.js',()=>({default:{findByAgencyAndCode:async()=>({service_code:'H0004',unit_calc_mode:'MEDICAID_8_MINUTE_LADDER',unit_minutes:15,max_units_per_session:4,is_active:1})}}));
vi.mock('../newClaimFees.service.js',()=>({priceNewClaimLines:async({lines})=>lines.map(line=>({...line,chargeCents:2500*line.units,modifiers:[]}))}));
function fixture(minutes,quantity,{attempt=false,priorCents=0}={}) {
  const session={service_code:'H0004'}, note={metadata_json:{serviceCode:'H0004',sessionContext:{durationMinutes:minutes},billingPrimaryUnits:quantity}};
  const claim={claim_lifecycle:'draft',billing_revision:0,client_id:1,metadata_json:{createdVia:'sessionClaimWindow'}};
  const line={procedure_code:'H0004',units:1,charge_cents:priorCents,id:8};
  const db={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async(sql,args)=>{
    if(sql.startsWith('SELECT')){
      if(sql.includes('FROM clinical_sessions'))return [[session]];
      if(sql.includes('FROM clinical_claims'))return [[claim]];
      if(sql.includes('FROM clinical_notes'))return [[note]];
      if(sql.includes('FROM clinical_claim_lines'))return [[line]];
      if(sql.includes('FROM claimmd_claim_events'))return [attempt?[{id:12}]:[]];
    }
    if(sql.startsWith('UPDATE clinical_claim_lines'))Object.assign(line,{units:args[1],charge_cents:args[2]});
    if(sql.startsWith('UPDATE clinical_claims'))Object.assign(claim,{claim_lifecycle:args[1],amount_cents:args[2]});
    return [{}];
  })};
  const run=()=>attachH0004({agencyId:1,sessionId:2,noteId:3,claimId:4},{getConnection:async()=>db});
  return {run,db,line,claim};
}
it.each([[60,4,10000],[15,1,2500]])('populates an untouched scheduled draft from %i minutes',async(min,units,cents)=>{
  const f=fixture(min,units);expect(await f.run()).toMatchObject({attached:true,reason:null});expect(f.line).toMatchObject({units,charge_cents:cents});expect(f.claim).toMatchObject({claim_lifecycle:'ready',amount_cents:cents});expect(f.db.commit).toHaveBeenCalledOnce();
});
it('keeps the attached conflict in draft and excludes it from submission',async()=>{
  const f=fixture(60,1); expect((await f.run()).reason).toMatch(/conflicts/);expect(f.line.units).toBe(0);expect(f.claim.claim_lifecycle).toBe('draft');
});
it.each([{attempt:true},{priorCents:10000}])('preserves any attempt or priced override',async(options)=>{
  const f=fixture(60,4,options);expect(await f.run()).toMatchObject({attached:false});expect(f.db.execute.mock.calls.some(([s])=>s.startsWith('UPDATE'))).toBe(false);
});
