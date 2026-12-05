import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import fs from 'node:fs';
import mysql from 'mysql2/promise';
import {assertIsolatedMysqlPort} from './fixtures/isolatedMysqlPort.mjs';
const native=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>native.db.execute(...args),getConnection:()=>native.db.getConnection()},onTableWrite:vi.fn()}));
vi.mock('../hiringWorkspace.service.js',()=>({hiringWorkspaceCompanies:vi.fn(async()=>[{id:2}])}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendNotificationEmail:vi.fn(),sendEmailFromIdentity:vi.fn()}));
import {peopleFollowup,loadFollowupStage} from '../peopleFollowup.service.js';
const socket=process.env.PEOPLE_FOLLOWUP_TEST_SOCKET;
const isolatedCi=process.env.CI==='true' && !!process.env.PEOPLE_FOLLOWUP_TEST_PORT;
const schema=`people_followup_test_${process.pid}_${Date.now()}`;
let admin,db,service,send;
const input={actorUserId:8,agencyId:2,userId:715};
describe.skipIf(!socket && !isolatedCi)('People Operations follow-up on isolated native MySQL',()=>{
  beforeAll(async()=>{
    if(socket && !/^\/private\/tmp\/hiring-onboarding-test\.[^/]+\/mysql\.sock$/.test(socket))throw Error('Use the disposable local test socket.');
    const port=Number(process.env.PEOPLE_FOLLOWUP_TEST_PORT);
    if(isolatedCi)assertIsolatedMysqlPort({host:'127.0.0.1',port,legacyPorts:[]});
    const config={...(socket?{socketPath:socket}:{host:'127.0.0.1',port}),user:'root',password:'',timezone:'Z',multipleStatements:true};
    admin=await mysql.createConnection(config);await admin.query(`CREATE DATABASE ${schema}`);
    db=mysql.createPool({...config,database:schema,connectionLimit:6});native.db=db;
    const tables={
      agencies:'id INT PRIMARY KEY,feature_flags JSON',
      users:'id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80),personal_email VARCHAR(200),email VARCHAR(200),status VARCHAR(40),role VARCHAR(40),is_active INT,is_archived INT,is_assistant_account INT DEFAULT 0,provider_start_date DATE,work_location VARCHAR(100),credential VARCHAR(80),employment_type VARCHAR(80),department VARCHAR(80),sso_password_override INT,password_hash VARCHAR(200),passwordless_token VARCHAR(200),passwordless_token_expires_at DATETIME,passwordless_token_purpose VARCHAR(30)',
      user_agencies:'user_id INT,agency_id INT,is_active INT',
      hiring_profiles:'id INT PRIMARY KEY,candidate_user_id INT,stage VARCHAR(40),job_description_id INT,updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP',
      hiring_job_descriptions:'id INT PRIMARY KEY,agency_id INT,title VARCHAR(200)',
      hiring_interviews:'id INT PRIMARY KEY,agency_id INT,candidate_user_id INT,status VARCHAR(30)',
      contract_generations:'id INT PRIMARY KEY,task_id INT,candidate_user_id INT,agency_id INT,token_values_json JSON',
      supervisor_assignments:'id INT PRIMARY KEY,supervisor_id INT,supervisee_id INT,agency_id INT,supervisor_type VARCHAR(30),is_primary INT',
      hire_journeys:'user_id INT,agency_id INT,onboarding_completed_at DATETIME',
      hire_portal_packets:'user_id INT PRIMARY KEY,agency_id INT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP',
      hire_onboarding_time:'user_id INT,seconds DECIMAL(12,3)',
      tasks:'id INT AUTO_INCREMENT PRIMARY KEY,task_type VARCHAR(40),title VARCHAR(240),description TEXT,assigned_to_user_id INT,assigned_to_agency_id INT,assigned_by_user_id INT,status VARCHAR(40),is_private INT,is_required INT DEFAULT 0,due_date DATETIME,completed_at DATETIME,document_action_type VARCHAR(40),metadata JSON',
      user_communications:'id INT PRIMARY KEY,user_id INT,agency_id INT,channel VARCHAR(20),template_type VARCHAR(80),subject VARCHAR(240),delivery_status VARCHAR(40),sent_at DATETIME,metadata JSON',
      hiring_notes:'id INT AUTO_INCREMENT PRIMARY KEY,candidate_user_id INT,author_user_id INT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP',
      user_activity_log:'id INT AUTO_INCREMENT PRIMARY KEY,action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON',
      hiring_reference_requests:'id INT PRIMARY KEY,hiring_profile_id INT,agency_id INT,candidate_user_id INT,status VARCHAR(40),updated_at DATETIME'
    };
    for(const [table,definition]of Object.entries(tables))await db.execute(`CREATE TABLE ${table} (${definition}) ENGINE=InnoDB`);
    const migration=fs.readFileSync(new URL('../../../../database/migrations/1931_people_followup_decisions.sql',import.meta.url),'utf8');
    await db.query(migration);await db.query(migration);
  });
  afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}});
  beforeEach(async()=>{
    for(const table of ['agencies','hiring_followup_events','hiring_followup_drafts','hiring_followup_cases','users','user_agencies','hiring_profiles','hiring_job_descriptions','hiring_interviews','contract_generations','supervisor_assignments','hire_journeys','hire_portal_packets','hire_onboarding_time','tasks','user_communications','hiring_notes','user_activity_log','hiring_reference_requests'])await db.execute(`DELETE FROM ${table}`);
    await db.execute('INSERT INTO agencies VALUES (2,JSON_OBJECT())');
    await db.execute("INSERT INTO users (id,first_name,last_name,personal_email,status,role,is_active,is_archived) VALUES (715,'Alex','Synthetic','alex@example.test','PREHIRE_OPEN','provider',1,0)");
    await db.execute('INSERT INTO user_agencies VALUES (715,2,1)');
    await db.execute("INSERT INTO hiring_profiles(id,candidate_user_id,stage,job_description_id) VALUES (18,715,'hired',15)");
    await db.execute("INSERT INTO hiring_job_descriptions VALUES (15,2,'Provider')");
    await db.execute('INSERT INTO hire_journeys VALUES (715,2,NULL)');
    await db.execute("INSERT INTO hire_portal_packets VALUES (715,2,'2026-11-01 00:00:00')");
    await db.execute("INSERT INTO tasks (task_type,title,assigned_to_user_id,assigned_to_agency_id,status,is_required,metadata) VALUES ('document','Agreement',715,2,'pending',1,JSON_OBJECT('preserve','original'))");
    await db.execute("INSERT INTO hiring_reference_requests VALUES (1,18,2,715,'completed',NULL)");
    send=vi.fn(async()=>({id:'accepted',communicationId:91}));
    service=peopleFollowup({db,agency:async()=>({id:2,name:'Example Practice'}),routing:async()=>({senderIdentityId:9,peopleOperationsEmail:'po@example.test'}),
      stage:async user=>({label:user.status==='ACTIVE_EMPLOYEE'?'Active employee':'Pre-hire in progress',offer:{startDate:'2026-12-20',expiresOn:'2026-12-10',agreementStatus:'pending'},progress:{requiredTotal:1,requiredCompleted:0}}),send,now:()=>new Date('2026-12-04T18:00:00Z')});
  });
  const prepare=(patch={})=>service.generate({...input,goal:'clarify',action:'checkin',tone:'firm',employment:'not_started',...patch});
  const confirm=(draft,patch={})=>service.confirm({...input,draftId:draft.id,reviewHash:draft.reviewHash,confirmed:true,...patch});
  it('applies the migration twice and projects only this company’s actual record',async()=>{
    const state=await service.load(input);expect(state.facts).toMatchObject({stageLabel:'Pre-hire in progress',startDate:'2026-12-20',offerExpiresOn:'2026-12-10',outstanding:['Agreement']});
    await expect(service.load({...input,agencyId:3})).rejects.toMatchObject({status:403});
    await db.execute('UPDATE hiring_job_descriptions SET agency_id=3');await expect(service.load(input)).rejects.toMatchObject({status:404});
  });
  it('reads contract facts and task progress without modifying portal preparation or reading signing data',async()=>{
    const [[task]]=await db.execute('SELECT id FROM tasks LIMIT 1');
    await db.execute("INSERT INTO contract_generations VALUES (1,?,715,2,JSON_OBJECT('START_DATE','2026-12-20','EXPIRATION_DATE','2026-12-10'))",[task.id]);
    const stage=await loadFollowupStage({id:715,status:'PREHIRE_OPEN'},2,db);
    expect(stage).toMatchObject({label:'Pre-hire in progress',offer:{startDate:'2026-12-20',expiresOn:'2026-12-10',agreementStatus:'pending'},progress:{requiredTotal:1,requiredCompleted:0}});
    const [[audit]]=await db.execute('SELECT COUNT(*) n FROM user_activity_log');expect(audit.n).toBe(0);
  });
  it('saves, edits, confirms and replays a durable draft without a duplicate email',async()=>{
    const draft=await prepare();const revised=await service.revise({...input,draftId:draft.id,subject:'A reviewed subject',body:draft.body,reason:'Reviewed context.'});
    expect(await confirm(revised)).toMatchObject({status:'sent'});expect(await confirm(revised)).toMatchObject({replay:true,status:'sent'});expect(send).toHaveBeenCalledOnce();
    const [[saved]]=await db.execute('SELECT delivery_status,communication_id,action_applied_at FROM hiring_followup_drafts WHERE id=?',[draft.id]);expect(saved.delivery_status).toBe('sent');expect(saved.communication_id).toBe(91);expect(saved.action_applied_at).toBeTruthy();
  });
  it('withdraws the pending offer with the original decision transaction and retains completed evidence',async()=>{
    const draft=await prepare({goal:'close',action:'withdraw',reason:'Offer and outreach reviewed.'});await confirm(draft,{reviewedDecision:true});
    const [[user]]=await db.execute('SELECT status,is_active FROM users WHERE id=715');expect(user).toEqual({status:'INACTIVE_EMPLOYEE',is_active:0});
    const [[profile]]=await db.execute('SELECT stage FROM hiring_profiles WHERE id=18');expect(profile.stage).toBe('not_hired');
    const [[reference]]=await db.execute('SELECT status FROM hiring_reference_requests WHERE id=1');expect(reference.status).toBe('completed');
    const [[task]]=await db.execute('SELECT metadata,status FROM tasks WHERE id=(SELECT MIN(id) FROM tasks)');expect(task.metadata.preserve).toBe('original');expect(task.status).toBe('pending');
    expect((await service.load(input)).facts.closed).toBe(true);
  });
  it('uses a deadline review task and pauses it when staff record an actual reply',async()=>{
    const draft=await prepare({action:'response',deadline:'2026-12-11T00:00:00.000Z'});const receipt=await confirm(draft);
    let [[row]]=await db.execute('SELECT status,response_due_at,review_task_id,revision FROM hiring_followup_cases');expect(row.status).toBe('awaiting_response');expect(row.response_due_at.toISOString()).toBe('2026-12-11T00:00:00.000Z');expect(row.review_task_id).toBe(receipt.reviewTaskId);
    await service.logContact({...input,method:'email',outcome:'response',note:'Confirmed interest.',occurredAt:'2026-12-04T17:00:00.000Z'});
    [[row]]=await db.execute('SELECT status,last_response_at,revision FROM hiring_followup_cases');expect(row.status).toBe('response_received');expect(row.revision).toBe(2);
    const [[task]]=await db.execute('SELECT status FROM tasks WHERE id=?',[receipt.reviewTaskId]);expect(task.status).toBe('completed');
    const state=await service.load(input);expect(state.facts.lastResponseAt).toBe('2026-12-04T17:00:00.000Z');
    await expect(prepare({action:'withdraw'})).rejects.toMatchObject({status:409});
  });
  it('treats a candidate-authored portal message as a reply and never reads its content',async()=>{
    const draft=await prepare({action:'withdraw',reason:'Reviewed record.'});await db.execute("INSERT INTO hiring_notes (candidate_user_id,author_user_id,created_at) VALUES (715,715,'2026-12-04 17:00:00')");
    const state=await service.load(input);expect(state.facts.caseStatus).toBe('response_received');expect(state.facts.lastResponseAt).toBe('2026-12-04T17:00:00.000Z');await expect(confirm(draft,{reviewedDecision:true})).rejects.toMatchObject({status:409});expect(send).not.toHaveBeenCalled();
  });
  it('rechecks actual onboarding work before offer withdrawal and prepares a separation review instead',async()=>{
    const draft=await prepare({action:'withdraw',reason:'Reviewed record.'});await db.execute('INSERT INTO hire_onboarding_time VALUES (715,120)');
    await expect(confirm(draft,{reviewedDecision:true})).rejects.toMatchObject({status:409});
    const review=await prepare({action:'separation',employment:'started',reason:'Review work and contact history.'});expect(await confirm(review,{reviewedDecision:true})).toMatchObject({status:'review_only',emailSent:false});expect(send).not.toHaveBeenCalled();
    const [[user]]=await db.execute('SELECT is_active FROM users');expect(user.is_active).toBe(1);
  });
  it('resolves reviewed mail delivery before allowing another intentional message',async()=>{
    send.mockResolvedValueOnce({pendingApproval:true,communicationId:91});expect(await confirm(await prepare())).toMatchObject({status:'pending'});
    await expect(confirm(await prepare())).rejects.toThrow('previous message');
    await db.execute("INSERT INTO user_communications VALUES (91,715,2,'email','people_followup','Previous email','sent',NULL,NULL)");
    expect(await confirm(await prepare())).toMatchObject({status:'sent'});
  });
});
