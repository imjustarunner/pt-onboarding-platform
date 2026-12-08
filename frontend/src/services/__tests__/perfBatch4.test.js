import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import AuricwellBillingSummary from '../../components/dashboard/AuricwellBillingSummary.vue';
import { useAuthStore } from '../../store/auth';
import api from '../api';
import { createSharedReadAdapter } from '../sharedReads';

vi.mock('../api', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: {} }) }
}));

describe('Batch 4 frontend performance and 403 elimination regressions', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('does not request medical-billing summary when billingEnabled prop is false or agency flag is disabled', async () => {
    const auth = useAuthStore();
    auth.user = {
      id: 24,
      role: 'super_admin',
      agencies: [{ id: 13, feature_flags: { medicalBillingEnabled: false } }]
    };

    mount(AuricwellBillingSummary, { props: { agencyId: 13, billingEnabled: false } });
    await flushPromises();
    expect(api.get).not.toHaveBeenCalled();

    // Even if billingEnabled prop is omitted, auth.user.agencies feature_flags prevents a 403 probe.
    mount(AuricwellBillingSummary, { props: { agencyId: 13 } });
    await flushPromises();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('coalesces concurrent bootstrap/navigation reads expanded in sharedReads', async () => {
    const urls = [
      '/provider-year-update/me/status',
      '/auth/session-lock-config',
      '/users/me',
      '/notifications/counts',
      '/communications/unread-summary',
      '/communications/inboxes',
      '/availability/admin/skill-builders/options',
      '/tutoring-workspace/context',
      '/billing/13/addons'
    ];
    for (const url of urls) {
      let finish;
      const network = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
      const adapter = createSharedReadAdapter(network, (c) => c.url);
      const a = adapter({ method: 'get', url, headers: { Authorization: 't1' } });
      const b = adapter({ method: 'get', url, headers: { Authorization: 't1' } });
      await Promise.resolve();
      expect(network).toHaveBeenCalledTimes(1);
      finish({ data: { ok: true, url }, status: 200 });
      const [ra, rb] = await Promise.all([a, b]);
      expect(ra.data.url).toBe(url);
      expect(rb.data.url).toBe(url);
    }
  });
});
