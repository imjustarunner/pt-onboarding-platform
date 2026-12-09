import { createApp } from 'vue';
import LightweightLoginApp from './LightweightLoginApp.vue';

/**
 * Mounts the shared lightweight authentication surface using only Vue runtime
 * + native fetch, deferring the entire authenticated application (Router,
 * Pinia, Axios, i18n, clinical/admin/scheduling bundles) until sign-in succeeds.
 */
export function mountLightweightLogin(entry, loadFullApp) {
  let app = null;

  const unmountAndBootFull = async (targetUrl = null) => {
    if (targetUrl) {
      window.history.replaceState(null, '', targetUrl);
    }
    if (app) {
      app.unmount();
      app = null;
    }
    const root = document.getElementById('app');
    if (root) {
      root.innerHTML =
        '<div id="portal-startup-status" role="status" style="min-height:100dvh;display:grid;place-items:center;font:16px/1.5 system-ui,sans-serif;color:#475569;background:#f8fafc">Opening your portal…</div>';
    }
    await loadFullApp();
  };

  const root = document.getElementById('app');
  if (root) root.innerHTML = '';

  app = createApp(LightweightLoginApp, {
    product: entry.product || 'portal',
    slug: entry.slug || '',
    redirect: entry.redirect || '',
    host: entry.host || window.location.hostname,
    initialNotice: entry.initialNotice || '',
    onAuthenticated: async ({ destination }) => {
      await unmountAndBootFull(destination);
    },
    onRequestFullLogin: async () => {
      await unmountAndBootFull(null);
    }
  });

  app.mount('#app');
  document.getElementById('portal-startup-status')?.remove();
  return app;
}

/**
 * Pre-SPA cookie probe for unauthenticated guardian entry URLs
 * (e.g., auricwell.com/itsco/guardian after nginx 302 from app.itsco.health/guardian).
 *
 * - If the browser already holds a valid HttpOnly auth cookie, /api/users/me
 *   returns 200 and we boot directly into the authenticated parent dashboard
 *   with zero redundant HTML loads or redirects.
 * - If unauthenticated (401/403), we update the URL in place via history.replaceState
 *   and mount LightweightLoginApp in the exact same single document.
 */
export async function handleLightweightGuardianGate(entry, loadFullApp) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('/api/users/me', {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    clearTimeout(timer);

    if (res.ok) {
      const user = await res.json().catch(() => null);
      if (user && user.id) {
        try {
          localStorage.setItem('user', JSON.stringify(user));
        } catch { /* ignore */ }
        window.__PT_PREVERIFIED_USER__ = { user, verifiedAt: Date.now() };
        const role = String(user.role || '').toLowerCase();
        if (role === 'client_guardian' || role === 'guardian' || role === 'client') {
          window.__PT_PREFETCH_GUARDIAN_OVERVIEW__ = fetch('/api/guardian-portal/overview', {
            credentials: 'include',
            headers: { Accept: 'application/json' }
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
        }
        await loadFullApp();
        return;
      }
    }

    // Unauthenticated: transition in-place to the lightweight login view
    // without triggering a second HTML document load.
    const nextUrl = `${entry.loginPath}?redirect=${encodeURIComponent(entry.intendedPath)}`;
    window.history.replaceState(null, '', nextUrl);
    mountLightweightLogin(
      {
        product: entry.product || 'auricwell',
        slug: entry.slug || '',
        redirect: entry.intendedPath,
        host: entry.host || window.location.hostname
      },
      loadFullApp
    );
  } catch (err) {
    clearTimeout(timer);
    const nextUrl = `${entry.loginPath}?redirect=${encodeURIComponent(entry.intendedPath)}`;
    window.history.replaceState(null, '', nextUrl);
    mountLightweightLogin(
      {
        product: entry.product || 'auricwell',
        slug: entry.slug || '',
        redirect: entry.intendedPath,
        host: entry.host || window.location.hostname,
        initialNotice: err?.name === 'AbortError'
          ? 'Connection is slow. You can sign in below.'
          : ''
      },
      loadFullApp
    );
  }
}
