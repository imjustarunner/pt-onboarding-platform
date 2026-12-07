import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const fixture=vi.hoisted(()=>({db:null,source:null,supervisor:null}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:(...args)=>fixture.db.execute(...args),getConnection:()=>fixture.db.getConnection()}}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()},onTableWrite:vi.fn()}));
vi.mock('../../models/ClientIntakeNoteDraft.model.js',()=>({default:{findForClient:vi.fn(async()=>fixture.source)}}));
vi.mock('../narrivaAccess.service.js',()=>({requireNarrivaClient:vi.fn(async()=>({id:7}))}));
vi.mock('../staffCareEligibility.service.js',()=>({requireStaffCareEligibility:vi.fn(async()=>({credential:'LPC',agencyRole:'provider'}))}));
vi.mock('../clinicalNoteSigningToken.service.js',()=>({assertClinicalSigner:vi.fn()}));
vi.mock('../supervisedBillingPolicy.service.js',()=>({resolveNoteDocumentationPolicy:vi.fn(async()=>({supervisorUserId:fixture.supervisor}))}));
vi.mock('../clinicalDiagnosisPolicy.service.js',()=>({validateDiagnosisWrite:vi.fn(async()=>{}),saveDiagnosisReview:vi.fn()}));
import {readClientClinicalContext,saveClientClinicalContext} from '../clientClinicalContext.service.js';
import {getIntakeSectionAmendments,signIntakeSectionAmendment,approveIntakeSectionAmendment} from '../intakeSectionAmendment.service.js';
import {maybeEncryptNotePayload} from '../clinicalNoteCrypto.service.js';
import Rating from '../../models/clinical/ClinicalTreatmentObjectiveRating.model.js';
import {queueSignedObjectiveAchievements,syncTreatmentPlanAchievementTasks} from '../treatmentPlanAchievement.service.js';

describe.skipIf(!process.env.NOTE_CONTEXT_TEST_SOCKET && process.env.FALLBACK_SYNTHETIC_MYSQL_PORT!=='33326')('clinical context and intake amendments on isolated MySQL',()=>{
 const scope={agencyId:2,clientId:7,intakeDraftId:21},user={id:12,role:'provider'};
 let admin;const name='note_context_'+randomBytes(6).toString('hex');
 beforeAll(async()=>{
  const socketPath=process.env.NOTE_CONTEXT_TEST_SOCKET;
  const options=socketPath?.startsWith('/private/tmp/pt-note-followup-validation/') ? {socketPath,user:'root'} :
    process.env.CI==='true' && process.env.FALLBACK_SYNTHETIC_MYSQL_PORT==='33326' ? {host:'127.0.0.1',port:33326,user:'root'} : null;
  if(!options)throw new Error('Use the isolated synthetic test socket or dedicated CI fixture.');
  admin=await mysql.createConnection(options);await admin.query('CREATE DATABASE '+name);
  fixture.db=mysql.createPool({...options,database:name,connectionLimit:4,dateStrings:true});
  for(const file of ['045_current_clinical_context.sql','046_intake_section_amendments.sql','047_client_chart_medications.sql']){
   const sql=await readFile(new URL('../../../../database/clinical_migrations/'+file,import.meta.url),'utf8');
   for(const statement of sql.split(';').filter(s=>s.trim()))await fixture.db.query(statement);
  }
  await fixture.db.query(`CREATE TABLE clinical_diagnoses(id BIGINT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,clinical_session_id BIGINT,clinical_note_id BIGINT,icd10_code VARCHAR(20),description VARCHAR(500),concern_kind VARCHAR(50),justification TEXT,is_primary INT,is_active INT,created_by_user_id INT,documentation_date DATE,onset_date DATE,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`);
  const chronology=await readFile(new URL('../../../../database/clinical_migrations/049_diagnosis_recorded_at.sql',import.meta.url),'utf8');
  for(const statement of chronology.split(';').filter(s=>s.trim()))await fixture.db.query(statement);
  await fixture.db.query('CREATE TABLE clinical_treatment_plans(id BIGINT PRIMARY KEY,agency_id INT,client_id INT,created_by_user_id INT,status VARCHAR(32))');
  await fixture.db.query('CREATE TABLE clinical_treatment_plan_goals(id BIGINT PRIMARY KEY,treatment_plan_id BIGINT,goal_text TEXT,goal_index INT)');
  await fixture.db.query('CREATE TABLE clinical_treatment_plan_objectives(id BIGINT PRIMARY KEY,goal_id BIGINT,objective_text TEXT,objective_index INT,scale_start INT,scale_target INT,scale_current INT,measurement_method TEXT,scale_direction VARCHAR(12),superseded_at TIMESTAMP NULL)');
  await fixture.db.query(`CREATE TABLE clinical_treatment_objective_ratings(id BIGINT AUTO_INCREMENT PRIMARY KEY,agency_id INT,client_id INT,objective_id BIGINT,goal_id BIGINT,treatment_plan_id BIGINT,rated_by_user_id INT,scale_value INT,scale_target_at_rating INT,disposition VARCHAR(32),progress_label VARCHAR(32),clinical_note_id BIGINT,draft_id BIGINT,date_of_service DATE,notes TEXT,rater_kind VARCHAR(32),rater_label VARCHAR(120),rated_at TIMESTAMP(6) DEFAULT CURRENT_TIMESTAMP(6))`);
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,17).toString('base64'));
 });
 afterAll(async()=>{vi.unstubAllEnvs();if(fixture.db)await fixture.db.end();if(admin){await admin.query('DROP DATABASE '+name);await admin.end();}});
 beforeEach(async()=>{
  fixture.supervisor=null;
  for(const table of ['clinical_intake_amendment_heads','clinical_intake_amendment_approvals','clinical_intake_amendments'])await fixture.db.query('TRUNCATE TABLE '+table);
  fixture.source={id:21,status:'final',confirmed_dx_json:JSON.stringify({diagnoses:[{code:'F41.9',isPrimary:true,justification:'Original rationale'}]}),note_body_enc:maybeEncryptNotePayload('Original intake'),note_sections_json_enc:maybeEncryptNotePayload(JSON.stringify([{key:'presenting_problem',label:'Presenting Problem',body:'Original concern'},{key:'history',label:'History',body:'Original history'}]))};
  await fixture.db.query('DELETE FROM clinical_client_context');await fixture.db.query('DELETE FROM clinical_diagnoses');
 });
 const input=async (sections,target=scope)=>({sourceHash:(await getIntakeSectionAmendments(user,target)).sourceHash,reason:'Correct the recorded source',attested:true,sections});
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
 it('keeps pending diagnosis corrections out of the current chart until supervisor approval',async()=>{
  fixture.supervisor=99;
  const saved=await signIntakeSectionAmendment(user,scope,{...await input([]),diagnoses:[{icd10Code:'F41.1',description:'Reviewed anxiety',justification:'Corrected rationale',isPrimary:true}]});
  expect((await getIntakeSectionAmendments(user,scope)).diagnoses[0].code).toBe('F41.9');expect((await readClientClinicalContext(scope)).diagnoses).toEqual([]);
  await approveIntakeSectionAmendment({id:99},scope,{amendmentId:saved.amendmentId,contentHash:saved.contentHash,attested:true});expect((await readClientClinicalContext(scope)).diagnoses[0].icd10_code).toBe('F41.1');
 });
 it('retains a prior same-code justification and does not advance diagnostic chronology for a medication edit',async()=>{
  const diagnoses=[{icd10Code:'F41.1',description:'Anxiety',justification:'Earlier rationale',isPrimary:true}];
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:0,diagnoses}},fixture.db);
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:1,diagnoses:[{...diagnoses[0],justification:'Reviewed replacement rationale'}]}},fixture.db);
  const before=await readClientClinicalContext(scope);const [history]=await fixture.db.query('SELECT justification,is_active FROM clinical_diagnoses ORDER BY is_active,id');expect(history).toEqual([{justification:'Earlier rationale',is_active:0},{justification:'Reviewed replacement rationale',is_active:1}]);
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:before.revision,medications:{noneOnFile:true,items:[]}}},fixture.db);
  expect((await readClientClinicalContext(scope)).diagnosesRecordedAt).toBe(before.diagnosesRecordedAt);
 });
 it('preserves the newer active chart when approving a previously persisted historical-only amendment',async()=>{
  const newer={icd10Code:'F41.9',description:'Current synthetic assessment',justification:'Current reasoning',isPrimary:true};
  await saveClientClinicalContext({...scope,actorUserId:12,input:{revision:0,diagnoses:[newer]}},fixture.db);
  const priorChart=await readClientClinicalContext(scope),original=structuredClone(fixture.source);
  const historical=[{icd10Code:'F43.21',description:'Historical one',justification:'Retain original rationale',isPrimary:true},
    {icd10Code:'Z63.5',description:'Historical two',justification:'Retain second rationale',isPrimary:false}];
  const changes=[{key:'__diagnoses',label:'Confirmed diagnoses and justification',before:fixture.source.confirmed_dx_json,
    after:JSON.stringify(historical),effect:'historical_intake_only',requiresClinicalReview:false}];
  const encrypted=maybeEncryptNotePayload(JSON.stringify(changes));
  const hash='b'.repeat(64);
  const [amendment]=await fixture.db.execute('INSERT INTO clinical_intake_amendments(agency_id,client_id,intake_draft_id,author_user_id,supervisor_user_id,reason,changes_enc,content_hash) VALUES(2,7,21,12,99,?,?,?)',['Synthetic historical amendment',encrypted,hash]);
  await fixture.db.execute('INSERT INTO clinical_intake_amendment_heads(agency_id,intake_draft_id,pending_id) VALUES(2,21,?)',[amendment.insertId]);
  fixture.supervisor=99;
  await approveIntakeSectionAmendment({id:99},scope,{amendmentId:amendment.insertId,contentHash:hash,attested:true});
  const current=await readClientClinicalContext(scope);
  expect(current.diagnoses.map(d=>[d.icd10_code,d.justification])).toEqual(priorChart.diagnoses.map(d=>[d.icd10_code,d.justification]));
  expect(current.revision).toBe(priorChart.revision);expect(current.diagnosesRecordedAt).toBe(priorChart.diagnosesRecordedAt);
  const effective=await getIntakeSectionAmendments(user,scope);
  expect(effective.diagnoses.map(d=>[d.code,d.justification])).toEqual(historical.map(d=>[d.icd10Code,d.justification]));
  expect(fixture.source).toEqual(original);
  const [[saved]]=await fixture.db.execute('SELECT * FROM clinical_intake_amendments WHERE id=?',[amendment.insertId]);
  expect(saved).toMatchObject({author_user_id:12,supervisor_user_id:99,changes_enc:encrypted,content_hash:hash});
  const [[approval]]=await fixture.db.execute('SELECT * FROM clinical_intake_amendment_approvals WHERE amendment_id=?',[amendment.insertId]);
  expect(approval).toMatchObject({actor_user_id:99,content_hash:hash});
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
