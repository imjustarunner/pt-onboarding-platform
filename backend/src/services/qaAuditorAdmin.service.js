import crypto from 'crypto';
import pool from '../config/database.js';
import { isAuricwellQaAgency } from '../utils/auricwellQaPolicy.js';
import {
  QA_AUDITOR_AGENCY_ID,
  QA_AUDITOR_AGENCY_SLUG,
  QA_AUDITOR_DEFAULT_SCOPES,
  QA_AUDITOR_ROLE,
  normalizeQaAuditorScopes
} from '../utils/qaAuditorPolicy.js';

const fail = (status, message, code = 'QA_AUDITOR_ERROR') =>
  Object.assign(new Error(message), { status, code });

const DEFAULT_EXPIRY_DAYS = 90;
const MAX_EXPIRY_DAYS = 365;

function parseExpiresAt({ expiresAt, expiresInDays } = {}) {
  if (expiresAt) {
    const d = new Date(expiresAt);
    if (Number.isNaN(d.getTime())) throw fail(400, 'Provide a valid expiration timestamp.');
    if (d.getTime() <= Date.now()) throw fail(400, 'Expiration date must be in the future.');
    const maxMs = Date.now() + MAX_EXPIRY_DAYS * 86_400_000;
    if (d.getTime() > maxMs) {
      throw fail(400, `QA Auditor access cannot exceed ${MAX_EXPIRY_DAYS} days without review.`);
    }
    return d;
  }
  const days = expiresInDays == null ? DEFAULT_EXPIRY_DAYS : Number(expiresInDays);
  if (!Number.isFinite(days) || days < 1 || days > MAX_EXPIRY_DAYS) {
    throw fail(400, `expiresInDays must be between 1 and ${MAX_EXPIRY_DAYS}.`);
  }
  return new Date(Date.now() + days * 86_400_000);
}

/**
 * Read-only synthetic hygiene verification of AuricWell QA Demo (Agency ID 450).
 * Verifies Agency 450 is marked syntheticOnly and checks for accidental real-staff
 * or cross-agency contamination before provisioning an external QA Auditor.
 */
export async function verifyAgency450SyntheticHygiene(db = pool) {
  const [[agency]] = await db.execute(
    `SELECT id, name, slug, portal_url, organization_type, is_active, is_archived, feature_flags
     FROM agencies WHERE id = ? LIMIT 1`,
    [QA_AUDITOR_AGENCY_ID]
  );

  const checks = [];
  const agencyOk = Boolean(
    agency
    && Number(agency.id) === QA_AUDITOR_AGENCY_ID
    && agency.slug === QA_AUDITOR_AGENCY_SLUG
    && ![false, 0, '0'].includes(agency.is_active)
    && ![true, 1, '1'].includes(agency.is_archived)
    && isAuricwellQaAgency(agency)
  );
  checks.push({
    key: 'agency_synthetic_marker',
    label: 'Agency 450 verified as active AuricWell QA Demo with qaSandbox.syntheticOnly = true',
    passed: agencyOk,
    count: agencyOk ? 0 : 1
  });

  if (!agency) {
    return { verified: false, clean: false, agency: null, checks };
  }

  const safeCount = async (sql, params = []) => {
    try {
      const [[row]] = await db.execute(sql, params);
      return Number(row?.cnt || 0);
    } catch (err) {
      if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(err?.code)) return 0;
      throw err;
    }
  };

  // 1. Real (non-demo) staff accounts with active membership in Agency 450
  const realStaffCount = await safeCount(
    `SELECT COUNT(DISTINCT u.id) AS cnt
     FROM user_agencies ua
     JOIN users u ON u.id = ua.user_id
     WHERE ua.agency_id = ?
       AND COALESCE(ua.is_active, 1) = 1
       AND COALESCE(u.is_demo, 0) = 0
       AND COALESCE(u.is_qa_auditor, 0) = 0
       AND LOWER(COALESCE(u.role, '')) NOT IN ('super_admin', 'qa_auditor')
       AND COALESCE(u.is_archived, 0) = 0`,
    [QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_real_staff_in_agency_450',
    label: 'No non-synthetic staff accounts are active members of Agency 450',
    passed: realStaffCount === 0,
    count: realStaffCount
  });

  // 2. Demo staff in Agency 450 who also hold memberships in non-450 agencies
  const crossAgencyMemberCount = await safeCount(
    `SELECT COUNT(DISTINCT ua450.user_id) AS cnt
     FROM user_agencies ua450
     JOIN user_agencies ua_other ON ua_other.user_id = ua450.user_id
       AND ua_other.agency_id <> ?
       AND COALESCE(ua_other.is_active, 1) = 1
     JOIN users u ON u.id = ua450.user_id
     WHERE ua450.agency_id = ?
       AND COALESCE(ua450.is_active, 1) = 1
       AND COALESCE(u.is_demo, 0) = 1`,
    [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_cross_agency_demo_memberships',
    label: 'Synthetic Agency 450 users hold no active memberships in other agencies',
    passed: crossAgencyMemberCount === 0,
    count: crossAgencyMemberCount
  });

  // 3. Clients in Agency 450 linked to another agency via client_agency_assignments
  const crossAgencyClientCount = await safeCount(
    `SELECT COUNT(DISTINCT c.id) AS cnt
     FROM clients c
     JOIN client_agency_assignments ca ON ca.client_id = c.id
       AND ca.agency_id <> ?
       AND COALESCE(ca.is_active, 1) = 1
     WHERE c.agency_id = ?`,
    [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_cross_agency_client_links',
    label: 'Agency 450 clients have no active assignments to non-450 agencies',
    passed: crossAgencyClientCount === 0,
    count: crossAgencyClientCount
  });

  // 4. Guardians linked to Agency 450 clients must be synthetic and not linked to non-450 clients
  const crossAgencyGuardianCount = await safeCount(
    `SELECT COUNT(DISTINCT cg.guardian_user_id) AS cnt
     FROM client_guardians cg
     JOIN clients c450 ON c450.id = cg.client_id AND c450.agency_id = ?
     JOIN users u ON u.id = cg.guardian_user_id
     WHERE COALESCE(u.is_demo, 0) = 0
        OR EXISTS (
          SELECT 1 FROM client_guardians cg_other
          JOIN clients c_other ON c_other.id = cg_other.client_id
          WHERE cg_other.guardian_user_id = cg.guardian_user_id
            AND c_other.agency_id <> ?
        )`,
    [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_real_or_cross_agency_guardians',
    label: 'Guardians linked to Agency 450 clients are synthetic and isolated from other agencies',
    passed: crossAgencyGuardianCount === 0,
    count: crossAgencyGuardianCount
  });

  // 5. Documents & insurance cards in Agency 450 must reference only Agency 450 clients
  const crossAgencyDocCount = await safeCount(
    `SELECT COUNT(*) AS cnt
     FROM client_phi_documents d
     JOIN clients c ON c.id = d.client_id
     WHERE d.agency_id = ? AND c.agency_id <> ?`,
    [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
  );
  const crossAgencyInsuranceCardCount = await safeCount(
    `SELECT COUNT(*) AS cnt
     FROM client_insurance_cards ic
     JOIN clients c ON c.id = ic.client_id
     WHERE ic.agency_id = ? AND c.agency_id <> ?`,
    [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_cross_agency_documents_or_insurance_cards',
    label: 'Agency 450 documents and insurance cards reference only Agency 450 synthetic clients',
    passed: (crossAgencyDocCount + crossAgencyInsuranceCardCount) === 0,
    count: crossAgencyDocCount + crossAgencyInsuranceCardCount
  });

  // 6. Payroll summaries & import rows in Agency 450 referencing non-demo users
  const nonDemoPayrollCount = await safeCount(
    `SELECT COUNT(DISTINCT ps.user_id) AS cnt
     FROM payroll_summaries ps
     JOIN payroll_periods pp ON pp.id = ps.payroll_period_id
     JOIN users u ON u.id = ps.user_id
     WHERE pp.agency_id = ?
       AND COALESCE(u.is_demo, 0) = 0`,
    [QA_AUDITOR_AGENCY_ID]
  );
  const nonDemoPayrollImportCount = await safeCount(
    `SELECT COUNT(DISTINCT pir.user_id) AS cnt
     FROM payroll_import_rows pir
     JOIN payroll_periods pp ON pp.id = pir.payroll_period_id
     JOIN users u ON u.id = pir.user_id
     WHERE pp.agency_id = ?
       AND pir.user_id IS NOT NULL
       AND COALESCE(u.is_demo, 0) = 0`,
    [QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_real_employee_payroll_fixtures',
    label: 'Agency 450 payroll summaries and import rows reference only synthetic demo users',
    passed: (nonDemoPayrollCount + nonDemoPayrollImportCount) === 0,
    count: nonDemoPayrollCount + nonDemoPayrollImportCount
  });

  // 7. Communications & shared resources (support tickets / document shares) in Agency 450
  const crossAgencyTicketCount = await safeCount(
    `SELECT COUNT(*) AS cnt
     FROM support_tickets st
     JOIN clients c ON c.id = st.client_id
     WHERE st.agency_id = ? AND c.agency_id <> ?`,
    [QA_AUDITOR_AGENCY_ID, QA_AUDITOR_AGENCY_ID]
  );
  const crossAgencyCommCount = await safeCount(
    `SELECT COUNT(*) AS cnt
     FROM user_communications uc
     JOIN users u ON u.id = uc.user_id
     WHERE uc.agency_id = ?
       AND COALESCE(u.is_demo, 0) = 0
       AND COALESCE(u.is_qa_auditor, 0) = 0
       AND LOWER(COALESCE(u.role, '')) <> 'super_admin'`,
    [QA_AUDITOR_AGENCY_ID]
  );
  checks.push({
    key: 'no_cross_agency_communications_or_shared_resources',
    label: 'Agency 450 communications and shared resources contain no real staff or cross-agency clients',
    passed: (crossAgencyTicketCount + crossAgencyCommCount) === 0,
    count: crossAgencyTicketCount + crossAgencyCommCount
  });

  const clean = checks.every((c) => c.passed);
  return {
    verified: agencyOk,
    clean,
    agency: {
      id: Number(agency.id),
      name: agency.name,
      slug: agency.slug
    },
    checks
  };
}

function formatAccountRow(row) {
  const expiresAt = row.expires_at ? new Date(row.expires_at) : null;
  const isExpired = !!(expiresAt && !Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() <= Date.now());
  const isRevoked = row.status === 'revoked' || !!row.revoked_at;
  const effectiveStatus = isRevoked ? 'revoked' : (isExpired ? 'expired' : row.status);
  const effectiveActive = effectiveStatus === 'active'
    && ![false, 0, '0'].includes(row.user_is_active)
    && ![true, 1, '1'].includes(row.user_is_archived);

  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    email: row.email,
    firstName: row.first_name || '',
    lastName: row.last_name || '',
    agencyId: Number(row.agency_id),
    agencyName: row.agency_name || 'AuricWell QA Demo',
    agencySlug: row.agency_slug || QA_AUDITOR_AGENCY_SLUG,
    status: effectiveStatus,
    effectiveActive,
    isExpired,
    readOnly: true,
    scopes: normalizeQaAuditorScopes(row.allowed_scopes_json),
    grantedAt: row.granted_at || null,
    grantedBy: row.granted_by_user_id ? {
      id: Number(row.granted_by_user_id),
      email: row.granted_by_email || null,
      name: [row.granted_by_first_name, row.granted_by_last_name].filter(Boolean).join(' ') || null
    } : null,
    expiresAt: row.expires_at || null,
    lastLoginAt: row.last_login_at || null,
    lastUsedAt: row.last_used_at || null,
    revokedAt: row.revoked_at || null,
    revokeReason: row.revoke_reason || null,
    revokedBy: row.revoked_by_user_id ? {
      id: Number(row.revoked_by_user_id),
      email: row.revoked_by_email || null,
      name: [row.revoked_by_first_name, row.revoked_by_last_name].filter(Boolean).join(' ') || null
    } : null,
    notes: row.notes || null
  };
}

export async function listQaAuditorAccounts(db = pool) {
  const [rows] = await db.execute(
    `SELECT qa.*,
            u.email, u.first_name, u.last_name, u.is_active AS user_is_active, u.is_archived AS user_is_archived,
            a.name AS agency_name, a.slug AS agency_slug,
            gb.email AS granted_by_email, gb.first_name AS granted_by_first_name, gb.last_name AS granted_by_last_name,
            rb.email AS revoked_by_email, rb.first_name AS revoked_by_first_name, rb.last_name AS revoked_by_last_name
     FROM qa_auditor_accounts qa
     JOIN users u ON u.id = qa.user_id
     LEFT JOIN agencies a ON a.id = qa.agency_id
     LEFT JOIN users gb ON gb.id = qa.granted_by_user_id
     LEFT JOIN users rb ON rb.id = qa.revoked_by_user_id
     ORDER BY qa.created_at DESC`
  );
  return rows.map(formatAccountRow);
}

export async function getQaAuditorAccountByUserId(userId, db = pool) {
  const id = Number(userId);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  try {
    const [[row]] = await db.execute(
      `SELECT qa.*,
              u.email, u.first_name, u.last_name, u.is_active AS user_is_active, u.is_archived AS user_is_archived,
              a.name AS agency_name, a.slug AS agency_slug,
              gb.email AS granted_by_email, gb.first_name AS granted_by_first_name, gb.last_name AS granted_by_last_name,
              rb.email AS revoked_by_email, rb.first_name AS revoked_by_first_name, rb.last_name AS revoked_by_last_name
       FROM qa_auditor_accounts qa
       JOIN users u ON u.id = qa.user_id
       LEFT JOIN agencies a ON a.id = qa.agency_id
       LEFT JOIN users gb ON gb.id = qa.granted_by_user_id
       LEFT JOIN users rb ON rb.id = qa.revoked_by_user_id
       WHERE qa.user_id = ?
       LIMIT 1`,
      [id]
    );
    return row ? formatAccountRow(row) : null;
  } catch (err) {
    if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(err?.code)) return null;
    throw err;
  }
}

export async function provisionQaAuditorAccount({
  actorUserId,
  email,
  firstName,
  lastName,
  agencyId = QA_AUDITOR_AGENCY_ID,
  expiresAt = null,
  expiresInDays = DEFAULT_EXPIRY_DAYS,
  scopes = QA_AUDITOR_DEFAULT_SCOPES,
  notes = null
}, dbPool = pool) {
  if (Number(agencyId) !== QA_AUDITOR_AGENCY_ID) {
    throw fail(400, 'QA Auditor accounts may only be provisioned for AuricWell QA Demo (Agency ID 450).', 'QA_AUDITOR_AGENCY_MISMATCH');
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanFirst = String(firstName || '').trim();
  const cleanLast = String(lastName || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw fail(400, 'Provide a valid individual email address for the QA Auditor.');
  }
  if (!cleanFirst || !cleanLast) {
    throw fail(400, 'Provide both first name and last name for the QA Auditor.');
  }

  const expiryDate = parseExpiresAt({ expiresAt, expiresInDays });
  const normalizedScopes = normalizeQaAuditorScopes(scopes);

  const hygiene = await verifyAgency450SyntheticHygiene(dbPool);
  if (!hygiene.verified) {
    throw fail(409, 'Agency 450 (AuricWell QA Demo) failed synthetic sandbox verification. Provisioning is blocked.', 'QA_AUDITOR_HYGIENE_FAILED');
  }
  if (!hygiene.clean) {
    throw fail(409, 'Agency 450 synthetic hygiene check reported non-synthetic records. Remediate before provisioning external QA Auditor access.', 'QA_AUDITOR_HYGIENE_FAILED');
  }

  const db = await dbPool.getConnection();
  try {
    await db.beginTransaction();

    const [[existing]] = await db.execute(
      'SELECT id FROM users WHERE LOWER(TRIM(email)) = ? LIMIT 1',
      [cleanEmail]
    );
    if (existing) {
      throw fail(409, 'An account with this email already exists. Use a dedicated individual email for the QA Auditor.');
    }

    // Generate a standard one-time setup token (48h) so the external tester sets their
    // own credentials via the approved /initial-setup/:token workflow.
    const setupToken = crypto.randomBytes(32).toString('hex');
    const setupTokenExpires = new Date(Date.now() + 48 * 3600_000);

    const [userRes] = await db.execute(
      `INSERT INTO users
         (email, username, first_name, last_name, role, status, is_active, is_archived, is_demo, is_qa_auditor, passwordless_token, passwordless_token_expires_at)
       VALUES (?, ?, ?, ?, ?, 'PENDING_SETUP', 1, 0, 1, 1, ?, ?)`,
      [cleanEmail, cleanEmail, cleanFirst, cleanLast, QA_AUDITOR_ROLE, setupToken, setupTokenExpires]
    );
    const newUserId = Number(userRes.insertId);

    await db.execute(
      `INSERT INTO user_agencies (user_id, agency_id, is_active) VALUES (?, ?, 1)`,
      [newUserId, QA_AUDITOR_AGENCY_ID]
    );

    const [qaRes] = await db.execute(
      `INSERT INTO qa_auditor_accounts
         (user_id, agency_id, status, allowed_scopes_json, granted_by_user_id, expires_at, notes)
       VALUES (?, ?, 'active', ?, ?, ?, ?)`,
      [
        newUserId,
        QA_AUDITOR_AGENCY_ID,
        JSON.stringify(normalizedScopes),
        actorUserId || null,
        expiryDate,
        notes ? String(notes).trim().slice(0, 1000) : null
      ]
    );

    await db.commit();

    const account = await getQaAuditorAccountByUserId(newUserId, dbPool);
    return {
      account,
      setupPath: `/auricwell-qa-demo/initial-setup/${setupToken}`,
      setupTokenExpiresAt: setupTokenExpires.toISOString(),
      accountId: Number(qaRes.insertId)
    };
  } catch (err) {
    await db.rollback();
    throw err;
  } finally {
    db.release();
  }
}

export async function updateQaAuditorAccount({
  actorUserId,
  accountId,
  scopes,
  expiresAt,
  expiresInDays,
  notes
}, dbPool = pool) {
  const id = Number(accountId);
  if (!Number.isSafeInteger(id) || id < 1) throw fail(400, 'Invalid QA Auditor account id.');

  const [[existing]] = await dbPool.execute('SELECT * FROM qa_auditor_accounts WHERE id = ? LIMIT 1', [id]);
  if (!existing) throw fail(404, 'QA Auditor account not found.');

  const nextScopes = scopes !== undefined
    ? normalizeQaAuditorScopes(scopes)
    : normalizeQaAuditorScopes(existing.allowed_scopes_json);
  const nextExpiry = (expiresAt !== undefined || expiresInDays !== undefined)
    ? parseExpiresAt({ expiresAt, expiresInDays })
    : existing.expires_at;
  const nextNotes = notes !== undefined
    ? (notes ? String(notes).trim().slice(0, 1000) : null)
    : existing.notes;

  await dbPool.execute(
    `UPDATE qa_auditor_accounts
     SET allowed_scopes_json = ?, expires_at = ?, notes = ?
     WHERE id = ?`,
    [JSON.stringify(nextScopes), nextExpiry, nextNotes, id]
  );

  return getQaAuditorAccountByUserId(existing.user_id, dbPool);
}

export async function revokeQaAuditorAccount({ actorUserId, accountId, reason = null }, dbPool = pool) {
  const id = Number(accountId);
  if (!Number.isSafeInteger(id) || id < 1) throw fail(400, 'Invalid QA Auditor account id.');

  const db = await dbPool.getConnection();
  try {
    await db.beginTransaction();
    const [[existing]] = await db.execute(
      'SELECT * FROM qa_auditor_accounts WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!existing) throw fail(404, 'QA Auditor account not found.');

    await db.execute(
      `UPDATE qa_auditor_accounts
       SET status = 'revoked', revoked_by_user_id = ?, revoked_at = CURRENT_TIMESTAMP(3), revoke_reason = ?
       WHERE id = ?`,
      [actorUserId || null, reason ? String(reason).trim().slice(0, 500) : null, id]
    );

    await db.execute(
      `UPDATE users SET is_active = 0, status = 'INACTIVE_EMPLOYEE' WHERE id = ?`,
      [existing.user_id]
    );

    await db.commit();
    return getQaAuditorAccountByUserId(existing.user_id, dbPool);
  } catch (err) {
    await db.rollback();
    throw err;
  } finally {
    db.release();
  }
}

export async function reactivateQaAuditorAccount({ actorUserId, accountId, expiresAt = null, expiresInDays = DEFAULT_EXPIRY_DAYS }, dbPool = pool) {
  const id = Number(accountId);
  if (!Number.isSafeInteger(id) || id < 1) throw fail(400, 'Invalid QA Auditor account id.');

  const hygiene = await verifyAgency450SyntheticHygiene(dbPool);
  if (!hygiene.verified || !hygiene.clean) {
    throw fail(409, 'Agency 450 synthetic hygiene verification must pass before reactivating QA Auditor access.', 'QA_AUDITOR_HYGIENE_FAILED');
  }

  const expiryDate = parseExpiresAt({ expiresAt, expiresInDays });
  const db = await dbPool.getConnection();
  try {
    await db.beginTransaction();
    const [[existing]] = await db.execute(
      'SELECT * FROM qa_auditor_accounts WHERE id = ? FOR UPDATE',
      [id]
    );
    if (!existing) throw fail(404, 'QA Auditor account not found.');

    await db.execute(
      `UPDATE qa_auditor_accounts
       SET status = 'active', expires_at = ?, revoked_by_user_id = NULL, revoked_at = NULL, revoke_reason = NULL,
           granted_by_user_id = COALESCE(?, granted_by_user_id)
       WHERE id = ?`,
      [expiryDate, actorUserId || null, id]
    );

    await db.execute(
      `UPDATE users SET is_active = 1, status = IF(password_hash IS NULL, 'PENDING_SETUP', 'ACTIVE_EMPLOYEE') WHERE id = ?`,
      [existing.user_id]
    );

    await db.commit();
    return getQaAuditorAccountByUserId(existing.user_id, dbPool);
  } catch (err) {
    await db.rollback();
    throw err;
  } finally {
    db.release();
  }
}
