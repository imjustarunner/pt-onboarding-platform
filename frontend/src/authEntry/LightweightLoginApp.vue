<template>
  <div class="lw-shell" :style="themeVars">
    <main class="lw-card" :aria-busy="submitting ? 'true' : 'false'">
      <header class="lw-header">
        <div class="lw-top-row">
          <span class="lw-product-pill">{{ productLabel }}</span>
          <button
            v-if="showLanguageToggle"
            type="button"
            class="lw-lang-btn"
            :aria-label="locale === 'es' ? 'Switch to English' : 'Cambiar a Español'"
            @click="toggleLocale"
          >
            {{ locale === 'es' ? 'English' : 'Español' }}
          </button>
        </div>

        <div v-if="logoUrl && !logoFailed" class="lw-logo-wrap">
          <img
            :src="logoUrl"
            :alt="displayTitle"
            class="lw-logo"
            width="160"
            height="56"
            decoding="async"
            @error="logoFailed = true"
          />
        </div>
        <h1 class="lw-title">{{ displayTitle }}</h1>
        <p class="lw-subtitle">{{ subtitleText }}</p>
      </header>

      <div v-if="connectionNotice" class="lw-banner lw-banner-warn" role="status">
        <span>{{ connectionNotice }}</span>
        <button type="button" class="lw-link-btn" @click="loadBranding">
          {{ copy.retry }}
        </button>
      </div>

      <div v-if="errorMessage" class="lw-banner lw-banner-error" role="alert">
        {{ errorMessage }}
      </div>

      <div v-if="successMessage" class="lw-banner lw-banner-success" role="status">
        {{ successMessage }}
      </div>

      <!-- Optional multi-organization selector returned by /auth/identify -->
      <div v-if="orgChoices.length > 0" class="lw-choices" role="region" :aria-label="copy.chooseOrg">
        <p class="lw-choices-label">{{ copy.chooseOrg }}</p>
        <button
          v-for="choice in orgChoices"
          :key="choice.slug || choice.id"
          type="button"
          class="lw-choice-btn"
          @click="selectOrganizationChoice(choice)"
        >
          <span>{{ choice.name || choice.slug }}</span>
          <span aria-hidden="true">&rarr;</span>
        </button>
      </div>

      <!-- Main Login Form -->
      <form v-if="!recoveryMode" class="lw-form" novalidate @submit.prevent="handleSubmit">
        <div class="lw-field">
          <label for="lw-username" class="lw-label">{{ copy.usernameLabel }}</label>
          <input
            id="lw-username"
            ref="usernameInput"
            v-model.trim="username"
            type="text"
            name="username"
            inputmode="email"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            required
            :disabled="submitting"
            :placeholder="copy.usernamePlaceholder"
            class="lw-input"
          />
        </div>

        <div class="lw-field">
          <div class="lw-label-row">
            <label for="lw-password" class="lw-label">{{ copy.passwordLabel }}</label>
            <button
              type="button"
              class="lw-link-btn"
              :disabled="submitting"
              @click="openRecovery"
            >
              {{ copy.forgotPassword }}
            </button>
          </div>
          <div class="lw-password-wrap">
            <input
              id="lw-password"
              v-model="password"
              :type="showPassword ? 'text' : 'password'"
              name="password"
              autocomplete="current-password"
              required
              :disabled="submitting"
              :placeholder="copy.passwordPlaceholder"
              class="lw-input lw-input-pw"
              @focus.once="warmFullApp"
            />
            <button
              type="button"
              class="lw-toggle-pw"
              :aria-label="showPassword ? copy.hidePassword : copy.showPassword"
              :disabled="submitting"
              @click="showPassword = !showPassword"
            >
              {{ showPassword ? copy.hide : copy.show }}
            </button>
          </div>
        </div>

        <button
          type="submit"
          class="lw-submit"
          :disabled="submitting || !username || !password"
        >
          <span v-if="submitting" class="lw-spinner" aria-hidden="true"></span>
          <span>{{ submitting ? copy.signingIn : copy.signIn }}</span>
        </button>

        <button
          v-if="googleSsoUrl"
          type="button"
          class="lw-sso-btn"
          :disabled="submitting"
          @click="continueWithGoogle"
        >
          {{ copy.continueGoogle }}
        </button>
      </form>

      <!-- Inline Password Recovery Form -->
      <form v-else class="lw-form" novalidate @submit.prevent="handleRecoverySubmit">
        <div class="lw-field">
          <label for="lw-recovery-username" class="lw-label">{{ copy.recoveryEmailLabel }}</label>
          <input
            id="lw-recovery-username"
            v-model.trim="recoveryUsername"
            type="text"
            name="recoveryUsername"
            inputmode="email"
            autocomplete="username"
            autocapitalize="none"
            spellcheck="false"
            required
            :disabled="submitting"
            :placeholder="copy.usernamePlaceholder"
            class="lw-input"
          />
        </div>

        <button
          type="submit"
          class="lw-submit"
          :disabled="submitting || !recoveryUsername"
        >
          <span v-if="submitting" class="lw-spinner" aria-hidden="true"></span>
          <span>{{ submitting ? copy.sending : copy.sendResetLink }}</span>
        </button>

        <button
          type="button"
          class="lw-secondary-btn"
          :disabled="submitting"
          @click="closeRecovery"
        >
          {{ copy.backToSignIn }}
        </button>
      </form>

      <footer class="lw-footer">
        <button
          type="button"
          class="lw-footer-link"
          :disabled="submitting"
          @click="openFullLoginOptions"
        >
          {{ copy.moreOptions }}
        </button>
      </footer>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue';
import { resolvePostLoginDestination, sanitizeRedirectPath } from './routeClassifier.js';

const props = defineProps({
  product: { type: String, default: 'portal' },
  slug: { type: String, default: '' },
  redirect: { type: String, default: '' },
  host: { type: String, default: '' },
  initialNotice: { type: String, default: '' },
  onAuthenticated: { type: Function, required: true },
  onRequestFullLogin: { type: Function, required: true }
});

const COPY = {
  en: {
    signIn: 'Sign In',
    signingIn: 'Signing in…',
    usernameLabel: 'Email or username',
    usernamePlaceholder: 'name@example.com',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter your password',
    forgotPassword: 'Forgot password?',
    show: 'Show',
    hide: 'Hide',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    continueGoogle: 'Continue with Google',
    moreOptions: 'Other sign-in & recovery options',
    chooseOrg: 'Choose your organization',
    recoveryEmailLabel: 'Account email or username',
    sendResetLink: 'Send reset instructions',
    sending: 'Sending…',
    backToSignIn: 'Back to sign in',
    retry: 'Retry',
    slowConnection: 'Connection is slow. You can still sign in below.',
    loginTimeout: 'The sign-in request timed out. Please check your connection and try again.',
    networkError: 'Unable to reach the server. Please check your connection and try again.',
    invalidCredentials: 'Invalid email, username, or password.',
    recoverySent: 'If an account matches that address, reset instructions have been sent.',
    subtitles: {
      auricwell: 'Sign in to your family care portal',
      plotline: 'Sign in to PlotLine People Operations',
      schoolcarebridge: 'Sign in to SchoolCareBridge',
      portal: 'Sign in to your account'
    }
  },
  es: {
    signIn: 'Iniciar sesión',
    signingIn: 'Iniciando sesión…',
    usernameLabel: 'Correo electrónico o usuario',
    usernamePlaceholder: 'nombre@ejemplo.com',
    passwordLabel: 'Contraseña',
    passwordPlaceholder: 'Ingresa tu contraseña',
    forgotPassword: '¿Olvidaste tu contraseña?',
    show: 'Mostrar',
    hide: 'Ocultar',
    showPassword: 'Mostrar contraseña',
    hidePassword: 'Ocultar contraseña',
    continueGoogle: 'Continuar con Google',
    moreOptions: 'Otras opciones de acceso y recuperación',
    chooseOrg: 'Selecciona tu organización',
    recoveryEmailLabel: 'Correo o usuario de la cuenta',
    sendResetLink: 'Enviar instrucciones',
    sending: 'Enviando…',
    backToSignIn: 'Volver al inicio de sesión',
    retry: 'Reintentar',
    slowConnection: 'La conexión está lenta. Aún puedes iniciar sesión abajo.',
    loginTimeout: 'La solicitud tardó demasiado. Verifica tu conexión e inténtalo de nuevo.',
    networkError: 'No se pudo conectar al servidor. Verifica tu conexión e inténtalo de nuevo.',
    invalidCredentials: 'Correo, usuario o contraseña incorrectos.',
    recoverySent: 'Si existe una cuenta con ese correo, enviamos las instrucciones de recuperación.',
    subtitles: {
      auricwell: 'Inicia sesión en tu portal familiar',
      plotline: 'Inicia sesión en PlotLine People Operations',
      schoolcarebridge: 'Inicia sesión en SchoolCareBridge',
      portal: 'Inicia sesión en tu cuenta'
    }
  }
};

const activeSlug = ref(String(props.slug || '').trim().toLowerCase());
const locale = ref('en');
const username = ref('');
const password = ref('');
const showPassword = ref(false);
const submitting = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const connectionNotice = ref(props.initialNotice || '');
const recoveryMode = ref(false);
const recoveryUsername = ref('');
const orgChoices = ref([]);
const googleSsoUrl = ref('');
const logoFailed = ref(false);
const usernameInput = ref(null);

const theme = ref({
  name: '',
  logoUrl: '',
  primaryColor: '',
  secondaryColor: '',
  agencyId: null
});

const copy = computed(() => COPY[locale.value] || COPY.en);
const showLanguageToggle = computed(() => (
  props.product === 'auricwell' || /^\/(?:[^/]+\/)?guardian(?:\/|$)/i.test(props.redirect || '')
));

const productLabel = computed(() => {
  if (props.product === 'auricwell') return 'AuricWell';
  if (props.product === 'plotline') return 'PlotLine';
  if (props.product === 'schoolcarebridge') return 'SchoolCareBridge';
  return theme.value.name || 'Portal';
});

const displayTitle = computed(() => {
  if (theme.value.name) return theme.value.name;
  if (props.product === 'plotline') return 'PlotLine';
  if (props.product === 'schoolcarebridge') return 'SchoolCareBridge';
  if (props.product === 'auricwell') return activeSlug.value ? activeSlug.value.toUpperCase() : 'AuricWell';
  return activeSlug.value ? activeSlug.value.toUpperCase() : 'Portal';
});

const subtitleText = computed(() => (
  copy.value.subtitles[props.product] || copy.value.subtitles.portal
));

const logoUrl = computed(() => {
  const raw = String(theme.value.logoUrl || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw) || raw.startsWith('/')) return raw;
  return `/uploads/${raw.replace(/^uploads\//, '')}`;
});

const themeVars = computed(() => {
  const defaults = {
    auricwell: { primary: '#1E4E5F', bg: '#F4F7F6' },
    plotline: { primary: '#1D2633', bg: '#F5F6F8' },
    schoolcarebridge: { primary: '#1B4965', bg: '#F3F7FA' },
    portal: { primary: '#1D2633', bg: '#F8FAFC' }
  }[props.product] || { primary: '#1D2633', bg: '#F8FAFC' };
  const primary = /^#[0-9a-f]{3,8}$/i.test(theme.value.primaryColor || '')
    ? theme.value.primaryColor
    : defaults.primary;
  return {
    '--lw-primary': primary,
    '--lw-bg': defaults.bg
  };
});

function toggleLocale() {
  locale.value = locale.value === 'es' ? 'en' : 'es';
  try { localStorage.setItem('familyPortalLocale', locale.value); } catch { /* optional */ }
}

let fullAppWarmStarted = false;
function warmFullApp() {
  if (fullAppWarmStarted) return;
  fullAppWarmStarted = true;
  // Warm the full application bundle only after the visitor actively engages
  // with password entry so cold login transfer remains minimal.
  void import('../bootstrapFullApp.js').catch(() => {});
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      credentials: 'include',
      ...options,
      headers: {
        Accept: 'application/json',
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      },
      signal: controller.signal
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function applyThemePayload(data) {
  if (!data || typeof data !== 'object') return;
  const agency = data.agency || data;
  const colorPalette = typeof agency.color_palette === 'string'
    ? (() => { try { return JSON.parse(agency.color_palette); } catch { return {}; } })()
    : (agency.color_palette || data.colorPalette || {});
  const name = String(agency.name || data.organizationName || data.name || '').trim();
  const logo = String(
    data.logoUrl || agency.logo_url || agency.logoUrl || data.platformLogoUrl || ''
  ).trim();
  const primary = String(
    data.primaryColor || colorPalette?.primary || agency.primary_color || ''
  ).trim();
  theme.value = {
    name: name || theme.value.name,
    logoUrl: logo || theme.value.logoUrl,
    primaryColor: primary || theme.value.primaryColor,
    secondaryColor: String(colorPalette?.secondary || '').trim(),
    agencyId: agency.id || data.agencyId || null
  };
  logoFailed.value = false;
  if (name) {
    document.title = `${name} — ${copy.value.signIn}`;
  }
  // Cache resolved theme so full-app boot can reuse it without re-fetching.
  try {
    window.__PT_LOGIN_THEME__ = { slug: activeSlug.value, data, fetchedAt: Date.now() };
  } catch { /* ignore */ }
}

async function loadBranding() {
  connectionNotice.value = '';
  const slug = activeSlug.value;
  try {
    if (slug) {
      const res = await fetchJsonWithTimeout(
        `/api/agencies/portal/${encodeURIComponent(slug)}/login-theme`,
        { method: 'GET' },
        8000
      );
      if (res.ok && res.data) {
        applyThemePayload(res.data);
      }
      return;
    }
    const host = String(props.host || window.location.hostname || '').trim().toLowerCase();
    if (host && host !== 'localhost' && host !== '127.0.0.1') {
      const res = await fetchJsonWithTimeout(
        `/api/agencies/portal/host?host=${encodeURIComponent(host)}`,
        { method: 'GET' },
        8000
      );
      if (res.ok && res.data) {
        if (res.data.portal_url || res.data.slug) {
          activeSlug.value = String(res.data.portal_url || res.data.slug).trim().toLowerCase();
        }
        applyThemePayload(res.data);
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') {
      connectionNotice.value = copy.value.slowConnection;
    }
  }
}

function selectOrganizationChoice(choice) {
  const nextSlug = String(choice?.slug || choice?.portalUrl || '').trim().toLowerCase();
  if (nextSlug) {
    activeSlug.value = nextSlug;
    orgChoices.value = [];
    void loadBranding();
  }
}

function continueWithGoogle() {
  if (!googleSsoUrl.value) return;
  window.location.assign(googleSsoUrl.value);
}

function openRecovery() {
  recoveryMode.value = true;
  recoveryUsername.value = username.value;
  errorMessage.value = '';
  successMessage.value = '';
}

function closeRecovery() {
  recoveryMode.value = false;
  errorMessage.value = '';
  successMessage.value = '';
}

async function handleRecoverySubmit() {
  if (submitting.value || !recoveryUsername.value) return;
  submitting.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const endpoint = props.product === 'auricwell'
      ? '/api/auth/request-guardian-temp-password'
      : '/api/auth/request-password-reset';
    const res = await fetchJsonWithTimeout(
      endpoint,
      {
        method: 'POST',
        body: JSON.stringify({
          username: recoveryUsername.value,
          email: recoveryUsername.value,
          organizationSlug: activeSlug.value || undefined
        })
      },
      12000
    );
    if (!res.ok) {
      errorMessage.value = res.data?.error?.message || copy.value.networkError;
      return;
    }
    successMessage.value = copy.value.recoverySent;
  } catch (err) {
    errorMessage.value = err?.name === 'AbortError' ? copy.value.loginTimeout : copy.value.networkError;
  } finally {
    submitting.value = false;
  }
}

function openFullLoginOptions() {
  const url = new URL(window.location.href);
  url.searchParams.set('fullLogin', '1');
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  void props.onRequestFullLogin();
}

async function handleSubmit() {
  if (submitting.value || !username.value || !password.value) return;
  submitting.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  orgChoices.value = [];
  googleSsoUrl.value = '';

  const orgSlug = activeSlug.value || undefined;
  const payload = {
    username: username.value,
    password: password.value,
    organizationSlug: orgSlug
  };

  try {
    let res = await fetchJsonWithTimeout('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload)
    }, 15000);

    // Handle SSO-only org accounts cleanly
    if (res.status === 403 && res.data?.error?.code === 'SSO_REQUIRED') {
      const slugForSso = orgSlug || res.data?.error?.organizationSlug || '';
      const nextParam = props.redirect ? `&next=${encodeURIComponent(sanitizeRedirectPath(props.redirect))}` : '';
      googleSsoUrl.value = `/api/auth/google/start?orgSlug=${encodeURIComponent(slugForSso)}${nextParam}`;
      errorMessage.value = res.data?.error?.message || 'Google sign-in is required for this account.';
      return;
    }

    // Approved-employee fallback ONLY when user is truly not found in users table
    if (res.status === 401) {
      const msg = String(res.data?.error?.message || '').toLowerCase();
      if (msg.includes('user not found') && username.value.includes('@')) {
        res = await fetchJsonWithTimeout('/api/auth/approved-employee-login', {
          method: 'POST',
          body: JSON.stringify({ email: username.value, password: password.value })
        }, 15000);
      }
    }

    if (!res.ok) {
      if (Array.isArray(res.data?.choices) && res.data.choices.length > 0) {
        orgChoices.value = res.data.choices;
      }
      errorMessage.value = res.data?.error?.message || copy.value.invalidCredentials;
      return;
    }

    const data = res.data || {};
    if (!data.user) {
      errorMessage.value = 'Invalid response from server. Please try again.';
      return;
    }

    // Persist auth state identically to useAuthStore.setAuth so full app boots seamlessly.
    const userObj = { ...data.user };
    if (Array.isArray(data.agencies) && data.agencies.length > 0) {
      userObj.agencyIds = data.agencies;
    }
    try {
      localStorage.setItem('user', JSON.stringify(userObj));
      localStorage.setItem('userAgencies', JSON.stringify(Array.isArray(data.agencies) ? data.agencies : []));
      if (data.token) localStorage.setItem('authToken', String(data.token));
      if (data.sessionId) localStorage.setItem('sessionId', String(data.sessionId));
      localStorage.setItem('lastActivity', String(Date.now()));
    } catch { /* storage quota fallback */ }

    const destination = resolvePostLoginDestination({
      user: userObj,
      slug: activeSlug.value,
      product: props.product,
      redirect: props.redirect,
      hostname: props.host || window.location.hostname
    });

    // Pass pre-verified identity and start guardian overview prefetch in parallel
    // while bootstrapFullApp downloads.
    window.__PT_PREVERIFIED_USER__ = { user: userObj, verifiedAt: Date.now() };
    const role = String(userObj.role || '').toLowerCase();
    if (
      (role === 'client_guardian' || role === 'guardian' || role === 'client') &&
      !userObj.requiresPasswordChange
    ) {
      const headers = { Accept: 'application/json' };
      if (data.token) headers.Authorization = `Bearer ${data.token}`;
      window.__PT_PREFETCH_GUARDIAN_OVERVIEW__ = fetch('/api/guardian-portal/overview', {
        credentials: 'include',
        headers
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    }

    await props.onAuthenticated({ user: userObj, destination });
  } catch (err) {
    errorMessage.value = err?.name === 'AbortError' ? copy.value.loginTimeout : copy.value.networkError;
  } finally {
    submitting.value = false;
  }
}

onMounted(() => {
  try {
    const saved = localStorage.getItem('familyPortalLocale');
    if (saved === 'es' || saved === 'en') locale.value = saved;
  } catch { /* ignore */ }
  document.title = `${displayTitle.value} — ${copy.value.signIn}`;
  void loadBranding();
});
</script>

<style scoped>
.lw-shell {
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 20px 16px;
  box-sizing: border-box;
  background: var(--lw-bg, #f8fafc);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, system-ui, sans-serif;
  color: #0f172a;
}

.lw-card {
  width: 100%;
  max-width: 420px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 28px 24px 22px;
  box-sizing: border-box;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
}

.lw-header {
  text-align: center;
  margin-bottom: 22px;
}

.lw-top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.lw-product-pill {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.03em;
  color: var(--lw-primary, #1d2633);
  background: #f1f5f9;
  padding: 4px 10px;
  border-radius: 999px;
}

.lw-lang-btn {
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 8px;
  cursor: pointer;
}

.lw-logo-wrap {
  display: flex;
  justify-content: center;
  margin-bottom: 10px;
}

.lw-logo {
  max-height: 52px;
  max-width: 180px;
  width: auto;
  height: auto;
  object-fit: contain;
}

.lw-title {
  margin: 0 0 6px;
  font-size: 22px;
  font-weight: 700;
  line-height: 1.25;
  color: #0f172a;
}

.lw-subtitle {
  margin: 0;
  font-size: 14px;
  color: #475569;
  line-height: 1.45;
}

.lw-banner {
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 1.4;
  margin-bottom: 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.lw-banner-error {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fecaca;
}

.lw-banner-warn {
  background: #fffbeb;
  color: #92400e;
  border: 1px solid #fde68a;
}

.lw-banner-success {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #bbf7d0;
}

.lw-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.lw-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lw-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.lw-label {
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
}

.lw-input {
  width: 100%;
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  font-size: 16px;
  color: #0f172a;
  background: #ffffff;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.lw-input:focus {
  border-color: var(--lw-primary, #1d2633);
  box-shadow: 0 0 0 3px rgba(30, 78, 95, 0.15);
}

.lw-password-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.lw-input-pw {
  padding-right: 68px;
}

.lw-toggle-pw {
  position: absolute;
  right: 8px;
  border: 0;
  background: transparent;
  color: #475569;
  font-size: 13px;
  font-weight: 600;
  padding: 6px 8px;
  cursor: pointer;
}

.lw-submit {
  width: 100%;
  min-height: 46px;
  border: 0;
  border-radius: 10px;
  background: var(--lw-primary, #1d2633);
  color: #ffffff;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.lw-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.lw-secondary-btn,
.lw-sso-btn {
  width: 100%;
  min-height: 44px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  background: #ffffff;
  color: #0f172a;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.lw-link-btn {
  border: 0;
  background: transparent;
  color: var(--lw-primary, #1d2633);
  font-size: 13px;
  font-weight: 600;
  padding: 0;
  cursor: pointer;
  text-decoration: underline;
}

.lw-choices {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 16px;
}

.lw-choices-label {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}

.lw-choice-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  background: #f8fafc;
  font-size: 14px;
  font-weight: 600;
  color: #0f172a;
  cursor: pointer;
}

.lw-footer {
  margin-top: 18px;
  padding-top: 14px;
  border-top: 1px solid #f1f5f9;
  text-align: center;
}

.lw-footer-link {
  border: 0;
  background: transparent;
  color: #64748b;
  font-size: 13px;
  cursor: pointer;
  text-decoration: underline;
}

.lw-spinner {
  width: 15px;
  height: 15px;
  border: 2px solid rgba(255, 255, 255, 0.4);
  border-top-color: #ffffff;
  border-radius: 50%;
  animation: lw-spin 0.7s linear infinite;
}

@keyframes lw-spin {
  to { transform: rotate(360deg); }
}
</style>
