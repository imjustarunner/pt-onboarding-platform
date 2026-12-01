import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../hiringWorkspace.service.js', () => ({ hiringWorkspaceCompanies: vi.fn() }));
import { recordNotHired } from '../hiringDecision.service.js';
import { hiringWorkspaceCompanies } from '../hiringWorkspace.service.js';
let sqlite, db, conn;
const input = { actorUserId: 3, agencyId: 2, candidateUserId: 50 };
beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,role TEXT,status TEXT,is_active INT,is_archived INT,is_assistant_account INT,
    passwordless_token TEXT,passwordless_token_expires_at TEXT,passwordless_token_purpose TEXT);
    CREATE TABLE hiring_profiles(id INTEGER PRIMARY KEY,candidate_user_id INT,stage TEXT,job_description_id INT,references_json TEXT,references_consent_json TEXT,updated_at TEXT);
    CREATE TABLE hiring_job_descriptions(id INTEGER PRIMARY KEY,agency_id INT);
    CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active INT);
    CREATE TABLE hiring_reference_requests(id INT,hiring_profile_id INT,agency_id INT,candidate_user_id INT,status TEXT,updated_at TEXT);
    INSERT INTO hiring_reference_requests VALUES(1,8,2,50,'sent',NULL),(2,8,2,50,'completed',NULL),(3,8,6,50,'sent',NULL);
    CREATE TABLE user_activity_log(id INTEGER PRIMARY KEY,action_type TEXT,user_id INT,agency_id INT,metadata TEXT);
    INSERT INTO users VALUES(50,'provider','PREHIRE_OPEN',1,0,0,'OLD_TOKEN','2026-12-31','prehire');
    INSERT INTO hiring_profiles VALUES(8,50,'hired',15,'[{"name":"Synthetic reference"}]','{"signed":true}','2026-11-01');
    INSERT INTO hiring_job_descriptions VALUES(15,2);
    INSERT INTO user_agencies VALUES(50,2,1);`);
  conn = { beginTransaction: async()=>sqlite.exec('BEGIN'), commit: vi.fn(async()=>sqlite.exec('COMMIT')),
    rollback: vi.fn(async()=>sqlite.exec('ROLLBACK')), release: vi.fn(),
    execute: vi.fn(async(query, params=[])=>{
      const sql = query.replace(/ FOR UPDATE/g, '');
      const statement = sqlite.prepare(sql);
      if (/^SELECT/.test(sql)) return [statement.all(...params)];
      const result = statement.run(...params);
      return [{ affectedRows: result.changes, insertId: Number(result.lastInsertRowid) }];
    }) };
  db = { getConnection: vi.fn(async()=>conn) };
  hiringWorkspaceCompanies.mockResolvedValue([{id:2}]);
});
afterEach(()=>sqlite.close());
const save = (change={})=>recordNotHired({...input,...change},{db});
it('allows a scoped hiring operator, retains reference evidence and records an inactive decision atomically', async()=>{
  expect(await save()).toMatchObject({ok:true,stage:'not_hired',status:'INACTIVE_EMPLOYEE'});
  expect(hiringWorkspaceCompanies).toHaveBeenCalledWith(3,{db});
  expect(sqlite.prepare('SELECT status,is_active,is_archived,passwordless_token FROM users').get()).toMatchObject({status:'INACTIVE_EMPLOYEE',is_active:0,is_archived:0,passwordless_token:null});
  expect(sqlite.prepare('SELECT * FROM hiring_profiles').get()).toMatchObject({stage:'not_hired',references_json:'[{"name":"Synthetic reference"}]',references_consent_json:'{"signed":true}'});
  const audit = sqlite.prepare('SELECT * FROM user_activity_log').get();
  expect(audit).toMatchObject({user_id:3,agency_id:2,action_type:'hiring_stage_changed'});
  expect(JSON.parse(audit.metadata)).toMatchObject({candidateUserId:50,from:'hired',to:'not_hired',referenceRequestsCancelled:1,after:{isActive:0,isArchived:0}});
  expect(sqlite.prepare('SELECT status FROM hiring_reference_requests ORDER BY id').all().map(row=>row.status)).toEqual(['cancelled','completed','sent']);
});
it('is idempotent and never adds duplicate decision events on retry', async()=>{
  await save(); expect(await save()).toMatchObject({alreadyApplied:true});
  expect(sqlite.prepare('SELECT COUNT(*) AS n FROM user_activity_log').get().n).toBe(1);
});
it('rolls back stage, account and tokens together if audit storage fails', async()=>{
  sqlite.exec('DROP TABLE user_activity_log');
  await expect(save()).rejects.toThrow();
  expect(sqlite.prepare('SELECT stage FROM hiring_profiles').get().stage).toBe('hired');
  expect(sqlite.prepare('SELECT status,passwordless_token FROM users').get()).toMatchObject({status:'PREHIRE_OPEN',passwordless_token:'OLD_TOKEN'});
  expect(sqlite.prepare('SELECT status FROM hiring_reference_requests WHERE id=1').get().status).toBe('sent');
  expect(conn.rollback).toHaveBeenCalled();
});
it('rejects removed permission and another company before opening a write transaction', async()=>{
  hiringWorkspaceCompanies.mockResolvedValue([]);
  await expect(save()).rejects.toMatchObject({status:403}); expect(db.getConnection).not.toHaveBeenCalled();
});
it('honors the standalone company lock', async()=>{
  await expect(save({companyId:6})).rejects.toMatchObject({status:403}); expect(db.getConnection).not.toHaveBeenCalled();
});
it.each(['ACTIVE_EMPLOYEE','COMPLETED','TERMINATED_PENDING','ARCHIVED'])('cannot use Not hired to terminate or restore a %s account', async status=>{
  sqlite.prepare('UPDATE users SET status=?').run(status);
  await expect(save()).rejects.toMatchObject({status:409});
  expect(sqlite.prepare('SELECT stage FROM hiring_profiles').get().stage).toBe('hired');
});
it.each(['client_guardian','client','school_admin'])('never changes a %s', async role=>{
  sqlite.prepare('UPDATE users SET role=?').run(role);
  await expect(save()).rejects.toMatchObject({status:404});
});
it('does not change global access for a person with another active affiliation', async()=>{
  sqlite.exec('INSERT INTO user_agencies VALUES(50,6,1)');
  await expect(save()).rejects.toMatchObject({status:409});
});
it('does not let a shared membership expose another company’s job', async()=>{
  sqlite.exec('UPDATE hiring_job_descriptions SET agency_id=6');
  await expect(save()).rejects.toMatchObject({status:404});
});
it('validates identifiers without accepting partial strings', async()=>{
  await expect(save({candidateUserId:'50x'})).rejects.toMatchObject({status:400});
  expect(db.getConnection).not.toHaveBeenCalled();
});
