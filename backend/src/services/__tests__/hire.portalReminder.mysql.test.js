// Native SQL and durable duplicate prevention on an isolated, disposable MySQL.
import { beforeAll,beforeEach,afterAll,describe,it,expect,vi } from 'vitest';
import fs from 'node:fs';
import mysql from 'mysql2/promise';
const native=vi.hoisted(()=>({db:null}));
vi.mock('../../config/database.js',()=>({default:{execute:(...args)=>native.db.execute(...args),getConnection:async()=>({execute:(...args)=>native.db.execute(...args),beginTransaction:()=>native.db.beginTransaction(),commit:()=>native.db.commit(),rollback:()=>native.db.rollback(),release:()=>{}})},onTableWrite:vi.fn()}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendNotificationEmail:vi.fn(),sendEmailFromIdentity:vi.fn()}));
import { hiringPortalReminders } from '../hiringPortalReminder.service.js';
import { retainHirePacket } from '../hirePacketPreparation.service.js';
import User from '../../models/User.model.js';
import { assertIsolatedMysqlPort } from './fixtures/isolatedMysqlPort.mjs';
const socket=process.env.HIRING_ONBOARDING_TEST_MYSQL_SOCKET;
const ci=process.env.CI==='true' && !!process.env.HIRING_ONBOARDING_TEST_MYSQL_PORT;
let admin,db,service,sender;
const schema=`hiring_reminders_ci_${process.pid}_${Date.now()}`;
const input={agencyId:2,userId:715,actorUserId:8};
const requestKey='12345678-1234-4234-8234-123456789abc';
describe.skipIf(!socket && !ci)('manual hiring reminders on native MySQL',()=>{
  beforeAll(async()=>{
    if(socket && !/^\/private\/tmp\/hiring-onboarding-test\.[^/]+\/mysql\.sock$/.test(socket))throw Error('Use an isolated disposable hiring test socket.');
    const port=Number(process.env.HIRING_ONBOARDING_TEST_MYSQL_PORT);
    if(ci)assertIsolatedMysqlPort({host:'127.0.0.1',port,legacyPorts:[33316]});
    const options=socket?{socketPath:socket,user:'root',password:'',timezone:'Z'}:{host:'127.0.0.1',port,user:'root',password:'',timezone:'Z'};
    admin=await mysql.createConnection(options);
    await admin.query(`CREATE DATABASE ${schema}`);
    db=await mysql.createConnection({...options,database:schema});
    native.db=db;
    const tables={users:'id INT PRIMARY KEY,first_name VARCHAR(80),last_name VARCHAR(80),personal_email VARCHAR(200),email VARCHAR(200),status VARCHAR(40),role VARCHAR(40),is_active INT,is_archived INT,is_assistant_account INT DEFAULT 0,has_supervisor_privileges INT DEFAULT 0,archived_at DATETIME,archived_by_user_id INT,completed_at DATETIME,terminated_at DATETIME,termination_date DATE,status_expires_at DATETIME,pending_completed_at DATETIME,pending_auto_complete_at DATETIME,pending_identity_verified INT,pending_access_locked INT,pending_completion_notified INT',
      user_agencies:'user_id INT,agency_id INT,is_active INT',hiring_profiles:'id INT,candidate_user_id INT,stage VARCHAR(20),job_description_id INT',
      hiring_job_descriptions:'id INT,agency_id INT',hire_journeys:'user_id INT,agency_id INT,onboarding_completed_at DATETIME,prehire_completed_at DATETIME',hire_portal_packets:'user_id INT PRIMARY KEY,agency_id INT,config_json JSON',
      supervisor_assignments:'id INT AUTO_INCREMENT PRIMARY KEY,supervisor_id INT,supervisee_id INT,agency_id INT,supervisor_type VARCHAR(30),is_primary INT,created_by_user_id INT',
      user_activity_log:'action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON',user_communications:'id BIGINT,agency_id INT,user_id INT,template_type VARCHAR(60),delivery_status VARCHAR(40)'};
    for(const [table,columns] of Object.entries(tables))await db.query(`CREATE TABLE ${table} (${columns})`);
    const ddl=fs.readFileSync(new URL('../../../../database/migrations/1910_hiring_portal_reminders.sql',import.meta.url),'utf8');await db.query(ddl);
    const guard=fs.readFileSync(new URL('../../../../database/migrations/1510_supervisor_assignment_history.sql',import.meta.url),'utf8').match(/CREATE TRIGGER supervisor_assignment_active_insert[\s\S]+?END;/)[0];await db.query(guard);
  });
  beforeEach(async()=>{
    vi.restoreAllMocks();
    for(const table of ['hiring_portal_reminders','user_activity_log','users','user_agencies','hiring_profiles','hiring_job_descriptions','hire_journeys','hire_portal_packets','user_communications','supervisor_assignments'])await db.query(`DELETE FROM ${table}`);
    await db.query("INSERT INTO users (id,first_name,last_name,personal_email,email,status,role,is_active,is_archived) VALUES (715,'Casey','QA','casey@example.com','staff@example.com','ONBOARDING','staff',1,0)");
    await db.query('INSERT INTO user_agencies VALUES(715,2,1)');await db.query("INSERT INTO hiring_profiles VALUES(18,715,'hired',15)");
    await db.query('INSERT INTO hiring_job_descriptions VALUES(15,2)');await db.query('INSERT INTO hire_journeys (user_id,agency_id) VALUES(715,2)');await db.query("INSERT INTO hire_portal_packets VALUES(715,2,JSON_OBJECT())");
    sender=vi.fn(async()=>({id:'accepted',communicationId:91}));
    service=hiringPortalReminders({db:{execute:db.execute.bind(db),getConnection:async()=>({execute:db.execute.bind(db),beginTransaction:db.beginTransaction.bind(db),commit:db.commit.bind(db),rollback:db.rollback.bind(db),release:()=>{}})},
      authorize:async()=>{},writable:async()=>{},agency:async()=>({id:2,name:'ITSCO'}),routing:async()=>({senderIdentityId:9,peopleOperationsEmail:'po@itsco.health'}),token:async()=>({token:'qa-private-token'}),send:sender});
  });
  afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}});
  it('runs the real migration, records attribution and returns the same delivery without another send',async()=>{
    const draft=await service.preview(input);const request={...input,previewHash:draft.previewHash,requestKey};
    expect(await service.send(request)).toMatchObject({status:'sent',communicationId:91});
    expect(await service.send(request)).toMatchObject({status:'sent',replay:true});expect(sender).toHaveBeenCalledOnce();
    const [[row]]=await db.query('SELECT requested_by_user_id,status,phase,communication_id FROM hiring_portal_reminders');expect(row).toEqual({requested_by_user_id:8,status:'sent',phase:'onboarding',communication_id:91});
    const [[audit]]=await db.query('SELECT * FROM user_activity_log');expect(audit.user_id).toBe(8);expect(audit.metadata.candidateUserId).toBe(715);
    expect((await service.preview(input)).blockedReason).toContain('10 minutes');
  });
  it('does not disclose a cross-company packet or a foreign job',async()=>{
    await db.query('UPDATE hire_portal_packets SET agency_id=6');await expect(service.preview(input)).rejects.toMatchObject({status:404});
    await db.query('UPDATE hire_portal_packets SET agency_id=2');await db.query('UPDATE hiring_job_descriptions SET agency_id=6');await expect(service.preview(input)).rejects.toMatchObject({status:404});expect(sender).not.toHaveBeenCalled();
  });
  it('preserves a transport-uncertain receipt and blocks fresh requests',async()=>{
    const draft=await service.preview(input);sender.mockRejectedValue(Error('timeout'));expect(await service.send({...input,previewHash:draft.previewHash,requestKey})).toMatchObject({status:'review'});
    expect((await service.preview(input)).blockedReason).toContain('delivery review');
    const [[row]]=await db.query('SELECT status FROM hiring_portal_reminders');expect(row.status).toBe('review');
  });
  it('projects the scoped delivery receipt after an approval worker sends a held reminder',async()=>{
    const draft=await service.preview(input);sender.mockResolvedValue({pendingApproval:true,communicationId:91});await service.send({...input,previewHash:draft.previewHash,requestKey});
    await db.query("INSERT INTO user_communications VALUES (91,6,715,'hiring_portal_update','sent')");expect((await service.preview(input)).lastReminder.status).toBe('pending');
    await db.query('UPDATE user_communications SET agency_id=2');expect((await service.preview(input)).lastReminder.status).toBe('sent');expect(sender).toHaveBeenCalledOnce();
  });
  it('reproduces the production inactive-candidate trigger and repairs only restricted pre-hire access before retaining supervision',async()=>{
    await db.query("UPDATE users SET status='PENDING_SETUP',is_active=0 WHERE id=715");
    await db.query("INSERT INTO users (id,first_name,last_name,status,role,is_active,is_archived,has_supervisor_privileges) VALUES (99,'QA','Supervisor','ACTIVE_EMPLOYEE','provider',1,0,1),(8,'QA','Operator','ACTIVE_EMPLOYEE','staff',1,0,0)");
    await db.query('INSERT INTO user_agencies VALUES(99,2,1)');
    await expect(db.execute("INSERT INTO supervisor_assignments (supervisor_id,supervisee_id,agency_id,supervisor_type) VALUES(99,715,2,'clinical')")).rejects.toMatchObject({code:'ER_SIGNAL_EXCEPTION',sqlMessage:'Inactive users cannot have current supervisor assignments'});
    vi.spyOn(User,'findById').mockImplementation(async id=>(await db.execute('SELECT * FROM users WHERE id=?',[id]))[0][0]);
    await User.updateStatus(715,'PENDING_SETUP',8,{agencyId:2,source:'hiring_send_prehire',reason:'Prepare approved packet.',ensurePrehireAccess:true});
    await retainHirePacket({userId:715,agencyId:2,actorId:8,packet:{workflow:{supervisorUserId:99,resources:[],excludedResourceIds:[]},documents:[]}});
    const [[candidate]]=await db.execute('SELECT status,is_active,is_archived FROM users WHERE id=715');expect(candidate).toEqual({status:'PENDING_SETUP',is_active:1,is_archived:0});
    const [[assignment]]=await db.query('SELECT supervisor_id,supervisee_id FROM supervisor_assignments');expect(assignment).toEqual({supervisor_id:99,supervisee_id:715});
    const [[audit]]=await db.query("SELECT * FROM user_activity_log WHERE action_type='user_account_status_changed'");expect(audit.user_id).toBe(8);expect(audit.metadata).toMatchObject({targetId:715,before:{isActive:0},after:{isActive:1,status:'PENDING_SETUP'}});expect(sender).not.toHaveBeenCalled();
  });
  it('returns a useful conflict and preserves the packet if the candidate is disabled again before retention',async()=>{
    await db.query('UPDATE users SET is_active=0 WHERE id=715');
    await expect(retainHirePacket({userId:715,agencyId:2,actorId:8,packet:{workflow:{supervisorUserId:99}}})).rejects.toMatchObject({status:409});
    const [[packet]]=await db.query('SELECT config_json FROM hire_portal_packets WHERE user_id=715');expect(packet.config_json).toEqual({});
  });
});
