import { beforeAll, afterAll, beforeEach, describe, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { readFile } from 'node:fs/promises';

// Real SQL and transactions; only the external media provider is replaced.
const runtime = vi.hoisted(() => ({ db: null, beforeConnection: null }));
vi.mock('../../config/database.js', () => ({ default: {
  execute: (...args) => runtime.db.execute(...args),
  getConnection: async () => { if (runtime.beforeConnection) await runtime.beforeConnection(); return runtime.db.getConnection(); }
} }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: async userId => {
  const [rows] = await runtime.db.execute('SELECT agency_id AS id FROM user_agencies WHERE user_id=? AND is_active=1', [userId]); return rows;
} } }));
vi.mock('../../services/video.service.js', () => ({ isVideoConfigured: () => false, createOrGetRoom: vi.fn(), createAccessTokenAsync: vi.fn(), resolveVideoProjectId: () => null, completeRoom: vi.fn() }));
import { getWorkspaceOptions, composeProject, getFocus, addFocus, removeFocus, startProjectSession, joinProjectSession, updateProjectSession, endProjectSession } from '../taskWorkspace.controller.js';
import TaskProject from '../../models/TaskProject.model.js';

describe.runIf(process.env.MOBILE_MYSQL_TEST === '1')('Outlign real SQL, actor and agency boundaries', () => {
  const name = `outlign_release_${process.pid}`;
  let admin;
  const req = (userId = 1, extra = {}) => ({ user: { id: userId, role: 'provider' }, params: { id: 20, taskId: 10 }, query: { agencyId: 7, day: '2026-11-28' }, body: {}, ...extra });
  const call = async (handler, request) => {
    const res = { json: vi.fn(), status: vi.fn(function () { return this; }), set: vi.fn() }, next = vi.fn();
    await handler(request, res, next); return { res, error: next.mock.calls[0]?.[0] };
  };
  beforeAll(async () => {
    const options = { host: '127.0.0.1', port: Number(process.env.MOBILE_MYSQL_PORT || 3408), user: 'root', password: process.env.MOBILE_MYSQL_PASSWORD || '', multipleStatements: true, timezone: '+00:00' };
    admin = await mysql.createConnection(options);
    await admin.query(`CREATE DATABASE ${name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    runtime.db = mysql.createPool({ ...options, database: name, connectionLimit: 6 });
    await runtime.db.query(`
      CREATE TABLE agencies(id INT PRIMARY KEY, name VARCHAR(255));
      CREATE TABLE users(id INT PRIMARY KEY, first_name VARCHAR(50),last_name VARCHAR(50),title VARCHAR(50),role VARCHAR(50),is_assistant_account BOOLEAN DEFAULT 0,is_demo BOOLEAN DEFAULT 0,created_via_dev_fill BOOLEAN DEFAULT 0,is_active BOOLEAN DEFAULT 1,is_archived BOOLEAN DEFAULT 0,status VARCHAR(50) DEFAULT 'ACTIVE');
      CREATE TABLE user_agencies(user_id INT,agency_id INT,is_active BOOLEAN DEFAULT 1);
      CREATE TABLE task_lists(id INT PRIMARY KEY,agency_id INT,name VARCHAR(255),created_by_user_id INT);
      CREATE TABLE task_list_members(task_list_id INT,user_id INT,role VARCHAR(32));
      CREATE TABLE task_projects(id INT AUTO_INCREMENT PRIMARY KEY,agency_id INT,name VARCHAR(255),description TEXT,created_by_user_id INT,due_date DATE,status VARCHAR(32) DEFAULT 'active',is_starred BOOLEAN DEFAULT 0,created_at DATETIME DEFAULT CURRENT_TIMESTAMP,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE task_project_members(project_id INT,user_id INT,role VARCHAR(32),PRIMARY KEY(project_id,user_id));
      CREATE TABLE task_project_lists(project_id INT,task_list_id INT,PRIMARY KEY(project_id,task_list_id));
      CREATE TABLE tasks(id INT PRIMARY KEY,title VARCHAR(255),task_type VARCHAR(50) DEFAULT 'assigned',source_ref_type VARCHAR(80) NULL,status VARCHAR(32) DEFAULT 'pending',due_date DATE,assigned_to_agency_id INT,assigned_to_user_id INT,assigned_by_user_id INT,assigned_to_role VARCHAR(50),task_list_id INT,project_id INT,is_private BOOLEAN DEFAULT 0);
      CREATE TABLE task_assignees(task_id INT,user_id INT);
      CREATE TABLE task_action_items(id INT PRIMARY KEY,title VARCHAR(255),project_id INT,task_list_id INT,agency_id INT,status VARCHAR(32),assignee_user_id INT,created_by_user_id INT);
      CREATE TABLE task_audit_log(id INT AUTO_INCREMENT PRIMARY KEY,task_id INT,action_type VARCHAR(32),actor_user_id INT,metadata JSON);
    `);
    await runtime.db.query(await readFile(new URL('../../../../database/migrations/1889_task_workspace_focus_and_sessions.sql', import.meta.url), 'utf8'));
  });
  beforeEach(async () => {
    runtime.beforeConnection = null;
    for (const table of ['task_focus_items','task_project_sessions','task_audit_log','task_project_members','task_project_lists','task_assignees','task_action_items','tasks','task_projects','task_list_members','task_lists','user_agencies','users','agencies']) await runtime.db.query(`DELETE FROM ${table}`);
    await runtime.db.query(`
      INSERT INTO agencies VALUES(7,'Synthetic A'),(8,'Synthetic B');
      INSERT INTO users(id,first_name,last_name,role) VALUES(1,'Owner','Synthetic','provider'),(2,'Editor','Synthetic','provider'),(3,'Viewer','Synthetic','provider'),(4,'Other','Synthetic','admin'),(5,'Private','Synthetic','provider');
      INSERT INTO user_agencies(user_id,agency_id) VALUES(1,7),(1,8),(2,7),(3,7),(4,8),(5,7);
      INSERT INTO task_lists VALUES(5,7,'Shared A',1),(6,8,'Shared B',4),(7,7,'Unshared',5);
      INSERT INTO task_list_members VALUES(5,1,'admin'),(5,2,'editor'),(6,4,'admin'),(7,5,'admin');
      INSERT INTO task_projects(id,agency_id,name,created_by_user_id) VALUES(20,7,'Synthetic project',1),(99,8,'Other project',4);
      INSERT INTO task_project_members VALUES(20,1,'admin'),(20,2,'editor'),(20,3,'viewer');
      INSERT INTO tasks(id,title,assigned_to_agency_id,assigned_to_user_id,is_private,task_list_id) VALUES(10,'Own A',7,1,0,NULL),(11,'Own B',8,1,0,NULL),(12,'Private other',7,5,1,NULL),(13,'Personal',NULL,1,1,NULL),(14,'Shared A',7,5,0,5);
    `);
  });
  afterAll(async () => { await runtime.db?.end(); if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.end(); } });

  it('executes the options queries without leaking another agency or another person’s private work', async () => {
    const result = await call(getWorkspaceOptions, req()); expect(result.error).toBeUndefined();
    const options = result.res.json.mock.calls[0][0];
    expect(options.tasks.map(t => t.id).sort()).toEqual([10,13,14]);
    expect(options.users.map(u => u.id)).not.toContain(4);
    expect(options.lists.map(l => l.id)).toEqual([5]);
    expect(options.users[0]).not.toHaveProperty('email');
  });
  it('persists idempotent per-day/per-agency focus references without changing task records', async () => {
    const [before] = await runtime.db.query('SELECT * FROM tasks ORDER BY id');
    for (let n = 0; n < 2; n++) expect((await call(addFocus, req(1, { body: { agencyId: 7, day: '2026-11-28' } }))).error).toBeUndefined();
    expect((await runtime.db.query('SELECT * FROM task_focus_items'))[0]).toHaveLength(1);
    const result = await call(getFocus, req()); expect(result.res.json.mock.calls[0][0].map(t => t.id)).toEqual([10]);
    expect((await call(getFocus, req(1, { query: { agencyId: 8, day: '2026-11-28' } }))).res.json.mock.calls[0][0]).toEqual([]);
    expect((await call(removeFocus, req())).error).toBeUndefined();
    expect((await runtime.db.query('SELECT * FROM tasks ORDER BY id'))[0]).toEqual(before);
  });
  it('rechecks source access after a task moves and rejects out-of-agency administrators', async () => {
    await call(addFocus, req(1, { body: { agencyId: 7, day: '2026-11-28' } }));
    await runtime.db.query('UPDATE tasks SET assigned_to_agency_id=8 WHERE id=10');
    expect((await call(getFocus, req())).res.json.mock.calls[0][0]).toEqual([]);
    expect((await call(getWorkspaceOptions, req(4, { user: { id: 4, role: 'admin' } }))).error?.status).toBe(403);
    expect((await call(addFocus, req(1, { params: { taskId: 12 }, body: { agencyId: 7, day: '2026-11-28' } }))).error?.status).toBe(403);
  });
  it('commits metadata, membership, list and task attachments with the actual synthetic actor', async () => {
    const result = await call(composeProject, req(1, { params: {}, body: { agencyId: 7, name: 'Composed', memberIds: [2], listIds: [5], taskIds: [10,14] } }));
    expect(result.error).toBeUndefined(); const projectId = result.res.json.mock.calls[0][0].id;
    expect((await runtime.db.query('SELECT role FROM task_project_members WHERE project_id=? ORDER BY user_id', [projectId]))[0].map(m => m.role)).toEqual(['admin','editor']);
    expect((await TaskProject.listAttachedLists(projectId)).map(l => l.id)).toEqual([5]);
    expect((await runtime.db.query('SELECT project_id FROM tasks WHERE id IN (10,14)'))[0].map(t => t.project_id)).toEqual([projectId,projectId]);
    const [audit] = await runtime.db.query('SELECT actor_user_id,metadata FROM task_audit_log'); expect(audit).toHaveLength(2); expect(audit.every(row => row.actor_user_id === 1 && row.metadata.projectId === projectId)).toBe(true);
  });
  it('rolls back the entire composition when a task moves after options were read', async () => {
    runtime.beforeConnection = async () => { runtime.beforeConnection = null; await runtime.db.query('UPDATE tasks SET project_id=99 WHERE id=10'); };
    const result = await call(composeProject, req(1, { params: {}, body: { agencyId: 7, name: 'Must roll back', memberIds: [2], listIds: [5], taskIds: [10] } }));
    expect(result.error?.status).toBe(409);
    expect((await runtime.db.query("SELECT id FROM task_projects WHERE name='Must roll back'"))[0]).toEqual([]);
    expect((await runtime.db.query('SELECT * FROM task_project_lists'))[0]).toEqual([]);
    expect((await runtime.db.query('SELECT * FROM task_audit_log'))[0]).toEqual([]);
  });
  it('serializes simultaneous session starts and limits shared navigation/end to the host', async () => {
    const starts = await Promise.all([1,2].map(userId => call(startProjectSession, req(userId, { body: { mode: 'in_person' } }))));
    expect(starts.every(r => !r.error)).toBe(true);
    const sessions = starts.map(r => r.res.json.mock.calls[0][0].session); expect(sessions[0].instanceId).toBe(sessions[1].instanceId);
    const host = sessions[0].hostUserId, other = host === 1 ? 2 : 1;
    expect((await call(startProjectSession, req(3, { body: { mode: 'in_person' } }))).error?.status).toBe(403);
    expect((await call(joinProjectSession, req(3))).res.json.mock.calls[0][0].session.instanceId).toBe(sessions[0].instanceId);
    expect((await call(updateProjectSession, req(other, { body: { tab: 'tasks' } }))).error?.status).toBe(403);
    expect((await call(updateProjectSession, req(host, { body: { tab: 'tasks' } }))).error).toBeUndefined();
    expect((await call(endProjectSession, req(other))).error?.status).toBe(403);
    expect((await call(endProjectSession, req(host))).error).toBeUndefined();
    expect((await call(joinProjectSession, req(3))).error?.status).toBe(410);
  });
  it('expires sessions and restarts with a new instance and reset shared view', async () => {
    const old = await call(startProjectSession, req(1, { body: { mode: 'in_person' } }));
    await runtime.db.query("UPDATE task_project_sessions SET current_tab='whiteboard',expires_at=DATE_SUB(UTC_TIMESTAMP(),INTERVAL 1 SECOND)");
    expect((await call(joinProjectSession, req(3))).error?.status).toBe(410);
    const restarted = await call(startProjectSession, req(2, { body: { mode: 'in_person' } }));
    expect(restarted.error).toBeUndefined(); const session = restarted.res.json.mock.calls[0][0].session;
    expect(session.instanceId).not.toBe(old.res.json.mock.calls[0][0].session.instanceId); expect(session.tab).toBe('overview'); expect(session.hostUserId).toBe(2);
  });
});
