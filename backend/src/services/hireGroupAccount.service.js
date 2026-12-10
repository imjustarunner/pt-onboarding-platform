import { createHash } from 'node:crypto';
import { hireAccountModeForUser } from '../utils/hireAccountMode.js';
/**
 * Hire account mode: Google Group work email + app password (SSO override).
 * Used when agency.feature_flags.hireAccountMode === 'group_password'.
 *
 * Flow:
 * 1) Pre-hire: provisionHireGroupUsername — pick @ work username / Google Group + verified Gmail sender
 * 2) End of onboarding: finalizeHireGroupPassword — prepare password; People Operations activates app login after review
 *
 * SMS 2FA (DEFERRED — do not implement until in-app text/SMS verification exists):
 * - Applies to sso_password_override / login_is_group_email password accounts (no Google MFA).
 * - After ACTIVE_EMPLOYEE + password, allow ~14 days grace before MFA is required.
 * - Factor = SMS OTP to a verified personal phone (not authenticator-first).
 * - Later: enroll flow, login challenge, grace deadline column, soft lock after grace.
 */
import pool from '../config/database.js';
import User from '../models/User.model.js';
import GoogleWorkspaceDirectoryService from './googleWorkspaceDirectory.service.js';
import { ensurePersonalMailboxForAddress } from './personalMailbox.service.js';
import { readGroupSetupAttempt, beginGroupSetupAttempt, finishGroupSetupAttempt } from './hireGroupSetupAttempt.service.js';
import { ensureHireGroupSender } from './hireGroupEmail.service.js';
import {suggestAppHireEmails,checkAppHireEmail} from './hireAppAccount.service.js';

const parseJsonObject = (raw, fallback = {}) => {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw || fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
};

export const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const normalizeNamePart = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

export const resolveWorkspaceFormat = (raw) => {
  const v = String(raw || '').trim().toLowerCase();
  // Default: first name + last initial (e.g. bobbyi)
  if (!v) return 'first_last_initial';
  if (['first', 'first_name', 'firstname'].includes(v)) return 'first';
  if (['first_last', 'first.last', 'firstdotlast'].includes(v)) return 'first_last';
  if (
    ['first_last_initial', 'firstlastinitial', 'firstname_lastinitial', 'firstnameL', 'firstl'].includes(v)
  ) {
    return 'first_last_initial';
  }
  if (['first_initial_last', 'firstinitiallast', 'flast'].includes(v)) return 'first_initial_last';
  if (['last_first_initial', 'lastfirstinitial', 'lastf'].includes(v)) return 'last_first_initial';
  return 'first_last_initial';
};

export const resolveWorkspaceDomain = (raw) => {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return null;
  return v.startsWith('@') ? v.slice(1) : v;
};

export function isGroupPasswordHireMode(agency,user) { return hireAccountModeForUser(agency,user)==='group_password'; }

export function hasHireGroupPasswordFinalized(user) {
  return (
    user?.sso_password_override === 1 ||
    user?.sso_password_override === true ||
    user?.sso_password_override === '1'
  );
}

function buildLocalParts({ first, last, format }) {
  const f = first || 'user';
  const l = last || 'hire';
  const lastInitial = l[0] || '';
  const firstInitial = f[0] || '';
  // Preferred order before any numbered fallbacks (e.g. michael1):
  // first+lastInitial, firstInitial+last, first.last, last.firstInitial
  const preferred = [
    `${f}${lastInitial}`,
    `${firstInitial}${l}`,
    `${firstInitial}.${l}`,
    `${l}.${firstInitial}`,
    `${f}.${l}`,
    `${l}${firstInitial}`,
    `${f}.${lastInitial}`,
    f
  ];
  let extras = [];
  if (format === 'first') {
    extras = [f, `${f}${lastInitial}`, `${f}.${l}`];
  } else if (format === 'first_last') {
    extras = [`${f}.${l}`, `${f}${l}`, `${f}${lastInitial}`];
  } else if (format === 'last_first_initial') {
    extras = [`${l}${firstInitial}`, `${l}.${f}`, `${f}.${l}`];
  } else if (format === 'first_initial_last') {
    extras = [`${firstInitial}${l}`, `${f}${lastInitial}`];
  }
  return [...new Set([...preferred, ...extras].filter(Boolean))];
}

async function isAppEmailTaken(email, excludeUserId = null) {
  const normalized = normalizeEmail(email);
  if (!normalized) return true;
  const existing = await User.findByEmail(normalized);
  if (existing && Number(existing.id) !== Number(excludeUserId || 0)) return true;
  try {
    const [rows] = await pool.execute(
      `SELECT user_id FROM user_login_emails WHERE LOWER(email) = ? LIMIT 1`,
      [normalized]
    );
    if (rows?.[0]?.user_id && Number(rows[0].user_id) !== Number(excludeUserId || 0)) return true;
  } catch {
    /* table may not exist */
  }
  try {
    const [rows] = await pool.execute(
      `SELECT id FROM users WHERE LOWER(TRIM(username)) = ? LIMIT 1`,
      [normalized]
    );
    if (rows?.[0]?.id && Number(rows[0].id) !== Number(excludeUserId || 0)) return true;
  } catch {
    /* username column may not exist */
  }
  try {
    const [rows] = await pool.execute(
      `SELECT id FROM email_inbound_routes WHERE LOWER(TRIM(email_address)) = ? AND is_active = 1 LIMIT 1`,
      [normalized]
    );
    if (rows?.[0]?.id) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/**
 * Suggest available @domain addresses for a hire (app + Directory users/groups).
 */
export async function suggestHireWorkEmails({ user, agency, limit = 8 } = {}) {
  if(hireAccountModeForUser(agency,user)==='app_only')return suggestAppHireEmails({user,agency,limit});
  const flags = parseJsonObject(agency?.feature_flags, {});
  const domain =
    resolveWorkspaceDomain(flags.workspaceEmailDomain) ||
    resolveWorkspaceDomain(agency?.workspace_email_domain) ||
    'itsco.health';
  const format = resolveWorkspaceFormat(flags.workspaceEmailFormat);
  const first = normalizeNamePart(user?.first_name);
  const last = normalizeNamePart(user?.last_name);
  const locals = buildLocalParts({ first, last, format });
  const suggestions = [];
  const directoryConfigured = GoogleWorkspaceDirectoryService.isConfigured();

  for (const local of locals) {
    if (suggestions.length >= limit) break;
    const email = `${local}@${domain}`;
    const appTaken = await isAppEmailTaken(email, user?.id);
    if (appTaken) continue;
    let directoryAvailable = true;
    if (directoryConfigured) {
      try {
        directoryAvailable = await GoogleWorkspaceDirectoryService.isDirectoryEmailAvailable(email);
      } catch (e) {
        console.warn('[hireGroupAccount] directory availability check failed:', e?.message || e);
        directoryAvailable = true;
      }
    }
    if (!directoryAvailable) continue;
    suggestions.push({ email, local, domain, available: true });
  }

  if (suggestions.length < limit && locals[0]) {
    for (let i = 1; i < 50 && suggestions.length < limit; i += 1) {
      const email = `${locals[0]}${i}@${domain}`;
      if (await isAppEmailTaken(email, user?.id)) continue;
      let ok = true;
      if (directoryConfigured) {
        try {
          ok = await GoogleWorkspaceDirectoryService.isDirectoryEmailAvailable(email);
        } catch {
          ok = true;
        }
      }
      if (ok) suggestions.push({ email, local: `${locals[0]}${i}`, domain, available: true });
    }
  }

  return {
    domain,
    format,
    hireAccountMode: hireAccountModeForUser(agency, user),
    suggestions,
    directoryConfigured
  };
}

export async function checkHireWorkEmailAvailability({ email, userId = null, agency = null, checkDirectory = true } = {}) {
  if(hireAccountModeForUser(agency)==='app_only')return checkAppHireEmail({email,userId,agency});
  const normalized = normalizeEmail(email);
  const flags = parseJsonObject(agency?.feature_flags, {});
  const domain =
    resolveWorkspaceDomain(flags.workspaceEmailDomain) ||
    resolveWorkspaceDomain(agency?.workspace_email_domain) ||
    'itsco.health';

  if (!/^[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9])?@[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized) || normalized.length > 254 || normalized.split('@')[0].length > 64 || normalized.split('@')[0].includes('..')) {
    return { available: false, reason: 'invalid_email', email: normalized };
  }
  const atDomain = normalized.split('@')[1];
  if (atDomain !== domain) {
    return { available: false, reason: 'wrong_domain', email: normalized, expectedDomain: domain };
  }
  if (await isAppEmailTaken(normalized, userId)) {
    return { available: false, reason: 'taken_in_app', email: normalized };
  }
  if (checkDirectory && GoogleWorkspaceDirectoryService.isConfigured()) {
    try {
      const free = await GoogleWorkspaceDirectoryService.isDirectoryEmailAvailable(normalized);
      if (!free) {
        return {
          available: false,
          reason: 'taken_in_directory',
          email: normalized,
          message: 'That address is already used by a Google user or group.'
        };
      }
    } catch (e) {
      return { available: false, reason: 'directory_error', message: e?.message || String(e), email: normalized };
    }
  }
  return { available: true, email: normalized, domain };
}

/** Platform owner (no mail delivery) + AI manager (receives mail / send-as). */
export const HIRE_GROUP_OWNER_EMAIL = 'michael@plottwistco.com';
export const HIRE_GROUP_MANAGER_EMAIL = 'ai@plottwistco.com';

/**
 * Hire work-email groups are app mailboxes only — personal addresses stay in the app,
 * not as Google Group members. External people email the group address; they are not members.
 */
const HIRE_GROUP_ACCESS_SETTINGS = {
  allowExternalMembers: false,
  whoCanJoin: 'INVITED_CAN_JOIN',
  whoCanViewMembership: 'ALL_IN_DOMAIN_CAN_VIEW',
  whoCanViewGroup: 'ALL_MEMBERS_CAN_VIEW',
  whoCanPostMessage: 'ANYONE_CAN_POST',
  whoCanModerateMembers: 'OWNERS_AND_MANAGERS',
  includeInGlobalAddressList: true,
  isArchived: true,
  messageModerationLevel: 'MODERATE_NONE',
  spamModerationLevel: 'MODERATE'
};

/**
 * Delete the hire Google Group for a user when they are terminated / inactive / archived.
 * Safe to call repeatedly. Only deletes when the work address is a Google Group (not a user).
 */
export async function removeHireGoogleGroupForUser(userOrId) {
  let user = userOrId;
  if (userOrId != null && typeof userOrId !== 'object') {
    user = await User.findById(userOrId);
  }
  if (!user?.id) return { skipped: true, reason: 'no_user' };

  const candidates = [
    normalizeEmail(user.work_email),
    user.login_is_group_email ? normalizeEmail(user.email) : '',
    user.login_is_group_email ? normalizeEmail(user.username) : ''
  ].filter((e) => e && e.includes('@'));

  if (!candidates.length) return { skipped: true, reason: 'no_work_email' };
  if (!GoogleWorkspaceDirectoryService.isConfigured()) {
    return { skipped: true, reason: 'directory_not_configured' };
  }

  const seen = new Set();
  const results = [];
  for (const email of candidates) {
    if (seen.has(email)) continue;
    seen.add(email);
    try {
      const group = await GoogleWorkspaceDirectoryService.getGroup({ groupEmail: email });
      if (!group) {
        results.push({ email, skipped: true, reason: 'not_a_group' });
        continue;
      }
      const deleted = await GoogleWorkspaceDirectoryService.deleteGroup({ groupEmail: email });
      results.push({ email, ...deleted });
      console.log(`[hireGroupAccount] deleted group ${email} for user ${user.id}`);
    } catch (e) {
      console.warn(`[hireGroupAccount] delete group ${email}:`, e?.message || e);
      results.push({ email, ok: false, error: e?.message || String(e) });
    }
  }
  return { ok: true, results };
}

export async function bindHireGroupLogin({ user, email, personalEmail, resuming = false }, database = pool) {
  const db = await database.getConnection();
  // Coordinate with both the reservation form and the app-only username writer.
  const lock = 'hire-username:' + createHash('sha256').update(email).digest('hex').slice(0, 40);
  let locked = false;
  try {
    const [[result]] = await db.execute('SELECT GET_LOCK(?,5) AS acquired', [lock]);
    locked = !!result?.acquired;
    if (!locked) throw Object.assign(new Error('This address is being selected. Please retry.'), { status: 409 });
    await db.beginTransaction();
    const [[other]] = await db.execute(
      `SELECT id FROM users WHERE id<>? AND (LOWER(TRIM(email))=? OR LOWER(TRIM(work_email))=?
       OR LOWER(TRIM(username))=? OR LOWER(TRIM(personal_email))=?) LIMIT 1`,
      [user.id, email, email, email, email]
    );
    const [[alias]] = await db.execute('SELECT user_id FROM user_login_emails WHERE email IN (?,?) AND user_id<>? LIMIT 1', [email, personalEmail, user.id]);
    if (other || alias) throw groupReviewRequired();
    // The identity update and recovery alias commit together. A replay never
    // changes a prepared password or reclassifies a newly edited account.
    if (!resuming) {
      await db.execute(
        `UPDATE users SET personal_email=?, work_email=?, email=?, username=?, login_is_group_email=1
         WHERE id=? AND status IN ('PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING')
           AND LOWER(TRIM(COALESCE(work_email,'')))=? AND LOWER(TRIM(email))=?
           AND COALESCE(sso_password_override,0)=0 AND LOWER(TRIM(COALESCE(NULLIF(personal_email,''),email)))=?`,
        [personalEmail, email, email, email, user.id, normalizeEmail(user.work_email), normalizeEmail(user.email), personalEmail]
      );
    }
    const [[bound]] = await db.execute(`SELECT id FROM users WHERE id=? AND LOWER(TRIM(work_email))=?
      AND LOWER(TRIM(email))=? AND LOWER(TRIM(username))=? AND LOWER(TRIM(personal_email))=? AND login_is_group_email=1
      AND status IN ('PENDING_SETUP','PREHIRE_OPEN','PREHIRE_REVIEW','ONBOARDING') FOR UPDATE`,
      [user.id, email, email, email, personalEmail]);
    if (!bound) throw groupReviewRequired();
    await db.execute('INSERT INTO user_login_emails (user_id, email) VALUES (?, ?) ON DUPLICATE KEY UPDATE email=email', [user.id, personalEmail]);
    const [[recovery]] = await db.execute('SELECT user_id FROM user_login_emails WHERE email=? FOR UPDATE', [personalEmail]);
    if (Number(recovery?.user_id) !== Number(user.id)) throw groupReviewRequired();
    await db.commit();
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    try { if (locked) await db.execute('SELECT RELEASE_LOCK(?)', [lock]); }
    finally { db.release(); }
  }
}

const groupReviewRequired = () => Object.assign(
  new Error('This address is already in use or its ownership could not be verified. Ask People Operations to review the existing account.'),
  { status: 409, code: 'HIRE_GROUP_REVIEW_REQUIRED' }
);

/**
 * Pre-hire: create Google Group work username and verified sender (no app password yet).
 */
export async function provisionHireGroupUsername({
  user,
  agency,
  workEmail,
  displayName = null,
  staffGroupReservation = null
} = {}) {
  if (!user?.id) throw new Error('User is required');
  if (!agency) throw new Error('Agency is required');
  const existingEmail = normalizeEmail(user.work_email);
  const reservedRecovery=!!staffGroupReservation?.actorUserId && existingEmail===normalizeEmail(workEmail)
    && ![true,1,'1'].includes(user.login_is_group_email) && user.status==='ONBOARDING'
    && [true,1,'1'].includes(user.is_active) && ![true,1,'1'].includes(user.is_archived);
  if(staffGroupReservation && !reservedRecovery)throw Object.assign(new Error('Only this employee’s reserved onboarding address can be provisioned.'),{code:'USERNAME_ALREADY_SET',status:409});
  if(reservedRecovery){
    const[[actor]]=await pool.execute(`SELECT u.role,u.has_hiring_access,ua.is_active membership_active,
      EXISTS(SELECT 1 FROM user_agencies candidate WHERE candidate.user_id=? AND candidate.agency_id=? AND candidate.is_active=1) candidate_in_agency FROM users u
      LEFT JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
      WHERE u.id=? AND u.is_active=1 AND COALESCE(u.is_archived,0)=0`,[user.id,agency.id,agency.id,staffGroupReservation.actorUserId]);
    if(!actor || !Number(actor.candidate_in_agency) || (actor.role!=='super_admin' && !(Number(actor.membership_active)===1 && (['admin','support'].includes(actor.role)||Number(actor.has_hiring_access)===1))))throw Object.assign(new Error('Agency hiring access is required to provision a reserved mailbox.'),{status:403});
  }
  if (!isGroupPasswordHireMode(agency,user) && !reservedRecovery)throw new Error('Agency is not configured for group_password hire accounts');
  const resuming = existingEmail.includes('@') && existingEmail === normalizeEmail(workEmail)
    && [true, 1, '1'].includes(user.login_is_group_email);
  if (existingEmail.includes('@') && !resuming && !reservedRecovery) {
    const err = new Error('Work username is already set.');err.code='USERNAME_ALREADY_SET';err.details={workEmail:user.work_email};throw err;
  }

  const flags = parseJsonObject(agency.feature_flags);
  const domain = resolveWorkspaceDomain(flags.workspaceEmailDomain || agency.workspace_email_domain);
  const email = normalizeEmail(workEmail);
  if (!domain || email.split('@')[1] !== domain) {
    throw Object.assign(new Error('The address must use the hiring organization’s configured work domain.'), { status: 400 });
  }
  let attempt = await readGroupSetupAttempt(user.id, agency.id);
  if (attempt && attempt.email !== email) throw groupReviewRequired();
  if (!resuming) {
    const availability = await checkHireWorkEmailAvailability({ email, userId: user.id, agency, checkDirectory: !attempt });
    if (!availability.available) {
      if (availability.reason === 'taken_in_directory') throw groupReviewRequired();
      throw Object.assign(new Error('Work email is not available (' + availability.reason + ')'), { code: 'EMAIL_UNAVAILABLE', details: availability });
    }
  }
  const personalEmail = normalizeEmail(user.personal_email || user.email);
  if (!personalEmail || !personalEmail.includes('@') || personalEmail === email) {
    const err = new Error(
      'A personal email is required for password recovery before creating the group work email.'
    );
    err.code = 'PERSONAL_EMAIL_REQUIRED';
    throw err;
  }

  const name =
    String(displayName || '').trim() ||
    `${String(user.first_name || '').trim()} ${String(user.last_name || '').trim()}`.trim() ||
    email.split('@')[0];

  if (!GoogleWorkspaceDirectoryService.isConfigured()) {
    throw new Error('Google Workspace Directory is not configured for group provisioning');
  }

  const lookup = () => GoogleWorkspaceDirectoryService.getGroup({ groupEmail: email, strictNotFound: true });
  let group;
  if (resuming && !attempt) {
    // Group logins issued before setup receipts have a retained app binding.
    group = await lookup();
    if (!group || normalizeEmail(group.email) !== email) throw groupReviewRequired();
  } else {
    attempt = await beginGroupSetupAttempt(user.id, agency.id, email);
    const marker = '[PlotLine hire ' + attempt.id + ']';
    group = await lookup();
    if (!group) {
      if (resuming || attempt.complete) throw groupReviewRequired();
      try {
        group = await GoogleWorkspaceDirectoryService.createGroup({
          email, name: name.slice(0, 73), description: marker + ' Hire mailbox for ' + name.slice(0, 73),
          ...HIRE_GROUP_ACCESS_SETTINGS
        });
      } catch (error) {
        if (Number(error?.response?.status || error?.code) !== 409) throw error;
        group = await lookup();
      }
    }
    if (!group?.id || normalizeEmail(group.email) !== email || !String(group.description || '').startsWith(marker + ' ')) {
      throw groupReviewRequired();
    }
  }

  await GoogleWorkspaceDirectoryService.applyGroupAccessSettings({ groupEmail: email, ...HIRE_GROUP_ACCESS_SETTINGS });
  // addGroupMember verifies both the role and the delivery policy for these
  // application accounts. Propagate errors so the employee can resume setup.
  await GoogleWorkspaceDirectoryService.addGroupMember({ groupEmail: email, memberEmail: HIRE_GROUP_OWNER_EMAIL, role: 'OWNER' });
  await GoogleWorkspaceDirectoryService.addGroupMember({ groupEmail: email, memberEmail: HIRE_GROUP_MANAGER_EMAIL, role: 'MANAGER' });
  await bindHireGroupLogin({ user, email, personalEmail, resuming });
  const personalInbox = await ensurePersonalMailboxForAddress({
    agencyId: agency.id, userId: user.id, fromEmail: email, displayName: name
  });
  if (!personalInbox?.id) throw Object.assign(new Error('Your app inbox is still being set up. Retry email setup.'), { status: 503 });
  const sending = await ensureHireGroupSender({ email, displayName: name });
  if (attempt) await finishGroupSetupAttempt(user.id, agency.id);
  if(reservedRecovery)await pool.execute('INSERT INTO user_activity_log(action_type,user_id,agency_id,metadata) VALUES (?,?,?,?)',
    ['hire_reserved_group_provisioned',staffGroupReservation.actorUserId,agency.id,JSON.stringify({candidateUserId:user.id,email,loginActivated:false,agencyDefaultChanged:false})]);

  return {
    workEmail: email,
    groupEmail: email,
    username: email,
    groupId: group?.id || null,
    ssoPasswordOverride: resuming && hasHireGroupPasswordFinalized(user),
    passwordSet: resuming && hasHireGroupPasswordFinalized(user),
    personalEmail,
    recoveryEmail: personalEmail,
    whoCanPostMessage: 'ANYONE_CAN_POST',
    personalInboxId: personalInbox?.id || null,
    ...sending
  };
}

/**
 * End of onboarding: set lasting app password + SSO password override.
 * Requires completed onboarding prerequisites. Staff activation remains separate.
 */
export async function finalizeHireGroupPassword({ user, agency = null, password } = {}) {
  if (!user?.id) throw new Error('User is required');
  if (agency && !isGroupPasswordHireMode(agency,user)) {
    throw new Error('Agency is not configured for group_password hire accounts');
  }

  const workEmail = normalizeEmail(user.work_email);
  if (![true, 1, '1'].includes(user.login_is_group_email) || !workEmail.includes('@')) {
    const err = new Error('Work username must be chosen during pre-hire before setting a password.');
    err.code = 'USERNAME_REQUIRED';
    throw err;
  }

  if (hasHireGroupPasswordFinalized(user) && user.password_hash) {
    const err = new Error('Password is already set for this account.');
    err.code = 'PASSWORD_ALREADY_SET';
    throw err;
  }

  const personalEmail = normalizeEmail(user.personal_email);
  if (!personalEmail || !personalEmail.includes('@') || personalEmail === workEmail) {
    const err = new Error('A personal email is required for password recovery.');
    err.code = 'PERSONAL_EMAIL_REQUIRED';
    throw err;
  }

  const pwd = String(password || '');
  if (pwd.length < 8) throw new Error('Password must be at least 8 characters');

  const { assertOnboardingPasswordReady } = await import('./hirePortalWorkflow.service.js');
  if (!agency?.id) throw new Error('The onboarding organization is required.');
  await assertOnboardingPasswordReady(user.id, agency.id);

  await User.changePassword(user.id, pwd);

  try {
    await pool.execute(
      `UPDATE users
       SET sso_password_override = 1,
           login_is_group_email = 1,
           email = ?,
           username = COALESCE(NULLIF(TRIM(username), ''), ?)
       WHERE id = ?`,
      [workEmail, workEmail, user.id]
    );
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR') {
      await pool.execute(`UPDATE users SET sso_password_override = 1, email = ? WHERE id = ?`, [
        workEmail,
        user.id
      ]);
    } else {
      throw e;
    }
  }

  try {
    await pool.execute(
      `INSERT IGNORE INTO user_login_emails (user_id, email, is_primary, source)
       VALUES (?, ?, 0, 'hire_group_personal')`,
      [user.id, personalEmail]
    );
  } catch {
    /* ignore */
  }

  return {
    workEmail,
    username: workEmail,
    ssoPasswordOverride: true,
    passwordSet: true,
    personalEmail,
    recoveryEmail: personalEmail
  };
}

/**
 * @deprecated Prefer provisionHireGroupUsername + finalizeHireGroupPassword.
 * Kept for any callers that still pass password in one shot.
 */
export async function provisionHireGroupAccount({
  user,
  agency,
  workEmail,
  password,
  displayName = null
} = {}) {
  const usernameResult = await provisionHireGroupUsername({
    user,
    agency,
    workEmail,
    displayName
  });
  const refreshed = (await User.findById(user.id)) || { ...user, ...usernameResult, work_email: usernameResult.workEmail };
  const passwordResult = await finalizeHireGroupPassword({
    user: refreshed,
    agency,
    password
  });
  return { ...usernameResult, ...passwordResult };
}

export default {
  isGroupPasswordHireMode,
  hasHireGroupPasswordFinalized,
  suggestHireWorkEmails,
  checkHireWorkEmailAvailability,
  provisionHireGroupUsername,
  finalizeHireGroupPassword,
  provisionHireGroupAccount
};
