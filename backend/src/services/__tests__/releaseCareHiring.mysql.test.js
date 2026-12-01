/** Native MySQL8 reads for the combined release; synthetic schema, no SQL adapter or vendor calls. */
import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import mysql from 'mysql2/promise';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../models/User.model.js',()=>({default:{}}));
vi.mock('../agencyAccessProfiles.service.js',()=>({readAgencyAccess:vi.fn(),accessProfileSchemaReady:vi.fn()}));
import {readStaffCareEligibility,requireStaffCareEligibility} from '../staffCareEligibility.service.js';
import {assignmentServicesForProviders,readProviderServices} from '../providerServiceOfferings.service.js';
import {hiringWorkspaceCompanies,loadHiringWorkspace,loadHiringTimeline} from '../hiringWorkspace.service.js';

describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT)('combined care and hiring release on native MySQL8',()=>{
 let admin,db;
 const schema=`codex_care_hiring_${process.pid}_${Date.now()}`;
 const companies=async()=>[{id:1,name:'Synthetic Company One'},{id:2,name:'Synthetic Company Two'}];
 const load=query=>loadHiringWorkspace({userId:50,query},{db,companies});
 const tables=['users','user_agencies','agencies','provider_public_profiles','provider_public_service_enrollments','agency_public_service_types','hiring_profiles','hiring_job_descriptions','hiring_notes','hiring_candidate_reviews','tasks','hiring_reference_requests','user_activity_log'];
 beforeAll(async()=>{
  expect(process.env.CI).toBe('true');expect(process.env.SCHEDULING_TEST_MYSQL_PORT).toBe('33316');
  const options={host:'127.0.0.1',port:33316,user:'root',password:'',multipleStatements:true,timezone:'+00:00',dateStrings:true};
  admin=await mysql.createConnection(options);expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\./);
  await admin.query(`CREATE DATABASE ${schema} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  db=mysql.createPool({...options,database:schema,connectionLimit:4});
  await db.query(`CREATE TABLE users(id INT PRIMARY KEY,first_name VARCHAR(100),last_name VARCHAR(100),email VARCHAR(255),personal_email VARCHAR(255),role VARCHAR(50),status VARCHAR(50),is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,is_assistant_account BOOLEAN DEFAULT 0,credential VARCHAR(255),title VARCHAR(255),employment_type VARCHAR(100),is_hourly_worker BOOLEAN DEFAULT 0,sees_clients BOOLEAN DEFAULT 1,has_provider_access BOOLEAN DEFAULT 0);
   CREATE TABLE user_agencies(user_id INT,agency_id INT,agency_role VARCHAR(50),is_active BOOLEAN);
   CREATE TABLE agencies(id INT PRIMARY KEY,name VARCHAR(100),slug VARCHAR(100),organization_type VARCHAR(50) DEFAULT 'agency',is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0);
   CREATE TABLE provider_public_profiles(user_id INT PRIMARY KEY,public_details_json JSON);
   CREATE TABLE provider_public_service_enrollments(user_id INT,agency_id INT,service_type VARCHAR(50),is_active BOOLEAN);
   CREATE TABLE agency_public_service_types(agency_id INT,service_type VARCHAR(50),display_name VARCHAR(100),sort_order INT,is_enabled BOOLEAN);
   CREATE TABLE hiring_profiles(id INT PRIMARY KEY,candidate_user_id INT,job_description_id INT,stage VARCHAR(50),applied_role VARCHAR(100),created_at DATETIME,updated_at DATETIME,interview_starts_at DATETIME);
   CREATE TABLE hiring_job_descriptions(id INT PRIMARY KEY,agency_id INT,title VARCHAR(100));
   CREATE TABLE hiring_notes(id INT PRIMARY KEY,candidate_user_id INT,created_at DATETIME);
   CREATE TABLE hiring_candidate_reviews(id INT PRIMARY KEY,candidate_user_id INT,agency_id INT,rating INT,body TEXT,author_user_id INT,created_at DATETIME);
   CREATE TABLE tasks(id INT PRIMARY KEY,assigned_to_agency_id INT,assigned_to_user_id INT,task_type VARCHAR(50),metadata JSON,status VARCHAR(50),title VARCHAR(100),due_date DATETIME,created_at DATETIME,updated_at DATETIME,is_required BOOLEAN DEFAULT 1);
   CREATE TABLE hiring_reference_requests(id INT PRIMARY KEY,hiring_profile_id INT,agency_id INT,reference_name VARCHAR(100),sent_at DATETIME,completed_at DATETIME,status VARCHAR(50));
   CREATE TABLE user_activity_log(id INT PRIMARY KEY,user_id INT,agency_id INT,action_type VARCHAR(100),metadata JSON,created_at DATETIME);`);
 });
 beforeEach(async()=>{
  for(const table of tables)await db.query(`DELETE FROM ${table}`);
  await db.query("INSERT INTO agencies(id,name,slug) VALUES(1,'Synthetic Company One','one'),(2,'Synthetic Company Two','two'),(3,'Excluded company','excluded'); INSERT INTO hiring_job_descriptions VALUES(11,1,'Operations'),(22,2,'Designer'),(33,3,'Excluded role'); INSERT INTO agency_public_service_types VALUES(1,'counseling','Clinical',1,1),(1,'tutoring','Learning',2,1)");
 });
 afterAll(async()=>{await db?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${schema}`);await admin.end();}});
 const provider=async(identity={})=>{
  const row={role:'provider',agency_role:'provider',credential:'BA',title:'',employment_type:'',...identity};
  await db.execute("INSERT INTO users(id,first_name,last_name,role,status,credential,title,employment_type) VALUES(77,'Synthetic','Provider',?,'ACTIVE_EMPLOYEE',?,?,?)",[row.role,row.credential,row.title,row.employment_type]);
  await db.execute('INSERT INTO user_agencies VALUES(77,1,?,1)',[row.agency_role]);
 };
 it.each([{role:'intern'},{role:'intern_plus'},{role:'intern',agency_role:'provider'},{agency_role:'intern'},{credential:'BA, Intern'},{title:'Clinical Intern'},{employment_type:'intern'},{employment_type:'internship'},{employment_type:'practicum'}])('retains stored internship evidence in individual and batch eligibility: %j',async identity=>{
  await provider(identity);
  const direct=await readStaffCareEligibility(77,1,db);expect(direct).toMatchObject({credentialTier:'intern_plus',hcbsCategory:2,canProvideCare:true});
  expect((await assignmentServicesForProviders(1,[77],db)).get(77)).toContain('counseling');
  expect((await readProviderServices(77,1,db)).careEligibility).toEqual(direct);
  expect((await db.execute('SELECT credential FROM users WHERE id=77'))[0][0].credential).toBe(identity.credential||'BA');
 });
 it('keeps a bachelor facilitator in the bachelor clinical tier',async()=>{await provider({role:'facilitator',agency_role:'facilitator',title:'Facilitator'});expect((await readStaffCareEligibility(77,1,db)).credentialTier).toBe('bachelors');});
 it.each(["UPDATE user_agencies SET is_active=0","UPDATE users SET sees_clients=0","UPDATE user_agencies SET agency_role='support'","UPDATE users SET is_archived=1"])('denies a stored intern without active care authorization: %s',async sql=>{await provider({role:'intern'});await db.query(sql);await expect(requireStaffCareEligibility(77,1,db)).rejects.toMatchObject({status:403});expect((await assignmentServicesForProviders(1,[77],db)).get(77)).not.toContain('counseling');});
 it('preserves tenant-specific service opt-outs and never invents a missing membership',async()=>{
  await provider({role:'intern'});await db.execute('INSERT INTO provider_public_profiles VALUES(77,?)',[JSON.stringify({serviceOfferingsByAgency:{1:[]}})]);
  expect((await assignmentServicesForProviders(1,[77],db)).get(77)).toEqual([]);await expect(requireStaffCareEligibility(77,2,db)).rejects.toMatchObject({status:403});
 });
 const applicants=async()=>{
  for(let id=1;id<=36;id++){
   const agency=id<=32?1:2;
   await db.execute("INSERT INTO users(id,first_name,last_name,email,role,status) VALUES(?,'Synthetic',?,?,'staff','PROSPECTIVE')",[id,`Applicant ${id}`,`qa${id}@example.invalid`]);
   await db.execute("INSERT INTO user_agencies VALUES(?,?,NULL,1)",[id,agency]);
   await db.execute("INSERT INTO hiring_profiles VALUES(?,?,?,?,NULL,'2026-11-01 10:00:00',UTC_TIMESTAMP(),NULL)",[id,id,agency===1?11:22,id===2?'not_hired':'applied']);
  }
  await db.query("INSERT INTO users(id,first_name,last_name,role,status) VALUES(900,'Excluded','Guardian','client_guardian','PENDING_SETUP'),(901,'Excluded','Applicant','staff','PROSPECTIVE'); INSERT INTO user_agencies VALUES(900,1,NULL,1),(901,3,NULL,1),(901,1,NULL,1); INSERT INTO hiring_profiles VALUES(900,900,NULL,'applied',NULL,UTC_TIMESTAMP(),UTC_TIMESTAMP(),NULL),(901,901,33,'applied',NULL,UTC_TIMESTAMP(),UTC_TIMESTAMP(),NULL); INSERT INTO hiring_candidate_reviews VALUES(1,1,1,5,'Synthetic review',1,UTC_TIMESTAMP()),(2,1,3,1,'Excluded review',1,UTC_TIMESTAMP()); INSERT INTO tasks VALUES(1,1,1,'hiring',JSON_OBJECT('candidateUserId',1),'pending','Synthetic follow-up',DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY),UTC_TIMESTAMP(),UTC_TIMESTAMP(),1)");
 };
 it('executes actual MySQL directory queries with exact totals, 30-row pagination and tenant/role isolation',async()=>{
  await applicants();const first=await load({agencyId:'all',stage:'all'}),second=await load({agencyId:'all',stage:'all',page:2});
  expect(first.total).toBe(36);expect(first.rows).toHaveLength(30);expect(second.rows).toHaveLength(6);expect(new Set([...first.rows,...second.rows].map(r=>r.candidate_id)).size).toBe(36);expect(first.summary.notHired).toBe(1);
 });
 it('filters Not hired by bound search and valid sort',async()=>{await applicants();const result=await load({agencyId:1,stage:'not_hired',q:'Applicant 2',sort:'name'});expect(result.total).toBe(1);expect(result.rows[0].candidate_id).toBe(2);});
 it('uses native JSON task predicates and company-scoped rating aggregates',async()=>{await applicants();const result=await load({agencyId:1,attention:'overdue'});expect(result.rows).toHaveLength(1);expect(result.rows[0]).toMatchObject({candidate_id:1,average_rating:5,rating_count:1,open_tasks:1,overdue_tasks:1});});
 it('counts incomplete required setup but does not count completed requirements as overdue',async()=>{
  await applicants();await db.query("UPDATE users SET status='PREHIRE_REVIEW' WHERE id=3; UPDATE hiring_profiles SET stage='hired' WHERE candidate_user_id=3; INSERT INTO tasks VALUES(3,1,3,'document',NULL,'completed','Synthetic signed item',DATE_SUB(UTC_TIMESTAMP(),INTERVAL 2 DAY),UTC_TIMESTAMP(),UTC_TIMESTAMP(),1)");
  const row=(await load({agencyId:1,attention:'needs'})).rows.find(r=>r.candidate_id===3);expect(row).toMatchObject({open_tasks:0,overdue_tasks:0,attention_reason:'Pre-hire ready for review'});
 });
 it('treats hostile search/sort input as data and rejects unapproved or conflicting company scope',async()=>{await applicants();expect((await load({q:"%' OR 1=1 --",sort:'name; DROP TABLE users'})).total).toBe(0);expect((await db.query('SELECT COUNT(*) n FROM users'))[0][0].n).toBe(38);await expect(load({agencyId:3})).rejects.toMatchObject({status:403});await expect(loadHiringWorkspace({userId:50,companyId:2,query:{agencyId:1}},{db,companies})).rejects.toMatchObject({status:403});});
 it('reads reference timelines using native JSON and never crosses company or guardian boundaries',async()=>{
  await applicants();await db.query("INSERT INTO hiring_reference_requests VALUES(47,1,1,'Synthetic Referee',UTC_TIMESTAMP(),UTC_TIMESTAMP(),'completed'); INSERT INTO user_activity_log VALUES(1,1,1,'hiring_stage_changed',JSON_OBJECT('candidateUserId',1,'from','applied','to','review'),UTC_TIMESTAMP())");
  const result=await loadHiringTimeline({userId:50,candidateUserId:1,agencyId:1},{db,companies});expect(result.events.some(e=>e.target?.referenceRequestId===47)).toBe(true);expect(result.events.some(e=>e.id==='activity-1')).toBe(true);expect(JSON.stringify(result)).not.toContain('Excluded review');await expect(loadHiringTimeline({userId:50,candidateUserId:900,agencyId:1},{db,companies})).rejects.toMatchObject({status:404});
 });
 it('reads fresh workforce status before accepting company permissions',async()=>{
  await provider();await db.query("UPDATE users SET role='staff',sees_clients=0 WHERE id=77");
  const readAccess=vi.fn(async(_,id)=>({permissions:{has_hiring_access:id===2}}));
  expect((await hiringWorkspaceCompanies(77,{db,memberships:companies,readAccess,schemaReady:async()=>true})).map(a=>a.id)).toEqual([2]);
  await db.query("UPDATE users SET role='client_guardian' WHERE id=77");readAccess.mockClear();await expect(hiringWorkspaceCompanies(77,{db,memberships:companies,readAccess,schemaReady:async()=>true})).rejects.toMatchObject({status:403});expect(readAccess).not.toHaveBeenCalled();
 });
});
