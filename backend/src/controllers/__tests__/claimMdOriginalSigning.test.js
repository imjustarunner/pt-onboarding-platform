import { beforeEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),getConnection:vi.fn(),main:vi.fn(),original:vi.fn(),policy:vi.fn(),copay:vi.fn(),plan:vi.fn(),diagnosisPolicy:vi.fn(),diagnosisReview:vi.fn(),screenSource:vi.fn(),screenSignature:vi.fn(),screenComplete:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.execute,getConnection:m.getConnection}}));
vi.mock('../../config/database.js',()=>({default:{execute:m.main},onTableWrite:vi.fn()}));
vi.mock('../../services/clinicalEligibility.service.js',()=>({default:{ensureAgencyAccess:vi.fn()}}));
vi.mock('../../services/clinicalNoteVersion.service.js',async original=>({...await original(),ensureOriginalRevision:m.original}));
vi.mock('../../services/supervisedBillingPolicy.service.js',async original=>({...await original(),resolveNoteDocumentationPolicy:m.policy}));
vi.mock('../../services/noteAidTermination.service.js',()=>({recordSignedTermination:vi.fn(),validateTermination:vi.fn(),validateTerminationContent:vi.fn()}));
vi.mock('../../services/treatmentPlanEncounterEligibility.service.js',()=>({assertEncounterTreatmentPlanEligibility:m.plan}));
vi.mock('../../services/clinicalDiagnosisPolicy.service.js',async original=>({...await original(),assertClientDiagnosisPolicy:m.diagnosisPolicy,saveDiagnosisReview:m.diagnosisReview}));
vi.mock('../../services/familyLedger/copayAttendance.js',()=>({onSignedNoteCopay:m.copay}));
vi.mock('../../services/h0002ScreeningWorkflow.service.js',async original=>({...await original(),validateCurrentScreeningSourceForSignature:m.screenSource,validateScreeningSignature:m.screenSignature,completeH0002Screening:m.screenComplete}));
vi.mock('../../services/clientPrimaryCoverage.service.js',()=>({clientPrimaryCoverage:vi.fn(async()=>({medicaid:true,reason:''}))}));
vi.mock('../../services/billingReportIngest.service.js',()=>({listBillingEncountersForClient:vi.fn()}));
import {signClinicalNote} from '../medicalBilling.controller.js';
import {clinicalNoteSnapshotHash} from '../../services/clinicalNoteVersion.service.js';
let note,db,events;
const response=()=>({json:vi.fn(),status:vi.fn().mockReturnThis()});
const request=()=>({user:{id:7,role:'provider'},params:{noteId:'444'},headers:{'user-agent':'Synthetic QA'},body:{agencyId:450,signingToken:clinicalNoteSnapshotHash(note,{}),accurateAndComplete:true,contentReviewConfirmed:true}});
beforeEach(()=>{
 vi.resetAllMocks();events=[];
 note={id:444,agency_id:450,client_id:2297,clinical_session_id:null,created_by_user_id:7,provider_signed_at:null,note_type:'TREATMENT_SUMMARY',note_payload:'DEMO QA reviewed summary',is_billable:0,metadata_json:{dateOfService:'2026-11-03'}};
 db={beginTransaction:vi.fn(async()=>events.push('begin')),commit:vi.fn(async()=>events.push('commit')),rollback:vi.fn(async()=>events.push('rollback')),release:vi.fn()};
 db.execute=vi.fn(async(sql,args)=>{
  if(sql.startsWith('SELECT clinical_session_id'))return [[{clinical_session_id:null,agency_id:450}]];
  if(sql.startsWith('SELECT * FROM clinical_notes'))return [[structuredClone(note)]];
  if(sql.includes('SET provider_signed_at')){events.push('provider_signature');Object.assign(note,{provider_signed_at:new Date('2026-11-03T17:00:00Z'),provider_signed_by_user_id:args[1],content_hash:args[2],metadata_json:JSON.parse(args[3])});return [{affectedRows:1}];}
  return [[]];
 });
 m.getConnection.mockResolvedValue(db);m.execute.mockResolvedValue([[]]);m.main.mockResolvedValue([[]]);m.policy.mockResolvedValue({supervisorUserId:null,nonBillableReview:'none',noteTypes:[]});
 m.original.mockImplementation(async input=>{events.push('version_signature_audit');expect(input.db).toBe(db);expect(input.signatureEvent).toBe(true);expect(input.note.provider_signed_at).toBeTruthy();return {id:10,content_hash:'exact-version'};});
});
it('rejects the pre-race token after reading the current draft under its row lock',async()=>{
 const req=request();note.note_payload='DEMO QA changed by racing editor';const next=vi.fn(),res=response();await signClinicalNote(req,res,next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409}));expect(db.execute.mock.calls.some(([sql])=>sql.includes('FOR UPDATE'))).toBe(true);expect(m.original).not.toHaveBeenCalled();expect(db.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);expect(db.rollback).toHaveBeenCalledOnce();expect(db.commit).not.toHaveBeenCalled();expect(db.release).toHaveBeenCalledOnce();
});
it('blocks provider signing when the current locked session has a pending cross-plane service correction',async()=>{
 note.clinical_session_id=10;const original=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.startsWith('SELECT clinical_session_id')?[[{clinical_session_id:10,agency_id:450}]]:sql.startsWith('SELECT * FROM clinical_sessions')?[[{id:10,metadata_json:{serviceCodeChangePending:{id:'pending'}}}]]:original(sql,args));
 const next=vi.fn();await signClinicalNote(request(),response(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'CLINICAL_SERVICE_CHANGE_PENDING'}));
 expect(db.execute.mock.calls.some(([sql])=>sql.includes('FROM clinical_sessions') && sql.includes('FOR UPDATE'))).toBe(true);
 expect(m.original).not.toHaveBeenCalled();expect(events).not.toContain('provider_signature');expect(db.rollback).toHaveBeenCalledOnce();
});
it('refuses a new provider signature for a legacy progress note without an actual session source',async()=>{
 note.clinical_session_id=10;note.note_type='PROGRESS_NOTE';note.metadata_json={serviceCode:'90837'};
 const original=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.startsWith('SELECT clinical_session_id')?[[{clinical_session_id:10,agency_id:450}]]:sql.startsWith('SELECT * FROM clinical_sessions')?[[{id:10,agency_id:450,client_id:2297,provider_user_id:7,service_code:'90837',metadata_json:{source:'note_aid_note_only'}}]]:original(sql,args));
 const next=vi.fn();await signClinicalNote(request(),response(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'NOTE_SESSION_CONTEXT_REQUIRED'}));
 expect(events).not.toContain('provider_signature');expect(m.original).not.toHaveBeenCalled();expect(db.rollback).toHaveBeenCalledOnce();
});
it('does not grant a billing renderer the canonical provider’s progress-note author rights',async()=>{
 note.clinical_session_id=10;note.note_type='PROGRESS_NOTE';note.metadata_json={serviceCode:'90837'};
 const original=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.startsWith('SELECT clinical_session_id')?[[{clinical_session_id:10,agency_id:450}]]:sql.startsWith('SELECT * FROM clinical_sessions')?[[{id:10,appointment_id:84,agency_id:450,client_id:2297,provider_user_id:999,rendering_provider_user_id:7,service_code:'90837'}]]:original(sql,args));
 const next=vi.fn();await signClinicalNote(request(),response(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403,code:'NOTE_SESSION_CONTEXT_REQUIRED'}));
 expect(events).not.toContain('provider_signature');expect(m.original).not.toHaveBeenCalled();
});
it('persists the signature, immutable snapshot and audit together before responding with server time',async()=>{
 const res=response(),next=vi.fn();await signClinicalNote(request(),res,next);expect(next).not.toHaveBeenCalled();expect(events).toEqual(['begin','provider_signature','version_signature_audit','commit']);expect(res.json).toHaveBeenCalledWith(expect.objectContaining({signedAt:note.provider_signed_at,revisionId:10,revisionContentHash:'exact-version'}));expect(note.metadata_json.attestation.medicallyNecessary).toBe(false);
});
it('rolls back the clinical signature if immutable signature/audit persistence fails',async()=>{
 m.original.mockRejectedValue(new Error('Audit unavailable'));const next=vi.fn();await signClinicalNote(request(),response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({message:'Audit unavailable'}));expect(db.rollback).toHaveBeenCalledOnce();expect(db.commit).not.toHaveBeenCalled();
});
it('rolls back and releases an early failed completion gate',async()=>{
 note.metadata_json.interactiveComplexityPending=true;const res=response();await signClinicalNote(request(),res,vi.fn());expect(res.status).toHaveBeenCalledWith(400);expect(db.rollback).toHaveBeenCalledOnce();expect(db.release).toHaveBeenCalledOnce();expect(m.original).not.toHaveBeenCalled();
});
it('rejects nonclinical actors before opening a signing transaction',async()=>{
 const req=request();req.user.role='billing';const next=vi.fn();await signClinicalNote(req,response(),next);expect(next).toHaveBeenCalledWith(expect.objectContaining({status:403}));expect(m.getConnection).not.toHaveBeenCalled();
});

it('signs a progress note with the acknowledged plan and appends the event date to the chart in the signing transaction',async()=>{
 const session={id:10,appointment_id:84,agency_id:450,client_id:2297,provider_user_id:7,service_code:'90837',
   source_timezone:'America/Denver',scheduled_start_at:new Date('2026-11-04T03:30:00Z')};
 const metadata={serviceCode:'90837',locationLabel:'Booked clinic',dateOfService:'2026-11-03',selectedTreatmentPlanId:91,draftId:321,
   structuredChart:{diagnoses:[{icd10_code:'F43.22',justification:'Documented impairment',stressorEventMonth:'2026-10'}]}};
 Object.assign(note,{clinical_session_id:10,note_type:'PROGRESS_NOTE',is_billable:1,metadata_json:metadata});
 const original=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>{
   if(sql.startsWith('SELECT clinical_session_id'))return [[{clinical_session_id:10,agency_id:450}]];
   if(sql.startsWith('SELECT * FROM clinical_sessions'))return [[session]];
   if(sql.includes('FROM clinical_diagnoses d'))return [[{id:63,event_month:null}]];
   return original(sql,args);
 });
 m.plan.mockResolvedValue({eligible:false,exceptionAcknowledged:true,pendingPlanId:91,code:'treatment_plan_pending_supervisor'});
 const req=request();Object.assign(req.body,{signingToken:clinicalNoteSnapshotHash(note,session),
   medicalNecessityAttested:true,acknowledgePlanException:true});
 const next=vi.fn(),res=response();await signClinicalNote(req,res,next);
 expect(next).not.toHaveBeenCalled();
 expect(m.plan).toHaveBeenCalledWith(expect.objectContaining({referencePlanId:91,acknowledgePlanException:true}));
 expect(m.diagnosisPolicy).toHaveBeenCalledWith(expect.objectContaining({progressSignature:true}));
 expect(m.diagnosisReview).toHaveBeenCalledWith(expect.objectContaining({diagnosisId:63,actorUserId:7,
   input:expect.objectContaining({stressorEventMonth:'2026-10'})}),db);
 expect(note.metadata_json).toMatchObject({treatmentPlanId:91,treatmentPlanException:{planId:91,acknowledgedByUserId:7}});
 expect(m.execute).toHaveBeenCalledWith(expect.stringContaining('SET clinical_note_id'),expect.arrayContaining([444,450,2297,7,321]));
 expect(db.commit).toHaveBeenCalledOnce();
});

function datedProgressNote(documentedDate, sessionFields = {}) {
  const session = {
    id: 10, appointment_id: 84, agency_id: 450, client_id: 2297, provider_user_id: 7,
    service_code: '90837', source_timezone: 'America/Denver',
    scheduled_start_at: new Date('2026-11-04T03:30:00Z'), metadata_json: {locationLabel:'Booked office'}, ...sessionFields
  };
  Object.assign(note, {
    clinical_session_id: session.id, note_type: 'PROGRESS_NOTE', is_billable: 1,
    metadata_json: { serviceCode: session.service_code, dateOfService: documentedDate }
  });
  const execute = db.execute.getMockImplementation();
  db.execute.mockImplementation(async (sql, args) => {
    if (sql.startsWith('SELECT clinical_session_id')) return [[{ clinical_session_id: session.id, agency_id: session.agency_id }]];
    if (sql.startsWith('SELECT * FROM clinical_sessions')) return [[session]];
    return execute(sql, args);
  });
  m.plan.mockResolvedValue({ eligible: true, planId: 91 });
  const req = request();
  Object.assign(req.body, { signingToken: clinicalNoteSnapshotHash(note, session), medicalNecessityAttested: true });
  return req;
}

it('rolls back a new signature for a conflicting note date even with a current snapshot token', async () => {
  const req = datedProgressNote('2026-11-04');
  const next = vi.fn();
  await signClinicalNote(req, response(), next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 409, message: expect.stringMatching(/date/i) }));
  expect(db.rollback).toHaveBeenCalledOnce();
  expect(db.commit).not.toHaveBeenCalled();
  expect(m.plan).not.toHaveBeenCalled();
  expect(m.original).not.toHaveBeenCalled();
  expect(events).not.toContain('provider_signature');
});

it('freezes the encounter-local service day in the new signed version when an older note omits it', async () => {
  const req = datedProgressNote(undefined, { metadata_json: { serviceDate: '2026-11-04', locationLabel:'Booked office' } });
  const next = vi.fn();
  await signClinicalNote(req, response(), next);
  expect(next).not.toHaveBeenCalled();
  expect(m.plan).toHaveBeenCalledWith(expect.objectContaining({ dateOfService: '2026-11-03' }));
  expect(m.original.mock.calls[0][0].note.metadata_json.dateOfService).toBe('2026-11-03');
  expect(db.commit).toHaveBeenCalledOnce();
});

function screeningRequest() {
 const session={id:10,agency_id:450,client_id:2297,provider_user_id:7,service_code:'H0002',source_timezone:'America/Denver',metadata_json:{source:'h0002_digital_screening'}};
 Object.assign(note,{clinical_session_id:10,note_type:'SCREENING',metadata_json:{source:'h0002_digital_screening',serviceCode:'H0002',screeningTaskId:88,dateOfService:'2026-11-03',
  structuredChart:{durationMinutes:10,startTime:'10:00',endTime:'10:10',locationLabel:'Office',placeOfService:'11',participants:'Guardian: Synthetic',patientPresent:false}}});
 const original=db.execute.getMockImplementation();
 db.execute.mockImplementation(async(sql,args)=>sql.startsWith('SELECT clinical_session_id')?[[{clinical_session_id:10,agency_id:450}]]:sql.startsWith('SELECT * FROM clinical_sessions')?[[session]]:original(sql,args));
 const req=request();Object.assign(req.body,{signingToken:clinicalNoteSnapshotHash(note,session),medicalNecessityAttested:true});return req;
}
it.each(['The enrollment source changed.','Verify this client’s enrollment source before signing.'])('checks H0002 source freshness before signature, version, completion or billing mutation: %s',async message=>{
 const req=screeningRequest();m.screenSource.mockRejectedValue(Object.assign(new Error(message),{status:409}));
 const next=vi.fn();await signClinicalNote(req,response(),next);
 expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,message}));expect(m.screenSource).toHaveBeenCalledOnce();
 expect(db.execute.mock.calls.some(([sql])=>/^(UPDATE|INSERT|DELETE)/.test(sql))).toBe(false);
 expect(m.original).not.toHaveBeenCalled();expect(m.screenComplete).not.toHaveBeenCalled();expect(m.copay).not.toHaveBeenCalled();
 expect(db.rollback).toHaveBeenCalledOnce();expect(db.commit).not.toHaveBeenCalled();
});
it('preserves an unchanged, verified H0002 source through the real signing handler',async()=>{
 const req=screeningRequest();m.screenSource.mockImplementation(async()=>events.push('source_verified'));
 const next=vi.fn();await signClinicalNote(req,response(),next);
 expect(next).not.toHaveBeenCalled();expect(m.screenSource).toHaveBeenCalledOnce();expect(m.screenSignature).toHaveBeenCalledOnce();
 expect(events.indexOf('source_verified')).toBeLessThan(events.indexOf('provider_signature'));
 expect(db.commit).toHaveBeenCalledOnce();
});

it('rejects a billing code without a documented service site before writing any signature', async () => {
  const req = datedProgressNote('2026-11-03', {metadata_json:{},place_of_service:'11'});
  req.body.locationLabel = 'Location supplied only on the signature request';
  const next = vi.fn();
  await signClinicalNote(req, response(), next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({status:409,code:'location'}));
  expect(db.rollback).toHaveBeenCalledOnce();
  expect(m.original).not.toHaveBeenCalled();
  expect(db.execute.mock.calls.some(([sql]) => /^(UPDATE|INSERT|DELETE)/.test(sql))).toBe(false);
});

it('binds an approved intake date acknowledgment to the actual signer and signed revision',async()=>{
 const session={id:10,appointment_id:84,agency_id:450,client_id:2297,provider_user_id:7,service_code:'90791',
   source_timezone:'America/Denver',scheduled_start_at:new Date('2026-12-09T20:00:00Z')};
 const metadata={serviceCode:'90791',dateOfService:'2026-12-09',locationLabel:'Synthetic clinic',
   attestation:{unknownIntakeEvent:{acknowledgedByUserId:77}},structuredChart:{diagnoses:[{icd10_code:'F43.22',justification:'Synthetic rationale'}]}};
 Object.assign(note,{clinical_session_id:10,note_type:'INTAKE',is_billable:1,metadata_json:metadata});
 const execute=db.execute.getMockImplementation();
 db.execute.mockImplementation((sql,args)=>sql.startsWith('SELECT clinical_session_id') ? [[{clinical_session_id:10,agency_id:450}]] :
   sql.startsWith('SELECT * FROM clinical_sessions') ? [[session]] : execute(sql,args));
 m.diagnosisPolicy.mockResolvedValue({acknowledgedCodes:['F43.22']});
 const req=request();Object.assign(req.body,{medicalNecessityAttested:true,acknowledgedEventMonths:['F43.22'],signingToken:clinicalNoteSnapshotHash(note,session)});
 const next=vi.fn();await signClinicalNote(req,response(),next);
 expect(next).not.toHaveBeenCalled();
 expect(m.diagnosisPolicy).toHaveBeenCalledWith(expect.objectContaining({intakeAcknowledgedCodes:['F43.22']}));
 expect(note.metadata_json.attestation.unknownIntakeEvent).toEqual({codes:['F43.22'],acknowledgedByUserId:7,acknowledgedAt:note.metadata_json.attestation.attestedAt});
 expect(Date.parse(note.metadata_json.attestation.attestedAt)).toBeGreaterThan(0);
 expect(events).toContain('version_signature_audit');
});
