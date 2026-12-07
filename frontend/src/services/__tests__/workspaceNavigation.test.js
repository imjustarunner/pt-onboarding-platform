import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { navigateWorkspace } from '../workspaceNavigation';
import api from '../api';
import { hasRememberedGoogleAccount } from '../../utils/googleAccountMemory';

vi.mock('../api', () => ({ default: { post: vi.fn() } }));
vi.mock('../../store/auth', () => ({ useAuthStore: () => ({ user: { role: 'super_admin' } }) }));
vi.mock('../../store/branding', () => ({ useBrandingStore: () => ({ portalHostPortalUrl: 'itsco' }) }));
vi.mock('../../utils/googleAccountMemory', () => ({ hasRememberedGoogleAccount: vi.fn(() => false) }));

describe('workspace transitions', () => {
  let location;
  const router = { resolve: ({ path }) => ({ href: path }), push: vi.fn(), replace: vi.fn() };
  beforeEach(() => {
    vi.clearAllMocks();
    hasRememberedGoogleAccount.mockReturnValue(false);
    location = { hostname: 'app.itsco.health', assign: vi.fn(), replace: vi.fn() };
    vi.stubGlobal('window', { location });
    api.post.mockResolvedValue({ data: { handoffToken: 'one-time-code' } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('hands off authentication to HQ and navigates without changing the current workspace first', async () => {
    await navigateWorkspace({ hostname: 'plottwisthq.com', path: '/tisi/admin' }, router, { agencyId: 2 });
    expect(api.post).toHaveBeenCalledWith('/auth/brand-switch/handoff', { targetHost: 'plottwisthq.com', agencyId: 2, rememberGoogle: false }, expect.any(Object));
    expect(location.assign).toHaveBeenCalledWith('https://plottwisthq.com/tisi/admin?bs=one-time-code');
    expect(router.push).not.toHaveBeenCalled();
  });

  it('reloads on an HQ tenant switch without minting a cross-host token', async () => {
    location.hostname = 'plottwisthq.com';
    await navigateWorkspace({ hostname: 'plottwisthq.com', path: '/itsco/admin' }, router);
    expect(api.post).not.toHaveBeenCalled();
    expect(location.assign).toHaveBeenCalledWith('https://plottwisthq.com/itsco/admin');
  });

  it('preserves an opted-in remembered Google account across hosts', async () => {
    hasRememberedGoogleAccount.mockReturnValue(true);
    await navigateWorkspace({ hostname: 'plottwisthq.com', path: '/admin' }, router);
    expect(api.post).toHaveBeenCalledWith('/auth/brand-switch/handoff', { targetHost: 'plottwisthq.com', rememberGoogle: true }, expect.any(Object));
  });

  it('ignores a late cross-host handoff when another workspace has already been chosen', async () => {
    let finish;
    api.post.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const old = navigateWorkspace({ hostname: 'plottwisthq.com', path: '/older/admin' }, router);
    await navigateWorkspace({ hostname: location.hostname, path: '/latest/admin' }, router);
    finish({ data: {} });
    await old;
    expect(location.assign.mock.calls).toEqual([['https://app.itsco.health/latest/admin']]);
  });

  it('lets the destination require login when handoff is unavailable', async () => {
    api.post.mockRejectedValue(new Error('Unavailable'));
    await navigateWorkspace({ hostname: 'plottwisthq.com', path: '/admin' }, router);
    expect(location.assign).toHaveBeenCalledWith('https://plottwisthq.com/admin');
  });
  it('uses the clean destination path when switching into SchoolCareBridge from an agency host', async () => {
    await navigateWorkspace({ hostname: 'schoolcarebridge.org',
      path: '/schoolcarebridge/app/partners/itsco/schools', externalPath: '/app/partners/itsco/schools' }, router, { agencyId: 2 });
    expect(location.assign).toHaveBeenCalledWith('https://schoolcarebridge.org/app/partners/itsco/schools?bs=one-time-code');
  });
  it('keeps local SchoolCareBridge navigation inside the development router', async () => {
    location.hostname = 'localhost';
    await navigateWorkspace({ hostname: 'schoolcarebridge.org',
      path: '/schoolcarebridge/app/partners/itsco/schools', externalPath: '/app/partners/itsco/schools' }, router);
    expect(router.push).toHaveBeenCalledWith({ path: '/schoolcarebridge/app/partners/itsco/schools' });
    expect(location.assign).not.toHaveBeenCalled();
  });

});
