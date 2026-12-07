import { isSupervisionCandidate, isSupervisionPayEligibleHours } from '../utils/supervisionHoursGate.util.js';
import { isStudentIntern } from '../utils/studentIntern.js';
import { assertFullSuiteIdentity, fullSuiteIdentityAllowed } from '../services/productIdentity.service.js';
import { workplacePersonSql, humanRosterSql } from '../utils/workplacePeople.js';
import { isAssignableSupervisor, isStaffAccount } from '../utils/staffEligibility.js';
import pool, { onTableWrite } from '../config/database.js';
import crypto from 'crypto';
import { normalizePhoneExtension } from '../utils/staffWorkContact.js';
import { directBillingAgencyIds, managedBillingAgencies } from '../services/managedBillingAccess.service.js';
import bcrypt from 'bcrypt';
import { changeAccountLifecycle } from '../services/accountLifecycle.service.js';

/**
 * Short-lived cache for User.getAgencies().
 *
 * getAgencies is called from ~250 places, mostly permission checks, so a single page
 * load invokes it dozens of times for the same user. Each call runs several
 * `SELECT a.*` queries against agencies joined to icons, which is expensive enough
 * that the repeats dominate page load time.
 *
 * The TTL is intentionally small: long enough to collapse one page's burst of
 * requests into a single set of queries, short enough that a membership change is
 * reflected almost immediately even if an invalidation path is missed. Writes that
 * touch user_agencies call invalidateUserAgenciesCache() for immediate correctness.
 *
 * Set DB_USER_AGENCIES_CACHE=0 to disable.
 */
const USER_AGENCIES_CACHE_ENABLED = process.env.DB_USER_AGENCIES_CACHE !== '0';
const USER_AGENCIES_CACHE_TTL_MS =
  parseInt(process.env.DB_USER_AGENCIES_CACHE_TTL_MS, 10) || 5000;
const _userAgenciesCache = new Map(); // userId -> { expiresAt, promise }

// Cached users schema columns per default pool (avoids INFORMATION_SCHEMA scan on every findById)
let _userSchemaColumns = null;
let _userSchemaColumnsPromise = null;
const USER_OPTIONAL_COLUMNS = [
  'pending_completed_at', 'pending_auto_complete_at', 'pending_identity_verified', 'pending_access_locked',
  'pending_completion_notified', 'work_email', 'personal_email', 'preferred_name', 'username',
  'has_supervisor_privileges', 'has_provider_access', 'has_staff_access', 'has_hiring_access',
  'has_outreach_access', 'has_platform_gear_access', 'has_platform_support', 'has_medical_records_release_access',
  'has_games_access', 'provider_accepting_new_clients', 'sees_clients', 'in_office_available',
  'provider_school_info_blurb', 'psychology_today_url', 'personal_phone', 'work_phone',
  'work_phone_extension', 'system_phone_number', 'home_street_address', 'home_address_line2',
  'home_city', 'home_state', 'home_postal_code', 'medcancel_enabled', 'medcancel_rate_schedule',
  'company_card_enabled', 'company_car_submit_access', 'company_car_manage_access',
  'profile_photo_path', 'email_signature_path', 'email_signature_enabled', 'password_changed_at',
  'title', 'department', 'work_location', 'service_focus', 'languages_spoken', 'credential',
  'skill_builder_eligible', 'group_supervision_eligible', 'has_skill_builder_coordinator_access',
  'skill_builder_confirm_required_next_login', 'is_hourly_worker', 'hourly_dual_rate_enabled',
  'employee_id', 'sso_password_override', 'login_is_group_email', 'provider_start_date',
  'work_role', 'employment_type', 'benefits_notes', 'benefits_eligibility_overrides_json',
  'benefits_enrollment_json', 'is_demo', 'timezone', 'passwordless_token_purpose'
];

async function getUserSchemaColumns(db = pool) {
  const canCache = db === pool && process.env.NODE_ENV !== 'test';
  if (canCache && _userSchemaColumns) return _userSchemaColumns;
  const loader = async () => {
    const dbName = process.env.DB_NAME || 'onboarding_stage';
    const [columns] = await db.execute(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN (${USER_OPTIONAL_COLUMNS.map(() => '?').join(', ')})`,
      [dbName, ...USER_OPTIONAL_COLUMNS]
    );
    const set = new Set((columns || []).map((c) => c.COLUMN_NAME));
    if (canCache) _userSchemaColumns = set;
    return set;
  };
  if (!canCache) return loader();
  if (!_userSchemaColumnsPromise) {
    _userSchemaColumnsPromise = loader().finally(() => { _userSchemaColumnsPromise = null; });
  }
  return _userSchemaColumnsPromise;
}

export function invalidateUserAgenciesCache(userId = null) {
  if (userId === null || userId === undefined) {
    _userAgenciesCache.clear();
    return;
  }
  const n = Number(userId);
  _userAgenciesCache.delete(n);
  _userAgenciesCache.delete(`${n}:0`);
  _userAgenciesCache.delete(`${n}:1`);
}

// Membership and affiliation writes happen across many controllers and services, so
// rather than relying on each one to invalidate, drop the cache whenever the
// underlying tables are written to.
if (USER_AGENCIES_CACHE_ENABLED) {
  for (const table of [
    'user_agencies',
    'organization_affiliations',
    'agency_schools',
    'user_platform_access_defaults',
    'user_agency_access_profiles',
    'agency_billing_management'
  ]) {
    onTableWrite(table, () => _userAgenciesCache.clear());
  }
}

class User {
  static async createClinicalIdentity({ name, email }, { executor = pool } = {}) {
    const words = String(name || '').trim().split(/\s+/);
    const lastName = words.length > 1 ? words.pop() : '';
    const firstName = words.join(' ');
    if (!firstName || firstName.length > 100 || lastName.length > 100)
      throw Object.assign(new Error('Review staff name; first and last name each support 100 characters.'), { status: 400 });
    try {
      const [result] = await executor.execute(
        `INSERT INTO users (email,password_hash,role,status,first_name,last_name,is_active,identity_product)
         VALUES (?,?,'provider','EHR_ONLY',?,?,TRUE,'auricwell_ehr')`,
        [String(email).trim().toLowerCase(), '!no-full-suite-password!', firstName, lastName]
      );
      return { id: result.insertId };
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw Object.assign(new Error('This email already has a shared identity. Review its practice membership and connect it explicitly; accounts are never merged automatically.'), { status: 409 });
      throw error;
    }
  }

  static async findIdentitiesForAgency(ids, agencyId, { executor = pool, lock = false } = {}) {
    const uniqueIds = [...new Set(ids.map(Number))];
    if (!uniqueIds.length) return [];
    if (uniqueIds.length > 500 || !Number.isSafeInteger(Number(agencyId)) || Number(agencyId) <= 0 ||
        uniqueIds.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
      throw Object.assign(new Error('Invalid practice identity scope.'), { status: 400 });
    }
    const [rows] = await executor.execute(
      `SELECT u.id,u.first_name,u.last_name,u.credential,u.role,u.status,u.is_active,u.is_archived,u.identity_product,
              ua.is_active AS membership_active
       FROM users u JOIN user_agencies ua ON ua.user_id=u.id
       WHERE ua.agency_id=? AND u.id IN (${uniqueIds.map(() => '?').join(',')})${lock === 'update' ? ' FOR UPDATE' : lock ? ' FOR SHARE' : ''}`,
      [Number(agencyId), ...uniqueIds]
    );
    return rows;
  }

  static async updateClinicalIdentity(id, agencyId, { firstName, lastName, credential }, { executor = pool } = {}) {
    const [result] = await executor.execute(
      `UPDATE users u JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
       SET u.first_name=?,u.last_name=?,u.credential=?
       WHERE u.id=? AND u.identity_product='auricwell_ehr'`,
      [agencyId, firstName, lastName, credential || null, id]
    );
    return result.affectedRows > 0;
  }

  static _statusEnumCache = null;

  static async _getUserStatusEnumValues() {
    if (Array.isArray(this._statusEnumCache) && this._statusEnumCache.length) return this._statusEnumCache;
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [rows] = await pool.execute(
        "SELECT COLUMN_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'status' LIMIT 1",
        [dbName]
      );
      const ct = rows?.[0]?.COLUMN_TYPE || rows?.[0]?.column_type || '';
      const m = String(ct).match(/^enum\((.*)\)$/i);
      if (!m?.[1]) return null;
      const vals = m[1]
        .split(/,(?=(?:[^']*'[^']*')*[^']*$)/)
        .map((s) => s.trim().replace(/^'+|'+$/g, '').replace(/^" +|"+$/g, ''))
        .filter(Boolean);
      this._statusEnumCache = vals;
      return vals;
    } catch {
      return null;
    }
  }

  static async _resolveUserStatus(inputStatus) {
    const requested = String(inputStatus || 'pending').trim();
    const allowed = await this._getUserStatusEnumValues();
    if (!allowed || allowed.length === 0) return requested || 'pending';

    // Exact match
    if (allowed.includes(requested)) return requested;

    // Case-insensitive match
    const reqUpper = requested.toUpperCase();
    const ci = allowed.find((v) => String(v).toUpperCase() === reqUpper);
    if (ci) return ci;

    // Legacy -> new lifecycle mapping
    const lower = requested.toLowerCase();
    if (lower === 'pending') {
      if (allowed.includes('PENDING_SETUP')) return 'PENDING_SETUP';
      if (allowed.includes('PREHIRE_OPEN')) return 'PREHIRE_OPEN';
    }
    if (lower === 'active' || lower === 'completed') {
      if (allowed.includes('ACTIVE_EMPLOYEE')) return 'ACTIVE_EMPLOYEE';
    }
    if (lower === 'archived') {
      if (allowed.includes('ARCHIVED')) return 'ARCHIVED';
    }

    // Fall back to column default-ish, otherwise first enum value.
    if (allowed.includes('PENDING_SETUP')) return 'PENDING_SETUP';
    if (allowed.includes('ACTIVE_EMPLOYEE')) return 'ACTIVE_EMPLOYEE';
    return allowed[0];
  }

  static normalizePhone(phone) {
    if (!phone) return null;
    const str = String(phone).trim();
    if (str.startsWith('+')) return '+' + str.slice(1).replace(/[^\d]/g, '');
    const digits = str.replace(/[^\d]/g, '');
    if (digits.length === 10) return `+1${digits}`;
    if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
    return digits ? `+${digits}` : null;
  }

  static async findBySystemPhoneNumber(systemPhoneNumber) {
    const phone = this.normalizePhone(systemPhoneNumber);
    if (!phone) return null;
    // Only select minimal fields; callers can call findById for full user object
    const [rows] = await pool.execute(
      "SELECT id FROM users WHERE system_phone_number = ? LIMIT 1",
      [phone]
    );
    if (rows.length === 0) return null;
    return this.findById(rows[0].id);
  }
  static async findByEmail(email) {
    const normalized = String(email || '').trim().toLowerCase();
    // Check which columns exist to avoid errors if migrations haven't been run
    let query = 'SELECT id, email, phone_number, role, status, completed_at, terminated_at, status_expires_at, password_hash, first_name, last_name, invitation_token, invitation_token_expires_at, temporary_password_hash, temporary_password_expires_at, created_at';
    
    try {
      // Use explicit database name from environment variable instead of DATABASE() function
      // This is more reliable, especially with connection pooling and Unix sockets
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('work_email', 'personal_email', 'username', 'has_supervisor_privileges', 'has_provider_access', 'has_staff_access', 'personal_phone', 'work_phone', 'work_phone_extension', 'credential', 'sso_password_override', 'login_is_group_email', 'is_demo', 'password_changed_at')",
        [dbName]
      );
      const existingColumns = columns.map(c => c.COLUMN_NAME);
      if (existingColumns.includes('work_email')) query += ', work_email';
      if (existingColumns.includes('personal_email')) query += ', personal_email';
      // Only add username to SELECT if column exists (migration has been run)
      if (existingColumns.includes('username')) query += ', username';
      if (existingColumns.includes('has_supervisor_privileges')) query += ', has_supervisor_privileges';
      if (existingColumns.includes('has_provider_access')) query += ', has_provider_access';
      if (existingColumns.includes('has_staff_access')) query += ', has_staff_access';
      if (existingColumns.includes('personal_phone')) query += ', personal_phone';
      if (existingColumns.includes('work_phone')) query += ', work_phone';
      if (existingColumns.includes('work_phone_extension')) query += ', work_phone_extension';
      if (existingColumns.includes('credential')) query += ', credential';
      if (existingColumns.includes('sso_password_override')) query += ', sso_password_override';
      if (existingColumns.includes('login_is_group_email')) query += ', login_is_group_email';
      if (existingColumns.includes('is_demo')) query += ', is_demo';
      if (existingColumns.includes('password_changed_at')) query += ', password_changed_at';
    } catch (err) {
      // If we can't check columns, just use the base query
      console.warn('Could not check for email columns:', err.message);
    }
    
    // Check if username / personal_email columns exist before querying them
    let hasUsernameColumn = false;
    let hasPersonalEmailColumn = false;
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [extraColumns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('username', 'personal_email')",
        [dbName]
      );
      const names = new Set((extraColumns || []).map((c) => c.COLUMN_NAME));
      hasUsernameColumn = names.has('username');
      hasPersonalEmailColumn = names.has('personal_email');
    } catch (err) {
      // If we can't check, assume they don't exist
      console.warn('Could not check for username/personal_email columns:', err.message);
    }
    
    // Match email, work_email, username, and personal_email so school staff (and others)
    // can use Forgot Password with any address stored on their account.
    const whereParts = [
      'LOWER(TRIM(email)) = ?',
      'LOWER(TRIM(work_email)) = ?'
    ];
    const whereParams = [normalized, normalized];
    if (hasUsernameColumn) {
      whereParts.push('LOWER(TRIM(username)) = ?');
      whereParams.push(normalized);
    }
    if (hasPersonalEmailColumn) {
      whereParts.push('LOWER(TRIM(personal_email)) = ?');
      whereParams.push(normalized);
    }
    query += ` FROM users WHERE ${whereParts.join(' OR ')}`;
    const [rows] = await pool.execute(query, whereParams);
    if (rows[0]) return rows[0];

    // Fallback: allow additional login emails (aliases) when table exists.
    // This supports users linked to multiple agencies/brandings but sharing one account.
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [tables] = await pool.execute(
        "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'user_login_emails' LIMIT 1",
        [dbName]
      );
      if (!tables || tables.length === 0) return null;

      const UserLoginEmail = (await import('./UserLoginEmail.model.js')).default;
      const userId = await UserLoginEmail.findUserIdByEmail(normalized);
      if (!userId) return null;

      // Re-run the same SELECT shape by user id (so callers still get password_hash, etc).
      const select = query.split(' FROM users ')[0];
      const [rows2] = await pool.execute(`${select} FROM users WHERE id = ? LIMIT 1`, [userId]);
      return rows2[0] || null;
    } catch {
      return null;
    }
  }

  static async findByUsername(username) {
    // Check which columns exist
    let query = 'SELECT id, email, phone_number, role, status, completed_at, terminated_at, status_expires_at, password_hash, first_name, last_name, invitation_token, invitation_token_expires_at, temporary_password_hash, temporary_password_expires_at, created_at';
    
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('work_email', 'personal_email', 'username', 'has_supervisor_privileges', 'has_provider_access', 'has_staff_access', 'personal_phone', 'work_phone', 'work_phone_extension', 'credential', 'sso_password_override', 'login_is_group_email', 'is_demo', 'password_changed_at')",
        [dbName]
      );
      const existingColumns = columns.map(c => c.COLUMN_NAME);
      if (existingColumns.includes('work_email')) query += ', work_email';
      if (existingColumns.includes('personal_email')) query += ', personal_email';
      if (existingColumns.includes('username')) query += ', username';
      if (existingColumns.includes('has_supervisor_privileges')) query += ', has_supervisor_privileges';
      if (existingColumns.includes('has_provider_access')) query += ', has_provider_access';
      if (existingColumns.includes('has_staff_access')) query += ', has_staff_access';
      if (existingColumns.includes('personal_phone')) query += ', personal_phone';
      if (existingColumns.includes('work_phone')) query += ', work_phone';
      if (existingColumns.includes('work_phone_extension')) query += ', work_phone_extension';
      if (existingColumns.includes('credential')) query += ', credential';
      if (existingColumns.includes('sso_password_override')) query += ', sso_password_override';
      if (existingColumns.includes('login_is_group_email')) query += ', login_is_group_email';
      if (existingColumns.includes('is_demo')) query += ', is_demo';
      if (existingColumns.includes('password_changed_at')) query += ', password_changed_at';
    } catch (err) {
      console.warn('Could not check for columns:', err.message);
    }
    
    // Use LOWER(TRIM()) for case-insensitive matching; handles legacy data with different casing/whitespace
    const normalized = String(username || '').trim().toLowerCase();
    query += ' FROM users WHERE LOWER(TRIM(username)) = ?';
    const [rows] = await pool.execute(query, [normalized]);
    if (rows[0]) return rows[0];
    // Fallback: user_login_emails when identifier looks like email (e.g. someone enters email in "username" field)
    if (normalized.includes('@')) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [tables] = await pool.execute(
          "SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'user_login_emails' LIMIT 1",
          [dbName]
        );
        if (tables?.length > 0) {
          const UserLoginEmail = (await import('./UserLoginEmail.model.js')).default;
          const userId = await UserLoginEmail.findUserIdByEmail(normalized);
          if (userId) {
            const select = query.split(' FROM users ')[0];
            const [rows2] = await pool.execute(`${select} FROM users WHERE id = ? LIMIT 1`, [userId]);
            return rows2[0] || null;
          }
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  /**
   * Look up a user by phone number (digits-only match).
   * Checks phone_number, personal_phone, and work_phone columns.
   * Used by SSC tenant phone-number login.
   */
  static async findByPhone(phoneRaw) {
    const digitsOnly = String(phoneRaw || '').replace(/\D/g, '');
    if (digitsOnly.length < 7) return null;

    const base = 'SELECT id, email, phone_number, role, status, completed_at, terminated_at, status_expires_at, password_hash, first_name, last_name, invitation_token, invitation_token_expires_at, temporary_password_hash, temporary_password_expires_at, created_at';
    const dbName = process.env.DB_NAME || 'onboarding_stage';

    let existingColumns = [];
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('username', 'work_email', 'personal_email', 'has_supervisor_privileges', 'has_provider_access', 'has_staff_access', 'personal_phone', 'work_phone', 'work_phone_extension', 'credential', 'sso_password_override', 'login_is_group_email', 'is_demo', 'password_changed_at')",
        [dbName]
      );
      existingColumns = cols.map((c) => c.COLUMN_NAME);
    } catch { /* ignore */ }

    let sel = base;
    if (existingColumns.includes('work_email')) sel += ', work_email';
    if (existingColumns.includes('personal_email')) sel += ', personal_email';
    if (existingColumns.includes('username')) sel += ', username';
    if (existingColumns.includes('has_supervisor_privileges')) sel += ', has_supervisor_privileges';
    if (existingColumns.includes('has_provider_access')) sel += ', has_provider_access';
    if (existingColumns.includes('has_staff_access')) sel += ', has_staff_access';
    if (existingColumns.includes('personal_phone')) sel += ', personal_phone';
    if (existingColumns.includes('work_phone')) sel += ', work_phone';
    if (existingColumns.includes('work_phone_extension')) sel += ', work_phone_extension';
    if (existingColumns.includes('credential')) sel += ', credential';
    if (existingColumns.includes('sso_password_override')) sel += ', sso_password_override';
    if (existingColumns.includes('login_is_group_email')) sel += ', login_is_group_email';
    if (existingColumns.includes('is_demo')) sel += ', is_demo';
    if (existingColumns.includes('password_changed_at')) sel += ', password_changed_at';

    // Match on digits-only comparison for whichever phone columns exist
    const conditions = [`REGEXP_REPLACE(phone_number, '[^0-9]', '') = ?`];
    const params = [digitsOnly];

    if (existingColumns.includes('personal_phone')) {
      conditions.push(`REGEXP_REPLACE(personal_phone, '[^0-9]', '') = ?`);
      params.push(digitsOnly);
    }
    if (existingColumns.includes('work_phone')) {
      conditions.push(`REGEXP_REPLACE(work_phone, '[^0-9]', '') = ?`);
      params.push(digitsOnly);
    }

    const query = `${sel} FROM users WHERE ${conditions.join(' OR ')} LIMIT 1`;
    try {
      const [rows] = await pool.execute(query, params);
      return rows[0] || null;
    } catch {
      return null;
    }
  }

  static async findByWorkEmail(workEmail) {
    // Check if work_email column exists
    let query = 'SELECT id, email, phone_number, role, status, completed_at, terminated_at, status_expires_at, password_hash, first_name, last_name, invitation_token, invitation_token_expires_at, temporary_password_hash, temporary_password_expires_at, created_at';
    
    try {
      // Use explicit database name from environment variable instead of DATABASE() function
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('work_email', 'personal_email', 'has_supervisor_privileges', 'personal_phone', 'work_phone', 'work_phone_extension', 'credential')",
        [dbName]
      );
      const existingColumns = columns.map(c => c.COLUMN_NAME);
      if (existingColumns.includes('work_email')) query += ', work_email';
      if (existingColumns.includes('personal_email')) query += ', personal_email';
      if (existingColumns.includes('has_supervisor_privileges')) query += ', has_supervisor_privileges';
      if (existingColumns.includes('has_provider_access')) query += ', has_provider_access';
      if (existingColumns.includes('has_staff_access')) query += ', has_staff_access';
      if (existingColumns.includes('personal_phone')) query += ', personal_phone';
      if (existingColumns.includes('work_phone')) query += ', work_phone';
      if (existingColumns.includes('work_phone_extension')) query += ', work_phone_extension';
      if (existingColumns.includes('credential')) query += ', credential';
    } catch (err) {
      // If we can't check columns, just use the base query
      console.warn('Could not check for email columns:', err.message);
    }
    
    query += ' FROM users WHERE work_email = ?';
    const [rows] = await pool.execute(query, [workEmail]);
    return rows[0] || null;
  }

  static async findByName(firstName, lastName) {
    // Check which columns exist
    let existingColumns = [];
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('work_email', 'personal_email')"
      );
      existingColumns = columns.map(c => c.COLUMN_NAME);
    } catch (err) {
      console.warn('Could not check for email columns:', err.message);
    }
    
    let selectFields = ['u.id', 'u.email', 'u.phone_number', 'u.role', 'u.status', 'u.first_name', 'u.last_name', 'u.created_at'];
    let groupByFields = ['u.id', 'u.email', 'u.phone_number', 'u.role', 'u.status', 'u.first_name', 'u.last_name', 'u.created_at'];
    
    if (existingColumns.includes('work_email')) {
      selectFields.push('u.work_email');
      groupByFields.push('u.work_email');
    }
    if (existingColumns.includes('personal_email')) {
      selectFields.push('u.personal_email');
      groupByFields.push('u.personal_email');
    }
    
    let query = `SELECT ${selectFields.join(', ')},
              GROUP_CONCAT(DISTINCT a.id ORDER BY a.id SEPARATOR ',') as agency_ids,
              GROUP_CONCAT(DISTINCT a.name ORDER BY a.name SEPARATOR ', ') as agency_names
              FROM users u
              LEFT JOIN user_agencies ua ON u.id = ua.user_id
              LEFT JOIN agencies a ON ua.agency_id = a.id
              WHERE LOWER(TRIM(u.first_name)) = LOWER(TRIM(?)) 
              AND LOWER(TRIM(u.last_name)) = LOWER(TRIM(?))
              AND (u.is_archived = FALSE OR u.is_archived IS NULL)
              GROUP BY ${groupByFields.join(', ')}`;
    
    const [rows] = await pool.execute(query, [firstName, lastName]);
    return rows;
  }

  static async findById(id, { raw = false, db = pool } = {}) {
    // Check which columns exist to avoid errors if migrations haven't been run
    // password_hash is required for login/password-policy and school-onboarding setPassword checks.
    let query = 'SELECT id, email, phone_number, role, status, completed_at, terminated_at, status_expires_at, is_active, is_archived, first_name, last_name, invitation_token, invitation_token_expires_at, password_hash, temporary_password_hash, temporary_password_expires_at, passwordless_token, passwordless_token_expires_at, created_at';
    
    // Try to include pending fields if they exist (will be added by migrations)
    try {
      const existingColumnsSet = await getUserSchemaColumns(db);
      const existingColumns = { includes: (col) => existingColumnsSet.has(col) };
      if (existingColumns.includes('passwordless_token_purpose')) query += ', passwordless_token_purpose';
      if (existingColumns.includes('pending_completed_at')) query += ', pending_completed_at';
      if (existingColumns.includes('pending_auto_complete_at')) query += ', pending_auto_complete_at';
      if (existingColumns.includes('pending_identity_verified')) query += ', pending_identity_verified';
      if (existingColumns.includes('pending_access_locked')) query += ', pending_access_locked';
      if (existingColumns.includes('pending_completion_notified')) query += ', pending_completion_notified';
      if (existingColumns.includes('work_email')) query += ', work_email';
      if (existingColumns.includes('personal_email')) query += ', personal_email';
      if (existingColumns.includes('preferred_name')) query += ', preferred_name';
      if (existingColumns.includes('timezone')) query += ', timezone';
      if (existingColumns.includes('username')) query += ', username';
      if (existingColumns.includes('password_changed_at')) query += ', password_changed_at';
      if (existingColumns.includes('has_supervisor_privileges')) query += ', has_supervisor_privileges';
      if (existingColumns.includes('has_provider_access')) query += ', has_provider_access';
      if (existingColumns.includes('has_staff_access')) query += ', has_staff_access';
      if (existingColumns.includes('provider_accepting_new_clients')) query += ', provider_accepting_new_clients';
      if (existingColumns.includes('sees_clients')) query += ', sees_clients';
      if (existingColumns.includes('in_office_available')) query += ', in_office_available';
      if (existingColumns.includes('provider_school_info_blurb')) query += ', provider_school_info_blurb';
      if (existingColumns.includes('psychology_today_url')) query += ', psychology_today_url';
      if (existingColumns.includes('personal_phone')) query += ', personal_phone';
      if (existingColumns.includes('work_phone')) query += ', work_phone';
      if (existingColumns.includes('work_phone_extension')) query += ', work_phone_extension';
      if (existingColumns.includes('system_phone_number')) query += ', system_phone_number';
      if (existingColumns.includes('home_street_address')) query += ', home_street_address';
      if (existingColumns.includes('home_address_line2')) query += ', home_address_line2';
      if (existingColumns.includes('home_city')) query += ', home_city';
      if (existingColumns.includes('home_state')) query += ', home_state';
      if (existingColumns.includes('home_postal_code')) query += ', home_postal_code';
      if (existingColumns.includes('medcancel_enabled')) query += ', medcancel_enabled';
      if (existingColumns.includes('medcancel_rate_schedule')) query += ', medcancel_rate_schedule';
      if (existingColumns.includes('company_card_enabled')) query += ', company_card_enabled';
      if (existingColumns.includes('company_car_submit_access')) query += ', company_car_submit_access';
      if (existingColumns.includes('company_car_manage_access')) query += ', company_car_manage_access';
      if (existingColumns.includes('profile_photo_path')) query += ', profile_photo_path';
      if (existingColumns.includes('email_signature_path')) query += ', email_signature_path';
      if (existingColumns.includes('email_signature_enabled')) query += ', email_signature_enabled';
      if (existingColumns.includes('title')) query += ', title';
      if (existingColumns.includes('department')) query += ', department';
      if (existingColumns.includes('work_location')) query += ', work_location';
      if (existingColumns.includes('service_focus')) query += ', service_focus';
      if (existingColumns.includes('languages_spoken')) query += ', languages_spoken';
      if (existingColumns.includes('credential')) query += ', credential';
      if (existingColumns.includes('skill_builder_eligible')) query += ', skill_builder_eligible';
      if (existingColumns.includes('group_supervision_eligible')) query += ', group_supervision_eligible';
      if (existingColumns.includes('has_skill_builder_coordinator_access')) query += ', has_skill_builder_coordinator_access';
      if (existingColumns.includes('skill_builder_confirm_required_next_login')) query += ', skill_builder_confirm_required_next_login';
      if (existingColumns.includes('has_hiring_access')) query += ', has_hiring_access';
      if (existingColumns.includes('has_outreach_access')) query += ', has_outreach_access';
      if (existingColumns.includes('has_platform_gear_access')) query += ', has_platform_gear_access';
      if (existingColumns.includes('has_medical_records_release_access')) query += ', has_medical_records_release_access';
      if (existingColumns.includes('has_games_access')) query += ', has_games_access';
      if (existingColumns.includes('is_hourly_worker')) query += ', is_hourly_worker';
      if (existingColumns.includes('hourly_dual_rate_enabled')) query += ', hourly_dual_rate_enabled';
      if (existingColumns.includes('employee_id')) query += ', employee_id';
      if (existingColumns.includes('sso_password_override')) query += ', sso_password_override';
      if (existingColumns.includes('login_is_group_email')) query += ', login_is_group_email';
      if (existingColumns.includes('provider_start_date')) query += ', provider_start_date';
      if (existingColumns.includes('work_role')) query += ', work_role';
      if (existingColumns.includes('employment_type')) query += ', employment_type';
      if (existingColumns.includes('benefits_notes')) query += ', benefits_notes';
      if (existingColumns.includes('benefits_eligibility_overrides_json')) query += ', benefits_eligibility_overrides_json';
      if (existingColumns.includes('benefits_enrollment_json')) query += ', benefits_enrollment_json';
      if (existingColumns.includes('is_demo')) query += ', is_demo';
    } catch (err) {
      // If we can't check columns, just use the base query
      console.warn('Could not check for pending columns:', err.message);
    }
    
    // passwordless_token is already in the base query above
    
    query += ` FROM users WHERE id = ? AND ${workplacePersonSql('users')}`;
    const [rows] = await db.execute(query, [id]);
    const user = rows[0] || null;
    if (raw) return user;
    const { userInCurrentAgency } = await import('../utils/agencyAccessContext.js');
    return userInCurrentAgency(user);
  }

  static async create(userData, db = pool) {
    const { email, passwordHash, role, firstName, lastName, phoneNumber, status, personalEmail } = userData;
    // All new users should be pending by default (unless explicitly set otherwise).
    // IMPORTANT: DB enum values vary across deployments (legacy 'pending' vs new 'PENDING_SETUP' lifecycle).
    const userStatus = await this._resolveUserStatus(status || 'pending');
    
    // CRITICAL: Protect superadmin email - always force super_admin role
    let finalRole = role || 'provider';
    if (email === 'superadmin@plottwistco.com') {
      finalRole = 'super_admin';
      console.warn('⚠️  Attempted to create user with superadmin email - forcing super_admin role');
    }
    
    // Auto-set has_supervisor_privileges when role is 'supervisor'
    let hasSupervisorPrivileges = null;
    if (finalRole === 'supervisor') {
      hasSupervisorPrivileges = true;
    }
    
    // Username starts as personal_email (or email if personal_email not provided)
    const initialUsername = personalEmail || email;
    
    // Build query dynamically to handle optional email fields
    let query = 'INSERT INTO users (role, status, first_name, last_name';
    let values = [finalRole, userStatus, firstName, lastName];
    let placeholders = ['?', '?', '?', '?'];
    
    if (email !== undefined && email !== null) {
      query += ', email';
      placeholders.push('?');
      values.push(email);
    }
    
    if (passwordHash !== undefined && passwordHash !== null) {
      query += ', password_hash';
      placeholders.push('?');
      values.push(passwordHash);
    }
    
    if (phoneNumber !== undefined && phoneNumber !== null) {
      query += ', phone_number';
      placeholders.push('?');
      values.push(phoneNumber);
    }
    
    // Add personal_email if column exists and value provided
    if (personalEmail !== undefined && personalEmail !== null) {
      try {
        const [columns] = await db.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'personal_email'"
        );
        if (columns.length > 0) {
          query += ', personal_email';
          placeholders.push('?');
          values.push(personalEmail);
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
      }
    }
    
    // Add username if column exists (set to personal_email initially)
    if (initialUsername) {
      try {
        const [columns] = await db.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'username'"
        );
        if (columns.length > 0) {
          query += ', username';
          placeholders.push('?');
          values.push(initialUsername);
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
      }
    }
    
    // Add has_supervisor_privileges if column exists and role is supervisor
    if (hasSupervisorPrivileges !== null) {
      try {
        const [columns] = await db.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_supervisor_privileges'"
        );
        if (columns.length > 0) {
          query += ', has_supervisor_privileges';
          placeholders.push('?');
          values.push(hasSupervisorPrivileges ? 1 : 0);
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
      }
    }
    
    query += `) VALUES (${placeholders.join(', ')})`;
    
    const [result] = await db.execute(query, values);
    return this.findById(result.insertId, { db, raw: db !== pool });
  }

  static async findAll(includeArchived = false) {
    // Check if permission attribute columns exist
    let hasSupervisorPrivilegesField = '';
    let hasProviderAccessField = '';
    let hasStaffAccessField = '';
    let hasIsDemoField = '';
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('has_supervisor_privileges', 'has_provider_access', 'has_staff_access', 'is_demo')"
      );
      const existingColumns = columns.map(c => c.COLUMN_NAME);
      if (existingColumns.includes('has_supervisor_privileges')) {
        hasSupervisorPrivilegesField = ', u.has_supervisor_privileges';
      }
      if (existingColumns.includes('has_provider_access')) {
        hasProviderAccessField = ', u.has_provider_access';
      }
      if (existingColumns.includes('has_staff_access')) {
        hasStaffAccessField = ', u.has_staff_access';
      }
      if (existingColumns.includes('is_demo')) {
        hasIsDemoField = ', u.is_demo';
      }
    } catch (err) {
      // Column doesn't exist yet, skip it
    }
    
    let query = `
      SELECT DISTINCT 
        u.id, 
        u.email, 
        u.role, 
        u.status, 
        u.completed_at, 
        u.terminated_at, 
        u.status_expires_at, 
        u.is_active, 
        u.first_name, u.preferred_name,
        u.last_name, 
        u.title,
        u.credential,
        u.service_focus,
        u.created_at${hasSupervisorPrivilegesField}${hasIsDemoField},
        GROUP_CONCAT(DISTINCT a.name ORDER BY a.name SEPARATOR ', ') as agencies,
        GROUP_CONCAT(DISTINCT a.id ORDER BY a.id SEPARATOR ',') as agency_ids
      FROM users u
      LEFT JOIN user_agencies ua ON u.id = ua.user_id AND (ua.is_active = TRUE OR ua.is_active IS NULL)
      LEFT JOIN agencies a ON ua.agency_id = a.id
    `;
    query += ` WHERE ${humanRosterSql('u')}`;
    if (!includeArchived) {
      query += ' AND (u.is_archived = FALSE OR u.is_archived IS NULL)';
    }
    let groupByFields = 'u.id, u.email, u.role, u.status, u.completed_at, u.terminated_at, u.status_expires_at, u.is_active, u.first_name, u.preferred_name, u.last_name, u.title, u.credential, u.service_focus, u.created_at';
    if (hasSupervisorPrivilegesField) {
      groupByFields += ', u.has_supervisor_privileges';
    }
    if (hasProviderAccessField) {
      groupByFields += ', u.has_provider_access';
    }
    if (hasStaffAccessField) {
      groupByFields += ', u.has_staff_access';
    }
    if (hasIsDemoField) {
      groupByFields += ', u.is_demo';
    }
    query += ` GROUP BY ${groupByFields}`;
    query += ' ORDER BY u.created_at DESC';
    const [rows] = await pool.execute(query);
    return rows;
  }

  static async archive(id, archivedByUserId, archivedByAgencyId = null, audit = {}) {
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    const result = await changeAccountLifecycle({
      userId: id, actorUserId: archivedByUserId, agencyId: archivedByAgencyId,
      source: audit.source || 'user_archive', reason: audit.reason || 'Account archived by an administrator.',
      mutate: async (conn) => (await conn.execute(
        `UPDATE users SET status = 'ARCHIVED', is_archived = TRUE, is_active = FALSE,
         archived_at = NOW(), archived_by_user_id = ?
         ${hasAgencyColumn ? ', archived_by_agency_id = ?' : ''} WHERE id = ?`,
        hasAgencyColumn ? [archivedByUserId, archivedByAgencyId, id] : [archivedByUserId, id]
      ))[0]
    });
    return result.affectedRows > 0;
  }

  static async restore(id, userAgencyIds = [], actorUserId = null) {
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    const scoped = hasAgencyColumn && userAgencyIds.length > 0;
    const placeholders = userAgencyIds.map(() => '?').join(',');
    const result = await changeAccountLifecycle({
      userId: id, actorUserId, source: 'user_archive_restored',
      reason: 'Account removed from the archive; login activation remains a separate action.',
      mutate: async (conn) => (await conn.execute(
        `UPDATE users SET is_archived = FALSE, archived_at = NULL, archived_by_user_id = NULL
         ${hasAgencyColumn ? ', archived_by_agency_id = NULL' : ''}
         WHERE id = ? AND is_archived = TRUE
         ${scoped ? `AND archived_by_agency_id IN (${placeholders})` : ''}`,
        scoped ? [id, ...userAgencyIds] : [id]
      ))[0]
    });
    return result.affectedRows > 0;
  }

  static async delete(id, userAgencyIds = []) {
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    if (hasAgencyColumn && userAgencyIds.length > 0) {
      // Only delete if user's agency matches archived_by_agency_id
      const placeholders = userAgencyIds.map(() => '?').join(',');
      const [result] = await pool.execute(
        `DELETE FROM users WHERE id = ? AND is_archived = TRUE AND archived_by_agency_id IN (${placeholders})`,
        [id, ...userAgencyIds]
      );
      return result.affectedRows > 0;
    } else {
      const [result] = await pool.execute(
        'DELETE FROM users WHERE id = ? AND is_archived = TRUE',
        [id]
      );
      return result.affectedRows > 0;
    }
  }

  static async findAllArchived(filters = {}) {
    const { agencyIds, userRole } = filters;
    
    // Check if archived_by_agency_id column exists
    let hasAgencyColumn = false;
    try {
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'archived_by_agency_id'"
      );
      hasAgencyColumn = columns.length > 0;
    } catch (err) {
      console.error('Error checking for archived_by_agency_id column:', err);
    }

    let query =
      'SELECT u.id, u.email, u.role, u.status, u.completed_at, u.terminated_at, u.status_expires_at, u.first_name, u.last_name, u.created_at, u.archived_at, u.archived_by_user_id FROM users u WHERE u.is_archived = TRUE';
    query += ` AND ${humanRosterSql('u')}`;
    const params = [];

    // Filter by archived_by_agency_id
    // - If agencyIds is null (super_admin, no filter), don't filter
    // - If agencyIds is an array, filter by those agencies
    // Rows archived via status change (or legacy paths) may have archived_by_agency_id NULL; include them when
    // the user still has a user_agencies row for one of the viewer's agencies so Archive Management matches reality.
    if (hasAgencyColumn && agencyIds !== null && agencyIds !== undefined && agencyIds.length > 0) {
      const placeholders = agencyIds.map(() => '?').join(',');
      query += ` AND (
        u.archived_by_agency_id IN (${placeholders})
        OR (
          u.archived_by_agency_id IS NULL
          AND EXISTS (
            SELECT 1 FROM user_agencies ua_arch
            WHERE ua_arch.user_id = u.id AND ua_arch.agency_id IN (${placeholders})
          )
        )
      )`;
      params.push(...agencyIds, ...agencyIds);
    } else if (hasAgencyColumn && userRole !== 'super_admin') {
      // For non-super_admin users, if no agencyIds provided, return empty (they shouldn't see anything)
      query += ' AND 1=0'; // Always false condition
    }

    query += ' ORDER BY u.archived_at DESC';
    const [rows] = await pool.execute(query, params);
    return rows;
  }

  static async update(id, userData) {
    const {
      email,
      preferredName,
      personalEmail,
      title,
      serviceFocus,
      languagesSpoken,
      credential,
      firstName,
      lastName,
      role,
      phoneNumber,
      isActive,
      hasSupervisorPrivileges,
      hasProviderAccess,
      hasStaffAccess,
      providerAcceptingNewClients,
      seesClients,
      inOfficeAvailable,
      providerSchoolInfoBlurb,
      psychologyTodayUrl,
      personalPhone,
      workPhone,
      workPhoneExtension,
      homeStreetAddress,
      homeAddressLine2,
      homeCity,
      homeState,
      homePostalCode,
      systemPhoneNumber,
      medcancelEnabled,
      medcancelRateSchedule,
      missedAppointmentCompensationMode,
      missedAppointmentCompensationPercent,
      companyCardEnabled,
      companyCarSubmitAccess,
      companyCarManageAccess,
      skillBuilderEligible,
      groupSupervisionEligible,
      hasSkillBuilderCoordinatorAccess,
      skillBuilderConfirmRequiredNextLogin,
      isHourlyWorker,
      hasHiringAccess,
      hasOutreachAccess,
      hasPlatformGearAccess,
      hasPlatformSupport,
      hasMedicalRecordsReleaseAccess,
      hasGamesAccess,
      externalBusyIcsUrl,
      providerStartDate,
      username,
      work_role,
      department,
      workLocation,
      employmentType,
      benefitsNotes,
      benefitsEligibilityOverrides,
      benefitsEnrollment,
      isDemo
    } = userData;
    
    // Get current user to check if it's superadmin
    const currentUser = await this.findById(id);
    if (!currentUser) {
      throw new Error('User not found');
    }
    
    // CRITICAL: Application-layer protection for superadmin account
    // This replaces database triggers which require SUPER privilege in Cloud SQL
    // Protection happens BEFORE any update, even if role is not in the update
    if (currentUser.email === 'superadmin@plottwistco.com') {
      // If trying to change role away from super_admin, block it
      if (role !== undefined && role !== 'super_admin') {
        throw new Error('Cannot change role of superadmin@plottwistco.com - this account must remain super_admin');
      }
      if (email !== undefined && String(email || '').toLowerCase() !== 'superadmin@plottwistco.com') {
        throw new Error('Cannot change login email of superadmin@plottwistco.com');
      }
      // Always ensure role is super_admin for superadmin account, even if not provided
      // This prevents accidental role loss
      if (currentUser.role !== 'super_admin') {
        console.warn(`⚠️  WARNING: Superadmin account (${currentUser.email}) had incorrect role (${currentUser.role}). Restoring to super_admin.`);
        // Force role to super_admin
        userData.role = 'super_admin';
      }
    }
    
    // Additional protection: Prevent removing super_admin role from any user who currently has it
    // This provides an extra safety layer to prevent accidental demotion of super admins
    if (role !== undefined && currentUser.role === 'super_admin' && role !== 'super_admin') {
      throw new Error('Cannot remove super_admin role from a user who currently has it');
    }

    // Protect school_staff: never allow changing to provider (distinct portal role)
    if (role !== undefined && currentUser.role === 'school_staff' && String(role || '').toLowerCase() === 'provider') {
      throw new Error('Cannot change school_staff role to provider – school_staff is a distinct portal role');
    }

    const updates = [];
    const values = [];
    let hasSupervisorPrivilegesAdded = false; // Track if we've already added this column

    if (firstName !== undefined) {
      updates.push('first_name = ?');
      values.push(firstName);
    }
    if (isDemo !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_demo'"
        );
        if (columns.length > 0) {
          updates.push('is_demo = ?');
          values.push(isDemo ? 1 : 0);
        }
      } catch {
        // ignore
      }
    }
    if (lastName !== undefined) {
      updates.push('last_name = ?');
      values.push(lastName);
    }
    if (email !== undefined) {
      updates.push('email = ?');
      values.push(String(email || '').trim().toLowerCase());

      // Keep username aligned with email if username column exists AND it was previously tied to email.
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'username'"
        );
        if (columns.length > 0) {
          const currentUsername = currentUser.username === undefined ? null : currentUser.username;
          const currentEmail = currentUser.email || null;
          if (!currentUsername || (currentEmail && String(currentUsername).toLowerCase() === String(currentEmail).toLowerCase())) {
            updates.push('username = ?');
            values.push(String(email || '').trim().toLowerCase());
          }
        }
      } catch {
        // ignore (older DBs)
      }
    }

    // Preferred name (display-only)
    if (preferredName !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'preferred_name'"
        );
        if (columns.length > 0) {
          updates.push('preferred_name = ?');
          values.push(preferredName ? String(preferredName).trim() : null);
        }
      } catch {
        // ignore (older DBs)
      }
    }

    // Personal email (contact email; not used for login)
    if (personalEmail !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'personal_email'"
        );
        if (columns.length > 0) {
          updates.push('personal_email = ?');
          values.push(personalEmail ? String(personalEmail).trim().toLowerCase() : null);
        }
      } catch {
        // ignore (older DBs)
      }
    }

    // Title (account field)
    if (title !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'title'"
        );
        if (columns.length > 0) {
          updates.push('title = ?');
          values.push(title ? String(title).trim() : null);
        }
      } catch {
        // ignore (older DBs)
      }
    }

    // Department (job details)
    if (department !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'department'"
        );
        if (columns.length > 0) {
          updates.push('department = ?');
          values.push(department ? String(department).trim() : null);
        } else {
          throw new Error('Database is missing users.department. Run migrations (see database/migrations/1021_users_department_and_work_location.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Work location (job details)
    if (workLocation !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'work_location'"
        );
        if (columns.length > 0) {
          updates.push('work_location = ?');
          values.push(workLocation ? String(workLocation).trim() : null);
        } else {
          throw new Error('Database is missing users.work_location. Run migrations (see database/migrations/1021_users_department_and_work_location.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Service focus (account field)
    if (serviceFocus !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'service_focus'"
        );
        if (columns.length > 0) {
          updates.push('service_focus = ?');
          values.push(serviceFocus ? String(serviceFocus).trim() : null);
        }
      } catch {
        // ignore (older DBs)
      }
    }
    // Languages spoken (account field)
    if (languagesSpoken !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'languages_spoken'"
        );
        if (columns.length > 0) {
          updates.push('languages_spoken = ?');
          values.push(languagesSpoken ? String(languagesSpoken).trim() : null);
        }
      } catch {
        // ignore (older DBs)
      }
    }
    if (providerStartDate !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'provider_start_date'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('provider_start_date = ?');
          values.push(providerStartDate ? String(providerStartDate).slice(0, 10) : null);
        } else {
          console.warn(
            'User.update: provider_start_date column not found in INFORMATION_SCHEMA for DB',
            dbName,
            '— run migration 575_users_provider_start_date.sql'
          );
        }
      } catch (err) {
        console.warn('provider_start_date column check failed:', err?.message || err);
      }
    }
    if (credential !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'credential'"
        );
        if (columns.length > 0) {
          updates.push('credential = ?');
          values.push(credential ? String(credential).trim() : null);
        }
      } catch {
        // ignore (older DBs)
      }
    }
    if (work_role !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'work_role'"
        );
        if (columns.length > 0) {
          updates.push('work_role = ?');
          values.push(work_role ? String(work_role).trim().toLowerCase() : null);
        }
      } catch {
        // ignore (older DBs without migration 662)
      }
    }
    if (role !== undefined) {
      updates.push('role = ?');
      values.push(role);
      
      // Auto-set has_supervisor_privileges based on role
      // BUT only if hasSupervisorPrivileges is NOT explicitly provided
      // If hasSupervisorPrivileges is provided, it takes precedence
      if (hasSupervisorPrivileges === undefined) {
        const wasSupervisor = currentUser.role === 'supervisor';
        const willBeSupervisor = role === 'supervisor';
        
        if (wasSupervisor !== willBeSupervisor) {
          // Role is changing to/from supervisor, update the boolean
          try {
            const [columns] = await pool.execute(
              "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_supervisor_privileges'"
            );
            if (columns.length > 0) {
              updates.push('has_supervisor_privileges = ?');
              values.push(willBeSupervisor ? 1 : 0);
              hasSupervisorPrivilegesAdded = true;
              console.log('User.update: Auto-setting has_supervisor_privileges to', willBeSupervisor ? 1 : 0, 'based on role change');
            }
          } catch (err) {
            // Column doesn't exist yet, skip it
          }
        } else if (willBeSupervisor && (currentUser.has_supervisor_privileges !== true && currentUser.has_supervisor_privileges !== 1)) {
          // Role is already supervisor but boolean is not set, ensure it's set
          try {
            const [columns] = await pool.execute(
              "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_supervisor_privileges'"
            );
            if (columns.length > 0) {
              updates.push('has_supervisor_privileges = ?');
              values.push(1);
              hasSupervisorPrivilegesAdded = true;
              console.log('User.update: Auto-setting has_supervisor_privileges to 1 for existing supervisor');
            }
          } catch (err) {
            // Column doesn't exist yet, skip it
          }
        }
      } else {
        console.log('User.update: hasSupervisorPrivileges explicitly provided, skipping auto-set based on role');
      }
    }
    if (phoneNumber !== undefined) {
      updates.push('phone_number = ?');
      values.push(phoneNumber);
    }
    if (username !== undefined) {
      // Only update if the username column exists
      try {
        const [cols] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'username' LIMIT 1"
        );
        if (cols.length > 0) {
          updates.push('username = ?');
          values.push(username);
        }
      } catch {
        // column absent on older schema — skip silently
      }
    }
    if (isActive !== undefined) {
      updates.push('is_active = ?');
      values.push(isActive);
    }
    if (hasSupervisorPrivileges !== undefined && !hasSupervisorPrivilegesAdded) {
      // Check if column exists before trying to update
      // Only add if we haven't already added it (e.g., from role-based auto-setting)
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_supervisor_privileges'"
        );
        if (columns.length > 0) {
          updates.push('has_supervisor_privileges = ?');
          // Ensure boolean is converted to 1/0 for MySQL
          const boolValue = hasSupervisorPrivileges ? 1 : 0;
          console.log('User.update: Setting has_supervisor_privileges to', boolValue, 'for user', id);
          values.push(boolValue);
        } else {
          console.warn('has_supervisor_privileges column does not exist yet');
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
        console.warn('has_supervisor_privileges column does not exist yet:', err.message);
      }
    } else if (hasSupervisorPrivileges !== undefined && hasSupervisorPrivilegesAdded) {
      console.log('User.update: has_supervisor_privileges already added from role change, using explicit value instead');
      // Replace the last value (which was from role-based auto-setting) with the explicit value
      const boolValue = hasSupervisorPrivileges ? 1 : 0;
      values[values.length - 1] = boolValue;
      console.log('User.update: Overriding with explicit value:', boolValue);
    }
    if (personalPhone !== undefined) {
      // Check if column exists before trying to update
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'personal_phone'"
        );
        if (columns.length > 0) {
          updates.push('personal_phone = ?');
          values.push(personalPhone);
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
        console.warn('personal_phone column does not exist yet');
      }
    }
    if (workPhone !== undefined) {
      // Check if column exists before trying to update
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'work_phone'"
        );
        if (columns.length > 0) {
          updates.push('work_phone = ?');
          values.push(workPhone);
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
        console.warn('work_phone column does not exist yet');
      }
    }
    if (workPhoneExtension !== undefined) {
      // Check if column exists before trying to update
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'work_phone_extension'"
        );
        if (columns.length > 0) {
          updates.push('work_phone_extension = ?');
          values.push(normalizePhoneExtension(workPhoneExtension));
        }
      } catch (err) {
        // Column doesn't exist yet, skip it
        console.warn('work_phone_extension column does not exist yet');
      }
    }

    // Home address (used for mileage calculations)
    if (homeStreetAddress !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'home_street_address'"
        );
        if (columns.length > 0) {
          updates.push('home_street_address = ?');
          values.push(homeStreetAddress);
        }
      } catch (err) {
        console.warn('home_street_address column does not exist yet');
      }
    }
    if (homeAddressLine2 !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'home_address_line2'"
        );
        if (columns.length > 0) {
          updates.push('home_address_line2 = ?');
          values.push(homeAddressLine2);
        }
      } catch (err) {
        console.warn('home_address_line2 column does not exist yet');
      }
    }
    if (homeCity !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'home_city'"
        );
        if (columns.length > 0) {
          updates.push('home_city = ?');
          values.push(homeCity);
        }
      } catch (err) {
        console.warn('home_city column does not exist yet');
      }
    }
    if (homeState !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'home_state'"
        );
        if (columns.length > 0) {
          updates.push('home_state = ?');
          values.push(homeState);
        }
      } catch (err) {
        console.warn('home_state column does not exist yet');
      }
    }
    if (homePostalCode !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'home_postal_code'"
        );
        if (columns.length > 0) {
          updates.push('home_postal_code = ?');
          values.push(homePostalCode);
        }
      } catch (err) {
        console.warn('home_postal_code column does not exist yet');
      }
    }

    if (systemPhoneNumber !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'system_phone_number'"
        );
        if (columns.length > 0) {
          updates.push('system_phone_number = ?');
          values.push(systemPhoneNumber);
        }
      } catch (err) {
        console.warn('system_phone_number column does not exist yet:', err.message);
      }
    }

    // Med Cancel (contract feature flag + schedule)
    if (medcancelEnabled !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'medcancel_enabled'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('medcancel_enabled = ?');
          values.push(medcancelEnabled ? 1 : 0);
        } else {
          // If caller provided this field but DB doesn't have column, fail loudly so admins know to run migrations.
          throw new Error('Database is missing users.medcancel_enabled. Run migrations (see database/migrations/163_users_add_medcancel_flags.sql).');
        }
      } catch (err) {
        // If this field was provided, treat missing column as a real error (not silent no-op)
        throw err;
      }
    }
    if (medcancelRateSchedule !== undefined) {
      const val = medcancelRateSchedule === null ? null : String(medcancelRateSchedule || '').trim().toLowerCase();
      if (val !== null && val !== 'low' && val !== 'high' && val !== 'none') {
        throw new Error('medcancelRateSchedule must be low, high, none, or null');
      }
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'medcancel_rate_schedule'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('medcancel_rate_schedule = ?');
          values.push(val);
        } else {
          // If caller provided this field but DB doesn't have column, fail loudly so admins know to run migrations.
          throw new Error('Database is missing users.medcancel_rate_schedule. Run migrations (see database/migrations/163_users_add_medcancel_flags.sql and 165_users_medcancel_schedule_default_none.sql).');
        }
      } catch (err) {
        // If this field was provided, treat missing column as a real error (not silent no-op)
        throw err;
      }
    }

    if (missedAppointmentCompensationMode !== undefined) {
      const mode = String(missedAppointmentCompensationMode || 'none').trim().toLowerCase();
      if (!['none', 'hourly', 'percent_of_fee'].includes(mode)) {
        throw new Error('missedAppointmentCompensationMode must be none, hourly, or percent_of_fee');
      }
      updates.push('missed_appointment_compensation_mode = ?');
      values.push(mode);
    }
    if (missedAppointmentCompensationPercent !== undefined) {
      const raw = missedAppointmentCompensationPercent;
      if (raw === null || raw === '') {
        updates.push('missed_appointment_compensation_percent = ?');
        values.push(null);
      } else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 100) {
          throw new Error('missedAppointmentCompensationPercent must be 0–100');
        }
        updates.push('missed_appointment_compensation_percent = ?');
        values.push(n);
      }
    }

    // Company Card expense submissions (contract feature flag)
    if (companyCardEnabled !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'company_card_enabled'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('company_card_enabled = ?');
          values.push(companyCardEnabled ? 1 : 0);
        } else {
          // If caller provided this field but DB doesn't have column, fail loudly so admins know to run migrations.
          throw new Error('Database is missing users.company_card_enabled. Run migrations (see database/migrations/173_users_add_company_card_enabled.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Company Car access (submit vs manage)
    if (companyCarSubmitAccess !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'company_car_submit_access'"
        );
        if (columns.length > 0) {
          updates.push('company_car_submit_access = ?');
          values.push(companyCarSubmitAccess ? 1 : 0);
        } else {
          throw new Error('Database is missing users.company_car_submit_access. Run migrations (database/migrations/511_users_add_company_car_access.sql).');
        }
      } catch (err) {
        throw err;
      }
    }
    if (companyCarManageAccess !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'company_car_manage_access'"
        );
        if (columns.length > 0) {
          updates.push('company_car_manage_access = ?');
          values.push(companyCarManageAccess ? 1 : 0);
        } else {
          throw new Error('Database is missing users.company_car_manage_access. Run migrations (database/migrations/511_users_add_company_car_access.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Skill Builder program eligibility
    if (skillBuilderEligible !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'skill_builder_eligible'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('skill_builder_eligible = ?');
          values.push(skillBuilderEligible ? 1 : 0);
        } else {
          throw new Error('Database is missing users.skill_builder_eligible. Run migrations (see database/migrations/250_skill_builder_availability.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Group supervision booking eligibility
    if (groupSupervisionEligible !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'group_supervision_eligible'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('group_supervision_eligible = ?');
          values.push(groupSupervisionEligible ? 1 : 0);
        } else {
          throw new Error('Database is missing users.group_supervision_eligible. Run migrations (see database/migrations/1040_users_group_supervision_eligible.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Program coordinator access (agency-scoped; users.has_skill_builder_coordinator_access)
    if (hasSkillBuilderCoordinatorAccess !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_skill_builder_coordinator_access'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_skill_builder_coordinator_access = ?');
          values.push(hasSkillBuilderCoordinatorAccess ? 1 : 0);
        } else {
          throw new Error('Database is missing users.has_skill_builder_coordinator_access. Run migrations (see database/migrations/335_users_skill_builder_coordinator_and_forced_confirm.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Force Skill Builder confirm prompt on next login
    if (skillBuilderConfirmRequiredNextLogin !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'skill_builder_confirm_required_next_login'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('skill_builder_confirm_required_next_login = ?');
          values.push(skillBuilderConfirmRequiredNextLogin ? 1 : 0);
        } else {
          throw new Error('Database is missing users.skill_builder_confirm_required_next_login. Run migrations (see database/migrations/335_users_skill_builder_coordinator_and_forced_confirm.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Hourly worker (drives Direct/Indirect ratio card visibility)
    if (isHourlyWorker !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_hourly_worker'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('is_hourly_worker = ?');
          values.push(isHourlyWorker ? 1 : 0);
        }
      } catch (err) {
        console.warn('is_hourly_worker column check failed:', err.message);
      }
    }

    // Employment classification (Benefits tab — full_time / part_time / etc.)
    if (employmentType !== undefined) {
      const allowed = new Set(['full_time', 'part_time', 'contractor', 'intern', 'per_diem', '']);
      const raw = employmentType === null ? '' : String(employmentType || '').trim().toLowerCase();
      if (!allowed.has(raw)) {
        throw new Error('employmentType must be full_time, part_time, contractor, intern, per_diem, or empty');
      }
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'employment_type'"
        );
        if (columns.length > 0) {
          updates.push('employment_type = ?');
          values.push(raw || null);
        } else {
          throw new Error('Database is missing users.employment_type. Run migrations (see database/migrations/935_user_benefits_employment_type.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Internal benefits notes (HR/admin)
    if (benefitsNotes !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'benefits_notes'"
        );
        if (columns.length > 0) {
          updates.push('benefits_notes = ?');
          values.push(benefitsNotes === null || benefitsNotes === undefined ? null : String(benefitsNotes));
        } else {
          throw new Error('Database is missing users.benefits_notes. Run migrations (see database/migrations/935_user_benefits_employment_type.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Per-benefit eligibility overrides
    if (benefitsEligibilityOverrides !== undefined) {
      let jsonVal = null;
      if (benefitsEligibilityOverrides !== null && benefitsEligibilityOverrides !== '') {
        if (typeof benefitsEligibilityOverrides === 'string') {
          try {
            jsonVal = JSON.parse(benefitsEligibilityOverrides);
          } catch {
            throw new Error('benefitsEligibilityOverrides must be valid JSON');
          }
        } else if (typeof benefitsEligibilityOverrides === 'object') {
          jsonVal = benefitsEligibilityOverrides;
        } else {
          throw new Error('benefitsEligibilityOverrides must be an object or JSON string');
        }
      }
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'benefits_eligibility_overrides_json'"
        );
        if (columns.length > 0) {
          updates.push('benefits_eligibility_overrides_json = ?');
          values.push(jsonVal === null ? null : JSON.stringify(jsonVal));
        } else {
          throw new Error('Database is missing users.benefits_eligibility_overrides_json. Run migrations (see database/migrations/935_user_benefits_employment_type.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Benefits enrollment (health premium, 401k, school mileage contract, YTD)
    if (benefitsEnrollment !== undefined) {
      let jsonVal = null;
      if (benefitsEnrollment !== null && benefitsEnrollment !== '') {
        if (typeof benefitsEnrollment === 'string') {
          try {
            jsonVal = JSON.parse(benefitsEnrollment);
          } catch {
            throw new Error('benefitsEnrollment must be valid JSON');
          }
        } else if (typeof benefitsEnrollment === 'object') {
          jsonVal = benefitsEnrollment;
        } else {
          throw new Error('benefitsEnrollment must be an object or JSON string');
        }
      }
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'benefits_enrollment_json'"
        );
        if (columns.length > 0) {
          updates.push('benefits_enrollment_json = ?');
          values.push(jsonVal === null ? null : JSON.stringify(jsonVal));
        } else {
          throw new Error('Database is missing users.benefits_enrollment_json. Run migrations (see database/migrations/970_user_benefits_enrollment_json.sql).');
        }
      } catch (err) {
        throw err;
      }
    }

    // Hiring process access (applicants / prospective access)
    if (hasHiringAccess !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_hiring_access'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_hiring_access = ?');
          values.push(hasHiringAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_hiring_access column check failed:', err.message);
      }
    }

    if (hasOutreachAccess !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_outreach_access'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_outreach_access = ?');
          values.push(hasOutreachAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_outreach_access column check failed:', err.message);
      }
    }

    if (hasPlatformGearAccess !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_platform_gear_access'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_platform_gear_access = ?');
          values.push(hasPlatformGearAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_platform_gear_access column check failed:', err.message);
      }
    }

    // Platform support team (Plot Twist HQ tickets; not full super_admin)
    if (hasPlatformSupport !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_platform_support'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_platform_support = ?');
          values.push(hasPlatformSupport ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_platform_support column check failed:', err.message);
      }
    }

    // Medical records release access (view/download ROI submissions in Submitted Documents)
    if (hasMedicalRecordsReleaseAccess !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_medical_records_release_access'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_medical_records_release_access = ?');
          values.push(hasMedicalRecordsReleaseAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_medical_records_release_access column check failed:', err.message);
      }
    }

    // Games access entitlement (per-user billing feature)
    if (hasGamesAccess !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_games_access'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('has_games_access = ?');
          values.push(hasGamesAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_games_access column check failed:', err.message);
      }
    }

    // External busy calendar ICS URL (for schedule overlays / auditing)
    if (externalBusyIcsUrl !== undefined) {
      const url = externalBusyIcsUrl === null ? null : String(externalBusyIcsUrl || '').trim();
      if (url && url.length > 1024) {
        throw new Error('externalBusyIcsUrl is too long (max 1024 chars)');
      }
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'external_busy_ics_url'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('external_busy_ics_url = ?');
          values.push(url || null);
        } else {
          throw new Error('Database is missing users.external_busy_ics_url. Run migrations (see database/migrations/251_user_external_busy_ics.sql).');
        }
      } catch (err) {
        throw err;
      }
    }
    
    // Handle permission attributes for cross-role capabilities
    if (hasProviderAccess !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_provider_access'"
        );
        if (columns.length > 0) {
          updates.push('has_provider_access = ?');
          values.push(hasProviderAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_provider_access column does not exist yet:', err.message);
      }
    }
    
    if (hasStaffAccess !== undefined) {
      try {
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'has_staff_access'"
        );
        if (columns.length > 0) {
          updates.push('has_staff_access = ?');
          values.push(hasStaffAccess ? 1 : 0);
        }
      } catch (err) {
        console.warn('has_staff_access column does not exist yet:', err.message);
      }
    }

    // Provider availability flag (Open/Closed for new clients)
    if (seesClients !== undefined) {
      updates.push('sees_clients = ?');
      values.push(seesClients ? 1 : 0);
    }
    if (providerAcceptingNewClients !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'provider_accepting_new_clients'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('provider_accepting_new_clients = ?');
          values.push(providerAcceptingNewClients ? 1 : 0);
        } else {
          // If caller provided this field but DB doesn't have column, fail loudly so admins know to run migrations.
          throw new Error('Database is missing users.provider_accepting_new_clients. Run migrations (see database/migrations/196_users_add_provider_accepting_new_clients.sql).');
        }
      } catch (err) {
        if (String(err?.message || '').includes('provider_accepting_new_clients')) throw err;
        console.warn('provider_accepting_new_clients update skipped:', err.message);
      }
    }

    // Office Availability (Client Exchange / office routing) — independent of schedule slots.
    if (inOfficeAvailable !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'in_office_available'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('in_office_available = ?');
          values.push(inOfficeAvailable ? 1 : 0);
        }
      } catch (err) {
        console.warn('in_office_available update skipped:', err.message);
      }
    }

    if (psychologyTodayUrl !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'psychology_today_url'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('psychology_today_url = ?');
          values.push(psychologyTodayUrl === null || psychologyTodayUrl === undefined ? null : String(psychologyTodayUrl).trim() || null);
        }
      } catch (err) {
        console.warn('psychology_today_url column does not exist yet:', err.message);
      }
    }

    // Provider school info blurb (shared across all schools)
    if (providerSchoolInfoBlurb !== undefined) {
      try {
        const dbName = process.env.DB_NAME || 'onboarding_stage';
        const [columns] = await pool.execute(
          "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'provider_school_info_blurb'",
          [dbName]
        );
        if (columns.length > 0) {
          updates.push('provider_school_info_blurb = ?');
          values.push(providerSchoolInfoBlurb === null || providerSchoolInfoBlurb === undefined ? null : String(providerSchoolInfoBlurb).trim() || null);
        }
      } catch (err) {
        // Best-effort: column may not exist yet
        console.warn('provider_school_info_blurb column does not exist yet:', err.message);
      }
    }

    if (updates.length === 0) return this.findById(id);

    values.push(id);
    
    // Closing global intake withdraws actual publications atomically, so newly
    // published openings can subsequently make the provider available again.
    if (providerAcceptingNewClients === false || seesClients === false) {
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE', [id]);
        const {withdrawProviderIntakeOpenings} = await import('../services/providerIntakePublication.service.js');
        await withdrawProviderIntakeOpenings(connection, id);
        await connection.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
    } else {
      await pool.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values);
    }
    
    if (firstName !== undefined || lastName !== undefined) {
      const {syncPersonalMailboxDisplayName} = await import('../services/personalMailboxDisplayName.service.js');
      await syncPersonalMailboxDisplayName(pool,id);
    }

    // Verify the role after update (double-check protection)
    // This is a safety net in case of direct database access or other bypasses
    const updatedUser = await this.findById(id);
    if (updatedUser.email === 'superadmin@plottwistco.com' && updatedUser.role !== 'super_admin') {
      console.error(`❌ CRITICAL: Superadmin role was changed! Restoring immediately...`);
      await pool.execute(
        "UPDATE users SET role = 'super_admin' WHERE id = ?",
        [id]
      );
      // Return the corrected user
      return this.findById(id);
    }

    // If supervisor privileges were turned off, remove supervisee assignments.
    // This keeps the source-of-truth boolean and join table consistent.
    try {
      const prevHasSupervisor =
        currentUser?.has_supervisor_privileges === true ||
        currentUser?.has_supervisor_privileges === 1 ||
        currentUser?.has_supervisor_privileges === '1';
      const nextHasSupervisor =
        updatedUser?.has_supervisor_privileges === true ||
        updatedUser?.has_supervisor_privileges === 1 ||
        updatedUser?.has_supervisor_privileges === '1';

      if (prevHasSupervisor && !nextHasSupervisor) {
        const SupervisorAssignment = (await import('./SupervisorAssignment.model.js')).default;
        await SupervisorAssignment.deleteAllForSupervisor(id);
      }
    } catch (e) {
      // Best-effort: older DBs may not have the table yet.
      if (e?.code !== 'ER_NO_SUCH_TABLE') {
        console.error('User.update: Failed to remove supervisor assignments after disabling supervisor privileges:', e);
      }
    }
    
    return updatedUser;
  }

  static async deactivate(userId) {
    const [result] = await pool.execute(
      'UPDATE users SET is_active = FALSE WHERE id = ?',
      [userId]
    );
    return result.affectedRows > 0;
  }

  static async getAgencies(userId, { includeInactive = false } = {}) {
    if (!USER_AGENCIES_CACHE_ENABLED) {
      return User._withPlatformAccess(userId, await User._getAgenciesUncached(userId, { includeInactive }), includeInactive);
    }

    const key = `${Number(userId)}:${includeInactive ? 1 : 0}`;
    if (!Number.isFinite(Number(userId))) {
      return User._getAgenciesUncached(userId, { includeInactive });
    }

    const now = Date.now();
    const hit = _userAgenciesCache.get(key);
    if (hit && hit.expiresAt > now) return hit.promise;

    const promise = (async () => {
      const base = await User._getAgenciesUncached(userId, { includeInactive });
      return User._withPlatformAccess(userId, base, includeInactive);
    })().catch((err) => {
      _userAgenciesCache.delete(key);
      throw err;
    });
    _userAgenciesCache.set(key, { expiresAt: now + USER_AGENCIES_CACHE_TTL_MS, promise });

    if (_userAgenciesCache.size > 5000) {
      for (const [k, v] of _userAgenciesCache) {
        if (v.expiresAt <= now) _userAgenciesCache.delete(k);
      }
    }

    return promise;
  }

  static async _withPlatformAccess(userId, agencies, includeInactive) {
    // Profile affiliation editing requests inactive relationships as well; keep
    // employment affiliations separate from virtual platform access there.
    if (includeInactive) return agencies;
    const { listPlatformAccessAgencies, listLegacyAccessAgencies, accessProfileSchemaReady } = await import('../services/agencyAccessProfiles.service.js');
    if (!await accessProfileSchemaReady()) return agencies;
    const platform = [...await listPlatformAccessAgencies(userId),...await listLegacyAccessAgencies(userId)];
    return [...agencies, ...platform.filter(a => !agencies.some(existing => Number(existing.id) === Number(a.id)))];
  }

  static async _getAgenciesUncached(userId, { includeInactive = false } = {}) {
    // School staff listed on multiple schools' school_contacts should get
    // user_agencies membership for each (powers the portal school switcher).
    try {
      const [roleRows] = await pool.execute('SELECT role, email, work_email FROM users WHERE id = ? LIMIT 1', [userId]);
      if (String(roleRows?.[0]?.role || '').toLowerCase() === 'school_staff') {
        const emails = Array.from(
          new Set(
            [roleRows[0].email, roleRows[0].work_email]
              .map((e) => String(e || '').trim().toLowerCase())
              .filter((e) => e.includes('@'))
          )
        );
        try {
          const [aliasRows] = await pool.execute(
            `SELECT LOWER(TRIM(email)) AS email FROM user_login_emails WHERE user_id = ?`,
            [userId]
          );
          for (const r of aliasRows || []) {
            const e = String(r.email || '').trim().toLowerCase();
            if (e.includes('@')) emails.push(e);
          }
        } catch {
          // user_login_emails may not exist
        }
        const uniqueEmails = Array.from(new Set(emails));
        if (uniqueEmails.length) {
          const placeholders = uniqueEmails.map(() => '?').join(',');
          const [contactSchools] = await pool.execute(
            `SELECT DISTINCT school_organization_id AS org_id
             FROM school_contacts
             WHERE LOWER(TRIM(email)) IN (${placeholders})
               AND school_organization_id IS NOT NULL`,
            uniqueEmails
          );
          for (const row of contactSchools || []) {
            const orgId = Number(row.org_id || 0);
            if (!orgId) continue;
            try {
              await pool.execute(
                `INSERT INTO user_agencies (user_id, agency_id) VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE user_id = user_id`,
                [userId, orgId]
              );
            } catch {
              // best-effort
            }
          }
        }
      }
    } catch {
      // best-effort sync only
    }

    // Best-effort: include icon paths when columns exist (keeps older DBs working).
    let hasIconId = false;
    let hasChatIconId = false;
    let hasMyDashboardIcons = false;
    let hasProgramOverviewIcon = false;
    let hasPayrollAccess = false;
    let hasBillingAccess = false;
    let hasH0032ManualMinutes = false;
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'agencies' AND COLUMN_NAME IN ('icon_id','chat_icon_id','my_dashboard_checklist_icon_id','program_overview_icon_id')"
      );
      const names = (cols || []).map((c) => c.COLUMN_NAME);
      hasIconId = names.includes('icon_id');
      hasChatIconId = names.includes('chat_icon_id');
      hasMyDashboardIcons = names.includes('my_dashboard_checklist_icon_id');
      hasProgramOverviewIcon = names.includes('program_overview_icon_id');
    } catch {
      hasIconId = false;
      hasChatIconId = false;
      hasMyDashboardIcons = false;
      hasProgramOverviewIcon = false;
    }

    // Best-effort: include membership fields from user_agencies.
    try {
      const [uaCols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_agencies' AND COLUMN_NAME IN ('has_payroll_access','has_billing_access','h0032_requires_manual_minutes','is_active','is_default','club_role','supervision_is_prelicensed','supervision_is_compensable','supervision_start_date','supervision_start_individual_hours','supervision_start_group_hours','agency_role','agency_position','include_on_disclosure')"
      );
      const names = (uaCols || []).map((c) => c.COLUMN_NAME);
      hasPayrollAccess = names.includes('has_payroll_access');
      hasBillingAccess = names.includes('has_billing_access');
      hasH0032ManualMinutes = names.includes('h0032_requires_manual_minutes');
      var hasIsActive = names.includes('is_active'); // eslint-disable-line no-var
      var hasIsDefault = names.includes('is_default'); // eslint-disable-line no-var
      var hasClubRole = names.includes('club_role'); // eslint-disable-line no-var
      // Prelicensed supervision settings
      var hasSupervisionPrelicensed = names.includes('supervision_is_prelicensed'); // eslint-disable-line no-var
      var hasSupervisionCompensable = names.includes('supervision_is_compensable'); // eslint-disable-line no-var
      var hasSupervisionStartDate = names.includes('supervision_start_date'); // eslint-disable-line no-var
      var hasSupervisionStartInd = names.includes('supervision_start_individual_hours'); // eslint-disable-line no-var
      var hasSupervisionStartGrp = names.includes('supervision_start_group_hours'); // eslint-disable-line no-var
      var hasAgencyRole = names.includes('agency_role'); // eslint-disable-line no-var
      var hasAgencyPosition = names.includes('agency_position'); // eslint-disable-line no-var
      var hasIncludeOnDisclosure = names.includes('include_on_disclosure'); // eslint-disable-line no-var
    } catch {
      hasPayrollAccess = false;
      hasBillingAccess = false;
      hasH0032ManualMinutes = false;
      var hasIsActive = false; // eslint-disable-line no-var
      var hasIsDefault = false; // eslint-disable-line no-var
      var hasClubRole = false; // eslint-disable-line no-var
      // Prelicensed supervision settings
      var hasSupervisionPrelicensed = false; // eslint-disable-line no-var
      var hasSupervisionCompensable = false; // eslint-disable-line no-var
      var hasSupervisionStartDate = false; // eslint-disable-line no-var
      var hasSupervisionStartInd = false; // eslint-disable-line no-var
      var hasSupervisionStartGrp = false; // eslint-disable-line no-var
      var hasAgencyRole = false; // eslint-disable-line no-var
      var hasAgencyPosition = false; // eslint-disable-line no-var
      var hasIncludeOnDisclosure = false; // eslint-disable-line no-var
    }

    const selectExtra = [
      hasIconId ? 'master_i.file_path as icon_file_path, master_i.name as icon_name' : null,
      hasChatIconId ? 'chat_i.file_path as chat_icon_path, chat_i.name as chat_icon_name' : null,
      // "My Dashboard" icon paths (needed for non-admin dashboards; they cannot call /icons).
      hasMyDashboardIcons ? 'mdc_i.file_path as my_dashboard_checklist_icon_path, mdc_i.name as my_dashboard_checklist_icon_name' : null,
      hasMyDashboardIcons ? 'mdt_i.file_path as my_dashboard_training_icon_path, mdt_i.name as my_dashboard_training_icon_name' : null,
      hasMyDashboardIcons ? 'mdd_i.file_path as my_dashboard_documents_icon_path, mdd_i.name as my_dashboard_documents_icon_name' : null,
      hasMyDashboardIcons ? 'mdm_i.file_path as my_dashboard_my_account_icon_path, mdm_i.name as my_dashboard_my_account_icon_name' : null,
      hasMyDashboardIcons ? 'mdsch_i.file_path as my_dashboard_my_schedule_icon_path, mdsch_i.name as my_dashboard_my_schedule_icon_name' : null,
      hasMyDashboardIcons ? 'mdod_i.file_path as my_dashboard_on_demand_training_icon_path, mdod_i.name as my_dashboard_on_demand_training_icon_name' : null,
      hasMyDashboardIcons ? 'mdp_i.file_path as my_dashboard_payroll_icon_path, mdp_i.name as my_dashboard_payroll_icon_name' : null,
      hasMyDashboardIcons ? 'mds_i.file_path as my_dashboard_submit_icon_path, mds_i.name as my_dashboard_submit_icon_name' : null,
      hasProgramOverviewIcon
        ? 'pov_i.file_path as program_overview_icon_path, pov_i.name as program_overview_icon_name'
        : null,
      hasPayrollAccess ? 'ua.has_payroll_access' : null,
      hasBillingAccess ? 'ua.has_billing_access' : null,
      hasH0032ManualMinutes ? 'ua.h0032_requires_manual_minutes' : null,
      hasIsDefault ? 'ua.is_default' : null,
      hasClubRole ? 'ua.club_role' : null,
      hasSupervisionPrelicensed ? 'ua.supervision_is_prelicensed' : null,
      hasSupervisionCompensable ? 'ua.supervision_is_compensable' : null,
      hasSupervisionStartDate ? 'ua.supervision_start_date' : null,
      hasSupervisionStartInd ? 'ua.supervision_start_individual_hours' : null,
      hasSupervisionStartGrp ? 'ua.supervision_start_group_hours' : null,
      hasAgencyRole ? 'ua.agency_role' : null,
      hasAgencyPosition ? 'ua.agency_position' : null,
      hasIncludeOnDisclosure ? 'ua.include_on_disclosure' : null
    ].filter(Boolean).join(', ');

    const joins = [
      hasIconId ? 'LEFT JOIN icons master_i ON a.icon_id = master_i.id' : null,
      hasChatIconId ? 'LEFT JOIN icons chat_i ON a.chat_icon_id = chat_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdc_i ON a.my_dashboard_checklist_icon_id = mdc_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdt_i ON a.my_dashboard_training_icon_id = mdt_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdd_i ON a.my_dashboard_documents_icon_id = mdd_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdm_i ON a.my_dashboard_my_account_icon_id = mdm_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdsch_i ON a.my_dashboard_my_schedule_icon_id = mdsch_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdod_i ON a.my_dashboard_on_demand_training_icon_id = mdod_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mdp_i ON a.my_dashboard_payroll_icon_id = mdp_i.id' : null,
      hasMyDashboardIcons ? 'LEFT JOIN icons mds_i ON a.my_dashboard_submit_icon_id = mds_i.id' : null,
      hasProgramOverviewIcon ? 'LEFT JOIN icons pov_i ON a.program_overview_icon_id = pov_i.id' : null
    ].filter(Boolean).join('\n       ');

    // Exclude archived organizations from the main list (for org switcher / management)
    let archiveFilter = '';
    try {
      const [ac] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'agencies' AND COLUMN_NAME = 'is_archived'"
      );
      if (ac?.length > 0) {
        archiveFilter = ' AND (a.is_archived = FALSE OR a.is_archived IS NULL)';
      }
    } catch {
      // ignore
    }

    const activeFilter = hasIsActive && !includeInactive ? ' AND ua.is_active = 1' : '';
    const query = `SELECT a.*, TRUE AS is_direct_membership${selectExtra ? ', ' + selectExtra : ''}${hasIsActive ? ', ua.is_active AS membership_is_active' : ''}
       FROM agencies a
       JOIN user_agencies ua ON a.id = ua.agency_id
       ${joins ? joins : ''}
       WHERE ua.user_id = ?${archiveFilter}${activeFilter}`;

    const [rows] = await pool.execute(query, [userId]);

    // Backoffice admin/support/staff should implicitly inherit access to all organizations
    // affiliated under their agency-type organizations.
    try {
      const [uRows] = await pool.execute('SELECT role FROM users WHERE id = ? LIMIT 1', [userId]);
      const role = String(uRows?.[0]?.role || '').toLowerCase();
      const canInherit = role === 'admin' || role === 'support' || role === 'staff' || role === 'super_admin';
      if (!canInherit) return rows;

      // Parent agencies = any org that is not a school/program/learning child.
      // Some setups use organization_type = 'organization', 'parent', or empty for the main agency.
      const childOrgTypes = new Set(['school', 'program', 'learning']);
      const parentAgencyIds = Array.from(
        new Set(
          (rows || [])
            .filter((o) => {
              const t = String(o?.organization_type || '').toLowerCase().trim();
              return !t || !childOrgTypes.has(t);
            })
            .map((o) => parseInt(o?.id, 10))
            .filter((n) => Number.isFinite(n) && n > 0)
        )
      );
      if (!parentAgencyIds.length) return rows;

      // Check table existence (backward compatible with older DBs)
      const [tblRows] = await pool.execute(
        `SELECT TABLE_NAME
         FROM information_schema.tables
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME IN ('organization_affiliations','agency_schools')`
      );
      const tbls = new Set((tblRows || []).map((t) => t.TABLE_NAME));
      const hasOrgAffiliations = tbls.has('organization_affiliations');
      const hasAgencySchools = tbls.has('agency_schools');
      if (!hasOrgAffiliations && !hasAgencySchools) return rows;

      const placeholders = parentAgencyIds.map(() => '?').join(',');
      const inherited = [];
      const povSelect = hasProgramOverviewIcon
        ? ', pov_i.file_path as program_overview_icon_path, pov_i.name as program_overview_icon_name'
        : '';
      const povJoin = hasProgramOverviewIcon
        ? '\n           LEFT JOIN icons pov_i ON a.program_overview_icon_id = pov_i.id'
        : '';

      if (hasOrgAffiliations) {
        const [affRows] = await pool.execute(
          `SELECT a.*${povSelect}
           FROM organization_affiliations oa
           INNER JOIN agencies a ON a.id = oa.organization_id${povJoin}
           WHERE oa.is_active = TRUE
             AND oa.agency_id IN (${placeholders})
             AND (a.is_archived = FALSE OR a.is_archived IS NULL)`,
          parentAgencyIds
        );
        if (Array.isArray(affRows) && affRows.length) inherited.push(...affRows);
      }

      if (hasAgencySchools) {
        const [schoolRows] = await pool.execute(
          `SELECT a.*${povSelect}
           FROM agency_schools axs
           INNER JOIN agencies a ON a.id = axs.school_organization_id${povJoin}
           WHERE axs.is_active = TRUE
             AND axs.agency_id IN (${placeholders})
             AND (a.is_archived = FALSE OR a.is_archived IS NULL)`,
          parentAgencyIds
        );
        if (Array.isArray(schoolRows) && schoolRows.length) inherited.push(...schoolRows);
      }

      if (!inherited.length) return rows;

      const byId = new Map();
      for (const r of rows || []) {
        const id = parseInt(r?.id, 10);
        if (!id) continue;
        byId.set(id, r);
      }
      for (const r of inherited) {
        const id = parseInt(r?.id, 10);
        if (!id) continue;
        if (!byId.has(id)) byId.set(id, { ...r, is_direct_membership: false });
      }
      return Array.from(byId.values());
    } catch {
      return rows;
    }
  }

  static async getPrograms(userId) {
    const [rows] = await pool.execute(
      `SELECT p.*, a.name as agency_name FROM programs p 
       JOIN user_programs up ON p.id = up.program_id 
       JOIN agencies a ON p.agency_id = a.id
       WHERE up.user_id = ?`,
      [userId]
    );
    return rows;
  }

  static async assignToAgency(userId, agencyId, options = {}) {
    const db = options.transaction || pool;
    const dbName = process.env.DB_NAME || 'onboarding_stage';
    let hasClubRole = false;
    let hasIsActive = false;
    try {
      const [uaCols] = await db.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'user_agencies' AND COLUMN_NAME IN ('club_role','is_active')",
        [dbName]
      );
      const names = (uaCols || []).map((c) => c.COLUMN_NAME);
      hasClubRole = names.includes('club_role');
      hasIsActive = names.includes('is_active');
    } catch {
      hasClubRole = false;
      hasIsActive = false;
    }

    const columns = ['user_id', 'agency_id'];
    const placeholders = ['?', '?'];
    const params = [userId, agencyId];
    const updates = ['user_id = user_id'];

    if (hasClubRole && options.clubRole !== undefined) {
      columns.push('club_role');
      placeholders.push('?');
      params.push(options.clubRole);
      updates.push('club_role = VALUES(club_role)');
    }

    if (hasIsActive) {
      const activeVal = options.isActive === false ? 0 : 1;
      columns.push('is_active');
      placeholders.push('?');
      params.push(activeVal);
      updates.push('is_active = VALUES(is_active)');
    }

    await db.execute(
      `INSERT INTO user_agencies (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) ON DUPLICATE KEY UPDATE ${updates.join(', ')}`,
      params
    );
    const { accessProfileSchemaReady, readAgencyAccess, refreshPlatformAccessEligibility } = await import('../services/agencyAccessProfiles.service.js');
    if (!options.transaction && await accessProfileSchemaReady()) {
      if (Number(agencyId) === 1) await refreshPlatformAccessEligibility(userId);
      await readAgencyAccess(userId,agencyId);
    }
    invalidateUserAgenciesCache(userId);
  }

  static async getAgencyMembership(userId, agencyId) {
    const [rows] = await pool.execute(
      'SELECT * FROM user_agencies WHERE user_id = ? AND agency_id = ? LIMIT 1',
      [userId, agencyId]
    );
    return rows?.[0] || null;
  }

  static async setAgencyPayrollAccess(userId, agencyId, enabled) {
    // Requires migrations to add user_agencies.has_payroll_access.
    await pool.execute(
      'UPDATE user_agencies SET has_payroll_access = ? WHERE user_id = ? AND agency_id = ?',
      [enabled ? 1 : 0, userId, agencyId]
    );
    const membership = await this.getAgencyMembership(userId, agencyId);
    return membership;
  }

  /** Set club-scoped membership active/inactive (boot = inactive for that club only). */
  static async setAgencyMembershipActive(userId, agencyId, active) {
    const { accessProfileSchemaReady, changePlatformAffiliation } = await import('../services/agencyAccessProfiles.service.js');
    if (Number(agencyId) === 1 && await accessProfileSchemaReady()) {
      const membership = await changePlatformAffiliation(userId, {active});
      invalidateUserAgenciesCache(userId);
      return membership;
    }
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_agencies' AND COLUMN_NAME = 'is_active'"
      );
      if (!cols?.length) return null;
      await pool.execute(
        'UPDATE user_agencies SET is_active = ? WHERE user_id = ? AND agency_id = ?',
        [active ? 1 : 0, userId, agencyId]
      );
      invalidateUserAgenciesCache(userId);
      return this.getAgencyMembership(userId, agencyId);
    } catch {
      return null;
    }
  }

  /** Mark one agency as the user's default (clears others). Pass agencyId null to clear. */
  static async setDefaultAgency(userId, agencyId) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) return null;
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_agencies' AND COLUMN_NAME = 'is_default'"
      );
      if (!cols?.length) return null;
      await pool.execute(`UPDATE user_agencies SET is_default = 0 WHERE user_id = ?`, [uid]);
      const aid = Number(agencyId);
      if (Number.isInteger(aid) && aid > 0) {
        await pool.execute(
          `UPDATE user_agencies SET is_default = 1 WHERE user_id = ? AND agency_id = ?`,
          [uid, aid]
        );
      }
      invalidateUserAgenciesCache(uid);
      return this.getAgencyMembership(uid, aid);
    } catch {
      return null;
    }
  }

  static async setAgencyClubRole(userId, agencyId, clubRole) {
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_agencies' AND COLUMN_NAME = 'club_role'"
      );
      if (!cols?.length) return null;
      await pool.execute(
        'UPDATE user_agencies SET club_role = ? WHERE user_id = ? AND agency_id = ?',
        [clubRole || null, userId, agencyId]
      );
      return this.getAgencyMembership(userId, agencyId);
    } catch {
      return null;
    }
  }

  static async setAgencyMembershipRole({
    userId,
    agencyId,
    actorUserId,
    agencyRole = undefined,
    agencyPosition = undefined,
    includeOnDisclosure = undefined
  } = {}) {
    const uid = Number(userId || 0);
    const aid = Number(agencyId || 0);
    if (!uid || !aid) return null;

    if (actorUserId && agencyRole !== undefined) {
      const { accessProfileSchemaReady, readAgencyAccess, saveAgencyAccess } = await import('../services/agencyAccessProfiles.service.js');
      if (await accessProfileSchemaReady()) {
        const current = await readAgencyAccess(uid, aid);
        if (!current) throw Object.assign(new Error('Active company access is required.'), {status:404});
        await saveAgencyAccess({actorUserId,userId:uid,agencyId:aid,input:{revision:current.revision,role:agencyRole || null}});
        agencyRole = undefined;
      }
    }

    const [cols] = await pool.execute(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_agencies'
         AND COLUMN_NAME IN ('agency_role','agency_position','include_on_disclosure')`
    );
    const names = new Set((cols || []).map((c) => c.COLUMN_NAME));
    const fields = [];
    const params = [];
    if (agencyRole !== undefined && names.has('agency_role')) {
      fields.push('agency_role = ?');
      params.push(agencyRole ? String(agencyRole).trim() : null);
    }
    if (agencyPosition !== undefined && names.has('agency_position')) {
      const pos = String(agencyPosition || '').trim();
      fields.push('agency_position = ?');
      params.push(pos || null);
    }
    if (includeOnDisclosure !== undefined && names.has('include_on_disclosure')) {
      fields.push('include_on_disclosure = ?');
      params.push(includeOnDisclosure);
    }
    if (!fields.length) {
      invalidateUserAgenciesCache(uid);
      return this.getAgencyMembership(uid, aid);
    }
    params.push(uid, aid);
    await pool.execute(
      `UPDATE user_agencies SET ${fields.join(', ')} WHERE user_id = ? AND agency_id = ?`,
      params
    );
    invalidateUserAgenciesCache(uid);
    return this.getAgencyMembership(uid, aid);
  }

  /** Set has_payroll_access for all agencies this user belongs to (global toggle from profile). */
  static async setPayrollAccessForAllAgencies(userId, enabled) {
    const val = enabled ? 1 : 0;
    const [result] = await pool.execute(
      'UPDATE user_agencies SET has_payroll_access = ? WHERE user_id = ?',
      [val, userId]
    );
    return result.affectedRows;
  }

  static async setAgencyH0032RequiresManualMinutes(userId, agencyId, enabled) {
    // Requires migrations to add user_agencies.h0032_requires_manual_minutes.
    await pool.execute(
      'UPDATE user_agencies SET h0032_requires_manual_minutes = ? WHERE user_id = ? AND agency_id = ?',
      [enabled ? 1 : 0, userId, agencyId]
    );
    const membership = await this.getAgencyMembership(userId, agencyId);
    return membership;
  }

  static async setAgencySupervisionPrelicensedSettings(userId, agencyId, {
    isPrelicensed,
    isCompensable,
    startDate,
    startIndividualHours,
    startGroupHours
  }) {
    const pre = isPrelicensed ? 1 : 0;
    const comp = isCompensable ? 1 : 0;
    const sd = startDate ? String(startDate).slice(0, 10) : null;
    const ind = Number(startIndividualHours || 0);
    const grp = Number(startGroupHours || 0);
    await pool.execute(
      `UPDATE user_agencies
       SET supervision_is_prelicensed = ?,
           supervision_is_compensable = ?,
           supervision_start_date = ?,
           supervision_start_individual_hours = ?,
           supervision_start_group_hours = ?
       WHERE user_id = ? AND agency_id = ?`,
      [pre, comp, sd, ind, grp, userId, agencyId]
    );
    return this.getAgencyMembership(userId, agencyId);
  }

  static async getAgencySupervisionCompensableMap(agencyId, userIds = []) {
    const ids = Array.from(new Set((userIds || []).map((n) => parseInt(n, 10)).filter((n) => Number.isFinite(n) && n > 0)));
    if (!ids.length) return {};
    try {
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_agencies' AND COLUMN_NAME = 'supervision_is_compensable'"
      );
      if (!cols?.length) return {};
    } catch {
      return {};
    }

    const placeholders = ids.map(() => '?').join(', ');
    const [rows] = await pool.execute(
      `SELECT ua.user_id, ua.supervision_is_compensable, ua.supervision_is_prelicensed,
              u.credential, u.title, u.role, u.employment_type, u.is_hourly_worker,
              COALESCE(sa.individual_hours, 0) AS individual_hours,
              COALESCE(sa.group_hours, 0) AS group_hours
       FROM user_agencies ua
       JOIN users u ON u.id = ua.user_id
       LEFT JOIN supervision_accounts sa ON sa.agency_id = ua.agency_id AND sa.user_id = ua.user_id
       WHERE ua.agency_id = ?
         AND ua.user_id IN (${placeholders})`,
      [agencyId, ...ids]
    );
    const out = {};
    for (const row of rows || []) {
      out[Number(row.user_id)] = Number(row.is_hourly_worker) === 1 || (Number(row.supervision_is_compensable) === 1 && !isStudentIntern(row)
        && (!isSupervisionCandidate(row) || isSupervisionPayEligibleHours({ individualHours: row.individual_hours, groupHours: row.group_hours })));
    }
    return out;
  }

  static async listPayrollAgencyIds(userId) {
    const { accessProfileSchemaReady, agencyIdsWithPermission } = await import('../services/agencyAccessProfiles.service.js');
    if (await accessProfileSchemaReady()) return agencyIdsWithPermission(userId, 'has_payroll_access');
    // Best-effort for older DBs (column may not exist yet).
    try {
      const [rows] = await pool.execute(
        'SELECT agency_id FROM user_agencies WHERE user_id = ? AND has_payroll_access = 1',
        [userId]
      );
      return (rows || []).map((r) => r.agency_id);
    } catch {
      return [];
    }
  }

  static async listBillingAgencyIds(userId) {
    try {
      const [direct, managed] = await Promise.all([directBillingAgencyIds(userId), managedBillingAgencies(userId)]);
      const ids = [...new Set([...direct, ...managed.map(agency => Number(agency.id))])];
      const { filterBillingAgencyOverrides } = await import('../services/agencyAccessProfiles.service.js');
      return filterBillingAgencyOverrides(userId, ids);
    } catch (error) {
      if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error.code)) return [];
      throw error;
    }
  }

  static async listMarketingAgencyIds(userId) {
    try {
      const [rows] = await pool.execute(
        'SELECT agency_id FROM user_agencies WHERE user_id = ? AND is_marketing_contact = 1',
        [userId]
      );
      return (rows || []).map((r) => r.agency_id);
    } catch {
      return [];
    }
  }

  /** Set is_marketing_contact for all agencies this user belongs to (profile toggle). */
  static async setMarketingContactForAllAgencies(userId, enabled) {
    const val = enabled ? 1 : 0;
    const [result] = await pool.execute(
      'UPDATE user_agencies SET is_marketing_contact = ? WHERE user_id = ?',
      [val, userId]
    );
    return result.affectedRows;
  }

  static async setAgencyBillingAccess(userId, agencyId, enabled) {
    await pool.execute(
      'UPDATE user_agencies SET has_billing_access = ? WHERE user_id = ? AND agency_id = ?',
      [enabled ? 1 : 0, userId, agencyId]
    );
    return this.getAgencyMembership(userId, agencyId);
  }

  static async setBillingAccessForAllAgencies(userId, enabled) {
    const val = enabled ? 1 : 0;
    const [result] = await pool.execute(
      'UPDATE user_agencies SET has_billing_access = ? WHERE user_id = ?',
      [val, userId]
    );
    return result.affectedRows;
  }

  /** Agencies where user has department access (Budget Management). */
  static async listDepartmentAgencyIds(userId) {
    const { accessProfileSchemaReady, agencyIdsWithPermission } = await import('../services/agencyAccessProfiles.service.js');
    if (await accessProfileSchemaReady()) return agencyIdsWithPermission(userId, 'has_department_access');
    try {
      const [rows] = await pool.execute(
        'SELECT agency_id FROM user_agencies WHERE user_id = ? AND has_department_access = 1',
        [userId]
      );
      return (rows || []).map((r) => r.agency_id);
    } catch {
      return [];
    }
  }

  /** Agencies where user has credential management privilege. */
  static async listCredentialingAgencyIds(userId) {
    const { accessProfileSchemaReady, agencyIdsWithPermission } = await import('../services/agencyAccessProfiles.service.js');
    if (await accessProfileSchemaReady()) return agencyIdsWithPermission(userId, 'can_manage_credentialing');
    try {
      const [rows] = await pool.execute(
        'SELECT agency_id FROM user_agencies WHERE user_id = ? AND can_manage_credentialing = 1 AND COALESCE(is_active,1)=1',
        [userId]
      );
      return (rows || []).map((r) => Number(r.agency_id)).filter((n) => n > 0);
    } catch {
      return [];
    }
  }

  static async setAgencyCredentialingAccess(userId, agencyId, enabled) {
    try {
      await pool.execute(
        'UPDATE user_agencies SET can_manage_credentialing = ? WHERE user_id = ? AND agency_id = ?',
        [enabled ? 1 : 0, userId, agencyId]
      );
      return this.getAgencyMembership(userId, agencyId);
    } catch {
      return null;
    }
  }

  static async assignToProgram(userId, programId) {
    await pool.execute(
      'INSERT INTO user_programs (user_id, program_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE user_id = user_id',
      [userId, programId]
    );
  }

  static async removeFromAgency(userId, agencyId) {
    const { accessProfileSchemaReady, changePlatformAffiliation } = await import('../services/agencyAccessProfiles.service.js');
    if (Number(agencyId) === 1 && await accessProfileSchemaReady()) {
      await changePlatformAffiliation(userId, {remove:true});
      invalidateUserAgenciesCache(userId);
      return;
    }
    await pool.execute(
      'DELETE FROM user_agencies WHERE user_id = ? AND agency_id = ?',
      [userId, agencyId]
    );
    invalidateUserAgenciesCache(userId);
  }

  static async hasAnySchoolAgencyMembership(userId) {
    const uid = Number(userId || 0);
    if (!uid) return false;
    const [rows] = await pool.execute(
      `SELECT 1
       FROM user_agencies ua
       INNER JOIN agencies a ON a.id = ua.agency_id
       WHERE ua.user_id = ?
         AND LOWER(COALESCE(a.organization_type, '')) = 'school'
       LIMIT 1`,
      [uid]
    );
    return !!rows?.length;
  }

  static async disableSchoolStaffLogin(userId, actorUserId = null, schoolOrganizationId = null) {
    const uid = Number(userId || 0);
    if (!uid) return false;

    const user = await this.findById(uid);
    if (!user || String(user.role || '').toLowerCase() !== 'school_staff') return false;

    await this.updateStatus(uid, 'ARCHIVED', actorUserId || null, {
      source: 'school_staff_last_school_removed',
      reason: 'The staff member was removed from their last school assignment.',
      agencyId: schoolOrganizationId
    });
    try {
      await this.markTokenAsUsed(uid);
    } catch {
      // ignore
    }
    try {
      await pool.execute(
        'UPDATE users SET temporary_password_hash = NULL, temporary_password_expires_at = NULL, temporary_password_set_at = NULL WHERE id = ?',
        [uid]
      );
    } catch {
      // ignore on older deployments
    }
    return true;
  }

  static async removeFromProgram(userId, programId) {
    await pool.execute(
      'DELETE FROM user_programs WHERE user_id = ? AND program_id = ?',
      [userId, programId]
    );
  }

  static async generateInvitationToken(userId, expiresInDays = 30) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + expiresInDays);
    
    await pool.execute(
      'UPDATE users SET invitation_token = ?, invitation_token_expires_at = ? WHERE id = ?',
      [token, expiresAt, userId]
    );
    
    return token;
  }

  static async validateInvitationToken(token) {
    const [rows] = await pool.execute(
      'SELECT id, email, invitation_token_expires_at FROM users WHERE invitation_token = ?',
      [token]
    );
    
    if (rows.length === 0) {
      return null;
    }
    
    const user = rows[0];
    if (user.invitation_token_expires_at && new Date(user.invitation_token_expires_at) < new Date()) {
      return null; // Token expired
    }
    
    return user;
  }

  static async setTemporaryPassword(userId, password, expiresInHours = 48) {
    const passwordHash = await bcrypt.hash(password, 10);
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + expiresInHours);
    
    // Temporary passwords are intended to *replace* the current password, so the user must
    // log in with the temporary password and then set a permanent one.
    // We store the hash in both password_hash (for login) and temporary_password_hash (to detect
    // "must change password" state until cleared by changePassword()).
    await pool.execute(
      `UPDATE users
       SET password_hash = ?,
           temporary_password_hash = ?,
           temporary_password_expires_at = ?,
           temporary_password_set_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [passwordHash, passwordHash, expiresAt, userId]
    );
    
    const { recordCredentialChangeNotice } = await import('../services/credentialChangeNotification.service.js');
    await recordCredentialChangeNotice({ userId, kind: 'password' });
    return { password, expiresAt };
  }

  static async generatePasswordlessToken(userId, expiresInHours = 48, purpose = 'setup', db = pool) {
    await assertFullSuiteIdentity(userId);
    const crypto = (await import('crypto')).default;
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + expiresInHours);
    
    if (purpose === 'prehire_portal') {
      await db.execute(
        `UPDATE users SET passwordless_token = CASE WHEN passwordless_token_purpose = 'reset' THEN ? ELSE COALESCE(passwordless_token, ?) END,
         passwordless_token_expires_at = ?, passwordless_token_purpose = 'prehire_portal' WHERE id = ?`,
        [token, token, expiresAt, userId]);
      const [[stored]] = await db.execute('SELECT passwordless_token FROM users WHERE id = ?', [userId]);
      return { token: stored.passwordless_token, expiresAt };
    }

    // Try to store purpose if the column exists (backward compatible)
    try {
      await db.execute(
        'UPDATE users SET passwordless_token = ?, passwordless_token_expires_at = ?, passwordless_token_purpose = ? WHERE id = ?',
        [token, expiresAt, purpose || 'setup', userId]
      );
    } catch (e) {
      // Fallback for older DBs without passwordless_token_purpose
      await db.execute(
        'UPDATE users SET passwordless_token = ?, passwordless_token_expires_at = ? WHERE id = ?',
        [token, expiresAt, userId]
      );
    }
    
    return { token, expiresAt };
  }

  static async markTokenAsUsed(userId) {
    // Mark token as used by setting passwordless_token to NULL
    // This makes the token single-use
    try {
      await pool.execute(
        'UPDATE users SET passwordless_token = NULL, passwordless_token_expires_at = NULL, passwordless_token_purpose = NULL WHERE id = ?',
        [userId]
      );
    } catch (e) {
      await pool.execute(
        'UPDATE users SET passwordless_token = NULL, passwordless_token_expires_at = NULL WHERE id = ?',
        [userId]
      );
    }
  }

  static async updateUsername(userId, newUsername) {
    // Update username field
    await pool.execute(
      'UPDATE users SET username = ? WHERE id = ?',
      [newUsername, userId]
    );
    // Also update email field for login compatibility
    await pool.execute(
      'UPDATE users SET email = ? WHERE id = ?',
      [newUsername, userId]
    );
    return this.findById(userId);
  }

  static async setWorkEmail(userId, workEmail) {
    await pool.execute(
      'UPDATE users SET work_email = ? WHERE id = ?',
      [workEmail, userId]
    );
    return this.findById(userId);
  }

  /**
   * Check whether a plaintext password matches any of the user's last N stored hashes.
   * Returns true if the password was recently used (i.e. reuse should be rejected).
   */
  static async isPasswordReused(userId, plaintext, limit = 5) {
    try {
      const [rows] = await pool.execute(
        'SELECT password_hash FROM user_password_history WHERE user_id = ? ORDER BY created_at DESC LIMIT ?',
        [userId, limit]
      );
      if (!rows || rows.length === 0) return false;
      const bcrypt = (await import('bcrypt')).default;
      for (const row of rows) {
        if (await bcrypt.compare(plaintext, row.password_hash)) return true;
      }
      return false;
    } catch {
      // If history table doesn't exist yet, skip the check
      return false;
    }
  }

  /** Persist the current password hash into history, keeping only the last 5 records. */
  static async _savePasswordHistory(userId, passwordHash) {
    try {
      await pool.execute(
        'INSERT INTO user_password_history (user_id, password_hash) VALUES (?, ?)',
        [userId, passwordHash]
      );
      // Prune rows older than the 5 most recent
      await pool.execute(
        `DELETE FROM user_password_history
         WHERE user_id = ?
           AND id NOT IN (
             SELECT id FROM (
               SELECT id FROM user_password_history
               WHERE user_id = ?
               ORDER BY created_at DESC
               LIMIT 5
             ) AS keep
           )`,
        [userId, userId]
      );
    } catch {
      // best-effort — do not fail the password change if history table not yet migrated
    }
  }

  static async changePassword(userId, newPassword) {
    const {assertAppHirePasswordEntry}=await import('../services/hireAppAccount.service.js');
    await assertAppHirePasswordEntry(await this.findById(userId));
    await assertFullSuiteIdentity(userId);
    const bcrypt = (await import('bcrypt')).default;
    const passwordHash = await bcrypt.hash(newPassword, 10);

    let initialSetup = false;
    // Persist old hash to history before overwriting
    try {
      const [currentRows] = await pool.execute(
        'SELECT password_hash FROM users WHERE id = ? LIMIT 1',
        [userId]
      );
      initialSetup = currentRows?.length === 1 && !currentRows[0].password_hash;
      if (currentRows?.[0]?.password_hash) {
        await this._savePasswordHistory(userId, currentRows[0].password_hash);
      }
    } catch {
      // best-effort
    }

    // Best-effort: set password_changed_at when column exists (used for 120-day password expiry).
    let hasPasswordChangedAt = false;
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [cols] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME = 'password_changed_at' LIMIT 1",
        [dbName]
      );
      hasPasswordChangedAt = (cols || []).length > 0;
    } catch {
      hasPasswordChangedAt = false;
    }

    if (hasPasswordChangedAt) {
      await pool.execute(
        'UPDATE users SET password_hash = ?, password_changed_at = NOW(), temporary_password_hash = NULL, temporary_password_expires_at = NULL, temporary_password_set_at = NULL WHERE id = ?',
        [passwordHash, userId]
      );
    } else {
      await pool.execute(
        'UPDATE users SET password_hash = ?, temporary_password_hash = NULL, temporary_password_expires_at = NULL, temporary_password_set_at = NULL WHERE id = ?',
        [passwordHash, userId]
      );
    }
    
    const { recordCredentialChangeNotice } = await import('../services/credentialChangeNotification.service.js');
    await recordCredentialChangeNotice({ userId, kind: 'password', ...(initialSetup ? { initialSetup: true } : {}) });
    return this.findById(userId);
  }

  static async validatePasswordlessToken(token) {
    if (!token || typeof token !== 'string' || token.trim().length === 0) {
      console.log('[validatePasswordlessToken] Invalid token format:', typeof token, token?.length);
      return null;
    }
    
    // Build query dynamically to handle missing columns
    let query = 'SELECT id, email, first_name, last_name, role, status, passwordless_token_expires_at, password_hash, passwordless_token';
    
    try {
      const dbName = process.env.DB_NAME || 'onboarding_stage';
      const [columns] = await pool.execute(
        "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users' AND COLUMN_NAME IN ('pending_access_locked', 'pending_identity_verified', 'username', 'personal_email', 'preferred_name', 'passwordless_token_purpose')",
        [dbName]
      );
      const existingColumns = columns.map(c => c.COLUMN_NAME);
      if (existingColumns.includes('pending_access_locked')) query += ', pending_access_locked';
      if (existingColumns.includes('pending_identity_verified')) query += ', pending_identity_verified';
      if (existingColumns.includes('username')) query += ', username';
      if (existingColumns.includes('personal_email')) query += ', personal_email';
      if (existingColumns.includes('preferred_name')) query += ', preferred_name';
      if (existingColumns.includes('passwordless_token_purpose')) query += ', passwordless_token_purpose';
    } catch (err) {
      // If we can't check columns, just use the base query
    }
    
    query += ' FROM users WHERE passwordless_token = ?';
    const [rows] = await pool.execute(query, [token.trim()]);
    
    if (rows.length === 0) {
      console.log('[validatePasswordlessToken] Token not found in database (may have been used)');
      return null; // Token not found (either invalid or already used and set to NULL)
    }
    
    const user = rows[0];
    
    // Note: If token was used, passwordless_token would be NULL and the WHERE clause wouldn't match
    // So if we get here, the token exists and hasn't been used yet
    // But we can double-check by verifying passwordless_token matches
    if (!user.passwordless_token || user.passwordless_token !== token.trim()) {
      console.log('[validatePasswordlessToken] Token mismatch or already used');
      return null;
    }
    
    // Check if token expired (with a small buffer to account for clock skew)
    if (user.passwordless_token_expires_at) {
      const expiresAt = new Date(user.passwordless_token_expires_at);
      const now = new Date();
      // Add 1 minute buffer to account for clock skew between server and client
      const bufferMs = 60 * 1000; // 1 minute
      if (expiresAt.getTime() < (now.getTime() - bufferMs)) {
        console.log('[validatePasswordlessToken] Token expired. Expires:', expiresAt.toISOString(), 'Now:', now.toISOString());
        return null; // Token expired
      }
    }
    
    // Check if pending access is locked (only if column exists)
    if (user.status === 'pending' && user.pending_access_locked && user.passwordless_token_purpose !== 'reset') {
      console.log('[validatePasswordlessToken] Pending access is locked');
      return null; // Access locked
    }
    
    console.log('[validatePasswordlessToken] Token validated successfully for user:', user.id);
    return user;
  }

  static async validatePendingIdentity(token, lastName) {
    const user = await this.validatePasswordlessToken(token);
    if (!user) {
      return null;
    }
    
    // Only validate identity for pending users
    if (user.status !== 'pending') {
      return user; // Not a pending user, return as-is
    }
    
    // Check if already verified
    if (user.pending_identity_verified) {
      return user;
    }
    
    // Verify last name (case-insensitive)
    if (!user.last_name || user.last_name.toLowerCase().trim() !== lastName.toLowerCase().trim()) {
      return null; // Last name doesn't match
    }
    
    // Mark as verified
    await pool.execute(
      'UPDATE users SET pending_identity_verified = TRUE WHERE id = ?',
      [user.id]
    );
    
    // Return updated user
    const updatedUser = await this.findById(user.id);
    return {
      ...updatedUser,
      pending_identity_verified: true
    };
  }

  static async lockPendingAccess(userId) {
    // Lock access and invalidate passwordless token
    await pool.execute(
      'UPDATE users SET pending_access_locked = TRUE, passwordless_token = NULL, passwordless_token_expires_at = NULL WHERE id = ?',
      [userId]
    );
    return this.findById(userId);
  }

  static async generateTemporaryPassword() {
    const length = 16;
    const charset = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*';
    const password = Array.from(crypto.randomBytes(length))
      .map(byte => charset[byte % charset.length])
      .join('');
    return password;
  }

  static async getAccountInfo(userId) {
    // This will be implemented with UserAccount model
    // For now, return user basic info
    const user = await this.findById(userId);
    return {
      email: user?.email,
      phoneNumber: user?.phone_number
    };
  }

  static async getOnboardingChecklist(userId) {
    // This will be implemented with OnboardingChecklist model
    // For now, return empty array
    return [];
  }

  static async updateStatus(userId, status, actorUserId = null, audit = {}) {
    if (audit.ensurePrehireAccess && !['PENDING_SETUP','PREHIRE_OPEN'].includes(status)) {
      throw Object.assign(new Error('Pre-hire access cannot activate an employee account.'), { status:409 });
    }
    let completedHire = false;
    let completedJourney;
    let preserveTestExpiration = false;
    let activationUser=null;
    if(['ACTIVE','COMPLETED','ACTIVE_EMPLOYEE'].includes(String(status||'').toUpperCase())){
      const {assertAppHireActivationReady}=await import('../services/hireAppAccount.service.js');
      activationUser=await this.findById(userId);
      if(await assertAppHireActivationReady(activationUser))status='ACTIVE_EMPLOYEE';
    }
    if (status === 'ACTIVE_EMPLOYEE') {
      const current = activationUser||await this.findById(userId);
      const { isGuardianTestAccount } = await import('../services/guardianTestAccess.service.js');
      preserveTestExpiration = isGuardianTestAccount(current);
      if (['PREHIRE_OPEN', 'PREHIRE_REVIEW'].includes(current?.status)) {
        throw Object.assign(new Error('Complete onboarding before activating this employee.'), { status: 409 });
      }
      if (current?.status === 'ONBOARDING') {
        const { requireOnboardingSubmitted } = await import('../services/hireJourney.service.js');
        completedJourney = await requireOnboardingSubmitted(userId);
        completedHire = true;
      }
      // Group creation alone does not authorize Gmail to send from that address.
      // Fail before changing status so activation can safely be retried.
      if ([true, 1, '1'].includes(current?.login_is_group_email)) {
        const { ensureHireGroupEmailForActivation } = await import('../services/hireGroupEmail.service.js');
        await ensureHireGroupEmailForActivation(current);
      }
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days from now

    let updates = [];
    let values = [];

    if (completedHire) updates.push('passwordless_token = NULL', 'passwordless_token_expires_at = NULL', 'passwordless_token_purpose = NULL');

    // Handle new status lifecycle values
    if (status === 'ACTIVE_EMPLOYEE') {
      updates.push('status = ?');
      updates.push('completed_at = ?');
      // These must change in one statement: the archive guard trigger otherwise
      // forces is_active back to false when an old archive flag remains set.
      updates.push('is_archived = FALSE', 'is_active = TRUE');
      updates.push('archived_at = NULL', 'archived_by_user_id = NULL', 'archived_by_agency_id = NULL');
      // Activation must not remove the separate, bounded demo-access window.
      if (!preserveTestExpiration) updates.push('status_expires_at = NULL');
      updates.push('terminated_at = NULL');
      updates.push('termination_date = NULL');
      // Clear pending fields when moving to active employee
      updates.push('pending_completed_at = NULL');
      updates.push('pending_auto_complete_at = NULL');
      updates.push('pending_identity_verified = FALSE');
      updates.push('pending_access_locked = FALSE');
      updates.push('pending_completion_notified = FALSE');
      values.push('ACTIVE_EMPLOYEE', now);
    } else if (status === 'TERMINATED_PENDING') {
      updates.push('status = ?');
      updates.push('terminated_at = ?');
      updates.push('termination_date = ?');
      updates.push('status_expires_at = ?');
      values.push('TERMINATED_PENDING', now, now, expiresAt);
    } else if (status === 'ARCHIVED') {
      updates.push('status = ?');
      updates.push('is_archived = TRUE');
      updates.push('archived_at = NOW()');
      updates.push('is_active = FALSE', 'archived_by_user_id = ?', 'archived_by_agency_id = ?');
      values.push('ARCHIVED', actorUserId || null, audit.agencyId || null);
    } else if (status === 'INACTIVE_EMPLOYEE') {
      updates.push('status = ?');
      updates.push('is_active = FALSE');
      updates.push('provider_accepting_new_clients = FALSE');
      values.push('INACTIVE_EMPLOYEE');
    } else if (status === 'PENDING_SETUP') {
      updates.push('status = ?');
      updates.push('completed_at = NULL');
      updates.push('terminated_at = NULL');
      updates.push('termination_date = NULL');
      updates.push('status_expires_at = NULL');
      updates.push('pending_completed_at = NULL');
      updates.push('pending_auto_complete_at = NULL');
      updates.push('pending_identity_verified = FALSE');
      updates.push('pending_access_locked = FALSE');
      updates.push('pending_completion_notified = FALSE');
      values.push('PENDING_SETUP');
    } else if (status === 'PREHIRE_OPEN') {
      updates.push('status = ?');
      updates.push('completed_at = NULL');
      updates.push('terminated_at = NULL');
      updates.push('termination_date = NULL');
      updates.push('status_expires_at = NULL');
      // Keep pending fields for tracking
      values.push('PREHIRE_OPEN');
    } else if (status === 'PREHIRE_REVIEW') {
      updates.push('status = ?');
      updates.push('pending_completed_at = ?');
      // Keep other pending fields
      values.push('PREHIRE_REVIEW', now);
    } else if (status === 'ONBOARDING') {
      updates.push('status = ?');
      updates.push('completed_at = NULL');
      updates.push('terminated_at = NULL');
      updates.push('termination_date = NULL');
      updates.push('status_expires_at = NULL');
      // Clear pending fields when moving to onboarding
      updates.push('pending_completed_at = NULL');
      updates.push('pending_auto_complete_at = NULL');
      updates.push('pending_identity_verified = FALSE');
      updates.push('pending_access_locked = FALSE');
      updates.push('pending_completion_notified = FALSE');
      values.push('ONBOARDING');
    } else {
      // Fallback for any other status value
      updates.push('status = ?');
      values.push(status);
    }

    if (audit.ensurePrehireAccess) updates.push('is_active = TRUE');
    values.push(userId);
    await changeAccountLifecycle({
      userId, actorUserId, agencyId: audit.agencyId, actorType: audit.actorType,
      source: audit.source || 'user_status_change',
      reason: audit.reason || `Account status set to ${status}.`,
      mutate: async (conn, before) => {
        if (audit.ensurePrehireAccess) {
          const { assertPrehireCandidateAccess } = await import('../services/prehireCandidateAccess.service.js');
          await assertPrehireCandidateAccess({db:conn,userId,agencyId:audit.agencyId,before,targetStatus:status});
        }
        if (completedHire) {
          if (audit.source === 'internal_onboarding' && before.status !== 'ONBOARDING') {
            throw Object.assign(new Error('The employee status changed. Refresh their package.'), { status: 409 });
          }
          const { finalizeHireFollowup } = await import('../services/hireFollowup.service.js');
          const agencyId = completedJourney?.agencyId || audit.agencyId;
          if (audit.source === 'internal_onboarding' && Number(agencyId) !== Number(audit.agencyId)) {
            throw Object.assign(new Error('This onboarding review belongs to another company.'), { status: 403 });
          }
          if (agencyId) await finalizeHireFollowup({ db: conn, userId, actorId: actorUserId, agencyId, checked: audit.internalReviewChecklist });
          const { enrollCompletedFutureHire } = await import('../services/futureHirePay.service.js');
          await enrollCompletedFutureHire({ db: conn, userId, before, actorUserId });
        }
        return (await conn.execute(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, values))[0];
      }
    });
    if (['ONBOARDING', 'ACTIVE_EMPLOYEE'].includes(status)) {
      const { refreshProviderNpiFollowup } = await import('../services/providerNpiFollowup.service.js');
      await refreshProviderNpiFollowup(userId);
    }
    return this.findById(userId);
  }

  // Auto-process terminated users: archive TERMINATED_PENDING users after 7 days
  static async processTerminatedUsers() {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Recheck each candidate under its row lock so concurrent reactivation is
    // not overwritten. Every automatic archive gets its own committed evidence.
    const [candidates] = await pool.execute(
      `SELECT id, email, work_email, username, login_is_group_email FROM users
       WHERE status = 'TERMINATED_PENDING' AND termination_date <= ?
       AND (is_archived IS NULL OR is_archived = FALSE)`, [sevenDaysAgo]
    );
    const pending = [];
    for (const row of candidates) {
      const result = await changeAccountLifecycle({
        userId: row.id, actorType: 'system', source: 'terminated_user_expiration',
        reason: 'Seven days elapsed after the termination date.',
        mutate: async (conn) => (await conn.execute(
          `UPDATE users SET status = 'ARCHIVED', is_archived = TRUE, is_active = FALSE,
           archived_at = NOW(), archived_by_user_id = NULL, archived_by_agency_id = NULL
           WHERE id = ? AND status = 'TERMINATED_PENDING' AND termination_date <= ?
           AND (is_archived IS NULL OR is_archived = FALSE)`, [row.id, sevenDaysAgo]
        ))[0]
      });
      if (result.affectedRows > 0) pending.push(row);
    }

    if (pending.length) {
      try {
        const { removeHireGoogleGroupForUser } = await import('../services/hireGroupAccount.service.js');
        for (const row of pending) {
          try {
            await removeHireGoogleGroupForUser(row);
          } catch (e) {
            console.warn('[processTerminatedUsers] hire group delete failed', row?.id, e?.message || e);
          }
        }
      } catch (e) {
        console.warn('[processTerminatedUsers] hire group cleanup skipped', e?.message || e);
      }
    }

    return {
      archived: pending.length
    };
  }

  // Auto-process completed users: This method is now deprecated with new status lifecycle
  // Users are set to ACTIVE_EMPLOYEE when onboarding is complete, no processing needed
  static async processCompletedUsers() {
    // With new status lifecycle, users are set to ACTIVE_EMPLOYEE directly
    // No need to process "completed" status users anymore
    // Keeping method for backward compatibility but it does nothing
    return {
      markedInactive: 0,
      addedToApproved: 0
    };
  }

  static async isAccessExpired(userId) {
    try {
      const user = await this.findById(userId);
      if (!user || !user.status_expires_at) {
        return false;
      }
      return new Date(user.status_expires_at) < new Date();
    } catch (err) {
      console.error('Error checking access expiration:', err);
      return false; // Default to not expired if there's an error
    }
  }

  static async checkStatusExpiration(userId) {
    const user = await this.findById(userId);
    if (!user) {
      return { expired: false, status: null };
    }
    
    const expired = user.status_expires_at && new Date(user.status_expires_at) < new Date();
    return {
      expired,
      status: user.status,
      expiresAt: user.status_expires_at
    };
  }

  static async getStatusMessage(userId) {
    try {
      const user = await this.findById(userId);
      if (!user) {
        return null;
      }

      const userStatus = user.status || 'active';

      // Get user's primary agency for contact info
      let agencies = [];
      try {
        agencies = await this.getAgencies(userId);
      } catch (err) {
        console.error('Error getting agencies for status message:', err);
      }
      const primaryAgency = agencies[0] || null;
      const agencyName = primaryAgency?.name || 'your agency';
      const agencyTeamName = primaryAgency?.team_name || agencyName;
      const agencyContact = primaryAgency?.contact_info || 'your agency administrator';

      if (userStatus === 'terminated') {
        return `The account with this username has been terminated. If you think this is a mistake, please contact ${agencyName}.`;
      }

      if (userStatus === 'completed') {
        const expired = await this.isAccessExpired(userId);
        if (expired) {
          return `The account associated with this username has been marked as Onboarding Completed by the affiliated agency. Please contact ${agencyName} if you believe this is a mistake. All associated links and information can be accessed through the ${agencyTeamName}'s website. If you require additional information, please contact ${agencyContact}. A copy of your confirmation and signed documents is available on the ${agencyTeamName}'s website.`;
        }
      }

      return null;
    } catch (err) {
      console.error('Error getting status message:', err);
      return null;
    }
  }

  /**
   * Get all supervisees for a supervisor in an agency
   */
  static async getSupervisees(supervisorId, agencyId = null) {
    const SupervisorAssignment = (await import('./SupervisorAssignment.model.js')).default;
    return await SupervisorAssignment.findBySupervisor(supervisorId, agencyId);
  }

  /**
   * Get all supervisors for a supervisee in an agency
   */
  static async getSupervisors(superviseeId, agencyId = null) {
    const SupervisorAssignment = (await import('./SupervisorAssignment.model.js')).default;
    return await SupervisorAssignment.findBySupervisee(superviseeId, agencyId);
  }

  /**
   * Check if a user is a supervisor (using has_supervisor_privileges as source of truth)
   */
  static isSupervisor(user) {
    if (!isStaffAccount(user)) return false;
    // Primary check: has_supervisor_privileges boolean (source of truth)
    if (user.has_supervisor_privileges === true || user.has_supervisor_privileges === 1 || user.has_supervisor_privileges === '1') {
      return true;
    }
    // Fallback: role check for backward compatibility
    if (user.role === 'supervisor') return true;
    return false;
  }

  /**
   * Check if a user can be assigned as a supervisor (has supervisor role OR has supervisor privileges)
   */
  static canBeAssignedAsSupervisor(user) {
    return isAssignableSupervisor(user);
  }

  /**
   * Check if a supervisor has access to a user (for supervisors: check assignment, for CPAs: check agency)
   */
  static async supervisorHasAccess(supervisorId, targetUserId, agencyId) {
    const supervisor = await this.findById(supervisorId);
    if (!supervisor) {
      return false;
    }

    // CPAs have access to all users in their agency (primary role takes precedence)
    if (supervisor.role === 'clinical_practice_assistant') {
      const supervisorAgencies = await this.getAgencies(supervisorId);
      const targetUserAgencies = await this.getAgencies(targetUserId);
      const supervisorAgencyIds = supervisorAgencies.map(a => a.id);
      const targetAgencyIds = targetUserAgencies.map(a => a.id);
      return supervisorAgencyIds.some(id => targetAgencyIds.includes(id));
    }

    // Check if user is a supervisor (using boolean as source of truth)
    const isSupervisor = this.isSupervisor(supervisor);
    
    if (isSupervisor) {
      const SupervisorAssignment = (await import('./SupervisorAssignment.model.js')).default;
      // Check all agencies if agencyId not specified
      if (agencyId) {
        return await SupervisorAssignment.supervisorHasAccess(supervisorId, targetUserId, agencyId);
      } else {
        // Check all agencies the supervisor belongs to
        const supervisorAgencies = await this.getAgencies(supervisorId);
        for (const agency of supervisorAgencies) {
          const hasAccess = await SupervisorAssignment.supervisorHasAccess(supervisorId, targetUserId, agency.id);
          if (hasAccess) {
            return true;
          }
        }
        return false;
      }
    }

    return false;
  }
}

export default User;
