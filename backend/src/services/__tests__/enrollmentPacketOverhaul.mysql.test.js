/**
 * Native MySQL 9.5 integration & concurrency verification for the
 * Enrollment Workflow & Intelligent Packet Processing Overhaul.
 *
 * Uses an isolated temporary MySQL 9.5 instance on a Unix socket (zero touch to
 * production or local dev DBs) and cleans up its temp directory in afterAll.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mysql from 'mysql2/promise';
import {
  claimPacketForProcessing,
  releasePacketClaim,
  findPotentialDuplicateClients,
  recordSupervisorOverride,
  getProcessingHistory,
  enrichPendingClientsWithPacketStatus
} from '../enrollmentPacketQueue.service.js';
import {
  savePaperProcessingStep,
  completePaperProcessing,
  movePacketToFollowUp
} from '../paperPacketProcessing.service.js';

const MYSQLD_CANDIDATES = [
  '/opt/homebrew/opt/mysql/bin/mysqld',
  '/usr/local/opt/mysql/bin/mysqld',
  '/usr/sbin/mysqld'
];
const MYSQLD_BIN = MYSQLD_CANDIDATES.find((p) => fs.existsSync(p));

const waitForSocket = async (socketPath, timeoutMs = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(socketPath)) {
      try {
        const conn = await mysql.createConnection({ socketPath, user: 'root' });
        await conn.ping();
        await conn.end();
        return;
      } catch {
        // still booting
      }
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Timed out waiting for temporary MySQL 9.5 socket');
};

describe.skipIf(!MYSQLD_BIN)('Enrollment Packet Overhaul — Native MySQL 9.5 Integration & Concurrency', () => {
  let tmpDir;
  let mysqldProc;
  let pool;

  beforeAll(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pt-enroll-mysql-'));
    const dataDir = path.join(tmpDir, 'data');
    const socketPath = path.join(tmpDir, 'mysql.sock');
    const pidFile = path.join(tmpDir, 'mysql.pid');
    fs.mkdirSync(dataDir, { recursive: true });

    execFileSync(MYSQLD_BIN, [
      '--initialize-insecure',
      `--datadir=${dataDir}`
    ], { stdio: 'ignore' });

    mysqldProc = spawn(MYSQLD_BIN, [
      `--datadir=${dataDir}`,
      `--socket=${socketPath}`,
      `--pid-file=${pidFile}`,
      '--skip-networking',
      '--mysqlx=0'
    ], { stdio: 'ignore' });

    await waitForSocket(socketPath);

    const bootstrap = await mysql.createConnection({ socketPath, user: 'root', multipleStatements: true });
    await bootstrap.query('CREATE DATABASE aw_enroll_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;');
    await bootstrap.end();

    pool = mysql.createPool({
      socketPath,
      user: 'root',
      database: 'aw_enroll_test',
      waitForConnections: true,
      connectionLimit: 5,
      dateStrings: true,
      multipleStatements: true
    });

    // Core schema tables needed by enrollmentPacketQueue & paperPacketProcessing
    await pool.query(`
      CREATE TABLE agencies (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        organization_type VARCHAR(64) DEFAULT 'agency'
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

      CREATE TABLE users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        first_name VARCHAR(120),
        last_name VARCHAR(120),
        email VARCHAR(255),
        role VARCHAR(64) DEFAULT 'staff',
        is_active TINYINT(1) DEFAULT 1
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

      CREATE TABLE client_statuses (
        id INT AUTO_INCREMENT PRIMARY KEY,
        agency_id INT NOT NULL,
        status_key VARCHAR(64) NOT NULL,
        label VARCHAR(120) NOT NULL
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

      CREATE TABLE insurance_types (
        id INT AUTO_INCREMENT PRIMARY KEY,
        agency_id INT NOT NULL,
        insurance_key VARCHAR(64) NOT NULL,
        label VARCHAR(120) NOT NULL,
        is_active TINYINT(1) DEFAULT 1
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

      CREATE TABLE clients (
        id INT AUTO_INCREMENT PRIMARY KEY,
        agency_id INT NOT NULL,
        organization_id INT NULL,
        client_type VARCHAR(32) DEFAULT 'school',
        source VARCHAR(64) DEFAULT 'SCHOOL_UPLOAD',
        identifier_code VARCHAR(32) NULL,
        full_name VARCHAR(255) NULL,
        initials VARCHAR(32) NULL,
        date_of_birth DATE NULL,
        gender VARCHAR(64) NULL,
        grade VARCHAR(32) NULL,
        address_street VARCHAR(255) NULL,
        address_apt VARCHAR(64) NULL,
        address_city VARCHAR(120) NULL,
        address_state VARCHAR(32) NULL,
        address_zip VARCHAR(32) NULL,
        preferred_language VARCHAR(64) NULL,
        school_year VARCHAR(32) NULL,
        referral_date DATE NULL,
        submission_date DATE NULL,
        client_status_id INT NULL,
        status VARCHAR(64) DEFAULT 'PENDING_REVIEW',
        insurance_type_id INT NULL,
        guardian_portal_enabled TINYINT(1) DEFAULT 0,
        roi_expires_at DATE NULL,
        onboarding_docs_json JSON NULL,
        updated_by_user_id INT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

      CREATE TABLE client_phi_documents (
        id INT AUTO_INCREMENT PRIMARY KEY,
        client_id INT NOT NULL,
        agency_id INT NOT NULL,
        school_organization_id INT NULL,
        original_name VARCHAR(255) NULL,
        mime_type VARCHAR(120) DEFAULT 'application/pdf',
        scan_status VARCHAR(32) DEFAULT 'clean',
        referral_draft_id INT NULL,
        source_referral_draft_id INT NULL,
        removed_at TIMESTAMP NULL,
        uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

      CREATE TABLE client_guardians (
        id INT AUTO_INCREMENT PRIMARY KEY,
        client_id INT NOT NULL,
        guardian_user_id INT NOT NULL,
        permissions_json JSON NULL
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    `);

    // Apply Migration 1953 directly from repository!
    const migrationSql = fs.readFileSync(
      path.resolve(process.cwd(), 'database/migrations/1953_enrollment_packet_processing_overhaul.sql'),
      'utf8'
    );
    await pool.query(migrationSql);

    // Seed two isolated agencies + synthetic staff + synthetic clients
    await pool.query(`
      INSERT INTO agencies (id, name, organization_type) VALUES
        (1, 'Summit Care Agency', 'agency'),
        (2, 'Other Tenant Agency', 'agency'),
        (10, 'Pine Ridge Elementary', 'school'),
        (20, 'Westside Elementary', 'school');

      INSERT INTO users (id, first_name, last_name, email, role) VALUES
        (101, 'Alex', 'Morgan', 'alex@example.test', 'support'),
        (102, 'Jordan', 'Patel', 'jordan@example.test', 'support'),
        (103, 'Sam', 'Supervisor', 'sam@example.test', 'supervisor');

      INSERT INTO client_statuses (id, agency_id, status_key, label) VALUES
        (1, 1, 'pending', 'Pending'),
        (2, 1, 'in_process', 'In Process');

      INSERT INTO insurance_types (id, agency_id, insurance_key, label, is_active) VALUES
        (5, 1, 'medicaid', 'Medicaid', 1);

      INSERT INTO clients (id, agency_id, organization_id, full_name, initials, date_of_birth, client_status_id, status, onboarding_docs_json) VALUES
        (501, 1, 10, 'Mateo Navarro', 'MN', '2017-02-18', 1, 'PENDING_REVIEW', JSON_OBJECT('paperPacketSource', JSON_OBJECT('documentId', 901))),
        (502, 1, 10, 'Mateo L Navarro', 'MN', '2017-02-18', 2, 'ACTIVE', JSON_OBJECT()),
        (503, 2, 20, 'Mateo Navarro', 'MN', '2017-02-18', 1, 'ACTIVE', JSON_OBJECT());

      INSERT INTO client_phi_documents (id, client_id, agency_id, school_organization_id, original_name, scan_status, referral_draft_id) VALUES
        (901, 501, 1, 10, 'synthetic-legacy-packet.pdf', 'clean', 77);
    `);
  }, 30000);

  afterAll(async () => {
    try { await pool?.end(); } catch {}
    if (mysqldProc && !mysqldProc.killed) {
      await new Promise((resolve) => {
        mysqldProc.once('exit', resolve);
        mysqldProc.kill('SIGTERM');
        setTimeout(resolve, 4000);
      });
    }
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces claim ownership locks (409 conflict), optimistic versioning, and supervisor takeover audit', async () => {
    // User 101 claims packet 901
    const first = await claimPacketForProcessing({
      clientId: 501, agencyId: 1, schoolOrganizationId: 10, documentId: 901, actorUserId: 101, actorRole: 'support'
    }, pool);
    expect(first.claimed).toBe(true);
    expect(Number(first.lockedByUserId)).toBe(101);
    expect(first.queueStatus).toBe('in_progress');

    // User 102 attempting to claim receives 409 lock conflict
    await expect(claimPacketForProcessing({
      clientId: 501, agencyId: 1, schoolOrganizationId: 10, documentId: 901, actorUserId: 102, actorRole: 'support'
    }, pool)).rejects.toMatchObject({ status: 409, code: 'PACKET_LOCKED' });

    // Supervisor 103 performs audited takeover
    const takeover = await claimPacketForProcessing({
      clientId: 501, agencyId: 1, schoolOrganizationId: 10, documentId: 901, actorUserId: 103,
      actorRole: 'supervisor', forceTakeover: true
    }, pool);
    expect(takeover.claimed).toBe(true);
    expect(Number(takeover.lockedByUserId)).toBe(103);

    // Supervisor records explicit override and verifies append-only audit trail
    const ov = await recordSupervisorOverride({
      clientId: 501, agencyId: 1, documentId: 901, actorUserId: 103, actorRole: 'supervisor',
      overrideType: 'legacy_packet_version', reason: 'Verified authentic pre-versioned school form'
    }, pool);
    expect(ov.overrideType).toBe('legacy_packet_version');

    // Release claim cleanly
    await releasePacketClaim({ clientId: 501, agencyId: 1, documentId: 901, actorUserId: 103 }, pool);
    const history = await getProcessingHistory({ clientId: 501, agencyId: 1 }, pool);
    expect(history.events.map((e) => e.eventType)).toContain('supervisor_lock_takeover');
    expect(history.events.map((e) => e.eventType)).toContain('supervisor_override');
  });

  it('detects same-agency duplicate clients without leaking cross-tenant records', async () => {
    const matches = await findPotentialDuplicateClients({
      agencyId: 1, excludeClientId: 501, firstName: 'Mateo', lastName: 'Navarro',
      dateOfBirth: '2017-02-18', schoolOrganizationId: 10
    }, pool);
    expect(matches.map((m) => m.id)).toEqual([502]);
    // Tenant 2's client 503 MUST NEVER appear
    expect(matches.some((m) => m.id === 503)).toBe(false);
  });

  it('runs end-to-end steps -> follow-up -> legacy attestation -> completion -> In Process -> idempotent insurance handoff -> queue removal', async () => {
    // Build lightweight DB-backed deps targeting our real MySQL 9.5 pool
    const clientStore = {
      async findById(id) {
        const [[row]] = await pool.execute('SELECT * FROM clients WHERE id = ?', [id]);
        return row || null;
      },
      async update(id, patch, actorId) {
        const keys = Object.keys(patch);
        if (!keys.length) return;
        const sets = keys.map((k) => `${k} = ?`).join(', ');
        await pool.execute(
          `UPDATE clients SET ${sets}, updated_by_user_id = ? WHERE id = ?`,
          [...keys.map((k) => patch[k]), actorId || null, id]
        );
      }
    };
    let queuedTasks = 0;
    let lifecycleTransitions = [];
    const deps = {
      database: pool,
      clients: clientStore,
      lock: async (_id, fn) => fn(),
      documents: {
        findSchoolPaperPacket: async (clientId, docId) => {
          const [[row]] = await pool.execute('SELECT * FROM client_phi_documents WHERE client_id = ? AND id = ?', [clientId, docId]);
          return row || null;
        },
        findSchoolPaperPacketsForClient: async (clientId) => {
          const [rows] = await pool.execute('SELECT * FROM client_phi_documents WHERE client_id = ?', [clientId]);
          return rows;
        }
      },
      vision: async () => ({
        id: 88, phi_document_id: 901, status: 'needs_review',
        roi_signature_detected: 1, disclosure_signature_detected: 1,
        review_reasons: ['version_not_detected']
      }),
      versions: async () => null, // Simulates pre-versioned legacy packet!
      guardians: {
        listForClient: async () => [{ id: 1, guardian_user_id: 201, first_name: 'Sofia', last_name: 'Navarro', email: 'sofia@example.test', phone: '7195550114' }],
        getLink: async ({ guardianUserId }) => (Number(guardianUserId) === 201 ? { guardian_user_id: 201, access_enabled: 1 } : null),
        findOrCreateGuardianUser: async () => ({ id: 201 }),
        upsertGuardianLink: async () => ({})
      },
      staff: {
        listSchoolStaffRosterForClient: async () => [{ school_staff_user_id: 301, first_name: 'Casey', last_name: 'Counselor', effective_access_state: 'roi', roi_state: 'roi' }],
        setAccessState: async () => ({})
      },
      insuranceTypes: async () => [{ id: 5, label: 'Medicaid', is_self_pay: 0 }],
      insurance: async () => ({ primary: { payer_name: 'Health First CO', member_id: 'HF123456' }, secondary: null }),
      finalizeInsurance: async () => ({ status: 'submitted' }),
      markSignatures: async () => ({}),
      markDocuments: async () => ({}),
      acknowledgeRoi: async () => ({}),
      send: async () => ({ status: 'sent' }),
      setLifecycleStatus: async ({ clientId, statusKey }) => {
        lifecycleTransitions.push({ clientId, statusKey });
        const [[st]] = await pool.execute('SELECT id FROM client_statuses WHERE agency_id = 1 AND status_key = ?', [statusKey]);
        if (st) await pool.execute('UPDATE clients SET client_status_id = ? WHERE id = ?', [st.id, clientId]);
      },
      queueInsuranceFollowUp: async () => {
        queuedTasks += 1;
        return 4401;
      }
    };

    // Step 1: Demographics with structured middle name
    await savePaperProcessingStep({
      clientId: 501, actorId: 101, step: 'demographics',
      data: {
        documentId: 901, firstName: 'Mateo', middleName: 'Luis', lastName: 'Navarro',
        dateOfBirth: '2017-02-18', gender: 'Male', grade: '4th',
        address_street: '4810 Timberline Drive', address_city: 'Colorado Springs', address_state: 'CO', address_zip: '80918'
      }
    }, deps);

    // Move to Follow-up mid-way and verify progress is preserved
    await movePacketToFollowUp({
      clientId: 501, actorId: 101, documentId: 901,
      exceptions: [{ code: 'guardian_followup_required', owner: 'admin', page: 1, note: 'Confirm email spelling' }]
    }, deps);

    let queueRows = [{ id: 501 }];
    await enrichPendingClientsWithPacketStatus(queueRows, 1, pool);
    expect(queueRows[0].paperPacket.queueStatus).toBe('needs_followup');
    expect(queueRows[0].paperPacket.exceptionCount).toBe(1);

    // Resume Steps 2–4 including School Year, Referral Date, and Legacy Pre-Versioned Attestation
    await savePaperProcessingStep({
      clientId: 501, actorId: 101, step: 'guardian1',
      data: { guardianUserId: 201 }
    }, deps);
    await savePaperProcessingStep({
      clientId: 501, actorId: 101, step: 'guardian2', data: { notListed: true }
    }, deps);
    await savePaperProcessingStep({
      clientId: 501, actorId: 101, step: 'school',
      data: {
        schoolConfirmed: true, sharedCustody: 'no',
        schoolYear: '2026-2027', referralDate: '2026-12-08',
        referralSource: 'School Paper Packet', clinicalReviewRequired: true, clearFollowUp: true
      }
    }, deps);
    await savePaperProcessingStep({
      clientId: 501, actorId: 101, step: 'insurance', data: { insuranceTypeId: 5, reviewed: true }
    }, deps);
    await savePaperProcessingStep({
      clientId: 501, actorId: 101, step: 'consents',
      data: {
        signaturesConfirmed: true, staffRoiConfirmed: true,
        staffChanges: [{ schoolStaffUserId: 301, nextState: 'roi' }],
        evidenceReview: {
          documentId: 901, evaluationId: 88, locale: 'en', versionLabel: '',
          legacyPreVersioned: true, legacyAttestation: true,
          sourceViewed: true, denyReviewed: true,
          roi: { status: 'present', signerName: 'Sofia Navarro', signedDate: '2026-12-05', page: 3 },
          disclosure: { status: 'present', signerName: 'Sofia Navarro', signedDate: '2026-12-05', page: 5 }
        }
      }
    }, deps);

    // Complete processing (with sendInvitations: false — no auto-invitations!)
    const doneState = await completePaperProcessing({
      clientId: 501, actorId: 101, signaturesConfirmed: true, staffRoiConfirmed: true, sendInvitations: false
    }, deps);

    expect(doneState.processedAt).toBeTruthy();
    expect(doneState.insuranceHandoff.taskId).toBe(4401);
    expect(queuedTasks).toBe(1);
    expect(lifecycleTransitions).toEqual([{ clientId: 501, statusKey: 'in_process' }]);

    // Verify Overview fields persisted directly on clients table in MySQL 9.5
    const [[savedClient]] = await pool.execute('SELECT * FROM clients WHERE id = 501');
    expect(savedClient.full_name).toBe('Mateo Luis Navarro');
    expect(savedClient.school_year).toBe('2026-2027');
    expect(String(savedClient.referral_date).slice(0, 10)).toBe('2026-12-08');
    expect(String(savedClient.submission_date).slice(0, 10)).toBe('2026-12-05');
    expect(Number(savedClient.client_status_id)).toBe(2); // In Process

    // Idempotent retry does NOT duplicate insurance task
    await completePaperProcessing({
      clientId: 501, actorId: 101, signaturesConfirmed: true, staffRoiConfirmed: true, sendInvitations: false
    }, deps);
    expect(queuedTasks).toBe(1);

    // Verify packet left ready_to_process queue and is now awaiting_insurance!
    queueRows = [{ id: 501 }];
    await enrichPendingClientsWithPacketStatus(queueRows, 1, pool);
    expect(queueRows[0].paperPacket.queueStatus).toBe('awaiting_insurance');
    expect(queueRows[0].paperPacket.insuranceTaskId).toBe(4401);
  });
});
