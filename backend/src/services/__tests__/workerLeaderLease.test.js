import { describe, expect, it, vi } from 'vitest';
import {
  acquireOrRenewWorkerLeaderLease,
  createWorkerLeaderCoordinator,
  releaseWorkerLeaderLease
} from '../workerLeaderLease.service.js';
import {
  createServerBackgroundTickGuard,
  parseWorkerRole,
  shouldStartServerBackgroundJobs,
  shouldUseWorkerLeaderLease
} from '../serverBackgroundJobsPolicy.js';

const prodEnv = {
  NODE_ENV: 'production',
  K_SERVICE: 'onboarding-backend',
  K_REVISION: 'onboarding-backend-001',
  APP_BUILD_ID: 'build-1'
};

function createFakeLeaseDb({ nowMs = 1_000_000 } = {}) {
  let row = null;
  let currentNow = nowMs;
  const execute = vi.fn(async (sql, params = []) => {
    const q = String(sql);
    if (q.includes('CREATE TABLE IF NOT EXISTS worker_leader_leases')) {
      return [[], []];
    }
    if (q.includes('INSERT IGNORE INTO worker_leader_leases')) {
      const [leaseKey, ownerId, revision, ttl] = params;
      if (!row || row.lease_key !== leaseKey) {
        row = {
          lease_key: leaseKey,
          owner_id: ownerId,
          revision,
          acquired_at: currentNow,
          lease_expires_at: currentNow + Number(ttl) * 1000
        };
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 0 }, []];
    }
    if (q.includes('UPDATE worker_leader_leases')) {
      const [ownerId, revision, ttl, nextOwnerId, leaseKey, checkOwnerId] = params;
      if (row && row.lease_key === leaseKey && (row.owner_id === checkOwnerId || row.lease_expires_at < currentNow)) {
        row = {
          ...row,
          acquired_at: row.owner_id === ownerId ? row.acquired_at : currentNow,
          revision,
          lease_expires_at: currentNow + Number(ttl) * 1000,
          owner_id: nextOwnerId
        };
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 0 }, []];
    }
    if (q.includes('SELECT owner_id, revision, lease_expires_at')) {
      const [leaseKey] = params;
      return [row && row.lease_key === leaseKey ? [{ ...row }] : [], []];
    }
    if (q.includes('DELETE FROM worker_leader_leases')) {
      const [leaseKey, ownerId] = params;
      if (row && row.lease_key === leaseKey && row.owner_id === ownerId) {
        row = null;
        return [{ affectedRows: 1 }, []];
      }
      return [{ affectedRows: 0 }, []];
    }
    throw new Error(`Unexpected SQL: ${q}`);
  });
  return {
    execute,
    advanceMs: (ms) => { currentNow += ms; },
    getRow: () => row
  };
}

describe('worker roles and leader lease coordination', () => {
  it('parses WORKER_ROLE and DISABLE_BACKGROUND_WORKERS cleanly', () => {
    expect(parseWorkerRole(prodEnv)).toBe('all');
    expect(parseWorkerRole({ ...prodEnv, WORKER_ROLE: 'web' })).toBe('web');
    expect(parseWorkerRole({ ...prodEnv, WORKER_ROLE: 'worker' })).toBe('worker');
    expect(parseWorkerRole({ ...prodEnv, DISABLE_BACKGROUND_WORKERS: '1' })).toBe('web');
    expect(parseWorkerRole({ ...prodEnv, WORKER_ROLE: 'worker', DISABLE_BACKGROUND_WORKERS: 'true' })).toBe('web');

    expect(shouldStartServerBackgroundJobs(prodEnv)).toBe(true);
    expect(shouldStartServerBackgroundJobs({ ...prodEnv, WORKER_ROLE: 'web' })).toBe(false);
    expect(shouldStartServerBackgroundJobs({ ...prodEnv, DISABLE_BACKGROUND_WORKERS: '1' })).toBe(false);
    expect(shouldStartServerBackgroundJobs({ ...prodEnv, WORKER_ROLE: 'worker' })).toBe(true);
    expect(shouldUseWorkerLeaderLease(prodEnv)).toBe(true);
    expect(shouldUseWorkerLeaderLease({ ...prodEnv, WORKER_LEADER_ELECTION_ENABLED: 'false' })).toBe(false);
  });

  it('allows only one replica to hold the lease until released or expired', async () => {
    const db = createFakeLeaseDb();

    const r1 = await acquireOrRenewWorkerLeaderLease({ db, ownerId: 'replica-1', revision: 'rev-1', ttlSeconds: 45 });
    const r2 = await acquireOrRenewWorkerLeaderLease({ db, ownerId: 'replica-2', revision: 'rev-1', ttlSeconds: 45 });
    expect(r1.isLeader).toBe(true);
    expect(r2.isLeader).toBe(false);
    expect(r2.ownerId).toBe('replica-1');

    // Before expiry, replica-1 renews cleanly and replica-2 remains standby.
    db.advanceMs(20_000);
    const r1Renew = await acquireOrRenewWorkerLeaderLease({ db, ownerId: 'replica-1', revision: 'rev-1', ttlSeconds: 45 });
    const r2Retry = await acquireOrRenewWorkerLeaderLease({ db, ownerId: 'replica-2', revision: 'rev-1', ttlSeconds: 45 });
    expect(r1Renew.isLeader).toBe(true);
    expect(r2Retry.isLeader).toBe(false);

    // After lease expires without renewal, replica-2 takes over.
    db.advanceMs(50_000);
    const r2Takeover = await acquireOrRenewWorkerLeaderLease({ db, ownerId: 'replica-2', revision: 'rev-1', ttlSeconds: 45 });
    expect(r2Takeover.isLeader).toBe(true);
    expect(r2Takeover.ownerId).toBe('replica-2');

    // Releasing by replica-1 does not evict replica-2.
    expect(await releaseWorkerLeaderLease({ db, ownerId: 'replica-1' })).toBe(false);
    expect(await releaseWorkerLeaderLease({ db, ownerId: 'replica-2' })).toBe(true);
    expect(db.getRow()).toBeNull();
  });

  it('triggers onAcquire once for leader and releases lease cleanly on stop', async () => {
    const db = createFakeLeaseDb();
    let timerId = 0;
    const cleared = [];
    const onAcquire1 = vi.fn();
    const onLose1 = vi.fn();
    const onAcquire2 = vi.fn();

    const c1 = createWorkerLeaderCoordinator({
      db,
      env: prodEnv,
      ownerId: 'pod-a',
      onAcquire: onAcquire1,
      onLose: onLose1,
      setIntervalFn: () => ({ id: ++timerId, unref: () => {} }),
      clearIntervalFn: (h) => cleared.push(h.id)
    });
    const c2 = createWorkerLeaderCoordinator({
      db,
      env: prodEnv,
      ownerId: 'pod-b',
      onAcquire: onAcquire2,
      setIntervalFn: () => ({ id: ++timerId, unref: () => {} }),
      clearIntervalFn: (h) => cleared.push(h.id)
    });

    expect(await c1.start()).toBe(true);
    expect(await c2.start()).toBe(false);
    expect(onAcquire1).toHaveBeenCalledTimes(1);
    expect(onAcquire2).not.toHaveBeenCalled();
    expect(c1.isLeader()).toBe(true);
    expect(c2.isLeader()).toBe(false);

    // Stopping pod-a frees the lease immediately for pod-b.
    await c1.stop();
    expect(c1.isLeader()).toBe(false);
    expect(onLose1).toHaveBeenCalledTimes(1);
    expect(await c2.tick()).toBe(true);
    expect(onAcquire2).toHaveBeenCalledTimes(1);
    expect(c2.isLeader()).toBe(true);

    await c2.stop();
    expect(cleared).toEqual([1, 2]);
  });

  it('gates createServerBackgroundTickGuard on both leader ownership and revision authority', async () => {
    let leader = false;
    const guard = createServerBackgroundTickGuard({
      env: prodEnv,
      canRunCurrentRevision: async () => true,
      canHoldLeader: () => leader
    });
    expect(await guard()).toBe(false);
    leader = true;
    expect(await guard()).toBe(true);
  });
});
