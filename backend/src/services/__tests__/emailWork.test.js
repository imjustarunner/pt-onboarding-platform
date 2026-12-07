import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
vi.mock('../../config/database.js', () => ({ default: {} }));
vi.mock('../communicationAccess.service.js', () => ({ requireConversationAccess: vi.fn() }));
vi.mock('../communicationResourcePrincipal.service.js', () => ({ resolveCommunicationResourcePrincipal: vi.fn() }));
vi.mock('../conversationTicketAssociation.service.js', () => ({ resolveConversationEmailTicket: vi.fn() }));
vi.mock('../supportTicketEmail.service.js', () => ({ resolveSupportTicketEmailThread: vi.fn() }));
vi.mock('../supportTicketDepartmentAccess.service.js', () => ({ canWorkDepartmentTicket: vi.fn(), ticketDepartmentKeys: vi.fn() }));
vi.mock('../ticketAssignment.service.js', () => ({ listEligibleTicketAssignees: vi.fn(), recordTicketAssignment: vi.fn() }));
vi.mock('../communicationRoutingProvenance.service.js', () => ({ recordExplicitAssignment: vi.fn() }));
import { getEmailWorkState, changeEmailWork } from '../emailWork.service.js';
import { displayedEmailWorkActivity, isCorrespondenceIntake } from '../emailWorkPolicy.js';

const databases = [];
afterEach(() => { for (const database of databases.splice(0)) database.close(); });

function fixture({ ticket = false, owner = null, role = 'support', privateMailbox = false } = {}) {
  const sql = new DatabaseSync(':memory:'); databases.push(sql);
  sql.function('UTC_TIMESTAMP', () => '2026-12-06T18:00:00.000Z');
  sql.function('IF', (condition, yes, no) => condition ? yes : no);
  sql.function('GREATEST', (a, b) => Number(a) > Number(b) ? a : b);
  sql.exec(`CREATE TABLE communication_inboxes(id INTEGER PRIMARY KEY,agency_id INTEGER,kind TEXT,owner_user_id INTEGER);
    CREATE TABLE communication_conversations(id INTEGER PRIMARY KEY,agency_id INTEGER,inbox_id INTEGER,channel TEXT,
      status TEXT,owner_user_id INTEGER,support_ticket_id INTEGER,archived_at TEXT,is_unknown_sender INTEGER DEFAULT 0);
    CREATE TABLE communication_messages(id INTEGER PRIMARY KEY,conversation_id INTEGER,send_status TEXT);
    CREATE TABLE support_tickets(id INTEGER PRIMARY KEY,agency_id INTEGER,status TEXT,claimed_by_user_id INTEGER,claimed_at TEXT,close_on_read INTEGER DEFAULT 0);
    CREATE TABLE support_ticket_messages(id INTEGER PRIMARY KEY,ticket_id INTEGER,is_deleted INTEGER DEFAULT 0);
    CREATE TABLE communication_work_reviews(agency_id INTEGER,conversation_id INTEGER,user_id INTEGER,activity_id INTEGER,reviewed_at TEXT,PRIMARY KEY(agency_id,conversation_id,user_id));
    CREATE TABLE communication_routing_assignments(agency_id INTEGER,conversation_id INTEGER,source TEXT,needs_review INTEGER,review_reason TEXT);
    CREATE TABLE communication_work_events(id INTEGER PRIMARY KEY,agency_id INTEGER,conversation_id INTEGER,ticket_id INTEGER,actor_user_id INTEGER,action TEXT,
      prior_status TEXT,next_status TEXT,prior_owner_user_id INTEGER,next_owner_user_id INTEGER,activity_id INTEGER);
    CREATE TABLE communication_conversation_reads(conversation_id INTEGER,user_id INTEGER,last_read_at TEXT);
    CREATE TABLE test_ticket_audits(ticket_id INTEGER,actor_user_id INTEGER,owner_user_id INTEGER);
    CREATE TABLE test_owner_provenance(conversation_id INTEGER,actor_user_id INTEGER,owner_user_id INTEGER,previous_owner_user_id INTEGER);
    INSERT INTO communication_inboxes VALUES(4,7,'${privateMailbox ? 'personal' : 'shared'}',${privateMailbox ? 2 : 'NULL'});
    INSERT INTO communication_conversations VALUES(10,7,4,'email','needs_reply',${owner ?? 'NULL'},${ticket ? 20 : 'NULL'},NULL,0);
    INSERT INTO communication_messages VALUES(80,10,'received');
    ${ticket ? `INSERT INTO support_tickets(id,agency_id,status,claimed_by_user_id) VALUES(20,7,'open',${owner ?? 'NULL'});
      INSERT INTO support_ticket_messages VALUES(90,20,0);` : ''}`);
  const calls = [], roles = new Map([[2, role], [3, 'support'], [4, 'provider']]);
  let pending = Promise.resolve(), auditFailure = false;
  const execute = async (query, values = []) => {
    calls.push({ query, values });
    if (auditFailure && query.startsWith('INSERT INTO communication_work_events')) throw new Error('audit unavailable');
    const translated = query.replace(/ FOR UPDATE/g, '').replace(/UTC_TIMESTAMP\(6\)/g, 'UTC_TIMESTAMP()')
      .replace(/ON DUPLICATE KEY UPDATE/g, 'ON CONFLICT(agency_id,conversation_id,user_id) DO UPDATE SET')
      .replace(/VALUES\((activity_id|reviewed_at)\)/g, 'excluded.$1');
    const statement = sql.prepare(translated);
    if (/^\s*SELECT/.test(translated)) return [statement.all(...values)];
    const result = statement.run(...values); return [{ affectedRows: result.changes, insertId: result.lastInsertRowid }];
  };
  const database = { execute, async getConnection() {
    let release;
    return { execute, async beginTransaction() {
      const previous = pending; pending = new Promise(resolve => { release = resolve; }); await previous;
      sql.exec('BEGIN');
    }, async commit() { sql.exec('COMMIT'); }, async rollback() { if (sql.isTransaction) sql.exec('ROLLBACK'); },
    release() { release?.(); } };
  } };
  const deps = { database,
    authorize: async (user, conversationId) => {
      if (!roles.has(Number(user.id))) throw Object.assign(new Error('unavailable'), { status: 404 });
      const row = sql.prepare(`SELECT c.*,i.kind AS inbox_kind,i.owner_user_id AS inbox_owner_user_id FROM communication_conversations c
        JOIN communication_inboxes i ON i.id=c.inbox_id WHERE c.id=?`).get(conversationId);
      if (!row || privateMailbox && Number(user.id) !== 2) throw Object.assign(new Error('unavailable'), { status: 404 });
      return row;
    },
    principal: async (user, agencyId) => {
      const role = roles.get(Number(user.id));
      if (Number(agencyId) !== 7 || !role) throw Object.assign(new Error('unavailable'), { status: 404 });
      return { principal: { id: Number(user.id), role } };
    },
    resolveTicket: async conversation => ticket ? { id: conversation.support_ticket_id } : null,
    canonicalTicket: async row => ({ canonicalTicketId: Number(row.id) }), ticketAccess: async user => ['support','admin'].includes(user.role),
    assignees: async () => [{ id: 2, first_name: 'A', last_name: 'Support' }, { id: 3, first_name: 'B', last_name: 'Support' }, { id: 4, first_name: 'Provider' }],
    recordTicketAssignment: async input => execute('INSERT INTO test_ticket_audits VALUES(?,?,?)', [input.ticketId,input.actorUserId,input.assigneeUserId]),
    recordExplicitAssignment: async input => execute('INSERT INTO test_owner_provenance VALUES(?,?,?,?)', [input.conversationId,input.actorUserId,input.ownerUserId,input.previousOwnerUserId])
  };
  const user = { id: 2, role: 'admin' }; // The active tenant role, not this input role, decides authority.
  const state = () => getEmailWorkState({ conversationId: 10, user }, deps);
  const command = async (action, options = {}, snapshot = null) => {
    snapshot ||= await state();
    return changeEmailWork({ conversationId: 10, user, action, expectedRevision: snapshot.work.revision,
      expectedActivityId: snapshot.work.activityId, ...options }, deps);
  };
  return { sql, deps, user, roles, calls, state, command, failAudit: () => { auditFailure = true; } };
}

describe('email work authority and independent review', () => {
  it('holds optional work commands on a recovery revision without mutating the email or review', async () => {
    const f = fixture();
    const before = await f.state();
    vi.stubEnv('CONVERSA_EMAIL_WORK_WRITE_HOLD', 'true');
    try {
      for (const action of ['claim', 'assign', 'status', 'review']) {
        await expect(f.command(action, { status: 'resolved' }, before)).rejects.toMatchObject({ status: 503, code: 'EMAIL_WORK_PAUSED' });
      }
      expect((await f.state()).work).toEqual(before.work);
      expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_work_events').get().n).toBe(0);
    } finally { vi.unstubAllEnvs(); }
    await expect(f.command('claim', {}, before)).resolves.toMatchObject({ work: { ownerUserId: 2 } });
  });
  it('claims the existing native email once under concurrent submissions without reading or creating a ticket', async () => {
    const f = fixture(), snapshot = await f.state();
    const results = await Promise.allSettled([f.command('claim', {}, snapshot), f.command('claim', {}, snapshot)]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(result => result.status === 'rejected').reason.status).toBe(409);
    expect(f.sql.prepare('SELECT owner_user_id FROM communication_conversations').get().owner_user_id).toBe(2);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_work_events').get().n).toBe(1);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_conversation_reads').get().n).toBe(0);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM support_tickets').get().n).toBe(0);
  });

  it('manager review covers displayed activity only, without changing owner, work or personal read', async () => {
    const f = fixture({ owner: 3 }), snapshot = await f.state();
    const reviewed = await f.command('review', {}, snapshot);
    expect(reviewed.work.review.isCurrent).toBe(true);
    expect(reviewed.work.ownerUserId).toBe(3); expect(reviewed.work.status).toBe('needs_reply');
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_conversation_reads').get().n).toBe(0);
    f.sql.exec("INSERT INTO communication_messages VALUES(81,10,'received')");
    expect((await f.state()).work.review.isCurrent).toBe(false);
    await expect(f.command('review', {}, snapshot)).rejects.toMatchObject({ status: 409 });
    const current = await f.state();
    await expect(f.command('review', { expectedActivityId: '80' }, current)).rejects.toMatchObject({ status: 409 });
    expect(f.sql.prepare('SELECT activity_id FROM communication_work_reviews').get().activity_id).toBe(80);
  });

  it('a newer unviewed message prevents resolution even if work metadata was refreshed', async () => {
    const f = fixture(); f.sql.exec("INSERT INTO communication_messages VALUES(81,10,'received')");
    await expect(f.command('status', { status: 'resolved', expectedActivityId: '80' })).rejects.toMatchObject({ status: 409 });
    expect((await f.state()).work.status).toBe('needs_reply');
  });

  it('changes canonical ticket work rather than trusting its stale mirror', async () => {
    const f = fixture({ ticket: true });
    f.sql.exec("UPDATE communication_conversations SET owner_user_id=99,status='resolved'");
    let state = await f.state(); expect(state.work.ownerUserId).toBe(null); expect(state.work.status).toBe('needs_reply');
    state = await f.command('claim', {}, state);
    expect(f.sql.prepare('SELECT claimed_by_user_id FROM support_tickets').get().claimed_by_user_id).toBe(2);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM test_ticket_audits').get().n).toBe(1);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM test_owner_provenance').get().n).toBe(0);
    expect(state.work.allowedStatuses).toEqual(['needs_reply','waiting_on_them','resolved']);
    await expect(f.command('status', { status: 'follow_up' }, state)).rejects.toMatchObject({ status: 400 });
    state = await f.command('status', { status: 'waiting_on_them' }, state);
    expect(f.sql.prepare('SELECT status FROM support_tickets').get().status).toBe('answered');
    await f.command('status', { status: 'resolved' }, state);
    expect(f.sql.prepare('SELECT status FROM support_tickets').get().status).toBe('closed');
    expect(f.sql.prepare('SELECT status FROM communication_conversations').get().status).toBe('resolved');
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_conversation_reads').get().n).toBe(0);
  });

  it('cannot use an admin role from another tenant to review or claim', async () => {
    const f = fixture({ role: 'provider' });
    const state = await f.state(); expect(state.work.canReview).toBe(false); expect(state.work.canClaim).toBe(false);
    await expect(f.command('review', {}, state)).rejects.toMatchObject({ status: 403 });
    await expect(f.command('claim', {}, state)).rejects.toMatchObject({ status: 403 });
  });

  it('rechecks revoked access and does not reveal assignee or review metadata', async () => {
    const f = fixture(), snapshot = await f.state(); f.roles.delete(2);
    await expect(f.command('status', { status: 'resolved' }, snapshot)).rejects.toMatchObject({ status: 404 });
    await expect(f.state()).rejects.toMatchObject({ status: 404 });
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_work_events').get().n).toBe(0);
  });

  it('does not let shared management assignment or review take over a personal mailbox', async () => {
    const f = fixture({ privateMailbox: true }); const state = await f.state();
    expect(state.work.canAssign).toBe(false); expect(state.work.canClaim).toBe(false); expect(state.work.canReview).toBe(false);
    expect(state.assignees).toEqual([]); expect(state.work.canResolve).toBe(true);
    await expect(f.command('assign', { ownerUserId: 3 }, state)).rejects.toMatchObject({ status: 403 });
  });

  it('records explicit assignment with prior ownership in the same transaction', async () => {
    const f = fixture({ owner: 4 }); await f.command('assign', { ownerUserId: 3 });
    expect(f.sql.prepare('SELECT * FROM test_owner_provenance').get()).toMatchObject({ owner_user_id: 3, previous_owner_user_id: 4, actor_user_id: 2 });
    expect(f.sql.prepare('SELECT owner_user_id FROM communication_conversations').get().owner_user_id).toBe(3);
  });

  it('rolls ownership and provenance back when attributable event storage fails', async () => {
    const f = fixture(), snapshot = await f.state(); f.failAudit();
    await expect(f.command('assign', { ownerUserId: 3 }, snapshot)).rejects.toThrow('audit unavailable');
    expect(f.sql.prepare('SELECT owner_user_id FROM communication_conversations').get().owner_user_id).toBe(null);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM test_owner_provenance').get().n).toBe(0);
  });

  it('excludes noneligible assignees and preserves department restrictions on canonical work', async () => {
    const f = fixture({ ticket: true });
    f.deps.ticketAccess = async user => Number(user.id) === 2;
    expect((await f.state()).assignees.map(row => row.id)).toEqual([2]);
    await expect(f.command('assign', { ownerUserId: 3 })).rejects.toMatchObject({ code: 'EMAIL_WORK_INVALID_ASSIGNEE' });
  });

  it('finishes pooled actor and assignee authorization before holding the command connection', async () => {
    const f = fixture({ ticket: true });
    const timeline = [];
    let connectionHeld = false;
    for (const key of ['authorize','principal','ticketAccess','assignees']) {
      const original = f.deps[key];
      f.deps[key] = async (...args) => {
        timeline.push(key);
        if (connectionHeld) throw new Error(`Pooled ${key} requested a second connection`);
        return original(...args);
      };
    }
    const acquire = f.deps.database.getConnection;
    f.deps.database.getConnection = async () => {
      timeline.push('acquire'); connectionHeld = true;
      const connection = await acquire();
      const release = connection.release;
      connection.release = () => { connectionHeld = false; timeline.push('release'); release(); };
      return connection;
    };
    await f.command('assign', { ownerUserId: 3 });
    const acquiredAt = timeline.indexOf('acquire'), releasedAt = timeline.indexOf('release');
    expect(timeline.slice(acquiredAt + 1, releasedAt)).toEqual([]);
    expect(timeline.slice(0, acquiredAt)).toContain('assignees');
    expect(f.sql.prepare('SELECT claimed_by_user_id FROM support_tickets').get().claimed_by_user_id).toBe(3);
  });

  it.each([
    ['ownership', 'UPDATE communication_conversations SET owner_user_id=4'],
    ['unknown sender', 'UPDATE communication_conversations SET is_unknown_sender=1'],
    ['private mailbox owner', 'UPDATE communication_inboxes SET owner_user_id=3'],
    ['private mailbox policy', "UPDATE communication_inboxes SET kind='personal'"],
    ['routing hold', "INSERT INTO communication_routing_assignments VALUES(7,10,'automatic_clinical',1,'ambiguous_provider')"]
  ])('rejects a %s change between policy preflight and the locked command', async (_label, mutation) => {
    const f = fixture(), snapshot = await f.state();
    const acquire = f.deps.database.getConnection;
    f.deps.database.getConnection = async () => { f.sql.exec(mutation); return acquire(); };
    await expect(f.command('claim', {}, snapshot)).rejects.toMatchObject({ status: 409 });
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM communication_work_events').get().n).toBe(0);
  });

  it('rejects a canonical audience change after assignee preflight without writing assignment', async () => {
    const f = fixture({ ticket: true });
    f.sql.exec("ALTER TABLE support_tickets ADD COLUMN topic TEXT DEFAULT 'general'");
    const snapshot = await f.state(), acquire = f.deps.database.getConnection;
    f.deps.database.getConnection = async () => { f.sql.exec("UPDATE support_tickets SET topic='people_operations'"); return acquire(); };
    await expect(f.command('assign', { ownerUserId: 3 }, snapshot)).rejects.toMatchObject({ status: 409 });
    expect(f.sql.prepare('SELECT claimed_by_user_id FROM support_tickets').get().claimed_by_user_id).toBe(null);
    expect(f.sql.prepare('SELECT COUNT(*) AS n FROM test_ticket_audits').get().n).toBe(0);
  });

  it('uses actual rendered source IDs without losing large integer precision', () => {
    expect(displayedEmailWorkActivity([{ id:'9007199254740993' },{ id:'9007199254740994',send_status:'preparing' }])).toBe('9007199254740993');
    expect(displayedEmailWorkActivity([{id: 5,support_ticket_message_id:'9007199254740993'}],true)).toBe('9007199254740993');
    expect(displayedEmailWorkActivity([],true)).toBe('0');
  });

  it('keeps human work-address replies as correspondence and does not reopen from automation or internal notes', () => {
    for (const value of [{}, { headers:{autoSubmitted:'no'}, fromEmail:'support@tenant.test' }, { headers:{} }]) expect(isCorrespondenceIntake(value)).toBe(true);
    for (const value of [{isAutoReply:true},{internalNote:true},{autoReplyKind:'school_group_notification'},{staffCopy:true},{headers:{autoSubmitted:'auto-replied'}}]) expect(isCorrespondenceIntake(value)).toBe(false);
  });
});
