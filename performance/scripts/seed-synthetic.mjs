#!/usr/bin/env node
/**
 * Deterministic Synthetic Dataset Generator for Isolated Performance Testing.
 * - ZERO production PII, ZERO real emails (.invalid only), ZERO real phones (+1555010xxxx).
 * - Validates target DB names contain "perf" and are not production schemas/hosts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import bcrypt from '../../backend/node_modules/bcrypt/bcrypt.js';
import mysql from '../../backend/node_modules/mysql2/promise.js';

const PERF_PASSWORD = process.env.PERF_SYNTHETIC_PASSWORD || 'PerfBench!2026';
const MANIFEST_PATH = process.env.PERF_SEED_MANIFEST || '/tmp/perf-seed-manifest.json';

function assertSafeTarget(label, host, dbName) {
  const h = String(host || '').toLowerCase();
  const d = String(dbName || '').toLowerCase();
  if (h.includes('ptonboard-mysql') && !h.includes('perf-ptonboard-mysql')) {
    throw new Error(`SAFETY STOP: ${label} host "${host}" looks like production`);
  }
  if (!d.includes('perf') || ['onboarding_stage', 'onboarding_stage_clinical', 'onboarding_stage_v2', 'ptonboard', 'pt_launch'].includes(d)) {
    throw new Error(`SAFETY STOP: ${label} schema "${dbName}" is not an isolated perf_* database`);
  }
}

function makeConnCfg(prefix, fallbackDb) {
  const host = process.env[`${prefix}HOST`] || process.env.DB_HOST || '127.0.0.1';
  const port = Number(process.env[`${prefix}PORT`] || process.env.DB_PORT || 33330);
  const user = process.env[`${prefix}USER`] || process.env.DB_USER || 'perf_user';
  const password = process.env[`${prefix}PASSWORD`] || process.env.DB_PASSWORD || 'perf_pass';
  const database = process.env[`${prefix}NAME`] || fallbackDb;
  assertSafeTarget(prefix, host, database);
  return host.startsWith('/')
    ? { socketPath: host, user, password, database, timezone: '+00:00', charset: 'utf8mb4_unicode_ci' }
    : { host, port, user, password, database, timezone: '+00:00', charset: 'utf8mb4_unicode_ci' };
}

async function batchInsert(conn, sqlPrefix, rows, chunkSize = 500) {
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const placeholders = chunk.map((r) => `(${r.map(() => '?').join(',')})`).join(',');
    const flat = chunk.flat();
    await conn.query(`${sqlPrefix} VALUES ${placeholders}`, flat);
  }
}

function isoDateOffset(daysAgo, minutesOffset = 0) {
  const d = new Date(Date.now() - daysAgo * 86400_000 + minutesOffset * 60_000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

function futureDate(daysAhead, hour = 10) {
  const d = new Date(Date.now() + daysAhead * 86400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

async function main() {
  const t0 = Date.now();
  const reseed = process.argv.includes('--reseed');
  const mainConn = await mysql.createConnection(makeConnCfg('DB_', 'perf_onboarding_main'));
  const clinConn = await mysql.createConnection(makeConnCfg('CLINICAL_DB_', 'perf_onboarding_clinical'));

  try {
    // Ensure fresh-DB compatibility column exists before seeding
    const [clientTypeCol] = await mainConn.query("SHOW COLUMNS FROM clients LIKE 'client_type'");
    if (!clientTypeCol.length) {
      await mainConn.query(`
        ALTER TABLE clients
        ADD COLUMN client_type ENUM('basic_nonclinical','school','learning','clinical')
        CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
        NOT NULL DEFAULT 'basic_nonclinical'
      `);
    }

    const [[existingAlpha]] = await mainConn.query("SELECT id FROM agencies WHERE slug = 'perf-practice-alpha' LIMIT 1");
    if (existingAlpha && !reseed) {
      const [uRows] = await mainConn.query("SELECT id, email, role FROM users WHERE email LIKE '%@perf-bench.invalid' ORDER BY id");
      const [uaExisting] = await mainConn.query("SELECT user_id, agency_id FROM user_agencies WHERE is_active = 1 AND user_id IN (SELECT id FROM users WHERE email LIKE '%@perf-bench.invalid')");
      const uaMap = new Map();
      for (const r of uaExisting) {
        if (!uaMap.has(r.user_id)) uaMap.set(r.user_id, []);
        uaMap.get(r.user_id).push(r.agency_id);
      }
      const [aRows] = await mainConn.query("SELECT id, slug, organization_type FROM agencies WHERE slug LIKE 'perf-%' ORDER BY id");
      const [cRows] = await mainConn.query("SELECT id FROM communication_conversations WHERE agency_id = ? ORDER BY id DESC LIMIT 100", [existingAlpha.id]);
      const manifest = {
        alreadySeeded: true,
        password: PERF_PASSWORD,
        agencies: aRows,
        users: uRows.map((u) => ({ ...u, agencyIds: uaMap.get(u.id) || [existingAlpha.id] })),
        sampleConversationIds: cRows.map((r) => r.id)
      };
      await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
      console.log(JSON.stringify({ ok: true, alreadySeeded: true, users: uRows.length, agencies: aRows.length, manifestPath: MANIFEST_PATH }));
      return;
    }

    if (existingAlpha && reseed) {
      console.log('[seed] Cleaning prior perf-* synthetic rows...');
      const [perfAgencies] = await mainConn.query("SELECT id FROM agencies WHERE slug LIKE 'perf-%'");
      const agencyIds = perfAgencies.map((a) => a.id);
      if (agencyIds.length) {
        const ph = agencyIds.map(() => '?').join(',');
        const [[nonPerfNotes]] = await clinConn.query(`SELECT COUNT(*) AS cnt FROM clinical_notes WHERE agency_id NOT IN (${ph})`, agencyIds);
        if (Number(nonPerfNotes?.cnt || 0) === 0) {
          await clinConn.query('SET FOREIGN_KEY_CHECKS=0');
          await clinConn.query('TRUNCATE TABLE clinical_notes');
          await clinConn.query('TRUNCATE TABLE clinical_sessions');
          await clinConn.query('SET FOREIGN_KEY_CHECKS=1');
        } else {
          await clinConn.query(`DELETE FROM clinical_notes WHERE provider_signed_at IS NULL AND agency_id IN (${ph})`, agencyIds);
          await clinConn.query(`DELETE FROM clinical_sessions WHERE agency_id IN (${ph})`, agencyIds);
        }
        await mainConn.query(`DELETE FROM clinical_note_signoffs WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM communication_messages WHERE conversation_id IN (SELECT id FROM communication_conversations WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM communication_participants WHERE conversation_id IN (SELECT id FROM communication_conversations WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM communication_conversation_reads WHERE conversation_id IN (SELECT id FROM communication_conversations WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM communication_conversations WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM communication_inbox_members WHERE inbox_id IN (SELECT id FROM communication_inboxes WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM communication_inboxes WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM email_sender_identities WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM notifications WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM office_booking_requests WHERE office_location_id IN (SELECT id FROM office_locations WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM office_room_requests WHERE location_id IN (SELECT id FROM office_locations WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM office_rooms WHERE location_id IN (SELECT id FROM office_locations WHERE agency_id IN (${ph}))`, agencyIds);
        await mainConn.query(`DELETE FROM office_location_agencies WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM office_locations WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM clients WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM supervisor_assignments WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM organization_affiliations WHERE agency_id IN (${ph}) OR organization_id IN (${ph})`, [...agencyIds, ...agencyIds]);
        await mainConn.query(`DELETE FROM plotline_companies WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM plotline_company_drafts WHERE owner_user_id IN (SELECT id FROM users WHERE email LIKE '%@perf-bench.invalid')`);
        await mainConn.query(`DELETE FROM user_agencies WHERE agency_id IN (${ph})`, agencyIds);
        await mainConn.query(`DELETE FROM agencies WHERE id IN (${ph})`, agencyIds);
      }
      const [[nonPerfSec]] = await mainConn.query("SELECT COUNT(*) AS cnt FROM security_evidence WHERE actor_email IS NOT NULL AND actor_email NOT LIKE '%@perf-bench.invalid'");
      if (Number(nonPerfSec?.cnt || 0) === 0) {
        await mainConn.query('TRUNCATE TABLE security_evidence');
      }
      await mainConn.query("DELETE FROM user_activity_log WHERE user_id IN (SELECT id FROM users WHERE email LIKE '%@perf-bench.invalid')");
      await mainConn.query("DELETE FROM users WHERE email LIKE '%@perf-bench.invalid'");
    }

    const passwordHash = await bcrypt.hash(PERF_PASSWORD, 10);
    const fullFeatureFlags = JSON.stringify({
      communicationsEnabled: true,
      sharedInboxEnabled: true,
      clinicalNotesEnabled: true,
      officeSchedulingEnabled: true,
      schoolCareBridgeEnabled: true,
      narriva: { writing: true, compliance: true, quickSign: true, recording: false }
    });
    const sessionSettings = JSON.stringify({ inactivityTimeoutMinutes: 120, sessionLockEnabled: false });

    // 1. Agencies: 3 full practice tenants + 1 Plotline non-communications tenant + 12 schools
    const agencyDefs = [
      { name: 'Perf Practice Alpha', slug: 'perf-practice-alpha', type: 'agency', flags: fullFeatureFlags },
      { name: 'Perf Practice Beta', slug: 'perf-practice-beta', type: 'agency', flags: fullFeatureFlags },
      { name: 'Perf Practice Gamma', slug: 'perf-practice-gamma', type: 'agency', flags: fullFeatureFlags },
      { name: 'Perf Plotline Org', slug: 'perf-plotline-org', type: 'agency', flags: JSON.stringify({ plotlineOnly: true }) }
    ];
    for (let s = 1; s <= 12; s++) {
      const code = String(s).padStart(2, '0');
      agencyDefs.push({
        name: `Perf School ${code}`,
        slug: `perf-school-${code}`,
        portalUrl: `perf-school-${code}`,
        type: 'school',
        flags: JSON.stringify({ schoolCareBridgeEnabled: true })
      });
    }

    const agencies = [];
    for (const def of agencyDefs) {
      const [res] = await mainConn.execute(
        `INSERT INTO agencies (name, slug, portal_url, organization_type, is_active, is_archived, feature_flags, session_settings_json, timezone)
         VALUES (?, ?, ?, ?, 1, 0, ?, ?, 'America/Denver')`,
        [def.name, def.slug, def.portalUrl || def.slug, def.type, def.flags, sessionSettings]
      );
      agencies.push({ id: res.insertId, ...def });
    }
    const alpha = agencies[0];
    const beta = agencies[1];
    const gamma = agencies[2];
    const plotline = agencies[3];
    const schools = agencies.slice(4);

    // Affiliate all 12 schools with Alpha & Beta
    const affRows = [];
    for (const sch of schools) {
      affRows.push([alpha.id, sch.id, 1]);
      affRows.push([beta.id, sch.id, 1]);
    }
    await batchInsert(mainConn, 'INSERT INTO organization_affiliations (agency_id, organization_id, is_active)', affRows, 50);

    // 2. Users (60 loginable accounts across roles)
    const userSpecs = [];
    for (let i = 1; i <= 3; i++) userSpecs.push({ email: `perf-super-${i}@perf-bench.invalid`, role: 'super_admin', first: 'PerfSuper', last: `User${i}`, sup: 1, prov: 1, staff: 1 });
    for (let i = 1; i <= 7; i++) userSpecs.push({ email: `perf-admin-${i}@perf-bench.invalid`, role: 'admin', first: 'PerfAdmin', last: `User${i}`, sup: 1, prov: 1, staff: 1 });
    for (let i = 1; i <= 10; i++) userSpecs.push({ email: `perf-sup-${i}@perf-bench.invalid`, role: 'supervisor', first: 'PerfSupervisor', last: `User${i}`, sup: 1, prov: 1, staff: 1 });
    for (let i = 1; i <= 30; i++) userSpecs.push({ email: `perf-prov-${i}@perf-bench.invalid`, role: 'provider', first: 'PerfProvider', last: `User${i}`, sup: 0, prov: 1, staff: 1 });
    for (let i = 1; i <= 10; i++) userSpecs.push({ email: `perf-staff-${i}@perf-bench.invalid`, role: 'staff', first: 'PerfStaff', last: `User${i}`, sup: 0, prov: 0, staff: 1 });

    const users = [];
    for (let idx = 0; idx < userSpecs.length; idx++) {
      const u = userSpecs[idx];
      const phone = `+1555010${String(1000 + idx).slice(-4)}`;
      const [res] = await mainConn.execute(
        `INSERT INTO users (
           email, username, work_email, phone_number, password_hash, password_changed_at,
           role, status, email_verified_at, is_active, is_archived,
           first_name, last_name, has_supervisor_privileges, has_provider_access, has_staff_access,
           in_office_available, sso_password_override, timezone
         ) VALUES (?, ?, ?, ?, ?, NOW(), ?, 'ACTIVE_EMPLOYEE', NOW(), 1, 0, ?, ?, ?, ?, ?, 1, 0, 'America/Denver')`,
        [u.email, u.email.split('@')[0], u.email, phone, passwordHash, u.role, u.first, u.last, u.sup, u.prov, u.staff]
      );
      users.push({ id: res.insertId, ...u, phone });
    }

    // Plotline company row so perf-plotline-org enforces plotline policy 403 on comm endpoints
    const plotlineDraftId = crypto.randomUUID();
    await mainConn.execute(
      `INSERT INTO plotline_company_drafts (id, owner_user_id, revision, content_json, created_at, updated_at)
       VALUES (?, ?, 1, '{}', NOW(), NOW())`,
      [plotlineDraftId, users[0].id]
    );
    await mainConn.execute(
      `INSERT INTO plotline_companies (agency_id, owner_user_id, draft_id, industry, timezone, is_qa, trial_started_at, trial_ends_at, terms_version, terms_accepted_at, created_at)
       VALUES (?, ?, ?, 'staffing', 'America/Denver', 1, NOW(), DATE_ADD(NOW(), INTERVAL 365 DAY), '2026-10', NOW(), NOW())`,
      [plotline.id, users[0].id, plotlineDraftId]
    );

    // Assign multi-agency memberships (realistic fan-out for capabilities & MessagesHubShell)
    const uaRows = [];
    const userAgencyMap = new Map();
    for (let i = 0; i < users.length; i++) {
      const uid = users[i].id;
      const memberIds = [alpha.id];
      uaRows.push([uid, alpha.id, 1, 1]);
      if (i % 2 === 0 || users[i].role === 'super_admin') {
        uaRows.push([uid, beta.id, 1, 0]);
        memberIds.push(beta.id);
      }
      if (i % 3 === 0) {
        uaRows.push([uid, gamma.id, 1, 0]);
        memberIds.push(gamma.id);
      }
      if (i % 2 === 0) {
        uaRows.push([uid, plotline.id, 1, 0]);
      }
      // Assign subset of schools to each user
      for (let s = 0; s < 4; s++) {
        const sch = schools[(i + s) % schools.length];
        uaRows.push([uid, sch.id, 1, 0]);
      }
      userAgencyMap.set(uid, memberIds);
    }
    await batchInsert(mainConn, 'INSERT INTO user_agencies (user_id, agency_id, is_active, is_default)', uaRows, 250);

    // Historical login rows so login endpoint does not treat perf logins as first-login
    await batchInsert(
      mainConn,
      'INSERT INTO user_activity_log (action_type, user_id, agency_id, ip_address, user_agent, session_id)',
      users.map((u) => ['login', u.id, alpha.id, '127.0.0.1', 'perf-seed/1.0', `seed-${u.id}`]),
      100
    );

    const supervisors = users.filter((u) => u.role === 'supervisor');
    const providers = users.filter((u) => u.role === 'provider');
    const admins = users.filter((u) => u.role === 'admin' || u.role === 'super_admin');

    // Supervisor assignments (3 providers per supervisor = 30 pairs)
    const supAssignRows = [];
    for (let i = 0; i < providers.length; i++) {
      const sup = supervisors[i % supervisors.length];
      supAssignRows.push([sup.id, providers[i].id, alpha.id, 'primary', 1, admins[0].id]);
    }
    await batchInsert(mainConn, 'INSERT INTO supervisor_assignments (supervisor_id, supervisee_id, agency_id, supervisor_type, is_primary, created_by_user_id)', supAssignRows, 100);

    // 3. Clients (300 synthetic clients)
    const clientRows = [];
    for (let i = 1; i <= 300; i++) {
      const ag = i <= 180 ? alpha.id : i <= 250 ? beta.id : gamma.id;
      const orgId = i % 3 === 0 ? schools[i % schools.length].id : ag;
      const prov = providers[i % providers.length];
      const code = String(i).padStart(3, '0');
      clientRows.push([
        orgId,
        ag,
        prov.id,
        `PF${code}`,
        `Perf Client ${code}`,
        `+1555011${String(1000 + i).slice(-4)}`,
        `perf-client-${code}@perf-bench.invalid`,
        'ACTIVE',
        '2026-09-01',
        'APPROVED',
        'ADMIN_CREATED',
        i % 3 === 0 ? 'school' : 'clinical',
        admins[0].id
      ]);
    }
    await batchInsert(
      mainConn,
      'INSERT INTO clients (organization_id, agency_id, provider_id, initials, full_name, contact_phone, email, status, submission_date, document_status, source, client_type, created_by_user_id)',
      clientRows,
      150
    );
    const [insertedClients] = await mainConn.query("SELECT id, agency_id, provider_id FROM clients WHERE initials LIKE 'PF%' ORDER BY id");

    // 4. Email Sender Identities + Communication Inboxes + Members
    const practiceAgencies = [alpha, beta, gamma];
    const identityIds = [];
    const inboxIds = [];
    for (const ag of practiceAgencies) {
      for (const key of ['support', 'intake', 'billing', 'records']) {
        const [res] = await mainConn.execute(
          `INSERT INTO email_sender_identities (agency_id, identity_key, display_name, from_email, is_active)
           VALUES (?, ?, ?, ?, 1)`,
          [ag.id, `${ag.slug}-${key}`, `${ag.name} ${key}`, `${key}.${ag.slug}@perf-bench.invalid`]
        );
        identityIds.push({ id: res.insertId, agencyId: ag.id, key, email: `${key}.${ag.slug}@perf-bench.invalid`, name: `${ag.name} ${key}` });
      }
    }

    // Shared inboxes (12) + Personal inboxes (28) = 40 inboxes
    const sharedInboxIds = [];
    for (const ident of identityIds) {
      const [res] = await mainConn.execute(
        `INSERT INTO communication_inboxes (agency_id, sender_identity_id, kind, owner_user_id, identity_key, display_name, from_email, is_active)
         VALUES (?, ?, 'shared', NULL, ?, ?, ?, 1)`,
        [ident.agencyId, ident.id, ident.key, ident.name, ident.email]
      );
      sharedInboxIds.push({ id: res.insertId, agencyId: ident.agencyId });
      inboxIds.push(res.insertId);
    }
    for (let i = 0; i < 28; i++) {
      const u = users[i];
      const [res] = await mainConn.execute(
        `INSERT INTO communication_inboxes (agency_id, sender_identity_id, kind, owner_user_id, identity_key, display_name, from_email, is_active)
         VALUES (?, NULL, 'personal', ?, ?, ?, ?, 1)`,
        [alpha.id, u.id, `personal_${u.id}`, `${u.first} ${u.last}`, u.email]
      );
      inboxIds.push(res.insertId);
    }

    // Grant all 60 users membership to shared inboxes on Alpha (+ Beta/Gamma for half)
    const memberRows = [];
    for (let ui = 0; ui < users.length; ui++) {
      const uid = users[ui].id;
      for (const box of sharedInboxIds) {
        if (box.agencyId === alpha.id || ui % 2 === 0) {
          memberRows.push([box.id, uid, ui < 10 ? 'owner' : 'member']);
        }
      }
    }
    await batchInsert(mainConn, 'INSERT INTO communication_inbox_members (inbox_id, user_id, role)', memberRows, 250);

    // 5. Conversations (2,500) & Messages (15,000) & Participants (5,000) & Reads (3,000)
    console.log('[seed] Seeding 2,500 conversations & 15,000 messages...');
    const channels = ['email', 'email', 'email', 'sms', 'internal', 'secure'];
    const statuses = ['new', 'needs_reply', 'waiting_on_them', 'follow_up', 'resolved'];
    const trusts = ['staff', 'school_staff', 'guardian', 'client', 'unknown'];
    const convRows = [];
    for (let c = 0; c < 2500; c++) {
      const box = sharedInboxIds[c % sharedInboxIds.length];
      const ch = channels[c % channels.length];
      const st = statuses[c % statuses.length];
      const tr = trusts[c % trusts.length];
      const owner = users[c % users.length];
      const daysAgo = c % 90;
      const archived = c % 17 === 0 ? isoDateOffset(daysAgo + 1) : null;
      const isUnknown = tr === 'unknown' ? 1 : 0;
      const isSpam = c % 41 === 0 ? 1 : 0;
      convRows.push([
        box.agencyId,
        box.id,
        ch,
        `Perf Thread #${c + 1} (${ch})`,
        st,
        c % 9 === 0 ? 'high' : 'normal',
        owner.id,
        isSpam,
        archived,
        isoDateOffset(daysAgo, c % 60),
        `Synthetic message preview for conversation ${c + 1}`,
        tr,
        isUnknown
      ]);
    }
    await batchInsert(
      mainConn,
      `INSERT INTO communication_conversations
       (agency_id, inbox_id, channel, subject, status, priority, owner_user_id, is_spam, archived_at, last_message_at, last_message_preview, sender_trust, is_unknown_sender)`,
      convRows,
      500
    );

    const [convDbRows] = await mainConn.query(
      `SELECT id, agency_id, channel, owner_user_id, last_message_at
         FROM communication_conversations
        WHERE subject LIKE 'Perf Thread #%'
        ORDER BY id`
    );

    const msgRows = [];
    const partRows = [];
    const readRows = [];
    for (let i = 0; i < convDbRows.length; i++) {
      const cv = convDbRows[i];
      const cli = insertedClients[i % insertedClients.length];
      partRows.push([cv.id, 'client', `perf-client-${(i % 300) + 1}@perf-bench.invalid`, `Perf Client ${(i % 300) + 1}`, 'client', cli.id, 1]);
      partRows.push([cv.id, 'user', users[i % users.length].email, `Perf User ${(i % users.length) + 1}`, 'user', users[i % users.length].id, 0]);

      if (i % 5 !== 0) {
        readRows.push([cv.id, users[i % users.length].id, isoDateOffset((i % 30) + 1), 0]);
        if (i % 2 === 0) readRows.push([cv.id, users[(i + 1) % users.length].id, isoDateOffset((i % 15) + 1), i % 6 === 0 ? 1 : 0]);
      }

      for (let m = 0; m < 6; m++) {
        const direction = m % 3 === 0 ? 'inbound' : m % 3 === 1 ? 'outbound' : 'internal';
        const isInternal = direction === 'internal' ? 1 : 0;
        const sendStatus = direction === 'inbound' ? 'received' : 'sent';
        const ts = isoDateOffset((i % 85) + (5 - m), m * 12);
        msgRows.push([
          cv.id,
          cv.channel,
          direction,
          direction === 'inbound' ? null : cv.owner_user_id,
          JSON.stringify({ email: direction === 'inbound' ? 'external@perf-bench.invalid' : 'staff@perf-bench.invalid' }),
          JSON.stringify([{ email: direction === 'inbound' ? 'staff@perf-bench.invalid' : 'external@perf-bench.invalid' }]),
          `Perf Thread #${i + 1}`,
          `Synthetic body ${m + 1} for perf conversation ${cv.id}`,
          isInternal,
          sendStatus,
          ts,
          ts
        ]);
      }
    }
    await batchInsert(
      mainConn,
      `INSERT INTO communication_messages
       (conversation_id, channel, direction, author_user_id, from_json, to_json, subject, body_text, is_internal_note, send_status, sent_at, created_at)`,
      msgRows,
      500
    );
    await batchInsert(
      mainConn,
      `INSERT INTO communication_participants (conversation_id, kind, email, display_name, linked_entity_type, linked_entity_id, is_primary)`,
      partRows,
      500
    );
    await batchInsert(
      mainConn,
      `INSERT IGNORE INTO communication_conversation_reads (conversation_id, user_id, last_read_at, forced_unread)`,
      readRows,
      500
    );

    // 6. Notifications (8,000 rows)
    const notifRows = [];
    for (let n = 0; n < 8000; n++) {
      const u = users[n % users.length];
      notifRows.push([
        n % 3 === 0 ? 'note_pending' : n % 3 === 1 ? 'office_request' : 'message_received',
        n % 10 === 0 ? 'warning' : 'info',
        `Perf Notification #${n + 1}`,
        `Synthetic notification message #${n + 1}`,
        u.id,
        alpha.id,
        n % 4 === 0 ? 1 : 0,
        0
      ]);
    }
    await batchInsert(
      mainConn,
      `INSERT INTO notifications (type, severity, title, message, user_id, agency_id, is_read, is_resolved)`,
      notifRows,
      500
    );

    // 7. Clinical Sessions + Clinical Notes + Supervisor Signoffs (500 notes, 400 pending signoffs)
    console.log('[seed] Seeding 500 clinical notes & 400 signoffs...');
    const sessRows = [];
    for (let i = 0; i < 500; i++) {
      const cli = insertedClients[i % insertedClients.length];
      const prov = providers[i % providers.length];
      sessRows.push([
        cli.agency_id,
        cli.id,
        prov.id,
        'America/Denver',
        isoDateOffset((i % 45) + 1),
        isoDateOffset((i % 45) + 1, 50),
        'completed',
        '11',
        50,
        0,
        prov.id,
        '90837',
        '90837',
        prov.id
      ]);
    }
    await batchInsert(
      clinConn,
      `INSERT INTO clinical_sessions (agency_id, client_id, provider_user_id, source_timezone, scheduled_start_at, scheduled_end_at, encounter_status, place_of_service, duration_minutes, is_telehealth, rendering_provider_user_id, service_code, effective_service_code, created_by_user_id)`,
      sessRows,
      250
    );
    const [sessDb] = await clinConn.query(`SELECT id, agency_id, client_id, provider_user_id, scheduled_start_at FROM clinical_sessions WHERE agency_id IN (?,?,?) ORDER BY id DESC LIMIT 500`, [alpha.id, beta.id, gamma.id]);
    const noteRows = [];
    for (let i = 0; i < sessDb.length; i++) {
      const s = sessDb[i];
      noteRows.push([
        s.id,
        s.agency_id,
        s.client_id,
        `Perf Progress Note #${i + 1}`,
        'Synthetic clinical progress note content for benchmark.',
        JSON.stringify({ serviceCode: '90837', dateOfService: String(s.scheduled_start_at).slice(0, 10) }),
        s.provider_user_id,
        0,
        'progress_note',
        1,
        1,
        isoDateOffset((i % 30) + 1)
      ]);
    }
    await batchInsert(
      clinConn,
      `INSERT INTO clinical_notes (clinical_session_id, agency_id, client_id, title, note_payload, metadata_json, created_by_user_id, is_deleted, note_type, version_number, is_billable, provider_signed_at)`,
      noteRows,
      250
    );
    const [noteDb] = await clinConn.query(`SELECT id, agency_id, created_by_user_id, provider_signed_at FROM clinical_notes WHERE title LIKE 'Perf Progress Note #%' ORDER BY id LIMIT 400`);
    const signoffRows = [];
    for (let i = 0; i < noteDb.length; i++) {
      const n = noteDb[i];
      const sup = supervisors[i % supervisors.length];
      signoffRows.push([n.agency_id, n.id, n.created_by_user_id, sup.id, n.provider_signed_at, 'awaiting_supervisor']);
    }
    await batchInsert(
      mainConn,
      `INSERT INTO clinical_note_signoffs (agency_id, clinical_note_id, provider_user_id, supervisor_user_id, provider_signed_at, status)`,
      signoffRows,
      200
    );

    // 8. Office Locations, Rooms & Pending Requests (120 booking + 60 legacy)
    const officeLocIds = [];
    const roomIds = [];
    for (let locIdx = 1; locIdx <= 4; locIdx++) {
      const ag = locIdx <= 2 ? alpha : beta;
      const [locRes] = await mainConn.execute(
        `INSERT INTO office_locations (agency_id, name, street_address, city, state, postal_code, timezone, access_key, is_active)
         VALUES (?, ?, '100 Perf Way', 'Denver', 'CO', '80202', 'America/Denver', ?, 1)`,
        [ag.id, `Perf Office ${locIdx}`, `perf-office-${locIdx}`]
      );
      officeLocIds.push({ id: locRes.insertId, agencyId: ag.id });
      await mainConn.execute(`INSERT INTO office_location_agencies (office_location_id, agency_id) VALUES (?, ?)`, [locRes.insertId, ag.id]);
      for (let r = 1; r <= 4; r++) {
        const [roomRes] = await mainConn.execute(
          `INSERT INTO office_rooms (location_id, room_number, label, name, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`,
          [locRes.insertId, r, `Room ${r}`, `Perf Office ${locIdx} Room ${r}`, r]
        );
        roomIds.push({ id: roomRes.insertId, locationId: locRes.insertId });
      }
    }
    const bookingReqRows = [];
    for (let i = 0; i < 120; i++) {
      const room = roomIds[i % roomIds.length];
      const prov = providers[i % providers.length];
      const cli = insertedClients[i % insertedClients.length];
      const startAt = futureDate(2 + (i % 21), 9 + (i % 7));
      const endAt = futureDate(2 + (i % 21), 10 + (i % 7));
      const rec = i % 3 === 0 ? 'WEEKLY' : i % 3 === 1 ? 'BIWEEKLY' : 'ONCE';
      bookingReqRows.push(['PROVIDER_REQUEST', 'PENDING', room.locationId, room.id, prov.id, cli.id, startAt, endAt, rec, 'IN_PERSON', 'Synthetic pending office request']);
    }
    await batchInsert(
      mainConn,
      `INSERT INTO office_booking_requests (request_type, status, office_location_id, room_id, requested_provider_id, client_id, start_at, end_at, recurrence, modality, requester_notes)`,
      bookingReqRows,
      100
    );
    const roomReqRows = [];
    for (let i = 0; i < 60; i++) {
      const room = roomIds[i % roomIds.length];
      const prov = providers[i % providers.length];
      roomReqRows.push([prov.id, room.locationId, room.id, i % 2 === 0 ? 'RECURRING' : 'ONE_TIME', 'PENDING', futureDate(3 + (i % 14), 11), futureDate(3 + (i % 14), 12), 'Synthetic room request']);
    }
    await batchInsert(
      mainConn,
      `INSERT INTO office_room_requests (user_id, location_id, room_id, request_type, status, start_at, end_at, notes)`,
      roomReqRows,
      60
    );

    // 9. Baseline Security Evidence volume (25,000 rows so secondary index insert cost is realistic)
    console.log('[seed] Seeding 25,000 baseline security_evidence rows...');
    const secRows = [];
    for (let i = 0; i < 25000; i++) {
      const u = users[i % users.length];
      const reqUuid = crypto.randomUUID();
      secRows.push([
        crypto.randomUUID(),
        reqUuid,
        isoDateOffset((i % 30) + 1, i % 1440),
        i % 3 === 0 ? 'received' : i % 3 === 1 ? 'authenticated' : 'completed',
        u.id,
        u.email,
        u.role,
        crypto.createHash('sha256').update(`seed-session-${u.id}`).digest('hex'),
        'GET',
        '/api/perf-seed/sample',
        '127.0.0.1',
        'synthetic',
        '127.0.0.1',
        '[]',
        'perf-seed/1.0',
        'request',
        i % 3 === 2 ? 'succeeded' : 'started',
        i % 3 === 2 ? 200 : null,
        i % 3 === 2 ? 512 : null,
        i % 3 === 2 ? 42 : null,
        '{}',
        'perf-seed'
      ]);
    }
    await batchInsert(
      mainConn,
      `INSERT INTO security_evidence (event_id, request_id, occurred_at, phase, user_id, actor_email, actor_role, session_ref, method, route, client_ip, ip_source, peer_ip, forwarded_ips, user_agent, action, outcome, status_code, response_bytes, duration_ms, details, build_id)`,
      secRows,
      1000
    );

    const manifest = {
      seededAt: new Date().toISOString(),
      password: PERF_PASSWORD,
      agencies: agencies.map((a) => ({ id: a.id, slug: a.slug, organization_type: a.type })),
      users: users.map((u) => ({ id: u.id, email: u.email, role: u.role, agencyIds: userAgencyMap.get(u.id) || [alpha.id] })),
      counts: {
        agencies: agencies.length,
        users: users.length,
        clients: insertedClients.length,
        inboxes: inboxIds.length,
        conversations: convDbRows.length,
        messages: msgRows.length,
        notifications: notifRows.length,
        clinicalNotes: noteRows.length,
        clinicalNoteSignoffs: signoffRows.length,
        officeBookingRequests: bookingReqRows.length,
        officeRoomRequests: roomReqRows.length,
        securityEvidenceBaseline: secRows.length
      },
      sampleConversationIds: convDbRows.filter((r) => r.agency_id === alpha.id).slice(0, 100).map((r) => r.id)
    };
    await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
    console.log(JSON.stringify({ ok: true, elapsedMs: Date.now() - t0, manifestPath: MANIFEST_PATH, counts: manifest.counts }, null, 2));
  } finally {
    await mainConn.end();
    await clinConn.end();
  }
}

main().catch((err) => {
  console.error('[seed-synthetic] FATAL:', err);
  process.exit(1);
});
