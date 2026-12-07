import { createHash, randomUUID } from 'node:crypto';
import { splitSqlStatements, stripSqlLineComments } from '../utils/migrationSql.js';
import { DRAFT_HISTORY_MIGRATION, inspectDraftHistoryShape, draftHistoryShapeReady } from '../services/clinicalDraftDurabilityReadiness.service.js';

// The release coordinator supplies its already-authorized main-DB connection and
// the reviewed SQL/hash. This module never chooses credentials or a live target.
export async function runClinicalDraftHistoryMigration(db, { mode = 'verify', sql, expectedSha256 } = {}) {
  if (!['verify', 'apply'].includes(mode) || typeof sql !== 'string' || !/^[a-f0-9]{64}$/.test(expectedSha256 || '')
      || createHash('sha256').update(sql).digest('hex') !== expectedSha256) throw new Error('A reviewed, matching draft-history migration source is required.');
  const execute = (...args) => db.execute(...args);
  const [[database]] = await execute('SELECT DATABASE() AS name,CURRENT_USER() AS actor');
  if (!database?.name) throw new Error('Select the authorized main database before verifying draft history.');
  const lock = 'aw-draft-history:' + createHash('sha256').update(database.name).digest('hex').slice(0, 40);
  const receipt = { migration: DRAFT_HISTORY_MIGRATION, sourceSha256: expectedSha256, databaseActorSha256: createHash('sha256').update(String(database.actor)).digest('hex'), mode, ready: false, applied: false, alreadyApplied: false, businessRowsChanged: 0 };
  let held = false, oldLockTimeout = null, attempt = null;
  try {
    const [[result]] = await execute('SELECT GET_LOCK(?,10) AS held', [lock]);
    held = Number(result?.held) === 1;
    if (!held) throw new Error('The draft-history migration lock is unavailable.');
    const [ledger] = await execute('SELECT migration_name,success,error_message FROM migrations_log WHERE migration_name IN (?,?) OR LEFT(migration_name,5)=?', [DRAFT_HISTORY_MIGRATION, '1942_clinical_draft_history', DRAFT_HISTORY_MIGRATION.slice(0, 5)]);
    const shape = await inspectDraftHistoryShape(db);
    const empty = Object.entries(shape).filter(([key]) => key !== 'currentDraftColumn').every(([, items]) => items.length === 0);
    if (shape.currentDraftColumn[0]?.engine !== 'InnoDB') throw new Error('Draft history requires a transactional InnoDB parent. Review the parent table before changing storage.');
    if (shape.currentDraftColumn.length !== 1 || !['text','mediumtext','longtext'].includes(shape.currentDraftColumn[0].kind)
        || shape.currentDraftColumn[0].nullable !== 'YES') throw new Error('The existing draft narrative column has an unexpected definition. Review its current schema before applying this widening.');
    if (ledger.length) {
      if (ledger.length !== 1 || ledger[0].migration_name !== DRAFT_HISTORY_MIGRATION || Number(ledger[0].success) !== 1
          || !String(ledger[0].error_message || '').startsWith('Draft history source sha256 ' + expectedSha256 + '; completed; attempt ')
          || !draftHistoryShapeReady(shape)) throw new Error('Preserve the existing migration receipt and storage for review; its source, schema or migration identity differs.');
      return { ...receipt, ready: true, alreadyApplied: true };
    }
    if (!empty) throw new Error('Draft-history storage already exists without its successful receipt. Review the original attempt before continuing; existing triggers and evidence were not replaced.');
    if (mode === 'verify') return receipt;
    const [[session]] = await execute('SELECT @@SESSION.lock_wait_timeout AS timeout');
    oldLockTimeout = Number(session.timeout);
    await execute('SET SESSION lock_wait_timeout=10');
    const started = Date.now();
    attempt = randomUUID();
    receipt.attemptId = attempt;
    const startedMessage = `Draft history source sha256 ${expectedSha256}; started; attempt ${attempt}`;
    await execute('INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES(?,0,0,?)', [DRAFT_HISTORY_MIGRATION, startedMessage]);
    for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await db.query(statement);
    if (!draftHistoryShapeReady(await inspectDraftHistoryShape(db))) throw new Error('The draft-history migration did not produce the reviewed schema. Preserve this attempt for review.');
    const [completed] = await execute('UPDATE migrations_log SET execution_time_ms=?,success=1,error_message=? WHERE migration_name=? AND success=0 AND error_message=?',
      [Date.now() - started, `Draft history source sha256 ${expectedSha256}; completed; attempt ${attempt}`, DRAFT_HISTORY_MIGRATION, startedMessage]);
    if (Number(completed.affectedRows) !== 1) throw new Error('The original migration attempt receipt changed; retain it for review.');
    return { ...receipt, ready: true, applied: true };
  } catch (error) { error.migrationReceipt = receipt; throw error; }
  finally {
    if (oldLockTimeout !== null && Number.isSafeInteger(oldLockTimeout)) await execute('SET SESSION lock_wait_timeout=?', [oldLockTimeout]).catch(() => {});
    if (held) await execute('SELECT RELEASE_LOCK(?)', [lock]).catch(() => {});
  }
}
