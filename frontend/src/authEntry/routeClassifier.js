/**
 * Pure, dependency-free entry route classifier and security helpers for the
 * lightweight authentication entry architecture (AuricWell, PlotLine,
 * SchoolCareBridge, and standard tenant portals).
 *
 * Intentionally imports ZERO application modules (no Vue, Router, Pinia, Axios,
 * or i18n) so main.js remains tiny (~3 KB) and public login routes never
 * download clinical, scheduling, payroll, or admin bundles before sign-in.
 */

const RESERVED_NON_TENANT_SLUGS = new Set([
  'login', 'dashboard', 'admin', 'guardian', 'school', 'mobile', 'api',
  'reset-password', 'initial-setup', 'change-password', 'new_account',
  'intake', 'join', 'p', 'kiosk-welcome', 'office-kiosk', 'employment-notice',
  'session-ended', 'book', 'book-club', 'support', 'privacy', 'terms',
  'schoolcarebridge', 'plotline', 'auricwell', 'fundthred', 'sstc', 'conversa',
  'meetings', 'team-meetings', 'verify', 'oauth', 'auth', 'public', 'assets'
]);

export const PLOTLINE_HOSTS = new Set([
  'plotlinepo.com',
  'www.plotlinepo.com',
  'app.plotlinepo.com'
]);

export const AURICWELL_HOSTS = new Set([
  'auricwell.com',
  'www.auricwell.com',
  'app.auricwell.com'
]);

export const SCHOOLCAREBRIDGE_HOSTS = new Set([
  'schoolcarebridge.org',
  'www.schoolcarebridge.org',
  'app.schoolcarebridge.org',
  'schoolcarebridge.com',
  'www.schoolcarebridge.com'
]);

export function sanitizeRedirectPath(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (!value.startsWith('/') || value.startsWith('//')) return '';
  if (/[\\\u0000-\u0020]/.test(value)) return '';
  try {
    const parsed = new URL(value, 'https://portal.invalid');
    if (parsed.origin !== 'https://portal.invalid') return '';
    const pathname = parsed.pathname || '/';
    // Never redirect back to a login route to prevent loops.
    if (/^\/(?:[^/]+\/)?login\/?$/i.test(pathname) || /^\/schoolcarebridge\/[^/]+\/login\/?$/i.test(pathname)) {
      return '';
    }
    return `${pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return '';
  }
}

export function isValidSlugSegment(segment) {
  const s = String(segment || '').trim().toLowerCase();
  if (!s || s.length > 80) return false;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(s)) return false;
  return !RESERVED_NON_TENANT_SLUGS.has(s);
}

/**
 * Classifies an incoming browser URL into one of three boot modes:
 * - 'lightweight-login': Mount the shared LightweightLoginApp (~120 KB total)
 * - 'lightweight-guardian-gate': Probe /api/users/me once via native fetch;
 *     200 -> full authenticated app (no double load), 401 -> in-place lightweight login
 * - 'full-app': Boot the full SPA immediately (authenticated users, invitations,
 *     password resets, SSO callbacks, public marketing, special portals)
 */
export function classifyEntryRoute({
  hostname = '',
  pathname = '/',
  search = '',
  hash = '',
  hasStoredAuth = false,
  hasDemoSession = false,
  hasMobileHandoff = false
} = {}) {
  const host = String(hostname || '').trim().toLowerCase();
  const path = String(pathname || '/').trim() || '/';
  const params = new URLSearchParams(search || '');

  // Authenticated sessions, demo sessions, mobile handoffs, SSO callbacks, or
  // preview/website-edit modes always boot the full application directly.
  if (hasStoredAuth || hasDemoSession || hasMobileHandoff) {
    return { mode: 'full-app', reason: 'authenticated-or-session' };
  }
  if (
    params.get('sso') === '1' ||
    params.has('bs') ||
    params.has('previewMode') ||
    params.get('editWebsite') === '1' ||
    params.get('fullLogin') === '1' ||
    params.has('token') ||
    params.has('code')
  ) {
    return { mode: 'full-app', reason: 'special-query-param' };
  }

  const productParam = String(params.get('product') || '').trim().toLowerCase();
  const workspaceParam = String(params.get('workspace') || '').trim().toLowerCase();
  if (productParam === 'fundthred' || workspaceParam === 'auricwell') {
    return { mode: 'full-app', reason: 'specialized-product-login' };
  }

  const normalizedPath = path.length > 1 ? path.replace(/\/+$/, '') : path;
  const redirect = sanitizeRedirectPath(params.get('redirect'));

  // 1. SchoolCareBridge login routes:
  //    /schoolcarebridge/:slug/login, /schoolcarebridge/login, or schoolcarebridge.org/:slug/login
  const scbSlugMatch = normalizedPath.match(/^\/schoolcarebridge\/([^/]+)\/login$/i);
  if (scbSlugMatch && isValidSlugSegment(scbSlugMatch[1])) {
    return {
      mode: 'lightweight-login',
      product: 'schoolcarebridge',
      slug: scbSlugMatch[1].toLowerCase(),
      redirect,
      host
    };
  }
  if (normalizedPath === '/schoolcarebridge/login' || (SCHOOLCAREBRIDGE_HOSTS.has(host) && normalizedPath === '/login')) {
    return {
      mode: 'lightweight-login',
      product: 'schoolcarebridge',
      slug: '',
      redirect,
      host
    };
  }
  if (SCHOOLCAREBRIDGE_HOSTS.has(host)) {
    const scbHostSlug = normalizedPath.match(/^\/([^/]+)\/login$/i);
    if (scbHostSlug && isValidSlugSegment(scbHostSlug[1])) {
      return {
        mode: 'lightweight-login',
        product: 'schoolcarebridge',
        slug: scbHostSlug[1].toLowerCase(),
        redirect,
        host
      };
    }
  }

  // 2. PlotLine login routes:
  //    plotlinepo.com/login, /plotline/login, /:slug/login?product=plotline
  if (
    normalizedPath === '/plotline/login' ||
    (PLOTLINE_HOSTS.has(host) && normalizedPath === '/login')
  ) {
    return {
      mode: 'lightweight-login',
      product: 'plotline',
      slug: '',
      redirect,
      host
    };
  }

  // 3. Unauthenticated Guardian Portal direct entry (e.g. auricwell.com/itsco/guardian):
  //    Probe /api/users/me via native fetch first. Existing cookie sessions boot
  //    directly into the authenticated dashboard; unauthenticated visitors enter
  //    LightweightLoginApp in the exact same HTML document without a second load.
  const slugGuardianMatch = normalizedPath.match(/^\/([^/]+)\/guardian(?:\/.*)?$/i);
  if (slugGuardianMatch && isValidSlugSegment(slugGuardianMatch[1])) {
    const slug = slugGuardianMatch[1].toLowerCase();
    return {
      mode: 'lightweight-guardian-gate',
      product: 'auricwell',
      slug,
      intendedPath: `${normalizedPath}${search || ''}${hash || ''}`,
      loginPath: `/${slug}/login`,
      host
    };
  }
  if (AURICWELL_HOSTS.has(host) && /^\/guardian(?:\/.*)?$/i.test(normalizedPath)) {
    return {
      mode: 'lightweight-guardian-gate',
      product: 'auricwell',
      slug: '',
      intendedPath: `${normalizedPath}${search || ''}${hash || ''}`,
      loginPath: '/login',
      host
    };
  }

  // 4. Tenant-scoped login routes: /:slug/login
  const slugLoginMatch = normalizedPath.match(/^\/([^/]+)\/login$/i);
  if (slugLoginMatch && isValidSlugSegment(slugLoginMatch[1])) {
    const slug = slugLoginMatch[1].toLowerCase();
    // SSTC uses its own specialized club login skin; preserve full app for sstc.
    if (slug === 'sstc') {
      return { mode: 'full-app', reason: 'sstc-login' };
    }
    const product =
      productParam === 'plotline' || PLOTLINE_HOSTS.has(host)
        ? 'plotline'
        : (AURICWELL_HOSTS.has(host) || /^\/(?:[^/]+\/)?guardian(?:\/|$)/i.test(redirect))
          ? 'auricwell'
          : 'portal';
    return {
      mode: 'lightweight-login',
      product,
      slug,
      redirect,
      host
    };
  }

  // 5. Generic /login route
  if (normalizedPath === '/login') {
    const product =
      productParam === 'plotline' || PLOTLINE_HOSTS.has(host)
        ? 'plotline'
        : AURICWELL_HOSTS.has(host)
          ? 'auricwell'
          : 'portal';
    return {
      mode: 'lightweight-login',
      product,
      slug: '',
      redirect,
      host
    };
  }

  return { mode: 'full-app', reason: 'non-login-route' };
}

/**
 * Computes the safe post-login destination matching existing portal routing rules.
 */
export function resolvePostLoginDestination({
  user = {},
  slug = '',
  product = 'portal',
  redirect = '',
  hostname = ''
} = {}) {
  const safeRedirect = sanitizeRedirectPath(redirect);
  const role = String(user?.role || '').trim().toLowerCase();
  const orgSlug = String(slug || user?.defaultOrganizationSlug || user?.organizationSlug || '').trim().toLowerCase();
  const host = String(hostname || '').trim().toLowerCase();

  if (user?.requiresPasswordChange) {
    return orgSlug ? `/${orgSlug}/change-password` : '/change-password';
  }

  if (safeRedirect) {
    // Guard cross-role redirect mistakes: never drop a guardian into /admin
    const isFamilyRole = role === 'client_guardian' || role === 'guardian' || role === 'client';
    if (isFamilyRole && /^\/(?:[^/]+\/)?(?:admin|people-operations|dashboard)(?:\/|$)/i.test(safeRedirect)) {
      return orgSlug ? `/${orgSlug}/guardian` : '/guardian';
    }
    return safeRedirect;
  }

  if (role === 'client_guardian' || role === 'guardian' || role === 'client') {
    return orgSlug ? `/${orgSlug}/guardian` : '/guardian';
  }

  if (product === 'schoolcarebridge' || role === 'school_staff') {
    return orgSlug ? `/${orgSlug}/school` : '/dashboard';
  }

  if (product === 'plotline' || PLOTLINE_HOSTS.has(host)) {
    return orgSlug ? `/${orgSlug}/people-operations` : '/plotline';
  }

  if (orgSlug) {
    return `/${orgSlug}/dashboard`;
  }
  return '/dashboard';
}

export function isLegacyTisiPublicUrl(href) {
  try {
    const url = new URL(href);
    const host = url.hostname.toLowerCase();
    if (host !== 'theinnerstrengthinstitute.com' && host !== 'www.theinnerstrengthinstitute.com') {
      return '';
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) {
      return '';
    }
    return '';
  } catch {
    return '';
  }
}
