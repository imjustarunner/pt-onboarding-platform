import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { restoreRecordedNotHired, normalizePendingNotHired, NOT_HIRED_RESTORE_REQUEST } from '../scopedNotHiredRestore.service.js';
let sqlite,db;
const expected=[[607,20,6],[717,23,1],[725,27,7],[745,29,1],[747,31,3],[757,32,3],[759,34,5],[764,37,3],[766,39,1],[788,60,16],[793,64,16],[796,66,17],[901,79,17]];
beforeEach(()=>{
  sqlite=new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE agencies(id INT,slug TEXT,is_active INT,is_archived INT);
    INSERT INTO agencies VALUES(2,'itsco',1,0);
    CREATE TABLE users(id INT,role TEXT,status TEXT,is_active INT,is_archived INT,archived_at TEXT,archived_by_user_id INT,archived_by_agency_id INT,
      passwordless_token TEXT,passwordless_token_expires_at TEXT,passwordless_token_purpose TEXT);
    CREATE TABLE hiring_profiles(id INT,candidate_user_id INT,stage TEXT,job_description_id INT);
    CREATE TABLE hiring_job_descriptions(id INT PRIMARY KEY,agency_id INT);
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT);
    CREATE TABLE user_activity_log(id INTEGER PRIMARY KEY,action_type TEXT,user_id INT,agency_id INT,metadata TEXT);`);
  for(const [id,profileId,jobId] of expected){
    sqlite.prepare("INSERT INTO users VALUES(?,'provider','ARCHIVED',0,0,'2026-11-01',12,NULL,NULL,NULL,NULL)").run(id);
    sqlite.prepare("INSERT INTO hiring_profiles VALUES(?,?,'not_hired',?)").run(profileId,id,jobId);
    sqlite.prepare('INSERT OR IGNORE INTO hiring_job_descriptions VALUES(?,2)').run(jobId);
    sqlite.prepare('INSERT INTO user_agencies VALUES(?,2,1)').run(id);
  }
  db={beginTransaction:async()=>sqlite.exec('BEGIN'),commit:vi.fn(async()=>sqlite.exec('COMMIT')),rollback:vi.fn(async()=>sqlite.exec('ROLLBACK')),
    execute:vi.fn(async(query,params=[])=>{
      if(query.startsWith('SELECT CURRENT_USER()'))return [[{principal:'authorized_operation@%',database_name:'onboarding_stage'}]];
      const sql=query.replace(/ FOR UPDATE/g,'');const statement=sqlite.prepare(sql);
      if(sql.startsWith('SELECT'))return [statement.all(...params)];
      const result=statement.run(...params);return [{insertId:Number(result.lastInsertRowid),affectedRows:result.changes}];
    })};
});
afterEach(()=>sqlite.close());
it('previews precisely the thirteen recorded decisions without changing anything',async()=>{
  expect(await restoreRecordedNotHired({db})).toMatchObject({recordsChecked:13,recordsNeedingCorrection:13,recordsChanged:0});
  expect(sqlite.prepare("SELECT COUNT(*) n FROM users WHERE status='ARCHIVED'").get().n).toBe(13);
});
it('restores visibility while retaining disabled access and adds automation-attributed evidence',async()=>{
  const result=await restoreRecordedNotHired({db,apply:true});expect(result.recordsChanged).toBe(13);
  expect(sqlite.prepare("SELECT COUNT(*) n FROM users WHERE status='INACTIVE_EMPLOYEE' AND is_active=0 AND is_archived=0").get().n).toBe(13);
  expect(sqlite.prepare("SELECT COUNT(*) n FROM hiring_profiles WHERE stage='not_hired'").get().n).toBe(13);
  const audit=sqlite.prepare('SELECT * FROM user_activity_log LIMIT 1').get();expect(audit.user_id).toBeNull();
  expect(JSON.parse(audit.metadata)).toMatchObject({automationActor:{actorUserId:null,requestId:NOT_HIRED_RESTORE_REQUEST,kind:'codex_scoped_operation'},before:{status:'ARCHIVED'},after:{isActive:0,isArchived:0}});
  expect((await restoreRecordedNotHired({db,apply:true})).recordsChanged).toBe(0);
  expect(sqlite.prepare('SELECT COUNT(*) n FROM user_activity_log').get().n).toBe(13);
});
it.each(["UPDATE hiring_profiles SET stage='applied' WHERE candidate_user_id=607", "UPDATE users SET is_active=1 WHERE id=607", "INSERT INTO user_agencies VALUES(607,6,1)", "UPDATE users SET role='client_guardian' WHERE id=607", "DELETE FROM hiring_profiles WHERE candidate_user_id=607"])('fails closed on changed scope: %s',async sql=>{
  sqlite.exec(sql);await expect(restoreRecordedNotHired({db,apply:true})).rejects.toThrow();
  expect(sqlite.prepare("SELECT COUNT(*) n FROM users WHERE status='INACTIVE_EMPLOYEE'").get().n).toBe(0);
});
it('rolls back every account if append-only evidence cannot be recorded',async()=>{
  sqlite.exec('DROP TABLE user_activity_log');await expect(restoreRecordedNotHired({db,apply:true})).rejects.toThrow();
  expect(sqlite.prepare("SELECT COUNT(*) n FROM users WHERE status='ARCHIVED'").get().n).toBe(13);
});

it('normalizes only the fixed pending workforce decisions and leaves guardians and unrelated employees alone',async()=>{
  sqlite.exec("INSERT INTO agencies VALUES(6,'nlu',1,0)");
  const pending=[[716,22,1,2],[758,33,7,2],[763,36,3,2],[767,40,3,2],[768,41,3,2],[770,42,7,2],[787,59,16,2],[790,62,null,6],[794,65,15,2],[888,77,15,2],[910,85,null,6],[912,86,null,6],[949,92,15,2],[961,94,21,6],[970,96,15,2],[1053,123,16,2],[1214,161,16,2],[1261,171,16,2],[1294,182,16,2],[1322,195,17,2],[1403,213,17,2],[1765,234,17,2]];
  for(const[id,profileId,jobId,agencyId]of pending){
    sqlite.prepare("INSERT INTO users VALUES(?,'provider','PROSPECTIVE',1,0,NULL,NULL,NULL,NULL,NULL,NULL)").run(id);
    sqlite.prepare("INSERT INTO hiring_profiles VALUES(?,?,'not_hired',?)").run(profileId,id,jobId);
    if(jobId)sqlite.prepare('INSERT OR IGNORE INTO hiring_job_descriptions VALUES(?,?)').run(jobId,agencyId);
    sqlite.prepare('INSERT INTO user_agencies VALUES(?,?,1)').run(id,agencyId);
  }
  sqlite.exec("INSERT INTO users VALUES(967,'client_guardian','PROSPECTIVE',1,0,NULL,NULL,NULL,NULL,NULL,NULL),(9000,'staff','ACTIVE_EMPLOYEE',1,0,NULL,NULL,NULL,NULL,NULL,NULL)");
  expect((await normalizePendingNotHired({db})).recordsNeedingCorrection).toBe(22);
  expect((await normalizePendingNotHired({db,apply:true})).recordsChanged).toBe(22);
  expect((await normalizePendingNotHired({db,apply:true})).recordsChanged).toBe(0);
  expect(sqlite.prepare('SELECT status,is_active FROM users WHERE id=967').get()).toMatchObject({status:'PROSPECTIVE',is_active:1});
  expect(sqlite.prepare('SELECT status,is_active FROM users WHERE id=9000').get()).toMatchObject({status:'ACTIVE_EMPLOYEE',is_active:1});
  expect(sqlite.prepare("SELECT COUNT(*) n FROM users WHERE status='ARCHIVED'").get().n).toBe(13);
});
