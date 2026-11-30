import { beforeAll, afterAll, beforeEach, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import { readFile } from 'node:fs/promises';
const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: (...args) => state.db.execute(...args) } }));
import Rating from '../clinical/ClinicalTreatmentObjectiveRating.model.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from '../../services/clinicalNoteCrypto.service.js';
const database = 'early_objective_observation_test';
let conn;
beforeAll(async () => {
 if (!process.env.EARLY_RETEST_MYSQL_SOCKET) throw new Error('Set EARLY_RETEST_MYSQL_SOCKET to a disposable local fixture.');
 conn = await mysql.createConnection({ socketPath: process.env.EARLY_RETEST_MYSQL_SOCKET, user: 'root', multipleStatements: true });
 await conn.query(`CREATE DATABASE ${database}`); await conn.changeUser({ database }); state.db = conn;
 await conn.query(`CREATE TABLE clinical_treatment_objective_ratings (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, agency_id INT, client_id INT, objective_id BIGINT, goal_id BIGINT,
 treatment_plan_id BIGINT, rated_by_user_id INT, scale_value TINYINT NULL, scale_target_at_rating TINYINT NULL,
 disposition VARCHAR(32) NOT NULL DEFAULT 'rated', progress_label VARCHAR(32) NULL, clinical_note_id BIGINT,
 draft_id BIGINT, date_of_service DATE NULL, notes VARCHAR(500) NULL, rater_kind VARCHAR(32), rater_label VARCHAR(120))`);
 await conn.execute("INSERT INTO clinical_treatment_objective_ratings(notes) VALUES (?)", ['Preserved legacy observation']);
 const migration = await readFile(new URL('../../../../database/clinical_migrations/042_objective_observation_notes.sql', import.meta.url), 'utf8');
 await conn.query(migration); await conn.query(migration);
 vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64', crypto.randomBytes(32).toString('base64'));
 vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEYS_JSON', ''); vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_ID', 'synthetic-test');
});
afterAll(async () => { vi.unstubAllEnvs(); if (conn) { await conn.query(`DROP DATABASE IF EXISTS ${database}`); await conn.end(); } });
it('applies the storage migration twice without changing old observations', async () => {
 const [[row]] = await conn.execute('SELECT notes FROM clinical_treatment_objective_ratings WHERE id=1');
 expect(row.notes).toBe('Preserved legacy observation');
 const [[column]] = await conn.execute("SELECT DATA_TYPE FROM information_schema.columns WHERE TABLE_SCHEMA=? AND TABLE_NAME='clinical_treatment_objective_ratings' AND COLUMN_NAME='notes'", [database]);
 expect(column.DATA_TYPE).toBe('text');
});
it('round trips a long encrypted Unicode measurement without truncation or a numeric score', async () => {
 const observation = 'Measured practice: '.concat('練習😀 '.repeat(140));
 expect(observation.length).toBeLessThanOrEqual(1000);
 const encrypted = maybeEncryptNotePayload(observation); expect(encrypted.length).toBeGreaterThan(500);
 const rating = await Rating.create({ agencyId: 2, clientId: 7, objectiveId: 9, ratedByUserId: 12, disposition: 'measured', notes: encrypted, dateOfService: '2026-11-30' });
 expect(rating.scale_value).toBeNull(); expect(rating.progress_label).toBeNull(); expect(rating.disposition).toBe('measured');
 expect(rating.notes).not.toContain('Measured practice'); expect(maybeDecryptNotePayload(rating.notes)).toBe(observation);
});
