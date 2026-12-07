import { guardGmailClient } from './unifiedEmail/gmailTrafficGuard.js';
import { google } from '../utils/googleApis.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';

// Required scopes (match Admin Console DWD configuration)
export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.compose',
  // Send-as alias management for messages@ / securemessage@ (Admin DWD must include this).
  'https://www.googleapis.com/auth/gmail.settings.sharing',
  // Needed for uploading receipts to a Drive folder from the app.
  // Note: requires Google Admin Console DWD scope update to include Drive.
  'https://www.googleapis.com/auth/drive'
];

export const GOOGLE_WORKSPACE_DIRECTORY_SCOPES = [
  'https://www.googleapis.com/auth/admin.directory.user',
  // Write scopes required for hire Group provisioning (groups.insert / members.insert).
  // Replace any prior .group.readonly / .member.readonly entries in Admin Console DWD.
  'https://www.googleapis.com/auth/admin.directory.group',
  'https://www.googleapis.com/auth/admin.directory.group.member'
];

/** Optional — only used when applying allowExternalMembers via Groups Settings API. */
export const GOOGLE_WORKSPACE_GROUPS_SETTINGS_SCOPE =
  'https://www.googleapis.com/auth/apps.groups.settings';

export function parseGoogleWorkspaceServiceAccountFromEnv() {
  // Prefer base64 env (recommended), but support legacy raw JSON as fallback.
  const raw = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON;
  const b64 = process.env.GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64;
  const jsonText = raw ? raw : (b64 ? Buffer.from(b64, 'base64').toString('utf8') : null);
  if (!jsonText) return null;
  try {
    const json = JSON.parse(jsonText);
    if (!json?.client_email || !json?.private_key) return null;
    return json;
  } catch {
    return null;
  }
}

export function isGoogleUnauthorizedError(err) {
  const status = err?.code || err?.response?.status || err?.status || null;
  const msg = String(err?.message || err?.response?.data?.error?.message || '').toLowerCase();
  return status === 401 || msg.includes('unauthorized');
}

export function logGoogleUnauthorizedHint(err, { context = '' } = {}) {
  if (!isGoogleUnauthorizedError(err)) return;
  const prefix = context ? `[${context}] ` : '';
  // Requirement: log a warning suggesting Gmail scopes may not be propagated yet.
  // (This is common after updating DWD scopes in Admin Console.)
  // eslint-disable-next-line no-console
  console.warn(
    `${prefix}Google API returned Unauthorized. If Calendar works but Gmail does not, your Gmail DWD scopes may not have propagated in Google Admin Console yet.`
  );
}

export async function buildImpersonatedJwtClient({
  subjectEmail,
  scopes = GOOGLE_WORKSPACE_SCOPES
} = {}) {
  if (isPerfIsolationEnabled()) {
    perfSyntheticBlockedResult('google_workspace_jwt', subjectEmail);
    throw Object.assign(new Error('PERF_ISOLATION_BLOCKED: Google Workspace JWT auth is disabled in isolated perf mode'), { status: 503, code: 'PERF_ISOLATION_BLOCKED' });
  }
  const sa = parseGoogleWorkspaceServiceAccountFromEnv();
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error(
      'Google Workspace service account is not configured (set GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64 or GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON)'
    );
  }

  const subject = String(subjectEmail || '').trim().toLowerCase();
  if (!subject) throw new Error('Missing subject (employee email) for Google Workspace impersonation');

  const auth = new google.auth.JWT({
    email: sa.client_email,
    key: sa.private_key,
    scopes: Array.isArray(scopes) && scopes.length ? scopes : GOOGLE_WORKSPACE_SCOPES,
    subject
  });

  // Force token fetch now so failures surface early.
  await auth.authorize();
  return auth;
}

/**
 * Initialize BOTH Calendar and Gmail clients using the same authenticated JWT client.
 * This matches your requirement: one auth -> many services.
 */
export async function getWorkspaceClientsForEmployee({ subjectEmail } = {}) {
  const auth = await buildImpersonatedJwtClient({ subjectEmail });
  const calendar = google.calendar({ version: 'v3', auth });
  const gmail = guardGmailClient(google.gmail({ version: 'v1', auth }), subjectEmail);
  const drive = google.drive({ version: 'v3', auth });
  return { auth, calendar, gmail, drive };
}

