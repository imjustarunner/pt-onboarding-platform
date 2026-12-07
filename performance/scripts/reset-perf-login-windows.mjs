#!/usr/bin/env node
/**
 * Clears synthetic login rate-limit windows ONLY inside isolated perf_* DBs
 * before prepare-sessions.mjs signs in 60 synthetic benchmark users from a single test runner IP.
 * Does NOT disable loginProtection middleware in the application under test.
 */
import mysql from '../../backend/node_modules/mysql2/promise.js';

const host = process.env.DB_HOST || '127.0.0.1';
const port = Number(process.env.DB_PORT || 33330);
const user = process.env.DB_USER || 'perf_user';
const password = process.env.DB_PASSWORD || 'perf_pass';
const database = process.env.DB_NAME || 'perf_onboarding_main';

const hLower = host.toLowerCase();
const dLower = database.toLowerCase();
if (hLower.includes('ptonboard-mysql') && !hLower.includes('perf-ptonboard-mysql')) {
  throw new Error(`SAFETY STOP: host "${host}" looks like production`);
}
if (!dLower.includes('perf') || ['onboarding_stage', 'onboarding_stage_clinical', 'onboarding_stage_v2', 'ptonboard', 'pt_launch'].includes(dLower)) {
  throw new Error(`SAFETY STOP: schema "${database}" is not an isolated perf_* database`);
}

const conn = await mysql.createConnection({ host, port, user, password, database });
try {
  const [res] = await conn.execute('DELETE FROM auth_attempt_windows');
  console.log(JSON.stringify({ ok: true, database, clearedRows: Number(res?.affectedRows || 0) }));
} finally {
  await conn.end();
}
