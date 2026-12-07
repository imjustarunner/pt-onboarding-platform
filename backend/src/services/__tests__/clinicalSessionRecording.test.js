import clinicalDb from '../../config/clinicalDatabase.js';
import {beforeEach,describe,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),client:vi.fn(),clinical:vi.fn(),appointment:vi.fn(),scheduled:vi.fn(),recording:vi.fn(),recordingUpdate:vi.fn(),onFile:vi.fn(),guardians:vi.fn(),scope:vi.fn(),care:vi.fn(),clinicalScope:vi.fn(),membership:vi.fn(),privacy:vi.fn(),speech:vi.fn(),summary:vi.fn(),template:vi.fn(),attach:vi.fn(),savePdf:vi.fn(),assign:vi.fn(),begin:vi.fn(),commit:vi.fn(),rollback:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn(async()=>[[]])}}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute,getConnection:async()=>({execute:m.execute,beginTransaction:m.begin,commit:m.commit,rollback:m.rollback,release:()=>{}})}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:m.client}}));
vi.mock('../../models/clinical/ClinicalSession.model.js',()=>({default:{findById:m.clinical}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findById:m.appointment,findByOfficeEventId:m.appointment,listParticipants:m.scheduled}}));
vi.mock('../../models/SessionRecording.model.js',()=>({default:{findByIdForUser:m.recording,findById:m.recording,update:m.recordingUpdate}}));
vi.mock('../../models/SessionRecordingConsent.model.js',()=>({default:{findOnFile:m.onFile,create:async()=>({id:99})}}));
vi.mock('../../models/DocumentTemplate.model.js',()=>({default:{findById:m.template}}));
vi.mock('../../models/ClientGuardian.model.js',()=>({default:{listForClient:m.guardians}}));
vi.mock('../storage.service.js',()=>({default:{readObject:async()=>Buffer.from('pdf')}}));
vi.mock('../taskAssignment.service.js',()=>({default:{assignDocumentTask:m.assign}}));
vi.mock('../narrivaAccess.service.js',()=>({requireNarrivaAgency:m.clinicalScope}));
vi.mock('../staffCareEligibility.service.js',()=>({requireStaffCareEligibility:m.care}));
vi.mock('../guardianClinicalAccess.service.js',()=>({clinicalAccess:m.scope,ageOn:()=>12}));
vi.mock('../../utils/noteAidClientAgency.js',()=>({listClientAgencyMembershipIds:m.membership}));
vi.mock('../clinicalNoteCrypto.service.js',()=>({maybeEncryptNotePayload:s=>'encrypted:'+s,maybeDecryptNotePayload:s=>s?.startsWith('encrypted:')?s.slice(10):s}));
vi.mock('../recordingAgreementDocument.service.js',()=>({documentHash:d=>JSON.stringify(d),validateAgreementSignature:(input,evidence)=>{if(!input.accepted||!input.signatureData)throw Object.assign(new Error('Sign personally'),{status:400});return {image:input.signatureData,...evidence};},saveRecordingAgreementPdf:m.savePdf,renderRecordingAgreement:()=>'<p>Waiver</p>'}));
vi.mock('../phiDocumentAttachment.service.js',()=>({attachSignedPdfToClient:m.attach}));
vi.mock('../sessionAiPrivacy.service.js',()=>({requireSessionPrivacyConfiguration:m.privacy}));
vi.mock('../speechTranscription.service.js',()=>({transcribeLongAudio:m.speech}));
vi.mock('../sessionRecordingSummary.service.js',()=>({summarizeSessionRecording:m.summary}));
import {recordingWindowOpen,affirmativeRecordingStatement,recordVerbalConsent,consentProof,assertRecordingReady,resolveRecordingSession,controlSessionRecording,appendSessionRecordingAudio,signRecordingConsent,assignRecordingConsent,confirmRecordingSession,finishSessionRecording,getAuthorizedRecordingNarrative,assertLegacyClinicalCaptureDisabled} from '../clinicalSessionRecording.service.js';
let row,participants,session,appointment;
const user={id:7,role:'provider'},input={agencyId:2,clientId:10,clinicalSessionId:20,officeEventId:30};
beforeEach(()=>{vi.clearAllMocks();row={id:100,agency_id:2,created_by_user_id:7,client_id:10,clinical_session_id:20,office_event_id:30,session_context_key:'office:30:client:10',status:'recording',capture_paused:0,recording_revision:2,confirmed_revision:2,confirmed_at:'2026-11-06'};session={id:20,agency_id:2,client_id:10,provider_user_id:7,office_event_id:30,appointment_id:40,encounter_status:'scheduled'};appointment={id:40,agencyId:2,providerUserId:7,startAt:new Date(Date.now()-60000),endAt:new Date(Date.now()+60000)};participants=[{id:1,session_recording_id:100,participant_key:'client:10',client_id:10,participant_type:'client',name_encrypted:'encrypted:Client Name',required_signature:1,signed_at:'2026-11-06',document_hash:'hash',signature_encrypted:'encrypted:proof',signed_pdf_path:'waiver.pdf'},{id:2,participant_key:'appointment:2',participant_type:'adult',name_encrypted:'encrypted:Guardian',required_signature:1,signed_at:'2026-11-06',document_hash:'hash2',signature_encrypted:'encrypted:proof2',signed_pdf_path:'waiver2.pdf'}];m.care.mockResolvedValue({});m.clinicalScope.mockResolvedValue({});m.client.mockResolvedValue({id:10,agency_id:2,full_name:'Client Name',date_of_birth:'2014-01-01'});m.clinical.mockImplementation(async()=>session);m.appointment.mockImplementation(async()=>appointment);m.scheduled.mockResolvedValue([{id:1,clientId:10,role:'client'},{id:2,userId:90,displayName:'Guardian',role:'guardian'}]);m.recording.mockImplementation(async()=>row);m.onFile.mockResolvedValue(null);m.membership.mockResolvedValue([2]);m.guardians.mockResolvedValue([{guardian_user_id:90,access_enabled:1,is_active:1,status:'ACTIVE',relationship_type:'guardian',first_name:'Guardian'}]);m.scope.mockResolvedValue({scopes:['clinical_documents'],reviewRequired:false});m.privacy.mockReturnValue('test');m.speech.mockResolvedValue('Provider described coping practice.');m.summary.mockResolvedValue({narrative:'Detailed narrative',topics:[],techniques:[]});m.template.mockResolvedValue({id:8,is_active:1,version:1,document_type:'audio_recording_consent',agency_id:2});m.attach.mockResolvedValue({ok:true});m.savePdf.mockResolvedValue({path:'signed.pdf',hash:'signedhash'});m.execute.mockImplementation(async(sql,args)=>{if(sql.includes('GET_LOCK'))return [[{acquired:1}]];if(sql.includes('JOIN agencies'))return [[{user_id:7,feature_flags:JSON.stringify({narriva:{recording:true}})}]];if(sql.includes('FROM office_events'))return [[{id:30,booked_provider_id:7,client_id:10,office_agency_id:2}]];if(sql.includes('SELECT * FROM session_recordings'))return [[row]];if(sql.includes('FROM session_recording_participants'))return sql.includes('WHERE id=')?[[participants.find(p=>p.id===args[0])]]:[participants];if(sql.includes('SELECT id FROM session_recording_audio_chunks'))return [[]];if(sql.includes('SELECT transcript_encrypted'))return [[{transcript_encrypted:'encrypted:Full source including final risk and plan.'}]];return [{affectedRows:1,insertId:100}];});});
describe('recording window and spoken consent', () => {
  it('allows early arrivals and extended sessions while rejecting invalid times or signed notes', () => {
    const startAt = new Date('2026-11-28T15:00:00Z'),endAt=new Date('2026-11-28T16:00:00Z');
    expect(recordingWindowOpen({startAt,endAt},+startAt-3600000)).toBe(true);
    expect(recordingWindowOpen({startAt,endAt},+endAt+3600000)).toBe(true);
    expect(recordingWindowOpen({startAt,endAt,hasSignedNote:true})).toBe(false);
    expect(recordingWindowOpen({startAt,endAt:startAt})).toBe(false);
  });
  it('allows a consented session to continue past its booked end', async () => {
    appointment.endAt = new Date(Date.now()-1000);
    await expect(controlSessionRecording(user,100,{action:'start'})).resolves.toMatchObject({action:'start'});
    expect(m.speech).not.toHaveBeenCalled();
  });
  it('requires enabled spoken consent and its stored evidence', () => {
    const spoken = {...participants[0], signed_at:null, verbally_consented_at:'2026-11-28'};
    expect(consentProof(spoken)).toBe(false);
    expect(consentProof(spoken,null,true)).toBe(true);
    expect(consentProof({...spoken,signature_encrypted:null},null,true)).toBe(false);
    expect(affirmativeRecordingStatement('I consent to being recorded.')).toBe(true);
    expect(affirmativeRecordingStatement('I do not consent to being recorded.')).toBe(false);
  });
});
describe('spoken authorization evidence', () => {
  function prepareSpoken() {
    const document = {title:'Audio waiver',version:1};
    participants[0] = {
      ...participants[0], document_template_id:8, signed_at:null, signature_encrypted:null,
      document_hash:JSON.stringify(document), document_encrypted:'encrypted:'+JSON.stringify(document)
    };
    row.status = 'setup';
    row.capture_paused = 1;
    const original = m.execute.getMockImplementation();
    m.execute.mockImplementation(async (sql,args) => {
      if (sql.includes('JOIN agencies')) return [[{
        user_id:7,feature_flags:JSON.stringify({narriva:{recording:true,verbalRecordingConsent:true}})
      }]];
      if (sql.includes('SELECT status,capture_paused,recording_revision')) return [[row]];
      return original(sql,args);
    });
    m.speech.mockResolvedValue('I consent to recording this session.');
    return {
      documentHash:participants[0].document_hash,
      spokenPermission:'true',authorityConfirmed:'true',statementConfirmed:'true',signerUserId:'90'
    };
  }
  const audio = {buffer:Buffer.from('synthetic recorded consent'),mimetype:'audio/wav'};
  it('retains the recording, verified guardian, and chart copy without a signature date', async () => {
    await expect(recordVerbalConsent(user,100,1,prepareSpoken(),audio)).resolves.toEqual({recorded:true});
    const [sql,args] = m.execute.mock.calls.find(([query]) => query.includes('SET verbally_consented_at='));
    expect(sql).not.toContain('SET signed_at=');
    expect(args[1]).toContain('"verifiedByUserId":7');
    expect(args[1]).toContain(audio.buffer.toString('base64'));
    expect(args[3]).toBe(90);
    expect(m.attach).toHaveBeenCalledWith(expect.objectContaining({
      clientId:10, auditMetadata:expect.objectContaining({consentMethod:'spoken',participantId:1})
    }));
    expect(m.commit).toHaveBeenCalled();
  });
  it('rejects negative consent without saving any audio evidence', async () => {
    const input = prepareSpoken();
    m.speech.mockResolvedValue('I do not agree to recording this session.');
    await expect(recordVerbalConsent(user,100,1,input,audio)).rejects.toMatchObject({status:400});
    expect(m.savePdf).not.toHaveBeenCalled();
    expect(m.attach).not.toHaveBeenCalled();
  });
  it('requires the chart copy to save before confirming verbal consent', async () => {
    const input = prepareSpoken();
    m.attach.mockResolvedValue({ok:false});
    await expect(recordVerbalConsent(user,100,1,input,audio)).rejects.toMatchObject({status:503});
    expect(m.commit).not.toHaveBeenCalled();
    expect(m.rollback).toHaveBeenCalled();
  });
});
describe('executed consent and session confirmation',()=>{
 it('never accepts a signed flag without actual document evidence',()=>{expect(consentProof({signed_at:'yes'})).toBe(false);expect(consentProof(participants[0])).toBe(true);expect(consentProof({...participants[0],revoked_at:'now'})).toBe(false);});
 it('does not let a revoked reusable waiver authorize a copied participant signature',()=>expect(consentProof({...participants[0],legacy_consent_id:9})).toBe(false));
 it('requires every participant and the exact confirmed revision',()=>{expect(()=>assertRecordingReady(row,[{required_signature:1,consented:false}])).toThrow(/Every/);expect(()=>assertRecordingReady({...row,confirmed_revision:1},[{consented:true}])).toThrow(/Confirm/);expect(()=>assertRecordingReady(row,[{consented:true}])).not.toThrow();});
 it('does not let a current agency role downgrade retain clinical recording access',async()=>{m.clinicalScope.mockRejectedValue(Object.assign(new Error('Clinical workspace access is required'),{status:403}));await expect(resolveRecordingSession(user,input)).rejects.toMatchObject({status:403});expect(m.speech).not.toHaveBeenCalled();});
 it.each([undefined,null,'null','{}',JSON.stringify({narriva:null}),JSON.stringify({narriva:{writing:true}}),JSON.stringify({narriva:{recording:'true'}})])('defaults recording off without an explicit boolean pilot enablement (%s)',async featureFlags=>{const original=m.execute.getMockImplementation();m.execute.mockImplementation(async(sql,args)=>sql.includes('JOIN agencies')?[[{user_id:7,feature_flags:featureFlags}]]:original(sql,args));await expect(resolveRecordingSession(user,input)).rejects.toMatchObject({status:403});expect(m.clinical).not.toHaveBeenCalled();expect(m.speech).not.toHaveBeenCalled();});
 it('enforces the workspace recording kill-switch independently from writing',async()=>{const original=m.execute.getMockImplementation();m.execute.mockImplementation(async(sql,args)=>sql.includes('JOIN agencies')?[[{user_id:7,feature_flags:JSON.stringify({narriva:{writing:true,recording:false}})}]]:original(sql,args));await expect(resolveRecordingSession(user,input)).rejects.toMatchObject({status:403});expect(m.speech).not.toHaveBeenCalled();});
 it('rejects a clinical session belonging to another provider before audio is touched',async()=>{session.provider_user_id=8;await expect(resolveRecordingSession(user,input)).rejects.toMatchObject({status:403});expect(m.speech).not.toHaveBeenCalled();});
 it('rejects a changed appointment client',async()=>{m.scheduled.mockResolvedValue([{id:1,clientId:11}]);await expect(resolveRecordingSession(user,input)).rejects.toMatchObject({status:403});});
 it('derives the extra scheduled guardian as a required recorded adult',async()=>expect((await resolveRecordingSession(user,input)).required).toEqual(expect.arrayContaining([expect.objectContaining({key:'appointment:2',type:'adult'})])));
 it('requires the clinician to confirm all participants, authority and own participation',async()=>{await expect(confirmRecordingSession(user,100,{allParticipantsListed:true})).rejects.toMatchObject({status:400});expect(m.execute.mock.calls.some(([sql])=>sql.includes('confirmed_by_user_id='))).toBe(false);});
 it('cannot mark a session confirmed while a scheduled adult lacks signed proof',async()=>{participants[1].signed_pdf_path=null;await expect(confirmRecordingSession(user,100,{allParticipantsListed:true,consentAuthorityReviewed:true,providerAgreesToRecording:true})).rejects.toThrow(/Every required/);});
});
describe('audio revision and retention boundaries',()=>{
 const audio=()=>({buffer:Buffer.from('audio'),mimetype:'audio/wav'}),body=()=>({revision:2,chunkKey:'unique-chunk-123'});
 it('does not transcribe if one adult has not signed',async()=>{participants[1].signed_at=null;await expect(appendSessionRecordingAudio(user,100,body(),audio())).rejects.toThrow(/Every required/);expect(m.speech).not.toHaveBeenCalled();});
 it('rejects an in-flight chunk after a successful pause revision',async()=>{m.speech.mockImplementation(async()=>{row={...row,capture_paused:1,recording_revision:3};return 'Sensitive words';});await expect(appendSessionRecordingAudio(user,100,body(),audio())).rejects.toThrow(/paused/);expect(m.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT IGNORE INTO session_recording_audio_chunks'))).toBe(false);expect(m.rollback).toHaveBeenCalled();});
 it('rechecks actual appointment ownership after transcription',async()=>{m.speech.mockImplementation(async()=>{appointment.providerUserId=8;return 'Sensitive words';});await expect(appendSessionRecordingAudio(user,100,body(),audio())).rejects.toMatchObject({status:403});expect(m.commit).not.toHaveBeenCalled();});
 it('writes encrypted chunks only while holding the recording lock',async()=>{await appendSessionRecordingAudio(user,100,body(),audio());const calls=m.execute.mock.calls,lock=calls.findIndex(([sql])=>sql.includes('FOR UPDATE')),write=calls.findIndex(([sql])=>sql.startsWith('INSERT IGNORE INTO session_recording_audio_chunks'));expect(lock).toBeLessThan(write);expect(calls[write][1][3]).toMatch(/^encrypted:/);expect(m.commit).toHaveBeenCalled();});
 it('keeps the encrypted source when narrative generation fails',async()=>{m.summary.mockRejectedValue(new Error('Unavailable'));await expect(finishSessionRecording(user,100)).rejects.toThrow('Unavailable');expect(m.execute.mock.calls.some(([sql])=>sql.includes("status='paused'"))).toBe(true);expect(m.execute.mock.calls.some(([sql])=>sql.includes('DELETE')&&sql.includes('chunks'))).toBe(false);});
});
describe('safe finished narrative handoff',()=>{
 it('delivers the full dialogue when requested while preserving summary-only reads for other consumers', async () => {
   Object.assign(row,{status:'completed',summary_text:'encrypted:Summary.',transcript_text:'encrypted:Provider: Consider alternatives.\nClient: They might be reading.'});
   const source = await getAuthorizedRecordingNarrative({user,...input,recordingId:100,source:'transcript'});
   expect(source.narrative).toBe('Provider: Consider alternatives.\nClient: They might be reading.');
   expect(source.source).toBe('transcript');
   expect((await getAuthorizedRecordingNarrative({user,...input,recordingId:100})).narrative).toBe('Summary.');
   expect(m.speech).not.toHaveBeenCalled();
 });
 it('requires current waiver evidence for each participant required by the scheduled encounter', async () => {
   Object.assign(row,{status:'completed',summary_text:'encrypted:Summary.',transcript_text:'encrypted:Synthetic session.'});
   Object.assign(participants[0],{required_signature:0,signed_at:null,signature_encrypted:null,signed_pdf_path:null});
   await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100,source:'transcript'})).rejects.toMatchObject({status:403});
 });
 it('preserves an unavailable or oversized transcript as a distinct source without substituting the summary', async () => {
   Object.assign(row,{status:'completed',summary_text:'encrypted:Summary.'});
   await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100,source:'transcript'})).rejects.toThrow(/unavailable/);
   row.transcript_text='encrypted:'+'x'.repeat(150001);
   await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100,source:'transcript'})).rejects.toMatchObject({status:413});
 });
 it('rechecks recording permissions and participant consent before returning dialogue',async()=>{
   Object.assign(row,{status:'completed',summary_text:'encrypted:Summary.',transcript_text:'encrypted:Full text.'});
   participants[0].revoked_at='2026-12-06';
   await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100,source:'transcript'})).rejects.toMatchObject({status:403});
   participants[0].revoked_at=null;
   const original=m.execute.getMockImplementation();
   m.execute.mockImplementation(async(sql,args)=>sql.includes('JOIN agencies')?[[{user_id:7,feature_flags:JSON.stringify({narriva:{recording:false}})}]]:original(sql,args));
   await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100,source:'transcript'})).rejects.toMatchObject({status:403});
 });
 it('returns only a finished recording for the exact authorized encounter',async()=>{row.status='completed';row.summary_text='encrypted:Clinician review source.';expect(await getAuthorizedRecordingNarrative({user,...input,recordingId:100})).toMatchObject({narrative:'Clinician review source.',recordingId:100});});
 it('retains read-only access to a completed narrative when capture is disabled',async()=>{row.status='completed';row.summary_text='encrypted:Saved clinician source.';const original=m.execute.getMockImplementation();m.execute.mockImplementation(async(sql,args)=>sql.includes('JOIN agencies')?[[{user_id:7,feature_flags:JSON.stringify({narriva:{recording:false}})}]]:original(sql,args));expect(await getAuthorizedRecordingNarrative({user,...input,recordingId:100})).toMatchObject({narrative:'Saved clinician source.',recordingId:100});expect(m.clinicalScope).toHaveBeenCalledWith(user,2);expect(m.clinical).toHaveBeenCalled();expect(m.execute.mock.calls.every(([sql])=>sql.trim().startsWith('SELECT'))).toBe(true);expect(m.speech).not.toHaveBeenCalled();expect(m.summary).not.toHaveBeenCalled();});
 it('still rejects current provider reassignment for a completed capture-off read',async()=>{row.status='completed';row.summary_text='encrypted:Saved source.';session.provider_user_id=8;const original=m.execute.getMockImplementation();m.execute.mockImplementation(async(sql,args)=>sql.includes('JOIN agencies')?[[{user_id:7}]]:original(sql,args));await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100})).rejects.toMatchObject({status:403});});
 it('still rejects fresh actor access revocation for a completed capture-off read',async()=>{row.status='completed';row.summary_text='encrypted:Saved source.';m.clinicalScope.mockRejectedValue(Object.assign(new Error('Access revoked'),{status:403}));await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100})).rejects.toMatchObject({status:403});});
 it('keeps both start and audio chunks disabled despite client read-only flags',async()=>{const original=m.execute.getMockImplementation();m.execute.mockImplementation(async(sql,args)=>sql.includes('JOIN agencies')?[[{user_id:7}]]:original(sql,args));await expect(controlSessionRecording(user,100,{action:'start',readOnly:true,allowDisabledRecording:true})).rejects.toMatchObject({status:403});await expect(appendSessionRecordingAudio(user,100,{revision:2,chunkKey:'valid-chunk-id',readOnly:true,allowDisabledRecording:true},{buffer:Buffer.from('audio'),mimetype:'audio/wav'})).rejects.toMatchObject({status:403});expect(m.execute.mock.calls.every(([sql])=>sql.trim().startsWith('SELECT'))).toBe(true);expect(m.speech).not.toHaveBeenCalled();});
 it('does not return a narrative to another client context',async()=>{row.status='completed';row.summary_text='encrypted:Private source';await expect(getAuthorizedRecordingNarrative({user,...input,clientId:11,recordingId:100})).rejects.toMatchObject({status:403});});
 it('does not return incomplete transcripts as finished narrative',async()=>{await expect(getAuthorizedRecordingNarrative({user,...input,recordingId:100})).rejects.toThrow(/not ready/);});
 it('reuses the completed narrative without rerunning cloud generation',async()=>{row.status='completed';row.summary_text='encrypted:Saved source.';expect((await finishSessionRecording(user,100)).narrative).toBe('Saved source.');expect(m.summary).not.toHaveBeenCalled();});
});
describe('personal in-session signature and portal binding',()=>{
 const prepare=()=>{const document={title:'Audio waiver',version:1};participants[0]={...participants[0],document_hash:JSON.stringify(document),document_encrypted:'encrypted:'+JSON.stringify(document)};return {documentHash:JSON.stringify(document),signerName:'Actual Guardian',signerUserId:90,relationship:'parent',accepted:true,signatureData:'finger-png',presentedByClinician:true,signerPresent:true,authorityConfirmed:true};};
 it('does not substitute a clinician as the client signer',async()=>{const body=prepare();await expect(signRecordingConsent(user,100,1,{...body,signerPresent:false})).rejects.toMatchObject({status:400});expect(m.savePdf).not.toHaveBeenCalled();});
 it('requires a lawful adult signer for the minor client',async()=>{const body=prepare();await expect(signRecordingConsent(user,100,1,{...body,relationship:'self'})).rejects.toThrow(/minor/);});
 it('blocks completion if the executed waiver cannot be stored with client documents',async()=>{m.attach.mockResolvedValue({ok:false});await expect(signRecordingConsent(user,100,1,prepare())).rejects.toMatchObject({status:503});expect(m.execute.mock.calls.some(([sql])=>sql.includes('SET signature_encrypted='))).toBe(false);});
 it('rejects an arbitrary guardian identity even with clinician authority attestation',async()=>{await expect(signRecordingConsent(user,100,1,{...prepare(),signerUserId:777})).rejects.toMatchObject({status:403});expect(m.savePdf).not.toHaveBeenCalled();});
 it('does not let removed guardian clinical access authorize an in-person signature',async()=>{m.scope.mockResolvedValue({scopes:[],reviewRequired:true});await expect(signRecordingConsent(user,100,1,prepare())).rejects.toMatchObject({status:403});expect(m.savePdf).not.toHaveBeenCalled();});
 it('stores the actual signer separately from the presenting provider',async()=>{await signRecordingConsent(user,100,1,prepare());const write=m.execute.mock.calls.find(([sql])=>sql.includes('SET signature_encrypted='));expect(write[1][0]).toContain('presentedByUserId');expect(write[1][0]).toContain('"presentedByUserId":7');expect(write[1][0]).toContain('"name"');});
 it('never assigns a portal consent to an unverified user or provider fallback',async()=>{await expect(assignRecordingConsent(user,100,1,{signerUserId:7})).rejects.toMatchObject({status:403});expect(m.assign).not.toHaveBeenCalled();});
});

describe('retired recorder compatibility guard',()=>{
 it('rejects session-ledger rows on legacy capture endpoints even if their kind is forged',async()=>{await expect(assertLegacyClinicalCaptureDisabled({...row,session_kind:'standalone'})).rejects.toMatchObject({status:409});});
 it('rejects clinical clients on legacy capture even if sessionKind is tutoring',async()=>{m.client.mockResolvedValue({id:10,client_type:'clinical'});await expect(assertLegacyClinicalCaptureDisabled({client_id:10,session_kind:'tutoring'})).rejects.toMatchObject({status:409});});
 it('preserves unrelated nonclinical tutoring capture',async()=>{m.client.mockResolvedValue({id:10,client_type:'learning'});await expect(assertLegacyClinicalCaptureDisabled({client_id:10,session_kind:'tutoring'})).resolves.toBeUndefined();});
});

it('blocks recording a signed session through its office-only access path as well as its clinical session',async()=>{
 row.clinical_session_id=null;clinicalDb.execute.mockResolvedValueOnce([[{id:88}]]);
 await expect(controlSessionRecording(user,100,{action:'start'})).rejects.toMatchObject({status:409});
 expect(clinicalDb.execute).toHaveBeenLastCalledWith(expect.stringContaining('s.office_event_id=?'),[2,10,null,40,30]);expect(m.speech).not.toHaveBeenCalled();
});
