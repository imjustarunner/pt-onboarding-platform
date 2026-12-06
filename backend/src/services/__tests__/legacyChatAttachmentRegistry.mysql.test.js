import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import mysql from 'mysql2/promise';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { splitSqlStatements } from '../../../../database/migrationSqlUtils.js';

vi.mock('../../config/database.js', () => ({ default: { execute: vi.fn() } }));
import { assertPublicChatAttachmentPathAllowed } from '../publicChatAttachmentGuard.service.js';

// Never use application DB_HOST/DATABASE_URL, a production schema, or an
// existing fixture schema. Enabling this explicitly acknowledges a disposable
// local MySQL8 server on which this test may create and drop its own database.
const enabled = process.env.CONVERSA_ATTACHMENT_MYSQL_TEST === '1';
describe.runIf(enabled)('durable legacy chat attachment registry on isolated MySQL8', () => {
  let admin, db, created = false;
  const name = `conversa_attachment_test_${process.pid}_${randomBytes(6).toString('hex')}`;
  beforeAll(async () => {
    expect(process.env.CONVERSA_ATTACHMENT_MYSQL_DISPOSABLE).toBe('isolated_synthetic_only');
    const socketPath = process.env.CONVERSA_ATTACHMENT_MYSQL_SOCKET;
    const port = Number(process.env.CONVERSA_ATTACHMENT_MYSQL_PORT || 3412);
    if (socketPath && !socketPath.startsWith('/')) throw new Error('Use an absolute local MySQL socket.');
    if (!socketPath && (!Number.isInteger(port) || port < 1 || port > 65535)) throw new Error('Invalid local fixture port.');
    const options = { ...(socketPath ? { socketPath } : { host:'127.0.0.1', port }),
      user:process.env.CONVERSA_ATTACHMENT_MYSQL_USER || 'root',
      password:process.env.CONVERSA_ATTACHMENT_MYSQL_PASSWORD || '', charset:'utf8mb4', timezone:'+00:00' };
    admin = await mysql.createConnection(options);
    const [[version]] = await admin.query('SELECT VERSION() AS version');
    if (!/^8\./.test(version.version) || /mariadb/i.test(version.version)) throw new Error('This migration fixture requires disposable MySQL8.');
    await admin.query(`CREATE DATABASE \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    created = true;
    db = await mysql.createConnection({ ...options, database:name });
    await db.query('CREATE TABLE chat_messages (id INT PRIMARY KEY) ENGINE=InnoDB');
    const attachments = await readFile(new URL('../../../../database/migrations/722_chat_message_attachments.sql', import.meta.url), 'utf8');
    for (const statement of splitSqlStatements(attachments)) await db.query(statement);
    await db.query('INSERT INTO chat_messages(id) VALUES (1),(2),(3),(4)');
    await db.execute('INSERT INTO chat_message_attachments(message_id,file_path) VALUES (?,?),(?,?),(?,?),(?,?)',
      [1,'challenge_workouts/History.JPG',2,'/uploads/uploads/challenge_workouts/With-space.jpg ',
        3,'uploads/challenge_workouts/. ',4,'icons/unrelated.svg']);
    const migration = await readFile(new URL('../../../../database/migrations/1939_conversa_chat_attachment_lookup.sql', import.meta.url), 'utf8');
    for (const statement of splitSqlStatements(migration)) await db.query(statement);
  }, 30000);

  afterAll(async () => {
    if (db) await db.end();
    if (admin) {
      try { if (created) await admin.query(`DROP DATABASE \`${name}\``); }
      finally { await admin.end(); }
    }
  });

  const expectPrivate = path => expect(assertPublicChatAttachmentPathAllowed(path, db)).rejects.toMatchObject({ status:403 });
  const expectPublic = path => expect(assertPublicChatAttachmentPathAllowed(path, db)).resolves.toBeUndefined();

  it('backfills exact normalized keys without treating unrelated workout assets as private', async () => {
    const [rows] = await db.query('SELECT object_key FROM communication_private_chat_objects ORDER BY object_key');
    expect(rows.map(row => row.object_key.toString('utf8'))).toEqual([
      'challenge_workouts/. ', 'challenge_workouts/History.JPG', 'challenge_workouts/With-space.jpg '
    ]);
    await expectPrivate('/challenge_workouts/History.JPG');
    await expectPrivate('/uploads/uploads/challenge_workouts/With-space.jpg%20');
    await expectPrivate('/challenge_workouts/.%20');
    await expectPublic('/challenge_workouts/unrelated-workout.jpg');
    await expectPublic('/icons/unrelated.svg');
  });

  it('keeps classification after the real message-delete foreign-key cascade', async () => {
    await db.query('DELETE FROM chat_messages WHERE id=1');
    const [[remaining]] = await db.query('SELECT COUNT(*) AS count FROM chat_message_attachments WHERE message_id=1');
    expect(Number(remaining.count)).toBe(0);
    await expectPrivate('/challenge_workouts/History.JPG');
  });

  it('captures an older writer insert and keeps the key after its message is unsent', async () => {
    await db.query('INSERT INTO chat_messages(id) VALUES (10)');
    await db.execute('INSERT INTO chat_message_attachments(message_id,file_path) VALUES (?,?)',
      [10,'/uploads/uploads/uploads/challenge_workouts/Rolling-Writer.bin']);
    await expectPrivate('/challenge_workouts/Rolling-Writer.bin');
    await db.query('DELETE FROM chat_messages WHERE id=10');
    await expectPrivate('/uploads/challenge_workouts/Rolling-Writer.bin');
  });

  it('captures a later path change without removing the old private classification', async () => {
    await db.query('INSERT INTO chat_messages(id) VALUES (20)');
    const [insert] = await db.execute('INSERT INTO chat_message_attachments(message_id,file_path) VALUES (?,?)',
      [20,'challenge_workouts/Previous.png']);
    await db.execute('UPDATE chat_message_attachments SET file_path=? WHERE id=?',
      ['uploads/challenge_workouts/Updated.png', insert.insertId]);
    await db.query('DELETE FROM chat_messages WHERE id=20');
    await expectPrivate('/challenge_workouts/Previous.png');
    await expectPrivate('/challenge_workouts/Updated.png');
  });

  it('compares case and trailing bytes exactly despite the source column collation', async () => {
    await expectPrivate('/challenge_workouts/With-space.jpg%20');
    await expectPublic('/challenge_workouts/With-space.jpg');
    await expectPublic('/challenge_workouts/with-space.jpg%20');
    await expectPublic('/challenge_workouts/history.jpg');
  });

  it('uses a byte-exact current-reference fallback when a registry entry is absent', async () => {
    await db.query('INSERT INTO chat_messages(id) VALUES (30)');
    await db.execute('INSERT INTO chat_message_attachments(message_id,file_path) VALUES (?,?)',
      [30,'uploads/uploads/challenge_workouts/Fallback.JPG ']);
    // Fixture-only simulation of a missing classification; normal lifecycle
    // code must never delete registry rows.
    await db.execute('DELETE FROM communication_private_chat_objects WHERE object_key=?',
      [Buffer.from('challenge_workouts/Fallback.JPG ')]);
    await expectPrivate('/challenge_workouts/Fallback.JPG%20');
    await expectPublic('/challenge_workouts/fallback.jpg%20');
    await expectPublic('/challenge_workouts/Fallback.JPG');
  });

  it('fails closed when the registry is missing and prevents a legacy insert from committing without capture', async () => {
    await db.query('INSERT INTO chat_messages(id) VALUES (40)');
    await db.query('RENAME TABLE communication_private_chat_objects TO fixture_registry_unavailable');
    try {
      await expect(assertPublicChatAttachmentPathAllowed('/challenge_workouts/History.JPG', db))
        .rejects.toMatchObject({ status:503 });
      await expect(db.execute('INSERT INTO chat_message_attachments(message_id,file_path) VALUES (?,?)',
        [40,'challenge_workouts/Should-not-commit.jpg'])).rejects.toBeDefined();
      const [[row]] = await db.query('SELECT COUNT(*) AS count FROM chat_message_attachments WHERE message_id=40');
      expect(Number(row.count)).toBe(0);
    } finally {
      await db.query('RENAME TABLE fixture_registry_unavailable TO communication_private_chat_objects');
    }
  });
});
