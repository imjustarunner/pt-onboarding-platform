<template>
  <component
    :lang="authLocale"
    :is="isFundThredLogin ? FundThredLoginShell : isPlatformLogin ? HqLoginShell : 'div'"
    class="login-page"
    :class="{ 'login-page--auricwell': isAuricWellLogin, 'login-page--sstc': isSSTCLogin, 'login-page--app-like': isAppLike, 'login-page--platform': isPlatformLogin, 'login-page--tenant-video': showTenantLoginVideo, 'login-page--tisi-video': showTisiLoginVideo, 'login-page--nlu-video': showNluLoginVideo, 'login-page--video-auth': useVideoAuthLayout }"
    :style="tenantLoginPageStyle"
    @security="openLoginSecurity"
  >
    <video
      v-if="tenantLoginVideoWideSrc"
      ref="tenantLoginVideoWideRef"
      class="login-bg-video login-bg-video--wide login-bg-video--tenant"
      autoplay
      muted
      loop
      playsinline
      preload="auto"
      disablepictureinpicture
      aria-hidden="true"
      :poster="tenantLoginPosterWide"
    >
      <source :src="tenantLoginVideoWideSrc" type="video/mp4" />
    </video>
    <video
      v-if="tenantLoginVideoNarrowSrc"
      ref="tenantLoginVideoNarrowRef"
      class="login-bg-video login-bg-video--narrow login-bg-video--tenant"
      autoplay
      muted
      loop
      playsinline
      preload="auto"
      disablepictureinpicture
      aria-hidden="true"
      :poster="tenantLoginPosterNarrow"
    >
      <source :src="tenantLoginVideoNarrowSrc" type="video/mp4" />
    </video>
    <div v-if="showAppPreviewToggle && !isPlatformLogin" class="app-preview-toggle-group" aria-label="Local preview mode">
      <button
        type="button"
        class="app-preview-toggle"
        :class="{ active: appPreviewMode === 'off' }"
        @click="setAppPreviewMode('off')"
        title="Show web login preview"
      >
        Preview: Web
      </button>
      <button
        type="button"
        class="app-preview-toggle"
        :class="{ active: appPreviewMode === 'phone' }"
        @click="setAppPreviewMode('phone')"
        title="Show phone app preview"
      >
        Preview: App
      </button>
      <button
        type="button"
        class="app-preview-toggle"
        :class="{ active: appPreviewMode === 'ipad' }"
        @click="setAppPreviewMode('ipad')"
        title="Show iPad app preview"
      >
        Preview: iPad
      </button>
    </div>
    <div class="login-container" :class="{ 'login-container--app': isAppLike, 'login-container--ipad': isIpadPreviewMode }" :style="loginContainerStyle">
      <aside v-if="showTenantVideoHero" class="video-auth-hero">
        <div class="video-auth-hero__brand">
          <img
            v-if="displayLogoUrl"
            :src="displayLogoUrl"
            :alt="displayTitle"
            class="video-auth-hero__logo"
            @error="handleLogoError"
          />
        </div>
        <div class="video-auth-hero__content">
          <h1 class="video-auth-hero__title">{{ returningAccountGreeting }}</h1>
          <p class="video-auth-hero__subtitle">{{ tenantVideoAuthSubtitle }}</p>
        </div>
      </aside>
      <div class="login-card" :class="{ 'login-card--wide': intakesPanelOpen && showIntakesTrigger, 'login-card--app': isAppLike, 'login-card--ipad': isIpadPreviewMode }">
        <AuricWellAuthBrand v-if="isAuricWellLogin" />
        <SchoolCareBridgeBrand v-if="isLegacySchoolLogin" compact style="margin: 0 auto 18px" />
        <div v-if="isIpadPreviewMode && !loginParentBranding" class="ipad-hero-panel">
          <img
            v-if="displayLogoUrl"
            :src="displayLogoUrl"
            :alt="SUMMIT_STATS_TEAM_CHALLENGE_NAME"
            class="ipad-hero-logo"
            @error="handleLogoError"
          />
          <div class="ipad-hero-copy">
            <p class="subtitle">{{ primaryLoginSubtitle }}</p>
          </div>
        </div>
        <div
          v-if="!isFundThredLogin && loginParentBranding && (loginParentBranding.name || loginParentBranding.logoUrl)"
          class="login-dual-brand"
        >
          <div class="login-dual-brand__col">
            <span class="login-dual-brand__label">Service partner</span>
            <img
              v-if="loginParentBranding.logoUrl"
              :src="loginParentBranding.logoUrl"
              alt=""
              class="login-dual-brand__logo"
              @error="handleLogoError"
            />
            <div v-if="loginParentBranding.name" class="login-dual-brand__name">{{ loginParentBranding.name }}</div>
          </div>
          <div class="login-dual-brand__divider" aria-hidden="true" />
          <div class="login-dual-brand__col">
            <span class="login-dual-brand__label">School</span>
            <img
              v-if="displayLogoUrl"
              :src="displayLogoUrl"
              alt=""
              class="login-dual-brand__logo"
              @error="handleLogoError"
            />
            <div v-if="loginTheme?.agency?.name" class="login-dual-brand__name">{{ loginTheme.agency.name }}</div>
          </div>
        </div>

        <!-- Summit Stats + club dual-brand split (shown after username verify when we know the club context) -->
        <div
          v-else-if="isSSTCLogin && sstcClubBranding && (sstcClubBranding.logoUrl || sstcClubBranding.name)"
          class="login-dual-brand login-dual-brand--sstc"
        >
          <div class="login-dual-brand__col">
            <span class="login-dual-brand__label">Main App</span>
            <img
              v-if="displayLogoUrl"
              :src="displayLogoUrl"
              :alt="sstcTenantDisplayName"
              class="login-dual-brand__logo login-dual-brand__logo--sstc"
              @error="handleLogoError"
            />
            <div v-else class="login-dual-brand__fallback login-dual-brand__fallback--sstc">
              {{ sstcTenantInitials }}
            </div>
            <div class="login-dual-brand__name">{{ sstcTenantDisplayName }}</div>
          </div>
          <div class="login-dual-brand__divider" aria-hidden="true" />
          <div class="login-dual-brand__col">
            <span class="login-dual-brand__label">Your Club</span>
            <img
              v-if="sstcClubBranding.logoUrl"
              :src="sstcClubBranding.logoUrl"
              alt=""
              class="login-dual-brand__logo login-dual-brand__logo--club"
              @error="handleLogoError"
            />
            <div v-else class="login-dual-brand__fallback login-dual-brand__fallback--club">
              {{ sstcClubInitials }}
            </div>
            <div class="login-dual-brand__name">{{ sstcClubDisplayName }}</div>
          </div>
        </div>

        <div v-if="isFundThredLogin" class="hq-cardhead">
          <FundThredBrand />
          <h2>Sign in to FundThred</h2>
          <p>Continue to your organization’s finances</p>
        </div>
        <div v-else-if="isPlatformLogin" class="hq-cardhead">
          <img src="/assets/ptco/logo-flat.webp" alt="" width="90" height="112" />
          <h2>PlotTwist<span>HQ</span></h2>
          <p>{{ authText("Sign in to your account") }}</p>
        </div>

        <div v-else-if="!isIpadPreviewMode && !isPlatformLogin && !showTenantVideoHero" class="login-logo">
          <img :src="displayLogoUrl" alt="Logo" class="logo-image" @error="handleLogoError" v-if="displayLogoUrl" />
        </div>
        <h2 v-if="!isAppLike && !isSSTCLogin && !isPlatformLogin && loginParentBranding">{{ portalLoginHeadline }}</h2>
        <h2 v-else-if="!isAppLike && !isSSTCLogin && !isPlatformLogin && !showTenantVideoHero">{{ primaryLoginTitle }}</h2>
        <p v-if="!isAppLike && !isSSTCLogin && !isPlatformLogin && loginParentBranding" class="subtitle">{{ portalLoginSubtitle }}</p>
        <p v-else-if="!isAppLike && !isPlatformLogin && !showTenantVideoHero" class="subtitle">{{ primaryLoginSubtitle }}</p>
        
        <label class="portal-auth-language">Idioma / Language <select :value="authLocale" @change="setAuthLocale($event.target.value)"><option value="en">English</option><option value="es">Español</option></select></label>
        <div v-if="error" class="error" role="alert">
          <div v-html="formatError(authText(loginErrorMessage))"></div>
          <router-link :to="loginSupportPath" class="login-error-support">{{ authText("Contact Technology for sign-in help") }}</router-link>
        </div>
        <div v-if="showSignupSuggestion" class="login-signup-suggestion">
          <p class="login-signup-suggestion__text">
            No account was found for <strong>{{ suggestedSignupEmail }}</strong>. Create an account first, then apply for a club.
          </p>
          <div class="login-signup-suggestion__actions">
            <router-link :to="participantSignupPath" class="btn btn-primary">Create Account</router-link>
            <router-link :to="clubsPath" class="btn btn-secondary">Browse Clubs</router-link>
          </div>
        </div>
        <div v-if="verifiedSuccess" class="success">{{ verifiedSuccess }}</div>

        <div v-if="showIntakesTrigger" class="intakes-trigger-row">
          <button
            type="button"
            class="btn btn-secondary intakes-trigger-btn"
            :disabled="!portalOrganizationIdForIntake"
            @click="intakesPanelOpen = !intakesPanelOpen"
          >
            {{ intakesPanelOpen ? 'Hide enrollment packets' : 'Display enrollment packets' }}
          </button>
          <p v-if="!portalOrganizationIdForIntake" class="staff-intake-panel__muted intakes-trigger-hint">
            Digital forms load after this page finishes loading.
          </p>
        </div>

        <section
          v-if="showIntakesTrigger && intakesPanelOpen"
          class="staff-intake-panel staff-intake-panel--standalone"
          aria-labelledby="staff-intake-heading"
        >
          <h3 id="staff-intake-heading" class="staff-intake-panel__title">Enrollment packets</h3>
          <p class="staff-intake-panel__lead">
            Share a Digital Enrollment Packet or printable PDF with families — no sign-in required here.
            Digital forms can switch English ↔ Spanish after opening.
          </p>
          <div v-if="staffIntakeLoading || printableQrLoading" class="staff-intake-panel__muted">Loading enrollment packets…</div>
          <div v-else class="staff-intake-grid staff-intake-grid--triple">
            <div class="staff-intake-card">
              <img
                v-if="staffIntakeMaster && staffIntakeQrDisplay"
                :src="staffIntakeQrDisplay"
                alt="QR code — Digital Enrollment Packet"
                class="staff-intake-card__qr"
              />
              <p class="staff-intake-card__title">Digital Enrollment Packet</p>
              <p class="staff-intake-card__note">
                Open the link, then change English to Spanish at the top of the form if needed.
              </p>
              <p v-if="staffIntakeError" class="staff-intake-panel__err">{{ staffIntakeError }}</p>
              <template v-else-if="staffIntakeMaster">
                <div class="staff-intake-card__actions">
                  <button
                    type="button"
                    class="btn btn-secondary staff-intake-btn"
                    :disabled="!staffIntakeUrl(staffIntakeMaster) || staffIntakeUrl(staffIntakeMaster) === '#'"
                    @click="copyStaffIntakeUrl(staffIntakeMaster)"
                  >
                    {{ intakeCopyHint || 'Copy link' }}
                  </button>
                  <a
                    v-if="staffIntakeUrl(staffIntakeMaster) !== '#'"
                    :href="staffIntakeUrl(staffIntakeMaster)"
                    class="btn btn-secondary staff-intake-btn"
                    target="_blank"
                    rel="noopener noreferrer"
                  >Open</a>
                  <span
                    v-else
                    class="btn btn-secondary staff-intake-btn"
                    style="opacity: 0.45; pointer-events: none; cursor: not-allowed"
                  >Open</span>
                  <button
                    v-if="staffIntakeQr.fancy || staffIntakeQr.simple"
                    type="button"
                    class="btn btn-secondary staff-intake-btn"
                    @click="staffIntakeQrFancyMode = !staffIntakeQrFancyMode"
                  >
                    {{ staffIntakeQrFancyMode ? 'Switch to black & simple' : 'Switch to branded' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary staff-intake-btn"
                    :disabled="!staffIntakeQrDisplay"
                    @click="downloadQrDataUrl(staffIntakeQrDisplay, 'digital-enrollment-packet-qr.png')"
                  >
                    Download QR
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary staff-intake-btn"
                    :disabled="!staffIntakeQrDisplay"
                    @click="printQrDataUrl(staffIntakeQrDisplay, 'Digital Enrollment Packet', staffIntakeUrl(staffIntakeMaster))"
                  >
                    Print QR
                  </button>
                </div>
              </template>
              <p v-else class="staff-intake-panel__empty">
                No active Digital Enrollment Packet is configured yet. Your administrator can publish the master packet under Digital Forms for this school.
              </p>
            </div>

            <div
              v-for="locale in printablePacketLocales"
              :key="`printable-${locale}`"
              class="staff-intake-card"
            >
              <img
                v-if="printableQrDisplay(locale)"
                :src="printableQrDisplay(locale)"
                :alt="`QR code — Printable packet (${locale === 'es' ? 'Spanish' : 'English'})`"
                class="staff-intake-card__qr"
              />
              <div v-else class="staff-intake-card__qr-placeholder">QR unavailable</div>
              <p class="staff-intake-card__title">
                Printable packet — {{ locale === 'es' ? 'Spanish' : 'English' }}
              </p>
              <p class="staff-intake-card__note">
                Paper PDF ({{ locale === 'es' ? 'ES' : 'EN' }}) — scan or open; no login required.
              </p>
              <div class="staff-intake-card__actions">
                <a
                  v-if="printablePacketUrl(locale)"
                  :href="printablePacketUrl(locale)"
                  class="btn btn-secondary staff-intake-btn"
                  target="_blank"
                  rel="noopener noreferrer"
                >Open PDF</a>
                <button
                  type="button"
                  class="btn btn-secondary staff-intake-btn"
                  :disabled="!printablePacketUrl(locale) || printablePdfDownloading[locale]"
                  @click="downloadPrintablePdf(locale)"
                >
                  {{ printablePdfDownloading[locale] ? 'Downloading…' : 'Download PDF' }}
                </button>
                <button
                  v-if="hasPrintableQrVariants(locale)"
                  type="button"
                  class="btn btn-secondary staff-intake-btn"
                  @click="togglePrintableQrMode(locale)"
                >
                  {{ printableQrFancyMode[locale] ? 'Switch to black & simple' : 'Switch to branded' }}
                </button>
                <button
                  type="button"
                  class="btn btn-secondary staff-intake-btn"
                  :disabled="!printableQrDisplay(locale)"
                  @click="downloadQrDataUrl(printableQrDisplay(locale), `printable-enrollment-packet-qr-${locale}.png`)"
                >
                  Download QR
                </button>
                <button
                  type="button"
                  class="btn btn-secondary staff-intake-btn"
                  :disabled="!printableQrDisplay(locale)"
                  @click="printQrDataUrl(
                    printableQrDisplay(locale),
                    `Printable packet — ${locale === 'es' ? 'Spanish' : 'English'}`,
                    printablePacketUrl(locale)
                  )"
                >
                  Print QR
                </button>
              </div>
            </div>
          </div>
        </section>

        <LoginWorkspaceProgress
          v-if="workspacePreparing"
          :busy="workspaceBusy"
          :error="workspaceError"
          @retry="retryWorkspace"
          @switch="leaveWorkspaceLogin"
        />
        <RememberedGoogleAccount
          v-if="!workspacePreparing && showRememberedGoogleButton && !isIOSNative"
          :account="rememberedGoogleLogin"
          :glass="showTenantLoginVideo"
          :busy="loading || verifying"
          @continue="startRememberedGoogleLogin"
          @switch="resetToUsernameStep"
          @forget="forgetRememberedAccount"
        />

        <PasskeySignIn :locale="authLocale" v-if="!workspacePreparing && !showRememberedGoogleButton && !isSchoolCareBridge && loginTheme?.agency?.organization_type !== 'school' && identifiedLoginMethod !== 'google'" :disabled="loading" @signed-in="handlePasskeyLogin" />
        <!-- Biometric login button (native only, when token is saved) -->
        <div v-if="showBiometricButton && !workspacePreparing" class="biometric-login-wrap">
          <button
            type="button"
            class="btn biometric-btn"
            :disabled="biometricLoading"
            @click="tryBiometricLogin"
          >
            <span v-if="biometricLoading">Authenticating…</span>
            <span v-else-if="String(biometricType || '').toLowerCase().includes('face')">
              Face ID
            </span>
            <span v-else-if="String(biometricType || '').toLowerCase().includes('touch') || String(biometricType || '').toLowerCase().includes('fingerprint')">
              Touch ID
            </span>
            <span v-else>Sign in with Biometrics</span>
          </button>
          <p v-if="biometricError" class="biometric-error">{{ biometricError }}</p>
          <div class="biometric-divider"><span>{{ authText("or use password") }}</span></div>
        </div>

        <div v-if="!workspacePreparing" :class="{ 'app-auth-panel': isAppLike, 'ipad-auth-panel': isIpadPreviewMode }">
          <form v-if="!showRememberedGoogleButton" @submit.prevent="handleSubmit" class="login-form">
            <div
              class="login-credentials-wrap"
              :class="{ 'login-credentials-wrap--school-split': schoolPortalCredentialsRow }"
            >
              <div class="form-group login-credentials-username">
                <label for="username">{{ isSchoolCareBridge ? authText("Email address") : usernameFieldLabel }}</label>
                <input
                  id="username"
                  name="username"
                  v-model="username"
                  type="text"
                  required
                  :placeholder="isSchoolCareBridge ? 'name@yourorganization.org' : usernameFieldPlaceholder"
                  autocomplete="username"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  inputmode="email"
                  :disabled="loading || verifying"
                  @input="onUsernameInput"
                  @change="onUsernameInput"
                  @blur="maybeVerify"
                  @keydown.enter.prevent="handleSubmit"
                />
              </div>

              <div v-if="needsOrgChoice" class="form-group login-credentials-org">
                <label for="orgChoice">{{ authText("Choose your organization") }}</label>
                <select id="orgChoice" v-model="selectedOrgSlug" :disabled="verifying || loading" required>
                  <option disabled value="">{{ authText("Select an organization") }}</option>
                  <option v-for="o in orgOptions" :key="o.portal_url || o.slug || o.id" :value="(o.portal_url || o.slug || '').toLowerCase()">
                    {{ o.name }}{{ o.organization_type ? ` (${o.organization_type})` : '' }}
                  </option>
                </select>
              </div>

              <div
                v-if="showPassword && !needsOrgChoice && passwordExpiryBanner"
                class="login-password-expiry-banner"
                :class="passwordExpiryBanner.tone"
                role="status"
              >
                <strong>{{ passwordExpiryBanner.title }}</strong>
                <span>{{ passwordExpiryBanner.body }}</span>
              </div>

              <div v-if="(showPassword || isPlatformLogin) && !needsOrgChoice" class="form-group login-credentials-password">
                <label for="password">{{ authText("Password") }}</label>
                <div class="password-input-wrap">
                  <input
                    id="password"
                    name="password"
                    v-model="password"
                    :type="passwordVisible ? 'text' : 'password'"
                    required
                    :placeholder="authText('Enter your password')"
                    autocomplete="current-password"
                    @paste="loginAuto.passwordInserted"
                    @input="onPasswordInput"
                    @change="loginAuto.passwordInserted"
                    autocapitalize="none"
                    autocorrect="off"
                    spellcheck="false"
                    :disabled="loading"
                    @keydown.enter.prevent="handleSubmit"
                  />
                  <button
                    type="button"
                    class="password-toggle-btn"
                    :aria-label="passwordVisible ? authText('Hide password') : authText('Show password')"
                    :title="passwordVisible ? authText('Hide password') : authText('Show password')"
                    @click="passwordVisible = !passwordVisible"
                  >
                    <component v-if="isPlatformLogin" :is="passwordVisible ? EyeOff : Eye" :size="20" aria-hidden="true" />
                    <template v-else>{{ passwordVisible ? authText("Hide") : authText("Show") }}</template>
                  </button>
                </div>
              </div>
            </div>

            <button v-if="username && !showPassword" type="button" class="btn btn-link" @click="forgetRememberedAccount">{{ authText("Use another account") }}</button>
            <div v-if="!needsOrgChoice" class="remember-row">
              <label class="remember-me">
                <input type="checkbox" v-model="rememberLogin" :disabled="verifying || loading" @change="saveRememberPreference" />
                {{ authText("Remember me on this browser") }}
              </label>
              <a v-if="isPlatformLogin" href="#" @click.prevent="showForgotPassword" class="help-link">{{ authText("Password recovery") }}</a>
            </div>
            
            <button v-if="needsOrgChoice" type="submit" class="btn btn-primary" :disabled="verifying || loading || !selectedOrgSlug">
              {{ verifying ? authText("Verifying…") : authText("Continue") }}
            </button>

            <button v-else-if="!showPassword" type="submit" class="btn btn-primary" :disabled="verifying || loading || !username.trim()">
              {{ verifying ? authText("Verifying…") : isPlatformLogin ? authText("Sign In") : authText("Verify") }}
            </button>

            <button v-else type="submit" class="btn btn-primary" :disabled="loading">
              {{ loading ? authText("Signing in...") : authText("Sign In") }}
            </button>

            <button
              v-if="showChangeUsernameButton && !isPlatformLogin"
              type="button"
              class="btn btn-secondary"
              :disabled="loading || verifying"
              @click="resetToUsernameStep"
            >
              {{ authText("Change username") }}
            </button>
          </form>
          <section v-if="nluEnrollmentPath" class="nlu-enrollment-entry" aria-label="Tutoring enrollment"><strong>Looking for tutoring?</strong><p>Find a tutor or start a tutoring enrollment. You do not need an account to send a request.</p><router-link class="nlu-button nlu-button--primary" :to="nluEnrollmentPath">Enroll in tutoring</router-link></section>

          <template v-if="isPlatformLogin && !isIOSNative && !showRememberedGoogleButton">
            <div class="hq-divider">OR CONTINUE WITH</div>
            <button type="button" class="hq-google" :disabled="loading || verifying" @click="identifyGoogleAccount">
              <img src="/branding/google-g.png" alt="" width="22" height="22" /> Continue with Google
            </button>
          </template>
          <RouterLink v-if="isFundThredLogin" to="/fundthred/pricing" class="help-link">Explore FundThred plans and bundles</RouterLink>
          <RouterLink v-else-if="isPlatformLogin" to="/plans" class="help-link">Compare Basic, Premium and Premium Plus</RouterLink>
          <div v-if="!isPlatformLogin" class="login-help">
            <a href="#" @click.prevent="showForgotPassword" class="help-link">{{ authText("Password recovery") }}</a>
            <span class="help-separator">|</span>
            <a href="#" @click.prevent="showForgotUsername" class="help-link">{{ authText("Forgot Username?") }}</a>
            <template v-if="loginSlug">
              <span class="help-separator">|</span>
              <router-link :to="`/${encodeURIComponent(loginSlug)}/support?topic=parent_access`" class="help-link">{{ authText("Contact us") }}</router-link>
            </template>
            <template v-if="showClubLinks && !isAppLike">
              <span class="help-separator">|</span>
              <router-link :to="participantSignupPath" class="help-link">Sign up</router-link>
              <span class="help-separator">|</span>
              <router-link :to="clubsPath" class="help-link">Browse Clubs</router-link>
              <span class="help-separator">|</span>
              <router-link :to="clubManagerSignupPath" class="help-link">Start My Club</router-link>
            </template>
            <template v-else-if="showClubLinks && isAppLike">
              <span class="help-separator">|</span>
              <button type="button" class="help-link help-link-button" @click="showAppMoreLinks = !showAppMoreLinks">
                {{ showAppMoreLinks ? 'Hide options' : 'More options' }}
              </button>
            </template>
          </div>
          <div v-if="showClubLinks && isAppLike && showAppMoreLinks" class="app-login-links">
            <router-link :to="participantSignupPath" class="app-login-link-btn">Sign up</router-link>
            <router-link :to="clubsPath" class="app-login-link-btn">Browse Clubs</router-link>
            <router-link :to="clubManagerSignupPath" class="app-login-link-btn app-login-link-btn--secondary">Start My Club</router-link>
          </div>
        </div>
        
        <div class="login-security-footer">
          <button
            type="button"
            class="help-link help-link-button"
            :aria-expanded="showLoginSecurity"
            aria-controls="login-security-guidance"
            @click="showLoginSecurity = !showLoginSecurity"
          >{{ authText("Security") }}</button>
          <aside v-if="showLoginSecurity" id="login-security-guidance" class="login-security-guidance" aria-label="Sign-in safety" tabindex="-1">
            <strong>{{ authText("Keep your sign-in secure") }}</strong>
            <p>{{ authText("Use your saved work bookmark to sign in. If an unexpected document asks you to log in, close it and open your bookmark instead. Keep your password and authenticator codes private.") }}</p>
          </aside>
        </div>

        <p v-if="isPlatformLogin" class="hq-powered">Powered by <a href="https://plottwistco.com/">PlotTwistCo</a></p>

        <!-- Password recovery modal -->
        <div v-if="showForgotPasswordMessage" class="modal-overlay" @click.self="closeRecoveryModals">
          <div class="modal">
            <h3>{{ authText("Password recovery") }}</h3>
            <p class="modal-subtitle">
              {{ authLocale === 'es' || isAuricWellLogin ? authText('Enter your email to receive a link to set or reset your portal password.') : isSchoolPortalOrg
                ? 'Enter the email on your school staff account. If you have never logged in or your temporary password expired, we will email you a link to set your password.'
                : 'Enter your work login email or personal recovery email. We\'ll send a set/reset link and remind you of your login username (always your work email).' }}
            </p>
            <form @submit.prevent="submitForgotPassword" class="modal-form">
              <div class="form-group">
                <label for="forgotEmail">{{ authText("Email") }}</label>
                <input id="forgotEmail" v-model="forgotPasswordEmail" type="email" required :placeholder="isSchoolPortalOrg ? 'name@yourschool.edu' : authText('work or personal email')" />
              </div>
              <div v-if="canShowCurrentEmployeeRescue" class="employee-rescue">
                <button
                  type="button"
                  class="btn btn-secondary"
                  :disabled="recoveryLoading || currentEmployeeRescueLoading"
                  @click="submitCurrentEmployeeRescue"
                >
                  {{ currentEmployeeRescueLoading ? 'Checking…' : 'Are you a current employee? Click here' }}
                </button>
              </div>
              <div v-if="recoveryError" class="error">{{ authText(recoveryError) }}</div>
              <div v-if="recoverySuccess" class="success">{{ authText(recoverySuccess) }}</div>
              <div v-if="recoverySuccess" class="recovery-junk-notice">
                <strong>{{ authText("Check Junk / Spam.") }}</strong>
                {{ authLocale === 'es' ? 'Busque también en Correo no deseado o Spam. Si encuentra el mensaje, muévalo a su bandeja de entrada y marque al remitente como seguro para recibir mensajes futuros.' : 'This email often lands there. Open Junk, move the message to Inbox if you find it, and mark the sender as safe so future messages are delivered.' }}
              </div>
              <div v-if="recoveryDebug" class="debug">
                <p><strong>Local recovery debug</strong></p>
                <p v-if="recoveryDebug.outcome">Outcome: {{ recoveryDebug.outcome }}</p>
                <p v-if="recoveryDebug.deliveryStatus">Delivery: {{ recoveryDebug.deliveryStatus }}</p>
                <p v-if="recoveryDebug.communicationId">Communication #{{ recoveryDebug.communicationId }}</p>
                <p v-if="recoveryDebug.error">Error: {{ recoveryDebug.error }}</p>
                <template v-if="recoveryDebug.resetLink">
                  <p><strong>Dev test link:</strong></p>
                  <a :href="recoveryDebug.resetLink" target="_blank" rel="noopener noreferrer">{{ recoveryDebug.resetLink }}</a>
                </template>
              </div>
              <button
                type="submit"
                class="btn btn-primary"
                :disabled="recoveryLoading || forgotPasswordCooldownRemaining > 0"
              >
                {{ forgotPasswordSubmitLabel }}
              </button>
              <button type="button" class="btn btn-secondary" @click="closeRecoveryModals" :disabled="recoveryLoading">{{ authText("Cancel") }}</button>
            </form>
          </div>
        </div>

        <div v-if="showGuardianTempPasswordMessage" class="modal-overlay" @click.self="closeRecoveryModals">
          <div class="modal">
            <h3>Recover parent or guardian access</h3>
            <p class="modal-subtitle">
              Enter your account email to receive a link to set or reset your password, including after an invitation expires.
              If your invitation needs review, the care team will follow up.
            </p>
            <form @submit.prevent="submitGuardianTempPasswordHelp" class="modal-form">
              <div class="form-group">
                <label for="guardianTempEmail">Email / username</label>
                <input id="guardianTempEmail" v-model="forgotPasswordEmail" type="email" required placeholder="name@email.com" />
              </div>
              <div v-if="recoveryError" class="error">{{ authText(recoveryError) }}</div>
              <div v-if="recoverySuccess" class="success">{{ authText(recoverySuccess) }}</div>
              <button type="submit" class="btn btn-primary" :disabled="recoveryLoading">
                {{ recoveryLoading ? authText("Sending…") : 'Ask the care team for a new token' }}
              </button>
              <button type="button" class="btn btn-secondary" @click="closeRecoveryModals" :disabled="recoveryLoading">{{ authText("Cancel") }}</button>
            </form>
          </div>
        </div>

        <!-- Forgot Username Modal -->
        <div v-if="showForgotUsernameMessage" class="modal-overlay" @click.self="closeRecoveryModals">
          <div class="modal">
            <h3>Recover your username</h3>
            <p class="modal-subtitle">
              Your username is your official school email. Try signing in with that address first.
            </p>
            <form @submit.prevent="submitForgotUsername" class="modal-form">
              <label class="forgot-username-confirm">
                <input v-model="recoverTriedSchoolEmail" type="checkbox" />
                <span>I tried my official school email and it did not work.</span>
              </label>
              <template v-if="recoverTriedSchoolEmail">
                <p class="modal-subtitle">We’ll submit this as a support ticket for follow-up.</p>
                <div class="form-row">
                  <div class="form-group">
                    <label for="firstName">First name</label>
                    <input id="firstName" v-model="recoverFirstName" type="text" required placeholder="First name" />
                  </div>
                  <div class="form-group">
                    <label for="lastName">Last name</label>
                    <input id="lastName" v-model="recoverLastName" type="text" required placeholder="Last name" />
                  </div>
                </div>
                <div class="form-group">
                  <label for="recoverSchoolName">School</label>
                  <input id="recoverSchoolName" v-model="recoverSchoolName" type="text" required placeholder="School name" />
                </div>
                <div class="form-group">
                  <label for="role">Role</label>
                  <select id="role" v-model="recoverRole" required>
                    <option disabled value="">Select your role</option>
                    <option value="school_staff">School Staff</option>
                    <option value="client_guardian">Guardian</option>
                  </select>
                </div>
                <div class="form-group">
                  <label for="recoverContactEmail">School email</label>
                  <input id="recoverContactEmail" v-model="recoverContactEmail" type="email" required placeholder="name@school.org" />
                </div>
                <div class="form-group">
                  <label for="recoverMessage">Comments</label>
                  <textarea
                    id="recoverMessage"
                    v-model="recoverMessage"
                    rows="4"
                    required
                    maxlength="2000"
                    placeholder="Anything else that will help admin find your account."
                  />
                </div>
              </template>
              <div v-if="recoveryError" class="error">{{ authText(recoveryError) }}</div>
              <div v-if="recoverySuccess" class="success">{{ authText(recoverySuccess) }}</div>
              <button
                v-if="recoverTriedSchoolEmail"
                type="submit"
                class="btn btn-primary"
                :disabled="recoveryLoading"
              >
                {{ recoveryLoading ? authText("Sending…") : 'Submit ticket' }}
              </button>
              <button type="button" class="btn btn-secondary" @click="closeRecoveryModals" :disabled="recoveryLoading">{{ authText("Cancel") }}</button>
            </form>
          </div>
        </div>
      </div>
    </div>
    <ServiceUseNotice :school-portal="isSchoolCareBridge || isSchoolPortalOrg" :organization-slug="loginBrandOrganizationSlug" />
    <PoweredByFooter v-if="!isAppLike && !isPlatformLogin" :include-legal="false" />
  </component>
</template>

<script setup>
import { loginVerificationQuery } from '../utils/loginHandoff';
import { createLoginAutomation } from '../utils/loginAutomation';
import { usePortalAuthLocale, withPortalAuthLanguage, rememberAuthenticatedPortalLanguage } from '../utils/portalAuthLocale.js';

import AuricWellAuthBrand from '../components/AuricWellAuthBrand.vue';
import PasskeySignIn from '../components/PasskeySignIn.vue';
import { PLATFORM_BRAND } from '../config/platformBrand.js';
import { tenantFaviconUrl } from '../utils/tenantBrandAssets.js';
import { resolveLoginPalette } from '../utils/loginPalette.js';
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import SchoolCareBridgeBrand from '../components/schoolcarebridge/SchoolCareBridgeBrand.vue';
import {useSchoolCareBridgeBranding} from '../composables/useSchoolCareBridgeBranding';
import { isSchoolCareBridgePath, schoolCareBridgePath, schoolCareBridgeExternalPath } from '../utils/schoolCareBridge';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '../store/auth';
import { useBrandingStore } from '../store/branding';
import { useAgencyStore } from '../store/agency';
import { useOrganizationStore } from '../store/organization';
import {
  isNativePlatform,
  checkBiometricAvailability,
  hasSavedToken,
  authenticateWithBiometrics
} from '../utils/biometricAuth';
import { Capacitor } from '@capacitor/core';

// Apple App Store Review Guideline 4.8: any consumer-facing app that offers a
// third-party login (Google, in our case) must also offer Sign In With Apple.
// Until SIWA is implemented we simply hide the Google entry points on iOS so
// the iOS bundle ships with email/password (and biometrics) only.
const isIOSNative = (() => {
  try {
    return Capacitor.getPlatform?.() === 'ios' && Capacitor.isNativePlatform?.();
  } catch {
    return false;
  }
})();
import { SUMMIT_STATS_TEAM_CHALLENGE_NAME } from '../constants/summitStatsBranding.js';
import PoweredByFooter from '../components/PoweredByFooter.vue';
import ServiceUseNotice from '../components/legal/ServiceUseNotice.vue';
import RememberedGoogleAccount from '../components/RememberedGoogleAccount.vue';
import LoginWorkspaceProgress from '../components/LoginWorkspaceProgress.vue';
import { completeGoogleLogin } from '../utils/completeGoogleLogin';
import { safeLoginDestination, auricwellLoginDestination, auricwellSsoDestination } from '../utils/loginHandoff';
import { rateLimitNotice } from '../utils/rateLimitRetry';
import { startActivityTracking } from '../utils/activityTracker';
import { useSessionLockStore } from '../store/sessionLock';
import { signalFreshLogin } from '../composables/useReminderSnooze';
import HqLoginShell from '../components/HqLoginShell.vue';
import FundThredLoginShell from '../components/fundthred/FundThredLoginShell.vue';
import FundThredBrand from '../components/fundthred/FundThredBrand.vue';
import { isFundthredLogin } from '../utils/fundthred';
import { useFundThredBranding } from '../composables/useFundThredBranding';
import { Eye, EyeOff } from '@lucide/vue';
import api from '../services/api';
import { getBackendBaseUrl } from '../utils/uploadsUrl';
import { getDashboardRoute } from '../utils/router';
import { authenticatedLoginOrganization } from '../utils/loginWorkspace';
import { auricWellAccountDestination, familyCareAgencies, resolveFamilyPortalOrganization, familyPortalDashboardPath } from '../utils/familyPortalContext.js';
import { legalProfileForContext } from '../content/tenantLegalProfiles.js';
import {
  getRememberedLogin,
  setRememberedLogin,
  clearRememberedLogin,
  getPortalLoginMemory,
  setPendingLoginRoute,
  consumePendingLoginRoute,
  clearRememberedGoogleLogin,
  setSsoRememberChoice,
  getRememberedSchoolStaffPasswordLogin,
  setRememberedSchoolStaffPasswordLogin,
  clearRememberedSchoolStaffPasswordLogin
} from '../utils/loginRemember';
import { buildOrgLoginPath } from '../utils/orgLoginPath';
import { enterPublicAuthForm } from '../utils/publicAuthForm';
import { resolveHostImpliedPortalSlug } from '../utils/orgScopedPath';
import { getPlatformAppHostname } from '../utils/brandSwitchUrl';
import { buildPublicIntakeUrl } from '../utils/publicIntakeUrl';
import { buildPublicSchoolPrintablePacketUrl } from '../utils/publicSchoolPrintablePacketUrl';
import { pickMasterStaffIntake } from '../utils/pickSchoolReferralIntake.js';
import {
  getPrimarySchoolStaffPortalSlug
} from '../utils/schoolStaffPortal.js';
import { buildFancyQrDataUrl } from '../utils/fancyQr.js';
import {
  getLoginRecoveryCaptchaToken
} from '../utils/loginRecoveryRecaptcha.js';
import { createLoginRecoveryCaptchaScope } from '../utils/loginRecoveryCaptchaScope.js';
import { useGuardianStore } from '../store/guardian';

// Removed hardcoded credentials for security
const router = useRouter();
const route = useRoute();
const { locale: authLocale, setLocale: setAuthLocale, text: authText } = usePortalAuthLocale(route);
const leavePublicAuthForm = enterPublicAuthForm();
onUnmounted(leavePublicAuthForm);
const identifiedFamilySurface = ref('');
const isConversaLogin = computed(() => route.name === 'ConversaLogin' || String(route.query.redirect || '').startsWith('/conversa/events/'));
// A family can have clinical records at another agency. That identification
// hint does not replace the branding of the portal they chose to sign into.
const loginBrandOrganizationSlug = computed(() => String(route.params.organizationSlug || route.params.agencySlug || '').trim()
  || safeLoginDestination(route.query.redirect)?.match(/^\/([^/?#]+)\/(?:guardian|client-dashboard)(?:[/?#]|$)/)?.[1] || '');
const loginLegalProfile = computed(() => legalProfileForContext({host:window.location.hostname,path:route.path,organizationSlug:loginBrandOrganizationSlug.value}));
const isAuricWellLogin = computed(() => !isConversaLogin.value && (/^(www\.)?auricwell\.com$/i.test(window.location.hostname) || route.query.workspace === 'auricwell' || !!auricwellLoginDestination(route.query.redirect) || (identifiedFamilySurface.value === 'clinical' && loginLegalProfile.value?.slug !== 'nlu')));
const isFundThredLogin = computed(() => isFundthredLogin(route));
useFundThredBranding('Sign in | FundThred', isFundThredLogin);
const authStore = useAuthStore();
const brandingStore = useBrandingStore();
const guardianStore = useGuardianStore();
const nluEnrollmentPath=computed(()=>{
  const slug=String(route.params.organizationSlug||loginTheme.value?.agency?.slug||'').trim();
  const host=typeof window!=='undefined'?window.location.hostname:'';
  if(!/^nlu(?:-|$)/i.test(slug)&&!/(?:^|\.)nextleveluplcc\.com$/i.test(host))return '';
  return `/${slug||'nlu'}/join/tutoring`;
});
const agencyStore = useAgencyStore();
const organizationStore = useOrganizationStore();
const APP_PREVIEW_STORAGE_KEY = '__pt_local_app_preview__';
const showAppPreviewToggle = import.meta.env.DEV;

// ── Biometric authentication ─────────────────────────────────────────────────
const biometricAvailable = ref(false);
const biometricType = ref(null);       // 'touchId' | 'faceId' | 'biometric' | null
const biometricLoading = ref(false);
const biometricError = ref('');
const showBiometricButton = computed(() => isNativePlatform() && biometricAvailable.value);

const tryBiometricLogin = async () => {
  biometricLoading.value = true;
  biometricError.value = '';
  const result = await authenticateWithBiometrics('Sign in to Summit Stats');
  if (result.success && result.token) {
    authStore.setAuth(result.token, result.user);
    rememberAuthenticatedPortalLanguage(result.user, authLocale.value);
    try {
      sessionStorage.setItem('justLoggedIn', 'true');
      sessionStorage.setItem('justLoggedInAt', String(Date.now()));
      const { signalFreshLogin } = await import('../composables/useReminderSnooze.js');
      signalFreshLogin();
    } catch {
      // A storage restriction should never block biometric sign-in.
    }
    const dest = getDashboardRoute(result.user, loginSlug.value || 'sstc');
    await router.replace(dest);
  } else {
    biometricError.value = result.error && !result.error.includes('cancel')
      ? 'Biometric login failed. Use your password below.'
      : '';
  }
  biometricLoading.value = false;
};
const APP_PREVIEW_MODES = new Set(['off', 'phone', 'ipad']);
const appPreviewMode = ref('off');
const showAppMoreLinks = ref(false);
const showLoginSecurity = ref(false);

const browserIsStandalone = () => {
  if (typeof window === 'undefined') return false;
  const mediaStandalone = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = typeof window.navigator !== 'undefined' && window.navigator.standalone === true;
  return Boolean(mediaStandalone || iosStandalone);
};

const applyAppPreviewMode = (mode) => {
  try {
    const root = document.documentElement;
    if (!root) return;
    const normalized = APP_PREVIEW_MODES.has(String(mode || '').toLowerCase())
      ? String(mode || '').toLowerCase()
      : 'off';
    if (normalized !== 'off') {
      root.classList.add('is-standalone-pwa');
      root.setAttribute('data-display-mode', 'standalone');
      root.setAttribute('data-pt-app-preview', '1');
      root.setAttribute('data-pt-app-preview-mode', normalized);
      root.setAttribute('data-preview-viewport', normalized === 'ipad' ? 'tablet' : 'mobile');
      root.setAttribute('data-preview-nav', 'hamburger');
      return;
    }
    root.removeAttribute('data-pt-app-preview');
    root.removeAttribute('data-pt-app-preview-mode');
    root.removeAttribute('data-preview-viewport');
    root.removeAttribute('data-preview-nav');
    if (!browserIsStandalone()) {
      root.classList.remove('is-standalone-pwa');
      root.setAttribute('data-display-mode', 'browser');
    }
  } catch {
    // ignore
  }
};

const setAppPreviewMode = (mode) => {
  if (!showAppPreviewToggle) return;
  appPreviewMode.value = APP_PREVIEW_MODES.has(String(mode || '').toLowerCase())
    ? String(mode || '').toLowerCase()
    : 'off';
  applyAppPreviewMode(appPreviewMode.value);
  try {
    localStorage.setItem(APP_PREVIEW_STORAGE_KEY, appPreviewMode.value);
  } catch {
    // ignore
  }
};

// Check if this is an organization-specific login page (supports both legacy agencySlug and new organizationSlug)
const scbAuthOrg = ref('');
const isSchoolCareBridge = computed(() => isSchoolCareBridgePath(route.path));
const loginSlug = computed(() => {
  if (isSchoolCareBridge.value && scbAuthOrg.value) return scbAuthOrg.value;
  if (route.meta?.organizationSlug && route.params?.organizationSlug) return route.params.organizationSlug;
  if (route.meta?.agencySlug && route.params?.agencySlug) return route.params.agencySlug;
  return null;
});
/** Branded login slug from route or dedicated host (app.itsco.health → itsco). */
const effectiveLoginSlug = computed(() =>
  String(loginSlug.value || resolveHostImpliedPortalSlug(brandingStore) || '').trim().toLowerCase()
);
/** Present on /:parentOrgSlug/:organizationSlug/login (e.g. itsco + rudy). */
const parentOrgSlug = computed(() => {
  if (route.meta?.parentOrgSlug && route.params?.parentOrgSlug) {
    const p = String(route.params.parentOrgSlug || '').trim().toLowerCase();
    return p || null;
  }
  return null;
});
// Stay in the selected practice's support context, including school portals
// whose login is managed by their parent agency. Never include login inputs.
const loginSupportPath = computed(() => {
  const slug = parentOrgSlug.value
    || loginTheme.value?.agency?.canonicalLoginSlug
    || effectiveLoginSlug.value
    || loginBrandOrganizationSlug.value
    || (isAuricWellLogin.value || isSchoolCareBridge.value ? 'auricwell' : 'plottwistco');
  return `/${encodeURIComponent(slug)}/support?topic=technical`;
});
// Keep rolling releases and old error links from directing account help to HR.
const loginErrorMessage = computed(() => {
  const message = String(error.value || '');
  if (/^User not found\. Contact PO@ITSCO\.health/i.test(message)) {
    return 'User not found. Check your username or contact Technology for sign-in help.';
  }
  if (message.includes('on-demand credentials') && /PO@itsco\.health/i.test(message)) {
    return 'This account is not available through employee onboarding. Use your regular portal sign-in or contact Technology for help.';
  }
  return message;
});
const isOrgLogin = computed(() => !!loginSlug.value);

/** Top-level agency hubs that must never be nested under another agency path. */
const TOP_LEVEL_AGENCY_LOGIN_SLUGS = new Set([
  'itsco',
  'tisi',
  'nlu',
  'nextlevelup',
  'nextleveluplcc',
  'plottwistco',
  'sstc',
  'summit-stats'
]);

function resolveParentForNestedLogin(resolvedChildSlug) {
  // Nested parent/child paths are for schools (and similar) under an agency —
  // not for bouncing between peer agency hubs (e.g. /tisi → /itsco).
  if (parentOrgSlug.value) return parentOrgSlug.value;
  const rs = String(resolvedChildSlug || '').trim().toLowerCase();
  if (!rs || TOP_LEVEL_AGENCY_LOGIN_SLUGS.has(rs)) return null;
  if (isOrgLogin.value && loginSlug.value) {
    const cur = String(loginSlug.value).trim().toLowerCase();
    if (cur && cur !== rs) return cur;
  }
  const host = resolveHostImpliedPortalSlug(brandingStore);
  if (host && host !== rs) return host;
  return null;
}

const clubManagerSignupPath = computed(() =>
  loginSlug.value ? `/${loginSlug.value}/signup/club-manager` : '/signup/club-manager'
);
const participantSignupPath = computed(() =>
  loginSlug.value ? `/${loginSlug.value}/signup` : '/signup'
);
const clubsPath = computed(() =>
  loginSlug.value ? `/${loginSlug.value}/clubs` : '/clubs'
);

// Show club links (Sign up, Browse Clubs, Create Club Manager) when backend says so:
// - affiliation (direct club login), OR agency that hosts clubs (e.g. Summit Stats Team Challenge)
const showClubLinks = computed(() => !!loginTheme.value?.agency?.showClubLinks);
const suggestedSignupEmail = computed(() => String(username.value || '').trim());
const showSignupSuggestion = computed(() => {
  if (!showClubLinks.value) return false;
  if (!suggestedSignupEmail.value.includes('@')) return false;
  const message = String(error.value || '').toLowerCase();
  return message.includes('user not found') || message.includes("doesn't have an account") || message.includes('does not have an account');
});
const normalizeSummitTenantSlug = (value) => String(value || '').trim().toLowerCase();
const isSummitTenantSlug = (value) => {
  const slug = normalizeSummitTenantSlug(value);
  return slug === 'sstc' || slug === 'sstc' || slug === 'summit-stats';
};
const buildInitials = (value, fallback = 'SS') => {
  const words = String(value || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return fallback;
  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
};

/** Summit Stats tenants (SSTC / SSTC / alias): phone number is an accepted login identifier. */
const isSSTCLogin = computed(() => {
  return isSummitTenantSlug(loginSlug.value);
});
const summitPostLoginDestination = (slug, role) => {
  const normalizedSlug = String(slug || '').trim().toLowerCase();
  if (!normalizedSlug || !isSummitTenantSlug(normalizedSlug)) return null;
  const roleNorm = String(role || '').trim().toLowerCase();
  // Managers keep their dedicated dashboard
  if (roleNorm === 'club_manager' || roleNorm === 'assistant_manager') {
    return `/${normalizedSlug}/club_manager_dashboard`;
  }
  // Everyone else: land on their club's hub page (public club view) if we know the club ID
  const clubId = agencyStore?.currentAgency?.id ?? agencyStore?.currentAgency?.value?.id ?? null;
  if (clubId) {
    return `/${normalizedSlug}/clubs/${clubId}`;
  }
  // Fallback if club hasn't loaded yet
  return `/${normalizedSlug}/my_club_dashboard`;
};
const isAppPreviewMode = computed(() => appPreviewMode.value !== 'off');
const isIpadPreviewMode = computed(() => appPreviewMode.value === 'ipad');
const isAppLike = computed(() => isAppPreviewMode.value || browserIsStandalone());
const primaryLoginTitle = computed(() => (isSSTCLogin.value ? SUMMIT_STATS_TEAM_CHALLENGE_NAME : displayTitle.value));
const primaryLoginSubtitle = computed(() =>
  isSSTCLogin.value ? authText("Sign in to continue") : defaultLoginSubtitle.value
);
const loginContainerStyle = computed(() => {
  if (isAppLike.value) {
    return {
      background: 'linear-gradient(180deg, #0b2447 0%, #16315f 28%, #0f172a 100%)'
    };
  }
  if (showTenantLoginVideo.value) {
    return { background: 'transparent' };
  }
  return { background: loginBackground.value };
});
const usernameFieldLabel = computed(() => (isPlatformLogin.value ? authText("Work email") : isSSTCLogin.value ? 'Email, username, or phone number' : authText("Username")));
const usernameFieldPlaceholder = computed(() =>
  isPlatformLogin.value ? 'you@yourcompany.com' : isSSTCLogin.value ? 'Email, username, or phone (e.g. 555-867-5309)' : authText("Enter your username")
);

// Agency login theme data
const loginTheme = ref(null);
const loadingTheme = ref(false);

/** Master school enrollment packet from GET /public-intake/school/:id. */
const staffIntakeLinks = ref([]);
const staffIntakeLoading = ref(false);
const staffIntakeError = ref('');
const staffIntakeQr = ref({ simple: '', fancy: '' });
const staffIntakeQrFancyMode = ref(true);
const intakeCopyHint = ref('');
const intakesPanelOpen = ref(false);

const printablePacketLocales = ['en', 'es'];
const printableQr = ref({
  en: { simple: '', fancy: '' },
  es: { simple: '', fancy: '' }
});
const printableQrFancyMode = ref({ en: true, es: true });
const printableQrLoading = ref(false);
const printablePdfDownloading = ref({ en: false, es: false });

// Logo and title for agency login
const displayLogoUrl = computed(() => {
  if (isFundThredLogin.value) return '/assets/fundthred/wordmark.svg';
  if (isPlatformLogin.value) return PLATFORM_BRAND.logo;
  // Both /:slug/login and custom-domain /login use the fetched login identity.
  // A previous user's Platform selection is never a tenant login fallback.
  return loginTheme.value?.agency?.logoUrl || tenantFaviconUrl(effectiveLoginSlug.value) || null;
});

const SCHOOL_PORTAL_ORG_TYPES = ['school', 'program', 'learning'];

const isSchoolPortalOrg = computed(() =>
  SCHOOL_PORTAL_ORG_TYPES.includes(String(loginTheme.value?.agency?.organizationType || '').toLowerCase())
);

const isLegacySchoolLogin = computed(() => !isSchoolCareBridge.value && String(loginTheme.value?.agency?.organizationType || '').toLowerCase() === 'school');
useSchoolCareBridgeBranding(() => `${loginTheme.value?.agency?.name || 'School'} sign in`, isLegacySchoolLogin);

/** Username + password on one row for School Portal after verify (inputs stay mounted — no focus loss). */
const schoolPortalCredentialsRow = computed(
  () => isSchoolPortalOrg.value && showPassword.value && !needsOrgChoice.value
);

const displayTitle = computed(() => {
  if (isFundThredLogin.value) return 'FundThred';
  if (loginTheme.value?.agency?.name) {
    if (isSchoolPortalOrg.value) {
      return `${loginTheme.value.agency.name} — ${String(loginTheme.value.agency.organizationType).toLowerCase()==='school' ? 'SchoolCareBridge' : 'School Portal'}`;
    }
    const term = (brandingStore.peopleOpsTerm || '').trim();
    return term ? `${loginTheme.value.agency.name} ${term}` : loginTheme.value.agency.name;
  }
  const agencyName = brandingStore.portalAgency?.name || brandingStore.platformBranding?.organization_name || '';
  const term = (brandingStore.peopleOpsTerm || '').trim();
  if (!agencyName) {
    return term;
  }
  return term ? `${agencyName} ${term}` : agencyName;
});

const loginParentBranding = computed(() => loginTheme.value?.agency?.parentBranding || null);

/** Dual-brand header: school sites use “School Portal”, not “Staff …”. */
const portalLoginHeadline = computed(() => {
  if (String(loginTheme.value?.agency?.organizationType || '').toLowerCase() === 'school') return 'SchoolCareBridge';
  if (isSchoolPortalOrg.value) return 'School Portal';
  const term = String(brandingStore.peopleOpsTerm || '').trim();
  return term ? `Staff ${term}` : 'Staff Portal';
});

const portalLoginSubtitle = computed(() => {
  const school = String(loginTheme.value?.agency?.name || '').trim();
  const partner = String(loginParentBranding.value?.name || '').trim();
  if (isSchoolPortalOrg.value) {
    if (school && partner) return `${school} · in partnership with ${partner}`;
    if (school) return 'Sign in to your School Portal';
    return authText("Sign in to continue");
  }
  if (school && partner) return `${school} · in partnership with ${partner}`;
  if (school) return `${school} · Sign in below`;
  return authText("Sign in to continue");
});

const defaultLoginSubtitle = computed(() =>
  isAuricWellLogin.value ? authText('Sign in to your {agency} AuricWell portal', { agency:loginTheme.value?.agency?.name || '' }).replace('  ', ' ') : isOrgLogin.value && isSchoolPortalOrg.value ? 'Sign in to your School Portal' : authText("Sign in to continue")
);
const sstcTenantDisplayName = computed(() => {
  const themedName = String(loginTheme.value?.agency?.name || '').trim();
  return themedName || SUMMIT_STATS_TEAM_CHALLENGE_NAME;
});
const sstcTenantInitials = computed(() => buildInitials(sstcTenantDisplayName.value, 'SS'));
const sstcClubDisplayName = computed(() => {
  const name = String(sstcClubBranding.value?.name || '').trim();
  return name || 'Your Club';
});
const sstcClubInitials = computed(() => buildInitials(sstcClubDisplayName.value, 'CL'));

const loginBackground = computed(() => {
  if (isAuricWellLogin.value) return 'linear-gradient(160deg, #eff7f5, #edf3fb)';
  if (loginTheme.value?.agency?.themeSettings?.loginBackground) {
    return loginTheme.value.agency.themeSettings.loginBackground;
  }
  return brandingStore.loginBackground;
});

// Platform branding for "powered by" footer
const platformOrgName = computed(() => {
  if (isOrgLogin.value && loginTheme.value?.platform?.organizationName) {
    return loginTheme.value.platform.organizationName;
  }
  return brandingStore.platformBranding?.organization_name || '';
});

// ── Platform (plottwisthq.com) login redesign ────────────────────────────────
// The platform login is the GENERIC /login on the main platform domain: it has
// no org slug in the path AND no tenant bound to the host. This intentionally
// EXCLUDES branded org logins (e.g. /itsco/login) and portal hosts
// (e.g. app.itsco.health), so tenant branding is never touched by this override.
//
// IMPORTANT: we check the hostname synchronously FIRST so this is never `true`
// during the async window before portalHostPortalUrl resolves. Custom domains
// (e.g. app.itsco.health) are always tenant portals, regardless of whether the
// resolve call has returned yet. Only the actual platform hostname qualifies.
const _platformHostname = getPlatformAppHostname(); // 'plottwisthq.com'
const _currentHostname = String(window.location.hostname || '').toLowerCase().trim();
const _isOnPlatformHost =
  _currentHostname === _platformHostname ||
  _currentHostname === `www.${_platformHostname}` ||
  _currentHostname === 'localhost' ||
  _currentHostname === '127.0.0.1';

const isPlatformLogin = computed(() => {
  if (isFundThredLogin.value) return true;
  if (isSchoolCareBridge.value) return false;
  // If we're not on the platform host (e.g. we're on app.itsco.health), this
  // is always a tenant login — never show platform branding.
  if (!_isOnPlatformHost) return false;
  return (
    !isOrgLogin.value &&
    !isSSTCLogin.value &&
    !isAppLike.value &&
    !String(brandingStore.portalHostPortalUrl || '').trim()
  );
});

// Per-tenant login background videos. Main hub login only — not nested portals.
// wide: web + iPad (481px+), narrow: phone (480px and below).
const TENANT_LOGIN_BG_VIDEOS = Object.freeze({
  plottwistco: {
    wide: '/branding/plottwistco-login-bg.mp4',
    narrow: '/branding/plottwistco-login-bg-mobile.mp4',
    fallbackBg: '#08081a',
  },
  itsco: {
    wide: '/branding/itsco-login-bg.mp4',
    narrow: '/branding/itsco-login-bg-mobile.mp4',
    fallbackBg: '#061018',
  },
  nlu: {
    wide: '/branding/nlu-login-bg.mp4',
    narrow: '/branding/nlu-login-bg-mobile.mp4',
    posterWide: '/branding/nlu-login-bg.png',
    posterNarrow: '/branding/nlu-login-bg-mobile.png',
    fallbackBg: '#070b1a',
  },
  nextlevelup: {
    wide: '/branding/nlu-login-bg.mp4',
    narrow: '/branding/nlu-login-bg-mobile.mp4',
    posterWide: '/branding/nlu-login-bg.png',
    posterNarrow: '/branding/nlu-login-bg-mobile.png',
    fallbackBg: '#070b1a',
  },
  nextleveluplcc: {
    wide: '/branding/nlu-login-bg.mp4',
    narrow: '/branding/nlu-login-bg-mobile.mp4',
    posterWide: '/branding/nlu-login-bg.png',
    posterNarrow: '/branding/nlu-login-bg-mobile.png',
    fallbackBg: '#070b1a',
  },
  tisi: {
    wide: '/branding/tisi-login-bg.mp4',
    narrow: '/branding/tisi-login-bg-mobile.mp4',
    fallbackBg: '#13304E',
  },
});

const tenantLoginVideoWideRef = ref(null);
const tenantLoginVideoNarrowRef = ref(null);

const isMainTenantHubLogin = (portalSlug) => {
  if (isPlatformLogin.value) return false;
  if (parentOrgSlug.value) return false;
  const target = String(portalSlug || '').trim().toLowerCase();
  if (!target) return false;
  const slug = String(loginSlug.value || '').trim().toLowerCase();
  const hostSlug = String(brandingStore.portalHostPortalUrl || '').trim().toLowerCase();
  if (slug === target) return true;
  if (!slug && hostSlug === target) return true;
  return false;
};

const activeTenantLoginVideos = computed(() => {
  if (isFundThredLogin.value || isAuricWellLogin.value) return null;
  for (const [portalSlug, sources] of Object.entries(TENANT_LOGIN_BG_VIDEOS)) {
    if (isMainTenantHubLogin(portalSlug)) return sources;
  }
  return null;
});

const tenantLoginVideoWideSrc = computed(() => {
  if (isAppLike.value && !isIpadPreviewMode.value) return '';
  return activeTenantLoginVideos.value?.wide || '';
});

const tenantLoginVideoNarrowSrc = computed(() => {
  if (isAppLike.value && !isIpadPreviewMode.value) return '';
  return activeTenantLoginVideos.value?.narrow || '';
});

const showTenantLoginVideo = computed(
  () => !isSchoolCareBridge.value && !!(tenantLoginVideoWideSrc.value || tenantLoginVideoNarrowSrc.value)
);

const showTisiLoginVideo = computed(() => isMainTenantHubLogin('tisi') && showTenantLoginVideo.value);
const showNluLoginVideo = computed(
  () =>
    showTenantLoginVideo.value
    && (isMainTenantHubLogin('nlu') || isMainTenantHubLogin('nextlevelup') || isMainTenantHubLogin('nextleveluplcc'))
);

const tenantLoginPosterWide = computed(() => activeTenantLoginVideos.value?.posterWide || '');
const tenantLoginPosterNarrow = computed(() => activeTenantLoginVideos.value?.posterNarrow || '');

const tenantLoginPageStyle = computed(() => {
  if (isPlatformLogin.value) return {};
  const palette = resolveLoginPalette(effectiveLoginSlug.value, loginTheme.value?.agency?.colorPalette || {});
  const primary = palette.primary || '#334155';
  const secondary = palette.secondary || '#1D2633';
  const accent = palette.accent || primary;
  const colors = {
    '--primary': primary, '--primary-color': primary, '--agency-primary-color': primary,
    '--secondary': secondary, '--secondary-color': secondary, '--agency-secondary-color': secondary,
    '--accent': accent, '--accent-color': accent, '--agency-accent-color': accent,
    '--va-primary': primary, '--va-accent': accent
  };
  const videos = activeTenantLoginVideos.value;
  if (!showTenantLoginVideo.value || !videos) return colors;
  const fallbackBg = videos.fallbackBg || '#070b1a';
  const posterWide = videos.posterWide || '';
  const posterNarrow = videos.posterNarrow || posterWide;
  return {
    ...colors,
    '--tenant-login-fallback-bg': fallbackBg,
    '--tenant-login-poster-wide': posterWide ? `url('${posterWide}')` : 'none',
    '--tenant-login-poster-narrow': posterNarrow ? `url('${posterNarrow}')` : 'none',
  };
});

const playTenantLoginBgVideos = async () => {
  if (!showTenantLoginVideo.value) return;
  await nextTick();
  for (const el of [tenantLoginVideoWideRef.value, tenantLoginVideoNarrowRef.value]) {
    if (!el) continue;
    try {
      el.muted = true;
      await el.play();
    } catch {
      // Autoplay may be blocked on mobile; poster + fallback background still show.
    }
  }
};

const useVideoAuthLayout = computed(() => showTenantLoginVideo.value);

const showTenantVideoHero = computed(
  () =>
    showTenantLoginVideo.value &&
    !loginParentBranding.value &&
    !isSSTCLogin.value &&
    !isAppLike.value
);

const tenantVideoAuthSubtitle = computed(() => {
  const name = String(loginTheme.value?.agency?.name || brandingStore.portalAgency?.name || '').trim();
  if (name) return `Log in to your ${name} account`;
  return authText("Sign in to continue");
});

// Fetch agency-specific login theme
let loginThemeRequest = 0;
onUnmounted(() => { loginThemeRequest += 1; });
const fetchLoginTheme = async (portalUrl) => {
  const request = ++loginThemeRequest;
  const loginPath = route.path;
  const isCurrent = () => request === loginThemeRequest && route.path === loginPath;
  try {
    loadingTheme.value = true;
    const response = await api.get(`/agencies/portal/${portalUrl}/login-theme`, { skipAuthRedirect: true, skipGlobalLoading: true });
    if (!isCurrent()) return;
    const data = response.data;

    // Summit-family logins serve on the tenant slug directly. Child orgs redirect to the parent tenant login.
    const canonical = (data?.agency?.canonicalLoginSlug || '').toString().trim().toLowerCase();
    const current = (portalUrl || '').toString().trim().toLowerCase();
    if (!isSchoolCareBridge.value && canonical && current && canonical !== current) {
      if (isSummitTenantSlug(canonical)) {
        router.replace({ path: `/${canonical}/login`, query: route.query });
      } else {
        const hostImplied = String(brandingStore.portalHostPortalUrl || '').trim().toLowerCase() || null;
        router.replace({
          path: buildOrgLoginPath(
            canonical,
            parentOrgSlug.value || hostImplied || null,
            hostImplied
          ),
          query: route.query
        });
      }
      return;
    }

    loginTheme.value = data;
    // Apply org theme so CSS variables (colors/background/fonts) match the org on /{slug}/login
    brandingStore.setPortalThemeFromLoginTheme(data);
  } catch (error) {
    if (!isCurrent()) return;
    console.error('Failed to fetch login theme:', error);
    // If agency not found, redirect to default login
    if (!isSchoolCareBridge.value && error.response?.status === 404) {
      router.replace(isFundThredLogin.value || isAuricWellLogin.value ? {path:'/login',query:route.query} : '/login');
    }
  } finally {
    if (isCurrent()) loadingTheme.value = false;
  }
};

// Ensure branding is loaded before rendering
onMounted(async () => {
  if (String(route.query?.sso || '') === '1') {
    const orgSlug = String(route.query.ssoOrg || effectiveLoginSlug.value || '').trim().toLowerCase();
    await runWorkspaceTransition(async () => {
      const [, user] = await Promise.all([
        fetchLoginTheme(orgSlug),
        completeGoogleLogin({ api, authStore, agencyStore, orgSlug, startActivityTracking })
      ]);
      requireVerifiedSession();
      await brandingStore.prepareDashboardIcons();
      signalFreshLogin();
      const auricwell = !user.requiresPasswordChange && auricWellAccountDestination({
        hostname:window.location.hostname,role:user.role,organizations:agencyStore.userAgencies,
        requestedSlug:orgSlug,redirectPath:safeLoginDestination(route.query.redirect),auricwellEntry:route.query.workspace==='auricwell'
      });
      if (auricwell?.organization) agencyStore.setCurrentAgency(auricwell.organization);
      if (auricwell?.hardNavigate) { window.location.assign(auricwell.path); return; }
      const destination = auricwell?.path || safeLoginDestination(route.query.redirect) || getDashboardRoute();
      await router.replace(user.requiresPasswordChange ? '/change-password' : destination);
    });
    return;
  }
  restoreLoginMemory();
  // Check biometric availability on native platforms
  if (isNativePlatform()) {
    const [{ available, biometryType }, hasToken] = await Promise.all([
      checkBiometricAvailability(),
      hasSavedToken()
    ]);
    if (available && hasToken) {
      biometricAvailable.value = true;
      biometricType.value = biometryType;
    }
  }

  if (showAppPreviewToggle) {
    try {
      const raw = String(localStorage.getItem(APP_PREVIEW_STORAGE_KEY) || '').trim().toLowerCase();
      // Back-compat: older toggle stored "1"/"0"
      appPreviewMode.value = raw === '1'
        ? 'phone'
        : (raw === '0' ? 'off' : (APP_PREVIEW_MODES.has(raw) ? raw : 'off'));
    } catch {
      appPreviewMode.value = 'off';
    }
    applyAppPreviewMode(appPreviewMode.value);
  }

  // If we were redirected back from Google callback with an error, show it.
  if (route.query?.error) {
    error.value = String(route.query.error);
  }
  if (route.query?.verified === '1') {
    verifiedSuccess.value = 'Email verified. You can now log in and create your club.';
    const { verified, ...rest } = route.query || {};
    router.replace({ path: route.path, query: rest });
  }

  // An explicit agency login owns its destination. Remembering a school account
  // must never navigate a returning agency staff member into that school portal.
  // Portal-specific shortcuts are restored below without changing the URL.

  if (isOrgLogin.value && loginSlug.value) {
    // Fetch agency-specific login theme
    await fetchLoginTheme(loginSlug.value);
  } else {
    // Platform login: ensure no stale org theme sticks around.
    // On custom-domain portals (or <portal>.app.<base> portals), /login should remain branded.
    if (!brandingStore.portalHostPortalUrl) {
      brandingStore.clearPortalTheme();
    }
    // Initialize portal theme if on subdomain/custom domain (separate from slug-based org logins)
    if (!isSchoolCareBridge.value) await brandingStore.initializePortalTheme();
    const hostSlug = String(
      brandingStore.portalHostPortalUrl || resolveHostImpliedPortalSlug(brandingStore) || ''
    ).trim().toLowerCase();
    if (hostSlug) {
      await fetchLoginTheme(hostSlug);
    }
  }

  // Restore username across redirects (and optionally auto-verify).
  try {
    const fromQuery = String(route.query?.u || '').trim();
    const pending = consumePendingLoginRoute(route.path);
    const restored = fromQuery || pending?.username || '';
    if (restored) username.value = restored;
    if (pending?.remember) rememberLogin.value = true;
    if ((pending || String(route.query?.mobile || '')==='1') && restored) {
      await verifyUsername({ reason: 'pending_route' });
      return;
    }
    // Summit-family logins: when username is pre-filled from URL, auto-verify to show password immediately.
    const currentSlugForAuto = String(loginSlug.value || '').trim().toLowerCase();
    if (restored && isSummitTenantSlug(currentSlugForAuto)) {
      await verifyUsername({ reason: 'pending_route' });
      return;
    }
  } catch {
    // ignore
  }

  if (isOrgLogin.value && loginSlug.value && !String(username.value || '').trim()) {
    const rememberedSchoolStaff = getRememberedSchoolStaffPasswordLogin();
    const currentOrg = String(loginSlug.value || '').trim().toLowerCase();
    if (
      rememberedSchoolStaff?.username &&
      rememberedSchoolStaff?.orgSlug &&
      rememberedSchoolStaff.orgSlug === currentOrg
    ) {
      username.value = rememberedSchoolStaff.username;
      rememberLogin.value = true;
      await verifyUsername({ reason: 'remembered_school_staff' });
      return;
    }

    // Summit-family branded logins (e.g. /sstc/login): if "remember username"
    // was checked on the previous sign-in, repopulate the field and auto-verify
    // so the user lands directly on the password step. We scope this to Summit
    // tenants for now so we don't change behavior on other org logins.
    if (isSummitTenantSlug(currentOrg)) {
      const rememberedPlatform = getRememberedLogin();
      if (
        rememberedPlatform?.username &&
        rememberedPlatform?.orgSlug &&
        rememberedPlatform.orgSlug === currentOrg
      ) {
        username.value = rememberedPlatform.username;
        rememberLogin.value = true;
        await verifyUsername({ reason: 'remembered' });
        return;
      }
    }
  }

  // Restore both password and Google accounts on every matching branded portal,
  // including custom-domain /login. An explicit username always takes priority.
  const memory = restoreLoginMemory();

  if (effectiveLoginSlug.value && memory.remembered && !memory.google && username.value && !showPassword.value) {
    await verifyUsername({ reason: 'remembered' });
  }
  await playTenantLoginBgVideos();
});

watch(showTenantLoginVideo, (active) => {
  if (active) playTenantLoginBgVideos();
});

// If the org slug or parent path changes while this view is mounted, refresh the login theme
watch(
  () => [loginSlug.value, parentOrgSlug.value],
  async (newPair, oldPair) => {
    const [newSlug, newParent] = newPair || [];
    const [oldSlug, oldParent] = oldPair || [];
    if (newSlug && (newSlug !== oldSlug || newParent !== oldParent)) {
      await fetchLoginTheme(newSlug);
    }
    if (!newSlug && oldSlug) {
      loginTheme.value = null;
      if (!brandingStore.portalHostPortalUrl) {
        brandingStore.clearPortalTheme();
      } else {
        await brandingStore.initializePortalTheme();
      }
    }
  }
);

const username = ref('');
const password = ref('');
const error = ref('');
const verifiedSuccess = ref('');
const loading = ref(false);
const workspacePreparing = ref(String(route.query?.sso || '') === '1');
const workspaceBusy = ref(workspacePreparing.value);
const workspaceError = ref('');
let workspaceContinuation = null;
const sessionLockStore = useSessionLockStore();
function requireVerifiedSession() {
  if (!sessionLockStore.lockConfig || sessionLockStore.isLocked || sessionLockStore.warningActive) {
    throw new Error('We couldn’t finish opening your workspace. Please try again.');
  }
}
async function runWorkspaceTransition(action) {
  workspaceContinuation = action;
  workspacePreparing.value = true;
  workspaceBusy.value = true;
  workspaceError.value = '';
  try { await action(); }
  catch (failure) {
    workspaceError.value = failure?.response?.data?.error?.message || failure?.message || 'We couldn’t connect. Please try again.';
  } finally { workspaceBusy.value = false; }
}
const retryWorkspace = () => workspaceContinuation && runWorkspaceTransition(workspaceContinuation);
const leaveWorkspaceLogin = async () => {
  // End the actual session before allowing a different account, including after a failed handoff.
  const destination = route.path;
  if (String(route.query?.sso || '') === '1') {
    try { localStorage.removeItem('authToken'); } catch { /* cookie logout */ }
  }
  await authStore.logout('manual', { skipStatusPrompt: true, redirectTo: destination });
};
const verifying = ref(false);
const passwordVisible = ref(false);
const showPassword = ref(false);
const identifyPasswordPolicy = ref(null);
const needsOrgChoice = ref(false);
const orgOptions = ref([]);
const selectedOrgSlug = ref('');
const rememberLogin = ref(false);
const rememberedGoogleLogin = ref(null);
const sstcClubBranding = ref(null); // populated after identify on Summit-family logins when we know the club context
const identifiedLoginMethod = ref('password');
function restoreLoginMemory() {
  // Wait for unknown custom hosts rather than briefly showing another tenant's account.
  if (!effectiveLoginSlug.value && !_isOnPlatformHost) return { remembered: false, google: null };
  const memory = getPortalLoginMemory(effectiveLoginSlug.value, {
    username: String(route.query?.u || username.value || ''), allowGoogle: !isIOSNative
  });
  username.value = memory.username;
  rememberedGoogleLogin.value = memory.google;
  if (memory.remembered || memory.google) rememberLogin.value = true;
  return memory;
}
watch(effectiveLoginSlug, (next, previous) => {
  // Discovery updates the agency context without leaving this branded form.
  // Keep the verified email and password step during that context update.
  if (isSchoolCareBridge.value) return;
  if (String(route.query?.sso || '') === '1' || workspacePreparing.value) return;
  // The host's portal slug can resolve after first paint (empty -> value). That is not a
  // different login page, so keep what the person typed.
  if (!previous && next) return;
  // A slug change that lands while a sign-in is in flight must not wipe the attempt.
  // The user would see the username step with an empty field and no message.
  if (loading.value || verifying.value) return;
  username.value = '';
  showPassword.value = false;
  needsOrgChoice.value = false;
  rememberedGoogleLogin.value = null;
  restoreLoginMemory();
});
const lastVerifiedUsername = ref('');
const lastUsernameInputAt = ref(0);
const showForgotPasswordMessage = ref(false);
const showGuardianTempPasswordMessage = ref(false);
const showForgotUsernameMessage = ref(false);
const lastErrorCode = ref(null);

const passwordExpiryBanner = computed(() => {
  const p = identifyPasswordPolicy.value;
  if (!p) return null;
  const days = Number(p.passwordPolicyDays) || 120;
  if (p.passwordExpired || (p.requiresPasswordChange && p.passwordExpiresInDays === 0)) {
    return {
      tone: 'expired',
      title: 'Password expired',
      body: `Your password has expired (${days}-day limit). After you sign in you will be asked to change it.`
    };
  }
  if (p.passwordExpiresSoon && p.passwordExpiresInDays != null) {
    const n = Number(p.passwordExpiresInDays);
    return {
      tone: 'soon',
      title: 'Password expiring soon',
      body: `Your password expires in ${n} day${n === 1 ? '' : 's'}. You’ll be prompted to change it soon.`
    };
  }
  return null;
});

// Recovery state (forgot password/username)
const recoveryLoading = ref(false);
const recoveryError = ref('');
const recoverySuccess = ref('');
const recoveryDebug = ref(null);
const forgotPasswordEmail = ref('');
const FORGOT_PASSWORD_COOLDOWN_MS = 90_000;
const forgotPasswordCooldownRemaining = ref(0);
let forgotPasswordCooldownTimer = null;
const recoverFirstName = ref('');
const recoverLastName = ref('');
const recoverRole = ref('');
const recoverMessage = ref('');
const recoverContactEmail = ref('');
const recoverSchoolName = ref('');
const recoverTriedSchoolEmail = ref(false);
const currentEmployeeRescueLoading = ref(false);
const canShowCurrentEmployeeRescue = computed(() =>
  isOrgLogin.value && String(username.value || '').trim().length > 0
);
const showRememberedGoogleButton = computed(() => {
  if (showPassword.value || needsOrgChoice.value) return false;
  return !!rememberedGoogleLogin.value?.orgSlug;
});
const returningAccountGreeting = computed(() => {
  const name = showRememberedGoogleButton.value && rememberedGoogleLogin.value?.displayName?.trim().split(/\s+/)[0];
  return name ? authText('Welcome back, {name}', {name}) : authText("Welcome back");
});

const showChangeUsernameButton = computed(() =>
  !needsOrgChoice.value && (showPassword.value || showRememberedGoogleButton.value)
);

const portalOrganizationIdForIntake = computed(() => {
  const id = loginTheme.value?.agency?.portalOrganizationId;
  const n = Number(id);
  return Number.isFinite(n) && n > 0 ? n : null;
});

/** School/program/learning org login: show public intakes before sign-in (no password step required). */
const showIntakesTrigger = computed(() => {
  if (isSchoolCareBridge.value) return false;
  const t = String(loginTheme.value?.agency?.organizationType || '').toLowerCase();
  return (
    isOrgLogin.value &&
    !needsOrgChoice.value &&
    SCHOOL_PORTAL_ORG_TYPES.includes(t)
  );
});

const staffIntakeMaster = computed(() => pickMasterStaffIntake(staffIntakeLinks.value));
const staffIntakeQrDisplay = computed(() =>
  staffIntakeQrFancyMode.value
    ? (staffIntakeQr.value.fancy || staffIntakeQr.value.simple)
    : (staffIntakeQr.value.simple || staffIntakeQr.value.fancy)
);

/** Portal slug used for public printable packet URLs. */
function enrollmentPacketSlug() {
  return String(loginSlug.value || loginTheme.value?.agency?.portalUrl || '').trim();
}

function printablePacketUrl(locale) {
  const slug = enrollmentPacketSlug();
  if (!slug) return '';
  return buildPublicSchoolPrintablePacketUrl(slug, locale, {
    origin: typeof window !== 'undefined' ? window.location.origin : '',
    apiBase: api.defaults?.baseURL || '/api'
  });
}

function printableQrDisplay(locale) {
  const q = printableQr.value[locale] || {};
  return printableQrFancyMode.value[locale]
    ? (q.fancy || q.simple)
    : (q.simple || q.fancy);
}

function hasPrintableQrVariants(locale) {
  const q = printableQr.value[locale] || {};
  return !!(q.fancy || q.simple);
}

function togglePrintableQrMode(locale) {
  printableQrFancyMode.value = {
    ...printableQrFancyMode.value,
    [locale]: !printableQrFancyMode.value[locale]
  };
}

function downloadQrDataUrl(dataUrl, filename) {
  if (!dataUrl) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename || 'enrollment-packet-qr.png';
  a.click();
}

function printQrDataUrl(dataUrl, title, url) {
  if (!dataUrl) return;
  const w = window.open('', '_blank', 'noopener,noreferrer,width=480,height=640');
  if (!w) return;
  const safeTitle = String(title || 'Enrollment packet').replace(/</g, '&lt;');
  const safeUrl = String(url && url !== '#' ? url : '').replace(/</g, '&lt;');
  const doc = w.document;
  doc.write(`<!doctype html><html><head><title>${safeTitle} QR</title>
    <style>
      body { font-family: system-ui, sans-serif; text-align: center; padding: 24px; }
      img { width: 280px; height: 280px; }
      .url { margin-top: 12px; font-size: 12px; word-break: break-all; color: #334155; }
    </style></head><body>
      <h1>${safeTitle}</h1>
      <img src="${dataUrl}" alt="QR" />
      ${safeUrl ? `<div class="url">${safeUrl}</div>` : ''}
    </body></html>`);
  doc.close();
  w.focus();
  w.print();
}

async function downloadPrintablePdf(locale) {
  const url = printablePacketUrl(locale);
  if (!url) return;
  printablePdfDownloading.value = { ...printablePdfDownloading.value, [locale]: true };
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Failed to download PDF');
    const blob = await res.blob();
    const a = document.createElement('a');
    const objectUrl = URL.createObjectURL(blob);
    a.href = objectUrl;
    a.download = `enrollment-packet-${locale}.pdf`;
    a.click();
    URL.revokeObjectURL(objectUrl);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  } finally {
    printablePdfDownloading.value = { ...printablePdfDownloading.value, [locale]: false };
  }
}

function staffIntakeUrl(link) {
  const k = String(link?.public_key || '').trim();
  return k ? buildPublicIntakeUrl(k) : '#';
}

async function loadPrintablePacketQrs() {
  const slug = enrollmentPacketSlug();
  if (!slug) return;
  printableQrLoading.value = true;
  printableQr.value = {
    en: { simple: '', fancy: '' },
    es: { simple: '', fancy: '' }
  };
  printableQrFancyMode.value = { en: true, es: true };
  try {
    const logoSrc = displayLogoUrl.value || '';
    await Promise.all(
      printablePacketLocales.map(async (locale) => {
        const url = printablePacketUrl(locale);
        if (!url) return;
        try {
          const { simple, fancy } = await buildFancyQrDataUrl(url, { size: 240, logoSrc });
          printableQr.value = {
            ...printableQr.value,
            [locale]: { simple, fancy }
          };
        } catch {
          /* leave empty for this locale */
        }
      })
    );
  } finally {
    printableQrLoading.value = false;
  }
}

async function loadStaffIntakeLinks() {
  const id = portalOrganizationIdForIntake.value;
  if (!id) return;
  staffIntakeLoading.value = true;
  staffIntakeError.value = '';
  try {
    const resp = await api.get(`/public-intake/school/${id}`, { skipGlobalLoading: true, skipAuthRedirect: true });
    const links = Array.isArray(resp.data?.links) ? resp.data.links : resp.data?.link ? [resp.data.link] : [];
    staffIntakeLinks.value = links;
    staffIntakeQr.value = { simple: '', fancy: '' };
    staffIntakeQrFancyMode.value = true;
    const master = pickMasterStaffIntake(links);
    if (master?.public_key) {
      const url = buildPublicIntakeUrl(master.public_key);
      const { simple, fancy } = await buildFancyQrDataUrl(url, {
        size: 240,
        logoSrc: displayLogoUrl.value || ''
      });
      staffIntakeQr.value = { simple, fancy };
    }
  } catch (e) {
    staffIntakeLinks.value = [];
    staffIntakeQr.value = { simple: '', fancy: '' };
    const st = e?.response?.status;
    if (st !== 404) {
      staffIntakeError.value = e?.response?.data?.error?.message || 'Could not load enrollment packet.';
    }
  } finally {
    staffIntakeLoading.value = false;
  }
}

async function copyStaffIntakeUrl(link) {
  const url = staffIntakeUrl(link);
  if (!url || url === '#') return;
  try {
    await navigator.clipboard.writeText(url);
    intakeCopyHint.value = 'Copied!';
    setTimeout(() => {
      intakeCopyHint.value = '';
    }, 2200);
  } catch {
    intakeCopyHint.value = 'Copy failed';
    setTimeout(() => {
      intakeCopyHint.value = '';
    }, 2200);
  }
}

watch(
  () => [intakesPanelOpen.value, portalOrganizationIdForIntake.value, loginSlug.value],
  ([open, id]) => {
    if (open && id) {
      loadStaffIntakeLinks();
      loadPrintablePacketQrs();
    }
  }
);

watch(
  () => [loginSlug.value, parentOrgSlug.value],
  () => {
    intakesPanelOpen.value = false;
    staffIntakeLinks.value = [];
    staffIntakeQr.value = { simple: '', fancy: '' };
    staffIntakeQrFancyMode.value = true;
    printableQr.value = {
      en: { simple: '', fancy: '' },
      es: { simple: '', fancy: '' }
    };
    printableQrFancyMode.value = { en: true, es: true };
    printablePdfDownloading.value = { en: false, es: false };
    intakeCopyHint.value = '';
    staffIntakeError.value = '';
  }
);

/** Same-origin post-login destination (e.g. a meeting join link) to carry through Google SSO. */
function ssoNextParam() {
  const captured = auricwellSsoDestination(route.query?.redirect, window.location.hostname) || (isSchoolCareBridge.value ? route.path : null);
  const redirectPath = isSchoolCareBridge.value && typeof captured === 'string' ? schoolCareBridgeExternalPath(captured) : captured;
  const safe = typeof redirectPath === 'string' && redirectPath.startsWith('/') && !redirectPath.startsWith('//') && !redirectPath.includes('\\') && !redirectPath.startsWith('//');
  return safe ? `&next=${encodeURIComponent(redirectPath)}` : '';
}

/** Append our captured `next` redirect onto a backend-issued Google start URL. */
function withSsoNext(path) {
  const p = String(path || '').trim();
  const nextParam = ssoNextParam();
  if (!p || !nextParam) return p;
  return `${p}${p.includes('?') ? '&' : '?'}${nextParam.replace(/^&/, '')}`;
}

const continueWithGoogle = () => {
  if (isIOSNative) return;
  const slug = effectiveLoginSlug.value;
  if (!slug) return;
  const base = getBackendBaseUrl();
  setSsoRememberChoice(rememberLogin.value, slug);
  loading.value = true;
  window.location.href = `${base}/auth/google/start?orgSlug=${encodeURIComponent(slug)}${ssoNextParam()}`;
};

const identifyGoogleAccount = async () => {
  if (!username.value.trim()) {
    error.value = 'Enter your work email to continue with Google.';
    document.getElementById('username')?.focus();
    return;
  }
  await verifyUsername({ reason: 'user' });
  if (!error.value && identifiedLoginMethod.value === 'password' && showPassword.value) {
    error.value = 'This account uses a password. Sign in with your password to continue.';
  }
};

const openLoginSecurity = async () => {
  showLoginSecurity.value = true;
  await nextTick();
  document.getElementById('login-security-guidance')?.focus();
};

const startRememberedGoogleLogin = () => {
  if (isIOSNative) return;
  const rememberedOrg = String(rememberedGoogleLogin.value?.orgSlug || '').trim().toLowerCase();
  if (!rememberedOrg) return;
  const base = getBackendBaseUrl();
  setSsoRememberChoice(rememberLogin.value, rememberedOrg);
  loading.value = true;
  window.location.href = `${base}/auth/google/start?orgSlug=${encodeURIComponent(rememberedOrg)}&loginHint=${encodeURIComponent(rememberedGoogleLogin.value.loginHint || rememberedGoogleLogin.value.username)}${ssoNextParam()}`;
};

const saveRememberPreference = () => {
  const slug = effectiveLoginSlug.value || rememberedGoogleLogin.value?.orgSlug;
  if (slug) setSsoRememberChoice(rememberLogin.value, slug);
  if (rememberLogin.value) {
    if (slug && username.value.trim()) setRememberedLogin({ username: username.value, orgSlug: slug, parentOrgSlug: resolveParentForNestedLogin(slug) });
  } else {
    clearRememberedLogin(slug || null);
    clearRememberedGoogleLogin(slug || null);
    clearRememberedSchoolStaffPasswordLogin(slug || null);
    for (const key of ['username', 'verify', 'remember']) {
      try { sessionStorage.removeItem(`__pt_login_pending_${key}__`); } catch { /* Storage may be disabled. */ }
    }
  }
};
const forgetRememberedAccount = () => {
  clearRememberedGoogleLogin(rememberedGoogleLogin.value?.orgSlug);
  rememberLogin.value = false;
  saveRememberPreference();
  resetToUsernameStep();
};

const loginAuto=createLoginAutomation({read:()=>({username:String(username.value||''),password:password.value,verifiedUsername:lastVerifiedUsername.value,showPassword:showPassword.value,needsOrgChoice:needsOrgChoice.value,loading:loading.value,verifying:verifying.value}),verify:options=>verifyUsername(options),submit:()=>handleSubmit()});
onUnmounted(()=>loginAuto.dispose());
const onUsernameInput = () => {
  lastUsernameInputAt.value = Date.now();loginAuto.usernameChanged();
};
const onPasswordInput = event => loginAuto.passwordInput(event);
watch([lastVerifiedUsername, showPassword, loading, verifying, needsOrgChoice], () => loginAuto.readyChanged());

const resetToUsernameStep = () => {
  const rememberedSlug = effectiveLoginSlug.value || rememberedGoogleLogin.value?.orgSlug;
  showPassword.value = false;
  needsOrgChoice.value = false;
  password.value = '';
  username.value = '';
  lastErrorCode.value = null;
  lastVerifiedUsername.value = '';
  identifiedFamilySurface.value = '';
  identifyPasswordPolicy.value = null;
  sstcClubBranding.value = null;
  rememberedGoogleLogin.value = null;
  error.value = '';
  if (!rememberLogin.value && rememberedSlug) clearRememberedLogin(rememberedSlug);
  for (const key of ['username', 'verify', 'remember']) {
    try { sessionStorage.removeItem(`__pt_login_pending_${key}__`); } catch { /* optional */ }
  }
  nextTick(() => document.getElementById('username')?.focus());
};

const verifyUsername = async ({ orgSlugOverride = null, reason = 'user' } = {}) => {
  try {
    const u = String(username.value || '').trim();
    if (!u) return;
    if (verifying.value) return;

    verifying.value = true;
    error.value = '';
    lastErrorCode.value = null;
    needsOrgChoice.value = false;
    orgOptions.value = [];
    identifyPasswordPolicy.value = null;

    const slug =
      orgSlugOverride ||
      effectiveLoginSlug.value ||
      (selectedOrgSlug.value ? String(selectedOrgSlug.value).trim().toLowerCase() : null);

    const resp = await api.post(
      '/auth/identify',
      {
        username: u,
        organizationSlug: slug || undefined,
        ...(isSchoolCareBridge.value ? { surface: 'schoolcarebridge' } : {})
      },
      { skipGlobalLoading: true, skipAuthRedirect: true }
    );

    const data = resp?.data || {};
    identifiedFamilySurface.value = data?.familyPortalSurface || '';
    const matched = data?.matched === true;
    if (!matched) {
      showPassword.value = false;
      needsOrgChoice.value = false;
      error.value = 'Username not found. Please check and try again.';
      return;
    }

    lastVerifiedUsername.value = String(data?.normalizedUsername || u).trim().toLowerCase();
    identifiedLoginMethod.value = String(data?.login?.method || 'password').toLowerCase();
    identifyPasswordPolicy.value = {
      passwordExpired: data?.passwordExpired === true,
      passwordExpiresSoon: data?.passwordExpiresSoon === true,
      passwordExpiresInDays: data?.passwordExpiresInDays ?? null,
      requiresPasswordChange: data?.requiresPasswordChange === true,
      passwordPolicyDays: data?.passwordPolicyDays ?? 120
    };

    if (data.schoolCareBridgeRedirect && !isSchoolCareBridge.value) {
      const target = new URL(data.schoolCareBridgeRedirect);
      if (target.protocol === 'https:' && ['mh4kidz.org', 'schoolcarebridge.org', 'www.schoolcarebridge.org', 'app.schoolcarebridge.org'].includes(target.hostname)) {
        window.location.assign(target.href); return;
      }
    }
    if (data?.needsOrgChoice === true && isSchoolCareBridge.value) {
      needsOrgChoice.value = true; orgOptions.value = data.orgOptions || [];
      showPassword.value = false; selectedOrgSlug.value = ''; return;
    }
    if (data?.needsOrgChoice === true) {
      // Simplified login UX: never show an org picker.
      // Keep users on the login route they chose and continue with password.
      needsOrgChoice.value = false;
      orgOptions.value = [];
      selectedOrgSlug.value = '';
      showPassword.value = true;
      return;
    }

    const ro = data?.resolvedOrg || null;
    // IMPORTANT: prefer portal_url as the branded portal path segment.
    const resolvedSlug = String(ro?.portal_url || ro?.portalUrl || ro?.slug || '').trim().toLowerCase();
    const resolvedOrgType = String(ro?.organization_type || ro?.organizationType || '').toLowerCase();

    if (isSchoolCareBridge.value) {
      if (resolvedOrgType === 'school' && resolvedSlug && route.params.organizationSlug !== resolvedSlug) {
        setPendingLoginRoute({ username: u, path: schoolCareBridgePath(resolvedSlug), remember: rememberLogin.value });
        await router.replace({ path: schoolCareBridgePath(resolvedSlug), query: { ...route.query } }); return;
      }
      // Agency identities keep the SchoolCareBridge login presentation.
      // Authenticate in the resolved organization; choose authorized schools after login.
      scbAuthOrg.value = resolvedSlug || String(route.params.organizationSlug || '');
      if (identifiedLoginMethod.value === 'google') {
        const path = withSsoNext(String(data?.login?.googleStartUrl || ''));
        if (path) { window.location.assign(`${getBackendBaseUrl()}${path}`); return; }
      }
      showPassword.value = true; return;
    }

    const current = effectiveLoginSlug.value || '';
    const isSummitLogin = isSummitTenantSlug(current);

    // School staff must sign in on their school's branded login — not a sibling school URL.
    if (
      resolvedSlug &&
      SCHOOL_PORTAL_ORG_TYPES.includes(resolvedOrgType) &&
      current &&
      current !== resolvedSlug
    ) {
      const hostImplied = resolveHostImpliedPortalSlug(brandingStore) || null;
      const targetLoginPath = buildOrgLoginPath(
        resolvedSlug,
        resolveParentForNestedLogin(resolvedSlug),
        hostImplied
      );
      if (rememberLogin.value) {
        setRememberedLogin({
          username: u,
          orgSlug: resolvedSlug,
          parentOrgSlug: resolveParentForNestedLogin(resolvedSlug)
        });
        setRememberedSchoolStaffPasswordLogin({
          username: u,
          orgSlug: resolvedSlug,
          parentOrgSlug: resolveParentForNestedLogin(resolvedSlug)
        });
      }
      try {
        setPendingLoginRoute({ username: u, path: targetLoginPath, remember: rememberLogin.value });
      } catch {
        // ignore
      }
      await router.replace({
        path: targetLoginPath,
        query: isFundThredLogin.value || isConversaLogin.value ? route.query : loginVerificationQuery(route.query)
      });
      return;
    }

    // Summit-family logins stay on the tenant login the user chose.
    // This prevents /sstc from snapping over to unrelated org portals like /itsco or /rudy.
    if (isSummitLogin || identifiedFamilySurface.value) {
      // Skip redirect; fall through to show password (or Google)
    } else if (resolvedSlug) {
      const hostImplied = resolveHostImpliedPortalSlug(brandingStore) || null;
      // On app.itsco.health, flat /login is already the ITSCO branded login — never bounce to /itsco/login.
      const onHostBrandedLogin = !!(hostImplied && hostImplied === resolvedSlug);

      // If this verification indicates we should be on a different branded login, route there.
      if (!onHostBrandedLogin && (!current || current !== resolvedSlug)) {
        const targetLoginPath = buildOrgLoginPath(
          resolvedSlug,
          resolveParentForNestedLogin(resolvedSlug),
          hostImplied
        );
        const normalizeLoginPath = (p) => String(p || '').replace(/\/+$/, '') || '/';
        const currentLoginPath = normalizeLoginPath(route.path);
        const normalizedTarget = normalizeLoginPath(targetLoginPath);

        // Same effective login page (e.g. /login on app.itsco.health ≡ /itsco/login after strip).
        if (currentLoginPath !== normalizedTarget) {
          // Persist before navigation so return visits open /{parent}/{school}/login (e.g. /itsco/rudy/login).
          if (rememberLogin.value && resolvedSlug) {
            setRememberedLogin({
              username: u,
              orgSlug: resolvedSlug,
              parentOrgSlug: resolveParentForNestedLogin(resolvedSlug)
            });
          }
          try {
            setPendingLoginRoute({ username: u, path: normalizedTarget, remember: rememberLogin.value });
          } catch {
            // ignore
          }
          await router.replace({
            path: normalizedTarget,
            query: isFundThredLogin.value || isConversaLogin.value ? route.query : loginVerificationQuery(route.query)
          });
          return;
        }
      }
    }

    // Remember username + portal path (works from platform /login and org pages like /itsco/login).
    if (rememberLogin.value && resolvedSlug) {
      // When we're already on the correct branded login (e.g. /sstc/login), always store the
      // current canonical loginSlug rather than the internal org alias ('summit-stats').
      // This prevents the partner-hub redirect from building /sstc/summit-stats/login on the
      // next visit and trapping the user in the two-step nested flow.
      const slugToStore = ((isSummitLogin || identifiedFamilySurface.value) && loginSlug.value) ? loginSlug.value : resolvedSlug;
      setRememberedLogin({
        username: u,
        orgSlug: slugToStore,
        parentOrgSlug: resolveParentForNestedLogin(slugToStore)
      });
    } else if (!rememberLogin.value) {
      if (resolvedSlug || effectiveLoginSlug.value) clearRememberedLogin(resolvedSlug || effectiveLoginSlug.value);
      try {
        sessionStorage.removeItem('__pt_login_pending_username__');
        sessionStorage.removeItem('__pt_login_pending_verify__');
        sessionStorage.removeItem('__pt_login_pending_remember__');
      } catch {
        /* ignore */
      }
    }

    // Capture SSTC club branding for the dual-brand split panel
    sstcClubBranding.value =
      data?.affiliationBranding && (data.affiliationBranding.logoUrl || data.affiliationBranding.name)
        ? data.affiliationBranding
        : null;

    // Decide between Google vs password.
    const method = String(data?.login?.method || 'password').toLowerCase();
    if (method === 'google') {
      if (isIOSNative) {
        // iOS bundle does not offer Google sign-in (Apple 4.8). Send the user
        // to password mode and tell them why so they don't get stuck.
        error.value = 'Google sign-in is only available on the web. Please sign in with your password here, or open the web app to use Google.';
        showPassword.value = true;
        return;
      }
      // After timeout or a remembered return visit, offer one-click SSO instead of
      // immediately bouncing to Google before the user sees the login screen.
      const slugForRemember = effectiveLoginSlug.value || resolvedSlug;
      if (slugForRemember && (reason === 'remembered' || reason === 'remembered_school_staff' || reason === 'pending_route')) {
        rememberedGoogleLogin.value = getPortalLoginMemory(slugForRemember, { username: u }).google || {
          username: u,
          orgSlug: slugForRemember,
          parentOrgSlug: resolveParentForNestedLogin(slugForRemember)
        };
        showPassword.value = false;
        return;
      }
      const path = withSsoNext(String(data?.login?.googleStartUrl || '').trim());
      if (path) {
        const base = getBackendBaseUrl();
        setSsoRememberChoice(rememberLogin.value, slugForRemember);
        loading.value = true;
        window.location.href = `${base}${path.startsWith('/') ? '' : '/'}${path}`;
        return;
      }
      // Fallback: if backend didn't provide URL, use current org loginSlug.
      continueWithGoogle();
      return;
    }

    showPassword.value = true;
  } catch (e) {
    error.value = rateLimitNotice(e) || e?.response?.data?.error?.message || 'Verification failed. Please try again.';
    showPassword.value = false;
    needsOrgChoice.value = false;
  } finally {
    verifying.value = false;
  }
};

const maybeVerify = async () => {
  if (showPassword.value || needsOrgChoice.value || verifying.value) return;
  // Password managers (iCloud/1Password/etc.) may update inputs shortly after blur.
  // Wait briefly so we verify the final, settled username value.
  await new Promise((resolve) => setTimeout(resolve, 250));
  if (showPassword.value || needsOrgChoice.value || verifying.value) return;
  const u = String(username.value || '').trim().toLowerCase();
  if (!u) return;
  if (Date.now() - Number(lastUsernameInputAt.value || 0) < 200) return;
  if (u === String(lastVerifiedUsername.value || '').trim().toLowerCase()) return;
  await verifyUsername({ reason: 'blur' });
};

const handleSubmit = async () => {
  if(loading.value || verifying.value)return;
  loginAuto.submissionStarted();
  if (isPlatformLogin.value) {
    if (verifying.value || loading.value) return;
    const email = username.value.trim().toLowerCase();
    if (!email) {
      document.getElementById('username')?.focus();
      return;
    }
    // Preserve account-specific SSO routing before sending password credentials.
    if (!showPassword.value || lastVerifiedUsername.value !== email) {
      await verifyUsername({ reason: 'submit' });
      if (!isPlatformLogin.value || !showPassword.value || error.value || identifiedLoginMethod.value !== 'password') return;
    }
    if (!password.value) {
      document.getElementById('password')?.focus();
      return;
    }
    await handleLogin();
    return;
  }
  if (needsOrgChoice.value) {
    if (!selectedOrgSlug.value) return;
    await verifyUsername({ orgSlugOverride: selectedOrgSlug.value, reason: 'org_choice' });
    return;
  }
  if (!showPassword.value) {
    await verifyUsername({ reason: 'submit' });
    return;
  }
  await handleLogin();
};

const handlePasskeyLogin = async (data) => {
  authStore.setAuth(null, data.user, data.sessionId);
  rememberAuthenticatedPortalLanguage(data.user, authLocale.value);
  try { sessionStorage.setItem('justLoggedIn','true'); sessionStorage.setItem('justLoggedInAt',String(Date.now())); } catch { /* cookie-only sign-in */ }
  await authStore.refreshUser();
  await handleLogin({success:true,agencies:data.agencies});
};

const handleLogin = async (passkeyResult = null) => {
  error.value = '';
  lastErrorCode.value = null;
  loading.value = true;
  
  const result = passkeyResult || await authStore.login(username.value, password.value, loginSlug.value);
  
  if (result.success) {
    rememberAuthenticatedPortalLanguage(authStore.user, authLocale.value);
    await runWorkspaceTransition(async () => {
      const roleLowerEarly = String(authStore.user?.role || '').toLowerCase();
      if (roleLowerEarly !== 'kiosk') {
        // Warm staff dashboard icons non-blocking (family/school portals never render them).
        if (!['client_guardian', 'guardian', 'client', 'school_staff'].includes(roleLowerEarly)) {
          void brandingStore.prepareDashboardIcons();
        }
        await startActivityTracking({ force: true });
        requireVerifiedSession();
      }
      const currentOrgSlug = String(effectiveLoginSlug.value || '').trim().toLowerCase();
      saveRememberPreference();
      const roleNorm = String(authStore.user?.role || '').toLowerCase();
      const verifiedMethod = String(identifiedLoginMethod.value || 'password').toLowerCase();

      // Kiosk users go to kiosk app (no agency fetch)
      if (authStore.user?.role?.toLowerCase() === 'kiosk') {
        await router.push('/kiosk/app');
        loading.value = false;
        return;
      }
      agencyStore.setNavigationSlug(currentOrgSlug);
      // Prefer agencies from login payload (already fetched server-side). Fall back to a dedicated fetch.
      if (authStore.user.role !== 'super_admin') {
        const loginAgencies = Array.isArray(result.agencies) ? result.agencies : [];
        if (loginAgencies.length > 0 && authStore.user.type !== 'approved_employee') {
          agencyStore.applyLoginAgencies(loginAgencies);
        } else {
          await agencyStore.fetchUserAgencies();
        }
      } else if (Array.isArray(result.agencies) && result.agencies.length) {
        // Super-admin: seed membership list without blocking on the full /agencies catalog.
        agencyStore.applyLoginAgencies(result.agencies);
      }

      // A public login page may belong to a different tenant than this account.
      // Replace its provisional organization context with an actual membership
      // before dashboard selection; school staff retain their school branding.
      const loginOrganization = authenticatedLoginOrganization({
        agencies: agencyStore.userAgencies, role: roleNorm,
        requestedSlug: currentOrgSlug, currentAgency: agencyStore.currentAgency
      });
      if (loginOrganization) {
        agencyStore.setCurrentAgency(loginOrganization);
        organizationStore.setCurrentOrganization(loginOrganization);
      }

      const auricWellDestination = !authStore.user?.requiresPasswordChange && auricWellAccountDestination({
        hostname: window.location.hostname, role: roleNorm, organizations: agencyStore.userAgencies,
        requestedSlug: currentOrgSlug, redirectPath: safeLoginDestination(route.query.redirect), auricwellEntry: route.query.workspace === 'auricwell'
      });
      if (auricWellDestination) {
        if (auricWellDestination.organization) agencyStore.setCurrentAgency(auricWellDestination.organization);
        if (auricWellDestination.hardNavigate) window.location.assign(auricWellDestination.path);
        else await router.replace(auricWellDestination.path);
        loading.value = false; return;
      }
      if (isSchoolCareBridge.value) {
        sessionStorage.removeItem('__pt_login_pending_username__');
        sessionStorage.removeItem('__pt_login_pending_verify__');
        const destination = route.query.redirect;
        const safeDestination = typeof destination === 'string' && isSchoolCareBridgePath(destination) && !destination.includes('\\');
        await router.replace(safeDestination ? destination : schoolCareBridgePath(String(route.params.organizationSlug || '')));
        loading.value = false; return;
      }
      if (window.location.hostname === 'plotlinepo.com' && !authStore.user?.requiresPasswordChange) {
        const destination=safeLoginDestination(route.query.redirect);
        await router.replace(destination?.startsWith('/plotline/')?destination:'/plotline/app'); loading.value = false; return;
      }
      const agencies = agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? [];
      const agencyList = Array.isArray(agencies) ? agencies : [];
      const schoolStaffSlug = roleNorm === 'school_staff' ? getPrimarySchoolStaffPortalSlug(agencyList) : null;

      if (roleNorm === 'school_staff' && schoolStaffSlug) {
        const parentForSchool = resolveParentForNestedLogin(schoolStaffSlug);
        if (rememberLogin.value) {
          setRememberedLogin({
            username: String(username.value || '').trim(),
            orgSlug: schoolStaffSlug,
            parentOrgSlug: parentForSchool
          });
        }
        if (verifiedMethod === 'password') {
          if (rememberLogin.value) {
            setRememberedSchoolStaffPasswordLogin({
              username: String(username.value || '').trim(),
              orgSlug: schoolStaffSlug,
              parentOrgSlug: parentForSchool
            });
          } else {
            clearRememberedSchoolStaffPasswordLogin(currentOrgSlug);
          }
        }
      } else if (roleNorm === 'school_staff' && verifiedMethod === 'password' && rememberLogin.value && currentOrgSlug) {
        setRememberedSchoolStaffPasswordLogin({
          username: String(username.value || '').trim(),
          orgSlug: currentOrgSlug,
          parentOrgSlug: parentOrgSlug.value || null
        });
      } else if (roleNorm === 'school_staff' && verifiedMethod === 'password' && !rememberLogin.value) {
        clearRememberedSchoolStaffPasswordLogin(currentOrgSlug);
      }

      if (authStore.user?.requiresPasswordChange) {
        if (roleNorm === 'school_staff' && schoolStaffSlug) {
          await router.push(`/${schoolStaffSlug}/change-password`);
        } else {
          await router.push('/change-password');
        }
        loading.value = false;
        return;
      }

      const redirectPath = route.query?.redirect;
      if (redirectPath && typeof redirectPath === 'string' && redirectPath.startsWith('/') && !redirectPath.startsWith('//') && !redirectPath.includes('\\')) {
        await router.replace(redirectPath);
        loading.value = false;
        return;
      }

      // A guardian's authorized service agency can differ from the primary
      // agency on their account. Resolve from the authenticated family overview,
      // never from a public login slug or a provisional staff membership.
      if (['client_guardian', 'client'].includes(roleNorm) && currentOrgSlug) {
        try {
          const { data } = await api.get('/guardian-portal/overview', { skipGlobalLoading: true });
          try {
            if (typeof guardianStore.seedLoginOverview === 'function') {
              guardianStore.seedLoginOverview(data, authStore.user?.id, localStorage.getItem('sessionId'));
            }
          } catch { /* best effort handoff */ }
          const profiles = [...(Array.isArray(data?.children) ? data.children : []), ...(data?.me ? [data.me] : [])];
          const familyOrganization = resolveFamilyPortalOrganization(familyCareAgencies(profiles), currentOrgSlug);
          if (familyOrganization) {
            agencyStore.setCurrentAgency(familyOrganization);
            organizationStore.setCurrentOrganization(familyOrganization);
            await router.replace(familyPortalDashboardPath(familyOrganization));
            loading.value = false; return;
          }
        } catch { /* Ordinary authorized default remains available after a failed overview. */ }
      }

      const summitDestination = summitPostLoginDestination(currentOrgSlug, authStore.user?.role);
      if (summitDestination) {
        await router.replace(summitDestination);
        loading.value = false;
        return;
      }

      // Club managers (admin with no agencies) go to Admin - their main interface for creating/managing club
      const hasNoAgencies = !Array.isArray(agencyList) || agencyList.length === 0;
      const isAdmin = String(authStore.user?.role || '').toLowerCase() === 'admin';
      if (isAdmin && hasNoAgencies && loginSlug.value) {
        // On app.itsco.health, /itsco/admin is stripped to /admin — push flat to avoid login↔admin ping-pong.
        const slug = String(loginSlug.value || '').trim().toLowerCase();
        const hostImplied = resolveHostImpliedPortalSlug(brandingStore);
        const adminPath = hostImplied && hostImplied === slug ? '/admin' : `/${slug}/admin`;
        await router.replace(adminPath);
        loading.value = false;
        return;
      }

      if (roleNorm === 'school_staff' && schoolStaffSlug) {
        await router.replace(`/${schoolStaffSlug}/dashboard`);
        loading.value = false;
        return;
      }

      await router.replace(getDashboardRoute());
    });
  } else {
    error.value = result.error;
    lastErrorCode.value = result.code || null;
  }
  
  loading.value = false;
};

const clearForgotPasswordCooldownTimer = () => {
  if (forgotPasswordCooldownTimer) {
    clearInterval(forgotPasswordCooldownTimer);
    forgotPasswordCooldownTimer = null;
  }
};

const startForgotPasswordCooldown = () => {
  clearForgotPasswordCooldownTimer();
  const endsAt = Date.now() + FORGOT_PASSWORD_COOLDOWN_MS;
  const tick = () => {
    const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    forgotPasswordCooldownRemaining.value = left;
    if (left <= 0) clearForgotPasswordCooldownTimer();
  };
  tick();
  forgotPasswordCooldownTimer = setInterval(tick, 250);
};

const forgotPasswordSubmitLabel = computed(() => {
  if (recoveryLoading.value) return authText("Sending…");
  if (forgotPasswordCooldownRemaining.value > 0) {
    return authText('Sent ({seconds}s)', { seconds:forgotPasswordCooldownRemaining.value });
  }
  return authText("Send recovery link");
});

onUnmounted(() => {
  clearForgotPasswordCooldownTimer();
});

const showForgotPassword = () => {
  showForgotPasswordMessage.value = true;
  showGuardianTempPasswordMessage.value = false;
  showForgotUsernameMessage.value = false;
  recoveryError.value = '';
  recoverySuccess.value = '';
  recoveryDebug.value = null;
  const u = String(username.value || '').trim();
  forgotPasswordEmail.value = u.includes('@') ? u : '';
};

watch(() => route.query.recovery, value => { if (value === 'password') showForgotPassword(); }, { immediate: true });

const showForgotUsername = () => {
    // Agencies are now stored in localStorage by fetchUserAgencies for future login redirects
  showForgotUsernameMessage.value = true;
  showForgotPasswordMessage.value = false;
  recoveryError.value = '';
  recoverySuccess.value = '';
  recoveryDebug.value = null;
  recoverFirstName.value = '';
  recoverLastName.value = '';
  recoverRole.value = isSchoolPortalOrg.value ? 'school_staff' : '';
  recoverMessage.value = '';
  recoverContactEmail.value = '';
  recoverSchoolName.value = String(loginTheme.value?.agency?.name || '').trim();
  recoverTriedSchoolEmail.value = false;
};

const closeRecoveryModals = () => {
  showForgotPasswordMessage.value = false;
  showGuardianTempPasswordMessage.value = false;
  showForgotUsernameMessage.value = false;
  recoveryLoading.value = false;
  recoveryError.value = '';
  recoverySuccess.value = '';
  recoveryDebug.value = null;
  // Keep cooldown running so reopening the modal still enforces the wait.
};

const showGuardianTempPasswordHelp = () => {
  showGuardianTempPasswordMessage.value = true;
  showForgotPasswordMessage.value = false;
  showForgotUsernameMessage.value = false;
  recoveryError.value = '';
  recoverySuccess.value = '';
  const u = String(username.value || '').trim();
  forgotPasswordEmail.value = u.includes('@') ? u : forgotPasswordEmail.value;
};

const recoveryRecaptchaRequired = ref(false);
const recoveryCaptchaScope = createLoginRecoveryCaptchaScope(async params => {
  const resp = await api.post('/auth/recovery-status', params, { skipGlobalLoading: true, skipAuthRedirect: true });
  return resp?.data?.recaptcha;
});
watch([loginSlug, username, forgotPasswordEmail, recoverContactEmail], () => {
  recoveryCaptchaScope.invalidate();
  recoveryRecaptchaRequired.value = false;
}, { flush: 'sync' });
onUnmounted(() => recoveryCaptchaScope.dispose());

const bootstrapRecoveryRecaptcha = async identifier => {
  const result = await recoveryCaptchaScope.load({ organizationSlug: loginSlug.value || '', identifier });
  if (!result.current) return false;
  recoveryRecaptchaRequired.value = result.required;
  return true;
};

const submitGuardianTempPasswordHelp = async () => {
  recoveryLoading.value = true;
  recoveryError.value = '';
  recoverySuccess.value = '';
  try {
    const resp = await api.post('/auth/request-guardian-temp-password', {
      email: String(forgotPasswordEmail.value || '').trim(),
      ...(isSchoolCareBridge.value ? { surface: 'schoolcarebridge' } : {}),
      organizationSlug: loginSlug.value || undefined
    }, { skipGlobalLoading: true, skipAuthRedirect: true });
    recoverySuccess.value = resp?.data?.message
      || 'If this matches a parent or guardian access token, the care team can send a new token or a temporary password.';
  } catch {
    recoveryError.value = 'We could not submit your request. Please try again in a few minutes.';
  } finally {
    recoveryLoading.value = false;
  }
};

const submitForgotPassword = async () => {
  if (forgotPasswordCooldownRemaining.value > 0) return;
  recoveryLoading.value = true;
  recoveryError.value = '';
  recoverySuccess.value = '';
  recoveryDebug.value = null;
  try {
    // No captcha on forgot password — public/local login do not use it, and
    // waiting on Enterprise script load was hanging the button with no feedback.
    const resp = await api.post('/auth/request-password-reset', {
      email: String(forgotPasswordEmail.value || '').trim(),
      ...(isSchoolCareBridge.value ? { surface: 'schoolcarebridge' } : {}),
      organizationSlug: loginSlug.value || undefined
    }, { skipGlobalLoading: true, skipAuthRedirect: true });

    recoverySuccess.value = resp?.data?.message || authText("If the email matches an account, you will receive a recovery link shortly.");
    recoveryDebug.value = resp?.data?.debug || null;
    startForgotPasswordCooldown();
  } catch (e) {
    recoveryError.value = 'We could not submit your request. Please try again in a few minutes.';
    recoveryDebug.value = e?.response?.data?.debug || null;
  } finally {
    recoveryLoading.value = false;
  }
};

const submitCurrentEmployeeRescue = async () => {
  currentEmployeeRescueLoading.value = true;
  recoveryError.value = '';
  recoverySuccess.value = '';
  recoveryDebug.value = null;
  try {
    const u = String(username.value || '').trim();
    if (!u) {
      recoveryError.value = 'Enter your username first, then click current employee.';
      return;
    }
    const resp = await api.post('/auth/identify', {
      username: u,
      organizationSlug: loginSlug.value || undefined,
      rescue: true
    }, { skipGlobalLoading: true, skipAuthRedirect: true });

    const method = String(resp?.data?.login?.method || 'password').toLowerCase();
    if (method === 'google') {
      if (isIOSNative) {
        recoveryError.value = 'Google sign-in is only available on the web. Use Password recovery to set a password you can use in this app.';
        return;
      }
      const path = withSsoNext(String(resp?.data?.login?.googleStartUrl || '').trim());
      if (path) {
        const base = getBackendBaseUrl();
        window.location.href = `${base}${path.startsWith('/') ? '' : '/'}${path}`;
        return;
      }
      continueWithGoogle();
      return;
    }
    recoveryError.value = 'This account is set to password login. Sign in with your password or choose Password recovery.';
  } catch {
    recoveryError.value = 'We could not route your sign-in right now. Please try again or choose Password recovery.';
  } finally {
    currentEmployeeRescueLoading.value = false;
  }
};

const submitForgotUsername = async () => {
  if (!recoverTriedSchoolEmail.value) {
    recoveryError.value = 'Confirm you tried your official school email first.';
    return;
  }
  recoveryLoading.value = true;
  recoveryError.value = '';
  recoverySuccess.value = '';
  recoveryDebug.value = null;
  try {
    if (!await bootstrapRecoveryRecaptcha(recoverContactEmail.value || username.value)) return;
    const captchaToken = await getLoginRecoveryCaptchaToken('login_recover_username');
    if (recoveryRecaptchaRequired.value && !captchaToken) {
      recoveryError.value = 'Security verification did not complete. Please refresh and try again.';
      return;
    }
    const resp = await api.post('/auth/recover-username', {
      firstName: String(recoverFirstName.value || '').trim(),
      lastName: String(recoverLastName.value || '').trim(),
      role: String(recoverRole.value || '').trim(),
      message: String(recoverMessage.value || '').trim(),
      contactEmail: String(recoverContactEmail.value || '').trim(),
      schoolName: String(recoverSchoolName.value || '').trim(),
      triedSchoolEmail: true,
      organizationSlug: loginSlug.value || undefined,
      captchaToken: captchaToken || undefined
    }, { skipGlobalLoading: true, skipAuthRedirect: true });

    recoverySuccess.value = resp?.data?.message || 'If the information matches our records, admin will follow up shortly.';
    recoveryDebug.value = resp?.data?.debug || null;
  } catch (e) {
    recoverySuccess.value = 'If the information matches our records, admin will follow up shortly.';
    recoveryDebug.value = e?.response?.data?.debug || null;
  } finally {
    recoveryLoading.value = false;
  }
};

const formatError = (errorText) => {
  // Format error message with line breaks for better readability
  if (!errorText) return '';
  // Convert newlines to HTML breaks
  let formatted = errorText.replace(/\n/g, '<br/>');
  // Add line breaks after periods followed by space and capital letter for long messages
  formatted = formatted.replace(/\. ([A-Z])/g, '.<br/><br/>$1');
  return formatted;
};

const handleLogoError = (event) => {
  // Hide broken image, show text fallback
  event.target.style.display = 'none';
};
</script>

<style scoped>
.portal-auth-language { display:flex; justify-content:flex-end; align-items:center; gap:8px; margin-bottom:16px; font-size:14px; }
.portal-auth-language select { padding:8px; font:inherit; }
.login-page--auricwell .login-card { background:#fff; color:#234166; border-radius:20px; box-shadow:0 12px 48px #20456714; }
.login-page--auricwell .login-logo .logo-image { max-height:68px; }

/* Login page styles - use dynamic theme from branding store */
.login-page {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.app-preview-toggle-group {
  position: fixed;
  top: 12px;
  right: 10px;
  z-index: 1200;
  display: flex;
  align-items: center;
  gap: 6px;
}

.app-preview-toggle {
  border: 1px solid #1d4ed8;
  background: #ffffff;
  color: #1d4ed8;
  border-radius: 999px;
  padding: 7px 11px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.16);
}

.app-preview-toggle.active {
  background: #1d4ed8;
  color: #ffffff;
}

.login-signup-suggestion {
  margin: 12px 0 0;
  padding: 14px 16px;
  border-radius: 14px;
  border: 1px solid rgba(37, 99, 235, 0.18);
  background: rgba(239, 246, 255, 0.96);
}

.login-signup-suggestion__text {
  margin: 0;
  color: #1e3a8a;
  font-size: 14px;
  line-height: 1.5;
}

.login-signup-suggestion__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}

@media (max-width: 520px) {
  .login-signup-suggestion__actions {
    flex-direction: column;
  }

  .login-signup-suggestion__actions .btn {
    width: 100%;
    justify-content: center;
  }
}

.login-container {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1;
  /* Use dynamic background from theme */
  background: var(--agency-login-background, linear-gradient(135deg, #B80016 0%, #D32D42 100%));
  transition: background 0.3s ease;
}

.login-container--app {
  align-items: flex-start;
  padding: 24px 14px 16px;
  position: relative;
}

.login-container--ipad {
  padding: 36px 26px 24px;
}

html[data-pt-app-preview="1"] .login-page {
  max-width: 430px;
  margin: 0 auto;
  min-height: 100dvh;
  background: #081a36;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.05), 0 8px 30px rgba(0, 0, 0, 0.35);
}

html[data-pt-app-preview-mode="ipad"] .login-page {
  width: min(1024px, 96vw);
  height: min(768px, 88vh);
  min-height: 0;
  max-height: 768px;
  max-width: 1024px;
  border-radius: 24px;
  overflow: hidden;
  margin: auto;
  background: #06152f;
  box-shadow: 0 20px 44px rgba(2, 6, 23, 0.35);
}

html.is-standalone-pwa .login-page {
  max-width: 430px;
  margin: 0 auto;
  min-height: 100dvh;
  background: #081a36;
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.05), 0 8px 30px rgba(0, 0, 0, 0.35);
}

html[data-pt-app-preview="1"] .login-container {
  align-items: flex-start;
  padding: 20px 12px 10px;
  background: transparent !important;
}

html[data-pt-app-preview-mode="ipad"] .login-container {
  height: 100%;
  padding: 22px 28px;
  justify-content: center !important;
  align-items: center !important;
  background: radial-gradient(120% 140% at 0% 0%, #0f4e95 0%, #0b2f62 42%, #071a3b 100%) !important;
}

html.is-standalone-pwa .login-container {
  align-items: flex-start;
  padding: 20px 12px 10px;
  background: transparent !important;
}

html[data-pt-app-preview="1"] .login-card {
  border-radius: 22px;
  padding: 22px 18px 14px;
  margin-top: 10px;
  border: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: 0 22px 46px rgba(2, 6, 23, 0.4);
}

html[data-pt-app-preview-mode="ipad"] .login-card {
  width: min(92%, 860px);
  max-width: 860px;
  padding: 0 0 0;
  margin-top: 0;
  border-radius: 0;
  overflow: visible;
  background: transparent;
  border: none;
  box-shadow: none;
}

html.is-standalone-pwa .login-card {
  border-radius: 22px;
  padding: 22px 18px 14px;
  margin-top: 10px;
  border: 1px solid rgba(255, 255, 255, 0.8);
  box-shadow: 0 22px 46px rgba(2, 6, 23, 0.4);
}

html[data-pt-app-preview="1"] .login-logo .logo-image,
html.is-standalone-pwa .login-logo .logo-image {
  height: 128px;
  max-height: 128px;
}

html[data-pt-app-preview-mode="ipad"] .login-logo .logo-image {
  height: 168px;
  max-height: 168px;
}

html[data-pt-app-preview="1"] .login-card h2,
html.is-standalone-pwa .login-card h2 {
  font-size: 31px;
  line-height: 1.1;
  margin-bottom: 6px;
}

html[data-pt-app-preview-mode="ipad"] .login-card h2 {
  font-size: 40px;
}

html[data-pt-app-preview="1"] .subtitle,
html.is-standalone-pwa .subtitle {
  font-size: 20px;
  margin-bottom: 16px;
}

html[data-pt-app-preview-mode="ipad"] .subtitle {
  font-size: 22px;
  margin-bottom: 20px;
}

html[data-pt-app-preview="1"] .login-help,
html.is-standalone-pwa .login-help {
  margin-top: 14px;
}

html[data-pt-app-preview-mode="ipad"] .login-help {
  margin-top: 18px;
}

.login-card {
  background: white;
  padding: 24px 22px;
  border-radius: 10px;
  box-shadow: 0 10px 40px rgba(0,0,0,0.2);
  width: 100%;
  max-width: 400px;
}

.login-page--sstc .login-card {
  background: transparent;
  border: none;
  box-shadow: none;
}

.login-page--sstc:not(.login-page--app-like) .login-card {
  width: min(92vw, 560px);
  max-width: 560px;
}

.login-page--sstc .login-logo {
  margin-bottom: 14px;
}

.login-page--sstc .login-logo .logo-image {
  height: 176px;
  max-height: 176px;
}

.login-page--sstc:not(.login-page--app-like) .login-logo .logo-image {
  height: 300px;
  max-height: 300px;
}

.login-page--sstc .subtitle {
  color: #0b1f3d;
  margin-bottom: 14px;
  font-weight: 600;
}

.login-page--sstc:not(.login-page--app-like) .subtitle {
  font-size: 18px;
  margin-bottom: 18px;
}

.login-page--sstc .login-form .form-group label {
  color: #0f172a;
  font-weight: 700;
}

.login-page--sstc:not(.login-page--app-like) .login-form .form-group label {
  font-size: 14px;
}

.login-page--sstc .login-form .form-group input,
.login-page--sstc .login-form .form-group select {
  background: rgba(255, 255, 255, 0.96);
  border: 1px solid rgba(148, 163, 184, 0.48);
  color: #0f172a;
}

.login-page--sstc:not(.login-page--app-like) .login-form .form-group input,
.login-page--sstc:not(.login-page--app-like) .login-form .form-group select {
  min-height: 58px;
  font-size: 16px;
}

.login-page--sstc .login-form .form-group input::placeholder,
.login-page--sstc .login-form .form-group select::placeholder {
  color: #64748b;
}

.login-page--sstc .remember-me {
  color: #0f172a;
}

.login-page--sstc:not(.login-page--app-like) .remember-me {
  font-size: 20px;
}

.login-page--sstc .btn-primary {
  background: linear-gradient(180deg, #67adf0 0%, #3f8fdb 100%);
  border: 1px solid #69b3fc;
  box-shadow: 0 8px 20px rgba(16, 72, 133, 0.2);
}

.login-page--sstc:not(.login-page--app-like) .btn-primary {
  min-height: 60px;
  font-size: 24px;
  font-weight: 700;
}

.login-page--sstc .help-link,
.login-page--sstc .help-link-button {
  color: #0f172a;
  font-weight: 600;
}

.login-page--sstc .help-link:hover,
.login-page--sstc .help-link-button:hover {
  color: #0b3a75;
}

.login-page--sstc .help-separator {
  color: rgba(15, 23, 42, 0.45);
}

.login-page--sstc:not(.login-page--app-like) .login-help {
  font-size: 15px;
}

.login-card--app :deep(.btn-primary),
.login-card--app .btn-primary {
  border-radius: 12px;
  min-height: 50px;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 0.01em;
  background: linear-gradient(180deg, #4f97e1 0%, #2f7fce 100%);
  border: 1px solid #2c74bd;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
}

.login-card--app .login-form .form-group input,
.login-card--app .login-form .form-group select {
  min-height: 50px;
  border-radius: 12px;
  border-color: #d1d5db;
}

.login-card--app .login-form .form-group label {
  color: #d9e9ff;
}

.login-card--app .remember-me {
  color: #d9e9ff;
}

.login-card--app .help-link,
.login-card--app .help-link-button {
  color: #8ecbff;
}

.login-card--app .help-separator {
  color: rgba(216, 232, 255, 0.55);
}

.login-card--app .login-form .form-group input:focus,
.login-card--app .login-form .form-group select:focus {
  border-color: #4f97e1;
  box-shadow: 0 0 0 3px rgba(79, 151, 225, 0.15);
}

.login-card--app .remember-me {
  font-size: 16px;
}

.login-card--app .help-link {
  font-size: 13px;
}

.login-card--wide {
  max-width: 640px;
}

.login-card--ipad {
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
}

.login-card--app {
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
}

.login-card--ipad .ipad-hero-panel {
  margin: 0 0 16px;
  padding: 8px 8px 10px;
  background: transparent;
  border: none;
  border-radius: 0;
  display: grid;
  grid-template-columns: 1fr;
  justify-items: center;
  align-items: center;
  text-align: center;
  gap: 10px;
}

.ipad-hero-logo {
  width: 100%;
  max-width: 300px;
  height: auto;
  object-fit: contain;
  justify-self: center;
  filter: drop-shadow(0 6px 18px rgba(2, 6, 23, 0.35));
}

.login-card--ipad .ipad-hero-copy .subtitle {
  margin: 2px 0 0;
  color: rgba(255, 255, 255, 0.9);
  font-size: 24px;
  text-align: center;
  font-weight: 500;
  line-height: 1.2;
}

.login-card--ipad .login-form {
  border-top: none;
  padding-top: 0;
}

.login-card--ipad .login-form .form-group input,
.login-card--ipad .login-form .form-group select {
  min-height: 56px;
  font-size: 18px;
  background: rgba(8, 19, 43, 0.52);
  color: #f8fbff;
  border: 1px solid rgba(194, 222, 255, 0.45);
}

.login-card--ipad .login-form .form-group label {
  font-size: 16px;
  color: #d9e9ff;
  font-weight: 700;
}

.login-card--ipad .remember-me {
  font-size: 18px;
  color: #d9e9ff;
}

.login-card--ipad .remember-me input[type="checkbox"] {
  width: 22px;
  height: 22px;
}

.login-card--ipad :deep(.btn-primary),
.login-card--ipad .btn-primary {
  min-height: 56px;
  font-size: 22px;
}

.login-card--ipad .login-help {
  margin-top: 14px;
  font-size: 16px;
}

.login-card--ipad .ipad-auth-panel {
  background: transparent;
  border-radius: 0;
  border: none;
  box-shadow: none;
  padding: 6px 8px 8px;
}

.login-card--app .app-auth-panel {
  background: transparent;
  border-radius: 0;
  border: none;
  box-shadow: none;
  padding: 6px 8px 8px;
}

.login-card--ipad .help-link,
.login-card--ipad .help-link-button {
  color: #8ecbff;
}

.login-card--ipad .help-separator {
  color: rgba(216, 232, 255, 0.55);
}

.login-card--ipad .login-form .form-group input::placeholder,
.login-card--ipad .login-form .form-group select::placeholder {
  color: rgba(236, 245, 255, 0.72);
}

.login-card--ipad .login-form .form-group input:focus,
.login-card--ipad .login-form .form-group select:focus {
  border-color: #8ecbff;
  box-shadow: 0 0 0 3px rgba(142, 203, 255, 0.22);
}

.login-card--ipad .remember-me input[type="checkbox"] {
  accent-color: #8ecbff;
}

.login-card--ipad :deep(.btn-primary),
.login-card--ipad .btn-primary {
  color: #ffffff;
  background: linear-gradient(180deg, #67adf0 0%, #3f8fdb 100%);
  border: 1px solid #69b3fc;
  box-shadow: 0 8px 20px rgba(16, 72, 133, 0.3);
}

.intakes-trigger-row {
  margin: 0 0 10px;
}

.intakes-trigger-btn {
  width: 100%;
}

.intakes-trigger-hint {
  margin: 8px 0 0;
  text-align: center;
}

.staff-intake-panel--standalone {
  margin-bottom: 12px;
}

.login-dual-brand {
  display: flex;
  align-items: stretch;
  justify-content: center;
  margin-bottom: 14px;
  padding: 10px 10px;
  background: linear-gradient(180deg, #f8fafc 0%, #ffffff 100%);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 12px;
}

/* SSTC-specific variant: transparent background to blend with the SSTC card */
.login-page--sstc .login-dual-brand--sstc {
  gap: 6px;
  padding: 12px 12px;
  background:
    linear-gradient(135deg, rgba(255, 255, 255, 0.95) 0%, rgba(238, 247, 255, 0.98) 52%, rgba(241, 255, 247, 0.96) 100%);
  border-color: rgba(162, 197, 255, 0.46);
  box-shadow: 0 18px 42px rgba(15, 23, 42, 0.14);
  backdrop-filter: blur(10px);
}

.login-dual-brand__logo--sstc {
  max-height: 72px !important;
  width: auto;
}

.login-dual-brand__logo--club {
  max-height: 64px !important;
  max-width: 130px !important;
  width: auto;
}

.login-dual-brand__fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 72px;
  height: 72px;
  margin-bottom: 4px;
  border-radius: 22px;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: 0.04em;
  color: #0f172a;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7);
}

.login-dual-brand__fallback--sstc {
  background: linear-gradient(135deg, rgba(51, 122, 255, 0.16) 0%, rgba(28, 189, 126, 0.18) 100%);
}

.login-dual-brand__fallback--club {
  background: linear-gradient(135deg, rgba(255, 196, 72, 0.18) 0%, rgba(255, 123, 84, 0.2) 100%);
}

.login-dual-brand__col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  min-width: 0;
  padding: 0 8px;
}

.login-dual-brand__label {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--text-secondary, #64748b);
  margin-bottom: 6px;
}

.login-dual-brand__logo {
  max-height: 48px;
  width: auto;
  max-width: 120px;
  object-fit: contain;
  margin-bottom: 4px;
}

.login-dual-brand__name {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary, #0f172a);
  line-height: 1.35;
}

.login-dual-brand__divider {
  width: 1px;
  align-self: stretch;
  background: linear-gradient(180deg, rgba(203, 213, 225, 0) 0%, rgba(148, 163, 184, 0.85) 50%, rgba(203, 213, 225, 0) 100%);
  margin: 0 4px;
  min-height: 56px;
}

.staff-intake-panel {
  margin: 12px 0 4px;
  padding: 12px 12px;
  background: #f8fafc;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  text-align: left;
}

.staff-intake-panel__title {
  margin: 0 0 4px 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary, #0f172a);
}

.staff-intake-panel__lead {
  margin: 0 0 8px 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--text-secondary, #64748b);
}

.staff-intake-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.staff-intake-grid--single {
  grid-template-columns: 1fr;
  max-width: 360px;
  margin: 0 auto;
}

.staff-intake-grid--triple {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  max-width: none;
}

.staff-intake-card__note {
  margin: 0 0 10px 0;
  font-size: 12px;
  line-height: 1.4;
  color: var(--text-secondary, #64748b);
  text-align: center;
}

.staff-intake-card__qr-placeholder {
  width: 120px;
  height: 120px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 8px;
  font-size: 11px;
  color: var(--text-secondary, #64748b);
  text-align: center;
  background: #f1f5f9;
  border-radius: 8px;
}

.forgot-username-confirm {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 8px 0 12px;
  font-size: 14px;
  line-height: 1.4;
  text-align: left;
}

.forgot-username-confirm input {
  margin-top: 3px;
}

.staff-intake-card {
  background: #fff;
  border-radius: 10px;
  border: 1px solid var(--border, #e2e8f0);
  padding: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.staff-intake-card__badge {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--primary-color, var(--primary, #166534));
  margin-bottom: 8px;
}

.staff-intake-card__qr {
  width: 120px;
  height: 120px;
  object-fit: contain;
  margin-bottom: 8px;
}

.staff-intake-card__title {
  margin: 0 0 10px 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  text-align: center;
  line-height: 1.35;
}

.staff-intake-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
  width: 100%;
}

.staff-intake-btn {
  width: auto;
  min-width: 88px;
  margin: 0 !important;
  padding: 8px 12px;
  font-size: 13px;
  text-align: center;
  text-decoration: none;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.staff-intake-panel__muted,
.staff-intake-panel__empty {
  font-size: 13px;
  color: var(--text-secondary);
  margin: 0;
  line-height: 1.45;
}

.staff-intake-panel__err {
  font-size: 13px;
  color: var(--error, #b91c1c);
  margin: 0;
}

@media (max-width: 900px) {
  .staff-intake-grid--triple {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  .staff-intake-grid {
    grid-template-columns: 1fr;
  }

  .login-dual-brand {
    flex-direction: column;
  }

  .login-dual-brand__divider {
    width: 100%;
    height: 1px;
    min-height: 0;
    margin: 8px 0;
  }
}

@media (max-width: 760px) {
  .login-card--ipad .ipad-hero-panel {
    grid-template-columns: 1fr;
    text-align: center;
    padding-top: 16px;
  }

  .login-card--ipad .ipad-hero-copy h2,
  .login-card--ipad .ipad-hero-copy .subtitle {
    text-align: center;
  }

  .ipad-hero-logo {
    max-width: 180px;
  }
}

@media (max-height: 760px) {
  html[data-pt-app-preview-mode="ipad"] .login-page {
    height: min(700px, 92vh);
  }
}

.login-logo {
  margin-bottom: 16px;
  text-align: center;
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
}

.login-logo .logo-image {
  height: 180px;
  max-height: 180px;
  max-width: 100%;
  width: auto;
  object-fit: contain;
}

.login-card h2 {
  text-align: center;
  margin-bottom: 6px;
  margin-top: 0;
  color: var(--primary-color, var(--primary, #B80016));
  font-weight: 700;
  letter-spacing: -0.02em;
  font-size: 24px;
  font-family: var(--agency-font-family, var(--font-body));
}

.subtitle {
  text-align: center;
  color: var(--text-secondary);
  margin-bottom: 14px;
  margin-top: 0;
  font-size: 14px;
  line-height: 1.35;
}

.login-form {
  margin-bottom: 12px;
}

.login-credentials-wrap {
  margin-bottom: 0;
}

/* School / program / learning: username + password on one row after verify */
.password-input-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.password-input-wrap input {
  flex: 1;
  padding-right: 60px;
}
.password-toggle-btn {
  position: absolute;
  right: 10px;
  background: none;
  border: none;
  color: var(--primary, #0f766e);
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  padding: 4px 2px;
  line-height: 1;
  user-select: none;
}
.password-toggle-btn:focus-visible {
  outline: 2px solid var(--primary, #0f766e);
  border-radius: 3px;
}

.login-password-expiry-banner {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.4;
}
.login-password-expiry-banner strong {
  font-size: 13px;
}
.login-password-expiry-banner.expired {
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #991b1b;
}
.login-password-expiry-banner.soon {
  background: #fffbeb;
  border: 1px solid #fde68a;
  color: #92400e;
}

.login-credentials-wrap--school-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  column-gap: 12px;
  row-gap: 0;
  align-items: end;
  margin-bottom: 12px;
}

.login-credentials-wrap--school-split .login-credentials-username,
.login-credentials-wrap--school-split .login-credentials-password {
  margin-bottom: 0;
}

/* Tighter than global .form-group (24px) for this screen */
.login-form .form-group {
  margin-bottom: 12px;
}

.login-form .form-group label {
  margin-bottom: 5px;
  font-size: 13px;
}

.login-form .form-group input,
.login-form .form-group select {
  padding: 10px 12px;
  font-size: 15px;
}

.remember-row {
  margin-top: 2px;
  margin-bottom: 0;
}

.remember-me {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  font-weight: 500;
  color: var(--text-primary);
  user-select: none;
}

.remember-me input[type="checkbox"] {
  width: 18px;
  height: 18px;
}

.error {
  color: var(--error, #dc2626);
  background-color: #fee2e2;
  padding: 10px 12px;
  border-radius: 6px;
  margin-bottom: 12px;
  font-size: 13px;
  line-height: 1.5;
  word-wrap: break-word;
}

.login-error-support {
  display: inline-block;
  margin-top: 8px;
  color: inherit;
  font-weight: 600;
  text-decoration: underline;
}

.login-info {
  margin-top: 30px;
  padding: 15px;
  background-color: var(--bg-alt);
  border-radius: 5px;
  font-size: 14px;
  color: var(--text-primary);
}

.login-info p {
  margin: 5px 0;
}

.btn {
  width: 100%;
  margin-top: 6px;
}

.google-quick-login {
  margin-bottom: 8px;
  padding: 10px 14px;
  font-size: 15px;
  line-height: 1.4;
  font-weight: 500;
  background: rgba(255, 255, 255, 0.98);
  color: var(--primary-color, var(--primary, #166534));
  border: 2px solid var(--primary-color, var(--primary, #166534));
  border-radius: 8px;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  text-rendering: optimizeLegibility;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
}

.google-quick-login:hover:not(:disabled) {
  background: #fff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
}

.google-quick-login .google-quick-login-text strong {
  font-weight: 600;
}

.btn-secondary {
  background: var(--bg-alt);
  color: var(--text-primary);
  border: 1px solid var(--border, #e5e7eb);
}

.btn-secondary:hover:not(:disabled) {
  filter: brightness(0.98);
}

.btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.login-help {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: 0;
  margin: 10px 0 0;
  font-size: 13px;
}

.help-link-button {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
}

.app-login-links {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
  margin-top: 10px;
}

.app-login-link-btn {
  display: block;
  width: 100%;
  text-align: center;
  text-decoration: none;
  border: 1px solid var(--border, #d1d5db);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 14px;
  font-weight: 600;
  color: #1d4ed8;
  background: #f8fafc;
}

.app-login-link-btn--secondary {
  color: #334155;
  background: #ffffff;
}

.help-link {
  color: var(--primary-color, var(--primary, #B80016));
  text-decoration: none;
  cursor: pointer;
  transition: color 0.2s;
  white-space: nowrap;
}

.help-link:hover {
  color: var(--accent-color, var(--accent, #3A4C6B));
  text-decoration: underline;
}

.help-separator {
  margin: 0 10px;
  color: var(--border, #ccc);
}

.help-message {
  margin-top: 15px;
  padding: 15px;
  background-color: var(--bg-alt);
  border-left: 4px solid var(--primary-color, var(--primary, #B80016));
  border-radius: 4px;
  font-size: 14px;
  color: var(--text-primary);
}

.help-message p {
  margin: 0 0 10px 0;
}

.btn-close-help {
  background: none;
  border: none;
  color: var(--primary-color, var(--primary, #B80016));
  cursor: pointer;
  font-size: 12px;
  text-decoration: underline;
  padding: 0;
}

.btn-close-help:hover {
  color: var(--accent-color, var(--accent, #3A4C6B));
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 16px;
  z-index: 999;
}

.modal {
  width: 100%;
  max-width: 520px;
  background: #fff;
  border-radius: 12px;
  padding: 20px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.35);
}

.modal h3 {
  margin: 0 0 8px 0;
  color: var(--text-primary);
  font-size: 18px;
}

.modal-subtitle {
  margin: 0 0 16px 0;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.4;
}

.recovery-junk-notice {
  margin: 10px 0 4px;
  padding: 10px 12px;
  border-radius: 8px;
  background: #fff7ed;
  border: 1px solid #fdba74;
  color: #9a3412;
  font-size: 13px;
  line-height: 1.45;
}

.modal-form .btn {
  margin-top: 12px;
}

.employee-rescue {
  margin-top: 6px;
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

@media (max-width: 520px) {
  .form-row {
    grid-template-columns: 1fr;
  }
}

.success {
  color: #065f46;
  background: #d1fae5;
  padding: 8px 10px;
  border-radius: 6px;
  margin-top: 0;
  margin-bottom: 10px;
  font-size: 13px;
}

.debug {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 6px;
  background: #f3f4f6;
  font-size: 12px;
  word-break: break-word;
}

.debug-note {
  margin: 8px 0 0 0;
  color: #6b7280;
}

/* ── Biometric login ─────────────────────────────────────────────── */
.biometric-login-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.biometric-btn {
  width: 100%;
  padding: 14px 20px;
  font-size: 1rem;
  font-weight: 700;
  border-radius: 12px;
  background: linear-gradient(135deg, #0f3460 0%, #16213e 100%);
  color: #fff;
  border: 2px solid rgba(255,255,255,0.15);
  letter-spacing: 0.02em;
  transition: opacity 0.2s;
}
.biometric-btn:disabled { opacity: 0.65; }
.biometric-btn:not(:disabled):hover { opacity: 0.9; }
.biometric-error {
  color: #ef4444;
  font-size: 0.82em;
  text-align: center;
}
.biometric-divider {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  color: rgba(255,255,255,0.45);
  font-size: 0.78em;
}
.biometric-divider::before,
.biometric-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: rgba(255,255,255,0.2);
}

/* ══ Video-auth login (platform + tenant video backgrounds) ═══════════════════
   Transparent card, glass inputs, dark-on-video typography. Platform keeps its
   own hero/footer; tenants with video get a matching hero + tenant accent colors. */

/* ── Shared design tokens ── */
.login-page--video-auth {
  --va-primary: var(--primary, #B80016);
  --va-accent: var(--accent, #D32D42);
  --va-white: #ffffff;
  --va-muted: rgba(255, 255, 255, 0.72);
  --va-subtle: rgba(255, 255, 255, 0.45);
  --va-border: rgba(255, 255, 255, 0.16);
  --va-field-bg: rgba(255, 255, 255, 0.06);
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  position: relative;
  min-height: 100vh;
  min-height: 100dvh;
}

/* Full-bleed looping background video — wide (web/iPad) vs narrow (phone) */
.login-bg-video {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: 0;
  pointer-events: none;
}

.login-bg-video--wide {
  display: block;
}

.login-bg-video--narrow {
  display: none;
}

/* Keep login chrome above the background video */
.login-page--video-auth > *:not(.login-bg-video) {
  position: relative;
  z-index: 1;
}

@media (max-width: 480px) {
  .login-bg-video--wide {
    display: none;
  }

  .login-bg-video--narrow {
    display: block;
  }
}

@media (prefers-reduced-motion: reduce) {
  .login-bg-video {
    display: none !important;
  }
}

/* Tenant login video: dark fallback + poster while mp4 loads (esp. iOS mobile) */
.login-page--tenant-video {
  background-color: var(--tenant-login-fallback-bg, #070b1a);
  background-image: var(--tenant-login-poster-wide, none);
  background-repeat: no-repeat;
  background-position: center center;
  background-size: cover;
}

@media (max-width: 480px) {
  .login-page--tenant-video {
    background-image: var(--tenant-login-poster-narrow, var(--tenant-login-poster-wide, none));
  }
}

/* Tenant login video: let the mp4 show through the page container */
.login-page--tenant-video .login-container {
  background: transparent !important;
}

/* ── Shared layout: single column, centered ── */
.login-page--video-auth .login-container {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 0 clamp(20px, 5vw, 40px) 0;
  background: transparent !important;
  grid-template-columns: none;
}

/* ── Shared login card: no white box ── */
.login-page--video-auth .login-card {
  margin: clamp(20px, 3vh, 32px) auto 0;
  width: 100%;
  max-width: 480px;
  background: transparent !important;
  border: none !important;
  box-shadow: none !important;
  padding: 0;
  justify-self: unset;
  align-self: unset;
}

/* ── Tenant video hero (ITSCO / NLU hub logins) ── */
.video-auth-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  background: none;
  padding: clamp(40px, 8vh, 80px) 0 0;
  width: 100%;
  max-width: 520px;
}

.video-auth-hero__brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 24px;
}

.video-auth-hero__logo {
  height: clamp(64px, 12vw, 120px);
  width: auto;
  max-width: min(280px, 70vw);
  object-fit: contain;
  filter: drop-shadow(0 8px 24px rgba(0, 0, 0, 0.35));
}

.video-auth-hero__title {
  margin: 0 0 10px;
  font-family: 'Manrope', 'Inter', sans-serif;
  font-size: clamp(30px, 4.5vw, 42px);
  line-height: 1.1;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: var(--va-white);
}

.video-auth-hero__subtitle {
  margin: 0 auto;
  max-width: 400px;
  font-family: 'Inter', sans-serif;
  font-weight: 400;
  font-size: clamp(15px, 2vw, 17px);
  line-height: 1.55;
  color: var(--va-muted);
}

/* ── Page chrome fonts ── */
.login-page--video-auth .login-form,
.login-page--video-auth .login-card {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

.login-page--platform .platform-footer {
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

/* ── Hero: always visible, centered ── */
.platform-hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  background: none;
  padding: clamp(52px, 9vh, 96px) 0 0;
  width: 100%;
  max-width: 520px;
}

/* ── Brand block: logo mark + PLOTTWIST/HQ wordmark ── */
.platform-hero__brand {
  position: static;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0;
  margin-bottom: 28px;
}

/* Logo mark image (the P-cube icon from platform branding). */
.platform-hero__logo {
  height: clamp(56px, 8vw, 80px);
  width: auto;
  max-width: 200px;
  object-fit: contain;
  margin-bottom: 14px;
}

/* Plain text fallback — hidden when wordmark-stack renders. */
.platform-hero__wordmark {
  display: none;
}

/* PLOTTWIST / HQ stacked wordmark — always shown in the dark layout. */
.platform-hero__wordmark-stack {
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: 'Space Grotesk', 'Inter', sans-serif;
  font-weight: 500;
  text-transform: uppercase;
}

.platform-hero__wordmark-main {
  font-size: clamp(22px, 4vw, 34px);
  letter-spacing: 0.28em;
  text-indent: 0.28em; /* optical center offset for wide tracking */
  color: var(--va-white);
  line-height: 1;
}

/* HQ divider — thin lines either side, matching the mockup */
.platform-hero__wordmark-sub {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  letter-spacing: 0.4em;
  text-indent: 0.4em;
  color: var(--va-accent);
  line-height: 1;
  margin-top: 10px;
}

.platform-hero__wordmark-sub::before,
.platform-hero__wordmark-sub::after {
  content: '';
  display: block;
  width: 28px;
  height: 1px;
  background: var(--va-accent);
  opacity: 0.55;
}

/* ── Headline ── */
.platform-hero__content {
  max-width: 100%;
  margin-top: 0;
}

.platform-hero__title {
  margin: 0 0 16px;
  font-family: 'Manrope', 'Inter', sans-serif;
  font-size: clamp(38px, 5.5vw, 54px);
  line-height: 1.08;
  font-weight: 800;
  letter-spacing: -0.04em;
  color: var(--va-white);
}

.platform-hero__title-accent {
  color: var(--va-accent);
}

.platform-hero__subtitle {
  margin: 0 auto 0;
  max-width: 400px;
  font-family: 'Inter', sans-serif;
  font-weight: 400;
  font-size: clamp(15px, 2vw, 18px);
  line-height: 1.6;
  color: var(--va-muted);
}

/* Dashboard SVG art — not used in the dark layout */
.platform-hero__art {
  display: none;
}

/* Cardhead (used on old light layout) — hidden; hero carries the branding */
.platform-cardhead {
  display: none;
}

/* ── Shared video-auth form chrome ── */
.login-page--video-auth .login-card h2 {
  color: var(--va-white);
}

.login-page--video-auth .subtitle {
  color: var(--va-muted);
}

.login-page--video-auth .login-dual-brand {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--va-border);
  backdrop-filter: blur(12px);
}

.login-page--video-auth .login-dual-brand__label {
  color: var(--va-subtle);
}

.login-page--video-auth .login-dual-brand__name {
  color: var(--va-white);
}

.login-page--video-auth .login-dual-brand__divider {
  background: var(--va-border);
}

.login-page--video-auth .error {
  color: #fecaca;
  background: rgba(127, 29, 29, 0.45);
  border: 1px solid rgba(248, 113, 113, 0.35);
}

.login-page--video-auth .success {
  color: #bbf7d0;
  background: rgba(20, 83, 45, 0.45);
  border: 1px solid rgba(74, 222, 128, 0.35);
}

.login-page--video-auth .google-quick-login {
  background: rgba(255, 255, 255, 0.1);
  color: var(--va-white);
  border: 1px solid var(--va-border);
  box-shadow: none;
}

.login-page--video-auth .google-quick-login:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.16);
}

.login-page--video-auth .login-signup-suggestion {
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--va-border);
  color: var(--va-muted);
}

.login-page--video-auth .login-signup-suggestion__text {
  color: var(--va-muted);
}

.login-page--video-auth .staff-intake-panel,
.login-page--video-auth .staff-intake-card {
  background: rgba(255, 255, 255, 0.08);
  border-color: var(--va-border);
  color: var(--va-white);
}

.login-page--video-auth .staff-intake-panel__lead,
.login-page--video-auth .staff-intake-panel__muted,
.login-page--video-auth .staff-intake-panel__empty {
  color: var(--va-muted);
}

.login-page--video-auth :deep(.powered-by-footer) {
  background: transparent;
  border-top-color: var(--va-border);
}

.login-page--video-auth :deep(.powered-by-text),
.login-page--video-auth :deep(.powered-by-name),
.login-page--video-auth :deep(.legal-title),
.login-page--video-auth :deep(.legal-link),
.login-page--video-auth :deep(.legal-sep) {
  color: rgba(255, 255, 255, 0.9);
}

.login-page--video-auth :deep(.legal-link:hover) {
  color: var(--va-white);
}

.login-page--video-auth .login-form .form-group label {
  color: rgba(255, 255, 255, 0.88);
  font-family: 'Inter', sans-serif;
  font-weight: 500;
  font-size: 15px;
}

.login-page--video-auth .login-form .form-group input,
.login-page--video-auth .login-form .form-group select,
.login-page--video-auth .login-form .form-group textarea {
  border-radius: 14px;
  border: 1px solid var(--va-border);
  padding: 15px 16px;
  font-size: 17px;
  background: var(--va-field-bg);
  color: var(--va-white);
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}

.login-page--video-auth .login-form .form-group input::placeholder,
.login-page--video-auth .login-form .form-group textarea::placeholder {
  font-size: 17px;
  font-weight: 400;
  color: var(--va-subtle);
}

.login-page--video-auth .login-credentials-username input {
  padding-left: 46px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='18' height='18' viewBox='0 0 24 24' fill='none' stroke='%23b80016' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2'/%3E%3Ccircle cx='12' cy='7' r='4'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: 16px center;
  background-size: 18px 18px;
}

.login-page--video-auth .login-form .form-group input:focus,
.login-page--video-auth .login-form .form-group select:focus,
.login-page--video-auth .login-form .form-group textarea:focus {
  background: rgba(255, 255, 255, 0.09);
  border-color: var(--va-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--va-accent) 25%, transparent);
  outline: none;
}

.login-page--video-auth .password-toggle-btn {
  color: var(--va-accent);
}

.login-page--video-auth .login-form .btn-primary {
  position: relative;
  background: linear-gradient(135deg, color-mix(in srgb, var(--va-accent) 88%, white) 0%, var(--va-primary) 100%);
  border: none;
  border-radius: 14px;
  min-height: 56px;
  font-family: 'Inter', sans-serif;
  font-size: 18px;
  font-weight: 600;
  color: var(--va-white);
  box-shadow: 0 14px 32px color-mix(in srgb, var(--va-primary) 42%, transparent);
  transition: background 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
}

.login-page--video-auth .login-form .btn-primary:hover:not(:disabled) {
  filter: brightness(1.08);
  box-shadow: 0 16px 36px color-mix(in srgb, var(--va-primary) 52%, transparent);
  transform: translateY(-1px);
}

.login-page--video-auth .login-form .btn-primary::after {
  content: "→";
  position: absolute;
  right: 20px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 18px;
  font-weight: 700;
}

.login-page--video-auth .btn-secondary {
  border-radius: 14px;
  min-height: 50px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid var(--va-border);
  color: rgba(255, 255, 255, 0.88);
}

.login-page--video-auth .remember-me {
  color: rgba(255, 255, 255, 0.6);
  font-size: 13px;
}

.login-page--video-auth .remember-me input[type="checkbox"] {
  accent-color: var(--va-accent);
}

.login-page--video-auth .help-link,
.login-page--video-auth .help-link-button {
  color: var(--va-white);
}

.login-page--video-auth :deep(.workspace-progress) {
  color: var(--va-white);
}

.login-page--video-auth .help-link:hover,
.login-page--video-auth .help-link-button:hover {
  color: var(--va-white);
}

.login-page--video-auth .help-separator {
  color: rgba(255, 255, 255, 0.25);
}

.login-page--video-auth .biometric-divider,
.login-page--video-auth .biometric-error {
  color: var(--va-muted);
}

/* NLU hub: drop the logo/welcome block a bit so it isn’t stuck to the top edge. */
.login-page--nlu-video .login-container {
  justify-content: center;
  padding-top: clamp(24px, 6vh, 72px);
  padding-bottom: clamp(24px, 6vh, 72px);
}

.login-page--nlu-video .video-auth-hero {
  padding-top: clamp(48px, 10vh, 120px);
  margin-bottom: clamp(8px, 2vh, 20px);
}

.login-page--nlu-video.login-page--video-auth .login-card {
  margin-top: clamp(12px, 2.5vh, 28px);
}

/* TISI-only: compact login window under the institute wordmark in the video.
   Other tenant video hubs keep the shared video-auth layout. */
.login-page--tisi-video {
  --va-field-bg: rgba(255, 255, 255, 0.28);
  --va-border: rgba(255, 255, 255, 0.4);
  --va-subtle: rgba(255, 255, 255, 0.58);
}

.login-page--tisi-video .login-container {
  position: relative;
  min-height: 100vh;
  min-height: 100dvh;
  justify-content: flex-start;
  padding: 0 clamp(16px, 4vw, 28px) max(18px, env(safe-area-inset-bottom, 0px));
}

.login-page--tisi-video .video-auth-hero {
  padding-top: clamp(20px, 4vh, 40px);
  padding-bottom: 0;
  flex: 0 0 auto;
}

.login-page--tisi-video .video-auth-hero__logo {
  height: clamp(52px, 9vw, 88px);
}

.login-page--tisi-video .video-auth-hero__title {
  font-size: clamp(26px, 3.8vw, 36px);
}

.login-page--tisi-video .video-auth-hero__subtitle {
  font-size: clamp(13px, 1.8vw, 15px);
  max-width: 360px;
}

/* Pin the card top under the video wordmark so verify→password grows downward. */
.login-page--tisi-video.login-page--video-auth .login-card {
  position: absolute;
  top: clamp(54%, 58vh, 62%);
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  width: min(320px, calc(100% - 8px));
  max-width: 320px;
  max-height: calc(100dvh - clamp(54%, 58vh, 62%) - 12px);
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 14px 14px 12px !important;
  background: rgba(255, 255, 255, 0.16) !important;
  border: 1px solid rgba(255, 255, 255, 0.32) !important;
  border-radius: 16px !important;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.38) !important;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.login-page--tisi-video .login-form .form-group {
  margin-bottom: 8px;
}

.login-page--tisi-video .login-form .form-group label {
  font-size: 12px;
  margin-bottom: 4px;
  letter-spacing: 0.01em;
}

.login-page--tisi-video .login-form .form-group input,
.login-page--tisi-video .login-form .form-group select,
.login-page--tisi-video .login-form .form-group textarea {
  padding: 10px 12px;
  font-size: 15px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.3);
  border-color: rgba(255, 255, 255, 0.45);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.18);
}

.login-page--tisi-video .login-form .form-group input::placeholder,
.login-page--tisi-video .login-form .form-group textarea::placeholder {
  font-size: 14px;
}

.login-page--tisi-video .login-form .form-group input:focus,
.login-page--tisi-video .login-form .form-group select:focus,
.login-page--tisi-video .login-form .form-group textarea:focus {
  background: rgba(255, 255, 255, 0.4);
}

.login-page--tisi-video .login-credentials-username input {
  padding-left: 38px;
  background-color: rgba(255, 255, 255, 0.3);
  background-size: 15px 15px;
  background-position: 12px center;
}

.login-page--tisi-video .remember-me {
  margin: 2px 0 8px;
  font-size: 12px;
}

.login-page--tisi-video .login-form .btn-primary {
  min-height: 42px;
  font-size: 15px;
  border-radius: 10px;
  background: linear-gradient(
    135deg,
    rgba(255, 255, 255, 0.42) 0%,
    color-mix(in srgb, var(--va-primary) 70%, white) 55%,
    var(--va-primary) 100%
  );
  color: var(--va-white);
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.28);
}

.login-page--tisi-video .login-form .btn-primary::after {
  right: 14px;
  font-size: 15px;
}

.login-page--tisi-video .login-form .btn-primary:hover:not(:disabled) {
  filter: brightness(1.06);
}

.login-page--tisi-video .btn-secondary {
  min-height: 40px;
  font-size: 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.18);
  border-color: rgba(255, 255, 255, 0.34);
}

.login-page--tisi-video .login-help {
  margin-top: 8px;
  text-align: center;
}

.login-page--tisi-video .help-link,
.login-page--tisi-video .help-link-button {
  font-size: 12px;
}

/* ── Platform footer ── */
.login-page--platform .platform-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  padding: clamp(16px, 3vh, 28px) 16px clamp(20px, 4vh, 36px);
  font-family: 'Inter', sans-serif;
  font-weight: 400;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.5);
  background: transparent;
}

.login-page--platform .platform-footer__link {
  color: rgba(255, 255, 255, 0.65);
  text-decoration: none;
}

.login-page--platform .platform-footer__link:hover {
  color: #B80016;
  text-decoration: underline;
}

.login-page--platform .platform-footer__sep {
  margin: 0 12px;
  color: rgba(255, 255, 255, 0.2);
}

/* ── Responsive tweaks ── */
@media (max-width: 900px) {
  .platform-hero,
  .video-auth-hero {
    padding-top: clamp(40px, 7vh, 72px);
  }

  .login-page--tisi-video.login-page--video-auth .login-card {
    top: clamp(52%, 56vh, 60%);
    max-height: calc(100dvh - clamp(52%, 56vh, 60%) - 10px);
  }
}

@media (max-width: 480px) {
  .login-page--video-auth .login-card {
    max-width: 100%;
  }

  .platform-hero__wordmark-main {
    font-size: 26px;
  }

  .video-auth-hero__logo {
    height: clamp(56px, 16vw, 88px);
  }
}

</style>

<style scoped>
.portal-auth-language { display:flex; justify-content:flex-end; align-items:center; gap:8px; margin-bottom:16px; font-size:14px; }
.portal-auth-language select { padding:8px; font:inherit; }
@media (min-width: 769px) {
  .login-page--video-auth:not(.login-page--tisi-video):not(.login-page--app-like) .login-container {
    justify-content: center;
    padding: 40px clamp(20px, 5vw, 40px);
  }
  .login-page--video-auth:not(.login-page--tisi-video):not(.login-page--app-like) .video-auth-hero,
  .login-page--video-auth:not(.login-page--tisi-video):not(.login-page--app-like) .platform-hero {
    padding-top: 0;
    flex-shrink: 0;
  }
}

.login-security-footer { margin-top: .75rem; text-align: center; }
.login-security-guidance { margin: .6rem 0 0; padding: .85rem; border: 1px solid #cbd5e1; border-radius: 8px; background: #fff; color: #334155; font-size: .85rem; line-height: 1.5; text-align: left; }
.login-security-guidance p { margin: .35rem 0 0; }

/* HqLoginShell owns platform appearance, including remembered-account login. */
</style>
