import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import LightweightLoginApp from '../LightweightLoginApp.vue';
import { handleLightweightGuardianGate } from '../mountLightweightLogin.js';

describe('LightweightLoginApp & guardian gate', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
    delete window.__PT_PREVERIFIED_USER__;
    delete window.__PT_PREFETCH_GUARDIAN_OVERVIEW__;
    delete window.__PT_LOGIN_THEME__;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('loads tenant login theme, authenticates guardian, prefetches overview, and hands off without full reload', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/login-theme')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ name: 'ITSCO Family Portal', primaryColor: '#1E4E5F' })
        };
      }
      if (String(url) === '/api/auth/login') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            token: 'jwt-123',
            sessionId: 'sess-9',
            user: { id: 55, role: 'client_guardian', email: 'parent@example.test' },
            agencies: [{ id: 10, slug: 'itsco' }]
          })
        };
      }
      if (String(url) === '/api/guardian-portal/overview') {
        return { ok: true, status: 200, json: async () => ({ children: [], programs: [] }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    });
    global.fetch = fetchMock;

    const onAuthenticated = vi.fn(async () => {});
    const onRequestFullLogin = vi.fn(async () => {});

    const wrapper = mount(LightweightLoginApp, {
      props: {
        product: 'auricwell',
        slug: 'itsco',
        redirect: '/itsco/guardian',
        host: 'auricwell.com',
        onAuthenticated,
        onRequestFullLogin
      }
    });
    await flushPromises();

    expect(wrapper.text()).toContain('ITSCO Family Portal');
    expect(wrapper.text()).toContain('Español');

    await wrapper.find('#lw-username').setValue('parent@example.test');
    await wrapper.find('#lw-password').setValue('Secret123!');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(onAuthenticated).toHaveBeenCalledWith(expect.objectContaining({
      destination: '/itsco/guardian'
    }));
    expect(window.__PT_PREVERIFIED_USER__?.user?.id).toBe(55);
    expect(window.__PT_PREFETCH_GUARDIAN_OVERVIEW__).toBeTruthy();
    expect(JSON.parse(localStorage.getItem('user') || '{}').id).toBe(55);
    wrapper.unmount();
  });

  it('surfaces SSO_REQUIRED and clears loading spinner on network failure without indefinite loading', async () => {
    global.fetch = vi.fn(async (url) => {
      if (String(url).includes('/login-theme')) {
        return { ok: true, status: 200, json: async () => ({ name: 'PlotLine' }) };
      }
      return {
        ok: false,
        status: 403,
        json: async () => ({ error: { code: 'SSO_REQUIRED', message: 'Use Google SSO for this company.' } })
      };
    });

    const wrapper = mount(LightweightLoginApp, {
      props: {
        product: 'plotline',
        slug: 'acme',
        redirect: '',
        host: 'plotlinepo.com',
        onAuthenticated: vi.fn(),
        onRequestFullLogin: vi.fn()
      }
    });
    await flushPromises();

    await wrapper.find('#lw-username').setValue('hr@acme.test');
    await wrapper.find('#lw-password').setValue('WrongPass');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(wrapper.text()).toContain('Use Google SSO for this company.');
    expect(wrapper.text()).toContain('Continue with Google');
    expect(wrapper.find('.lw-spinner').exists()).toBe(false);
    wrapper.unmount();
  });

  it('guardian gate preserves authenticated cookie sessions directly without login redirect', async () => {
    global.fetch = vi.fn(async (url) => {
      if (String(url) === '/api/users/me') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: 88, role: 'client_guardian', email: 'cookie@example.test' })
        };
      }
      return { ok: true, status: 200, json: async () => ({ children: [] }) };
    });

    const loadFullApp = vi.fn(async () => {});
    await handleLightweightGuardianGate({
      product: 'auricwell',
      slug: 'itsco',
      intendedPath: '/itsco/guardian',
      loginPath: '/itsco/login',
      host: 'auricwell.com'
    }, loadFullApp);

    expect(loadFullApp).toHaveBeenCalledTimes(1);
    expect(window.__PT_PREVERIFIED_USER__?.user?.id).toBe(88);
    expect(window.__PT_PREFETCH_GUARDIAN_OVERVIEW__).toBeTruthy();
  });

  it('guardian gate transitions unauthenticated visitors in-place to lightweight login in one document', async () => {
    document.body.innerHTML = '<div id="app"></div>';
    const replaceSpy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {});
    global.fetch = vi.fn(async (url) => {
      if (String(url) === '/api/users/me') {
        return { ok: false, status: 401, json: async () => ({ error: { message: 'Unauthorized' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ name: 'ITSCO' }) };
    });

    const loadFullApp = vi.fn(async () => {});
    await handleLightweightGuardianGate({
      product: 'auricwell',
      slug: 'itsco',
      intendedPath: '/itsco/guardian?panel=billing',
      loginPath: '/itsco/login',
      host: 'auricwell.com'
    }, loadFullApp);
    await flushPromises();

    expect(loadFullApp).not.toHaveBeenCalled();
    expect(replaceSpy).toHaveBeenCalledWith(null, '', '/itsco/login?redirect=%2Fitsco%2Fguardian%3Fpanel%3Dbilling');
    expect(document.getElementById('app').textContent).toContain('Sign In');
  });
});
