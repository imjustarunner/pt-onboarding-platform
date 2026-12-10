import { randomUUID } from 'node:crypto';
import pool from '../config/database.js';
import { encryptGuardianIntake, decryptGuardianIntake } from './guardianIntakeEncryption.service.js';

export const hireGroupSetupKey = agencyId => 'group-email-setup-' + agencyId;
const conflict = () => Object.assign(new Error('Another work address is already in setup. Refresh the checklist to continue with that address.'), {status:409, code:'HIRE_GROUP_SETUP_CONFLICT'});

export async function readGroupSetupAttempt(userId, agencyId, db = pool) {
  const [[row]] = await db.execute(`SELECT encrypted_value, completed_at FROM hire_portal_submissions
    WHERE user_id=? AND phase='pre_hire' AND step_key=?`, [userId, hireGroupSetupKey(agencyId)]);
  if (!row) return null;
  const stored = typeof row.encrypted_value === 'string' ? JSON.parse(row.encrypted_value) : row.encrypted_value;
  return { ...JSON.parse(decryptGuardianIntake(stored)), complete: !!row.completed_at };
}

// The primary key fixes the first selected address before any remote mutation.
// Concurrent retries reuse the same opaque tag on the Directory group.
export async function beginGroupSetupAttempt(userId, agencyId, email, db = pool) {
  const claim = { email, id: randomUUID() };
  const encrypted = JSON.stringify(encryptGuardianIntake(JSON.stringify(claim)));
  await db.execute(`INSERT INTO hire_portal_submissions(user_id,phase,step_key,encrypted_value)
    VALUES (?,'pre_hire',?,?) ON DUPLICATE KEY UPDATE step_key=step_key`,
    [userId, hireGroupSetupKey(agencyId), encrypted]);
  const saved = await readGroupSetupAttempt(userId, agencyId, db);
  if (!saved || saved.email !== email) throw conflict();
  return saved;
}

export async function finishGroupSetupAttempt(userId, agencyId, db = pool) {
  await db.execute(`UPDATE hire_portal_submissions SET completed_at=COALESCE(completed_at,UTC_TIMESTAMP())
    WHERE user_id=? AND phase='pre_hire' AND step_key=?`, [userId, hireGroupSetupKey(agencyId)]);
}
