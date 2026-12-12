import { jobConfiguration } from '../backend/src/utils/cloudRunJobEnvironment.js';
export { jobSourceEnvironment } from '../backend/src/utils/cloudRunJobEnvironment.js';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Include opaque bundles and historical keys that a suffix-only scan misses.
const referenceOnly = /(?:PASSWORD|SECRET(?:_KEY)?|PRIVATE_KEY|ACCESS_TOKEN|AUTH_TOKEN|API_TOKEN|_TOKEN|PRIVATE_KEY_BASE64|OAUTH_CLIENT_JSON|API_KEY|ACCOUNT_KEY|ENCRYPTION_KEY_BASE64|KEYS_JSON|SERVICE_ACCOUNT_JSON(?:_BASE64)?|HMAC_KEY_BASE64|ADMIN_ACTIONS_TOKEN|GCP_SA_KEY|DATABASE_URL|_DSN)$/;
export function needsSecretReference(name) {
  return name !== 'GEMINI_FORCE_API_KEY' && referenceOnly.test(name);
}
// New plain deployment settings need an explicit review before they can enter argv.
export const allowedBackendUpdates = new Set(`
ADK_AGENT_URL APP_BUILD_ID AUDIT_LOG_COLD_STORAGE_BATCH_SIZE AUDIT_LOG_COLD_STORAGE_ENABLED AUDIT_LOG_COLD_STORAGE_PREFIX
AUDIT_LOG_DELETE_AFTER_EXPORT AUDIT_LOG_HOT_DAYS AURICWELL_APPOINTMENT_EMAIL_FROM BACKEND_PUBLIC_URL CLIENT_TOTALS_HYGIENE_ENABLED
CLINICAL_AI_PRIVACY_APPROVED CLINICAL_AUDIO_BUCKET CLINICAL_DB_CONNECTION_LIMIT CLINICAL_DB_HOST CLINICAL_DB_MAX_PREPARED_STATEMENTS
CLINICAL_DB_NAME CLINICAL_DB_PORT CLINICAL_DB_USER CLINICAL_DIRECTOR_ADK_APP_NAME CLINICAL_DIRECTOR_AGENT_URL
CLINICAL_KB_BUCKET CLINICAL_KB_PREFIX CODEX_ASSISTANT_MAIL_ALIASES CONVERSA_EMAIL_PROJECTION_WORKER CORS_ORIGIN
DATA_STORE_ID DB_CONNECTION_LIMIT DB_HOST DB_MAX_PREPARED_STATEMENTS DB_NAME
DB_PORT DB_USER DEMO_MODE_ENABLED DEMO_MODE_FAKE_AGENCY_IDS DEMO_MODE_USER_ALLOWLIST
DOCUMENTS_KMS_KEY EMAIL_AI_STATUS_DRAFTS_ENABLED EMAIL_SENDING_MODE EXPENSE_RECEIPTS_DRIVE_FOLDER_ID FRONTEND_URL
GCS_BUCKET_NAME GCS_PROJECT_ID GEMINI_FORCE_API_KEY GEMINI_MODEL GMAIL_IMPERSONATE_USER
GOOGLE_OAUTH_ALLOWED_REDIRECT_HOSTS GOOGLE_OAUTH_CLIENT_ID GOOGLE_OAUTH_REDIRECT_URI GOOGLE_WORKSPACE_DEFAULT_FROM GOOGLE_WORKSPACE_DIRECTORY_IMPERSONATE_USER
GOOGLE_WORKSPACE_DRIVE_IMPERSONATE_USER GOOGLE_WORKSPACE_FROM_ADDRESS GOOGLE_WORKSPACE_FROM_NAME GOOGLE_WORKSPACE_IMPERSONATE_USER GOOGLE_WORKSPACE_REPLY_TO
JWT_EXPIRES_IN META_APP_ID META_INSTAGRAM_REDIRECT_URI NODE_ENV NODE_OPTIONS
PROJECT_ID PTONBOARDFILES QBO_VENDOR_DISPLAY_NAME QUICKBOOKS_CLIENT_ID QUICKBOOKS_ENV
QUICKBOOKS_REDIRECT_URI RECAPTCHA_ENTERPRISE_PROJECT_ID RECAPTCHA_ENTERPRISE_USE_ADC RECAPTCHA_MIN_SCORE RECAPTCHA_MIN_SCORE_INTAKE
RECAPTCHA_REQUIRED_FOR_ALL RECAPTCHA_REQUIRED_ORG_NAMES RECAPTCHA_SITE_KEY RECAPTCHA_SITE_KEY_INTAKE REFERRAL_KMS_KEY
SCHEDULING_WORKER_AUTHORITY_URL SCHOOL_CLOSURE_NOTICES_ENABLED SMS_VOICE_RETENTION_DAYS STORAGE_TYPE STRAVA_CLIENT_ID
STRAVA_REDIRECT_URI STRIPE_CONNECT_REFRESH_URL STRIPE_CONNECT_RETURN_URL STRIPE_PUBLISHABLE_KEY TWILIO_ACCOUNT_SID
TWILIO_API_KEY_SID TWILIO_BROADCAST_FROM TWILIO_CALL_MINUTES_ALERT_THRESHOLD TWILIO_DEFAULT_FROM TWILIO_NOTIFICATIONS_FROM
TWILIO_SMS_ALERT_THRESHOLD TWILIO_SMS_WEBHOOK_URL TWILIO_VALIDATE_SIGNATURE TWILIO_VIDEO_TOKEN_FUNCTION_URL TWILIO_VIDEO_WEBHOOK_URL
TWILIO_VOICE_WEBHOOK_URL VAPID_PUBLIC_KEY VERTEX_AGENT_ENGINE_ID VERTEX_AI_AGENT_MODEL VERTEX_AI_AGENT_TIMEOUT_MS
VERTEX_AI_LOCATION VERTEX_AI_MODEL VERTEX_AI_RESEARCH_MAX_OUTPUT_TOKENS VERTEX_AI_RESEARCH_MODEL VERTEX_AI_RESEARCH_TIMEOUT_MS
VERTEX_AI_RESUME_MODEL VERTEX_AUTH_SOURCE VONAGE_APPLICATION_ID VONAGE_DEFAULT_FROM VONAGE_FROM
VONAGE_SMS_WEBHOOK_URL VONAGE_VALIDATE_SIGNATURE WORKSPACE_EMAIL_RELAY_DOMAINS
`.trim().split(/\s+/));

export function validateJobBindings(entries) {
  validateBindings(entries, ['DB_PASSWORD', 'CLINICAL_DB_PASSWORD']);
  if (entries.some(entry => !entry.valueFrom?.secretKeyRef && !jobConfiguration.has(entry.name))) {
    throw new Error('Unreviewed job configuration');
  }
}
export function validateBindings(entries, required = []) {
  if (!Array.isArray(entries) || entries.length === 0) throw new Error('Missing runtime binding inventory');
  const seen = new Set();
  const refs = [];
  for (const entry of entries) {
    const name = entry?.name;
    if (typeof name !== 'string' || !/^[A-Z_][A-Z0-9_]*$/.test(name) || seen.has(name)) throw new Error('Invalid runtime binding inventory');
    seen.add(name);
    const ref = entry.valueFrom?.secretKeyRef;
    if (ref) {
      if (typeof ref.name !== 'string' || !ref.name || !/^[1-9][0-9]*$/.test(ref.key) || Object.hasOwn(entry, 'value')) {
        throw new Error(`Pinned secret reference required for ${name}`);
      }
      refs.push(name);
    } else if (needsSecretReference(name)) {
      throw new Error(`Secret Manager migration required for ${name}`);
    }
  }
  for (const name of required) if (!refs.includes(name)) throw new Error(`Required secret binding missing for ${name}`);
  return refs;
}

export function serviceBindings(service, region) {
  const path = 'spec.template.spec.containers.env';
  const rows = JSON.parse(execFileSync('gcloud', ['run', 'services', 'describe', service,
    '--region=' + region, '--flatten=spec.template.spec.containers[].env[]',
    '--format=json(' + path + '.name,' + path + '.valueFrom.secretKeyRef)'], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true', CLOUDSDK_CORE_LOG_HTTP: 'false' }
  }));
  return rows.map(row => row.spec.template.spec.containers.env);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const entries = serviceBindings(process.env.SERVICE_NAME, process.env.REGION);
    const required = ['DB_PASSWORD', 'CLINICAL_DB_PASSWORD', 'MFA_ENCRYPTION_KEY_BASE64',
      'CLIENT_CHAT_ENCRYPTION_KEY_BASE64', 'INTAKE_RESPONSES_ENCRYPTION_KEY_BASE64',
      'BILLING_ENCRYPTION_KEY_BASE64', 'FAMILY_BILLING_ENCRYPTION_KEY_BASE64'];
    process.stdout.write(JSON.stringify(validateBindings(entries, required)));
  } catch (error) {
    // Subprocess and JSON parser errors may contain output. Only allow our name-only diagnostics.
    console.error(/^(Pinned secret reference required|Secret Manager migration required|Required secret binding missing) for [A-Z_0-9]+$/.test(error.message)
      ? error.message : 'Could not verify Cloud Run binding metadata');
    process.exitCode = 1;
  }
}
