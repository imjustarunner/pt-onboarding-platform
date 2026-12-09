import { describe, it, expect } from 'vitest';
import {
  classifyEntryRoute,
  sanitizeRedirectPath,
  resolvePostLoginDestination
} from '../routeClassifier.js';

describe('authEntry routeClassifier', () => {
  it('routes AuricWell, PlotLine, SchoolCareBridge, and tenant login URLs to lightweight-login when unauthenticated', () => {
    expect(classifyEntryRoute({
      hostname: 'auricwell.com',
      pathname: '/itsco/login',
      search: '?redirect=%2Fitsco%2Fguardian'
    })).toEqual({
      mode: 'lightweight-login',
      product: 'auricwell',
      slug: 'itsco',
      redirect: '/itsco/guardian',
      host: 'auricwell.com'
    });

    expect(classifyEntryRoute({
      hostname: 'plotlinepo.com',
      pathname: '/login'
    })).toMatchObject({
      mode: 'lightweight-login',
      product: 'plotline',
      slug: ''
    });

    expect(classifyEntryRoute({
      hostname: 'app.itsco.health',
      pathname: '/plotline-demo/login',
      search: '?product=plotline'
    })).toMatchObject({
      mode: 'lightweight-login',
      product: 'plotline',
      slug: 'plotline-demo'
    });

    expect(classifyEntryRoute({
      hostname: 'schoolcarebridge.org',
      pathname: '/schoolcarebridge/lincoln/login'
    })).toMatchObject({
      mode: 'lightweight-login',
      product: 'schoolcarebridge',
      slug: 'lincoln'
    });
  });

  it('routes unauthenticated guardian URLs to lightweight-guardian-gate for single-document cookie probing', () => {
    expect(classifyEntryRoute({
      hostname: 'auricwell.com',
      pathname: '/itsco/guardian',
      search: '?panel=messages'
    })).toEqual({
      mode: 'lightweight-guardian-gate',
      product: 'auricwell',
      slug: 'itsco',
      intendedPath: '/itsco/guardian?panel=messages',
      loginPath: '/itsco/login',
      host: 'auricwell.com'
    });
  });

  it('always boots full-app for authenticated sessions, previews, SSO, resets, invitations, and SSTC', () => {
    expect(classifyEntryRoute({ hostname: 'auricwell.com', pathname: '/itsco/guardian', hasStoredAuth: true }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'auricwell.com', pathname: '/itsco/login', search: '?sso=1' }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'app.itsco.health', pathname: '/itsco/guardian', search: '?previewMode=superadmin' }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'app.itsco.health', pathname: '/reset-password/tok123' }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'app.itsco.health', pathname: '/new_account/inv456' }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'app.itsco.health', pathname: '/sstc/login' }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'app.itsco.health', pathname: '/itsco/login', search: '?fullLogin=1' }).mode).toBe('full-app');
    expect(classifyEntryRoute({ hostname: 'app.itsco.health', pathname: '/itsco/login', hasMobileHandoff: true }).mode).toBe('full-app');
  });

  it('blocks open redirects, protocol-relative URLs, control chars, and login redirect loops', () => {
    expect(sanitizeRedirectPath('//evil.example/phish')).toBe('');
    expect(sanitizeRedirectPath('https://evil.example/phish')).toBe('');
    expect(sanitizeRedirectPath('/\\evil.example')).toBe('');
    expect(sanitizeRedirectPath('/itsco/login')).toBe('');
    expect(sanitizeRedirectPath('/login?redirect=/dashboard')).toBe('');
    expect(sanitizeRedirectPath('/schoolcarebridge/lincoln/login')).toBe('');
    expect(sanitizeRedirectPath('/itsco/guardian?panel=billing#top')).toBe('/itsco/guardian?panel=billing#top');
  });

  it('enforces tenant and role isolation on post-login destination resolution', () => {
    expect(resolvePostLoginDestination({
      user: { role: 'client_guardian' },
      slug: 'itsco',
      product: 'auricwell',
      redirect: '/itsco/admin/users'
    })).toBe('/itsco/guardian');

    expect(resolvePostLoginDestination({
      user: { role: 'client_guardian', requiresPasswordChange: true },
      slug: 'itsco',
      product: 'auricwell',
      redirect: '/itsco/guardian'
    })).toBe('/itsco/change-password');

    expect(resolvePostLoginDestination({
      user: { role: 'admin' },
      slug: 'plotline-demo',
      product: 'plotline'
    })).toBe('/plotline-demo/people-operations');

    expect(resolvePostLoginDestination({
      user: { role: 'school_staff' },
      slug: 'lincoln',
      product: 'schoolcarebridge'
    })).toBe('/lincoln/school');
  });
});
