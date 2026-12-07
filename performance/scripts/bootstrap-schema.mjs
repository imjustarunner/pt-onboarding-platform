#!/usr/bin/env node
/**
 * Bootstrap isolated main + clinical MySQL schemas for performance testing.
 * Mirrors backend/src/bootstrap.js and database/run-clinical-migrations.js
 * without touching production databases or applying coordinator-gated 1941.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from '../../backend/node_modules/mysql2/promise.js';
import {
  splitSqlStatements,
  stripSqlLineComments,
  isIgnorableSchemaError,
  isAssistantTriggerMismatch
} from '../../backend/src/utils/migrationSql.js';
import { isCoordinatorGatedMigration } from '../../backend/src/utils/coordinatorMigrationPolicy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');

function assertSafeTargetDatabase(label, host, dbName) {
  const h = String(host || '').toLowerCase();
  const d = String(dbName || '').toLowerCase();
  const forbiddenHosts = ['ptonboard-mysql', '10.', '34.', '35.'];
  if (h.includes('/cloudsql/ptonboard-dev:us-west3:ptonboard-mysql') && !h.includes('perf-')) {
    throw new Error(`SAFETY STOP: Refusing to bootstrap production Cloud SQL socket ${host}`);
  }
  if (['onboarding_stage', 'onboarding_stage_clinical', 'onboarding_stage_v2', 'ptonboard', 'pt_launch'].includes(d)) {
    throw new Error(`SAFETY STOP: Refusing to bootstrap production schema name "${dbName}" (${label})`);
  }
  if (!d.includes('perf')) {
    throw new Error(`SAFETY STOP: Performance target schema "${dbName}" must contain "perf"`);
  }
  if (h.includes('ptonboard-mysql') && !h.includes('perf-ptonboard-mysql')) {
    throw new Error(`SAFETY STOP: Unexpected DB host "${host}"`);
  }
}

function makeConnectionConfig(prefix, defaultDb) {
  const host = process.env[`${prefix}HOST`] || process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env[`${prefix}PORT`] || process.env.DB_PORT || 33330);
  const user = process.env[`${prefix}USER`] || process.env.DB_USER || 'perf_user';
  const password = process.env[`${prefix}PASSWORD`] || process.env.DB_PASSWORD || 'perf_pass';
  const database = process.env[`${prefix}NAME`] || defaultDb;
  assertSafeTargetDatabase(prefix, host, database);
  const cfg = {
    user,
    password,
    database,
    timezone: '+00:00',
    charset: 'utf8mb4_unicode_ci',
    multipleStatements: false
  };
  if (host.startsWith('/')) cfg.socketPath = host;
  else { cfg.host = host; cfg.port = port; }
  return cfg;
}

function numericSqlSort(files) {
  return [...files].sort((a, b) => {
    const numA = parseInt(a.match(/^(\d+)/)?.[1] || '0', 10);
    const numB = parseInt(b.match(/^(\d+)/)?.[1] || '0', 10);
    if (numA !== numB) return numA - numB;
    return a.localeCompare(b);
  });
}

async function applyDirectoryMigrations(conn, dirPath, logTable, { exclude = () => false, continueOnError = false } = {}) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS ${logTable} (
      id INT AUTO_INCREMENT PRIMARY KEY,
      migration_name VARCHAR(255) NOT NULL UNIQUE,
      executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      execution_time_ms INT,
      success BOOLEAN DEFAULT TRUE,
      error_message TEXT,
      INDEX idx_mig_name (migration_name)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const allFiles = numericSqlSort(
    (await fs.readdir(dirPath)).filter((f) => f.endsWith('.sql') && !exclude(f))
  );
  const [rows] = await conn.query(`SELECT migration_name FROM ${logTable} WHERE success = 1`);
  const applied = new Set(rows.map((r) => r.migration_name));

  let appliedCount = 0;
  let skippedCount = 0;
  const warnings = [];

  for (const file of allFiles) {
    const name = file.replace(/\.sql$/, '');
    if (applied.has(name)) {
      skippedCount++;
      continue;
    }
    const sql = await fs.readFile(path.join(dirPath, file), 'utf8');
    const stmts = splitSqlStatements(stripSqlLineComments(sql));
    const started = Date.now();
    let failedInFile = null;
    for (const stmt of stmts) {
      const s = stmt.trim();
      if (!s) continue;
      try {
        await conn.query(s);
      } catch (err) {
        if (isIgnorableSchemaError(err)) continue;
        // Historical migrations 031 & 055 used `AFTER contact_info` from an older agencies schema.
        // Fall back gracefully without aborting table/column creation when safe.
        if (/AFTER contact_info/i.test(s) && err?.code === 'ER_BAD_FIELD_ERROR') {
          const fallbackStmt = s.replace(/\s+AFTER\s+contact_info/gi, '');
          try {
            await conn.query(fallbackStmt);
            warnings.push({ file, info: 'Stripped legacy AFTER contact_info clause' });
            continue;
          } catch (fallbackErr) {
            if (isIgnorableSchemaError(fallbackErr)) continue;
          }
        }
        if (isAssistantTriggerMismatch(err)) throw err;
        failedInFile = err;
        if (!continueOnError) throw err;
        warnings.push({ file, code: err?.code || 'ERR', message: String(err?.message || err).slice(0, 160) });
      }
    }
    const elapsed = Date.now() - started;
    if (!failedInFile) {
      await conn.query(
        `INSERT INTO ${logTable} (migration_name, execution_time_ms, success, error_message)
         VALUES (?, ?, 1, NULL)
         ON DUPLICATE KEY UPDATE executed_at = CURRENT_TIMESTAMP, execution_time_ms = ?, success = 1, error_message = NULL`,
        [name, elapsed, elapsed]
      );
      appliedCount++;
      if ((appliedCount + skippedCount) % 250 === 0) {
        console.log(`[bootstrap-schema] ${logTable}: processed ${appliedCount + skippedCount}/${allFiles.length}`);
      }
    } else {
      await conn.query(
        `INSERT INTO ${logTable} (migration_name, execution_time_ms, success, error_message)
         VALUES (?, ?, 0, ?)
         ON DUPLICATE KEY UPDATE executed_at = CURRENT_TIMESTAMP, execution_time_ms = ?, success = 0, error_message = ?`,
        [name, elapsed, String(failedInFile.message || failedInFile).slice(0, 500), elapsed, String(failedInFile.message || failedInFile).slice(0, 500)]
      );
    }
  }
  return { totalFiles: allFiles.length, appliedCount, skippedCount, warnings };
}

async function applyPerfFreshCompatibilityFixups(mainConn) {
  const [cols] = await mainConn.query("SHOW COLUMNS FROM clients LIKE 'client_type'");
  if (!cols.length) {
    await mainConn.query(`
      ALTER TABLE clients
      ADD COLUMN client_type ENUM('basic_nonclinical','school','learning','clinical')
      CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
      NOT NULL DEFAULT 'basic_nonclinical'
    `);
  }
}

async function main() {
  const t0 = Date.now();
  const mainCfg = makeConnectionConfig('DB_', 'perf_onboarding_main');
  const clinicalCfg = makeConnectionConfig('CLINICAL_DB_', 'perf_onboarding_clinical');

  const mainConn = await mysql.createConnection(mainCfg);
  const clinicalConn = await mysql.createConnection(clinicalCfg);

  try {
    const clinicalRes = await applyDirectoryMigrations(
      clinicalConn,
      path.join(REPO_ROOT, 'database/clinical_migrations'),
      'clinical_migrations_log'
    );
    const mainRes = await applyDirectoryMigrations(
      mainConn,
      path.join(REPO_ROOT, 'database/migrations'),
      'migrations_log',
      {
        exclude: (f) => f === '000_consolidated_fresh_database.sql' || isCoordinatorGatedMigration(f),
        continueOnError: true
      }
    );
    await applyPerfFreshCompatibilityFixups(mainConn);
    const [tables] = await mainConn.query(`SELECT COUNT(*) AS cnt FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`);
    const [clinTables] = await clinicalConn.query(`SELECT COUNT(*) AS cnt FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()`);
    console.log(JSON.stringify({
      ok: true,
      elapsedMs: Date.now() - t0,
      main: { ...mainRes, tableCount: Number(tables[0].cnt) },
      clinical: { ...clinicalRes, tableCount: Number(clinTables[0].cnt) }
    }, null, 2));
  } finally {
    await mainConn.end();
    await clinicalConn.end();
  }
}

main().catch((err) => {
  console.error('[bootstrap-schema] FATAL:', err);
  process.exit(1);
});
