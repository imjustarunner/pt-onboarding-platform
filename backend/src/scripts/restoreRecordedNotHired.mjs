import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { restoreRecordedNotHired, normalizePendingNotHired, NOT_HIRED_RESTORE_REQUEST, NOT_HIRED_NORMALIZE_REQUEST } from '../services/scopedNotHiredRestore.service.js';
const apply = process.argv.includes('--apply');
const normalize = process.argv.includes('--normalize-pending');
const requestId = normalize ? NOT_HIRED_NORMALIZE_REQUEST : NOT_HIRED_RESTORE_REQUEST;
if (apply && !process.argv.includes(`--request-id=${requestId}`)) throw new Error('Apply requires the exact owner-approved request ID.');
dotenv.config({ path: process.env.NOT_HIRED_RESTORE_ENV_FILE || new URL('../../.env', import.meta.url), quiet: true });
if (!process.env.DB_USER || !process.env.DB_PASSWORD || !process.env.DB_NAME) throw new Error('An established operational database connection is required.');
let db;
try {
  db = await mysql.createConnection({ host: process.env.DB_HOST || '127.0.0.1', port: Number(process.env.DB_PORT || 3307),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, timezone: '+00:00', charset: 'utf8mb4_unicode_ci', connectTimeout: 5000 });
  console.log(JSON.stringify(await (normalize ? normalizePendingNotHired : restoreRecordedNotHired)({ db, apply }), null, 2));
} catch (error) {
  console.error(JSON.stringify({ status: apply ? 'review_audit_before_retry' : 'preflight_failed', requestId, reason: error.message }));
  process.exitCode = 1;
} finally { if (db) await db.end(); }
