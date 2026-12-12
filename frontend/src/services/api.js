import {createSharedReadAdapter,isPayrollWorkspacePath,sharedReadScope} from './sharedReads';
import { dispatchFamilySharingNoticeRequired } from '../utils/familySharingNotice';
import {familyDeviceContext} from '../mobile/familyContext.js';
import { isFamilyWebsiteHost, isMichaelHost } from '../utils/productDomains';
import { isFundthredHost } from '../utils/fundthred';
import { isPlotlineHost } from '../utils/plotline';
const isProductApiHost = host => isFamilyWebsiteHost(host) || isMichaelHost(host) || isFundthredHost(host) || isPlotlineHost(host) || host === 'auricwell.com' || host === 'qv.app.schoolcarebridge.org';
import { isSchoolCareBridgeHost, isSchoolCareBridgePath } from '../utils/schoolCareBridge';
import { sameDayServiceWarningMessage } from '../utils/sameDayServiceWarning.js';
import { attachTeamMeetingAccess } from '../utils/teamMeetingInvitationAccess';
import axios from 'axios';
import { rateLimitRetryAt } from '../utils/rateLimitRetry';
import { getApiBaseUrl } from '../utils/apiBaseUrl';
import { isOfficePath, officeSiteForHost } from '../utils/officeSite';
import { applicantInterviewMode } from '../utils/applicantInterviewMode';
import { attachSupervisionAccess } from '../utils/supervisionInvitationAccess';
import { attachCounselingAccess } from '../utils/counselingInvitationAccess';
import { begin as beginGlobalLoading, end as endGlobalLoading } from '../utils/pageLoader';
import {
  isSchoolOnboardingDemoActive,
  rewriteSchoolPortalUrlForDemo
} from '../utils/schoolOnboardingDemoContext.js';
import { isSchoolPortalShellActive } from '../utils/schoolPortalShell.js';
import { isPublicAuthFormActive } from '../utils/publicAuthForm.js';
import { requestAgencyId } from '../utils/requestAgencyContext.js';
import { mobileMainCookieSessionOnly } from '../utils/mobileMainHandoff.js';
import { isNluPrehireWorkspace } from '../utils/nluPrehireForm.js';
import { announceConversaReadResponse, conversaUnreadIdentity, responseChangesConversaReadState } from '../utils/conversaUnreadEvents.js';
import {
  QA_AUDITOR_AGENCY_ID,
  QA_AUDITOR_READ_ONLY_MESSAGE,
  isQaAuditorAllowedRequest,
  isStoredQaAuditorSession
} from '../utils/qaAuditor.js';

const api = axios.create({
  baseURL: (typeof window !== 'undefined' && (isProductApiHost(window.location.hostname) || isSchoolCareBridgeHost(window.location.hostname) || (window.location.hostname.replace(/^www\./,'') === 'mh4kidz.org' && isSchoolCareBridgePath(window.location.pathname)))) ? '/api' : getApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json'
  },
  withCredentials: true // Enable sending cookies and Authorization headers in CORS requests
});

// --- Global request-storm circuit breaker ---------------------------------
// Hard safety net: no matter what reactive/router bug causes a request loop,
// this caps identical (and total) request rates so a runaway loop can NEVER
// again exhaust the browser's socket pool (net::ERR_INSUFFICIENT_RESOURCES)
// and take the whole app down. When it trips it fails fast (no network call)
// for a short cooldown, and logs the offending URL so the underlying loop can
// be located and fixed. Thresholds are far above any legitimate usage.
const STORM_WINDOW_MS = 10000;      // sliding window
const STORM_PER_KEY_LIMIT = 40;     // identical method+url requests per window
const STORM_GLOBAL_LIMIT = 600;     // total requests per window (last resort)
const STORM_COOLDOWN_MS = 15000;    // pause offending scope after a trip
const _stormKeyHits = new Map();    // key -> ascending timestamps
let _stormGlobalHits = [];          // ascending timestamps
const _stormTrippedUntil = new Map(); // scope -> ts ('__global__' for global)
let _stormLastLogAt = 0;

const _stormKeyOf = (config) =>
  `${String(config?.method || 'get').toLowerCase()} ${String(config?.url || '')}`;

const _stormPrune = (arr, now) => {
  let i = 0;
  while (i < arr.length && now - arr[i] > STORM_WINDOW_MS) i++;
  return i > 0 ? arr.slice(i) : arr;
};

const _stormError = (scope) => {
  const err = new Error(`Request circuit breaker tripped for ${scope}`);
  err.code = 'ERR_CIRCUIT_BROKEN';
  err.__circuitBroken = true;
  return err;
};

// --- 429 backoff -----------------------------------------------------------
// Cloud Run returns plain-text "Rate exceeded." at the edge when instances
// cannot scale fast enough. If every open tab keeps hammering (heartbeats,
// dashboard bursts, refresh loops), the service never recovers. When we see
// unclassified/edge 429s, pause ordinary API calls so capacity can recover.
// Application limits are scoped to the request that hit them. Session recovery
// and supervision entry may proceed during an unrelated background cooldown,
// but still honor their own Retry-After and the request-storm limits.
const RATE_LIMIT_COOLDOWN_MS = 20000;
const RATE_LIMIT_TRIP_THRESHOLD = 3; // 429s within the window before global pause
const RATE_LIMIT_WINDOW_MS = 10000;
let _rateLimitHits = [];
let _rateLimitedUntil = 0;
let _rateLimitLastLogAt = 0;
const _requestRateLimits = new Map();
const isRecoveryRequest = config => /^(?:get \/auth\/session-lock-config|post \/auth\/(?:session-activity|verify-session-pin|logout)|get \/supervision\/(?:join-info\/[^/?#]+|sessions\/[^/?#]+\/video-token))$/.test(_stormKeyOf(config));

const _rateLimitError = (retryAt = _rateLimitedUntil) => {
  const err = new Error('API temporarily rate-limited; cooling down');
  err.code = 'ERR_RATE_LIMITED';
  err.__rateLimited = true;
  err.retryAt = retryAt;
  const seconds = Math.max(1, Math.ceil((Number(retryAt) - Date.now()) / 1000) || 1);
  const message = `The server is busy. Please wait ${seconds} second${seconds === 1 ? '' : 's'}, then try again.`;
  err.response = { status: 429, data: { error: { message } } };
  return err;
};

/** True while the client is in a 429 cooldown (heartbeats / polls should skip). */
export function isApiRateLimited() {
  return Date.now() < _rateLimitedUntil;
}

export function apiRateLimitRetryAt() {
  return _rateLimitedUntil;
}

function noteRateLimitResponse(error) {
  const now = Date.now();
  const applicationLimit = error.response?.data?.error && typeof error.response.data.error === 'object';
  if (isRecoveryRequest(error.config) || applicationLimit) {
    const key = _stormKeyOf(error.config);
    for (const [requestKey, deadline] of _requestRateLimits) {
      if (deadline <= now) _requestRateLimits.delete(requestKey);
    }
    const until = Math.max(_requestRateLimits.get(key) || 0, rateLimitRetryAt(error, now, 5000));
    _requestRateLimits.set(key, until);
    error.retryAt = until;
    return;
  }
  _rateLimitHits = _rateLimitHits.filter(t => now - t <= RATE_LIMIT_WINDOW_MS);
  _rateLimitHits.push(now);
  const fallbackMs = _rateLimitHits.length >= RATE_LIMIT_TRIP_THRESHOLD ? RATE_LIMIT_COOLDOWN_MS : 5000;
  _rateLimitedUntil = Math.max(_rateLimitedUntil, rateLimitRetryAt(error, now, fallbackMs));
  error.retryAt = _rateLimitedUntil;
  if (now - _rateLimitLastLogAt > 5000) {
    _rateLimitLastLogAt = now;
    console.warn(`[api] HTTP 429 — pausing requests for ${Math.ceil((_rateLimitedUntil - now) / 1000)}s.`);
  }
}

function checkRequestStorm(config) {
  const now = Date.now();
  const key = _stormKeyOf(config);

  // A background poll must not block session recovery or entering supervision.
  // Every request still respects its own server deadline, including entry.
  const until = Math.max(_requestRateLimits.get(key) || 0, isRecoveryRequest(config) ? 0 : _rateLimitedUntil);
  if (now < until) throw _rateLimitError(until);

  // Honor active cooldowns first — fail fast with no network usage.
  if (now < (_stormTrippedUntil.get('__global__') || 0)) throw _stormError('__global__');
  if (now < (_stormTrippedUntil.get(key) || 0)) throw _stormError(key);

  const hits = _stormPrune(_stormKeyHits.get(key) || [], now);
  hits.push(now);
  _stormKeyHits.set(key, hits);

  _stormGlobalHits = _stormPrune(_stormGlobalHits, now);
  _stormGlobalHits.push(now);

  const keyTripped = hits.length > STORM_PER_KEY_LIMIT;
  const globalTripped = _stormGlobalHits.length > STORM_GLOBAL_LIMIT;
  if (keyTripped || globalTripped) {
    const scope = globalTripped ? '__global__' : key;
    _stormTrippedUntil.set(scope, now + STORM_COOLDOWN_MS);
    if (now - _stormLastLogAt > 2000) {
      _stormLastLogAt = now;
      console.error(
        `[request-storm] Circuit breaker tripped (${globalTripped ? 'GLOBAL' : 'per-endpoint'}): ${scope}. ` +
        `Pausing for ${STORM_COOLDOWN_MS / 1000}s to protect the app. A request loop is hitting this URL — ` +
        `fix the code path that keeps calling it.`
      );
    }
    throw _stormError(scope);
  }
}

// Request interceptor
api.interceptors.request.use(
  (config) => {
    if (responseChangesConversaReadState({ config })) config.__conversaUnreadIdentity = conversaUnreadIdentity();
    const family=familyDeviceContext();
    if(family){
      // Ignore any unrelated full-workspace cookie/token. The server accepts this
      // credential only at family endpoints and rechecks the relationship there.
      config.baseURL=family.apiOrigin+'/api';config.withCredentials=false;
      config.headers['X-Auricwell-Family']='1';config.headers['X-Quick-View-Session']=family.sessionToken;
      delete config.headers.Authorization;delete config.headers.authorization;
      config.skipAuthRedirect=true;config.skipGlobalLoading=true;return config;
    }
    const officeSurface = isOfficePath(window.location.pathname) || officeSiteForHost(window.location.hostname);
    if (String(config.url || '').startsWith('/public/office-kiosk/') || (officeSurface && /^\/(kiosk\/|public\/office-lobby\/)/.test(config.url || ''))) {
      config.baseURL = '/api';
      config.cookieAuthOnly = true;
      config.skipAuthRedirect = true;
      config.skipGlobalLoading = true;
    }
    if (isProductApiHost(window.location.hostname) || isSchoolCareBridgeHost(window.location.hostname) || (window.location.hostname.replace(/^www\./,'') === 'mh4kidz.org' && isSchoolCareBridgePath(window.location.pathname))) config.baseURL = '/api';
    // Circuit-breaker check must run before anything else (incl. global loading),
    // so a tripped request never begins a loading overlay or touches the network.
    checkRequestStorm(config);
    try { config.__authSessionId = localStorage.getItem('sessionId'); } catch { /* unavailable storage */ }
    attachSupervisionAccess(config);
    attachTeamMeetingAccess(config);
    attachCounselingAccess(config);

    // QA Auditor read-only client-side guard (defense-in-depth UX; backend enforces authoritatively).
    if (isStoredQaAuditorSession()) {
      config.headers = config.headers || {};
      config.headers['X-Agency-Id'] = String(QA_AUDITOR_AGENCY_ID);
      if (!isQaAuditorAllowedRequest(config.method, config.url)) {
        const err = new Error(QA_AUDITOR_READ_ONLY_MESSAGE);
        err.code = 'QA_AUDITOR_READ_ONLY';
        err.response = {
          status: 403,
          data: { error: { code: 'QA_AUDITOR_READ_ONLY', message: QA_AUDITOR_READ_ONLY_MESSAGE, readOnly: true, qaAuditor: true } }
        };
        return Promise.reject(err);
      }
    }

    // School-onboarding Hogwarts demo: rewrite school-portal calls to public demo APIs
    // so the real SchoolPortalView can render without a live login.
    try {
      if (isSchoolOnboardingDemoActive()) {
        const method = String(config.method || 'get').toLowerCase();
        const originalUrl = String(config.url || '');
        const rewritten = rewriteSchoolPortalUrlForDemo(originalUrl);
        if (rewritten) {
          config.url = rewritten;
          config.skipAuthRedirect = true;
          // Mutations become no-ops against the public demo portal.
          if (method !== 'get' && method !== 'head') {
            config.__schoolOnboardingDemoMutation = true;
          }
        }
      }
    } catch {
      // ignore
    }

    // Global loading overlay tracking (opt-out via config.skipGlobalLoading = true)
    try {
      const url = String(config?.url || '');
      const isSchoolPortalApi =
        url.includes('/school-portal/') || url.startsWith('school-portal/');
      const isOfficeKioskApi = /^\/kiosk\/\d+\//.test(url);
      const isPublicIntakeApi =
        url.includes('/public-intake/') || url.startsWith('public-intake/');
      const isClientProfilePage = /\/admin\/clients\/\d+(?:\/|$)/.test(String(window.location.pathname || ''));
      const isUserProfilePage = /\/admin\/users\/\d+(?:\/|$)/.test(String(window.location.pathname || ''));
      let currentHiringAgency = null;
      try { currentHiringAgency = JSON.parse(localStorage.getItem('currentAgency') || 'null'); } catch { /* no stored context */ }
      const isNluHiringForm = isNluPrehireWorkspace(window.location.pathname, currentHiringAgency);
      const method = String(config?.method || 'get').toLowerCase();
      const isHiringRecordRead = method === 'get' && isPlotlineHost(window.location.hostname)
        && /\/admin\/(?:hiring(?:\/|$)|pre-hire(?:\/|$)|onboarding(?:\/|$))/.test(window.location.pathname)
        && /^\/(?:hiring(?:\/|$)|tasks\/all$|users\/\d+\/admin-docs$)/.test(url);
      const isLocalizedPortalRead = method === 'get' && (
        url.includes('/guardian-portal/')
        || url.includes('/family-billing/')
        || url.includes('/portal-migration/')
        || url.includes('/dependent-portal/')
        || url.includes('/learning-progress/')
        || url.includes('/learning-recommendations/')
        // Hiring reads are deliberately NOT listed here: unrelated NLU hiring pages must keep the
        // global loading state (api.nluPrehireLoading.test.js "does not suppress unrelated NLU page loading").
        || url.includes('/document-templates')
        || url.includes('/on-demand-training/')
        || url.includes('/onboarding-packages')
        || url.includes('/dashboard/school-overview')
        || /\/clients\/\d+\/daily-notes/.test(url)
      );
      const isBackgroundWidgetApi =
        /\/notifications(\?|$|\/)/.test(url)
        || /\/kudos\//.test(url)
        || url.includes('club-employer-share-prompts')
        || url.includes('dashboard-banner')
        || url.includes('announcements/banner')
        || url.includes('/clinical-notes/recent')
        || /\/agencies\/\d+\/(users|departments)(\?|$)/.test(url)
        || url.includes('/supervision/providers')
        || /\/availability\//.test(url);
      if (!config?.skipGlobalLoading && (isNluHiringForm || isPayrollWorkspacePath(window.location.pathname) || isClientProfilePage || isUserProfilePage || isSchoolPortalShellActive.value || isSchoolPortalApi || isOfficeKioskApi || isPublicIntakeApi || isHiringRecordRead || isLocalizedPortalRead || isBackgroundWidgetApi)) {
        config.skipGlobalLoading = true;
      }
      if (!config?.skipGlobalLoading) {
        // Avoid double-begin for retries
        if (!config.__globalLoadingId) {
          config.__globalLoadingId = beginGlobalLoading('Loading…');
        }
      }
    } catch {
      // ignore
    }

    // Prefer window-scoped demo lab token (sessionStorage) so a launched demo
    // window does not share / overwrite the parent Platform cookie session.
    // Then fall back to localStorage JWT (Capacitor), then cookie-only auth.
    // Do not overwrite Authorization when a caller already set one (e.g. public
    // kiosk session tokens for school-events / event-day stations).
    try {
      const existingAuth =
        config.headers?.Authorization ||
        config.headers?.authorization ||
        (typeof config.headers?.get === 'function'
          ? config.headers.get('Authorization') || config.headers.get('authorization')
          : null);
      if (!existingAuth && !config.cookieAuthOnly && !mobileMainCookieSessionOnly()) {
        const demoToken = sessionStorage.getItem('__pt_demo_window_token__');
        const storedToken = demoToken || localStorage.getItem('authToken');
        if (storedToken) {
          config.headers['Authorization'] = `Bearer ${storedToken}`;
        }
      }
    } catch {
      // ignore — cookie auth still works in web browsers
    }

    // Attach the active agency context so the backend can resolve the correct effectiveRole
    // (club context vs work context). Demo windows prefer sessionStorage agency.
    try {
      const demoAgencyRaw = sessionStorage.getItem('__pt_demo_window_agency__');
      const raw = demoAgencyRaw || localStorage.getItem('currentAgency');
      const currentAgency = raw ? JSON.parse(raw) : null;
      const id = requestAgencyId(config, currentAgency);
      if (!config.cookieAuthOnly && Number.isFinite(id) && id > 0) {
        config.headers['X-Agency-Id'] = String(id);
      }
    } catch {
      // Ignore — missing header is a safe no-op on the backend
    }

    // If data is FormData, remove Content-Type header to let browser set it with boundary
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor
api.interceptors.response.use(
  (response) => {
    try {
      const id = response?.config?.__globalLoadingId;
      if (id) endGlobalLoading(id);
    } catch {
      // ignore
    }
    announceConversaReadResponse(response);
    return response;
  },
  async (error) => {
    dispatchFamilySharingNoticeRequired(error);
    if(error.config?.headers?.['X-Auricwell-Family']==='1'){const family=familyDeviceContext();if(family && error.config.headers['X-Quick-View-Session']===family.sessionToken && [401,423].includes(error.response?.status))family.onLocked?.();return Promise.reject(error);}
    if (error.response?.data?.error?.code === 'INSURANCE_VERIFICATION_REQUIRED' && Number(error.response.data.error.clientId)>0) {
      window.dispatchEvent(new CustomEvent('pt:insurance-verification-required', { detail: error.response.data.error }));
    }
    if (['KIOSK_LOCKED', 'KIOSK_WRONG_OFFICE'].includes(error.response?.data?.error?.code)) {
      window.dispatchEvent(new CustomEvent('auricwell:kiosk-locked'));
    }
    if (error.response?.data instanceof Blob && error.response.data.type.includes('json')) {
      try { error.response.data = JSON.parse(await error.response.data.text()); } catch { /* Keep the original response if it is not JSON. */ }
    }
    // Requests issued before a successful login cannot expire or lock its replacement.
    try {
      if (error.config?.__authSessionId !== undefined && error.config.__authSessionId !== localStorage.getItem('sessionId')) {
        if (error.config.__globalLoadingId) endGlobalLoading(error.config.__globalLoadingId);
        return Promise.reject(error);
      }
    } catch { /* Normal response handling remains fail-closed. */ }
    const employmentNoticeKey = error.response?.data?.error?.key;
    if (error.response?.data?.error?.code === 'EMPLOYMENT_NOTICE_REQUIRED'
      && /^[A-Za-z0-9_-]{43}$/.test(employmentNoticeKey)
      && window.location.pathname !== '/employment-notice') {
      window.location.replace(`/employment-notice#${employmentNoticeKey}`);
      return Promise.reject(error);
    }
    if (!applicantInterviewMode.value && error.response?.data?.error?.code === 'ACTIVITY_REVIEW_REQUIRED') {
      window.dispatchEvent(new CustomEvent('activity-protection-required'));
    }
    if (!applicantInterviewMode.value && error.response?.data?.error?.code === 'MFA_REQUIRED') {
      window.dispatchEvent(new Event('account-security-required'));
    }
    const securityCode = error.response?.data?.error?.code;
    if (securityCode === 'SESSION_LOCKED' || securityCode === 'SESSION_EXPIRED') {
      if (!applicantInterviewMode.value) window.dispatchEvent(new CustomEvent('pt:session-security', { detail: error.response.data }));
      // Tracker owns the branded timeout redirect, including background requests.
      error.config = { ...error.config, skipAuthRedirect: true };
    }
    try {
      const id = error?.config?.__globalLoadingId;
      if (id) endGlobalLoading(id);
    } catch {
      // ignore
    }

    if (error.response?.status === 409 && error.response?.data?.error?.code === 'SAME_DAY_SERVICE_WARNING'
      && /^\/(?:appointments(?:\/\d+)?|office-schedule\/booking-requests)$/.test(String(error.config?.url || ''))
      && ['post','patch'].includes(String(error.config?.method || '').toLowerCase()) && !error.config?.__sameDayAcknowledged) {
      if (window.confirm(sameDayServiceWarningMessage(error.response.data))) {
        const payload = typeof error.config.data === 'string' ? JSON.parse(error.config.data) : error.config.data;
        return api.request({ ...error.config, __sameDayAcknowledged: true, data: { ...payload, acknowledgeSameDayServices: true } });
      }
      error.response.data.error.message = 'Booking was not saved. Choose an alternate date of service.';
      return Promise.reject(error);
    }
    if (error.response?.data?.error?.code === 'MFA_REQUIRED') return Promise.reject(error);
    // Scope application limits; back off ordinary traffic for edge overload.
    if (error?.response?.status === 429 && !error?.__rateLimited) {
      noteRateLimitResponse(error);
    }

    // Don't redirect on 401 if we're already on the login page or setup pages
    // Also don't redirect immediately after login (give cookie/Bearer time to stick)
    const path = window.location.pathname || '';
    const isLoginPage = path.includes('/login');
    const isPasswordlessLogin = window.location.pathname.includes('/passwordless-login');
    const isInitialSetup = window.location.pathname.includes('/initial-setup');
    let justLoggedIn = false;
    let justLoggedInFresh = false;
    try {
      justLoggedIn = sessionStorage.getItem('justLoggedIn') === 'true';
      const loggedInAt = Number(sessionStorage.getItem('justLoggedInAt') || 0);
      justLoggedInFresh = justLoggedIn && loggedInAt > 0 && (Date.now() - loggedInAt) < 20000;
      if (justLoggedIn && !justLoggedInFresh && loggedInAt > 0) {
        sessionStorage.removeItem('justLoggedIn');
        sessionStorage.removeItem('justLoggedInAt');
        justLoggedIn = false;
      }
    } catch {
      justLoggedIn = false;
      justLoggedInFresh = false;
    }
    const skipAuthRedirect = !!error?.config?.skipAuthRedirect;
    const isSchoolOnboardingDemo =
      isSchoolOnboardingDemoActive() ||
      /^\/school-onboarding\/demo\/?$/i.test(path) ||
      /^\/school-onboarding\/[^/]+\/demo\/?$/i.test(path);
    // Inactivity timeout → Session Ended must win over a bare /login hard redirect
    let isSessionEndedFlow = path.includes('/session-ended');
    try {
      const { isSessionEndedRedirecting, isSessionEndedPath } = await import('../utils/sessionTimeoutBranding');
      isSessionEndedFlow = isSessionEndedFlow || isSessionEndedRedirecting() || isSessionEndedPath(path);
    } catch {
      /* ignore */
    }
    const reqUrl = String(error?.config?.url || '');
    const isPublicApi =
      reqUrl.includes('/public/') ||
      reqUrl.startsWith('/public/') ||
      reqUrl.includes('/members/directory/public') ||
      reqUrl.includes('/public-intake') ||
      reqUrl.startsWith('/public-intake');
    const publicPathPrefixes = [
      '/intake/',
      '/schools',
      '/kiosk',
      '/p/',
      '/pre-hire/',
      '/school-events/kiosk',
      '/join/supervision',
      '/join/team-meeting',
      '/interview/',
      '/school-onboarding',
      '/school-reinit',
      '/client-action',
      '/ca/',
      '/school-referral',
      '/family-documents/',
      '/family-introduction/'
    ];
    const isBrandedKioskPath =
      /\/[^/]+\/kiosk\/?$/.test(path) ||
      path.includes('/skill-builders/kiosk/') ||
      path.includes('/program-event/kiosk/') ||
      path.includes('/event-day-kiosk') ||
      path.includes('/school-events/kiosk');
    const isPublicPath =
      publicPathPrefixes.some((prefix) => path.startsWith(prefix)) ||
      /\/(?:tutoring)\/(?:invite|guest)(?:\/|$)/.test(path) ||
      /\/family-documents\//.test(path) ||
      /\/family-introduction\//.test(path) ||
      /\/join\/supervision\//.test(path) ||
      /\/join\/team-meeting\//.test(path) ||
      path.includes('/clubs') ||
      isBrandedKioskPath;
    const isPrehirePortalApi = reqUrl.includes('/prehire-portal/');
    const accountDisabled = securityCode === 'ACCOUNT_DISABLED' || securityCode === 'ACCOUNT_UNAVAILABLE';
    
    if (
      (error.response?.status === 401 || accountDisabled) &&
      !isLoginPage &&
      !isPublicAuthFormActive() &&
      !isPasswordlessLogin &&
      !isInitialSetup &&
      !isSessionEndedFlow &&
      !skipAuthRedirect &&
      !isSchoolOnboardingDemo &&
      !isPublicApi &&
      !isPublicPath &&
      !isPrehirePortalApi
    ) {
      // Post-login races (cookie not yet accepted, especially incognito): retry with Bearer.
      const retryCount = Number(error.config._authRetryCount || 0);
      if (!accountDisabled && (justLoggedIn || justLoggedInFresh) && retryCount < 3) {
        error.config._authRetryCount = retryCount + 1;
        error.config._retry = true;
        try {
          const storedToken = localStorage.getItem('authToken');
          if (storedToken) {
            error.config.headers = error.config.headers || {};
            error.config.headers.Authorization = `Bearer ${storedToken}`;
          }
        } catch {
          /* ignore */
        }
        const delayMs = 400 + (retryCount * 350);
        return new Promise((resolve) => {
          setTimeout(() => {
            resolve(api.request(error.config));
          }, delayMs);
        });
      }

      // Token is in HttpOnly cookie, so we only clear user state
      // Get user info before clearing to determine login redirect
      const storedUser = localStorage.getItem('user');
      let user = null;
      try {
        user = storedUser ? JSON.parse(storedUser) : null;
      } catch (e) {
        // Ignore parse errors
      }

      localStorage.removeItem('user');
      try {
        localStorage.removeItem('authToken');
        sessionStorage.removeItem('justLoggedIn');
        sessionStorage.removeItem('justLoggedInAt');
      } catch {
        /* ignore */
      }

      // Prefer current path slug so branded portals stay branded (e.g. /nlu/dashboard → /nlu/login)
      const { getLoginUrlForRedirect } = await import('../utils/loginRedirect');
      const loginUrl = getLoginUrlForRedirect(user);

      // Keep sessionId for activity logging
      window.location.href = loginUrl;
    }
    return Promise.reject(error);
  }
);

if(api.defaults?.adapter && typeof axios.getAdapter==='function') {
  const standardAdapter=api.defaults.adapter;
  api.defaults.adapter=createSharedReadAdapter(config=>axios.getAdapter(standardAdapter)(config),config=>api.getUri(config),sharedReadScope);
}

export default api;
