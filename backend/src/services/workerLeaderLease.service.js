import crypto from 'crypto';
import pool from '../config/database.js';

const DEFAULT_LEASE_KEY = 'global_background_workers';
const DEFAULT_TTL_SECONDS = 45;
const DEFAULT_RENEW_INTERVAL_MS = 15_000;

let leaseTableEnsured = false;
let leaseTablePromise = null;
let globalCoordinator = null;

export function buildWorkerOwnerId(env = process.env) {
  const service = String(env.K_SERVICE || 'local').trim() || 'local';
  const revision = String(env.K_REVISION || 'dev').trim() || 'dev';
  return `${service}:${revision}:${process.pid}:${crypto.randomUUID().slice(0, 8)}`;
}

export async function ensureWorkerLeaderLeaseTable(db = pool) {
  if (db === pool && leaseTableEnsured) return;
  if (db === pool && leaseTablePromise) return leaseTablePromise;
  const run = async () => {
    await db.execute(
      `CREATE TABLE IF NOT EXISTS worker_leader_leases (
        lease_key VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL PRIMARY KEY,
        owner_id VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
        revision VARCHAR(191) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
        lease_expires_at DATETIME(3) NOT NULL,
        acquired_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        INDEX idx_worker_leader_expires (lease_expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
    );
    if (db === pool) leaseTableEnsured = true;
  };
  if (db !== pool) return run();
  leaseTablePromise = run().finally(() => {
    if (!leaseTableEnsured) leaseTablePromise = null;
  });
  return leaseTablePromise;
}

export async function acquireOrRenewWorkerLeaderLease({
  db = pool,
  leaseKey = DEFAULT_LEASE_KEY,
  ownerId,
  revision = null,
  ttlSeconds = DEFAULT_TTL_SECONDS
} = {}) {
  if (!ownerId) throw new Error('ownerId is required');
  const ttl = Math.max(5, Number.parseInt(String(ttlSeconds || DEFAULT_TTL_SECONDS), 10) || DEFAULT_TTL_SECONDS);
  await ensureWorkerLeaderLeaseTable(db);

  await db.execute(
    `INSERT IGNORE INTO worker_leader_leases (lease_key, owner_id, revision, lease_expires_at, acquired_at)
     VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND), UTC_TIMESTAMP(3))`,
    [leaseKey, ownerId, revision, ttl]
  );

  await db.execute(
    `UPDATE worker_leader_leases
     SET acquired_at = CASE WHEN owner_id = ? THEN acquired_at ELSE UTC_TIMESTAMP(3) END,
         revision = ?,
         lease_expires_at = DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND),
         owner_id = ?
     WHERE lease_key = ?
       AND (owner_id = ? OR lease_expires_at < UTC_TIMESTAMP(3))`,
    [ownerId, revision, ttl, ownerId, leaseKey, ownerId]
  );

  const [rows] = await db.execute(
    `SELECT owner_id, revision, lease_expires_at, acquired_at
     FROM worker_leader_leases
     WHERE lease_key = ?
     LIMIT 1`,
    [leaseKey]
  );
  const row = Array.isArray(rows) ? rows[0] : null;
  return {
    isLeader: Boolean(row && row.owner_id === ownerId),
    leaseKey,
    ownerId: row?.owner_id || null,
    revision: row?.revision || null,
    expiresAt: row?.lease_expires_at || null,
    acquiredAt: row?.acquired_at || null
  };
}

export async function releaseWorkerLeaderLease({
  db = pool,
  leaseKey = DEFAULT_LEASE_KEY,
  ownerId
} = {}) {
  if (!ownerId) return false;
  try {
    const [result] = await db.execute(
      `DELETE FROM worker_leader_leases WHERE lease_key = ? AND owner_id = ?`,
      [leaseKey, ownerId]
    );
    return Number(result?.affectedRows || 0) > 0;
  } catch (err) {
    if (err?.code === 'ER_NO_SUCH_TABLE') return false;
    throw err;
  }
}

export function createWorkerLeaderCoordinator({
  db = pool,
  env = process.env,
  leaseKey = DEFAULT_LEASE_KEY,
  ownerId = buildWorkerOwnerId(env),
  revision = env.K_REVISION || null,
  ttlSeconds = Number.parseInt(String(env.WORKER_LEADER_LEASE_TTL_SECONDS || DEFAULT_TTL_SECONDS), 10) || DEFAULT_TTL_SECONDS,
  renewIntervalMs = Number.parseInt(String(env.WORKER_LEADER_RENEW_INTERVAL_MS || DEFAULT_RENEW_INTERVAL_MS), 10) || DEFAULT_RENEW_INTERVAL_MS,
  onAcquire = null,
  onLose = null,
  warn = console.warn,
  setIntervalFn = globalThis.setInterval,
  clearIntervalFn = globalThis.clearInterval
} = {}) {
  let leader = false;
  let stopped = false;
  let started = false;
  let timer = null;
  let inflight = null;
  let lastRenewedAt = null;
  let lastError = null;
  let activeHolderId = null;
  let registeredTimerCount = 0;

  const setLeader = async (nextLeader, holderId = null) => {
    activeHolderId = holderId;
    const prev = leader;
    leader = Boolean(nextLeader);
    if (!prev && leader && !stopped) {
      if (typeof onAcquire === 'function') await onAcquire({ ownerId, leaseKey });
    } else if (prev && !leader) {
      if (typeof onLose === 'function') await onLose({ ownerId, leaseKey, holderId });
    }
  };

  const tick = async () => {
    if (stopped) return false;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const res = await acquireOrRenewWorkerLeaderLease({
          db,
          leaseKey,
          ownerId,
          revision,
          ttlSeconds
        });
        lastError = null;
        if (res.isLeader) lastRenewedAt = new Date().toISOString();
        await setLeader(res.isLeader, res.ownerId);
        return leader;
      } catch (err) {
        lastError = err?.code || err?.message || 'lease_error';
        warn('[worker-leader] Lease renewal failed; pausing leader status:', lastError);
        await setLeader(false, activeHolderId);
        return false;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  };

  const start = async () => {
    if (started || stopped) return leader;
    started = true;
    const acquired = await tick();
    if (!stopped) {
      const interval = Math.max(2000, renewIntervalMs);
      timer = setIntervalFn(() => {
        void tick();
      }, interval);
      if (typeof timer?.unref === 'function') timer.unref();
    }
    return acquired;
  };

  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (timer) {
      clearIntervalFn(timer);
      timer = null;
    }
    if (inflight) {
      try { await inflight; } catch { /* ignore */ }
    }
    const wasLeader = leader;
    leader = false;
    if (wasLeader && typeof onLose === 'function') {
      try { await onLose({ ownerId, leaseKey, reason: 'shutdown' }); } catch { /* ignore */ }
    }
    try {
      await releaseWorkerLeaderLease({ db, leaseKey, ownerId });
    } catch (err) {
      warn('[worker-leader] Lease release skipped:', err?.code || err?.message || 'release_failed');
    }
  };

  return {
    ownerId,
    leaseKey,
    tick,
    start,
    stop,
    isLeader: () => leader && !stopped,
    setRegisteredTimerCount: (n) => { registeredTimerCount = Number(n) || 0; },
    status: () => ({
      leaseKey,
      ownerId,
      revision,
      isLeader: leader && !stopped,
      started,
      stopped,
      activeHolderId,
      lastRenewedAt,
      lastError,
      registeredTimerCount
    })
  };
}

export function registerGlobalWorkerCoordinator(coordinator) {
  globalCoordinator = coordinator;
  return coordinator;
}

export function clearGlobalWorkerCoordinator() {
  globalCoordinator = null;
}

export function isGlobalWorkerLeader() {
  if (!globalCoordinator) return true;
  return globalCoordinator.isLeader();
}

export async function releaseGlobalWorkerLeaderLease() {
  if (!globalCoordinator) return;
  await globalCoordinator.stop();
}

export function getGlobalWorkerLeaderSnapshot() {
  if (!globalCoordinator) {
    return {
      coordinated: false,
      isLeader: null,
      workerRole: String(process.env.WORKER_ROLE || 'all').trim().toLowerCase() || 'all'
    };
  }
  return {
    coordinated: true,
    workerRole: String(process.env.WORKER_ROLE || 'all').trim().toLowerCase() || 'all',
    ...globalCoordinator.status()
  };
}
