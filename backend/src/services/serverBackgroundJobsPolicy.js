import { createSchedulingWorkerGate } from './schedulingWorkerGate.js';
import { isPerfIsolationEnabled } from '../utils/perfIsolation.js';
import { isGlobalWorkerLeader } from './workerLeaderLease.service.js';

export function parseWorkerRole(env = process.env) {
  const disableFlag = String(env.DISABLE_BACKGROUND_WORKERS || '').trim().toLowerCase();
  if (disableFlag === '1' || disableFlag === 'true') return 'web';
  if (isPerfIsolationEnabled(env) && String(env.PERF_DISABLE_BG_WORKERS || '').trim() === '1') {
    return 'web';
  }
  const role = String(env.WORKER_ROLE || 'all').trim().toLowerCase();
  if (role === 'web' || role === 'worker' || role === 'all') return role;
  return 'all';
}

export function shouldUseWorkerLeaderLease(env = process.env) {
  if (!shouldStartServerBackgroundJobs(env)) return false;
  return String(env.WORKER_LEADER_ELECTION_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}

// The API can run locally against a shared database for explicit requests. It
// must never silently become a second dispatcher for that database's jobs.
export function shouldStartServerBackgroundJobs(env = process.env) {
  if (parseWorkerRole(env) === 'web') return false;
  return env.NODE_ENV === 'production'
    && ['K_SERVICE', 'K_REVISION', 'APP_BUILD_ID'].every(key => String(env[key] || '').trim());
}

export function createServerBackgroundTickGuard({
  env = process.env,
  canRunCurrentRevision = createSchedulingWorkerGate({ env, requireRevisionMatch: true }),
  canHoldLeader = () => isGlobalWorkerLeader()
} = {}) {
  return async () => shouldStartServerBackgroundJobs(env) && Boolean(canHoldLeader()) && await canRunCurrentRevision();
}

export const canRunServerBackgroundTick = createServerBackgroundTickGuard();
