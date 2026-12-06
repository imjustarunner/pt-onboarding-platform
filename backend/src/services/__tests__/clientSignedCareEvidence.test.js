import { describe, expect, it, vi } from 'vitest';
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import { loadClientSignedCareEvidence, signedCareEvidence } from '../clientSignedCareEvidence.service.js';
const context={agencyId:2,clientIds:[12],now:new Date('2026-12-06T15:00:00Z')};
const note=(extra={})=>({id:252,agency_id:2,client_id:12,note_type:'INTAKE',provider_signed_at:'2026-12-05T15:00:00Z',service_code:'90791',scheduled_start_at:'2026-12-01T17:00:00Z',appointment_id:1787,encounter_status:'scheduled',metadata_json:{dateOfService:'2026-12-01',requiresSupervisorCosign:true,sessionContext:{participants:'Others (client not present)',participantsDetail:'Mother present'}},...extra});
const evidence=rows=>signedCareEvidence(rows,context).get(12);
describe('signed clinical evidence in the operational chart',()=>{
 it('counts a signed parent-only intake before supervisor cosign, using service rather than signing dates',()=>{
   expect(evidence([note()])).toMatchObject({firstServiceAt:'2026-12-01',lastCompletedAt:'2026-12-01T17:00:00Z',parentsContactedAt:'2026-12-01',parentsContactedSuccessful:true,intakeAt:'2026-12-01',intakeAwaitingSupervisor:true,appointmentIds:[1787]});
 });
 it('does not equate an unknown date, imported record, or unsigned note with delivered service',()=>{
   for(const row of [note({provider_signed_at:null}),note({scheduled_start_at:null,metadata_json:{}}),note({metadata_json:{source:'client_records_import',dateOfService:'2026-12-01'}}),note({encounter_status:'cancelled'}),note({note_type:'MISSED_APPOINTMENT'})]) expect(evidence([row]).firstServiceAt).toBeNull();
 });
 it('keeps foreign, private and future records out of operational evidence',()=>{
   for(const row of [note({agency_id:6}),note({client_id:99}),note({metadata_json:{restricted:true}}),note({metadata_json:{privatePsychotherapyNote:'true'}}),note({scheduled_start_at:'2099-12-01T17:00:00Z'}),note({metadata_json:{dateOfService:'2099-01-01'}})]) expect(evidence([row]).firstServiceAt).toBeNull();
 });
 it('uses only explicit participant evidence for successful parent contact',()=>{
   for(const participants of ['Client only','Client and others','Client without parent','Guardian not present']) expect(evidence([note({metadata_json:{dateOfService:'2026-12-01',sessionContext:{participants},presentingProblem:'Mother reports concerns'}})]).parentsContactedAt).toBeNull();
 });
 it('counts H0031 as an intake and preserves the earliest service and latest completed time',()=>{
   const rows=[note({service_code:'H0031'}),note({note_type:'PROGRESS',service_code:'90834',scheduled_start_at:'2026-12-02T17:00:00Z',metadata_json:{dateOfService:'2026-12-02'}})];
   expect(evidence(rows)).toMatchObject({firstServiceAt:'2026-12-01',intakeAt:'2026-12-01',lastCompletedAt:'2026-12-02T17:00:00Z'});
 });
 it('does not count an additional assessment as the initial intake',()=>{
   expect(evidence([note({metadata_json:{dateOfService:'2026-12-01',narrivaContext:{assessmentKind:'additional'}}})])).toMatchObject({firstServiceAt:'2026-12-01',intakeAt:null});
 });
 it('scopes every note and its session to the same client, practice and optional provider',async()=>{
   const db={execute:vi.fn(async()=>[[note()]])};
   await loadClientSignedCareEvidence({agencyId:2,clientIds:[12],providerId:9,db});
   expect(db.execute.mock.calls[0][1]).toEqual([2,12,9]);
   expect(db.execute.mock.calls[0][0]).toContain('s.agency_id=n.agency_id AND s.client_id=n.client_id');
   expect(db.execute.mock.calls[0][0]).toContain('n.provider_signed_at IS NOT NULL');
 });
});
