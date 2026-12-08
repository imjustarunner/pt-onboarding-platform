import { guardGmailClient } from './gmailTrafficGuard.js';
import { resolveAppEmailTransport } from './transportMailbox.js';
import { google } from '../../utils/googleApis.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../../utils/perfIsolation.js';
import {
  buildImpersonatedJwtClient,
  GOOGLE_WORKSPACE_SCOPES,
  parseGoogleWorkspaceServiceAccountFromEnv
} from '../googleWorkspaceAuth.service.js';

let cached = null;

export function getImpersonatedUser() {
  return resolveAppEmailTransport();
}

export async function getGmailClient() {
  if (isPerfIsolationEnabled()) {
    perfSyntheticBlockedResult('gmail_client', 'getGmailClient');
    throw Object.assign(new Error('PERF_ISOLATION_BLOCKED: Gmail client is disabled in isolated perf mode'), { status: 503, code: 'PERF_ISOLATION_BLOCKED' });
  }
  const impersonate = getImpersonatedUser();
  const sa = parseGoogleWorkspaceServiceAccountFromEnv();
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error('GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64 is not configured');
  }

  const cacheKey = `${sa.client_email}::${impersonate}::GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64`;
  if (cached?.cacheKey === cacheKey) return cached.gmail;

  // Domain-wide delegation via JWT (impersonation)
  // NOTE: We include your required Gmail scopes (readonly/send/compose) and add gmail.modify
  // because this module applies labels and marks messages.
  const auth = await buildImpersonatedJwtClient({
    subjectEmail: impersonate,
    scopes: [...GOOGLE_WORKSPACE_SCOPES, 'https://www.googleapis.com/auth/gmail.modify']
  });

  const gmail = guardGmailClient(google.gmail({ version: 'v1', auth }),impersonate);
  cached = { cacheKey, gmail };
  return gmail;
}
