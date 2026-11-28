import { randomUUID } from 'node:crypto';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import TaskProject from '../models/TaskProject.model.js';
import { ACTIVE_EMPLOYEE_SQL } from '../utils/staffEligibility.js';
import { isVideoConfigured, createOrGetRoom, createAccessTokenAsync, resolveVideoProjectId, completeRoom } from '../services/video.service.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const id = value => (typeof value === 'number' || (typeof value === 'string' && /^[1-9]\d*$/.test(value))) && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const manager = user => ['admin', 'support', 'supervisor', 'super_admin'].includes(user?.role) || !!user?.capabilities?.canManageHiring;
const taskAccess = `(t.assigned_to_user_id = ? OR t.assigned_by_user_id = ?
  OR EXISTS (SELECT 1 FROM task_assignees ta WHERE ta.task_id = t.id AND ta.user_id = ?)
  OR (COALESCE(t.is_private,0) = 0 AND EXISTS (SELECT 1 FROM task_list_members lm WHERE lm.task_list_id = t.task_list_id AND lm.user_id = ?))
  OR (COALESCE(t.is_private,0)=0 AND t.assigned_to_user_id IS NULL AND t.assigned_to_agency_id=? AND (t.assigned_to_role IS NULL OR t.assigned_to_role=?)))`;
const uidParams = (uid, role, agencyId) => [uid, uid, uid, uid, agencyId, role || ''];
const taskAgency = `(t.assigned_to_agency_id = ?
  OR EXISTS (SELECT 1 FROM task_lists l WHERE l.id=t.task_list_id AND l.agency_id=?)
  OR EXISTS (SELECT 1 FROM task_projects p WHERE p.id=t.project_id AND p.agency_id=?)
  OR (t.assigned_to_agency_id IS NULL AND t.task_list_id IS NULL AND t.project_id IS NULL))`;
const agencyParams = agencyId => [agencyId, agencyId, agencyId];
const handler = fn => async (req, res, next) => { try { if (!id(req.user?.id)) throw fail('Sign in required.', 401); await fn(req, res); } catch (e) { next(e); } };

async function agencyAccess(user, agencyId) {
  if (!id(agencyId) || !(await User.getAgencies(user.id)).some(a => Number(a.id) === Number(agencyId))) throw fail('Agency membership required.', 403);
}

export async function workspaceAccess(user, projectId, { edit = false, admin = false } = {}) {
  if (!id(projectId)) throw fail('Invalid project.');
  const project = await TaskProject.findById(projectId);
  if (!project) throw fail('Project not found.', 404);
  await agencyAccess(user, project.agency_id);
  const membership = await TaskProject.findMembership(projectId, user.id);
  const role = Number(project.created_by_user_id) === Number(user.id) || manager(user) ? 'admin' : membership?.role;
  if (!role || (edit && !['admin', 'editor'].includes(role)) || (admin && role !== 'admin')) throw fail('Project access required.', 403);
  return { project, role };
}

async function options(user, agencyId) {
  await agencyAccess(user, agencyId);
  const uid = Number(user.id);
  const [users, lists, tasks, actions] = await Promise.all([
    pool.execute(`SELECT DISTINCT u.id, u.first_name, u.last_name, u.title, u.role
      FROM users u JOIN user_agencies ua ON ua.user_id = u.id
      WHERE ua.agency_id = ? AND ${ACTIVE_EMPLOYEE_SQL} ORDER BY u.first_name, u.last_name`, [agencyId]),
    pool.execute(`SELECT l.id, l.name, l.agency_id, u.first_name AS owner_first_name, u.last_name AS owner_last_name,
      (SELECT COUNT(*) FROM tasks t WHERE t.task_list_id = l.id AND COALESCE(t.is_private,0) = 0) AS task_count,
      (SELECT COUNT(*) FROM task_list_members m WHERE m.task_list_id = l.id) AS member_count,
      (SELECT MIN(project_id) FROM task_project_lists pl WHERE pl.task_list_id = l.id) AS project_id
      FROM task_lists l LEFT JOIN users u ON u.id = l.created_by_user_id WHERE l.agency_id = ?
      AND (l.created_by_user_id = ? OR EXISTS (SELECT 1 FROM task_list_members m WHERE m.task_list_id = l.id AND m.user_id = ?))
      ORDER BY l.name`, [agencyId, uid, uid]),
    pool.execute(`SELECT t.id, t.title, t.status, t.project_id, t.task_list_id, t.due_date, t.task_type
      FROM tasks t WHERE ${taskAgency} AND ${taskAccess}
      AND t.status NOT IN ('completed','overridden') ORDER BY t.due_date IS NULL, t.due_date, t.id`, [...agencyParams(agencyId), ...uidParams(uid, user.role, agencyId)]),
    ['admin', 'support', 'super_admin'].includes(user.role) ? pool.execute(`SELECT a.id, a.title, a.project_id, a.task_list_id FROM task_action_items a
      WHERE a.agency_id = ? AND a.status NOT IN ('completed','cancelled')
      AND (a.assignee_user_id = ? OR a.created_by_user_id = ?) ORDER BY a.id DESC`, [agencyId, uid, uid]) : Promise.resolve([[]])
  ]);
  return { users: users[0], lists: lists[0], tasks: tasks[0], actions: actions[0] };
}

export const getWorkspaceOptions = handler(async (req, res) => {
  res.json(await options(req.user, id(req.query.agencyId)));
});

function ids(values) {
  if (!Array.isArray(values) || values.length > 500 || values.some(v => !id(v))) throw fail('Invalid selection.');
  return [...new Set(values.map(Number))];
}

// Metadata, membership, and work attachments commit together. A failed selection cannot leave a half-created project.
export const composeProject = handler(async (req, res) => {
  const projectId = req.params.id ? id(req.params.id) : null;
  if (req.params.id !== undefined && !projectId) throw fail('Invalid project.');
  const access = projectId ? await workspaceAccess(req.user, projectId, { edit: true }) : null;
  const body = req.body || {}, agencyId = access?.project.agency_id || id(body.agencyId);
  if (access && body.agencyId && Number(body.agencyId) !== Number(agencyId)) throw fail('A project cannot move between agencies.');
  const name = String(body.name || '').trim(), description = String(body.description || '').trim();
  if (!name || name.length > 255 || description.length > 10000) throw fail('Provide a project name of up to 255 characters.');
  const dueDate = body.dueDate || null;
  if (dueDate) day(dueDate);
  const memberIds = ids(body.memberIds || []), listIds = ids(body.listIds || []), taskIds = ids(body.taskIds || []), actionIds = ids(body.actionIds || []);
  const available = await options(req.user, agencyId);
  const valid = (selected, rows) => selected.every(value => rows.some(r => Number(r.id) === value));
  const existingMembers = projectId ? await TaskProject.listMembers(projectId) : [];
  const existingLists = projectId ? await TaskProject.listAttachedLists(projectId) : [];
  if (!valid(memberIds, [...available.users, ...existingMembers.map(m => ({ id: m.user_id }))]) || !valid(listIds, [...available.lists, ...existingLists])) throw fail('A selected teammate or list is unavailable in this agency.', 403);
  if (!valid(taskIds, available.tasks.filter(t => !t.project_id || Number(t.project_id) === projectId)) || !valid(actionIds, available.actions.filter(t => !t.project_id || Number(t.project_id) === projectId))) throw fail('A selected work item is unavailable.', 403);
  if (available.lists.some(l => listIds.includes(Number(l.id)) && l.project_id && Number(l.project_id) !== projectId)) throw fail('A selected list belongs to another project.', 409);
  if (access?.role !== 'admin' && access) {
    const current = existingMembers.map(m => Number(m.user_id)).sort((a,b) => a-b);
    const chosen = [...memberIds].sort((a,b) => a-b);
    if (JSON.stringify(current) !== JSON.stringify(chosen)) throw fail('Only project administrators can change teammates.', 403);
  }
  const db = await pool.getConnection();
  let savedId = projectId;
  try {
    await db.beginTransaction();
    // Serializes composition and attachment changes for this agency.
    await db.execute('SELECT id FROM agencies WHERE id = ? FOR UPDATE', [agencyId]);
    if (!savedId) {
      const [created] = await db.execute('INSERT INTO task_projects (agency_id,name,description,created_by_user_id,due_date) VALUES (?,?,?,?,?)', [agencyId, name, description || null, req.user.id, dueDate]);
      savedId = created.insertId;
      await db.execute("INSERT INTO task_project_members (project_id,user_id,role) VALUES (?,?,'admin')", [savedId, req.user.id]);
    } else await db.execute('UPDATE task_projects SET name=?, description=?, due_date=? WHERE id=?', [name, description || null, dueDate, savedId]);
    const creator = Number(access?.project.created_by_user_id || req.user.id);
    for (const member of existingMembers) {
      if (Number(member.user_id) !== creator && !memberIds.includes(Number(member.user_id))) await db.execute('DELETE FROM task_project_members WHERE project_id=? AND user_id=?', [savedId, member.user_id]);
    }
    for (const userId of memberIds.filter(uid => !existingMembers.some(m => Number(m.user_id) === uid) && uid !== creator)) {
      await db.execute("INSERT INTO task_project_members (project_id,user_id,role) VALUES (?,?,'editor')", [savedId, userId]);
    }
    for (const list of existingLists) if (!listIds.includes(Number(list.id))) await db.execute('DELETE FROM task_project_lists WHERE project_id=? AND task_list_id=?', [savedId, list.id]);
    for (const listId of listIds) {
      const [links] = await db.execute('SELECT project_id FROM task_project_lists WHERE task_list_id=? FOR UPDATE', [listId]);
      if (links.some(l => Number(l.project_id) !== Number(savedId))) throw fail('A list was attached to another project. Refresh and retry.', 409);
      await db.execute('INSERT IGNORE INTO task_project_lists (project_id,task_list_id) VALUES (?,?)', [savedId, listId]);
    }
    for (const taskId of taskIds) {
      const [rows] = await db.execute(`SELECT t.task_list_id FROM tasks t WHERE t.id=? AND (t.project_id IS NULL OR t.project_id=?) AND ${taskAgency} AND ${taskAccess} FOR UPDATE`, [taskId, savedId, ...agencyParams(agencyId), ...uidParams(req.user.id, req.user.role, agencyId)]);
      if (!rows.length) throw fail('A task moved to another project. Refresh and retry.', 409);
      if (rows[0].task_list_id) {
        const [links] = await db.execute('SELECT project_id FROM task_project_lists WHERE task_list_id=?', [rows[0].task_list_id]);
        if (links.some(l => Number(l.project_id) !== Number(savedId))) throw fail('A task’s shared list belongs to another project.', 409);
      }
      await db.execute('UPDATE tasks SET project_id=?, assigned_to_agency_id=COALESCE(assigned_to_agency_id,?) WHERE id=?', [savedId, agencyId, taskId]);
      await db.execute("INSERT INTO task_audit_log (task_id,action_type,actor_user_id,metadata) VALUES (?,'updated',?,?)", [taskId, req.user.id, JSON.stringify({ source: 'project_workspace', projectId: savedId })]);
    }
    for (const actionId of actionIds) {
      const [rows] = await db.execute('SELECT task_list_id FROM task_action_items WHERE id=? AND (project_id IS NULL OR project_id=?) AND agency_id=? AND (assignee_user_id=? OR created_by_user_id=?) FOR UPDATE', [actionId, savedId, agencyId, req.user.id, req.user.id]);
      if (!rows.length) throw fail('An action item moved to another project. Refresh and retry.', 409);
      if (rows[0].task_list_id) {
        const [links] = await db.execute('SELECT project_id FROM task_project_lists WHERE task_list_id=?', [rows[0].task_list_id]);
        if (links.some(l => Number(l.project_id) !== Number(savedId))) throw fail('An action item’s shared list belongs to another project.', 409);
      }
      await db.execute('UPDATE task_action_items SET project_id=? WHERE id=?', [savedId, actionId]);
    }
    await db.commit();
  } catch (e) { await db.rollback(); throw e; } finally { db.release(); }
  res.status(projectId ? 200 : 201).json(await TaskProject.findById(savedId));
});

function day(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) || !Number.isFinite(Date.parse(`${value}T12:00:00Z`)) || new Date(`${value}T12:00:00Z`).toISOString().slice(0,10) !== value) throw fail('A valid local focus day is required.');
  return value;
}

export const getFocus = handler(async (req, res) => {
  const focusDay = day(req.query.day), agencyId = id(req.query.agencyId);
  await agencyAccess(req.user, agencyId);
  const [rows] = await pool.execute(`SELECT t.id, t.title, t.task_type, t.status, t.due_date, t.assigned_to_agency_id
    FROM task_focus_items f JOIN tasks t ON t.id=f.task_id
    WHERE f.user_id=? AND f.focus_day=? AND f.agency_id=? AND ${taskAgency} AND ${taskAccess} ORDER BY f.created_at, t.id`, [req.user.id, focusDay, agencyId, ...agencyParams(agencyId), ...uidParams(req.user.id, req.user.role, agencyId)]);
  res.json(rows);
});

export const addFocus = handler(async (req, res) => {
  const taskId = id(req.params.taskId), focusDay = day(req.body?.day), agencyId = id(req.body?.agencyId);
  await agencyAccess(req.user, agencyId);
  const [rows] = await pool.execute(`SELECT t.assigned_to_agency_id FROM tasks t WHERE t.id=? AND ${taskAgency} AND ${taskAccess}`, [taskId, ...agencyParams(agencyId), ...uidParams(req.user.id, req.user.role, agencyId)]);
  if (!rows.length) throw fail('Task access required.', 403);
  await pool.execute('INSERT IGNORE INTO task_focus_items (user_id,task_id,agency_id,focus_day) VALUES (?,?,?,?)', [req.user.id, taskId, agencyId, focusDay]);
  res.json({ ok: true });
});

export const removeFocus = handler(async (req, res) => {
  await agencyAccess(req.user, id(req.query.agencyId));
  await pool.execute('DELETE FROM task_focus_items WHERE user_id=? AND task_id=? AND agency_id=? AND focus_day=?', [req.user.id, id(req.params.taskId), id(req.query.agencyId), day(req.query.day)]);
  res.json({ ok: true });
});

const utcIso = value => value instanceof Date ? value.toISOString() : `${String(value).replace(' ', 'T').replace(/Z$/, '')}Z`;
const sessionDto = row => row ? { instanceId: row.session_key, projectId: row.project_id, hostUserId: row.host_user_id, mode: row.mode, tab: row.current_tab, revision: row.revision, startedAt: utcIso(row.started_at), expiresAt: utcIso(row.expires_at) } : null;
async function activeSession(projectId, db = pool) {
  const [rows] = await db.execute('SELECT * FROM task_project_sessions WHERE project_id=? AND ended_at IS NULL AND expires_at>UTC_TIMESTAMP()', [projectId]);
  return rows[0] || null;
}
export const getProjectSession = handler(async (req, res) => {
  await workspaceAccess(req.user, req.params.id);
  res.json({ session: sessionDto(await activeSession(req.params.id)), videoConfigured: isVideoConfigured() });
});
export const startProjectSession = handler(async (req, res) => {
  await workspaceAccess(req.user, req.params.id, { edit: true });
  const mode = req.body?.mode;
  if (!['in_person', 'video'].includes(mode)) throw fail('Choose video or in-person.');
  if (mode === 'video' && !isVideoConfigured()) throw fail('Video is unavailable. Start an in-person workspace instead.', 503);
  const db = await pool.getConnection(), lock = `project-session:${req.params.id}`;
  try {
    const [[held]] = await db.execute('SELECT GET_LOCK(?,5) AS acquired', [lock]);
    if (!Number(held.acquired)) throw fail('Meeting is starting. Try again.', 409);
    let session = await activeSession(req.params.id, db);
    if (!session) {
      const room = mode === 'video' ? await createOrGetRoom(`task-project-${req.params.id}`) : null;
      if (mode === 'video' && !room?.sid) throw fail('Unable to start video.', 503);
      await db.execute(`INSERT INTO task_project_sessions (project_id,session_key,host_user_id,mode,room_sid,started_at,expires_at)
        VALUES (?,?,?,?,?,UTC_TIMESTAMP(),DATE_ADD(UTC_TIMESTAMP(),INTERVAL 8 HOUR))
        ON DUPLICATE KEY UPDATE session_key=VALUES(session_key),host_user_id=VALUES(host_user_id),mode=VALUES(mode),room_sid=VALUES(room_sid),current_tab='overview',revision=revision+1,started_at=VALUES(started_at),expires_at=VALUES(expires_at),ended_at=NULL`, [req.params.id, randomUUID(), req.user.id, mode, room?.sid || null]);
      session = await activeSession(req.params.id, db);
    }
    res.json({ session: sessionDto(session) });
  } finally { await db.execute('SELECT RELEASE_LOCK(?)', [lock]).catch(() => {}); db.release(); }
});
export const joinProjectSession = handler(async (req, res) => {
  await workspaceAccess(req.user, req.params.id);
  const session = await activeSession(req.params.id);
  if (!session) throw fail('This meeting has ended.', 410);
  const token = session.mode === 'video' ? await createAccessTokenAsync({ roomSid: session.room_sid, identity: `user-${req.user.id}`, metadata: { userId: req.user.id, name: req.user.first_name || 'Project teammate' }, expireTime: Math.floor(new Date(utcIso(session.expires_at)).getTime() / 1000) }) : null;
  if (session.mode === 'video' && !token) throw fail('Video is unavailable. Try joining again.', 503);
  res.set('Cache-Control', 'no-store');
  res.json({ session: sessionDto(session), video: token ? { token, sessionId: session.room_sid, apiKey: resolveVideoProjectId() } : null });
});
export const updateProjectSession = handler(async (req, res) => {
  await workspaceAccess(req.user, req.params.id);
  if (!['overview','tasks','lists','documents','activity','whiteboard'].includes(req.body?.tab)) throw fail('Invalid project view.');
  const [result] = await pool.execute(`UPDATE task_project_sessions SET current_tab=?,revision=revision+1 WHERE project_id=? AND host_user_id=? AND ended_at IS NULL AND expires_at>UTC_TIMESTAMP()`, [req.body.tab, req.params.id, req.user.id]);
  if (!result.affectedRows) throw fail('Only the active meeting presenter can change the shared view.', 403);
  res.json({ ok: true });
});
export const endProjectSession = handler(async (req, res) => {
  await workspaceAccess(req.user, req.params.id);
  const session = await activeSession(req.params.id);
  if (!session || Number(session.host_user_id) !== Number(req.user.id)) throw fail('Only the meeting host can end it.', 403);
  await pool.execute('UPDATE task_project_sessions SET ended_at=UTC_TIMESTAMP() WHERE project_id=? AND host_user_id=?', [req.params.id, req.user.id]);
  if (session.room_sid) await completeRoom(session.room_sid, { reason: 'project_session_ended' });
  res.json({ ok: true });
});
