import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {proposeImportedIntakeRepair} from '../importedIntakeDiagnosisRepair.service.js';
vi.mock('../clientPrimaryCoverage.service.js',()=>({clientPrimaryCoverage:async()=>({program:'medicaid'})}));
vi.mock('../reviewedIntakeScope.service.js',async original=>({...await original(),isReviewedIntake:({proof})=>proof==='synthetic-proof'}));
import {readFile} from 'node:fs/promises';
const fixture=vi.hoisted(()=>({db:null,source:null,supervisor:null}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:(...args)=>fixture.db.execute(...args),getConnection:()=>fixture.db.getConnection()}}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../../models/ClientIntakeNoteDraft.model.js',()=>({default:{findForClient:vi.fn(async()=>fixture.source)}}));
vi.mock('../narrivaAccess.service.js',()=>({requireNarrivaClient:vi.fn(async()=>({id:7}))}));
vi.mock('../intakeDraftMutationLock.service.js',()=>({withIntakeDraftMutationLock:async(id,work)=>work()}));
vi.mock('../diagnosisReviewCohort.service.js',async original=>({...await original(),diagnosisReviewCohort:async()=>[{agencyId:2,clientId:7,kind:'intake_confirmed',sourceId:21,key:'2:7:intake_confirmed:21'}]}));
vi.mock('../staffCareEligibility.service.js',()=>({readStaffCareEligibility:async()=>({credential:'LPC',agencyRole:'provider',canProvideCare:true}),requireStaffCareEligibility:vi.fn(async()=>({credential:'LPC',agencyRole:'provider'}))}));
vi.mock('../clinicalNoteSigningToken.service.js',()=>({assertClinicalSigner:vi.fn()}));
vi.mock('../supervisedBillingPolicy.service.js',()=>({resolveNoteDocumentationPolicy:vi.fn(async()=>({supervisorUserId:fixture.supervisor}))}));
vi.mock('../clinicalDiagnosisPolicy.service.js',()=>({validateDiagnosisWrite:vi.fn(async()=>{}),saveDiagnosisReview:vi.fn()}));
import {readClientClinicalContext,saveClientClinicalContext} from '../clientClinicalContext.service.js';
import {getIntakeSectionAmendments,signIntakeSectionAmendment,approveIntakeSectionAmendment} from '../intakeSectionAmendment.service.js';
import {maybeEncryptNotePayload} from '../clinicalNoteCrypto.service.js';
import Rating from '../../models/clinical/ClinicalTreatmentObjectiveRating.model.js';
import {queueSignedObjectiveAchievements,syncTreatmentPlanAchievementTasks} from '../treatmentPlanAchievement.service.js';

describe.skipIf(!process.env.NOTE_CONTEXT_TEST_SOCKET && !process.env.AURICWELL_SIGNING_TEST_MYSQL_URL)('clinical context and intake amendments on isolated MySQL',()=>{
 const scope={agencyId:2,clientId:7,intakeDraftId:21},user={id:12,role:'provider'};
 let admin;const name='note_context_'+randomBytes(6).toString('hex');
 beforeAll(async()=>{
  const socketPath=process.env.NOTE_CONTEXT_TEST_SOCKET;
  let connection;
  if(socketPath?.startsWith('/private/tmp/pt-note-followup-validation/')) connection={socketPath,user:'root'};
  else {
   const url=new URL(process.env.AURICWELL_SIGNING_TEST_MYSQL_URL);
   if(url.hostname!=='127.0.0.1' || !['33316','33319'].includes(url.port) || (url.pathname && url.pathname!=='/'))throw Error('Use the dedicated loopback MySQL fixture.');
   connection={host:url.hostname,port:Number(url.port),user:url.username,password:decodeURIComponent(url.password)};
  }
  admin=await mysql.createConnection(connection);await admin.query('CREATE DATABASE '+name);
  fixture.db=mysql.createPool({...connection,database:name,connectionLimit:4,dateStrings:true});
  for(const file of ['045_current_clinical_context.sql','046_intake_section_amendments.sql','047_client_chart_medications.sql','050_clinical_diagnosis_sets.sql','054_diagnosis_review_workspace.sql']){
   const sql=await readFile(new URL('../../../../database/clinical_migrations/'+file,import.meta.url),'utf8');
   for(const statement of sql.split(';').filter(s=>s.trim()))await fixture.db.query(statement);
  }
  await fixture.db.query(`CREATE TABLE clinical_diagnoses(id BIGINT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id BIGINT,clinical_note_id BIGINT,icd10_code VARCHAR(20),description VARCHAR(500),concern_kind VARCHAR(50),justification TEXT,is_primary INT,is_active INT,created_by_user_id INT,documentation_date DATE,onset_date DATE,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  for(const file of ['028_diagnosis_review_controls.sql','049_diagnosis_recorded_at.sql','056_diagnosis_set_provenance.sql']){
   const sql=await readFile(new URL('../../../../database/clinical_migrations/'+file,import.meta.url),'utf8');
   for(const statement of sql.split(';').filter(s=>s.trim()))await fixture.db.query(statement);
  }
  await fixture.db.query('CREATE TABLE clinical_treatment_plans(id BIGINT PRIMARY KEY,agency_id INT,client_id INT,created_by_user_id INT,status VARCHAR(32))');
  await fixture.db.query('CREATE TABLE clinical_treatment_plan_goals(id BIGINT PRIMARY KEY,treatment_plan_id BIGINT,goal_text TEXT,goal_index INT)');
  await fixture.db.query('CREATE TABLE clinical_treatment_plan_objectives(id BIGINT PRIMARY KEY,goal_id BIGINT,objective_text TEXT,objective_index INT,scale_start INT,scale_target INT,scale_current INT,measurement_method TEXT,scale_direction VARCHAR(12),superseded_at TIMESTAMP NULL)');
  await fixture.db.query(`CREATE TABLE clinical_treatment_objective_ratings(id BIGINT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,objective_id BIGINT,goal_id BIGINT,treatment_plan_id BIGINT,rated_by_user_id INT,scale_value INT,scale_target_at_rating INT,disposition VARCHAR(32),progress_label VARCHAR(32),clinical_note_id BIGINT,draft_id BIGINT,date_of_service DATE,notes TEXT,rater_kind VARCHAR(32),rater_label VARCHAR(120),rated_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6))`);
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,17).toString('base64'));
 });
 afterAll(async()=>{vi.unstubAllEnvs();if(fixture.db)await fixture.db.end();if(admin){await admin.query('DROP DATABASE '+name);await admin.end();}});
 beforeEach(async()=>{
  fixture.supervisor=null;
  for(const table of ['clinical_diagnosis_review_history','clinical_diagnosis_review_lists','clinical_diagnosis_review_drafts','clinical_intake_amendment_heads','clinical_intake_amendment_approvals','clinical_intake_amendments'])await fixture.db.query('TRUNCATE TABLE '+table);
  fixture.source={id:21,status:'final',confirmed_dx_json:JSON.stringify({diagnoses:[{code:'F41.9',isPrimary:true,justification:'Original rationale'}]}),note_body_enc:maybeEncryptNotePayload('Original intake'),note_sections_json_enc:maybeEncryptNotePayload(JSON.stringify([{key:'presenting_problem',label:'Presenting Problem',body:'Original concern'},{key:'history',label:'History',body:'Original history'}]))};
  await fixture.db.query('DELETE FROM clinical_diagnosis_sets');await fixture.db.query('DELETE FROM clinical_client_context');await fixture.db.query('DELETE FROM clinical_diagnoses');
 });
 const input=async (sections,target=scope)=>({sourceHash:(await getIntakeSectionAmendments(user,target)).sourceHash,reason:'Correct the recorded source',attested:true,sections});
 it('restarts only the compared private draft and keeps stale writes invalid across the restart', async () => {
  const {openReview,writeReview}=await import('../diagnosisReview.service.js');
  const key='2:7:intake_confirmed:21';
  const source=await openReview(user,2,key);
  const request={revision:source.revision,sourceHash:source.sourceHash};
  const old=await writeReview(user,2,key,{...request,action:'draft',entries:source.entries,draftVersion:0});
  const other=source.entries.map(r=>({...r,justification:'Fictional second-tab wording'}));
  const newer=await writeReview(user,2,key,{...request,action:'draft',entries:other,...old});
  await expect(writeReview(user,2,key,{...request,action:'restart',...old})).rejects.toMatchObject({status:409});
  expect((await openReview(user,2,key)).draft.after).toEqual(other);
  const reset=await writeReview(user,2,key,{...request,action:'restart',...newer});
  expect(reset.draftVersion).toBeGreaterThan(newer.draftVersion);
  await expect(writeReview(user,2,key,{...request,action:'draft',entries:other,...old})).rejects.toMatchObject({status:409});
  const reopened=await openReview(user,2,key);
  expect(reopened.draft.after).toEqual(source.entries);
  expect(reopened.canonical).toEqual(source.canonical);
  expect(reopened.revision).toBe(source.revision);
  expect(reopened.status).toBe('open');
 });
 it('updates current context atomically and rejects a stale simultaneous editor',async()=>{
  expect(await readClientClinicalContext(scope)).toMatchObject({revision:0,presentingProblem:null,diagnoses:[]});
  const data={revision:0,presentingProblem:'Current concern',diagnoses:[{icd10Code:'F41.9',description:'Synthetic anxiety',justification:'Observed impact',isPrimary:true}]};
  const results=await Promise.allSettled([1,2].map(()=>saveClientClinicalContext({...scope,actorUserId:12,input:data},fixture.db)));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.find(r=>r.status==='rejected').reason.status).toBe(409);
  const current=await readClientClinicalContext(scope);expect(current).toMatchObject({revision:1,presentingProblem:'Current concern'});expect(current.diagnoses).toHaveLength(1);
  await expect(saveClientClinicalContext({...scope,actorUserId:12,input:{...data,revision:0,presentingProblem:'Stale'}},fixture.db)).rejects.toMatchObject({status:409});
  expect((await readClientClinicalContext(scope)).presentingProblem).toBe('Current concern');
 });
 it('signs an encrypted before/after section amendment without rewriting the original source',async()=>{
  const original=structuredClone(fixture.source),changed=[{key:'presenting_problem',body:'Reviewed correction'}];
  const saved=await signIntakeSectionAmendment(user,scope,await input(changed));expect(saved.awaitingSupervisor).toBe(false);
  const current=await getIntakeSectionAmendments(user,scope);expect(current.sections[0].body).toBe('Reviewed correction');expect(current.original[0].body).toBe('Original concern');
  expect(fixture.source).toEqual(original);expect((await readClientClinicalContext(scope)).presentingProblem).toBe('Reviewed correction');
  const [[row]]=await fixture.db.query('SELECT changes_enc FROM clinical_intake_amendments WHERE id=?',[saved.amendmentId]);expect(row.changes_enc).not.toContain('Reviewed correction');
  await expect(fixture.db.query('UPDATE clinical_intake_amendments SET reason=? WHERE id=?',['rewrite',saved.amendmentId])).rejects.toThrow('immutable');
  await expect(fixture.db.query('DELETE FROM clinical_intake_amendment_approvals WHERE amendment_id=?',[saved.amendmentId])).rejects.toThrow('immutable');
 });
 it('preserves pending changes until the responsible supervisor approves the exact hash',async()=>{
  fixture.supervisor=99;
  const scoped={...scope,intakeDraftId:22};fixture.source.id=22;
  const saved=await signIntakeSectionAmendment(user,scoped,await input([{key:'history',body:'Reviewed history'}],scoped));
  const current=await getIntakeSectionAmendments(user,scoped);expect(current.sections[1].body).toBe('Original history');
  await expect(approveIntakeSectionAmendment({id:98},scoped,{amendmentId:saved.amendmentId,contentHash:saved.contentHash,attested:true})).rejects.toMatchObject({status:403});
  await expect(approveIntakeSectionAmendment({id:99},scoped,{amendmentId:saved.amendmentId,contentHash:'stale',attested:true})).rejects.toMatchObject({status:409});
  await approveIntakeSectionAmendment({id:99},scoped,{amendmentId:saved.amendmentId,contentHash:saved.contentHash,attested:true});
  expect((await getIntakeSectionAmendments(user,scoped)).sections[1].body).toBe('Reviewed history');
 });
 it('publishes an approved diagnosis amendment with its own clock and retains the original diagnosis and rationale',async()=>{
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:0,diagnoses:[{icd10Code:'F41.9',description:'Original anxiety',justification:'Original rationale',isPrimary:true}]}},fixture.db);
  const original=structuredClone(fixture.source);
  const saved=await signIntakeSectionAmendment(user,scope,{...await input([]),diagnoses:[{icd10Code:'F41.1',description:'Reviewed anxiety',justification:'Corrected rationale',isPrimary:true}]});
  expect(saved.awaitingSupervisor).toBe(false);
  const current=await readClientClinicalContext(scope);expect(current.diagnoses).toMatchObject([{icd10_code:'F41.1',justification:'Corrected rationale'}]);expect(current.diagnosesRecordedAt).toBeTruthy();
  const [history]=await fixture.db.query('SELECT icd10_code,justification,is_active FROM clinical_diagnoses ORDER BY id');expect(history).toMatchObject([{icd10_code:'F41.9',justification:'Original rationale',is_active:0},{icd10_code:'F41.1',justification:'Corrected rationale',is_active:1}]);
  expect((await getIntakeSectionAmendments(user,scope)).diagnoses).toMatchObject([{icd10Code:'F41.1',justification:'Corrected rationale'}]);expect(fixture.source).toEqual(original);
 });
 it('amends a finalized import with its original first Medicaid Z diagnosis and preserves a newer chart set',async()=>{
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:0,diagnoses:[{icd10Code:'F41.1',justification:'Subsequent clinical assessment',isPrimary:true}]}},fixture.db);
  Object.assign(fixture.source,{agency_id:2,client_id:7,service_code:'H0031',session_context_enc:maybeEncryptNotePayload(JSON.stringify({source:'client_records_import',dateOfService:'2026-11-01'})),confirmed_dx_json:JSON.stringify({diagnoses:[{code:'H0031'},{code:'Z63.5',justification:'Synthetic documented family context'}]})});
  const before=fixture.source.confirmed_dx_json;
  const plan=proposeImportedIntakeRepair({row:fixture.source,source:'confirmed',date:'2026-11-01',program:'medicaid',imported:true});
  expect(plan.disposition).toBe('signed_amendment_required');
  const saved=await signIntakeSectionAmendment(user,scope,{...await input([]),importRepairHash:plan.sourceHash,reviewProof:'synthetic-proof'});
  expect(saved.amendmentId).toBeTruthy();expect(fixture.source.confirmed_dx_json).toBe(before);
  expect((await getIntakeSectionAmendments(user,scope)).diagnoses[0]).toMatchObject({code:'Z63.5',justification:'Synthetic documented family context'});
  expect((await readClientClinicalContext(scope)).diagnoses[0].icd10_code).toBe('F41.1');
 });
 it('keeps pending diagnosis corrections out of the current chart until supervisor approval',async()=>{
  fixture.supervisor=99;
  const saved=await signIntakeSectionAmendment(user,scope,{...await input([]),diagnoses:[{icd10Code:'F41.1',description:'Reviewed anxiety',justification:'Corrected rationale',isPrimary:true}]});
  expect((await getIntakeSectionAmendments(user,scope)).diagnoses[0].code).toBe('F41.9');expect((await readClientClinicalContext(scope)).diagnoses).toEqual([]);
  await approveIntakeSectionAmendment({id:99},scope,{amendmentId:saved.amendmentId,contentHash:saved.contentHash,attested:true});expect((await readClientClinicalContext(scope)).diagnoses[0].icd10_code).toBe('F41.1');
 });
 it.each([null,99])('isolates the six-entry historical review on initial signing and approval (supervisor %s)',async(supervisor)=>{
  fixture.supervisor=supervisor;
  const original=Array.from({length:6},(_,i)=>({code:['F32.1','F41.1','F43.2','F43.2','F32.0','F41.9'][i],description:'Fixture '+(i+1),justification:i===0?'Source wording':'',isPrimary:i===0}));
  fixture.source.confirmed_dx_json=JSON.stringify({diagnoses:original});
  const before=structuredClone(fixture.source);
  const {reviewEntries,reviewedEntries,amendedReviewDiagnoses}=await import('../diagnosisReviewEntries.service.js');
  const all=reviewEntries(original,'intake_confirmed');
  const edits=all.slice(2).map((r,i)=>({...r,copiedFrom:all[0].id,confirmed:true,justification:i===1?'Independent edited wording':'Source wording'}));
  expect(amendedReviewDiagnoses(original,reviewedEntries(edits,all,all,true),'intake_confirmed')).toHaveLength(4);
  await expect(async()=>reviewedEntries(edits,all,all,false)).rejects.toMatchObject({status:403});
  await fixture.db.query('CREATE TABLE IF NOT EXISTS clinical_claims (id INT PRIMARY KEY, agency_id INT, client_id INT, claim_lifecycle VARCHAR(40), diagnosis_codes_json JSON, amount_cents INT, billing_revision INT)');
  await fixture.db.query('CREATE TABLE IF NOT EXISTS clinical_claim_lines (id INT PRIMARY KEY, clinical_claim_id INT, diagnosis_pointers VARCHAR(40), units INT, charge_cents INT)');
  await fixture.db.query("REPLACE INTO clinical_claims VALUES (1,2,7,'draft',JSON_ARRAY('F32.1','F41.1'),10000,2)");
  await fixture.db.query("REPLACE INTO clinical_claim_lines VALUES (1,1,'AB',4,10000)");
  const readPending=async()=>({claim:(await fixture.db.query('SELECT * FROM clinical_claims WHERE agency_id=2 AND client_id=7'))[0],
    line:(await fixture.db.query('SELECT * FROM clinical_claim_lines WHERE clinical_claim_id=1'))[0]});
  const priorClaim=await readPending();
  expect(priorClaim.claim).toHaveLength(1);
  expect(priorClaim.line).toHaveLength(1);
  const priorChart=await readClientClinicalContext(scope);
  const {openReview,writeReview,approveReview}=await import('../diagnosisReview.service.js');
  const key='2:7:intake_confirmed:21';
  const opened=await openReview(user,2,key);
  expect(opened.entries).toHaveLength(6);
  const saved=await writeReview(user,2,key,{action:'save',entries:edits,draftVersion:opened.draftVersion,revision:opened.revision,sourceHash:opened.sourceHash,attested:true,reason:'Reviewed historical fixture only'});
  expect(saved.status).toBe(supervisor?'follow':'done');
  const signed=saved.amendment;
  const [events]=await fixture.db.query('SELECT id, actor_user_id, revision FROM clinical_diagnosis_review_history');
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({actor_user_id:user.id,revision:1});
  await expect(fixture.db.execute('UPDATE clinical_diagnosis_review_history SET revision=2 WHERE id=?',[events[0].id])).rejects.toThrow('immutable');
  if(supervisor){
    expect(signed.awaitingSupervisor).toBe(true);
    expect((await getIntakeSectionAmendments(user,scope)).diagnoses).toHaveLength(6);
    expect(await readClientClinicalContext(scope)).toEqual(priorChart);
    expect(await readPending()).toEqual(priorClaim);
    const supervisorView=await openReview({id:supervisor},2,key);
    expect(supervisorView.status).toBe('follow');
    expect(supervisorView.capabilities.approveAmendment).toBe(true);
    await approveReview({id:supervisor},2,key,{contentHash:supervisorView.pending.contentHash,attested:true});
  }
  const reopened=await getIntakeSectionAmendments(user,scope);
  const reviewReadback=await openReview(user,2,key);
  expect(reviewReadback.status).toBe('done');
  expect(reviewReadback.canonical).toEqual(reviewReadback.entries);
  expect(reviewReadback.entries.map(r=>r.id)).toEqual(edits.map(r=>r.id));
  expect(reopened.diagnoses).toHaveLength(4);
  expect(reopened.diagnoses.map(d=>d.reviewEntryId)).toEqual(['entry-3','entry-4','entry-5','entry-6']);
  expect(reopened.diagnoses.map(d=>d.isPrimary)).toEqual([true,false,false,false]);
  expect(reopened.diagnoses.filter(d=>d.code==='F43.2')).toHaveLength(2);
  expect(reopened.diagnoses.map(d=>d.justification)).toEqual(['Source wording','Independent edited wording','Source wording','Source wording']);
  expect(reopened.diagnoses.every(d=>d.reviewCopiedFrom==='entry-1' && d.reviewCopyConfirmed)).toBe(true);
  expect(await readPending()).toEqual(priorClaim);
  expect(fixture.source).toEqual(before);
  expect(await readClientClinicalContext(scope)).toEqual(priorChart);
 });
 it('retains a prior same-code justification and does not advance diagnostic chronology for a medication edit',async()=>{
  const diagnoses=[{icd10Code:'F41.1',description:'Anxiety',justification:'Earlier rationale',isPrimary:true}];
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:0,diagnoses}},fixture.db);
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:1,diagnoses:[{...diagnoses[0],justification:'Reviewed replacement rationale'}]}},fixture.db);
  const before=await readClientClinicalContext(scope);const [history]=await fixture.db.query('SELECT justification,is_active FROM clinical_diagnoses ORDER BY is_active,id');expect(history).toEqual([{justification:'Earlier rationale',is_active:0},{justification:'Reviewed replacement rationale',is_active:1}]);
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:before.revision,medications:{noneOnFile:true,items:[]}}},fixture.db);
  expect((await readClientClinicalContext(scope)).diagnosesRecordedAt).toBe(before.diagnosesRecordedAt);
 });
 it('rejects unknown sections and stale source hashes with no partial publication',async()=>{
  const scoped={...scope,intakeDraftId:23};const version=await getIntakeSectionAmendments(user,scoped);
  await expect(signIntakeSectionAmendment(user,scoped,{sourceHash:version.sourceHash,reason:'Correction',attested:true,sections:[{key:'invented',body:'text'}]})).rejects.toMatchObject({status:400});
  await expect(signIntakeSectionAmendment(user,scoped,{sourceHash:'stale',reason:'Correction',attested:true,sections:[{key:'history',body:'text'}]})).rejects.toMatchObject({status:409});
  expect((await getIntakeSectionAmendments(user,scoped)).amendments).toEqual([]);expect((await readClientClinicalContext(scope)).revision).toBe(0);
 });
 it('keeps two providers ratings separate and signs only the latest correction for achievement decisions',async()=>{
  await fixture.db.query("INSERT INTO clinical_treatment_plans VALUES(1,2,7,12,'active')");await fixture.db.query("INSERT INTO clinical_treatment_plan_goals VALUES(4,1,'Goal',1)");await fixture.db.query("INSERT INTO clinical_treatment_plan_objectives VALUES(9,4,'Objective',1,4,8,4,'Self report','increase',NULL)");
  const rate=(actor,draft,value)=>Rating.create({agencyId:2,clientId:7,objectiveId:9,goalId:4,treatmentPlanId:1,ratedByUserId:actor,draftId:draft,scaleValue:value,scaleTargetAtRating:8,dateOfService:'2026-12-01'});
  await rate(12,31,8);await rate(13,32,8);await rate(12,31,5);
  expect((await Rating.findLatestForDedupe({objectiveId:9,ratedByUserId:12,draftId:31,dateOfService:'2026-12-01'})).scale_value).toBe(5);
  expect(await Rating.linkToClinicalNote({agencyId:2,clientId:7,clinicalNoteId:41,draftId:31,ratedByUserId:12,dateOfService:'2026-12-01'})).toBe(2);
  const [[other]]=await fixture.db.query('SELECT clinical_note_id FROM clinical_treatment_objective_ratings WHERE rated_by_user_id=13');expect(other.clinical_note_id).toBeNull();
  const displayed=await Rating.listForClinicalNote({agencyId:2,clientId:7,clinicalNoteId:41,dateOfService:'2026-12-01'});expect(displayed).toHaveLength(1);expect(displayed[0].scale_value).toBe(5);
  const tasks=vi.fn();await queueSignedObjectiveAchievements({id:41,agency_id:2,client_id:7,created_by_user_id:12,provider_signed_at:'2026-12-01'},{database:fixture.db,ensureTask:tasks});expect(tasks).not.toHaveBeenCalled();
 });
 it('keeps a follow-up open through unrelated plan edits and closes it after that objective is approved',async()=>{
  await fixture.db.query('CREATE TABLE tasks(id BIGINT PRIMARY KEY,assigned_to_user_id INT,source_ref_type VARCHAR(80),status VARCHAR(20),metadata JSON,completed_at TIMESTAMP NULL)');
  const metadata={agencyId:2,clientId:7,treatmentPlanId:10,goalId:40,objectiveId:90};
  await fixture.db.execute("INSERT INTO tasks VALUES(81,12,'treatment_plan_achievement','pending',?,NULL)",[JSON.stringify(metadata)]);
  await fixture.db.query("INSERT INTO clinical_treatment_plans VALUES(10,2,7,12,'active'),(11,2,7,12,'draft')");
  await fixture.db.query("INSERT INTO clinical_treatment_plan_goals VALUES(40,10,'Coping',1),(41,11,'Coping',1)");
  await fixture.db.query("INSERT INTO clinical_treatment_plan_objectives VALUES(90,40,'Use a coping skill',1,4,8,8,'Self report','increase',NULL),(91,41,'Use a coping skill',1,4,9,8,'Self report','increase',NULL)");
  const status=async()=> (await fixture.db.query('SELECT status FROM tasks WHERE id=81'))[0][0].status;
  await syncTreatmentPlanAchievementTasks(12,{database:fixture.db,clinical:fixture.db});expect(await status()).toBe('pending');
  await fixture.db.query("UPDATE clinical_treatment_plans SET status='active' WHERE id=11");
  await fixture.db.query('UPDATE clinical_treatment_plan_objectives SET scale_target=8 WHERE id=91');
  await syncTreatmentPlanAchievementTasks(12,{database:fixture.db,clinical:fixture.db});expect(await status()).toBe('pending');
  await fixture.db.query('UPDATE clinical_treatment_plan_objectives SET scale_target=9 WHERE id=91');
  await syncTreatmentPlanAchievementTasks(12,{database:fixture.db,clinical:fixture.db});expect(await status()).toBe('completed');
 });

});
