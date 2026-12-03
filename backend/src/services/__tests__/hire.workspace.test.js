import {DatabaseSync} from 'node:sqlite';
import {beforeEach,afterEach,describe,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
vi.mock('../../models/User.model.js',()=>({default:{}}));
vi.mock('../agencyAccessProfiles.service.js',()=>({readAgencyAccess:vi.fn(),accessProfileSchemaReady:vi.fn()}));
import {hiringWorkspaceCompanies,loadHiringWorkspace,loadHiringTimeline,workspaceCandidate} from '../hiringWorkspace.service.js';
let sql,db;
const companies=async()=>[{id:1,name:'Consulting QA'},{id:2,name:'Studio QA'}];
beforeEach(()=>{
 sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,first_name TEXT,last_name TEXT,email TEXT,personal_email TEXT,role TEXT,status TEXT,is_archived INTEGER);
 CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER,is_active INTEGER);
 CREATE TABLE agencies(id INTEGER PRIMARY KEY,name TEXT);
 CREATE TABLE hiring_profiles(id INTEGER PRIMARY KEY,candidate_user_id INTEGER,job_description_id INTEGER,stage TEXT,applied_role TEXT,created_at TEXT,updated_at TEXT,interview_starts_at TEXT);
 CREATE TABLE hiring_job_descriptions(id INTEGER PRIMARY KEY,agency_id INTEGER,title TEXT);
 CREATE TABLE hire_journeys(user_id INTEGER PRIMARY KEY,agency_id INTEGER,prehire_completed_at TEXT,onboarding_started_at TEXT,onboarding_completed_at TEXT);
 CREATE TABLE user_communications(id INTEGER PRIMARY KEY,user_id INTEGER,agency_id INTEGER,template_type TEXT,channel TEXT,delivery_status TEXT,sent_at TEXT,metadata TEXT);
 CREATE TABLE hiring_interviews(id INTEGER PRIMARY KEY,candidate_user_id INTEGER,agency_id INTEGER,updated_at TEXT);
 CREATE TABLE hiring_notes(id INTEGER PRIMARY KEY,candidate_user_id INTEGER,created_at TEXT);
 CREATE TABLE hiring_candidate_reviews(id INTEGER PRIMARY KEY,candidate_user_id INTEGER,agency_id INTEGER,rating INTEGER,body TEXT,author_user_id INTEGER,created_at TEXT);
 CREATE TABLE tasks(id INTEGER PRIMARY KEY,assigned_to_agency_id INTEGER,assigned_to_user_id INTEGER,task_type TEXT,metadata TEXT,status TEXT,title TEXT,due_date TEXT,created_at TEXT,updated_at TEXT,is_required INTEGER DEFAULT 1);
 CREATE TABLE hiring_reference_requests(id INTEGER PRIMARY KEY,hiring_profile_id INTEGER,agency_id INTEGER,reference_name TEXT,sent_at TEXT,completed_at TEXT,status TEXT);
 CREATE TABLE user_activity_log(id INTEGER PRIMARY KEY,user_id INTEGER,agency_id INTEGER,action_type TEXT,metadata TEXT,created_at TEXT);
 INSERT INTO agencies VALUES(1,'Consulting QA'),(2,'Studio QA'),(3,'Private other company');
 INSERT INTO hiring_job_descriptions VALUES(11,1,'Operations'),(22,2,'Designer'),(33,3,'Private Role');`);
 for(let id=1;id<=36;id++){
  const agency=id<=32?1:2;
  sql.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?,?)').run(id,'QA',`Applicant ${id}`,`qa${id}@example.test`,null,'staff','PROSPECTIVE',0);
  sql.prepare('INSERT INTO user_agencies VALUES(?,?,1)').run(id,agency);
  sql.prepare('INSERT INTO hiring_profiles VALUES(?,?,?,?,?,?,?,?)').run(id,id,agency===1?11:22,id===2?'not_hired':'applied',null,'2026-11-01 10:00:00','2026-11-30 10:00:00',null);
 }
 sql.exec(`INSERT INTO users VALUES(900,'PRIVATE','Guardian','private@example.test',NULL,'client_guardian','PENDING_SETUP',0),(901,'PRIVATE','Applicant','private-app@example.test',NULL,'staff','PROSPECTIVE',0);
 INSERT INTO user_agencies VALUES(900,1,1),(901,3,1),(901,1,1);
 INSERT INTO hiring_profiles VALUES(900,900,NULL,'applied',NULL,'2026-11-01','2026-11-01',NULL),(901,901,33,'applied',NULL,'2026-11-01','2026-11-01',NULL);
 INSERT INTO hiring_candidate_reviews VALUES(1,1,1,5,'QA review',1,'2026-11-30 12:00:00'),(2,1,3,1,'PRIVATE REVIEW',1,'2026-12-01 12:00:00');
 INSERT INTO tasks VALUES(1,1,1,'hiring','{"candidateUserId":1}','pending','QA follow up','2026-11-29 12:00:00','2026-11-20','2026-11-30',1);`);
 db={execute:vi.fn(async(query,params=[])=>{
  const text=query.replaceAll('DATE_SUB(UTC_TIMESTAMP(),INTERVAL 7 DAY)',"datetime('2026-12-01 16:00:00','-7 days')")
    .replaceAll('UTC_TIMESTAMP()',"'2026-12-01 16:00:00'").replaceAll('GREATEST(', 'MAX(')
    .replace(/JSON_UNQUOTE\((JSON_EXTRACT\([^)]*\))\)/g,'$1')
    .replaceAll("CONCAT(first_name,' ',last_name)","(first_name || ' ' || last_name)")
    .replaceAll("CONCAT(u.first_name,' ',u.last_name)","(u.first_name || ' ' || u.last_name)");
  return [sql.prepare(text).all(...params)];
 })};
});
afterEach(()=>sql.close());
const load=query=>loadHiringWorkspace({userId:50,query},{db,companies});
describe('hiring workspace relational reads',()=>{
 it('paginates all authorized companies and never includes guardians or another company’s application',async()=>{
  const page=await load({agencyId:'all',stage:'all'});expect(page.total).toBe(36);expect(page.rows).toHaveLength(30);expect(page.summary.notHired).toBe(1);
  const second=await load({agencyId:'all',stage:'all',page:2});expect(second.rows).toHaveLength(6);
  expect([...page.rows,...second.rows].some(r=>r.candidate_id>=900)).toBe(false);
 });
 it('uses tenant-scoped invitation evidence and sorts newest hiring activity first',async()=>{
  sql.exec(`UPDATE users SET status='PENDING_SETUP' WHERE id IN (3,4);
   UPDATE hiring_profiles SET stage='hired' WHERE candidate_user_id IN (3,4);
   INSERT INTO user_communications VALUES
     (1,3,1,'pre_hire_admin_review_access','email','sent','2026-12-01 18:00:00',NULL),
     (2,4,1,'pre_hire_admin_review_access','email','sent','2026-12-01 19:00:00','{"testInboxRedirect":true}'),
     (3,4,2,'pre_hire_admin_review_access','email','sent','2026-12-01 20:00:00',NULL)`);
  const result=await load({agencyId:1,stage:'hired'});
  expect(result.rows.map(row=>row.stage_label)).toEqual(['Pre-hire invitation sent','Pre-hire setup']);
  expect(result.rows[0].last_activity_at).toBe('2026-12-01 18:00:00');
 });
 it('keeps Not hired directly searchable and sortable',async()=>{
  sql.exec("UPDATE users SET status='INACTIVE_EMPLOYEE' WHERE id=2");
  const result=await load({agencyId:1,stage:'not_hired',q:'Applicant 2',sort:'name'});expect(result.total).toBe(1);expect(result.rows[0].candidate_id).toBe(2);
 });
 it('returns actual scoped team ratings and overdue hiring tasks',async()=>{
  const result=await load({agencyId:1,attention:'overdue'});expect(result.rows).toHaveLength(1);expect(result.rows[0]).toMatchObject({candidate_id:1,average_rating:5,rating_count:1,overdue_tasks:1,needs_attention:true});
 });
 it('keeps a hired person with incomplete pre-hire documents in the active follow-up view',async()=>{
  sql.exec("UPDATE users SET status='PREHIRE_OPEN' WHERE id=3; UPDATE hiring_profiles SET stage='hired' WHERE candidate_user_id=3; INSERT INTO tasks VALUES(3,1,3,'document',NULL,'pending','Required acknowledgement','2026-11-25','2026-11-20','2026-11-26',1)");
  const result=await load({agencyId:1,stage:'active',attention:'overdue'});
  expect(result.rows.find(r=>r.candidate_id===3)).toMatchObject({stage:'hired',candidate_status:'PREHIRE_OPEN',needs_attention:true,open_tasks:1});
 });
 it('counts recently completed setup activity accurately and highlights a submitted pre-hire for staff review',async()=>{
  sql.exec("UPDATE users SET status='PREHIRE_REVIEW' WHERE id=3; UPDATE hiring_profiles SET stage='hired',updated_at='2026-01-01' WHERE candidate_user_id=3; INSERT INTO tasks VALUES(3,1,3,'document',NULL,'completed','Required acknowledgement','2026-11-25','2026-11-20','2026-12-01 14:00:00',1)");
  const result=await load({agencyId:1,attention:'needs'});const row=result.rows.find(r=>r.candidate_id===3);
  expect(row).toMatchObject({open_tasks:0,overdue_tasks:0,needs_attention:true,attention_reason:'Pre-hire ready for review',next_action:'Review pre-hire submission',last_activity_at:'2026-12-01 14:00:00'});
 });
 it('rejects unauthorized company requests before candidate queries',async()=>{await expect(load({agencyId:3})).rejects.toMatchObject({status:403});expect(db.execute).not.toHaveBeenCalled();});
 it('binds search input as data and keeps sort input out of SQL',async()=>{await load({q:"%' OR 1=1 --",sort:'name; DROP TABLE users'});expect(sql.prepare('SELECT count(*) AS n FROM users').get().n).toBe(38);expect(db.execute.mock.calls.at(-1)[0]).not.toContain('DROP TABLE');});
 it('honors a standalone company lock even for an authorized multi-company user',async()=>{const result=await loadHiringWorkspace({userId:50,query:{agencyId:'all'},companyId:2},{db,companies});expect(result.companies).toHaveLength(1);expect(result.rows.every(r=>r.agency_id===2)).toBe(true);await expect(loadHiringWorkspace({userId:50,query:{agencyId:1},companyId:2},{db,companies})).rejects.toMatchObject({status:403});});
 it('shows real history without confidential answers or out-of-company reviews',async()=>{sql.exec("INSERT INTO hiring_reference_requests VALUES(47,1,1,'QA Referee','2026-11-29','2026-11-30','completed')");const result=await loadHiringTimeline({userId:50,candidateUserId:1,agencyId:1},{db,companies});expect(result.events.some(e=>e.title.includes('Reference completed'))).toBe(true);expect(JSON.stringify(result)).not.toContain('PRIVATE REVIEW');expect(result.coverage).toContain('100');});
 it('denies a timeline from an unrelated company and a non-applicant guardian',async()=>{await expect(loadHiringTimeline({userId:50,candidateUserId:1,agencyId:3},{db,companies})).rejects.toMatchObject({status:403});await expect(loadHiringTimeline({userId:50,candidateUserId:900,agencyId:1},{db,companies})).rejects.toMatchObject({status:404});});
 it('does not label an old closed decision delinquent',()=>{expect(workspaceCandidate({stage:'not_hired',last_activity_at:'2020-01-01',overdue_tasks:3},new Date('2026-12-01'))).toMatchObject({needs_attention:false,attention_reason:null});});
});
describe('company-specific hiring authorization',()=>{
 it.each(['client_guardian','school_staff'])('denies a non-workforce %s account even if a saved permission is present',async role=>{
  const readAccess=vi.fn(async()=>({permissions:{has_hiring_access:true}}));
  await expect(hiringWorkspaceCompanies(50,{db:{execute:async()=>[[{id:50,role,is_active:1,status:'ACTIVE'}]]},memberships:companies,readAccess,schemaReady:async()=>true})).rejects.toMatchObject({status:403});
  expect(readAccess).not.toHaveBeenCalled();
 });
 it('uses each fresh local permission, not a global staff role',async()=>{
  const authDb={execute:vi.fn(async()=>[[{id:50,role:'staff',is_active:1,status:'ACTIVE',is_archived:0}]])};
  const readAccess=vi.fn(async(_,id)=>({permissions:{has_hiring_access:id===2}}));
  const result=await hiringWorkspaceCompanies(50,{db:authDb,memberships:companies,readAccess,schemaReady:async()=>true});expect(result.map(a=>a.id)).toEqual([2]);expect(readAccess).toHaveBeenCalledTimes(2);
 });
 it('does not fall back to broad staff access when company controls are unavailable',async()=>{const authDb={execute:vi.fn(async()=>[[{id:50,role:'staff',is_active:1,status:'ACTIVE'}]])};await expect(hiringWorkspaceCompanies(50,{db:authDb,memberships:companies,schemaReady:async()=>false})).rejects.toMatchObject({status:503});});
});
