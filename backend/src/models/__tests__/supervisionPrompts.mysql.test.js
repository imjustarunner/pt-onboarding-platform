/** Disposable localhost MySQL only; never reads application credentials. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';

const fixture = vi.hoisted(() => ({ schema: `codex_supervision_prompts_${process.pid}_${Date.now()}` }));
vi.mock('../../config/database.js', async () => ({
  onTableWrite: () => {},
  default: (await import('mysql2/promise')).default.createPool({
    host: '127.0.0.1', port: Number(process.env.SCHEDULING_TEST_MYSQL_PORT || 1),
    user: 'root', password: '', database: fixture.schema, timezone: '+00:00', connectionLimit: 2
  })
}));
import pool from '../../config/database.js';
import SupervisionSession from '../SupervisionSession.model.js';

describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT)('supervision dashboard prompts after leaving and ending', () => {
  let admin, created = false;
  const list = (userId = 20, agencyId = 2) => SupervisionSession.listPromptSessionsForUser({
    userId, agencyId, now: new Date('2026-12-03T17:26:00Z')
  });
  beforeAll(async () => {
    admin = await mysql.createConnection({ host: '127.0.0.1', port: Number(process.env.SCHEDULING_TEST_MYSQL_PORT), user: 'root', password: '' });
    await admin.query(`CREATE DATABASE ${fixture.schema}`); created = true;
    await pool.query('CREATE TABLE users (id INT PRIMARY KEY, first_name VARCHAR(50), last_name VARCHAR(50), preferred_name VARCHAR(50))');
    await pool.query(`CREATE TABLE supervision_sessions (id INT PRIMARY KEY, agency_id INT, session_type VARCHAR(30),
      supervisor_user_id INT, supervisee_user_id INT, start_at DATETIME, end_at DATETIME, status VARCHAR(30),
      live_ended_at DATETIME, finalized_at DATETIME, google_meet_link TEXT, modality VARCHAR(30), notes TEXT)`);
    await pool.query(`CREATE TABLE supervision_session_attendees (id INT PRIMARY KEY, session_id INT, user_id INT,
      participant_role VARCHAR(30), is_required BOOLEAN)`);
    await pool.query("INSERT INTO users VALUES (10, 'Test', 'Supervisor', NULL)");
  });
  beforeEach(async () => {
    await pool.query('DELETE FROM supervision_session_attendees');
    await pool.query('DELETE FROM supervision_sessions');
    await pool.query(`INSERT INTO supervision_sessions (id, agency_id, session_type, supervisor_user_id,
      supervisee_user_id, start_at, end_at, status) VALUES (1, 2, 'individual', 10, 20,
      '2026-12-03 17:00:00', '2026-12-03 18:00:00', 'SCHEDULED')`);
  });
  afterAll(async () => {
    await pool.end();
    if (created) await admin.query(`DROP DATABASE ${fixture.schema}`);
    await admin?.end();
  });
  it('removes a meeting ended before its scheduled finish while retaining leave-only rejoin eligibility', async () => {
    expect(await list()).toEqual([expect.objectContaining({ id: 1, isRequired: true })]);
    // Leaving video does not end the session. The supervisor can still close it later.
    await pool.query("UPDATE supervision_sessions SET status='IN_PROGRESS' WHERE id=1");
    expect(await list()).toHaveLength(1);
    await pool.query("UPDATE supervision_sessions SET live_ended_at='2026-12-03 17:25:00' WHERE id=1");
    expect(await list()).toEqual([]);
  });
  it.each(['FINALIZED', 'COMPLETED', 'CANCELLED', 'MISSED', 'RESCHEDULED', 'MANUAL_PENDING'])('does not announce a %s session as live', async status => {
    await pool.query('UPDATE supervision_sessions SET status=? WHERE id=1', [status]);
    expect(await list()).toEqual([]);
  });
  it('suppresses a finalized session even when its status has not caught up', async () => {
    await pool.query("UPDATE supervision_sessions SET finalized_at='2026-12-03 17:25:00' WHERE id=1");
    expect(await list()).toEqual([]);
  });
  it('keeps optional group invitations scoped to the invitee and agency, then clears them on closure', async () => {
    await pool.query("UPDATE supervision_sessions SET session_type='group',supervisee_user_id=NULL WHERE id=1");
    await pool.query("INSERT INTO supervision_session_attendees VALUES (1, 1, 30, 'supervisee', 0)");
    expect(await list(20)).toEqual([]);
    expect(await list(30, 3)).toEqual([]);
    expect(await list(30)).toEqual([expect.objectContaining({ id: 1, isRequired: false })]);
    await pool.query("UPDATE supervision_sessions SET live_ended_at='2026-12-03 17:25:00' WHERE id=1");
    expect(await list(30)).toEqual([]);
  });
});
