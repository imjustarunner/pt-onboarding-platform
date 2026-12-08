/**
 * Bootstrap: bind PORT immediately, then load the full Express app. Liveness
 * remains available while imports load; readiness only succeeds after startup.
 *
 * If server.js fails to load, we keep the port bound and respond:
 *   GET /health|/healthz → 200 for liveness diagnostics
 *   GET /readyz and all other routes → 503
 * Cloud Run's HTTP startup probe must use /readyz, not the open TCP socket.
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { bootstrapResponse } from './utils/bootstrapHealth.js';
import { splitSqlStatements, stripSqlLineComments, isIgnorableSchemaError, isAssistantTriggerMismatch } from './utils/migrationSql.js';
import { isCoordinatorGatedMigration } from './utils/coordinatorMigrationPolicy.js';
import { installPerfOutboundNetworkGuard } from './utils/perfIsolation.js';

installPerfOutboundNetworkGuard();

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = '0.0.0.0';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let appLoaded = false;
let loadError = null;

const placeholder = (req, res) => {
  const result = bootstrapResponse(req.url, { appLoaded, loadError });
  res.writeHead(result.statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(result.body));
};

async function runStartupMigrations() {
  let connection;
  try {
    const migrationsDir = path.join(__dirname, '../database/migrations');
    if (!fs.existsSync(migrationsDir)) {
      console.log('⚠️  Migrations directory not found, skipping startup migrations');
      return;
    }

    const { default: pool } = await import('./config/database.js');
    // SET variables and PREPARE/EXECUTE belong to one MySQL session, not a pool.
    connection = await pool.getConnection();

    // Ensure the migrations_log tracking table exists (same schema as run-migrations.js).
    await connection.query(`
      CREATE TABLE IF NOT EXISTS migrations_log (
        id INT AUTO_INCREMENT PRIMARY KEY,
        migration_name VARCHAR(255) NOT NULL UNIQUE,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        execution_time_ms INT,
        success BOOLEAN DEFAULT TRUE,
        error_message TEXT,
        INDEX idx_migration_name (migration_name)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql') && f !== '000_consolidated_fresh_database.sql')
      .filter(f => !isCoordinatorGatedMigration(f))
      .sort();

    // Fetch all already-successful migrations in one query.
    const [logRows] = await connection.query(
      'SELECT migration_name FROM migrations_log WHERE success = 1'
    );
    const applied = new Set(logRows.map(r => r.migration_name));

    let ran = 0;
    let skipped = 0;

    for (const file of files) {
      const migrationName = file.replace(/\.sql$/, '');
      if (applied.has(migrationName)) {
        skipped++;
        continue;
      }

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      const statements = splitSqlStatements(stripSqlLineComments(sql));
      console.log(`[startup:migration] Applying ${file} (${statements.length} statements)`);

      const startTime = Date.now();
      let errorMsg = null;
      try {
        for (const stmt of statements) {
          try {
            await connection.query(stmt);
          } catch (err) {
            if (!isIgnorableSchemaError(err)) throw err;
          }
        }
        const ms = Date.now() - startTime;
        await connection.query(
          `INSERT INTO migrations_log (migration_name, execution_time_ms, success, error_message)
           VALUES (?, ?, 1, NULL)
           ON DUPLICATE KEY UPDATE executed_at = CURRENT_TIMESTAMP, execution_time_ms = ?, success = 1, error_message = NULL`,
          [migrationName, ms, ms]
        );
        ran++;
      } catch (err) {
        errorMsg = String(err?.message || err);
        const ms = Date.now() - startTime;
        await connection.query(
          `INSERT INTO migrations_log (migration_name, execution_time_ms, success, error_message)
           VALUES (?, ?, 0, ?)
           ON DUPLICATE KEY UPDATE executed_at = CURRENT_TIMESTAMP, execution_time_ms = ?, success = 0, error_message = ?`,
          [migrationName, ms, errorMsg, ms, errorMsg]
        ).catch(() => {});
        // An incompatible installed security/history trigger needs reviewed
        // repair. Never start application workers or pass readiness in that state.
        if (isAssistantTriggerMismatch(err)) throw err;
        console.warn(`⚠️  Migration ${file} failed (non-fatal): ${errorMsg}`);
      }
    }

    console.log(`✅ Startup migrations complete — ${ran} applied, ${skipped} skipped (already run)`);
  } catch (err) {
    if (isAssistantTriggerMismatch(err)) {
      console.error('Assistant trigger definitions require reviewed repair; application startup is blocked.');
      throw err;
    }
    console.error('⚠️  Startup migrations failed (non-fatal):', err?.message || err);
  } finally {
    // Migration SET variables, prepared statements, and session flags must not
    // leak into application queries through a reused pooled connection.
    connection?.destroy();
  }
}

const server = http.createServer(placeholder);

server.listen(PORT, HOST, () => {
  console.log(`🚀 Listening on http://${HOST}:${PORT} (bootstrap phase)`);

  runStartupMigrations()
    .then(async () => {
      const { ensureClinicalImportedPlanFrequencySchema, ensureClinicalTreatmentObjectiveDateSchema } = await import('./services/clinicalImportedPlanFrequencySchema.service.js');
      console.log('[startup:clinical-035]', JSON.stringify(await ensureClinicalTreatmentObjectiveDateSchema()));
      console.log('[startup:clinical-039]', JSON.stringify(await ensureClinicalImportedPlanFrequencySchema()));
      const { requireNarrivaRolloutSchema } = await import('./services/narrivaRolloutSchema.service.js');
      console.log('[startup:narriva] Required rollout schema verified', JSON.stringify(await requireNarrivaRolloutSchema()));
      const { verifyMessagingRollout } = await import('./services/messagingRolloutReadiness.service.js');
      console.log('[startup:messaging]', JSON.stringify(await verifyMessagingRollout()));
      console.log('[startup:security] Checking required security storage and configuration');
      const { requireSecurityReadiness } = await import('./services/securityEvidence.service.js');
      await requireSecurityReadiness();
      const { requireClinicalWorkArchiveSchema } = await import('./services/clinicalWorkArchiveRead.service.js');
      await requireClinicalWorkArchiveSchema();
      const { requireClinicalDraftDurabilityReadiness } = await import('./services/clinicalDraftDurabilityReadiness.service.js');
      console.log('[startup:clinical-draft-durability]', JSON.stringify(await requireClinicalDraftDurabilityReadiness()));
      const { requireNluAttendanceRepairSchema } = await import('./services/nluAttendanceRepairReadiness.service.js');
      await requireNluAttendanceRepairSchema();
      const {requireClientCreationDraftSchema}=await import('./services/clientCreationDraftReadiness.service.js');
      const { requireEnrollmentFollowupReadiness } = await import('./services/enrollmentFollowupReadiness.service.js');
      await requireEnrollmentFollowupReadiness();
      await requireClientCreationDraftSchema();
      console.log('[startup:clients] Encrypted client-creation draft schema verified');
      const { requireClientProgramSchema } = await import('./services/clientProgramSchemaReadiness.service.js');
      await requireClientProgramSchema();
      console.log('[startup:client-programs] Chart types and program registration schema verified');
      const { requireClientPacketPortalSchema } = await import('./services/clientPacketPortalReadiness.service.js');
      await requireClientPacketPortalSchema();
      console.log('[startup:client-packet] Billing responsibility, service rates, audit events and guest-invoice schema verified');
      const {requireTransitionWeekReadiness}=await import('./services/transitionWeekReadiness.service.js');
      const transitionReadiness=await requireTransitionWeekReadiness();
      console.log(`[startup:transition] Rollout and phone-consent schema verified (${transitionReadiness.tables} tables; ${transitionReadiness.migration})`);
      const {requireNluProviderUpdateReadiness}=await import('./services/nluProviderUpdateReadiness.service.js');
      console.log('[startup:nlu-provider-update] Combined October-November refresh verified',JSON.stringify(await requireNluProviderUpdateReadiness()));
      const {requireNoteworthyTrialSchema}=await import('./services/noteworthyReleaseReadiness.service.js');
      await requireNoteworthyTrialSchema();
      console.log('[startup:noteworthy] Trial, encrypted inquiry and durable deletion schema verified');
    })
    .then(async () => {
      const {ensurePrivateLibraryContent}=await import('./services/privateLibraryContent.service.js');
      await ensurePrivateLibraryContent();
      const {ensureSafetyPlanSchema}=await import('./services/safetyPlans/schema.js');
      await ensureSafetyPlanSchema();
      const {ensureOrganizationAgreementSchema}=await import('./services/organizationAgreementSchema.js');
      await ensureOrganizationAgreementSchema();
      const {requireNarrivaReleaseReadiness}=await import('./services/narrivaReleaseReadiness.service.js');
      const narrivaRelease=await requireNarrivaReleaseReadiness();
      const rolloutCounts=key=>narrivaRelease.reduce((counts,item)=>({...counts,[item[key]]:(counts[item[key]] || 0)+1}),{});
      console.log('[startup:narriva] Service references and internal November addenda checked',JSON.stringify({agencies:narrivaRelease.length,handbooks:rolloutCounts('handbookStatus'),november:rolloutCounts('digestStatus')}));
      console.log('[startup:app] Loading application modules');
      return import('./server.js');
    })
    .then(async ({ app }) => {
      if (typeof app !== 'function') throw new Error('server.js did not export a valid Express app');
      server.removeAllListeners('request');
      server.on('request', app);
      const { attachMeetingDialInAudio } = await import('./services/meetingDialInTranscription.service.js');
      attachMeetingDialInAudio(server);
      appLoaded = true;
      console.log('✅ Full application loaded — serving live traffic');
    })
    .catch((err) => {
      loadError = String(err?.message || err);
      console.error('❌ Failed to load application — staying up in degraded mode:', err);
      // Keep liveness diagnostics available, but readiness remains 503 so this
      // revision cannot pass the HTTP startup probe or serve application traffic.
    });
});

server.on('error', (err) => {
  console.error('❌ Bootstrap server bind error — cannot recover:', err);
  process.exit(1); // Only exit on bind failure; we cannot serve at all.
});

process.once('SIGTERM', () => {
  // Cloud Run grants a short shutdown window. Stop accepting work, finish
  // existing responses, release any worker leader lease, then drain evidence writes.
  const deadline = setTimeout(() => process.exit(1), 9000);
  deadline.unref();
  void import('./services/workerLeaderLease.service.js')
    .then(({ releaseGlobalWorkerLeaderLease }) => releaseGlobalWorkerLeaderLease())
    .catch(() => {});
  server.close(async () => {
    try {
      const { flushSecurityEvidence } = await import('./services/securityEvidence.service.js');
      await flushSecurityEvidence();
      process.exit(0);
    } catch { process.exit(1); }
  });
});
