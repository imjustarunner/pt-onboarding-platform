import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import mysql from 'mysql2/promise';
const fixture=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{getConnection:()=>fixture.db.getConnection()},onTableWrite:vi.fn()}));
vi.mock('../intakeSectionAmendment.service.js',()=>({readIntakeAmendments:async()=>({amendments:[],sourceHash:'fixture'})}));
vi.mock('../clientPrimaryCoverage.service.js',()=>({clientPrimaryCoverage:async()=>({program:'medicaid'})}));
import {executeReviewedIntake,verifyReviewedIntake} from '../reviewedIntakeRepairExecution.service.js';
import {maybeDecryptNotePayload,maybeEncryptNotePayload} from '../clinicalNoteCrypto.service.js';
import {reviewedIntakeRequest} from '../reviewedIntakeScope.service.js';
const urlText=process.env.AURICWELL_SIGNING_TEST_MYSQL_URL;
describe.skipIf(!urlText)('reviewed historical correction on disposable MySQL',()=>{
  const actor={kind:'google_service_account',subject:'80123',email:'test@fixture.iam.gserviceaccount.com',userId:null};
  const scope={agencyId:2,clientId:5,draftId:7,source:'confirmed',actor};
  const original={diagnoses:[{code:'H0031'},{code:'F41.9',justification:'Synthetic original reason one'},{code:'Z63.5',justification:'Synthetic second reason'}]};
  const context={source:'client_records_import',dateOfService:'2026-11-01'};
  const schema='reviewed_intakes_'+randomBytes(8).toString('hex');
  let admin;
  beforeAll(async()=>{
    const url=new URL(urlText);
    if(url.hostname!=='127.0.0.1' || !['33316','33319',...(process.env.CI==='true'?['33326']:[])].includes(url.port) || url.pathname && url.pathname!=='/') throw Error('Dedicated loopback MySQL fixture required.');
    const settings={host:url.hostname,port:Number(url.port),user:url.username,password:decodeURIComponent(url.password)};
    admin=await mysql.createConnection(settings);
    await admin.query('CREATE DATABASE '+schema);
    fixture.db=mysql.createPool({...settings,database:schema,connectionLimit:5,timezone:'Z'});
    await fixture.db.query('CREATE TABLE users(id INT PRIMARY KEY)');
    await fixture.db.query('CREATE TABLE agencies(id INT PRIMARY KEY)');
    await fixture.db.query('INSERT INTO agencies VALUES (2),(4)');
    for(const filename of ['1257_client_intake_note_drafts.sql','053_create_user_activity_log.sql','738_user_activity_log_action_type_varchar.sql','1456_security_evidence.sql']){
      const sql=await readFile(new URL('../../../../database/migrations/'+filename,import.meta.url),'utf8');
      for(const statement of sql.replace(/^\s*--.*$/gm,'').split(';').filter(s=>s.trim()))await fixture.db.query(statement);
    }
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,51).toString('base64'));
  });
  afterAll(async()=>{vi.unstubAllEnvs();if(fixture.db)await fixture.db.end();if(admin){await admin.query('DROP DATABASE '+schema);await admin.end();}});
  beforeEach(async()=>{
    await fixture.db.query('DELETE FROM user_activity_log');
    await fixture.db.query('DELETE FROM client_intake_note_drafts');
    await fixture.db.execute("INSERT INTO client_intake_note_drafts(id,agency_id,client_id,provider_user_id,service_code,tool_id,status,diagnosis_action,confirmed_dx_json,suggested_dx_json,scrubbed_input_enc,note_body_enc,session_context_enc) VALUES (7,2,5,17,'H0031','synthetic','ready','confirmed',?,?,?, ?,?)",
      [JSON.stringify(original),'{"code":"H0031"}',maybeEncryptNotePayload('Source'),maybeEncryptNotePayload('Separate original note'),maybeEncryptNotePayload(JSON.stringify(context))]);
  });
  const row=async()=> (await fixture.db.execute('SELECT * FROM client_intake_note_drafts WHERE id=7'))[0][0];
  it('commits only the historical list, reads back all survivors, and preserves the real actor and encrypted before/after',async()=>{
    const before=await row();
    const preview=await executeReviewedIntake(scope);
    expect(preview).toMatchObject({disposition:'draft_correction',downstream:{submittedClaimAssociation:'no_direct_intake_draft_link'}});
    const request={...scope,sourceHash:preview.sourceHash,apply:true};
    const apply=await executeReviewedIntake(request);
    expect(apply.disposition).toBe('draft_corrected');
    const saved=await row();
    expect(JSON.parse(saved.confirmed_dx_json).diagnoses).toEqual(original.diagnoses.slice(1));
    expect(saved.note_body_enc).toBe(before.note_body_enc);
    expect(saved.suggested_dx_json).toBe(before.suggested_dx_json);
    expect(saved.diagnosis_action).toBe(before.diagnosis_action);
    const [[audit]]=await fixture.db.execute('SELECT * FROM user_activity_log WHERE id=?',[apply.auditId]);
    expect(audit.user_id).toBeNull();
    expect(audit.metadata).toMatchObject({actor,ownerRequest:reviewedIntakeRequest,sourceHash:preview.sourceHash});
    expect(JSON.stringify(audit.metadata)).not.toContain('Synthetic original reason');
    expect(JSON.parse(audit.metadata.beforeAfterEncrypted)).toMatchObject({_enc:true,iv:expect.any(String),tag:expect.any(String),ciphertext:expect.any(String)});
    const protectedValues=JSON.parse(maybeDecryptNotePayload(audit.metadata.beforeAfterEncrypted));
    expect(protectedValues.before).toBe(before.confirmed_dx_json);
    expect(protectedValues.after).toBe(saved.confirmed_dx_json);
    expect(await verifyReviewedIntake(request)).toMatchObject({disposition:'persisted',auditId:apply.auditId});
    await expect(executeReviewedIntake(request)).rejects.toMatchObject({status:409});
    expect((await fixture.db.query('SELECT COUNT(*) AS n FROM user_activity_log'))[0][0].n).toBe(1);
    const [[immutable]]=await fixture.db.execute('SELECT user_id,actor_role,actor_email,details FROM security_evidence WHERE event_id=?',[apply.evidenceId]);
    expect(immutable).toMatchObject({user_id:null,actor_role:actor.kind,actor_email:actor.email});
    expect(immutable.details.beforeAfterEncrypted).toBe(audit.metadata.beforeAfterEncrypted);
    await expect(fixture.db.execute("UPDATE security_evidence SET actor_email=? WHERE event_id=?",['test',apply.evidenceId])).rejects.toThrow('append-only');
    expect((await verifyReviewedIntake({...request,actor:{...actor,subject:'another'}})).disposition).toBe('unverified_receipt');
    await fixture.db.query("UPDATE client_intake_note_drafts SET confirmed_dx_json='[]' WHERE id=7");
    expect((await verifyReviewedIntake(request)).disposition).toBe('record_changed_after_correction');
  });
  it('removes a lone invalid code, leaves the draft unconfirmed and verifies the clinical review flag',async()=>{
    await fixture.db.execute('UPDATE client_intake_note_drafts SET confirmed_dx_json=? WHERE id=7',[JSON.stringify({code:'90791'})]);
    const {sourceHash}=await executeReviewedIntake(scope);
    const saved=await executeReviewedIntake({...scope,apply:true,sourceHash});
    expect(saved).toMatchObject({disposition:'draft_corrected',requiresClinicalReview:true});
    expect(await row()).toMatchObject({diagnosis_action:null,status:'diagnosis_pending'});
    expect(JSON.parse((await row()).confirmed_dx_json)).toEqual({diagnoses:[],importedDiagnosisReviewRequired:true});
    expect(await verifyReviewedIntake({...scope,sourceHash})).toMatchObject({disposition:'persisted',requiresClinicalReview:true});
  });
  it('rolls back without a correction or receipt when the required encryption key is absent',async()=>{
    await fixture.db.execute('UPDATE client_intake_note_drafts SET session_context_enc=? WHERE id=7',[JSON.stringify(context)]);
    const {sourceHash}=await executeReviewedIntake(scope);
    const prior=await row();
    const [[count]]=await fixture.db.query('SELECT COUNT(*) AS n FROM security_evidence');
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64','');
    try {
      await expect(executeReviewedIntake({...scope,apply:true,sourceHash})).rejects.toThrow('encryption key not configured');
      expect((await row()).confirmed_dx_json).toBe(prior.confirmed_dx_json);
      expect((await fixture.db.query('SELECT COUNT(*) AS n FROM security_evidence'))[0][0].n).toBe(count.n);
      expect((await fixture.db.query('SELECT COUNT(*) AS n FROM user_activity_log'))[0][0].n).toBe(0);
    } finally { vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,51).toString('base64')); }
  });
  it('rejects stale and finalized changes and returns no receipt outside the matching chart',async()=>{
    const {sourceHash}=await executeReviewedIntake(scope);
    await fixture.db.query("UPDATE client_intake_note_drafts SET status='final' WHERE id=7");
    expect((await executeReviewedIntake(scope)).disposition).toBe('signed_amendment_required');
    await expect(executeReviewedIntake({...scope,apply:true,sourceHash})).rejects.toMatchObject({status:409});
    await expect(executeReviewedIntake({...scope,agencyId:4})).rejects.toMatchObject({status:404});
    expect((await verifyReviewedIntake({...scope,agencyId:4,sourceHash})).disposition).toBe('unverified_receipt');
    expect((await fixture.db.query('SELECT COUNT(*) AS n FROM user_activity_log'))[0][0].n).toBe(0);
    expect(JSON.parse((await row()).confirmed_dx_json)).toEqual(original);
  });
});
