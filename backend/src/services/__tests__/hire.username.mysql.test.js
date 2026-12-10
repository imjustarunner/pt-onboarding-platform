/** Disposable local schema; no directory provisioning or real accounts. */
import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
const m=vi.hoisted(()=>({getConnection:vi.fn(),schema:`codex_hire_username_${process.pid}_${Date.now()}`}));
vi.mock('../../config/database.js',()=>({default:{getConnection:m.getConnection},onTableWrite:vi.fn()}));
import {savePortalStep} from '../hirePortalWorkflow.service.js';
import {bindHireGroupLogin} from '../hireGroupAccount.service.js';
import {beginGroupSetupAttempt, readGroupSetupAttempt, finishGroupSetupAttempt} from '../hireGroupSetupAttempt.service.js';
process.env.GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64=Buffer.alloc(32,7).toString('base64');
describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT && !process.env.HIRE_TEST_MYSQL_SOCKET)('work username reservations with real MySQL',()=>{
 let admin,pool;
 beforeAll(async()=>{
  const options={host:'127.0.0.1',port:Number(process.env.SCHEDULING_TEST_MYSQL_PORT),user:'root',password:'',timezone:'+00:00'};
  if(process.env.HIRE_TEST_MYSQL_SOCKET) options.socketPath=process.env.HIRE_TEST_MYSQL_SOCKET;
  admin=await mysql.createConnection(options);await admin.query(`CREATE DATABASE ${m.schema}`);
  pool=mysql.createPool({...options,database:m.schema,connectionLimit:6});m.getConnection.mockImplementation(()=>pool.getConnection());
  await pool.query('CREATE TABLE users(id INT PRIMARY KEY,status VARCHAR(40),email VARCHAR(255),work_email VARCHAR(255),password VARCHAR(80),login_is_group_email TINYINT,sso_password_override TINYINT)');
  await pool.query('ALTER TABLE users ADD COLUMN personal_email VARCHAR(255), ADD COLUMN username VARCHAR(255)');
  await pool.query('CREATE TABLE user_login_emails(user_id INT NOT NULL,email VARCHAR(255) NOT NULL UNIQUE)');
  await pool.query('CREATE TABLE hire_journeys(user_id INT PRIMARY KEY,prehire_completed_at DATETIME,onboarding_completed_at DATETIME,agency_id INT)');
  await pool.query('CREATE TABLE hire_portal_submissions(user_id INT,phase VARCHAR(30),step_key VARCHAR(60),encrypted_value JSON,completed_at DATETIME,PRIMARY KEY(user_id,phase,step_key))');
 });
 beforeEach(async()=>{
  await pool.query('DROP TRIGGER IF EXISTS reject_username_step');
  for(const table of ['hire_portal_submissions','hire_journeys','user_login_emails','users'])await pool.query(`DELETE FROM ${table}`);
  await pool.query("INSERT INTO users (id,status,email,work_email,password,login_is_group_email,sso_password_override) VALUES(1,'PREHIRE_REVIEW','personal1@example.test',NULL,'unchanged-password',0,0),(2,'PREHIRE_REVIEW','personal2@example.test',NULL,'unchanged-password',0,0)");
  await pool.query("INSERT INTO hire_journeys (user_id,prehire_completed_at,onboarding_completed_at) VALUES(1,'2026-09-01',NULL),(2,'2026-09-01',NULL)");
 });
 afterAll(async()=>{await pool?.end();if(admin){await admin.query(`DROP DATABASE ${m.schema}`);await admin.end();}});
 const reserve=(userId,email='newhire@agency.test')=>savePortalStep({userId,agencyId:2,phase:'pre_hire',key:'work-email',value:{email,preferenceOnly:true}});
 it('persists only the reserved work address and encrypted acknowledgement for closed legacy pre-hire',async()=>{
  await reserve(1);const [[user]]=await pool.query('SELECT * FROM users WHERE id=1');
  expect(user).toMatchObject({work_email:'newhire@agency.test',email:'personal1@example.test',status:'PREHIRE_REVIEW',password:'unchanged-password',login_is_group_email:0,sso_password_override:0});
  const [[step]]=await pool.query('SELECT * FROM hire_portal_submissions');expect(JSON.stringify(step.encrypted_value)).not.toContain('newhire@agency.test');
  expect(step.completed_at).toBeTruthy();
 });
 it('rolls the address back with a failed acknowledgement and releases the address claim',async()=>{
  await pool.query("CREATE TRIGGER reject_username_step BEFORE INSERT ON hire_portal_submissions FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='synthetic submission failure'");
  await expect(reserve(1)).rejects.toThrow('synthetic submission failure');
  expect((await pool.query('SELECT work_email FROM users WHERE id=1'))[0][0].work_email).toBeNull();
  await pool.query('DROP TRIGGER reject_username_step');await expect(reserve(2)).resolves.toBeUndefined();
 });
 it('serializes competing claims so only one candidate can reserve the same address',async()=>{
  const results=await Promise.allSettled([reserve(1),reserve(2)]);
  expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
  expect(results.find(result=>result.status==='rejected').reason).toMatchObject({status:409});
  expect((await pool.query('SELECT id FROM users WHERE work_email=?',['newhire@agency.test']))[0]).toHaveLength(1);
  expect((await pool.query('SELECT user_id FROM hire_portal_submissions'))[0]).toHaveLength(1);
 });
 it('retains one encrypted selection across concurrent requests and prevents a fallback reservation', async () => {
  const choices = ['first@agency.test', 'second@agency.test'];
  const results = await Promise.allSettled(choices.map(email => beginGroupSetupAttempt(1, 2, email, pool)));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(r => r.status === 'rejected').reason.code).toBe('HIRE_GROUP_SETUP_CONFLICT');
  const saved = await readGroupSetupAttempt(1, 2, pool);
  expect(saved.complete).toBe(false);
  await expect(readGroupSetupAttempt(1, 3, pool)).resolves.toBeNull();
  await expect(reserve(1, saved.email)).rejects.toMatchObject({ status: 409 });
  const [[row]] = await pool.query('SELECT encrypted_value FROM hire_portal_submissions WHERE user_id=1');
  expect(JSON.stringify(row.encrypted_value)).not.toContain(saved.email);
  expect(await beginGroupSetupAttempt(1, 2, saved.email, pool)).toEqual(saved);
  await finishGroupSetupAttempt(1, 2, pool);
  expect(await readGroupSetupAttempt(1, 2, pool)).toEqual({ ...saved, complete: true });
 });

 it('binds the existing hire and recovery address together and preserves a prepared password on replay', async () => {
  const [[user]] = await pool.query('SELECT * FROM users WHERE id=1');
  const email = 'newhire@agency.test', personalEmail = user.email;
  await bindHireGroupLogin({ user, email, personalEmail }, pool);
  const [[bound]] = await pool.query('SELECT * FROM users WHERE id=1');
  expect(bound).toMatchObject({ email, username: email, work_email: email, personal_email: personalEmail, login_is_group_email: 1, status: 'PREHIRE_REVIEW' });
  expect((await pool.query('SELECT user_id,email FROM user_login_emails'))[0]).toEqual([{ user_id: 1, email: personalEmail }]);
  await pool.query("UPDATE users SET sso_password_override=1,password='prepared' WHERE id=1");
  await bindHireGroupLogin({ user, email, personalEmail, resuming: true }, pool);
  expect((await pool.query('SELECT sso_password_override,password FROM users WHERE id=1'))[0][0]).toEqual({ sso_password_override: 1, password: 'prepared' });
 });

 it('prevents a conflicting employee reservation from winning the same address as a Group binding', async () => {
  const [[user]] = await pool.query('SELECT * FROM users WHERE id=1');
  const email = 'competing@agency.test';
  const outcomes = await Promise.allSettled([bindHireGroupLogin({ user, email, personalEmail: user.email }, pool), reserve(2, email)]);
  expect(outcomes.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.find(r => r.status === 'rejected').reason).toMatchObject({ status: 409 });
  expect((await pool.query('SELECT id FROM users WHERE work_email=?', [email]))[0]).toHaveLength(1);
 });

 it('uses the hiring organization for a multi-organization hire and refuses conflicting ownership', async () => {
  const { findHirePortalAgency } = await import('../hirePortalAgency.service.js');
  const columns = ['name','official_name','logo_url','logo_path','color_palette','theme_settings','phone_number','portal_url','slug','custom_domain','organization_type','feature_flags','street_address','city','state','postal_code'];
  await pool.query('CREATE TABLE agencies (id INT PRIMARY KEY,is_active INT,is_archived INT,' + columns.map(name => name + ' VARCHAR(80)').join(',') + ')');
  await pool.query('CREATE TABLE user_agencies (user_id INT,agency_id INT,is_active INT)');
  await pool.query('CREATE TABLE hire_portal_packets (user_id INT,agency_id INT)');
  await pool.query('CREATE TABLE hiring_profiles (candidate_user_id INT,job_description_id INT)');
  await pool.query('CREATE TABLE hiring_job_descriptions (id INT,agency_id INT)');
  await pool.query('INSERT INTO agencies (id,is_active,is_archived) VALUES (1,1,0),(2,1,0)');
  await pool.query('INSERT INTO user_agencies VALUES (1,1,1),(1,2,1)');
  const owner = () => findHirePortalAgency(1, null, { accountSetup:true, database:pool });
  await expect(owner()).rejects.toMatchObject({status:409});
  await pool.query('UPDATE hire_journeys SET agency_id=2 WHERE user_id=1');
  await expect(owner()).resolves.toMatchObject({id:2});
  await pool.query('INSERT INTO hire_portal_packets VALUES(1,1)');
  await expect(owner()).rejects.toMatchObject({status:409});
 });

});
