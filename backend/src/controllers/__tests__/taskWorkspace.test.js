import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), getConnection: vi.fn(), agencies: vi.fn(), project: vi.fn(), member: vi.fn(), members: vi.fn(), lists: vi.fn(), configured: vi.fn(), room: vi.fn(), token: vi.fn(), complete: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute, getConnection: m.getConnection } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: m.agencies } }));
vi.mock('../../models/TaskProject.model.js', () => ({ default: { findById: m.project, findMembership: m.member, listMembers: m.members, listAttachedLists: m.lists } }));
vi.mock('../../services/video.service.js', () => ({ isVideoConfigured: m.configured, createOrGetRoom: m.room, createAccessTokenAsync: m.token, resolveVideoProjectId: () => 'synthetic-video-project', completeRoom: m.complete }));
import { composeProject, getWorkspaceOptions, getFocus, addFocus, removeFocus, startProjectSession, joinProjectSession, updateProjectSession, endProjectSession } from '../taskWorkspace.controller.js';
let db, active;
const req = (overrides = {}) => ({ user: { id: 1, role: 'provider' }, query: { agencyId: 7, day: '2026-11-28' }, params: { id: 20, taskId: 10 }, body: {}, ...overrides });
async function call(fn, request) { const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), set: vi.fn() }, next = vi.fn(); await fn(request, res, next); return { res, next }; }
beforeEach(() => {
  vi.resetAllMocks(); active = null;
  m.agencies.mockResolvedValue([{ id: 7 }]); m.project.mockResolvedValue({ id: 20, agency_id: 7, created_by_user_id: 1 }); m.member.mockResolvedValue({ role: 'editor' }); m.members.mockResolvedValue([{ user_id: 1, role: 'admin' }]); m.lists.mockResolvedValue([]);
  m.configured.mockReturnValue(true); m.room.mockResolvedValue({ sid: 'synthetic-room' }); m.token.mockResolvedValue('synthetic-token');
  m.execute.mockImplementation(async sql => {
    if (sql.includes('FROM users u JOIN user_agencies')) return [[{ id: 2, first_name: 'Synthetic' }]];
    if (sql.includes('FROM task_lists l LEFT JOIN')) return [[{ id: 5, agency_id: 7, name: 'Synthetic list' }]];
    if (sql.includes('FROM tasks t WHERE')) return [[{ id: 10, title: 'Synthetic task', assigned_to_agency_id: 7, project_id: null }]];
    if (sql.includes('FROM task_project_sessions')) return [[...(active ? [active] : [])]];
    return [{ affectedRows: 1 }];
  });
  db = { execute: vi.fn(async sql => {
    if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
    if (sql.includes('FROM task_project_sessions')) return [[...(active ? [active] : [])]];
    if (sql.includes('INSERT INTO task_project_sessions')) { active = { project_id: 20, session_key: 'session-one', host_user_id: 1, mode: 'in_person', current_tab: 'overview', expires_at: new Date('2026-11-29T00:00:00Z'), started_at: new Date('2026-11-28T16:00:00Z') }; return [{ affectedRows: 1 }]; }
    if (sql.includes('INSERT INTO task_projects')) return [{ insertId: 20 }];
    if (sql.includes('SELECT t.task_list_id FROM tasks')) return [[{ task_list_id: null }]];
    if (sql.includes('SELECT project_id FROM task_project_lists')) return [[]];
    return [{ affectedRows: 1 }];
  }), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  m.getConnection.mockResolvedValue(db);
});
describe('agency-scoped workspace', () => {
  it('returns minimal teammate fields to an ordinary agency member', async () => {
    const { res, next } = await call(getWorkspaceOptions, req()); expect(next).not.toHaveBeenCalled(); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ users: [{ id: 2, first_name: 'Synthetic' }] }));
    const query = m.execute.mock.calls.find(([sql]) => sql.includes('FROM users u JOIN user_agencies')); expect(query[0]).not.toMatch(/SELECT.*email/); expect(query[1]).toEqual([7]);
  });
  it('denies another agency even for an application administrator', async () => {
    const { next } = await call(getWorkspaceOptions, req({ user: { id: 1, role: 'admin' }, query: { agencyId: 8 } })); expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(m.execute).not.toHaveBeenCalled();
  });
  it('commits project details, teammate and task selections together', async () => {
    const { res, next } = await call(composeProject, req({ params: {}, body: { agencyId: 7, name: 'Synthetic project', memberIds: [2], listIds: [5], taskIds: [10] } }));
    expect(next).not.toHaveBeenCalled(); expect(res.status).toHaveBeenCalledWith(201); expect(db.commit).toHaveBeenCalledOnce(); expect(db.rollback).not.toHaveBeenCalled();
    expect(db.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO task_audit_log'))[1]).toEqual([10, 1, expect.stringContaining('project_workspace')]);
  });
  it('rolls back a concurrent task move instead of leaving a partial project', async () => {
    const fallback = db.execute.getMockImplementation(); db.execute.mockImplementation((sql, params) => sql.includes('SELECT t.task_list_id FROM tasks') ? Promise.resolve([[]]) : fallback(sql, params));
    const { next } = await call(composeProject, req({ params: {}, body: { agencyId: 7, name: 'Synthetic', taskIds: [10] } }));
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 409 })); expect(db.rollback).toHaveBeenCalledOnce(); expect(db.commit).not.toHaveBeenCalled(); expect(db.release).toHaveBeenCalledOnce();
  });
  it('rejects arbitrary members and lists before creating a project', async () => {
    const { next } = await call(composeProject, req({ params: {}, body: { agencyId: 7, name: 'Synthetic', memberIds: [999], listIds: [999] } })); expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(db.beginTransaction).not.toHaveBeenCalled();
  });
  it('does not allow editors to change project membership', async () => {
    m.project.mockResolvedValue({ id: 20, agency_id: 7, created_by_user_id: 9 }); m.member.mockResolvedValue({ role: 'editor' });
    const { next } = await call(composeProject, req({ body: { name: 'Synthetic', memberIds: [2] } })); expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
  });
  it('rejects invalid dates and cross-agency project moves', async () => {
    const a = await call(composeProject, req({ body: { name: 'Synthetic', dueDate: '2026-02-30' } })); expect(a.next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
    const b = await call(composeProject, req({ body: { name: 'Synthetic', agencyId: 8 } })); expect(b.next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
  });
});
describe('focus references', () => {
  it('requires task access and agency membership before adding a reference', async () => {
    m.execute.mockResolvedValue([[]]); const { next } = await call(addFocus, req({ body: { day: '2026-11-28', agencyId: 7 } })); expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(m.execute).toHaveBeenCalledTimes(1);
  });
  it('adds idempotently without mutating the source task', async () => {
    const { next } = await call(addFocus, req({ body: { day: '2026-11-28', agencyId: 7 } })); expect(next).not.toHaveBeenCalled();
    expect(m.execute.mock.calls.at(-1)).toEqual(['INSERT IGNORE INTO task_focus_items (user_id,task_id,agency_id,focus_day) VALUES (?,?,?,?)', [1,10,7,'2026-11-28']]);
    expect(m.execute.mock.calls.some(([sql]) => /UPDATE tasks|DELETE FROM tasks|INSERT INTO tasks/.test(sql))).toBe(false);
  });
  it('removes only the caller’s reference for the selected day', async () => {
    await call(removeFocus, req()); expect(m.execute).toHaveBeenCalledWith('DELETE FROM task_focus_items WHERE user_id=? AND task_id=? AND agency_id=? AND focus_day=?', [1,10,7,'2026-11-28']);
  });
  it('filters focus reads by the current agency and rechecks source access', async () => {
    await call(getFocus, req()); const [sql, values] = m.execute.mock.calls[0]; expect(sql).toContain('f.agency_id=?'); expect(sql).toContain('task_list_members'); expect(values.slice(0,3)).toEqual([1,'2026-11-28',7]);
  });
});
describe('project sessions', () => {
  it('starts an in-person session without provisioning video', async () => {
    const { next, res } = await call(startProjectSession, req({ body: { mode: 'in_person' } })); expect(next).not.toHaveBeenCalled(); expect(m.room).not.toHaveBeenCalled(); expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ session: expect.objectContaining({ mode: 'in_person' }) })); expect(db.release).toHaveBeenCalledOnce();
  });
  it('requires edit access to start and explicit project access to join', async () => {
    m.project.mockResolvedValue({ id: 20, agency_id: 7, created_by_user_id: 9 }); m.member.mockResolvedValue({ role: 'viewer' });
    const a = await call(startProjectSession, req({ body: { mode: 'video' } })); expect(a.next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    m.member.mockResolvedValue(null); const b = await call(joinProjectSession, req()); expect(b.next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(m.token).not.toHaveBeenCalled();
  });
  it('does not provision video when the environment is unconfigured', async () => {
    m.configured.mockReturnValue(false); const { next } = await call(startProjectSession, req({ body: { mode: 'video' } })); expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 503 })); expect(m.room).not.toHaveBeenCalled();
  });
  it('reuses the active session rather than creating duplicate rooms', async () => {
    active = { project_id: 20, host_user_id: 2, mode: 'in_person', started_at: '2026-11-28 16:00:00', expires_at: '2026-11-28 23:00:00' };
    const { next } = await call(startProjectSession, req({ body: { mode: 'video' } })); expect(next).not.toHaveBeenCalled(); expect(m.room).not.toHaveBeenCalled();
  });
  it('only issues media access for the actual authenticated participant and marks it no-store', async () => {
    active = { project_id: 20, host_user_id: 2, mode: 'video', room_sid: 'synthetic-room', started_at: new Date('2026-11-28T16:00:00Z'), expires_at: new Date('2026-11-28T23:00:00Z') };
    const { res, next } = await call(joinProjectSession, req()); expect(next).not.toHaveBeenCalled(); expect(m.token).toHaveBeenCalledWith(expect.objectContaining({ identity: 'user-1', expireTime: 1795906800 })); expect(res.set).toHaveBeenCalledWith('Cache-Control','no-store');
  });
  it('rejects non-host navigation and non-host end requests', async () => {
    m.execute.mockResolvedValue([{ affectedRows: 0 }]); const a = await call(updateProjectSession, req({ body: { tab: 'tasks' } })); expect(a.next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 }));
    active = { host_user_id: 2 }; m.execute.mockResolvedValue([[active]]); const b = await call(endProjectSession, req()); expect(b.next).toHaveBeenCalledWith(expect.objectContaining({ status: 403 })); expect(m.complete).not.toHaveBeenCalled();
  });
});
