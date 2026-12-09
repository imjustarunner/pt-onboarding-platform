import { clearScheduleSummaryCache } from '../utils/scheduleSummaryCache';
import { clearUnifiedInboxCache } from '../utils/unifiedInboxCache';
import { clearClientManagementWorkspaces } from '../utils/clientManagementWorkspace.js';
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import api from '../services/api';
import { rememberVerifiedGoogleAccount } from '../utils/googleAccountMemory';
// loginRedirect is NOT statically imported here to avoid a circular-import TDZ with router/index.js.
// Use inline localStorage ops or dynamic imports for the two helpers we need.
function _storeUserAgencies(agencies) {
  try {
    if (Array.isArray(agencies) && agencies.length > 0) {
      localStorage.setItem('userAgencies', JSON.stringify(agencies));
    } else {
      localStorage.removeItem('userAgencies');
    }
  } catch { /* ignore */ }
}
function _clearStoredAgencies() {
  try { localStorage.removeItem('userAgencies'); } catch { /* ignore */ }
}
import { saveBiometricToken, clearBiometricToken } from '../utils/biometricAuth';
import {
  clearDemoWindowSession,
  getDemoWindowToken,
  getDemoWindowUser,
  getDemoWindowAgency,
  isDemoWindowSession,
  persistDemoWindowSession
} from '../utils/demoWindowSession';
import { isPrivilegedPresenceRole } from '../utils/presenceStatus';
import { openLogoutStatusPrompt } from '../utils/statusPromptBridge';
import { markSchoolPortalFirstLoginOnboarding } from '../utils/schoolPortalFirstLoginOnboarding';

export const useAuthStore = defineStore('auth', () => {
  // Token is now stored in HttpOnly cookie, not localStorage
  const token = ref(null); // Keep for backward compatibility check, but not used
  // Demo lab windows hydrate from sessionStorage so they never clobber the parent login.
  const storedUser = isDemoWindowSession()
    ? (getDemoWindowUser() || null)
    : (() => {
        try {
          const raw = localStorage.getItem('user');
          return raw ? JSON.parse(raw) : null;
        } catch {
          return null;
        }
      })();
  const user = ref(storedUser);
  const loginVisitId = ref(sessionStorage.getItem('eventSplashVisit') || crypto.randomUUID());
  sessionStorage.setItem('eventSplashVisit', loginVisitId.value);
  const lastVerifiedAt = ref(0);
  const lastVerifiedUserId = ref(null);
  let userRefreshGeneration = 0;

  const markStartupVerified = (serverUser = null) => {
    if (serverUser && typeof serverUser === 'object') {
      const prev = user.value || {};
      const merged = {
        ...prev,
        ...serverUser,
        capabilities: {
          ...(prev.capabilities || {}),
          ...(serverUser.capabilities || {})
        }
      };
      if (!Array.isArray(serverUser.credentialingAgencyIds) && Array.isArray(prev.credentialingAgencyIds)) {
        merged.credentialingAgencyIds = prev.credentialingAgencyIds;
      }
      if (!Array.isArray(serverUser.payrollAgencyIds) && Array.isArray(prev.payrollAgencyIds)) {
        merged.payrollAgencyIds = prev.payrollAgencyIds;
      }
      if (!Array.isArray(serverUser.departmentAgencyIds) && Array.isArray(prev.departmentAgencyIds)) {
        merged.departmentAgencyIds = prev.departmentAgencyIds;
      }
      user.value = merged;
      try { localStorage.setItem('user', JSON.stringify(merged)); } catch { /* ignore */ }
    }
    lastVerifiedAt.value = Date.now();
    lastVerifiedUserId.value = user.value?.id != null ? Number(user.value.id) : null;
  };

  const isRecentlyVerified = (maxAgeMs = 15000) => {
    const uid = user.value?.id != null ? Number(user.value.id) : null;
    return !!(uid && lastVerifiedUserId.value === uid && (Date.now() - lastVerifiedAt.value) < maxAgeMs);
  };
  if (isDemoWindowSession()) {
    token.value = getDemoWindowToken();
  }

  const isAuthenticated = computed(() => {
    // Token is in HttpOnly cookie, so we check user object only
    const hasUser = !!user.value && user.value.__schoolOnboardingDemoUser !== true;
    if (hasUser && !user.value.role) {
      console.warn('Auth: User object exists but no role property:', user.value);
    }
    return hasUser;
  });

  const setAuth = (newToken, newUser, sessionId = null) => {
    loginVisitId.value = crypto.randomUUID();
    sessionStorage.setItem('eventSplashVisit', loginVisitId.value);
    // Never persist parent-shared storage from a window-scoped demo lab session.
    if (isDemoWindowSession()) {
      persistDemoWindowSession({
        token: newToken,
        user: newUser,
        agency: getDemoWindowAgency(),
        targetPath: null
      });
      token.value = newToken || null;
      user.value = newUser || null;
      return;
    }

    // Store JWT for Capacitor/iOS (WKWebView can't reliably forward HttpOnly cookies cross-origin).
    // On web browsers the cookie is the primary auth mechanism; on native the header takes over.
    if (newToken) {
      try { localStorage.setItem('authToken', newToken); } catch { /* ignore */ }
    } else if (sessionId) {
      // A successful cookie-only login must not keep a prior account's Bearer token.
      try { localStorage.removeItem('authToken'); } catch { /* ignore */ }
    }
    token.value = newToken || null;
    const prevId = user.value?.id != null ? Number(user.value.id) : null;
    user.value = newUser;
    // Store user in localStorage (not sensitive, used for UI state)
    // Include username in stored user object
    if (newUser && !newUser.username) {
      newUser.username = newUser.email; // Fallback to email if username not provided
    }
    localStorage.setItem('user', JSON.stringify(newUser));
    if (sessionId) {
      localStorage.setItem('sessionId', sessionId);
    }

    const nextId = newUser?.id != null ? Number(newUser.id) : null;
    if (nextId != null && Number.isFinite(nextId) && (prevId == null || prevId !== nextId)) {
      try {
        // Dashboard My Schedule reads this once to snap stored week prefs to the current week.
        localStorage.setItem('pt.pendingScheduleWeekReset', '1');
      } catch {
        /* ignore */
      }
    }
  };

  /** Demo lab: bind auth to this browser window only (sessionStorage). */
  const setWindowScopedAuth = ({ token: launchToken, user: launchUser, agency = null, targetPath = null }) => {
    persistDemoWindowSession({
      token: launchToken,
      user: launchUser,
      agency,
      targetPath
    });
    token.value = launchToken || null;
    user.value = launchUser || null;
  };

  const clearAuth = () => {
    clearClientManagementWorkspaces();
    if (isDemoWindowSession()) {
      clearDemoWindowSession();
    }
    token.value = null;
    lastVerifiedAt.value = 0;
    lastVerifiedUserId.value = null;
    clearUnifiedInboxCache();
    clearScheduleSummaryCache();
    user.value = null;
    localStorage.removeItem('user');
    try {
      localStorage.removeItem('authToken');
      localStorage.removeItem('pt.pendingScheduleWeekReset');
      // Prevent stale org context bleeding across users (affects tenant switcher + X-Agency-Id header).
      localStorage.removeItem('currentAgency');
      _clearStoredAgencies();
    } catch {
      /* ignore */
    }
    // Don't remove sessionId - it's used for activity logging
    // Cookie is cleared by backend on logout
  };

  // NOTE: `email` param name kept for backward compatibility with callers.
  // This method now treats the first argument as a generic login identifier (username or email).
  const login = async (email, password, organizationSlug = null) => {
    try {
      const identifier = String(email || '').trim();
      console.log('Attempting login for:', identifier);
      let response;
      const orgSlug = organizationSlug ? String(organizationSlug).trim().toLowerCase() : null;
      
      // Try regular login first
      try {
        response = await api.post('/auth/login', { username: identifier, password, organizationSlug: orgSlug || undefined }, { skipAuthRedirect: true, ...(/^nlu(?:-|$)/.test(orgSlug||'')?{timeout:30000}:{}) });
      } catch (regularLoginError) {
        // If regular login fails, try approved employee login
        if (regularLoginError.response?.status === 403 && regularLoginError.response?.data?.error?.code === 'SSO_REQUIRED') {
          return {
            success: false,
            error: regularLoginError.response?.data?.error?.message || 'Google sign-in required.',
            code: 'SSO_REQUIRED'
          };
        }

        if (regularLoginError.response?.status === 401) {
          // Only fall back to approved employee login when the user truly does not exist in the users table.
          // IMPORTANT: If the user *does* exist but typed the wrong password, falling back can accidentally
          // log them in as an approved_employee and then most of the app 403s (no users-table id).
          const msg = String(regularLoginError.response?.data?.error?.message || '').toLowerCase();
          const looksLikeUserNotFound = msg.includes('user not found');
          const looksLikeEmail = identifier.includes('@');
          if (looksLikeUserNotFound && looksLikeEmail) {
            console.log('Regular login user not found, trying approved employee login...');
            try {
              response = await api.post('/auth/approved-employee-login', { email: identifier, password }, { skipAuthRedirect: true });
            } catch (approvedEmployeeError) {
              // Both failed, return the approved employee error (more specific)
              const errorMessage = approvedEmployeeError.response?.data?.error?.message || approvedEmployeeError.message || 'Login failed. Please check your credentials and try again.';
              return { 
                success: false, 
                error: errorMessage
              };
            }
          } else {
            // If it wasn't a "user not found" case, surface the regular login error (bad password, etc).
            const errorMessage = regularLoginError.response?.data?.error?.message || regularLoginError.message || 'Login failed. Please check your credentials and try again.';
            return {
              success: false,
              error: errorMessage
            };
          }
        } else {
          // Non-401 error from regular login, return it
          throw regularLoginError;
        }
      }
      
      console.log('Login response received:', { 
        hasToken: !!response.data.token, 
        hasUser: !!response.data.user,
        hasSessionId: !!response.data.sessionId,
        hasAgencies: !!response.data.agencies
      });
      
      if (!response.data.token || !response.data.user) {
        console.error('Invalid login response:', response.data);
        return { 
          success: false, 
          error: 'Invalid response from server. Please try again.' 
        };
      }
      
      // Keep localStorage.userAgencies aligned to THIS user so slug-resolution and
      // tenant switchers don't accidentally show a previous user's org list.
      _storeUserAgencies(Array.isArray(response.data.agencies) ? response.data.agencies : []);

      // Store agencies if provided (for approved employees with multiple agencies)
      if (response.data.agencies && response.data.agencies.length > 0) {
        response.data.user.agencyIds = response.data.agencies;
      }
      
      // Pass token explicitly so it can be stored in localStorage for Capacitor/iOS
      setAuth(response.data.token || null, response.data.user, response.data.sessionId);
      markSchoolPortalFirstLoginOnboarding(response.data.user, {
        isFirstLogin: response.data.isFirstLogin === true
      });

      // Persist token in secure Preferences so biometrics can unlock it on next open
      saveBiometricToken(response.data.token, response.data.user).catch(() => {});
      
      // Mark that we just logged in to help with cookie/Bearer timing (esp. incognito).
      try {
        sessionStorage.setItem('justLoggedIn', 'true');
        sessionStorage.setItem('justLoggedInAt', String(Date.now()));
      } catch { /* ignore */ }
      try {
        const { signalFreshLogin } = await import('../composables/useReminderSnooze.js');
        signalFreshLogin();
      } catch {
        // ignore
      }

      return { success: true, agencies: response.data.agencies };
    } catch (error) {
      // Log full error for debugging
      console.error('Login error:', error);
      console.error('Error response:', error.response?.data);
      console.error('Error status:', error.response?.status);
      console.error('Error message:', error.message);
      
      // Preserve the full error message for status-related errors
      const errorMessage = error.response?.data?.error?.message || error.message || 'Login failed. Please check your credentials and try again.';
      return { 
        success: false, 
        error: errorMessage,
        code: error.response?.data?.error?.code || null
      };
    }
  };

  const passwordlessLogin = async (email) => {
    try {
      const response = await api.post('/auth/passwordless-login', { email });
      setAuth(response.data.token || null, response.data.user, response.data.sessionId);
      markSchoolPortalFirstLoginOnboarding(response.data.user, {
        isFirstLogin: response.data.isFirstLogin === true
      });
      return { success: true };
    } catch (error) {
      return {
        success: false,
        error: error.response?.data?.error?.message || 'Login failed',
        requiresVerification: error.response?.data?.error?.requiresVerification || false
      };
    }
  };

  const refreshUser = async () => {
    const generation = ++userRefreshGeneration;
    try {
      // Fetch current user data from backend to get updated role
      const response = await api.get('/users/me', { skipGlobalLoading: true });
      if (generation !== userRefreshGeneration) return user.value;
      if (response.data) {
        // Merge to avoid dropping client-side-only fields (e.g., approved employee agencyIds).
        // Deep-merge capabilities so a partial /users/me response cannot wipe agency-scoped flags.
        const prev = user.value || {};
        const next = response.data || {};
        const merged = {
          ...prev,
          ...next,
          capabilities: {
            ...(prev.capabilities || {}),
            ...(next.capabilities || {})
          }
        };
        // Prefer server agency-id lists when present; otherwise keep prior session values.
        if (!Array.isArray(next.credentialingAgencyIds) && Array.isArray(prev.credentialingAgencyIds)) {
          merged.credentialingAgencyIds = prev.credentialingAgencyIds;
        }
        if (!Array.isArray(next.payrollAgencyIds) && Array.isArray(prev.payrollAgencyIds)) {
          merged.payrollAgencyIds = prev.payrollAgencyIds;
        }
        if (!Array.isArray(next.departmentAgencyIds) && Array.isArray(prev.departmentAgencyIds)) {
          merged.departmentAgencyIds = prev.departmentAgencyIds;
        }
        user.value = merged;
        localStorage.setItem('user', JSON.stringify(merged));
        if (next.authMethod === 'google' && !isDemoWindowSession()) {
          // Existing Google sessions (including a reload without sso=1) must also
          // establish the account card before a later logout/timeout clears user.
          const { useBrandingStore } = await import('./branding');
          const branding = useBrandingStore();
          const orgSlug = branding.activeRouteSlug || branding.portalHostPortalUrl;
          rememberVerifiedGoogleAccount({ user: next, authMethod: next.authMethod, orgSlug, remember: next.rememberGoogle !== false, agencies: branding.portalAgency ? [branding.portalAgency] : [] });
        }
        console.log('User data refreshed. New role:', merged.role);
        return merged;
      }
    } catch (err) {
      if (generation !== userRefreshGeneration) return user.value;
      console.error('Failed to refresh user data:', err);
      // Only logout on authentication errors (401), not network/server errors
      // This prevents false logouts from temporary issues
      if (err.response?.status === 401) {
        await logout('token_refresh_failed');
      } else {
        // For other errors (network, 500, etc.), just log and continue
        // The user remains logged in and can retry later
        console.warn('User data refresh failed but user remains authenticated:', err.message);
      }
    }
  };

  const logout = async (reason = 'user_logout', options = {}) => {
    try {
      // Privileged roles: optional status prompt before leaving (manual logout only)
      if (
        !options.skipStatusPrompt &&
        reason === 'user_logout' &&
        user.value &&
        isPrivilegedPresenceRole(user.value.role)
      ) {
        try {
          const proceed = await openLogoutStatusPrompt({ userId: user.value?.id || null });
          if (!proceed) return;
        } catch {
          /* continue with logout */
        }
      }

      // Stop idle tracking only once logout is confirmed (not before the status prompt).
      try {
        const { stopActivityTracking } = await import('../utils/activityTracker');
        stopActivityTracking();
      } catch {
        /* ignore */
      }

      // Get session ID from localStorage if available
      const sessionId = localStorage.getItem('sessionId');

      // Get user info before clearing to determine login redirect
      const currentUser = user.value;

      // Always ask backend to clear auth cookie before redirect.
      // sessionId can be null; cookie invalidation still matters.
      // skipGlobalLoading: teardown must not toggle the page loader (Vue patch races).
      try {
        await Promise.race([
          api.post(
            '/auth/logout',
            { sessionId, reason },
            { skipAuthRedirect: true, skipGlobalLoading: true }
          ),
          new Promise((_, reject) => setTimeout(() => reject(new Error('logout_timeout')), 3000))
        ]);
      } catch (err) {
        // 401 is fine — session may already be gone.
        if (err?.message !== 'logout_timeout' && err?.response?.status !== 401) {
          console.error('Failed to log logout event:', err);
        }
      }

      // The authenticated logout handler also clears live presence.

      // Resolve login URL before clearing auth/localStorage helpers.
      let loginUrl = options.redirectTo || null;
      if (!loginUrl && String(currentUser?.role || '').toLowerCase() === 'super_admin') {
        loginUrl = '/login';
      }
      if (!loginUrl) {
        try {
          const { default: router } = await import('../router');
          const current = router.currentRoute?.value || null;
          const slug = typeof current?.params?.organizationSlug === 'string'
            ? String(current.params.organizationSlug).trim().toLowerCase()
            : '';
          const parentSlug = typeof current?.params?.parentOrgSlug === 'string'
            ? String(current.params.parentOrgSlug).trim().toLowerCase()
            : '';
          if (slug) {
            const { buildOrgLoginPath } = await import('../utils/orgLoginPath');
            const { getCurrentPortalSlugFromHostCache } = await import('../utils/loginRedirect');
            const { useBrandingStore } = await import('./branding');
            const brandingStore = useBrandingStore();
            const hostImplied =
              String(
                brandingStore.portalHostPortalUrl || getCurrentPortalSlugFromHostCache() || ''
              )
                .trim()
                .toLowerCase() || null;
            loginUrl = buildOrgLoginPath(slug, parentSlug || null, hostImplied);
          }
        } catch {
          // Ignore and fall back below.
        }
      }

      const { getLoginUrlForRedirect } = await import('../utils/loginRedirect');
      if (!loginUrl) {
        loginUrl = getLoginUrlForRedirect(currentUser);
      }
      if (window.location.pathname.startsWith('/schoolcarebridge') || ['schoolcarebridge.org','www.schoolcarebridge.org','app.schoolcarebridge.org'].includes(window.location.hostname)) {
        const { schoolCareBridgeExternalPath } = await import('../utils/schoolCareBridge');
        loginUrl = String(options.redirectTo || '').startsWith('/session-ended?')
          ? schoolCareBridgeExternalPath('/schoolcarebridge' + options.redirectTo)
          : getLoginUrlForRedirect(currentUser);
      }
      _clearStoredAgencies();

      localStorage.removeItem('sessionId');
      clearAuth();
      clearBiometricToken().catch(() => {});

      // Hard navigation only — SPA router.replace during auth teardown races Vue's patcher
      // (emitsOptions / __vnode null) and can leave the status modal / app stuck.
      window.location.assign(loginUrl || '/login');
    } catch (err) {
      console.error('Error during logout:', err);
      // Final fallback: still preserve branded portal login when possible.
      try {
        const { getLoginUrlForRedirect } = await import('../utils/loginRedirect');
        window.location.href = getLoginUrlForRedirect(user.value);
      } catch {
        window.location.href = '/login';
      }
    }
  };

  // Token is now in HttpOnly cookie, so no need to set Authorization header
  // Cookies are sent automatically with withCredentials: true in api.js

  return {
    token,
    user,
    isAuthenticated,
    setAuth,
    loginVisitId,
    setWindowScopedAuth,
    clearAuth,
    login,
    passwordlessLogin,
    logout,
    refreshUser,
    markStartupVerified,
    isRecentlyVerified
  };
});
