import { classifyEntryRoute } from './authEntry/routeClassifier.js';

function hasStoredUserSession() {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Boolean(parsed && (parsed.id || parsed.email));
  } catch {
    return false;
  }
}

function hasDemoWindowFlag() {
  try {
    return Boolean(sessionStorage.getItem('__pt_demo_window_token__'));
  } catch {
    return false;
  }
}

function hasMobileHandoffMarker() {
  try {
    const search = String(window.location.search || '');
    return search.includes('mobileHandoff=1');
  } catch {
    return false;
  }
}

function maybeInitOfficeKioskIdentity() {
  const host = String(window.location.hostname || '').toLowerCase();
  const path = String(window.location.pathname || '');
  if (
    /^\/(?:office-kiosk|kiosk-welcome)(?:\/|$)/i.test(path) ||
    host.includes('kiosk')
  ) {
    void import('./utils/officeSite.js').then(({ officeSiteForHost, isOfficePath, applyOfficeInstallIdentity }) => {
      const office = officeSiteForHost(host);
      if (office || isOfficePath(path)) {
        applyOfficeInstallIdentity(office?.locationId || path.match(/\d+/)?.[0]);
      }
    }).catch(() => {});
  }
}

function checkLegacyTisiRedirect() {
  const host = String(window.location.hostname || '').toLowerCase();
  if (host !== 'theinnerstrengthinstitute.com' && host !== 'www.theinnerstrengthinstitute.com') {
    return false;
  }
  const path = String(window.location.pathname || '/');
  if (path.startsWith('/api/') || path.startsWith('/uploads/')) return false;
  void import('./utils/publicBrowserBranding.js').then(({ legacyTisiPublicDestination }) => {
    const dest = legacyTisiPublicDestination(window.location.href);
    if (dest) window.location.replace(dest);
    else void start();
  }).catch(() => { void start(); });
  return true;
}

const loadFullApp = async () => {
  const { bootstrapFullApp } = await import('./bootstrapFullApp.js');
  await bootstrapFullApp();
};

async function start() {
  if (window.__PT_EARLY_REDIRECT__) return;
  maybeInitOfficeKioskIdentity();

  const entry = classifyEntryRoute({
    hostname: window.location.hostname,
    pathname: window.location.pathname,
    search: window.location.search,
    hash: window.location.hash,
    hasStoredAuth: hasStoredUserSession(),
    hasDemoSession: hasDemoWindowFlag(),
    hasMobileHandoff: hasMobileHandoffMarker()
  });

  if (entry.mode === 'lightweight-login') {
    const { mountLightweightLogin } = await import('./authEntry/mountLightweightLogin.js');
    mountLightweightLogin(entry, loadFullApp);
    return;
  }

  if (entry.mode === 'lightweight-guardian-gate') {
    const { handleLightweightGuardianGate } = await import('./authEntry/mountLightweightLogin.js');
    await handleLightweightGuardianGate(entry, loadFullApp);
    return;
  }

  await loadFullApp();
}

if (!checkLegacyTisiRedirect()) {
  void start();
}
