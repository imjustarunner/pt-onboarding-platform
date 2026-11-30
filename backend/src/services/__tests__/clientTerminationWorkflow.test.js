import {terminationReferralContext} from '../clientTerminationReferral.service.js';
import {beforeAll,describe,expect,it,vi} from 'vitest';
import {completeInitiatedTermination,readTerminationWorkflowNote,validateTerminationTransition,terminationStaff,terminationWorkflowContext} from '../clientTerminationWorkflow.service.js';
import {terminationScheduleScope} from '../clientScheduleTermination.service.js';
import {maybeEncryptNotePayload} from '../clinicalNoteCrypto.service.js';
const input={requestKey:'11111111-1111-4111-8111-111111111111',providerId:8,reason:'Provider leaving',destination:'school',transferNote:'Advisory approach preference',confirmed:true};
beforeAll(()=>{process.env.CLIENT_CHAT_ENCRYPTION_KEY_BASE64=Buffer.alloc(32,4).toString('base64');});
describe('reviewed provider transitions',()=>{
 it('does not require office matching questions for continuing school care',()=>expect(validateTerminationTransition(input)).toMatchObject({destination:'school',noteRequired:true}));
 it.each(['destination','reason','providerId','confirmed'])('requires an explicit %s',field=>expect(()=>validateTerminationTransition({...input,[field]:null})).toThrow());
 it('requires an explanation when documentation is exempted',()=>expect(()=>validateTerminationTransition({...input,noteRequired:false})).toThrow(/why/));
 it('requires real office matching essentials before ending assignments',()=>expect(()=>validateTerminationTransition({...input,destination:'office_exchange',preferences:{}})).toThrow(/matching information/));
 it('rejects a self referral',()=>expect(()=>validateTerminationTransition({...input,destination:'office_provider',targetProviderId:8})).toThrow(/different provider/));
 it('keeps advisory prose out of matching restrictions',()=>expect(validateTerminationTransition(input).preferences).toEqual({}));
 it.each(['school_staff','client','guardian','provider'])('does not grant staff transition authority to %s',role=>expect(terminationStaff({role})).toBe(false));
 it.each(['support','admin'])('permits %s to initiate provider documentation',role=>expect(terminationStaff({role})).toBe(true));
});
describe('durable schedule scope',()=>{
 it('preserves legacy whole-client jobs',()=>expect(terminationScheduleScope({},'a.agency_id','a.provider_user_id')).toEqual({sql:'',params:[]}));
 it.each([['a.agency_id','a.provider_user_id'],['e.agency_id','e.provider_id'],['agency_id','provider_user_id']])('scopes %s by agency and outgoing provider',(agency,provider)=>expect(terminationScheduleScope({scope_agency_id:2,scope_provider_user_id:8},agency,provider)).toEqual({sql:` AND ${agency}=? AND ${provider}=?`,params:[2,8]}));
});
it('signing an initiated school transfer links the note without re-terminating the client',async()=>{
 const execute=vi.fn().mockResolvedValueOnce([[{id:44,destination:'school'}]]).mockResolvedValueOnce([{affectedRows:1}]);
 expect(await completeInitiatedTermination({id:91,client_id:4,agency_id:2,created_by_user_id:8,provider_signed_at:'2026-11-30'}, {execute})).toBe(true);
 expect(execute.mock.calls[1][0]).toContain('clinical_note_id=?');expect(execute.mock.calls[1][1]).toEqual([91,44]);
});
it('restricts note retrieval to the reviewed termination document, never an arbitrary clinical note',async()=>{
 const database={execute:vi.fn().mockResolvedValueOnce([[{note_id:91}]]).mockResolvedValueOnce([[{name:'Outgoing Provider'}]])};
 const clinicalDatabase={execute:vi.fn().mockResolvedValueOnce([[{created_by_user_id:8,note_payload:maybeEncryptNotePayload(JSON.stringify({sections:{Recommendations:'Continue school care'}}))}]])};
 expect(await readTerminationWorkflowNote({clientId:4,agencyId:2,workflowId:44},{database,clinicalDatabase})).toMatchObject({noteId:91,sections:{Recommendations:'Continue school care'}});
 expect(database.execute.mock.calls[0][1]).toEqual([44,4,2]);expect(clinicalDatabase.execute.mock.calls[0][0]).toContain("note_type='TERMINATION'");
 expect(clinicalDatabase.execute.mock.calls[0][0]).toContain('provider_signed_at IS NOT NULL');
});
it('does not reveal unsigned notes',async()=>{const db={execute:async()=>[[{note_id:91}]]};await expect(readTerminationWorkflowNote({clientId:4,agencyId:2,workflowId:44},{database:db,clinicalDatabase:{execute:async()=>[[]]}})).rejects.toMatchObject({status:404});});
it('includes current coassigned service providers and decrypts only the restricted workflow context',async()=>{
 const database={execute:vi.fn(async sql=>{
  if(sql.includes('FROM users'))return [[{id:8,first_name:'Former'},{id:9,first_name:'Coassigned'}]];
  if(sql.includes('FROM agencies'))return [[{id:3,organization_type:'school'}]];
  if(sql.includes('FROM client_termination_workflows'))return [[{id:4,reason_enc:maybeEncryptNotePayload('Family request'),transfer_note_enc:maybeEncryptNotePayload('Approach comment'),exchange_preferences_json:maybeEncryptNotePayload('{}'),schedule_snapshot_json:{assignments:[]}}]];
  return [[{provider_user_id:9}]];
 })};
 const context=await terminationWorkflowContext({id:4,agency_id:2,provider_id:8,organization_id:3},{database,clinicalDatabase:{execute:async()=>[[]]}});
 expect(context.providers.filter(p=>p.assigned).map(p=>p.id)).toEqual([8,9]);expect(context.workflows[0].transferNote).toBe('Approach comment');
});

it('limits post-assignment referral completion to the reviewed office workflow and original actor',async()=>{
 const db={execute:vi.fn().mockResolvedValueOnce([[{id:7,provider_user_id:8,initiated_by_user_id:12}]])};
 expect(await terminationReferralContext({workflowId:7,agencyId:2,clientId:4,actorId:8},db)).toMatchObject({provider_user_id:8});
 expect(db.execute.mock.calls[0][1]).toEqual([7,2,4,8,8]);expect(db.execute.mock.calls[0][0]).toContain('referral_pending=1');
 expect(db.execute.mock.calls[0][0]).toContain("destination IN ('office_exchange','office_provider')");
 await expect(terminationReferralContext({workflowId:7,agencyId:2,clientId:4,actorId:9},{execute:async()=>[[]]})).rejects.toMatchObject({status:403});
});
