import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({chart:vi.fn(),agency:vi.fn(),care:vi.fn(),npi:vi.fn()}));
vi.mock('../safetyPlans/access.js',()=>({clientAccess:m.chart}));
vi.mock('../narrivaAccess.service.js',()=>({requireNarrivaClient:m.agency}));
vi.mock('../staffCareEligibility.service.js',()=>({readStaffCareEligibility:m.care}));
vi.mock('../providerBillingNpi.service.js',()=>({providerBillingNpi:m.npi}));
import {coveringNoteAuthority,personalCoveringAttestation} from '../coveringNoteAttestation.service.js';
const actor={id:4,role:'admin'},note={id:9,agency_id:1,client_id:2,clinical_session_id:7,created_by_user_id:8};
const session={id:7,agency_id:1,client_id:2,provider_user_id:3,appointment_id:10,scheduled_start_at:new Date('2026-01-03T19:00:00Z'),source_timezone:'America/Denver'};
let profile,mode;
const db={execute:vi.fn(async(sql)=>sql.includes('claim_billing_mode')?[[{claim_billing_mode:mode}]]:[profile])};
beforeEach(()=>{
 vi.resetAllMocks();mode='self';profile=[{field_key:'license_number',value:'SYNTHETIC-123',agency_id:1},{field_key:'license_expires',value:'2099-01-01',agency_id:1}];
 db.execute.mockImplementation(async(sql)=>sql.includes('claim_billing_mode')?[[{claim_billing_mode:mode}]]:[profile]);
 m.chart.mockResolvedValue({agency_id:1});m.care.mockResolvedValue({canProvideCare:true,agencyRole:'admin',credential:'LCSW'});m.npi.mockResolvedValue('1234567893');
});
it('derives writer, renderer, actual signer and basis without accepting client supplied identities',async()=>{
 const authority=await coveringNoteAuthority(actor,note,session,db);
 expect(db.execute.mock.calls.some(([sql])=>String(sql).includes('u.npi'))).toBe(false);
 expect(personalCoveringAttestation(authority,{responsibilityAccepted:true,basis:' Reviewed documented session with its clinician. ',signerUserId:67})).toEqual({writerUserId:8,renderingUserId:3,signerUserId:4,basis:'Reviewed documented session with its clinician.'});
});
it.each([{id:4,role:'support'}, {...actor,switchedFromUserId:5}])('denies nonclinical or switched actors',async user=>{
 await expect(coveringNoteAuthority(user,note,session,db)).rejects.toMatchObject({status:403});
});
it('requires current chart access, an independent billing mode and current licensure',async()=>{
 m.chart.mockRejectedValueOnce(Object.assign(Error('denied'),{status:403}));
 await expect(coveringNoteAuthority(actor,note,session,db)).rejects.toMatchObject({status:403});
 mode='billing_supervisor';
 await expect(coveringNoteAuthority(actor,note,session,db)).rejects.toMatchObject({status:403});mode='self';
 profile[1].value='2020-01-01';
 await expect(coveringNoteAuthority(actor,note,session,db)).rejects.toMatchObject({status:403});
});
it('denies cross-chart encounters and private psychotherapy records',async()=>{
 await expect(coveringNoteAuthority(actor,note,{...session,client_id:6},db)).rejects.toMatchObject({status:403});
 await expect(coveringNoteAuthority(actor,{...note,metadata_json:{restricted:true}},session,db)).rejects.toMatchObject({status:403});
});
it('requires the covering clinician’s own acceptance and a nonempty reason',()=>{
 expect(()=>personalCoveringAttestation({},{responsibilityAccepted:true,basis:' '})).toThrow();
 expect(()=>personalCoveringAttestation({},{basis:'Synthetic basis'})).toThrow();
});
