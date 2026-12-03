import {beforeAll,afterAll,beforeEach,describe,it,expect,vi} from 'vitest';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import {assertIsolatedMysqlPort} from './fixtures/isolatedMysqlPort.mjs';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../hiringWorkspace.service.js',()=>({hiringWorkspaceCompanies:vi.fn()}));
import {recordNotHired} from '../hiringDecision.service.js';
import {restoreRecordedNotHired} from '../scopedNotHiredRestore.service.js';
import {loadHiringSetupLibrary,loadHiringSetupCollection} from '../hiringSetupLibrary.service.js';
// All writes below target connection-local TEMPORARY tables. No production
// application record, account, login session or message is created by this test.
const isolatedCi=process.env.CI==='true' && !!process.env.HIRING_INACTIVE_TEST_MYSQL_PORT;
describe.skipIf(!isolatedCi&&!process.env.HIRING_INACTIVE_MYSQL_ENV_FILE)('native MySQL inactive hiring lifecycle',()=>{
 let db,connection,admin,ciSchemaOwned=false;
 // The fixed historical operation validates DATABASE(); emulate its name only
 // inside this fresh, explicitly isolated CI MySQL service. CREATE must succeed
 // before cleanup owns it. Never adopt or drop an existing schema.
 const ciSchema='onboarding_stage';
 const companies=async()=>[{id:2}];
 const input={actorUserId:900003,agencyId:2,candidateUserId:900050};
 beforeAll(async()=>{
  if(isolatedCi){
   const port=Number(process.env.HIRING_INACTIVE_TEST_MYSQL_PORT);
   assertIsolatedMysqlPort({host:'127.0.0.1',port,legacyPorts:[33316]});
   const opts={host:'127.0.0.1',port,user:'root',password:'',charset:'utf8mb4_unicode_ci'};
   admin=await mysql.createConnection(opts);expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\./);
   await admin.query(`CREATE DATABASE ${ciSchema}`);ciSchemaOwned=true;connection=await mysql.createConnection({...opts,database:ciSchema});
  }else{
   dotenv.config({path:process.env.HIRING_INACTIVE_MYSQL_ENV_FILE,quiet:true});
   connection=await mysql.createConnection({host:'127.0.0.1',port:Number(process.env.HIRING_INACTIVE_MYSQL_PORT||3340),user:process.env.DB_USER,password:process.env.DB_PASSWORD,database:process.env.DB_NAME,charset:'utf8mb4_unicode_ci'});
  }
  for(const table of [
   'users(id INT PRIMARY KEY,role VARCHAR(32),status VARCHAR(32),is_active INT,is_archived INT,is_assistant_account INT DEFAULT 0,first_name TEXT,last_name TEXT,has_supervisor_privileges INT DEFAULT 0,passwordless_token TEXT,passwordless_token_expires_at TEXT,passwordless_token_purpose TEXT,archived_at TEXT,archived_by_user_id INT,archived_by_agency_id INT)',
   'agencies(id INT PRIMARY KEY,slug VARCHAR(80),is_active INT,is_archived INT)',
   'hiring_reference_requests(id INT,hiring_profile_id INT,agency_id INT,candidate_user_id INT,status VARCHAR(32),updated_at DATETIME)',
   'hiring_profiles(id INT PRIMARY KEY,candidate_user_id INT,stage VARCHAR(32),job_description_id INT,updated_at DATETIME)',
   'hiring_job_descriptions(id INT PRIMARY KEY,agency_id INT)',
   'user_agencies(user_id INT,agency_id INT,is_active INT,agency_role VARCHAR(32))',
   'user_agency_access_profiles(user_id INT,agency_id INT,effective_role VARCHAR(32),effective_permissions JSON)',
   'user_activity_log(id INT AUTO_INCREMENT PRIMARY KEY,action_type VARCHAR(100),user_id INT,agency_id INT,metadata JSON)',
   'onboarding_packages(id INT,name TEXT,description TEXT,agency_id INT,package_type VARCHAR(32),is_active INT,lifecycle_item_keys JSON)',
   'document_templates(id INT,name TEXT,description TEXT,agency_id INT,organization_id INT,is_user_specific INT,is_active INT,is_archived INT,document_type VARCHAR(40),document_stage VARCHAR(40),document_action_type VARCHAR(32),lifecycle_item_key VARCHAR(100),template_type VARCHAR(20),user_id INT)',
   'onboarding_package_documents(package_id INT,document_template_id INT,order_index INT,action_type VARCHAR(32))'
  ])await connection.execute('CREATE TEMPORARY TABLE '+table+' ENGINE=InnoDB');
  db={execute:(...args)=>connection.execute(...args),getConnection:async()=>({execute:(...args)=>db.execute(...args),beginTransaction:()=>connection.beginTransaction(),commit:()=>connection.commit(),rollback:()=>connection.rollback(),release:()=>{}}),beginTransaction:()=>connection.beginTransaction(),commit:()=>connection.commit(),rollback:()=>connection.rollback()};
 });
 afterAll(async()=>{await connection?.end();if(admin){if(ciSchemaOwned)await admin.query(`DROP DATABASE ${ciSchema}`);await admin.end();}});
 beforeEach(async()=>{
  for(const table of ['users','agencies','hiring_reference_requests','hiring_profiles','hiring_job_descriptions','user_agencies','user_agency_access_profiles','user_activity_log','onboarding_packages','document_templates','onboarding_package_documents'])await connection.execute('DELETE FROM '+table);
  await connection.execute("INSERT INTO users(id,role,status,is_active,is_archived) VALUES(900050,'provider','PREHIRE_OPEN',1,0)");
  await connection.execute("INSERT INTO hiring_profiles VALUES(8,900050,'hired',15,CURRENT_TIMESTAMP)");
  await connection.execute('INSERT INTO hiring_job_descriptions VALUES(15,2)');await connection.execute('INSERT INTO user_agencies VALUES(900050,2,1,NULL)');
 });
 it('commits a scoped inactive decision and one actor-attributed audit in native SQL',async()=>{
  await recordNotHired(input,{db,companies});await recordNotHired(input,{db,companies});
  const [[user]]=await connection.execute('SELECT status,is_active,is_archived FROM users');expect(user).toEqual({status:'INACTIVE_EMPLOYEE',is_active:0,is_archived:0});
  const [[audit]]=await connection.execute('SELECT COUNT(*) n,MAX(user_id) actor FROM user_activity_log');expect(audit).toEqual({n:1,actor:900003});
 });
 it('rolls back both account and decision when native audit insertion fails',async()=>{
  const wrapped={...db,getConnection:async()=>({...await db.getConnection(),execute:(sql,args)=>{if(sql.startsWith('INSERT INTO user_activity_log'))throw new Error('Synthetic audit outage');return db.execute(sql,args);}})};
  await expect(recordNotHired(input,{db:wrapped,companies})).rejects.toThrow('Synthetic audit outage');
  const [[user]]=await connection.execute('SELECT status,is_active FROM users');expect(user).toEqual({status:'PREHIRE_OPEN',is_active:1});
  const [[profile]]=await connection.execute('SELECT stage FROM hiring_profiles');expect(profile.stage).toBe('hired');
 });
 it('validates the fixed legacy cleanup and idempotence on temporary historical rows',async()=>{
  await connection.execute("INSERT INTO agencies VALUES(2,'itsco',1,0)");
  const expected=[[607,20,6],[717,23,1],[725,27,7],[745,29,1],[747,31,3],[757,32,3],[759,34,5],[764,37,3],[766,39,1],[788,60,16],[793,64,16],[796,66,17],[901,79,17]];
  for(const [id,profileId,jobId]of expected){
   await connection.execute("INSERT INTO users(id,role,status,is_active,is_archived) VALUES(?,'provider','ARCHIVED',0,0)",[id]);
   await connection.execute("INSERT INTO hiring_profiles VALUES(?,?,'not_hired',?,CURRENT_TIMESTAMP)",[profileId,id,jobId]);
   await connection.execute('INSERT IGNORE INTO hiring_job_descriptions VALUES(?,2)',[jobId]);await connection.execute('INSERT INTO user_agencies VALUES(?,2,1,NULL)',[id]);
  }
  expect((await restoreRecordedNotHired({db,apply:true})).recordsChanged).toBe(13);
  expect((await restoreRecordedNotHired({db,apply:true})).recordsChanged).toBe(0);
  const [[audit]]=await connection.execute('SELECT COUNT(*) n,SUM(user_id IS NULL) automated FROM user_activity_log');expect(audit.n).toBe(13);expect(Number(audit.automated)).toBe(13);
 });
 it('reads company-scoped packet metadata through the hiring projection on native MySQL',async()=>{
  await connection.execute("INSERT INTO onboarding_packages VALUES(8,'QA collection',NULL,2,'pre_hire',1,NULL)");
  await connection.execute("INSERT INTO document_templates VALUES(20,'QA release',NULL,2,NULL,0,1,0,'authorization','pre_hire','signature',NULL,'pdf',NULL)");
  await connection.execute('INSERT INTO onboarding_package_documents VALUES(8,20,1,NULL)');
  await connection.execute("UPDATE users SET status='ACTIVE_EMPLOYEE',has_supervisor_privileges=1,first_name='QA',last_name='Supervisor'");
  const result=await loadHiringSetupLibrary(input,{db,companies});expect(result.templates).toHaveLength(1);expect(result.staff).toHaveLength(1);
  expect(await loadHiringSetupCollection({...input,packageId:8},{db,companies})).toMatchObject({id:8,documents:[{document_template_id:20}]});
 });
});
