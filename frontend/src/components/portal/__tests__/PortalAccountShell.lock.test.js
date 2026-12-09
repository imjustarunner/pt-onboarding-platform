import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount } from '@vue/test-utils';
import { setActivePinia, createPinia } from 'pinia';
import { nextTick } from 'vue';

vi.mock('vue-router', () => ({
  useRoute: () => ({ name: 'GuardianPortal', params: {}, meta: {} })
}));

vi.mock('../../BrandingProvider.vue', async () => {
  const { h } = await vi.importActual('vue');
  return { default: { name: 'BrandingProviderStub', render() { return h('div', this.$slots.default?.()); } } };
});
vi.mock('../../AccountSecurityNotice.vue', () => ({ default: { name: 'AccountSecurityNoticeStub', render: () => null } }));
vi.mock('../../SessionLockScreen.vue', () => ({ default: { name: 'SessionLockScreenStub', render: () => null } }));
vi.mock('../../InactivityWarningModal.vue', () => ({ default: { name: 'InactivityWarningModalStub', render: () => null } }));
vi.mock('../../PoweredByFooter.vue', () => ({ default: { name: 'PoweredByFooterStub', render: () => null } }));
vi.mock('../../../utils/activityTracker', () => ({
  startActivityTracking: vi.fn(async () => {}),
  stopActivityTracking: vi.fn(),
  resetActivityTimer: vi.fn()
}));

import PortalAccountShell from '../PortalAccountShell.vue';
import { useAuthStore } from '../../../store/auth';
import { useSessionLockStore } from '../../../store/sessionLock';

const SLOT_MARKER = 'portal-slot-content';

describe('PortalAccountShell lock coverage', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    localStorage.clear();
    sessionStorage.clear();
  });

  it('marks portal content inert and hidden from assistive tech while the session is locked', async () => {
    const auth = useAuthStore();
    auth.token = 'test-token';
    const lock = useSessionLockStore();
    lock.isLocked = true;

    const wrapper = mount(PortalAccountShell, {
      slots: { default: `<div class="${SLOT_MARKER}"><button>Open</button></div>` },
      global: { stubs: { teleport: true } }
    });
    await nextTick();

    const content = wrapper.find('.portal-account-content');
    expect(content.exists()).toBe(true);
    expect(content.attributes('inert')).toBeDefined();
    expect(content.attributes('aria-hidden')).toBe('true');
    expect(wrapper.find(`.${SLOT_MARKER}`).exists()).toBe(true);
  });

  it('restores interactive content after the lock is released', async () => {
    const auth = useAuthStore();
    auth.token = 'test-token';
    const lock = useSessionLockStore();
    lock.isLocked = true;

    const wrapper = mount(PortalAccountShell, {
      slots: { default: `<div class="${SLOT_MARKER}">x</div>` },
      global: { stubs: { teleport: true } }
    });
    await nextTick();
    expect(wrapper.find('.portal-account-content').attributes('inert')).toBeDefined();

    lock.isLocked = false;
    await nextTick();
    const content = wrapper.find('.portal-account-content');
    expect(content.attributes('inert')).toBeUndefined();
    expect(content.attributes('aria-hidden')).toBeUndefined();
  });

  it('also suppresses content while an inactivity warning is active', async () => {
    const auth = useAuthStore();
    auth.token = 'test-token';
    const lock = useSessionLockStore();
    lock.warningActive = true;

    const wrapper = mount(PortalAccountShell, {
      slots: { default: `<div>x</div>` },
      global: { stubs: { teleport: true } }
    });
    await nextTick();
    expect(wrapper.find('.portal-account-content').attributes('inert')).toBeDefined();
  });
});
