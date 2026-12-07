/**
 * Isolated Performance Testing Safety Guard (PERF_ISOLATION_MODE=1).
 * Inert in normal/production runtime unless PERF_ISOLATION_MODE === '1'.
 */

let installed = false;
let blockedOutboundAttempts = 0;
const blockedTargets = [];

export function isPerfIsolationEnabled(env = process.env) {
  return String(env.PERF_ISOLATION_MODE || '').trim() === '1';
}

export function getPerfIsolationStats() {
  return {
    enabled: isPerfIsolationEnabled(),
    blockedOutboundAttempts,
    recentBlockedTargets: blockedTargets.slice(-10)
  };
}

function recordBlocked(kind, target) {
  blockedOutboundAttempts += 1;
  if (blockedTargets.length < 25) {
    blockedTargets.push({ at: new Date().toISOString(), kind, target: String(target || '').slice(0, 160) });
  }
}

export function assertPerfEnvironmentIsolation(env = process.env) {
  if (!isPerfIsolationEnabled(env)) return { enabled: false };

  const dbHost = String(env.DB_HOST || '').toLowerCase();
  const clinHost = String(env.CLINICAL_DB_HOST || '').toLowerCase();
  const dbName = String(env.DB_NAME || '').toLowerCase();
  const clinName = String(env.CLINICAL_DB_NAME || '').toLowerCase();
  const bucket = String(env.GCS_BUCKET_NAME || env.PTONBOARDFILES || '').toLowerCase();
  const authUrl = String(env.SCHEDULING_WORKER_AUTHORITY_URL || '').toLowerCase();

  for (const [label, h] of [['DB_HOST', dbHost], ['CLINICAL_DB_HOST', clinHost]]) {
    if (h.includes('ptonboard-mysql') && !h.includes('perf-ptonboard-mysql')) {
      throw new Error(`PERF_ISOLATION_FATAL: ${label} points at production Cloud SQL (${h})`);
    }
  }
  for (const [label, n] of [['DB_NAME', dbName], ['CLINICAL_DB_NAME', clinName]]) {
    if (['onboarding_stage', 'onboarding_stage_clinical', 'onboarding_stage_v2', 'ptonboard', 'pt_launch'].includes(n) || !n.includes('perf')) {
      throw new Error(`PERF_ISOLATION_FATAL: ${label}="${n}" is not an isolated perf_* schema`);
    }
  }
  if (bucket && !bucket.includes('perf')) {
    throw new Error(`PERF_ISOLATION_FATAL: Storage bucket "${bucket}" is not an isolated perf bucket`);
  }
  if (authUrl && !authUrl.includes('perf-onboarding-backend') && !authUrl.includes('127.0.0.1') && !authUrl.includes('localhost')) {
    throw new Error(`PERF_ISOLATION_FATAL: SCHEDULING_WORKER_AUTHORITY_URL "${authUrl}" cannot target non-perf host`);
  }
  for (const key of ['GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64', 'WORKSPACE_EMAIL_RELAY_URL', 'NOTIFYRE_API_TOKEN', 'VONAGE_API_KEY', 'TWILIO_ACCOUNT_SID', 'CLAIM_MD_ACCOUNT_KEY', 'STRIPE_SECRET_KEY', 'GEMINI_API_KEY']) {
    if (String(env[key] || '').trim()) {
      throw new Error(`PERF_ISOLATION_FATAL: External credential/endpoint ${key} must be unset when PERF_ISOLATION_MODE=1`);
    }
  }
  return { enabled: true, dbName, clinName };
}

export function installPerfOutboundNetworkGuard(env = process.env) {
  if (!isPerfIsolationEnabled(env) || installed) return;
  installed = true;
  assertPerfEnvironmentIsolation(env);

  const originalFetch = globalThis.fetch?.bind(globalThis);
  if (typeof originalFetch === 'function') {
    globalThis.fetch = async function perfIsolatedFetch(input, init) {
      const rawUrl = typeof input === 'string' ? input : input?.url || '';
      let parsed = null;
      try {
        parsed = new URL(rawUrl, 'http://127.0.0.1');
      } catch {
        parsed = null;
      }
      const host = String(parsed?.hostname || '').toLowerCase();
      const allowedLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
      const allowedOwnPerfCloudRun = host.startsWith('perf-onboarding-') && host.endsWith('.run.app');
      if (!allowedLoopback && !allowedOwnPerfCloudRun) {
        recordBlocked('fetch', `${parsed?.origin || rawUrl}${parsed?.pathname || ''}`);
        const err = new Error(`PERF_ISOLATION_BLOCKED: outbound fetch to ${host || 'unknown'} is blocked`);
        err.code = 'PERF_ISOLATION_BLOCKED';
        err.status = 503;
        throw err;
      }
      return originalFetch(input, init);
    };
  }
}

export function perfSyntheticBlockedResult(serviceName, target = 'synthetic') {
  recordBlocked(serviceName, target);
  return {
    isolatedStub: true,
    perfIsolationBlocked: true,
    service: serviceName,
    id: `perf-stub-${serviceName}-${Date.now()}`,
    status: 'isolated_no_external_send'
  };
}
