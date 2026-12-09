import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setActivePinia, createPinia } from 'pinia';
import { effectScope, nextTick } from 'vue';
import { useSessionLockStore } from '../../store/sessionLock';
import { useSessionPolling } from '../../composables/useSessionPolling';
import { useGuardianStore } from '../../store/guardian';
import { useAuthStore } from '../../store/auth';

describe('Performance Round 4 — Session Polling, Guardian Handoff & Auth Verification', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    sessionStorage.clear();
  });

  it('useSessionPolling does not re-fire mount reads when initial bootVerifying unlocks cleanly, but DOES fire on real lock/warning/failure recovery', async () => {
    const lock = useSessionLockStore();
    const onResume = vi.fn();
    const scope = effectScope();
    scope.run(() => {
      useSessionPolling(onResume);
    });

    // Simulate startup boot verification (fail-closed lock while /auth/session-lock-config is in flight)
    lock.bootVerifying = true;
    lock.lock();
    expect(lock.isLocked).toBe(true);

    const flush = async () => {
      await Promise.resolve();
      await nextTick();
      await new Promise((r) => setTimeout(r, 5));
    };

    // Server confirms session is active -> unlock while bootVerifying is still true, then clear bootVerifying
    lock.unlock();
    lock.bootVerifying = false;
    await flush();
    expect(onResume).toHaveBeenCalledTimes(0);

    // Now simulate a REAL idle/PIN lock after boot verification has completed
    lock.lock();
    lock.unlock();
    await flush();
    expect(onResume).toHaveBeenCalledTimes(1);

    // Simulate warning recovery
    lock.warningActive = true;
    lock.warningActive = false;
    await flush();
    expect(onResume).toHaveBeenCalledTimes(2);

    // Simulate verificationFailed recovery
    lock.verificationFailed = true;
    lock.verificationFailed = false;
    await flush();
    expect(onResume).toHaveBeenCalledTimes(3);

    // Simulate explicit pt:session-resumed event
    window.dispatchEvent(new Event('pt:session-resumed'));
    await flush();
    expect(onResume).toHaveBeenCalledTimes(4);

    scope.stop();
  });

  it('guardianStore login overview handoff is strictly bound to userId + sessionId, one-time use, and TTL-limited', () => {
    const store = useGuardianStore();
    const payload = { children: [{ client_id: 501 }], programs: [{ id: 10 }] };

    // Wrong user must NEVER consume another user's cached overview
    store.seedLoginOverview(payload, 101, 'sess-a');
    expect(store.consumeLoginOverview(999, 'sess-a')).toBeNull();
    // Consuming clears cache even on mismatch
    expect(store.consumeLoginOverview(101, 'sess-a')).toBeNull();

    // Wrong session must NEVER consume a prior session's cached overview
    store.seedLoginOverview(payload, 101, 'sess-a');
    expect(store.consumeLoginOverview(101, 'sess-b')).toBeNull();

    // Matching user + session consumes exactly once
    store.seedLoginOverview(payload, 101, 'sess-a');
    expect(store.consumeLoginOverview(101, 'sess-a')).toEqual(payload);
    expect(store.consumeLoginOverview(101, 'sess-a')).toBeNull();

    // Expired entry is rejected
    store.seedLoginOverview(payload, 101, 'sess-a');
    expect(store.consumeLoginOverview(101, 'sess-a', -1)).toBeNull();
  });

  it('authStore.markStartupVerified tracks recent verification per user and clears on clearAuth', () => {
    const auth = useAuthStore();
    auth.setAuth(null, { id: 101, email: 'parent@example.test', role: 'client_guardian' }, 'sess-1');
    expect(auth.isRecentlyVerified()).toBe(false);

    auth.markStartupVerified({ id: 101, email: 'parent@example.test', role: 'client_guardian', capabilities: { foo: true } });
    expect(auth.isRecentlyVerified()).toBe(true);
    expect(auth.user?.capabilities?.foo).toBe(true);

    // Switching account or logging out immediately invalidates recent verification
    auth.clearAuth();
    expect(auth.isRecentlyVerified()).toBe(false);
  });
});
