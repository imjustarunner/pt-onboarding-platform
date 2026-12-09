import { beforeEach, afterEach, it, expect, vi } from 'vitest';
const connection=vi.hoisted(()=>({execute:vi.fn(),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()}));
vi.mock('../../services/noteAidIntakeSources.service.js',()=>({buildClinicalIntakeSourceContext:vi.fn()}));
vi.mock('../../services/narrivaReview.service.js',()=>({recordNarrivaFinalization:vi.fn(),assertNarrivaPreGeneration:vi.fn(),loadDirectNarrivaWriterContext:vi.fn()}));
vi.mock('../../services/narrivaPlatformSettings.service.js',()=>({loadNarrivaSettings:async()=>({version:1,configuration:{mappings:{},generators:{}}}),applyNarrivaWritingGuidance:async({prompt})=>({prompt,settingsVersion:1})}));
vi.mock('../../services/clinicalAppointmentAlerts.service.js',()=>({default:{assertReviewed:vi.fn(async()=>{})}}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn(),getConnection:vi.fn(async()=>connection)}}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:vi.fn(async()=>[{id:450}])}}));
vi.mock('../../models/Agency.model.js',()=>({default:{findById:vi.fn(async()=>({id:450}))}}));
vi.mock('../../models/ClinicalNoteDraft.model.js',()=>({default:{create:vi.fn(),findByIdForUser:vi.fn(),updateForUser:vi.fn(),setArchivedForUser:vi.fn()}}));
vi.mock('../../services/staffCareEligibility.service.js',()=>({readStaffCareEligibility:vi.fn(),requireStaffCareEligibility:vi.fn()}));
vi.mock('../../utils/noteAidClientAgency.js',()=>({coerceNoteAidAgencyForClient:vi.fn(async()=>({agencyId:450})),canRemapDraftAgency:vi.fn(),listClientAgencyMembershipIds:vi.fn()}));
vi.mock('../../services/noteAidChartAudit.service.js',()=>({logNoteAidChartEvent:vi.fn()}));
vi.mock('../../services/familyLedger/copayAttendance.js',()=>({onSavedDraftCopay:vi.fn(async()=>({eligible:false}))}));
vi.mock('../../services/narrivaAccess.service.js',()=>({requireNarrivaAgency:vi.fn(),requireNarrivaClient:vi.fn(),positiveId:value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null,
  narrivaError:(status,message,code)=>Object.assign(new Error(message),{status,code}),parseNarrivaObject:value=>{if(value&&typeof value==='object')return value;try{return JSON.parse(value||'{}');}catch{return {};}}}));
import { clinicalDraftRevision } from '../../utils/clinicalDraftRevision.js';
import { clinicalDraftHistoryReader } from '../../services/clinicalDraftHistory.service.js';
import { maybeDecryptNotePayload } from '../../services/clinicalNoteCrypto.service.js';
import { onSavedDraftCopay } from '../../services/familyLedger/copayAttendance.js';
import clinicalPool from '../../config/clinicalDatabase.js';
import ClinicalNoteDraft from '../../models/ClinicalNoteDraft.model.js';
import { patchClinicalNoteDraft, createClinicalNoteDraft, archiveClinicalNoteDraft } from '../clinicalNoteGenerator.controller.js';

const canonical={id:140,agency_id:450,client_id:2277,provider_user_id:1433,appointment_id:84,service_code:'90837',source_timezone:'America/Denver',scheduled_start_at:'2026-10-19 15:00:00'};
let row, source;
const request=()=>({user:{id:1433,role:'provider'},params:{draftId:285},body:{agencyId:450,expectedRevision:clinicalDraftRevision(row),restoredFromHistoryId:19,
  restoredText:{inputText:'Selected previous narrative',sections:{Narrative:'Selected previous section'}}}});
const response=()=>({status:vi.fn().mockReturnThis(),json:vi.fn()});
beforeEach(()=>{
  vi.clearAllMocks();vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,7).toString('base64'));
  row={id:285,user_id:1433,agency_id:450,client_id:2277,clinical_session_id:140,office_event_id:null,service_code:'90837',date_of_service:'2026-10-19',archived_at:null,
    input_text:'Current authored narrative',output_json:JSON.stringify({sections:{Narrative:'Current section'},meta:{toolId:'clinical_psychotherapy_note',structuredChart:{diagnoses:['current']},generationReceipt:'invalid-after-restore',reviewToken:'invalid-after-restore'}})};
  source=vi.spyOn(clinicalDraftHistoryReader,'detail').mockImplementation(async()=>({currentRevision:clinicalDraftRevision(row),text:{inputText:'Selected previous narrative',sections:{Narrative:'Selected previous section'}}}));
  vi.spyOn(clinicalDraftHistoryReader,'authorize').mockImplementation(async()=>row);
  ClinicalNoteDraft.findByIdForUser.mockImplementation(async()=>row);
  ClinicalNoteDraft.updateForUser.mockImplementation(async({patch})=>({...row,input_text:patch.inputText,output_json:patch.outputJson,historyCheckpointId:'20'}));
  clinicalPool.execute.mockResolvedValue([[canonical]]);
  connection.execute.mockImplementation(async sql=>sql.includes('FROM clinical_sessions')?[[canonical]]:[[]]);
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllEnvs();});

it('restores selected text through current CAS and records provenance while preserving current context',async()=>{
  const req=request(),res=response(),next=vi.fn();await patchClinicalNoteDraft(req,res,next);
  expect(next).not.toHaveBeenCalled();
  const change=ClinicalNoteDraft.updateForUser.mock.calls[0][0];
  expect(change).toMatchObject({draftId:285,userId:1433,expectedSnapshot:row,history:{eventType:'restored_text',actorUserId:1433,restoredFromHistoryId:19}});
  expect(maybeDecryptNotePayload(change.patch.inputText)).toBe('Selected previous narrative');
  expect(JSON.parse(maybeDecryptNotePayload(change.patch.outputJson))).toEqual({sections:{Narrative:'Selected previous section'},meta:{toolId:'clinical_psychotherapy_note',structuredChart:{diagnoses:['current']}}});
  expect(Object.keys(change.patch).sort()).toEqual(['agencyId','inputText','outputJson']);
  expect(res.json.mock.calls[0][0].draft).toMatchObject({historyCheckpointId:'20',service_code:'90837',client_id:2277,clinical_session_id:140});
  expect(connection.execute.mock.calls.every(([sql])=>sql.includes('FOR UPDATE'))).toBe(true);
  expect(connection.commit).toHaveBeenCalledTimes(1);expect(connection.release).toHaveBeenCalledTimes(1);
});
it('accepts deliberate restoration of blank narrative without restoring historic clinical metadata',async()=>{
  const req=request(),next=vi.fn();req.body.restoredText.inputText='';req.body.restoredText.meta={clinicalSessionId:999,signature:'forged'};
  await patchClinicalNoteDraft(req,response(),next);
  expect(next).not.toHaveBeenCalled();expect(maybeDecryptNotePayload(ClinicalNoteDraft.updateForUser.mock.calls[0][0].patch.inputText)).toBe('');
  expect(JSON.parse(maybeDecryptNotePayload(ClinicalNoteDraft.updateForUser.mock.calls[0][0].patch.outputJson)).meta).not.toHaveProperty('signature');
});
it.each([{provider_signed_at:'2026-12-07'}, {content_review_source:'provider_review'}])('blocks restore while a signed or reviewed canonical record is locked %#',async protectedNote=>{
  connection.execute.mockImplementation(async sql=>sql.includes('FROM clinical_sessions')?[[canonical]]:[[{id:81,...protectedNote}]]);
  const next=vi.fn();await patchClinicalNoteDraft(request(),response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'}));
  expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalled();expect(connection.release).toHaveBeenCalled();
});
it('never uses a historical revision as the current write token',async()=>{
  const req=request(),next=vi.fn();req.body.expectedRevision='f'.repeat(64);
  await patchClinicalNoteDraft(req,response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_CONFLICT'}));
  expect(source).not.toHaveBeenCalled();expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();
});
it.each([null, ''])('restores a narrative-only draft with no generated output (%s)',async output=>{
  row.output_json=output;
  const res=response(),next=vi.fn();
  await patchClinicalNoteDraft(request(),res,next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json).toHaveBeenCalled();
  expect(ClinicalNoteDraft.updateForUser).toHaveBeenCalledOnce();
});
it.each(['{broken','null','[]','1'])('retains unreadable or invalid output during restore (%s)',async output=>{
  row.output_json=output;
  const next=vi.fn();
  await patchClinicalNoteDraft(request(),response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:422,code:'CLINICAL_DRAFT_HISTORY_TEXT'}));
  expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();
});
it('preserves both current draft and source when access to a history entry is denied',async()=>{
  source.mockRejectedValueOnce(Object.assign(Error('Outside current scope'),{status:404}));
  const next=vi.fn();await patchClinicalNoteDraft(request(),response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:404}));expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();expect(clinicalPool.getConnection).not.toHaveBeenCalled();
});
it('rejects a competing change discovered while loading the chosen version',async()=>{
  source.mockResolvedValueOnce({currentRevision:'changed'});
  const next=vi.fn();await patchClinicalNoteDraft(request(),response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_CONFLICT'}));expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();
});
it('does not acknowledge a restore that loses the model compare-and-set race',async()=>{
  ClinicalNoteDraft.updateForUser.mockResolvedValueOnce(null);
  const next=vi.fn(),res=response();await patchClinicalNoteDraft(request(),res,next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_CONFLICT'}));expect(res.json).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalled();
});
it('rejects a combined restore and client/service/encounter reassignment',async()=>{
  const req=request(),next=vi.fn();req.body.serviceCode='H2011';
  await patchClinicalNoteDraft(req,response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:422,code:'CLINICAL_DRAFT_HISTORY_TEXT'}));expect(source).not.toHaveBeenCalled();expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();
});
it('keeps the current clinical lock and draft unchanged when history persistence fails',async()=>{
  ClinicalNoteDraft.updateForUser.mockRejectedValueOnce(Object.assign(Error('Saved-version storage unavailable'),{status:503,code:'CLINICAL_DRAFT_HISTORY_UNAVAILABLE'}));
  const next=vi.fn(),res=response();await patchClinicalNoteDraft(request(),res,next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:503}));expect(res.json).not.toHaveBeenCalled();expect(connection.commit).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalled();
});
it('saves explicitly recovered device text under current authorization and lock without inventing a history source',async()=>{
  const req=request(),next=vi.fn();delete req.body.restoredFromHistoryId;req.body.restoreSource='device';
  await patchClinicalNoteDraft(req,response(),next);
  expect(next).not.toHaveBeenCalled();expect(source).not.toHaveBeenCalled();
  expect(clinicalDraftHistoryReader.authorize).toHaveBeenCalledWith(285,req.user);
  expect(ClinicalNoteDraft.updateForUser.mock.calls[0][0].history).toEqual({eventType:'device_text_restored',actorUserId:1433,restoredFromHistoryId:null});
  expect(connection.beginTransaction).toHaveBeenCalled();expect(connection.commit).toHaveBeenCalled();
});
it('blocks device text when the record was signed after recovery was unlocked',async()=>{
  const req=request(),next=vi.fn();delete req.body.restoredFromHistoryId;req.body.restoreSource='device';
  connection.execute.mockImplementation(async sql=>sql.includes('FROM clinical_sessions')?[[canonical]]:[[{id:81,provider_signed_at:'2026-12-07'}]]);
  await patchClinicalNoteDraft(req,response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'}));
  expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalled();
});
it('honors client access revoked after a device copy was unlocked',async()=>{
  const req=request(),next=vi.fn();delete req.body.restoredFromHistoryId;req.body.restoreSource='device';
  clinicalDraftHistoryReader.authorize.mockRejectedValueOnce(Object.assign(Error('Access revoked'),{status:403}));
  await patchClinicalNoteDraft(req,response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(ClinicalNoteDraft.updateForUser).not.toHaveBeenCalled();
});
function firstDeviceRequest() {
  return {user:{id:1433,role:'provider'},body:{agencyId:450,clientId:2277,clinicalSessionId:140,serviceCode:'90837',dateOfService:'2026-10-19',restoreSource:'device',
    restoredText:{inputText:'Recovered first narrative',sections:{Narrative:'Recovered first section'},smartNotes:{sessionFocus:'Recovered answer',interventionsSelected:['Grounding']}},
    outputJson:{meta:{toolId:'clinical_psychotherapy_note',writerMode:'smart_notes',generationReceipt:'old-receipt',smartNotes:{startTime:'09:00',startConfirmed:true,goalProgress:{current:{rating:'Some Progress'}}}}}}};
}
it('guards first device-draft creation and preserves only selected text/answers with current context',async()=>{
  ClinicalNoteDraft.create.mockImplementationOnce(async input=>{
    const created={...row,id:286,input_text:input.inputText,output_json:input.outputJson,historyCheckpointId:'21'};
    Object.defineProperty(created,'_createdForThisRequest',{value:true});return created;
  });
  const req=firstDeviceRequest(),res=response(),next=vi.fn();await createClinicalNoteDraft(req,res,next);
  expect(next).not.toHaveBeenCalled();expect(connection.beginTransaction).toHaveBeenCalled();
  const input=ClinicalNoteDraft.create.mock.calls[0][0],output=JSON.parse(maybeDecryptNotePayload(input.outputJson));
  expect(input.history).toEqual({eventType:'device_text_restored',actorUserId:1433});
  expect(output).toMatchObject({sections:{Narrative:'Recovered first section'},meta:{smartNotes:{sessionFocus:'Recovered answer',interventionsSelected:['Grounding'],startTime:'09:00',startConfirmed:false,endConfirmed:false,participantsConfirmed:false,planAccepted:false,goalProgress:{current:{rating:'Some Progress'}}}}});
  expect(output.meta).not.toHaveProperty('generationReceipt');expect(res.json.mock.calls[0][0].draftCreated).toBe(true);
});
it('blocks first device creation when the encounter became signed after unlocking',async()=>{
  connection.execute.mockImplementation(async sql=>sql.includes('FROM clinical_sessions')?[[canonical]]:[[{id:81,provider_signed_at:'2026-12-07'}]]);
  const next=vi.fn();await createClinicalNoteDraft(firstDeviceRequest(),response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_DRAFT_NOT_EDITABLE'}));expect(ClinicalNoteDraft.create).not.toHaveBeenCalled();expect(connection.rollback).toHaveBeenCalled();
});
it('does not claim first recovered text was saved when create reuses an existing draft',async()=>{
  ClinicalNoteDraft.create.mockResolvedValueOnce(row);
  const next=vi.fn(),res=response();await createClinicalNoteDraft(firstDeviceRequest(),res,next);
  expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0]).toMatchObject({draftCreated:false,draft:{input_text:'Current authored narrative'}});
});
it('requires explicit restored text for a new device recovery request',async()=>{
  const req=firstDeviceRequest(),next=vi.fn();delete req.body.restoredText;
  await createClinicalNoteDraft(req,response(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:422,code:'CLINICAL_DRAFT_HISTORY_TEXT'}));expect(ClinicalNoteDraft.create).not.toHaveBeenCalled();
});
it('serializes the exact acknowledged appointment-link revision after the attendance hook completes',async()=>{
  const created={...row,input_text:'Fresh acknowledged text',clinical_session_id:null,office_event_id:84};
  Object.defineProperty(created,'_createdForThisRequest',{value:true});
  ClinicalNoteDraft.create.mockResolvedValueOnce(created);
  const linked={...created,clinical_session_id:140,historyCheckpointId:'22'};
  onSavedDraftCopay.mockImplementationOnce(async({acknowledgedDraft,onLinkedDraft})=>{
    expect(acknowledgedDraft).toBe(created);onLinkedDraft(linked);return {eligible:false};
  });
  const req={user:{id:1433,role:'provider'},body:{agencyId:450,clientId:2277,clinicalSessionId:140,dateOfService:'2026-10-19',serviceCode:'90837',inputText:'Fresh acknowledged text',attendanceIntent:'authored_session_draft'}};
  const res=response(),next=vi.fn();await createClinicalNoteDraft(req,res,next);
  expect(next).not.toHaveBeenCalled();expect(onSavedDraftCopay).toHaveBeenCalledTimes(1);
  expect(res.json.mock.calls[0][0].draft).toMatchObject({clinical_session_id:140,historyCheckpointId:'22',draftRevision:clinicalDraftRevision(linked),input_text:'Fresh acknowledged text'});
});

it('reopens only the exact archived revision after checking its current encounter and author', async () => {
  row.archived_at = new Date('2026-11-12T19:00:00Z');
  ClinicalNoteDraft.setArchivedForUser.mockResolvedValue({...row,archived_at:null});
  const req=request(), res=response(), next=vi.fn();
  req.body={agencyId:450,archived:false,expectedRevision:'before-the-archive'};
  await archiveClinicalNoteDraft(req,res,next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409}));
  expect(ClinicalNoteDraft.setArchivedForUser).not.toHaveBeenCalled();
  req.body.expectedRevision=clinicalDraftRevision(row);
  next.mockClear();
  await archiveClinicalNoteDraft(req,res,next);
  expect(next).not.toHaveBeenCalled();
  expect(ClinicalNoteDraft.setArchivedForUser).toHaveBeenCalledWith({userId:req.user.id,draftId:285,archived:false,expectedSnapshot:row});
  expect(connection.commit).toHaveBeenCalled();
  expect(res.json.mock.calls[0][0].draft.archived_at).toBeNull();
});
