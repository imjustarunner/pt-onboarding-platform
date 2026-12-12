import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import mysql from 'mysql2/promise';
import {disposableSigningConnection} from './helpers/aqc29Mysql.js';
import Queue from '../../models/NoteAidWorkQueueItem.model.js';

const state = vi.hoisted(() => ({db:null}));
vi.mock('../../config/database.js', () => ({default:{execute:(...args) => state.db.execute(...args)}}));
vi.mock('../clinicalWorkArchiveRead.service.js', () => ({assertClinicalWorkActive:vi.fn(), visibleClinicalWork: rows => rows}));

const connection = disposableSigningConnection();
describe.skipIf(!connection)('intake work dates in MySQL', () => {
  const schema = 'aqc29_queue_' + randomBytes(6).toString('hex');
  beforeAll(async () => {
    vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64', randomBytes(32).toString('base64'));
    state.db = await mysql.createConnection(connection);
    await state.db.query('CREATE DATABASE ' + schema);
    await state.db.query('USE ' + schema);
    await state.db.query('CREATE TABLE users (id INT PRIMARY KEY)');
    await state.db.query('CREATE TABLE agencies (id INT PRIMARY KEY)');
    await state.db.query(await readFile(new URL('../../../../database/migrations/1359_note_aid_work_queue_items.sql',import.meta.url),'utf8'));
    await state.db.query('INSERT INTO users VALUES (21)');
    await state.db.query("INSERT INTO note_aid_work_queue_items (id,user_id,client_key,date_of_service) VALUES (11,21,'intake_plan_88','2026-12-09'),(12,21,'manual_88','2026-12-09')");
  });
  afterAll(async () => {
    if (state.db) { await state.db.query('DROP DATABASE ' + schema); await state.db.end(); }
    vi.unstubAllEnvs();
  });
  it('keeps the signed intake day across reopens and legitimate task saves', async () => {
    for (const date of ['2026-12-08','2026-12-07']) {
      expect((await Queue.findByClientKeyForUser({clientKey:'intake_plan_88',userId:21})).date).toBe('2026-12-09');
      expect((await Queue.patchForUser({id:11,userId:21,patch:{date}})).date).toBe('2026-12-09');
    }
    expect(await Queue.patchForUser({id:11,userId:22,patch:{date:'2026-12-01'}})).toBeNull();
    expect((await Queue.patchForUser({id:12,userId:21,patch:{date:'2026-12-08'}})).date).toBe('2026-12-08');
  });
});
