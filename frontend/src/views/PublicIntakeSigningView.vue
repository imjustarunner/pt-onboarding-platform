<template>
  <DigitalFormShell
    class="public-intake ai-shell-host"
    :class="{ 'nlu-tutoring-ui': isTutoringEnrollment, 'public-intake--office-start': isEnrollmentStartPage && step === 0.5, 'public-intake--compact-start': isEnrollmentStartPage && step === 0.5 && !officeStart.editingStartLayout.value }"
    :branding="formBranding"
    :service-type="isTutoringEnrollment ? 'tutoring' : ''"
    :enrollment-layout="(loading || isOfficeInDepthIntake || isSchoolScopedIntake || ['intake', 'smart_registration', 'smart_school_roi'].includes(formTypeKey)) && !isJobApplication && !officeStart.editingStartLayout.value"
    :billing-layout="step === 2 && currentFlowStep?.type === 'insurance_info' && (isOfficeInDepthIntake || isPaymentOnlyEnrollmentChannel)"
    :program-title-override="shellProgramTitle"
    :form-title-override="shellFormDocumentTitle"
    :form-subtitle="shellFormSubtitle"
    :progress-steps="dfProgressSteps"
    :progress-index="dfProgressIndex"
    :intake-sidebar-steps="dfProgressSteps"
    :intake-sidebar-step-index="dfProgressIndex"
    :cover-mode="shellCoverMode"
    :scenic-sidebar-url="isEnrollmentStartPage && step === 0.5 && !officeStart.editingStartLayout.value ? '' : officeScenicSidebarUrl"
    :logo-url-override="officeLogoFallback"
    :hide-sidebar="(isEnrollmentStartPage && step === 0.5 && !officeStart.editingStartLayout.value) || (isJobApplication && step === -1) || (loading && !looksLikeOfficeIntake)"
    :wide="(isJobApplication && (step === -1 || step === 1 || step === 2)) || (isEnrollmentStartPage && step >= 0.5) || (!isOfficeInDepthIntake && step === 2)"
    :show-language-toggle="hasLinkedLanguageToggle && !loading && !fatalError"
    :language="currentFormLanguage"
    :language-switching="linkedLanguageSwitching"
    :language-disabled="linkedLanguageSwitching"
    :contact-phone-display="splashContactPhone"
    :contact-phone-tel="splashContactTel"
    :contact-email="splashContactEmail"
    :show-contact-support-action="showOfficeStartSupport || showFullSplashSupport"
    :contact-support-label="t('sendAMessage')"
    :trust-items="officeStartTrustItems"
    :contact-compact="isOfficeInDepthIntake && showCompactSidebarContact"
    :show-intake-sidebar-security="!(isOfficeInDepthIntake && showCompactSidebarContact)"
    :intake-sidebar-max-reachable="isEnrollmentStartPage ? (isAssistedIntakeSession ? 999 : maxReachedProgressIndex) : 0"
    :intake-sidebar-interactive="isEnrollmentStartPage && !enrollmentStopped"
    @update:language="switchLinkedLanguage"
    @contact-support="openSplashSupportModal"
    @select-step="jumpToProgressStep"
  >
    <p v-if="link?.care_invitation" class="care-invitation-notice" role="status" style="padding:14px;border-left:3px solid #21646b;background:#eef6f5">
      {{ link.care_invitation.providerName }} has invited you to complete enrollment.
      Your invitation is connected to this provider for {{ link.care_invitation.modality === 'IN_PERSON' ? 'in-person' : 'virtual' }} care.
      {{ isTutoringEnrollment ? 'Your tutor and any requested appointment will be confirmed after your tutoring enrollment is reviewed.' : 'Assignment and any requested appointment will be confirmed after your signed paperwork and insurance verification are complete.' }}
    </p>
    <div v-if="submitLoading || (flowAdvancePending && currentFlowIndex === flowSteps.length - 1)" class="enrollment-submit-status" role="status" aria-live="polite">{{ intakeLocale === 'es' ? 'Enviando su inscripción… Mantenga esta página abierta.' : 'Submitting your enrollment… Please keep this page open.' }}</div>
    <p v-if="progressSaveError" class="error" role="alert">{{ progressSaveError }} <button type="button" @click="saveServerProgress()">{{ tx('Try saving again') }}</button></p>
    <template #billing-actions>
      <button type="button" class="df-btn df-btn-secondary" @click="saveAndComeBackLater">{{ t('saveAndComeBackLater') }}</button>
    </template>
    <template v-if="isEnrollmentStartPage && step === 0.5" #sidebar>
      <OfficeIntakeStartPage
        part="rail"
        :logo-url="officeStartLogoUrl"
        :agency-name="officeStartAgencyName"
        :agency-initial="officeStartAgencyInitial"
        :contact-phone="splashContactPhone"
        :contact-tel="splashContactTel"
        :contact-email="splashContactEmail"
        @support="openSplashSupportModal"
      />
    </template>
    <template #header-left>
      <button
        v-if="showIntakeBackButton"
        type="button"
        class="df-btn df-btn-secondary intake-back-btn"
        @click="goBackPublicPage"
      >
        {{ isEnrollmentStartPage && step === 0.5 ? t('backToWelcome') : t('back') }}
      </button>
      <button
        v-if="!loading && !isOfficeInDepthIntake && (step === 1 || step === 2)"
        type="button"
        class="df-btn df-btn-secondary intake-save-later-btn"
        @click="saveAndComeBackLater"
      >
        {{ t('saveAndComeBackLater') }}
      </button>
    </template>
    <template #header-right-extra>
      <button
        v-if="canUseDevFill && isOfficeInDepthIntake && step >= 1 && step < 3"
        class="btn btn-secondary btn-sm"
        type="button"
        @click="fillExample"
      >
        Dev Fill
      </button>
    </template>
    <div v-if="showFullPageLoading" class="df-loading" role="status" aria-live="polite">{{ loadingText }}</div>
    <div v-else-if="fatalError" class="df-fatal error">{{ fatalError }}</div>

    <section v-else-if="issuedRoiCompleted" class="intake-card" role="status">
      <h1>Release already completed</h1>
      <p>This school release has already been signed. Your saved copy is available in the guardian portal documents.</p>
    </section>

    <section v-else-if="issuedRoiSigningAccess?.allowed === false" class="intake-card" role="status">
      <h1>{{ intakeLocale === 'es' ? 'Acceso a su autorización escolar' : 'Open your school release' }}</h1>
      <p>{{ issuedRoiSigningAccess.message }}</p>
      <a :href="issuedRoiSigningAccess.loginUrl" class="df-btn df-btn-primary">{{ intakeLocale === 'es' ? 'Iniciar sesión y continuar' : 'Sign in and continue to this release' }}</a>
      <p>{{ intakeLocale === 'es' ? 'Si aún no tiene contraseña, use el enlace de configuración de su correo o solicite ayuda a su equipo.' : 'New to AuricWell? Use the account setup link in your email to choose your password, or contact your care team.' }}</p>
    </section>

    <section v-else-if="enrollmentStopped" class="intake-card" role="status" aria-live="polite">
      <h1>{{ t('enrollmentStoppedTitle') }}</h1>
      <p>{{ t('enrollmentStoppedBody') }}</p>
    </section>

    <div v-else class="intake-card" :class="{ 'intake-card--job-landing': isJobApplication && step === -1 }">
      <!-- Inline recoverable error banner — form stays fully visible and Back works -->
      <div v-if="error" class="intake-inline-error-banner df-banner df-banner--warn">
        <span>{{ error }}</span>
        <button type="button" class="intake-inline-error-dismiss" @click="error = ''">&#10005;</button>
      </div>
      <button
        v-if="canUseDevFill && !(isJobApplication && step === -1) && !(isEnrollmentStartPage && step >= 0.5)"
        class="btn btn-secondary btn-sm dev-fill-button"
        type="button"
        @click="fillExample"
      >
        Dev Fill
      </button>
      <template v-if="!(isJobApplication && step === -1) && step >= 1 && publicFormLead">
        <p class="df-form-lead">{{ publicFormLead }}</p>
      </template>
      <IntakeProviderRequest :learning="isTutoringEnrollment" v-if="requestedProviderSummary && isOfficeInDepthIntake && step !== 0.5"
        :readonly="step === 3 || finalizingPacket"
        :provider="requestedProviderSummary"
        :opening="intakeResponses.submission?.requested_opening_preference"
        :locale="intakeLocale"
        :error="providerHoldChangeError"
        :notice="providerSelectionNotice"
        @remove="setSelectedOfficeProviderIds([])"
      />
      <div v-if="draftRestoredMessage" class="draft-restored-banner df-banner df-banner--info">{{ draftRestoredMessage }}</div>
      <div v-if="finalizingPacket" class="df-banner df-banner--info" role="status">{{ t('submitting') }}</div>
      <div v-if="step === 3 && completionReservationNotice" class="df-banner df-banner--info" role="status">{{completionReservationNotice}}</div>

      <div v-if="step === -1" class="step cover-step">
        <div v-if="isJobApplication" class="job-landing-shell" :style="{ '--job-landing-accent': jobLandingAccent }">
          <header class="job-landing-header">
            <div class="job-landing-brand">
              <img v-if="jobLandingLogoUrl" :src="jobLandingLogoUrl" :alt="`${jobLandingAgencyName} logo`" />
              <span>{{ jobLandingAgencyName }}</span>
            </div>
            <div class="job-landing-secure">
              <span class="job-landing-secure-icon"><JobLandingIcon name="shield" /></span>
              <span>
                <strong>{{ jobLandingSecureTitle }}</strong>
                <small>{{ jobLandingSecureSubtitle }}</small>
              </span>
            </div>
          </header>

          <main class="job-landing-hero" :class="{ 'job-landing-hero--no-image': !jobLandingHeroImageUrl }">
            <section class="job-landing-copy">
              <div v-if="jobLandingEyebrow" class="job-landing-eyebrow">
                <span><JobLandingIcon name="heart" /></span>
                {{ jobLandingEyebrow }}
              </div>
              <h1>
                <span>{{ jobLandingTitleBase }}</span>
                <span v-if="jobLandingTitleHighlight" class="job-landing-title-highlight">{{ jobLandingTitleHighlight }}</span>
              </h1>
              <div v-if="jobLandingLead" class="job-landing-lead">{{ jobLandingLead }}</div>
              <div v-if="jobLandingDescription && !jobLandingHasDescriptionSections" class="job-landing-accent"></div>
              <p v-if="jobLandingDescription && !jobLandingHasDescriptionSections" class="job-landing-description">{{ jobLandingDescription }}</p>
              <div v-if="jobLandingMetaItems.length" class="job-landing-meta">
                <span v-for="item in jobLandingMetaItems" :key="item.label" class="job-landing-meta-pill">
                  {{ item.label }}
                </span>
              </div>
            </section>
            <figure
              v-if="jobLandingHeroImageUrl"
              class="job-landing-image"
              :class="{
                'job-landing-image--preframed': jobLandingHeroFrameStyle === 'preframed',
                'job-landing-image--organic': jobLandingHeroFrameStyle === 'organic'
              }"
            >
              <div
                v-if="jobLandingShowLeafAccent && jobLandingHeroFrameStyle === 'organic'"
                class="job-landing-leaf-accent"
                aria-hidden="true"
              >
                <span></span><span></span><span></span><span></span><span></span>
              </div>
              <img
                :src="jobLandingHeroImageUrl"
                :alt="jobLandingHeroImageAlt"
                :style="{ objectPosition: jobLandingHeroImagePosition }"
              />
            </figure>
          </main>

          <section v-if="jobLandingFeatureCards.length" class="job-landing-feature-grid" aria-label="Job highlights">
            <article v-for="card in jobLandingFeatureCards" :key="`${card.title}-${card.body}`" class="job-landing-feature-card">
              <div v-if="card.icon && card.icon !== 'none'" class="job-landing-feature-icon"><JobLandingIcon :name="card.icon" /></div>
              <div class="job-landing-feature-copy">
                <h3>{{ card.title }}</h3>
                <p v-if="card.body">{{ card.body }}</p>
              </div>
            </article>
          </section>

          <section v-if="jobLandingHasDescriptionSections" class="job-landing-description-section" aria-label="Role details">
            <JobDescriptionSections
              :sections="jobDescriptionSummary.descriptionSections"
              :title="jobDescriptionSummary.title || 'Job description'"
              :role-type="jobDescriptionSummary.roleType || ''"
              :location="[jobDescriptionSummary.city, jobDescriptionSummary.state].filter(Boolean).join(', ')"
              :schedule="jobDescriptionSummary.scheduleText || ''"
              :accent-color="jobLandingAccent"
              :pdf-url="jobLandingPdfUrl"
              :pdf-label="jobLandingPdfLabel"
              show-header
              compact
            />
          </section>

          <section class="job-landing-start-card">
            <div class="job-landing-start-icon"><JobLandingIcon name="shield" /></div>
            <div class="job-landing-start-body">
              <h2>{{ jobLandingStartHeading }}</h2>
              <p>{{ jobLandingStartSubtitle }}</p>

              <div v-if="showCaptchaGate" class="captcha-block captcha-block-start">
                <div class="muted">{{ t('protectedByRecaptcha') }}</div>
                <div v-if="showRecaptchaWidget" class="recaptcha-verify-first">
                  {{ t('verifyHumanFirst') }}
                </div>
                <div v-if="captchaError" class="error">{{ t(captchaError) }}</div>
                <div class="recaptcha-widget">
                  <div id="recaptcha-widget-start" ref="recaptchaWidgetElStart" />
                  <div v-if="captchaWidgetFailed" class="muted" style="margin-top: 6px; color: var(--warning, #b8860b);">
                    Verification widget failed to load. Please refresh the page.
                  </div>
                  <div v-else-if="!captchaToken" class="muted" style="margin-top: 6px;">
                    {{ t('completeCaptchaToContinue') }}
                  </div>
                </div>
              </div>

              <button
                class="btn btn-primary job-landing-start-btn"
                type="button"
                :disabled="loading || (requiresCaptchaAtStart && (!showRecaptchaWidget || !captchaToken)) || consentLoading"
                @click="beginIntakeSession"
              >
                <span>{{ jobLandingStartButtonText }}</span>
                <span aria-hidden="true">→</span>
              </button>
              <div v-if="jobLandingStartTimeNote" class="job-landing-start-note">
                <JobLandingIcon name="clock" />
                <span>{{ jobLandingStartTimeNote }}</span>
              </div>
              <div v-if="beginError" class="error" style="margin-top: 10px;">{{ beginError }}</div>
            </div>
          </section>

          <section v-if="jobLandingTrustItems.length" class="job-landing-trust-row" aria-label="Application details">
            <article v-for="item in jobLandingTrustItems" :key="`${item.title}-${item.body}`" class="job-landing-trust-item">
              <div v-if="item.icon && item.icon !== 'none'" class="job-landing-trust-icon"><JobLandingIcon :name="item.icon" /></div>
              <div>
                <strong>{{ item.title }}</strong>
                <small v-if="item.body">{{ item.body }}</small>
              </div>
            </article>
          </section>
        </div>

        <div v-else class="df-cover">
          <div class="df-cover-logos">
            <div v-for="screen in introScreens" :key="screen.key" class="cover-logo">
              <img v-if="screen.logoUrl" :src="screen.logoUrl" :alt="screen.altText" />
            </div>
          </div>
          <p class="df-cover-welcome">{{ t('welcome') || 'Welcome to' }}</p>
          <h1 class="df-cover-program">{{ shellProgramTitle }}</h1>
          <div class="df-heart-divider" aria-hidden="true">
            <svg viewBox="0 0 24 24"><path d="M12 21s-6.5-4.35-9.33-8.1C.5 9.9 1.1 6.2 4.2 4.7c1.9-.9 4.1-.3 5.4 1.3C10.9 4.4 13.1 3.8 15 4.7c3.1 1.5 3.7 5.2 1.53 8.2C18.5 16.65 12 21 12 21z"/></svg>
          </div>
          <p class="df-cover-lead">
            {{ publicCoverLead }}
          </p>

          <div v-if="showCaptchaGate" class="captcha-block captcha-block-start">
            <div class="muted">{{ t('protectedByRecaptcha') }}</div>
            <div v-if="showRecaptchaWidget" class="recaptcha-verify-first">
              {{ t('verifyHumanFirst') }}
            </div>
            <div v-if="captchaError" class="error">{{ t(captchaError) }}</div>
            <div class="recaptcha-widget">
              <div id="recaptcha-widget-start" ref="recaptchaWidgetElStart" />
              <div v-if="captchaWidgetFailed" class="muted" style="margin-top: 6px; color: var(--warning, #b8860b);">
                Verification widget failed to load. Please refresh the page.
              </div>
              <div v-else-if="!captchaToken" class="muted" style="margin-top: 6px;">
                {{ t('completeCaptchaToContinue') }}
              </div>
            </div>
          </div>

          <DigitalFormActions
            v-if="!showReminderConsentGate"
            :primary-label="beginIntakeButtonText"
            :primary-disabled="loading || (requiresCaptchaAtStart && (!showRecaptchaWidget || !captchaToken)) || consentLoading"
            :hint="t('pressEnterToContinue')"
            @primary="beginIntakeSession"
          />
          <section
            v-else
            class="reminder-consent-panel"
            aria-labelledby="reminder-consent-title"
          >
            <h2 id="reminder-consent-title" class="reminder-consent-title">{{ t('reminderConsentTitle') }}</h2>
            <p class="reminder-consent-lead">{{ t('reminderConsentLead') }}</p>
            <div class="form-grid reminder-consent-fields">
              <div class="form-group">
                <label>{{ t('reminderConsentFirstName') }} <span class="required-indicator">*</span></label>
                <input v-model="reminderFirstName" type="text" autocomplete="given-name" />
              </div>
              <div class="form-group">
                <label>{{ t('reminderConsentEmail') }} <span class="required-indicator">*</span></label>
                <input v-model="reminderEmail" type="email" autocomplete="email" />
              </div>
            </div>
            <button
              type="button"
              class="reminder-consent-more"
              @click="reminderMoreInfoOpen = !reminderMoreInfoOpen"
            >{{ t('reminderConsentMoreInfo') }}</button>
            <p v-if="reminderMoreInfoOpen" class="reminder-consent-more-body">{{ t('reminderConsentMoreInfoBody') }}</p>
            <p v-if="reminderConsentError" class="error" style="margin-top: 8px;">{{ reminderConsentError }}</p>
            <div class="reminder-consent-actions">
              <button
                type="button"
                class="btn btn-primary"
                :disabled="reminderConsentLoading"
                @click="submitEnrollmentReminderConsent('agreed')"
              >{{ reminderConsentLoading ? t('reminderConsentSaving') : t('reminderConsentAgree') }}</button>
              <button
                type="button"
                class="btn btn-outline"
                :disabled="reminderConsentLoading"
                @click="submitEnrollmentReminderConsent('declined')"
              >{{ t('reminderConsentDecline') }}</button>
            </div>
            <p class="muted reminder-consent-decline-hint">{{ t('reminderConsentDeclineHint') }}</p>
          </section>
          <div v-if="isSchoolScopedIntake" class="df-cover-secondary-actions">
            <button type="button" class="btn btn-secondary df-not-my-school" @click="goToSchoolReferralFinder">
              {{ t('notYourSchool') }}
            </button>
          </div>
          <div v-if="beginError" class="error" style="margin-top: 10px;">{{ beginError }}</div>
        </div>
      </div>

      <div v-else-if="step === 0" class="step cover-step">
        <div class="df-cover">
          <div class="df-cover-logos" v-if="currentIntro?.logoUrl">
            <img :src="currentIntro.logoUrl" :alt="currentIntro.altText" />
          </div>
          <div class="df-cover-program">{{ currentIntro?.displayName || t('welcome') }}</div>
          <div v-if="currentIntro?.subtitle" class="cover-subtitle">{{ currentIntro.subtitle }}</div>
          <div v-if="introIndex === 0 && !isSmartSchoolRoi" class="cover-subtitle">
            {{ t('formTimeLimit') }}
          </div>
          <div v-if="isJobApplication && introIndex === introScreens.length - 1 && jobDescriptionSummary" class="job-ack-card">
            <JobDescriptionSections
              v-if="jobDescriptionSummary.descriptionSections"
              :sections="jobDescriptionSummary.descriptionSections"
              :title="jobDescriptionSummary.title || 'Job description'"
              :summary="jobDescriptionSummary.descriptionText || ''"
              :role-type="jobDescriptionSummary.roleType || ''"
              :location="[jobDescriptionSummary.city, jobDescriptionSummary.state].filter(Boolean).join(', ')"
              :accent-color="jobLandingAccent || '#1a8c54'"
              :pdf-url="jobDescriptionSummary.fileUrl || ''"
              :pdf-label="jobDescriptionSummary.fileName ? `Download ${jobDescriptionSummary.fileName}` : 'Download full PDF'"
              show-header
            />
            <template v-else>
              <h4>{{ jobDescriptionSummary.title || 'Job description' }}</h4>
              <p v-if="jobDescriptionSummary.descriptionText" class="muted job-ack-text">{{ jobDescriptionSummary.descriptionText }}</p>
              <p v-if="jobDescriptionSummary.fileUrl" style="margin: 12px 0;">
                <a :href="jobDescriptionSummary.fileUrl" target="_blank" rel="noopener noreferrer">
                  Download full PDF{{ jobDescriptionSummary.fileName ? `: ${jobDescriptionSummary.fileName}` : '' }} →
                </a>
              </p>
            </template>
            <label class="checkbox-row" style="margin-top: 16px;">
              <input v-model="jobDescriptionAcknowledged" type="checkbox" />
              <span>I acknowledge that I have read and understand the job description.</span>
            </label>
          </div>
          <div class="actions">
            <button
              class="btn btn-primary"
              type="button"
              :disabled="isJobApplication && introIndex === introScreens.length - 1 && !jobDescriptionAcknowledged"
              @click="advanceIntro"
            >
              {{ t('acknowledgeAndContinue') }}
            </button>
          </div>
        </div>
      </div>

      <OfficeIntakeStartPage
        v-else-if="step === 0.5 && asksWhoFor"
        part="page"
        :logo-url="officeStartLogoUrl"
        :agency-name="officeStartAgencyName"
        :agency-initial="officeStartAgencyInitial"
        :contact-phone="splashContactPhone"
        :contact-tel="splashContactTel"
        :contact-email="splashContactEmail"
        :can-dev-fill="canUseDevFill"
        @support="openSplashSupportModal"
        @dev-fill="fillExample"
      >
        <template #provider>
          <IntakeProviderRequest :learning="isTutoringEnrollment" v-if="providerProfileRequest"
            :provider="requestedProviderSummary"
            :opening="intakeResponses.submission?.requested_opening_preference"
            :locale="intakeLocale"
            :error="providerHoldChangeError"
            :notice="providerSelectionNotice"
            @remove="setSelectedOfficeProviderIds([])"
          />
        </template>
        <template #default>
          <div class="intake-start-meta"><span>{{ t('expectTime') }}</span><span>{{ t('expectSaveReturn') }}</span></div>
          <p class="df-section-help office-field-guide">{{ t('officeFieldGuide') }}</p>
          <div v-if="!isCoGuardianInvitee && (intakeForSelf !== false || serviceSubject)" class="intake-start-grid">
            <section class="intake-start-col">
              <h2 class="intake-start-col-title">
                <span class="intake-start-col-num">1.</span>
                {{ t('whoIsThisForTitle') }}
              </h2>
              <div class="intake-who-stack">
                <button
                  v-if="isEnrollmentOptionEnabled('self')"
                  type="button"
                  class="ai-pathway-card"
                  :class="{ 'ai-pathway-card--selected': serviceSubject === 'self' }"
                  :aria-pressed="serviceSubject === 'self'"
                  @click="chooseServiceSubject('self')"
                >
                  <span class="intake-who-icon" aria-hidden="true">👤</span>
                  <h3 class="ai-pathway-card-title">{{ t('myself') }}</h3>
                </button>
                <button
                  v-if="isEnrollmentOptionEnabled('dependent')"
                  type="button"
                  class="ai-pathway-card"
                  :class="{ 'ai-pathway-card--selected': serviceSubject === 'dependent' }"
                  :aria-pressed="serviceSubject === 'dependent'"
                  @click="chooseServiceSubject('dependent')"
                >
                  <span class="intake-who-icon" aria-hidden="true">👨‍👩‍👧</span>
                  <h3 class="ai-pathway-card-title">{{ t('myChildDependent') }}</h3>
                </button>
                <button
                  v-if="isEnrollmentOptionEnabled('representative')"
                  type="button"
                  class="ai-pathway-card"
                  :class="{ 'ai-pathway-card--selected': serviceSubject === 'representative' }"
                  :aria-pressed="serviceSubject === 'representative'"
                  @click="chooseServiceSubject('representative')"
                >
                  <span class="intake-who-icon" aria-hidden="true">🤝</span>
                  <h3 class="ai-pathway-card-title">{{ t('anAdultIRepresent') }}</h3>
                </button>
                <button
                  v-if="isEnrollmentOptionEnabled('couple')"
                  type="button"
                  class="ai-pathway-card"
                  :class="{ 'ai-pathway-card--selected': serviceSubject === 'couple' }"
                  :aria-pressed="serviceSubject === 'couple'"
                  @click="chooseServiceSubject('couple')"
                >
                  <span class="intake-who-icon" aria-hidden="true">💑</span>
                  <h3 class="ai-pathway-card-title">{{ t('aCouple') }}</h3>
                </button>
                <button
                  v-if="isEnrollmentOptionEnabled('family')"
                  type="button"
                  class="ai-pathway-card"
                  :class="{ 'ai-pathway-card--selected': serviceSubject === 'family' }"
                  :aria-pressed="serviceSubject === 'family'"
                  @click="chooseServiceSubject('family')"
                >
                  <span class="intake-who-icon" aria-hidden="true">🏠</span>
                  <h3 class="ai-pathway-card-title">{{ t('aFamily') }}</h3>
                </button>
              </div>
            </section>
          </div>
          <details class="intake-start-preparation">
            <summary>{{ t('whatYoullNeed') }}</summary>
            <ul><li>{{ t('needContactInfo') }}</li><li>{{ t('needInsurance') }}</li><li>{{ t('needSchoolProvider') }}</li><li>{{ t('needConcerns') }}</li></ul>
          </details>

          <h2 class="intake-start-basics-title">
            <span class="intake-start-basics-icon" aria-hidden="true">👤</span>
            {{ t('letsStartWithBasics') }}
          </h2>
          <div class="form-grid intake-identity-grid">
            <div class="form-group form-group--name">
              <label for="guardianFirstName">{{ t('yourFirstName') }} <span class="required-indicator">*</span></label>
              <input id="guardianFirstName" v-model="guardianFirstName" type="text" autocomplete="section-enrollment-contact given-name" :class="{ 'input-error': !!consentErrors.guardianFirstName }" />
            </div>
            <div class="form-group form-group--middle">
              <label for="guardianMiddleName">{{ t('middleNameOptional') }}</label>
              <input id="guardianMiddleName" v-model="guardianMiddleName" type="text" autocomplete="section-enrollment-contact additional-name" />
            </div>
            <div class="form-group form-group--name">
              <label for="guardianLastName">{{ t('yourLastName') }} <span class="required-indicator">*</span></label>
              <input id="guardianLastName" v-model="guardianLastName" type="text" autocomplete="section-enrollment-contact family-name" :class="{ 'input-error': !!consentErrors.guardianLastName }" />
            </div>
            <div class="form-group form-group--phone">
              <label for="guardianPhone">{{ t('yourPhone') }} <span v-if="!isCoachingIntakeLink(link)" class="required-indicator">*</span><span v-else> ({{ tx('optional') }})</span></label>
              <input
                id="guardianPhone"
                :value="guardianPhone"
                type="tel"
                inputmode="tel"
                autocomplete="tel"
                :class="{ 'input-error': !!consentErrors.guardianPhone }"
                @input="guardianPhone = formatUsPhoneInput($event.target.value)"
              />
            </div>
            <div class="form-group form-group--email">
              <label for="guardianEmail">{{ t('yourEmail') }} <span class="required-indicator">*</span></label>
              <input id="guardianEmail" v-model="guardianEmail" type="email" :readonly="!!portalEnrollmentEmail" :class="{ 'input-error': !!consentErrors.guardianEmail }" :aria-invalid="!!consentErrors.guardianEmail" :aria-describedby="consentErrors.guardianEmail?'guardian-email-error':undefined" />
              <p v-if="consentErrors.guardianEmail" id="guardian-email-error" class="error" role="alert">{{consentErrors.guardianEmail}}</p>
            </div>
            <div v-if="intakeForSelf === true || ['couple', 'family'].includes(serviceSubject)" class="form-group form-group--dob">
              <label for="starterDob">{{ t('dateOfBirth') }} <span class="required-indicator">*</span></label>
              <BirthDateInput id="starterDob" v-model="starterDob" :invalid="!!consentErrors.starterDob" />
            </div>
            <div
              v-if="intakeForSelf === false && (!serviceSubject || serviceSubject === 'dependent' || serviceSubject === 'representative')"
              class="form-group form-group--rel"
            >
              <label for="guardianRelationship">{{ isTutoringEnrollment ? tx('Relationship to student') : t('relationshipToClient') }} <span class="required-indicator">*</span></label>
              <select
                id="guardianRelationship"
                v-model="guardianRelationship"
                :class="{ 'input-error': !!consentErrors.guardianRelationship }"
              >
                <option value="">{{ t('selectRelationship') }}</option>
                <template v-if="serviceSubject === 'representative'">
                  <option value="Authorized representative">{{ t('relationshipAuthorizedRepresentative') }}</option>
                  <option value="Power of attorney">{{ t('relationshipPowerOfAttorney') }}</option>
                  <option value="Conservator">{{ t('relationshipConservator') }}</option>
                  <option value="Other">{{ t('relationshipOther') }}</option>
                </template>
                <template v-else>
                  <option value="Mother">{{ t('relationshipMother') }}</option>
                  <option value="Father">{{ t('relationshipFather') }}</option>
                  <option value="Legal guardian">{{ t('relationshipLegalGuardian') }}</option>
                  <option value="Stepmother">{{ t('relationshipStepmother') }}</option>
                  <option value="Stepfather">{{ t('relationshipStepfather') }}</option>
                  <option value="Foster parent">{{ t('relationshipFosterParent') }}</option>
                  <option value="Grandparent">{{ t('relationshipGrandparent') }}</option>
                  <option value="Other">{{ t('relationshipOther') }}</option>
                </template>
              </select>
            </div>
            <template v-if="intakeForSelf === false">
              <div class="intake-start-dependents">
                <div class="intake-start-dependents-head">
                  <strong>{{
                    serviceSubject === 'couple'
                      ? tx('Your partner')
                      : serviceSubject === 'family'
                        ? (intakeLocale === 'es' ? 'Miembros de la familia' : 'Family members')
                        : serviceSubject === 'representative'
                          ? t('clientN')
                          : t('dependentN')
                  }}</strong>
                  <button
                    type="button"
                    v-if="!isCoGuardianInvitee && serviceSubject !== 'couple' && serviceSubject !== 'representative'"
                    class="intake-add-dependent"
                    @click="onClickAddClient"
                  >+ {{ serviceSubject === 'family' ? (intakeLocale === 'es' ? 'Agregar miembro de la familia' : 'Add family member') : t('addAnotherDependent') }}</button>
                </div>
                <div
                  v-for="(c, idx) in clients"
                  v-show="serviceSubject !== 'couple' || idx > 0"
                  :key="`office-child-${idx}`"
                  class="intake-start-child"
                >
                  <div class="form-group form-group--name">
                    <label>{{ t(serviceSubject === 'representative' ? 'clientFirstName' : 'dependentFirstName') }} <span class="required-indicator">*</span></label>
                    <input
                      :id="`clientFirstName_${idx}`"
                      v-model="c.firstName" :readonly="isCoGuardianInvitee"
                      type="text"
                      :placeholder="t(serviceSubject === 'representative' ? 'clientFirstName' : 'dependentFirstName')"
                      :class="{ 'input-error': !!startClientErrors[idx]?.firstName }"
                    />
                  </div>
                  <div class="form-group form-group--middle">
                    <label>{{ t('middleNameOptional') }}</label>
                    <input :id="`clientMiddleName_${idx}`" v-model="c.middleName" :readonly="isCoGuardianInvitee" type="text" :placeholder="t('middleNameOptional')" />
                  </div>
                  <div class="form-group form-group--name">
                    <label>
                      {{ t(serviceSubject === 'representative' ? 'clientLastName' : 'dependentLastName') }} <span class="required-indicator">*</span>
                      <button
                        type="button"
                        v-if="!isCoGuardianInvitee"
                        class="intake-same-as-me"
                        @click="applySameLastName(idx)"
                      >{{ t('sameAsMe') }}</button>
                    </label>
                    <input
                      :id="`clientLastName_${idx}`"
                      v-model="c.lastName" :readonly="isCoGuardianInvitee"
                      type="text"
                      :placeholder="t(serviceSubject === 'representative' ? 'clientLastName' : 'dependentLastName')"
                      :class="{ 'input-error': !!startClientErrors[idx]?.lastName }"
                    />
                  </div>
                  <div class="form-group form-group--dob">
                    <label>{{ t(serviceSubject === 'representative' ? 'dateOfBirth' : 'dependentDateOfBirth') }} <span class="required-indicator">*</span></label>
                    <BirthDateInput
                      :id="`clientDob_${idx}`"
                      v-model="c.dateOfBirth"
                      :readonly="isCoGuardianInvitee"
                      :invalid="!!startClientErrors[idx]?.dob"
                    />
                  </div>
                  <div v-if="serviceSubject === 'representative'" class="form-group">
                    <label :for="`clientSex_${idx}`">{{ intakeLocale === 'es' ? 'Sexo del cliente' : 'Client sex' }}</label>
                    <select :id="`clientSex_${idx}`" :value="intakeResponses.clients[idx]?.client_sex || ''"
                      @change="setClientSex(idx, $event.target.value)">
                      <option value="">{{ t('select') }}</option>
                      <option value="female">{{ intakeLocale === 'es' ? 'Femenino' : 'Female' }}</option>
                      <option value="male">{{ intakeLocale === 'es' ? 'Masculino' : 'Male' }}</option>
                      <option value="intersex">{{ intakeLocale === 'es' ? 'Intersexual' : 'Intersex' }}</option>
                      <option value="prefer_not_to_say">{{ intakeLocale === 'es' ? 'Prefiero no responder' : 'Prefer not to say' }}</option>
                    </select>
                  </div>
                  <button
                    v-if="clients.length > 1 && !isCoGuardianInvitee && serviceSubject !== 'couple'"
                    type="button"
                    class="intake-start-child-remove"
                    @click="removeClient(idx)"
                  >{{ t('remove') }}</button>
                </div>
              </div>
              <div
                v-if="multiClientConsentDialogOpen && (!serviceSubject || serviceSubject === 'dependent')"
                class="multi-client-consent-panel intake-start-consent"
                role="dialog"
                aria-live="polite"
              >
                <h4>{{ t('multiDependentConsentTitle') }}</h4>
                <p>{{ t('multiDependentConsentBody') }}</p>
                <ul class="multi-client-consent-bullets">
                  <li>{{ t('multiDependentConsentBullet1') }}</li>
                  <li>{{ t('multiDependentConsentBullet2') }}</li>
                  <li>{{ t('multiDependentConsentBullet3') }}</li>
                </ul>
                <div class="multi-client-consent-actions">
                  <button type="button" class="df-btn df-btn-primary" @click="acceptMultiClientConsent">
                    {{ t('multiDependentConsentAccept') }}
                  </button>
                  <button type="button" class="df-btn df-btn-secondary" @click="declineMultiClientConsent">
                    {{ t('multiDependentConsentDecline') }}
                  </button>
                </div>
              </div>
              <p
                v-if="multiClientConsentDeclined && !multiClientConsentDialogOpen && (!serviceSubject || serviceSubject === 'dependent')"
                class="intake-start-consent-note"
              >{{ t('multiDependentDeclineNotice') }}</p>
              <div v-if="isCoGuardianInvitee" class="intake-start-custody">
                <strong>{{ t('coGuardianIsolatedTitle') }}</strong>
                <p>{{ t('coGuardianIsolatedLead') }}</p>
              </div>
              <div v-else-if="isTutoringEnrollment" class="intake-start-custody tutoring-guardian-access">
                <label>{{ tx('Are there any other guardians who need their own portal access?') }}
                  <select v-model="intakeResponses.submission.other_guardian_portal_requested">
                    <option value="">{{ tx('Select an option') }}</option><option value="yes">{{ tx('Yes') }}</option><option value="no">{{ tx('No') }}</option>
                  </select>
                </label>
                <p>{{ tx('You can invite each guardian from your parent portal after your account is ready. No invitation is sent from this form.') }}</p>
              </div>
              <OtherGuardianIntakeFields
                v-else-if="!serviceSubject || serviceSubject === 'dependent'"
                class="intake-start-custody"
                :model="otherGuardian"
          :required="true"
                :copy="otherGuardianCopy"
                :can-edit="canEditIntakeLegal"
                :agency-slug="referralAgencySlug || agencyInfo?.portal_url || agencyInfo?.slug || ''"
                :locale="intakeLocale"
                :error="whoForError && !otherGuardianContactOk() ? otherGuardianBlockReason() : ''"
                :class="{ 'required-missing-glow': whoForError && !otherGuardianContactOk() }"
                @saved="onIntakeLegalSaved"
              />
            </template>
          </div>

          <div v-if="officeReferralSourceField" class="form-group intake-section">
            <label for="office-referral-source">{{ txField(officeReferralSourceField) }}</label>
            <p id="office-referral-source-help" class="helper-text">{{ txField(officeReferralSourceField, 'helperText') }}</p>
            <input
              id="office-referral-source"
              v-model="intakeResponses.submission.office_referral_source"
              type="text"
              aria-describedby="office-referral-source-help"
            />
          </div>

          <div
            v-if="showCaptchaGate && !sessionToken"
            class="captcha-block captcha-block-start"
          >
            <div class="muted">{{ t('protectedByRecaptcha') }}</div>
            <div v-if="captchaError" class="error">{{ t(captchaError) }}</div>
            <div class="recaptcha-widget">
              <div id="recaptcha-widget-start" ref="recaptchaWidgetElStart" />
              <div v-if="captchaWidgetFailed" class="muted" style="margin-top: 6px; color: var(--warning, #b8860b);">
                Verification widget failed to load. Please refresh the page.
              </div>
              <div v-else-if="!captchaToken" class="muted" style="margin-top: 6px;">
                {{ t('completeCaptchaToContinue') }}
              </div>
            </div>
          </div>
          <section
            v-if="needsEnrollmentReminderConsent && !reminderConsentStatus"
            class="reminder-consent-panel reminder-consent-panel--office"
            aria-labelledby="office-reminder-consent-title"
          >
            <h2 id="office-reminder-consent-title" class="reminder-consent-title">{{ t('reminderConsentTitle') }}</h2>
            <p class="reminder-consent-lead">{{ t('reminderConsentLead') }}</p>
            <button
              type="button"
              class="reminder-consent-more"
              @click="reminderMoreInfoOpen = !reminderMoreInfoOpen"
            >{{ t('reminderConsentMoreInfo') }}</button>
            <p v-if="reminderMoreInfoOpen" class="reminder-consent-more-body">{{ t('reminderConsentMoreInfoBody') }}</p>
            <p class="muted reminder-consent-decline-hint">{{ t('reminderConsentDeclineHint') }}</p>
            <div class="reminder-consent-actions">
              <button
                type="button"
                class="btn btn-outline"
                :class="{ 'btn--selected': reminderChoice === 'agreed' }"
                :disabled="reminderConsentLoading"
                @click="chooseReminderConsent('agreed')"
              >{{ t('reminderConsentAgree') }}</button>
              <button
                type="button"
                class="btn btn-outline"
                :class="{ 'btn--selected': reminderChoice === 'declined' }"
                :disabled="reminderConsentLoading"
                @click="chooseReminderConsent('declined')"
              >{{ t('reminderConsentDecline') }}</button>
            </div>
            <p v-if="reminderConsentError" class="error" style="margin-top: 8px;">{{ reminderConsentError }}</p>
          </section>
          <div v-if="starterValidationShown && starterValidationIssues.length" class="error intake-start-validation" role="alert">
            <p>{{ t('completeRequiredFields') }}</p>
            <ul>
              <li v-for="issue in starterValidationIssues" :key="issue.id">
                <button type="button" @click="focusStarterField(issue.id)">{{ issue.label }}: {{ t('required') }}</button>
              </li>
            </ul>
          </div>
          <p v-else-if="whoForError || stepError || error" class="error" role="alert" style="margin: 0 0 8px;">{{ whoForError || stepError || error }}</p>
          <button
            type="button"
            class="df-btn df-btn-primary intake-start-continue"
            :disabled="consentLoading || reminderConsentLoading"
            @click="continueWhoFor"
          >
            {{ consentLoading || reminderConsentLoading ? t('saving') : t('continueToIntakePacket') }}
            <span aria-hidden="true"> →</span>
          </button>
          <p class="intake-start-support">
            {{ t('needHelp') }}
            <button type="button" class="intake-start-support-link" @click="openSplashSupportModal">
              {{ t('contactSupportLink') }}
            </button>
          </p>
        </template>
      </OfficeIntakeStartPage>

      <div v-else-if="step === 1" class="step">
        <JobApplicationApplyPages
          v-if="isJobApplication"
          page="personal"
          :accent-color="jobLandingAccent"
          :agency-name="jobLandingAgencyName"
          :job-title="jobLandingTitle"
          :location="[jobDescriptionSummary?.city, jobDescriptionSummary?.state].filter(Boolean).join(', ')"
          :schedule="jobDescriptionSummary?.scheduleText || ''"
          :role-summary="jobDescriptionSummary?.descriptionText || ''"
          :sections="jobDescriptionSummary?.descriptionSections || null"
          :pdf-url="jobDescriptionSummary?.fileUrl || ''"
          :pdf-label="jobDescriptionSummary?.fileName ? `Download ${jobDescriptionSummary.fileName}` : 'Download full PDF'"
          :credential-mode="jobDescriptionSummary?.credentialMode || 'none'"
          :first-name="guardianFirstName"
          :last-name="guardianLastName"
          :email="guardianEmail"
          :phone="guardianPhone"
          :fluent-languages="fluentLanguagesInput"
          :best-time-to-contact="bestTimeToContact"
          :hiring-notification-context="link?.hiringNotifications"
          :hiring-notifications="hiringNotifications"
          @update:hiringNotifications="hiringNotifications = $event"
          :interview-availability="interviewAvailability"
          :credential="applicantCredential"
          :license-number="applicantLicenseNumber"
          :independently-credentialed="independentlyCredentialed"
          :group-practice-insurances="groupPracticeInsurances"
          :willing-to-supervise="willingToSupervise"
          :resume-file-name="jobResumeFileName"
          :cover-file-name="jobCoverFileName"
          :cover-letter-text="coverLetterPastedText"
          :error="stepError"
          :busy="submitLoading"
          @update:firstName="guardianFirstName = $event"
          @update:lastName="guardianLastName = $event"
          @update:email="guardianEmail = $event"
          @update:phone="guardianPhone = formatUsPhoneInput($event)"
          @update:fluentLanguages="fluentLanguagesInput = $event"
          @update:bestTimeToContact="bestTimeToContact = $event"
          @update:interviewAvailability="interviewAvailability = $event"
          @update:credential="applicantCredential = $event"
          @update:licenseNumber="applicantLicenseNumber = $event"
          @update:independentlyCredentialed="independentlyCredentialed = $event"
          @update:groupPracticeInsurances="groupPracticeInsurances = $event"
          @update:willingToSupervise="willingToSupervise = $event"
          @update:coverLetterText="coverLetterPastedText = $event"
          @resume-file="onJobResumeFile"
          @cover-file="onJobCoverFile"
          @replace-resume="replaceJobResume"
          @replace-cover="replaceJobCover"
          @continue="continueJobApplicationPage1"
          @back="step = -1"
        />
        <SmartSchoolRoiFlow
          v-else-if="isSmartSchoolRoi"
          :public-key="publicKey"
          :session-token="sessionToken"
          :roi-context="roiContext"
          :link="link"
          :bound-client="boundClient"
          :prefill="{ signerEmail: issuedRoiRecipientEmail }"
          :locale="intakeLocale"
          @completed="handleSmartRoiCompleted"
        />
        <SmartDisclosureFlow
          v-else-if="isSmartDisclosure"
          :public-key="publicKey"
          :session-token="sessionToken"
          :submission-id="submissionId"
          :disclosure-context="disclosureContext"
          :link="link"
          :bound-client="boundClient"
          :locale="intakeLocale"
          :session-saved-signature="lastSignatureData"
          mode="standalone"
          @completed="handleSmartDisclosureCompleted"
        />
        <div v-else class="intake-step-body" :class="{ 'ai-layout ai-layout--help': isOfficeInDepthIntake }">
        <div :class="{ 'ai-layout-main': isOfficeInDepthIntake }">
        <div v-if="isOfficeInDepthIntake" class="ai-pathway-badge">{{ publicPacketBadge }}</div>
        <h1 v-if="isOfficeInDepthIntake" class="ai-page-title">{{ t('letsStartWithBasics') }}</h1>
        <h3 v-else class="df-section-title">{{ t('questions') || "Welcome! Let's get started" }}</h3>
        <p :class="isOfficeInDepthIntake ? 'ai-page-lead' : 'df-section-help'">{{ t('tellUsAboutYou') }}</p>
        <div v-if="stepError" class="error" role="alert" style="margin-bottom: 10px;">
          {{ missingRequiredQuestionKeys.length ? t('completeRequiredFields') : stepError }}
          <ul v-if="missingQuestionFields.length">
            <li v-for="field in missingQuestionFields" :key="field.key"><button type="button" class="validation-field-link" @click="focusQuestionField(field.key)">{{ txField(field) }}</button></li>
          </ul>
        </div>

        <div v-if="showSpanishClarificationBlock" class="spanish-clarification-step field-inputs">
          <h4>{{ spanishClarificationCopy.title }}</h4>
          <p class="muted communications-disclosure">{{ spanishClarificationCopy.intro }}</p>
          <section
            v-for="section in spanishClarificationSections"
            :key="section.key"
            class="communications-campaign-card"
            :class="{ 'required-missing-glow': spanishClarificationMissingKey === section.key }"
            :data-spanish-clarification-key="section.key"
          >
            <h4>{{ section.label }} <span class="required-indicator">*</span></h4>
            <p v-if="section.disclosure" class="communications-disclosure">{{ section.disclosure }}</p>
            <div class="radio-group">
              <label
                v-for="opt in section.options"
                :key="opt.value"
                class="radio-row"
                :class="{ 'input-error': spanishClarificationMissingKey === section.key }"
              >
                <input
                  v-model="intakeResponses.submission.spanishClarification[section.key]"
                  type="radio"
                  :value="opt.value"
                  :name="`spanish_clarification_${section.key}`"
                />
                <span>{{ opt.label }}</span>
              </label>
            </div>
          </section>
        </div>

        <div class="intake-section" :class="{ 'intake-card-section': isOfficeInDepthIntake }">
        <div
          v-if="!isCoachingIntake && !isOfficeInDepthIntake && !isMedicalRecordsRequest && !isJobApplication && !isClientBound"
        >
          <h3 class="df-section-title">{{ t('whoIsIntakeFor') }}</h3>
          <div class="df-choice-grid">
            <DigitalFormSelectionCard
              :title="t('myDependents')"
              :description="t('completingForDependents')"
              icon="👨‍👩‍👧"
              :selected="intakeForSelf === false"
              @select="intakeForSelf = false"
            />
            <DigitalFormSelectionCard
              :title="t('myself')"
              :description="t('completingForMyself')"
              icon="👤"
              :selected="intakeForSelf === true"
              @select="intakeForSelf = true"
            />
          </div>
        </div>
        <div class="form-grid intake-identity-grid">
          <div class="form-group form-group--span-4">
            <label>{{ (intakeForSelf || isMedicalRecordsRequest || isJobApplication) ? t('yourFirstName') : t('guardianFirstName') }}</label>
            <input
              id="guardianFirstName"
              v-model="guardianFirstName"
              type="text"
              :class="{ 'input-error': !!consentErrors.guardianFirstName }"
            />
            <div v-if="consentErrors.guardianFirstName" class="error-text">{{ consentErrors.guardianFirstName }}</div>
          </div>
          <div class="form-group form-group--span-4">
            <label>{{ (intakeForSelf || isMedicalRecordsRequest || isJobApplication) ? t('yourLastName') : t('guardianLastName') }}</label>
            <input
              id="guardianLastName"
              v-model="guardianLastName"
              type="text"
              :class="{ 'input-error': !!consentErrors.guardianLastName }"
            />
            <div v-if="consentErrors.guardianLastName" class="error-text">{{ consentErrors.guardianLastName }}</div>
          </div>
          <div class="form-group form-group--span-8">
            <label>{{ (intakeForSelf || isMedicalRecordsRequest || isJobApplication) ? t('yourEmail') : t('guardianEmail') }}</label>
            <input
              id="guardianEmail"
              v-model="guardianEmail"
              :readonly="!!portalEnrollmentEmail"
              type="email"
              :class="{ 'input-error': !!consentErrors.guardianEmail }"
            />
            <div v-if="consentErrors.guardianEmail" class="error-text">{{ consentErrors.guardianEmail }}</div>
            <p v-if="usesRegistrationFeatures" class="muted" style="margin-top:4px;">Complete the enrollment steps. Account access and any existing records are confirmed privately after submission.</p>
          </div>
          <div class="form-group form-group--span-4">
            <label>
              {{
                isJobApplication
                  ? 'Applicant phone'
                  : ((intakeForSelf || isMedicalRecordsRequest) ? t('yourPhone') : t('guardianPhone'))
              }}
              <span v-if="!isCoachingIntakeLink(link)" class="required-indicator">*</span><span v-else> ({{ tx('optional') }})</span>
            </label>
            <input
              id="guardianPhone"
              :value="guardianPhone"
              type="tel"
              inputmode="tel"
              autocomplete="tel"
              :class="{ 'input-error': !!consentErrors.guardianPhone }"
              @input="guardianPhone = formatUsPhoneInput($event.target.value)"
            />
            <div v-if="consentErrors.guardianPhone" class="error-text">{{ consentErrors.guardianPhone }}</div>
          </div>
          <div v-if="isJobApplication" class="form-group form-group--span-12">
            <label>Languages spoken fluently</label>
            <input
              v-model="fluentLanguagesInput"
              type="text"
              placeholder="e.g., English, Spanish, ASL"
            />
            <div class="muted small" style="margin-top:4px;">Add comma-separated languages.</div>
          </div>
          <div v-if="!isMedicalRecordsRequest && !isJobApplication && !intakeForSelf" class="form-group form-group--span-4">
            <label>{{ t('relationship') }}</label>
            <input v-model="guardianRelationship" type="text" :placeholder="t('relationshipPlaceholder')" />
          </div>
        </div>
        <div v-if="isTutoringEnrollment && intakeForSelf === false && !isCoGuardianInvitee" class="intake-start-custody tutoring-guardian-access">
                <label>{{ tx('Are there any other guardians who need their own portal access?') }}
                  <select v-model="intakeResponses.submission.other_guardian_portal_requested">
                    <option value="">{{ tx('Select an option') }}</option><option value="yes">{{ tx('Yes') }}</option><option value="no">{{ tx('No') }}</option>
                  </select>
                </label>
                <p>{{ tx('You can invite each guardian from your parent portal after your account is ready. No invitation is sent from this form.') }}</p>
              </div>
        <OtherGuardianIntakeFields
          v-if="!isTutoringEnrollment && !isOfficeInDepthIntake && !isMedicalRecordsRequest && !isJobApplication && !isClientBound && intakeForSelf === false && !isCoGuardianInvitee"
          class="intake-start-custody"
          :class="{ 'intake-start-custody--school': isSchoolScopedIntake, 'required-missing-glow': stepError && !otherGuardianContactOk() }"
          :model="otherGuardian"
          :required="true"
          :copy="otherGuardianCopy"
          :can-edit="canEditIntakeLegal"
          :agency-slug="referralAgencySlug || agencyInfo?.portal_url || agencyInfo?.slug || ''"
          :locale="intakeLocale"
          :error="stepError && !otherGuardianContactOk() ? otherGuardianBlockReason() : ''"
          @saved="onIntakeLegalSaved"
        />
        </div>

        <div v-if="isClientBound && !isMedicalRecordsRequest && !isJobApplication" class="bound-client-card">
          <div class="bound-client-label">{{ t('client') }}</div>
          <div class="bound-client-name">{{ boundClientDisplayName }}</div>
          <div class="muted">{{ t('signingLinkAssigned') }}</div>
        </div>

        <div v-if="visibleGuardianFields.length" class="custom-fields intake-section">
          <h4>{{ guardianSectionTitle }}</h4>
          <div class="form-grid">
            <div v-for="field in visibleGuardianFields" :key="field.key" class="form-group" :class="intakeFieldGridSpan(field)">
              <div v-if="field.type === 'info'" class="info-block">
                <div class="info-title">{{ txField(field) || t('notice') }}</div>
                <div v-if="field.helperText" class="info-text">{{ txField(field, 'helperText') }}</div>
              </div>
              <template v-else>
              <label>
                {{ txField(field) }}
                <span v-if="field.required" class="required-indicator">*</span>
              </label>
              <TutoringAgreementContent v-if="field.agreementSections" :sections="field.agreementSections" :version="field.agreementVersion" :locale="intakeLocale" :agency-slug="agencyInfo?.slug || ''" />
              <div v-else-if="field.helperText" class="helper-text">{{ txField(field, 'helperText') }}</div>
              <div v-if="field.description" class="helper-text muted">{{ tx(field.description) }}</div>
              <input v-address-autocomplete="addressFieldBinding(field, visibleGuardianFields, intakeResponses.guardian, { locale: intakeLocale, publicKey, scopeKey: 'guardian' })"
                v-if="field.type !== 'textarea' && field.type !== 'checkbox' && field.type !== 'select' && field.type !== 'radio' && field.type !== 'date'"
                :type="field.type || 'text'"
                v-model="intakeResponses.guardian[field.key]"
                :required="!!field.required"
                :placeholder="txField(field, 'placeholder') || ''"
                @blur="maybeAutofillGuardianLocation(field)"
              />
              <textarea
                v-else-if="field.type === 'textarea'"
                v-model="intakeResponses.guardian[field.key]"
                :placeholder="txField(field, 'placeholder') || ''"
                rows="3"
              />
              <label v-else-if="field.type === 'checkbox'" class="checkbox-row">
                <input v-model="intakeResponses.guardian[field.key]" type="checkbox" />
                <span>{{ txField(field) }}</span>
              </label>
              <select v-else-if="field.type === 'select'" v-model="intakeResponses.guardian[field.key]" @blur="maybeAutofillGuardianLocation(field)">
                <option value="">{{ t('selectOption') }}</option>
                <option v-for="opt in field.options || []" :key="opt.value || opt.label" :value="opt.value || opt.label">
                  {{ txOption(opt) }}
                </option>
              </select>
              <div v-else-if="field.type === 'radio'" class="radio-group">
                <label v-for="opt in field.options || []" :key="opt.value || opt.label" class="radio-row">
                  <input type="radio" :name="`guardian_${field.key}`" :value="opt.value || opt.label" v-model="intakeResponses.guardian[field.key]" />
                  <span>{{ txOption(opt) }}</span>
                </label>
              </div>
              <input v-else v-model="intakeResponses.guardian[field.key]" type="date" @blur="maybeAutofillGuardianLocation(field)" />
              </template>
            </div>
          </div>
        </div>

        <div v-if="visibleSubmissionFields.length" class="custom-fields">
          <h4>{{ t('oneTimeQuestions') }}</h4>
          <div class="muted" style="margin-bottom: 10px;">
            {{ t('oneTimeQuestionsDesc') }}
          </div>
          <div class="form-grid">
            <div v-for="field in visibleSubmissionFields" :key="field.key" class="form-group" :class="intakeFieldGridSpan(field)">
              <div v-if="field.type === 'info'" class="info-block">
                <div class="info-title">{{ txField(field) || t('notice') }}</div>
                <div v-if="field.helperText" class="info-text">{{ txField(field, 'helperText') }}</div>
              </div>
              <template v-else>
              <label>
                {{ txField(field) }}
                <span v-if="field.required" class="required-indicator">*</span>
              </label>
              <TutoringAgreementContent v-if="field.agreementSections" :sections="field.agreementSections" :version="field.agreementVersion" :locale="intakeLocale" :agency-slug="agencyInfo?.slug || ''" />
              <div v-else-if="field.helperText" class="helper-text">{{ txField(field, 'helperText') }}</div>
              <div v-if="field.description" class="helper-text muted">{{ tx(field.description) }}</div>
              <input v-address-autocomplete="addressFieldBinding(field, visibleSubmissionFields, intakeResponses.submission, { locale: intakeLocale, publicKey, scopeKey: 'submission' })"
                v-if="field.type !== 'textarea' && field.type !== 'checkbox' && field.type !== 'select' && field.type !== 'radio' && field.type !== 'date'"
                :type="field.type || 'text'"
                v-model="intakeResponses.submission[field.key]"
                :required="!!field.required"
                :placeholder="txField(field, 'placeholder') || ''"
              />
              <textarea
                v-else-if="field.type === 'textarea'"
                v-model="intakeResponses.submission[field.key]"
                :placeholder="txField(field, 'placeholder') || ''"
                rows="3"
              />
              <label v-else-if="field.type === 'checkbox'" class="checkbox-row">
                <input v-model="intakeResponses.submission[field.key]" type="checkbox" />
                <span>{{ txField(field) }}</span>
              </label>
              <select v-else-if="field.type === 'select'" v-model="intakeResponses.submission[field.key]">
                <option value="">{{ t('selectOption') }}</option>
                <option v-for="opt in field.options || []" :key="opt.value || opt.label" :value="opt.value || opt.label">
                  {{ txOption(opt) }}
                </option>
              </select>
              <div v-else-if="field.type === 'radio'" class="radio-group">
                <label v-for="opt in field.options || []" :key="opt.value || opt.label" class="radio-row">
                  <input type="radio" :name="`submission_${field.key}`" :value="opt.value || opt.label" v-model="intakeResponses.submission[field.key]" />
                  <span>{{ txOption(opt) }}</span>
                </label>
              </div>
              <input v-else v-model="intakeResponses.submission[field.key]" type="date" />
              </template>
            </div>
          </div>
        </div>

        <div
          v-if="!isCoGuardianInvitee && !isMedicalRecordsRequest && !isJobApplication && !isClientBound && !intakeForSelf"
          class="multi-client-plan-block intake-section"
        >
          <h4 class="df-section-title">{{ t('multiClientPlanTitle') }}</h4>
          <p class="df-section-help multi-client-plan-desc">{{ t('multiClientPlanDesc') }}</p>
          <div class="df-choice-grid">
            <DigitalFormSelectionCard
              :title="t('multiClientPlanOne')"
              :description="tx('Submit information for one child today') || 'Submit information for one child today'"
              icon="🧒"
              :selected="multiClientPlanChoice === 'one'"
              @select="onSelectMultiClientPlan('one')"
            />
            <DigitalFormSelectionCard
              :title="t('multiClientPlanMultiple')"
              :description="tx('Submit for more than one child in this session') || 'Submit for more than one child in this session'"
              icon="👥"
              :selected="multiClientPlanChoice === 'multiple'"
              @select="onSelectMultiClientPlan('multiple')"
            />
          </div>

          <div
            v-if="multiClientConsentDialogOpen"
            class="multi-client-consent-panel"
            role="dialog"
            aria-live="polite"
          >
            <h4>{{ t('multiClientConsentTitle') }}</h4>
            <p>{{ t('multiClientConsentBody') }}</p>
            <ul class="multi-client-consent-bullets">
              <li>{{ t('multiClientConsentBullet1') }}</li>
              <li>{{ t('multiClientConsentBullet2') }}</li>
              <li>{{ t('multiClientConsentBullet3') }}</li>
            </ul>
            <div class="multi-client-consent-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                @click="acceptMultiClientConsent"
              >{{ t('multiClientConsentAccept') }}</button>
              <button
                type="button"
                class="btn btn-outline btn-sm"
                @click="declineMultiClientConsent"
              >{{ t('multiClientConsentDecline') }}</button>
            </div>
          </div>

          <div
            v-if="multiClientConsentDeclined && !multiClientConsentDialogOpen"
            class="multi-client-decline-notice"
            role="status"
            aria-live="polite"
          >
            <p>{{ t('multiClientDeclineNotice') }}</p>
            <button
              type="button"
              class="btn btn-link btn-sm"
              @click="dismissMultiClientDeclineNotice"
            >{{ t('multiClientDeclineDismiss') }}</button>
          </div>

          <div
            v-if="multiClientConsentAccepted && multiClientPlanChoice === 'multiple' && !multiClientConsentDialogOpen"
            class="multi-client-consent-confirmed muted"
            aria-live="polite"
          >
            {{ t('multiClientConsentConfirmed') }}
          </div>
        </div>

        <div v-if="!isMedicalRecordsRequest && !isJobApplication && !isClientBound && !intakeForSelf" class="clients-block intake-section">
          <div class="clients-header">
            <h4>{{ intakeForSelf ? t('client') : t('clients') }}</h4>
          </div>
          <SchoolIntakeChildDetails v-if="usesSchoolChildDetails" :clients="clients" :answers="intakeResponses.clients"
            :fields="schoolDetailFields" :errors="startClientErrors" :locale="intakeLocale" :allow-remove="!isCoGuardianInvitee" :identity-readonly="isCoGuardianInvitee"
            @identity="updateSchoolChildIdentity" @answer="updateSchoolChildAnswer" @remove="removeClient" />
          <template v-else>
          <div v-for="(c, idx) in clients" :key="idx" class="client-card" :class="{ 'client-card-alt': idx % 2 === 1 }">
            <div class="client-card-header">
              <strong>{{ intakeForSelf ? t('yourInformation') : (t('clientN') + ' ' + (idx + 1)) }}</strong>
              <button v-if="clients.length > 1 && !isCoGuardianInvitee" class="btn btn-secondary btn-sm" type="button" @click="removeClient(idx)">{{ t('remove') }}</button>
            </div>
            <div class="form-grid">
                <div v-if="!intakeForSelf" class="form-group form-group--span-4">
                  <label>{{ t('clientFirstName') }}</label>
                  <input
                    :id="`clientFirstName_${idx}`"
                    v-model="c.firstName" :readonly="isCoGuardianInvitee"
                    type="text"
                    :class="{ 'input-error': idx === 0 && !!consentErrors.clientFirstName }"
                  />
                  <div v-if="idx === 0 && consentErrors.clientFirstName" class="error-text">{{ consentErrors.clientFirstName }}</div>
                </div>
                <div v-if="!intakeForSelf" class="form-group form-group--span-4">
                  <label>{{ t('clientLastName') }}</label>
                  <input
                    :id="`clientLastName_${idx}`"
                    v-model="c.lastName" :readonly="isCoGuardianInvitee"
                    type="text"
                    :class="{ 'input-error': idx === 0 && !!consentErrors.clientLastName }"
                  />
                  <div v-if="idx === 0 && consentErrors.clientLastName" class="error-text">{{ consentErrors.clientLastName }}</div>
                </div>
                <div v-else class="form-group">
                  <div class="muted">{{ t('clientNameUsesYours') }}</div>
                </div>
              <div v-if="requiresOrganizationId" class="form-group">
                <label>{{ t('organizationId') }}</label>
              <input id="organizationId" v-model="organizationId" type="number" :class="{ 'input-error': !!consentErrors.organizationId }" />
              <div v-if="consentErrors.organizationId" class="error-text">{{ consentErrors.organizationId }}</div>
              </div>
            </div>

            <div v-if="visibleClientFields(idx).length && !intakeForSelf" class="custom-fields">
              <h4>{{ t('clientQuestions') }}</h4>
              <div class="muted" style="margin-bottom: 10px;">
                {{ t('clientQuestionsDesc') }}
              </div>
              <div class="form-grid">
              <div v-for="field in visibleClientFields(idx)" :key="`${idx}-${field.key}`" class="form-group" :class="intakeFieldGridSpan(field)">
                <div v-if="field.type === 'info'" class="info-block">
                  <div class="info-title">{{ txField(field) || t('notice') }}</div>
                  <div v-if="field.helperText" class="info-text">{{ txField(field, 'helperText') }}</div>
                </div>
                <template v-else>
                <label>
                  {{ txField(field) }}
                  <span v-if="field.required" class="required-indicator">*</span>
                  <button
                    v-if="canCopySameAsMe(field)"
                    type="button"
                    class="intake-same-as-me"
                    @click="applySameAsMeToClient(idx)"
                  >{{ t('sameAsMe') }}</button>
                  <button
                    v-if="canCopySameAsSibling(field, idx)"
                    type="button"
                    class="intake-same-as-me"
                    @click="applySameAsSiblingToClient(idx)"
                  >{{ sameAsSiblingLabel(idx) }}</button>
                </label>
                <TutoringAgreementContent v-if="field.agreementSections" :sections="field.agreementSections" :version="field.agreementVersion" :locale="intakeLocale" :agency-slug="agencyInfo?.slug || ''" />
              <div v-else-if="field.helperText" class="helper-text">{{ txField(field, 'helperText') }}</div>
                <div v-if="field.description" class="helper-text muted">{{ tx(field.description) }}</div>
                <input v-address-autocomplete="addressFieldBinding(field, visibleClientFields(idx), intakeResponses.clients[idx], { locale: intakeLocale, publicKey, scopeKey: `client:${idx}` })"
                  v-if="field.type !== 'textarea' && field.type !== 'checkbox' && field.type !== 'select' && field.type !== 'radio' && field.type !== 'date'"
                  :type="field.type || 'text'"
                  v-model="intakeResponses.clients[idx][field.key]"
                  :required="!!field.required"
                  :placeholder="txField(field, 'placeholder') || ''"
                  @blur="maybeAutofillLocation(idx, field)"
                />
                <textarea
                  v-else-if="field.type === 'textarea'"
                  v-model="intakeResponses.clients[idx][field.key]"
                  :placeholder="txField(field, 'placeholder') || ''"
                  rows="3"
                />
                <label v-else-if="field.type === 'checkbox'" class="checkbox-row">
                  <input v-model="intakeResponses.clients[idx][field.key]" type="checkbox" />
                  <span>{{ txField(field) }}</span>
                </label>
                <select v-else-if="field.type === 'select'" v-model="intakeResponses.clients[idx][field.key]">
                  <option value="">{{ t('selectOption') }}</option>
                  <option v-for="opt in field.options || []" :key="opt.value || opt.label" :value="opt.value || opt.label">
                    {{ txOption(opt) }}
                  </option>
                </select>
                <div v-else-if="field.type === 'radio'" class="radio-group">
                  <label v-for="opt in field.options || []" :key="opt.value || opt.label" class="radio-row">
                    <input type="radio" :name="`client_${idx}_${field.key}`" :value="opt.value || opt.label" v-model="intakeResponses.clients[idx][field.key]" />
                    <span>{{ txOption(opt) }}</span>
                  </label>
                </div>
                <input v-else v-model="intakeResponses.clients[idx][field.key]" type="date" />
                </template>
              </div>
              </div>
            </div>
          </div>

          </template>
          <!--
            The "Add another child" button was previously shown for every
            guardian-led intake, which let parents append sibling profiles even
            when they hadn't declared a multi-client packet up front. That path
            also repeated all of the per-client questions, confused signers,
            and created sibling records before the multi-client signature
            consent was captured. Gate the button on the multi-client plan
            selection + consent so it only appears for parents who explicitly
            opted into packaging multiple children together.
          -->
          <div
            v-if="!isCoGuardianInvitee && !intakeForSelf && multiClientPlanChoice === 'multiple' && multiClientConsentAccepted"
            class="clients-footer"
          >
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              :disabled="multiClientConsentDialogOpen"
              @click="onClickAddClient"
            >{{ t('addAnotherChild') }}</button>
            <div class="muted">{{ t('addAnotherDesc') }}</div>
          </div>
        </div>

        <section v-if="showMatchingPreferences" aria-label="Provider fit preferences">
          <div v-for="(client,idx) in clients" :key="idx">
            <h4 v-if="clients.length>1">{{ [client.firstName || t('clientN'), client.middleName, client.lastName].filter(Boolean).join(' ') }}</h4>
            <ClientMatchingPreferences :model-value="intakeResponses.clients[idx]?.matchingPreferences||{}" :locale="intakeLocale" @update:model-value="ensureClientBag(idx).matchingPreferences=$event" />
          </div>
        </section>
        <div v-if="visibleStandaloneQuestionFields.length" class="field-inputs">
          <h4>{{ t('additionalQuestions') }}</h4>
          <div class="form-grid">
          <div
            v-for="field in visibleStandaloneQuestionFields"
            :key="field.id"
            class="form-group"
            :class="[intakeFieldGridSpan(field), { 'required-missing-glow': isQuestionFieldMissing(field) }]"
            :data-question-key="field.key"
          >
            <div v-if="field.type === 'info'" class="info-block">
              <div class="info-title">{{ txField(field) || t('notice') }}</div>
              <div v-if="field.helperText" class="info-text">{{ txField(field, 'helperText') }}</div>
            </div>
            <template v-else>
              <label>
                {{ txField(field) }}
                <span v-if="field.required" class="required-indicator">*</span>
              </label>
              <TutoringAgreementContent v-if="field.agreementSections" :sections="field.agreementSections" :version="field.agreementVersion" :locale="intakeLocale" :agency-slug="agencyInfo?.slug || ''" />
              <div v-else-if="field.helperText" class="helper-text">{{ txField(field, 'helperText') }}</div>
              <input v-address-autocomplete="addressFieldBinding(field, visibleQuestionFields, questionValues, { locale: intakeLocale, publicKey, scopeKey: 'questions' })"
                v-if="field.type !== 'textarea' && field.type !== 'checkbox' && field.type !== 'select' && field.type !== 'radio' && field.type !== 'date'"
                v-model="questionValues[field.key]"
                type="text"
                :placeholder="txField(field, 'placeholder') || ''"
                :class="{ 'input-error': isQuestionFieldMissing(field) }"
                @blur="maybeAutofillQuestionLocation(field)"
              />
              <textarea
                v-else-if="field.type === 'textarea'"
                v-model="questionValues[field.key]"
                rows="4"
                :placeholder="txField(field, 'placeholder') || ''"
                :class="{ 'input-error': isQuestionFieldMissing(field) }"
              ></textarea>
              <label v-else-if="field.type === 'checkbox'" class="checkbox-row">
                <input v-model="questionValues[field.key]" type="checkbox" :class="{ 'input-error': isQuestionFieldMissing(field) }" />
                <span>{{ txField(field) }}</span>
              </label>
              <select v-else-if="field.type === 'select'" v-model="questionValues[field.key]" :class="{ 'input-error': isQuestionFieldMissing(field) }">
                <option value="">{{ t('selectOption') }}</option>
                <option v-for="opt in field.options || []" :key="opt.value || opt.label" :value="opt.value || opt.label">
                  {{ txOption(opt) }}
                </option>
              </select>
              <div v-else-if="field.type === 'radio'" class="radio-group" :class="{ 'input-error': isQuestionFieldMissing(field) }">
                <label v-for="opt in field.options || []" :key="opt.value || opt.label" class="radio-row" :class="{ 'input-error': isQuestionFieldMissing(field) }">
                  <input type="radio" :name="`q_${field.key}`" :value="opt.value || opt.label" v-model="questionValues[field.key]" />
                  <span>{{ txOption(opt) }}</span>
                </label>
              </div>
              <input v-else v-model="questionValues[field.key]" type="date" :class="{ 'input-error': isQuestionFieldMissing(field) }" />
            </template>
          </div>
          </div>
        </div>

        <div class="consent-box">
          <strong>{{ t('esignDisclosureTitle') }}</strong>
          <p>
            {{ t('esignDisclosureBody') }}
          </p>
        </div>
        <div v-if="!isJobApplication" class="muted" style="margin-top: 8px;">
          {{ t('formIdleClearHint') }}
        </div>

        <div class="actions" :class="{ 'intake-secondary-actions': isOfficeInDepthIntake }">
          <button
            v-if="!isOfficeInDepthIntake"
            class="btn btn-primary"
            type="button"
            :disabled="consentLoading"
            @click="submitConsent"
          >
            {{ consentLoading ? t('saving') : t('iConsentContinue') }}
          </button>
          <button class="btn btn-outline" type="button" @click="cancelEnrollment" :disabled="consentLoading || submitLoading">
            {{ t('cancelDelete') }}
          </button>
          <button class="btn btn-outline" type="button" @click="restartIntake" :disabled="consentLoading || submitLoading">
            {{ t('restart') }}
          </button>
        </div>
        </div>
        <AdaptiveIntakeHelpPanel
          v-if="isOfficeInDepthIntake"
          class="df-desktop-only"
          :blocks="basicsHelpBlocks"
          :aria-label="t('whyWeAsk')"
        />
        </div>
      </div>

        <div v-else-if="step === 2 && isJobApplication" class="step">
        <JobApplicationApplyPages
          page="references"
          :accent-color="jobLandingAccent"
          :agency-name="jobLandingAgencyName"
          :job-title="jobLandingTitle"
          :references="referencesEntries"
          :job-acknowledged="jobDescriptionAcknowledged"
          :release-acknowledged="referenceReleaseAcknowledged"
          :signature-data="signatureData"
          :first-name="guardianFirstName"
          :last-name="guardianLastName"
          :error="stepError"
          :busy="submitLoading"
          @update:jobAcknowledged="jobDescriptionAcknowledged = $event"
          @update:releaseAcknowledged="referenceReleaseAcknowledged = $event"
          @update:signatureData="onSigned($event)"
          @submit="submitJobApplicationPage2"
          @back="step = 1"
        />
        </div>

      <div v-else-if="step === 2" class="step" :class="{ 'intake-interview-page': isOfficeInDepthIntake }" :inert="finalizingPacket" :aria-busy="finalizingPacket">
        <section v-if="isInformationOnlyPublicForm" class="inquiry-review">
          <h2>Review your request</h2>
          <p>{{ guardianDisplayName }} · {{ guardianEmail }}</p>
          <p>Your contact details and preferences will be sent to the practice. This does not confirm an appointment or authorize payment.</p>
        </section>
        <div :class="{ 'ai-layout': isOfficeInDepthIntake, 'ai-layout--help': officeHelpColumnVisible }">
        <div :class="{ 'ai-layout-main': isOfficeInDepthIntake, 'ai-layout-main--full': isOfficeInDepthIntake && !officeHelpColumnVisible }">
        <div v-if="isOfficeInDepthIntake" class="ai-pathway-badge">{{ publicPacketBadge }}</div>
        <h1 v-if="isOfficeInDepthIntake" class="ai-page-title">{{ currentInterviewPageTitle }}</h1>
        <h3 v-else>{{ currentInterviewPageTitle }}</h3>
        <p v-if="isOfficeInDepthIntake && ['questions', 'clinical_questions', 'demographics', 'family_roster'].includes(currentFlowStep?.type)" class="df-section-help office-field-guide">{{ t('officeFieldGuide') }}</p>
        <div v-if="usesSchoolChildDetails" class="school-family-summary" aria-label="Children in this enrollment">
          <div><strong>{{ intakeLocale === 'es' ? 'Niños en esta inscripción' : 'Children in this enrollment' }}</strong>
            <ul><li v-for="(child, i) in sharedSigningRoster" :key="i">{{ child.fullName || `${t('clientN')} ${i + 1}` }} — {{ child.dateOfBirth || (intakeLocale === 'es' ? 'Falta fecha de nacimiento' : 'Date of birth needed') }}</li></ul>
          </div>
          <button type="button" class="btn btn-secondary" @click="openSchoolChildDetails">{{ intakeLocale === 'es' ? 'Editar datos de los niños' : 'Edit children’s details' }}</button>
        </div>
        <section v-if="usesSchoolChildDetails && schoolChildDetailsOpen" class="school-child-editor" aria-label="Edit children’s details">
          <SchoolIntakeChildDetails :clients="clients" :answers="intakeResponses.clients" :fields="schoolDetailFields"
            :errors="startClientErrors" :locale="intakeLocale" :identity-readonly="isCoGuardianInvitee" @identity="updateSchoolChildIdentity" @answer="updateSchoolChildAnswer" />
          <button type="button" class="btn btn-primary" @click="saveSchoolChildDetails">{{ intakeLocale === 'es' ? 'Guardar datos y continuar' : 'Save details & continue' }}</button>
        </section>
        <div v-if="currentChildBanner" class="intake-child-banner" role="status">
          <strong>{{ currentChildBanner }}</strong>
          <p v-if="usesSchoolChildDetails">{{ intakeLocale === 'es' ? 'Responda esta página solo para este niño. Cada niño tiene sus propias respuestas.' : 'Answer this page for this child only. Each child has their own answers.' }}</p>
        </div>
        <p
          v-if="showInterviewPageLead"
          class="ai-page-lead"
        >{{ currentFlowStepHelperText }}</p>
        <LearningEnrollmentQuestions v-if="currentFlowStep?.sourceId==='learning-enrollment'||currentFlowStep?.id==='learning-enrollment'" :model-value="learningForCurrentClient" :provider-id="selectedOfficeProviderIds.length===1?selectedOfficeProviderIds[0]:undefined" @update:model-value="setCurrentLearning($event)" :program="isBridgeEnrollment ? 'bridge' : route.query.program === 'academic-acceleration' ? 'academic-acceleration' : 'tutoring'" :locked-program="isBridgeEnrollment ? 'bridge' : undefined" :allow-bridge="false" :agency-slug="agencyInfo?.slug||referralAgencySlug||''" :full="!isTutoringEnrollment"/>
        <DigitalFormNotice
          v-if="showClinicalSafetyBanner"
          variant="warn"
          title="If you are in immediate danger, call 911"
          body="If you are having thoughts of suicide or feel unsafe, call or text 988. Your care team will also be notified so this is not missed."
        />
        <DigitalFormNotice
          v-if="isCurrentStepPrivateSafety"
          variant="info"
          :title="tx('Private answers')"
          :body="tx('Please complete this page alone when possible. These answers stay private to clinical review and are not shown on shared review screens.')"
        />
        <div v-if="stepError" class="error" role="alert" style="margin-bottom: 10px;">
          {{ missingRequiredQuestionKeys.length ? t('completeRequiredFields') : stepError }}
          <ul v-if="missingQuestionFields.length">
            <li v-for="field in missingQuestionFields" :key="field.key"><button type="button" class="validation-field-link" @click="focusQuestionField(field.key)">{{ txField(field) }}</button></li>
          </ul>
        </div>
        <div v-if="isSharedFamilySigningStep" class="intake-child-banner" role="note">
          <strong>{{ intakeLocale === 'es' ? 'Una firma para estos niños' : 'One signature for these children' }}</strong>
          <ul>
            <li v-for="(child, i) in sharedSigningRoster" :key="i">{{ child.fullName }} — {{ child.dateOfBirth }}</li>
          </ul>
          <button v-if="!multiClientConsentAccepted" type="button" class="btn btn-primary" @click="confirmSharedSigning">
            {{ intakeLocale === 'es' ? 'Acepto firmar para todos los niños indicados' : 'I agree to sign for all children listed' }}
          </button>
          <p>{{ intakeLocale === 'es'
            ? 'Revise este formulario una vez. Su firma y las decisiones de esta página se aplicarán a todos los niños indicados. Cada niño recibirá sus propios documentos. Si necesita decisiones diferentes para un niño, complete inscripciones separadas.'
            : 'Review this form once. Your signature and the choices on this page will apply to all children listed. Each child will receive their own documents. If a child needs different release choices, complete separate enrollments.' }}</p>
        </div>
        <div v-if="!usesSchoolChildDetails || !schoolChildDetailsOpen" :key="flowStepRenderKey" class="intake-flow-step-body">
        <div v-if="currentFlowStep?.type === 'school_roi'" class="school-roi-step">
          <SmartSchoolRoiFlow
            :public-key="publicKey"
            :session-token="sessionToken"
            :roi-context="roiContext"
            :link="link"
            :bound-client="boundClient"
            :prefill="embeddedSmartRoiPrefill"
            :shared-children="isSharedFamilySigningStep ? sharedSigningRoster : []"
            :session-saved-signature="lastSignatureData"
            :saved-capture="embeddedSmartSchoolRoi"
            :locale="intakeLocale"
            mode="embedded"
            @captured="handleEmbeddedSchoolRoiCaptured"
            @invalidated="handleEmbeddedSchoolRoiInvalidated"
          />
        </div>
        <div
          v-if="currentFlowStep?.type === 'smart_disclosure' || currentFlowStep?.type === 'disclosure'"
          class="smart-disclosure-step"
        >
          <SmartDisclosureFlow
            ref="smartDisclosureFlowRef"
            :final-enrollment-step="currentFlowIndex === flowSteps.length - 1"
            :enrollment-submitting="flowAdvancePending || submitLoading"
            :public-key="publicKey"
            :session-token="sessionToken"
            :submission-id="submissionId"
            :disclosure-context="disclosureContext"
            :link="link"
            :bound-client="boundClient"
            :locale="intakeLocale"
            :saved-capture="embeddedSmartDisclosure"
            :session-saved-signature="lastSignatureData"
            mode="embedded"
            @captured="handleEmbeddedDisclosureCaptured"
            @back="goBackPublicPage"
          />
        </div>
        <div
          v-if="isPacketSectionStepType(currentFlowStep?.type)"
          class="packet-section-step"
        >
          <PacketSectionConsentFlow
            ref="packetSectionFlowRef"
            :saving="flowAdvancePending"
            :section-context="packetSectionContextForStep(currentFlowStep)"
            :saved-capture="currentPacketSavedCapture"
            :session-saved-signature="lastSignatureData"
            :locale="intakeLocale"
            @captured="handleEmbeddedPacketSectionCaptured"
            @retry="ensurePacketSectionContext(PACKET_SECTION_STEP_TO_KEY[currentFlowStep?.type])"
          />
        </div>
        <div v-if="currentFlowStep?.type === 'upload'" class="upload-step">
          <p class="muted">{{ (tx(currentFlowStep?.label) || t('upload')).replace(/\s*\((?:optional|opcional)\)\s*$/i, '') }} ({{ currentFlowStep?.required ? t('required') : t('optional') }})</p>
          <div v-if="isUploadPasteEnabled" class="radio-group" style="margin-bottom: 8px;">
            <label class="radio-row">
              <input v-model="coverLetterInputMode" type="radio" value="upload" />
              <span>{{ tx('Upload file') }}</span>
            </label>
            <label class="radio-row">
              <input v-model="coverLetterInputMode" type="radio" value="paste" />
              <span>{{ tx('Paste text') }}</span>
            </label>
          </div>
          <input
            v-if="!isUploadPasteEnabled || coverLetterInputMode === 'upload'"
            ref="uploadStepInputRef"
            type="file"
            :accept="currentFlowStep?.accept || '.pdf,.doc,.docx'"
            :multiple="(currentFlowStep?.maxFiles || 1) > 1"
            @change="onUploadStepFilesChange"
          />
          <textarea
            v-if="isUploadPasteEnabled && coverLetterInputMode === 'paste'"
            v-model="coverLetterPastedText"
            rows="8"
            class="textarea"
            :placeholder="uploadPastePlaceholder"
          />
          <div v-if="uploadStepFiles.length" class="uploaded-files">
            <div v-for="(f, i) in uploadStepFiles" :key="i" class="uploaded-file-row">
              <span>{{ f.name }}</span>
              <button type="button" class="btn btn-secondary btn-xs" @click="removeUploadStepFile(i)">{{ tx('Remove') }}</button>
            </div>
          </div>
        </div>
        <div v-if="currentFlowStep?.type === 'references'" class="references-step">
          <p class="muted">{{ referencesAuthorizationNotice }}</p>
          <div v-for="(refEntry, idx) in referencesEntries" :key="`ref_${idx}`" class="reference-card">
            <h4>{{ t('reference') }} {{ idx + 1 }}</h4>
            <div class="form-grid references-form-grid">
              <div class="form-group form-group--span-12"><label>Name</label><input v-model="refEntry.name" type="text" /></div>
              <div class="form-group form-group--span-12"><label>Relationship / Title</label><input v-model="refEntry.relationship" type="text" /></div>
              <div class="form-group form-group--span-12"><label>Organization</label><input v-model="refEntry.organization" type="text" /></div>
              <div class="form-group form-group--span-12"><label>Phone</label><input v-model="refEntry.phone" type="tel" /></div>
              <div class="form-group form-group--span-12">
                <label>Email<span v-if="!referencesWaived && idx < referencesRequiredCount"> (required)</span></label>
                <input v-model="refEntry.email" type="email" />
              </div>
            </div>
          </div>
          <label v-if="currentFlowStep?.waivable !== false" class="checkbox-row">
            <input v-model="referencesWaived" type="checkbox" />
            <span>{{ t('waiveProfessionalReferences') }}</span>
          </label>
          <div v-if="!referencesWaived" class="reference-consents muted">
            <label class="checkbox-row">
              <input v-model="referencesDigitalFormConsent" type="checkbox" />
              <span>
                I authorize the agency to contact my listed references by phone or through this app, including emailing a short reference questionnaire.
                Even if I provide reference letters, this process helps streamline review and makes it easy for my references to respond.
                I will see which references have completed the process, including whether they completed it by phone with People Operations or online. Their answers and staff contact notes will not be shared with me.
              </span>
            </label>
            <!-- Subject to legal review: final copy must be approved by counsel before production. -->
            <label class="checkbox-row">
              <input v-model="referenceContentWaiverAcknowledged" type="checkbox" />
              <span>
                I understand reference responses are confidential and I waive any right to access the contents of those reference responses,
                subject to applicable law.
              </span>
            </label>
          </div>
        </div>
        <div v-if="currentFlowStep?.type === 'registration'" class="registration-step">
          <p v-if="currentFlowStep?.description" class="muted">{{ tx(currentFlowStep.description) }}</p>

          <!-- Rich event card for locked / single event -->
          <div v-if="hideRegistrationOptionsPicker && currentRegistrationOptions[0]" class="reg-event-card">
            <div class="reg-event-banner">
              <img
                v-if="currentRegistrationOptions[0].imageUrl"
                :src="currentRegistrationOptions[0].imageUrl"
                class="reg-event-img"
                alt="Event image"
              />
              <div v-else class="reg-event-img-placeholder">🎉</div>
            </div>
            <div class="reg-event-body">
              <h4 class="reg-event-title">{{ currentRegistrationOptions[0].label }}</h4>
              <p v-if="currentRegistrationOptions[0].startsAtFormatted" class="reg-event-date">
                📅 {{ currentRegistrationOptions[0].startsAtFormatted }}
                <span v-if="currentRegistrationOptions[0].endsAtFormatted"> – {{ currentRegistrationOptions[0].endsAtFormatted }}</span>
              </p>
              <p v-if="currentRegistrationOptions[0].summaryText" class="reg-event-summary muted">
                {{ tx(currentRegistrationOptions[0].summaryText) }}
              </p>
              <p v-if="currentRegistrationOptions[0].description && !currentRegistrationOptions[0].summaryText" class="reg-event-summary muted">
                {{ tx(currentRegistrationOptions[0].description) }}
              </p>
              <p v-if="currentRegistrationOptions[0].frequencyLabel" class="reg-event-meta">
                🗓 {{ currentRegistrationOptions[0].frequencyLabel }}
              </p>
              <p v-if="currentRegistrationOptions[0].termsSummary" class="reg-event-meta muted">
                {{ currentRegistrationOptions[0].termsSummary }}
              </p>
              <p v-if="currentRegistrationOptions[0].displayCost" class="reg-event-cost">
                💵 Cost: {{ currentRegistrationOptions[0].displayCost }}
              </p>
              <div v-if="currentRegistrationOptions[0].medicaidEligible || currentRegistrationOptions[0].cashEligible" class="reg-event-eligibility">
                <span v-if="currentRegistrationOptions[0].medicaidEligible" class="reg-eligibility-badge">✅ Medicaid eligible</span>
                <span v-if="currentRegistrationOptions[0].cashEligible" class="reg-eligibility-badge">💳 Cash / self-pay</span>
              </div>
              <a v-if="currentRegistrationOptions[0].videoJoinUrl" :href="currentRegistrationOptions[0].videoJoinUrl" target="_blank" rel="noopener" class="reg-event-link">
                📹 Join link
              </a>
              <a v-if="currentRegistrationOptions[0].paymentLinkUrl" :href="currentRegistrationOptions[0].paymentLinkUrl" target="_blank" rel="noopener" class="reg-event-link">
                💳 Payment link
              </a>
            </div>
            <div class="reg-event-confirm-note">
              Confirm your spot below — tap <strong>Continue</strong> to complete your registration.
            </div>
          </div>

          <!-- Multi-option picker -->
          <div v-else-if="currentRegistrationOptions.length" class="registration-options">
            <label v-for="opt in currentRegistrationOptions" :key="opt.id" class="registration-option">
              <input
                v-if="isCurrentRegistrationMulti"
                type="checkbox"
                :checked="isRegistrationOptionSelected(currentFlowStep?.id, opt.id)"
                @change="toggleRegistrationOption(currentFlowStep?.id, opt.id)"
              />
              <input
                v-else
                type="radio"
                :name="`registration_${currentFlowStep?.id}`"
                :checked="isRegistrationOptionSelected(currentFlowStep?.id, opt.id)"
                @change="selectSingleRegistrationOption(currentFlowStep?.id, opt.id)"
              />
              <span>
                <strong>{{ txOption(opt) }}</strong>
                <small v-if="opt.startsAtFormatted" class="muted">📅 {{ opt.startsAtFormatted }}</small>
                <small v-else-if="opt.description" class="muted">{{ tx(opt.description) }}</small>
                <small v-if="opt.videoJoinUrl" class="muted">
                  {{ t('video') }}: <a :href="opt.videoJoinUrl" target="_blank" rel="noopener">{{ t('joinLink') }}</a>
                </small>
                <small v-if="opt.displayCost" class="muted">
                  {{ t('cost') }}: {{ opt.displayCost }}
                </small>
                <small v-if="opt.frequencyLabel" class="muted">
                  {{ tx(opt.frequencyLabel) }}
                </small>
              </span>
            </label>
          </div>

          <div v-else class="muted">No registration options are configured for this step.</div>

          <div v-if="currentRegistrationScheduleBlocks.length" class="registration-schedule-blocks" style="margin-top: 12px;">
            <div v-for="sb in currentRegistrationScheduleBlocks" :key="sb.id" class="registration-schedule-item">
              <strong>{{ sb.label || 'Scheduled Session' }}</strong>
              <small class="muted">{{ formatScheduleBlock(sb) }}</small>
            </div>
          </div>
        </div>

        <div v-if="currentFlowStep?.type === 'guardian_waiver'" class="guardian-waiver-step">
          <PublicIntakeGuardianWaiverStep
            ref="guardianWaiverStepRef"
            :model-value="guardianWaiverBundleRef"
            :section-keys="currentGuardianWaiverSectionKeys"
            :client-labels="guardianWaiverClientLabels"
            :guardian-default-pickup="guardianDefaultPickup"
            :saved-signature-data="lastSignatureData"
            :signer-display-name="guardianDisplayNameForInsurance"
            :event-waiver-context="eventWaiverContext"
            :pulse-emergency="emergencyPulse"
            :validation-errors="guardianWaiverErrors"
            :translations="stringTranslations"
            @signed="onSigned"
          />
        </div>

        <div v-if="currentFlowStep?.type === 'package_selection'" class="package-selection-step">
          <PublicIntakePackageSelectionStep
            ref="packageSelectionStepRef"
            :model-value="intakeResponses.submission.selectedPackageInfo || {}"
            :public-key="publicKey"
            :require-selection="officePackageCatalogEmpty === false"
            :tutoring="isTutoringEnrollment"
            :translations="stringTranslations"
            @update:model-value="(v) => { intakeResponses.submission.selectedPackageInfo = v; }"
            @packages-loaded="onOfficePackagesLoaded"
            @empty-catalog="onOfficePackagesEmpty"
          />
        </div>

        <div v-if="currentFlowStep?.type === 'insurance_info'" class="insurance-step">
          <div v-if="coGuardianInsuranceOnFile" class="notice">
            <p>{{ tx('We have insurance on file already. Those details are private; you do not need to enter them again.') }}</p>
            <label><input v-model="addCoGuardianInsurance" type="checkbox" /> {{ tx('Add my own additional or secondary insurance for review') }}</label>
          </div>
          <PublicIntakeInsurancePaymentStep
            v-if="!useCoGuardianInsuranceOnFile && (isOfficeInDepthIntake || isPaymentOnlyEnrollmentChannel)"
            ref="insurancePaymentStepRef"
            :hide-heading="true"
            :insurance-info="intakeResponses.submission.insuranceInfo || {}"
            :payment-info="intakeResponses.submission.paymentInfo || {}"
            :guardian-email="guardianEmail"
            :step-config="currentFlowStep"
            :selected-package="intakeResponses.submission.selectedPackageInfo?.selectedPackage || null"
            :insurance-on-file="useCoGuardianInsuranceOnFile"
            :payment-collection-available="coGuardianPaymentCollectionAvailable"
            :payment-only="isPaymentOnlyEnrollmentChannel || !!currentFlowStep?.paymentOnly"
            :guardian-name="guardianDisplayNameForInsurance"
            :guardian-relationship="guardianRelationship"
            :guardian-phone="guardianPhone"
            :client-names="insuranceClientNames"
            :intake-for-self="intakeForSelf"
            :agency-name="agencyInfo?.official_name || agencyInfo?.name || ''"
            :legal-first-name="insuranceLegalFirstName"
            :legal-last-name="insuranceLegalLastName"
            :public-key="publicKey"
            :submission-id="submissionId"
            :saved-signature-data="lastSignatureData"
            :insurance-validation-errors="insuranceErrors"
            :payment-cost-display="paymentCostDisplay"
            :translations="stringTranslations"
            @update:insurance-info="(v) => { intakeResponses.submission.insuranceInfo = v; clearInsuranceErrorsOnEdit(v); }"
            @update:payment-info="(v) => { intakeResponses.submission.paymentInfo = v; }"
            @medicaid-change="(isMedicaid) => { if (intakeResponses.submission.insuranceInfo) intakeResponses.submission.insuranceInfo.primaryIsMedicaid = isMedicaid; }"
            @card-saved="onPaymentCardSaved"
            @skip-acknowledged="onPaymentSkipAcknowledged"
          />
          <PublicIntakeInsuranceStep
            v-else-if="!useCoGuardianInsuranceOnFile"
            ref="insuranceStepRef"
            :model-value="intakeResponses.submission.insuranceInfo || {}"
            :step-config="currentFlowStep"
            :guardian-name="guardianDisplayNameForInsurance"
            :guardian-relationship="guardianRelationship"
            :guardian-phone="guardianPhone"
            :client-names="insuranceClientNames"
            :intake-for-self="intakeForSelf"
            :agency-name="agencyInfo?.official_name || agencyInfo?.name || ''"
            :legal-first-name="insuranceLegalFirstName"
            :legal-last-name="insuranceLegalLastName"
            :public-key="publicKey"
            :submission-id="submissionId"
            :saved-signature-data="lastSignatureData"
            :validation-errors="insuranceErrors"
            @update:model-value="(v) => { intakeResponses.submission.insuranceInfo = v; clearInsuranceErrorsOnEdit(v); }"
            @medicaid-change="(isMedicaid) => { if (intakeResponses.submission.insuranceInfo) intakeResponses.submission.insuranceInfo.primaryIsMedicaid = isMedicaid; }"
          />
          <PublicIntakeSchoolPaymentOptions
            v-if="!useCoGuardianInsuranceOnFile && coGuardianPaymentCollectionAvailable && link?.scope_type === 'school' && !isOfficeInDepthIntake && !isPaymentOnlyEnrollmentChannel && (intakeResponses.submission.insuranceInfo?.isSelfPay || intakeResponses.submission.insuranceInfo?.primary?.insurerName) && !shouldSkipPaymentCollectionStep()"
            :public-key="publicKey"
            :submission-id="submissionId"
            :insurance-info="intakeResponses.submission.insuranceInfo || {}"
            :model-value="intakeResponses.submission.paymentInfo || {}"
            @update:model-value="(value) => { intakeResponses.submission.paymentInfo = value; }"
            @card-saved="onPaymentCardSaved"
          />
        </div>

        <div v-if="currentFlowStep?.type === 'payment_collection'" class="payment-step">
          <PublicIntakeResponsibleParty ref="responsiblePartyStepRef" :model-value="intakeResponses.submission.paymentInfo?.responsibleParty || null" :name="guardianDisplayNameForInsurance" :email="guardianEmail" :phone="guardianPhone" @update:model-value="v => { if (!intakeResponses.submission.paymentInfo) intakeResponses.submission.paymentInfo = {}; intakeResponses.submission.paymentInfo.responsibleParty = v; }" />
          <PublicIntakePaymentStep
            :model-value="intakeResponses.submission.paymentInfo || {}"
            :step-config="currentFlowStep"
            :public-key="publicKey"
            :submission-id="submissionId"
            :cost-display="paymentCostDisplay"
            :insurance-info="intakeResponses.submission.insuranceInfo || {}" :billing-email="guardianEmail" :payment-only="isPaymentOnlyEnrollmentChannel" :collection-allowed="!shouldSkipPaymentCollectionStep()"
            @update:model-value="(v) => { intakeResponses.submission.paymentInfo = { ...(intakeResponses.submission.paymentInfo || {}), ...v }; }"
            @card-saved="onPaymentCardSaved"
            @skip-acknowledged="onPaymentSkipAcknowledged"
          />
        </div>

        <div v-if="currentFlowStep?.type === 'communications'" class="communications-step">
          <p class="muted">
            {{ communicationsIntroText }}
          </p>
          <div v-if="canEditIntakeLegal" class="intake-inline-editor">
            <p class="intake-inline-editor-label">Edit communication copy (saved to this organization)</p>
            <label>Email title <input v-model="officeCommsDraft.emailTitle" /></label>
            <label>Email disclosure <textarea v-model="officeCommsDraft.emailDisclosure" rows="3" /></label>
            <label>Email — all communications label <input v-model="officeCommsDraft.emailAllLabel" /></label>
            <label>Email — scheduling only label <input v-model="officeCommsDraft.emailSchedulingOnlyLabel" /></label>
            <label>SMS title <input v-model="officeCommsDraft.smsTitle" /></label>
            <label>SMS disclosure <textarea v-model="officeCommsDraft.smsDisclosure" rows="4" /></label>
            <label>SMS yes label <input v-model="officeCommsDraft.smsYesLabel" /></label>
            <label>Provider texting title <input v-model="officeCommsDraft.providerTitle" /></label>
            <label>Provider texting intro <textarea v-model="officeCommsDraft.providerIntro" rows="3" /></label>
            <label>Provider texting closing <textarea v-model="officeCommsDraft.providerClosing" rows="2" /></label>
            <label>Provider yes label <input v-model="officeCommsDraft.providerYesLabel" /></label>
            <label>Provider no label <input v-model="officeCommsDraft.providerNoLabel" /></label>
            <button type="button" class="df-btn df-btn-secondary" :disabled="officeCommsSaving" @click="saveOfficeCommunicationsCopy">
              {{ officeCommsSaving ? t('saving') : 'Save communication copy' }}
            </button>
            <p v-if="officeCommsSaveStatus" class="muted">{{ officeCommsSaveStatus }}</p>
          </div>

          <p v-if="communicationConsent?.essentialText && !isWorkforceAudience" class="communications-disclosure">
            <strong>{{ intakeLocale === 'es' ? 'Mensajes esenciales: ' : 'Essential messages: ' }}</strong>
            {{ intakeLocale === 'es' ? 'La confirmación de inscripción y los correos de acceso, creación y recuperación de contraseña que solicite son independientes de las actualizaciones opcionales. Sus elecciones no afectan la atención ni el permiso para mensajes de texto. Use las opciones de contacto si el correo automático no es seguro para usted.' : communicationConsent.essentialText }}
          </p>
          <section class="communications-campaign-card">
            <h4>{{ communicationsEmailTitle }} <span class="required-indicator">*</span></h4>
            <component :is="isTutoringEnrollment ? 'details' : 'div'" class="communications-terms">
              <summary v-if="isTutoringEnrollment">{{ tx('Read what each email choice includes') }}</summary>
              <p class="communications-disclosure">{{ communicationsEmailDisclosure }}</p>
            </component>
            <div class="radio-group">
              <label class="radio-row">
                <input type="radio" name="communications_email_preference" value="all" v-model="communications.emailPreference" />
                <span>{{ communicationsEmailAllLabel }}</span>
              </label>
              <label class="radio-row">
                <input type="radio" name="communications_email_preference" value="scheduling_only" v-model="communications.emailPreference" />
                <span>{{ communicationsEmailSchedulingOnlyLabel }}</span>
              </label>
              <label class="radio-row">
                <input type="radio" name="communications_email_preference" value="no" v-model="communications.emailPreference" />
                <span>{{ isWorkforceAudience ? t('no') : (intakeLocale === 'es' ? 'Solo mensajes esenciales — sin actualizaciones opcionales' : 'Essential messages only — no optional updates') }}</span>
              </label>
            </div>
          </section>
          <EnrollmentContactOptions v-if="!isWorkforceAudience" :choices="communications" :es="intakeLocale === 'es'" @change="Object.assign(communications, $event)" />

          <section class="communications-campaign-card">
            <h4>{{ communicationsCombinedText ? tx('Appointment reminders and provider texting') : communicationsSmsTitle }} <span class="required-indicator">*</span></h4>
            <p v-if="isTutoringEnrollment">{{ tx('Texting is optional. You can choose appointment reminders and provider texts, or choose No and still receive tutoring.') }}</p>
            <component :is="isTutoringEnrollment ? 'details' : 'div'" class="communications-terms" :open="communications.smsPreference === 'scheduling_only'">
              <summary v-if="isTutoringEnrollment">{{ tx('Read texting terms and privacy information') }}</summary>
            <p class="communications-disclosure">
              {{ communicationsCombinedText || communicationsSmsDisclosure }}
              {{ tx('Terms:') }} <a :href="platformTermsHref" target="_blank" rel="noopener noreferrer">{{ platformTermsHref }}</a>.
              {{ tx('Privacy:') }} <a :href="platformPrivacyHref" target="_blank" rel="noopener noreferrer">{{ platformPrivacyHref }}</a>.
            </p>
            </component>
            <div class="radio-group">
              <label class="radio-row">
                <input type="radio" name="communications_sms_preference" value="scheduling_only" v-model="communications.smsPreference" />
                <span>{{ communicationsCombinedText ? tx('Yes - I agree to both text services') : communicationsSmsYesLabel }}</span>
              </label>
              <label class="radio-row">
                <input type="radio" name="communications_sms_preference" value="no" v-model="communications.smsPreference" />
                <span>{{ tx('No - Do not text me') }}</span>
              </label>
            </div>
            <section v-if="isSchoolScopedIntake && schoolCommunicationNotice" class="communications-campaign-card school-communication-notice" aria-labelledby="school-communication-notice-title">
              <h4 id="school-communication-notice-title">{{ tx('School communication notice') }}</h4>
              <p class="communications-disclosure">{{ tx(schoolCommunicationNotice) }}</p>
              <p class="muted">{{ tx('Your electronic signature below includes this school notice and your communication choices, even when you choose No texts.') }}</p>
            </section>
            <p class="communications-disclosure">{{ tx('A past appointment confirmation is not a new text subscription. Other adults must make their own choices. You may choose No now and change your preference later.') }}</p>
            <p class="communications-disclosure">{{ communicationsTextActivationNotice }}</p>
            <label v-if="communications.smsPreference === 'scheduling_only' || communications.providerTextingOptIn === 'yes'">{{ tx('Your phone number for these texts') }}
              <input v-model="communications.recipientPhone" type="tel" autocomplete="tel" :placeholder="guardianPhone || '+1…'" />
            </label>
            <p>{{ communicationsSignatureText }}</p>
            <label>{{ tx('Full name for electronic signature') }}<input v-model="communications.signerName" autocomplete="name" maxlength="200" /></label>
            <label class="checkbox-row"><input v-model="communications.signatureAccepted" type="checkbox" />{{ tx('I electronically sign my communication choices, including any No choices.') }}</label>
          </section>

          <section v-if="!communicationsCombinedText && (currentFlowStep?.campaigns?.providerTexting || isOfficeInDepthIntake)" class="communications-campaign-card">
            <h4>{{ communicationsProviderTextingTitle }} <span class="required-indicator">*</span></h4>
            <!-- Custom intro override replaces the default intro paragraph -->
            <p v-if="communicationsProviderTextingIntro" class="communications-disclosure">
              {{ communicationsProviderTextingIntro }}
            </p>
            <template v-else>
              <p class="communications-disclosure">
                {{ tx('If you choose Yes, you consent to receive service-related text messages through PlotTwistHQ from') }}
                {{ communicationsTenantName }} {{ tx('and, when applicable, your provider/care team (for example,') }}
                {{ tx('follow-up, coordination, and service-related responses). Standard SMS is not end-to-end encrypted. Avoid sending sensitive clinical information by text; use the secure portal for private details. These messages relate to your services at') }} {{ communicationsTenantName }}.
              </p>
              <p class="communications-disclosure" style="margin-top: 8px;">
                {{ tx('By selecting') }} <strong>{{ t('yes') }}</strong> {{ tx('and opting in, you understand and agree to the following:') }}
              </p>
              <ol class="communications-provider-terms">
                <li>{{ tx('These messages may be viewed by the care team associated with your provider.') }}</li>
                <li>{{ tx('Your provider and our care team are not available for emergencies, and these messages are not monitored in real time. In case of emergency, call 911.') }}</li>
                <li>{{ tx('Your provider will not receive messages outside of their working hours. All messages are confidentially stored within the platform.') }}</li>
                <li>{{ tx('PlotTwistHQ is not responsible for, nor independently aware of, the content of direct communications between you and your provider.') }}</li>
                <li>{{ tx('You agree not to share confidential third-party information in these messages, and understand that this communication channel does not replace nor constitute clinical care or a therapeutic relationship.') }}</li>
              </ol>
            </template>
            <p class="communications-disclosure" style="margin-top: 8px;">
              {{ communicationsProviderTextingClosing || (tx('Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time. Reply HELP for help. Messages are sent from the agency’s registered texting numbers. Additional terms apply —')) }}
              {{ tx('Terms:') }} <a :href="platformTermsHref" target="_blank" rel="noopener noreferrer">{{ platformTermsHref }}</a>.
              {{ tx('Privacy:') }} <a :href="platformPrivacyHref" target="_blank" rel="noopener noreferrer">{{ platformPrivacyHref }}</a>.
            </p>
            <div class="radio-group">
              <label class="radio-row">
                <input type="radio" name="communications_provider_sms" value="yes" v-model="communications.providerTextingOptIn" />
                <span>{{ communicationsProviderTextingYesLabel }}</span>
              </label>
              <label class="radio-row">
                <input type="radio" name="communications_provider_sms" value="no" v-model="communications.providerTextingOptIn" />
                <span>{{ communicationsProviderTextingNoLabel }}</span>
              </label>
            </div>
            <p class="communications-disclosure communications-opt-out-note" style="margin-top: 10px;">
              <strong>{{ tx('Please note:') }}</strong> {{ tx('Your provider/care team sends these messages through PlotTwistHQ, and you receive/reply to them as standard SMS messages on your phone. If you choose to respond to or initiate a text message with your provider or care team via SMS, you acknowledge and agree that the same terms and conditions outlined above apply to that exchange. Additional terms are always available at') }}
              <a :href="platformTermsHref" target="_blank" rel="noopener noreferrer">{{ platformTermsHref }}</a> {{ tx('and') }}
              <a :href="platformPrivacyHref" target="_blank" rel="noopener noreferrer">{{ platformPrivacyHref }}</a>.
            </p>
          </section>


          <section v-if="currentFlowStep?.campaigns?.programUpdates" class="communications-campaign-card">
            <h4>{{ communicationsProgramUpdatesTitle }} <span class="required-indicator">*</span></h4>
            <p class="communications-disclosure">
              <template v-if="communicationsProgramUpdatesDisclosure">{{ communicationsProgramUpdatesDisclosure }}</template>
              <template v-else>{{ tx('If you choose Yes,') }} {{ communicationsTenantName }} {{ tx('may send optional SMS updates through PlotTwistHQ about this agency\'s programs and services (for example, openings, enrollment options, and availability). Marketing consent is optional and is not a condition of receiving services. This choice covers only this agency’s own programs, not third-party or affiliate marketing. Message frequency varies. Message and data rates may apply. Reply STOP to unsubscribe. Reply HELP for help.') }}</template>
              {{ tx('Terms:') }} <a :href="platformTermsHref" target="_blank" rel="noopener noreferrer">{{ platformTermsHref }}</a>.
              {{ tx('Privacy:') }} <a :href="platformPrivacyHref" target="_blank" rel="noopener noreferrer">{{ platformPrivacyHref }}</a>.
            </p>
            <div class="radio-group">
              <label class="radio-row">
                <input type="radio" name="communications_program_sms" value="yes" v-model="communications.programUpdatesOptIn" />
                <span>{{ communicationsProgramUpdatesYesLabel }}</span>
              </label>
              <label class="radio-row">
                <input type="radio" name="communications_program_sms" value="no" v-model="communications.programUpdatesOptIn" />
                <span>{{ communicationsProgramUpdatesNoLabel }}</span>
              </label>
            </div>
          </section>

          <section v-if="currentFlowStep?.campaigns?.internalWorkforce" class="communications-campaign-card">
            <h4>{{ communicationsWorkforceTitle }} <span class="required-indicator">*</span></h4>
            <p class="communications-disclosure">
              <template v-if="communicationsWorkforceDisclosure">{{ communicationsWorkforceDisclosure }}</template>
              <template v-else>{{ tx('By opting in, you agree to receive SMS/text messages from') }} {{ communicationsTenantName }} {{ tx('through PlotTwistHQ for operational notifications and reminders, internal announcements, and optional polls/voting related to your participation on the platform. Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time. Reply HELP for help. Support: 833-756-8894 ext. 701 | hq@plottwistco.com.') }}</template>
              {{ tx('Terms:') }} <a :href="platformTermsHref" target="_blank" rel="noopener noreferrer">{{ platformTermsHref }}</a>.
              {{ tx('Privacy:') }} <a :href="platformPrivacyHref" target="_blank" rel="noopener noreferrer">{{ platformPrivacyHref }}</a>.
            </p>
            <div class="radio-group">
              <label class="radio-row">
                <input type="radio" name="communications_workforce_sms" value="yes" v-model="communications.internalWorkforceOptIn" />
                <span>{{ communicationsWorkforceYesLabel }}</span>
              </label>
              <label class="radio-row">
                <input type="radio" name="communications_workforce_sms" value="no" v-model="communications.internalWorkforceOptIn" />
                <span>{{ communicationsWorkforceNoLabel }}</span>
              </label>
            </div>
          </section>
        </div>

        <div v-if="currentFlowStep?.type === 'reminder_contacts'" class="reminder-contacts-step">
          <p v-if="!showInterviewPageLead" class="muted">{{ tx(currentFlowStep?.helperText) || tx('Add or confirm the people who should receive scheduling reminders.') }}</p>
          <article
            v-for="contact in reminderContacts"
            :key="contact.id"
            class="reminder-contact-card"
            :class="{ 'is-included': contact.included }"
          >
            <div class="reminder-contact-head">
              <div>
                <strong>{{ tx(contact.label) }}</strong>
                <p class="muted">{{ tx(contact.source) }} · {{ contact.name || tx('not added yet') }}</p>
              </div>
              <label class="reminder-include">
                <input type="checkbox" v-model="contact.included" />
                {{ contact.included ? tx('Included') : tx('Not included') }}
              </label>
            </div>
            <div class="reminder-contact-fields">
              <label>{{ tx('Name') }} <input v-model="contact.name" autocomplete="name" /></label>
              <label>{{ tx('Relationship') }} <input :value="tx(contact.relationship)" @input="contact.relationship = $event.target.value" autocomplete="off" /></label>
              <label>{{ tx('Email') }} <input v-model="contact.email" type="email" autocomplete="email" /></label>
              <label>{{ tx('Phone') }} <input v-model="contact.phone" type="tel" autocomplete="tel" /></label>
            </div>
            <button
              v-if="contact.role === 'other'"
              type="button"
              class="df-btn df-btn-secondary"
              @click="removeReminderContact(contact.id)"
            >{{ tx('Remove') }}</button>
          </article>
          <button type="button" class="df-btn df-btn-secondary" @click="addReminderContact">
            {{ tx('Add someone else') }}
          </button>
        </div>

        <div v-if="allowsFullProviderChoice && currentFlowStep?.type === 'provider_match'" class="provider-match-step">
          <div v-if="providerMatchOnClinicalHold" class="clinical-review-hold">
            <DigitalFormNotice
              variant="warn"
              :title="tx('Clinical review before provider matching')"
              :body="tx('Based on answers in this enrollment, a clinician will review your information before matching you with a provider. You can continue — no provider selection is needed right now.')"
            />
          </div>
          <template v-else>
            <div class="enrollment-provider-preferences">
              <p>{{ tx('Tell us how you would like to meet and any provider preferences. Open providers appear first, followed by providers accepting waitlist requests. These preferences are optional.') }}</p>
              <label for="enrollment-provider-format">{{ tx('Appointment format') }}</label>
              <select id="enrollment-provider-format" :value="enrollmentModality" @change="changeEnrollmentModality($event.target.value)">
                <option value="ALL">{{ tx('Either virtual or in person') }}</option>
                <option v-for="format in enrollmentModalityOptions" :key="format" :value="format">{{ tx(format === 'VIRTUAL' ? 'Virtual' : 'In person') }}</option>
              </select>
              <label v-if="enrollmentModality !== 'VIRTUAL'" for="enrollment-service-location">{{ tx('Where would you like in-person services?') }}</label>
              <select v-if="enrollmentModality !== 'VIRTUAL'" id="enrollment-service-location" v-model="intakeResponses.submission.preferred_service_location">
                <option value="">{{ tx('Select a location…') }}</option>
                <option>Colorado Springs</option><option>Denver</option><option value="Either location">{{ tx('Either location') }}</option><option value="Other location">{{ tx('Other location') }}</option><option value="Not yet decided">{{ tx('Not yet decided') }}</option>
              </select>
              <template v-if="link?.master_channel !== 'tutoring'">
                <label for="enrollment-therapist-gender">{{ tx('Therapist gender preference (optional)') }}</label>
                <select id="enrollment-therapist-gender" v-model="enrollmentTherapistGender">
                  <option value="">{{ tx('No preference') }}</option><option value="female">{{ tx('Female / woman') }}</option><option value="male">{{ tx('Male / man') }}</option><option value="nonbinary">{{ tx('Nonbinary') }}</option>
                </select>
                <p>{{ tx('If selected, only providers matching this preference can be considered. No preference includes all provider genders.') }}</p>
              </template>
              <p v-if="officeProvidersLoading" role="status">{{ tx('Checking Open and Waitlist providers…') }}</p>
              <p v-if="officeProvidersError" role="alert">{{ tx(officeProvidersError) }} <button type="button" @click="loadOfficeIntakeProviders">{{ tx('Try again') }}</button></p>
              <fieldset class="enrollment-scheduling-preferences">
                <legend>{{ tx('When could you meet? (optional)') }}</legend>
                <p>{{ tx('Your provider and support team can use these preferences when an opening becomes available. They do not reserve an appointment.') }}</p>
                <div class="enrollment-preference-options" role="group" :aria-label="tx('Preferred days')">
                  <label v-for="day in enrollmentWeekdays" :key="day"><input v-model="enrollmentPreferredDays" type="checkbox" :value="day" /> {{ tx(day) }}</label>
                </div>
                <div class="enrollment-preference-options" role="group" :aria-label="tx('Preferred times')">
                  <label v-for="time in enrollmentTimeWindows" :key="time"><input v-model="enrollmentPreferredTimes" type="checkbox" :value="time" /> {{ tx(time) }}</label>
                </div>
                <label for="enrollment-preference-timezone">{{ tx('Time zone') }}</label>
                <input id="enrollment-preference-timezone" v-model="enrollmentPreferenceTimeZone" maxlength="100" :placeholder="tx('For example, America/Denver')" />
                <label for="enrollment-scheduling-notes">{{ tx('Anything else about your availability?') }}</label>
                <textarea id="enrollment-scheduling-notes" v-model="intakeResponses.submission.preferred_scheduling_notes" maxlength="1000" rows="2" :placeholder="tx('For example, Tuesdays after 4 PM or Thursday mornings.')" />
              </fieldset>
              <template v-if="!providerChoicesVisible && !officeProvidersLoading && !officeProvidersError && link?.master_channel!=='tutoring'">
                <div v-for="(client,idx) in clients" :key="idx">
                  <h4 v-if="clients.length>1">{{ [client.firstName || t('clientN'), client.middleName, client.lastName].filter(Boolean).join(' ') }}</h4>
                  <ClientMatchingPreferences :model-value="intakeResponses.clients[idx]?.matchingPreferences||{}" :allowed-options="matchingPreferenceOptions" :locale="intakeLocale" @update:model-value="ensureClientBag(idx).matchingPreferences=$event" />
                </div>
              </template>
              <button v-if="!providerChoicesVisible" class="btn btn-primary" type="button" :disabled="officeProvidersLoading || !!officeProvidersError" @click="providerChoicesVisible=true">{{ tx('Show matching providers') }}</button>
              <button v-else class="btn btn-secondary" type="button" @click="providerChoicesVisible=false">{{ tx('Adjust matching preferences') }}</button>
              <button v-if="!providerChoicesVisible" class="btn btn-secondary" type="button" @click="skipEnrollmentProvider">{{ tx('Skip provider choice — let the care team help') }}</button>
            </div>
            <ChooseProviderDirectory
              v-if="providerChoicesVisible"
              mode="intake"
              :title="isTutoringEnrollment ? tx('Choose a tutor (optional)') : tx('Choose a provider (optional)')"
              :lead="isTutoringEnrollment ? tx('Choose a tutor you would like to work with, or let our team help. We will confirm fit, availability, and price with you.') : tx('Selecting a provider does not guarantee placement. Our support team or a care coordinator will contact you to confirm availability and coordinate care.')"
              :preference-disclaimer="isTutoringEnrollment ? '' : undefined"
              :show-header="true"
              :providers="matchingOfficeProviders"
              :loading="officeProvidersLoading"
              :agency-slug="referralAgencySlug || agencyInfo?.portal_url || agencyInfo?.slug || ''"
              :service-type="link?.master_channel==='tutoring'?'tutoring':'counseling'"
              :modality="enrollmentModality"
              :selected-ids="selectedOfficeProviderIds"
              @update:selected-ids="setSelectedOfficeProviderIds"
              @skip="skipEnrollmentProvider"
            />
            <div v-if="isTutoringEnrollment && providerChoicesVisible && officeProvidersLoaded && !officeProvidersLoading && !officeProvidersError && !officeProviders.length && !broadenLearningTutorSearch" class="notice">
              <p>{{ tx('Try other subjects and formats while keeping the learner’s grade and program. Your learning goals stay saved.') }}</p>
              <button type="button" class="btn btn-secondary" @click="broadenTutorPreferences">{{ tx('Check other subjects and formats') }}</button>
            </div>
            <p v-if="selectedEnrollmentProvider && enrollmentProviderStatus(selectedEnrollmentProvider,enrollmentModality)==='waitlist'" role="status">{{ txFmt('Your enrollment requests {name}’s waitlist. No appointment or start date is confirmed; the care team will follow up.', { name: selectedEnrollmentProvider.name }) }}</p>
            <p v-if="providerSelectionNotice" role="status">{{ tx(providerSelectionNotice) }}</p>
            <p v-if="providerHoldChangeError" role="alert">{{ tx(providerHoldChangeError) }}</p>
            <PublicProviderSlotPicker v-if="providerChoicesVisible && selectedOfficeProviderIds.length === 1 && selectedEnrollmentProvider && enrollmentProviderStatus(selectedEnrollmentProvider,enrollmentModality)==='accepting' && !hasBridgeLearning()" :agency-slug="referralAgencySlug || agencyInfo?.portal_url || agencyInfo?.slug || ''" :provider-id="Number(selectedOfficeProviderIds[0])" :fixed-format="selectedProviderSlotFormat" :time-zone="enrollmentPreferenceTimeZone" :care-type="serviceSubject==='couple'?'COUPLES':serviceSubject==='family'?'FAMILY':'INDIVIDUAL'" :service-type="link?.master_channel==='tutoring'?'tutoring':'counseling'" @hold="saveOpeningPreference" />
          </template>
        </div>

        <div v-if="currentFlowStep?.type === 'family_roster'" class="family-roster-step intake-interview-page">
          <p v-if="!showInterviewPageLead" class="df-section-help">
            {{ t('rosterLead') }}
          </p>
          <div
            v-for="(member, idx) in familyRosterMembers"
            :key="'fr-' + idx"
            class="family-roster-card"
          >
            <div class="family-roster-card-head">
              <strong>{{ t('rosterMember') }} {{ idx + 1 }}</strong>
              <button
                v-if="familyRosterMembers.length > 1"
                type="button"
                class="btn btn-outline btn-sm"
                @click="removeFamilyRosterMember(idx)"
              >{{ t('rosterRemove') }}</button>
            </div>
            <div class="demographics-grid">
              <div class="form-group">
                <label>{{ t('rosterFirst') }} <span class="required-indicator">*</span></label>
                <input v-model="member.firstName" type="text" />
              </div>
              <div class="form-group">
                <label>{{ t('rosterLast') }} <span class="required-indicator">*</span></label>
                <input v-model="member.lastName" type="text" />
              </div>
              <div class="form-group">
                <label>{{ t('rosterPreferred') }} <span class="optional-indicator">{{ t('optional') }}</span></label>
                <input v-model="member.preferredName" type="text" />
              </div>
              <div class="form-group">
                <label>{{ t('dateOfBirth') }} <span class="required-indicator">*</span></label>
                <BirthDateInput v-model="member.dateOfBirth" />
              </div>
              <div class="form-group">
                <label>{{ t('rosterSex') }} <span class="optional-indicator">{{ t('optional') }}</span></label>
                <select v-model="member.sex">
                  <option value="">{{ t('rosterSelect') }}</option>
                  <option value="female">{{ t('rosterFemale') }}</option>
                  <option value="male">{{ t('rosterMale') }}</option>
                </select>
              </div>
              <div class="form-group">
                <label>{{ t('rosterRelationship') }} <span class="optional-indicator">{{ t('optional') }}</span></label>
                <input v-model="member.relationshipToPrimary" type="text" />
              </div>
              <div class="form-group">
                <label>{{ t('rosterHousehold') }} <span class="optional-indicator">{{ t('optional') }}</span></label>
                <select v-model="member.livesInHousehold">
                  <option value="">{{ t('rosterSelect') }}</option>
                  <option value="yes">{{ t('rosterYes') }}</option>
                  <option value="no">{{ t('rosterNo') }}</option>
                </select>
              </div>
              <div class="form-group">
                <label>{{ t('rosterParticipation') }} <span class="optional-indicator">{{ t('optional') }}</span></label>
                <select v-model="member.participation">
                  <option value="expected_regular">{{ t('rosterRegular') }}</option>
                  <option value="may_participate">{{ t('rosterMay') }}</option>
                  <option value="not_participating">{{ t('rosterNot') }}</option>
                </select>
              </div>
            </div>
          </div>
          <button type="button" class="btn btn-outline" @click="addFamilyRosterMember">
            {{ t('rosterAdd') }}
          </button>
        </div>

        <!-- Demographics step -->
        <div v-if="currentFlowStep?.type === 'demographics'" class="demographics-step">
          <p class="muted" style="margin-bottom: 16px;">
            {{ tx('Please fill in the following information so we can keep your records up to date.') }}
          </p>
          <div class="demographics-grid">
            <div v-if="currentFlowStep.showDob" class="form-group">
              <label>{{ tx('Date of Birth') }} <span class="required-indicator">*</span></label>
              <BirthDateInput
                v-model="demographicsData.dob"
                :invalid="!!demographicsErrors.dob"
              />
              <span v-if="demographicsErrors.dob" class="field-error">{{ tx('Required') }}</span>
            </div>
            <div v-if="currentFlowStep.showGender" class="form-group">
              <label>{{ tx('Sex') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span></label>
              <div class="intake-sex-row">
                <select v-model="demographicsData.gender">
                  <option value="">{{ tx('Select…') }}</option>
                  <option value="male">{{ tx('Male') }}</option>
                  <option value="female">{{ tx('Female') }}</option>
                </select>
                <button type="button" class="intake-sex-plus" :aria-expanded="demographicsPlusOpen" @click="demographicsPlusOpen = !demographicsPlusOpen">+ {{ tx('Add how you would like to be addressed') }}</button>
              </div>
              <input
                v-if="demographicsPlusOpen"
                v-model="demographicsData.preferredCalled"
                type="text"
                class="intake-sex-plus-input"
                :placeholder="tx('If you want to be called something different, write it here')"
              />
            </div>
            <div v-if="currentFlowStep.showEthnicity" class="form-group">
              <label>{{ tx('Race / Ethnicity') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span></label>
              <select v-model="demographicsData.ethnicity">
                <option value="">{{ tx('Prefer not to say') }}</option>
                <option value="american_indian">{{ tx('American Indian or Alaska Native') }}</option>
                <option value="asian">{{ tx('Asian') }}</option>
                <option value="black">{{ tx('Black or African American') }}</option>
                <option value="hispanic">{{ tx('Hispanic or Latino') }}</option>
                <option value="nhpi">{{ tx('Native Hawaiian or Other Pacific Islander') }}</option>
                <option value="white">{{ tx('White') }}</option>
                <option value="two_or_more">{{ tx('Two or more races') }}</option>
                <option value="other">{{ tx('Other / self-describe') }}</option>
              </select>
            </div>
            <div v-if="currentFlowStep.showPreferredLanguage" class="form-group">
              <label>{{ tx('Preferred Language') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span></label>
              <select v-model="demographicsData.preferredLanguage">
                <option value="">{{ tx('Select…') }}</option>
                <option value="english">{{ tx('English') }}</option>
                <option value="spanish">{{ tx('Spanish') }}</option>
                <option value="french">{{ tx('French') }}</option>
                <option value="mandarin">{{ tx('Mandarin') }}</option>
                <option value="arabic">{{ tx('Arabic') }}</option>
                <option value="other">{{ tx('Other') }}</option>
              </select>
            </div>
            <template v-if="currentFlowStep.showAddress">
              <div class="form-group" style="grid-column: 1 / -1;">
                <label>
                  {{ tx('Street Address') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span>
                  <button
                    v-if="canCopySameAsMe({ key: 'address_street' })"
                    type="button"
                    class="intake-same-as-me"
                    @click="applySameAsMeToDemographics"
                  >{{ t('sameAsMe') }}</button>
                </label>
                <input v-address-autocomplete="{ model: demographicsData, fields: { street: 'addressStreet', city: 'addressCity', state: 'addressState', postalCode: 'addressZip' }, locale: intakeLocale, publicKey, scopeKey: currentFlowIndex }" type="text" v-model="demographicsData.addressStreet" placeholder="123 Main St" />
              </div>
              <div class="form-group">
                <label>{{ tx('Apt / Unit (optional)') }}</label>
                <input type="text" v-model="demographicsData.addressApt" placeholder="Apt 4B" />
              </div>
              <div class="form-group">
                <label>{{ tx('Zip Code') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span></label>
                <input
                  type="text"
                  v-model="demographicsData.addressZip"
                  placeholder="80903"
                  maxlength="10"
                  @blur="autofillDemographicsLocation"
                />
              </div>
              <div class="form-group">
                <label>{{ tx('City') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span></label>
                <input type="text" v-model="demographicsData.addressCity" placeholder="Colorado Springs" />
              </div>
              <div class="form-group">
                <label>{{ tx('State') }} <span v-if="isOfficeInDepthIntake" class="optional-indicator">{{ t('optional') }}</span></label>
                <input type="text" v-model="demographicsData.addressState" placeholder="CO" maxlength="2" style="max-width: 80px;" />
              </div>
            </template>
          </div>
        </div>

        <!-- Paged interview questions — one intake_steps questions page at a time -->
        <p v-if="isBridgeEnrollment && ['packet_informed_group_consent','packet_policy_services','packet_hipaa_notice','smart_disclosure'].includes(currentFlowStep?.type)" class="df-notice" role="note">{{ intakeLocale === 'es' ? 'Inscripción de Terapia + Tutoría (Bridge). A continuación se presenta el acuerdo publicado por su agencia para los servicios clínicos. El acuerdo de tutoría y los permisos educativos se presentan por separado.' : 'Therapy + Tutoring (Bridge) enrollment. The following is your agency’s published agreement for clinical services. The tutoring agreement and educational permissions are presented separately.' }}</p>
        <div v-if="currentFlowStep?.type === 'questions' && !isCurrentQuestionnairePage" class="questions-step intake-interview-page">
          <p v-if="visibleQuestionFields.some(requiresOriginalInstrumentLanguage)" class="df-field-help instrument-language-notice" role="note">{{ tx('Some standardized screening questions on this page are currently available in English only. Please contact the care team for language assistance. Required questions still need a response.') }}</p>
          <div class="form-grid">
            <template v-for="(row, idx) in currentQuestionRows" :key="row.field?.key || `sec_${idx}`">
              <h4 v-if="row.section" class="df-section-kicker form-group form-group--span-12">{{ interpolateChildTokens(tx(row.section === 'Peers' ? 'Friends and getting along with others' : row.section)) }}</h4>
              <div
                v-else-if="row.field"
                class="form-group"
                :class="[intakeFieldGridSpan(row.field), { 'required-missing-glow': isQuestionFieldMissing(row.field), 'question-soft-skip': isQuestionFieldSoftSkip(row.field) }]"
                :data-question-key="row.field.key"
              >
                <div v-if="canCopySameAsMe(row.field) || canCopySameAsSibling(row.field, currentFlowStep?.clientIndex)" class="intake-same-as-actions">
                  <button
                    v-if="canCopySameAsMe(row.field)"
                    type="button"
                    class="intake-same-as-me"
                    @click="applySameAsMeToQuestions"
                  >{{ t('sameAsMe') }}</button>
                  <button
                    v-if="canCopySameAsSibling(row.field, currentFlowStep?.clientIndex)"
                    type="button"
                    class="intake-same-as-me"
                    @click="applySameAsSiblingToQuestions"
                  >{{ sameAsSiblingLabel(currentFlowStep?.clientIndex) }}</button>
                </div>
                <IntakeQuestionField
                  :agency-slug="agencyInfo?.slug || ''"
                  :field="row.field"
                  :locale="intakeLocale"
                  :address-autocomplete="addressFieldBinding(row.field, visibleQuestionFields, questionValues, { locale: intakeLocale, publicKey, scopeKey: currentFlowIndex })"
                  :model-value="questionValues[row.field.key]"
                  :label="txField(row.field)"
                  :help="txField(row.field, 'helperText')"
                  :placeholder="txField(row.field, 'placeholder')"
                  :options="translatedQuestionOptions(row.field)"
                  :preserve-original-copy="requiresOriginalInstrumentLanguage(row.field)"
                  :required="isOfficeInDepthIntake ? isOfficeRequiredQuestionField(row.field) : (isOfficeHardRequiredField(row.field) || !!row.field.required)"
                  :show-optional="isOfficeInDepthIntake"
                  :error="isQuestionFieldMissing(row.field)"
                  name-prefix="q_"
                  @update:model-value="(v) => onInterviewFieldUpdate(row.field, v)"
                  @blur="maybeAutofillQuestionLocation(row.field)"
                  @deny-all="applyDenyAllField"
                />
                <div v-if="isSexField(row.field)" class="intake-sex-plus-wrap">
                  <button
                    type="button"
                    class="intake-sex-plus"
                    :aria-expanded="!!sexPlusOpen[plusKeyForSexField(row.field)]"
                    :aria-label="tx('Add how you would like to be addressed')"
                    @click="toggleSexPlus(plusKeyForSexField(row.field))"
                  >+ {{ tx('Add how you would like to be addressed') }}</button>
                  <input
                    v-if="sexPlusOpen[plusKeyForSexField(row.field)]"
                    v-model="questionValues[plusKeyForSexField(row.field)]"
                    type="text"
                    class="intake-sex-plus-input"
                    :placeholder="tx('If you want to be called something different, write it here')"
                  />
                </div>
              </div>
            </template>
          </div>
        </div>

        <div v-if="isCurrentQuestionnairePage" class="clinical-questions-step intake-interview-page">
          <p v-if="!clinicalFieldGroups.length" class="muted" style="margin-bottom: 16px;">
            {{ tx('Based on what you already shared, no additional questionnaires are recommended. You can continue.') }}
          </p>
          <p v-else class="muted" style="margin-bottom: 16px; font-size: 13px;">
            {{ tx('These short screens are recommended from what you already shared. They are optional — skip any you would rather not complete.') }}
          </p>
          <div
            v-for="(group, gIdx) in clinicalFieldGroups"
            :key="group.instrument || ('cg_' + gIdx)"
            class="clinical-field-group"
            :class="{ 'clinical-field-group--shared': !!group.sharedHelper, 'clinical-instrument-card': !!group.meta }"
          >
            <div v-if="group.meta" class="clinical-instrument-head">
              <div>
                <span class="clinical-instrument-kicker">{{ tx('Recommended') }}</span>
                <h3 class="clinical-instrument-title">{{ tx(group.meta.title) }} — {{ tx(group.meta.subtitle) }}</h3>
                <p v-if="group.sharedHelper" class="clinical-group-header">{{ group.fields.some(requiresOriginalInstrumentLanguage) ? group.sharedHelper : tx(group.sharedHelper) }}</p>
              </div>
              <button
                v-if="isOfficeInDepthIntake"
                type="button"
                class="df-btn df-btn-secondary btn-sm"
                @click="skipOfficeInstrument(group.instrument)"
              >{{ tx('Skip for now') }}</button>
            </div>
            <div v-else-if="group.sharedHelper" class="clinical-group-header">
              {{ group.fields.some(requiresOriginalInstrumentLanguage) ? group.sharedHelper : tx(group.sharedHelper) }}
            </div>
            <p v-if="group.fields.some(requiresOriginalInstrumentLanguage)" class="df-field-help" role="note">{{ tx('This standardized questionnaire is currently available in English only. Please contact the care team for language assistance. You may skip optional questionnaires; required questions still need a response.') }}</p>
            <div
              v-for="field in group.fields"
              :key="field.key || field.id"
              class="question-field-row"
              :ref="el => setClinicalFieldRef(field.key || field.id, el)"
            >
              <IntakeQuestionField
                  :agency-slug="agencyInfo?.slug || ''"
                :field="field"
                :model-value="activeClinicalResponses[field.key]"
                :label="txField(field)"
                :help="group.sharedHelper ? '' : txField(field, 'helperText')"
                :options="translatedQuestionOptions(field)"
                :preserve-original-copy="requiresOriginalInstrumentLanguage(field)"
                :required="isOfficeInDepthIntake && isOfficeRequiredQuestionField(field)"
                :show-optional="isOfficeInDepthIntake"
                :error="false"
                name-prefix="cq_"
                @update:model-value="(v) => { activeClinicalResponses[field.key] = v; }"
              />
            </div>
          </div>
        </div>

        <section v-if="currentFlowStep?.type === 'school_review'" class="child-review-step intake-interview-page" aria-label="Enrollment review">
          <p>{{ intakeLocale === 'es' ? 'Revise sus datos antes de enviar la inscripción.' : 'Review your information before submitting enrollment.' }}</p>
          <p>{{ guardianDisplayName }} · {{ guardianEmail }}</p>
          <article v-for="(child, index) in clients" :key="index" class="child-review-card">
            <h4>{{ childDisplayName(index) }}</h4>
            <p>{{ formatDateForDisplay(intakeResponses.clients?.[index]?.child_dob || child.dateOfBirth || child.dob) }}</p>
            <p>{{ pscReviewStatus(intakeResponses.clients?.[index], intakeLocale) }}</p>
            <button type="button" class="btn btn-outline btn-sm" @click="editSchoolReviewChild(index)">{{ intakeLocale === 'es' ? 'Revisar respuestas' : 'Review answers' }}</button>
          </article>
          <p>{{ intakeLocale === 'es' ? 'Use Anterior para revisar sus preferencias de comunicación y documentos firmados.' : 'Use Previous to review your communication preferences and signed documents.' }}</p>
        </section>

        <div v-if="currentFlowStep?.type === 'child_review'" class="child-review-step intake-interview-page">
          <div class="child-review-card">
            <h4>{{ currentChildReviewName }}</h4>
            <dl class="child-review-summary">
              <div v-for="row in currentChildReviewRows" :key="row.label">
                <dt>{{ tx(row.label) }}</dt>
                <dd>{{ row.value }}</dd>
              </div>
            </dl>
            <button class="btn btn-outline btn-sm" type="button" @click="editCurrentChildIntake">
              {{ txFmt('Edit {name}', { name: currentChildReviewName }) }}
            </button>
          </div>
          <div v-if="!isCoGuardianInvitee" class="child-review-add">
            <p class="df-section-help">{{ tx('Are you signing up another dependent?') }}</p>
            <div
              v-if="reviewAddConsentOpen"
              class="multi-client-consent-panel"
              role="dialog"
            >
              <h4>{{ t('multiClientConsentTitle') }}</h4>
              <p>{{ t('multiClientConsentBody') }}</p>
              <ul class="multi-client-consent-bullets">
                <li>{{ t('multiClientConsentBullet1') }}</li>
                <li>{{ t('multiClientConsentBullet2') }}</li>
                <li>{{ t('multiClientConsentBullet3') }}</li>
              </ul>
              <div class="multi-client-consent-actions">
                <button type="button" class="btn btn-primary btn-sm" @click="acceptReviewAddChild">
                  {{ t('multiClientConsentAccept') }}
                </button>
                <button type="button" class="btn btn-outline btn-sm" @click="reviewAddConsentOpen = false">
                  {{ t('multiClientConsentDecline') }}
                </button>
              </div>
            </div>
            <button
              v-else
              class="btn btn-primary child-review-add-btn"
              type="button"
              @click="addAnotherChildFromReview"
            >+ {{ t('addAnotherChild') }}</button>
            <p class="muted" style="margin-top: 8px;">
              {{ tx("We'll ask the same questions about this dependent separately so each person has their own enrollment and care record.") }}
            </p>
          </div>
        </div>

        <div v-if="currentDocumentUnavailable" class="df-notice df-notice--error" role="alert">
          <h3>{{ t('documentUnavailableTitle') }}</h3>
          <p>{{ t('documentUnavailableBody') }}</p>
          <button type="button" class="btn btn-outline" :disabled="documentReloading" @click="retryCurrentDocument">
            {{ documentReloading ? t('loadingDocument') : t('retryDocument') }}
          </button>
        </div>
        <div class="doc-nav" v-if="currentFlowStep?.type === 'document'">
          <button class="btn btn-secondary btn-sm" type="button" :disabled="currentFlowIndex === 0" @click="goToPrevious">
            {{ t('previous') }}
          </button>
          <div class="doc-meta">
            {{ tx(currentDoc?.name || currentFlowStep?.label) || t('documentUnavailableTitle') }}
            <span v-if="docStatus[currentDoc?.id]" class="badge badge-success" style="margin-left: 8px;">{{ t('completed') }}</span>
          </div>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="!docStatus[currentDoc?.id]"
            :class="{ 'doc-nav-btn--pulse': navPulse }"
            @click="goToNext"
          >
            {{ t('next') }}
          </button>
        </div>
        <div
          v-if="currentFlowStep?.type !== 'school_roi' && currentFlowStep?.type !== 'smart_disclosure' && currentFlowStep?.type !== 'disclosure' && !isPacketSectionStepType(currentFlowStep?.type)"
          class="actions"
          style="margin-top: 10px;"
        >
          <button class="btn btn-outline" type="button" @click="cancelEnrollment" :disabled="submitLoading">
            {{ t('cancelDelete') }}
          </button>
          <button class="btn btn-outline" type="button" @click="restartIntake" :disabled="submitLoading">
            {{ t('restart') }}
          </button>
        </div>

        <div v-if="currentFlowStep?.type === 'document' && currentDoc?.document_action_type === 'signature'" class="signature-summary signature-summary-top">
          <span v-if="guardianDisplayName">{{ signerLabel }}: {{ guardianDisplayName }}</span>
          <span v-if="clientDisplayNames.length && !isJobApplication"> · Client{{ clientDisplayNames.length > 1 ? 's' : '' }}: {{ clientDisplayNames.join(', ') }}</span>
        </div>

        <div class="doc-preview" v-if="currentFlowStep?.type === 'document' && !currentDocumentUnavailable">
          <div v-if="currentDoc?.template_type === 'html'" v-html="currentDoc.html_content" class="html-preview"></div>
          <div v-else-if="pdfUrl" class="pdf-preview-container">
            <PDFPreview
              ref="pdfPreviewRef"
              :pdf-url="pdfUrl"
              :markers="checkboxMarkers"
              :active-marker-id="activeMarkerId"
              @loaded="handlePdfLoaded"
              @page-change="handlePageChange"
              @marker-click="handleMarkerClick"
            />
            <p class="note">{{ t('reviewDocumentAbove') }}</p>
            <p v-if="checkboxMarkers.length && checkboxDisclaimer" class="note">
              {{ checkboxDisclaimer }}
            </p>
            <div v-if="reviewTotalPages > 1" class="page-notice-actions" style="margin-top: 12px;">
              <button class="btn btn-outline btn-sm" type="button" :class="{ 'doc-nav-btn--pulse': navPulse }" @click="skipToSignaturePage">
                {{ t('skipToSignaturePage') }}
              </button>
            </div>
          </div>
          <div v-else class="muted">{{ t('documentPreviewUnavailable') }}</div>
        </div>

        <div v-if="pageNotice" class="page-notice">{{ pageNotice }}</div>

        <div v-if="currentFlowStep?.type === 'document' && requiredFieldsForList.length" class="field-inputs">
          <h4>{{ t('requiredFields') }}</h4>
          <div v-for="field in requiredFieldsForList" :key="field.id" class="form-group">
            <label>{{ txField(field) || tx(field.type) }}</label>
            <input
              v-if="field.type !== 'date' && field.type !== 'checkbox' && field.type !== 'select' && field.type !== 'radio'"
              v-model="currentFieldValues[field.id]"
              :type="field.type === 'ssn' ? 'password' : 'text'"
              :placeholder="field.type === 'ssn' ? t('enterSsn') : t('enterValue')"
              :data-field-id="field.id"
            />
            <label v-else-if="field.type === 'checkbox'" class="checkbox-row" :data-field-id="field.id">
              <input v-model="currentFieldValues[field.id]" type="checkbox" />
              <span>{{ txField({ ...field, label: field.label || 'I agree' }) }}</span>
            </label>
            <select
              v-else-if="field.type === 'select'"
              v-model="currentFieldValues[field.id]"
              :data-field-id="field.id"
            >
              <option value="">{{ t('selectOption') }}</option>
              <option v-for="opt in field.options || []" :key="opt.value || opt.label" :value="opt.value || opt.label">
                {{ txOption(opt) }}
              </option>
            </select>
            <div v-else-if="field.type === 'radio'" class="radio-group" :data-field-id="field.id">
              <label v-for="opt in field.options || []" :key="opt.value || opt.label" class="radio-row">
                <input
                  type="radio"
                  :name="`field_${field.id}`"
                  :value="opt.value || opt.label"
                  v-model="currentFieldValues[field.id]"
                />
                <span>{{ txOption(opt) }}</span>
              </label>
            </div>
            <input v-else-if="field.autoToday" v-model="currentFieldValues[field.id]" type="text" disabled />
            <BirthDateInput v-else v-model="currentFieldValues[field.id]" :data-field-id="field.id" />
          </div>
        </div>

        <div
          v-if="currentFlowStep?.type === 'document' && documentConsentCards.length > 1"
          class="ai-consent-list"
          style="margin: 12px 0 16px;"
        >
          <AdaptiveConsentCard
            v-for="card in documentConsentCards"
            :key="card.id"
            :title="card.title"
            :description="card.description"
            :icon="card.icon"
            :signed="!!docStatus[card.id]"
            :agreed="!!docStatus[card.id] || card.id === currentDoc?.id"
            :can-view="true"
            @view="jumpToDocumentById(card.id)"
            @update:agreed="() => jumpToDocumentById(card.id)"
          />
        </div>

        <div v-if="currentFlowStep?.type === 'document' && currentDoc?.document_action_type === 'signature'" class="signature-block" ref="signatureBlockRef" :class="{ 'signature-block--flash': signatureBlockFlash }">
          <div v-if="signatureData" class="doc-sig-applied">
            <div class="doc-sig-saved-label">✓ {{ t('signatureReady') || 'Signature saved' }}</div>
            <img :src="signatureData" alt="Signature" class="doc-sig-preview" />
            <button type="button" class="btn btn-secondary btn-sm" @click="signatureData = ''; showSavedSigPrompt = false">
              {{ t('signAgain') || 'Sign again' }}
            </button>
          </div>
          <template v-else>
            <div v-if="lastSignatureData" class="doc-sig-reuse">
              <p class="muted small">{{ t('signatureReady') || 'Signature saved' }}</p>
              <button type="button" class="doc-sig-thumb" @click="onUseSavedSignatureClick">
                <img :src="lastSignatureData" alt="Saved signature preview" />
                <span>{{ t('applyMySignature') || 'Apply my signature' }}</span>
              </button>
              <button type="button" class="btn btn-secondary btn-sm" @click="showSavedSigPrompt = false; forceDocResign = true">
                {{ t('useNewSignature') || 'Use a new signature' }}
              </button>
            </div>
            <AdaptiveSignatureCapture
              v-if="!lastSignatureData || forceDocResign"
              :signer-name="guardianDisplayName || ''"
              :model-value="signatureData || ''"
              :title="t('signature') || 'Digital Signature'"
              @update:model-value="onSigned"
              @signed="(payload) => onSigned(payload?.dataUrl || payload)"
            />
            <details v-if="!lastSignatureData || forceDocResign" class="signature-fallback" style="margin-top: 10px;">
              <summary class="muted" style="cursor: pointer; font-size: 0.85rem;">Prefer classic draw pad</summary>
              <SignaturePad compact :locale="intakeLocale" @signed="onSigned" />
            </details>
          </template>
        </div>

        <div v-if="showSavedSigPrompt" class="saved-sig-prompt">
          <p>{{ t('applySavedSignaturePrompt') }}</p>
          <div class="saved-sig-prompt-actions">
            <button type="button" class="btn btn-primary btn-sm" @click="applyPromptedSavedSignature">{{ t('yesApplySignature') }}</button>
            <button type="button" class="btn btn-outline btn-sm" @click="showSavedSigPrompt = false">{{ t('signManuallyInstead') }}</button>
          </div>
        </div>

        <div
          v-if="!isOfficeInDepthIntake && !flowStepOwnsContinue"
          class="actions"
        >
          <button
            class="btn btn-primary"
            type="button"
            :disabled="submitLoading || flowAdvancePending || insuranceContinuePending || isUploadStepBlockingContinue || currentDocumentUnavailable"
            :aria-busy="flowAdvancePending || insuranceContinuePending"
            :aria-describedby="currentFlowStep?.type === 'insurance_info' && stepError ? 'insurance-continue-error' : undefined"
            @click="handleCurrentFlowContinue"
          >
            {{ submitLoading ? t('submitting') : (flowAdvancePending || insuranceContinuePending) ? t('saving') : currentFlowContinueLabel }}
          </button>
        </div>
        <p v-if="currentFlowStep?.type === 'insurance_info' && stepError" id="insurance-continue-error" class="error" role="alert">{{ stepError }}</p>
        </div>
        <AdaptiveIntakeHelpPanel
          v-if="officeHelpColumnVisible"
          class="df-desktop-only"
          :blocks="flowStepHelpBlocks"
          :aria-label="t('whyWeAsk')"
        />
        </div>
        </div>
      </div>

      <div v-else-if="step === 3 && isInformationOnlyPublicForm" class="step" role="status">
        <h2>Your consultation request has been received.</h2>
        <p>Your contact details, goals, and preferred times are saved for the practice to review. Kimi will follow up about arrangements. No appointment or payment is confirmed.</p>
        <p v-if="confirmedSubmissionId">Reference number: {{ confirmedSubmissionId }}</p>
        <a href="/p/kimi">Return to Kimi’s website</a>
      </div>
      <div v-else-if="step === 3 && isOfficeInDepthIntake" class="step office-complete">
        <p v-if="confirmedSubmissionId" class="intake-thankyou-reference">{{ intakeLocale === 'es' ? 'Número de referencia' : 'Reference number' }}: {{ confirmedSubmissionId }}</p>
        <EnrollmentPortalAccess v-if="link?.create_guardian && !jobApplicationSubmitted" :agency="agencyInfo" :account-email="guardianEmail" :optional="guardianPortalInvitationDeferred" :public-key="publicKey" :submission-id="submissionId" :session-token="sessionToken" :language="intakeLocale" />
        <p v-if="packetNeedsReview" class="error" role="status">{{ intakeLocale === 'es'
          ? 'Guardamos sus respuestas y firmas. Uno de los paquetes necesita revisión de nuestra oficina. No necesita volver a completar la inscripción.'
          : 'Your answers and signatures are saved. One of the packets needs our office to review it. You do not need to complete enrollment again.' }}</p>
        <div class="office-complete-layout">
          <div class="office-complete-main">
            <div class="ai-pathway-badge">{{ publicPacketBadge }}</div>
            <h1 class="ai-page-title">{{ t('thankYou') }}</h1>
            <p class="ai-page-lead">{{ officeCompleteLead }}</p>
            <p class="office-complete-pager">{{ officeCompletePagerLabel }}</p>
            <div class="office-complete-bar" aria-hidden="true"><span /></div>
            <div class="office-complete-card">
              <div class="office-complete-hero">
                <div class="office-complete-check" aria-hidden="true">✓</div>
                <h2>{{ t('youreAllSet') }}</h2>
                <p class="office-complete-received">{{ t('weReceivedYourPacket') }}</p>
                <p>{{ t('officeCompleteFollowup') }}</p>
              </div>
              <div class="office-complete-grid">
                <div><span aria-hidden="true">✉️</span><strong>{{ intakeLocale === 'es' ? 'Confirmación por correo' : 'Email confirmation' }}</strong><p>{{ intakeSuccessEmailMessage }}</p></div>
                <div><span aria-hidden="true">👥</span><strong>{{ t('personalizedMatch') }}</strong><p>{{ t('personalizedMatchBody') }}</p></div>
                <div><span aria-hidden="true">📅</span><strong>{{ t('wellReachOut') }}</strong><p>{{ t('wellReachOutBody') }}</p></div>
                <div><span aria-hidden="true">♡</span><strong>{{ t('wereHereToHelp') }}</strong><p>{{ t('wereHereToHelpBody') }}</p></div>
              </div>
              <div class="office-complete-next">
                <h3>{{ t('whatHappensNext') }}</h3>
                <ol>
                  <li><strong>{{ t('officeNextReview') }}</strong> {{ t('officeNextReviewBody') }}</li>
                  <li><strong>{{ t('officeNextMatch') }}</strong> {{ t('officeNextMatchBody') }}</li>
                  <li><strong>{{ t('officeNextConnect') }}</strong> {{ t('officeNextConnectBody') }}</li>
                  <li><strong>{{ t('officeNextStart') }}</strong> {{ t('officeNextStartBody') }}</li>
                </ol>
              </div>
              <div class="office-complete-download">
                <p>{{ t('savePacketSummary') }}</p>
                <p class="office-complete-phi">{{ t('phiDownloadNotice') }}</p>
                <a
                  v-if="packetSummaryViewUrl"
                  class="df-btn df-btn-secondary"
                  :href="packetSummaryViewUrl"
                  target="_blank"
                  rel="noopener"
                >{{ t('viewPacketNow') }}</a>
                <button
                  type="button"
                  class="df-btn df-btn-primary"
                  :disabled="officeSummaryDownloading"
                  @click="downloadOfficeSummaryPdf"
                >
                  {{ officeSummaryDownloading ? t('preparingPdf') : (officePacketClients().length > 1 ? t('downloadPackets') : t('downloadSummary')) }}
                </button>
                <div class="office-email-copy">
                  <input v-model="officeCopyEmail" type="email" :placeholder="t('sendPdfElsewhere')" />
                  <button type="button" class="df-btn df-btn-secondary" :disabled="officeEmailSending || !officeCopyEmail" @click="emailOfficeSummaryPdf">
                    {{ officeEmailSending ? t('saving') : t('emailPdfCopy') }}
                  </button>
                </div>
                <div v-if="canEditIntakeLegal" class="intake-inline-editor office-email-editor">
                  <p class="intake-inline-editor-label">Edit this PDF email (From, subject, and body for this organization)</p>
                  <label>From
                    <select v-model="officePdfEmailDraft.senderIdentityId">
                      <option value="">Use the default enrollment / notifications mailbox</option>
                      <option v-for="identity in officePdfEmailIdentities" :key="identity.id" :value="String(identity.id)">
                        {{ identity.displayName }} &lt;{{ identity.fromEmail }}&gt;
                      </option>
                    </select>
                  </label>
                  <label>Subject <input v-model="officePdfEmailDraft.subject" /></label>
                  <label>Body <textarea v-model="officePdfEmailDraft.body" rows="6" /></label>
                  <p class="muted">Tokens: <code v-text="'{{AGENCY_NAME}}'"></code></p>
                  <button type="button" class="df-btn df-btn-secondary" :disabled="officePdfEmailSaving" @click="saveOfficePdfEmailTemplate">
                    {{ officePdfEmailSaving ? t('saving') : 'Save email settings' }}
                  </button>
                  <p v-if="officePdfEmailStatus" class="muted">{{ officePdfEmailStatus }}</p>
                </div>
                <p v-if="officeEmailStatus" class="office-complete-phi">{{ officeEmailStatus }}</p>
              </div>

              <div v-if="showCoGuardianOutreach" class="office-complete-download">
                <p><strong>{{ t('otherGuardianInviteTitle') }}</strong></p>
                <p>{{ isSchoolScopedIntake ? t('otherGuardianInviteLeadSchool') : t('otherGuardianInviteLead') }}</p>
                <p v-if="['failed','bounced','undelivered','not_sent'].includes(coGuardianInviteResult.deliveryStatus)" role="alert">
                  {{ locale === 'es' ? 'No se pudo enviar la invitación al otro tutor. Su inscripción está guardada. Ingrese a su portal para revisar y corregir el correo electrónico y reenviar la invitación, o contacte al equipo de apoyo.' : 'The other guardian’s invitation could not be sent. Your enrollment is saved. Sign in to your portal to review and correct their email address and resend, or contact your support team.' }}
                </p>
                <p v-else-if="coGuardianInviteResult.emailed && coGuardianInviteResult.email">
                  {{ t('otherGuardianInviteEmailed').replace('{email}', coGuardianInviteResult.email) }}
                </p>
                <p v-else-if="isSchoolScopedIntake && (coGuardianInviteResult.inviteId || coGuardianInviteResult.queued)">
                  {{ t('otherGuardianInviteQueuedSchool') }}
                </p>
                <p v-else-if="coGuardianInviteResult.pendingContact">
                  {{ t('otherGuardianInvitePhoneFollowUp') }}
                </p>
              </div>
              <p v-if="officeSummaryError" class="office-complete-download-error">{{ officeSummaryError }}</p>
            </div>
          </div>
          <aside class="office-complete-aside">
            <h3>{{ t('nextSteps') }}</h3>
            <ol class="office-complete-aside-list">
              <li>{{ t('officeAsideReview') }}</li>
              <li>{{ t('officeAsideReachOut') }}</li>
              <li>{{ t('officeAsideFit') }}</li>
              <li>{{ t('officeAsideJourney') }}</li>
            </ol>
            <div class="office-complete-support">
              <h4>{{ t('questionsInMeantime') }}</h4>
              <a v-if="splashContactTel" :href="`tel:${splashContactTel}`">{{ splashContactPhone }}</a>
              <a v-if="splashContactEmail" :href="`mailto:${splashContactEmail}`">{{ splashContactEmail }}</a>
              <button type="button" class="df-btn df-btn-secondary" @click="openSplashSupportModal">{{ t('contactSupport') }}</button>
            </div>
          </aside>
        </div>
      </div>

      <div v-else-if="step === 3" class="step">
        <EnrollmentPortalAccess v-if="!isTutoringEnrollment && link?.create_guardian && !jobApplicationSubmitted" :agency="agencyInfo" :account-email="guardianEmail" :optional="guardianPortalInvitationDeferred" :public-key="publicKey" :submission-id="submissionId" :session-token="sessionToken" :language="intakeLocale" />
        <p v-if="packetNeedsReview" class="error" role="status">{{ intakeLocale === 'es'
          ? 'Guardamos sus respuestas y firmas. Uno de los paquetes necesita revisión de nuestra oficina. No necesita volver a completar la inscripción.'
          : 'Your answers and signatures are saved. One of the packets needs our office to review it. You do not need to complete enrollment again.' }}</p>
        <!--
          Success-page logo row. Parent feedback: "it should show the logos,
          etc" on the completion screen. We reuse the same intro-screen logos
          (agency + organization) already resolved for the cover page so
          families see something familiar after hitting submit instead of a
          bare "Successfully Submitted" line.
        -->
        <div v-if="successLogoScreens.length" class="intake-success-logos">
          <div v-for="screen in successLogoScreens" :key="'success-logo-' + screen.key" class="intake-success-logo-card">
            <img v-if="screen.logoUrl" :src="screen.logoUrl" :alt="screen.altText" />
            <div class="intake-success-logo-name">{{ screen.displayName }}</div>
          </div>
        </div>
        <h3>{{ jobApplicationSubmitted ? t('applicationSubmittedTitle') : (formTypeKey === 'smart_registration' ? t('youreRegistered') : t('successfullySubmitted')) }}</h3>
        <p v-if="jobApplicationSubmitted">
          Thank you for your application. We have received your materials and will review them shortly.
        </p>
        <template v-else>
          <!-- Registration success card -->
          <div v-if="formTypeKey === 'smart_registration'" class="reg-success-card">
            <!--
              Top-of-card welcome banner. Parents specifically asked for this
              post-registration — they wanted to see what they registered for
              AND hear that we're excited they chose us. This block replaces
              the previously-silent transition from "filling out the form"
              to "packet downloads", which left registrants wondering whether
              anything actually went through.
            -->
            <div class="reg-thankyou-banner">
              <div class="reg-thankyou-title">
                🎉 You're all set, {{ registrationThankYouName || 'friend' }}!
              </div>
              <p class="reg-thankyou-lead">
                We are so excited you chose
                <strong>{{ registrationThankYouTenantName }}</strong>
                for <span v-if="registeredClientNames.length > 1">your children</span><span v-else>your family</span>.
                Your registration is in — we'll be in touch as soon as possible to welcome you and confirm the next steps.
              </p>
              <ul
                v-if="registeredClientNames.length"
                class="reg-thankyou-registered-for"
                aria-label="Registered"
              >
                <li v-for="name in registeredClientNames" :key="name">
                  <span class="reg-thankyou-registered-check">✓</span>
                  Registered: <strong>{{ name }}</strong>
                </li>
              </ul>
              <p v-if="registrationEmailMessageForBanner" class="reg-thankyou-email">
                {{ registrationEmailMessageForBanner }}
              </p>
            </div>


            <div v-if="registeredEventSummary" class="reg-success-event">
              <div class="reg-success-event-title">{{ registeredEventSummary.title }}</div>
              <div v-if="registeredEventSummary.startsAtFormatted" class="reg-success-event-date">
                📅 {{ registeredEventSummary.startsAtFormatted }}
              </div>
              <div class="reg-success-actions">
                <a
                  v-if="registeredEventSummary.icalUrl"
                  :href="registeredEventSummary.icalUrl"
                  download="event.ics"
                  class="btn btn-outline btn-sm"
                >
                  Add to Calendar
                </a>
              </div>
            </div>

          </div>

          <!--
            Non-registration intake welcome banner. Mirrors the registration
            flow's "we're excited you chose us" messaging so every completed
            submission ends on the same warm, reassuring note instead of the
            bare "Your documents were completed successfully" line parents
            reported feeling anticlimactic.
          -->
          <div v-if="formTypeKey !== 'smart_registration'" class="intake-thankyou-banner">
            <div class="intake-thankyou-title">
              {{ intakeThankYouName ? t('intakeThankYouWithName').replace('{name}', intakeThankYouName) : t('intakeThankYouNoName') }}
            </div>
            <p class="intake-thankyou-lead">
              {{ t('intakeThankYouGlad') }}
              <strong>{{ intakeThankYouTenantName }}</strong>.
              {{ t('intakeThankYouLead') }}
            </p>
            <div v-if="returnToPath" class="intake-thankyou-return" style="margin: 14px 0;">
              <p class="muted" style="margin-bottom: 8px;">
                {{ returnToPath.includes('/family-documents/')
                  ? 'This document is signed. Continue to the next one on the same link.'
                  : returnToPath.includes('/packet/')
                  ? 'Return to your coaching onboarding packet to finish the remaining steps.'
                  : 'Return to your secure pre-hire portal (no login needed) to continue tasks or save your personal link.' }}
              </p>
              <a class="btn btn-primary" :href="returnToPath">
                {{ returnToPath.includes('/family-documents/')
                  ? 'Continue to the next document'
                  : returnToPath.includes('/packet/')
                  ? 'Return to your onboarding packet'
                  : 'Return to your portal' }}
              </a>
            </div>
            <ul
              v-if="intakeRegisteredNames.length"
              class="intake-thankyou-list"
              aria-label="Submitted for"
            >
              <li v-for="name in intakeRegisteredNames" :key="name">
                <span class="intake-thankyou-check">✓</span>
                {{ t('submittedFor') }} <strong>{{ name }}</strong>
              </li>
            </ul>
            <!--
              Registration event summary surfaced for ANY intake link that
              also enrolls the family in an event (link.company_event_id
              binding OR an interactive registration step). Previously this
              card was only rendered inside the smart_registration block,
              so school/intake+event flows showed the thank-you copy
              without any "you registered for X on Y" reassurance.
            -->
            <div v-if="registeredEventSummary" class="intake-thankyou-event">
              <div class="intake-thankyou-event-label">You're registered for:</div>
              <div class="intake-thankyou-event-title">{{ registeredEventSummary.title }}</div>
              <div v-if="registeredEventSummary.startsAtFormatted" class="intake-thankyou-event-date">
                📅 {{ registeredEventSummary.startsAtFormatted }}
              </div>
              <div
                v-if="registeredEventSummary.icalUrl || registeredEventSummary.publicEventUrl"
                class="intake-thankyou-event-actions"
              >
                <a
                  v-if="registeredEventSummary.icalUrl"
                  :href="registeredEventSummary.icalUrl"
                  download="event.ics"
                  class="btn btn-outline btn-sm"
                >
                  Add to Calendar
                </a>
                <a
                  v-if="registeredEventSummary.publicEventUrl"
                  :href="registeredEventSummary.publicEventUrl"
                  target="_blank"
                  rel="noopener"
                  class="btn btn-outline btn-sm"
                >
                  View event page →
                </a>
              </div>
            </div>
            <p class="intake-thankyou-email">
              {{ intakeSuccessEmailMessage }}
            </p>
            <p v-if="confirmedSubmissionId" class="intake-thankyou-reference">
              {{ intakeLocale === 'es' ? 'Número de referencia' : 'Reference number' }}: {{ confirmedSubmissionId }}
            </p>
          </div>
        </template>

        <div v-if="!isMultiChildPostSubmit" class="intake-download-panel">
          <p v-if="officeSummaryError" class="error" role="alert">{{ officeSummaryError }}</p>
          <div class="intake-download-meta">
            <p class="muted" style="margin: 0;">{{ isSmartSchoolRoi ? tx('Your signed release is saved. View or download your copy below.') : t('packetRecordLead') }}</p>
            <p v-if="downloadUrl" class="muted" style="margin: 6px 0 0;">
              {{ jobApplicationSubmitted ? t('applicationCopyReady') : t('signedFormsReady') }}
            </p>
          </div>
          <div class="actions intake-download-actions">
            <a
              v-if="packetSummaryViewUrl"
              class="btn btn-primary"
              :href="packetSummaryViewUrl"
              target="_blank"
              rel="noopener"
            >{{ jobApplicationSubmitted ? 'View Application Copy' : isSmartSchoolRoi ? tx('View signed release') : t('viewPacketNow') }}</a>
            <button
              class="btn btn-secondary"
              type="button"
              :disabled="officeSummaryDownloading"
              @click="downloadOfficeSummaryPdf"
            >{{ officeSummaryDownloading ? t('preparingPdf') : t('downloadSummary') }}</button>
            <a
              v-if="downloadUrl && !jobApplicationSubmitted && !isSmartSchoolRoi && intakeRegisteredNames.length"
              class="btn btn-secondary"
              :href="downloadUrl"
              target="_blank"
              rel="noopener"
            >{{ enrollmentPacketViewLabel(intakeRegisteredNames[0]) }}</a>
            <a
              v-if="downloadUrl && !jobApplicationSubmitted && !isSmartSchoolRoi"
              class="btn btn-outline"
              :href="downloadUrl"
              target="_blank"
              rel="noopener"
            >
              {{
                formTypeKey === 'smart_school_roi'
                  ? 'View Signed ROI'
                  : t('downloadSignedForms')
              }}
            </a>
          </div>
        </div>
        <!--
          Multi-child progressive status: shows total expected vs. ready
          and continues to spin in-place while siblings are still being
          built. Replaces the single-packet "Preparing PDF" panel above so
          parents who just submitted 2+ kids aren't confused by a spinner
          that will never resolve into a combined download.
        -->
        <div v-if="isMultiChildPostSubmit" class="multi-child-prep">
          <p v-if="packetSummaryViewUrl" class="muted" style="margin: 0 0 10px;">
            {{ t('packetRecordLead') }}
            <a :href="packetSummaryViewUrl" target="_blank" rel="noopener">{{ t('viewPacketNow') }}</a>
          </p>
          <div v-if="!isMultiChildPacketsAllReady" class="multi-child-prep-header">
            <span>
              {{ intakeLocale === 'es' ? `${downloadableChildBundles.length} de ${expectedChildCount} paquetes PDF listos.` : `${downloadableChildBundles.length} of ${expectedChildCount} PDF packets ready.` }}
              <br />
              <span class="muted small">{{ t('packetPdfStillPreparing') }}</span>
            </span>
          </div>
          <div v-else class="multi-child-prep-header multi-child-prep-header--ready">
            <span class="check-mark">✓</span>
            <span>{{ intakeLocale === 'es' ? `Los ${expectedChildCount} paquetes están listos. Los enlaces de descarga a continuación vencen en 7 días.` : `All ${expectedChildCount} packets ready. Download links below expire in 7 days.` }}</span>
          </div>
        </div>
        <div
          v-if="(isMultiChildPostSubmit || (formTypeKey === 'smart_school_roi' && clientBundleLinks.length > 1)) && (clientBundleLinks.length || isMultiChildPostSubmit) && !jobApplicationSubmitted"
          class="bundle-list"
        >
          <div class="bundle-title">{{ tx(formTypeKey === 'smart_school_roi' ? 'Download per-client releases' : 'Download per-child packets') }}</div>
          <div v-for="bundle in clientBundleLinks" :key="bundle.clientId || bundle.filename" class="bundle-item">
            <div class="bundle-name">{{ bundle.clientName || `${t('clientN')} ${bundle.clientId}` }}</div>
            <template v-if="bundle.downloadUrl">
              <a class="btn btn-secondary btn-sm" :href="bundle.downloadUrl" target="_blank" rel="noopener noreferrer" :data-client-id="bundle.clientId">
                {{ formTypeKey === 'smart_school_roi' ? 'View' : enrollmentPacketViewLabel(bundle.clientName) }}
              </a>
              <a class="btn btn-outline btn-sm" :href="bundle.downloadUrl" target="_blank" rel="noopener noreferrer" :data-client-id="bundle.clientId">{{ tx('Download') }}</a>
            </template>
            <span v-else class="muted small">{{ tx('PDF still preparing') }}</span>
          </div>
          <!-- Pending-child placeholder rows so the parent SEES the kids
               that haven't finished bundling yet, instead of an empty list.
               Drops out automatically once that child's bundle appears. -->
          <div
            v-for="pendingName in pendingChildPlaceholders"
            :key="`pending:${pendingName}`"
            class="bundle-item bundle-item--pending"
          >
            <div class="bundle-name">{{ pendingName }}</div>
            <span class="muted small">{{ tx('PDF still preparing — we’ll email it.') }}</span>
          </div>
        </div>
        <div v-if="completedRois.length" class="bundle-list" aria-label="Signed school releases">
          <div v-for="doc in completedRois" :key="doc.id" class="bundle-item">
            <strong>{{ doc.clientName }}</strong>
            <a class="btn btn-secondary btn-sm" :href="doc.url" target="_blank" rel="noopener noreferrer">{{ tx('View signed ROI') }}</a>
          </div>
        </div>
        <p v-if="completedRoiError" role="status">{{ completedRoiError }} <button type="button" class="btn btn-secondary btn-sm" @click="loadCompletedRois">{{ tx('Try again') }}</button></p>
        <template v-if="isTutoringEnrollment">
          <TutoringEnrollmentNextSteps :es="intakeLocale === 'es'" :phone="splashContactPhone" :phone-tel="splashContactTel" :email="splashContactEmail" @support="openSplashSupportModal" />
          <EnrollmentPortalAccess v-if="link?.create_guardian" :agency="agencyInfo" :account-email="guardianEmail" :public-key="publicKey" :submission-id="submissionId" :session-token="sessionToken" :language="intakeLocale" />
        </template>
        <div class="actions">
          <button v-if="!endSessionPrompt" class="btn btn-secondary" type="button" @click="endSessionPrompt = true">
            {{ tx('End session') }}
          </button>
          <div v-else class="end-session-confirm" role="group" aria-label="End session">
            <p>{{ t('endSessionConfirm') }}</p>
            <button class="btn btn-secondary" type="button" @click="confirmEndSession">
              {{ tx('End session') }}
            </button>
            <button class="btn btn-outline" type="button" @click="endSessionPrompt = false">
              {{ t('keepWorking') || 'Keep working' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="showSplashSupportModal"
      class="splash-support-backdrop"
      @click.self="closeSplashSupportModal"
    >
      <div class="splash-support-modal" role="dialog" aria-modal="true" aria-labelledby="splash-support-title">
        <h3 id="splash-support-title">{{ t('needHelp') }}</h3>
        <p class="muted">{{ t('needHelpModalBody') }}</p>
        <form class="splash-support-form" @submit.prevent="submitSplashSupport">
          <input
            v-model="splashSupportForm.website"
            type="text"
            class="splash-support-honeypot"
            tabindex="-1"
            autocomplete="off"
            aria-hidden="true"
          />
          <label>
            Your name
            <input v-model.trim="splashSupportForm.name" type="text" required maxlength="120" />
          </label>
          <label>
            Email
            <input v-model.trim="splashSupportForm.email" type="email" required maxlength="255" />
          </label>
          <label>
            Message
            <textarea v-model.trim="splashSupportForm.message" rows="4" required maxlength="4000" />
          </label>
          <p v-if="splashSupportError" class="error">{{ splashSupportError }}</p>
          <p v-if="splashSupportSuccess" class="success">{{ splashSupportSuccess }}</p>
          <div class="splash-support-actions">
            <button type="button" class="btn btn-secondary" @click="closeSplashSupportModal">Cancel</button>
            <button type="submit" class="btn btn-primary" :disabled="splashSupportSending">
              {{ splashSupportSending ? 'Sending…' : 'Send message' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <template v-if="showIntakePagerFooter" #footer>
      <div class="intake-pager-footer">
        <button
          type="button"
          class="df-btn df-btn-secondary intake-save-later-btn"
          @click="saveAndComeBackLater"
        >
          {{ t('saveAndComeBackLater') }}
        </button>
        <span class="intake-pager-meta">{{ intakePagerLabel }}</span>
        <div class="intake-pager-actions">
          <button
            v-if="showIntakeBackButton && step !== WHO_FOR_STEP"
            type="button"
            class="df-btn df-btn-secondary"
            @click="goBackPublicPage"
          >
            {{ t('back') }}
          </button>
          <button
            type="button"
            class="df-btn df-btn-primary intake-continue-btn"
            :disabled="intakePagerPrimaryDisabled"
            @click="handleIntakePagerContinue"
          >
            {{ intakePagerPrimaryLabel }}
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </template>
    <div v-if="returnLinkOpen" class="intake-return-modal" role="dialog" aria-modal="true">
      <div class="intake-return-card">
        <h3>{{ t('copyReturnLinkTitle') }}</h3>
        <p>{{ returnLinkCopy.body }}</p>
        <p class="intake-return-hipaa">{{ returnLinkCopy.privacy }}</p>
        <input :value="returnLinkUrl" type="text" readonly class="intake-return-url" @focus="$event.target.select()" />
        <div class="intake-return-actions">
          <button type="button" class="df-btn df-btn-primary" @click="copyReturnLink">{{ returnLinkCopied ? t('copied') : t('copyTemporaryLink') }}</button>
          <button v-if="isTutoringEnrollment" type="button" class="df-btn df-btn-secondary" :disabled="resumeEmailBusy||resumeEmailRequested" @click="emailSavedEnrollment">{{resumeEmailBusy?tx('Requesting…'):tx('Email my return link')}}</button>
          <button type="button" class="df-btn df-btn-secondary" @click="returnLinkOpen = false">{{ t('close') }}</button>
        </div>
        <p v-if="resumeEmailNotice" role="status">{{resumeEmailNotice}}</p>
      </div>
    </div>

    <EnrollmentTerminationDialog
      v-if="stopEnrollmentOpen"
      :title="t('terminateEnrollmentTitle')"
      :description="t('cancelDeleteConfirm')"
      :keep-label="t('keepCompletingEnrollment')"
      :confirm-label="t('terminateEnrollment')"
      :busy-label="t('terminatingEnrollment')"
      :busy="stopEnrollmentLoading"
      :error="stopEnrollmentFailed ? t('terminateEnrollmentFailed') : ''"
      @cancel="keepCompletingEnrollment"
      @confirm="terminateEnrollment"
    />
    <OfficeSkipNowSplash
      v-if="officeSkipSplashOpen"
      :language="intakeLocale"
      :support-text="t('officeSkipSplashSupport')"
      :skip-label="t('officeSkipSplashSkip')"
      :skip-hint="t('officeSkipSplashSkipHint')"
      :continue-label="t('officeSkipSplashContinue')"
      @skip-now="onOfficeSkipNow"
      @continue-normal="onOfficeSkipContinueNormal"
    />
  </DigitalFormShell>

</template>

<script setup>
import TutoringAgreementContent from '../components/enrollment/TutoringAgreementContent.vue';
import { publicEnrollmentCopy } from '../utils/publicIntakeCopy.js';
import { addressFieldBinding } from '../utils/addressFieldBinding.js';
import { fillAddressGroupFromZip } from '../utils/addressZipAutofill.js';
import { compactIntakeProgress, restoreIntakeProgressSnapshot } from '../utils/intakeProgressPayload.js';
import EnrollmentContactOptions from '../components/public-intake/EnrollmentContactOptions.vue';
import EnrollmentTerminationDialog from '../components/public-intake/EnrollmentTerminationDialog.vue';
import { useEnrollmentTermination } from '../composables/useEnrollmentTermination.js';
import { withSchoolEnrollmentReview, pscReviewStatus } from '../navigation/intake/schoolEnrollmentReview.js';
import { asqFieldCopy } from '../navigation/intake/asqRespondentCopy.js';
import { createIntakeProgressWriter } from '../utils/intakeProgressWriter.js';
import { isEnrollmentConfirmationPending } from '../utils/enrollmentConfirmationStatus.js';
import TutoringEnrollmentNextSteps from '../components/public-intake/TutoringEnrollmentNextSteps.vue';
import EnrollmentPortalAccess from '../components/public-intake/EnrollmentPortalAccess.vue';
import { i18n, setPublicLocale } from '../i18n.js';
import { readJoinBrandingForPacket } from '../utils/joinLandingTemplate.js';
import { restoreInvitedChildren, sameInvitedSigningChildren } from '../utils/coGuardianEnrollmentRoster.js';
import { snapshotOtherGuardian, restoreOtherGuardian } from '../utils/otherGuardianDraft.js';
import { invalidateEnrollmentSignatures } from '../utils/invalidateEnrollmentSignatures.js';
import { clinicalAnswersForStep, SHARED_SIGNING_STEP_TYPES, sharedSigningChildren } from '../utils/sharedIntakeSigning.js';
import SchoolIntakeChildDetails from '../components/public-intake/SchoolIntakeChildDetails.vue';
import { groupSchoolChildSteps, schoolStepRepeatsForChild, schoolChildDetailFields, childDetailKind, validChildDob, syncSchoolChildIdentity, syncSiblingAddresses, migrateLegacySchoolAnswers } from '../utils/schoolIntakeChildren.js';
import LearningEnrollmentQuestions from '../components/learning/LearningEnrollmentQuestions.vue';
import { translateJoinEnrollment } from '../utils/joinEnrollmentCopy.js';
import { computed, h, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../services/api';
import SignaturePad from '../components/SignaturePad.vue';
import JobDescriptionSections from '../components/careers/JobDescriptionSections.vue';
import JobApplicationApplyPages from '../components/careers/JobApplicationApplyPages.vue';
import { intakeAudienceMatches } from '../navigation/intakeAudience.js';
import SmartSchoolRoiFlow from '../components/public/SmartSchoolRoiFlow.vue';
import SmartDisclosureFlow from '../components/public/SmartDisclosureFlow.vue';
import PacketSectionConsentFlow from '../components/public/PacketSectionConsentFlow.vue';
import ClientMatchingPreferences from '../components/public/ClientMatchingPreferences.vue';
import { enrollmentFormat, enrollmentProviderStatus, matchingEnrollmentProviders, enrollmentMatchingOptions, providerEnrollmentEntry } from '../utils/enrollmentProviderMatching.js';
import ChooseProviderDirectory from '../components/public/ChooseProviderDirectory.vue';
import PublicProviderSlotPicker from '../components/publicServices/PublicProviderSlotPicker.vue';
import OfficeIntakeStartPage from '../components/office/OfficeIntakeStartPage.vue';
import PDFPreview from '../components/documents/PDFPreview.vue';
import PublicIntakeGuardianWaiverStep from '../components/public-intake/PublicIntakeGuardianWaiverStep.vue';
import BirthDateInput from '../components/public-intake/BirthDateInput.vue';
import PublicIntakeInsuranceStep from '../components/public-intake/PublicIntakeInsuranceStep.vue';
import PublicIntakeSchoolPaymentOptions from '../components/public-intake/PublicIntakeSchoolPaymentOptions.vue';
import PublicIntakePaymentStep from '../components/public-intake/PublicIntakePaymentStep.vue';
import PublicIntakeInsurancePaymentStep from '../components/public-intake/PublicIntakeInsurancePaymentStep.vue';
import PublicIntakeResponsibleParty from '../components/public-intake/PublicIntakeResponsibleParty.vue';
import PublicIntakePackageSelectionStep from '../components/public-intake/PublicIntakePackageSelectionStep.vue';
import OfficeSkipNowSplash from '../components/public-intake/OfficeSkipNowSplash.vue';
import { nextRetainedOfficeStepIndex } from '../utils/officeIntakeNavigation.js';
import { officeAdultConsentBlockMessage } from '../utils/officeAdultConsent.js';
import {
  AdaptiveConsentCard,
  AdaptiveIntakeHelpPanel,
  AdaptiveSignatureCapture
} from '../components/adaptive-intake';
import '../styles/adaptive-intake.css';
import {
  DigitalFormShell,
  DigitalFormSelectionCard,
  DigitalFormNotice,
  DigitalFormActions,
  IntakeQuestionField
} from '../components/digital-form';
import { toUploadsUrl } from '../utils/uploadsUrl';
import { resolveIntakeDocumentStep } from '../utils/intakeDocumentStep.js';
import {
  copyAddressInto,
  copyShareableFields,
  guardianHasAddress,
  isHouseholdShareableField,
  isPrimaryAddressField,
  isAddressField
} from '../utils/intakeSameAsMe.js';
import { getHeroPresetByUrl } from '../utils/careersAssets.js';
import { hasMedicaidCoverage, policyIsMedicaid, shouldSuppressInsurancePayment } from '../utils/insurancePaymentPolicy.js';
import { coverageWithAuthorization, coverageWithChoice, isSelfPayCoverage } from '../utils/enrollmentCoverage.js';
import {
  EMPTY_SPANISH_CLARIFICATION_RESPONSE,
  firstMissingSpanishClarificationField,
  SPANISH_CLARIFICATION_COPY
} from '../constants/spanishClarificationIntake.js';
import { localizePublicIntakeTitle } from '../utils/publicIntakeTitle.js';
import { publicIntakeDescription } from '../utils/publicIntakeCopy.js';
import IntakeProviderRequest from '../components/office/IntakeProviderRequest.vue';
import { useOfficeIntakeStartEditor } from '../composables/useOfficeIntakeStartEditor.js';
import OtherGuardianIntakeFields from '../components/public-intake/OtherGuardianIntakeFields.vue';
import { lookupUsZipCityState } from '../utils/usZipAutofill.js';
import { formatUsPhoneInput, isValidUsPhone, isValidEmailAddress } from '../utils/contactInput.js';
import { isTutoringIntake, isBridgeIntake, tutoringIntakeSteps, academicEvaluationSteps, learningEnrollmentStep } from '../navigation/tutoringEnrollmentPolicy.js';
import {
  JOIN_BOOT_THEME_URL,
  restoreJoinWelcomeCopy,
  readJoinLandingCache,
  writeJoinLandingCache,
  isEnrollmentSubjectEnabled
} from '../utils/joinLandingTemplate.js';
import { pickTenantBackgroundUrl, pickTenantWelcomeUrl } from '../utils/tenantBrandAssets.js';
import {
  matchesShowIf,
  mergeShowIfValues,
  isCheckboxGroupField,
  isClinicalSafetyPositive,
  clinicalReviewHoldReason,
  isPrivateIntakeField,
  childAgeFlags,
  ageYearsFromDob
} from '../utils/intakeShowIf.js';
import {
  hasStructuredIntakeTranslation,
  lookupStructuredIntakeTranslation,
  txFmtStructuredIntake
} from '../constants/structuredIntakeStepSpanish.js';
import { officeSpanishScreenField, preserveOriginalOfficeInstrument } from '../utils/officeClinicalTranslations.js';
import { useAuthStore } from '../store/auth';
import {
  resolveSchoolOnboardingSupportEmail,
  resolveSchoolOnboardingSupportPhone
} from '../utils/schoolGroupEmailSuggestions';
import {
  buildSchoolReferralFinderPath,
  resolveHostImpliedPortalSlug
} from '../utils/orgScopedPath';
import { buildPublicPortalLoginUrl } from '../utils/publicPortalUrl.js';
import { useBrandingStore } from '../store/branding';
import {
  spanishQuestionLabelsEnabledFromLink,
  storedSpanishFieldText,
  isActuallyTranslated
} from '../utils/intakeFieldSpanish.js';
import { groupIntakeFieldsForAdaptiveShell } from '../utils/adaptiveIntakeFieldAdapter.js';
import {
  linkLooksLikeOfficeIntake,
  isCoachingIntakeLink,
  looksLikeOfficeIntakeFromRoute
} from '../utils/officeIntakeLink.js';
import {
  isContactOrDemographicField,
  isSexField,
  normalizeIntakeSexFields,
  plusKeyForSexField
} from '../utils/intakeSexField.js';
import {
  OFFICE_INSTRUMENT_META,
  indicatedOfficeInstruments,
  instrumentIdForField,
  isOfficeRequiredQuestionField,
  isOfficeHardRequiredField
} from '../utils/officeQuestionnaireRecommend.js';
import { adolescentSelfScreenFields } from '../utils/adolescentSelfScreens.js';

const JOB_LANDING_ICON_PATHS = {
  school: [
    'M4 21V9l8-5 8 5v12',
    'M9 21v-6h6v6',
    'M8 11h.01M12 11h.01M16 11h.01'
  ],
  office: [
    'M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16',
    'M9 7h.01M12 7h.01M15 7h.01M9 11h.01M12 11h.01M15 11h.01M9 15h.01M12 15h.01M15 15h.01',
    'M10 21v-3h4v3'
  ],
  people: [
    'M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2',
    'M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8',
    'M21 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75'
  ],
  growth: [
    'M4 19V5',
    'M4 19h16',
    'M7 16v-4M12 16V8M17 16v-7',
    'M8 7l4-4 4 4M12 3v5'
  ],
  heart: [
    'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z'
  ],
  shield: [
    'M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3z',
    'M9 12l2 2 4-5'
  ],
  lock: [
    'M7 11V8a5 5 0 0 1 10 0v3',
    'M6 11h12v10H6z',
    'M12 15v2'
  ],
  handshake: [
    'M8 12l3-3 3 3',
    'M3 13l5 5 4-4 4 4 5-5',
    'M7 9l-4 4M17 9l4 4',
    'M11 9l2-2a3 3 0 0 1 4 0l1 1'
  ],
  star: [
    'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2 7.5 14 3 9.6l6.2-.9L12 3z'
  ],
  clock: [
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
    'M12 6v6l4 2'
  ]
};

const JobLandingIcon = {
  props: {
    name: { type: String, default: 'star' }
  },
  setup(props) {
    return () => {
      const key = String(props.name || '').trim().toLowerCase();
      const paths = JOB_LANDING_ICON_PATHS[key] || JOB_LANDING_ICON_PATHS.star;
      return h(
        'svg',
        {
          class: 'job-landing-icon-svg',
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': 'true',
          focusable: 'false'
        },
        paths.map((d) => h('path', {
          d,
          stroke: 'currentColor',
          'stroke-width': '1.9',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }))
      );
    };
  }
};

const INTAKE_TRANSLATIONS = {
  en: {
    beginSubtitle: 'Begin to start a secure Digital Enrollment Packet. This link creates a unique session for each person.',
    beginSubtitleSmartRoi: 'Begin to start a secure school release session. This link creates a unique signing session for each person.',
    beginSubtitleSmartDisclosure: 'Review and sign the Smart Disclosure for the current care team. This is not a full enrollment packet.',
    beginSubtitleJob: 'Start your job application. This link creates a unique session for your application.',
    beginSubtitleMedical: 'Request your medical records. This link creates a unique session for your request.',
    beginIntake: 'Begin enrollment',
    beginIntakeSmartRoi: 'Begin release',
    beginIntakeSmartDisclosure: 'Begin disclosure',
    beginIntakeRegistration: 'Begin registration',
    beginIntakeJob: 'Start job application',
    beginIntakeMedical: 'Start medical records request',
    loadingLink: 'Loading enrollment…',
    loadingLinkJob: 'Loading job application...',
    loadingLinkMedical: 'Loading medical records request...',
    loadingLinkRegistration: 'Loading registration...',
    loadingLinkDisclosure: 'Loading disclosure...',
    digitalIntake: 'Digital Enrollment',
    digitalIntakeJob: 'Job Application',
    digitalIntakeMedical: 'Medical Records Request',
    digitalIntakeRegistration: 'Smart Registration',
    digitalIntakeDisclosure: 'Smart Disclosure',
    welcome: 'Welcome',
    formTimeLimit: 'You do not have to finish in one sitting. If you agree to reminder emails, this enrollment stays open for 10 days. If you do not, it stays open for 12 hours with no reminder emails. Saved answers stay with this enrollment until then.',
    reminderConsentTitle: 'Unfinished form reminders',
    reminderConsentLead: 'If you need to leave and come back, we can email you a private link to finish this enrollment form.',
    reminderConsentFirstName: 'First name',
    reminderConsentEmail: 'Email for reminders',
    reminderConsentAgree: 'Agree',
    reminderConsentDecline: 'I do not agree',
    reminderConsentMoreInfo: 'More info',
    reminderConsentMoreInfoBody: 'If you agree, we may send up to three reminder emails over seven days. That secure link lasts 10 days. You can stop reminder emails using the link in each email. Expiring access or stopping reminders does not delete saved records. Contact the organization for records or removal requests.',
    reminderConsentDeclineHint: 'You can still continue if you do not agree. We will not send reminder emails, and this session stays open for 12 hours.',
    reminderConsentRequired: 'Please choose Agree or I do not agree to continue.',
    failedToCaptureConsent: 'Failed to capture consent',
    reminderConsentAgreeNeedsContact: 'Enter your first name and email to Agree.',
    reminderConsentSaving: 'Saving preference…',
    previous: 'Previous',
    next: 'Next',
    back: '← Back',
    backToWelcome: '← Back to welcome',
    cancelDelete: 'Stop my enrollment',
    terminateEnrollmentTitle: 'Stop this enrollment?',
    terminateEnrollment: 'Terminate enrollment',
    keepCompletingEnrollment: 'Keep completing enrollment',
    terminatingEnrollment: 'Stopping enrollment…',
    submitEnrollment: 'Submit enrollment',
    terminateEnrollmentFailed: 'We could not confirm that your enrollment was stopped. Your form is still available. Please try again or contact support.',
    enrollmentStoppedTitle: 'Enrollment stopped',
    enrollmentStoppedBody: 'This enrollment was not submitted. You will not receive reminders to finish it. You can close this page. Contact support if you decide to continue later.',
    restart: 'Restart',
    completed: 'Completed',
    untitled: 'Untitled',
    document: 'Document',
    upload: 'Upload',
    registration: 'Registration',
    guardianWaiversSafety: 'Guardian waivers & safety',
    insuranceInformation: 'Insurance information and identity verification',
    paymentInformation: 'Payment information',
    communicationPreferences: 'Communication preferences',
    demographics: 'Demographics',
    clinicalQuestions: 'Clinical Questions',
    professionalReferences: 'Professional references',
    documentPreviewUnavailable: 'Document preview not available.',
    reviewDocumentAbove: 'Please review the document above. You must reach the last page before continuing.',
    requiredFields: 'Required Fields',
    rosterLead: "Add everyone who may be part of care. Adults and children can both be listed.",
    rosterMember: "Family member",
    rosterFirst: "Legal first name",
    rosterLast: "Legal last name",
    rosterPreferred: "Preferred name",
    rosterSex: "Sex",
    rosterRelationship: "Relationship to primary contact",
    rosterHousehold: "Lives in household?",
    rosterParticipation: "Participating in therapy?",
    rosterRemove: "Remove",
    rosterSelect: "Select…",
    rosterFemale: "Female",
    rosterMale: "Male",
    rosterYes: "Yes",
    rosterNo: "No",
    rosterRegular: "Expected to participate regularly",
    rosterMay: "May participate",
    rosterNot: "Not currently participating",
    rosterAdd: "+ Add family member",
    rosterMissing: "Please enter first name, last name, and date of birth for each family member.",
    officeFieldGuide: 'Fields marked * are required. Questions marked Optional can be left blank and discussed with your provider later.',
    signatureReady: 'Signature ready for this document.',
    applySavedSignaturePrompt: "You haven't signed this document yet. Would you like to apply your saved signature?",
    yesApplySignature: 'Yes, apply signature',
    signManuallyInstead: 'Sign manually instead',
    tapNext: 'Tap Next to continue',
    acknowledgeAndContinue: 'Acknowledge & Continue',
    introAgencySubtitle: 'Acknowledging this agency as your service provider.',
    introSchoolSubtitle: 'Acknowledging this school as your partnering organization.',
    introOrgSubtitle: 'Acknowledging this organization as your enrollment site.',
    questions: 'Questions',
    aboutYou: 'About You',
    tellUsAboutYou: 'Tell us a bit about you so we can prepare the right forms.',
    completingForMyself: 'I am completing this packet for myself.',
    completingForDependents: 'I am a parent or guardian submitting for my child(ren)',
    completingForSomeoneElse: 'I am a parent, guardian, or caregiver completing this for someone else.',
    someoneElse: 'Someone else',
    myChildDependent: 'My child / dependent',
    anAdultIRepresent: 'An adult I represent',
    aCouple: 'A couple',
    aFamily: 'A family',
    needSchoolProvider: 'School / provider details',
    continueToIntakePacket: 'Continue to Enrollment Packet',
    childDateOfBirth: "Child's date of birth",
    dependentDateOfBirth: 'DOB',
    middleNameOptional: 'Middle name (optional)',
    dependentN: 'Dependent',
    clientN: 'Client',
    dependentFirstName: 'First name',
    dependentLastName: 'Last name',
    addAnotherDependent: 'Add another dependent',
    relationshipAuthorizedRepresentative: 'Authorized representative',
    relationshipPowerOfAttorney: 'Power of attorney',
    relationshipConservator: 'Conservator',
    multiDependentConsentTitle: 'Adding another dependent',
    multiDependentConsentBody: 'Before you add another dependent to this same packet, please confirm that you understand:',
    multiDependentConsentBullet1: 'You will sign each form once. The same signatures and releases will apply to every dependent you add.',
    multiDependentConsentBullet2: 'Each dependent gets their own branded summary packet, named with initials, date of birth, and our organization name.',
    multiDependentConsentBullet3: 'You can request changes later by contacting our office.',
    multiDependentConsentAccept: 'Yes, the same signatures apply to both dependents',
    multiDependentConsentDecline: 'No, I want to sign separately for each dependent',
    multiDependentDeclineNotice: 'No problem. Please finish this dependent’s packet first. You can then start a fresh packet from the same link to sign separately for the other dependent.',
    phiDownloadNotice: 'This file contains protected health information. After it is saved on a device, we cannot retrieve, change, or delete that copy. Keep it in a private place and only share it if you mean to.',
    viewPacketNow: 'View your enrollment',
    packetRecordLead: 'Download your enrollment receipt and open it. Every answer you entered should be on that PDF. A copy is also saved with the client’s documents.',
    downloadSignedForms: 'Download enrollment receipt',
    signedFormsReady: 'Your signed forms are ready to view or download.',
    applicationCopyReady: 'Your application copy is ready to view or download.',
    packetViewTemporary: 'View or print your branded packet now — it includes your answers, signatures, approvals, and electronic signature details.',
    packetPdfStillPreparing: 'Signed legal form copies are still being prepared and will be emailed when ready.',
    downloadPackets: 'Download packets',
    custodyOtherGuardianTitle: 'Custody & other guardian',
    custodyOtherGuardianLead: 'If another parent has legal rights, our team will reach out so they can complete their own enrollment. They will not see what you submit.',
    custodyOtherGuardianLeadSchool: 'If custody or medical decision-making rights are shared, the other guardian receives a separate invitation to complete their own information and signatures in the portal. Your answers remain separate.',
    otherGuardianLegalRights: 'Do you share custody or medical decision-making rights with another parent or guardian?',
    otherGuardianLegalYes: 'Yes — send them their enrollment',
    otherGuardianLegalYesSchool: 'Yes — they have decision-making rights and need their own forms',
    otherGuardianLegalShared: 'Yes — we share decision-making',
    otherGuardianLegalNo: 'No other guardian with those rights',
    otherGuardianNoEmailWarning: 'We reach out on your behalf. A correct email is best; if you only have a phone number, our team will call to complete their enrollment. Missing contact information can delay start of care.',
    otherGuardianRightsRequired: 'Please answer whether another parent or guardian with legal rights should complete their own enrollment.',
    otherGuardianContactRequired: 'Please enter their email or phone so we can reach out on your behalf.',
    ageOfConsentNote: 'We follow applicable Colorado law and professional ethics. In Colorado, a minor 12 or older may be able to consent to psychotherapy in some situations. This is information, not legal advice.',
    otherGuardianFirstName: 'First name',
    otherGuardianLastName: 'Last name',
    otherGuardianEmail: 'Email (becomes their username)',
    otherGuardianEmailSchool: 'Email',
    otherGuardianPhone: 'Phone',
    otherGuardianRelationship: 'Relationship',
    otherGuardianReachOutNote: 'We will reach out to them on your behalf. Please provide their correct email (best) or phone. If you do not have either, upload any court documents you have. Missing contact information can delay start of care.',
    otherGuardianReachOutNoteSchool: 'When custody or medical decision-making rights are shared, the other guardian must complete and sign their own forms for the children in this enrollment. Enter their email to send a separate invitation. If only a phone number or court documents are available, our team will follow up to collect their consent.',
    otherGuardianCourtDocsLabel: 'Upload court documents (encrypted)',
    otherGuardianCourtDocsHelp: 'Files are stored encrypted.',
    otherGuardianViewConsent: 'View custody and consent details',
    chooseFiles: 'Choose Files',
    noFileChosen: 'No file chosen',
    emailPdfCopy: 'Email PDF',
    sendPdfElsewhere: 'Send a copy to another email',
    portalLoginTitle: 'Your portal login',
    portalLoginSkip: "I'll do this later",
    emailLoginDetails: 'Email these login details',
    loginDetailsSent: 'Login details sent. Keep that email private.',
    otherGuardianInviteTitle: 'Other guardian outreach',
    otherGuardianInviteLead: 'Our team will reach out on your behalf so they can complete their own enrollment. They will not see what you submitted.',
    otherGuardianInviteLeadSchool: 'Our team will follow up so the other parent/guardian can complete their own forms. They will not see what you submitted. A portal login is not created automatically.',
    otherGuardianInviteQueuedSchool: 'Their enrollment is queued for our team to send when ready. We will follow up with them.',
    otherGuardianInviteEmailed: 'We emailed them at {email}.',
    otherGuardianInvitePhoneFollowUp: 'We have their phone number — our team will call to start their enrollment.',
    coGuardianIsolatedTitle: 'Your own guardian enrollment',
    coGuardianIsolatedLead: 'This invitation includes only the children listed by the inviting parent. To enroll another child, contact the care team. Complete your own agreements, observations, and expectations for the dependent(s) listed here. Your care team can review your answers separately. This does not replace your child’s identifying information or reveal the other parent’s private submission. Use your own email for your portal account.',
    whoIsThisForTitle: 'Who is this for?',
    whoIsThisForLead: 'This helps us show the right questions and set up the right kind of account.',
    chooseWhoForToContinue: 'Please choose whether you are completing this for yourself or someone else.',
    letsStartWithBasics: "Let's start with some basics.",
    letsGetIntakeStarted: "Let's get your enrollment started",
    letsGetIntakeStartedLead: 'Start with a few details about you. We’ll guide you through the rest, and you can save and return anytime.',
    yourFamily: 'Your family',
    hipaaProtected: 'HIPAA Protected',
    hipaaProtectedDetail: 'Your health information is kept safe and confidential.',
    yourInfoSecure: 'Your information is secure',
    yourInfoSecureDetail: 'We use industry-standard encryption and safeguards.',
    onlyTakesMinutes: 'Only takes a few minutes',
    saveAndReturnLater: 'Save and return later',
    saveAndReturnLaterDetail: 'Your progress is saved as you go.',
    realPeopleRealSupport: 'Real People. Real Support.',
    relationshipToClient: 'Relationship to client',
    selectRelationship: 'Select relationship',
    relationshipParent: 'Parent',
    relationshipMother: 'Mother',
    relationshipFather: 'Father',
    relationshipLegalGuardian: 'Legal guardian',
    relationshipStepParent: 'Step-parent',
    relationshipStepmother: 'Stepmother',
    relationshipStepfather: 'Stepfather',
    relationshipFosterParent: 'Foster parent',
    relationshipGrandparent: 'Grandparent',
    relationshipOther: 'Other',
    childFirstName: "Child's first name",
    childLastName: "Child's last name",
    sameAsMe: 'Same as me',
    sameAsChild: 'Same as {name}',
    officeChildN: 'Child',
    contactSupportLink: 'Contact support.',
    whatYoullNeed: "What you'll need",
    needContactInfo: 'Contact information',
    needInsurance: 'Insurance card (if applicable)',
    needConcerns: 'A brief description of concerns',
    whatToExpect: 'What to expect',
    expectTime: 'About 10–15 minutes to get started',
    expectSecure: 'Secure and confidential',
    expectSaveReturn: 'Save and return anytime',
    dateOfBirth: 'Date of birth',
    yourPhone: 'Phone number',
    inDepthIntakePacket: 'Client Enrollment Packet',
    whyWeAsk: 'Why we ask',
    whyWeAskWhoFor: 'So we can prepare the right packet — your answers stay private either way.',
    whyWeAskBasics: 'Just the essentials so we can reach you and match the right care.',
    saveAndComeBackLater: 'Save & Come Back Later',
    progressSavedComeBack: 'Progress saved securely. Use this same link to pick up where you left off.',
    copyReturnLinkTitle: 'Copy your temporary return link',
    copyReturnLinkBodyAgreed: 'This private link lets you finish this enrollment on this or another device for 10 days, the same period as reminder access. After that, the link expires and you will need to start over. Saved records are retained.',
    copyReturnLinkBodyDeclined: 'This private link lets you finish this enrollment on this or another device for 12 hours, the same period as a session without reminder emails. After that, the link expires and you will need to start over. Saved records are retained.',
    copyReturnLinkHipaa: 'Do not post this link, email it to a shared inbox, or text it to someone else. Anyone with the link can see the health information you have entered. We do not store this packet in your browser.',
    copyTemporaryLink: 'Copy temporary link',
    copied: 'Copied',
    close: 'Close',
    skipEmptyConfirm: 'Some questions are still empty. Are you sure you want to skip them and move to the next page?',
    skipEmptyContinue: 'Skip and continue',
    officeSkipSplashSupport:
      'We noticed you skipped all of the optional inputs and we support you! Your provider will ask these questions during your first session.',
    officeSkipSplashSkip: 'Skip Now',
    officeSkipSplashSkipHint: 'Only show me essential/mandatory info',
    officeSkipSplashContinue: 'Continue as normal',
    personalizedCare: 'Personalized Care',
    personalizedCareBody: 'Your answers help us match format, timing, and the right clinician.',
    privateAndSecure: 'Private & Secure',
    privateAndSecureBody: 'Your information is encrypted and only shared with your care team.',
    youreInControl: "You're in Control",
    youreInControlBody: 'You can save your progress and return later from this same link.',
    almostThere: 'Almost there',
    almostThereBody: 'A few more pages and you are done. You can save and come back anytime.',
    sectionsInThisPacket: '{count} sections in this packet',
    esignDisclosureTitle: 'ESIGN Act Disclosure',
    esignDisclosureBody: 'By continuing, you consent to electronically sign these documents and receive electronic records. You may request paper copies from the organization.',
    formIdleClearHint: 'Most families spend about 15 minutes to get started. Saved answers stay with this enrollment for 10 days if you agree to reminders, or 12 hours if you do not.',
    sendAMessage: 'Send a message',
    needHelpSendMessage: 'Need help? Send a message',
    needHelp: 'Need help?',
    needHelpModalBody: 'Send a message to our team. We’ll follow up by email.',
    notYourSchool: 'Not your school?',
    intakeAndRegistration: 'Enrollment',
    schoolRoi: 'School ROI',
    signingLinkAssigned: 'This signing link is already assigned to this client.',
    releaseOfInformation: 'Release of Information',
    whoIsIntakeFor: 'Who is this enrollment for?',
    myself: 'Myself',
    myDependents: 'My dependent(s)',
    yourFirstName: 'Your first name',
    guardianFirstName: 'Guardian first name',
    yourLastName: 'Your last name',
    guardianLastName: 'Guardian last name',
    yourEmail: 'Your email',
    guardianEmail: 'Guardian email',
    yourPhoneOptional: 'Your phone (optional)',
    guardianPhoneOptional: 'Guardian phone (optional)',
    relationship: 'Relationship',
    relationshipPlaceholder: 'e.g., Parent',
    notice: 'Notice',
    guardianQuestions: 'Guardian Questions',
    yourQuestions: 'Your Questions',
    oneTimeQuestions: 'One-time Questions',
    oneTimeQuestionsDesc: 'These questions are asked once for the whole enrollment.',
    selectOption: 'Select an option',
    client: 'Client',
    clients: 'Clients',
    clientFirstName: 'Client first name',
    clientLastName: 'Client last name',
    clientNameUsesYours: 'Client name will use your first and last name.',
    organizationId: 'Organization ID',
    clientQuestions: 'Client Questions',
    clientQuestionsDesc: 'These questions repeat for each client.',
    addAnotherChild: 'Add another child',
    addAnotherDesc: 'Add another client or continue below.',
    multiClientPlanTitle: 'How many children are you submitting today?',
    multiClientPlanDesc: 'Pick this now so you don\'t have to redo any answers later. You can change this anytime before submitting.',
    multiClientPlanOne: 'Just one child',
    multiClientPlanMultiple: 'Two or more children (one shared signing session)',
    multiClientConsentTitle: 'Adding another child',
    multiClientConsentBody: 'Before you add another child to this same packet, please confirm that you understand:',
    multiClientConsentBullet1: 'You will sign each form once. The same signatures and releases will apply to every child you add.',
    multiClientConsentBullet2: 'Each child will get their own signed packet, automatically filled in with that child\'s name, date of birth, and other details.',
    multiClientConsentBullet3: 'You can request changes later by contacting our office.',
    multiClientConsentAccept: 'Yes, the same signatures apply to both children',
    multiClientConsentDecline: 'No, I want to sign separately for each child',
    multiClientConsentConfirmed: 'You agreed that the signatures and releases apply to every child added here.',
    multiClientDeclineNotice: 'No problem. Please finish this child\'s packet first. You can then start a fresh packet from the same link to sign separately for the other child.',
    multiClientDeclineDismiss: 'Got it',
    additionalQuestions: 'Additional Questions',
    remove: 'Remove',
    clientN: 'Client',
    yourInformation: 'Your Information',
    information: 'Information',
    iConsentContinue: 'I Consent and Continue',
    saving: 'Saving...',
    enterSsn: 'Enter SSN',
    enterValue: 'Enter value',
    signContinue: 'Sign & Continue',
    markReviewedContinue: 'Mark Reviewed & Continue',
    continue: 'Continue',
    submitting: 'Submitting...',
    protectedByRecaptcha: 'Protected by reCAPTCHA',
    verifyHumanFirst: 'Please verify you\'re human first, then fill out the form below.',
    completeCaptchaToContinue: 'Complete the verification to continue.',
    captchaExpiryHint: 'Verification expires after 2 minutes. If the form takes longer, complete it again before submitting.',
    captchaRetry: 'Verification expired or failed. Please complete the captcha again.',
    guardianInfo: 'Guardian Information',
    yourInformation: 'Your Information',
    guardianFirst: 'Guardian first name',
    guardianLast: 'Guardian last name',
    guardianPhone: 'Guardian phone',
    yes: 'Yes',
    no: 'No',
    clinicalIntakeSummary: 'Clinical Intake Summary',
    clinicalResponses: 'Clinical Responses',
    noClinicalResponses: 'No clinical responses captured.',
    noAnswersCaptured: 'No answers captured.',
    required: 'Required',
    optional: 'Optional',
    reference: 'Reference',
    waiveProfessionalReferences: 'I waive providing professional references.',
    video: 'Video',
    joinLink: 'Join link',
    cost: 'Cost',
    organizationRequired: 'Organization is required.',
    guardianRequired: 'Guardian name and guardian email are required.',
    applicantRequired: 'Name and email are required.',
    requesterRequired: 'Name and email are required.',
    registrantRequired: 'Name and email are required.',
    signerLabelGuardian: 'Guardian',
    signerLabelSelf: 'Signing as',
    signerLabelApplicant: 'Applicant',
    signerLabelRequester: 'Requester',
    signerLabelRegistrant: 'Registrant',
    applicantInformation: 'Applicant Information',
    requesterInformation: 'Requester Information',
    registrantInformation: 'Registrant Information',
    completionEmailGuardian: 'Your documents were completed successfully. A copy will be emailed to the guardian.',
    completionEmailSmartRoi: 'Your release of information has been signed successfully. A copy will be emailed to you.',
    completionEmailApplicant: 'Your application was submitted successfully. A copy will be emailed to you.',
    completionEmailRequester: 'Your request was submitted successfully. A copy will be emailed to you.',
    completionEmailRegistrant: 'Your registration was submitted successfully. A copy will be emailed to you.',
    completionEmailFailed: 'Your documents were completed, but we could not send the confirmation email. Please use the download buttons below.',
    completeCaptcha: 'Please complete the captcha verification.',
    captchaFailed: 'Captcha verification failed. Please complete the captcha again and try again.',
    noDocumentSelected: 'No document selected.',
    documentUnavailableTitle: 'Document unavailable',
    documentUnavailableBody: 'This agreement could not be loaded. Try again or contact the practice for help. You must review and sign the agreement before continuing.',
    retryDocument: 'Try loading the agreement again',
    loadingDocument: 'Loading agreement…',
    reviewAllPages: 'Please review all pages before continuing.',
    reviewAllPagesSkip: 'Please review all pages before continuing. You can skip to the signature page if needed.',
    skipToSignaturePage: 'Go to last page',
    useSavedSignature: 'Use Saved Signature to Sign this Document',
    reviewAllPagesBeforeSigning: 'Please click Next on the document to review all pages before signing.',
    confirmSignatureReuse: 'Please confirm signature reuse to continue.',
    signatureRequired: 'Signature is required.',
    completeRequiredFields: 'Please complete all required fields before continuing.',
    cancelDeleteConfirm: 'Terminating stops this unfinished enrollment without submitting it. You will not receive reminders to finish it, and your return link will stop working. The organization retains saved records. To finish and submit instead, choose Keep completing enrollment.',
    restartConfirm: 'Restart this enrollment and clear all fields?',
    endSessionConfirm: 'End this session and clear this enrollment from this browser?',
    keepWorking: 'Keep working',
    unableToStartSession: 'Unable to start a new enrollment session. Please try again.',
    dailyLimitReached: 'Daily enrollment start limit reached. Please try again tomorrow.',
    draftRestored: 'Picking up your saved progress.',
    beginSubtitleRegistration: 'Register for one program, class, or event from this secure link. Some links let you choose from multiple options.',
    beginSubtitleProgramEnrollment:
      'Enroll in an individual program or service from this secure link. This is for becoming a client — not for signing up for a group class or dated event unless your provider included that here.',
    pressEnterToContinue: 'Press Enter ↵ to continue',
    thankYou: 'Thank you!',
    youreAllSet: "You're all set.",
    weReceivedYourPacket: "We've received your enrollment.",
    officeCompleteFollowup: 'A member of our team will carefully review your information and will be in touch within 1–2 business days.',
    confirmationEmailSent: 'Confirmation email sent',
    personalizedMatch: 'Personalized match',
    personalizedMatchBody: "We'll identify the right provider for your needs.",
    wellReachOut: "We'll reach out",
    wellReachOutBody: "We'll contact you within 1–2 business days.",
    wereHereToHelp: "We're here to help",
    wereHereToHelpBody: 'Questions in the meantime? Reach out any time.',
    whatHappensNext: 'What happens next?',
    officeNextReview: 'Review:',
    officeNextReviewBody: 'Our care team will review your enrollment.',
    officeNextMatch: 'Match:',
    officeNextMatchBody: "We'll identify the right provider for you.",
    officeNextConnect: 'Connect:',
    officeNextConnectBody: "We'll reach out within 1–2 business days.",
    officeNextStart: 'Get started:',
    officeNextStartBody: "Once everything is set, we'll help you schedule.",
    savePacketSummary: 'Download a branded PDF of what you submitted — answers, signatures, approvals, and e-sign details.',
    downloadSummary: 'Download summary PDF',
    downloadSummaryUnavailable: 'This summary is not available yet. Please try again in a moment.',
    preparingPdf: 'Preparing PDF…',
    nextSteps: 'Next Steps',
    officeAsideReview: 'Review your info',
    officeAsideReachOut: "We'll reach out",
    officeAsideFit: 'Find your fit',
    officeAsideJourney: 'Start your journey',
    questionsInMeantime: 'Questions in the meantime?',
    contactSupport: 'Contact Support',
    officeCompleteSubmitted: 'Your enrollment was submitted successfully. We appreciate you taking the time to share this with us.',
    officeSummaryComing: 'Your care team has your enrollment. You can download a branded PDF summary below.',
    successfullySubmitted: 'Successfully Submitted',
    applicationSubmittedTitle: 'Application Submitted',
    youreRegistered: "You're Registered!",
    intakeThankYouWithName: '🎉 Thank you, {name}!',
    intakeThankYouNoName: '🎉 Thank you!',
    intakeThankYouGlad: "We're so glad you chose",
    intakeThankYouLead: "Your submission is in — we'll follow up as soon as possible to welcome you and confirm the next steps.",
    submittedFor: 'Submitted for:',
    intakeConfirmationEmailedTo: 'A confirmation with your completed documents has been emailed to {email}.',
    intakeConfirmationEmailed: 'A confirmation with your completed documents has been emailed to you.',
    intakeEmailFailedTo: 'Email failed to send to {email}. You can still view or download your packet below.',
    intakeEmailFailed: 'Email failed to send. You can still view or download your packet below.'
  },
  es: {
    loadingLink: 'Cargando inscripción…',
    loadingLinkJob: 'Cargando solicitud de empleo...',
    loadingLinkMedical: 'Cargando solicitud de registros médicos...',
    loadingLinkRegistration: 'Cargando registro...',
    digitalIntake: 'Admisión Digital',
    digitalIntakeJob: 'Solicitud de Empleo',
    digitalIntakeMedical: 'Solicitud de Registros Médicos',
    digitalIntakeRegistration: 'Registro Inteligente',
    beginSubtitle: 'Comience para iniciar un Paquete digital de inscripción seguro. Este enlace crea una sesión única para cada persona.',
    beginSubtitleSmartRoi: 'Comience para iniciar una sesión segura de autorización escolar. Este enlace crea una sesión única de firma para cada persona.',
    beginSubtitleSmartDisclosure: 'Revise y firme la Declaración de Divulgación del equipo de cuidado actual. Esto no es un paquete de inscripción completo.',
    beginSubtitleJob: 'Comience su solicitud de empleo. Este enlace crea una sesión única para su solicitud.',
    beginSubtitleMedical: 'Solicite sus registros médicos. Este enlace crea una sesión única para su solicitud.',
    beginSubtitleRegistration: 'Regístrese para un programa, clase o evento desde este enlace seguro. Algunos enlaces permiten elegir entre varias opciones.',
    beginSubtitleProgramEnrollment:
      'Inscríbase en un programa o servicio individual desde este enlace seguro. Esto es para convertirse en cliente — no para inscribirse en una clase grupal o un evento con fecha, a menos que su proveedor lo haya incluido aquí.',
    beginIntake: 'Comenzar inscripción',
    beginIntakeSmartRoi: 'Comenzar autorización',
    beginIntakeSmartDisclosure: 'Comenzar divulgación',
    beginIntakeRegistration: 'Comenzar registro',
    beginIntakeJob: 'Comenzar solicitud de empleo',
    beginIntakeMedical: 'Comenzar solicitud de registros médicos',
    loadingLinkDisclosure: 'Cargando divulgación...',
    digitalIntakeDisclosure: 'Declaración de Divulgación',
    welcome: 'Bienvenido',
    formTimeLimit: 'No tiene que terminarlo de una sola vez. Si acepta correos de recordatorio, esta inscripción permanece abierta 10 días. Si no acepta, permanece abierta 12 horas sin correos de recordatorio. Las respuestas guardadas permanecen con esta inscripción hasta entonces.',
    reminderConsentTitle: 'Recordatorios de formulario incompleto',
    reminderConsentLead: 'Si necesita salir y volver, podemos enviarle por correo un enlace privado para terminar este formulario de inscripción.',
    reminderConsentFirstName: 'Nombre',
    reminderConsentEmail: 'Correo para recordatorios',
    reminderConsentAgree: 'Acepto',
    reminderConsentDecline: 'No acepto',
    reminderConsentMoreInfo: 'Más información',
    reminderConsentMoreInfoBody: 'Si acepta, podemos enviar hasta tres recordatorios en siete días. Ese enlace seguro dura 10 días. Puede detener los recordatorios mediante el enlace de cada correo. La caducidad del acceso o la cancelación de recordatorios no elimina los registros guardados. Contacte a la organización para solicitar registros o su eliminación.',
    reminderConsentDeclineHint: 'Puede continuar aunque no acepte. No enviaremos correos de recordatorio, y esta sesión permanece abierta 12 horas.',
    reminderConsentRequired: 'Elija Acepto o No acepto para continuar.',
    failedToCaptureConsent: 'No se pudo guardar el consentimiento',
    reminderConsentAgreeNeedsContact: 'Ingrese su nombre y correo para aceptar.',
    reminderConsentSaving: 'Guardando preferencia…',
    previous: 'Anterior',
    next: 'Siguiente',
    back: '← Atrás',
    backToWelcome: '← Volver al inicio',
    cancelDelete: 'Detener mi inscripción',
    terminateEnrollmentTitle: '¿Detener esta inscripción?',
    terminateEnrollment: 'Cancelar definitivamente esta inscripción',
    keepCompletingEnrollment: 'Seguir completando la inscripción',
    terminatingEnrollment: 'Deteniendo la inscripción…',
    submitEnrollment: 'Enviar inscripción',
    terminateEnrollmentFailed: 'No pudimos confirmar que su inscripción se haya detenido. Su formulario sigue disponible. Inténtelo de nuevo o comuníquese con soporte.',
    enrollmentStoppedTitle: 'Inscripción detenida',
    enrollmentStoppedBody: 'Esta inscripción no se envió. No recibirá recordatorios para completarla. Puede cerrar esta página. Comuníquese con soporte si decide continuar más adelante.',
    restart: 'Reiniciar',
    completed: 'Completado',
    untitled: 'Sin título',
    document: 'Documento',
    upload: 'Carga',
    registration: 'Registro',
    guardianWaiversSafety: 'Autorizaciones y seguridad del tutor',
    insuranceInformation: 'Información del seguro y verificación de identidad',
    paymentInformation: 'Información de pago',
    communicationPreferences: 'Preferencias de comunicación',
    demographics: 'Datos demográficos',
    clinicalQuestions: 'Preguntas clínicas',
    professionalReferences: 'Referencias profesionales',
    documentPreviewUnavailable: 'La vista previa del documento no está disponible.',
    reviewDocumentAbove: 'Revise el documento anterior. Debe llegar a la última página antes de continuar.',
    requiredFields: 'Campos requeridos',
    rosterLead: "Agregue a todas las personas que podrían participar en la atención. Puede incluir a adultos y niños.",
    rosterMember: "Miembro de la familia",
    rosterFirst: "Nombre legal",
    rosterLast: "Apellido legal",
    rosterPreferred: "Nombre preferido",
    rosterSex: "Sexo",
    rosterRelationship: "Relación con el contacto principal",
    rosterHousehold: "¿Vive en el hogar?",
    rosterParticipation: "¿Participa en la terapia?",
    rosterRemove: "Eliminar",
    rosterSelect: "Seleccione…",
    rosterFemale: "Femenino",
    rosterMale: "Masculino",
    rosterYes: "Sí",
    rosterNo: "No",
    rosterRegular: "Se espera que participe regularmente",
    rosterMay: "Podría participar",
    rosterNot: "Actualmente no participa",
    rosterAdd: "+ Agregar miembro de la familia",
    rosterMissing: "Ingrese el nombre, el apellido y la fecha de nacimiento de cada miembro de la familia.",
    officeFieldGuide: 'Los campos marcados con * son obligatorios. Puede dejar en blanco las preguntas marcadas como Opcional y hablar sobre ellas con su profesional más adelante.',
    signatureReady: 'La firma está lista para este documento.',
    applySavedSignaturePrompt: 'Aún no ha firmado este documento. ¿Desea aplicar su firma guardada?',
    yesApplySignature: 'Sí, aplicar firma',
    signManuallyInstead: 'Firmar manualmente',
    tapNext: 'Toque Siguiente para continuar',
    acknowledgeAndContinue: 'Aceptar y continuar',
    introAgencySubtitle: 'Reconociendo a esta agencia como su proveedor de servicios.',
    introSchoolSubtitle: 'Reconociendo a esta escuela como su organización asociada.',
    introOrgSubtitle: 'Reconociendo a esta organización como su sitio de admisión.',
    questions: 'Preguntas',
    aboutYou: 'Sobre usted',
    tellUsAboutYou: 'Cuéntenos un poco sobre usted para que podamos preparar los formularios correctos.',
    completingForMyself: 'Estoy completando este paquete para mí.',
    completingForDependents: 'Soy padre, madre o tutor y lo envío para mi(s) hijo(s)',
    completingForSomeoneElse: 'Soy padre, madre, tutor o cuidador y lo completo para otra persona.',
    someoneElse: 'Otra persona',
    myChildDependent: 'Mi dependiente',
    anAdultIRepresent: 'Un adulto al que represento',
    needSchoolProvider: 'Datos de la escuela o del proveedor',
    continueToIntakePacket: 'Continuar al paquete de inscripción',
    aCouple: 'Una pareja',
    aFamily: 'Una familia',
    childDateOfBirth: 'Fecha de nacimiento del niño',
    dependentDateOfBirth: 'Fecha de nacimiento',
    middleNameOptional: 'Segundo nombre (opcional)',
    dependentN: 'Dependiente',
    clientN: 'Cliente',
    dependentFirstName: 'Nombre',
    dependentLastName: 'Apellido',
    addAnotherDependent: 'Agregar otro dependiente',
    relationshipAuthorizedRepresentative: 'Representante autorizado',
    relationshipPowerOfAttorney: 'Poder notarial',
    relationshipConservator: 'Conservador',
    multiDependentConsentTitle: 'Agregar otro dependiente',
    multiDependentConsentBody: 'Antes de agregar otro dependiente a este mismo paquete, confirme que entiende:',
    multiDependentConsentBullet1: 'Firmará cada formulario una vez. Las mismas firmas y autorizaciones aplicarán a cada dependiente que agregue.',
    multiDependentConsentBullet2: 'Cada dependiente recibe su propio paquete resumido con marca, nombrado con iniciales, fecha de nacimiento y el nombre de la organización.',
    multiDependentConsentBullet3: 'Puede pedir cambios más adelante contactando a nuestra oficina.',
    multiDependentConsentAccept: 'Sí, las mismas firmas aplican a ambos dependientes',
    multiDependentConsentDecline: 'No, quiero firmar por separado para cada dependiente',
    multiDependentDeclineNotice: 'No hay problema. Termine primero el paquete de este dependiente. Luego puede iniciar un paquete nuevo desde el mismo enlace para firmar por separado.',
    phiDownloadNotice: 'Este archivo contiene información de salud protegida. Una vez guardado en un dispositivo, no podemos recuperar, cambiar ni eliminar esa copia. Guárdelo en un lugar privado y compártalo solo si realmente lo desea.',
    viewPacketNow: 'Ver su inscripción',
    packetRecordLead: 'Vea o imprima su paquete con marca ahora: incluye sus respuestas, firmas, aprobaciones y los datos de la firma electrónica.',
    downloadSignedForms: 'Copias de formularios firmados',
    signedFormsReady: 'Sus formularios firmados están listos para ver o descargar.',
    applicationCopyReady: 'Su copia de la solicitud está lista para ver o descargar.',
    packetViewTemporary: 'Vea o imprima su paquete con marca ahora: incluye sus respuestas, firmas, aprobaciones y los datos de la firma electrónica.',
    packetPdfStillPreparing: 'Las copias legales firmadas se siguen preparando y se enviarán por correo cuando estén listas.',
    downloadPackets: 'Descargar paquetes',
    custodyOtherGuardianTitle: 'Custodia y otro tutor',
    custodyOtherGuardianLead: 'Si otro padre o madre tiene derechos legales, nuestro equipo se comunicará para que complete su propia admisión. No verá lo que usted envíe.',
    custodyOtherGuardianLeadSchool: 'Si comparte la custodia o los derechos de decisión médica, el otro tutor recibe una invitación por separado para completar su propia información y firmas en el portal. Sus respuestas se mantienen separadas.',
    otherGuardianLegalRights: '¿Comparte la custodia o los derechos de decisión médica con otro padre, madre o tutor?',
    otherGuardianLegalYes: 'Sí — enviarles su admisión',
    otherGuardianLegalYesSchool: 'Sí — tienen derechos de decisión y necesitan sus propios formularios',
    otherGuardianLegalShared: 'Sí — compartimos las decisiones',
    otherGuardianLegalNo: 'No hay otro tutor con esos derechos',
    otherGuardianNoEmailWarning: 'Nos comunicamos en su nombre. Un correo correcto es lo mejor; si solo tiene teléfono, nuestro equipo llamará para completar su admisión. Falta de contacto puede retrasar el inicio de servicios.',
    otherGuardianRightsRequired: 'Indique si otro padre, madre o tutor con derechos legales debe completar su propia admisión.',
    otherGuardianContactRequired: 'Ingrese su correo o teléfono para que podamos comunicarnos en su nombre.',
    ageOfConsentNote: 'Seguimos la ley de Colorado aplicable y la ética profesional. En Colorado, un menor de 12 años o más puede, en algunas situaciones, consentir psicoterapia. Esto es información, no asesoría legal.',
    otherGuardianFirstName: 'Nombre',
    otherGuardianLastName: 'Apellido',
    otherGuardianEmail: 'Correo (será su usuario)',
    otherGuardianEmailSchool: 'Correo electrónico',
    otherGuardianPhone: 'Teléfono',
    otherGuardianRelationship: 'Parentesco',
    otherGuardianReachOutNote: 'Nos comunicaremos con ellos en su nombre. Proporcione su correo correcto (lo mejor) o teléfono. Si no tiene ninguno, suba documentos judiciales. Falta de contacto puede retrasar el inicio de servicios.',
    otherGuardianReachOutNoteSchool: 'Si comparte la custodia o los derechos de decisión médica, el otro tutor debe completar y firmar sus propios formularios para los niños de esta inscripción. Ingrese su correo para enviar una invitación por separado. Si solo tiene teléfono o documentos judiciales, nuestro equipo dará seguimiento para obtener su consentimiento.',
    otherGuardianCourtDocsLabel: 'Subir documentos judiciales (cifrados)',
    otherGuardianCourtDocsHelp: 'Los archivos se guardan cifrados.',
    otherGuardianViewConsent: 'Ver detalles de custodia y consentimiento',
    chooseFiles: 'Elegir archivos',
    noFileChosen: 'Ningún archivo elegido',
    emailPdfCopy: 'Enviar PDF',
    sendPdfElsewhere: 'Enviar una copia a otro correo',
    portalLoginTitle: 'Su acceso al portal',
    portalLoginSkip: 'Lo haré después',
    emailLoginDetails: 'Enviar estos datos de acceso',
    loginDetailsSent: 'Datos de acceso enviados. Mantenga ese correo privado.',
    otherGuardianInviteTitle: 'Contacto del otro tutor',
    otherGuardianInviteLead: 'Nuestro equipo se comunicará en su nombre para que completen su propia admisión. No verán lo que usted envió.',
    otherGuardianInviteLeadSchool: 'Nuestro equipo dará seguimiento para que el otro padre o tutor complete sus propios formularios. No verán lo que usted envió. No se crea un inicio de sesión automáticamente.',
    otherGuardianInviteQueuedSchool: 'Su admisión quedó en cola para que nuestro equipo la envíe cuando esté lista. Daremos seguimiento.',
    otherGuardianInviteEmailed: 'Les enviamos un correo a {email}.',
    otherGuardianInvitePhoneFollowUp: 'Tenemos su teléfono — nuestro equipo llamará para iniciar su admisión.',
    coGuardianIsolatedTitle: 'Su propia inscripción como tutor',
    coGuardianIsolatedLead: 'Esta invitación incluye solo a los menores indicados por quien le invitó. Para inscribir a otro menor, contacte al equipo de atención. Complete sus propios acuerdos, observaciones y expectativas para los dependientes indicados. Su equipo puede revisar sus respuestas por separado. Esto no reemplaza los datos de identificación del menor ni revela el formulario privado del otro padre o madre. Use su propio correo para su cuenta del portal.',
    whoIsThisForTitle: '¿Para quién es esto?',
    whoIsThisForLead: 'Esto nos ayuda a mostrar las preguntas correctas y preparar la cuenta adecuada.',
    chooseWhoForToContinue: 'Elija si lo completa para usted o para otra persona.',
    letsStartWithBasics: 'Empecemos con lo básico.',
    letsGetIntakeStarted: 'Empecemos su inscripción',
    letsGetIntakeStartedLead: 'Comience con unos datos sobre usted. Le guiaremos en los siguientes pasos y podrá guardar y volver cuando quiera.',
    yourFamily: 'Su familia',
    hipaaProtected: 'Protegido por HIPAA',
    hipaaProtectedDetail: 'Su información de salud se mantiene segura y confidencial.',
    yourInfoSecure: 'Su información está segura',
    yourInfoSecureDetail: 'Usamos cifrado y protecciones de estándar industrial.',
    onlyTakesMinutes: 'Solo toma unos minutos',
    saveAndReturnLater: 'Guarde y vuelva más tarde',
    saveAndReturnLaterDetail: 'Su progreso se guarda a medida que avanza.',
    realPeopleRealSupport: 'Personas reales. Apoyo real.',
    relationshipToClient: 'Parentesco con el cliente',
    selectRelationship: 'Seleccione el parentesco',
    relationshipParent: 'Padre / Madre',
    relationshipMother: 'Madre',
    relationshipFather: 'Padre',
    relationshipLegalGuardian: 'Tutor legal',
    relationshipStepParent: 'Padrastro / Madrastra',
    relationshipStepmother: 'Madrastra',
    relationshipStepfather: 'Padrastro',
    relationshipFosterParent: 'Padre o madre de crianza',
    relationshipGrandparent: 'Abuelo / Abuela',
    relationshipOther: 'Otro',
    childFirstName: 'Nombre del niño',
    childLastName: 'Apellido del niño',
    sameAsMe: 'Igual que yo',
    sameAsChild: 'Igual que {name}',
    officeChildN: 'Niño/a',
    contactSupportLink: 'Contactar a soporte.',
    whatYoullNeed: 'Qué va a necesitar',
    needContactInfo: 'Información de contacto',
    needInsurance: 'Tarjeta de seguro (si aplica)',
    needConcerns: 'Una breve descripción de sus preocupaciones',
    whatToExpect: 'Qué esperar',
    expectTime: 'Unos 10–15 minutos para comenzar',
    expectSecure: 'Seguro y confidencial',
    expectSaveReturn: 'Guarde y vuelva cuando quiera',
    dateOfBirth: 'Fecha de nacimiento',
    yourPhone: 'Número de teléfono',
    inDepthIntakePacket: 'Paquete de inscripción de clientes',
    whyWeAsk: 'Por qué lo preguntamos',
    whyWeAskWhoFor: 'Así preparamos el paquete correcto. Sus respuestas se mantienen privadas.',
    whyWeAskBasics: 'Solo lo esencial para poder contactarle y asignar el cuidado adecuado.',
    saveAndComeBackLater: 'Guardar y volver más tarde',
    progressSavedComeBack: 'Progreso guardado de forma segura. Use el mismo enlace para continuar.',
    copyReturnLinkTitle: 'Copie su enlace temporal de regreso',
    copyReturnLinkBodyAgreed: 'Este enlace privado le permite terminar esta admisión en este u otro dispositivo durante 10 días, el mismo plazo del acceso con recordatorios. Después, el enlace caduca y tendrá que empezar de nuevo. Los registros guardados se conservan.',
    copyReturnLinkBodyDeclined: 'Este enlace privado le permite terminar esta admisión en este u otro dispositivo durante 12 horas, el mismo plazo de una sesión sin correos de recordatorio. Después, el enlace caduca y tendrá que empezar de nuevo. Los registros guardados se conservan.',
    copyReturnLinkHipaa: 'No publique este enlace, no lo envíe a una bandeja compartida ni lo reenvíe a otra persona. Quien tenga el enlace puede ver la información de salud que usted escribió. No guardamos este paquete en el navegador.',
    copyTemporaryLink: 'Copiar enlace temporal',
    copied: 'Copiado',
    close: 'Cerrar',
    skipEmptyConfirm: 'Algunas preguntas siguen vacías. ¿Seguro que quiere omitirlas y pasar a la siguiente página?',
    skipEmptyContinue: 'Omitir y continuar',
    officeSkipSplashSupport:
      'Notamos que omitió todas las entradas opcionales ¡y le apoyamos! Su proveedor preguntará esto en su primera sesión.',
    officeSkipSplashSkip: 'Omitir ahora',
    officeSkipSplashSkipHint: 'Solo mostrarme la información esencial/obligatoria',
    officeSkipSplashContinue: 'Continuar como de costumbre',
    personalizedCare: 'Cuidado personalizado',
    personalizedCareBody: 'Sus respuestas nos ayudan a elegir formato, horario y el clínico adecuado.',
    privateAndSecure: 'Privado y seguro',
    privateAndSecureBody: 'Su información está cifrada y solo se comparte con su equipo de cuidado.',
    youreInControl: 'Usted tiene el control',
    youreInControlBody: 'Puede guardar su progreso y volver más tarde con el mismo enlace.',
    almostThere: 'Ya casi termina',
    almostThereBody: 'Quedan unas páginas. Puede guardar y volver cuando quiera.',
    sectionsInThisPacket: '{count} secciones en este paquete',
    esignDisclosureTitle: 'Divulgación de la Ley ESIGN',
    esignDisclosureBody: 'Al continuar, usted consiente firmar electrónicamente estos documentos y recibir registros electrónicos. Puede solicitar copias en papel a la organización.',
    formIdleClearHint: 'La mayoría de las familias tardan unos 15 minutos en empezar. Las respuestas guardadas permanecen con esta inscripción 10 días si acepta recordatorios, o 12 horas si no acepta.',
    sendAMessage: 'Enviar un mensaje',
    needHelpSendMessage: '¿Necesita ayuda? Enviar un mensaje',
    needHelp: '¿Necesita ayuda?',
    needHelpModalBody: 'Envíe un mensaje a nuestro equipo. Le responderemos por correo electrónico.',
    notYourSchool: '¿No es su escuela?',
    intakeAndRegistration: 'Inscripción',
    schoolRoi: 'Autorización escolar (ROI)',
    signingLinkAssigned: 'Este enlace de firma ya está asignado a este cliente.',
    releaseOfInformation: 'Autorización de divulgación de información',
    whoIsIntakeFor: '¿Para quién es esta admisión?',
    myself: 'Para mí',
    myDependents: 'Mi(s) dependiente(s)',
    yourFirstName: 'Su nombre',
    guardianFirstName: 'Nombre del tutor',
    yourLastName: 'Su apellido',
    guardianLastName: 'Apellido del tutor',
    yourEmail: 'Su correo electrónico',
    guardianEmail: 'Correo electrónico del tutor',
    yourPhoneOptional: 'Su teléfono (opcional)',
    guardianPhoneOptional: 'Teléfono del tutor (opcional)',
    relationship: 'Parentesco',
    relationshipPlaceholder: 'ej., Padre, Madre',
    notice: 'Aviso',
    guardianQuestions: 'Preguntas del tutor',
    yourQuestions: 'Sus preguntas',
    oneTimeQuestions: 'Preguntas únicas',
    oneTimeQuestionsDesc: 'Estas preguntas se hacen una vez para toda la admisión.',
    selectOption: 'Seleccione una opción',
    client: 'Cliente',
    clients: 'Clientes',
    clientFirstName: 'Nombre del cliente',
    clientLastName: 'Apellido del cliente',
    clientNameUsesYours: 'El nombre del cliente usará su nombre y apellido.',
    organizationId: 'ID de organización',
    clientQuestions: 'Preguntas del cliente',
    clientQuestionsDesc: 'Estas preguntas se repiten para cada cliente.',
    addAnotherChild: 'Agregar otro hijo',
    addAnotherDesc: 'Agregue otro cliente o continúe abajo.',
    multiClientPlanTitle: '¿Cuántos niños va a inscribir hoy?',
    multiClientPlanDesc: 'Elija ahora para no tener que volver a llenar las respuestas más tarde. Puede cambiar esto en cualquier momento antes de enviar.',
    multiClientPlanOne: 'Solo un niño',
    multiClientPlanMultiple: 'Dos o más niños (una sola sesión de firma compartida)',
    multiClientConsentTitle: 'Agregar otro niño',
    multiClientConsentBody: 'Antes de agregar otro niño al mismo paquete, confirme que entiende:',
    multiClientConsentBullet1: 'Firmará cada formulario una sola vez. Las mismas firmas y autorizaciones se aplicarán a cada niño que agregue.',
    multiClientConsentBullet2: 'Cada niño recibirá su propio paquete firmado, completado automáticamente con su nombre, fecha de nacimiento y otros datos.',
    multiClientConsentBullet3: 'Puede solicitar cambios más adelante comunicándose con nuestra oficina.',
    multiClientConsentAccept: 'Sí, las mismas firmas se aplican a ambos niños',
    multiClientConsentDecline: 'No, quiero firmar por separado para cada niño',
    multiClientConsentConfirmed: 'Usted aceptó que las firmas y autorizaciones se aplican a todos los niños agregados aquí.',
    multiClientDeclineNotice: 'No hay problema. Termine primero el paquete de este niño. Luego puede iniciar un paquete nuevo desde el mismo enlace para firmar por separado para el otro niño.',
    multiClientDeclineDismiss: 'Entendido',
    additionalQuestions: 'Preguntas adicionales',
    remove: 'Eliminar',
    clientN: 'Cliente',
    yourInformation: 'Su información',
    information: 'Información',
    iConsentContinue: 'Acepto y continúo',
    saving: 'Guardando...',
    enterSsn: 'Ingrese SSN',
    enterValue: 'Ingrese valor',
    signContinue: 'Firmar y continuar',
    markReviewedContinue: 'Marcar revisado y continuar',
    continue: 'Continuar',
    submitting: 'Enviando...',
    protectedByRecaptcha: 'Protegido por reCAPTCHA',
    verifyHumanFirst: 'Por favor verifique que es humano primero, luego complete el formulario a continuación.',
    completeCaptchaToContinue: 'Complete la verificación para continuar.',
    captchaExpiryHint: 'La verificación expira después de 2 minutos. Si el formulario tarda más, complétela nuevamente antes de enviar.',
    captchaRetry: 'La verificación expiró o falló. Por favor complete el captcha nuevamente.',
    guardianInfo: 'Información del tutor',
    yourInformation: 'Su información',
    guardianFirst: 'Nombre del tutor',
    guardianLast: 'Apellido del tutor',
    guardianPhone: 'Teléfono del tutor',
    completionEmailFailed: 'Sus documentos se completaron, pero no pudimos enviar el correo de confirmación. Use los botones de descarga a continuación.',
    draftRestored: 'Retomando su progreso guardado.',
    yes: 'Sí',
    no: 'No',
    clinicalIntakeSummary: 'Resumen de admisión clínica',
    clinicalResponses: 'Respuestas clínicas',
    noClinicalResponses: 'No se capturaron respuestas clínicas.',
    noAnswersCaptured: 'No se capturaron respuestas.',
    required: 'Requerido',
    optional: 'Opcional',
    reference: 'Referencia',
    waiveProfessionalReferences: 'Renuncio a proporcionar referencias profesionales.',
    video: 'Video',
    joinLink: 'Enlace para unirse',
    cost: 'Costo',
    organizationRequired: 'Se requiere la organización.',
    guardianRequired: 'Se requieren el nombre del tutor y el correo electrónico del tutor.',
    completeCaptcha: 'Por favor complete la verificación de captcha.',
    captchaFailed: 'La verificación de captcha falló. Por favor complete el captcha nuevamente e intente de nuevo.',
    noDocumentSelected: 'No se seleccionó ningún documento.',
    documentUnavailableTitle: 'Documento no disponible',
    documentUnavailableBody: 'No se pudo cargar este acuerdo. Intente de nuevo o contacte a la práctica para obtener ayuda. Debe revisar y firmar el acuerdo antes de continuar.',
    retryDocument: 'Intentar cargar el acuerdo de nuevo',
    loadingDocument: 'Cargando el acuerdo…',
    reviewAllPages: 'Por favor revise todas las páginas antes de continuar.',
    reviewAllPagesSkip: 'Por favor revise todas las páginas antes de continuar. Puede saltar a la página de firma si es necesario.',
    skipToSignaturePage: 'Ir a la última página',
    useSavedSignature: 'Usar firma guardada para firmar este documento',
    reviewAllPagesBeforeSigning: 'Por favor haga clic en Siguiente en el documento para revisar todas las páginas antes de firmar.',
    signatureRequired: 'Se requiere firma.',
    completeRequiredFields: 'Por favor complete todos los campos requeridos antes de continuar.',
    cancelDeleteConfirm: 'Cancelar esta inscripción la detiene sin enviarla. No recibirá recordatorios para completarla y su enlace para continuar dejará de funcionar. La organización conserva los registros guardados. Para completarla y enviarla, elija Seguir completando la inscripción.',
    restartConfirm: '¿Reiniciar esta admisión y borrar todos los campos?',
    endSessionConfirm: '¿Terminar esta sesión y borrar esta admisión de este navegador?',
    keepWorking: 'Seguir trabajando',
    unableToStartSession: 'No se pudo iniciar una nueva sesión de admisión. Por favor intente de nuevo.',
    dailyLimitReached: 'Se alcanzó el límite diario de inicio de admisión. Por favor intente mañana.',
    pressEnterToContinue: 'Presione Enter ↵ para continuar',
    thankYou: '¡Gracias!',
    youreAllSet: 'Todo listo.',
    weReceivedYourPacket: 'Hemos recibido su inscripción.',
    officeCompleteFollowup: 'Un miembro de nuestro equipo revisará su información y se comunicará en 1–2 días hábiles.',
    confirmationEmailSent: 'Correo de confirmación enviado',
    personalizedMatch: 'Asignación personalizada',
    personalizedMatchBody: 'Identificaremos el proveedor adecuado para usted.',
    wellReachOut: 'Nos comunicaremos',
    wellReachOutBody: 'Le contactaremos en 1–2 días hábiles.',
    wereHereToHelp: 'Estamos aquí para ayudar',
    wereHereToHelpBody: '¿Preguntas mientras tanto? Escríbanos cuando guste.',
    whatHappensNext: '¿Qué sigue?',
    officeNextReview: 'Revisión:',
    officeNextReviewBody: 'Nuestro equipo de atención revisará su inscripción.',
    officeNextMatch: 'Asignación:',
    officeNextMatchBody: 'Identificaremos el proveedor adecuado para usted.',
    officeNextConnect: 'Conexión:',
    officeNextConnectBody: 'Nos comunicaremos en 1–2 días hábiles.',
    officeNextStart: 'Comenzar:',
    officeNextStartBody: 'Cuando todo esté listo, le ayudaremos a agendar.',
    savePacketSummary: 'Descargue un PDF con marca de lo que envió: respuestas, firmas, aprobaciones y datos de firma electrónica.',
    downloadSummary: 'Descargar PDF',
    downloadSummaryUnavailable: 'Este resumen aún no está disponible. Inténtelo de nuevo en un momento.',
    preparingPdf: 'Preparando PDF…',
    nextSteps: 'Próximos pasos',
    officeAsideReview: 'Revise su información',
    officeAsideReachOut: 'Nos comunicaremos',
    officeAsideFit: 'Encuentre su ajuste',
    officeAsideJourney: 'Comience su camino',
    questionsInMeantime: '¿Preguntas mientras tanto?',
    contactSupport: 'Contactar a soporte',
    officeCompleteSubmitted: 'Su inscripción se envió correctamente. Gracias por tomarse el tiempo de compartirlo con nosotros.',
    officeSummaryComing: 'Su equipo de atención ya tiene su paquete. Puede descargar un PDF con la marca de la organización abajo.',
    successfullySubmitted: 'Enviado correctamente',
    applicationSubmittedTitle: 'Solicitud enviada',
    youreRegistered: '¡Está registrado/a!',
    intakeThankYouWithName: '🎉 ¡Gracias, {name}!',
    intakeThankYouNoName: '🎉 ¡Gracias!',
    intakeThankYouGlad: 'Nos alegra mucho que haya elegido',
    intakeThankYouLead: 'Su envío está en camino — nos comunicaremos lo antes posible para darle la bienvenida y confirmar los siguientes pasos.',
    submittedFor: 'Enviado para:',
    intakeConfirmationEmailedTo: 'Se envió una confirmación con sus documentos completados a {email}.',
    intakeConfirmationEmailed: 'Se envió una confirmación con sus documentos completados a su correo.',
    intakeEmailFailedTo: 'No se pudo enviar el correo a {email}. Aún puede ver o descargar su paquete abajo.',
    intakeEmailFailed: 'No se pudo enviar el correo. Aún puede ver o descargar su paquete abajo.'
  }
};

const route = useRoute();
const router = useRouter();
const applicationProps = defineProps({ applicationPublicKey: String, hiringContext: Object });
const publicKey = applicationProps.applicationPublicKey || route.params.publicKey;
const returnToPath = computed(() => {
  const raw = String(route.query.returnTo || '').trim();
  if (!raw.startsWith('/')) return '';
  // Only allow same-origin relative paths (no protocol / open redirect)
  if (raw.includes('://') || raw.includes('//')) return '';
  // Pre-hire portal return OR practitioner packet wizard return
  if (raw.startsWith('/pre-hire/')) return raw;
  if (/^\/[^/]+\/packet\/[A-Za-z0-9_-]+/.test(raw)) return raw;
  if (/^\/family-documents\/[A-Za-z0-9]+$/.test(raw)) return raw;
  if (/^\/[^/]+\/family-documents\/[A-Za-z0-9]+$/.test(raw)) return raw;
  return '';
});
// Back-compat alias used by thank-you CTA
const prehireReturnTo = returnToPath;
const isLocalhostRecaptcha = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const LOCALHOST_TEST_RECAPTCHA_SITE_KEY = '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI';
const authStore = useAuthStore();
// Keep link initialized before any computed/translation helpers that read link.value.
// Prevents TDZ crashes in production minified bundles.
const link = ref(null);
const isTutoringEnrollment = computed(() => isTutoringIntake(link.value));
const isBridgeEnrollment = computed(() => isBridgeIntake(link.value));
// Must be declared before dfProgressSteps / shellCoverMode — watch(dfProgressIndex)
// reads those computeds during setup and TDZ-crashes the whole packet (white screen).
const isJobApplication = computed(() => String(link.value?.form_type || '').toLowerCase() === 'job_application');
const step = ref(-1);
const inPageLocale = ref(i18n.global.locale.value);
const userChoseLocale = ref(false);
const SCHOOL_ON_ABOUT_KEYS = new Set(['child_grade', 'school_grade']);
const SAFETY_DENY_ALL_KEYS = [
  'hurt_another_person',
  'talked_hurting_someone',
  'runaway_unsafe',
  'self_harm',
  'talked_wanting_to_die',
  'wanting_to_die_current',
  'asq_1',
  'asq_2',
  'asq_3',
  'asq_4',
  'asq_5',
  'means_firearms',
  'means_medications',
  'means_other'
];

function sanitizeOfficeIntakeSteps(steps = []) {
  return (Array.isArray(steps) ? steps : []).flatMap((step) => {
    if (!step) return [];
    const id = String(step.id || '');
    const label = String(step.label || '');
    if (String(step.type || '') === 'upload' && /custody/i.test(`${id} ${label}`)) return [];
    const fields = Array.isArray(step.fields) ? step.fields : null;
    if (!fields) return [step];
    let nextFields = fields;
    if (/about_child/i.test(id) || /^about /i.test(label)) {
      nextFields = nextFields.filter((f) => !SCHOOL_ON_ABOUT_KEYS.has(String(f?.key || '')));
    }
    // Adult/self safety: deny-all must set "feel physically safe?" to Yes (safe), not No.
    // Dependent/child safety: deny-all sets concern items to No.
    const audience = String(step.audience || '').trim().toLowerCase();
    const isAdultSelfSafety =
      audience === 'self'
      || /counseling_self_safety/i.test(id)
      || (/safety/i.test(id) && !/child|dependent|guardian/i.test(`${id} ${audience}`));
    if (/safety/i.test(id) && !isAdultSelfSafety) {
      const denyIdx = nextFields.findIndex((f) => f?.key === 'safety_deny_all' || f?.type === 'deny_all');
      if (denyIdx < 0) {
        nextFields = [
          {
            id: 'field_safety_deny_all',
            key: 'safety_deny_all',
            type: 'deny_all',
            label: 'Deny all — none of these safety concerns apply',
            helperText: 'Sets every safety question below to No.',
            denyAllValue: 'no',
            denyAllKeys: [...SAFETY_DENY_ALL_KEYS]
          },
          ...nextFields
        ];
      } else if (!Array.isArray(nextFields[denyIdx]?.denyAllKeys) || !nextFields[denyIdx].denyAllKeys.length) {
        nextFields = nextFields.map((f, i) => (
          i === denyIdx
            ? { ...f, type: 'deny_all', denyAllValue: f.denyAllValue || 'no', denyAllKeys: [...SAFETY_DENY_ALL_KEYS] }
            : f
        ));
      }
    } else if (/safety/i.test(id) && isAdultSelfSafety) {
      const adultDenyKeys = [
        'feel_physically_safe',
        'afraid_someone_may_hurt_you',
        'safety_immediate_danger',
        'hurt_yourself_past',
        'suicide_attempt_ever',
        'cssrs_1',
        'cssrs_2',
        'cssrs_3',
        'cssrs_4',
        'cssrs_5',
        'cssrs_6'
      ];
      const adultDenyField = {
        id: 'field_safety_deny_all',
        key: 'safety_deny_all',
        type: 'deny_all',
        label: 'Deny all — none of these safety concerns apply',
        helperText: 'Sets every safety question below to the no-concern answer.',
        denyAllValue: 'no',
        denyAllOverrides: { feel_physically_safe: 'yes' },
        denyAllKeys: adultDenyKeys
      };
      const denyIdx = nextFields.findIndex((f) => f?.key === 'safety_deny_all' || f?.type === 'deny_all');
      if (denyIdx < 0) {
        nextFields = [adultDenyField, ...nextFields];
      } else {
        nextFields = nextFields.map((f, i) => (
          i === denyIdx
            ? {
                ...f,
                type: 'deny_all',
                denyAllValue: f.denyAllValue || 'no',
                denyAllOverrides: {
                  feel_physically_safe: 'yes',
                  ...(f.denyAllOverrides && typeof f.denyAllOverrides === 'object' ? f.denyAllOverrides : {})
                },
                denyAllKeys: Array.isArray(f.denyAllKeys) && f.denyAllKeys.length
                  ? f.denyAllKeys
                  : adultDenyKeys
              }
            : f
        ));
      }
    }
    return [{ ...step, fields: nextFields }];
  });
}

const intakeSteps = computed(() => {
  const rawSteps = Array.isArray(link.value?.intake_steps) ? link.value.intake_steps : [];
  const raw = link.value?.care_invitation ? rawSteps.filter(s => s.type !== 'provider_match') : rawSteps;
  let steps = Number(link.value?.inherits_office_master || 0) === 1
    ? sanitizeOfficeIntakeSteps(raw)
    : raw;
  if(link.value?.care_invitation)steps=steps.filter(s=>s.type!=='provider_match');
  if (isSchoolScopedIntake.value) {
    const pagedKeys = new Set(steps.flatMap(s => s.fields || []).map(f => f.key));
    const extraClientFields = (link.value?.intake_fields || []).filter(f =>
      (f.scope || 'client') === 'client' && !pagedKeys.has(f.key)
      && !['client_first', 'client_last', 'client_full_name', 'client_name'].includes(f.key)
      && !isLegacySchoolCustodyField(f) && (f.label || f.type === 'info')
    );
    if (extraClientFields.length) steps = [{ id: 'school_client_details', type: 'questions', label: 'About this child', repeatPerClient: true, fields: extraClientFields }, ...steps];
    steps = (Array.isArray(steps) ? steps : []).map((step) => {
      const fields = Array.isArray(step?.fields) ? step.fields : null;
      if (!fields) return step;
      const nextFields = fields.filter((f) => {
        const key = String(f?.key || '').trim();
        if (otherGuardianStartFieldKeys.has(key)) return false;
        return !isLegacySchoolCustodyField(f);
      });
      return nextFields.length === fields.length ? step : { ...step, fields: nextFields };
    });
  }
  if (isTutoringEnrollment.value) {
    const evaluation = ['assessment','evaluation'].includes(link.value?.form_type);
    steps = tutoringIntakeSteps(steps.filter(step => step.id !== 'learning_evaluation_goals'), { locale: intakeLocale.value });
    if (evaluation) steps = academicEvaluationSteps(steps);
  }
  if(String(link.value?.master_channel||'').toLowerCase()==='tutoring'&&!steps.some(s=>s.id==='learning-enrollment')){
    steps=[learningEnrollmentStep,...steps];
  }
  return steps.map((s, index) => ({ ...s, id: s.id || `${s.type}_${index}` }));
});
const hasDocumentTranslationMap = computed(() => {
  const map = link.value?.document_translation_map;
  return map != null && typeof map === 'object' && Object.keys(map).length > 0;
});

const isSuperAdmin = computed(() => String(authStore.user?.role || '').toLowerCase() === 'super_admin');

const linkedLanguageSwitching = ref(false);

const spanishQuestionLabelsEnabled = computed(() => spanishQuestionLabelsEnabledFromLink(link.value));

const looksLikeOfficeIntake = computed(() =>
  looksLikeOfficeIntakeFromRoute({ link: link.value, publicKey })
);

// Public enrollment stays in family mode even when a staff session exists in
// another tab. Administrative tooling is an explicit, scoped preview only.
const canBypassIntakeRequired = computed(() => canUseDevFill.value);

const intakeAgencyId = computed(() => Number(link.value?.agency_id || link.value?.organization_id || 0) || null);

const canUseDevFill = computed(() => {
  if (route.query.staffPreview !== '1' || !authStore.isAuthenticated) return false;
  const user = authStore.user;
  const role = String(user?.role || '').toLowerCase();
  if (!['admin', 'super_admin'].includes(role)) return false;
  if (role === 'super_admin') return true;
  const agencyId = intakeAgencyId.value;
  if (!agencyId) return false;
  const lists = [user?.agencyIds, user?.agencies, user?.agencyId];
  try {
    const stored = JSON.parse(localStorage.getItem('userAgencies') || 'null');
    if (stored) lists.push(stored);
  } catch { /* ignore */ }
  return lists.some((list) =>
    Array.isArray(list)
      ? list.some((a) => Number(a?.id ?? a) === agencyId)
      : Number(list) === agencyId
  );
});
const isAssistedIntakeSession = computed(() => canBypassIntakeRequired.value);
const devFillUsed = ref(false);

const showFullPageLoading = computed(() =>
  loading.value
  && !fatalError.value
);

const storesPhiInBrowser = computed(() => false);

/** Agency-published EN/ES masters overlay this school shell — do not live-translate. */
const usesSchoolMaster = computed(() => {
  const l = link.value;
  if (!l) return false;
  if (Number(l.master_form_id || 0) > 0) return true;
  if (Number(l.inherits_school_master || 0) === 1) return true;
  if (l.has_spanish_master === true) return true;
  return false;
});

/** In-page EN/ES switch for document maps and/or admin-saved question labels. */
const hasInPageSpanish = computed(
  () =>
    usesSchoolMaster.value
    || hasDocumentTranslationMap.value
    || spanishQuestionLabelsEnabled.value
    || String(link.value?.form_type || '').toLowerCase() === 'smart_school_roi'
);

const currentFormLanguage = computed(() => {
  if (!link.value) return inPageLocale.value;
  if (linkLooksLikeOfficeIntake(link.value) || hasInPageSpanish.value) {
    return inPageLocale.value === 'es' ? 'es' : 'en';
  }
  const code = String(link.value?.language_code || 'en').toLowerCase();
  return code.startsWith('es') ? 'es' : 'en';
});

const linkedLanguageEnglishPublicKey = ref('');

/**
 * Content-addressed translation cache for all inline strings (field labels,
 * descriptions, option text, waiver headings, etc.) that live as JSON inside
 * intake_fields and cannot be addressed via the row-based translations API.
 * keyed by original English text → translated text.
 */
const stringTranslations = ref({});
const stringTranslationsLoading = ref(false);
let stringTranslationRequestId = 0;
const stringTranslationCache = new Map();

// Provide the translation map to all child components (insurance, waiver, etc.)
// so they can translate their own hardcoded strings without prop-drilling.
provide('intakeStringTranslations', stringTranslations);

/** Look up a translated string; returns original if no translation found. */
const tx = (text) => {
  const s = String(text || '');
  if (intakeLocale.value !== 'es') return s;
  return lookupStructuredIntakeTranslation(s, stringTranslations.value);
};

const txFmt = (template, vars = {}) =>
  txFmtStructuredIntake(template, vars, stringTranslations.value, intakeLocale.value);

/** Question label / helper with admin-saved Spanish overrides when enabled. */
const interpolateChildTokens = (str, clientIndex = currentFlowStep.value?.clientIndex) => {
  const name = childDisplayName(clientIndex);
  return String(str || '')
    .replace(/\{memberName\}/gi, name)
    .replaceAll('{childName}', name)
    .replaceAll('{CHILDNAME}', name)
    .replaceAll('{ChildName}', name)
    .replaceAll('[Child Name]', name);
};

const requiresOriginalInstrumentLanguage = field => isOfficeInDepthIntake.value
  && preserveOriginalOfficeInstrument(field, intakeLocale.value);
const txField = (field, prop = 'label') => {
  if (!field) return '';
  if(prop==='label' && field.uiLabel)return interpolateChildTokens(field.uiLabel);
  const safety = asqFieldCopy(field, {locale:intakeLocale.value,self:intakeForSelf.value === true});
  if (safety?.[prop]) return safety[prop];
  const publishedSpanish = isOfficeInDepthIntake.value && intakeLocale.value === 'es' ? officeSpanishScreenField(field) : null;
  if (publishedSpanish?.[prop]) return interpolateChildTokens(publishedSpanish[prop]);
  if (requiresOriginalInstrumentLanguage(field)) return interpolateChildTokens(field[prop] || '');
  const stored = storedSpanishFieldText(
    field,
    prop,
    intakeLocale.value,
    spanishQuestionLabelsEnabled.value
  );
  if (stored) return interpolateChildTokens(stored);
  const en =
    prop === 'label' ? String(field.label || field.key || '').trim() : String(field[prop] || '').trim();
  if (prop === 'helperText' && en.trim().toLowerCase() === 'optional') return 'Optional';
  return interpolateChildTokens(tx(en));
};

const txOption = (opt) => {
  if (!opt) return '';
  const stored = String(opt.labelEs || '').trim();
  const en = String(opt.label || opt.value || '').trim();
  if (stored && intakeLocale.value === 'es' && spanishQuestionLabelsEnabled.value && isActuallyTranslated(stored, en)) return stored;
  return tx(en);
};

const translatedQuestionOptions = (field) => {
  const safety = asqFieldCopy(field, {locale:intakeLocale.value,self:intakeForSelf.value === true});
  if (safety) return safety.options;
  const publishedSpanish = isOfficeInDepthIntake.value && intakeLocale.value === 'es' ? officeSpanishScreenField(field) : null;
  return (field?.options || []).map(opt => ({
    value: opt.value ?? opt.label,
    label: publishedSpanish?.options?.find(item => String(item.value) === String(opt.value))?.label
      || (requiresOriginalInstrumentLanguage(field) ? String(opt.label || opt.value || '') : txOption(opt))
  }));
};

/**
 * Collect every string that needs translating from the form's intake fields
 * plus static waiver labels and ESIGN text, then batch-translate them all.
 */
async function fetchStringTranslations() {
  const l = link.value;
  const schoolIntakeShell = String(l?.scope_type || '').toLowerCase() === 'school'
    && String(l?.form_type || 'intake').toLowerCase() === 'intake';
  if (usesSchoolMaster.value || schoolIntakeShell) {
    stringTranslationRequestId += 1;
    stringTranslations.value = {};
    return;
  }
  if (intakeLocale.value !== 'es') {
    stringTranslationRequestId += 1;
    stringTranslations.value = {};
    return;
  }
  try {
    const strings = new Set();
    const addString = (value) => {
      const text = String(value || '').trim();
      if (text) strings.add(text);
    };
    const collectDynamicStrings = (value) => {
      if (!value) return;
      if (typeof value === 'string') return;
      if (Array.isArray(value)) {
        for (const item of value) collectDynamicStrings(item);
        return;
      }
      if (typeof value !== 'object') return;
      // Scored instruments require their published language edition, never an API paraphrase.
      if (isOfficeInDepthIntake.value && value.instrument) return;
      for (const [key, child] of Object.entries(value)) {
        if (['label', 'title', 'description', 'helperText', 'placeholder', 'summaryText', 'authorizationNotice'].includes(key)) {
          addString(child);
        } else if (key === 'options' || key === 'fields' || key === 'groups' || key === 'steps') {
          collectDynamicStrings(child);
        } else if (child && typeof child === 'object') {
          collectDynamicStrings(child);
        }
      }
    };

    // Intake fields (guardian, client, submission scopes).
    addString(link.value?.title);
    addString(link.value?.description);
    const fields = Array.isArray(link.value?.intake_fields) ? link.value.intake_fields : [];
    const useStored = spanishQuestionLabelsEnabled.value;
    for (const f of fields) {
      if (isOfficeInDepthIntake.value && f?.instrument) continue;
      if (f?.label && !(useStored && isActuallyTranslated(f.labelEs, f.label))) addString(f.label);
      if (f?.description && !(useStored && isActuallyTranslated(f.descriptionEs, f.description))) addString(f.description);
      if (f?.placeholder && !(useStored && isActuallyTranslated(f.placeholderEs, f.placeholder))) addString(f.placeholder);
      if (f?.helperText && !(useStored && isActuallyTranslated(f.helperTextEs, f.helperText))) addString(f.helperText);
      if (Array.isArray(f?.options)) {
        for (const opt of f.options) {
          const optEn = String(opt?.label || opt?.value || '').trim();
          if (opt?.label && !(useStored && isActuallyTranslated(opt.labelEs, optEn))) addString(opt.label);
          if (opt?.value && typeof opt.value === 'string') addString(opt.value);
        }
      }
    }
    collectDynamicStrings(link.value?.intake_steps);

    // Guardian waiver section headings and blurbs.
    const waiverStrings = [
      'Pickup authorization',
      'Walk-home authorization',
      'Emergency contacts',
      'Medical information & allergies',
      'Meals',
      'Use this section ONLY if you authorize your child to walk home alone after this program.',
      'People we may contact if we cannot reach you.',
      'This program does not provide meals. Please plan to bring your own lunch or snacks as needed.',
      'ESIGN Act Disclosure',
      'Most families spend about 15 minutes to get started. Saved answers stay with this enrollment for 10 days if you agree to reminders, or 12 hours if you do not.',
      'The following questions help your provider understand your needs. Your answers are confidential and only visible to your assigned provider.',
      'I agree',
    ];
    for (const l of waiverStrings) strings.add(l);

    // ESIGN disclosure.
    strings.add('ESIGN Act Disclosure');
    strings.add('By continuing, you consent to electronically sign these documents and receive electronic records. You may request paper copies from the organization.');

    // Insurance step strings.
    const insuranceStrings = [
      'I am self-pay',
      '— I don\'t have insurance to bill, or I prefer to pay out of pocket.',
      'Thanks! We\'ll record this as self-pay. You can skip the insurance carrier / member ID fields below and proceed to sign the authorization at the bottom of this page.',
      'Primary Insurance', 'Secondary Insurance',
      'Start by uploading your insurance card images. We will auto-fill what we can, and you can edit anything below.',
      'Insurance Carrier Name',
      'Start typing to search (e.g. Health First Colorado, Aetna…)',
      'Start typing to search…',
      '✓ Medicaid detected — no self-pay cost applies for this program.',
      'If the child has other primary insurance, list that other plan as Primary and add Medicaid under Secondary.',
      'Use My Name', 'Use Guardian Name', 'Use Client 1 Name',
      'Insurance card – front', 'Insurance card – back',
      'Tap to take photo or upload', 'Tap to upload', 'Remove',
      'I do not have my primary insurance card right now',
      'Subscriber Name', 'Child name', 'Parent / Guardian name',
      'For Medicaid-only coverage, this is usually the child.',
      'For private/commercial plans, this is usually the parent/guardian policy holder.',
      'Subscriber ID / Member ID',
      'For Medicaid plans, Member ID is recommended but not required.',
      'Group number (if applicable)', 'Group number',
      'Patient suffix', 'Optional', 'Common on private/commercial plans.',
      'Per-Client Medicaid Member IDs', 'Medicaid Member ID',
      'Enter this client\'s Medicaid ID',
      "Since this intake includes multiple clients, capture each child's Medicaid Member ID so billing is stored correctly per client.",
      'I have secondary insurance to add',
      'This is often where Medicaid is listed when the child also has other primary coverage. TRICARE is generally primary over Medicaid when both are present.',
      'Member ID', 'Subscriber name',
      'Secondary card – front', 'Secondary card – back',
      'Responsible Party (Guarantor)', 'Name: Parent/Guardian',
      'Contact info: captured earlier in intake and used for billing/consent communications.',
      'Please note: Not all insurances are accepted by all providers. If this program or class is not covered by your insurance, we may still submit a claim to your insurer in the event coverage has changed. All payments collected via our web application will be listed as collected outside of our EHR platform and applied to billing claims as necessary. Medicaid (Health First Colorado) clients are enrolled at no cost to the family for eligible programs.',
      'Insurance Authorization & Assignment of Benefits',
      'I authorize', 'to release information to the insurance companies provided on this form in order to submit insurance claims on my behalf.',
      'This authorization extends to the extent necessary to obtain payment for the services provided to me, and includes authorization to release information about mental health, substance use, or HIV diagnoses as required.',
      'In consideration of the services provided to me, I assign all benefits to',
      'I understand that I remain responsible for all amounts due by me, including (but not limited to) copays, coinsurance, deductible amounts, and all services not covered by my insurance plan (including those for which I fail to obtain prior authorization), and mutually agreed-upon services or fees that are deemed not medically necessary.',
      'This is a binding electronic signature. By signing below, you acknowledge that your electronic signature has the same legal effect as a hand-written one. We record your name, the date and time you signed, your IP address, and your browser at finalize time and embed that information in the signed PDF kept on file.',
      'Sign this authorization', 'Apply my signature to this authorization',
      'We\'ll re-use the signature you drew earlier in this session — same legal weight as signing here in pen, and you\'ll see it on the signed PDF.',
      'Signed', 'e-Signature applied', 'source: reused signature from earlier in this session',
      'Sign again',
      'Type your name to sign this authorization', 'Your name',
      '✓ Signed by',
      'You can use whatever name you go by — it does not have to be your legal name. We\'ll capture the date, time, IP, and browser as part of the audit trail.',
    ];
    for (const s of insuranceStrings) strings.add(s);

    // Payment step strings.
    const paymentStrings = [
      'Program cost', 'Payment method',
      'Your payment information is collected securely by',
      'a PCI-compliant payment processor trusted by millions of businesses. Your card details are encrypted and processed directly by this organization\'s payment account. They are never stored unmasked on any server.',
      'Your payment information is stored securely via QuickBooks Payments (Intuit). Card details are encrypted and never stored unmasked on our servers.',
      'You may update or remove your payment method at any time through your guardian portal.',
      'Cardholder name', 'Name as it appears on card', 'Card details',
      'Automatically charge this card at the start of each session (recommended)',
      'If not checked, a Pay & Join step will appear each time before entering a session.',
      'Saving securely…', 'Save payment method',
      'Card number', 'Expiry month', 'Expiry year', 'CVV', 'Billing ZIP code',
    ];
    for (const s of paymentStrings) strings.add(s);

    // Communications step strings.
    const commStrings = [
      'No', 'No - Do not text me',
      'Choose how you would like to receive operational communications. You can update these preferences at any time.',
      'Choose how you would like to receive platform communications. You can update these preferences at any time.',
      'Email Notifications Preference', 'Email Communication Preference',
      'Text Message (SMS) Communication Preference',
      'Please choose what you would like to receive by email from us. If you opt in, we may email you about operational scheduling, internal announcements, and optional platform participation updates. Your email will never be shared or sold to third parties, and you may unsubscribe at any time.',
      'Please choose what you would like to receive emails from us. If you opt in, we may email you about scheduling, appointment reminders, and-if selected-updates about mental health programs and services. Your email will never be shared or sold to third parties, and you may unsubscribe at any time.',
      'Yes - Operational scheduling + internal announcements',
      'Yes - Scheduling + all program communications',
      'Yes - Scheduling only',
      'Yes - Scheduling and appointment reminders',
      'SMS With Your Provider/Care Team',
      'If you choose Yes, you consent to receive service-related text messages through PlotTwistHQ from',
      'follow-up, coordination, and service-related responses). Standard SMS is not end-to-end encrypted. Avoid sending sensitive clinical information by text; use the secure portal for private details. These messages relate to your services at',
      'and, when applicable, your provider/care team (for example, follow-up, coordination, and service-related responses). Standard SMS is not end-to-end encrypted. Avoid sending sensitive clinical information by text; use the secure portal for private details. These messages relate to your services at',
      'By selecting', 'Yes', 'and opting in, you understand and agree to the following:',
      'These messages may be viewed by the care team associated with your provider.',
      'Your provider and our care team are not available for emergencies, and these messages are not monitored in real time. In case of emergency, call 911.',
      'Your provider and our care team are', 'not',
      'available for emergencies, and these messages are not monitored in real time. In case of emergency, call 911.',
      'Your provider will not receive messages outside of their working hours. All messages are confidentially stored within the platform.',
      'PlotTwistHQ is not responsible for, nor independently aware of, the content of direct communications between you and your provider.',
      'You agree not to share confidential third-party information in these messages, and understand that this communication channel does not replace nor constitute clinical care or a therapeutic relationship.',
      'You agree not to share confidential third-party information in these messages, and understand that this communication channel does',
      'replace nor constitute clinical care or a therapeutic relationship.',
      'Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time. Reply HELP for help. Messages are sent from the agency’s registered texting numbers. Additional terms apply —',
      'Terms:', 'Privacy:',
      'Yes - I opt in to provider/care-team texting and agree to the terms above',
      'No - Keep provider texting off',
      'Please note:',
      'Your provider/care team sends these messages through PlotTwistHQ, and you receive/reply to them as standard SMS messages on your phone. If you choose to respond to or initiate a text message with your provider or care team via SMS, you acknowledge and agree that the same terms and conditions outlined above apply to that exchange. Additional terms are always available at',
      'and',
      'Optional Program & Service Updates',
      'If you choose Yes,',
      'may send optional SMS updates through PlotTwistHQ about this agency\'s programs and services (for example, openings, enrollment options, and availability). You may also receive limited updates about relevant affiliate services. Affiliates never receive access to your personal or clinical information through this update channel, and any affiliate program requires its own separate opt-in for communication and registration. Message frequency is no greater than twice per month. Message and data rates may apply. Reply STOP to opt out at any time. Reply HELP for help.',
      'Yes - I want optional updates', 'No - Keep optional updates off',
      'Internal Workforce + School Staff Notifications (Opt-In)',
      'By opting in, you agree to receive SMS/text messages from',
      'through PlotTwistHQ for operational notifications and reminders, internal announcements, and optional polls/voting related to your participation on the platform. Message frequency varies. Message and data rates may apply. Reply STOP to opt out at any time. Reply HELP for help. Support: 833-756-8894 ext. 701 | hq@plottwistco.com.',
      'Yes - I opt in to internal workforce / school staff SMS notifications',
      'No - Keep internal notifications off',
    ];
    for (const s of commStrings) strings.add(s);

    // Demographics step strings.
    const demoStrings = [
      'Please fill in the following information so we can keep your records up to date.',
      'Date of Birth', 'Gender', 'Race / Ethnicity', 'Preferred Language',
      'Prefer not to say', 'Male', 'Female', 'Non-binary', 'Other / self-describe',
      'American Indian or Alaska Native', 'Asian', 'Black or African American',
      'Hispanic or Latino', 'Native Hawaiian or Other Pacific Islander', 'White',
      'Two or more races', 'Select…', 'English', 'Spanish', 'French', 'Mandarin', 'Arabic', 'Other',
      'Street Address', 'Apt / Unit (optional)', 'Zip Code', 'City', 'State', 'Required',
      'Upload file', 'Paste text',
    ];
    for (const s of demoStrings) strings.add(s);
    [
      communicationsIntroText.value,
      communicationsEmailTitle.value,
      communicationsSmsTitle.value,
      communicationsEmailDisclosure.value,
      communicationsSmsDisclosure.value,
      communicationsEmailAllLabel.value,
      communicationsEmailSchedulingOnlyLabel.value,
      communicationsSmsYesLabel.value,
      communicationsProviderTextingTitle.value,
      communicationsProviderTextingIntro.value,
      communicationsProviderTextingClosing.value,
      communicationsProviderTextingYesLabel.value,
      communicationsProviderTextingNoLabel.value,
      communicationsProgramUpdatesTitle.value,
      communicationsProgramUpdatesDisclosure.value,
      communicationsProgramUpdatesYesLabel.value,
      communicationsProgramUpdatesNoLabel.value,
      communicationsWorkforceTitle.value,
      communicationsWorkforceDisclosure.value,
      communicationsWorkforceYesLabel.value,
      communicationsWorkforceNoLabel.value
    ].forEach(addString);

    const arr = [...strings].filter(text => text && !hasStructuredIntakeTranslation(text));
    if (!arr.length) {
      stringTranslations.value = {};
      return;
    }

    const cacheKey = arr.join('\u0001');
    const cached = stringTranslationCache.get(cacheKey);
    if (cached) {
      stringTranslations.value = cached;
      return;
    }

    const requestId = ++stringTranslationRequestId;
    stringTranslationsLoading.value = true;
    const resp = await api.post(
      '/public/translations/translate-strings',
      { strings: arr, lang: 'es' },
      { skipGlobalLoading: true }
    );
    if (requestId !== stringTranslationRequestId || intakeLocale.value !== 'es') return;
    const translations = resp?.data?.translations || {};
    stringTranslationCache.set(cacheKey, translations);
    stringTranslations.value = translations;
  } catch {
    // Fail silently — form still works, just untranslated.
  } finally {
    stringTranslationsLoading.value = false;
  }
}

/**
 * Shows the in-page EN/ES toggle when:
 * - Form has a linked Spanish form (old whole-form approach), OR
 * - Form has a document_translation_map (new per-document approach), OR
 * - We are on the Spanish side and know the English key to return to.
 */
const hasLinkedLanguageToggle = computed(() => {
  if (linkLooksLikeOfficeIntake(link.value)) return true;
  if (usesSchoolMaster.value) return true;
  if (String(link.value?.form_type || '').toLowerCase() === 'smart_school_roi') return true;
  if (spanishQuestionLabelsEnabled.value) return true;
  if (link.value?.linked_es_form?.public_key) return true;
  if (hasDocumentTranslationMap.value) return true;
  if (currentFormLanguage.value === 'es' && linkedLanguageEnglishPublicKey.value) return true;
  return false;
});

const intakeLocale = computed(() => {
  if (!link.value) return inPageLocale.value;
  if (linkLooksLikeOfficeIntake(link.value) || hasInPageSpanish.value) return inPageLocale.value;
  const code = String(link.value?.language_code || 'en').toLowerCase();
  return code.startsWith('es') ? 'es' : 'en';
});

provide('intakeLocale', intakeLocale);
provide('intakeTimeZone', computed(() => link.value?.scheduling_timezone || 'America/Denver'));
provide('enrollmentTranslate', text => tx(translateJoinEnrollment(text, intakeLocale.value)));

const spanishClarificationStep = computed(() => {
  if (intakeLocale.value !== 'es') return null;
  return (intakeSteps.value || []).find((s) => String(s?.type || '').trim() === 'spanish_clarification') || null;
});
const showSpanishClarificationBlock = computed(() => {
  if (step.value !== 1 || intakeLocale.value !== 'es') return false;
  if (spanishClarificationStep.value) return true;
  const scope = String(link.value?.scope_type || '').toLowerCase();
  const formType = String(link.value?.form_type || 'intake').toLowerCase();
  return usesSchoolMaster.value || (scope === 'school' && formType === 'intake');
});
const spanishClarificationCopy = SPANISH_CLARIFICATION_COPY;
const spanishClarificationSections = computed(() => {
  const c = SPANISH_CLARIFICATION_COPY;
  return [
    { key: 'guardianPrefersSpanishOnly', ...c.guardianPrefersSpanishOnly },
    { key: 'clientNeedsSpanishOnly', ...c.clientNeedsSpanishOnly },
    { key: 'interpreterConsent', ...c.interpreterConsent },
    { key: 'sessionPrimaryLanguage', ...c.sessionPrimaryLanguage },
    { key: 'providerLanguagePreference', ...c.providerLanguagePreference },
    { key: 'schoolDayVirtualCoordination', ...c.schoolDayVirtualCoordination },
    { key: 'afterSchoolSpanishVirtual', ...c.afterSchoolSpanishVirtual }
  ];
});
const spanishClarificationMissingKey = ref('');

// Shared intake state must be declared before any watch/computed that reads it.
const clients = ref([
  { firstName: '', lastName: '', dateOfBirth: '' }
]);
const intakeResponses = reactive({
  guardian: {},
  submission: {...providerEnrollmentEntry(route.query),learning: ['bridge','academic-acceleration','tutoring'].includes(route.query.program)?{version:1,program:route.query.program,packageId:String(route.query.packageId||'')}:undefined},
  clients: [{}]
});

const ensureSpanishClarificationShape = () => {
  if (!showSpanishClarificationBlock.value) return;
  if (
    !intakeResponses.submission.spanishClarification
    || typeof intakeResponses.submission.spanishClarification !== 'object'
  ) {
    intakeResponses.submission.spanishClarification = { ...EMPTY_SPANISH_CLARIFICATION_RESPONSE };
  }
};

watch(showSpanishClarificationBlock, (show) => {
  if (show) ensureSpanishClarificationShape();
}, { immediate: true });

watch(
  () => intakeResponses.submission?.spanishClarification,
  () => {
    if (!spanishClarificationMissingKey.value) return;
    const missing = firstMissingSpanishClarificationField(intakeResponses.submission?.spanishClarification);
    if (!missing || missing !== spanishClarificationMissingKey.value) {
      spanishClarificationMissingKey.value = missing || '';
    }
  },
  { deep: true }
);

watch(intakeLocale, () => {
  if (usesSchoolMaster.value) return;
  if (String(link.value?.scope_type || '').toLowerCase() === 'school'
    && String(link.value?.form_type || 'intake').toLowerCase() === 'intake') {
    return;
  }
  fetchStringTranslations();
});
const customMessages = computed(() => link.value?.custom_messages || null);
const t = (key) => {
  const custom = customMessages.value?.[key];
  const message = custom && String(custom).trim() ? String(custom).trim() : INTAKE_TRANSLATIONS[intakeLocale.value]?.[key] ?? INTAKE_TRANSLATIONS.en[key] ?? key;
  return link.value?.master_channel==='tutoring' ? publicEnrollmentCopy(message,intakeLocale.value) : message;
};

const formTypeKey = computed(() => String(link.value?.form_type || '').toLowerCase());
const isInformationOnlyPublicForm = computed(() => formTypeKey.value === 'public_form'
  && isCoachingIntakeLink(link.value) && !Number(link.value?.create_client) && !Number(link.value?.create_guardian)
  && intakeFields.value.length > 0 && templates.value.length === 0 && intakeSteps.value.length === 0);
/** Intake link scoped to a learning class enrollment (not a company event). */
const isProgramEnrollmentIntake = computed(() => {
  const lc = Number(link.value?.learning_class_id || 0);
  const ce = Number(link.value?.company_event_id || 0);
  return lc > 0 && !ce;
});
const beginSubtitleText = computed(() => {
  if (formTypeKey.value === 'smart_school_roi') return t('beginSubtitleSmartRoi');
  if (formTypeKey.value === 'smart_disclosure') return t('beginSubtitleSmartDisclosure');
  const custom = publicIntakeDescription(customMessages.value?.beginSubtitle, '');
  if (custom) return custom;
  if (formTypeKey.value === 'smart_registration' && isProgramEnrollmentIntake.value) {
    return t('beginSubtitleProgramEnrollment');
  }
  if (formTypeKey.value === 'smart_registration') return t('beginSubtitleRegistration');
  if (formTypeKey.value === 'job_application') return t('beginSubtitleJob');
  if (formTypeKey.value === 'medical_records_request') return t('beginSubtitleMedical');
  return t('beginSubtitle');
});

const publicCoverLead = computed(() =>
  formTypeKey.value === 'smart_school_roi' ? beginSubtitleText.value : publicIntakeDescription(tx(link.value?.description), beginSubtitleText.value)
);
const publicFormLead = computed(() => formTypeKey.value === 'smart_school_roi' ? '' : publicIntakeDescription(tx(link.value?.description), ''));

const publicPacketBadge = computed(() => {
  const title = String(link.value?.title || '');
  const inherits = Number(link.value?.inherits_office_master || 0) === 1;
  if (inherits || /in-depth/i.test(title)) return t('inDepthIntakePacket');
  return shellFormSubtitle.value || t('intakeAndRegistration');
});

const boundClient = ref(null);
const asksWhoFor = computed(() => {
  if (isCoachingIntakeLink(link.value)) return false;
  if (Number(link.value?.inherits_school_master || 0) === 1) return false;
  if (looksLikeOfficeIntake.value || linkLooksLikeOfficeIntake(link.value)) return !boundClient.value?.id;
  if (usesSchoolMaster.value) return false;
  const scope = String(link.value?.scope_type || '').toLowerCase();
  if (scope === 'school') return false;
  const ft = String(link.value?.form_type || '').toLowerCase();
  if (ft === 'medical_records_request' || ft === 'job_application') return false;
  return !boundClient.value?.id;
});

const WHO_FOR_STEP = 0.5;

function goToFirstFormStep() {
  step.value = asksWhoFor.value ? WHO_FOR_STEP : 1;
  // Office in-depth start must stay unselected so Who is this for stays on screen
  // until the person chooses. Use looksLikeOfficeIntake (public key) too — the
  // link JSON is not loaded yet when onMounted first calls this, and treating
  // that as a school packet would default to dependent and hide the picker.
  const officeStart = asksWhoFor.value;
  if (intakeForSelf.value === null && !officeStart && !isJobApplication.value && !isMedicalRecordsRequest.value) {
    intakeForSelf.value = false;
  }
}
const beginIntakeButtonText = computed(() => {
  if (formTypeKey.value === 'smart_school_roi') return t('beginIntakeSmartRoi');
  if (formTypeKey.value === 'smart_disclosure') return t('beginIntakeSmartDisclosure');
  const custom = customMessages.value?.beginIntake;
  if (custom && String(custom).trim()) return String(custom).trim();
  if (formTypeKey.value === 'smart_registration') return t('beginIntakeRegistration');
  if (formTypeKey.value === 'job_application') return t('beginIntakeJob');
  if (formTypeKey.value === 'medical_records_request') return t('beginIntakeMedical');
  return t('beginIntake');
});
const loadingText = computed(() => {
  if (formTypeKey.value === 'job_application') return t('loadingLinkJob');
  if (formTypeKey.value === 'medical_records_request') return t('loadingLinkMedical');
  if (formTypeKey.value === 'smart_registration') return t('loadingLinkRegistration');
  if (formTypeKey.value === 'smart_disclosure') return t('loadingLinkDisclosure');
  return t('loadingLink');
});
const defaultTitle = computed(() => {
  if (formTypeKey.value === 'job_application') return t('digitalIntakeJob');
  if (formTypeKey.value === 'medical_records_request') return t('digitalIntakeMedical');
  if (formTypeKey.value === 'smart_registration') return t('digitalIntakeRegistration');
  return t('digitalIntake');
});
const signerLabel = computed(() => {
  if (intakeForSelf.value) return t('signerLabelSelf');
  if (formTypeKey.value === 'job_application') return t('signerLabelApplicant');
  if (formTypeKey.value === 'medical_records_request') return t('signerLabelRequester');
  if (formTypeKey.value === 'smart_registration') return t('signerLabelRegistrant');
  return t('signerLabelGuardian');
});
const emailDeliveryStatus = ref(null);
const completionReservationNotice = ref('');
const completionEmailMessage = computed(() => {
  if (emailDeliveryStatus.value?.essentialConfirmation && emailDeliveryStatus.value?.sent === true) return intakeLocale.value === 'es' ? 'Enviamos una confirmación breve. Sus documentos están disponibles en esta página; no se adjuntaron al correo.' : 'A brief confirmation was emailed. Your documents are available on this page; they were not attached to the email.';
  if (String(emailDeliveryStatus.value?.reason || emailDeliveryStatus.value?.error || '').includes('enrollment_automatic_email_off')) return intakeLocale.value === 'es' ? 'Inscripción guardada. Respetamos su elección de no recibir correo automático. Aún puede solicitar acceso al portal aquí.' : 'Enrollment saved. Automatic email is off as you requested. You can still request portal access here.';
  if (emailDeliveryStatus.value?.attempted && emailDeliveryStatus.value?.sent === false
    && ['failed', 'bounced', 'undelivered', 'blocked'].includes(String(emailDeliveryStatus.value?.status || emailDeliveryStatus.value?.deliveryStatus || '').toLowerCase())) {
    return t('completionEmailFailed');
  }
  if (emailDeliveryStatus.value?.sent !== true) return pendingConfirmationMessage.value;
  if (formTypeKey.value === 'job_application') return t('completionEmailApplicant');
  if (formTypeKey.value === 'medical_records_request') return t('completionEmailRequester');
  if (formTypeKey.value === 'smart_registration') return t('completionEmailRegistrant');
  if (formTypeKey.value === 'smart_school_roi') return t('completionEmailSmartRoi');
  return t('completionEmailGuardian');
});
const guardianSectionTitle = computed(() => {
  if (intakeForSelf.value) return t('yourQuestions');
  if (formTypeKey.value === 'job_application') return t('applicantInformation');
  if (formTypeKey.value === 'medical_records_request') return t('requesterInformation');
  if (formTypeKey.value === 'smart_registration') return t('registrantInformation');
  return t('guardianQuestions');
});

const loading = ref(true);
const fatalError = ref('');
const error = ref('');
const stepError = ref('');
const beginError = ref('');
const officeCommunicationsCopy = ref({});
const officeCommsDraft = reactive({
  emailTitle: '',
  emailDisclosure: '',
  emailAllLabel: '',
  emailSchedulingOnlyLabel: '',
  smsTitle: '',
  smsDisclosure: '',
  smsYesLabel: '',
  providerTitle: '',
  providerIntro: '',
  providerClosing: '',
  providerYesLabel: '',
  providerNoLabel: ''
});
const officeCommsSaving = ref(false);
const officeCommsSaveStatus = ref('');
function officeCommsSaved(key) {
  return String(officeCommunicationsCopy.value?.[key] || '').trim();
}
const reminderContacts = ref([]);
const communicationConsent = ref(null);
const communications = reactive({
  recipientPhone: '',
  signerName: '',
  signatureAccepted: false,
  emailPreference: '',
  noRoutineCalls: false,
  noAutomaticEmail: false,
  alternativeContactInstructions: '',
  smsPreference: '',
  providerTextingOptIn: '',
  programUpdatesOptIn: '',
  internalWorkforceOptIn: ''
});

const showMatchingPreferences=computed(()=>!isSchoolScopedIntake.value&&!usesSchoolChildDetails.value&&!isOfficeInDepthIntake.value&&!isJobApplication.value&&!isMedicalRecordsRequest.value&&!isClientBound.value&&(usesSchoolChildDetails.value||['counseling','coaching'].includes(String(link.value?.master_channel||''))||isOfficeInDepthIntake.value&&link.value?.master_channel!=='tutoring'));
const allowsFullProviderChoice=computed(()=>(isOfficeInDepthIntake.value||isTutoringEnrollment.value)&&!/quick|short|interest|registration|request/.test(String(link.value?.form_type||'').toLowerCase()));
const officeProviders = ref([]);
const officeProvidersLoading=ref(false),officeProvidersLoaded=ref(false),providerSelectionNotice=ref('');
const officeProvidersError=ref('');
const providerChoicesVisible=ref(route.query.enrollmentSource==='provider');
const enrollmentWeekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const enrollmentTimeWindows = ['Morning', 'Afternoon', 'Evening'];
const enrollmentPreferredDays = computed({
  get: () => Array.isArray(intakeResponses.submission.preferred_days) ? intakeResponses.submission.preferred_days : [],
  set: value => { intakeResponses.submission.preferred_days = value; }
});
const enrollmentPreferredTimes = computed({
  get: () => Array.isArray(intakeResponses.submission.preferred_times) ? intakeResponses.submission.preferred_times : [],
  set: value => { intakeResponses.submission.preferred_times = value; }
});
const enrollmentPreferenceTimeZone = computed({
  get: () => intakeResponses.submission.preferred_time_zone || link.value?.scheduling_timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  set: value => { intakeResponses.submission.preferred_time_zone = value; }
});
watch([enrollmentPreferredDays, enrollmentPreferredTimes, () => intakeResponses.submission.preferred_scheduling_notes], () => {
  if (!intakeResponses.submission.preferred_time_zone) intakeResponses.submission.preferred_time_zone = enrollmentPreferenceTimeZone.value;
});
const enrollmentModality=computed(()=>enrollmentFormat(intakeResponses.submission?.preferred_service_format
  || intakeResponses.submission?.preferredModality || intakeResponses.submission?.preferred_modality
  || intakeResponses.clients.find(c=>c.preferred_service_format)?.preferred_service_format
  || (intakeResponses.clients.find(c=>c.learning?.format)?.learning?.format)
  || intakeResponses.submission.learning?.format));
const enrollmentTherapistGender = computed({
  get: () => intakeResponses.submission.preferred_provider_gender || '',
  set: value => { intakeResponses.submission.preferred_provider_gender = value; }
});
// These are optional meeting preferences, including when no provider is open.
// A matching profile or appointment is confirmed separately.
const enrollmentModalityOptions=['VIRTUAL','IN_PERSON'];
const matchingPreferenceOptions=computed(()=>enrollmentMatchingOptions(officeProviders.value,enrollmentModality.value));
const presentingProblemsForMatching=computed(()=>[intakeResponses.submission,...intakeResponses.clients].flatMap(b=>
 ['presenting_concerns','main_reason_and_concerns','main_reason_seeking','biggest_concern_now','three_important_help'].flatMap(key=>Array.isArray(b?.[key])?b[key]:b?.[key]?[b[key]]:[])));
const matchingOfficeProviders=computed(()=>matchingEnrollmentProviders(officeProviders.value,{
 format:enrollmentModality.value,providerGender:enrollmentTherapistGender.value,preferences:intakeResponses.clients.map(c=>c.matchingPreferences||{}),presentingProblems:presentingProblemsForMatching.value
}));
const providerProfileRequest=computed(()=>intakeResponses.submission?.enrollment_source==='provider'&&intakeResponses.submission?.requested_profile_provider_id);
const selectedEnrollmentProvider=computed(()=>matchingOfficeProviders.value.find(p=>selectedOfficeProviderIds.value.includes(String(p.id))));
// A provider offering only virtual care must not open an empty in-person calendar.
const selectedProviderSlotFormat = computed(() => {
  if (enrollmentModality.value !== 'ALL') return enrollmentModality.value;
  const provider = selectedEnrollmentProvider.value;
  if (!provider) return '';
  const formats = ['VIRTUAL','IN_PERSON'].filter(format => enrollmentProviderStatus(provider,format) === 'accepting');
  return formats.length === 1 ? formats[0] : '';
});
const entryProviderProfile = ref(null);
const requestedProviderSummary = computed(() => entryProviderProfile.value || selectedEnrollmentProvider.value);
let entryProviderGeneration = 0;


const selectedOfficeProviderIds = computed(() => {
  const raw = intakeResponses.submission?.preferred_office_provider_ids;
  return Array.isArray(raw) ? raw.map((id) => String(id)) : [];
});
const providerHoldToken = ref(null);
function saveOpeningPreference(hold) {
  providerHoldToken.value = hold?.token || null;
  if (!intakeResponses.submission) intakeResponses.submission = {};
  intakeResponses.submission.requested_opening_preference = hold ? {
    providerId: hold.providerId, startAt: hold.startAt, endAt: hold.endAt, modality: hold.modality,
    serviceType:hold.serviceType,preferenceOnly:!hold.token,recurring:hold.frequency!=='ONCE'&&hold.recurring!==false,frequency:hold.frequency,purpose:hold.purpose,timeZone:hold.timeZone,buildingId:hold.buildingId,buildingName:hold.buildingName, status: 'PREFERENCE_ONLY_REQUIRES_STAFF_CONFIRMATION'
  } : null;
}
const providerHoldChangeError=ref('');
let changingOfficeProvider=false;
async function setSelectedOfficeProviderIds(ids) {
  if(changingOfficeProvider)return;
  if (!intakeResponses.submission) intakeResponses.submission = {};
  const cur = (Array.isArray(ids) ? ids : []).map((id) => String(id));
  changingOfficeProvider=true;providerHoldChangeError.value='';
  try {
    const slug=referralAgencySlug.value || agencyInfo.value?.portal_url || agencyInfo.value?.slug || '';
    const key=`provider-hold:${slug}`;
    let held;try{held=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
    if(held && !cur.includes(String(held.providerId))) {
      if(held.token) await api.post(`/public/agency-services/${encodeURIComponent(slug)}/release-hold`,{token:held.token},{skipAuthRedirect:true});
      sessionStorage.removeItem(key);saveOpeningPreference(null);
    }
  }catch{providerHoldChangeError.value='Could not release the previous held opening. Please try again before changing providers.';return;}
  finally{changingOfficeProvider=false;}
  if(providerProfileRequest.value&&!cur.includes(String(providerProfileRequest.value))){
    intakeResponses.submission.enrollment_source='general';
    intakeResponses.submission.requested_profile_provider_id=null;
    providerChoicesVisible.value=false;
  }
  intakeResponses.submission.preferred_office_provider_ids = cur;
  const selected = (officeProviders.value || []).filter((p) => cur.includes(String(p.id)));
  const ranked = cur
    .map((id, idx) => {
      const row = selected.find((p) => String(p.id) === String(id));
      if (!row) return null;
      const rank = idx < 3 ? `#${idx + 1} ` : '';
      return `${rank}${row.name}${row.waitlist ? ' (waitlist)' : ''}`;
    })
    .filter(Boolean);
  intakeResponses.submission.preferred_office_provider_summary = ranked.join(', ');
}
function toggleOfficeProvider(row) {
  const id = String(row?.id || '');
  if (!id) return;
  const cur = [...selectedOfficeProviderIds.value];
  const idx = cur.indexOf(id);
  if (idx >= 0) cur.splice(idx, 1);
  else cur.push(id);
  setSelectedOfficeProviderIds(cur);
}
const broadenLearningTutorSearch = ref(false);
async function broadenTutorPreferences() {
  broadenLearningTutorSearch.value = true;
  await changeEnrollmentModality('ALL');
}
let officeProviderReloadRequested = false;
async function loadOfficeIntakeProviders() {
  if (!publicKey || !allowsFullProviderChoice.value) return;
  if (officeProvidersLoading.value) { officeProviderReloadRequested = true; return; }
  officeProvidersLoading.value = true;officeProvidersError.value='';
  try {
    const ages = (clients.value || [])
      .map((c) => ageYearsFromDob(c?.dateOfBirth || c?.dob))
      .filter((n) => Number.isFinite(n) && n >= 0);
    const clientLearning = intakeResponses.clients.map(client => client?.learning).filter(Boolean);
    const requests = link.value?.master_channel === 'tutoring' && clientLearning.length ? clientLearning : [intakeResponses.submission.learning || {}];
    const results = await Promise.all(requests.map(learning => api.get(`/public-intake/${encodeURIComponent(publicKey)}/available-providers`, {
      params: {serviceMode:serviceSubject.value,...(ages.length ? {ages: ages.join(',')} : {}), learningProgram: learning.program || route.query.program, learningFormat: learning.format, gradeLevel: learning.grade, subject: broadenLearningTutorSearch.value ? undefined : learning.subject, programType: link.value?.master_channel==='tutoring'?enrollmentFormat(intakeResponses.submission.preferred_service_format || learning.format):'ALL'},
      skipGlobalLoading: true
    })));
    // The shared preference must fit every student in a multi-student packet.
    officeProviders.value = (results[0]?.data?.providers || []).filter(provider => results.every(result => (result.data?.providers || []).some(other => String(other.id) === String(provider.id))));
    officeProvidersLoaded.value=true;
    applyProviderPrefillFromQuery();
  } catch {
    officeProvidersLoaded.value=false;
    officeProvidersError.value='We could not load provider choices. Try again, or continue without choosing a provider.';
    officeProviders.value = [];
  } finally {
    officeProvidersLoading.value = false;
    if (officeProviderReloadRequested) { officeProviderReloadRequested = false; void loadOfficeIntakeProviders(); }
  }
}
let providerPrefillApplied=false;
function applyProviderPrefillFromQuery() {
  if(providerPrefillApplied)return;
  const qid = String(route.query.providerId || route.query.preferredProviderId || '').trim();
  if(!qid)return;
  if(intakeResponses.submission.enrollment_source==='general'){providerPrefillApplied=true;return;}
  const exists = officeProviders.value.some(p=>String(p.id)===qid&&enrollmentProviderStatus(p,enrollmentModality.value)!=='unavailable');
  if(!exists){officeProvidersError.value='The requested provider is no longer open to enrollment in this format. Choose another provider or continue without a preference.';return;}
  providerPrefillApplied=true;
  if(!selectedOfficeProviderIds.value.includes(qid))setSelectedOfficeProviderIds([qid]);
}
async function changeEnrollmentModality(value) {
  const format=enrollmentFormat(value);
  const slug=referralAgencySlug.value||agencyInfo.value?.portal_url||agencyInfo.value?.slug||'';
  const key=`provider-hold:${slug}`;
  try {
    let saved;try{saved=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
    if(saved&&format!=='ALL'&&saved.modality!==format){
      if(saved.token)await api.post(`/public/agency-services/${encodeURIComponent(slug)}/release-hold`,{token:saved.token},{skipAuthRedirect:true});
      sessionStorage.removeItem(key);saveOpeningPreference(null);
    }
    intakeResponses.submission.preferred_service_format=format;
    if (isTutoringEnrollment.value) {
      for (const answers of [intakeResponses.submission, ...intakeResponses.clients]) {
        if (answers.learning) answers.learning = {...answers.learning, format: format === 'VIRTUAL' ? 'virtual' : format === 'IN_PERSON' ? 'in-person' : answers.learning.format === 'small-group' ? 'small-group' : ''};
      }
      await loadOfficeIntakeProviders();
    }
    const eligible=selectedOfficeProviderIds.value.filter(id=>officeProviders.value.some(p=>String(p.id)===id&&enrollmentProviderStatus(p,format)!=='unavailable'));
    if(eligible.length!==selectedOfficeProviderIds.value.length)await setSelectedOfficeProviderIds(eligible);
  }catch{providerHoldChangeError.value='Could not release the previous time. Please try again before changing format.';}
}
async function skipEnrollmentProvider() {
  await setSelectedOfficeProviderIds([]);
  if(providerHoldChangeError.value)return;
  intakeResponses.submission.provider_choice_skipped=true;
  await nextFlowStep();
}
async function restoreEntryOpeningPreference() {
  if(!providerProfileRequest.value)return;
  const slug=referralAgencySlug.value||agencyInfo.value?.portal_url||agencyInfo.value?.slug||'';
  let saved;
  try {
    saved=JSON.parse(sessionStorage.getItem(`provider-hold:${slug}`)||'null');
  }catch{}
  const service=['tutoring','coaching','consulting'].includes(link.value?.master_channel)?link.value.master_channel:'counseling';
  if(Number(saved?.providerId)!==Number(providerProfileRequest.value)||saved?.serviceType!==service||saved?.modality!==enrollmentModality.value)return;
  if(saved.token){
    const originalSelection=JSON.stringify(saved);
    const {data}=await api.post(`/public/agency-services/${encodeURIComponent(slug)}/hold-status`,{token:saved.token},{skipAuthRedirect:true,skipGlobalLoading:true});
    // Do not restore a held time if the person changed their choice while verification was pending.
    if(Number(saved.providerId)!==Number(providerProfileRequest.value)||saved.modality!==enrollmentModality.value||sessionStorage.getItem(`provider-hold:${slug}`)!==originalSelection)return;
    if(data?.active===false){
      saved={...saved,token:null,preferenceOnly:true};
      sessionStorage.setItem(`provider-hold:${slug}`,JSON.stringify(saved));
      providerSelectionNotice.value='The previously held time has been released. We kept it as a preference for the care team; it is no longer reserved.';
    }
  }
  saveOpeningPreference(saved);
}

watch(()=>[matchingOfficeProviders.value.map(p=>String(p.id)).join(','),selectedOfficeProviderIds.value.join(','),officeProvidersLoading.value],async()=>{
  if(!officeProvidersLoaded.value||officeProvidersLoading.value||changingOfficeProvider||providerMatchOnClinicalHold.value)return;
  const eligible=selectedOfficeProviderIds.value.filter(id=>matchingOfficeProviders.value.some(p=>String(p.id)===id));
  if(eligible.length===selectedOfficeProviderIds.value.length)return;
  await setSelectedOfficeProviderIds(eligible);
  if(!providerHoldChangeError.value)providerSelectionNotice.value='Your previous provider choice no longer matches the selected preferences or current availability. Choose another provider, adjust your preferences, or continue without a choice.';
});

// Demographics step state
const sharedDemographicsData = reactive({
  dob: '',
  gender: '',
  preferredCalled: '',
  ethnicity: '',
  preferredLanguage: '',
  addressStreet: '',
  addressApt: '',
  addressCity: '',
  addressState: '',
  addressZip: ''
});
const demographicsData = computed(() => {
  const index = currentFlowStep.value?.clientIndex;
  if (!Number.isInteger(index)) return sharedDemographicsData;
  const bag = ensureClientBag(index);
  if (!bag.demographicsInfo) bag.demographicsInfo = { ...sharedDemographicsData,
    ...Object.fromEntries(Object.keys(sharedDemographicsData).map(key => [key, ''])),
    dob: clients.value[index]?.dateOfBirth || ''
  };
  return bag.demographicsInfo;
});
const demographicsPlusOpen = ref(false);
const sexPlusOpen = reactive({});
const skipConfirmActive = ref(false);
const skipConfirmKeys = ref([]);
const officeSkipSplashOpen = ref(false);
const officeEssentialOnlyMode = ref(false);
const officeSkipSplashOffered = ref(false);
const officeSkipSplashPendingKind = ref(''); // 'questions' | 'clinical'
const returnLinkOpen = ref(false);
const returnLinkCopy = computed(() => {
  const declined = reminderConsentStatus.value === 'declined';
  if (!isJobApplication.value) return {
    body: t(declined ? 'copyReturnLinkBodyDeclined' : 'copyReturnLinkBodyAgreed'), privacy: t('copyReturnLinkHipaa')
  };
  const spanish = intakeLocale.value === 'es';
  const duration = declined ? (spanish ? '12 horas' : '12 hours') : (spanish ? '10 días' : '10 days');
  return {
    body: spanish
      ? `Este enlace privado le permite continuar su solicitud de empleo en este u otro dispositivo durante ${duration}. Después, el enlace caduca. Los registros guardados se conservan.`
      : `This private link lets you continue your job application on this or another device for ${duration}. After that, the link expires. Saved application records are retained.`,
    privacy: spanish
      ? 'Mantenga este enlace privado. No lo publique ni lo reenvíe. Quien tenga el enlace puede ver y continuar su solicitud de empleo.'
      : 'Keep this link private. Do not post or forward it. Anyone with the link can view and continue your job application.'
  };
});
const resumeEmailBusy=ref(false),resumeEmailRequested=ref(false),resumeEmailNotice=ref('');
const returnLinkCopied = ref(false);
const smartDisclosureFlowRef = ref(null);
const packetSectionFlowRef = ref(null);
function toggleSexPlus(key) {
  sexPlusOpen[key] = !sexPlusOpen[key];
}
const demographicsErrors = reactive({ dob: false });

const autofillDemographicsLocation = async () => {
  const bag = demographicsData.value, flowIndex = currentFlowIndex.value;
  const raw = String(bag.addressZip || ''), zip = raw.replace(/\D/g, '').slice(0, 5);
  if (zip.length !== 5) return;
  const found = await lookupUsZipCityState(zip);
  if (!found || !addressViewActive || bag !== demographicsData.value || flowIndex !== currentFlowIndex.value || String(bag.addressZip || '') !== raw) return;
  if (!bag.addressCity) bag.addressCity = found.city || '';
  if (!bag.addressState) bag.addressState = found.state || '';
};

// Clinical questions step state
const clinicalResponses = reactive({});
const activeClinicalResponses = computed(() => clinicalAnswersForStep(currentFlowStep.value, intakeResponses, clinicalResponses));
const fieldRefs = {};

function setClinicalFieldRef(key, el) {
  if (!key) return;
  if (el) fieldRefs[key] = el;
  else delete fieldRefs[key];
}

function isQuestionnaireFlowStep(step = currentFlowStep.value) {
  if (!step) return false;
  const type = String(step.type || '').toLowerCase();
  if (type === 'clinical_questions') return true;
  if (type !== 'questions') return false;
  const id = String(step.id || step.sourceId || '').toLowerCase();
  const label = String(step.label || '').toLowerCase();
  return id.includes('questionnaire') || label.includes('questionnaire');
}

const isCurrentQuestionnairePage = computed(() => isQuestionnaireFlowStep(currentFlowStep.value));
const signerRevision = ref(0);
const flowStepRenderKey = computed(() => {
  const s = currentFlowStep.value;
  return `${currentFlowIndex.value}:${String(s?.id || '')}:${String(s?.type || '')}:${signerRevision.value}`;
});

const interviewShowIfValues = computed(() => {
  const step = currentFlowStep.value;
  const idx = Number.isInteger(step?.clientIndex) ? step.clientIndex : null;
  const clientBag = idx != null ? (intakeResponses.clients?.[idx] || {}) : {};
  const ident = idx != null ? (clients.value?.[idx] || {}) : {};
  const dob = clientBag.child_dob || ident.dob || ident.dateOfBirth;
  const merged = mergeShowIfValues(
    intakeResponses.submission || {},
    intakeResponses.guardian || {},
    clientBag,
    ...(idx == null ? [clinicalResponses] : []),
    childAgeFlags(dob, clientBag)
  );
  const active = ['occasionally', 'weekly', 'several_times_week', 'daily'];
  let substanceCount = 0;
  if (active.includes(String(merged.alcohol_use || '').toLowerCase())) substanceCount += 1;
  if (active.includes(String(merged.cannabis_use || '').toLowerCase())) substanceCount += 1;
  if (String(merged.other_substances || '').toLowerCase() === 'yes') substanceCount += 1;
  if (String(merged.nonprescribed_meds || '').toLowerCase() === 'yes') substanceCount += 1;
  merged._substance_active_count = substanceCount;
  const preferredIds = intakeResponses.submission?.preferred_office_provider_ids;
  const hasPreferred = Array.isArray(preferredIds)
    ? preferredIds.filter(Boolean).length > 0
    : !!String(preferredIds || '').trim();
  merged._has_preferred_providers = hasPreferred ? 'yes' : 'no';
  return merged;
});

const visibleClinicalFields = computed(() => {
  if (!isQuestionnaireFlowStep(currentFlowStep.value)) return [];
  let fields = Array.isArray(currentFlowStep.value?.fields) ? currentFlowStep.value.fields : [];
  if (!fields.length) {
    const all = Array.isArray(link.value?.intake_fields) ? link.value.intake_fields : [];
    const stepId = String(currentFlowStep.value?.id || currentFlowStep.value?.sourceId || '');
    fields = all.filter((f) => {
      const sid = String(f?.stepId || f?.step_id || '');
      if (sid && stepId && sid === stepId) return true;
      const cat = String(f?.category || '').toLowerCase();
      return !sid && (cat === 'clinical' || !!f?.instrument);
    });
  }
  if (usesSchoolChildDetails.value) fields = fields.filter(f => !childDetailKind(f));
  const values = interviewShowIfValues.value;
  if (isOfficeInDepthIntake.value) {
    const indicated = indicatedOfficeInstruments(values, { forDependent: intakeForSelf.value === false });
    fields = fields.filter((f) => {
      const inst = instrumentIdForField(f);
      if (!inst || indicated[inst] !== true) return false;
      const skipKey = OFFICE_INSTRUMENT_META[inst]?.skipKey;
      if (skipKey && String(activeClinicalResponses.value[skipKey] || '').toLowerCase() === 'yes') return false;
      return matchesShowIf(f.showIf, values);
    }).map((f) => ({ ...f, required: false }));
    return fields;
  }
  fields = fields.filter((f) => {
    if (!f?.key) return false;
    // A student enrolling themselves does not complete the parent PSC-17.
    if (intakeForSelf.value && instrumentIdForField(f) === 'psc17') return false;
    return matchesShowIf(f.showIf, values);
  });
  if (intakeForSelf.value) {
    const hasSelfScreen = fields.some((f) => ['phqa', 'gad7'].includes(instrumentIdForField(f)));
    if (!hasSelfScreen) {
      const supplied = link.value?.self_adolescent_screens;
      const screens = Array.isArray(supplied) && supplied.length ? supplied : adolescentSelfScreenFields();
      fields = [...fields, ...screens];
    }
  }
  return fields;
});

const isClinicalFieldMissing = (field) => {
  if (!field?.required || field.type === 'info') return false;
  const v = activeClinicalResponses.value[field.key];
  if (isCheckboxGroupField(field)) return !Array.isArray(v) || v.length === 0;
  return v === undefined || v === null || String(v).trim() === '';
};

// Parent request: the PSC-17 / symptom batteries repeat the same helper text on
// every question (e.g. "Please select the answer that best fits your
// dependent:"). Hoist a run of fields that share identical helper text into a
// single header above the group — mirrors how the paper scale prints with one
// instruction and a list of items. Non-repeating helpers fall through and still
// render inline.
const clinicalFieldGroups = computed(() => {
  const fields = visibleClinicalFields.value || [];
  if (isOfficeInDepthIntake.value && isCurrentQuestionnairePage.value) {
    const byInst = new Map();
    for (const f of fields) {
      const inst = instrumentIdForField(f) || 'other';
      if (!byInst.has(inst)) byInst.set(inst, []);
      byInst.get(inst).push(f);
    }
    return [...byInst.entries()].map(([instrument, instFields]) => {
      const helper = String(instFields[0]?.helperText || '').trim();
      return {
        instrument,
        meta: OFFICE_INSTRUMENT_META[instrument] || {
          title: instFields[0]?.section || 'Questionnaire',
          subtitle: ''
        },
        sharedHelper: helper,
        fields: instFields
      };
    });
  }
  const groups = [];
  let current = null;
  for (const f of fields) {
    const helper = String(f?.helperText || '').trim();
    const instrument = instrumentIdForField(f);
    if (current && current.instrument === instrument && (instrument || current.helperKey === helper)) {
      current.fields.push(f);
    } else {
      current = { helperKey: helper, instrument, fields: [f] };
      groups.push(current);
    }
  }
  return groups.map((g) => ({
    instrument: g.instrument || '',
    meta: g.instrument ? (OFFICE_INSTRUMENT_META[g.instrument] || null) : null,
    sharedHelper: g.fields.length > 1 ? g.helperKey : '',
    fields: g.fields
  }));
});

function skipOfficeInstrument(instrument) {
  const meta = OFFICE_INSTRUMENT_META[instrument];
  if (!meta?.skipKey) return;
  activeClinicalResponses.value[meta.skipKey] = 'yes';
}
const platformTermsUrl = computed(() => currentFlowStep.value?.termsUrlOverride?.trim() || (formBranding.value?.legalOrganizationSlug || referralAgencySlug.value ? `/${encodeURIComponent(formBranding.value?.legalOrganizationSlug || referralAgencySlug.value)}/terms` : '/terms'));
const platformPrivacyUrl = computed(() => currentFlowStep.value?.privacyUrlOverride?.trim() || (formBranding.value?.legalOrganizationSlug || referralAgencySlug.value ? `/${encodeURIComponent(formBranding.value?.legalOrganizationSlug || referralAgencySlug.value)}/privacypolicy` : '/privacypolicy'));
function resolvePublicHref(path) {
  const raw = String(path || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return origin ? `${origin}${raw.startsWith('/') ? raw : `/${raw}`}` : raw;
}
const platformTermsHref = computed(() => resolvePublicHref(platformTermsUrl.value));
const platformPrivacyHref = computed(() => resolvePublicHref(platformPrivacyUrl.value));
const communicationsAudience = computed(() => {
  const explicit = String(currentFlowStep.value?.audience || '').trim().toLowerCase();
  if (['guardian_client', 'workforce', 'school_staff'].includes(explicit)) return explicit;
  if (formTypeKey.value === 'job_application') return 'workforce';
  return 'guardian_client';
});
const isWorkforceAudience = computed(() =>
  communicationsAudience.value === 'workforce' || communicationsAudience.value === 'school_staff'
);
const communicationsIntroText = computed(() =>
  isWorkforceAudience.value
    ? tx('Choose how you would like to receive operational communications. You can update these preferences at any time.')
    : tx('Choose how you would like to receive platform communications. You can update these preferences at any time.')
);
const communicationsEmailTitle = computed(() => {
  if (!isWorkforceAudience.value) return intakeLocale.value === 'es' ? 'Actualizaciones opcionales por correo' : 'Optional email updates';
  const saved = officeCommsSaved('emailTitle');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.emailTitle?.trim();
  if (override) return tx(override);
  return isWorkforceAudience.value ? tx('Email Notifications Preference') : tx('Email Communication Preference');
});
const communicationsSmsTitle = computed(() => {
  const saved = officeCommsSaved('smsTitle');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.smsTitle?.trim();
  return tx(override || 'Text Message (SMS) Communication Preference');
});
const publishedCommunicationsEmail = computed(() => isTutoringEnrollment.value && communicationConsent.value?.tutoringEmailText
  ? communicationConsent.value.tutoringEmailText
  : isSchoolScopedIntake.value ? communicationConsent.value?.emailText
    : (communicationConsent.value?.officeEmailText || communicationConsent.value?.emailText));
const communicationsEmailNoticeVersion = computed(() => isTutoringEnrollment.value && communicationConsent.value?.tutoringEmailText
  ? communicationConsent.value.tutoringEmailNoticeVersion : communicationConsent.value?.emailNoticeVersion);
const communicationsEmailDisclosure = computed(() => {
  const published = publishedCommunicationsEmail.value;
  if (published && !isWorkforceAudience.value) return tx(published);
  const saved = officeCommsSaved('emailDisclosure');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.emailDisclosure?.trim();
  if (override) return tx(override);
  return tx(isWorkforceAudience.value
    ? 'Please choose what you would like to receive by email from us. If you opt in, we may email you about operational scheduling, internal announcements, and optional platform participation updates. Your email will never be shared or sold to third parties, and you may unsubscribe at any time.'
    : 'Please choose what you would like to receive emails from us. If you opt in, we may email you about scheduling, appointment reminders, and-if selected-updates about mental health programs and services. Your email will never be shared or sold to third parties, and you may unsubscribe at any time.');
});
const communicationsTenantName = computed(() => {
  const agencyName = (agencyInfo.value?.official_name || agencyInfo.value?.name || '').trim();
  const orgName = (organizationInfo.value?.official_name || organizationInfo.value?.name || '').trim();
  // The practice sends texts; the school is the service setting, not a co-sender.
  return agencyName || orgName || 'This agency';
});
const communicationsSmsDisclosure = computed(() => {
  const published = isSchoolScopedIntake.value
    ? communicationConsent.value?.text
    : (communicationConsent.value?.officeText || communicationConsent.value?.text);
  if (published) return tx(published);
  const saved = officeCommsSaved('smsDisclosure');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.smsDisclosure?.trim();
  if (override) return tx(override);
  const name = communicationsTenantName.value;
  return txFmt(
    '{tenant} utilizes PlotTwistHQ, a platform by PlotTwistCo (PTCo), to facilitate appointment scheduling, reminders, and related communication. All messages you receive are scheduled, coordinated, and established directly by {tenant} — you will never receive any communications from PlotTwistCo (PTCo) directly. Please select your preference for receiving text messages. If you opt in, you may receive messages related to scheduling and appointment reminders. Message frequency varies; typically 7 days before and 24 hours before your appointment. You may be asked to reply with Yes or No regarding your attendance. Message and data rates may apply. Reply STOP to unsubscribe. Reply HELP for help.',
    { tenant: name }
  );
});
const communicationsCombinedText = computed(() => !isWorkforceAudience.value && (intakeLocale.value === 'es' ? communicationConsent.value?.combinedTextEs : communicationConsent.value?.combinedText));
const communicationsTextActivationNotice = computed(() => tx(isSchoolScopedIntake.value
  ? 'A Yes saves your request. Texts start only after your phone, signed permission and the agency’s parent texting program are verified. A saved form does not override an earlier STOP.'
  : 'A Yes saves your request. Texts start only after your phone, signed permission and the agency’s texting program are verified. A saved form does not override an earlier STOP.'));
const communicationsSignatureText = computed(() => tx(
  (intakeForSelf.value === true && communicationConsent.value?.signatureTextSelf)
  || communicationConsent.value?.signatureText
  || 'Sign your communication choices. All choices may be No.'
));
const communicationsEmailAllLabel = computed(() => {
  if (communicationConsent.value?.emailAllLabel && !isWorkforceAudience.value) return tx(communicationConsent.value.emailAllLabel);
  const saved = officeCommsSaved('emailAllLabel');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.emailAllLabel?.trim();
  if (override) return tx(override);
  return tx(isWorkforceAudience.value
    ? 'Yes - Operational scheduling + internal announcements'
    : 'Yes - Scheduling + all program communications');
});
const communicationsEmailSchedulingOnlyLabel = computed(() => {
  const saved = officeCommsSaved('emailSchedulingOnlyLabel');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.emailSchedulingOnlyLabel?.trim();
  return tx(override || 'Yes - Scheduling only');
});
const communicationsSmsYesLabel = computed(() => {
  const saved = officeCommsSaved('smsYesLabel');
  if (saved) return tx(saved);
  const override = currentFlowStep.value?.campaigns?.content?.scheduling?.smsYesLabel?.trim();
  return tx(override || 'Yes - Scheduling and appointment reminders');
});
// Campaign 2 — Provider/care-team texting
const communicationsProviderTextingTitle = computed(() => {
  const saved = officeCommsSaved('providerTitle');
  if (saved) return tx(saved);
  return tx(currentFlowStep.value?.campaigns?.content?.providerTexting?.title?.trim() || 'SMS With Your Provider/Care Team');
});
const communicationsProviderTextingIntro = computed(() => {
  const saved = officeCommsSaved('providerIntro');
  if (saved) return tx(saved);
  return currentFlowStep.value?.campaigns?.content?.providerTexting?.disclosure?.trim()
    ? tx(currentFlowStep.value.campaigns.content.providerTexting.disclosure.trim())
    : null;
});
const communicationsProviderTextingClosing = computed(() => {
  const saved = officeCommsSaved('providerClosing');
  if (saved) return tx(saved);
  return currentFlowStep.value?.campaigns?.content?.providerTexting?.closingDisclosure?.trim()
    ? tx(currentFlowStep.value.campaigns.content.providerTexting.closingDisclosure.trim())
    : null;
});
const communicationsProviderTextingYesLabel = computed(() => {
  const saved = officeCommsSaved('providerYesLabel');
  if (saved) return tx(saved);
  return tx(currentFlowStep.value?.campaigns?.content?.providerTexting?.yesLabel?.trim() ||
  'Yes - I opt in to provider/care-team texting and agree to the terms above');
});
const communicationsProviderTextingNoLabel = computed(() => {
  const saved = officeCommsSaved('providerNoLabel');
  if (saved) return tx(saved);
  return tx(currentFlowStep.value?.campaigns?.content?.providerTexting?.noLabel?.trim() || 'No - Keep provider texting off');
});
// Campaign 3 — Program updates
const communicationsProgramUpdatesTitle = computed(() =>
  tx(currentFlowStep.value?.campaigns?.content?.programUpdates?.title?.trim() || 'Optional Program & Service Updates')
);
const communicationsProgramUpdatesDisclosure = computed(() =>
  currentFlowStep.value?.campaigns?.content?.programUpdates?.disclosure?.trim()
    ? tx(currentFlowStep.value.campaigns.content.programUpdates.disclosure.trim())
    : null
);
const communicationsProgramUpdatesYesLabel = computed(() =>
  tx(currentFlowStep.value?.campaigns?.content?.programUpdates?.yesLabel?.trim() || 'Yes - I want optional updates')
);
const communicationsProgramUpdatesNoLabel = computed(() =>
  tx(currentFlowStep.value?.campaigns?.content?.programUpdates?.noLabel?.trim() || 'No - Keep optional updates off')
);
// Campaign 4 — Internal workforce
const communicationsWorkforceTitle = computed(() =>
  tx(currentFlowStep.value?.campaigns?.content?.internalWorkforce?.title?.trim() ||
  'Internal Workforce + School Staff Notifications (Opt-In)')
);
const communicationsWorkforceDisclosure = computed(() =>
  currentFlowStep.value?.campaigns?.content?.internalWorkforce?.disclosure?.trim()
    ? tx(currentFlowStep.value.campaigns.content.internalWorkforce.disclosure.trim())
    : null
);
const communicationsWorkforceYesLabel = computed(() =>
  tx(currentFlowStep.value?.campaigns?.content?.internalWorkforce?.yesLabel?.trim() ||
  'Yes - I opt in to internal workforce / school staff SMS notifications')
);
const communicationsWorkforceNoLabel = computed(() =>
  tx(currentFlowStep.value?.campaigns?.content?.internalWorkforce?.noLabel?.trim() ||
  'No - Keep internal notifications off')
);
const templates = ref([]);
const agencyInfo = ref(null);
const organizationInfo = ref(null);
const formBranding = ref(readJoinBrandingForPacket(publicKey));
const isCoachingIntake = computed(() => isCoachingIntakeLink(link.value));

const showSplashSupportModal = ref(false);
const splashSupportSending = ref(false);
const splashSupportError = ref('');
const splashSupportSuccess = ref('');
const splashSupportForm = reactive({
  name: '',
  email: '',
  message: '',
  website: ''
});

const referralAgencySlug = computed(() => {
  const fromAgency = String(agencyInfo.value?.slug || agencyInfo.value?.portal_url || '').trim().toLowerCase();
  const agencyType = String(agencyInfo.value?.organization_type || 'agency').toLowerCase();
  if (fromAgency && agencyType === 'agency') return fromAgency.replace(/[^a-z0-9-]/g, '');
  const fromBranding = String(formBranding.value?.slug || formBranding.value?.portalUrl || '').trim().toLowerCase();
  if (fromBranding) return fromBranding.replace(/[^a-z0-9-]/g, '');
  if (fromAgency) return fromAgency.replace(/[^a-z0-9-]/g, '');
  return '';
});

const isSchoolScopedIntake = computed(() => {
  const scope = String(link.value?.scope_type || '').toLowerCase();
  const orgType = String(organizationInfo.value?.organization_type || '').toLowerCase();
  return scope === 'school' || orgType === 'school';
});
const guardianPortalInvitationDeferred = computed(() => link.value?.guardian_portal_invitation_deferred === true);

const isOfficeInDepthIntake = computed(() => {
  if (isSchoolScopedIntake.value || isTutoringEnrollment.value) return false;
  return linkLooksLikeOfficeIntake(link.value);
});

/** School enrollment or office in-depth — not job/medical/registration/ROI/quick forms. */
const isEnrollmentStartPage = computed(() => isOfficeInDepthIntake.value || isTutoringEnrollment.value);
const needsEnrollmentReminderConsent = computed(() => {
  if (!link.value) return false;
  const ft = formTypeKey.value;
  if (
    ft === 'job_application'
    || ft === 'medical_records_request'
    || ft === 'smart_registration'
    || ft === 'smart_school_roi'
    || ft === 'smart_disclosure'
    || ft === 'internal_preferences'
    || ft === 'life_balance_wheel'
  ) {
    return false;
  }
  return isSchoolScopedIntake.value || isOfficeInDepthIntake.value;
});

const showReminderConsentGate = ref(false);
const reminderConsentStatus = ref('');
const reminderChoice = ref('');
function chooseReminderConsent(choice) {
  reminderChoice.value = choice;
  const message = reminderConsentError.value;
  reminderConsentError.value = '';
  if (message && whoForError.value === message) whoForError.value = '';
}
const reminderConsentLoading = ref(false);
const reminderConsentError = ref('');
const reminderMoreInfoOpen = ref(false);
const reminderFirstName = ref('');
const reminderEmail = ref('');
const reminderDeletionToken = ref('');

const joinThemeUrl = ref(JOIN_BOOT_THEME_URL);
const officeQuestionnaireBgUrl = ref('');
const joinWelcomeTitle = ref('');
const joinWelcomeGlad = ref('');
const joinLandingCopy = ref(null);

const officeStart = useOfficeIntakeStartEditor({
  joinLandingCopy,
  agencyInfo,
  referralAgencySlug,
  joinThemeUrl,
  t,
  intakeLocale
});
provide('officeIntakeStart', officeStart);

// Show the requested opening immediately, including after restoring an older draft.
watch(() => [loading.value, intakeResponses.submission, providerProfileRequest.value, enrollmentModality.value], async ([isLoading]) => {
  if (isLoading || !providerProfileRequest.value) return;
  try { await restoreEntryOpeningPreference(); }
  catch { providerSelectionNotice.value = 'We could not verify your previously selected time. Our team will need to confirm availability.'; }
}, { immediate: true });

watch(() => [providerProfileRequest.value, referralAgencySlug.value || agencyInfo.value?.portal_url || agencyInfo.value?.slug, link.value?.master_channel], async ([id, slug, channel]) => {
  const generation = ++entryProviderGeneration;
  entryProviderProfile.value = null;
  if (!id || !slug || !link.value) return;
  try {
    const { data } = await api.get(`/public/agency-services/${encodeURIComponent(slug)}/providers/${Number(id)}`, {
      params: { serviceType: channel || 'counseling' }, skipAuthRedirect: true, skipGlobalLoading: true
    });
    if (generation === entryProviderGeneration && String(data?.provider?.id) === String(id)) {
      entryProviderProfile.value = { ...data.provider, details: data.profile?.details || data.provider.details };
    }
  } catch { /* Keep the saved request if its public profile is temporarily unavailable. */ }
}, { immediate: true });

const officeScenicSidebarUrl = computed(() => {
  if (isCoachingIntake.value) return '';
  // Do not paint the office mountain theme until we know this is office intake.
  // School packets were flashing that scenic layout while the link loaded.
  if (isSchoolScopedIntake.value) return '';
  if (!isOfficeInDepthIntake.value && !looksLikeOfficeIntake.value) return '';
  if (link.value && !isOfficeInDepthIntake.value) return '';
  const slug = String(referralAgencySlug.value || agencyInfo.value?.portal_url || agencyInfo.value?.slug || '').trim();
  if (isOfficeInDepthIntake.value && Number(step.value) > WHO_FOR_STEP) {
    return officeQuestionnaireBgUrl.value || pickTenantBackgroundUrl(slug) || '';
  }
  return joinThemeUrl.value || pickTenantWelcomeUrl(slug) || JOIN_BOOT_THEME_URL;
});

const officeStartLogoUrl = computed(() => {
  const existing = String(formBranding.value?.logoUrl || formBranding.value?.agencyLogoUrl || '').trim();
  if (existing) return existing;
  return officeLogoFallback.value || '';
});
const officeStartAgencyName = computed(() =>
  String(agencyInfo.value?.official_name || agencyInfo.value?.name || 'Welcome').trim() || 'Welcome'
);
const officeStartAgencyInitial = computed(() =>
  String(officeStartAgencyName.value).trim().charAt(0) || '•'
);

function applyJoinChrome(data) {
  if (!data) return;
  const slug = String(referralAgencySlug.value || agencyInfo.value?.portal_url || agencyInfo.value?.slug || '').trim();
  joinThemeUrl.value = String(pickTenantWelcomeUrl(slug) || data.themeImageUrl || JOIN_BOOT_THEME_URL).trim()
    || JOIN_BOOT_THEME_URL;
  const org = agencyInfo.value?.official_name || agencyInfo.value?.name || 'ITSCO';
  const restored = restoreJoinWelcomeCopy(data.copy || {}, org);
  joinLandingCopy.value = restored;
  joinWelcomeTitle.value = String(restored.welcomeTitle || '').trim();
  joinWelcomeGlad.value = String(restored.welcomeGlad || '').trim();
  officeStart.hydrate(restored);
}

async function loadOfficeJoinChrome() {
  const slug = referralAgencySlug.value;
  if (!slug) return;
  const serviceType = link.value?.master_channel==='tutoring'?'tutoring':'counseling';
  const cached = readJoinLandingCache(slug, serviceType);
  if (cached) applyJoinChrome(cached);
  try {
    const { data } = await api.get(`/public/adaptive-intake/${encodeURIComponent(slug)}`, {
      params: { serviceType, includeProviderPreview: false },
      skipGlobalLoading: true
    });
    applyJoinChrome(data);
    writeJoinLandingCache(slug, serviceType, data);
  } catch {
    /* keep cached / default theme */
  }
}

const officeStartTrustItems = computed(() => {
  if (isTutoringEnrollment.value) return [
    { icon: 'shield', label: tx('Academic tutoring'), detail: tx('Learning support with a tutor, separate from clinical care.') },
    { icon: 'check', label: tx('No card required to request tutoring'), detail: tx('Appointments and payment arrangements are confirmed separately.') },
    { icon: 'lock', label: tx('Save and return'), detail: tx('Use your private return link to resume your enrollment.') }
  ];
  if (isCoachingIntake.value) return [
    { icon: 'shield', label: 'Your coaching, your choice', detail: 'Review the coaching agreement and privacy terms before signing.' },
    { icon: 'check', label: 'No purchase required', detail: 'Enrollment does not authorize payment or confirm an appointment.' }
  ];
  if (isOfficeInDepthIntake.value || officeScenicSidebarUrl.value) {
    return [
      { icon: 'lock', label: t('hipaaProtected'), detail: t('hipaaProtectedDetail') },
      { icon: 'shield', label: t('yourInfoSecure'), detail: t('yourInfoSecureDetail') },
      { icon: 'check', label: t('saveAndReturnLater'), detail: t('saveAndReturnLaterDetail') }
    ];
  }
  return [
    { icon: 'shield', label: t('yourInfoSecure') },
    { icon: 'lock', label: t('hipaaProtected') },
    { icon: 'check', label: t('onlyTakesMinutes') }
  ];
});
const officeLogoFallback = computed(() => {
  const existing = String(formBranding.value?.logoUrl || formBranding.value?.agencyLogoUrl || '').trim();
  if (existing) return '';
  if (!officeScenicSidebarUrl.value && !isOfficeInDepthIntake.value) return '';
  const slug = String(referralAgencySlug.value || '').toLowerCase();
  if (slug === 'itsco') return '/assets/provider-action/itsco-logo.png';
  return '';
});
const showOfficeStartSupport = computed(
  () => isOfficeInDepthIntake.value && step.value === WHO_FOR_STEP
);
const shellCoverMode = computed(() => {
  if (fatalError.value) return true;
  // Job landing has its own full-bleed layout — cover-mode centers text and breaks JD bullets.
  if (isJobApplication.value) return loading.value;
  if (isSchoolScopedIntake.value || (link.value && !isOfficeInDepthIntake.value)) {
    return loading.value || step.value < 1;
  }
  return loading.value || step.value <= 0.5;
});

const showSchoolSplashSupport = computed(
  () => !isJobApplication.value && !!(referralAgencySlug.value || agencyInfo.value)
);
const showFullSplashSupport = computed(
  () => showSchoolSplashSupport.value && (step.value < 1)
);
const showCompactSidebarContact = computed(
  () => showSchoolSplashSupport.value && step.value >= 1
);

const splashContactPhoneInfo = computed(() => {
  if (isJobApplication.value || isCoachingIntake.value) return null;
  let phone = String(agencyInfo.value?.phone_number || agencyInfo.value?.phone || '').trim();
  const phoneExtension = String(agencyInfo.value?.phone_extension || '').trim();
  if (phoneExtension && /\s*(?:ext\.?|x)\s*\S+$/i.test(phone)) {
    phone = phone.replace(/\s*(?:ext\.?|x)\s*\S+$/i, '').trim();
  }
  return resolveSchoolOnboardingSupportPhone({
    slug: referralAgencySlug.value || agencyInfo.value?.slug || agencyInfo.value?.portal_url,
    phone,
    phone_number: phone,
    phoneExtension,
    phone_extension: phoneExtension
  });
});
const splashContactPhone = computed(() => splashContactPhoneInfo.value?.display || '');
const splashContactTel = computed(() => String(splashContactPhoneInfo.value?.tel || '').replace(/^tel:/, ''));
const splashContactEmail = computed(() => {
  if (isJobApplication.value || isCoachingIntake.value) return '';
  return resolveSchoolOnboardingSupportEmail({
    slug: referralAgencySlug.value || agencyInfo.value?.slug || agencyInfo.value?.portal_url,
    supportTeamEmail: agencyInfo.value?.support_team_email,
    support_team_email: agencyInfo.value?.support_team_email,
    supportEmail: agencyInfo.value?.support_team_email || agencyInfo.value?.onboarding_team_email,
    onboarding_team_email: agencyInfo.value?.onboarding_team_email
  }) || '';
});

const skipBrandingIntro = computed(() => {
  if (isSchoolScopedIntake.value) return false;
  if (isTutoringEnrollment.value) return true;
  return linkLooksLikeOfficeIntake(link.value);
});

function goToSchoolReferralFinder() {
  const slug = referralAgencySlug.value;
  if (!slug) return;
  const brandingStore = useBrandingStore();
  const path = buildSchoolReferralFinderPath(
    slug,
    resolveHostImpliedPortalSlug(brandingStore)
  );
  router.push(path);
}

function openSplashSupportModal() {
  splashSupportError.value = '';
  splashSupportSuccess.value = '';
  showSplashSupportModal.value = true;
}

function closeSplashSupportModal() {
  showSplashSupportModal.value = false;
}

async function submitSplashSupport() {
  splashSupportError.value = '';
  splashSupportSuccess.value = '';
  const slug = referralAgencySlug.value;
  if (!slug) {
    splashSupportError.value = 'Unable to determine organization for support.';
    return;
  }
  splashSupportSending.value = true;
  try {
    await api.post(`/public/school-referral/${encodeURIComponent(slug)}/support-tickets`, {
      name: splashSupportForm.name,
      email: splashSupportForm.email,
      message: splashSupportForm.message,
      website: splashSupportForm.website,
      schoolName: shellProgramTitle.value,
      schoolOrganizationId: organizationInfo.value?.id || null,
      intakePublicKey: publicKey,
      sourceKey: 'public_school_intake_splash',
      subject: `School intake help — ${shellProgramTitle.value || 'School'}`
    });
    splashSupportSuccess.value = 'Thanks — your message was sent. We will follow up by email.';
    splashSupportForm.message = '';
    setTimeout(() => {
      closeSplashSupportModal();
      splashSupportSuccess.value = '';
    }, 2200);
  } catch (e) {
    splashSupportError.value = e?.response?.data?.error?.message || 'Failed to send message. Please try again.';
  } finally {
    splashSupportSending.value = false;
  }
}

const FLOW_STEP_PROGRESS_LABELS = {
  document: 'Documents',
  upload: 'Uploads',
  registration: 'Registration',
  school_roi: 'School ROI',
  smart_disclosure: 'Disclosure Statement',
  disclosure: 'Disclosure Statement',
  packet_informed_group_consent: 'Informed + Group Consent',
  packet_policy_services: 'Policy & Services',
  packet_hipaa_notice: 'HIPAA Notice',
  guardian_waiver: 'Waivers',
  insurance_info: 'Insurance & Payment',
  payment_collection: 'Payment',
  package_selection: 'Select a package',
  communications: 'Communications',
  provider_match: 'Choose a provider',
  references: 'References',
  demographics: 'Demographics',
    questions: 'Questions',
    clinical_questions: 'Clinical',
    child_review: 'Review',
    family_roster: 'Family roster'
  };

const PACKET_SECTION_STEP_TO_KEY = {
  packet_informed_group_consent: 'informed_group_consent',
  packet_policy_services: 'policy_services',
  packet_hipaa_notice: 'hipaa_notice'
};

const isPacketSectionStepType = (type) => Object.prototype.hasOwnProperty.call(
  PACKET_SECTION_STEP_TO_KEY,
  String(type || '').trim().toLowerCase()
);

const shellProgramTitle = computed(() => {
  const branded = String(formBranding.value?.programTitle || '').trim();
  if (branded) return localizePublicIntakeTitle(branded, intakeLocale.value);
  const org = organizationInfo.value?.official_name || organizationInfo.value?.name || '';
  const agency = agencyInfo.value?.official_name || agencyInfo.value?.name || '';
  return localizePublicIntakeTitle(
    String(org || agency || link.value?.title || t('intakeAndRegistration')).trim(),
    intakeLocale.value
  );
});

const shellFormSubtitle = computed(() => {
  const ft = formTypeKey.value;
  if (ft === 'job_application') return t('digitalIntakeJob');
  if (ft === 'smart_school_roi') return t('releaseOfInformation');
  if (ft === 'smart_disclosure') return tx('Disclosure Statement') || 'Disclosure Statement';
  if (ft === 'smart_registration') return t('registration');
  if (ft === 'medical_records_request') return t('digitalIntakeMedical');
  if (ft === 'public_form') return t('information');
  return t('intakeAndRegistration');
});

const shellFormDocumentTitle = computed(() =>
  formTypeKey.value === 'smart_school_roi' ? t('releaseOfInformation') : localizePublicIntakeTitle(link.value?.title || defaultTitle.value, intakeLocale.value)
);

function childDisplayName(idx) {
  const i = Number.isInteger(idx) ? idx : 0;
  const bag = intakeResponses.clients?.[i] || {};
  const ident = clients.value?.[i] || {};
  const name = String(
    bag.member_preferred_name || bag.child_preferred_name || ident.firstName || bag.member_legal_first || bag.child_legal_first || ''
  ).trim();
  return name || (['family', 'couple'].includes(serviceSubject.value)
    ? (intakeLocale.value === 'es' ? 'esta persona' : 'this person')
    : (intakeLocale.value === 'es' ? 'este niño' : 'this child'));
}

const learningForCurrentClient=computed(()=>Number.isInteger(currentFlowStep.value?.clientIndex)?intakeResponses.clients[currentFlowStep.value.clientIndex]?.learning||((currentFlowStep.value.clientIndex===0)?intakeResponses.submission.learning:undefined):intakeResponses.submission.learning);
function setCurrentLearning(value){const i=currentFlowStep.value?.clientIndex;if(Number.isInteger(i)){if(!intakeResponses.clients[i])intakeResponses.clients[i]={};intakeResponses.clients[i].learning=value;}else intakeResponses.submission.learning=value;}

function isRepeatPerClientStep(s) {
  const audience = String(s?.audience || '').trim().toLowerCase();
  if (SHARED_SIGNING_STEP_TYPES.has(s?.type)) return false;
  return (isSchoolScopedIntake.value && schoolStepRepeatsForChild(s))
    || s?.repeatPerClient === true
    || audience === 'dependent'
    || audience === 'family_member';
}

function progressBucketId(s) {
  if (!s) return '';
  const type = String(s?.type || '');
  const audience = String(s?.audience || '').trim().toLowerCase();
  const rawId = String(s?.id || '');
  if (type === 'communications') return 'communications';
  if (type === 'provider_match') return 'provider_match';
  if (type === 'family_roster') return 'family_roster';
  if (rawId.includes('scheduling_prefs')) return 'scheduling_prefs';
  if (
    audience === 'guardian'
    || rawId.includes('counseling_dep_about_you')
    || rawId.includes('counseling_dep_family_contact')
    || rawId.includes('counseling_dep_custody')
  ) {
    return 'family';
  }
  if (isRepeatPerClientStep(s) || Number.isInteger(s?.clientIndex)) {
    const i = Number.isInteger(s.clientIndex) ? s.clientIndex : 0;
    return `child_${i}`;
  }
  const source = String(s?.sourceId || '').trim();
  if (source) return source;
  return rawId.replace(/__c\d+$/, '') || `${type}`;
}

const dfProgressSteps = computed(() => {
  if (formTypeKey.value === 'smart_school_roi') return [{ id: 'release', label: t('releaseOfInformation'), marker: '1' }, { id: 'complete', label: t('completed'), marker: '2' }];
  if (isJobApplication.value) {
    return [
      { id: 'personal', label: 'Your information', marker: '1' },
      { id: 'references', label: 'References & signature', marker: '2' },
      { id: 'complete', label: t('completed'), marker: '3' }
    ];
  }
  const steps = [];
  if (asksWhoFor.value) steps.push({ id: 'who', label: t('letsGetIntakeStarted'), marker: '1' });
  const seen = new Set();
  const childMinors = {};
  const childMajors = {};
  let nextMajor = asksWhoFor.value ? 2 : 1;
  for (const s of flowSteps.value || []) {
    const bucket = progressBucketId(s);
    if (bucket === 'family') {
      if (!seen.has('family')) {
        seen.add('family');
        steps.push({
          id: 'family',
          label: t('yourFamily'),
          marker: String(nextMajor)
        });
        nextMajor += 1;
      }
      continue;
    }
    if (Number.isInteger(s?.clientIndex)) {
      const i = s.clientIndex;
      if (childMajors[i] == null) {
        childMajors[i] = nextMajor;
        nextMajor += 1;
      }
      childMinors[i] = (childMinors[i] || 0) + 1;
      const raw = String(s?.label || FLOW_STEP_PROGRESS_LABELS[s?.type] || s?.type || 'Step').trim() || 'Step';
      steps.push({
        id: String(s?.id || s?.sourceId || `${bucket}_${childMinors[i]}`),
        label: interpolateChildTokens(tx(raw) || raw, i),
        marker: `${childMajors[i]}.${childMinors[i]}`,
        substep: true,
        childIndex: i
      });
      continue;
    }
    const id = bucket || String(s?.sourceId || s?.id || `${String(s?.type || '')}_${steps.length}`);
    if (seen.has(id)) continue;
    seen.add(id);
    const raw = String(s?.label || FLOW_STEP_PROGRESS_LABELS[s?.type] || s?.type || 'Step').trim() || 'Step';
    steps.push({
      id,
      label: interpolateChildTokens(tx(raw) || raw, s?.clientIndex),
      marker: String(nextMajor)
    });
    nextMajor += 1;
  }
  steps.push({ id: 'complete', label: t('completed'), marker: String(nextMajor) });
  return steps;
});

const dfProgressIndex = computed(() => {
  const total = dfProgressSteps.value.length;
  if (!total) return 0;
  if (isJobApplication.value) {
    if (step.value <= 0) return 0;
    if (step.value === 1) return 0;
    if (step.value === 2) return 1;
    return Math.max(0, total - 1);
  }
  if (step.value <= 0) return 0;
  if (step.value === WHO_FOR_STEP) return 0;
  if (step.value === 1) return asksWhoFor.value ? 1 : 0;
  if (step.value === 2) {
    const current = currentFlowStep.value;
    const collapsed = dfProgressSteps.value;
    const bucket = progressBucketId(current);
    if (bucket === 'family') {
      const byFamily = collapsed.findIndex((s) => s.id === 'family');
      if (byFamily >= 0) return Math.min(byFamily, total - 2);
    }
    const currentId = String(current?.id || '');
    const byExact = collapsed.findIndex((s) => s.id === currentId);
    if (byExact >= 0) return Math.min(byExact, total - 2);
    const sid = String(current?.sourceId || String(current?.id || '').replace(/__c\d+$/, '') || '');
    const byId = collapsed.findIndex((s) => s.id === sid);
    if (byId >= 0) return Math.min(byId, total - 2);
    const flowIdx = Number(currentFlowIndex.value || 0);
    let mapped = -1;
    for (let i = 0; i <= flowIdx && i < (flowSteps.value || []).length; i += 1) {
      const fs = flowSteps.value[i];
      const idx = collapsed.findIndex((s) => s.id === String(fs?.id || '') || s.id === progressBucketId(fs));
      if (idx >= 0) mapped = idx;
    }
    if (mapped >= 0) return Math.min(mapped, total - 2);
    return Math.min(Math.max(flowIdx, 0), total - 2);
  }
  if (step.value === 3) return total - 1;
  return 0;
});

const maxReachedProgressIndex = ref(0);

function jumpToProgressStep(index) {
  if (finalizingPacket.value) return;
  if (!isEnrollmentStartPage.value) return;
  const steps = dfProgressSteps.value || [];
  const target = steps[index];
  if (!target) return;
  const reachable = isAssistedIntakeSession.value
    ? Number.POSITIVE_INFINITY
    : Math.max(maxReachedProgressIndex.value, dfProgressIndex.value);
  if (index > reachable) return;
  if (target.id === 'complete') return;
  if (target.id === 'who') {
    step.value = WHO_FOR_STEP;
    return;
  }
  const flowIdx = (flowSteps.value || []).findIndex((s) => {
    if (String(s?.id || '') === String(target.id || '')) return true;
    if (progressBucketId(s) === target.id) return true;
    const sid = String(s?.sourceId || String(s?.id || '').replace(/__c\d+$/, '') || '');
    if (sid === target.id) return true;
    if (target.id === 'family' && (String(s?.audience || '') === 'guardian' || String(s?.type || '') === 'communications' || String(s?.id || '').includes('counseling_dep_'))) {
      return !Number.isInteger(s?.clientIndex);
    }
    if (target.id.startsWith('child_') && Number.isInteger(s?.clientIndex)) {
      return `child_${s.clientIndex}` === target.id;
    }
    return false;
  });
  if (flowIdx >= 0) {
    step.value = 2;
    currentFlowIndex.value = flowIdx;
  }
}
const introIndex = ref(0);
const recaptchaSiteKey = ref(import.meta.env.VITE_RECAPTCHA_SITE_KEY || '');
const useEnterpriseRecaptcha = ref(
  String(import.meta.env.VITE_RECAPTCHA_USE_ENTERPRISE || '').toLowerCase() === 'true'
);
const recaptchaForceWidget = ref(false);
const captchaToken = ref('');
const pollingForDownload = ref(false);
const pdfWaitTimedOut = ref(false);
const packetNeedsReview = ref(false);
const packetSummaryViewUrl = computed(() => {
  const id = Number(submissionId.value || 0);
  const token = String(sessionToken.value || '').trim();
  if (!id || !token || !publicKey) return '';
  const apiBase = String(import.meta.env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/$/, '');
  return `${apiBase}/public-intake/${encodeURIComponent(publicKey)}/${id}/summary?sessionToken=${encodeURIComponent(token)}`;
});
const captchaError = ref('');
const showRecaptchaWidget = ref(false);
const recaptchaWidgetElStart = ref(null);
const recaptchaWidgetId = ref(null);
let recaptchaRenderedContainer = null;
let recaptchaRenderedMount = null;
let recaptchaRenderedMode = '';
let recaptchaRenderedSiteKey = '';
let recaptchaViewActive = true;
onBeforeUnmount(() => { recaptchaViewActive = false; });
const captchaWidgetFailed = ref(false);
let recaptchaInitPromise = null;
const activeRecaptchaSiteKey = computed(() =>
  isLocalhostRecaptcha && recaptchaSiteKey.value
    ? LOCALHOST_TEST_RECAPTCHA_SITE_KEY
    : recaptchaSiteKey.value
);
const activeRecaptchaMode = computed(() =>
  isLocalhostRecaptcha ? 'standard' : (useEnterpriseRecaptcha.value ? 'enterprise' : 'standard')
);
const requiresCaptchaAtStart = computed(() =>
  !!recaptchaSiteKey.value
  && recaptchaForceWidget.value === true
  && !isLocalhostRecaptcha
);
const recaptchaLanguageCode = computed(() => (intakeLocale.value === 'es' ? 'es' : 'en'));
const showCaptchaGate = computed(() => requiresCaptchaAtStart.value);
const sessionExpiryMinutes = computed(() => 30 + Math.max(0, Number(templates.value.length || 0)) * 5);
const approvalContext = computed(() => {
  const mode = String(route.query?.mode || '').trim();
  const staffLastName = String(route.query?.staff_last_name || '').trim();
  const clientFirstName = String(route.query?.client_first_name || '').trim();
  const approvedAt = String(route.query?.approved_at || '').trim();
  if (!mode && !staffLastName && !clientFirstName) return null;
  return {
    mode: mode || 'staff_assisted',
    staffLastName: staffLastName || null,
    clientFirstName: clientFirstName || null,
    approvedAt: approvedAt || null
  };
});
const hasProgrammedSchoolRoiStep = computed(() =>
  intakeSteps.value.some((step) => String(step?.type || '').trim().toLowerCase() === 'school_roi')
);
const hasProgrammedDisclosureStep = computed(() =>
  intakeSteps.value.some((step) => {
    const type = String(step?.type || '').trim().toLowerCase();
    return type === 'smart_disclosure' || type === 'disclosure';
  })
);
const hasRegistrationStep = computed(() =>
  intakeSteps.value.some((step) => String(step?.type || '').trim().toLowerCase() === 'registration')
);
const DEFAULT_GUARDIAN_WAIVER_SECTION_KEYS = [
  'pickup_authorization',
  'walk_home_authorization',
  'emergency_contacts',
  'allergies_snacks',
  'meal_preferences'
];

const FLOW_STEP_VISIBILITY = new Set(['always', 'new_client_only', 'existing_client_only']);

function hasBridgeLearning() {
  return [intakeResponses.submission?.learning, ...intakeResponses.clients.map(client => client?.learning)].some(learning => learning?.program === 'bridge');
}

/** Bridge funding is reviewed before collecting payment. */
const isPaymentOnlyEnrollmentChannel = computed(() => {
  const channel = String(link.value?.master_channel || '').toLowerCase();
  return ['tutoring', 'coaching', 'consulting', 'mentorship'].includes(channel) && !(channel === 'tutoring' && hasBridgeLearning());
});

/** null = unknown, true = empty catalog (skip step), false = has packages */
const officePackageCatalogEmpty = ref(null);

// A bound guardian descriptor can suppress payment without disclosing the
// other guardian's stored policy. Keep this before flowSteps to avoid a TDZ.
const coGuardianPaymentCollectionAvailable = ref(true);
const shouldSkipPaymentCollectionStep = () => {
  if (!coGuardianPaymentCollectionAvailable.value) return true;
  if (link.value?.master_channel === 'tutoring' && hasBridgeLearning()) return true;
  const insInfo = intakeResponses.submission?.insuranceInfo;
  if (shouldSuppressInsurancePayment(insInfo, link.value?.master_channel)) return true;
  if (isPaymentOnlyEnrollmentChannel.value) return false;

  const selections = Array.isArray(intakeResponses.submission?.registrationSelections)
    ? intakeResponses.submission.registrationSelections
    : [];
  if (!selections.length) return false;

  const hasOnlyMedicaidSelections = selections.every((sel) => {
    const medicaidEligible = sel?.medicaidEligible === true || sel?.medicaidEligible === 1;
    const cashEligible = sel?.cashEligible === true || sel?.cashEligible === 1;
    return medicaidEligible && !cashEligible;
  });
  return hasOnlyMedicaidSelections;
};

const flowSteps = computed(() => {
  // Keep this independent from later-declared computed refs to avoid setup TDZ.
  const forceRegistrationStepVisible =
    formTypeKey.value === 'smart_registration'
    || (formTypeKey.value === 'intake' && hasRegistrationStep.value);
  const isExisting =
    String(intakeResponses.submission?.registration_client_match || '').trim().toLowerCase() === 'existing';
  const stepVisible = (s) => {
    if (!s) return true;
    // Registration (event / enrollment) is always part of the session for smart registration — same as starting other intakes.
    // "Skip for existing" applies to questions, documents, and uploads via their visibility, not by hiding registration.
    if (forceRegistrationStepVisible && s.type === 'registration') return true;
    const vis = (String(s.visibility ?? '').trim().toLowerCase() || 'always');
    if (!FLOW_STEP_VISIBILITY.has(vis) || vis === 'always') return true;
    if (vis === 'new_client_only') return !isExisting;
    if (vis === 'existing_client_only') return isExisting;
    return true;
  };
  if (intakeSteps.value.length) {
    const filtered = intakeSteps.value
      .filter(
        (s) =>
          s?.type === 'document'
          || (s?.type === 'upload' && !/custody/i.test(`${s?.id || ''} ${s?.label || ''}`))
          || s?.type === 'school_roi'
          || s?.type === 'smart_disclosure'
          || s?.type === 'disclosure'
          || s?.type === 'packet_informed_group_consent'
          || s?.type === 'packet_policy_services'
          || s?.type === 'packet_hipaa_notice'
          || s?.type === 'registration'
          || s?.type === 'guardian_waiver'
          || s?.type === 'package_selection'
          || s?.type === 'insurance_info'
          || s?.type === 'payment_collection'
          || s?.type === 'communications'
          || s?.type === 'reminder_contacts'
          || s?.type === 'provider_match'
          || s?.type === 'references'
          || s?.type === 'demographics'
          || s?.type === 'clinical_questions'
          || s?.type === 'questions'
          || s?.type === 'child_review'
          || s?.type === 'family_roster'
      )
      .filter((s) => {
        if(s?.type==='provider_match'&&!allowsFullProviderChoice.value)return false;
        // Skip payment_collection when the guardian selected Medicaid coverage
        // or all selected registrations are Medicaid-only.
        if (s?.type === 'payment_collection') {
          if (shouldSkipPaymentCollectionStep()) return false;
          // Office combined insurance_info already includes payment — avoid double step.
          if (isOfficeInDepthIntake.value || isPaymentOnlyEnrollmentChannel.value) {
            const hasCombined = intakeSteps.value.some((x) => x?.type === 'insurance_info');
            if (hasCombined) return false;
          }
        }
        if (s?.type === 'package_selection') {
          if (officePackageCatalogEmpty.value === true) return false;
        }
        // Self completers answer emergency contact on About You — skip guardian waivers.
        // Office dependent path also skips waivers/safety packet (emergency contact asked earlier).
        if (s?.type === 'guardian_waiver' || s?.type === 'guardian_waivers') {
          if (intakeForSelf.value === true) return false;
          if (isOfficeInDepthIntake.value) return false;
        }
        const audience = String(s?.audience || '').trim().toLowerCase();
        const subject = serviceSubject.value
          || (intakeForSelf.value === true ? 'self' : intakeForSelf.value === false ? 'dependent' : '');
        if (!intakeAudienceMatches(audience, subject)) return false;
        if (!isRepeatPerClientStep(s) && s?.showIf) {
          const bag = mergeShowIfValues(
            intakeResponses.submission || {},
            intakeResponses.guardian || {},
            clinicalResponses
          );
          if (!matchesShowIf(s.showIf, bag)) return false;
        }
        if (
          officeEssentialOnlyMode.value
          && isOfficeInDepthIntake.value
          && (s?.type === 'questions' || s?.type === 'clinical_questions')
          && !isOfficeEssentialFlowStep(s)
        ) {
          return false;
        }
        return stepVisible(s);
      });
    const expanded = [];
    for (const s of filtered) {
      if (isRepeatPerClientStep(s) && !intakeForSelf.value) {
        const n = Math.max(clients.value.length, 1);
        for (let i = 0; i < n; i++) {
          const bag = intakeResponses.clients?.[i] || {};
          const ident = clients.value?.[i] || {};
          const flags = childAgeFlags(bag.child_dob || ident.dob || ident.dateOfBirth, bag);
          if (s.showWhen === 'substance_indicated' && flags._substance_indicated !== 'yes') continue;
          if (s.showIf) {
            const values = mergeShowIfValues(
              intakeResponses.submission || {},
              intakeResponses.guardian || {},
              bag,
              flags
            );
            if (!matchesShowIf(s.showIf, values)) continue;
          }
          expanded.push({
            ...s,
            clientIndex: i,
            sourceId: s.id,
            id: `${s.id || s.type}__c${i}`
          });
        }
      } else {
        expanded.push({ ...s, sourceId: s.id });
      }
    }
    return withSchoolEnrollmentReview((isSchoolScopedIntake.value ? groupSchoolChildSteps(expanded) : expanded).map((s) => {
        if (s.type === 'upload') return { ...s };
        if (s.type === 'school_roi') return { ...s };
        if (s.type === 'smart_disclosure' || s.type === 'disclosure') return { ...s };
        if (s.type === 'packet_informed_group_consent' || s.type === 'packet_policy_services' || s.type === 'packet_hipaa_notice') return { ...s };
        if (s.type === 'registration') return { ...s };
        if (s.type === 'guardian_waiver') return { ...s };
        if (s.type === 'insurance_info') return { ...s };
        if (s.type === 'payment_collection') return { ...s };
        if (s.type === 'communications') {
          if (isOfficeInDepthIntake.value) {
            return {
              ...s,
              campaigns: {
                ...(s.campaigns || {}),
                programUpdates: false,
                internalWorkforce: false
              }
            };
          }
          return { ...s };
        }
        if (s.type === 'provider_match') return { ...s };
        if (s.type === 'family_roster') return { ...s };
        if (s.type === 'references') return { ...s };
        if (s.type === 'demographics') return { ...s };
        if (s.type === 'clinical_questions' || s.type === 'questions') {
          const id = String(s.id || s.sourceId || '').toLowerCase();
          const label = String(s.label || '').toLowerCase();
          const isQuestionnairePage = s.type === 'clinical_questions'
            || id.includes('questionnaire')
            || label.includes('questionnaire');
          let fields = Array.isArray(s.fields) ? s.fields : [];
          const hasInstrument = fields.some((f) => {
            const key = String(f?.key || '').toLowerCase();
            const instrument = String(f?.instrument || '').toLowerCase();
            return instrument === 'psc17'
              || ['phq9', 'gad7', 'auditc', 'dast10', 'pcptsd5', 'asrs', 'mdq'].includes(instrument)
              || /^(psc|phq|gad|audit|dast|pc_?ptsd|asrs|mdq)[_-]?/i.test(key);
          });
          if (isOfficeInDepthIntake.value && isQuestionnairePage && !hasInstrument) {
            const pack = link.value?.office_questionnaire_fields || {};
            fields = intakeForSelf.value === false
              ? (Array.isArray(pack.dependent) ? pack.dependent : [])
              : (Array.isArray(pack.self) ? pack.self : []);
          }
          if (isOfficeInDepthIntake.value && isQuestionnairePage) {
            const forSelf = intakeForSelf.value === true;
            fields = fields.filter((f) => {
              const key = String(f?.key || '').toLowerCase();
              const instrument = String(f?.instrument || '').toLowerCase();
              const isPsc = instrument === 'psc17'
                || key === 'psc17_card'
                || /^psc[_-]?0*\d{1,2}$/i.test(key);
              const isAdultScreen = ['phq9', 'gad7', 'auditc', 'dast10', 'pcptsd5', 'asrs', 'mdq'].includes(instrument)
                || /^(phq|gad|audit|dast|pc_?ptsd|asrs|mdq)_/.test(key);
              if (forSelf) return !isPsc;
              if (intakeForSelf.value === false) return !isAdultScreen;
              return true;
            });
          }
          if (isOfficeInDepthIntake.value && isQuestionnairePage && !fields.length) {
            fields = [];
          } else if (isQuestionnairePage && !fields.length) {
            return null;
          }
          if (isOfficeInDepthIntake.value) {
            fields = fields.map((f) => ({
              ...f,
              required: isOfficeRequiredQuestionField(f)
            }));
            if (officeEssentialOnlyMode.value && !isOfficeSafetyStep(s)) {
              fields = fields.filter(
                (f) =>
                  !f
                  || f.type === 'info'
                  || isOfficeRequiredQuestionField(f)
              );
            }
          }
          if (
            officeEssentialOnlyMode.value
            && isOfficeInDepthIntake.value
            && !isOfficeEssentialFlowStep({ ...s, fields })
          ) {
            return null;
          }
          return { ...s, fields };
        }
        if (s.type === 'child_review') return { ...s };
        return resolveIntakeDocumentStep(s, templates.value, {
          locale: intakeLocale.value,
          translations: hasDocumentTranslationMap.value ? link.value?.document_translation_map : {}
        });
      }).filter(Boolean), { school: isSchoolScopedIntake.value, standalone: isSmartSchoolRoi.value || isSmartDisclosure.value, locale: intakeLocale.value });
  }
  return templates.value.map((t) => ({ id: `doc_${t.id}`, type: 'document', template: t }));
});
const currentFlowIndex = ref(0);
const currentFlowStep = computed(() => flowSteps.value[currentFlowIndex.value] || null);
const sharedSigningRoster = computed(() => sharedSigningChildren(buildClientPayloads(), intakeResponses.clients));
const usesSchoolChildDetails = computed(() => isSchoolScopedIntake.value && !intakeForSelf.value && !isClientBound.value && !isSmartSchoolRoi.value && !isSmartDisclosure.value);
const schoolChildDetailsOpen = ref(false);
const schoolDetailFields = computed(() => schoolChildDetailFields(intakeSteps.value).map(f => ({ ...f,
  label: txField(f), helperText: txField(f, 'helperText'), options: f.options?.map(o => ({ ...o, label: txOption(o) }))
})));
function updateSchoolChildIdentity(index, key, value) {
  if (isCoGuardianInvitee.value && ['firstName', 'lastName', 'dateOfBirth'].includes(key)) return;
  clients.value[index][key] = value;
  syncSchoolChildIdentity(clients.value[index], ensureClientBag(index), intakeSteps.value.flatMap(s => s.fields || []));
  syncSiblingAddresses(clients.value, intakeResponses.clients, schoolDetailFields.value);
}
function updateSchoolChildAnswer(index, key, value) {
  ensureClientBag(index)[key] = value;
  syncSiblingAddresses(clients.value, intakeResponses.clients, schoolDetailFields.value);
}
function validateSchoolChildDetails() {
  if (!usesSchoolChildDetails.value) return true;
  syncSiblingAddresses(clients.value, intakeResponses.clients, schoolDetailFields.value);
  startClientErrors.value = clients.value.map((child, index) => {
    const errors = { firstName: !String(child.firstName || '').trim(), lastName: !String(child.lastName || '').trim(), dob: !validChildDob(child.dateOfBirth) };
    for (const field of schoolDetailFields.value) {
      if (field.required && matchesShowIf(field.showIf, intakeResponses.clients[index] || {})) {
        errors[field.key] = isBlankQuestionLikeValue(field, intakeResponses.clients[index] || {});
      }
    }
    return errors;
  });
  return !startClientErrors.value.some(row => Object.values(row).some(Boolean));
}
async function openSchoolChildDetails() {
  schoolChildDetailsOpen.value = true;
  await nextTick();
  document.querySelector('.school-child-editor')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
}
async function saveSchoolChildDetails() {
  if (!validateSchoolChildDetails()) {
    stepError.value = intakeLocale.value === 'es' ? 'Complete los datos de cada niño.' : 'Please complete the highlighted details for each child.';
    return;
  }
  clients.value.forEach((child, index) => syncSchoolChildIdentity(child, ensureClientBag(index), intakeSteps.value.flatMap(s => s.fields || [])));
  schoolChildDetailsOpen.value = false;
  stepError.value = '';
  await saveServerProgress();
}
function firstIncompleteSchoolChildStep() {
  if (!usesSchoolChildDetails.value) return -1;
  const completed = intakeResponses.submission.completedSchoolChildSteps || [];
  return flowSteps.value.findIndex(s => Number.isInteger(s.clientIndex) && !completed.includes(s.id));
}

const isSharedFamilySigningStep = computed(() => clients.value.length > 1
  && SHARED_SIGNING_STEP_TYPES.has(currentFlowStep.value?.type));
watch(dfProgressIndex, (idx) => {
  const n = Number(idx || 0);
  if (n > maxReachedProgressIndex.value) maxReachedProgressIndex.value = n;
});
const isUploadPasteEnabled = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'upload') return false;
  const label = String(step.label || '').toLowerCase();
  return !!step.allowPasteText || label.includes('cover') || label.includes('resume') || label.includes('cv');
});
const isCoverLetterStep = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'upload') return false;
  const label = String(step.label || '').toLowerCase();
  return label.includes('cover');
});
const isResumeStep = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'upload') return false;
  const label = String(step.label || '').toLowerCase();
  return label.includes('resume') || label.includes('cv');
});
const uploadPastePlaceholder = computed(() => {
  if (isResumeStep.value) return 'Paste your resume here';
  if (isCoverLetterStep.value) return 'Paste your cover letter here';
  return 'Paste your text here';
});
const isUploadStepBlockingContinue = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'upload' || !step.required) return false;
  if (isUploadPasteEnabled.value && coverLetterInputMode.value === 'paste') {
    return String(coverLetterPastedText.value || '').trim().length === 0;
  }
  return uploadStepFiles.value.length === 0;
});

const currentGuardianWaiverSectionKeys = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'guardian_waiver') return DEFAULT_GUARDIAN_WAIVER_SECTION_KEYS;
  const keys = Array.isArray(step.sectionKeys)
    ? step.sectionKeys.map((k) => String(k || '').trim()).filter(Boolean)
    : [];
  return keys.length ? keys : DEFAULT_GUARDIAN_WAIVER_SECTION_KEYS;
});
const GUARDIAN_WAIVER_RENDERABLE_SECTION_KEYS = new Set([
  'pickup_authorization',
  'walk_home_authorization',
  'emergency_contacts',
  'allergies_snacks',
  'meal_preferences'
]);
const guardianWaiverSectionLabels = {
  pickup_authorization: 'pickup authorization',
  walk_home_authorization: 'walk-home authorization',
  emergency_contacts: 'emergency contacts',
  allergies_snacks: 'medical information & allergies',
  meal_preferences: 'meals'
};
const guardianWaiverValidationKeys = computed(() => {
  const ctx = eventWaiverContext.value || {};
  const keys = [...new Set(currentGuardianWaiverSectionKeys.value)];
  return keys.filter((key) => {
    if (!GUARDIAN_WAIVER_RENDERABLE_SECTION_KEYS.has(key)) return false;
    if (key === 'meal_preferences' && ctx.mealsAvailable === false) return false;
    return true;
  });
});

function hasAnyFilledText(values = []) {
  return values.some((v) => String(v ?? '').trim().length > 0);
}

function isOptionalGuardianWaiverSectionSkipped(sectionKey, payload) {
  if (!payload || typeof payload !== 'object') return true;
  if (sectionKey === 'pickup_authorization') {
    if (payload.declinePickupAuthorization === true) return true;
    const rows = Array.isArray(payload.authorizedPickups) ? payload.authorizedPickups : [];
    return !rows.some((row) =>
      hasAnyFilledText([row?.name, row?.relationship, row?.phone])
    );
  }
  if (sectionKey === 'emergency_contacts') {
    if (payload.declineEmergencyContacts === true) return true;
    const rows = Array.isArray(payload.contacts) ? payload.contacts : [];
    return !rows.some((row) =>
      hasAnyFilledText([row?.name, row?.relationship, row?.phone])
    );
  }
  if (sectionKey === 'walk_home_authorization') {
    // The walk-home section is "satisfied" two ways: the parent explicitly
    // declined to authorize walk-home (allowedToWalkHome === false), OR
    // they affirmatively authorized AND filled in the required attestation.
    // The first case still needs a signature (to record the attestation
    // that they refused) only when the section was actually rendered AND
    // the parent flipped a value. We treat "untouched + still false" as
    // skippable so a program that renders the section but the parent
    // never touched it doesn't block submission.
    if (payload.allowedToWalkHome === true) return false;
    if (payload.allowedToWalkHome === false
        && !payload.allowedWindow
        && !payload.route
        && !payload.conditions
        && !payload.attestation) {
      return true;
    }
    return false;
  }
  return false;
}

const guardianWaiverClientLabels = computed(() => {
  const list = clients.value || [];
  return list.map((c, i) => {
    const name = [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ').trim();
    return name || `Child ${i + 1}`;
  });
});
const guardianDisplayNameForInsurance = computed(() =>
  [guardianFirstName.value, guardianMiddleName.value, guardianLastName.value].filter(Boolean).join(' ').trim()
);
const insuranceLegalFirstName = computed(() => {
  const bag = intakeResponses.submission || {};
  return String(bag.legal_first_name || guardianFirstName.value || '').trim();
});
const insuranceLegalLastName = computed(() => {
  const bag = intakeResponses.submission || {};
  return String(bag.legal_last_name || guardianLastName.value || '').trim();
});
const insuranceClientNames = computed(() => intakeForSelf.value
  ? [guardianDisplayNameForInsurance.value || tx('Client')]
  : sharedSigningRoster.value.map((member, i) => member.fullName || childDisplayName(i)));
const guardianDefaultPickup = computed(() => ({
  name: guardianDisplayNameForInsurance.value,
  relationship: String(guardianRelationship.value || '').trim() || 'Parent/Guardian',
  phone: String(guardianPhone.value || '').trim()
}));

function ensureGuardianWaiverIntakeShape() {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'guardian_waiver') return;
  if (!intakeResponses.submission || typeof intakeResponses.submission !== 'object') {
    intakeResponses.submission = {};
  }
  if (
    !intakeResponses.submission.guardianWaiverIntake
    || typeof intakeResponses.submission.guardianWaiverIntake !== 'object'
  ) {
    intakeResponses.submission.guardianWaiverIntake = { clients: [] };
  }
  const gw = intakeResponses.submission.guardianWaiverIntake;
  gw.stepId = step.id || null;
  const n = Math.max(1, clients.value.length);
  while (gw.clients.length < n) {
    gw.clients.push({ sections: {} });
  }
  while (gw.clients.length > n) {
    gw.clients.pop();
  }
}

const guardianWaiverBundleRef = computed(() => {
  void clients.value.length;
  ensureGuardianWaiverIntakeShape();
  const sub = intakeResponses.submission;
  if (!sub?.guardianWaiverIntake) {
    return { clients: [] };
  }
  return sub.guardianWaiverIntake;
});

watch(
  flowSteps,
  (steps) => {
    if (!steps.length) {
      currentFlowIndex.value = 0;
      return;
    }
    if (currentFlowIndex.value > steps.length - 1) {
      currentFlowIndex.value = Math.max(0, steps.length - 1);
    }
  },
  { flush: 'post' }
);

watch(
  () => [currentFlowStep.value?.id, currentFlowStep.value?.type],
  () => {
    if (currentFlowStep.value?.type !== 'communications') return;
    const stored = intakeResponses.submission?.communicationDraft || intakeResponses.submission?.communicationPreferences || {};
    communications.emailPreference = String(stored.emailPreference || communications.emailPreference || '');
    communications.noRoutineCalls = stored.noRoutineCalls === true;
    communications.noAutomaticEmail = stored.noAutomaticEmail === true;
    communications.alternativeContactInstructions = String(stored.alternativeContactInstructions || '');
    communications.smsPreference = String(stored.smsPreference || communications.smsPreference || '');
    communications.recipientPhone = String(stored.recipientPhone || '');
    communications.signerName = String(stored.signerName || '');
    communications.signatureAccepted = stored.version === communicationConsent.value?.version && stored.signatureAccepted === true
      && (!isTutoringEnrollment.value || stored.emailNoticeVersion === communicationsEmailNoticeVersion.value);
    communications.providerTextingOptIn = String(stored.providerTextingOptIn || communications.providerTextingOptIn || '');
    communications.programUpdatesOptIn = String(stored.programUpdatesOptIn || communications.programUpdatesOptIn || '');
    communications.internalWorkforceOptIn = String(stored.internalWorkforceOptIn || communications.internalWorkforceOptIn || '');
  },
  { immediate: true }
);

const getCurrentRegistrationRules = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'registration') return { allowMultiple: false, minSelections: 1, maxSelections: 1 };
  const allowMultiple = !!step?.selectionRules?.allowMultiple;
  const minRaw = Number(step?.selectionRules?.minSelections ?? 1);
  const maxRaw = Number(step?.selectionRules?.maxSelections ?? (allowMultiple ? 0 : 1));
  return {
    allowMultiple,
    minSelections: Math.max(0, Number.isFinite(minRaw) ? Math.trunc(minRaw) : 1),
    maxSelections: allowMultiple
      ? (Number.isFinite(maxRaw) && maxRaw > 0 ? Math.trunc(maxRaw) : null)
      : 1
  };
};

/** When intake_links.company_event_id is set, narrow options to that event (and hide picker in UI). */
const filterRegistrationOptionsByLinkedEvent = (options) => {
  const lockId = Number(link.value?.company_event_id || 0) || null;
  if (!lockId || !Array.isArray(options)) return options;
  const narrowed = options.filter((o) =>
    ['company_event', 'event'].includes(String(o.entityType || '').toLowerCase())
    && Number(o.entityId) === lockId
  );
  return narrowed.length ? narrowed : [];
};

const currentRegistrationOptions = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'registration') return [];
  if (String(step.sourceType || '') === 'agency_catalog') {
    const rows = Array.isArray(agencyRegistrationCatalog.value) ? agencyRegistrationCatalog.value : [];
    const mapped = rows
      .filter((it) => it && typeof it === 'object')
      .map((it) => {
        const kind = String(it.kind || '').trim().toLowerCase();
        const id = Number(it.id || 0) || null;
        const entityType = kind === 'company_event' ? 'company_event' : 'class';
        const title = String(it.title || '').trim() || (kind === 'company_event' ? `Event ${id}` : `Class ${id}`);
        const summaryText = String(it.summary || '').trim();
        const startsAtFormatted = formatIsoDatetime(it.startsAt);
        const endsAtFormatted = formatIsoDatetime(it.endsAt);
        const dollars = Math.max(0, Number(step?.selfPay?.costDollars || 0) || 0);
        return {
          id: `cat_${kind}_${id}`,
          label: title,
          description: [summaryText, startsAtFormatted ? `Starts: ${startsAtFormatted}` : ''].filter(Boolean).join(' · '),
          summaryText,
          startsAtFormatted,
          endsAtFormatted,
          startsAtRaw: it.startsAt || null,
          endsAtRaw: it.endsAt || null,
          imageUrl: String(it.imageUrl || it.image_url || '').trim(),
          entityType,
          entityId: id,
          videoJoinUrl: String(step.defaultVideoUrl || '').trim(),
          paymentLinkUrl: String(step?.selfPay?.paymentLinkUrl || '').trim(),
          costDollars: dollars,
          providerUserIdsCsv: String(step.providerUserIdsCsv || '').trim(),
          medicaidEligible: !!it.medicaidEligible,
          cashEligible: !!it.cashEligible,
          scheduleBlocks: [],
          frequencyLabel: null,
          termsSummary: null,
          displayCost: dollars > 0 ? `$${dollars.toFixed(2)}` : ''
        };
      })
      .filter((opt) => opt.id && opt.label && opt.entityId);
    return filterRegistrationOptionsByLinkedEvent(mapped);
  }
  const raw = Array.isArray(step.options)
    ? step.options
    : (Array.isArray(step.sourceConfig?.options) ? step.sourceConfig.options : []);
  const mappedManual = raw
    .filter((opt) => opt && typeof opt === 'object')
    .map((opt) => ({
      id: String(opt.id || opt.value || opt.label || '').trim(),
      label: String(opt.label || opt.value || '').trim(),
      description: String(opt.description || '').trim(),
      entityType: String(opt.entityType || step.sourceType || 'manual').trim().toLowerCase(),
      entityId: Number(opt.entityId || 0) || null,
      videoJoinUrl: String(opt.videoJoinUrl || step.defaultVideoUrl || '').trim(),
      paymentLinkUrl: String(opt.paymentLinkUrl || step?.selfPay?.paymentLinkUrl || '').trim(),
      costDollars: Math.max(0, Number(opt.costDollars || step?.selfPay?.costDollars || 0) || 0),
      providerUserIdsCsv: String(opt.providerUserIdsCsv || step.providerUserIdsCsv || '').trim(),
      medicaidEligible: !!opt.medicaidEligible,
      cashEligible: !!opt.cashEligible,
      scheduleBlocks: Array.isArray(opt.scheduleBlocks)
        ? opt.scheduleBlocks
          .filter((sb) => sb && typeof sb === 'object')
          .map((sb) => ({
            id: String(sb.id || ''),
            label: String(sb.label || '').trim(),
            startDate: String(sb.startDate || '').trim(),
            endDate: String(sb.endDate || '').trim(),
            startTime: String(sb.startTime || '').trim(),
            endTime: String(sb.endTime || '').trim(),
            sequenceDays: Math.max(1, Number(sb.sequenceDays || 1) || 1)
          }))
        : [],
      frequencyLabel: String(opt.frequencyLabel || '').trim(),
      termsSummary: String(opt.termsSummary || '').trim(),
      displayCost: (() => {
        const dollars = Math.max(0, Number(opt.costDollars || step?.selfPay?.costDollars || 0) || 0);
        return dollars > 0 ? `$${dollars.toFixed(2)}` : '';
      })()
    }))
    .filter((opt) => opt.id && opt.label);
  return filterRegistrationOptionsByLinkedEvent(mappedManual);
});

const hideRegistrationOptionsPicker = computed(() => {
  const lockId = Number(link.value?.company_event_id || 0) || null;
  if (!lockId || currentFlowStep.value?.type !== 'registration') return false;
  const opts = currentRegistrationOptions.value;
  if (opts.length !== 1) return false;
  const o = opts[0];
  return ['company_event', 'event'].includes(String(o.entityType || '').toLowerCase())
    && Number(o.entityId) === lockId;
});
const isCurrentRegistrationMulti = computed(() => getCurrentRegistrationRules().allowMultiple);
const currentRegistrationScheduleBlocks = computed(() => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'registration') return [];
  return (Array.isArray(step.scheduleBlocks) ? step.scheduleBlocks : [])
    .filter((sb) => sb && typeof sb === 'object')
    .map((sb) => ({
      id: String(sb.id || ''),
      label: String(sb.label || '').trim(),
      startDate: String(sb.startDate || '').trim(),
      endDate: String(sb.endDate || '').trim(),
      startTime: String(sb.startTime || '').trim(),
      endTime: String(sb.endTime || '').trim(),
      sequenceDays: Math.max(1, Number(sb.sequenceDays || 1) || 1)
    }));
});
const submissionId = ref(null);
// Set only after finalize succeeds. A reference number is shown only for a saved enrollment.
const confirmedSubmissionId = ref(null);
const consentLoading = ref(false);
const submitLoading = ref(false);
const finalizingPacket = ref(false);
const currentDocIndex = ref(0);
const signatureBlockRef = ref(null);
const signatureBlockFlash = ref(false);
const signatureData = ref('');
const lastSignatureData = ref('');
const forceDocResign = ref(false);
const showSavedSigPrompt = ref(false);
const signatureDocFlowIndexes = computed(() =>
  flowSteps.value
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => s?.type === 'document' && s?.template?.document_action_type === 'signature')
    .map(({ idx }) => idx)
);
const firstSignatureFlowIndex = computed(() =>
  signatureDocFlowIndexes.value.length ? signatureDocFlowIndexes.value[0] : -1
);
const allowSignatureReuseActions = computed(() => {
  const first = firstSignatureFlowIndex.value;
  if (first < 0) return false;
  return currentFlowIndex.value > first;
});
const pdfUrl = ref(null);
const pdfPreviewRef = ref(null);
const reviewPage = ref(1);
const reviewTotalPages = ref(0);
const canProceed = ref(true);
const pageNotice = ref('');
let pageNoticeTimer = null;
const navPulse = ref(false);
let navPulseTimer = null;
const emergencyPulse = ref(false);
let emergencyPulseTimer = null;
// Parent feedback: validation errors for the guardian-waiver step were showing
// up as one banner at the top of the page with no indication of WHICH child
// and WHICH section was incomplete. Track per-section errors here so the
// PublicIntakeGuardianWaiverStep can decorate the right card and the
// sub-field component can highlight the specific missing input.
const guardianWaiverStepRef = ref(null);
const guardianWaiverErrors = reactive({});
function clearGuardianWaiverErrors() {
  for (const k of Object.keys(guardianWaiverErrors)) delete guardianWaiverErrors[k];
}
const docStatus = reactive({});
const documentSigningRoster = ref(null);
const uploadStatus = reactive({});
const uploadStepFiles = ref([]);
const uploadStepInputRef = ref(null);
const coverLetterInputMode = ref('upload');
const coverLetterPastedText = ref('');
const referencesEntries = ref([
  { name: '', relationship: '', organization: '', phone: '', email: '' },
  { name: '', relationship: '', organization: '', phone: '', email: '' },
  { name: '', relationship: '', organization: '', phone: '', email: '' }
]);
const referencesWaived = ref(false);
const referencesDigitalFormConsent = ref(false);
const referenceContentWaiverAcknowledged = ref(false);
const jobDescriptionSummary = ref(null);
const jobAckPdfZoom = ref(125);
const jobDescriptionAcknowledged = ref(false);
const bestTimeToContact = ref('');
const hiringNotifications = ref({channel:'email'});
const interviewAvailability = ref('');
const applicantCredential = ref('');
const applicantLicenseNumber = ref('');
const independentlyCredentialed = ref(null);
const groupPracticeInsurances = ref('');
const willingToSupervise = ref(false);
const referenceReleaseAcknowledged = ref(false);
const jobResumeFile = ref(null);
const jobCoverFile = ref(null);
const jobResumeUploadedName = ref('');
const jobCoverUploadedName = ref('');
const jobResumeFileName = computed(() => jobResumeFile.value?.name || jobResumeUploadedName.value || '');
const jobCoverFileName = computed(() => jobCoverFile.value?.name || jobCoverUploadedName.value || '');
const jobResumeFlowStep = computed(() =>
  (flowSteps.value || []).find((s) => String(s?.type || '') === 'upload' && /resume|cv/i.test(String(s?.label || s?.id || '')))
);
const jobCoverFlowStep = computed(() =>
  (flowSteps.value || []).find((s) => String(s?.type || '') === 'upload' && /cover/i.test(String(s?.label || s?.id || '')))
);
const defaultReferencesAuthorizationNotice =
  'By submitting this information, you authorize [tenant] to contact the individuals listed and obtain information regarding your employment history, educational background, professional conduct, and qualifications for employment.';

const referencesAuthorizationNotice = computed(() => {
  const raw = String(
    currentFlowStep.value?.authorizationNotice || defaultReferencesAuthorizationNotice
  );
  const tenant = String(
    agencyInfo.value?.official_name
    || agencyInfo.value?.name
    || link.value?.organization_name
    || 'this organization'
  ).trim() || 'this organization';
  return tx(raw.replace(/\[tenant\]/gi, tenant));
});

const referencesRequiredCount = computed(() => {
  const s = currentFlowStep.value;
  if (!s || s.type !== 'references') return 3;
  return Math.max(1, Number(s.minReferences || 3) || 3);
});
const embeddedSmartSchoolRoi = ref(null);
const embeddedSmartDisclosure = ref(null);
const embeddedPacketSections = ref({});
const packetSectionContexts = ref(null);
const templateHtmlLoads = new Map();
const packetSectionLoads = new Map();
const disclosureContextLoads = new Map();
const agencyRegistrationCatalog = ref([]);

/**
 * Derive snack/meal config for the guardian waiver step from whichever company event
 * the guardian selected in the registration step. Falls back to "snacks yes, no meals"
 * when no catalog event is found.
 */
const eventWaiverContext = computed(() => {
  const sels = intakeResponses.submission?.registrationSelections;
  const selArr = Array.isArray(sels) ? sels : [];
  // Find first selection that references a company event
  for (const sel of selArr) {
    if (sel.entityType === 'company_event' && sel.entityId) {
      const catalogItem = agencyRegistrationCatalog.value.find(
        (item) => item.kind === 'company_event' && Number(item.id) === Number(sel.entityId)
      );
      if (catalogItem) {
        return {
          snacksAvailable: catalogItem.snacksAvailable !== false,
          snackOptions: Array.isArray(catalogItem.snackOptions) ? catalogItem.snackOptions : [],
          mealsAvailable: !!catalogItem.mealsAvailable,
          mealOptions: Array.isArray(catalogItem.mealOptions) ? catalogItem.mealOptions : []
        };
      }
    }
  }
  // If the link is locked to a specific event, look for it in the catalog too
  const linkedEventId = Number(link.value?.company_event_id || 0);
  if (linkedEventId) {
    const catalogItem = agencyRegistrationCatalog.value.find(
      (item) => item.kind === 'company_event' && Number(item.id) === linkedEventId
    );
    if (catalogItem) {
      return {
        snacksAvailable: catalogItem.snacksAvailable !== false,
        snackOptions: Array.isArray(catalogItem.snackOptions) ? catalogItem.snackOptions : [],
        mealsAvailable: !!catalogItem.mealsAvailable,
        mealOptions: Array.isArray(catalogItem.mealOptions) ? catalogItem.mealOptions : []
      };
    }
  }
  return { snacksAvailable: true, snackOptions: [], mealsAvailable: false, mealOptions: [] };
});

const registrationCompletion = ref(null);
const registrationReturningAutoMatch = ref(null);

/**
 * First-name for the top-of-success banner greeting. We prefer whatever the
 * guardian explicitly typed for themselves, falling back to the signer name
 * on the submission. Kept short (first token) so the greeting stays
 * conversational ("You're all set, Michael!" not "You're all set, Michael A
 * Mendez!").
 */
const registrationThankYouName = computed(() => {
  const sources = [
    guardianFirstName.value,
    intakeResponses?.guardian?.firstName,
    intakeResponses?.guardian?.first_name,
    intakeResponses?.submission?.firstName,
    registrationCompletion.value?.signerFirstName,
    registrationCompletion.value?.signerName,
    intakeResponses?.signerInfo?.name
  ];
  for (const raw of sources) {
    const str = String(raw || '').trim();
    if (!str) continue;
    return str.split(/\s+/)[0];
  }
  return '';
});

/**
 * Tenant name for the "we're excited you chose <X>" line. Mirrors the
 * `communicationsTenantName` fallback chain so the wording stays consistent
 * with the rest of the flow.
 */
const registrationThankYouTenantName = computed(() =>
  String(
    agencyInfo.value?.official_name
    || agencyInfo.value?.name
    || organizationInfo.value?.official_name
    || organizationInfo.value?.name
    || 'our team'
  ).trim() || 'our team'
);

/**
 * Names of each client (child) that was registered, pulled from
 * `clientBundleLinks` which the backend returns after finalize. This gives
 * the banner a per-child confirmation line so families with multiple
 * children can see every registration landed.
 */
const registeredClientNames = computed(() => {
  const bundles = Array.isArray(clientBundleLinks.value) ? clientBundleLinks.value : [];
  const names = [];
  const seen = new Set();
  for (const b of bundles) {
    const name = String(b?.clientName || '').trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
  }
  return names;
});

/**
 * Short email-status line shown inside the banner. We deliberately suppress
 * this while the packet is still being prepared (polling for downloadUrl)
 * so the banner doesn't flash a premature "check your email" message.
 */
const registrationEmailMessageForBanner = computed(() => {
  if (!downloadUrl.value) return '';
  if (String(emailDeliveryStatus.value?.reason || '').includes('enrollment_automatic_email_off')) return 'Your enrollment is saved. No automatic email was sent, as requested. You can use the portal access options here.';
  if (emailDeliveryStatus.value?.essentialConfirmation && emailDeliveryStatus.value?.sent) return 'A brief enrollment confirmation has been emailed. Your signed documents are available below; they were not attached to that email.';
  if (emailDeliveryStatus.value?.attempted && emailDeliveryStatus.value?.sent === false
    && ['failed', 'bounced', 'undelivered', 'blocked'].includes(String(emailDeliveryStatus.value?.status || emailDeliveryStatus.value?.deliveryStatus || '').toLowerCase())) {
    return "We couldn't deliver the confirmation email right now — please use the download buttons below to grab your packet.";
  }
  if (emailDeliveryStatus.value?.sent !== true) return pendingConfirmationMessage.value;
  const email = String(
    registrationCompletion.value?.loginEmail || guardianEmail.value || ''
  ).trim();
  return email
    ? `A confirmation with your registration details has been sent to ${email}.`
    : 'A confirmation with your registration details has been emailed to you.';
});

// ── Intake (non-registration) success-page helpers ──
// Parent feedback: the old "Successfully Submitted" screen had no logo, no
// details, no welcome message — just a bare sentence. The computed props
// below feed the new `.intake-thankyou-banner` and the logo row so every
// form type ends on the same reassuring note. These reuse the same name/
// tenant fallbacks as the registration banner so a tenant that customized
// one gets the benefit of both.
const successLogoScreens = computed(() => {
  const screens = Array.isArray(introScreens.value) ? introScreens.value : [];
  return screens.filter((s) => s?.logoUrl);
});
const intakeThankYouName = computed(() => registrationThankYouName.value);
const intakeThankYouTenantName = computed(() => registrationThankYouTenantName.value);
const officeCompleteLead = computed(() => t('officeCompleteSubmitted'));
const officeCompletePagerLabel = computed(() => {
  const pages = dfProgressSteps.value || [];
  const total = Math.max(pages.length, 1);
  return intakeLocale.value === 'es'
    ? `Paso ${total} de ${total}`
    : `Step ${total} of ${total}`;
});
const intakeRegisteredNames = computed(() => {
  // Prefer the per-client bundle list (always populated after finalize). Fall
  // back to clientDisplayNames when the form is non-registration and bundles
  // aren't returned.
  const fromBundles = registeredClientNames.value;
  if (fromBundles.length) return fromBundles;
  const raw = Array.isArray(clientDisplayNames.value) ? clientDisplayNames.value : [];
  const out = [];
  const seen = new Set();
  for (const name of raw) {
    const s = String(name || '').trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
  }
  return out;
});
const pendingConfirmationMessage = computed(() => packetNeedsReview.value
  ? (intakeLocale.value === 'es'
    ? 'Recibimos su información, pero su paquete necesita revisión. El correo de confirmación aún no se ha enviado. Comuníquese con su equipo e indique el número de referencia.'
    : 'We received your information, but your packet needs review. The confirmation email has not been sent yet. Contact your team with the reference number.')
  : (intakeLocale.value === 'es'
    ? 'Recibimos su inscripción. El correo de confirmación es distinto del enlace para crear su contraseña. Su entrega aún no se ha confirmado; guarde su referencia y descargue sus documentos abajo.'
    : 'Enrollment received. Your confirmation email is separate from portal password setup. Confirmation delivery is not confirmed yet; keep your reference number and download your documents below.'));
const intakeSuccessEmailMessage = computed(() => {
  if (emailDeliveryStatus.value?.essentialConfirmation && emailDeliveryStatus.value?.sent === true) return intakeLocale.value === 'es' ? 'Enviamos una confirmación breve. Sus documentos están disponibles en esta página; no se adjuntaron al correo.' : 'A brief confirmation was emailed. Your documents are available on this page; they were not attached to the email.';
  if (String(emailDeliveryStatus.value?.reason || emailDeliveryStatus.value?.error || '').includes('enrollment_automatic_email_off')) return intakeLocale.value === 'es' ? 'Inscripción guardada. Respetamos su elección de no recibir correo automático. Aún puede solicitar acceso al portal aquí.' : 'Enrollment saved. Automatic email is off as you requested. You can still request portal access here.';
  if (emailDeliveryStatus.value?.attempted && emailDeliveryStatus.value?.sent === false
    && ['failed', 'bounced', 'undelivered', 'blocked'].includes(String(emailDeliveryStatus.value?.status || emailDeliveryStatus.value?.deliveryStatus || '').toLowerCase())) {
    const to = String(emailDeliveryStatus.value?.to || guardianEmail.value || '').trim();
    return to
      ? t('intakeEmailFailedTo').replace('{email}', to)
      : t('intakeEmailFailed');
  }
  if (emailDeliveryStatus.value?.sent !== true) return pendingConfirmationMessage.value;
  const email = String(guardianEmail.value || '').trim();
  if (email) return t('intakeConfirmationEmailedTo').replace('{email}', email);
  return t('intakeConfirmationEmailed');
});

const loginHelpSending = ref(false);
const loginHelpMessage = ref('');
const missingRequiredQuestionKeys = ref([]);

/** The event the user just registered for (title, date, iCal link) — derived from selections + catalog. */
const registeredEventSummary = computed(() => {
  // Highest-fidelity source: structured event metadata from the backend
  // (populated when the link is hard-bound to a company_event_id, where
  // the user never went through an interactive selection step). This
  // path gives us title + starts_at + address without depending on the
  // registration catalog being loaded.
  const backendEvent = registrationCompletion.value?.event;
  if (backendEvent && (backendEvent.title || backendEvent.startsAt)) {
    const title = String(backendEvent.title || '').trim();
    const startsAtRaw = backendEvent.startsAt || null;
    const endsAtRaw = backendEvent.endsAt || null;
    const startsAtFormatted = startsAtRaw ? formatIsoDatetime(startsAtRaw) : null;
    const icalUrl = startsAtRaw
      ? buildIcalDataUri({
          title,
          startsAt: startsAtRaw,
          endsAt: endsAtRaw,
          description: String(backendEvent.address || '').trim()
        })
      : null;
    const publicEventUrl = String(backendEvent.publicEventUrl || '').trim() || null;
    return { title, startsAtFormatted, icalUrl, startsAtRaw, endsAtRaw, publicEventUrl };
  }

  const selections = Array.isArray(intakeResponses.submission?.registrationSelections)
    ? intakeResponses.submission.registrationSelections
    : [];
  // Prefer catalog-backed event
  const eventSel = selections.find((s) => {
    const et = String(s?.entityType || s?.type || '').toLowerCase();
    return et === 'company_event' || et === 'event';
  }) || selections[0] || null;
  if (!eventSel) {
    // Fall back to eventSummary hint from backend (available after polling)
    const hint = String(registrationCompletion.value?.eventSummary || '').trim();
    if (hint) return { title: hint, startsAtFormatted: null, icalUrl: null, startsAtRaw: null, endsAtRaw: null };
    return null;
  }
  // Try to match in catalog rows for rich data
  const catalog = Array.isArray(agencyRegistrationCatalog.value) ? agencyRegistrationCatalog.value : [];
  const catRow = catalog.find((r) => Number(r.id) === Number(eventSel.entityId));
  const title = String(catRow?.title || eventSel.label || '').trim();
  const startsAtRaw = catRow?.startsAt || null;
  const endsAtRaw = catRow?.endsAt || null;
  const startsAtFormatted = formatIsoDatetime(startsAtRaw);
  const icalUrl = buildIcalDataUri({
    title,
    startsAt: startsAtRaw,
    endsAt: endsAtRaw,
    description: String(catRow?.summary || '').trim()
  });
  // Public-event URL prefers backend-supplied path (so it's
  // env-aware), then catalog hint. Best-effort.
  const publicEventUrl = String(
    registrationCompletion.value?.event?.publicEventUrl
    || catRow?.publicUrl
    || (eventSel?.entityId ? `/company-events/${eventSel.entityId}` : '')
    || ''
  ).trim() || null;
  return { title, startsAtFormatted, icalUrl, startsAtRaw, endsAtRaw, publicEventUrl };
});
const fieldValuesByTemplate = reactive({});
const sessionToken = ref(String(route.query?.session || '').trim());
const {
  isOpen: stopEnrollmentOpen, busy: stopEnrollmentLoading, failed: stopEnrollmentFailed,
  stopped: enrollmentStopped, open: cancelEnrollment, cancel: keepCompletingEnrollment, confirm: terminateEnrollment
} = useEnrollmentTermination({
  getSessionToken: () => sessionToken.value,
  stopSession: async (token) => {
    const { data } = await api.delete(`/public-intake/${publicKey}/session`, {
      data: { sessionToken: token }, skipGlobalLoading: true
    });
    return data;
  },
  onStopped: () => { clearPersistedDraft(); resetIntakeState(); }
});

provide('intakeSessionToken', sessionToken);
// Initial rendering must not autosave empty defaults over a returning parent's draft.
const loadingSavedProgress = ref(Boolean(sessionToken.value));
const savedProgressLoadFailed = ref(false);
const submissionStorageKey = computed(() =>
  sessionToken.value
    ? `public_intake_submission_${publicKey}_${sessionToken.value}`
    : `public_intake_submission_${publicKey}`
);
// Always scope drafts to the resume token when present so two parents on the
// same school link never share browser draft storage.
const draftStorageKey = computed(() =>
  sessionToken.value
    ? `public_intake_draft_${publicKey}_${sessionToken.value}`
    : `public_intake_draft_${publicKey}`
);
const DRAFT_STORAGE_VERSION = 1;
const DRAFT_TTL_MS = 60 * 60 * 1000;
const isRestoringDraft = ref(false);
const draftRestoredMessage = ref('');
let draftPersistTimer = null;
let draftRestoredBannerTimer = null;

const signerInitials = ref('');
const roiContext = ref(null);
const issuedRoiCompleted = ref(false);
const issuedRoiSigningAccess = ref(null);
const issuedRoiRecipientEmail = ref('');
const disclosureContext = ref(null);
const organizationId = ref('');

const guardianFirstName = ref('');
const guardianMiddleName = ref('');
const guardianLastName = ref('');
const guardianEmail = ref('');
const portalEnrollmentEmail = ref('');
const guardianPhone = ref('');
const starterDob = ref('');
const fluentLanguagesInput = ref('');
const guardianRelationship = ref('');
const otherGuardian = reactive({
  hasLegalRights: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  relationship: '',
  courtFiles: [],
  courtDocumentsUploaded: false
});
const intakeLegal = ref(null);
const canEditIntakeLegal = computed(() => canUseDevFill.value);

const otherGuardianCopy = computed(() => {
  const legal = intakeLegal.value || {};
  const school = isSchoolScopedIntake.value;
  return {
    title: t('custodyOtherGuardianTitle'),
    lead: legal.otherGuardianLead || (school ? t('custodyOtherGuardianLeadSchool') : t('custodyOtherGuardianLead')),
    ageOfConsentNote: legal.ageOfConsentNote || t('ageOfConsentNote'),
    noEmailWarning: legal.noEmailWarning || t('otherGuardianNoEmailWarning'),
    resources: Array.isArray(legal.resources) && legal.resources.length
      ? legal.resources
      : [
        {
          label: 'Colorado age of consent for psychotherapy (CSI / GT alert, 2019)',
          url: 'https://resources.csi.state.co.us/wp-content/uploads/2022/07/GT-Alert_Colorado-Lowers-Age-of-Consent-for-Psychotherapy-Services-to-12-Years-Old.pdf'
        },
        {
          label: 'Colorado HB17-1320 (related bill history)',
          url: 'https://leg.colorado.gov/bills/hb17-1320'
        }
      ],
    rightsLabel: t('otherGuardianLegalRights'),
    selectOption: t('selectOption'),
    yes: school ? t('otherGuardianLegalYesSchool') : t('otherGuardianLegalYes'),
    no: t('otherGuardianLegalNo'),
    firstName: t('otherGuardianFirstName'),
    lastName: t('otherGuardianLastName'),
    email: school ? t('otherGuardianEmailSchool') : t('otherGuardianEmail'),
    phone: t('otherGuardianPhone'),
    relationship: t('otherGuardianRelationship'),
    reachOutNote: school ? t('otherGuardianReachOutNoteSchool') : t('otherGuardianReachOutNote'),
    courtDocsLabel: t('otherGuardianCourtDocsLabel'),
    courtDocsHelp: t('otherGuardianCourtDocsHelp'),
    viewConsentDetails: t('otherGuardianViewConsent'),
    chooseFiles: t('chooseFiles'),
    noFileChosen: t('noFileChosen'),
    firstPlaceholder: tx('First'),
    lastPlaceholder: tx('Last'),
    relationshipPlaceholder: intakeLocale.value === 'es' ? 'p. ej., Copadre, Tutor' : 'e.g., Co-parent, Guardian',
    emailPlaceholder: 'name@email.com',
    phonePlaceholder: '(555) 123-4567',
    close: t('close')
  };
});
function onIntakeLegalSaved(payload) {
  const loc = String(intakeLocale.value || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  intakeLegal.value = payload?.[loc] || payload || intakeLegal.value;
}

function seedOfficeCommsDraft() {
  officeCommsDraft.emailTitle = officeCommsSaved('emailTitle') || communicationsEmailTitle.value;
  officeCommsDraft.emailDisclosure = officeCommsSaved('emailDisclosure') || communicationsEmailDisclosure.value;
  officeCommsDraft.emailAllLabel = officeCommsSaved('emailAllLabel') || communicationsEmailAllLabel.value;
  officeCommsDraft.emailSchedulingOnlyLabel = officeCommsSaved('emailSchedulingOnlyLabel') || communicationsEmailSchedulingOnlyLabel.value;
  officeCommsDraft.smsTitle = officeCommsSaved('smsTitle') || communicationsSmsTitle.value;
  officeCommsDraft.smsDisclosure = officeCommsSaved('smsDisclosure') || communicationsSmsDisclosure.value;
  officeCommsDraft.smsYesLabel = officeCommsSaved('smsYesLabel') || communicationsSmsYesLabel.value;
  officeCommsDraft.providerTitle = officeCommsSaved('providerTitle') || communicationsProviderTextingTitle.value;
  officeCommsDraft.providerIntro = officeCommsSaved('providerIntro') || communicationsProviderTextingIntro.value || '';
  officeCommsDraft.providerClosing = officeCommsSaved('providerClosing') || communicationsProviderTextingClosing.value || '';
  officeCommsDraft.providerYesLabel = officeCommsSaved('providerYesLabel') || communicationsProviderTextingYesLabel.value;
  officeCommsDraft.providerNoLabel = officeCommsSaved('providerNoLabel') || communicationsProviderTextingNoLabel.value;
}

async function saveOfficeCommunicationsCopy() {
  const slug = String(agencyInfo.value?.portal_url || agencyInfo.value?.slug || '').trim();
  if (!slug) return;
  officeCommsSaving.value = true;
  officeCommsSaveStatus.value = '';
  try {
    const { data } = await api.patch(`/public/agency-support/${encodeURIComponent(slug)}/settings`, {
      officeCommunications: { ...officeCommsDraft }
    });
    officeCommunicationsCopy.value = data?.officeCommunications || { ...officeCommsDraft };
    officeCommsSaveStatus.value = 'Saved.';
  } catch (e) {
    officeCommsSaveStatus.value = e?.response?.data?.error?.message || 'Unable to save.';
  } finally {
    officeCommsSaving.value = false;
  }
}

function personDisplayName(...parts) {
  return parts.map((p) => String(p || '').trim()).filter(Boolean).join(' ');
}

function seedReminderContacts() {
  const stored = Array.isArray(intakeResponses.submission?.appointment_reminder_contacts)
    ? intakeResponses.submission.appointment_reminder_contacts
    : [];
  const byRole = new Map(stored.filter((c) => c?.role && c.role !== 'other').map((c) => [c.role, c]));
  const extras = stored.filter((c) => c?.role === 'other' || String(c?.id || '').startsWith('extra'));
  const g = intakeResponses.guardian || {};
  const me = byRole.get('me') || {};
  const cards = [{
    id: 'me',
    role: 'me',
    label: 'Me',
    included: me.included === true,
    name: me.name || personDisplayName(guardianFirstName.value, guardianMiddleName.value, guardianLastName.value),
    email: me.email || guardianEmail.value || g.email || '',
    phone: me.phone || guardianPhone.value || g.phone || g.phoneNumber || '',
    relationship: me.relationship || guardianRelationship.value || 'Parent / guardian',
    source: 'You'
  }];
  const ogName = personDisplayName(otherGuardian.firstName, otherGuardian.lastName);
  const other = byRole.get('other_parent') || {};
  if (ogName || otherGuardian.email || other.name || other.email) {
    cards.push({
      id: 'other_parent',
      role: 'other_parent',
      label: 'Another parent or guardian',
      included: other.included === true,
      name: other.name || ogName,
      email: other.email || otherGuardian.email || '',
      phone: other.phone || otherGuardian.phone || '',
      relationship: other.relationship || otherGuardian.relationship || 'Co-parent',
      source: 'From earlier in this packet'
    });
  }
  const emergency = byRole.get('emergency_contact') || {};
  const emName = String(emergency.name || g.emergency_contact_name || intakeResponses.submission?.emergency_contact_name || '').trim();
  const emPhone = String(emergency.phone || g.emergency_contact_phone || intakeResponses.submission?.emergency_contact_phone || '').trim();
  const emRel = String(emergency.relationship || g.emergency_contact_relationship || intakeResponses.submission?.emergency_contact_relationship || '').trim();
  if (emName || emPhone || emergency.email) {
    cards.push({
      id: 'emergency_contact',
      role: 'emergency_contact',
      label: 'Emergency contact',
      included: emergency.included === true,
      name: emName,
      email: emergency.email || '',
      phone: emPhone,
      relationship: emRel || 'Emergency contact',
      source: 'From family contact'
    });
  }
  extras.forEach((c, idx) => {
    cards.push({
      id: c.id || `extra-${idx + 1}`,
      role: 'other',
      label: c.label || 'Someone else',
      included: c.included === true,
      name: c.name || '',
      email: c.email || '',
      phone: c.phone || '',
      relationship: c.relationship || '',
      source: 'Added on this page'
    });
  });
  reminderContacts.value = cards;
}

function addReminderContact() {
  reminderContacts.value = [
    ...reminderContacts.value,
    {
      id: `extra-${Date.now()}`,
      role: 'other',
      label: 'Someone else',
      included: false,
      name: '',
      email: '',
      phone: '',
      relationship: '',
      source: 'Added on this page'
    }
  ];
}

function removeReminderContact(id) {
  reminderContacts.value = reminderContacts.value.filter((c) => c.id !== id);
}

async function loadOfficePdfEmailTemplate() {
  if (!canEditIntakeLegal.value || officePdfEmailLoaded.value || !publicKey) return;
  try {
    const { data } = await api.get(`/public-intake/${encodeURIComponent(publicKey)}/summary-pdf/email-template`);
    officePdfEmailDraft.subject = data?.subject || '';
    officePdfEmailDraft.body = data?.body || '';
    officePdfEmailDraft.senderIdentityId = data?.senderIdentityId ? String(data.senderIdentityId) : '';
    officePdfEmailIdentities.value = Array.isArray(data?.identities) ? data.identities : [];
    officePdfEmailLoaded.value = true;
  } catch {
    officePdfEmailLoaded.value = false;
  }
}

async function saveOfficePdfEmailTemplate() {
  officePdfEmailSaving.value = true;
  officePdfEmailStatus.value = '';
  try {
    const { data } = await api.put(`/public-intake/${encodeURIComponent(publicKey)}/summary-pdf/email-template`, {
      subject: officePdfEmailDraft.subject,
      body: officePdfEmailDraft.body,
      senderIdentityId: officePdfEmailDraft.senderIdentityId || null
    });
    officePdfEmailDraft.subject = data?.subject || officePdfEmailDraft.subject;
    officePdfEmailDraft.body = data?.body || officePdfEmailDraft.body;
    officePdfEmailDraft.senderIdentityId = data?.senderIdentityId ? String(data.senderIdentityId) : '';
    officePdfEmailIdentities.value = Array.isArray(data?.identities) ? data.identities : officePdfEmailIdentities.value;
    officePdfEmailStatus.value = 'Saved.';
  } catch (e) {
    officePdfEmailStatus.value = e?.response?.data?.error?.message || 'Unable to save.';
  } finally {
    officePdfEmailSaving.value = false;
  }
}
function otherGuardianFieldBag() {
  if (isTutoringEnrollment.value) return { other_guardian_portal_requested: intakeResponses.submission.other_guardian_portal_requested || '', other_guardian_send_intake_link: 'no' };
  if (isOfficeInDepthIntake.value && ['couple', 'family'].includes(serviceSubject.value)) return {};
  const rights = String(otherGuardian.hasLegalRights || '').trim().toLowerCase();
  const needsOther = rights === 'yes' || rights === 'shared';
  // Both school and office guardians explicitly request the other parent's
  // enrollment here. Portal activation remains a separate completed-enrollment step.
  const sendLink = needsOther ? 'yes' : 'no';
  return {
    other_guardian_communication: needsOther ? 'yes' : 'no',
    other_guardian_has_legal_rights: otherGuardian.hasLegalRights,
    other_guardian_first_name: otherGuardian.firstName,
    other_guardian_last_name: otherGuardian.lastName,
    other_guardian_email: otherGuardian.email,
    other_guardian_phone: otherGuardian.phone,
    other_guardian_relationship: otherGuardian.relationship,
    other_guardian_send_intake_link: sendLink,
    other_guardian_send_later: 'no',
    other_guardian_court_docs: otherGuardian.courtDocumentsUploaded || (otherGuardian.courtFiles || []).length ? 'yes' : 'no',
    legal_authority: needsOther ? 'shared' : 'yes'
  };
}
function otherGuardianContactOk() {
  if (isTutoringEnrollment.value || serviceSubject.value === 'representative') return true;
  if (isOfficeInDepthIntake.value && ['couple', 'family'].includes(serviceSubject.value)) return true;
  if (intakeForSelf.value !== false || isCoGuardianInvitee.value) return true;
  const rights = String(otherGuardian.hasLegalRights || '').trim().toLowerCase();
  if (!rights) return false;
  if (rights !== 'yes' && rights !== 'shared') return true;
  const emailOk = isValidEmailAddress(otherGuardian.email);
  const phoneOk = String(otherGuardian.phone || '').replace(/\D/g, '').length >= 7;
  const filesOk = otherGuardian.courtDocumentsUploaded || (Array.isArray(otherGuardian.courtFiles) && otherGuardian.courtFiles.length > 0);
  return emailOk || phoneOk || filesOk;
}
function otherGuardianBlockReason() {
  if (otherGuardianContactOk()) return '';
  const rights = String(otherGuardian.hasLegalRights || '').trim().toLowerCase();
  if (!rights) return t('otherGuardianRightsRequired');
  return t('otherGuardianContactRequired');
}
async function uploadOtherGuardianCourtFiles() {
  const files = Array.isArray(otherGuardian.courtFiles) ? otherGuardian.courtFiles : [];
  if (!files.length || !submissionId.value) return;
  const formData = new FormData();
  formData.append('stepId', 'custody_documents');
  formData.append('label', 'Court documents');
  files.forEach((f) => formData.append('files', f));
  try {
    await api.post(`/public-intake/${publicKey}/${submissionId.value}/upload`, formData, {
      headers:{'x-intake-session':sessionToken.value},
      skipGlobalLoading: true
    });
    otherGuardian.courtDocumentsUploaded = true;
    otherGuardian.courtFiles = [];
  } catch {
    /* optional — packet can continue */
  }
}
const resumedCoGuardianInvite = ref(false);
const isCoGuardianInvitee = computed(() => resumedCoGuardianInvite.value || Boolean(String(route.query.coGuardian || '').trim()));
const coGuardianInviteError = ref('');
const coGuardianDependents = ref([]);
const excludedCoGuardianChildren = ref([]);
const coGuardianInsuranceOnFile = computed(() => isCoGuardianInvitee.value && coGuardianDependents.value.length > 0 && coGuardianDependents.value.every(dep => dep.insuranceOnFile));
const addCoGuardianInsurance = ref(false);
const useCoGuardianInsuranceOnFile = computed(() => coGuardianInsuranceOnFile.value && !addCoGuardianInsurance.value);
watch(addCoGuardianInsurance, (add) => {
  if (!isCoGuardianInvitee.value || !coGuardianInsuranceOnFile.value || isRestoringDraft.value) return;
  intakeResponses.submission.insuranceInfo = {
    ...(intakeResponses.submission.insuranceInfo || {}), useInsuranceOnFile: !add
  };
}, { flush: 'sync' });
const officeCopyEmail = ref('');
const officeEmailSending = ref(false);
const officeEmailStatus = ref('');
const officePdfEmailDraft = reactive({
  subject: '',
  body: '',
  senderIdentityId: ''
});
const officePdfEmailIdentities = ref([]);
const officePdfEmailSaving = ref(false);
const officePdfEmailStatus = ref('');
const officePdfEmailLoaded = ref(false);
const coGuardianInviteResult = ref(null);
const showCoGuardianOutreach = computed(() => {
  const rights = String(otherGuardian.hasLegalRights || '').trim().toLowerCase();
  if (rights !== 'yes' && rights !== 'shared') return false;
  return !!coGuardianInviteResult.value;
});
const downloadUrl = ref('');
const officeSummaryDownloading = ref(false);
const officeSummaryError = ref('');
const clientBundleLinks = ref([]);
const completedRois = ref([]);
const completedRoiError = ref('');
let completedRoiRequest = 0;
async function loadCompletedRois() {
  const run = ++completedRoiRequest;
  completedRois.value = [];
  completedRoiError.value = '';
  const id = confirmedSubmissionId.value || submissionId.value;
  if (step.value !== 3 || !isSchoolScopedIntake.value || isSmartSchoolRoi.value || !id || !sessionToken.value) return;
  try {
    const {data} = await api.get(`/public-intake/${publicKey}/${id}/signed-rois`, {params:{sessionToken:sessionToken.value},skipGlobalLoading:true});
    if (run === completedRoiRequest) completedRois.value = data.documents || [];
  } catch {
    if (run === completedRoiRequest) completedRoiError.value = intakeLocale.value === 'es' ? 'La autorización firmada aún no está disponible. Intente de nuevo.' : 'The signed ROI is not available yet. Try again.';
  }
}
watch(() => [step.value, confirmedSubmissionId.value, clientBundleLinks.value.length], loadCompletedRois);
function enrollmentPacketViewLabel(name) {
  const who = String(name || '').trim();
  if (intakeLocale.value === 'es') return who ? `Ver el paquete de inscripción de ${who}` : 'Ver el paquete de inscripción';
  return who ? `View ${who}'s enrollment packet` : 'View enrollment packet';
}
const jobApplicationSubmitted = ref(false);

// Multi-child post-submit UX helpers — used on step 3 ("Successfully
// Submitted") to replace the single "Preparing PDF…" panel with a
// multi-child progressive list. We can't rely solely on
// clientBundleLinks.length to detect multi-child because polling starts
// with an empty list and ramps up, so we capture the expected child count
// from the form state at submit time and keep it stable through polling.
// Child names from the status endpoint when the completion page was reloaded
// and local form state is gone.
const completedSubmissionRoster = ref([]);
const expectedChildCount = computed(() => {
  const kids = Array.isArray(intakeResponses?.clients)
    ? intakeResponses.clients
    : [];
  return Math.max(1, kids.length || 0, completedSubmissionRoster.value.length);
});
const isMultiChildPostSubmit = computed(() => {
  // Job applications never have multiple "kids", so opt them out cleanly.
  if (jobApplicationSubmitted.value) return false;
  return expectedChildCount.value > 1;
});
const downloadableChildBundles = computed(() => (
  Array.isArray(clientBundleLinks.value)
    ? clientBundleLinks.value.filter((bundle) => String(bundle?.downloadUrl || '').trim())
    : []
));
const isMultiChildPacketsAllReady = computed(() => {
  if (!isMultiChildPostSubmit.value) return false;
  return downloadableChildBundles.value.length >= expectedChildCount.value;
});
// While waiting for siblings to finish bundling, render placeholder rows
// for each child whose name we know but whose packet hasn't appeared in
// clientBundleLinks yet. Falls back to "Child N" labels if we don't have
// a name for some reason. Keeps the parent oriented re: how many packets
// are still being generated so they don't think a kid was dropped.
const pendingChildPlaceholders = computed(() => {
  if (!isMultiChildPostSubmit.value) return [];
  const ready = new Set(
    (clientBundleLinks.value || [])
      .map((b) => String(b?.clientName || `Client ${b?.clientId}` || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const answeredKids = Array.isArray(intakeResponses?.clients) ? intakeResponses.clients : [];
  const allKids = completedSubmissionRoster.value.length ? completedSubmissionRoster.value : answeredKids;
  const labels = [];
  allKids.forEach((kid, idx) => {
    const first = String(kid?.firstName || '').trim();
    const last = String(kid?.lastName || '').trim();
    const full = [first, last].filter(Boolean).join(' ').trim() || `Child ${idx + 1}`;
    if (!ready.has(full.toLowerCase())) labels.push(full);
  });
  // If we somehow ended up with more bundles than expected names (race
  // condition on the children array), don't surface bogus placeholders.
  return labels.slice(0, Math.max(0, expectedChildCount.value - (clientBundleLinks.value || []).length));
});
const consentErrors = reactive({
  guardianFirstName: '',
  guardianLastName: '',
  guardianEmail: '',
  guardianPhone: '',
  starterDob: '',
  guardianRelationship: '',
  clientFirstName: '',
  clientLastName: '',
  organizationId: ''
});
const startClientErrors = ref([]);
const intakeForSelf = ref(null);
const schoolCommunicationNotice = computed(() => {
  const consent = communicationConsent.value || {};
  if (intakeForSelf.value === true && consent.schoolTextSelf) return consent.schoolTextSelf;
  return consent.schoolText || '';
});
/** self | dependent | couple | family — preferred over boolean intakeForSelf for office counseling. */
const serviceSubject = ref('');
// The saved subject is authoritative after a refresh; false also describes
// couples and families and must never be interpreted as dependent by itself.
watch(() => intakeResponses.submission?.serviceSubject, (saved) => {
  if (!['self', 'dependent', 'couple', 'family', 'representative'].includes(saved)) return;
  serviceSubject.value = saved;
  const forSelf = saved === 'self';
  if (intakeForSelf.value !== forSelf) intakeForSelf.value = forSelf;
}, { flush: 'sync' });
watch([serviceSubject, guardianFirstName, guardianMiddleName, guardianLastName, starterDob], () => {
  if (serviceSubject.value !== 'couple') return;
  if (!clients.value[0]) clients.value[0] = emptyOfficeClient();
  Object.assign(clients.value[0], { firstName: guardianFirstName.value, middleName: guardianMiddleName.value,
    lastName: guardianLastName.value, dateOfBirth: starterDob.value });
}, { flush: 'sync' });
const whoForError = ref('');
const starterValidationShown = ref(false);
const starterValidationIssues = computed(() => {
  const issues = [];
  for (const [key, label] of [
    ['guardianFirstName', 'yourFirstName'], ['guardianLastName', 'yourLastName'],
    ['guardianPhone', 'yourPhone'], ['guardianEmail', 'yourEmail'],
    ['starterDob', 'dateOfBirth'], ['guardianRelationship', 'relationshipToClient']
  ]) {
    if (consentErrors[key]) issues.push({ id: key, label: t(label) });
  }
  startClientErrors.value.forEach((row, index) => {
    if (serviceSubject.value === 'couple' && index === 0) return;
    for (const [key, id, label] of [
      ['firstName', 'clientFirstName', 'dependentFirstName'],
      ['lastName', 'clientLastName', 'dependentLastName'],
      ['dob', 'clientDob', 'dependentDateOfBirth']
    ]) {
      if (row[key]) issues.push({ id: `${id}_${index}`, label: `${index + 1}. ${t(label)}` });
    }
  });
  if (serviceSubject.value === 'dependent' && !otherGuardianContactOk()) {
    issues.push({ id: 'other-guardian-fields', label: otherGuardianBlockReason() });
  }
  return issues;
});

function focusStarterField(id) {
  const host = document.getElementById(id);
  const control = host?.matches('input, select, textarea, button')
    ? host : host?.querySelector('input, select, textarea, button');
  (control || host)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  control?.focus({ preventScroll: true });
}

function setClientSex(index, value) {
  if (!intakeResponses.clients[index]) intakeResponses.clients[index] = {};
  intakeResponses.clients[index].client_sex = value;
}

function emptyOfficeClient() {
  return { firstName: '', middleName: '', lastName: '', dateOfBirth: '' };
}

function emptyFamilyRosterMember() {
  return {
    firstName: '',
    lastName: '',
    preferredName: '',
    dateOfBirth: '',
    sex: '',
    relationshipToPrimary: '',
    livesInHousehold: '',
    participation: ''
  };
}

const familyRosterMembers = ref([emptyFamilyRosterMember()]);

function addFamilyRosterMember() {
  familyRosterMembers.value.push(emptyFamilyRosterMember());
}

function removeFamilyRosterMember(idx) {
  if (familyRosterMembers.value.length <= 1) return;
  familyRosterMembers.value.splice(idx, 1);
}

function seedFamilyRosterFromClients() {
  const existing = (clients.value || []).filter((c) =>
    String(c?.firstName || '').trim() || String(c?.lastName || '').trim() || String(c?.dateOfBirth || '').trim()
  );
  if (!existing.length) {
    familyRosterMembers.value = [emptyFamilyRosterMember()];
    return;
  }
  familyRosterMembers.value = existing.map((c, i) => {
    const bag = intakeResponses.clients?.[i] || {};
    return {
      firstName: String(c.firstName || bag.member_legal_first || '').trim(),
      lastName: String(c.lastName || bag.member_legal_last || '').trim(),
      preferredName: String(bag.member_preferred_name || c.preferredName || '').trim(),
      dateOfBirth: String(c.dateOfBirth || bag.member_date_of_birth || '').trim(),
      sex: String(bag.member_sex || '').trim(),
      relationshipToPrimary: String(bag.member_relationship_to_primary || '').trim(),
      livesInHousehold: String(bag.member_lives_in_household || '').trim(),
      participation: String(bag.member_participation || '').trim()
    };
  });
}

function applyFamilyRosterToClients() {
  const members = familyRosterMembers.value || [];
  clients.value = members.map((m) => ({
    firstName: String(m.firstName || '').trim(),
    middleName: '',
    lastName: String(m.lastName || '').trim(),
    dateOfBirth: String(m.dateOfBirth || '').trim()
  }));
  if (!Array.isArray(intakeResponses.clients)) intakeResponses.clients = [];
  while (intakeResponses.clients.length < members.length) intakeResponses.clients.push({});
  intakeResponses.clients.length = members.length;
  members.forEach((m, i) => {
    const bag = intakeResponses.clients[i] || {};
    bag.member_legal_first = String(m.firstName || '').trim();
    bag.member_legal_last = String(m.lastName || '').trim();
    bag.member_preferred_name = String(m.preferredName || '').trim();
    bag.member_date_of_birth = String(m.dateOfBirth || '').trim();
    bag.member_sex = String(m.sex || '').trim();
    bag.member_relationship_to_primary = String(m.relationshipToPrimary || '').trim();
    bag.member_lives_in_household = String(m.livesInHousehold || '').trim();
    bag.member_participation = String(m.participation || '').trim();
    if (bag.member_preferred_name) {
      bag.child_preferred_name = bag.member_preferred_name;
    }
    bag.child_legal_first = bag.member_legal_first;
    bag.child_legal_last = bag.member_legal_last;
    bag.child_dob = bag.member_date_of_birth;
    intakeResponses.clients[i] = bag;
  });
  intakeResponses.submission.serviceSubject = 'family';
  intakeResponses.submission.familyRosterCount = members.length;
}

async function completeFamilyRosterStep() {
  const missing = (familyRosterMembers.value || []).some(
    (m) => !String(m.firstName || '').trim() || !String(m.lastName || '').trim() || !String(m.dateOfBirth || '').trim()
  );
  if (missing && !canBypassIntakeRequired.value) {
    stepError.value = t('rosterMissing');
    return;
  }
  stepError.value = '';
  applyFamilyRosterToClients();
  await nextFlowStep();
}

function stampClinicalReviewOnSubmission() {
  if (!intakeResponses.submission) intakeResponses.submission = {};
  const values = interviewShowIfValues.value;
  const alert = isClinicalSafetyPositive(values)
    || matchesShowIf({ fieldKey: 'unusual_experiences_unsafe', equals: 'yes' }, values);
  intakeResponses.submission.clinicalSafetyAlert = !!alert;
  if (alert) {
    intakeResponses.submission.needsClinicalReview = true;
    intakeResponses.submission.clinicalReviewHoldReason = clinicalReviewHoldReason(values) || 'safety_screen';
    // Do not silently schedule couples matching when safety flags fire.
    intakeResponses.submission.preferred_office_provider_ids = [];
    intakeResponses.submission.preferred_office_provider_summary = '';
  }
}

function applySameLastName(idx) {
  const last = String(guardianLastName.value || '').trim();
  if (!clients.value[idx] || !last) return;
  clients.value[idx].lastName = last;
}

function sameAsSiblingLabel(idx) {
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 1) return t('sameAsMe');
  return t('sameAsChild').replace('{name}', childDisplayName(i - 1));
}

function canCopySameAsMe(field) {
  if (intakeForSelf.value) return false;
  return isPrimaryAddressField(field) && guardianHasAddress(intakeResponses.guardian);
}

function canCopySameAsSibling(field, idx) {
  const i = Number(idx);
  if (!Number.isInteger(i) || i < 1) return false;
  if (!isHouseholdShareableField(field)) return false;
  if (isAddressField(field) && !isPrimaryAddressField(field)) return false;
  const sibling = intakeResponses.clients?.[i - 1];
  return sibling && typeof sibling === 'object' && Object.values(sibling).some((v) => {
    if (Array.isArray(v)) return v.length > 0;
    return String(v ?? '').trim() !== '';
  });
}

function ensureClientBag(idx) {
  if (!intakeResponses.clients[idx] || typeof intakeResponses.clients[idx] !== 'object') {
    intakeResponses.clients[idx] = {};
  }
  return intakeResponses.clients[idx];
}

function applySameAsMeToClient(idx) {
  copyAddressInto(ensureClientBag(idx), intakeResponses.guardian, visibleClientFields(idx));
}

function applySameAsSiblingToClient(idx) {
  copyShareableFields(ensureClientBag(idx), intakeResponses.clients[idx - 1] || {}, visibleClientFields(idx));
}

function applySameAsMeToQuestions() {
  copyAddressInto(questionValues.value, intakeResponses.guardian, visibleQuestionFields.value);
}

function applySameAsSiblingToQuestions() {
  const idx = currentFlowStep.value?.clientIndex;
  if (!Number.isInteger(idx) || idx < 1) return;
  copyShareableFields(questionValues.value, intakeResponses.clients[idx - 1] || {}, visibleQuestionFields.value);
}

function applySameAsMeToDemographics() {
  const mapped = {};
  copyAddressInto(mapped, intakeResponses.guardian, [
    { key: 'address_street' },
    { key: 'address_apt' },
    { key: 'address_city' },
    { key: 'address_state' },
    { key: 'address_zip' }
  ]);
  if (mapped.address_street) demographicsData.value.addressStreet = mapped.address_street;
  if (mapped.address_apt) demographicsData.value.addressApt = mapped.address_apt;
  if (mapped.address_city) demographicsData.value.addressCity = mapped.address_city;
  if (mapped.address_state) demographicsData.value.addressState = mapped.address_state;
  if (mapped.address_zip) demographicsData.value.addressZip = mapped.address_zip;
}

function chooseWhoFor(isSelf) {
  chooseServiceSubject(isSelf ? 'self' : 'dependent');
}

function isEnrollmentOptionEnabled(subject) {
  if (link.value?.master_channel === 'tutoring' && ['couple', 'family', 'representative'].includes(subject)) {
    return false;
  }
  // Office counseling always offers an authorized adult-representative path.
  if (subject === 'representative' && isOfficeInDepthIntake.value) return true;
  return isEnrollmentSubjectEnabled(
    officeStart.enrollmentSubjects?.value ?? joinLandingCopy.value?.enrollmentSubjects,
    subject
  );
}

// Keep each route's entered participants without carrying the signer into a
// different route's dependent/family member fields.
const starterParticipantsBySubject = new Map();
function chooseServiceSubject(subject) {
  if (isCoGuardianInvitee.value) return;
  const next = String(subject || '').trim().toLowerCase();
  if (!isEnrollmentOptionEnabled(next)) return;
  const previous = serviceSubject.value;
  if (previous && previous !== next) {
    starterParticipantsBySubject.set(previous, { clients: clients.value, responses: intakeResponses.clients });
  }
  if (previous !== next) {
    const saved = starterParticipantsBySubject.get(next);
    clients.value = saved?.clients || (next === 'couple'
      ? [emptyOfficeClient(), emptyOfficeClient()] : [emptyOfficeClient()]);
    intakeResponses.clients = saved?.responses || clients.value.map(() => ({}));
  }
  if ((next === 'dependent' || next === 'representative' || next === 'family') && !clients.value.length) {
    clients.value = [emptyOfficeClient()];
  }
  if (next === 'couple' && clients.value.length < 2) clients.value = [emptyOfficeClient(), emptyOfficeClient()];
  if (next === 'representative' && clients.value.length > 1) clients.value = [clients.value[0] || emptyOfficeClient()];
  serviceSubject.value = next;
  intakeResponses.submission.serviceSubject = next;
  intakeForSelf.value = next === 'self';
  whoForError.value = '';
  starterValidationShown.value = false;
  if ((next === 'dependent' || next === 'representative' || next === 'family') && !clients.value.length) {
    clients.value = [emptyOfficeClient()];
  }
  if (next === 'couple' && clients.value.length < 2) {
    clients.value = [emptyOfficeClient(), emptyOfficeClient()];
  }
}

async function continueWhoFor() {
  if (!serviceSubject.value && typeof intakeForSelf.value !== 'boolean') {
    if (canBypassIntakeRequired.value) {
      chooseServiceSubject('self');
    } else {
      whoForError.value = t('chooseWhoForToContinue');
      return;
    }
  }
  if (!serviceSubject.value && typeof intakeForSelf.value === 'boolean') {
    serviceSubject.value = intakeForSelf.value ? 'self' : 'dependent';
  }
  const adultConsentMessage = officeAdultConsentBlockMessage({
    serviceSubject: serviceSubject.value,
    participants: clients.value,
    primarySigner: {
      firstName: guardianFirstName.value,
      lastName: guardianLastName.value,
      dateOfBirth: starterDob.value
    },
    locale: intakeLocale.value
  });
  if (adultConsentMessage) {
    whoForError.value = adultConsentMessage;
    return;
  }
  if (canBypassIntakeRequired.value) {
    whoForError.value = '';
    if (!sessionToken.value) {
      consentLoading.value = true;
      createIntakeSession()
        .then((ok) => {
          if (!ok) {
            whoForError.value = beginError.value || t('unableToStartSession');
            consentLoading.value = false;
            return;
          }
          applyStarterDataAndContinue();
        })
        .catch((e) => {
          whoForError.value = e?.response?.data?.error?.message || t('unableToStartSession');
          consentLoading.value = false;
        });
      return;
    }
    applyStarterDataAndContinue();
    return;
  }
  consentErrors.guardianFirstName = guardianFirstName.value.trim() ? '' : t('required');
  consentErrors.guardianLastName = guardianLastName.value.trim() ? '' : t('required');
  consentErrors.guardianEmail = !guardianEmail.value.trim() ? t('required') : isValidEmailAddress(guardianEmail.value) ? '' : tx('Please enter a valid email address.');
  consentErrors.guardianPhone = !guardianPhone.value.trim() ? (isCoachingIntakeLink(link.value) ? '' : t('required')) : isValidUsPhone(guardianPhone.value) ? '' : tx('Please enter a real 10-digit phone number.');
  consentErrors.guardianRelationship = (() => {
    const subject = serviceSubject.value
      || (intakeForSelf.value === true ? 'self' : intakeForSelf.value === false ? 'dependent' : '');
    if (!['dependent', 'representative'].includes(subject)) return '';
    return guardianRelationship.value.trim() ? '' : t('required');
  })();
  const subjectNow = serviceSubject.value
    || (intakeForSelf.value === true ? 'self' : intakeForSelf.value === false ? 'dependent' : '');
  if (['dependent', 'representative', 'family'].includes(subjectNow)) {
    if (!clients.value.length) clients.value = [emptyOfficeClient()];
    startClientErrors.value = clients.value.map((c) => ({
      firstName: String(c?.firstName || '').trim() ? '' : t('required'),
      lastName: String(c?.lastName || '').trim() ? '' : t('required'),
      dob: String(c?.dateOfBirth || '').trim() ? '' : t('required')
    }));
    consentErrors.starterDob = subjectNow === 'family' && !starterDob.value.trim() ? t('required') : '';
    consentErrors.clientFirstName = startClientErrors.value[0]?.firstName || '';
    consentErrors.clientLastName = startClientErrors.value[0]?.lastName || '';
  } else if (subjectNow === 'couple') {
    if (clients.value.length < 2) clients.value = [emptyOfficeClient(), emptyOfficeClient()];
    startClientErrors.value = clients.value.slice(0, 2).map((c) => ({
      firstName: String(c?.firstName || '').trim() ? '' : t('required'),
      lastName: String(c?.lastName || '').trim() ? '' : t('required'),
      dob: String(c?.dateOfBirth || '').trim() ? '' : t('required')
    }));
    consentErrors.starterDob = starterDob.value.trim() ? '' : t('required');
    consentErrors.clientFirstName = startClientErrors.value[0]?.firstName || '';
    consentErrors.clientLastName = startClientErrors.value[0]?.lastName || '';
  } else {
    startClientErrors.value = [];
    consentErrors.starterDob = starterDob.value.trim() ? '' : t('required');
    consentErrors.clientFirstName = '';
    consentErrors.clientLastName = '';
  }
  const childFieldMissing = startClientErrors.value.some((row) => row.firstName || row.lastName || row.dob);
  const requireOtherGuardian = subjectNow === 'dependent';
  if (
    consentErrors.guardianFirstName
    || consentErrors.guardianLastName
    || consentErrors.guardianEmail
    || consentErrors.guardianPhone
    || consentErrors.starterDob
    || consentErrors.guardianRelationship
    || childFieldMissing
    || (requireOtherGuardian && !otherGuardianContactOk())
  ) {
    whoForError.value = '';
    starterValidationShown.value = true;
    await nextTick();
    focusStarterField(starterValidationIssues.value[0]?.id);
    return;
  }
  starterValidationShown.value = false;
  if (subjectNow === 'dependent' && clients.value.length > 1 && !multiClientConsentAccepted.value) {
    multiClientPlanChoice.value = 'multiple';
    multiClientConsentDialogOpen.value = true;
    whoForError.value = t('multiClientConsentTitle');
    return;
  }
  whoForError.value = '';
  const ensureReminderThenContinue = async () => {
    if (needsEnrollmentReminderConsent.value && !reminderConsentStatus.value) {
      const choice = String(reminderChoice.value || '').toLowerCase();
      if (choice !== 'agreed' && choice !== 'declined') {
        reminderConsentError.value = t('reminderConsentRequired');
        consentLoading.value = false;
        return false;
      }
      if (choice === 'agreed') {
        const firstName = String(guardianFirstName.value || '').trim();
        const email = String(guardianEmail.value || '').trim();
        if (!firstName || !email || !isValidEmailAddress(email)) {
          reminderConsentError.value = t('reminderConsentAgreeNeedsContact');
          whoForError.value = t('reminderConsentAgreeNeedsContact');
          consentLoading.value = false;
          return false;
        }
      }
      reminderConsentLoading.value = true;
      try {
        await postReminderConsent(choice);
      } catch (e) {
        whoForError.value = e?.response?.data?.error?.message || t('unableToStartSession');
        consentLoading.value = false;
        reminderConsentLoading.value = false;
        return false;
      }
      reminderConsentLoading.value = false;
    }
    await applyStarterDataAndContinue();
    return true;
  };
  if (!sessionToken.value) {
    consentLoading.value = true;
    createIntakeSession()
      .then(async (ok) => {
        if (!ok) {
          whoForError.value = beginError.value || t('unableToStartSession');
          consentLoading.value = false;
          return;
        }
        await ensureReminderThenContinue();
      })
      .catch((e) => {
        whoForError.value = e?.response?.data?.error?.message || t('unableToStartSession');
        consentLoading.value = false;
      });
    return;
  }
  consentLoading.value = true;
  await ensureReminderThenContinue();
}

async function applyCoGuardianInviteFromQuery() {
  const token = String(route.query.coGuardian || '').trim();
  if (!token) return;
  try {
    const { data } = await api.get(`/public/adaptive-intake/co-guardian/${encodeURIComponent(token)}`);
    const invite = data?.invite;
    if (!invite) throw new Error('This invitation could not be loaded.');
    coGuardianInviteError.value = '';
    coGuardianDependents.value = invite.dependents || [];
    coGuardianPaymentCollectionAvailable.value = invite.paymentCollectionAvailable !== false;
    intakeForSelf.value = false;
    whoForError.value = '';
    if (invite.contact) {
      if (invite.contact.firstName) guardianFirstName.value = invite.contact.firstName;
      if (invite.contact.lastName) guardianLastName.value = invite.contact.lastName;
      if (invite.contact.email) guardianEmail.value = invite.contact.email;
      if (invite.contact.phone) guardianPhone.value = invite.contact.phone;
      if (invite.contact.relationship) guardianRelationship.value = invite.contact.relationship;
    }
    if (Array.isArray(invite.dependents) && invite.dependents.length) {
      const restored = restoreInvitedChildren(invite.dependents);
      clients.value = restored.clients;
      intakeResponses.clients = restored.answers;
    }
  } catch (error) {
    coGuardianInviteError.value = error?.response?.data?.error?.message || 'This invitation could not be verified. Please contact the care team for a new link.';
    whoForError.value = coGuardianInviteError.value;
    beginError.value = coGuardianInviteError.value;
  }
}

function applyStarterDataAndContinue() {
  if (['family', 'couple'].includes(serviceSubject.value)) {
    intakeResponses.submission = { ...intakeResponses.submission, pc_date_of_birth: starterDob.value };
  }
  if (intakeForSelf.value) {
    intakeResponses.submission = {
      ...(intakeResponses.submission || {}),
      legal_first_name: guardianFirstName.value,
      legal_last_name: guardianLastName.value,
      date_of_birth: starterDob.value,
      phone_number: guardianPhone.value,
      email_address: guardianEmail.value
    };
  } else {
    while (intakeResponses.clients.length < clients.value.length) {
      intakeResponses.clients.push({});
    }
    clients.value.forEach((c, i) => {
      if (!intakeResponses.clients[i] || typeof intakeResponses.clients[i] !== 'object') {
        intakeResponses.clients[i] = {};
      }
      if (!c || typeof c !== 'object') {
        clients.value[i] = emptyOfficeClient();
      }
      const dob = String(clients.value[i].dateOfBirth || '').trim();
      intakeResponses.clients[i].client_first = clients.value[i].firstName;
      intakeResponses.clients[i].client_last = clients.value[i].lastName;
      intakeResponses.clients[i].date_of_birth = dob;
      intakeResponses.clients[i].child_dob = dob;
      intakeResponses.clients[i].child_date_of_birth = dob;
    });
    if (serviceSubject.value === 'dependent' && clients.value[0]?.dateOfBirth) starterDob.value = clients.value[0].dateOfBirth;
    if (serviceSubject.value === 'dependent' && clients.value.length > 1) {
      multiClientPlanChoice.value = 'multiple';
      if (!multiClientConsentAccepted.value) {
        multiClientConsentDialogOpen.value = true;
      }
    }
    intakeResponses.guardian = {
      ...(intakeResponses.guardian || {}),
      guardian_legal_first: guardianFirstName.value,
      guardian_legal_last: guardianLastName.value,
      guardian_email: guardianEmail.value,
      guardian_phone: guardianPhone.value,
      guardian_relationship_to_child: guardianRelationship.value,
      ...otherGuardianFieldBag()
    };
    if (serviceSubject.value === 'family') {
      const contact = intakeResponses.guardian;
      if (!contact.pc_legal_first && guardianFirstName.value) contact.pc_legal_first = guardianFirstName.value;
      if (!contact.pc_legal_last && guardianLastName.value) contact.pc_legal_last = guardianLastName.value;
      if (!contact.pc_email && guardianEmail.value) contact.pc_email = guardianEmail.value;
      if (!contact.pc_phone && guardianPhone.value) contact.pc_phone = guardianPhone.value;
      if (!contact.pc_date_of_birth && starterDob.value) contact.pc_date_of_birth = starterDob.value;
    }
  }
  return submitConsent().finally(() => { consentLoading.value = false; });
}

const returnLinkUrl = computed(() => {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  const token = String(sessionToken.value || '').trim();
  if (token) url.searchParams.set('session', token);
  return url.toString();
});

async function saveAndComeBackLater() {
  try {
    if (!sessionToken.value) {
      await createIntakeSession();
    }
    if (!sessionToken.value) throw new Error(tx('Your enrollment could not be saved. Keep this tab open and try again.'));
    await saveServerProgress({required:true});
    persistDraftSnapshot();
    returnLinkCopied.value = false;
    returnLinkOpen.value = true;
  } catch(error) {
    returnLinkOpen.value=false;
    progressSaveError.value=error?.response?.data?.error?.message || tx('Your enrollment could not be saved. Keep this tab open and try again.');
  }
}

async function copyReturnLink() {
  const url = returnLinkUrl.value;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
    } else {
      const el = document.createElement('textarea');
      el.value = url;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    returnLinkCopied.value = true;
  } catch {
    returnLinkCopied.value = false;
  }
}

async function emailSavedEnrollment(){
  if(resumeEmailBusy.value||resumeEmailRequested.value)return;
  resumeEmailBusy.value=true;resumeEmailNotice.value='';
  try{await saveServerProgress({required:true});const {data}=await api.post(`/public-intake/${publicKey}/resume-email`,{sessionToken:sessionToken.value});resumeEmailRequested.value=true;resumeEmailNotice.value=data.deliveryStatus==='sent'?tx('Your return-link email was sent. Check your inbox; delivery can take a moment.'):tx('Your return-link request is being processed. Keep your copied link and wait before requesting another email.');}
  catch(error){resumeEmailNotice.value=error.response?.data?.error?.message||tx('The return-link email could not be requested. Your saved enrollment is unchanged; keep your copied link.');}
  finally{resumeEmailBusy.value=false;}
}

function goBackPublicPage() {
  if (finalizingPacket.value) return;
  if (insurancePaymentStepRef.value?.uploadingPhotos || insuranceStepRef.value?.uploadingPhotos) {
    stepError.value = tx('Please wait for the insurance card uploads to finish before leaving this step.');
    return;
  }
  if (step.value === WHO_FOR_STEP) {
    if (skipBrandingIntro.value) {
      const slug = referralAgencySlug.value;
      if (slug) {
        router.push(`/join/${encodeURIComponent(slug)}/counseling`);
        return;
      }
      if (window.history.length > 1) {
        router.back();
      }
      return;
    }
    step.value = (!skipBrandingIntro.value && introScreens.value.length) ? 0 : -1;
    return;
  }
  if (step.value === 1) {
    if (isJobApplication.value) {
      step.value = -1;
      return;
    }
    if (asksWhoFor.value) {
      step.value = WHO_FOR_STEP;
      return;
    }
    step.value = (!skipBrandingIntro.value && introScreens.value.length) ? 0 : -1;
    return;
  }
    if (step.value === 2) {
    if (isJobApplication.value) {
      step.value = 1;
      return;
    }
    if (currentFlowIndex.value > 0) {
      goToPrevious();
      return;
    }
    step.value = asksWhoFor.value ? WHO_FOR_STEP : 1;
  }
}
const registrationAccountLookupChecked = ref(false);
const registrationAccountLookupLoading = ref(false);
const registrationAccountExists = ref(false);
let registrationLookupTimer = null;
const ensureRegistrationMaps = () => {
  if (!intakeResponses.submission || typeof intakeResponses.submission !== 'object') {
    intakeResponses.submission = {};
  }
  if (!intakeResponses.submission.registrationSelectionIdsByStep || typeof intakeResponses.submission.registrationSelectionIdsByStep !== 'object') {
    intakeResponses.submission.registrationSelectionIdsByStep = {};
  }
  if (!intakeResponses.submission.registrationSelectionsByStep || typeof intakeResponses.submission.registrationSelectionsByStep !== 'object') {
    intakeResponses.submission.registrationSelectionsByStep = {};
  }
  if (!intakeResponses.submission.registrationParticipantByStep || typeof intakeResponses.submission.registrationParticipantByStep !== 'object') {
    intakeResponses.submission.registrationParticipantByStep = {};
  }
};
const getRegistrationSelectionIds = (stepId) => {
  ensureRegistrationMaps();
  const key = String(stepId || '').trim();
  if (!key) return [];
  const list = intakeResponses.submission.registrationSelectionIdsByStep[key];
  return Array.isArray(list) ? list.map((id) => String(id)).filter(Boolean) : [];
};
const setRegistrationSelectionIds = (stepId, ids = []) => {
  ensureRegistrationMaps();
  const key = String(stepId || '').trim();
  if (!key) return;
  intakeResponses.submission.registrationSelectionIdsByStep[key] =
    Array.from(new Set((Array.isArray(ids) ? ids : []).map((id) => String(id)).filter(Boolean)));
};
const isRegistrationOptionSelected = (stepId, optionId) => {
  const id = String(optionId || '').trim();
  if (!id) return false;
  return getRegistrationSelectionIds(stepId).includes(id);
};
const getRegistrationParticipant = (stepId) => {
  ensureRegistrationMaps();
  const key = String(stepId || '').trim();
  if (!key) return { alreadyInSystem: false, lookupField: 'email', lookupValue: '' };
  const p = intakeResponses.submission.registrationParticipantByStep[key];
  if (!p || typeof p !== 'object') return { alreadyInSystem: false, lookupField: 'email', lookupValue: '' };
  return {
    alreadyInSystem: !!p.alreadyInSystem,
    lookupField: ['email', 'phone', 'client_id'].includes(String(p.lookupField || '')) ? String(p.lookupField) : 'email',
    lookupValue: String(p.lookupValue || '').trim()
  };
};
const setRegistrationParticipant = (stepId, patch = {}) => {
  ensureRegistrationMaps();
  const key = String(stepId || '').trim();
  if (!key) return;
  const curr = getRegistrationParticipant(key);
  intakeResponses.submission.registrationParticipantByStep[key] = {
    ...curr,
    ...patch
  };
};
const formatScheduleBlock = (sb) => {
  const parts = [];
  if (sb.startDate && sb.endDate) parts.push(`${sb.startDate} to ${sb.endDate}`);
  else if (sb.startDate) parts.push(sb.startDate);
  if (sb.startTime || sb.endTime) parts.push(`${sb.startTime || '--:--'} - ${sb.endTime || '--:--'}`);
  if (sb.sequenceDays && Number(sb.sequenceDays) > 1) parts.push(`${Number(sb.sequenceDays)} day sequence`);
  return parts.join(' | ') || 'Schedule details pending';
};
const selectSingleRegistrationOption = (stepId, optionId) => {
  const id = String(optionId || '').trim();
  if (!id) return;
  setRegistrationSelectionIds(stepId, [id]);
};
const toggleRegistrationOption = (stepId, optionId) => {
  const id = String(optionId || '').trim();
  if (!id) return;
  const existing = getRegistrationSelectionIds(stepId);
  if (existing.includes(id)) {
    setRegistrationSelectionIds(stepId, existing.filter((x) => x !== id));
  } else {
    const rules = getCurrentRegistrationRules();
    const next = [...existing, id];
    if (rules.maxSelections && next.length > rules.maxSelections) return;
    setRegistrationSelectionIds(stepId, next);
  }
};
const clearPersistedDraft = () => {
  try {
    localStorage.removeItem(submissionStorageKey.value);
    localStorage.removeItem(draftStorageKey.value);
    // Purge legacy unscoped keys (pre-session draft isolation) for this link.
    if (sessionToken.value) {
      localStorage.removeItem(`public_intake_draft_${publicKey}`);
      localStorage.removeItem(`public_intake_submission_${publicKey}`);
    }
  } catch {
    // ignore browser storage errors
  }
};

const providerEntryContext = () => route.query.enrollmentSource === 'provider'
  ? `${route.query.providerId || ''}:${route.query.format || ''}:${route.query.serviceType || ''}` : '';
const buildDraftSnapshot = () => ({
  version: DRAFT_STORAGE_VERSION,
  providerEntryContext: providerEntryContext(),
  savedAt: new Date().toISOString(),
  sessionToken: String(sessionToken.value || '').trim() || null,
  submissionId: submissionId.value || null,
  step: Number(step.value || 0),
  introIndex: Number(introIndex.value || 0),
  currentFlowIndex: Number(currentFlowIndex.value || 0),
  currentFlowStepId: currentFlowStep.value?.id || null,
  flowProgress: step.value === 2 ? { page: currentFlowIndex.value + 1, total: flowSteps.value.length } : null,
  schoolChildFlowVersion: 1,
  otherGuardian: snapshotOtherGuardian(otherGuardian),
  maxReachedProgressIndex: Number(maxReachedProgressIndex.value || 0),
  intakeForSelf: intakeForSelf.value,
  coGuardianAdditionalInsurance: addCoGuardianInsurance.value,
  serviceSubject: serviceSubject.value,
  organizationId: organizationId.value || null,
  guardian: {
    firstName: guardianFirstName.value || '',
    middleName: guardianMiddleName.value || '',
    lastName: guardianLastName.value || '',
    email: guardianEmail.value || '',
    phone: guardianPhone.value || '',
    relationship: guardianRelationship.value || '',
    dob: starterDob.value || ''
  },
  clients: Array.isArray(clients.value)
    ? clients.value.map((client) => ({
        firstName: client?.firstName || '',
        lastName: client?.lastName || '',
        middleName: client?.middleName || '',
        dateOfBirth: client?.dateOfBirth || '',
        sameAddressAsFirst: client?.sameAddressAsFirst
      }))
    : [],
  intakeResponses: {
    guardian: intakeResponses.guardian || {},
    submission: intakeResponses.submission || {},
    clients: intakeResponses.clients || []
  },
  embeddedSmartSchoolRoi: embeddedSmartSchoolRoi.value || null,
  embeddedSmartDisclosure: embeddedSmartDisclosure.value || null,
  embeddedPacketSections: embeddedPacketSections.value || {},
  packetSectionContexts: packetSectionContexts.value || null,
  multiClientPlan: {
    choice: multiClientPlanChoice.value || 'one',
    consentAccepted: !!multiClientConsentAccepted.value,
    consentAcceptedAt: multiClientConsentAcceptedAt.value || '',
    upfront: !!multiClientUpfrontPlan.value
  },
  // Document template field values keyed by template id — without these,
  // hitting Back or refreshing wiped every answer a parent typed into PDF
  // field overlays even though the rest of the snapshot was intact.
  fieldValuesByTemplate: (() => {
    const snap = {};
    try {
      Object.keys(fieldValuesByTemplate || {}).forEach((tid) => {
        const vals = fieldValuesByTemplate[tid];
        if (vals && typeof vals === 'object') {
          snap[tid] = { ...vals };
        }
      });
    } catch { /* ignore */ }
    return snap;
  })(),
  excludedCoGuardianChildren: excludedCoGuardianChildren.value,
  documentSigningRoster: documentSigningRoster.value,
  docStatus: (() => {
    const snap = {};
    try {
      Object.keys(docStatus || {}).forEach((k) => {
        snap[k] = !!docStatus[k];
      });
    } catch { /* ignore */ }
    return snap;
  })()
});

let serverProgressTimer = null;
const progressSaveError = ref('');
let draftRevision = 0;
let savedDraftRevision = 0;
let progressSaveQueue = Promise.resolve();
const buildServerProgressIntakeData = () => compactIntakeProgress({
  responses: intakeResponses || {},
  clients: typeof buildClientPayloads === 'function' ? buildClientPayloads() : (clients.value || []),
  intakeForSelf: intakeForSelf.value,
  guardian: {
    firstName: guardianFirstName.value,
    lastName: guardianLastName.value,
    email: guardianEmail.value,
    phone: guardianPhone.value,
    relationship: intakeForSelf.value ? 'Self' : guardianRelationship.value,
    dateOfBirth: starterDob.value
  },
  progressStep: step.value,
  currentFlowIndex: currentFlowIndex.value,
  progressSnapshot: buildDraftSnapshot()
});

const writeProgress = createIntakeProgressWriter(payload => api.post(`/public-intake/${publicKey}/progress`, payload, { skipGlobalLoading: true }));

const saveServerProgress = async ({ required = false } = {}) => {
  if (loadingSavedProgress.value || savedProgressLoadFailed.value || stopEnrollmentLoading.value || enrollmentStopped.value) {
    if (required && isTutoringEnrollment.value) throw new Error(tx('Your saved enrollment is not ready. Keep this tab open and reload it before continuing.'));
    return;
  }
  const token = String(sessionToken.value || '').trim();
  if (!token) {
    if (required && isTutoringEnrollment.value) throw new Error(tx('Your enrollment could not be saved. Keep this tab open and try again.'));
    return;
  }
  if (serverProgressTimer) { clearTimeout(serverProgressTimer); serverProgressTimer = null; }
  try {
    const payload = { sessionToken: token, step: step.value, intakeData: JSON.parse(JSON.stringify(buildServerProgressIntakeData())) };
    const revision = draftRevision;
    // Preparation can fail before a request exists. Show those failures through
    // the same retry path as transport errors, retaining the signed answers.
    const pending = writeProgress(payload);
    progressSaveQueue = pending;
    await pending;
    savedDraftRevision = revision;
    if (progressSaveQueue === pending) progressSaveError.value = '';
  } catch (error) {
    progressSaveError.value = error?.response?.data?.error?.message || tx('Your latest changes could not be saved. Keep this tab open and try again.');
    if (required) throw error;
  }
};

provide('prepareIntakePayment',()=>saveServerProgress({required:true}));

const queueServerProgressSave = () => {
  if (!sessionToken.value) return;
  if (serverProgressTimer) clearTimeout(serverProgressTimer);
  serverProgressTimer = setTimeout(() => {
    saveServerProgress();
  }, 800);
};

const persistDraftSnapshot = () => {
  if (isRestoringDraft.value) return;
  clearPersistedDraft();
  if (document.visibilityState === 'hidden') {
    saveServerProgress();
    return;
  }
  queueServerProgressSave();
};

const queueDraftPersist = () => {
  if (isRestoringDraft.value) return;
  if (sessionToken.value && !loadingSavedProgress.value && !savedProgressLoadFailed.value) draftRevision++;
  if (draftPersistTimer) clearTimeout(draftPersistTimer);
  draftPersistTimer = setTimeout(() => {
    persistDraftSnapshot();
  }, 150);
};

const persistDraftOnPageExit = () => {
  if (isRestoringDraft.value || savedDraftRevision === draftRevision) return;
  clearPersistedDraft();
  saveServerProgress();
};

const warnBeforeLeavingUnsavedDraft = (event) => {
  if (!sessionToken.value || draftRevision === savedDraftRevision || step.value >= 3
    || loadingSavedProgress.value || savedProgressLoadFailed.value || enrollmentStopped.value) return;
  persistDraftOnPageExit();
  event.preventDefault();
  event.returnValue = true;
};

const handleVisibilityDraftPersist = () => {
  if (document.visibilityState === 'hidden') {
    persistDraftSnapshot();
  }
};

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 900px)').matches;

const syncMobileStepScroll = async () => {
  if (!isMobileViewport()) return;
  await nextTick();

  const isDocStep = step.value === 2 && currentFlowStep.value?.type === 'document';
  if (isDocStep) {
    // Keep doc nav + preview in view so reviewing/next actions are immediately accessible.
    const nav = document.querySelector('.doc-nav');
    if (nav?.scrollIntoView) {
      nav.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const preview = document.querySelector('.doc-preview');
    if (preview?.scrollIntoView) {
      preview.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
  }

  window.scrollTo({ top: 0, behavior: 'smooth' });
};

const hasMeaningfulDraftSnapshot = (snapshot) => {
  if (!snapshot || typeof snapshot !== 'object') return false;
  if (Number(snapshot.step || 0) >= 1) return true;
  if (snapshot.submissionId && Number(snapshot.step || 0) >= 1) return true;
  const guardian = snapshot.guardian || {};
  if (
    String(guardian.firstName || '').trim()
    || String(guardian.lastName || '').trim()
    || String(guardian.email || '').trim()
    || String(guardian.phone || '').trim()
    || String(guardian.relationship || '').trim()
  ) return true;
  if (Array.isArray(snapshot.clients) && snapshot.clients.some((c) =>
    String(c?.firstName || '').trim() || String(c?.lastName || '').trim()
  )) return true;
  if (snapshot.embeddedSmartSchoolRoi && typeof snapshot.embeddedSmartSchoolRoi === 'object') return true;
  if (snapshot.embeddedSmartDisclosure && typeof snapshot.embeddedSmartDisclosure === 'object') return true;
  return false;
};

const showDraftRestoredBanner = () => {
  draftRestoredMessage.value = t('draftRestored');
  if (draftRestoredBannerTimer) clearTimeout(draftRestoredBannerTimer);
  draftRestoredBannerTimer = setTimeout(() => {
    draftRestoredMessage.value = '';
  }, 7000);
};

const applyDraftSnapshot = (parsed) => {
  if (!parsed || typeof parsed !== 'object') return false;
  isRestoringDraft.value = true;
  try {
    if (typeof parsed.intakeForSelf === 'boolean') intakeForSelf.value = parsed.intakeForSelf;
    if (['self', 'dependent', 'representative', 'family', 'couple'].includes(parsed.serviceSubject)) serviceSubject.value = parsed.serviceSubject;
    if (parsed.organizationId !== null && parsed.organizationId !== undefined) {
      organizationId.value = parsed.organizationId;
    }
    // Restore the upfront multi-client plan + consent state so a refresh
    // mid-flow doesn't lose the parent's earlier "yes, multiple kids" answer.
    if (parsed.multiClientPlan && typeof parsed.multiClientPlan === 'object') {
      const mcp = parsed.multiClientPlan;
      if (mcp.choice === 'multiple' || mcp.choice === 'one') {
        multiClientPlanChoice.value = mcp.choice;
      }
      multiClientConsentAccepted.value = !!mcp.consentAccepted;
      multiClientConsentAcceptedAt.value = String(mcp.consentAcceptedAt || '');
      multiClientUpfrontPlan.value = !!mcp.upfront;
    }
    guardianFirstName.value = String(parsed.guardian?.firstName || guardianFirstName.value || '');
    guardianMiddleName.value = String(parsed.guardian?.middleName
      ?? (parsed.intakeForSelf === true ? parsed.clients?.[0]?.middleName : '') ?? '');
    guardianLastName.value = String(parsed.guardian?.lastName || guardianLastName.value || '');
    guardianEmail.value = String(parsed.guardian?.email || guardianEmail.value || '');
    guardianPhone.value = String(parsed.guardian?.phone || guardianPhone.value || '');
    guardianRelationship.value = String(parsed.guardian?.relationship || guardianRelationship.value || '');
    Object.assign(otherGuardian, restoreOtherGuardian(parsed), { courtFiles: [] });
    starterDob.value = String(parsed.guardian?.dob || starterDob.value || '');

    if (Array.isArray(parsed.clients) && parsed.clients.length) {
      clients.value = parsed.clients.map((client, idx) => ({
        ...client,
        firstName: String(client?.firstName || ''),
        lastName: String(client?.lastName || ''),
        dateOfBirth: String(
          client?.dateOfBirth
          || client?.dob
          || (idx === 0 ? parsed.guardian?.dob || parsed.guardian?.dateOfBirth : '')
          || ''
        )
      }));
    }
    if (parsed.intakeResponses && typeof parsed.intakeResponses === 'object') {
      intakeResponses.guardian = parsed.intakeResponses.guardian || {};
      const savedSubmission = parsed.intakeResponses.submission || {};
      const entry = providerEnrollmentEntry(route.query);
      const sameEntry = parsed.providerEntryContext === providerEntryContext()
        || (!parsed.providerEntryContext && savedSubmission.enrollment_source === 'provider'
          && Number(savedSubmission.requested_profile_provider_id) === Number(entry.requested_profile_provider_id)
          && savedSubmission.preferred_service_format === entry.preferred_service_format);
      intakeResponses.submission = { ...savedSubmission, ...(!sameEntry ? entry : {}) };
      addCoGuardianInsurance.value = parsed.coGuardianAdditionalInsurance === true
        || savedSubmission.insuranceInfo?.useInsuranceOnFile === false;
      if (entry.requested_profile_provider_id && !sameEntry) {
        delete intakeResponses.submission.requested_opening_preference;
        delete intakeResponses.submission.providerSelection;
        delete intakeResponses.submission.providerSelections;
        delete intakeResponses.submission.preferred_office_provider_summary;
        delete intakeResponses.submission.provider_choice_skipped;
        providerChoicesVisible.value = true;
        providerPrefillApplied = false;
      }
      intakeResponses.clients = Array.isArray(parsed.intakeResponses.clients)
        ? parsed.intakeResponses.clients
        : [{}];
      clients.value.forEach((c, idx) => {
        if (c.dateOfBirth) return;
        const bag = intakeResponses.clients[idx] || {};
        c.dateOfBirth = String(bag.child_dob || bag.date_of_birth || bag.child_date_of_birth || '').trim();
      });
      const savedClinical = intakeResponses.submission?.clinicalResponses;
      if (savedClinical && typeof savedClinical === 'object') {
        Object.keys(clinicalResponses).forEach((k) => { delete clinicalResponses[k]; });
        Object.assign(clinicalResponses, savedClinical);
      }
      if (intakeResponses.submission?.officeEssentialOnly) {
        officeEssentialOnlyMode.value = true;
        officeSkipSplashOffered.value = true;
      }
      const refs = intakeResponses.submission.references;
      if (Array.isArray(refs) && refs.length) {
        while (referencesEntries.value.length < Math.max(refs.length, 3)) {
          referencesEntries.value.push({ name: '', relationship: '', organization: '', phone: '', email: '' });
        }
        refs.forEach((r, i) => {
          if (!referencesEntries.value[i]) return;
          referencesEntries.value[i] = {
            name: String(r?.name || ''),
            relationship: String(r?.relationship || ''),
            organization: String(r?.organization || ''),
            phone: String(r?.phone || ''),
            email: String(r?.email || '')
          };
        });
      }
      referencesWaived.value = !!intakeResponses.submission.referencesWaived;
      const rc = intakeResponses.submission.referencesConsent;
      if (rc && typeof rc === 'object') {
        referencesDigitalFormConsent.value = !!rc.digitalFormAtInterviewOrOffer;
        referenceContentWaiverAcknowledged.value = !!rc.referenceContentWaiverAcknowledged;
      }
    }
    embeddedSmartSchoolRoi.value = parsed.embeddedSmartSchoolRoi || null;
    embeddedSmartDisclosure.value = parsed.embeddedSmartDisclosure || null;
    embeddedPacketSections.value = parsed.embeddedPacketSections || {};
    if (parsed.packetSectionContexts && typeof parsed.packetSectionContexts === 'object') {
      packetSectionContexts.value = {
        ...parsed.packetSectionContexts,
        ...(packetSectionContexts.value || {})
      };
    }
    submissionId.value = parsed.submissionId || submissionId.value || null;
    // Rehydrate document-template field values + per-doc completion status
    // so a parent who hits Back (or refreshes) still sees every PDF field
    // answer they typed on previous steps within the 1-hour TTL window.
    if (parsed.fieldValuesByTemplate && typeof parsed.fieldValuesByTemplate === 'object') {
      try {
        Object.keys(fieldValuesByTemplate || {}).forEach((k) => delete fieldValuesByTemplate[k]);
        Object.keys(parsed.fieldValuesByTemplate).forEach((tid) => {
          const vals = parsed.fieldValuesByTemplate[tid];
          if (vals && typeof vals === 'object') {
            fieldValuesByTemplate[tid] = { ...vals };
          }
        });
      } catch { /* ignore */ }
    }
    documentSigningRoster.value = parsed.documentSigningRoster || null;
    if (parsed.docStatus && typeof parsed.docStatus === 'object') {
      try {
        Object.keys(docStatus || {}).forEach((k) => delete docStatus[k]);
        Object.keys(parsed.docStatus).forEach((k) => {
          docStatus[k] = !!parsed.docStatus[k];
        });
      } catch { /* ignore */ }
    }
    if (Number.isFinite(Number(parsed.introIndex))) introIndex.value = Math.max(0, Number(parsed.introIndex));
    if (Number.isFinite(Number(parsed.currentFlowIndex))) currentFlowIndex.value = Math.max(0, Number(parsed.currentFlowIndex));
    if (Number.isFinite(Number(parsed.maxReachedProgressIndex))) {
      maxReachedProgressIndex.value = Math.max(0, Number(parsed.maxReachedProgressIndex));
    }
    if (Number.isFinite(Number(parsed.step))) step.value = Number(parsed.step);
    if (usesSchoolChildDetails.value) {
      migrateLegacySchoolAnswers(intakeResponses, intakeSteps.value, clients.value);
      syncClientNamesToResponses();
      syncSiblingAddresses(clients.value, intakeResponses.clients, schoolDetailFields.value);
      if (parsed.schoolChildFlowVersion === 1 && parsed.currentFlowStepId) {
        const restoredIndex = flowSteps.value.findIndex(s => s.id === parsed.currentFlowStepId);
        if (restoredIndex >= 0) currentFlowIndex.value = restoredIndex;
      } else if (step.value === 2) {
        // Old drafts only visited child one's questions. Preserve those answers,
        // then guide the parent through both children before shared signing.
        const firstChild = firstIncompleteSchoolChildStep();
        if (firstChild >= 0) currentFlowIndex.value = firstChild;
      }
      if (step.value === 2 && !validateSchoolChildDetails()) schoolChildDetailsOpen.value = true;
    }
    return true;
  } finally {
    isRestoringDraft.value = false;
  }
};

const restoreDraftSnapshot = () => {
  clearPersistedDraft();
  return false;
};

const restoreServerProgress = async () => {
  const token = String(sessionToken.value || '').trim();
  if (!token) return false;
  try {
    const { data } = await api.get(`/public-intake/${publicKey}/progress`, {
      params: { sessionToken: token, coGuardianToken: String(route.query.coGuardian || '').trim() || undefined },
      skipGlobalLoading: true
    });
    if (data?.alreadyCompleted) {
      if (!data.submissionId || isJobApplication.value || isMedicalRecordsRequest.value) return false;
      submissionId.value = data.submissionId;
      // The server reports this enrollment as saved, so its reference may be shown.
      confirmedSubmissionId.value = data.submissionId;
      return 'completed';
    }
    if (data?.coGuardianInvite) {
      resumedCoGuardianInvite.value = true;
      coGuardianDependents.value = data.coGuardianInvite.dependents || [];
      coGuardianPaymentCollectionAvailable.value = data.coGuardianInvite.paymentCollectionAvailable !== false;
    }
    if (data?.submissionId) submissionId.value = data.submissionId;
    if (data?.reminderConsentStatus) {
      reminderConsentStatus.value = String(data.reminderConsentStatus);
      reminderChoice.value = reminderConsentStatus.value;
      showReminderConsentGate.value = false;
    }
    const intakeData = data?.intakeData && typeof data.intakeData === 'object' ? data.intakeData : null;
    if (!intakeData) return false;
    portalEnrollmentEmail.value = intakeData.portalEnrollment?.email || '';
    const snapshot = intakeData.progressSnapshot && typeof intakeData.progressSnapshot === 'object'
      ? restoreIntakeProgressSnapshot(intakeData)
      : {
          version: DRAFT_STORAGE_VERSION,
          step: intakeData.progressStep ?? null,
          currentFlowIndex: intakeData.currentFlowIndex ?? 0,
          intakeForSelf: intakeData.intakeForSelf,
          guardian: {
            firstName: intakeData.guardian?.firstName,
            lastName: intakeData.guardian?.lastName,
            email: intakeData.guardian?.email,
            phone: intakeData.guardian?.phone,
            relationship: intakeData.guardian?.relationship,
            dob: intakeData.guardian?.dateOfBirth || intakeData.guardian?.dob
          },
          clients: Array.isArray(intakeData.clients) ? intakeData.clients : [],
          intakeResponses: intakeData.responses || null
        };
    // Older snapshots omitted the second guardian, although the server already
    // saved their contact at enrollment start. Restore it before a later save.
    if (!snapshot.otherGuardian) snapshot.otherGuardian = restoreOtherGuardian(snapshot, intakeData.guardian);
    // Hard stop: never paint another session's snapshot into this resume URL.
    const snapTok = String(snapshot?.sessionToken || '').trim();
    if (snapTok && snapTok !== token) return false;
    if (!hasMeaningfulDraftSnapshot(snapshot)) return false;
    if (isCoGuardianInvitee.value) {
      const restored = restoreInvitedChildren(coGuardianDependents.value, snapshot.clients, snapshot.intakeResponses?.clients);
      excludedCoGuardianChildren.value = [...(snapshot.excludedCoGuardianChildren || []), ...restored.excluded];
      const restoredSnapshot = { ...snapshot, intakeForSelf: false, clients: restored.clients,
        intakeResponses: { ...(snapshot.intakeResponses || {}), clients: restored.answers } };
      const applied = applyDraftSnapshot(restoredSnapshot);
      // Removing an old blank placeholder changes index counts, not the saved
      // signing step. Restore by stable step ID for office and school alike.
      const index = flowSteps.value.findIndex(flow => flow.id === snapshot.currentFlowStepId);
      if (index >= 0) currentFlowIndex.value = index;
      return applied;
    }
    return applyDraftSnapshot(snapshot);
  } catch (error) {
    savedProgressLoadFailed.value = true;
    beginError.value = error?.response?.data?.error?.message || 'Your saved enrollment could not be loaded. Please reopen your return link to try again.';
    stepError.value = beginError.value;
    return false;
  } finally {
    loadingSavedProgress.value = false;
  }
};

const guardianDisplayName = computed(() =>
  `${guardianFirstName.value || ''} ${guardianLastName.value || ''}`.trim()
);
const isClientBound = computed(() => !!boundClient.value?.id);
const boundClientDisplayName = computed(() =>
  String(boundClient.value?.full_name || '').trim()
  || clientDisplayNames.value[0]
  || 'Assigned client'
);
const clientDisplayNames = computed(() =>
  (clients.value || [])
    .map((c) => `${[c?.firstName, c?.middleName, c?.lastName].map(part => String(part || '').trim()).filter(Boolean).join(' ')}`.trim())
    .filter(Boolean)
);
const getDocumentFieldFallbackValue = (field) => {
  const normalize = (val) =>
    String(val || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, ' ');
  const label = normalize(field?.label || field?.id || '');
  if (!label) return '';
  if (label.includes('printed client name') || label.includes('client name')) {
    return clientDisplayNames.value[0] || '';
  }
  if (label.includes('relationship')) {
    return guardianRelationship.value || '';
  }
  return '';
};

const splitClientName = (fullName) => {
  const raw = String(fullName || '').trim();
  if (!raw) return { firstName: '', lastName: '' };
  const parts = raw.split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' ')
  };
};

const resolveLogoUrl = (org) => {
  if (!org) return null;
  if (org.logo_path) return toUploadsUrl(org.logo_path);
  if (org.logo_url) return org.logo_url;
  return null;
};

const getDisplayName = (org) => {
  if (!org) return null;
  return org.official_name || org.name || null;
};

const introScreens = computed(() => {
  const screens = [];
  const scopeType = String(link.value?.scope_type || '').toLowerCase();
  const agencyName = getDisplayName(agencyInfo.value);
  if (agencyName) {
    screens.push({
      key: 'agency',
      displayName: agencyName,
      logoUrl: formBranding.value?.agencyLogoUrl || resolveLogoUrl(agencyInfo.value),
      altText: `${agencyName} logo`,
      subtitle: t('introAgencySubtitle')
    });
  }

  const orgName = getDisplayName(organizationInfo.value);
  if (orgName && organizationInfo.value?.id !== agencyInfo.value?.id) {
    screens.push({
      key: 'organization',
      displayName: orgName,
      logoUrl: resolveLogoUrl(organizationInfo.value),
      altText: `${orgName} logo`,
      subtitle: scopeType === 'school' ? t('introSchoolSubtitle') : t('introOrgSubtitle')
    });
  }

  return screens;
});

const currentIntro = computed(() => introScreens.value[introIndex.value] || null);

const currentDoc = computed(() => {
  if (currentFlowStep.value?.type === 'document') {
    return currentFlowStep.value.template || null;
  }
  return templates.value[currentDocIndex.value] || null;
});
const documentReloading = ref(false);
const currentDocumentUnavailable = computed(() => currentFlowStep.value?.type === 'document'
  && (!currentDoc.value || (currentDoc.value.template_type === 'html' && !String(currentDoc.value.html_content || '').trim())));

async function retryCurrentDocument() {
  documentReloading.value = true;
  stepError.value = '';
  try {
    const { data } = await api.get(`/public-intake/${publicKey}`, { skipGlobalLoading: true });
    // Refresh only the same public packet's document inventory, preserving answers,
    // signatures, session, and position. No submission or signature is sent here.
    if (Number(data?.link?.id) !== Number(link.value?.id)) throw new Error('Packet changed');
    templates.value = data.templates || [];
    await ensureTemplateHtml(currentDoc.value);
    await loadPdfPreview();
    if (currentDocumentUnavailable.value) stepError.value = t('documentUnavailableBody');
  } catch {
    stepError.value = t('documentUnavailableBody');
  } finally {
    documentReloading.value = false;
  }
}
const currentFieldDefinitions = computed(() => {
  const raw = currentDoc.value?.field_definitions || [];
  try {
    return Array.isArray(raw) ? raw : (typeof raw === 'string' ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
});
const isFieldVisible = (def, values) => {
  const showIf = def?.showIf;
  if (!showIf || !showIf.fieldId) return true;
  const actual = values[showIf.fieldId];
  const expected = showIf.equals;
  if (Array.isArray(expected)) {
    return expected.map(String).includes(String(actual));
  }
  if (expected === '' || expected === null || expected === undefined) {
    return Boolean(actual);
  }
  return String(actual ?? '') === String(expected ?? '');
};
const visibleFieldDefinitions = computed(() =>
  currentFieldDefinitions.value.filter((def) => isFieldVisible(def, currentFieldValues.value))
);
const shouldHideDocumentField = (field) => {
  const normalize = (val) =>
    String(val || '')
      .trim()
      .toLowerCase()
      .replace(/[\s_-]+/g, '_');
  const key = normalize(resolvePrefillKey(field));
  const label = normalize(field?.label);
  const id = normalize(field?.id);
  const hiddenKeys = new Set(['client_first', 'client_last', 'relationship']);
  if (hiddenKeys.has(key)) return true;
  if (hiddenKeys.has(label)) return true;
  if (hiddenKeys.has(id)) return true;
  return false;
};
const displayedFieldDefinitions = computed(() =>
  visibleFieldDefinitions.value.filter((def) => !shouldHideDocumentField(def) && def?.type !== 'signature')
);
const currentFieldValues = computed(() => {
  const id = currentDoc.value?.id;
  if (!id) return {};
  if (!fieldValuesByTemplate[id]) {
    fieldValuesByTemplate[id] = {};
  }
  return fieldValuesByTemplate[id];
});
const checkboxDisclaimer = computed(() =>
  String(currentFlowStep.value?.checkboxDisclaimer || '').trim()
);
const activeMarkerId = ref(null);
const checkboxMarkers = computed(() =>
  displayedFieldDefinitions.value
    .filter((field) => field?.type === 'checkbox' && field?.x !== undefined && field?.y !== undefined)
    .map((field) => ({
      id: field.id,
      label: field.label || 'I agree',
      type: 'checkbox',
      checked: currentFieldValues.value?.[field.id] === true,
      page: Number(field.page || 1),
      x: Number(field.x),
      y: Number(field.y),
      width: Number(field.width || 18),
      height: Number(field.height || 18)
    }))
);
const requiredFieldsForList = computed(() =>
  displayedFieldDefinitions.value.filter((field) => {
    if (field?.type === 'checkbox' && field?.x !== undefined && field?.y !== undefined) return false;
    if (field?.type === 'date' && field?.autoToday) return false;
    return true;
  })
);

const signaturePageNumber = computed(() => {
  const raw = Number(currentDoc.value?.signature_page || currentDoc.value?.signaturePage || 0);
  if (!raw || !Number.isFinite(raw)) return null;
  const maxPage = Number(reviewTotalPages.value || 0);
  if (maxPage > 0) return Math.min(Math.max(raw, 1), maxPage);
  return Math.max(raw, 1);
});

const handleMarkerClick = (marker) => {
  if (!marker || marker.type !== 'checkbox') return;
  const id = marker.id;
  if (!id) return;
  currentFieldValues.value[id] = currentFieldValues.value[id] !== true;
  activeMarkerId.value = id;
};
const requiresOrganizationId = computed(() => {
  const ft = String(link.value?.form_type || '').toLowerCase();
  if (ft === 'smart_registration' || ft === 'medical_records_request' || ft === 'job_application') return false;
  if (Number(link.value?.inherits_office_master || 0) === 1) return false;
  if (String(link.value?.scope_type || '') === 'agency') return false;
  return false;
});
const isSmartSchoolRoi = computed(() => String(link.value?.form_type || '').toLowerCase() === 'smart_school_roi');
const isSmartDisclosure = computed(() => String(link.value?.form_type || '').toLowerCase() === 'smart_disclosure');
const isSmartRegistration = computed(() => String(link.value?.form_type || '').toLowerCase() === 'smart_registration');
/** Catalog, account lookup, client match, enrollment — Smart Registration or Intake that includes a Registration step. */
const usesRegistrationFeatures = computed(
  () =>
    isSmartRegistration.value
    || (String(link.value?.form_type || '').toLowerCase() === 'intake' && hasRegistrationStep.value)
);
const isExistingClientByMatch = computed(() =>
  String(intakeResponses.submission?.registration_client_match || '').trim().toLowerCase() === 'existing'
);
const jobApplicationPage = computed(() => {
  const raw = jobDescriptionSummary.value?.applicationPage;
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
});
const normalizeJobLandingCards = (items, maxItems) => {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      icon: String(item?.icon || 'none').trim() || 'none',
      title: String(item?.title || '').trim(),
      body: String(item?.body || '').trim()
    }))
    .filter((item) => item.title || item.body)
    .slice(0, maxItems);
};
const jobLandingLogoUrl = computed(() => {
  const firstWithLogo = (introScreens.value || []).find((screen) => screen?.logoUrl);
  return firstWithLogo?.logoUrl || resolveLogoUrl(agencyInfo.value) || '';
});
const jobLandingAgencyName = computed(() =>
  getDisplayName(agencyInfo.value) || getDisplayName(organizationInfo.value) || 'Application'
);
const jobLandingTitle = computed(() =>
  String(jobDescriptionSummary.value?.title || link.value?.title || defaultTitle.value || '').trim()
);
const escapeRegExp = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const jobLandingTitleHighlight = computed(() => {
  const configured = String(jobApplicationPage.value?.titleHighlight || '').trim();
  if (configured) return configured;
  const city = String(jobDescriptionSummary.value?.city || '').trim();
  if (city && jobLandingTitle.value.toLowerCase().includes(city.toLowerCase())) return city;
  return '';
});
const jobLandingTitleBase = computed(() => {
  const title = jobLandingTitle.value;
  const highlight = jobLandingTitleHighlight.value;
  if (!highlight) return title;
  const trailingPattern = new RegExp(`\\s*[-–—]?\\s*${escapeRegExp(highlight)}\\s*$`, 'i');
  const base = title.replace(trailingPattern, '').trim();
  return base || title;
});
const jobLandingEyebrow = computed(() => String(jobApplicationPage.value?.eyebrow || '').trim());
const jobLandingLead = computed(() => String(jobApplicationPage.value?.lead || '').trim());
const jobLandingAccent = computed(() => {
  const c = String(jobApplicationPage.value?.accentColor || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#1a8c54';
});
const jobLandingDescription = computed(() =>
  String(jobDescriptionSummary.value?.descriptionText || link.value?.description || '').trim()
);
const jobLandingSecureTitle = computed(() =>
  String(jobApplicationPage.value?.secureTitle || 'Secure & Confidential').trim()
);
const jobLandingSecureSubtitle = computed(() =>
  String(jobApplicationPage.value?.secureSubtitle || 'Your information is always protected').trim()
);
const jobLandingHeroImageUrl = computed(() => {
  const raw = String(jobApplicationPage.value?.heroImageUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/assets/')) return raw;
  return toUploadsUrl(raw) || raw;
});
const jobLandingHeroFrameStyle = computed(() => {
  const explicit = String(jobApplicationPage.value?.heroFrameStyle || '').trim().toLowerCase();
  if (['preframed', 'organic', 'rounded'].includes(explicit)) return explicit;
  const preset = getHeroPresetByUrl(String(jobApplicationPage.value?.heroImageUrl || '').trim());
  return preset?.frameStyle || 'preframed';
});
const jobLandingHeroImagePosition = computed(() =>
  String(jobApplicationPage.value?.heroImagePosition || 'center center').trim()
);
const jobLandingShowLeafAccent = computed(() =>
  jobLandingHeroFrameStyle.value === 'organic' && jobApplicationPage.value?.showLeafAccent !== false
);
const jobLandingHeroImageAlt = computed(() =>
  String(jobApplicationPage.value?.heroImageAlt || jobLandingTitle.value || 'Job application image').trim()
);
const jobLandingStartHeading = computed(() =>
  String(jobApplicationPage.value?.startHeading || 'Ready to take the next step?').trim()
);
const jobLandingStartSubtitle = computed(() =>
  String(jobApplicationPage.value?.startSubtitle || 'Click below to start your application. It only takes a few minutes.').trim()
);
const jobLandingStartButtonText = computed(() =>
  String(jobApplicationPage.value?.startButtonText || beginIntakeButtonText.value || 'Start Application').trim()
);
const jobLandingStartTimeNote = computed(() =>
  String(jobApplicationPage.value?.startTimeNote || 'Takes 3-5 minutes to begin').trim()
);
const jobLandingFeatureCards = computed(() =>
  normalizeJobLandingCards(jobApplicationPage.value?.featureCards, 4)
);
const jobLandingHasDescriptionSections = computed(() => {
  const sections = jobDescriptionSummary.value?.descriptionSections;
  const hasPdf = String(jobDescriptionSummary.value?.fileUrl || '').trim();
  if (!sections || typeof sections !== 'object') return hasPdf;
  const about = String(sections.aboutTheRole || '').trim();
  const lists = ['responsibilitySets', 'responsibilities', 'qualifications', 'compensation', 'benefits'].some((key) =>
    Array.isArray(sections[key]) && sections[key].some((item) => String(item || '').trim())
  );
  return about || lists || hasPdf;
});
const jobLandingPdfUrl = computed(() => {
  const raw = String(jobDescriptionSummary.value?.fileUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
  return toUploadsUrl(raw) || raw;
});
const jobLandingPdfLabel = computed(() => {
  const name = String(jobDescriptionSummary.value?.fileName || '').trim();
  return name ? `Download ${name}` : 'Download full PDF';
});
const jobLandingTrustItems = computed(() =>
  normalizeJobLandingCards(jobApplicationPage.value?.trustItems, 3)
);
const formatEducationLevel = (value) => {
  const raw = String(value || '').trim();
  const map = {
    bachelors: 'Bachelors',
    masters_level_intern: 'Masters level intern',
    masters_or_doctoral: 'Masters/Doctoral level'
  };
  return map[raw] || raw;
};
const formatJobDate = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const dt = new Date(raw);
  if (!Number.isFinite(dt.getTime())) return raw;
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
const jobLandingMetaItems = computed(() => {
  const items = [];
  const cityState = [jobDescriptionSummary.value?.city, jobDescriptionSummary.value?.state]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(', ');
  if (cityState) items.push({ label: cityState });
  const education = formatEducationLevel(jobDescriptionSummary.value?.educationLevel);
  if (education) items.push({ label: education });
  const deadline = formatJobDate(jobDescriptionSummary.value?.applicationDeadline);
  if (deadline) items.push({ label: `Apply by ${deadline}` });
  return items;
});
const isMedicalRecordsRequest = computed(() => String(link.value?.form_type || '').toLowerCase() === 'medical_records_request');
const jobAckPdfViewerUrl = computed(() => {
  const base = String(jobDescriptionSummary.value?.fileUrl || '').trim();
  if (!base) return '';
  const withoutFragment = base.split('#')[0];
  return `${withoutFragment}#zoom=${Math.max(75, Math.min(250, Number(jobAckPdfZoom.value || 125) || 125))}`;
});
const increaseJobAckPdfZoom = () => {
  jobAckPdfZoom.value = Math.min(250, Number(jobAckPdfZoom.value || 125) + 25);
};
const decreaseJobAckPdfZoom = () => {
  jobAckPdfZoom.value = Math.max(75, Number(jobAckPdfZoom.value || 125) - 25);
};
// Parent feedback: some legacy intake fields are worded as "…of the above named
// minor" because they were copied from paper packets where the child's name
// appeared above. In the digital flow the child info sits in a different step
// (usually below this one), so the phrasing reads wrong to guardians. Normalize
// the label client-side so we don't need a DB migration for every tenant that
// seeded the legacy text. Keep this list narrow and regex-safe so we don't
// accidentally mangle a label a tenant actually wants.
const LABEL_NORMALIZATIONS = Object.freeze([
  { pattern: /\babove[\s-]?named\s+minor\b/gi, replacement: 'named minor' },
  { pattern: /\babove[\s-]?named\s+client\b/gi, replacement: 'named client' },
  { pattern: /\babove[\s-]?named\s+dependent\b/gi, replacement: 'named dependent' }
]);
const normalizeIntakeFieldLabel = (raw) => {
  let s = String(raw || '');
  for (const { pattern, replacement } of LABEL_NORMALIZATIONS) {
    s = s.replace(pattern, replacement);
  }
  return s;
};
// A field row is "usable" when it has enough data to render meaningfully.
// This drops ghost rows that got saved with a blank label AND blank key (a known
// side effect of the intake-link builder's "Add field" default state), which
// were rendering as an unlabeled typeable text input in sections like
// "One-time Questions" / "Guardian Questions" on the public form.
const isUsableIntakeField = (f) => {
  if (!f || typeof f !== 'object') return false;
  if (f.type === 'info') return true; // info blocks can legitimately be label-light
  const label = String(f.label ?? '').trim();
  const key = String(f.key ?? '').trim();
  return !!(label || key);
};
const intakeFields = computed(() => {
  const raw = Array.isArray(link.value?.intake_fields) ? link.value.intake_fields : [];
  return raw
    .filter(isUsableIntakeField)
    .map((f) => {
      const label = normalizeIntakeFieldLabel(f?.label);
      return label === f?.label ? f : { ...f, label };
    })
    // Require a non-empty label for anything other than info blocks — otherwise
    // we'd still render an unlabeled input even though the field has a key.
    .filter((f) => f.type === 'info' || String(f.label ?? '').trim().length > 0);
});
const guardianFields = computed(() => intakeFields.value.filter((f) => (f.scope || 'client') === 'guardian'));
const submissionFields = computed(() => intakeFields.value.filter((f) => (f.scope || 'client') === 'submission'));
const officeReferralSourceField = computed(() => isOfficeInDepthIntake.value
  ? submissionFields.value.find(field => field.key === 'office_referral_source') || null
  : null);
const clientFields = computed(() => intakeFields.value.filter((f) => (f.scope || 'client') === 'client'));
/** Adaptive shell section grouping for existing intake_fields (presentation helper; storage keys unchanged). */
const adaptiveIntakeFieldGroups = computed(() =>
  groupIntakeFieldsForAdaptiveShell(intakeFields.value || [])
);

const normalizeKey = (val) => String(val || '').trim().toLowerCase();
const normalizeTokens = (val) =>
  String(val || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');

const matchesToken = (field, pattern) => {
  const key = normalizeTokens(field?.key);
  const label = normalizeTokens(field?.label);
  return pattern.test(key) || pattern.test(label);
};

const hasValue = (val) => val !== null && val !== undefined && (typeof val !== 'string' || val.trim() !== '');
/** Display a calendar date in the selected language without a timezone shift. */
const formatDateForDisplay = (val) => {
  const s = String(val || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [, yyyy, mm, dd] = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const date = new Date(`${yyyy}-${mm}-${dd}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return s;
  return date.toLocaleDateString(intakeLocale.value === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
};
/** Format an ISO datetime string to a friendly local string like "Monday, April 13, 2026 at 4:00 PM". */
const formatIsoDatetime = (val) => {
  if (!val) return null;
  const s = String(val).trim();
  if (!s) return null;
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return null;
  }
};
/** Build a data-URI for a minimal .ics file so users can add an event to their calendar. */
const buildIcalDataUri = ({ title, startsAt, endsAt, description = '', location = '' }) => {
  if (!title || !startsAt) return null;
  try {
    const toIcsDate = (iso) => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return null;
      const pad = (n) => String(n).padStart(2, '0');
      return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
    };
    const dtStart = toIcsDate(startsAt);
    if (!dtStart) return null;
    const dtEnd = endsAt ? (toIcsDate(endsAt) || dtStart) : dtStart;
    const safe = (s) => String(s || '').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//PTOnboardingApp//EN',
      'BEGIN:VEVENT',
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${safe(title)}`,
      description ? `DESCRIPTION:${safe(description)}` : '',
      location ? `LOCATION:${safe(location)}` : '',
      'END:VEVENT',
      'END:VCALENDAR'
    ].filter(Boolean).join('\r\n');
    return `data:text/calendar;charset=utf-8,${encodeURIComponent(lines)}`;
  } catch {
    return null;
  }
};
const formatAnswerValue = (val) => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? t('yes') : t('no');
  if (Array.isArray(val)) {
    return val.map((entry) => formatAnswerValue(entry)).filter(Boolean).join(', ');
  }
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  const str = String(val);
  const formatted = formatDateForDisplay(str);
  if (formatted) return formatted;
  return str;
};

let addressViewActive = true;
onBeforeUnmount(() => { addressViewActive = false; });
const maybeAutofillGuardianLocation = field => {
  const bag = intakeResponses.guardian;
  return fillAddressGroupFromZip({ field, fields: guardianFields.value, model: bag, lookup: lookupUsZipCityState,
    isCurrent: () => addressViewActive && bag === intakeResponses.guardian });
};
const maybeAutofillLocation = (idx, field) => {
  const bag = intakeResponses.clients[idx];
  return fillAddressGroupFromZip({ field, fields: clientFields.value, model: bag, lookup: lookupUsZipCityState,
    isCurrent: () => addressViewActive && bag === intakeResponses.clients[idx] });
};
const maybeAutofillQuestionLocation = field => {
  const bag = questionValues.value, flowIndex = currentFlowIndex.value;
  return fillAddressGroupFromZip({ field, fields: visibleQuestionFields.value, model: bag, lookup: lookupUsZipCityState,
    isCurrent: () => addressViewActive && bag === questionValues.value && flowIndex === currentFlowIndex.value });
};

const onInterviewFieldUpdate = (field, value) => {
  if (!field?.key) return;
  questionValues.value[field.key] = value;
  if (/zip|postal/i.test(normalizeKey(field.key))) {
    maybeAutofillQuestionLocation(field);
  }
};

const applyDenyAllField = (field) => {
  const bag = questionValues.value;
  if (!bag || !field) return;
  const defaultValue = field.denyAllValue || 'no';
  const overrides =
    field.denyAllOverrides && typeof field.denyAllOverrides === 'object'
      ? field.denyAllOverrides
      : {};
  const explicitKeys = (Array.isArray(field.denyAllKeys) ? field.denyAllKeys : [])
    .map((key) => String(key || '').trim())
    .filter(Boolean);
  const keys = new Set(explicitKeys);
  // Only auto-scan the page when no explicit key list was provided (legacy deny-all).
  // Explicit lists avoid inverted items (e.g. "feel physically safe?") getting set to No.
  if (!keys.size) {
    const pageFields = Array.isArray(currentFlowStep.value?.fields)
      ? currentFlowStep.value.fields
      : (visibleQuestionFields.value || []);
    for (const f of pageFields) {
      if (!f?.key || f.type === 'info' || f.type === 'deny_all') continue;
      if (f.type !== 'radio' && f.type !== 'select') continue;
      const opts = Array.isArray(f.options) ? f.options : [];
      if (opts.some((o) => String(o?.value ?? '') === String(defaultValue))) {
        keys.add(f.key);
      }
    }
  }
  keys.forEach((key) => {
    const value = Object.prototype.hasOwnProperty.call(overrides, key)
      ? overrides[key]
      : defaultValue;
    bag[key] = value;
  });
};

const applyQuestionDefaults = () => {
  // Legacy published schemas may contain convenience defaults. Clinical
  // answers must stay unanswered until the respondent chooses them.
  if (isOfficeInDepthIntake.value) return;
  const bag = questionValues.value;
  if (!bag) return;
  for (const f of visibleQuestionFields.value || []) {
    const key = String(f?.key || '').trim();
    if (!key || f.defaultValue === undefined || f.defaultValue === null) continue;
    const cur = bag[key];
    const empty = Array.isArray(cur) ? cur.length === 0 : String(cur ?? '').trim() === '';
    if (empty) bag[key] = Array.isArray(f.defaultValue) ? [...f.defaultValue] : f.defaultValue;
  }
};

const isIntakeFieldVisible = (field, values = {}) => {
  return matchesShowIf(field?.showIf, values);
};

const pagedInterviewFieldKeys = computed(() => {
  const keys = new Set();
  for (const s of intakeSteps.value || []) {
    const type = String(s?.type || '').toLowerCase();
    if (type !== 'questions' && type !== 'clinical_questions') continue;
    for (const f of s.fields || []) {
      const k = String(f?.key || '').trim();
      if (k) keys.add(k);
    }
  }
  return keys;
});
const isPagedInterviewField = (field) => {
  const key = String(field?.key || '').trim();
  return !!(key && pagedInterviewFieldKeys.value.has(key));
};

const otherGuardianStartFieldKeys = new Set([
  'other_guardian_communication',
  'other_guardian_has_legal_rights',
  'other_guardian_first_name',
  'other_guardian_last_name',
  'other_guardian_email',
  'other_guardian_phone',
  'other_guardian_relationship',
  'other_guardian_send_intake_link',
  'other_guardian_send_later',
  'other_guardian_share',
  'other_guardian_court_docs'
]);

/** Legacy school master custody prompts replaced by OtherGuardianIntakeFields. */
function isLegacySchoolCustodyField(field) {
  const key = String(field?.key || '').trim().toLowerCase();
  const label = String(field?.label || field?.title || '').trim().toLowerCase();
  const blob = `${key} ${label}`;
  if (/legal_authority|custodial_parent|other_parent|other_guardian|custody_/.test(key)) return true;
  return /legal parent|custodian of the|100%\s*legal|legal right to obtain treatment|other custodial parent|list any other parent|other parent\/guardian|other parents\/guardians|willing to provide documentation/i.test(blob);
}

const visibleGuardianFields = computed(() => {
  // Self-intake should not render guardian-only prompts.
  if (intakeForSelf.value) return [];
  return guardianFields.value.filter((f) => {
    const key = String(f?.key || '').trim();
    if (otherGuardianStartFieldKeys.has(key)) return false;
    if (isSchoolScopedIntake.value && isLegacySchoolCustodyField(f)) return false;
    if (isPagedInterviewField(f)) return false;
    return isIntakeFieldVisible(f, intakeResponses.guardian);
  });
});

const visibleSubmissionFields = computed(() =>
  submissionFields.value.filter((f) => {
    if (isPagedInterviewField(f)) return false;
    return isIntakeFieldVisible(f, intakeResponses.submission);
  })
);

const reservedClientKeys = new Set(['client_first', 'client_last', 'client_full_name', 'client_name']);
const visibleClientFields = (idx) =>
  clientFields.value
    .filter((f) => !isCoachingIntakeLink(link.value) || !['first_name','last_name','email','phone'].includes(f.key))
    .filter((f) => !reservedClientKeys.has(normalizeKey(f?.key)))
    .filter((f) => !isPagedInterviewField(f))
    .filter((f) => isIntakeFieldVisible(f, intakeResponses.clients[idx] || {}));

/** Grid span for intake dynamic fields — keeps short answers (grade, zip) compact. */
const intakeFieldGridSpan = (field) => {
  if (!field) return 'form-group--span-6';
  const type = String(field.type || 'text').toLowerCase();
  const key = normalizeKey(field.key || field.id || '');
  const label = normalizeKey(field.label || field.labelEn || field.label_es || '');
  const token = `${key} ${label}`;

  if (type === 'textarea' || type === 'info' || type === 'checkbox') {
    return 'form-group--span-12';
  }

  if (type === 'radio') {
    const instrument = String(field.instrument || '').toLowerCase();
    if (instrument.includes('psc') || instrument.includes('phq') || instrument.includes('gad') || instrument.includes('vanderbilt') || instrument.includes('scared')) {
      return 'form-group--span-12';
    }
    const opts = Array.isArray(field.options) ? field.options : [];
    return opts.length <= 3 ? 'form-group--span-6' : 'form-group--span-12';
  }

  if (token.includes('grade')) return 'form-group--span-3';

  const compactKeys = [
    'zip',
    'postal',
    'state',
    'sex',
    'gender',
    'dob',
    'birth',
    'phone',
    'apt',
    'apartment',
    'unit',
    'suffix',
    'age',
    'county',
    'relationship',
    'language'
  ];
  if (type === 'date' || compactKeys.some((part) => token.includes(part))) {
    return 'form-group--span-4';
  }

  if (token.includes('city')) return 'form-group--span-4';

  if (token.includes('street') || token.includes('address') || token.includes('line1') || token.includes('line2')) {
    return 'form-group--span-8';
  }

  if (
    token.includes('first') ||
    token.includes('last') ||
    token.includes('name') ||
    token.includes('email') ||
    token.includes('middle')
  ) {
    return 'form-group--span-6';
  }

  if (type === 'select' && Array.isArray(field.options) && field.options.length <= 8) {
    return 'form-group--span-4';
  }

  return 'form-group--span-6';
};

const pickOption = (field) => {
  const options = Array.isArray(field?.options) ? field.options : [];
  if (!options.length) return '';
  const prefer = ['no', 'none', 'none_describe', 'going_well', 'no_preference', 'any', 'skip', 'not_sure', 'flexible'];
  for (const wanted of prefer) {
    const found = options.find((o) => String(o?.value ?? '').toLowerCase() === wanted);
    if (found) return found.value ?? found.label ?? wanted;
  }
  const first = String(options[0]?.value ?? '').toLowerCase();
  if (first === 'yes' && options[1]) return options[1].value ?? options[1].label ?? '';
  return options[0].value ?? options[0].label ?? '';
};

const DEV_FIRST_NAMES = ['Maya', 'Elena', 'Noah', 'Priya', 'Caleb', 'Amara', 'Julian', 'Sofia', 'Marcus', 'Leila', 'Owen', 'Nadia', 'Theo', 'Imani'];
const DEV_LAST_NAMES = ['Reyes', 'Whitaker', 'Nguyen', 'Okoye', 'Patel', 'Brooks', 'Santos', 'Kim', 'Haddad', 'Ellis', 'Vargas', 'Cho'];
const DEV_CITIES = ['Denver', 'Pueblo', 'Colorado Springs', 'Alamosa', 'Durango'];
const DEV_ZIPS = ['80202', '81003', '80903', '81101', '81301'];
const pickDev = (list) => list[Math.floor(Math.random() * list.length)];
const randomDevPhone = () => `719555${String(1000 + Math.floor(Math.random() * 9000))}`;
const randomDevDob = (minAge, maxAge) => {
  const age = minAge + Math.floor(Math.random() * (maxAge - minAge + 1));
  const year = new Date().getFullYear() - age;
  const month = String(1 + Math.floor(Math.random() * 12)).padStart(2, '0');
  const day = String(1 + Math.floor(Math.random() * 28)).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const DEV_FILL_SKIP_KEY = /^(psc|vanderbilt|scared5?|asq|phq|gad|crafft|send_child)_/i;
const isDevFillSkipField = (field) => {
  const key = String(field?.key || '');
  const instrument = String(field?.instrument || '').trim();
  if (instrument) return true;
  return DEV_FILL_SKIP_KEY.test(key);
};

const DEV_TEXT_BY_KEY = {
  main_reason_seeking: 'School drop-off has gotten harder and she is more withdrawn with friends.',
  why_seeking_now: 'The school counselor asked us to get support after a few hard weeks.',
  most_concerned_about: 'The sadness and school avoidance are the biggest strain at home.',
  concern_what_happened: 'A close friend moved away in March and her mood shifted after that.',
  concern_triggers: 'Mornings before school and Sunday evenings are the hardest.',
  concern_what_helps: 'A slower morning routine and sitting with her after school.',
  behavior_before: 'She gets quiet and then refuses to get in the car.',
  behavior_function: 'It seems to delay leaving the house.',
  behavior_recover: 'She settles after about twenty minutes if we stay calm.',
  behavior_recover_time: 'Usually 15–20 minutes.',
  behavior_adults_tried: 'We tried earlier bedtimes and a visual morning chart.',
  behavior_worked: 'The morning chart helps some days.',
  behavior_worse: 'Rushing or raising our voices makes it worse.',
  child_interests: 'Soccer, drawing, and being outdoors.',
  child_strengths: 'Kind with younger kids and sticks with art projects.',
  describe_this_child: 'Curious, sensitive, and funny once she feels safe.',
  people_misunderstand_child: 'Adults sometimes read her quietness as defiance.',
  communication_learning_notes: 'She does better with one instruction at a time.',
  provider_comfort: 'A calm adult who does not rush her.',
  provider_good_fit: 'Someone comfortable with school-age girls and anxiety.',
  currently_helping_with: 'Her teacher has been checking in at lunch.',
  health_history_describe: 'Generally healthy. No hospitalizations.',
  counseling_why: 'We tried a few sessions last year for school stress.',
  counseling_helped: 'It helped a little with naming feelings.',
  counseling_not_help: 'It was hard to get there after school.',
  lives_with: 'Mom, dad, and a younger brother.',
  household_schedule: 'Weekdays with us; every other weekend with grandparents.',
  diagnosis_list: 'None that we know of.',
  anything_not_asked: 'She sleeps better when we keep screens out of the bedroom.',
  presenting_concerns_other: '',
  custody_arrangement_notes: ''
};

const fillValueByField = (field) => {
  const key = String(field?.key || '');
  const keyNorm = normalizeKey(key);
  const label = normalizeKey(field?.label);
  const token = `${keyNorm} ${label}`;
  const type = String(field?.type || '').toLowerCase();
  if (type === 'info' || type === 'deny_all') return undefined;
  if (isDevFillSkipField(field)) return undefined;
  if (DEV_TEXT_BY_KEY[key] !== undefined && (type === 'textarea' || type === 'text')) {
    return DEV_TEXT_BY_KEY[key];
  }
  if (key === 'presenting_concerns') return ['worry_anxiety', 'school_avoidance'];
  if (isCheckboxGroupField(field)) {
    const exclusive = String(field?.exclusiveValue || '').trim();
    if (exclusive) return [exclusive];
    const options = Array.isArray(field?.options) ? field.options : [];
    const usable = options.filter((o) => !['none', 'none_describe', 'deny_all', 'no'].includes(String(o?.value || '').toLowerCase()));
    if (key === 'appointment_reminder_who') return ['me'];
    if (key === 'days_that_work') return ['monday', 'wednesday'].filter((v) => usable.some((o) => o.value === v));
    if (usable.length) return [usable[0].value];
    return exclusive ? [exclusive] : [];
  }
  if (type === 'checkbox') return false;
  if (type === 'select' || type === 'radio') return pickOption(field);
  if (type === 'date') {
    if (token.includes('guardian') || token.includes('parent')) return randomDevDob(28, 48);
    return randomDevDob(7, 14);
  }
  if (token.includes('zip') || token.includes('postal')) return pickDev(DEV_ZIPS);
  if (token.includes('city')) return pickDev(DEV_CITIES);
  if (token.includes('state')) return 'CO';
  if (token.includes('email')) return `${pickDev(DEV_FIRST_NAMES).toLowerCase()}.${pickDev(DEV_LAST_NAMES).toLowerCase()}${Math.floor(Math.random() * 90)}@example.com`;
  if (token.includes('phone')) return randomDevPhone();
  if (token.includes('dob') || token.includes('birth')) {
    if (token.includes('guardian') || token.includes('parent')) return randomDevDob(28, 48);
    return randomDevDob(7, 14);
  }
  if (token.includes('language')) return 'English';
  if (token.includes('street') || token.includes('address')) return '2140 N Nevada Ave';
  if (token.includes('apt') || token.includes('unit')) return '';
  if (token.includes('grade')) return '4';
  if (token.includes('school')) return 'Cheyenne Mountain Elementary School';
  if (token.includes('first')) return pickDev(DEV_FIRST_NAMES);
  if (token.includes('last')) return pickDev(DEV_LAST_NAMES);
  if (token.includes('name')) return `${pickDev(DEV_FIRST_NAMES)} ${pickDev(DEV_LAST_NAMES)}`;
  if (type === 'textarea' || type === 'text') {
    const readable = String(field?.label || key).replace(/\{childName\}/gi, 'this child').replace(/:$/, '');
    return `A little more about ${readable.toLowerCase()}.`;
  }
  return 'No concerns';
};

const fillFields = (fields, target, overwrite = false, extraValues = {}) => {
  const usable = (fields || []).filter((field) => field && field.type !== 'info' && field.type !== 'deny_all' && !isDevFillSkipField(field));
  const applyPass = () => {
    const values = { ...extraValues, ...target };
    usable.forEach((field) => {
      if (!matchesShowIf(field.showIf, values)) return;
      if (!overwrite && target[field.key]) return;
      const next = fillValueByField(field);
      if (next === undefined) return;
      target[field.key] = next;
    });
  };
  applyPass();
  applyPass();
};

const fillDevOtherGuardian = () => {
  const rights = String(otherGuardian.hasLegalRights || '').trim().toLowerCase();
  if (rights !== 'yes' && rights !== 'shared') return;
  const first = pickDev(DEV_FIRST_NAMES.filter((n) => n !== guardianFirstName.value));
  const last = pickDev(DEV_LAST_NAMES);
  otherGuardian.firstName = first;
  otherGuardian.lastName = last;
  otherGuardian.relationship = 'Co-parent';
  otherGuardian.email = `${first}.${last}${String(10 + Math.floor(Math.random() * 89))}@example.com`.toLowerCase();
  otherGuardian.phone = randomDevPhone();
};

const fillExample = () => {
  devFillUsed.value = true;
  const first = pickDev(DEV_FIRST_NAMES);
  const last = pickDev(DEV_LAST_NAMES);
  const childFirst = pickDev(DEV_FIRST_NAMES.filter((n) => n !== first));
  const suffix = String(10 + Math.floor(Math.random() * 89));
  guardianFirstName.value = first;
  guardianLastName.value = last;
  guardianEmail.value = `${first}.${last}${suffix}@example.com`.toLowerCase();
  guardianPhone.value = randomDevPhone();
  guardianRelationship.value = pickDev(['Mother', 'Father', 'Legal guardian', 'Grandparent']);
  starterDob.value = intakeForSelf.value === false ? randomDevDob(6, 16) : randomDevDob(23, 52);
  if (!clients.value.length) {
    clients.value = [emptyOfficeClient()];
    intakeResponses.clients = [{}];
  }
  if (intakeForSelf.value === false) {
    clients.value.forEach((c, idx) => {
      c.firstName = idx === 0 ? childFirst : pickDev(DEV_FIRST_NAMES.filter((n) => n !== first && n !== childFirst));
      c.lastName = last;
      c.dateOfBirth = randomDevDob(6, 16);
    });
    starterDob.value = clients.value[0].dateOfBirth;
  }
  fillDevOtherGuardian();
  if (step.value === WHO_FOR_STEP || step.value === 1) {
    fillFields(visibleGuardianFields.value, intakeResponses.guardian, true);
    fillFields(visibleSubmissionFields.value, intakeResponses.submission, true);
    clients.value.forEach((_, idx) => {
      fillFields(visibleClientFields(idx), intakeResponses.clients[idx], true);
    });
  } else if (step.value === 2) {
    if (currentFlowStep.value?.type === 'questions') {
      fillFields(visibleQuestionFields.value, questionValues.value, true, interviewShowIfValues.value);
    } else if (currentFlowStep.value?.type === 'clinical_questions') {
      fillFields(visibleClinicalFields.value, activeClinicalResponses.value, true);
    } else if (currentFlowStep.value?.type === 'document') {
      fillFields(visibleFieldDefinitions.value, currentFieldValues.value, true);
    }
    for (const s of flowSteps.value || []) {
      if (isQuestionnaireFlowStep(s) || s.type === 'clinical_questions') continue;
      const fields = Array.isArray(s?.fields) ? s.fields : [];
      if (!fields.length) continue;
      if (s.type !== 'questions') continue;
      const idx = Number.isInteger(s.clientIndex) ? s.clientIndex : null;
      if (idx != null) {
        if (!intakeResponses.clients[idx]) intakeResponses.clients[idx] = {};
        const ident = clients.value?.[idx] || {};
        const bag = intakeResponses.clients[idx];
        const flags = childAgeFlags(bag.child_dob || ident.dob || ident.dateOfBirth, bag);
        fillFields(fields, bag, true, mergeShowIfValues(intakeResponses.submission, intakeResponses.guardian, bag, flags));
      } else if (String(s.audience || '') === 'guardian') {
        fillFields(fields, intakeResponses.guardian, true, intakeResponses.guardian);
      } else {
        fillFields(fields, intakeResponses.submission, true, intakeResponses.submission);
      }
    }
  }
};
const loadPdfPreview = async () => {
  if (!currentDoc.value || currentDoc.value.template_type !== 'pdf') {
    pdfUrl.value = null;
    return;
  }
  try {
    if (pdfUrl.value) {
      URL.revokeObjectURL(pdfUrl.value);
      pdfUrl.value = null;
    }
    const resp = await api.get(
      `/public-intake/${publicKey}/document/${currentDoc.value.id}/preview`,
      { responseType: 'blob' }
    );
    pdfUrl.value = URL.createObjectURL(resp.data);
  } catch (e) {
    pdfUrl.value = null;
    error.value = 'Failed to load document preview';
  }
};

const loadLink = async ({ background = false } = {}) => {
  try {
    if (!background) loading.value = true;
    templateHtmlLoads.clear();
    packetSectionLoads.clear();
    disclosureContextLoads.clear();
    let preferredLocale = null;
    try {
      const stored = localStorage.getItem('publicLocale') || localStorage.getItem('preferredFormLanguage');
      if (stored === 'es' || stored === 'en') preferredLocale = stored;
    } catch { /* ignore */ }
    // Carry the visitor's current welcome-page choice through navigation and
    // reload. Without ?lang, an explicit EN/ES form keeps its own language.
    const entryLocale = ['en', 'es'].includes(route.query.lang) ? route.query.lang : undefined;
    const localeHint = userChoseLocale.value ? (inPageLocale.value === 'es' ? 'es' : 'en') : entryLocale;
    const resp = await api.get(
      `/public-intake/${publicKey}`,
      {
        params: { locale: localeHint },
        skipGlobalLoading: true
      }
    );
    if (applicationProps.hiringContext) {
      const expected = applicationProps.hiringContext;
      if (resp.data?.link?.form_type !== 'job_application'
        || Number(resp.data.link.job_description_id) !== Number(expected.jobId)
        || Number(resp.data.agency?.id || resp.data.organization?.id) !== Number(expected.agencyId)) {
        throw new Error('This application does not belong to the selected company and job.');
      }
    }
    link.value = resp.data?.link || null;
    if (isCoachingIntakeLink(link.value)) intakeForSelf.value = true;
    if (isTutoringEnrollment.value && route.query.program === 'bridge' && !route.query.session && !sessionToken.value && ['nlu', 'nextlevelup', 'nextleveluplcc'].includes(resp.data?.agency?.slug)) {
      await router.replace({path:'/join/nlu/learning', query:{program:'bridge', ...(localeHint ? {lang:localeHint} : {})}});
      return;
    }
    // Prefill only a published option on Kimi's own coaching intake. Never consent or clinical answers.
    if (['kimi-coaching-inquiry', 'kimi-coaching-enrollment'].includes(publicKey)) {
      const packageField = (link.value?.intake_fields || []).find(f => f.key === 'package');
      const choice = String(route.query.coachingPackage || '');
      if (packageField?.options?.some(o => o.value === choice) && !intakeResponses.submission.package) {
        intakeResponses.submission.package = choice;
      }
    }
    if (link.value?.organization_id && !organizationId.value) {
      organizationId.value = String(link.value.organization_id);
    }
    try {
      const lang = String(localeHint || link.value?.language_code || preferredLocale || i18n.global.locale.value || 'en').toLowerCase();
      if (lang === 'es') {
        const cached = localStorage.getItem(`intakeEnglishKey:${publicKey}`);
        if (cached) linkedLanguageEnglishPublicKey.value = cached;
      } else if (link.value?.linked_es_form?.public_key) {
        localStorage.setItem(
          `intakeEnglishKey:${link.value.linked_es_form.public_key}`,
          publicKey
        );
      }
      const map = link.value?.document_translation_map;
      const hasMap = map != null && typeof map === 'object' && Object.keys(map).length > 0;
      const hasQuestionLabelsEs = spanishQuestionLabelsEnabledFromLink(link.value);
      const isSmartRoiForm = String(link.value?.form_type || '').toLowerCase() === 'smart_school_roi';
      const officeLike = linkLooksLikeOfficeIntake(link.value)
        && String(resp.data?.organization?.organization_type || '').toLowerCase() !== 'school';
      if (officeLike) {
        inPageLocale.value = userChoseLocale.value ? inPageLocale.value : (lang.startsWith('es') ? 'es' : 'en');
        if (entryLocale) setPublicLocale(inPageLocale.value);
        if (inPageLocale.value === 'es') fetchStringTranslations();
      } else if (usesSchoolMaster.value) {
        const masterLang = String(localeHint || link.value?.master_language_code || link.value?.language_code || 'en')
          .toLowerCase()
          .startsWith('es') ? 'es' : 'en';
        inPageLocale.value = userChoseLocale.value ? inPageLocale.value : masterLang;
      } else if (hasMap || hasQuestionLabelsEs || isSmartRoiForm) {
        const linkLang = String(localeHint || link.value?.language_code || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
        if (!userChoseLocale.value) inPageLocale.value = linkLang;
        if (inPageLocale.value === 'es' && (hasMap || hasQuestionLabelsEs)) {
          fetchStringTranslations();
        }
      }
    } catch { /* ignore */ }
    boundClient.value = resp.data?.boundClient || null;
    roiContext.value = resp.data?.roiContext || null;
    issuedRoiRecipientEmail.value = String(resp.data?.issuedLink?.recipient_email || '').trim();
    issuedRoiCompleted.value = resp.data?.issuedLink?.status === 'completed';
    issuedRoiSigningAccess.value = resp.data?.issuedLink?.signing_access || null;
    disclosureContext.value = resp.data?.disclosureContext
      || resp.data?.link?.disclosureContext
      || link.value?.disclosureContext
      || null;
    packetSectionContexts.value = resp.data?.packetSectionContexts || null;
    templates.value = resp.data?.templates || [];
    agencyInfo.value = resp.data?.agency || null;
    organizationInfo.value = resp.data?.organization || null;
    intakeLegal.value = resp.data?.intakeLegal || null;
    officeCommunicationsCopy.value = resp.data?.officeCommunications || {};
    communicationConsent.value = resp.data?.communicationConsent || null;
    formBranding.value = resp.data?.branding || null;
    jobDescriptionSummary.value = resp.data?.jobDescription || null;
    const recaptchaConfig = resp.data?.recaptcha || {};
    recaptchaSiteKey.value = String(recaptchaConfig.siteKey || '').trim();
    recaptchaForceWidget.value = recaptchaConfig.forceWidget === true;
    if (typeof recaptchaConfig.useEnterprise === 'boolean') {
      useEnterpriseRecaptcha.value = !!recaptchaConfig.useEnterprise;
    }
    if (
      !templates.value.length
      && !intakeSteps.value.length
      && !isInformationOnlyPublicForm.value
      && String(link.value?.form_type || '').toLowerCase() !== 'smart_school_roi'
      && String(link.value?.form_type || '').toLowerCase() !== 'smart_disclosure'
      && String(link.value?.form_type || '').toLowerCase() !== 'smart_registration'
      && !hasProgrammedSchoolRoiStep.value
      && !hasProgrammedDisclosureStep.value
      && !hasRegistrationStep.value
    ) {
      fatalError.value = 'No documents configured for this enrollment link.';
    } else if (String(link.value?.form_type || '').toLowerCase() === 'smart_school_roi') {
      fatalError.value = '';
    } else if (String(link.value?.form_type || '').toLowerCase() === 'smart_disclosure') {
      fatalError.value = '';
    } else if (hasProgrammedSchoolRoiStep.value || hasProgrammedDisclosureStep.value) {
      fatalError.value = '';
    }
    if (String(link.value?.form_type || '').toLowerCase() === 'job_application') {
      intakeForSelf.value = true;
      jobDescriptionAcknowledged.value = false;
    } else if (
      intakeForSelf.value === null
      && !isOfficeInDepthIntake.value
      && !looksLikeOfficeIntake.value
      && String(link.value?.form_type || '').toLowerCase() !== 'medical_records_request'
    ) {
      intakeForSelf.value = false;
    }
    const referral = resp.data?.contactReferralEnrollment;
    if (referral) {
      const name = String(referral.client.full_name || '').trim().split(/\s+/);
      const dob = String(referral.client.date_of_birth || '').slice(0,10);
      const [first, ...rest] = String(referral.contactName || '').trim().split(/\s+/);
      const self = referral.relationship === 'self';
      serviceSubject.value = self ? 'self' : 'dependent';
      intakeForSelf.value = self;
      guardianFirstName.value = self ? name[0] : first;
      guardianLastName.value = self ? name.at(-1) : rest.pop() || '';
      guardianMiddleName.value = (self ? name.slice(1,-1) : rest).join(' ');
      guardianEmail.value = referral.email;
      guardianPhone.value = referral.phone;
      guardianRelationship.value = self ? 'Self' : 'Parent';
      if (self) starterDob.value = dob;
      clients.value = [{ firstName: name[0], middleName: name.slice(1,-1).join(' '), lastName: name.at(-1), dateOfBirth: dob }];
    }
    if (boundClient.value?.id && !referral) {
      const nameParts = splitClientName(boundClient.value.full_name);
      clients.value = [{
        firstName: nameParts.firstName,
        lastName: nameParts.lastName
      }];
      intakeResponses.clients = [{
        client_first: nameParts.firstName || '',
        client_last: nameParts.lastName || ''
      }];
    }
    if (requiresCaptchaAtStart.value && !sessionToken.value) void loadRecaptchaScript(activeRecaptchaMode.value).catch(() => {});
    if (isOfficeInDepthIntake.value || isTutoringEnrollment.value) {
      void loadOfficeJoinChrome();
      await applyConvertPrefillFromQuery();
    }
    await applyCoGuardianInviteFromQuery();
    void hydrateHeavyIntakeAssets();
  } catch (e) {
    fatalError.value = publicEnrollmentCopy(e.response?.data?.error?.message || 'Failed to load enrollment link',intakeLocale.value);
  } finally {
    loading.value = false;
  }
};

async function applyConvertPrefillFromQuery() {
  const token = String(route.query.convert || '').trim();
  if (!token) return;
  try {
    const { data } = await api.get('/public/adaptive-intake/convert-prefill', {
      params: { token },
      skipGlobalLoading: true
    });
    const prefill = data?.prefill;
    if (!prefill || typeof prefill !== 'object') return;
    if(prefill.learning)intakeResponses.submission.learning=prefill.learning;

    if (typeof prefill.intakeForSelf === 'boolean') {
      intakeForSelf.value = prefill.intakeForSelf;
    } else if (prefill.whoFor === 'myself') {
      intakeForSelf.value = true;
    } else if (prefill.whoFor) {
      intakeForSelf.value = false;
    }

    if (prefill.guardianFirstName) guardianFirstName.value = String(prefill.guardianFirstName);
    if (prefill.guardianLastName) guardianLastName.value = String(prefill.guardianLastName);
    if (prefill.guardianEmail) guardianEmail.value = String(prefill.guardianEmail);
    if (prefill.guardianPhone) guardianPhone.value = String(prefill.guardianPhone);
    if (prefill.birthdate) starterDob.value = String(prefill.birthdate).slice(0, 10);

    const qv = prefill.questionValues && typeof prefill.questionValues === 'object'
      ? prefill.questionValues
      : {};
    if (intakeForSelf.value === true) {
      Object.assign(intakeResponses.submission, qv);
    } else {
      if (!intakeResponses.guardian || typeof intakeResponses.guardian !== 'object') {
        intakeResponses.guardian = {};
      }
      if (!intakeResponses.clients[0]) intakeResponses.clients[0] = {};
      const guardianKeys = [
        'guardian_legal_first', 'guardian_legal_last', 'guardian_email', 'guardian_phone',
        'guardian_dob', 'guardian_preferred_contact', 'guardian_best_time'
      ];
      for (const [key, value] of Object.entries(qv)) {
        if (value == null || value === '') continue;
        if (guardianKeys.includes(key) || key.startsWith('guardian_')) {
          intakeResponses.guardian[key] = value;
        } else if (key.startsWith('child_') || key === 'presenting_concerns' || key === 'main_reason_and_concerns') {
          intakeResponses.clients[0][key] = value;
        } else {
          intakeResponses.submission[key] = value;
        }
      }
      const first = prefill.clientFirstName || qv.child_legal_first;
      const last = prefill.clientLastName || qv.child_legal_last;
      if (first || last) {
        clients.value = [{
          firstName: String(first || ''),
          lastName: String(last || '')
        }];
        intakeResponses.clients[0].child_legal_first = String(first || intakeResponses.clients[0].child_legal_first || '');
        intakeResponses.clients[0].child_legal_last = String(last || intakeResponses.clients[0].child_legal_last || '');
        if (prefill.birthdate) intakeResponses.clients[0].child_dob = String(prefill.birthdate).slice(0, 10);
      }
    }

    // Preferences may not have dedicated interview keys yet — keep on submission for review/staff.
    if (prefill.preferredModality) {
      intakeResponses.submission.preferred_service_format = prefill.preferredModality;
      intakeResponses.submission._quick_preferred_modality = prefill.preferredModality;
    }
    if (prefill.preferredTimeOfDay) {
      intakeResponses.submission._quick_preferred_time = prefill.preferredTimeOfDay;
    }
    if (prefill.preferredDaysRaw || (Array.isArray(prefill.preferredDays) && prefill.preferredDays.length)) {
      intakeResponses.submission._quick_preferred_days =
        prefill.preferredDaysRaw || prefill.preferredDays.join(', ');
    }
    if (prefill.insuranceOrPayment) {
      intakeResponses.submission._quick_insurance_or_payment = prefill.insuranceOrPayment;
    }
  } catch (err) {
    console.warn('[publicIntake] convert prefill skipped', err?.response?.data?.error?.message || err?.message || err);
  }
}

const ensureTemplateHtml = async (template) => {
  if (!template?.id || template.template_type !== 'html') return template;
  if (template.html_content) return template;
  const id = Number(template.id);
  if (templateHtmlLoads.has(id)) return templateHtmlLoads.get(id);
  const pending = api.get(
    `/public-intake/${publicKey}/document/${id}/html`,
    { skipGlobalLoading: true }
  ).then(({ data }) => {
    const html = data?.html_content || '';
    const match = templates.value.find((t) => Number(t.id) === id);
    if (match) {
      match.html_content = html;
      match.has_html = true;
    }
    return match || { ...template, html_content: html };
  }).catch((err) => {
    console.warn('[publicIntake] template html load failed', id, err?.message || err);
    return template;
  }).finally(() => {
    templateHtmlLoads.delete(id);
  });
  templateHtmlLoads.set(id, pending);
  return pending;
};

const ensurePacketSectionContext = async (sectionKey) => {
  const key = String(sectionKey || '').trim();
  if (!key) return null;
  const locale = intakeLocale.value;
  const variant = intakeForSelf.value === false ? 'parent' : 'self';
  const requestKey = `${key}:${locale}:${variant}`;
  const isCurrent = () => intakeLocale.value === locale
    && (intakeForSelf.value === false ? 'parent' : 'self') === variant;
  const existing = packetSectionContexts.value?.[key];
  if (existing?.html && existing.locale === locale && existing.variant === variant) return existing;
  packetSectionContexts.value = {
    ...(packetSectionContexts.value || {}),
    [key]: { sectionKey: key, locale, variant, html: null, lite: true, loadError: false }
  };
  if (packetSectionLoads.has(requestKey)) return packetSectionLoads.get(requestKey);
  const pending = api.get(
    `/public-intake/${publicKey}/packet-section/${key}`,
    {
      params: { variant, locale },
      skipGlobalLoading: true
    }
  ).then(({ data }) => {
    if (!isCurrent()) return data;
    packetSectionContexts.value = {
      ...(packetSectionContexts.value || {}),
      [key]: data
    };
    return data;
  }).catch((err) => {
    console.warn('[publicIntake] packet section load failed', key, err?.message || err);
    if (!isCurrent()) return null;
    packetSectionContexts.value = {
      ...(packetSectionContexts.value || {}),
      [key]: {
        sectionKey: key, locale, variant, html: null,
        lite: false,
        loadError: true
      }
    };
    return packetSectionContexts.value[key];
  }).finally(() => {
    packetSectionLoads.delete(requestKey);
  });
  packetSectionLoads.set(requestKey, pending);
  return pending;
};

const ensureDisclosureContext = async () => {
  const locale = intakeLocale.value;
  if (disclosureContext.value && disclosureContext.value.lite !== true && disclosureContext.value.locale === locale) {
    return disclosureContext.value;
  }
  disclosureContext.value = { locale, lite: true, providers: [], sections: [] };
  if (disclosureContextLoads.has(locale)) return disclosureContextLoads.get(locale);
  const pending = api.get(
    `/public-intake/${publicKey}/disclosure-context`,
    { params: { locale }, skipGlobalLoading: true }
  ).then(({ data }) => {
    if (intakeLocale.value !== locale) return data?.disclosureContext || null;
    disclosureContext.value = data?.disclosureContext || null;
    return disclosureContext.value;
  }).catch((err) => {
    console.warn('[publicIntake] disclosure context load failed', err?.message || err);
    return disclosureContext.value;
  }).finally(() => {
    disclosureContextLoads.delete(locale);
  });
  disclosureContextLoads.set(locale, pending);
  return pending;
};

watch(() => [intakeLocale.value, intakeForSelf.value], async () => {
  const type = String(currentFlowStep.value?.type || '');
  if (isPacketSectionStepType(type)) await ensurePacketSectionContext(PACKET_SECTION_STEP_TO_KEY[type]);
  if (isSmartDisclosure.value || ['smart_disclosure', 'disclosure'].includes(type)) await ensureDisclosureContext();
});

const hydrateHeavyIntakeAssets = async () => {
  const htmlTemplates = (templates.value || []).filter((t) => t?.template_type === 'html' && !t.html_content);
  const sectionKeys = Object.keys(packetSectionContexts.value || {});
  const needDisclosure = disclosureContext.value?.lite === true
    || (!disclosureContext.value && hasProgrammedDisclosureStep.value);
  await Promise.all([
    ...htmlTemplates.map((t) => ensureTemplateHtml(t)),
    ...sectionKeys.map((key) => ensurePacketSectionContext(key)),
    needDisclosure ? ensureDisclosureContext() : Promise.resolve()
  ]);
};

/**
 * Swap the current form to its linked English/Spanish counterpart.
 * We navigate to the other form's public URL (via router.replace so the
 * browser back button still works as users expect) and persist the user's
 * language choice for future visits via localStorage.
 */
const switchLinkedLanguage = async (target) => {
  const targetLang = String(target || '').toLowerCase().startsWith('es') ? 'es' : 'en';
  if (linkedLanguageSwitching.value) return;
  setPublicLocale(targetLang);

  // Published school masters: stay on this public URL and reload EN/ES content.
  if (usesSchoolMaster.value) {
    if (targetLang === inPageLocale.value && String(link.value?.master_language_code || '') === targetLang) {
      return;
    }
    userChoseLocale.value = true;
    inPageLocale.value = targetLang;
    try { localStorage.setItem('preferredFormLanguage', targetLang); } catch { /* ignore */ }
    linkedLanguageSwitching.value = true;
    try {
      // Keep the existing form and solved CAPTCHA mounted while replacing
      // published EN/ES content. A loading screen destroys Google's widget.
      await loadLink({ background: true });
    } finally {
      linkedLanguageSwitching.value = false;
    }
    return;
  }

  // In-page locale switch (document map and/or saved question labels — no separate form navigation).
  if (hasInPageSpanish.value || linkLooksLikeOfficeIntake(link.value)) {
    userChoseLocale.value = true;
    inPageLocale.value = targetLang;
    try { localStorage.setItem('preferredFormLanguage', targetLang); } catch { /* ignore */ }
    return;
  }

  // Legacy whole-form linked approach: navigate to the Spanish form URL.
  if (targetLang === currentFormLanguage.value) return;
  try {
    linkedLanguageSwitching.value = true;
    let destinationKey = null;
    if (targetLang === 'es') {
      destinationKey = link.value?.linked_es_form?.public_key || null;
      if (!destinationKey) {
        const resp = await api.get(`/public-intake/${publicKey}/linked-translation`);
        destinationKey = resp?.data?.link?.public_key || null;
      }
    } else {
      destinationKey = linkedLanguageEnglishPublicKey.value || null;
    }
    if (!destinationKey) {
      error.value = targetLang === 'es'
        ? 'A Spanish version of this form is not yet configured.'
        : 'Unable to switch back to English.';
      return;
    }
    try { localStorage.setItem('preferredFormLanguage', targetLang); } catch { /* ignore */ }
    try {
      if (targetLang === 'es' && publicKey) {
        localStorage.setItem(`intakeEnglishKey:${destinationKey}`, publicKey);
      }
    } catch { /* ignore */ }
    const currentPath = route.path || '';
    const base = currentPath.startsWith('/intake/')
      ? '/intake/'
      : currentPath.startsWith('/preferences-form/')
        ? '/preferences-form/'
        : currentPath.startsWith('/i/')
          ? '/i/'
          : '/intake/';
    await router.replace({ path: `${base}${destinationKey}`, query: { ...route.query, lang: targetLang } });
    window.location.reload();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Unable to switch language.';
  } finally {
    linkedLanguageSwitching.value = false;
  }
};

const clearRecaptchaScript = () => {
  document.querySelectorAll('script[data-recaptcha]').forEach((el) => el.remove());
  try {
    delete window.grecaptcha;
  } catch {
    window.grecaptcha = undefined;
  }
};

const waitForRecaptchaApi = async (mode = 'standard') => {
  for (let i = 0; i < 40; i++) {
    const hasModeApi = mode === 'enterprise'
      ? !!window.grecaptcha?.enterprise?.render
      : !!window.grecaptcha?.render;
    if (hasModeApi) {
      return window.grecaptcha;
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  return window.grecaptcha;
};

const loadRecaptchaScript = async (mode = 'standard', forceReload = false) => {
  if (!activeRecaptchaSiteKey.value) return Promise.resolve(null);
  if (forceReload) {
    clearRecaptchaScript();
  }
  const existing = document.querySelector('script[data-recaptcha]');
  const currentMode = existing?.getAttribute('data-recaptcha-mode');
  if (existing && currentMode && currentMode !== mode) {
    clearRecaptchaScript();
  }
  if (window.grecaptcha) {
    const hasModeApi = mode === 'enterprise'
      ? !!window.grecaptcha?.enterprise?.render
      : !!window.grecaptcha?.render;
    if (hasModeApi) return window.grecaptcha;
  }
  if (document.querySelector('script[data-recaptcha]')) {
    return new Promise((resolve) => {
      const current = document.querySelector('script[data-recaptcha]');
      current?.addEventListener?.('load', () => {
        waitForRecaptchaApi(mode).then(resolve);
      });
      waitForRecaptchaApi(mode).then(resolve);
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const languageParam = `&hl=${encodeURIComponent(recaptchaLanguageCode.value)}`;
    script.src = mode === 'enterprise'
      ? `https://www.google.com/recaptcha/enterprise.js?render=explicit${languageParam}`
      : `https://www.google.com/recaptcha/api.js?render=explicit${languageParam}`;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-recaptcha', 'true');
    script.setAttribute('data-recaptcha-mode', mode);
    script.onload = () => {
      waitForRecaptchaApi(mode).then(resolve);
    };
    script.onerror = () => reject(new Error('Failed to load captcha'));
    document.head.appendChild(script);
  });
};

const clearCaptchaState = () => {
  captchaToken.value = '';
  captchaError.value = '';
};

const captchaWidgetSelector = 'iframe, textarea[name="g-recaptcha-response"], .grecaptcha-badge';
const hasCurrentRecaptchaWidget = () => recaptchaWidgetId.value !== null
  && recaptchaRenderedContainer === recaptchaWidgetElStart.value
  && recaptchaRenderedContainer?.isConnected
  && recaptchaRenderedMount?.parentElement === recaptchaRenderedContainer
  && !!recaptchaRenderedMount?.querySelector(captchaWidgetSelector)
  && recaptchaRenderedMode === activeRecaptchaMode.value
  && recaptchaRenderedSiteKey === activeRecaptchaSiteKey.value;

const ensureRecaptchaWidget = async (mode = 'standard', forceReload = false) => {
  try {
    if (!recaptchaViewActive) return false;
    if (forceReload) {
      recaptchaWidgetId.value = null;
      clearCaptchaState();
    }
    const grecaptcha = await loadRecaptchaScript(mode, forceReload);
    const renderFn = mode === 'enterprise' ? grecaptcha?.enterprise?.render : grecaptcha?.render;
    if (!renderFn) return false;
    let el = recaptchaWidgetElStart.value;
    for (let i = 0; !el && recaptchaViewActive && i < 12; i++) {
      await nextTick();
      await new Promise((r) => setTimeout(r, 100 * (i + 1)));
      el = recaptchaWidgetElStart.value;
      if (!el) el = document.getElementById('recaptcha-widget-start');
    }
    if (!recaptchaViewActive) return false;
    if (!el) {
      console.warn('[recaptcha] widget container not ready');
      return false;
    }
    // reCAPTCHA won't render into zero-size containers; wait for visibility
    for (let i = 0; recaptchaViewActive && i < 25 && (!el.offsetParent || el.offsetWidth < 1); i++) {
      await new Promise((r) => setTimeout(r, 80));
      el = recaptchaWidgetElStart.value || document.getElementById('recaptcha-widget-start') || el;
    }
    if (!recaptchaViewActive || !el.isConnected) return false;
    if (!forceReload && hasCurrentRecaptchaWidget()) {
      return true;
    }
    const api = mode === 'enterprise' ? grecaptcha?.enterprise : grecaptcha;
    const readyFn = mode === 'enterprise' ? grecaptcha?.enterprise?.ready : grecaptcha?.ready;
    if (readyFn) {
      await new Promise((resolve) => readyFn(resolve));
    }
    if (!recaptchaViewActive || el !== recaptchaWidgetElStart.value || !el.isConnected) return false;
    // A language/layout update can replace the host while leaving its old
    // widget ID behind. Render into a new child so Google's old DOM registration
    // cannot make the replacement host appear verified or already rendered.
    if (recaptchaWidgetId.value !== null) {
      try { api.reset?.(recaptchaWidgetId.value); } catch { /* detached old widget */ }
    }
    recaptchaWidgetId.value = null;
    clearCaptchaState();
    const mount = document.createElement('div');
    el.replaceChildren(mount);
    recaptchaRenderedContainer = el;
    recaptchaRenderedMount = mount;
    recaptchaRenderedMode = mode;
    recaptchaRenderedSiteKey = activeRecaptchaSiteKey.value;
    const isCurrent = () => recaptchaViewActive && recaptchaRenderedMount === mount
      && recaptchaWidgetElStart.value === el && mount.isConnected;
    recaptchaWidgetId.value = api.render(mount, {
      sitekey: activeRecaptchaSiteKey.value,
      size: 'normal',
      theme: 'light',
      callback: (token) => {
        if (!isCurrent()) return;
        const t = String(token || '').trim();
        captchaToken.value = t;
        captchaError.value = '';
        captchaWidgetFailed.value = false;
      },
      'expired-callback': () => {
        if (!isCurrent()) return;
        captchaToken.value = '';
        captchaError.value = 'completeCaptchaToContinue';
      },
      'error-callback': () => {
        if (!isCurrent()) return;
        captchaToken.value = '';
        captchaError.value = 'captchaFailed';
      }
    });
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 100));
      if (!isCurrent()) return false;
      if (mount.querySelector(captchaWidgetSelector)) {
        return true;
      }
    }
    recaptchaWidgetId.value = null;
    return false;
  } catch (err) {
    console.warn('[recaptcha] widget init failed', err);
    return false;
  }
};

const resetRecaptchaWidget = async () => {
  clearCaptchaState();
  captchaWidgetFailed.value = false;
  try {
    const grecaptcha = await loadRecaptchaScript(activeRecaptchaMode.value);
    const api = activeRecaptchaMode.value === 'enterprise' ? grecaptcha?.enterprise : grecaptcha;
    if (api?.reset && recaptchaWidgetId.value !== null) {
      api.reset(recaptchaWidgetId.value);
    }
  } catch {
    // ignore
  }
};

const updateRecaptchaMode = async () => {
  if (!recaptchaViewActive || !recaptchaSiteKey.value || (step.value !== -1 && step.value !== WHO_FOR_STEP)) return;
  if (recaptchaInitPromise) {
    await recaptchaInitPromise;
    // A new host can arrive while the previous initialization is in flight.
    // Recheck it instead of treating that older promise as a successful render.
    if (!recaptchaViewActive || hasCurrentRecaptchaWidget()) return;
    return updateRecaptchaMode();
  }
  captchaWidgetFailed.value = false;
  showRecaptchaWidget.value = true;
  recaptchaInitPromise = (async () => {
    await nextTick();
    await nextTick();
    await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => setTimeout(r, 150));
    const renderTarget = recaptchaWidgetElStart.value;
    const rendered = await ensureRecaptchaWidget(activeRecaptchaMode.value);
    if (!rendered && recaptchaViewActive && recaptchaWidgetElStart.value === renderTarget) captchaWidgetFailed.value = true;
  })().catch((err) => {
    console.warn('[recaptcha] mode init failed', err);
    captchaWidgetFailed.value = true;
  }).finally(() => {
    recaptchaInitPromise = null;
  });
  await recaptchaInitPromise;
};

const maybeInitRecaptchaForCover = async () => {
  if (!recaptchaViewActive || loading.value) return;
  if (step.value !== -1 && step.value !== WHO_FOR_STEP) return;
  if (!showCaptchaGate.value) return;
  if (!activeRecaptchaSiteKey.value) return;
  await nextTick();
  await updateRecaptchaMode();
  // One guarded retry helps when script/container timing races on first page load.
  if (recaptchaViewActive && captchaWidgetFailed.value && recaptchaWidgetElStart.value?.isConnected) {
    await new Promise((r) => setTimeout(r, 180));
    const rendered = await ensureRecaptchaWidget(activeRecaptchaMode.value, true);
    captchaWidgetFailed.value = !rendered;
  }
};

function scrollIntakeViewportToTop() {
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const mains = document.querySelectorAll('.df-main, .df-main-body, .df-shell, .public-intake');
    mains.forEach((el) => {
      if (el && typeof el.scrollTo === 'function') el.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      else if (el) el.scrollTop = 0;
    });
  } catch {
    /* best-effort */
  }
}

watch(step, async (val, prev) => {
  if (prev !== undefined && prev !== val) {
    recaptchaWidgetId.value = null;
    clearCaptchaState();
    await nextTick();
    scrollIntakeViewportToTop();
  }
  if (isOfficeInDepthIntake.value && Number(val) > WHO_FOR_STEP && !officeQuestionnaireBgUrl.value) {
    const slug = String(referralAgencySlug.value || agencyInfo.value?.portal_url || agencyInfo.value?.slug || '').trim();
    officeQuestionnaireBgUrl.value = pickTenantBackgroundUrl(slug);
  }
  if ((val === -1 || val === WHO_FOR_STEP) && recaptchaSiteKey.value) {
    await nextTick();
    await updateRecaptchaMode();
  }
  if (val === 3 && canEditIntakeLegal.value) {
    await loadOfficePdfEmailTemplate();
  }
});

watch(
  () => [loading.value, step.value, showCaptchaGate.value, activeRecaptchaSiteKey.value, activeRecaptchaMode.value, recaptchaWidgetElStart.value, recaptchaLanguageCode.value],
  async ([isLoading, stepVal, showGate, siteKey]) => {
    if (isLoading) return;
    if (stepVal !== -1 && stepVal !== WHO_FOR_STEP) return;
    if (!showGate || !siteKey) return;
    if (recaptchaRenderedContainer && recaptchaRenderedContainer !== recaptchaWidgetElStart.value) {
      recaptchaWidgetId.value = null;
      clearCaptchaState();
    }
    await maybeInitRecaptchaForCover();
  },
  { flush: 'post' }
);

const packetInitials = (firstName, middleName, lastName) =>
  [firstName, middleName, lastName]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .map((part) => part[0].toUpperCase())
    .join('');

const deriveClientInitials = (firstName, lastName) => {
  const take3 = (value) => String(value || '').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase();
  const first = take3(firstName);
  const last = take3(lastName) || first;
  return `${first}${last}`.trim();
};

const buildClientPayloads = () =>
  clients.value.map((c, clientIndex) => {
    const rawFirst = String(c?.firstName || '').trim();
    const rawMiddle = String(c?.middleName || '').trim();
    const rawLast = String(c?.lastName || '').trim();
    const firstName = intakeForSelf.value ? String(guardianFirstName.value || '').trim() : rawFirst;
    const middleName = intakeForSelf.value ? String(guardianMiddleName.value || '').trim() : rawMiddle;
    const lastName = intakeForSelf.value ? String(guardianLastName.value || '').trim() : rawLast;
    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ');
    return {
      ...(isCoGuardianInvitee.value ? { clientId: c.clientId } : {}),
      firstName,
      middleName,
      lastName,
      fullName,
      // Persist first-3 + last-3 (e.g. FakFak). packetInitials stays for PDF filenames only.
      initials: deriveClientInitials(firstName, lastName) || packetInitials(firstName, middleName, lastName),
      dateOfBirth: String((isCoGuardianInvitee.value ? c?.dateOfBirth : null)
        || intakeResponses.clients?.[clientIndex]?.child_dob
        || intakeResponses.clients?.[clientIndex]?.client_dob
        || intakeResponses.clients?.[clientIndex]?.date_of_birth
        || c?.dateOfBirth || (clientIndex === 0 ? starterDob.value : '') || '').trim() || undefined,
      contactPhone: String(guardianPhone.value || '').trim() || undefined
    };
  });

function officePacketClients() {
  if (intakeForSelf.value) {
    const firstName = String(guardianFirstName.value || '').trim();
    const middleName = String(guardianMiddleName.value || '').trim();
    const lastName = String(guardianLastName.value || '').trim();
    return [{
      firstName,
      middleName,
      lastName,
      fullName: [firstName, middleName, lastName].filter(Boolean).join(' '),
      initials: packetInitials(firstName, middleName, lastName),
      dateOfBirth: String(starterDob.value || '').trim() || undefined,
      contactPhone: String(guardianPhone.value || '').trim() || undefined
    }];
  }
  const listed = buildClientPayloads().map((client, clientIndex) => ({ ...client, clientIndex })).filter((c) => c.firstName || c.lastName);
  return listed.length ? listed : officePacketClientsSelfFallback();
}

function officePacketClientsSelfFallback() {
  return [{
    firstName: String(guardianFirstName.value || '').trim(),
    middleName: String(guardianMiddleName.value || '').trim(),
    lastName: String(guardianLastName.value || '').trim(),
    fullName: `${guardianFirstName.value || ''} ${guardianLastName.value || ''}`.trim(),
    initials: packetInitials(guardianFirstName.value, guardianMiddleName.value, guardianLastName.value),
    dateOfBirth: String(starterDob.value || '').trim() || undefined
  }];
}

async function messageFromPdfError(err) {
  const data = err?.response?.data;
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text());
      return parsed?.error?.message || 'Unable to download PDF';
    } catch {
      return err?.response?.status === 503
        ? 'The branded PDF could not be created right now. Please try again.'
        : 'Unable to download PDF';
    }
  }
  return err?.response?.data?.error?.message || err?.message || 'Unable to download PDF';
}

async function downloadOfficeSummaryPdf() {
  officeSummaryError.value = '';
  const token = String(sessionToken.value || '').trim();
  const id = Number(submissionId.value || 0);
  if (!token || !id) {
    officeSummaryError.value = t('downloadSummaryUnavailable');
    return;
  }
  officeSummaryDownloading.value = true;
  try {
    const packets = officePacketClients();
    for (const packet of packets) {
      const resp = await api.post(
        `/public-intake/${publicKey}/${id}/summary-pdf`,
        {
          sessionToken: token,
          initials: packet.initials,
          dateOfBirth: packet.dateOfBirth,
          clientName: packet.fullName,
          guardian: {
            firstName: guardianFirstName.value,
            middleName: guardianMiddleName.value,
            lastName: guardianLastName.value,
            email: guardianEmail.value,
            phone: guardianPhone.value
          },
          clientIndex: packet.clientIndex ?? null,
          clients: [packet]
        },
        { responseType: 'blob', timeout: 120000, skipGlobalLoading: true }
      );
      const blob = resp.data instanceof Blob ? resp.data : new Blob([resp.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const tenant = String(agencyInfo.value?.official_name || agencyInfo.value?.name || agencyInfo.value?.portal_url || agencyInfo.value?.slug || 'intake').trim();
      const dob = String(packet.dateOfBirth || '').replace(/[^0-9]/g, '');
      anchor.href = url;
      anchor.download = isSmartSchoolRoi.value ? `release-of-information-${id}.pdf` : `${[tenant, packet.initials, dob].filter(Boolean).join('-').replace(/[^a-zA-Z0-9._-]+/g, '-')}.pdf`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  } catch (err) {
    officeSummaryError.value = await messageFromPdfError(err);
    // Keep download errors visible instead of opening a JSON error as a document.
  } finally {
    officeSummaryDownloading.value = false;
  }
}

const officePortalHref = computed(() =>
  buildPublicPortalLoginUrl(agencyInfo.value || {})
);

async function emailOfficeSummaryPdf() {
  officeEmailStatus.value = '';
  officeEmailSending.value = true;
  try {
    const token = String(sessionToken.value || '').trim();
    const id = Number(submissionId.value || 0);
    const packets = officePacketClients();
    for (const packet of packets) {
      await api.post(
        `/public-intake/${publicKey}/${id}/summary-pdf/email`,
        {
          sessionToken: token,
          email: String(officeCopyEmail.value || '').trim(),
          initials: packet.initials,
          dateOfBirth: packet.dateOfBirth,
          clientName: packet.fullName,
          guardian: {
            firstName: guardianFirstName.value,
            lastName: guardianLastName.value,
            email: guardianEmail.value,
            phone: guardianPhone.value
          },
          clientIndex: packet.clientIndex ?? null,
          clients: [packet]
        },
        { skipGlobalLoading: true }
      );
    }
    officeEmailStatus.value = t('phiDownloadNotice');
  } catch (err) {
    officeEmailStatus.value = await messageFromPdfError(err);
  } finally {
    officeEmailSending.value = false;
  }
}

async function maybeCreateOfficeCoGuardianInvite(finalizeData) {
  if (isCoGuardianInvitee.value) return;
  if (finalizeData?.coGuardianInvite) {
    coGuardianInviteResult.value = finalizeData.coGuardianInvite;
    return;
  }
}

const isLikelyDobKey = (key) => {
  const token = String(key || '').trim().toLowerCase();
  return token.includes('dob') || token.includes('birth');
};

const normalizeDateForRoiPrefill = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const calendarDate = raw.match(/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/);
  if (calendarDate) return calendarDate[1];
  const slashDate = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashDate) {
    const mm = String(slashDate[1]).padStart(2, '0');
    const dd = String(slashDate[2]).padStart(2, '0');
    return `${slashDate[3]}-${mm}-${dd}`;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const resolveClientDobForSmartRoi = () => {
  const direct = normalizeDateForRoiPrefill(boundClient.value?.date_of_birth || roiContext.value?.client?.dateOfBirth || '');
  if (direct) return direct;
  const sources = [
    intakeResponses.clients?.[0] || {},
    intakeResponses.submission || {},
    intakeResponses.guardian || {}
  ];
  for (const source of sources) {
    const entry = Object.entries(source || {}).find(([key, val]) => isLikelyDobKey(key) && String(val || '').trim());
    if (entry) return normalizeDateForRoiPrefill(entry[1]);
  }
  return '';
};

const embeddedSmartRoiPrefill = computed(() => {
  const firstClient = clients.value?.[0] || {};
  const signerFirst = String(guardianFirstName.value || '').trim();
  const signerLast = String(guardianLastName.value || '').trim();
  const clientFirst = intakeForSelf.value ? signerFirst : String(firstClient.firstName || '').trim();
  const clientLast = intakeForSelf.value ? signerLast : String(firstClient.lastName || '').trim();
  const fullName = `${clientFirst} ${clientLast}`.trim();
  const relationship = intakeForSelf.value === true
    ? 'Self'
    : String(guardianRelationship.value || '').trim();
  return {
    intakeForSelf: typeof intakeForSelf.value === 'boolean' ? intakeForSelf.value : null,
    clientFullName: fullName,
    clientDateOfBirth: resolveClientDobForSmartRoi(),
    signerFirstName: signerFirst,
    signerLastName: signerLast,
    signerEmail: String(guardianEmail.value || '').trim(),
    signerPhone: String(guardianPhone.value || '').trim(),
    signerRelationship: relationship
  };
});

const syncClientNamesToResponses = () => {
  if (!Array.isArray(intakeResponses.clients)) {
    intakeResponses.clients = [];
  }
  while (intakeResponses.clients.length < clients.value.length) {
    intakeResponses.clients.push({});
  }
  clients.value.forEach((client, idx) => {
    const response = intakeResponses.clients[idx] || {};
    if (usesSchoolChildDetails.value) syncSchoolChildIdentity(client, response, intakeSteps.value.flatMap(s => s.fields || []));
    const firstName = intakeForSelf.value
      ? String(guardianFirstName.value || '').trim()
      : String(client?.firstName || '').trim();
    const lastName = intakeForSelf.value
      ? String(guardianLastName.value || '').trim()
      : String(client?.lastName || '').trim();
    if (firstName && (!response.client_first || !String(response.client_first).trim())) {
      response.client_first = firstName;
    }
    if (lastName && (!response.client_last || !String(response.client_last).trim())) {
      response.client_last = lastName;
    }
    if (isCoachingIntakeLink(link.value) && intakeForSelf.value) {
      Object.assign(response, {first_name:firstName,last_name:lastName,email:guardianEmail.value,phone:guardianPhone.value});
    }
    intakeResponses.clients[idx] = response;
  });
};

const ensureSessionToken = async () => {
  return String(sessionToken.value || '').trim();
};

const submitConsent = async () => {
  if (isCoachingIntakeLink(link.value)) {
    const missing = visibleSubmissionFields.value.find(field => field.required && (field.type === 'checkbox'
      ? intakeResponses.submission[field.key] !== true
      : intakeResponses.submission[field.key] == null || String(intakeResponses.submission[field.key]).trim() === ''));
    if (missing) { stepError.value = `Please complete: ${txField(missing)}`; return; }
  }
  if (!validateSchoolChildDetails()) {
    error.value = intakeLocale.value === 'es' ? 'Complete los datos de cada niño.' : 'Please complete the highlighted details for each child.';
    await nextTick();
    document.querySelector('.school-child-details [aria-invalid=true], .school-child-details .df-field--error input')?.focus?.();
    return;
  }
  if (canBypassIntakeRequired.value) {
    consentErrors.guardianFirstName = '';
    consentErrors.guardianEmail = '';
    consentErrors.guardianLastName = '';
    consentErrors.guardianPhone = '';
    consentErrors.clientFirstName = '';
    consentErrors.clientLastName = '';
    consentErrors.organizationId = '';
    error.value = '';
    stepError.value = '';
  } else {
  consentErrors.guardianFirstName = guardianFirstName.value.trim() ? '' : t('required');
  consentErrors.guardianEmail = !guardianEmail.value.trim() ? t('required') : isValidEmailAddress(guardianEmail.value) ? '' : tx('Please enter a valid email address.');
  consentErrors.guardianLastName = !guardianLastName.value.trim() ? t('required') : '';
  consentErrors.guardianPhone = !guardianPhone.value.trim() ? (isCoachingIntakeLink(link.value) ? '' : t('required')) : isValidUsPhone(guardianPhone.value) ? '' : tx('Please enter a real 10-digit phone number.');
  const clientFirst = intakeForSelf.value ? guardianFirstName.value : clients.value?.[0]?.firstName;
  const clientLast = intakeForSelf.value ? guardianLastName.value : clients.value?.[0]?.lastName;
  const clientNamesLater = step.value === WHO_FOR_STEP && intakeForSelf.value === false && !isOfficeInDepthIntake.value;
  consentErrors.clientFirstName = (isJobApplication.value || isClientBound.value || clientNamesLater) ? '' : (String(clientFirst || '').trim() ? '' : t('required'));
  consentErrors.clientLastName = (isJobApplication.value || isClientBound.value || clientNamesLater) ? '' : (String(clientLast || '').trim() ? '' : t('required'));
  consentErrors.organizationId =
    requiresOrganizationId.value && !String(organizationId.value || '').trim()
      ? t('required')
      : '';

  if (
    consentErrors.guardianFirstName
    || consentErrors.guardianEmail
    || consentErrors.guardianLastName
    || consentErrors.guardianPhone
    || consentErrors.clientFirstName
    || consentErrors.clientLastName
    || consentErrors.organizationId
    || !otherGuardianContactOk()
  ) {
    const ogOnly = !otherGuardianContactOk()
      && !consentErrors.guardianFirstName
      && !consentErrors.guardianEmail
      && !consentErrors.guardianLastName
      && !consentErrors.guardianPhone
      && !consentErrors.clientFirstName
      && !consentErrors.clientLastName
      && !consentErrors.organizationId;
    if (ogOnly) {
      error.value = '';
      stepError.value = otherGuardianBlockReason();
    } else {
    error.value = otherGuardianBlockReason()
      || (consentErrors.organizationId
        ? t('organizationRequired')
        : (
          formTypeKey.value === 'job_application'
            ? t('applicantRequired')
            : formTypeKey.value === 'medical_records_request'
              ? t('requesterRequired')
              : formTypeKey.value === 'smart_registration'
                ? t('registrantRequired')
                : t('guardianRequired')
        ));
    stepError.value = '';
    }
    await nextTick();
    const firstMissingId = consentErrors.guardianFirstName
      ? 'guardianFirstName'
      : consentErrors.guardianEmail
        ? 'guardianEmail'
        : consentErrors.guardianLastName
          ? 'guardianLastName'
          : consentErrors.guardianPhone
            ? 'guardianPhone'
          : consentErrors.clientFirstName
            ? (intakeForSelf.value ? 'guardianFirstName' : 'clientFirstName_0')
            : consentErrors.clientLastName
              ? (intakeForSelf.value ? 'guardianLastName' : 'clientLastName_0')
              : consentErrors.organizationId
                ? 'organizationId'
                : (!otherGuardianContactOk() ? 'other-guardian-fields' : null);
    if (firstMissingId) {
      scrollIntakeViewportToTop();
      await nextTick();
      const page = document.querySelector('.public-intake .step')
        || document.querySelector('.intake-card')
        || document.querySelector('.df-main-body');
      if (page?.scrollIntoView) page.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const el = document.getElementById(firstMissingId);
      if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (el?.querySelector) {
        const focusable = el.querySelector('select, input, textarea, button');
        if (focusable?.focus) focusable.focus();
      } else if (el?.focus) el.focus();
    }
    return;
  }
  }
  // Selecting multiple children is not agreement to share signatures.
  if ((!serviceSubject.value || serviceSubject.value === 'dependent') && !intakeForSelf.value && !isClientBound.value && multiClientPlanChoice.value === 'multiple'
    && !multiClientConsentAccepted.value && !multiClientConsentDeclined.value) {
    multiClientConsentDialogOpen.value = true;
    stepError.value = t('confirmSignatureReuse');
    await nextTick();
    document.querySelector('.intake-start-consent, .multi-client-plan-block')?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    return;
  }

  if (showSpanishClarificationBlock.value) {
    ensureSpanishClarificationShape();
    const missingKey = firstMissingSpanishClarificationField(intakeResponses.submission.spanishClarification);
    if (missingKey) {
      spanishClarificationMissingKey.value = missingKey;
      stepError.value = 'Por favor complete todas las preguntas de aclaración de idioma.';
      error.value = '';
      await nextTick();
      const el = document.querySelector(`[data-spanish-clarification-key="${CSS.escape(missingKey)}"]`);
      if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    spanishClarificationMissingKey.value = '';
  }

  try {
    consentLoading.value = true;
    error.value = '';
    stepError.value = '';
    syncClientNamesToResponses();
    await restoreEntryOpeningPreference();
    ensureRegistrationMaps();
    if (organizationId.value) {
      intakeResponses.submission.organizationId = Number(organizationId.value) || organizationId.value;
    }
    if (isJobApplication.value) {
      intakeResponses.submission.fluentLanguages = String(fluentLanguagesInput.value || '')
        .split(',')
        .map((v) => String(v || '').trim())
        .filter(Boolean)
        .slice(0, 30);
    }
    const clientPayloads = buildClientPayloads();
    const guardianPayload = {
      firstName: guardianFirstName.value,
      lastName: guardianLastName.value,
      email: guardianEmail.value,
      phone: guardianPhone.value,
      relationship: intakeForSelf.value ? 'Self' : guardianRelationship.value,
      ...otherGuardianFieldBag()
    };
    const payload = {
      providerHoldToken: providerHoldToken.value,
      sessionToken: sessionToken.value || null,
      coGuardianToken: String(route.query.coGuardian || '').trim() || null,
      signerName: `${guardianFirstName.value} ${guardianLastName.value}`.trim(),
      signerInitials: clientPayloads?.[0]?.initials || null,
      signerEmail: guardianEmail.value,
      signerPhone: guardianPhone.value,
      intakeData: {
        responses: intakeResponses || {},
        clients: clientPayloads || [],
        intakeForSelf: intakeForSelf.value,
        guardian: guardianPayload,
        approval: approvalContext.value || null,
        smartSchoolRoi: embeddedSmartSchoolRoi.value || null,
        smartDisclosure: embeddedSmartDisclosure.value || null
      }
    };
    if (isOfficeInDepthIntake.value) {
      payload.organizationId = organizationId.value || link.value?.organization_id || null;
      payload.clients = clientPayloads;
      payload.guardian = guardianPayload;
    }
    const resp = await api.post(`/public-intake/${publicKey}/consent`, payload);
    submissionId.value = resp.data?.submission?.id || null;
    await uploadOtherGuardianCourtFiles();
    if (resp.data?.clientMatch && typeof resp.data.clientMatch === 'object') {
      Object.assign(intakeResponses.submission, resp.data.clientMatch);
    }
    step.value = 2;
  } catch (e) {
    stepError.value = e.response?.data?.error?.message || t('failedToCaptureConsent');
  } finally {
    consentLoading.value = false;
  }
};

const onSigned = (dataUrl) => {
  const value = typeof dataUrl === 'string' ? dataUrl : dataUrl?.dataUrl || '';
  if (!value) {
    signatureData.value = '';
    return;
  }
  signatureData.value = value;
  lastSignatureData.value = value;
  forceDocResign.value = false;
  showSavedSigPrompt.value = false;
  signatureBlockFlash.value = false;
};

const documentConsentCards = computed(() => {
  const steps = (flowSteps.value || []).filter((s) => s?.type === 'document' && s?.template);
  return steps.map((s, i) => ({
    id: s.template.id,
    title: s.template.name || s.label || `Document ${i + 1}`,
    description: s.template.description || 'Review this document, then sign below when ready.',
    icon: s.template.document_action_type === 'signature' ? '✍️' : '📄'
  }));
});

function jumpToDocumentById(docId) {
  const idx = (flowSteps.value || []).findIndex(
    (s) => s?.type === 'document' && Number(s?.template?.id) === Number(docId)
  );
  if (idx >= 0) {
    currentFlowIndex.value = idx;
    syncDocIndexFromFlow();
    stepError.value = '';
  }
}

const onUseSavedSignatureClick = () => {
  if (!canProceed.value) {
    stepError.value = t('reviewAllPagesBeforeSigning');
    return;
  }
  if (lastSignatureData.value) {
    signatureData.value = lastSignatureData.value;
    forceDocResign.value = false;
    stepError.value = '';
  }
};

const applyPromptedSavedSignature = () => {
  if (lastSignatureData.value) {
    signatureData.value = lastSignatureData.value;
    stepError.value = '';
  }
  showSavedSigPrompt.value = false;
};

const skipToSignaturePage = () => {
  const page = signaturePageNumber.value || reviewTotalPages.value;
  if (!page) return;
  if (pdfPreviewRef.value?.goToPage) {
    pdfPreviewRef.value.goToPage(page);
  }
};

const completeCurrentDocument = async () => {
  try {
    submitLoading.value = true;
    error.value = '';
    stepError.value = '';
    if (currentDocumentUnavailable.value) {
      stepError.value = t('documentUnavailableBody');
      return;
    }
    if (currentDoc.value.template_type === 'pdf' && !canProceed.value) {
      pageNotice.value = t('reviewAllPagesSkip');
      if (pageNoticeTimer) clearTimeout(pageNoticeTimer);
      pageNoticeTimer = setTimeout(() => {
        pageNotice.value = '';
      }, 2500);
      navPulse.value = true;
      if (navPulseTimer) clearTimeout(navPulseTimer);
      navPulseTimer = setTimeout(() => { navPulse.value = false; }, 2600);
      return;
    }
    if (currentDoc.value.document_action_type === 'signature' && !signatureData.value) {
      if (lastSignatureData.value) {
        // Continuing is not a signature application. Ask for the explicit
        // Apply action, including after a corrected signer invalidates consent.
        showSavedSigPrompt.value = true;
        stepError.value = t('signatureRequired');
        return;
      } else {
        stepError.value = t('signatureRequired');
        signatureBlockFlash.value = true;
        import('vue').then(({ nextTick }) => {
          nextTick(() => {
            signatureBlockRef.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          });
        });
        setTimeout(() => { signatureBlockFlash.value = false; }, 2600);
        return;
      }
    }

    const missingFields = displayedFieldDefinitions.value.filter((f) => {
      if (!f.required) return false;
      if (f.type === 'date' && f.autoToday) return false;
      if (f.type === 'checkbox') {
        return currentFieldValues.value[f.id] !== true;
      }
      if (f.type === 'select' || f.type === 'radio') {
        const options = Array.isArray(f.options) ? f.options : [];
        const optionValues = options.map((opt) => String(opt.value ?? opt.label ?? '')).filter(Boolean);
        const selected = currentFieldValues.value[f.id];
        return !selected || (optionValues.length > 0 && !optionValues.includes(String(selected)));
      }
      const val = currentFieldValues.value[f.id];
      return val === null || val === undefined || String(val).trim() === '';
    });
    if (missingFields.length > 0 && !canBypassIntakeRequired.value) {
      stepError.value = t('completeRequiredFields');
      await nextTick();
      focusNextField();
      return;
    }

    // Save corrected contact details before capturing this new signature.
    await saveServerProgress({ required: true });
    const resp = await api.post(
      `/public-intake/${publicKey}/${submissionId.value}/document/${currentDoc.value.id}/sign`,
      {
        signatureData: signatureData.value || '',
        fieldValues: currentFieldValues.value || {},
        sharedSigningChildren: isSharedFamilySigningStep.value ? sharedSigningRoster.value : null
      }
    );

    docStatus[currentDoc.value.id] = true;
    if (isSharedFamilySigningStep.value) documentSigningRoster.value = sharedSigningRoster.value;
    signatureData.value = '';

    await nextFlowStep();
  } catch (e) {
    stepError.value = e.response?.data?.error?.message || t('completeRequiredFields');
  } finally {
    submitLoading.value = false;
  }
};

const missingQuestionFields = computed(() => visibleQuestionFields.value.filter(field => missingRequiredQuestionKeys.value.includes(field.key)));
function focusQuestionField(key) {
  const container = Array.from(document.querySelectorAll('[data-question-key]')).find(element => element.dataset.questionKey === key);
  container?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  container?.querySelector('input, textarea, select')?.focus();
}

const isQuestionFieldMissing = (field) => {
  if (!field || !field.required || field.type === 'info') return false;
  const key = String(field.key || '').trim();
  if (!key) return false;
  return missingRequiredQuestionKeys.value.includes(key);
};

const isQuestionValueMissing = (field) => {
  if (!field || !field.required || field.type === 'info') return false;
  const val = questionValues.value[field.key];
  if (isCheckboxGroupField(field)) return !Array.isArray(val) || val.length === 0;
  if (field.type === 'checkbox') return val !== true && val !== 'yes';
  return val === null || val === undefined || String(val).trim() === '';
};

const isQuestionFieldSoftSkip = (field) => {
  const key = String(field?.key || '').trim();
  return !!key && skipConfirmKeys.value.includes(key);
};

function isBlankQuestionLikeValue(field, valuesBag) {
  if (!field || field.type === 'info') return true;
  const val = valuesBag?.[field.key];
  if (isCheckboxGroupField(field)) return !Array.isArray(val) || val.length === 0;
  if (field.type === 'checkbox') return val !== true && val !== 'yes';
  return val === null || val === undefined || String(val).trim() === '';
}

function officeOptionalFieldsAllBlank(fields, valuesBag) {
  const list = (fields || []).filter((f) => f && f.type !== 'info' && !f.sexPlus);
  const optional = list.filter((f) => !isOfficeRequiredQuestionField(f));
  if (!optional.length) return false;
  return optional.every((f) => isBlankQuestionLikeValue(f, valuesBag));
}

function isOfficeQuestionnaireStep(step) {
  if (!step) return false;
  const type = String(step.type || '').toLowerCase();
  const id = String(step.id || step.sourceId || '').toLowerCase();
  const label = String(step.label || '').toLowerCase();
  if (type === 'clinical_questions') return true;
  return type === 'questions' && (id.includes('questionnaire') || label.includes('questionnaire'));
}

function officeStepHasEssentialFields(step) {
  const fields = Array.isArray(step?.fields) ? step.fields : [];
  return fields.some(
    (f) => f && f.type !== 'info' && isOfficeRequiredQuestionField(f)
  );
}

function isOfficeSafetyStep(step) {
  const blob = `${step?.id || ''} ${step?.sourceId || ''} ${step?.label || ''}`.toLowerCase();
  return blob.includes('safety') || blob.includes('seguridad');
}

function isOfficeEssentialFlowStep(step) {
  if (!step) return false;
  if (isOfficeSafetyStep(step)) return true;
  if (isBridgeEnrollment.value && ['learning-enrollment', 'learning_supporting_documents', 'tutoring_services_agreement'].includes(step.sourceId || step.id)) return true;
  const type = String(step.type || '').toLowerCase();
  if (
    [
      'document',
      'school_roi',
      'smart_disclosure',
      'disclosure',
      'packet_informed_group_consent',
      'packet_policy_services',
      'packet_hipaa_notice',
      'registration',
      'package_selection',
      'insurance_info',
      'payment_collection',
      'communications',
      'reminder_contacts',
      'provider_match',
      'demographics',
      'child_review',
      'family_roster'
    ].includes(type)
  ) {
    return true;
  }
  if (type === 'questions' || type === 'clinical_questions') {
    return officeStepHasEssentialFields(step);
  }
  return false;
}

function maybeOpenOfficeSkipSplash(kind) {
  if (!isOfficeInDepthIntake.value) return false;
  if (officeEssentialOnlyMode.value) return false;
  if (officeSkipSplashOffered.value) return false;
  officeSkipSplashPendingKind.value = kind;
  officeSkipSplashOpen.value = true;
  officeSkipSplashOffered.value = true;
  stepError.value = '';
  return true;
}

async function proceedOfficeQuestionStepAfterSplash(advance = true) {
  skipConfirmActive.value = false;
  skipConfirmKeys.value = [];
  missingRequiredQuestionKeys.value = [];
  stepError.value = '';
  const stepId = String(currentFlowStep.value?.sourceId || currentFlowStep.value?.id || '');
  if (stepId === 'counseling_self_about_you') {
    const sub = intakeResponses.submission || {};
    if (sub.legal_first_name) guardianFirstName.value = sub.legal_first_name;
    if (sub.legal_last_name) guardianLastName.value = sub.legal_last_name;
    if (sub.email_address) guardianEmail.value = sub.email_address;
    if (sub.phone_number) guardianPhone.value = sub.phone_number;
  }
  if (stepId === 'counseling_dep_about_you') {
    const g = intakeResponses.guardian || {};
    if (g.guardian_legal_first) guardianFirstName.value = g.guardian_legal_first;
    if (g.guardian_legal_last) guardianLastName.value = g.guardian_legal_last;
    if (g.guardian_email) guardianEmail.value = g.guardian_email;
    if (g.guardian_phone) guardianPhone.value = g.guardian_phone;
    if (g.guardian_relationship_to_child) guardianRelationship.value = g.guardian_relationship_to_child;
  }
  const childIdx = currentFlowStep.value?.clientIndex;
  if (Number.isInteger(childIdx)) {
    const bag = intakeResponses.clients[childIdx] || {};
    if (stepId === 'counseling_dep_about_child') {
      if (!clients.value[childIdx]) clients.value[childIdx] = emptyOfficeClient();
      const first = String(bag.child_preferred_name || bag.child_legal_first || '').trim();
      const last = String(bag.child_legal_last || '').trim();
      if (first) clients.value[childIdx].firstName = first;
      if (last) clients.value[childIdx].lastName = last;
    }
    if (bag.trauma_discuss_privately === 'yes') {
      bag.flagDiscussPrivately = true;
      bag.clinicalPrivateDiscussion = 'Discuss privately during intake appointment.';
    }
    if (bag.discuss_privately === 'yes') {
      bag.flagGuardianPrivateDiscussion = true;
      bag.guardianPrivateDiscussion = 'Guardian requests private discussion.';
    }
    bag.clinicalSafetyAlert = isClinicalSafetyPositive(interviewShowIfValues.value);
  }
  stampClinicalReviewOnSubmission();
  if (advance) await nextFlowStep();
}

async function proceedOfficeClinicalStepAfterSplash(advance = true) {
  skipConfirmActive.value = false;
  skipConfirmKeys.value = [];
  if (!Number.isInteger(currentFlowStep.value?.clientIndex)) {
    intakeResponses.submission.clinicalResponses = { ...clinicalResponses };
  }
  stampClinicalReviewOnSubmission();
  stepError.value = '';
  await nextTick();
  if (advance) await nextFlowStep();
}

const onOfficeSkipNow = async () => {
  const previousSteps = [...flowSteps.value];
  const previousId = String(currentFlowStep.value?.id || '');
  const kind = officeSkipSplashPendingKind.value;
  if (kind === 'clinical') await proceedOfficeClinicalStepAfterSplash(false);
  else await proceedOfficeQuestionStepAfterSplash(false);
  officeEssentialOnlyMode.value = true;
  intakeResponses.submission.officeEssentialOnly = true;
  officeSkipSplashOpen.value = false;
  officeSkipSplashPendingKind.value = '';
  const retained = flowSteps.value.findIndex(flow => flow.id === previousId);
  const currentRequiresAnswer = retained >= 0 && flowSteps.value[retained].fields?.some(field => ['main_reason_for_therapy', 'main_reason_and_concerns', 'feel_physically_safe', 'safety_immediate_danger'].includes(field.key));
  const nextIndex = currentRequiresAnswer ? retained : nextRetainedOfficeStepIndex(previousSteps, previousId, flowSteps.value);
  currentFlowIndex.value = nextIndex < 0 ? Math.max(0, flowSteps.value.length - 1) : nextIndex;
  // Rebase sidebar reachability as well as the current page after filtering.
  maxReachedProgressIndex.value = dfProgressIndex.value;
  await nextTick();
  await saveServerProgress();
  if (nextIndex < 0) await nextFlowStep();
};

const onOfficeSkipContinueNormal = async () => {
  officeSkipSplashOpen.value = false;
  const kind = officeSkipSplashPendingKind.value;
  officeSkipSplashPendingKind.value = '';
  if (kind === 'clinical') await proceedOfficeClinicalStepAfterSplash();
  else await proceedOfficeQuestionStepAfterSplash();
};

const completeQuestionStep = async () => {
  if ((currentFlowStep.value?.sourceId || currentFlowStep.value?.id) === 'learning-enrollment' && !String(learningForCurrentClient.value?.grade || '').trim()) {
    stepError.value = intakeLocale.value === 'es' ? 'Seleccione el grado actual del estudiante.' : 'Choose the learner’s current grade.';
    return;
  }
  if (isOfficeInDepthIntake.value) {
    const missingHard = canBypassIntakeRequired.value
      ? []
      : visibleQuestionFields.value.filter(
        (f) =>
          !f.sexPlus
          && isOfficeRequiredQuestionField(f)
          && isBlankQuestionLikeValue(f, questionValues.value)
      );
    if (missingHard.length) {
      skipConfirmActive.value = false;
      skipConfirmKeys.value = [];
      missingRequiredQuestionKeys.value = missingHard.map((f) => String(f.key || '').trim()).filter(Boolean);
      stepError.value = t('completeRequiredFields');
      await nextTick();
      const firstKey = missingHard[0]?.key;
      if (firstKey) {
        const container = document.querySelector(`[data-question-key="${CSS.escape(firstKey)}"]`);
        if (container?.scrollIntoView) container.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const focusTarget = container?.querySelector('input, textarea, select, [tabindex], button');
        if (focusTarget?.focus) focusTarget.focus();
      }
      return;
    }
    if (
      officeOptionalFieldsAllBlank(visibleQuestionFields.value, questionValues.value)
      && maybeOpenOfficeSkipSplash('questions')
    ) {
      return;
    }
    await proceedOfficeQuestionStepAfterSplash();
    return;
  }

  const missing = canBypassIntakeRequired.value
    ? []
    : visibleQuestionFields.value.filter((f) => isQuestionValueMissing(f) && !f.sexPlus);
  const hard = missing.filter((f) => isContactOrDemographicField(f));
  const soft = missing.filter((f) => !isContactOrDemographicField(f));
  if (hard.length) {
    skipConfirmActive.value = false;
    skipConfirmKeys.value = [];
    missingRequiredQuestionKeys.value = hard.map((f) => String(f.key || '').trim()).filter(Boolean);
    stepError.value = t('completeRequiredFields');
    await nextTick();
    const firstKey = hard[0]?.key;
    if (firstKey) {
      const container = document.querySelector(`[data-question-key="${CSS.escape(firstKey)}"]`);
      if (container?.scrollIntoView) container.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusTarget = container?.querySelector('input, textarea, select, [tabindex], button');
      if (focusTarget?.focus) focusTarget.focus();
    }
    return;
  }
  if (soft.length && !skipConfirmActive.value) {
    skipConfirmActive.value = true;
    skipConfirmKeys.value = soft.map((f) => String(f.key || '').trim()).filter(Boolean);
    stepError.value = t('skipEmptyConfirm');
    await nextTick();
    const firstKey = soft[0]?.key;
    if (firstKey) {
      const container = document.querySelector(`[data-question-key="${CSS.escape(firstKey)}"]`);
      if (container?.scrollIntoView) container.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return;
  }
  await proceedOfficeQuestionStepAfterSplash();
};

const completeRegistrationStep = async () => {
  const stepMeta = currentFlowStep.value;
  if (!stepMeta || stepMeta.type !== 'registration') return;
  const rules = getCurrentRegistrationRules();
  const selectedIds = getRegistrationSelectionIds(stepMeta.id);
  // If the admin hasn't configured any options for this registration step
  // (or the catalog returned nothing relevant for this guardian), treat
  // Continue as "there's nothing to pick here, move on" rather than
  // dead-ending the parent on "Please select at least one option."
  const availableOptions = Array.isArray(currentRegistrationOptions.value)
    ? currentRegistrationOptions.value.length
    : 0;
  if (availableOptions === 0 && selectedIds.length === 0) {
    stepError.value = '';
    await nextFlowStep();
    return;
  }
  if (selectedIds.length < rules.minSelections) {
    stepError.value = rules.minSelections > 1
      ? `Please select at least ${rules.minSelections} options.`
      : 'Please select at least one option.';
    return;
  }
  if (rules.maxSelections && selectedIds.length > rules.maxSelections) {
    stepError.value = `Please select no more than ${rules.maxSelections} options.`;
    return;
  }
  ensureRegistrationMaps();
  const byId = new Map(currentRegistrationOptions.value.map((opt) => [String(opt.id), opt]));
  const selected = selectedIds
    .map((id) => byId.get(String(id)))
    .filter(Boolean)
    .map((opt) => ({
      stepId: String(stepMeta.id || ''),
      optionId: String(opt.id),
      label: opt.label,
      description: opt.description || '',
      entityType: opt.entityType || 'manual',
      entityId: opt.entityId || null,
      videoJoinUrl: opt.videoJoinUrl || String(stepMeta.defaultVideoUrl || '').trim() || null,
      providerUserIds: String(opt.providerUserIdsCsv || stepMeta.providerUserIdsCsv || '')
        .split(',')
        .map((v) => Number(String(v || '').trim()))
        .filter((n) => Number.isFinite(n) && n > 0),
      selfPay: {
        enabled: !!stepMeta?.selfPay?.enabled,
        paymentProvider: 'quickbooks',
        costDollars: Number(opt.costDollars || stepMeta?.selfPay?.costDollars || 0) || 0,
        paymentLinkUrl: String(opt.paymentLinkUrl || stepMeta?.selfPay?.paymentLinkUrl || '').trim() || null
      },
      scheduleBlocks: (Array.isArray(opt.scheduleBlocks) && opt.scheduleBlocks.length
        ? opt.scheduleBlocks
        : (Array.isArray(stepMeta.scheduleBlocks) ? stepMeta.scheduleBlocks : []))
        .map((sb) => ({
          id: String(sb?.id || ''),
          label: String(sb?.label || ''),
          startDate: String(sb?.startDate || ''),
          endDate: String(sb?.endDate || ''),
          startTime: String(sb?.startTime || ''),
          endTime: String(sb?.endTime || ''),
          sequenceDays: Math.max(1, Number(sb?.sequenceDays || 1) || 1)
        })),
      frequencyLabel: String(opt.frequencyLabel || '').trim() || null,
      termsSummary: String(opt.termsSummary || '').trim() || null,
      participant: {
        mode: String(stepMeta.participantMode || 'any'),
        alreadyInSystem: false,
        lookupField: String(stepMeta.existingLookupField || 'email'),
        lookupValue: ''
      },
      medicaidEligible: !!opt.medicaidEligible,
      cashEligible: !!opt.cashEligible,
      selectedAt: new Date().toISOString()
    }));
  intakeResponses.submission.registrationSelectionsByStep[String(stepMeta.id || '')] = selected;
  intakeResponses.submission.registrationSelections = Object.values(
    intakeResponses.submission.registrationSelectionsByStep
  ).flat();
  stepError.value = '';
  await nextFlowStep();
};

const completeGuardianWaiverStep = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'guardian_waiver') return;
  ensureGuardianWaiverIntakeShape();
  const keys = guardianWaiverValidationKeys.value;
  const savedSig = String(lastSignatureData.value || '').trim();
  const gw = intakeResponses.submission.guardianWaiverIntake;
  if (!gw?.clients?.length) {
    stepError.value = tx('Missing waiver data. Please refresh and try again.');
    return;
  }

  clearGuardianWaiverErrors();
  const localizeWaiverMsg = (message, label) => {
    if (typeof message !== 'string') return message;
    if (message.includes('{label}')) return txFmt(message, { label });
    return tx(message);
  };
  // Collect ALL problems up front so each offending card gets a red banner
  // + the specific missing field gets highlighted, instead of just the first
  // one bubbling up to the page-level error.
  let firstErrorRef = null;
  let firstErrorMessage = '';
  const recordError = (cIdx, sectionKey, message, extra) => {
    const label = guardianWaiverClientLabels.value[cIdx] || `${tx('Child')} ${cIdx + 1}`;
    const localized = localizeWaiverMsg(message, label);
    if (!guardianWaiverErrors[cIdx]) guardianWaiverErrors[cIdx] = {};
    guardianWaiverErrors[cIdx][sectionKey] = extra !== undefined ? extra : localized;
    if (!firstErrorRef) {
      firstErrorRef = { cIdx, sectionKey };
      firstErrorMessage = localized;
    }
  };

  // Real US-style phone validation. The previous validator only required a
  // non-empty string, which is how "78899902" (8 digits) made it through.
  const isRealPhone = (v) => {
    const d = String(v ?? '').replace(/\D+/g, '');
    return d.length === 10 || (d.length === 11 && d.startsWith('1'));
  };

  for (let i = 0; i < gw.clients.length; i += 1) {
    const label = guardianWaiverClientLabels.value[i] || `Child ${i + 1}`;
    for (const key of keys) {
      const sec = gw.clients[i].sections?.[key];
      if ((key === 'pickup_authorization' || key === 'walk_home_authorization')
          && isOptionalGuardianWaiverSectionSkipped(key, sec?.payload)) {
        continue;
      }
      if (key === 'pickup_authorization') {
        const puPayload = sec?.payload || {};
        const puRows = Array.isArray(puPayload.authorizedPickups) ? puPayload.authorizedPickups : [];
        const badPhoneRow = puRows.find((row) => {
          const hasAny = hasAnyFilledText([row?.name, row?.relationship, row?.phone]);
          if (!hasAny) return false;
          return !isRealPhone(row?.phone);
        });
        if (badPhoneRow) {
          recordError(
            i,
            key,
            'Please enter a real 10-digit phone number for every pickup contact you list for {label} (we\'ll need to call them at check-out time).'
          );
          continue;
        }
      }
      if (key === 'walk_home_authorization') {
        const whPayload = sec?.payload || {};
        if (whPayload.allowedToWalkHome === true) {
          const fieldErrors = {};
          if (!String(whPayload.allowedWindow || '').trim()) {
            fieldErrors.allowedWindow = 'Required — describe when your child is approved to walk home.';
          }
          if (whPayload.attestation !== true) {
            fieldErrors.attestation = 'Please check the attestation box to confirm you authorize this.';
          }
          if (Object.keys(fieldErrors).length) {
            recordError(
              i,
              key,
              'Please complete the walk-home authorization details for {label}, or change your selection to "I do NOT authorize."',
              fieldErrors
            );
            continue;
          }
        }
      }
      if (key === 'emergency_contacts') {
        const ecPayload = sec?.payload || {};
        if (ecPayload.declineEmergencyContacts === true) continue;
        const ecRows = Array.isArray(ecPayload.contacts) ? ecPayload.contacts : [];
        if (!ecRows.some((row) => hasAnyFilledText([row?.name, row?.relationship, row?.phone]))) {
          recordError(
            i,
            key,
            'Please add at least one emergency contact for {label}, or check "I do not want to list emergency contacts at this time."'
          );
          emergencyPulse.value = true;
          if (emergencyPulseTimer) clearTimeout(emergencyPulseTimer);
          emergencyPulseTimer = setTimeout(() => { emergencyPulse.value = false; }, 2600);
          continue;
        }
        const touchedWithoutPhone = ecRows.find((row) => {
          const name = String(row?.name ?? '').trim();
          const rel = String(row?.relationship ?? '').trim();
          const phone = String(row?.phone ?? '').trim();
          return (name || rel) && !phone;
        });
        if (touchedWithoutPhone) {
          recordError(
            i,
            key,
            'Phone number is required for each emergency contact you list for {label}.'
          );
          emergencyPulse.value = true;
          if (emergencyPulseTimer) clearTimeout(emergencyPulseTimer);
          emergencyPulseTimer = setTimeout(() => { emergencyPulse.value = false; }, 2600);
          continue;
        }
        const badPhoneRow = ecRows.find((row) => {
          const hasAny = hasAnyFilledText([row?.name, row?.relationship, row?.phone]);
          if (!hasAny) return false;
          return !isRealPhone(row?.phone);
        });
        if (badPhoneRow) {
          recordError(
            i,
            key,
            `Please enter a real 10-digit phone number for every emergency contact you list for ${label} — we have to be able to actually reach them.`
          );
          emergencyPulse.value = true;
          if (emergencyPulseTimer) clearTimeout(emergencyPulseTimer);
          emergencyPulseTimer = setTimeout(() => { emergencyPulse.value = false; }, 2600);
          continue;
        }
      }
      if (!sec) {
        recordError(
          i,
          key,
          `Please complete ${guardianWaiverSectionLabels[key] || 'all waiver sections'} for ${label}.`
        );
        continue;
      }
      if (String(sec.signatureData || '').trim().length < 10) {
        const savedSig = String(lastSignatureData.value || '').trim();
        if (savedSig.length >= 10) {
          sec.signatureData = savedSig;
          sec.signatureMeta = {
            signedAt: new Date().toISOString(),
            signerName: String(guardianDisplayNameForInsurance.value || guardianDisplayName.value || '').trim() || null,
            sourceMethod: 'save_and_continue',
            consentAcknowledged: true,
            intentToSign: true,
            sectionKey: String(key || ''),
            clientIndex: Number(i)
          };
        } else {
          recordError(
            i,
            key,
            `Please sign below, then click Save & continue for ${label}.`
          );
          continue;
        }
      }
      // Stamp signature metadata even if the signature was applied via the
      // earlier pulsing button — this guarantees every signed section has an
      // audit row at finalize time. (The button's onClick already populates
      // signatureMeta; this is the safety-net for legacy in-flight sessions
      // saved before signatureMeta existed.)
      if (!sec.signatureMeta || typeof sec.signatureMeta !== 'object') {
        sec.signatureMeta = {
          signedAt: new Date().toISOString(),
          signerName:
            [guardianFirstName.value, guardianMiddleName.value, guardianLastName.value].filter(Boolean).join(' ').trim()
            || null,
          sourceMethod: 'reused_guardian_signature',
          consentAcknowledged: true,
          intentToSign: true,
          sectionKey: key,
          clientIndex: i
        };
      }
      if (key === 'allergies_snacks') {
        const p = sec?.payload || {};
        const filled = (v) => String(v ?? '').trim().length > 0;
        // Per-field structured errors so GwvFieldsAllergies can highlight the
        // exact textarea the guardian missed. Falls back to a single message
        // if every field is blank so we don't spam three identical labels.
        const missing = {};
        if (!filled(p.allergies)) missing.allergies = 'Required — type "None" if not applicable.';
        if (!filled(p.approvedSnacks)) missing.approvedSnacks = 'Required — type "None" if not applicable.';
        if (!filled(p.notes)) missing.notes = 'Required — type "None" if not applicable.';
        if (Object.keys(missing).length) {
          recordError(
            i,
            key,
            `Please complete allergies, approved snacks, and notes for ${label} (use the "No medical info to report" checkbox if none).`,
            missing
          );
          continue;
        }
      }
    }
  }

  if (firstErrorRef) {
    stepError.value = firstErrorMessage;
    // Defer to next tick so freshly-rendered error cards are in the DOM
    // before we try to scroll.
    nextTick(() => {
      guardianWaiverStepRef.value?.scrollToSection?.(
        firstErrorRef.cIdx,
        firstErrorRef.sectionKey
      );
    });
    return;
  }

  stepError.value = '';
  void nextFlowStep();
};

const insuranceStepRef = ref(null);
const insurancePaymentStepRef = ref(null);
const responsiblePartyStepRef = ref(null);
const packageSelectionStepRef = ref(null);
// Inline error map for the insurance step. Populated by completeInsuranceStep
// whenever Continue is blocked, then passed into PublicIntakeInsuranceStep
// so the parent sees the offending control highlighted in-place instead of
// only seeing a top-of-page banner they have to scroll back up to read.
// Keys: 'card', 'memberId', 'authorization'.
const insuranceErrors = reactive({});
function clearInsuranceErrors() {
  for (const k of Object.keys(insuranceErrors)) delete insuranceErrors[k];
}
function setInsuranceError(anchor, message) {
  insuranceErrors[anchor] = message;
}
// Auto-clear an inline error on the insurance step the moment the user
// edits the related field, so they don't see a stale red banner after
// fixing the issue. Called from the @update:model-value handler.
function clearInsuranceErrorsOnEdit(insBag) {
  if (!insBag || typeof insBag !== 'object') return;
  if (insuranceErrors.card) {
    const hasFront = !!(insBag.primary_front_url || insBag.cardFrontUrl);
    const hasBack = !!(insBag.primary_back_url || insBag.cardBackUrl);
    const noCard = !!insBag.noPrimaryCardAvailable;
    if (hasFront || hasBack || noCard) delete insuranceErrors.card;
  }
  if (insuranceErrors.memberId) {
    const memberId = String(insBag?.primary?.memberId || '').trim();
    const insurer = String(insBag?.primary?.insurerName || '').trim();
    if (memberId || insurer) delete insuranceErrors.memberId;
  }
  if (insuranceErrors.authorization) {
    const hasDrawn = String(insBag.authorizationSignatureData || '').trim().length >= 50;
    const hasTyped = String(insBag.authorizationSignature || '').trim().length >= 2;
    if (hasDrawn || hasTyped) delete insuranceErrors.authorization;
  }
}

const insuranceContinuePending = ref(false);
const completeInsuranceStep = async () => {
  if (insuranceContinuePending.value) return;
  insuranceContinuePending.value = true;
  try { await saveInsuranceStep(); }
  finally { insuranceContinuePending.value = false; }
};

const saveInsuranceStep = async () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'insurance_info') return;
  if (useCoGuardianInsuranceOnFile.value) {
    // The invitation supplies only server-confirmed availability, never the
    // other guardian's private policy or a shared sibling member identifier.
    intakeResponses.submission.insuranceInfo = { useInsuranceOnFile: true, isSelfPay: false };
    stepError.value = '';
    clearInsuranceErrors();
    void nextFlowStep();
    return;
  }
  if (!intakeResponses.submission.insuranceInfo || typeof intakeResponses.submission.insuranceInfo !== 'object') {
    intakeResponses.submission.insuranceInfo = {};
  }
  const entryInfo = intakeResponses.submission.insuranceInfo;
  // Returning to new policy entry must not carry a previous on-file shortcut.
  if (entryInfo.useInsuranceOnFile === true) entryInfo.useInsuranceOnFile = false;
  if (isSelfPayCoverage(entryInfo) && !hasMedicaidCoverage(entryInfo)) {
    Object.assign(entryInfo, coverageWithChoice(entryInfo, true));
  }
  const combined = insurancePaymentStepRef.value;
  try {
    await (combined?.awaitPhotoUploads?.() || insuranceStepRef.value?.awaitPhotoUploads?.());
  } catch (error) {
    stepError.value = error.message || 'Insurance card upload failed. Retry before continuing.';
    return;
  }
  if (combined?.validateAuthorization && !combined.validateAuthorization()) {
    stepError.value = tx('Please complete the authorization to continue.');
    return;
  }
  if (!combined && insuranceStepRef.value?.validateCoverageConfirmations
    && !insuranceStepRef.value.validateCoverageConfirmations()) {
    stepError.value = tx(insuranceStepRef.value.getCoverageValidationError?.() || 'Please confirm coverage for every listed client.');
    nextTick(() => insuranceStepRef.value?.scrollToAnchor?.('coverage'));
    return;
  }
  const photoFiles = combined?.getPhotoFiles?.() || insuranceStepRef.value?.getPhotoFiles?.();
  const insuranceEntryState = combined?.getInsuranceEntryState?.()
    || insuranceStepRef.value?.getInsuranceEntryState?.()
    || {};
  const paymentOnlyMode = isPaymentOnlyEnrollmentChannel.value || !!step.paymentOnly;
  const insuranceOnFile = useCoGuardianInsuranceOnFile.value;
  const insInfo = intakeResponses.submission.insuranceInfo;
  if (!insInfo.primary || typeof insInfo.primary !== 'object') {
    insInfo.primary = {
      insurerName: '',
      memberId: '',
      groupNumber: '',
      patientSuffix: '',
      subscriberName: '',
      isMedicaid: false
    };
  }
  // The payment step already writes the agreement onto this object. Copy it
  // once more before any early return so finalize cannot outrun the last keystroke.
  if (combined) {
    const agreed = coverageWithAuthorization(insInfo, {
      agreed: insuranceEntryState.authorizationAgreed === true,
      signature: insuranceEntryState.authorizationSignature,
      signatureData: insuranceEntryState.authorizationSignatureData,
      signedAt: insuranceEntryState.authorizationSignedAt,
      sourceMethod: insuranceEntryState.authorizationSourceMethod
    });
    Object.assign(insInfo, agreed);
  }
  if (paymentOnlyMode || insuranceOnFile) {
    insInfo.useInsuranceOnFile = insuranceOnFile;
    insInfo.isSelfPay = !insuranceOnFile;
    if (!insuranceOnFile && !String(insInfo.primary.insurerName || '').trim()) {
      insInfo.primary.insurerName = 'Self-Pay';
    }
    // Persist payment choice from combined step
    if (!intakeResponses.submission.paymentInfo) intakeResponses.submission.paymentInfo = {};
    const choice = insuranceEntryState.paymentChoice
      || intakeResponses.submission.paymentInfo.paymentChoice
      || 'later';
    intakeResponses.submission.paymentInfo.paymentChoice = choice;
    if (choice === 'later' || choice === 'na') {
      intakeResponses.submission.paymentInfo.skipAcknowledged = true;
    }
    stepError.value = '';
    Object.keys(insuranceErrors).forEach((k) => delete insuranceErrors[k]);
    void nextFlowStep();
    return;
  }
  if (photoFiles) {
    const slots = Object.entries(photoFiles).filter(([slot, f]) => f instanceof File
      && !(slot === 'identity_id' && insInfo?.identity?.imageUrl)
      && (slot === 'identity_id' || !isSelfPayCoverage(insInfo) || hasMedicaidCoverage(insInfo)));
    if (slots.length && submissionId.value && publicKey) {
      try {
        const fd = new FormData();
        for (const [slot, file] of slots) {
          fd.append(slot, file, file.name);
        }
        const resp = await api.post(
          `/public-intake/${publicKey}/${submissionId.value}/insurance-card-photos`,
          fd,
          { headers: { 'Content-Type': 'multipart/form-data', 'x-intake-session': sessionToken.value } }
        );
        const urls = resp.data?.urls || {};
        if (!intakeResponses.submission.insuranceInfo) intakeResponses.submission.insuranceInfo = {};
        Object.assign(intakeResponses.submission.insuranceInfo, urls);
        if (urls.identity_id_url) {
          intakeResponses.submission.insuranceInfo.identity = {
            ...(intakeResponses.submission.insuranceInfo.identity || {}), imageUrl: urls.identity_id_url
          };
        }
        const extracted = resp.data?.extracted || {};
        if (extracted?.primary && intakeResponses.submission.insuranceInfo?.primary) {
          const primary = intakeResponses.submission.insuranceInfo.primary;
          const extPrimary = extracted.primary;
          if (!String(primary.insurerName || '').trim() && String(extPrimary.insurerName || '').trim()) {
            primary.insurerName = String(extPrimary.insurerName || '').trim();
          }
          if (!String(primary.memberId || '').trim() && String(extPrimary.memberId || '').trim()) {
            primary.memberId = String(extPrimary.memberId || '').trim();
          }
          if (!String(primary.groupNumber || '').trim() && String(extPrimary.groupNumber || '').trim()) {
            primary.groupNumber = String(extPrimary.groupNumber || '').trim();
          }
          if (!String(primary.subscriberName || '').trim() && String(extPrimary.subscriberName || '').trim()) {
            primary.subscriberName = String(extPrimary.subscriberName || '').trim();
          }
          primary.isMedicaid = policyIsMedicaid(primary);
          intakeResponses.submission.insuranceInfo.primaryIsMedicaid = primary.isMedicaid;
        }
      } catch (uploadError) {
        stepError.value = uploadError.response?.data?.error?.message || 'Insurance card upload failed. Retry before continuing.';
        return;
      }
    }
  }
  const insurerName = String(insInfo.primary?.insurerName || '').trim();
  const memberId = String(insInfo.primary?.memberId || '').trim();
  const medicaidPrimary = policyIsMedicaid(insInfo.primary);

  // Self-Pay fast path: the dedicated toggle at the top of the insurance step
  // bypasses every insurer-specific requirement (carrier name, member ID, card
  // photos). The assignment-of-benefits signature is not on this path, so
  // saving must not ask for the hidden signature button.
  const selfPayDeclared = !!(insInfo.isSelfPay || insuranceEntryState.isSelfPay);
  if (selfPayDeclared) {
    insInfo.isSelfPay = true;
    // Office payer choice is separate from declared coverage. Keep policies for
    // Back/resume and Medicaid review, as the combined step does while editing.
    // The standalone school flow has no self-pay authorization control and
    // retains its existing no-coverage payload for that backend exception.
    if (!combined) {
      insInfo.primary.insurerName = 'Self-Pay';
      insInfo.primary.memberId = '';
      insInfo.primary.groupNumber = '';
      insInfo.primary.patientSuffix = '';
      insInfo.primary.isMedicaid = false;
      insInfo.primaryIsMedicaid = false;
      insInfo.hasSecondary = false;
      insInfo.secondary = null;
    }
  } else if (!insurerName) {
    const msg = 'Please select your primary insurance provider before continuing.';
    stepError.value = msg;
    setInsuranceError('memberId', msg);
    nextTick(() => insuranceStepRef.value?.scrollToAnchor?.('memberId'));
    return;
  } else if (insurerName && !memberId && !medicaidPrimary && !/self.pay|no insurance/i.test(insurerName)) {
    const msg = 'Please enter your primary insurance Member / Policy ID (or choose Medicaid if applicable).';
    stepError.value = msg;
    setInsuranceError('memberId', msg);
    nextTick(() => insuranceStepRef.value?.scrollToAnchor?.('memberId'));
    return;
  } else {
    insInfo.primary.isMedicaid = medicaidPrimary;
    insInfo.primaryIsMedicaid = medicaidPrimary;
  }
  // Require the insurance authorization to be acknowledged. The signature
  // can come from either path:
  //   1) The parent clicked "Apply my signature" — produces
  //      authorizationSignatureData (data URL) + authorizationSignedAt.
  //   2) The parent typed a name (only available when no drawn signature
  //      exists yet) — produces authorizationSignature (>= 2 chars) +
  //      authorizationSignedAt.
  // Either is a legal e-signature; both record signedAt locally and the
  // server stamps ip + user_agent at finalize.
  // School self-pay has no authorization UI. Office combined Self-Pay still
  // shows Authorization & Agreement and must keep that signature for finalize.
  const officeAuthStep = !!combined?.validateAuthorization;
  if (selfPayDeclared && !officeAuthStep) {
    insInfo.authorizationSignature = '';
    insInfo.authorizationSignatureData = '';
    insInfo.authorizationSignedAt = '';
    insInfo.authorizationSourceMethod = 'self_pay';
    delete insInfo.authorizationAgreed;
  } else {
  const authBundle = officeAuthStep
    ? {
        authorizationSignature: insuranceEntryState.authorizationSignature || insInfo.authorizationSignature,
        authorizationSignatureData: insuranceEntryState.authorizationSignatureData || insInfo.authorizationSignatureData,
        authorizationSignedAt: insuranceEntryState.authorizationSignedAt || insInfo.authorizationSignedAt,
        authorizationSourceMethod: insuranceEntryState.authorizationSourceMethod || insInfo.authorizationSourceMethod || 'typed_full_name',
        authorizationAgreed: insuranceEntryState.authorizationAgreed ?? insInfo.authorizationAgreed
      }
    : (insuranceStepRef.value?.getAuthorizationSignatureBundle?.() || {});
  const typedName = String(authBundle.authorizationSignature || '').trim();
  const drawnData = String(authBundle.authorizationSignatureData || '').trim();
  const hasDrawn = drawnData.length >= 50;
  const hasTyped = typedName.length >= 2;
  if ((!hasDrawn && !hasTyped) || authBundle.authorizationAgreed !== true) {
    const msg = lastSignatureData.value
      ? 'Please click "Apply my signature to this authorization" to sign the Insurance Authorization at the bottom of this step.'
      : 'Please sign the Insurance Authorization acknowledgment at the bottom of this step before continuing.';
    stepError.value = tx(msg);
    setInsuranceError('authorization', tx(msg));
    nextTick(() => insuranceStepRef.value?.scrollToAnchor?.('authorization'));
    return;
  }
  insInfo.authorizationSignature = typedName;
  insInfo.authorizationSignatureData = drawnData;
  insInfo.authorizationSignedAt = String(authBundle.authorizationSignedAt || new Date().toISOString());
  // Explicit standalone school signing acknowledges its displayed assignment
  // of benefits too. Carry that new consent after a signer/coverage reset.
  insInfo.authorizationAgreed = authBundle.authorizationAgreed === true;
  insInfo.authorizationSourceMethod = String(
    authBundle.authorizationSourceMethod
    || (intakeForSelf.value === true
      ? 'signature_from_earlier_in_this_packet'
      : (hasDrawn ? 'reused_guardian_signature' : 'typed_full_name'))
  );
  }

  // Persist payment choice from combined office step when payment section was shown.
  if (combined?.showPaymentSection && !intakeResponses.submission.paymentInfo) {
    intakeResponses.submission.paymentInfo = {};
  }
  if (combined && insuranceEntryState.paymentChoice) {
    if (!intakeResponses.submission.paymentInfo) intakeResponses.submission.paymentInfo = {};
    intakeResponses.submission.paymentInfo.paymentChoice = insuranceEntryState.paymentChoice;
    if (['later', 'na'].includes(insuranceEntryState.paymentChoice)) {
      intakeResponses.submission.paymentInfo.skipAcknowledged = true;
    }
  }

  clearInsuranceErrors();
  stepError.value = '';
  void nextFlowStep();
};

const onOfficePackagesLoaded = ({ packages }) => {
  officePackageCatalogEmpty.value = !(packages && packages.length);
};

const onOfficePackagesEmpty = () => {
  officePackageCatalogEmpty.value = true;
};

const completePackageSelectionStep = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'package_selection') return;
  if (officePackageCatalogEmpty.value === true) {
    stepError.value = '';
    void nextFlowStep();
    return;
  }
  if (packageSelectionStepRef.value?.validate && !packageSelectionStepRef.value.validate()) {
    stepError.value = 'Please select a package to continue.';
    return;
  }
  const info = intakeResponses.submission.selectedPackageInfo;
  if (officePackageCatalogEmpty.value === false && !info?.selectedPackageId) {
    stepError.value = 'Please select a package to continue.';
    return;
  }
  stepError.value = '';
  void nextFlowStep();
};

const completePaymentStep = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'payment_collection') return;
  if (responsiblePartyStepRef.value?.validate && !responsiblePartyStepRef.value.validate()) { stepError.value = tx('Complete the responsible party’s contact information to continue.'); return; }
  const payInfo = intakeResponses.submission.paymentInfo;
  if (!payInfo?.cardSaved && !payInfo?.skipAcknowledged) {
    stepError.value = 'Please save a payment method, or acknowledge and continue without one.';
    return;
  }
  stepError.value = '';
  void nextFlowStep();
};

const completeCommunicationsStep = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'communications') return;
  if (!communications.emailPreference) {
    stepError.value = tx('Please choose an email communication preference.');
    return;
  }
  if (!communications.smsPreference) {
    stepError.value = tx('Please choose an SMS communication preference.');
    return;
  }
  if (!communicationsCombinedText.value && (step?.campaigns?.providerTexting || isOfficeInDepthIntake.value) && !communications.providerTextingOptIn) {
    stepError.value = tx('Please choose whether to enable provider/care-team texting.');
    return;
  }
  if (step?.campaigns?.programUpdates && !communications.programUpdatesOptIn) {
    stepError.value = tx('Please choose whether to enable optional program updates.');
    return;
  }
  if (step?.campaigns?.internalWorkforce && !communications.internalWorkforceOptIn) {
    stepError.value = tx('Please choose whether to enable internal workforce notifications.');
    return;
  }
  if (!communications.signerName.trim() || !communications.signatureAccepted) {
    stepError.value = tx('Please sign your communication choices. All choices may be No.');
    return;
  }
  if ((communications.smsPreference === 'scheduling_only' || communications.providerTextingOptIn === 'yes') && !/^[+()\d\s.-]{10,25}$/.test(communications.recipientPhone.trim())) {
    stepError.value = tx('Enter the phone you control for text reminders, or choose No.');
    return;
  }
  intakeResponses.submission.communicationPreferences = {
    version: communicationConsent.value?.version,
    combinedTextVersion: communicationsCombinedText.value ? communicationConsent.value?.combinedTextVersion : undefined,
    disclosure: (communicationsCombinedText.value ? communicationConsent.value?.combinedText : null) || (isSchoolScopedIntake.value
      ? communicationConsent.value?.text
      : (communicationConsent.value?.officeText || communicationConsent.value?.text)),
    schoolDisclosure: isSchoolScopedIntake.value ? schoolCommunicationNotice.value : undefined,
    displayedDisclosure: communicationsCombinedText.value || communicationsSmsDisclosure.value,
    emailDisclosure: publishedCommunicationsEmail.value,
    emailNoticeVersion: communicationsEmailNoticeVersion.value,
    displayedEmailDisclosure: communicationsEmailDisclosure.value,
    essentialDisclosure: communicationConsent.value?.essentialText,
    noRoutineCalls: communications.noRoutineCalls,
    noAutomaticEmail: communications.noAutomaticEmail,
    alternativeContactInstructions: communications.alternativeContactInstructions,
    recipientPhone: communications.recipientPhone,
    signerName: communications.signerName.trim(),
    signatureAccepted: communications.signatureAccepted,
    emailPreference: communications.emailPreference,
    smsPreference: communications.smsPreference,
    providerTextingOptIn: communicationsCombinedText.value ? (communications.smsPreference === 'scheduling_only' ? 'yes' : 'no') : (step?.campaigns?.providerTexting || isOfficeInDepthIntake.value) ? communications.providerTextingOptIn : null,
    programUpdatesOptIn: step?.campaigns?.programUpdates ? communications.programUpdatesOptIn : null,
    internalWorkforceOptIn: step?.campaigns?.internalWorkforce ? communications.internalWorkforceOptIn : null,
    termsUrl: platformTermsHref.value,
    privacyUrl: platformPrivacyHref.value
  };
  stepError.value = '';
  void nextFlowStep();
};

const completeReminderContactsStep = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'reminder_contacts') return;
  const included = (reminderContacts.value || []).filter((c) => c.included && (c.name || c.email || c.phone));
  intakeResponses.submission.appointment_reminder_contacts = (reminderContacts.value || []).map((c) => ({
    id: c.id,
    role: c.role,
    label: c.label,
    included: !!c.included,
    name: String(c.name || '').trim(),
    email: String(c.email || '').trim(),
    phone: String(c.phone || '').trim(),
    relationship: String(c.relationship || '').trim()
  }));
  intakeResponses.submission.appointment_reminder_who = included.map((c) => c.role || c.id);
  stepError.value = '';
  void nextFlowStep();
};

const onPaymentCardSaved = (cardInfo) => {
  if (!intakeResponses.submission.paymentInfo) {
    intakeResponses.submission.paymentInfo = {};
  }
  Object.assign(intakeResponses.submission.paymentInfo, { cardSaved: true, ...cardInfo });
};

// Fired when the guardian confirms "Continue without payment method".
// Auto-advances to the next step so they don't have to click the footer
// Continue button a second time (redundant UX).
const onPaymentSkipAcknowledged = (skipModel) => {
  if (currentFlowStep.value?.type === 'insurance_info') {
    void completeInsuranceStep();
    return;
  }
  if (!intakeResponses.submission.paymentInfo) {
    intakeResponses.submission.paymentInfo = {};
  }
  Object.assign(intakeResponses.submission.paymentInfo, skipModel || { skipAcknowledged: true });
  if (responsiblePartyStepRef.value?.validate && !responsiblePartyStepRef.value.validate()) { stepError.value = tx('Complete the responsible party’s contact information to continue.'); return; }
  stepError.value = '';
  void nextFlowStep();
};

const paymentCostDisplay = computed(() => {
  // Build a cost display string from the event's pricing config if available.
  const reg = intakeResponses.submission?.registrationSelections;
  if (!reg) return '';
  const firstSel = Array.isArray(reg) ? reg[0] : null;
  if (!firstSel) return '';
  if (firstSel.programCostBillingMode === 'per_session' && firstSel.perSessionCostDollars) {
    return `$${Number(firstSel.perSessionCostDollars).toFixed(2)} per session`;
  }
  if (firstSel.programCostDollars) {
    return `$${Number(firstSel.programCostDollars).toFixed(2)} (total program cost)`;
  }
  return '';
});

const completeDemographicsStep = () => {
  const step = currentFlowStep.value;
  if (!step || step.type !== 'demographics') return;
  demographicsErrors.dob = false;
  if (step.showDob && !demographicsData.value.dob) {
    demographicsErrors.dob = true;
    stepError.value = 'Please enter a date of birth.';
    return;
  }
  const index = step.clientIndex;
  const target = Number.isInteger(index) ? ensureClientBag(index) : intakeResponses.submission;
  target.demographicsInfo = {
    dob: demographicsData.value.dob || null,
    gender: demographicsData.value.gender || null,
    preferredCalled: demographicsData.value.preferredCalled || null,
    ethnicity: demographicsData.value.ethnicity || null,
    preferredLanguage: demographicsData.value.preferredLanguage || null,
    addressStreet: demographicsData.value.addressStreet || null,
    addressApt: demographicsData.value.addressApt || null,
    addressCity: demographicsData.value.addressCity || null,
    addressState: demographicsData.value.addressState || null,
    addressZip: demographicsData.value.addressZip || null
  };
  if (Number.isInteger(index) && demographicsData.value.dob) {
    clients.value[index].dateOfBirth = demographicsData.value.dob;
    syncSchoolChildIdentity(clients.value[index], target);
  }
  stepError.value = '';
  void nextFlowStep();
};

const completeClinicalQuestionsStep = async () => {
  const step = currentFlowStep.value;
  if (!isQuestionnaireFlowStep(step)) return;
  if (isOfficeInDepthIntake.value) {
    const missingHard = (visibleClinicalFields.value || []).filter(
      (f) =>
        isOfficeRequiredQuestionField(f)
        && isBlankQuestionLikeValue(f, activeClinicalResponses.value)
    );
    if (missingHard.length && !canBypassIntakeRequired.value) {
      skipConfirmActive.value = true;
      skipConfirmKeys.value = missingHard.map((f) => String(f.key || '').trim()).filter(Boolean);
      stepError.value = t('completeRequiredFields');
      await nextTick();
      const first = missingHard[0];
      const el = first ? fieldRefs[first.key || first.id] : null;
      if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (
      officeOptionalFieldsAllBlank(visibleClinicalFields.value, activeClinicalResponses.value)
      && maybeOpenOfficeSkipSplash('clinical')
    ) {
      return;
    }
    await proceedOfficeClinicalStepAfterSplash();
    return;
  }
  const missing = (visibleClinicalFields.value || []).filter((f) => isClinicalFieldMissing(f));
  if (missing.length && !canBypassIntakeRequired.value && !skipConfirmActive.value) {
    skipConfirmActive.value = true;
    skipConfirmKeys.value = missing.map((f) => String(f.key || '').trim()).filter(Boolean);
    stepError.value = t('skipEmptyConfirm');
    await nextTick();
    const first = missing[0];
    const el = first ? fieldRefs[first.key || first.id] : null;
    if (el?.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  await proceedOfficeClinicalStepAfterSplash();
};

const handleCurrentFlowContinue = () => {
  if (isInformationOnlyPublicForm.value) return finalizePacket();
  if (usesSchoolChildDetails.value && schoolChildDetailsOpen.value) return saveSchoolChildDetails();
  const type = String(currentFlowStep.value?.type || '');
  if (type === 'smart_disclosure' || type === 'disclosure') {
    smartDisclosureFlowRef.value?.goNext?.();
    return;
  }
  if (isPacketSectionStepType(type)) {
    packetSectionFlowRef.value?.goNext?.();
    return;
  }
  if (currentFlowStep.value?.type === 'document') return completeCurrentDocument();
  if (currentFlowStep.value?.type === 'upload') return completeUploadStep();
  if (currentFlowStep.value?.type === 'registration') return completeRegistrationStep();
  if (currentFlowStep.value?.type === 'references') return completeReferencesStep();
  if (currentFlowStep.value?.type === 'guardian_waiver') return completeGuardianWaiverStep();
  if (currentFlowStep.value?.type === 'package_selection') return completePackageSelectionStep();
  if (currentFlowStep.value?.type === 'insurance_info') return completeInsuranceStep();
  if (currentFlowStep.value?.type === 'payment_collection') return completePaymentStep();
  if (currentFlowStep.value?.type === 'communications') return completeCommunicationsStep();
  if (currentFlowStep.value?.type === 'reminder_contacts') return completeReminderContactsStep();
  if (currentFlowStep.value?.type === 'provider_match') {
    stepError.value = '';
    stampClinicalReviewOnSubmission();
    return nextFlowStep();
  }
  if (currentFlowStep.value?.type === 'demographics') return completeDemographicsStep();
  if (isQuestionnaireFlowStep(currentFlowStep.value)) return completeClinicalQuestionsStep();
  if (['child_review', 'school_review'].includes(currentFlowStep.value?.type)) {
    stepError.value = '';
    return nextFlowStep();
  }
  if (currentFlowStep.value?.type === 'family_roster') return completeFamilyRosterStep();
  return completeQuestionStep();
};
const currentFlowContinueLabel = computed(() => {
  if (isInformationOnlyPublicForm.value) return 'Send request';
  const next = flowSteps.value[currentFlowIndex.value + 1];
  if (!next && currentFlowStep.value && !isJobApplication.value && !isMedicalRecordsRequest.value
    && !isPacketSectionStepType(currentFlowStep.value.type) && !['smart_disclosure', 'disclosure'].includes(currentFlowStep.value.type)) return t('submitEnrollment');
  if (usesSchoolChildDetails.value && Number.isInteger(currentFlowStep.value?.clientIndex)
    && Number.isInteger(next?.clientIndex) && next.clientIndex !== currentFlowStep.value.clientIndex) {
    const name = sharedSigningRoster.value[next.clientIndex]?.fullName || childDisplayName(next.clientIndex);
    return intakeLocale.value === 'es' ? `Continuar con las preguntas de ${name}` : `Continue to ${name}’s questions`;
  }

  if (currentFlowStep.value?.type === 'upload') return t('continue');
  if (currentFlowStep.value?.type === 'references') return tx('Save references & continue');
  if (currentFlowStep.value?.type === 'guardian_waiver') return t('continue');
  if (currentFlowStep.value?.type === 'package_selection') return t('continue');
  if (currentFlowStep.value?.type === 'insurance_info') return tx('Save & continue');
  if (currentFlowStep.value?.type === 'payment_collection') return t('continue');
  if (currentFlowStep.value?.type === 'communications') return tx('Save preferences & continue');
  if (currentFlowStep.value?.type === 'reminder_contacts') return tx('Save contacts & continue');
  if (currentFlowStep.value?.type === 'provider_match') return t('continue');
  if (currentFlowStep.value?.type === 'demographics') return tx('Save & continue');
  if (isQuestionnaireFlowStep(currentFlowStep.value) || currentFlowStep.value?.type === 'clinical_questions') return tx('Save & continue');
  if (currentFlowStep.value?.type === 'questions') return tx('Save & continue');
  if (currentFlowStep.value?.type === 'child_review') return t('continue');
  if (currentFlowStep.value?.type === 'family_roster') return tx('Save & continue');
  if (currentFlowStep.value?.type === 'document') {
    return currentDoc.value?.document_action_type === 'signature' ? t('signContinue') : t('markReviewedContinue');
  }
  return t('continue');
});

const sendPublicIntakeLoginHelp = async () => {
  if (loginHelpSending.value || !publicKey) return;
  loginHelpMessage.value = '';
  loginHelpSending.value = true;
  try {
    await api.post(`/public-intake/${publicKey}/login-help`, {
      submissionId: submissionId.value || null,
      signerEmail: String(guardianEmail.value || '').trim() || null,
      message: 'Public intake login help requested after registration'
    });
    loginHelpMessage.value = 'Thanks — we logged your request.';
  } catch {
    loginHelpMessage.value = 'Could not send request. Please contact the school or agency directly.';
  } finally {
    loginHelpSending.value = false;
  }
};

// Strip heavy fields (large base64 data URLs from insurance card previews,
// signature preview images, etc.) before sending the finalize payload.
// Insurance card photos are uploaded out-of-band as multipart to
// `/insurance-card-photos`; the canonical references that matter for the
// backend are the resulting `*_url` fields, not the in-memory previews.
// Without this, parents who upload high-res phone photos can blow past the
// JSON body limit and get a 413 Content Too Large at /finalize.
const sanitizeFinalizeResponses = (input) => {
  const MAX_INLINE_DATA_URL = 200 * 1024; // 200KB safety cap for any data: URL
  const seen = new WeakSet();
  const PREVIEW_KEYS = new Set([
    'primary_front_preview',
    'primary_back_preview',
    'secondary_front_preview',
    'secondary_back_preview'
  ]);
  const walk = (val) => {
    if (val === null || val === undefined) return val;
    if (typeof val === 'string') {
      if (val.length > MAX_INLINE_DATA_URL && val.startsWith('data:')) {
        return '';
      }
      return val;
    }
    if (Array.isArray(val)) {
      return val.map(walk);
    }
    if (typeof val === 'object') {
      if (seen.has(val)) return null;
      seen.add(val);
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (PREVIEW_KEYS.has(k)) continue;
        out[k] = walk(v);
      }
      return out;
    }
    return val;
  };
  try {
    return walk(input);
  } catch (_e) {
    return input;
  }
};

const finalizePacket = async () => {
  if (finalizingPacket.value) return;
  // Recheck the retained safety prerequisites, including drafts saved before
  // the optional-step navigation repair or answers cleared on a revisit.
  if (isOfficeInDepthIntake.value && !canBypassIntakeRequired.value) {
    const missingSafety = flowSteps.value.findIndex(flow => {
      if (!['questions', 'clinical_questions'].includes(flow.type)) return false;
      const bag = flow.type === 'clinical_questions'
        ? clinicalAnswersForStep(flow, intakeResponses, clinicalResponses)
        : Number.isInteger(flow.clientIndex) ? intakeResponses.clients[flow.clientIndex] || {}
          : flow.audience === 'guardian' ? intakeResponses.guardian : intakeResponses.submission;
      const values = mergeShowIfValues(intakeResponses.submission, intakeResponses.guardian, bag);
      return (flow.fields || []).some(field =>
        ['feel_physically_safe', 'safety_immediate_danger', 'main_reason_for_therapy', 'main_reason_and_concerns'].includes(field.key)
        && matchesShowIf(field.showIf, values) && isBlankQuestionLikeValue(field, bag));
    });
    if (missingSafety >= 0) {
      currentFlowIndex.value = missingSafety;
      step.value = 2;
      stepError.value = t('completeRequiredFields');
      return;
    }
  }
  if (!validateSchoolChildDetails()) {
    stepError.value = intakeLocale.value === 'es' ? 'Complete los datos de cada niño.' : 'Please complete the highlighted details for each child.';
    await openSchoolChildDetails();
    return;
  }
  const missingChildStep = firstIncompleteSchoolChildStep();
  if (missingChildStep >= 0) {
    currentFlowIndex.value = missingChildStep;
    step.value = 2;
    stepError.value = intakeLocale.value === 'es' ? 'Revise las preguntas de este niño antes de enviar.' : 'Please review this child’s questions before submitting.';
    return;
  }
  const previousStep = step.value;
  try {
    finalizingPacket.value = true;
    submitLoading.value = true;
    error.value = '';
    stepError.value = '';
    pollingForDownload.value = false;
    pdfWaitTimedOut.value = false;
    packetNeedsReview.value = false;
    const activeSessionToken = await ensureSessionToken();
    if (!activeSessionToken) {
      error.value = t('unableToStartSession');
      pollingForDownload.value = false;
      step.value = previousStep;
      return;
    }
    if (clients.value.length > 1 && !multiClientConsentAccepted.value) {
      step.value = previousStep;
      const firstShared = flowSteps.value.findIndex(flow => SHARED_SIGNING_STEP_TYPES.has(flow.type));
      if (firstShared >= 0) currentFlowIndex.value = firstShared;
      stepError.value = t('confirmSignatureReuse');
      return;
    }
    const missingSharedIndex = flowSteps.value.findIndex(flow => {
      if (flow.required === false) return false;
      if (flow.type === 'document') return flow.template?.document_action_type === 'signature' && !docStatus[flow.template.id];
      if (flow.type === 'school_roi') return !embeddedSmartSchoolRoi.value?.signatureData;
      if (['smart_disclosure', 'disclosure'].includes(flow.type)) return !embeddedSmartDisclosure.value?.signatureData;
      const key = PACKET_SECTION_STEP_TO_KEY[flow.type];
      return key ? !embeddedPacketSections.value?.[key]?.signatureData : false;
    });
    if (missingSharedIndex >= 0) {
      step.value = previousStep;
      currentFlowIndex.value = missingSharedIndex;
      stepError.value = intakeLocale.value === 'es' ? 'Revise y firme este acuerdo para continuar.' : 'Please review and sign this agreement to continue.';
      return;
    }
    if (providerMatchOnClinicalHold.value && !providerProfileRequest.value) {
      await setSelectedOfficeProviderIds([]);
      if (providerHoldChangeError.value) throw new Error(providerHoldChangeError.value);
    }
    await restoreEntryOpeningPreference();
    const sanitizedResponses = sanitizeFinalizeResponses(intakeResponses || {});
    stampClinicalReviewOnSubmission();
    if (sanitizedResponses?.submission) {
      sanitizedResponses.submission.clinicalSafetyAlert = !!intakeResponses.submission?.clinicalSafetyAlert;
      sanitizedResponses.submission.needsClinicalReview = !!intakeResponses.submission?.needsClinicalReview;
      sanitizedResponses.submission.clinicalReviewHoldReason =
        intakeResponses.submission?.clinicalReviewHoldReason || null;
      if (intakeResponses.submission?.needsClinicalReview) {
        sanitizedResponses.submission.preferred_office_provider_ids = [];
        sanitizedResponses.submission.preferred_office_provider_summary = '';
      }
    }
    const resp = await api.post(`/public-intake/${publicKey}/${submissionId.value}/finalize`, {
      providerHoldToken: providerHoldToken.value,
      submissionId: submissionId.value,
      sessionToken: activeSessionToken || null,
      organizationId: organizationId.value,
      createdViaDevFill: devFillUsed.value && canUseDevFill.value,
      coGuardianToken: String(route.query.coGuardian || '').trim() || null,
      clients: buildClientPayloads(),
      guardian: {
        firstName: guardianFirstName.value,
        lastName: guardianLastName.value,
        email: guardianEmail.value,
        phone: guardianPhone.value,
        relationship: guardianRelationship.value,
        ...otherGuardianFieldBag()
      },
      intakeData: {
        formLocale: intakeLocale.value,
        intakeForSelf: intakeForSelf.value,
        responses: sanitizedResponses,
        clients: buildClientPayloads(),
        guardian: {
          firstName: guardianFirstName.value,
          lastName: guardianLastName.value,
          email: guardianEmail.value,
          phone: guardianPhone.value,
          relationship: guardianRelationship.value,
          ...otherGuardianFieldBag()
        },
        approval: approvalContext.value || null,
        // Audit trail for the multi-client signature consent prompt. Only
        // populated when the parent added 2+ clients via the consent flow.
        multiClientSignatureConsent: clients.value.length > 1
          ? {
              accepted: !!multiClientConsentAccepted.value,
              acceptedAt: multiClientConsentAcceptedAt.value || null,
              clientCount: clients.value.length,
              version: 2,
              children: sharedSigningRoster.value
            }
          : null,
        smartSchoolRoi: embeddedSmartSchoolRoi.value || null,
        smartDisclosure: embeddedSmartDisclosure.value || null,
        packetSections: Object.keys(embeddedPacketSections.value || {}).length
          ? embeddedPacketSections.value
          : null,
        coverLetterText: String(coverLetterPastedText.value || '').trim() || null,
        referencesJson: referencesEntries.value
          .map((r) => ({
            name: String(r?.name || '').trim(),
            relationship: String(r?.relationship || '').trim(),
            organization: String(r?.organization || '').trim(),
            phone: String(r?.phone || '').trim(),
            email: String(r?.email || '').trim()
          }))
          .filter((r) => r.name || r.email || r.phone || r.organization || r.relationship),
        jobDescriptionAcknowledged: !!jobDescriptionAcknowledged.value,
        referencesWaived: false,
        referencesConsent: {
          consentVersion: 1,
          digitalFormAtInterviewOrOffer: true,
          referenceContentWaiverAcknowledged: true,
          referenceReleaseSigned: !!String(signatureData.value || '').trim()
        },
        fluentLanguages: String(fluentLanguagesInput.value || '').split(',').map((s) => s.trim()).filter(Boolean),
        applicantProfile: {
          hiringNotifications: {...hiringNotifications.value},
          credential: String(applicantCredential.value || '').trim() || null,
          licenseNumber: String(applicantLicenseNumber.value || '').trim() || null,
          bestTimeToContact: String(bestTimeToContact.value || '').trim() || null,
          interviewAvailability: String(interviewAvailability.value || '').trim() || null,
          independentlyCredentialed: independentlyCredentialed.value,
          groupPracticeInsurances: String(groupPracticeInsurances.value || '').trim() || null,
          willingToSupervise: !!willingToSupervise.value
        },
        referenceReleaseSignature: String(signatureData.value || '').trim() || null
      }
    }, { skipGlobalLoading: isOfficeInDepthIntake.value });
    confirmedSubmissionId.value = resp.data?.submissionId || resp.data?.submission?.id || submissionId.value || null;
    downloadUrl.value = resp.data?.downloadUrl || '';
    completionReservationNotice.value = resp.data?.reservationNotice || providerSelectionNotice.value || '';
    emailDeliveryStatus.value = resp.data?.emailDelivery || null;
    clientBundleLinks.value = resp.data?.clientBundles || [];
    if (resp.data?.registrationCompletion) {
      registrationCompletion.value = resp.data.registrationCompletion;
    }
    registrationReturningAutoMatch.value = resp.data?.registrationReturningAutoMatch || null;
    jobApplicationSubmitted.value = !!resp.data?.jobApplicationSubmitted;
    // Multi-child submissions deliberately have no combined download URL —
    // each child's packet is in clientBundles. Treat any per-child bundle as
    // "ready" so the post-submit page stops spinning.
    const readyDownloads = (clientBundleLinks.value || []).filter((bundle) => bundle?.downloadUrl).length;
    const expectedKids = Math.max(1, (intakeResponses?.clients || []).length || 1);
    if (downloadUrl.value || jobApplicationSubmitted.value || readyDownloads >= expectedKids) {
      pollingForDownload.value = false;
    }
    step.value = 3;
    clearPersistedDraft();
    void maybeCreateOfficeCoGuardianInvite(resp.data);
    if (!jobApplicationSubmitted.value && (downloadUrl.value || readyDownloads >= expectedKids)
      && isEnrollmentConfirmationPending(emailDeliveryStatus.value)) {
      void pollForDownloadUrl(9);
    }
    if (!resp.data?.documentFreeSubmission && !downloadUrl.value && !jobApplicationSubmitted.value && readyDownloads < expectedKids) {
      if (!isOfficeInDepthIntake.value) {
        pollForDownloadUrl();
      } else if (!coGuardianInviteResult.value) {
        pollingForDownload.value = false;
        void pollOfficeCoGuardianInvite();
      } else {
        pollingForDownload.value = false;
      }
    }
  } catch (e) {
    pollingForDownload.value = false;
    step.value = previousStep;
    if (e?.response?.status === 413) {
      error.value =
        'Your submission is too large to send (often caused by very high-resolution photo uploads). '
        + 'Try retaking insurance card photos with your camera held closer to the card so the image is smaller, then submit again.';
    } else {
      error.value = tx(e.response?.data?.error?.message || 'Failed to finalize packet');
    }
  } finally {
    finalizingPacket.value = false;
    submitLoading.value = false;
  }
};

let downloadPollRunning = false;
let downloadPollCancelled = false;
let downloadPollDelay = null;
onBeforeUnmount(() => {
  downloadPollCancelled = true;
  if (downloadPollDelay) {
    clearTimeout(downloadPollDelay.timer);
    downloadPollDelay.resolve();
    downloadPollDelay = null;
  }
});
const completedPacketsReady = () => !!downloadUrl.value
  || (clientBundleLinks.value || []).filter((bundle) => bundle?.downloadUrl).length >= expectedChildCount.value;

function hydrateCompletedSubmission(intakeData) {
  if (!intakeData || typeof intakeData !== 'object') return;
  const roster = Array.isArray(intakeData.clients) ? intakeData.clients : [];
  if (roster.length) {
    completedSubmissionRoster.value = roster.map((kid) => ({
      firstName: String(kid?.firstName || '').trim(),
      lastName: String(kid?.lastName || '').trim()
    }));
  }
  if (!guardianFirstName.value && intakeData.guardian?.firstName) {
    guardianFirstName.value = String(intakeData.guardian.firstName).trim();
  }
}

const pollForDownloadUrl = async (attemptLimit) => {
  if (jobApplicationSubmitted.value || (completedPacketsReady() && !isEnrollmentConfirmationPending(emailDeliveryStatus.value))) return;
  if (downloadPollRunning) return;
  downloadPollRunning = true;
  try {
    await runDownloadPoll(attemptLimit);
  } finally {
    downloadPollRunning = false;
  }
};

function resumeDownloadPollWhenVisible() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  if (step.value !== 3 || !submissionId.value || packetNeedsReview.value
    || (completedPacketsReady() && !isEnrollmentConfirmationPending(emailDeliveryStatus.value))) return;
  void pollForDownloadUrl(30);
}
onMounted(() => document.addEventListener('visibilitychange', resumeDownloadPollWhenVisible));
onBeforeUnmount(() => document.removeEventListener('visibilitychange', resumeDownloadPollWhenVisible));

// Per-child packets are built one after another, so allow more time per child.
const runDownloadPoll = async (attemptLimit) => {
  pollingForDownload.value = false;
  const delays = [1000, 2000, 3000, 4000, 5000];
  const maxAttempts = Number.isFinite(Number(attemptLimit))
    ? Math.max(1, Number(attemptLimit))
    : 60 + (expectedChildCount.value > 1 ? 40 * expectedChildCount.value : 0);
  for (let i = 0; i < maxAttempts; i++) {
    const wait = delays[Math.min(i, delays.length - 1)];
    await new Promise(resolve => {
      downloadPollDelay = { resolve, timer: setTimeout(() => { downloadPollDelay = null; resolve(); }, wait) };
    });
    if (i >= 6) pdfWaitTimedOut.value = true;
    if (downloadPollCancelled || step.value !== 3) break;
    try {
      const resp = await api.get(`/public-intake/${publicKey}/status/${submissionId.value}`, {
        // Suppress the global "Loading…" overlay during packet polling —
        // we already render an inline "Preparing N packets… (X of N
        // ready)" header on the success card, so the modal would just
        // spam the screen every 1–5 seconds for the duration of the
        // background bundle build.
        skipGlobalLoading: true
      });
      if (downloadPollCancelled) break;
      // Refresh per-child packets every poll so multi-child families see
      // each child's link appear the moment that child's bundle finishes
      // building, instead of waiting for ALL children to be ready.
      hydrateCompletedSubmission(resp.data?.intakeData);
      if (Array.isArray(resp.data?.clientBundles)) {
        clientBundleLinks.value = resp.data.clientBundles;
        if (!coGuardianInviteResult.value?.inviteId) {
          void maybeCreateOfficeCoGuardianInvite(resp.data);
        }
      }
      if (resp.data?.emailDelivery) {
        emailDeliveryStatus.value = resp.data.emailDelivery;
      }
      if (resp.data?.registrationCompletion) {
        registrationCompletion.value = resp.data.registrationCompletion;
      }
      if (resp.data?.registrationReturningAutoMatch) {
        registrationReturningAutoMatch.value = resp.data.registrationReturningAutoMatch;
      }
      if (resp.data?.packetNeedsReview) {
        packetNeedsReview.value = true;
        break;
      }
      if (resp.data?.downloadUrl) downloadUrl.value = resp.data.downloadUrl;
      if (completedPacketsReady() && (!isEnrollmentConfirmationPending(emailDeliveryStatus.value) || i >= 8)) {
        break;
      }
    } catch {
      // continue polling
    }
  }
  pollingForDownload.value = false;
};

async function pollOfficeCoGuardianInvite() {
  if (coGuardianInviteResult.value?.inviteId || isCoGuardianInvitee.value) return;
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    if (coGuardianInviteResult.value?.inviteId) return;
    try {
      const resp = await api.get(`/public-intake/${publicKey}/status/${submissionId.value}`, {
        skipGlobalLoading: true
      });
      if (Array.isArray(resp.data?.clientBundles) && resp.data.clientBundles.length) {
        await maybeCreateOfficeCoGuardianInvite(resp.data);
        if (coGuardianInviteResult.value?.inviteId) return;
      }
    } catch {
      /* keep trying */
    }
  }
}

const resetIntakeState = () => {
  agencyRegistrationCatalog.value = [];
  registrationCompletion.value = null;
  registrationReturningAutoMatch.value = null;
  loginHelpMessage.value = '';
  guardianFirstName.value = '';
  guardianMiddleName.value = '';
  guardianLastName.value = '';
  guardianEmail.value = '';
  guardianPhone.value = '';
  fluentLanguagesInput.value = '';
  bestTimeToContact.value = '';
  hiringNotifications.value = {channel:'email'};
  interviewAvailability.value = '';
  applicantCredential.value = '';
  applicantLicenseNumber.value = '';
  independentlyCredentialed.value = null;
  groupPracticeInsurances.value = '';
  willingToSupervise.value = false;
  referenceReleaseAcknowledged.value = false;
  jobResumeFile.value = null;
  jobCoverFile.value = null;
  jobResumeUploadedName.value = '';
  jobCoverUploadedName.value = '';
  guardianRelationship.value = '';
  Object.assign(otherGuardian, snapshotOtherGuardian(), { courtFiles: [] });
  jobApplicationSubmitted.value = false;
  coverLetterInputMode.value = 'upload';
  coverLetterPastedText.value = '';
  referencesWaived.value = false;
  referencesDigitalFormConsent.value = false;
  referenceContentWaiverAcknowledged.value = false;
  referencesEntries.value = [
    { name: '', relationship: '', organization: '', phone: '', email: '' },
    { name: '', relationship: '', organization: '', phone: '', email: '' },
    { name: '', relationship: '', organization: '', phone: '', email: '' }
  ];
  jobDescriptionAcknowledged.value = false;
  jobAckPdfZoom.value = 125;
  signerInitials.value = '';
  clients.value = [emptyOfficeClient()];
  intakeResponses.guardian = {};
  intakeResponses.submission = {};
  intakeResponses.clients = [{}];
  embeddedSmartSchoolRoi.value = null;
  embeddedSmartDisclosure.value = null;
  embeddedPacketSections.value = {};
  jobDescriptionSummary.value = null;
  downloadUrl.value = '';
  emailDeliveryStatus.value = null;
  clientBundleLinks.value = [];
  signatureData.value = '';
  submissionId.value = null;
  confirmedSubmissionId.value = null;
  docStatus && Object.keys(docStatus).forEach((k) => delete docStatus[k]);
  error.value = '';
  clearCaptchaState();
  captchaWidgetFailed.value = false;
  sessionToken.value = '';
  showReminderConsentGate.value = false;
  reminderConsentStatus.value = '';
  reminderChoice.value = '';
  reminderConsentError.value = '';
  reminderMoreInfoOpen.value = false;
  reminderFirstName.value = '';
  reminderEmail.value = '';
  reminderDeletionToken.value = '';
  router.replace({ query: { ...route.query, session: undefined } }).catch(() => {});
  currentDocIndex.value = 0;
  currentFlowIndex.value = 0;
  step.value = -1;
  Object.keys(fieldValuesByTemplate || {}).forEach((k) => delete fieldValuesByTemplate[k]);
};


const restartIntake = () => {
  const ok = window.confirm(t('restartConfirm'));
  if (!ok) return;
  clearPersistedDraft();
  resetIntakeState();
};

const endSessionPrompt = ref(false);
const confirmEndSession = () => {
  endSessionPrompt.value = false;
  clearPersistedDraft();
  resetIntakeState();
};

const returnToIntakeInfo = () => {
  stepError.value = '';
  goToFirstFormStep();
};

const focusNextField = () => {
  const fields = displayedFieldDefinitions.value;
  if (!fields.length) return;
  let targetId = null;
  for (const field of fields) {
    if (!field.required) continue;
    if (field.type === 'date' && field.autoToday) continue;
    if (field.type === 'checkbox') {
      if (currentFieldValues.value[field.id] !== true) {
        targetId = field.id;
        break;
      }
      continue;
    }
    if (field.type === 'select' || field.type === 'radio') {
      const options = Array.isArray(field.options) ? field.options : [];
      const optionValues = options.map((opt) => String(opt.value ?? opt.label ?? '')).filter(Boolean);
      const selected = currentFieldValues.value[field.id];
      if (!selected || (optionValues.length > 0 && !optionValues.includes(String(selected)))) {
        targetId = field.id;
        break;
      }
      continue;
    }
    const val = currentFieldValues.value[field.id];
    if (val === null || val === undefined || String(val).trim() === '') {
      targetId = field.id;
      break;
    }
  }
  if (!targetId) return;
  const el = document.querySelector(`[data-field-id="${targetId}"]`);
  if (el) {
    const focusEl = el.querySelector?.('input, select, textarea') || el;
    if (typeof focusEl.focus === 'function') {
      focusEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      focusEl.focus();
    }
  }
};

const syncDocIndexFromFlow = () => {
  if (!flowSteps.value.length) return;
  if (currentFlowStep.value?.type === 'upload') return;
  const templateId = currentFlowStep.value?.template?.id;
  if (!templateId) return;
  const idx = templates.value.findIndex((t) => Number(t.id) === Number(templateId));
  if (idx >= 0) currentDocIndex.value = idx;
};

const goToPrevious = () => {
  if (flowSteps.value.length) {
    if (currentFlowIndex.value > 0) {
      currentFlowIndex.value -= 1;
      syncDocIndexFromFlow();
    }
    return;
  }
  if (currentDocIndex.value > 0) currentDocIndex.value -= 1;
};

const goToNext = () => {
  if (flowSteps.value.length) {
    if (currentFlowIndex.value < flowSteps.value.length - 1) {
      currentFlowIndex.value += 1;
      syncDocIndexFromFlow();
    }
    return;
  }
  if (currentDocIndex.value < templates.value.length - 1) currentDocIndex.value += 1;
};

const handlePdfLoaded = ({ totalPages }) => {
  reviewTotalPages.value = totalPages || 0;
  reviewPage.value = 1;
  canProceed.value = reviewTotalPages.value <= 1;
};

const handlePageChange = ({ currentPage, totalPages }) => {
  reviewPage.value = currentPage || 1;
  reviewTotalPages.value = totalPages || reviewTotalPages.value;
  canProceed.value = reviewTotalPages.value > 0 && reviewPage.value >= reviewTotalPages.value;
};

const addClient = () => {
  if (isCoGuardianInvitee.value) return;
  clients.value.push(emptyOfficeClient());
  intakeResponses.clients.push({});
  if (usesSchoolChildDetails.value) syncSiblingAddresses(clients.value, intakeResponses.clients, schoolDetailFields.value);
};

// Multi-client signature consent: parents must explicitly agree that their
// signatures and releases will apply to every child added in this session
// before we let them tack a 2nd+ client onto the same packet. Recorded in
// the encrypted intakeData payload so we have an audit trail.
//
// IMPORTANT: this is asked UPFRONT (before per-client questions) so a parent
// who plans to enroll multiple kids doesn't fill out child 1's questions
// only to discover they'd rather sign separately and have to start over.
const multiClientConsentAccepted = ref(false);
const multiClientConsentAcceptedAt = ref('');
const multiClientConsentDeclined = ref(false);
const multiClientConsentDialogOpen = ref(false);
// 'one' | 'multiple' | '' (unset). Drives the upfront radio. When the parent
// switches to 'multiple' we open the consent panel; on accept we pre-create
// the 2nd client slot so they can fill out both at once.
const multiClientPlanChoice = ref('one');
// Tracks whether the upfront prompt drove the consent accept (so removeClient
// doesn't snap them back to a 1-child state and erase that decision).
const multiClientUpfrontPlan = ref(false);

const onSelectMultiClientPlan = (choice) => {
  if (isCoGuardianInvitee.value) return;
  if (choice === 'one') {
    multiClientPlanChoice.value = 'one';
    multiClientConsentDialogOpen.value = false;
    multiClientConsentDeclined.value = false;
    multiClientUpfrontPlan.value = false;
    // Trim back to a single child if they previously expanded.
    while (clients.value.length > 1) {
      clients.value.pop();
      intakeResponses.clients.pop();
    }
    multiClientConsentAccepted.value = false;
    multiClientConsentAcceptedAt.value = '';
    return;
  }
  // choice === 'multiple'
  multiClientPlanChoice.value = 'multiple';
  multiClientConsentDeclined.value = false;
  if (multiClientConsentAccepted.value) {
    // Already accepted earlier in this session — just make sure there are
    // at least 2 client slots ready to fill out.
    if (clients.value.length < 2) addClient();
    return;
  }
  multiClientConsentDialogOpen.value = true;
};

const onClickAddClient = () => {
  if (isCoGuardianInvitee.value) return;
  if (serviceSubject.value === 'family') {
    addClient();
    return;
  }
  if (multiClientConsentAccepted.value) {
    addClient();
    return;
  }
  // Mind-change path: parent originally said "just one" upfront and is now
  // clicking the bottom "Add another child" button. Re-open the consent
  // panel inside the upfront plan block AND scroll to it so they don't
  // miss the prompt rendered far above their current scroll position.
  multiClientPlanChoice.value = 'multiple';
  multiClientConsentDeclined.value = false;
  multiClientConsentDialogOpen.value = true;
  // Defer until the panel renders, then scroll it into view.
  setTimeout(() => {
    try {
      const el = document.querySelector('.intake-start-consent')
        || document.querySelector('.multi-client-plan-block');
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch { /* best-effort */ }
  }, 30);
};

const confirmSharedSigning = () => {
  multiClientConsentAccepted.value = true;
  multiClientConsentAcceptedAt.value = new Date().toISOString();
  multiClientConsentDialogOpen.value = false;
  stepError.value = '';
};

const acceptMultiClientConsent = () => {
  multiClientConsentAccepted.value = true;
  multiClientConsentAcceptedAt.value = new Date().toISOString();
  multiClientConsentDeclined.value = false;
  multiClientConsentDialogOpen.value = false;
  if (isCoGuardianInvitee.value) return;
  if (multiClientPlanChoice.value === 'multiple') {
    multiClientUpfrontPlan.value = true;
    if (clients.value.length < 2) addClient();
  } else {
    addClient();
  }
};

const declineMultiClientConsent = () => {
  multiClientConsentDeclined.value = true;
  multiClientConsentDialogOpen.value = false;
  // If the upfront radio drove this prompt, snap the choice back to 'one'
  // so the UI reflects the parent's actual plan and they can continue with
  // a single-child packet without confusion.
  if (multiClientPlanChoice.value === 'multiple') {
    multiClientPlanChoice.value = 'one';
  }
};

const dismissMultiClientDeclineNotice = () => {
  multiClientConsentDeclined.value = false;
};

const removeClient = (idx) => {
  if (isCoGuardianInvitee.value) return;
  if (usesSchoolChildDetails.value) intakeResponses.submission.completedSchoolChildSteps = [];
  clients.value.splice(idx, 1);
  intakeResponses.clients.splice(idx, 1);
  // If they removed everyone except the primary child, drop the consent so
  // the next addition prompts again. (Defense against accidental "yes".)
  if (clients.value.length <= 1) {
    multiClientConsentAccepted.value = false;
    multiClientConsentAcceptedAt.value = '';
    if (multiClientUpfrontPlan.value) {
      multiClientPlanChoice.value = 'one';
      multiClientUpfrontPlan.value = false;
    }
  }
};

const initializeFieldValues = () => {
  if (!currentDoc.value) return;
  const values = currentFieldValues.value;
  const prefill = getPrefillMap();
  currentFieldDefinitions.value.forEach((field) => {
    const prefillKey = resolvePrefillKey(field);
    const prefillValue = prefillKey ? prefill[prefillKey] : undefined;
    const existing = values[field.id];
    const isEmpty = existing === undefined || existing === null || existing === '';
    const fallbackValue = getDocumentFieldFallbackValue(field);
    if (isEmpty && prefillValue !== undefined && prefillValue !== null && prefillValue !== '') {
      if (field.type === 'checkbox') {
        values[field.id] = prefillValue === true || prefillValue === 'true' || prefillValue === 1;
      } else if (field.type === 'select' || field.type === 'radio') {
        const options = Array.isArray(field.options) ? field.options : [];
        const optionValues = options.map((opt) => String(opt.value ?? opt.label ?? '')).filter(Boolean);
        const stringVal = String(prefillValue);
        values[field.id] = optionValues.length === 0 || optionValues.includes(stringVal) ? stringVal : '';
      } else {
        values[field.id] = String(prefillValue);
      }
      return;
    }
    if (isEmpty && fallbackValue) {
      values[field.id] = String(fallbackValue);
      return;
    }
    const keyNorm = String(prefillKey || '').trim().toLowerCase();
    if (field.type === 'date' && (field.autoToday || keyNorm === 'date')) {
      values[field.id] = new Date().toISOString().slice(0, 10);
    } else if (field.type === 'checkbox') {
      if (!(field.id in values)) values[field.id] = field.defaultChecked === true;
    } else if (field.type === 'select' || field.type === 'radio') {
      if (!(field.id in values)) values[field.id] = '';
    } else if (!(field.id in values)) {
      values[field.id] = '';
    }
  });
};

const stepQuestionFields = computed(() => {
  const current = currentFlowStep.value;
  if (current?.type !== 'questions' || !Array.isArray(current.fields)) return [];
  const stepVis = String(current.visibility || 'always').trim().toLowerCase();
  if (stepVis === 'new_client_only' && isExistingClientByMatch.value) return [];
  const fields = normalizeIntakeSexFields(current.fields || []).filter((f) => {
    const key = String(f?.key || '').trim();
    if (usesSchoolChildDetails.value && childDetailKind(f) && intakeForSelf.value !== true) return false;
    if (!key && f?.type !== 'info') return false;
    const scope = String(f?.scope || 'submission').trim().toLowerCase();
    if (intakeForSelf.value && scope === 'guardian') return false;
    if (!intakeForSelf.value && scope === 'self') return false;
    if (intakeForSelf.value && instrumentIdForField(f) === 'psc17') return false;
    const collected = new Set([
      'legal_first_name',
      'legal_last_name',
      'date_of_birth',
      'phone_number',
      'email_address',
      'guardian_legal_first',
      'guardian_last_name',
      'guardian_legal_last',
      'guardian_email',
      'guardian_phone',
      'guardian_relationship_to_child',
      'client_first',
      'client_last',
      'client_full_name',
      'client_name',
      'child_dob',
      'child_date_of_birth',
      'child_legal_first',
      'child_legal_last',
      'child_preferred_name'
    ]);
    const alreadyStarted = !!(
      guardianFirstName.value
      || guardianEmail.value
      || starterDob.value
      || clients.value.some((c) => String(c?.firstName || '').trim())
    );
    if (collected.has(key) && alreadyStarted) {
      return false;
    }
    if (f?.sexPlus) return false;
    return true;
  });
  const hadParentScreen = (current.fields || []).some((f) => instrumentIdForField(f) === 'psc17');
  if (intakeForSelf.value === true && hadParentScreen && !fields.some((f) => ['phqa', 'gad7'].includes(instrumentIdForField(f)))) {
    const supplied = link.value?.self_adolescent_screens;
    const screens = Array.isArray(supplied) && supplied.length ? supplied : adolescentSelfScreenFields();
    return [...fields, ...screens];
  }
  return fields;
});

const questionValues = computed(() => {
  const step = currentFlowStep.value;
  const idx = step?.clientIndex;
  if (Number.isInteger(idx)) {
    if (!intakeResponses.clients[idx]) intakeResponses.clients[idx] = {};
    return intakeResponses.clients[idx];
  }
  const audience = String(step?.audience || '').trim().toLowerCase();
  const scope = String(step?.fields?.[0]?.scope || step?.scope || '').trim().toLowerCase();
  if (audience === 'guardian' || scope === 'guardian') {
    if (!intakeResponses.guardian || typeof intakeResponses.guardian !== 'object') {
      intakeResponses.guardian = {};
    }
    return intakeResponses.guardian;
  }
  return intakeResponses.submission;
});

const isQuestionVisible = (field, values = {}) => {
  const fv = String(field?.visibility || 'always').trim().toLowerCase();
  if (fv === 'new_client_only' && isExistingClientByMatch.value) return false;
  return matchesShowIf(field?.showIf, values);
};

const visibleQuestionFields = computed(() => {
  const seen = new Set();
  return stepQuestionFields.value.filter((f) => {
    if (!isQuestionVisible(f, interviewShowIfValues.value)) return false;
    const key = String(f?.key || '').trim();
    if (key && seen.has(key)) return false;
    if (key) seen.add(key);
    return true;
  });
});

/** Legacy identity-page dump. Paged `questions` steps render on their own flow page. */
const visibleStandaloneQuestionFields = computed(() => []);

const currentQuestionRows = computed(() => {
  const rows = [];
  let lastSection = '';
  let lastScreen = '';
  for (const field of visibleQuestionFields.value || []) {
    const screen = /^(psc|phqa|phq9|gad7)_\d+$/i.test(String(field?.key || ''))
      ? (OFFICE_INSTRUMENT_META[instrumentIdForField(field)]?.title || '')
      : '';
    if (screen && screen !== lastScreen) {
      rows.push({ section: screen, field: null, screen: true });
      lastSection = screen;
    }
    lastScreen = screen;
    const section = String(field?.section || '').trim();
    if (section && section !== lastSection) {
      rows.push({ section, field: null });
      lastSection = section;
    }
    rows.push({ section: '', field });
  }
  return rows;
});

const currentFlowStepHelperText = computed(() => {
  const raw = currentFlowStep.value?.helperText || currentFlowStep.value?.description || '';
  return raw ? remapChildWordingForAdultClient(interpolateChildTokens(tx(raw))) : '';
});
const showInterviewPageLead = computed(() => {
  if (!currentFlowStepHelperText.value) return false;
  const type = String(currentFlowStep.value?.type || '');
  if (isPacketSectionStepType(type)) return false;
  if (type === 'smart_disclosure' || type === 'disclosure') return false;
  return true;
});
function remapChildWordingForAdultClient(text) {
  if (!enrollmentUsesAdultClientWording.value || !text) return text;
  return String(text)
    .replace(/\bwho your child is\b/gi, 'who this person is')
    .replace(/\bwho this child is\b/gi, 'who this person is')
    .replace(/\bthis child\b/gi, 'this person')
    .replace(/\byour child\b/gi, 'this person')
    .replace(/\bchild\b/gi, 'client')
    .replace(/\bniño(?:\/a)?\b/gi, 'cliente')
    .replace(/\bhijo(?:\/a)?\b/gi, 'cliente')
    .replace(/\bdependiente\b/gi, 'cliente');
}

const currentFlowStepWhyWeAsk = computed(() => {
  const raw = currentFlowStep.value?.whyWeAsk || '';
  return raw ? remapChildWordingForAdultClient(interpolateChildTokens(tx(raw))) : '';
});
const currentFlowStepTitle = computed(() => {
  const raw = currentFlowStep.value?.label || '';
  return interpolateChildTokens(tx(raw) || raw);
});

const currentInterviewPageTitle = computed(() => {
  const s = currentFlowStep.value;
  const type = String(s?.type || '');
  if (type === 'document') return t('document');
  if (type === 'upload') return tx(s?.label) || t('upload');
  if (type === 'school_roi') return t('schoolRoi');
  if (type === 'smart_disclosure' || type === 'disclosure') return tx(s?.label) || tx('Disclosure Statement');
  if (isPacketSectionStepType(type)) return tx(s?.label) || packetSectionTitleForStep(s);
  if (type === 'registration') return tx(s?.label) || t('registration');
  if (type === 'guardian_waiver') return tx(s?.label) || t('guardianWaiversSafety');
  if (type === 'package_selection') return tx(s?.label) || tx('Select a package');
  if (type === 'insurance_info') {
    if (isPaymentOnlyEnrollmentChannel.value || s?.paymentOnly) {
      return tx(s?.label) || tx('Payment Information');
    }
    return tx(s?.label) || t('insuranceInformation') || tx('Insurance & Payment Information');
  }
  if (type === 'payment_collection') return tx(s?.label) || t('paymentInformation');
  if (type === 'communications') return tx(s?.label) || t('communicationPreferences');
  if (type === 'reminder_contacts') return tx(s?.label) || tx('Who should get appointment reminders?');
  if (type === 'provider_match') return tx(s?.label) || tx('Choose a provider');
  if (type === 'family_roster') return tx(s?.label) || tx('Your Family');
  if (type === 'demographics') return tx(s?.label) || t('demographics');
  if (type === 'clinical_questions') return currentFlowStepTitle.value || t('clinicalQuestions');
  if (type === 'references') return tx(s?.label) || t('professionalReferences');
  if (type === 'child_review') return currentFlowStepTitle.value || tx('Dependent Review');
  if (type === 'questions') return currentFlowStepTitle.value || t('questions');
  return currentFlowStepTitle.value || tx(s?.label) || t('questions');
});

const defaultHelpBlocks = computed(() => ([
  { id: 'care', icon: '💚', title: t('personalizedCare'), body: t('personalizedCareBody') },
  { id: 'secure', icon: '🔒', title: t('privateAndSecure'), body: t('privateAndSecureBody') },
  { id: 'control', icon: '🌿', title: t('youreInControl'), body: t('youreInControlBody') }
]));

const whoForHelpBlocks = computed(() => ([
  { id: 'why', icon: '💚', title: t('whyWeAsk'), body: t('whyWeAskWhoFor') },
  ...defaultHelpBlocks.value.slice(1)
]));

const basicsHelpBlocks = computed(() => ([
  { id: 'why', icon: '💚', title: t('whyWeAsk'), body: t('whyWeAskBasics') },
  ...defaultHelpBlocks.value.slice(1)
]));

const flowStepHelpBlocks = computed(() => {
  const why = currentFlowStepWhyWeAsk.value;
  const blocks = why
    ? [{ id: 'why', icon: '💚', title: t('whyWeAsk'), body: why }]
    : [{ id: 'next', icon: '✨', title: t('almostThere'), body: t('almostThereBody') }];
  return [...blocks, defaultHelpBlocks.value[1], defaultHelpBlocks.value[2]];
});

const flowStepOwnsContinue = computed(() => {
  const type = String(currentFlowStep.value?.type || '');
  return type === 'school_roi'
    || type === 'smart_disclosure'
    || type === 'disclosure'
    || isPacketSectionStepType(type);
});

const officeHelpColumnVisible = computed(() => {
  if (!isOfficeInDepthIntake.value || step.value !== 2) return false;
  const type = String(currentFlowStep.value?.type || '');
  if (type === 'document' || type === 'smart_disclosure' || type === 'disclosure') return false;
  if (isPacketSectionStepType(type)) return false;
  return true;
});

const showIntakePagerFooter = computed(() => {
  if (!isOfficeInDepthIntake.value) return false;
  if (loading.value || fatalError.value) return false;
  if (step.value === WHO_FOR_STEP) return false;
  if (step.value === 1 && !isSmartSchoolRoi.value && !isSmartDisclosure.value) return true;
  if (step.value === 2) return true;
  return false;
});

const showIntakeBackButton = computed(() => {
  if (loading.value || fatalError.value) return false;
  if (isJobApplication.value) return false;
  return step.value === WHO_FOR_STEP || step.value === 1 || step.value === 2;
});

const intakePagerLabel = computed(() => {
  const pages = isOfficeInDepthIntake.value ? (dfProgressSteps.value || []) : (flowSteps.value || []);
  if (!pages.length) return '';
  const raw = isOfficeInDepthIntake.value
    ? Number(dfProgressIndex.value || 0) + 1
    : Number(currentFlowIndex.value || 0) + 1;
  const page = Math.min(Math.max(raw, 1), pages.length);
  return intakeLocale.value === 'es'
    ? `Paso ${page} de ${pages.length}`
    : `Step ${page} of ${pages.length}`;
});

const intakePagerPrimaryLabel = computed(() => {
  if (step.value === WHO_FOR_STEP) return t('continueToIntakePacket');
  if (step.value === 1) return consentLoading.value ? t('saving') : t('iConsentContinue');
  if (step.value === 2) return submitLoading.value ? t('submitting') : (flowAdvancePending.value || insuranceContinuePending.value) ? t('saving') : currentFlowContinueLabel.value;
  return t('continue');
});

const intakePagerPrimaryDisabled = computed(() => {
  if (step.value === WHO_FOR_STEP) return false;
  if (step.value === 1) return consentLoading.value;
  if (step.value === 2) return submitLoading.value || flowAdvancePending.value || insuranceContinuePending.value || isUploadStepBlockingContinue.value;
  return false;
});

function handleIntakePagerContinue() {
  if (step.value === WHO_FOR_STEP) {
    continueWhoFor();
    return;
  }
  if (step.value === 1) {
    submitConsent();
    return;
  }
  if (step.value === 2) {
    handleCurrentFlowContinue();
  }
}
function enrollmentParticipantIsAdult(person) {
  const raw = String(person?.dateOfBirth || person?.dob || person?.date_of_birth || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const today = new Date().toISOString().slice(0, 10);
  let age = Number(today.slice(0, 4)) - Number(raw.slice(0, 4));
  if (today.slice(5) < raw.slice(5)) age -= 1;
  return age >= 18;
}

const enrollmentUsesAdultClientWording = computed(() => {
  if (isTutoringEnrollment.value || serviceSubject.value === 'representative') return true;
  if (['couple', 'family', 'self'].includes(serviceSubject.value)) return false;
  const idx = Number.isInteger(currentFlowStep.value?.clientIndex)
    ? currentFlowStep.value.clientIndex
    : 0;
  return enrollmentParticipantIsAdult(clients.value?.[idx] || clients.value?.[0]);
});

const currentChildBanner = computed(() => {
  if (!Number.isInteger(currentFlowStep.value?.clientIndex)) return '';
  const i = currentFlowStep.value.clientIndex;
  const total = Math.max(clients.value.length, 1);
  const child = sharedSigningRoster.value[i];
  const member = ['family', 'couple'].includes(serviceSubject.value);
  const adultClient = enrollmentUsesAdultClientWording.value;
  const label = intakeLocale.value === 'es'
    ? `Respondiendo para ${member ? 'el miembro' : adultClient ? 'el cliente' : 'el dependiente'} ${i + 1} de ${total}`
    : `Answering for ${member ? 'member' : adultClient ? 'client' : 'child'} ${i + 1} of ${total}`;
  return `${label} — ${child?.fullName || childDisplayName(i)}${child?.dateOfBirth ? ` · ${formatDateForDisplay(child.dateOfBirth) || child.dateOfBirth}` : ''}`;
});
const reviewAddConsentOpen = ref(false);
const currentChildReviewName = computed(() => {
  const idx = currentFlowStep.value?.clientIndex;
  if (!Number.isInteger(idx)) return tx(enrollmentUsesAdultClientWording.value ? 'this client' : 'this child');
  const bag = intakeResponses.clients?.[idx] || {};
  const ident = clients.value?.[idx] || {};
  const first = String(bag.child_preferred_name || ident.firstName || bag.child_legal_first || '').trim();
  const last = String(ident.lastName || bag.child_legal_last || '').trim();
  const middle = String(ident.middleName || bag.child_legal_middle || '').trim();
  return [first, middle, last].filter(Boolean).join(' ') || childDisplayName(idx);
});
const formatReviewValue = (raw, fieldKey = '') => {
  if (raw == null || raw === '') return '—';
  const labelFor = (value) => {
    const v = String(value ?? '').trim();
    if (!v) return '';
    const fields = (flowSteps.value || []).flatMap((s) => s?.fields || []);
    const field = fields.find((f) => f?.key === fieldKey)
      || fields.find((f) => (f?.options || []).some((o) => String(o.value || o.label) === v));
    const opt = (field?.options || []).find((o) => String(o.value || o.label) === v);
    if (opt?.label) return txOption(opt);
    return v.replace(/_/g, ' ');
  };
  if (Array.isArray(raw)) {
    const parts = raw.map((item) => labelFor(item)).filter(Boolean);
    return parts.length ? parts.join(', ') : '—';
  }
  return labelFor(raw);
};
const editSchoolReviewChild = (index) => {
  const target = flowSteps.value.findIndex(step => step.clientIndex === index);
  if (target >= 0) currentFlowIndex.value = target;
};
const currentChildReviewRows = computed(() => {
  const idx = currentFlowStep.value?.clientIndex;
  const bag = Number.isInteger(idx) ? (intakeResponses.clients?.[idx] || {}) : {};
  const firstText = (...keys) => {
    for (const key of keys) {
      const val = bag[key];
      if (Array.isArray(val) && val.length) return formatReviewValue(val, key);
      if (val != null && String(val).trim() !== '') return formatReviewValue(val, key);
    }
    return '—';
  };
  return [
    { label: 'Name / DOB', value: [currentChildReviewName.value,
      formatDateForDisplay(bag.member_date_of_birth || bag.child_dob || clients.value[idx]?.dateOfBirth)].filter(Boolean).join(' · ') || '—' },
    { label: 'Why seeking support', value: firstText('main_reason_and_concerns', 'main_reason_seeking', 'most_concerned_about') },
    { label: 'Why now', value: firstText('why_seeking_now') },
    { label: 'Primary concerns', value: firstText('biggest_concern_now', 'presenting_concerns') },
    { label: 'What helping would look like', value: firstText('therapy_working_well_looks_like', 'notice_at_home_or_school', 'actually_helping') },
    { label: 'Interests & strengths', value: firstText('child_interests_and_strengths', 'child_interests', 'child_strengths') },
    { label: 'How they usually communicate', value: firstText('how_child_usually') },
    { label: 'Current functioning', value: firstText('hardest_everyday', 'life_sleep') },
    { label: 'School', value: firstText('school_name', 'child_school') || bag.learning?.schoolName || '—' },
    { label: 'Grade', value: firstText('school_grade', 'child_grade') || bag.learning?.grade || '—' },
    { label: 'Peer concerns', value: firstText('peer_concerns') },
    { label: 'Medical', value: firstText('medical_know', 'medical_condition', 'taking_medication') },
    { label: 'Prior treatment', value: firstText('prior_services_know', 'received_counseling', 'prior_services') },
    { label: 'Safety', value: bag.clinicalSafetyAlert ? tx('Needs attention before first appointment') : firstText('self_harm', 'talked_wanting_to_die') },
    { label: 'Tell provider before first meeting', value: firstText('child_would_tell_provider') },
    { label: 'Questionnaires', value: formatReviewValue([
      Array.from({length: 17}, (_, i) => bag[`psc_${i + 1}`]).every(value => value !== null && value !== undefined && String(value).trim() !== '')
        ? tx('PSC-17 complete')
        : Array.from({length: 17}, (_, i) => bag[`psc_${i + 1}`]).some(value => value !== null && value !== undefined && String(value).trim() !== '') ? tx('PSC-17 started') : null,
      bag.send_child_depression === 'send' ? tx('Depression questionnaire: send to the child') : null,
      bag.send_child_anxiety === 'send' ? tx('Anxiety questionnaire: send to the child') : null
    ].filter(Boolean)) },
    { label: 'Service format', value: firstText('preferred_service_format') },
    { label: 'Schedule preferences', value: firstText('days_that_work', 'times_that_work', 'earliest_availability') },
    { label: 'Provider fit notes', value: firstText('provider_good_fit', 'provider_comfort', 'preferred_office_provider_summary') }
  ];
});
const jumpToChildFirstPage = (clientIndex) => {
  const idx = (flowSteps.value || []).findIndex(
    (s) => s?.clientIndex === clientIndex && String(s?.sourceId || s?.id || '').includes('about_child')
  );
  if (idx >= 0) currentFlowIndex.value = idx;
};
const editCurrentChildIntake = () => {
  const idx = currentFlowStep.value?.clientIndex;
  if (Number.isInteger(idx)) jumpToChildFirstPage(idx);
};
const addAnotherChildFromReview = () => {
  if (isCoGuardianInvitee.value) return;
  if (!multiClientConsentAccepted.value) {
    reviewAddConsentOpen.value = true;
    multiClientPlanChoice.value = 'multiple';
    return;
  }
  addClient();
  const newIndex = clients.value.length - 1;
  nextTick(() => jumpToChildFirstPage(newIndex));
};
const acceptReviewAddChild = () => {
  if (isCoGuardianInvitee.value) return;
  acceptMultiClientConsent();
  reviewAddConsentOpen.value = false;
  const newIndex = clients.value.length - 1;
  nextTick(() => jumpToChildFirstPage(newIndex));
};
const showClinicalSafetyBanner = computed(() =>
  isClinicalSafetyPositive(interviewShowIfValues.value)
    || matchesShowIf({ fieldKey: 'unusual_experiences_unsafe', equals: 'yes' }, interviewShowIfValues.value)
);

const providerMatchOnClinicalHold = computed(() => showClinicalSafetyBanner.value);

const isCurrentStepPrivateSafety = computed(() => {
  const step = currentFlowStep.value;
  if (!step) return false;
  if (step.privatePerPartner || step.privateToRespondent) return true;
  const fields = Array.isArray(step.fields) ? step.fields : [];
  return fields.some((f) => isPrivateIntakeField(f));
});

const applyRegistrationAccountState = (exists) => {
  ensureRegistrationMaps();
  intakeResponses.submission.registration_account_state = exists ? 'existing' : 'new';
  intakeResponses.submission.registration_has_account = !!exists;
};

const lookupRegistrationAccount = async () => {
  registrationAccountLookupChecked.value = false;
  registrationAccountExists.value = false;
  applyRegistrationAccountState(false);
};

watch(guardianFirstName, (val) => {
  if (String(val || '').trim()) consentErrors.guardianFirstName = '';
});
watch(guardianEmail, (val) => {
  if (String(val || '').trim()) consentErrors.guardianEmail = '';
  if (!usesRegistrationFeatures.value) return;
  if (registrationLookupTimer) clearTimeout(registrationLookupTimer);
  const email = String(val || '').trim();
  if (!email || !isValidEmailAddress(email)) {
    registrationAccountLookupChecked.value = false;
    registrationAccountExists.value = false;
    return;
  }
  registrationLookupTimer = setTimeout(() => {
    lookupRegistrationAccount(email);
  }, 350);
});
watch(guardianPhone, (val) => {
  if (String(val || '').trim()) consentErrors.guardianPhone = '';
});
watch(usesRegistrationFeatures, (val) => {
  if (!val) return;
  applyRegistrationAccountState(false);
  const email = String(guardianEmail.value || '').trim();
  if (email && isValidEmailAddress(email)) lookupRegistrationAccount(email);
});
watch(
  () => clients.value?.[0]?.firstName,
  (val) => {
    if (intakeForSelf.value) return;
    if (String(val || '').trim()) consentErrors.clientFirstName = '';
  }
);
watch(
  () => clients.value?.[0]?.lastName,
  (val) => {
    if (intakeForSelf.value) return;
    if (String(val || '').trim()) consentErrors.clientLastName = '';
  }
);

watch(intakeForSelf, (val) => {
  if (!val) return;
  clients.value = [emptyOfficeClient()];
  intakeResponses.clients = [{}];
  consentErrors.clientFirstName = '';
  consentErrors.clientLastName = '';
});

watch(isMedicalRecordsRequest, (val) => {
  if (val) intakeForSelf.value = true;
});

watch(
  () => currentFlowStep.value?.sourceId || currentFlowStep.value?.id,
  (id) => {
    const stepId = String(id || '');
    if (stepId === 'counseling_self_about_you') {
      const sub = intakeResponses.submission;
      if (!sub || typeof sub !== 'object') return;
      if (!sub.legal_first_name && guardianFirstName.value) sub.legal_first_name = guardianFirstName.value;
      if (!sub.legal_last_name && guardianLastName.value) sub.legal_last_name = guardianLastName.value;
      if (!sub.email_address && guardianEmail.value) sub.email_address = guardianEmail.value;
      if (!sub.phone_number && guardianPhone.value) sub.phone_number = guardianPhone.value;
      return;
    }
    if (stepId === 'counseling_dep_about_you' || stepId === 'counseling_family_primary_contact') {
      const g = intakeResponses.guardian;
      if (!g || typeof g !== 'object') return;
      if (!g.guardian_legal_first && guardianFirstName.value) g.guardian_legal_first = guardianFirstName.value;
      if (!g.guardian_legal_last && guardianLastName.value) g.guardian_legal_last = guardianLastName.value;
      if (!g.guardian_email && guardianEmail.value) g.guardian_email = guardianEmail.value;
      if (!g.guardian_phone && guardianPhone.value) g.guardian_phone = guardianPhone.value;
      if (stepId === 'counseling_family_primary_contact') {
        if (!g.pc_legal_first && guardianFirstName.value) g.pc_legal_first = guardianFirstName.value;
        if (!g.pc_legal_last && guardianLastName.value) g.pc_legal_last = guardianLastName.value;
        if (!g.pc_email && guardianEmail.value) g.pc_email = guardianEmail.value;
        if (!g.pc_phone && guardianPhone.value) g.pc_phone = guardianPhone.value;
        if (!g.pc_date_of_birth && starterDob.value) g.pc_date_of_birth = starterDob.value;
      }
      return;
    }
    if (stepId === 'counseling_dep_about_child') {
      const idx = currentFlowStep.value?.clientIndex;
      if (!Number.isInteger(idx)) return;
      if (!intakeResponses.clients[idx]) intakeResponses.clients[idx] = {};
      const bag = intakeResponses.clients[idx];
      const ident = clients.value[idx] || {};
      if (!bag.child_legal_first && ident.firstName) bag.child_legal_first = ident.firstName;
      if (!bag.child_legal_last && ident.lastName) bag.child_legal_last = ident.lastName;
      if (!bag.child_preferred_name && ident.firstName) bag.child_preferred_name = ident.firstName;
      if (!bag.child_dob && (ident.dob || ident.dateOfBirth || (idx === 0 && starterDob.value))) {
        bag.child_dob = ident.dob || ident.dateOfBirth || (idx === 0 ? starterDob.value : '');
      }
    }
  }
);

const buildQuestionPrefillMap = () => {
  const map = {};
  intakeSteps.value.forEach((step) => {
    if (step?.type !== 'questions' || !Array.isArray(step.fields)) return;
    step.fields.forEach((field) => {
      const documentKey = String(field?.documentKey || '').trim();
      const questionKey = field?.key;
      if (!documentKey || !questionKey) return;
      const scope = String(field?.scope || 'submission').toLowerCase();
      const clientValues = intakeResponses.clients?.[0] || {};
      const guardianValues = intakeResponses.guardian || {};
      const submissionValues = intakeResponses.submission || {};
      const value =
        scope === 'client'
          ? clientValues?.[questionKey]
          : scope === 'guardian'
            ? guardianValues?.[questionKey]
            : submissionValues?.[questionKey];
      if (value !== undefined && value !== null && value !== '') {
        map[documentKey] = value;
      }
      if (scope === 'client' && intakeForSelf.value && !map[documentKey]) {
        if (questionKey === 'client_first' && guardianFirstName.value) {
          map[documentKey] = guardianFirstName.value;
        }
        if (questionKey === 'client_last' && guardianLastName.value) {
          map[documentKey] = guardianLastName.value;
        }
      }
    });
  });
  return map;
};

const getPrefillMap = () => {
  const map = {};
  const submission = intakeResponses.submission || {};
  const guardianResponses = intakeResponses.guardian || {};
  const clientResponses = intakeResponses.clients?.[0] || {};
  const intakeKeys = new Set(
    (intakeFields.value || [])
      .map((f) => String(f?.key || '').trim())
      .filter(Boolean)
  );
  const shouldSetRelationship = intakeKeys.has('relationship');
  Object.keys(submission).forEach((key) => {
    if (submission[key] !== undefined && submission[key] !== null && submission[key] !== '') {
      map[key] = submission[key];
    }
  });
  if (guardianFirstName.value) map.guardian_first = guardianFirstName.value;
  if (guardianLastName.value) map.guardian_last = guardianLastName.value;
  if (guardianRelationship.value) map.relationship = guardianRelationship.value;
  if (!map.relationship && guardianResponses.relationship) map.relationship = guardianResponses.relationship;
  if (!map.relationship && shouldSetRelationship) {
    const relKey = Object.keys(guardianResponses).find((k) => normalizeKey(k).includes('relationship'));
    if (relKey && guardianResponses[relKey]) map.relationship = guardianResponses[relKey];
  }
  if (guardianResponses.guardian_first && !map.guardian_first) map.guardian_first = guardianResponses.guardian_first;
  if (guardianResponses.guardian_last && !map.guardian_last) map.guardian_last = guardianResponses.guardian_last;
  if (guardianResponses.guardian_email) map.guardian_email = guardianResponses.guardian_email;
  if (guardianResponses.guardian_phone) map.guardian_phone = guardianResponses.guardian_phone;
  const firstClient = clients.value?.[0] || {};
  const clientFirst = String(firstClient.firstName || '').trim();
  const clientLast = String(firstClient.lastName || '').trim();
  if (clientFirst && !map.client_first) map.client_first = clientFirst;
  if (clientLast && !map.client_last) map.client_last = clientLast;
  if (clientResponses.client_first && !map.client_first) map.client_first = clientResponses.client_first;
  if (clientResponses.client_last && !map.client_last) map.client_last = clientResponses.client_last;
  const questionMap = buildQuestionPrefillMap();
  Object.keys(questionMap).forEach((key) => {
    if (questionMap[key] !== undefined && questionMap[key] !== null && questionMap[key] !== '') {
      map[key] = questionMap[key];
    }
  });
  return map;
};

const resolvePrefillKey = (field) => field?.prefillKey || field?.prefill_key || field?.id || '';

const advanceIntro = () => {
  if (introIndex.value < introScreens.value.length - 1) {
    introIndex.value += 1;
    return;
  }
  goToFirstFormStep();
};

const flowAdvancePending = ref(false);
const nextFlowStep = async () => {
  if (flowAdvancePending.value) return;
  flowAdvancePending.value = true;
  try {
  try { await saveServerProgress({ required: true }); }
  catch { stepError.value = progressSaveError.value; return; }

  if (usesSchoolChildDetails.value && Number.isInteger(currentFlowStep.value?.clientIndex)) {
    const completed = intakeResponses.submission.completedSchoolChildSteps ||= [];
    if (!completed.includes(currentFlowStep.value.id)) completed.push(currentFlowStep.value.id);
  }
  await nextTick();
  if (currentFlowIndex.value < flowSteps.value.length - 1) {
    currentFlowIndex.value += 1;
    if (currentFlowStep.value?.type === 'upload') {
      uploadStepFiles.value = [];
    }
    // Scroll to the top whenever we advance to a new step. Without this,
    // multi-section steps (e.g. Guardian waivers per child, multi-kid
    // demographics) load with the previous step's scroll position retained,
    // dropping the guardian mid-page on a section that isn't the start of
    // the new step. Use 'auto' (instant) so the new step content is visible
    // before the user starts scrolling/clicking.
    if (typeof window !== 'undefined') {
      try {
        window.scrollTo({ top: 0, behavior: 'auto' });
      } catch {
        window.scrollTo(0, 0);
      }
    }
  } else {
    await finalizePacket();
  }
  } finally { flowAdvancePending.value = false; }
};

const onUploadStepFilesChange = (e) => {
  const files = Array.from(e.target?.files || []);
  const step = currentFlowStep.value;
  if (!step || step.type !== 'upload') return;
  const max = Math.max(1, step.maxFiles || 1);
  uploadStepFiles.value = files.slice(0, max);
  if (uploadStepInputRef.value) uploadStepInputRef.value.value = '';
};

const removeUploadStepFile = (idx) => {
  uploadStepFiles.value = uploadStepFiles.value.filter((_, i) => i !== idx);
};

const uploadJobApplicationFile = async (stepObj, file, fallbackId, fallbackLabel) => {
  const stepId = String(stepObj?.id || fallbackId);
  const label = String(stepObj?.label || fallbackLabel);
  const formData = new FormData();
  formData.append('stepId', stepId);
  formData.append('label', label);
  formData.append('replace', '1');
  formData.append('files', file);
  await api.post(`/public-intake/${publicKey}/${submissionId.value}/upload`, formData, {headers:{'x-intake-session':sessionToken.value}});
  uploadStatus[stepId] = true;
};

const onJobResumeFile = (e) => {
  const file = e?.target?.files?.[0] || null;
  jobResumeFile.value = file;
  if (e?.target) e.target.value = '';
};

const onJobCoverFile = (e) => {
  const file = e?.target?.files?.[0] || null;
  jobCoverFile.value = file;
  if (e?.target) e.target.value = '';
};

const replaceJobResume = () => {
  jobResumeFile.value = null;
  jobResumeUploadedName.value = '';
};

const replaceJobCover = () => {
  jobCoverFile.value = null;
  jobCoverUploadedName.value = '';
};

const continueJobApplicationPage1 = async () => {
  stepError.value = '';
  if (!String(guardianFirstName.value || '').trim()
    || !String(guardianLastName.value || '').trim()
    || !String(guardianEmail.value || '').trim()
    || !String(guardianPhone.value || '').trim()) {
    stepError.value = t('applicantRequired') || 'First name, last name, email, and phone are required.';
    return;
  }
  const credMode = String(jobDescriptionSummary.value?.credentialMode || 'none').toLowerCase();
  if (credMode === 'mandatory') {
    if (!String(applicantCredential.value || '').trim() || !String(applicantLicenseNumber.value || '').trim()) {
      stepError.value = 'Credential and license number are required for this role.';
      return;
    }
  }
  if (!jobResumeFile.value && !jobResumeUploadedName.value) {
    stepError.value = 'Please upload your resume.';
    return;
  }
  if (!submissionId.value) {
    stepError.value = 'Session expired. Please start over.';
    return;
  }
  try {
    submitLoading.value = true;
    if (jobResumeFile.value) {
      await uploadJobApplicationFile(jobResumeFlowStep.value, jobResumeFile.value, '_resume', 'Resume');
      jobResumeUploadedName.value = jobResumeFile.value.name;
      jobResumeFile.value = null;
    }
    if (jobCoverFile.value) {
      await uploadJobApplicationFile(jobCoverFlowStep.value, jobCoverFile.value, '_cover_letter', 'Cover Letter');
      jobCoverUploadedName.value = jobCoverFile.value.name;
      jobCoverFile.value = null;
    }
    if (String(coverLetterPastedText.value || '').trim()) {
      if (!intakeResponses.submission.uploadTextByStep || typeof intakeResponses.submission.uploadTextByStep !== 'object') {
        intakeResponses.submission.uploadTextByStep = {};
      }
      intakeResponses.submission.coverLetterText = String(coverLetterPastedText.value || '').trim();
    }
    intakeResponses.submission.fluentLanguages = String(fluentLanguagesInput.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    step.value = 2;
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'auto' });
  } catch (e) {
    stepError.value = e.response?.data?.error?.message || 'Upload failed. Please try again.';
  } finally {
    submitLoading.value = false;
  }
};

const submitJobApplicationPage2 = async () => {
  stepError.value = '';
  const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
  const filled = (referencesEntries.value || []).map((r) => ({
    name: String(r?.name || '').trim(),
    email: String(r?.email || '').trim(),
    relationship: String(r?.relationship || '').trim(),
    organization: String(r?.organization || '').trim(),
    phone: String(r?.phone || '').trim()
  }));
  const withNameEmail = filled.filter((r) => r.name && emailOk(r.email));
  if (withNameEmail.length < 3) {
    stepError.value = 'Please provide a name and valid email for three professional references.';
    return;
  }
  if (!jobDescriptionAcknowledged.value) {
    stepError.value = 'Please acknowledge that you have read the job description.';
    return;
  }
  if (!referenceReleaseAcknowledged.value) {
    stepError.value = 'Please agree to the Reference Release.';
    return;
  }
  if (!String(signatureData.value || '').trim()) {
    stepError.value = 'Please sign the Reference Release.';
    return;
  }
  referencesDigitalFormConsent.value = true;
  referenceContentWaiverAcknowledged.value = true;
  referencesWaived.value = false;
  intakeResponses.submission.referencesConsent = {
    consentVersion: 1, digitalFormAtInterviewOrOffer: true,
    referenceContentWaiverAcknowledged: true, referenceReleaseSigned: true
  };
  intakeResponses.submission.references = filled.filter((r) => r.name || r.email);
  intakeResponses.submission.applicantProfile = {
    hiringNotifications: {...hiringNotifications.value},
    credential: String(applicantCredential.value || '').trim() || null,
    licenseNumber: String(applicantLicenseNumber.value || '').trim() || null,
    bestTimeToContact: String(bestTimeToContact.value || '').trim() || null,
    interviewAvailability: String(interviewAvailability.value || '').trim() || null,
    independentlyCredentialed: independentlyCredentialed.value,
    groupPracticeInsurances: String(groupPracticeInsurances.value || '').trim() || null,
    willingToSupervise: !!willingToSupervise.value
  };
  intakeResponses.submission.referenceReleaseSignature = String(signatureData.value || '').trim() || null;
  await finalizePacket();
};

const completeUploadStep = async () => {
  const s = currentFlowStep.value;
  if (!s || s.type !== 'upload') return;
  const usingPasteMode = isUploadPasteEnabled.value && coverLetterInputMode.value === 'paste';
  if (s.required && !usingPasteMode && uploadStepFiles.value.length === 0) {
    stepError.value = 'Please select at least one file to upload.';
    return;
  }
  if (s.required && usingPasteMode && !String(coverLetterPastedText.value || '').trim()) {
    stepError.value = isResumeStep.value
      ? 'Please paste your resume text before continuing.'
      : 'Please paste your text before continuing.';
    return;
  }
  if (!s.required && !usingPasteMode && uploadStepFiles.value.length === 0) {
    stepError.value = '';
    await nextFlowStep();
    return;
  }
  if (!submissionId.value) {
    stepError.value = 'Session expired. Please start over.';
    return;
  }
  try {
    submitLoading.value = true;
    stepError.value = '';
    if (!usingPasteMode) {
      const formData = new FormData();
      formData.append('stepId', s.id);
      formData.append('label', s.label || 'Upload');
      uploadStepFiles.value.forEach((f) => {
        formData.append('files', f);
      });
      await api.post(`/public-intake/${publicKey}/${submissionId.value}/upload`, formData, {headers:{'x-intake-session':sessionToken.value}});
      uploadStatus[s.id] = true;
    } else {
      uploadStatus[s.id] = true;
      const pastedText = String(coverLetterPastedText.value || '').trim();
      if (!intakeResponses.submission.uploadTextByStep || typeof intakeResponses.submission.uploadTextByStep !== 'object') {
        intakeResponses.submission.uploadTextByStep = {};
      }
      intakeResponses.submission.uploadTextByStep[s.id] = pastedText;
      if (isCoverLetterStep.value) intakeResponses.submission.coverLetterText = pastedText;
      if (isResumeStep.value) intakeResponses.submission.resumeText = pastedText;
    }
    uploadStepFiles.value = [];
    await nextFlowStep();
  } catch (e) {
    stepError.value = e.response?.data?.error?.message || 'Upload failed. Please try again.';
  } finally {
    submitLoading.value = false;
  }
};

const scrollReferencesStepErrorIntoView = () => {
  nextTick(() => {
    const el = document.querySelector('.public-intake .error, .intake-card .error, .step .error');
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  });
};

const completeReferencesStep = () => {
  const s = currentFlowStep.value;
  if (!s || s.type !== 'references') return;
  const minimum = Math.max(1, Number(s.minReferences || 3) || 3);
  const provided = referencesEntries.value
    .map((r) => ({
      name: String(r?.name || '').trim(),
      relationship: String(r?.relationship || '').trim(),
      organization: String(r?.organization || '').trim(),
      phone: String(r?.phone || '').trim(),
      email: String(r?.email || '').trim()
    }))
    .filter((r) => r.name || r.email || r.phone || r.organization || r.relationship);
  if (!referencesWaived.value && provided.length < minimum) {
    stepError.value = `Please provide at least ${minimum} professional references, or select the waiver option.`;
    scrollReferencesStepErrorIntoView();
    return;
  }
  if (!referencesWaived.value) {
    if (!referencesDigitalFormConsent.value) {
      stepError.value = 'Please confirm consent for digital reference forms before continuing.';
      scrollReferencesStepErrorIntoView();
      return;
    }
    if (!referenceContentWaiverAcknowledged.value) {
      stepError.value = 'Please acknowledge the confidentiality statement before continuing.';
      scrollReferencesStepErrorIntoView();
      return;
    }
    const emailOk = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
    const firstMin = provided.slice(0, minimum);
    for (const r of firstMin) {
      if (!emailOk(r.email)) {
        stepError.value = `A valid email is required for each of the first ${minimum} professional references.`;
        scrollReferencesStepErrorIntoView();
        return;
      }
    }
  }
  intakeResponses.submission.references = provided;
  intakeResponses.submission.referencesWaived = !!referencesWaived.value;
  intakeResponses.submission.referencesConsent = {
    consentVersion: 1,
    digitalFormAtInterviewOrOffer: !!referencesDigitalFormConsent.value,
    referenceContentWaiverAcknowledged: !!referenceContentWaiverAcknowledged.value
  };
  stepError.value = '';
  void nextFlowStep();
};

const loadAgencyRegistrationCatalog = async () => {
  if (!usesRegistrationFeatures.value || !publicKey) return;
  try {
    const r = await api.get(`/public-intake/${publicKey}/registration-catalog`);
    agencyRegistrationCatalog.value = Array.isArray(r.data?.items) ? r.data.items : [];
  } catch {
    agencyRegistrationCatalog.value = [];
  }
};

const preselectLinkedCompanyEvent = (regStep) => {
  const stepId = String(regStep?.id || '').trim();
  if (!stepId) return;
  if (getRegistrationSelectionIds(stepId).length) return;
  const opts = currentRegistrationOptions.value;
  if (!Array.isArray(opts) || !opts.length) return;
  const ceid = Number(link.value?.company_event_id || 0) || null;
  // Prefer matching the link's locked company_event_id across source types
  // (agency_catalog OR manual options). This was previously only checking the
  // agency_catalog-shaped id ("cat_company_event_<id>"), which left manual
  // single-event registration links with a hidden picker AND no selection —
  // the parent would tap "Next" on the 2nd page and hit
  // "Please select at least one option" even though there was nothing to pick.
  if (ceid) {
    const matchingByEntity = opts.find((o) =>
      ['company_event', 'event'].includes(String(o.entityType || '').toLowerCase())
      && Number(o.entityId) === ceid
    );
    if (matchingByEntity?.id) {
      setRegistrationSelectionIds(stepId, [String(matchingByEntity.id)]);
      return;
    }
  }
  // When the picker would be hidden because only one option exists AND the
  // link is locked to that event, auto-select it so validation never trips.
  if (opts.length === 1 && ceid) {
    setRegistrationSelectionIds(stepId, [String(opts[0].id)]);
  }
};

let skippingEmptyFlowStep = false;
watch(
  () => `${currentFlowIndex.value}:${String(currentFlowStep.value?.type || '')}:${String(currentFlowStep.value?.id || '')}`,
  async (id, prev) => {
    if (id === prev) return;
    skipConfirmActive.value = false;
    skipConfirmKeys.value = [];
    if (skippingEmptyFlowStep) return;
    const type = String(currentFlowStep.value?.type || '');
    if (isQuestionnaireFlowStep(currentFlowStep.value)) return;
    const emptyQuestions = type === 'questions' && currentFlowStep.value?.sourceId!=='learning-enrollment' && currentFlowStep.value?.id!=='learning-enrollment' && !visibleQuestionFields.value.length;
    const emptyClinical = type === 'clinical_questions' && !visibleClinicalFields.value.length;
    if (!emptyQuestions && !emptyClinical) return;
    skippingEmptyFlowStep = true;
    try {
      await nextTick();
      if (isQuestionnaireFlowStep(currentFlowStep.value)) return;
      if (type === 'questions' && visibleQuestionFields.value.length) return;
      if (type === 'clinical_questions' && visibleClinicalFields.value.length) return;
      await nextFlowStep();
    } finally {
      skippingEmptyFlowStep = false;
    }
  }
);

// Clear the previous page's errors before the new page's validation writes one.
watch(() => currentFlowStep.value?.id, () => {
  stepError.value = '';
  missingRequiredQuestionKeys.value = [];
}, { flush: 'sync' });

watch(currentFlowStep, async (flowStep) => {
  const step = flowStep;
  if (usesSchoolChildDetails.value && SHARED_SIGNING_STEP_TYPES.has(step?.type)) {
    if (!validateSchoolChildDetails()) schoolChildDetailsOpen.value = true;
    const missingChildStep = firstIncompleteSchoolChildStep();
    if (missingChildStep >= 0) {
      currentFlowIndex.value = missingChildStep;
      return;
    }
  }
  if (String(step?.type || '') === 'questions') {
    await nextTick();
    applyQuestionDefaults();
  }
  scrollIntakeViewportToTop();
  if (isPacketSectionStepType(step?.type)) {
    const key = PACKET_SECTION_STEP_TO_KEY[String(step?.type || '').trim().toLowerCase()];
    await ensurePacketSectionContext(key);
  }
  if (step?.type === 'smart_disclosure' || step?.type === 'disclosure') {
    await ensureDisclosureContext();
  }
  if (step?.type === 'communications' && canEditIntakeLegal.value) {
    seedOfficeCommsDraft();
  }
  if (step?.type === 'reminder_contacts') {
    seedReminderContacts();
  }
  if (step?.type === 'provider_match') {
    stampClinicalReviewOnSubmission();
    if (!providerMatchOnClinicalHold.value) {
      await loadOfficeIntakeProviders();
    }
  }
  if (step?.type === 'family_roster') {
    seedFamilyRosterFromClients();
  }
  if (step?.type === 'upload') {
    uploadStepFiles.value = [];
    coverLetterInputMode.value = 'upload';
    coverLetterPastedText.value = '';
  }
  if (step?.type === 'registration') {
    ensureRegistrationMaps();
    const stepId = String(step?.id || '').trim();
    if (!stepId) return;
    const lookupField = ['email', 'phone', 'client_id'].includes(String(step?.existingLookupField || ''))
      ? String(step.existingLookupField)
      : 'email';
    const participant = getRegistrationParticipant(stepId);
    setRegistrationParticipant(stepId, { lookupField: participant.lookupField || lookupField });
    const hasIds = Array.isArray(intakeResponses.submission.registrationSelectionIdsByStep?.[stepId]);
    if (!hasIds) {
      const existingSelections = Array.isArray(intakeResponses.submission.registrationSelectionsByStep?.[stepId])
        ? intakeResponses.submission.registrationSelectionsByStep[stepId]
        : [];
      const ids = existingSelections.map((s) => String(s?.optionId || '')).filter(Boolean);
      if (ids.length) {
        intakeResponses.submission.registrationSelectionIdsByStep[stepId] = ids;
      }
    }
    if (String(step.sourceType || '') === 'agency_catalog') {
      if (!agencyRegistrationCatalog.value.length) {
        await loadAgencyRegistrationCatalog();
      }
      await nextTick();
      preselectLinkedCompanyEvent(step);
    } else {
      // Manual-option registration steps also benefit from preselect when the
      // link is locked to a single event. Without this, manual links produced
      // the "please select at least one option" error reported by parents.
      await nextTick();
      preselectLinkedCompanyEvent(step);
    }

    // If, after loading, the registration step still has zero options AND
    // nothing is preselected, auto-advance past it instead of leaving the
    // parent stranded with "Please select at least one option" on a step
    // that has nothing to pick from. This is the behaviour parents reported
    // on multi-child packets where a sibling-bound registration step had
    // no remaining options.
    await nextTick();
    const hasOptions = Array.isArray(currentRegistrationOptions.value)
      && currentRegistrationOptions.value.length > 0;
    const hasSelection = getRegistrationSelectionIds(stepId).length > 0;
    if (!hasOptions && !hasSelection) {
      await nextFlowStep();
    }
  }
});

watch(currentDoc, async () => {
  reviewPage.value = 1;
  reviewTotalPages.value = 0;
  canProceed.value = currentDoc.value?.template_type !== 'pdf';
  signatureData.value = '';
  pageNotice.value = '';
  syncClientNamesToResponses();
  initializeFieldValues();
  await ensureTemplateHtml(currentDoc.value);
  await loadPdfPreview();
});

watch(
  questionValues,
  () => {
    if (!missingRequiredQuestionKeys.value.length) return;
    const stillMissing = new Set(
      visibleQuestionFields.value
        .filter((field) => isQuestionValueMissing(field))
        .map((field) => String(field.key || '').trim())
        .filter(Boolean)
    );
    missingRequiredQuestionKeys.value = missingRequiredQuestionKeys.value.filter((key) => stillMissing.has(key));
  },
  { deep: true }
);

watch(
  () => [step.value, currentFlowIndex.value, currentDocIndex.value],
  () => {
    if (!(step.value === 2 && currentFlowStep.value?.type === 'questions')) {
      missingRequiredQuestionKeys.value = [];
    }
    syncMobileStepScroll();
  }
);

watch(communications, () => {
  if (isRestoringDraft.value) return;
  intakeResponses.submission.communicationDraft = { ...communications, version: communicationConsent.value?.version, emailNoticeVersion: communicationsEmailNoticeVersion.value };
}, { deep: true });

watch(
  () => ({
    sessionToken: sessionToken.value,
    submissionId: submissionId.value,
    step: step.value,
    introIndex: introIndex.value,
    currentFlowIndex: currentFlowIndex.value,
    intakeForSelf: intakeForSelf.value,
    organizationId: organizationId.value,
    guardianFirstName: guardianFirstName.value,
    guardianLastName: guardianLastName.value,
    guardianEmail: guardianEmail.value,
    guardianPhone: guardianPhone.value,
    guardianRelationship: guardianRelationship.value,
    otherGuardian: snapshotOtherGuardian(otherGuardian),
    clients: clients.value,
    intakeResponses,
    embeddedSmartSchoolRoi: embeddedSmartSchoolRoi.value,
    embeddedSmartDisclosure: embeddedSmartDisclosure.value,
    packetSectionContexts: packetSectionContexts.value,
    // Include PDF-template field values + per-doc completion so typing in
    // document field overlays triggers a draft save (previously these were
    // reactive but never watched, so Back/refresh silently lost answers).
    fieldValuesByTemplate,
    docStatus,
    // Multi-client plan selection + consent state — without these, the
    // upfront "how many children" answer wasn't bookmarked between steps,
    // so hitting Back and returning could bounce the parent back to the
    // initial prompt with an empty state.
    multiClientPlanChoice: multiClientPlanChoice.value,
    multiClientConsentAccepted: multiClientConsentAccepted.value,
    multiClientConsentAcceptedAt: multiClientConsentAcceptedAt.value,
    multiClientUpfrontPlan: multiClientUpfrontPlan.value
  }),
  () => {
    queueDraftPersist();
  },
  { deep: true }
);

async function createIntakeSession() {
  if (issuedRoiSigningAccess.value?.allowed === false) return false;
  if (coGuardianInviteError.value) { beginError.value = coGuardianInviteError.value; return false; }
  if (sessionToken.value) return true;
  if (requiresCaptchaAtStart.value) {
    if (captchaWidgetFailed.value) {
      beginError.value = t('captchaFailed');
      return false;
    }
    const captchaTokenToSend = String(captchaToken.value || '').trim();
    if (!captchaTokenToSend) {
      beginError.value = t('completeCaptchaToContinue');
      return false;
    }
  }
  const resp = await api.post(`/public-intake/${publicKey}/session`, {
    coGuardianToken: String(route.query.coGuardian || '').trim() || undefined,
    captchaToken: String(captchaToken.value || '').trim() || undefined
  }, { skipGlobalLoading: true });
  const token = String(resp.data?.sessionToken || '').trim();
  if (!token) {
    beginError.value = t('unableToStartSession');
    return false;
  }
  sessionToken.value = token;
  if (resp.data?.submissionId) submissionId.value = resp.data.submissionId;
  await router.replace({ query: { ...route.query, session: token } });
  await resetRecaptchaWidget();
  return true;
}

async function postReminderConsent(consentStatus) {
  const token = String(sessionToken.value || '').trim();
  if (!token) throw new Error(t('unableToStartSession'));
  const firstName = String(
    reminderFirstName.value || guardianFirstName.value || ''
  ).trim();
  const email = String(reminderEmail.value || guardianEmail.value || '').trim();
  const schoolOrganizationId = isSchoolScopedIntake.value
    ? (Number(link.value?.organization_id || organizationInfo.value?.id || 0) || undefined)
    : undefined;
  const { data } = await api.post(
    `/public-intake/${publicKey}/reminder-consent`,
    {
      sessionToken: token,
      consentStatus,
      firstName: firstName || undefined,
      email: email || undefined,
      schoolOrganizationId
    },
    { skipGlobalLoading: true }
  );
  reminderConsentStatus.value = String(data?.consentStatus || consentStatus);
  reminderChoice.value = reminderConsentStatus.value;
  if (data?.deletionToken) reminderDeletionToken.value = String(data.deletionToken);
  showReminderConsentGate.value = false;
  reminderConsentError.value = '';
  return data;
}

async function submitEnrollmentReminderConsent(consentStatus) {
  if (reminderConsentLoading.value) return;
  reminderConsentError.value = '';
  const status = String(consentStatus || '').toLowerCase() === 'agreed' ? 'agreed' : 'declined';
  if (status === 'agreed') {
    const firstName = String(reminderFirstName.value || guardianFirstName.value || '').trim();
    const email = String(reminderEmail.value || guardianEmail.value || '').trim();
    if (!firstName || !email || !isValidEmailAddress(email)) {
      reminderConsentError.value = t('reminderConsentAgreeNeedsContact');
      return;
    }
  }
  reminderConsentLoading.value = true;
  consentLoading.value = true;
  try {
    if (!sessionToken.value) {
      const started = await createIntakeSession();
      if (!started) {
        reminderConsentError.value = beginError.value || t('unableToStartSession');
        return;
      }
    }
    await postReminderConsent(status);
    if (isJobApplication.value) {
      goToFirstFormStep();
    } else if (!skipBrandingIntro.value && introScreens.value.length) {
      step.value = 0;
      introIndex.value = 0;
    } else {
      goToFirstFormStep();
    }
    initializeFieldValues();
    await loadPdfPreview();
  } catch (e) {
    reminderConsentError.value = e.response?.data?.error?.message || t('unableToStartSession');
  } finally {
    reminderConsentLoading.value = false;
    consentLoading.value = false;
  }
}

const beginIntakeSession = async () => {
  if (loading.value || !link.value) return;
  consentLoading.value = true;
  try {
    beginError.value = '';
    const started = await createIntakeSession();
    if (!started) return;
    if (needsEnrollmentReminderConsent.value && !reminderConsentStatus.value) {
      if (guardianFirstName.value && !reminderFirstName.value) {
        reminderFirstName.value = guardianFirstName.value;
      }
      if (guardianEmail.value && !reminderEmail.value) {
        reminderEmail.value = guardianEmail.value;
      }
      showReminderConsentGate.value = true;
      return;
    }
    if (isJobApplication.value) {
      goToFirstFormStep();
    } else if (!skipBrandingIntro.value && introScreens.value.length) {
      step.value = 0;
      introIndex.value = 0;
    } else {
      goToFirstFormStep();
    }
    initializeFieldValues();
    await loadPdfPreview();
  } catch (e) {
    beginError.value = e.response?.data?.error?.message || t('unableToStartSession');
  } finally {
    consentLoading.value = false;
  }
};

const handleSmartRoiCompleted = ({ submissionId: nextSubmissionId, downloadUrl: nextDownloadUrl, emailDelivery, clientBundles }) => {
  submissionId.value = nextSubmissionId || null;
  confirmedSubmissionId.value = nextSubmissionId || null;
  downloadUrl.value = nextDownloadUrl || '';
  emailDeliveryStatus.value = emailDelivery || null;
  clientBundleLinks.value = Array.isArray(clientBundles) ? clientBundles : [];
  step.value = 3;
  clearPersistedDraft();
  if (!downloadUrl.value && !jobApplicationSubmitted.value) {
    pollForDownloadUrl();
  }
};

watch(() => JSON.stringify(sharedSigningRoster.value), (next, previous) => {
  if (!previous || next === previous) return;
  const changed = capture => capture?.sharedSigningChildren
    && !(isCoGuardianInvitee.value
      ? sameInvitedSigningChildren(capture.sharedSigningChildren, JSON.parse(next))
      : JSON.stringify(capture.sharedSigningChildren) === next);
  if (changed(embeddedSmartSchoolRoi.value)) {
    embeddedSmartSchoolRoi.value = null;
    intakeResponses.submission.smartSchoolRoi = null;
  }
  if (changed(embeddedSmartDisclosure.value)) {
    embeddedSmartDisclosure.value = null;
    intakeResponses.submission.smartDisclosure = null;
  }
  for (const [key, capture] of Object.entries(embeddedPacketSections.value || {})) {
    if (changed(capture)) delete embeddedPacketSections.value[key];
  }
  if (documentSigningRoster.value && JSON.stringify(documentSigningRoster.value) !== next) {
    for (const key of Object.keys(docStatus)) docStatus[key] = false;
    documentSigningRoster.value = null;
  }
});

watch([() => communications.smsPreference, () => communications.providerTextingOptIn, guardianPhone], () => {
  if (!communications.recipientPhone && (communications.smsPreference === 'scheduling_only' || communications.providerTextingOptIn === 'yes')) {
    communications.recipientPhone = String(guardianPhone.value || '').trim();
  }
});

watch(guardianEmail, (next, previous) => {
  if (isRestoringDraft.value || String(next || '').trim().toLowerCase() === String(previous || '').trim().toLowerCase() || step.value === 3) return;
  // Clearing/retyping is one signer correction. Keep the reviewed decisions,
  // including a denial, while updating the unsigned draft to the final email.
  const priorRoi = embeddedSmartSchoolRoi.value;
  if (!previous && !priorRoi?.needsResign) return;
  invalidateEnrollmentSignatures(intakeResponses.submission);
  for (const [capture, key] of [[embeddedSmartSchoolRoi, 'smartSchoolRoi'], [embeddedSmartDisclosure, 'smartDisclosure']]) {
    if (capture.value?.signatureData) { capture.value = null; intakeResponses.submission[key] = null; }
  }
  if (priorRoi) {
    embeddedSmartSchoolRoi.value = {
      ...priorRoi, signatureData: null, signatureMeta: null, needsResign: true,
      signer: { ...priorRoi.signer, email: String(next || '').trim() },
      requiredAcknowledgements: Object.fromEntries(Object.keys(priorRoi.requiredAcknowledgements || {}).map(key => [key, null]))
    };
    intakeResponses.submission.smartSchoolRoi = embeddedSmartSchoolRoi.value;
  }
  embeddedPacketSections.value = {};
  intakeResponses.submission.packetSections = {};
  for (const key of Object.keys(docStatus)) docStatus[key] = false;
  documentSigningRoster.value = null;
  lastSignatureData.value = '';
  signatureData.value = '';
  communications.signatureAccepted = false;
  signerRevision.value += 1;
}, { flush: 'sync' });

const handleEmbeddedSchoolRoiInvalidated = ({ smartSchoolRoi } = {}) => {
  if (!smartSchoolRoi) return;
  embeddedSmartSchoolRoi.value = { ...smartSchoolRoi,
    ...(isSharedFamilySigningStep.value ? { sharedSigningChildren: sharedSigningRoster.value } : {}),
    signatureData: null, signatureMeta: null, needsResign: true };
  intakeResponses.submission.smartSchoolRoi = embeddedSmartSchoolRoi.value;
  lastSignatureData.value = '';
  stepError.value = '';
};

const handleEmbeddedSchoolRoiCaptured = async ({ smartSchoolRoi } = {}) => {
  if (smartSchoolRoi && isSharedFamilySigningStep.value) smartSchoolRoi = { ...smartSchoolRoi, sharedSigningChildren: sharedSigningRoster.value };
  if (smartSchoolRoi?.signatureData) lastSignatureData.value = smartSchoolRoi.signatureData;
  embeddedSmartSchoolRoi.value = smartSchoolRoi || null;
  intakeResponses.submission = {
    ...(intakeResponses.submission || {}),
    smartSchoolRoi: smartSchoolRoi || null
  };
  stepError.value = '';
  await nextFlowStep();
};

const handleSmartDisclosureCompleted = ({ submissionId: nextSubmissionId, downloadUrl: nextDownloadUrl, emailDelivery }) => {
  submissionId.value = nextSubmissionId || null;
  confirmedSubmissionId.value = nextSubmissionId || null;
  downloadUrl.value = nextDownloadUrl || '';
  emailDeliveryStatus.value = emailDelivery || null;
  step.value = 3;
  clearPersistedDraft();
  if (!downloadUrl.value && !jobApplicationSubmitted.value) {
    pollForDownloadUrl();
  }
};

const handleEmbeddedDisclosureCaptured = async ({ smartDisclosure } = {}) => {
  if (smartDisclosure && isSharedFamilySigningStep.value) smartDisclosure = { ...smartDisclosure, sharedSigningChildren: sharedSigningRoster.value };
  if (smartDisclosure?.signatureData) lastSignatureData.value = smartDisclosure.signatureData;
  embeddedSmartDisclosure.value = smartDisclosure || null;
  intakeResponses.submission = {
    ...(intakeResponses.submission || {}),
    smartDisclosure: smartDisclosure || null
  };
  stepError.value = '';
  await nextFlowStep();
};

const packetSectionContextForStep = (stepObj) => {
  const key = PACKET_SECTION_STEP_TO_KEY[String(stepObj?.type || '').trim().toLowerCase()];
  if (!key) return null;
  return packetSectionContexts.value?.[key] || null;
};

const currentPacketSavedCapture = computed(() => {
  const key = PACKET_SECTION_STEP_TO_KEY[String(currentFlowStep.value?.type || '').trim().toLowerCase()];
  if (!key) return null;
  return embeddedPacketSections.value?.[key] || null;
});

const packetSectionTitleForStep = (stepObj) => {
  const ctx = packetSectionContextForStep(stepObj);
  if (ctx?.title) return ctx.title;
  const t = String(stepObj?.type || '').trim().toLowerCase();
  if (t === 'packet_informed_group_consent') return 'Informed Consent + Group Consent';
  if (t === 'packet_policy_services') return 'Policy and Services Agreement';
  if (t === 'packet_hipaa_notice') return 'HIPAA Privacy Policy and Notice of Privacy Practices';
  return 'Agreement';
};

const handleEmbeddedPacketSectionCaptured = async (payload = {}) => {
  const key = String(payload?.sectionKey || '').trim();
  if (!key) {
    stepError.value = 'Unable to save this agreement step.';
    return;
  }
  if (isSharedFamilySigningStep.value) payload = { ...payload, sharedSigningChildren: sharedSigningRoster.value };
  const sig = String(payload?.signatureData || '').trim();
  if (sig) lastSignatureData.value = sig;
  embeddedPacketSections.value = {
    ...(embeddedPacketSections.value || {}),
    [key]: payload
  };
  intakeResponses.submission = {
    ...(intakeResponses.submission || {}),
    packetSections: embeddedPacketSections.value
  };
  stepError.value = '';
  await nextFlowStep();
};

onMounted(async () => {
  window.addEventListener('beforeunload', warnBeforeLeavingUnsavedDraft);
  window.addEventListener('pagehide', persistDraftOnPageExit);
  document.addEventListener('visibilitychange', handleVisibilityDraftPersist);

  clearPersistedDraft();
  if (looksLikeOfficeIntake.value) {
    goToFirstFormStep();
  }

  await loadLink();
  // Prefetch package catalog so empty catalogs skip package_selection without a blank page.
  if (publicKey && (isOfficeInDepthIntake.value || isPaymentOnlyEnrollmentChannel.value || looksLikeOfficeIntake.value)) {
    try {
      const res = await api.get(`/public-intake/${publicKey}/packages`, { skipGlobalLoading: true });
      officePackageCatalogEmpty.value = !(res.data?.packages || []).length;
    } catch {
      officePackageCatalogEmpty.value = true;
    }
  }
  const restoredDraft = await restoreServerProgress();
  if (restoredDraft === 'completed') {
    // Reloading the completion page keeps the family on it while packets finish.
    step.value = 3;
    void pollForDownloadUrl();
    return;
  }
  if (!sessionToken.value) {
    if (isJobApplication.value || isMedicalRecordsRequest.value) {
      step.value = -1;
      await maybeInitRecaptchaForCover();
      return;
    }
    if (skipBrandingIntro.value) {
      if (!requiresCaptchaAtStart.value && !isTutoringEnrollment.value) {
        await beginIntakeSession();
        return;
      }
      goToFirstFormStep();
      await maybeInitRecaptchaForCover();
      return;
    }
    if (isOfficeInDepthIntake.value || looksLikeOfficeIntake.value) {
      goToFirstFormStep();
    } else {
      step.value = -1;
    }
    await maybeInitRecaptchaForCover();
    return;
  }
  if (!restoredDraft && !isJobApplication.value && !skipBrandingIntro.value && introScreens.value.length && !looksLikeOfficeIntake.value) {
    step.value = 0;
    introIndex.value = 0;
  }
  if (
    needsEnrollmentReminderConsent.value
    && !reminderConsentStatus.value
    && isSchoolScopedIntake.value
  ) {
    showReminderConsentGate.value = true;
    step.value = -1;
  }
  initializeFieldValues();
  await loadPdfPreview();
  await syncMobileStepScroll();
});

onBeforeUnmount(() => {
  if (serverProgressTimer) {
    clearTimeout(serverProgressTimer);
    serverProgressTimer = null;
  }
  if (draftPersistTimer) {
    clearTimeout(draftPersistTimer);
    draftPersistTimer = null;
  }
  if (draftRestoredBannerTimer) {
    clearTimeout(draftRestoredBannerTimer);
    draftRestoredBannerTimer = null;
  }
  window.removeEventListener('beforeunload', warnBeforeLeavingUnsavedDraft);
  window.removeEventListener('pagehide', persistDraftOnPageExit);
  document.removeEventListener('visibilitychange', handleVisibilityDraftPersist);
  persistDraftOnPageExit();

  if (registrationLookupTimer) {
    clearTimeout(registrationLookupTimer);
    registrationLookupTimer = null;
  }
});
</script>

<style scoped>
.communications-terms {margin:10px 0 16px;line-height:1.6;}
.communications-terms summary {cursor:pointer;padding:10px 0;min-height:44px;box-sizing:border-box;font-weight:600;}
.communications-campaign-card input[autocomplete="name"] {display:block;width:min(100%,480px);min-height:44px;box-sizing:border-box;padding:10px;font:inherit;border:1px solid #91aaa0;border-radius:7px;margin-top:8px;}

.public-intake :deep(.intake-add-dependent), .public-intake :deep(.intake-same-as-me), .public-intake :deep(a:not(.btn):not(.df-btn)) { color: var(--df-heading, #173c31); }
.public-intake :deep(.btn-primary), .public-intake :deep(.df-btn-primary) { background-color: var(--df-primary, #1e4d3b); color: var(--df-on-primary, #fff); }
.public-intake :deep(h1), .public-intake :deep(h2), .public-intake :deep(h3), .public-intake :deep(h4), .public-intake :deep(.intake-child-banner strong) { color: var(--df-heading, #173c31) !important; }

.enrollment-submit-status { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); z-index: 10000; width: min(90vw, 620px); padding: 20px; box-sizing: border-box; border: 2px solid #245b49; border-radius: 12px; background: #f1fbf5; color: #163f30; font-size: 18px; font-weight: 650; box-shadow: 0 6px 30px #0003; }
.instrument-language-notice { display: block; margin: 0 0 20px; padding: 12px; line-height: 1.6; background: #f3f7f5; border-radius: 8px; }
.validation-field-link { background: transparent; border: 0; padding: 4px 0; color: inherit; text-decoration: underline; text-align: left; cursor: pointer; }


.school-family-summary { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding: 16px; margin: 16px 0; border: 1px solid var(--border-color, #d9e3df); border-radius: 12px; }
.school-family-summary ul { margin: 8px 0 0; padding-left: 20px; }
.school-child-editor { padding: 16px; border: 2px solid var(--primary, #619779); border-radius: 12px; margin-bottom: 20px; }
.intake-child-banner[role=status] { padding: 18px; border-left: 5px solid var(--df-primary, #1e4d3b); border-radius: 8px; background: var(--df-surface-soft, #edf6f0); }
.intake-child-banner strong { font-size: 1.15rem; }
.intake-child-banner p { margin: 8px 0 0; }

.preparing-message {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--text-secondary);
}
.preparing-spinner {
  display: inline-block;
  width: 18px;
  height: 18px;
  border: 2px solid var(--border);
  border-top-color: var(--primary, #2c3e50);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
.preparing-spinner--inline {
  width: 13px;
  height: 13px;
  border-width: 2px;
  margin-right: 6px;
  vertical-align: middle;
  border-color: rgba(255, 255, 255, 0.45);
  border-top-color: #fff;
}
.btn-secondary .preparing-spinner--inline {
  border-color: rgba(15, 23, 42, 0.2);
  border-top-color: var(--primary, #2c3e50);
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
/* ── Intake / non-registration success screen ── */
.intake-success-logos {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 16px;
  margin-bottom: 18px;
}
.intake-success-logo-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 10px 14px;
  background: #fff;
  border: 1px solid var(--border);
  border-radius: 12px;
  min-width: 160px;
}
.intake-success-logo-card img {
  max-height: 56px;
  max-width: 180px;
  object-fit: contain;
}
.intake-success-logo-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary, #475569);
  text-align: center;
}
.intake-thankyou-banner {
  padding: 20px 22px 16px;
  margin: 10px 0 16px;
  background: linear-gradient(135deg, #ecfdf5 0%, #e0f2fe 100%);
  border: 1px solid rgba(15, 23, 42, 0.06);
  border-radius: 14px;
}
.intake-thankyou-title {
  font-size: 20px;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.01em;
  margin-bottom: 6px;
}
.intake-thankyou-lead {
  margin: 0 0 10px;
  font-size: 15px;
  line-height: 1.55;
  color: #0f172a;
}
.intake-thankyou-list {
  list-style: none;
  padding: 0;
  margin: 0 0 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.intake-thankyou-list li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 14.5px;
  color: #0f172a;
  background: rgba(255, 255, 255, 0.55);
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(16, 185, 129, 0.25);
}
.intake-thankyou-check {
  color: #059669;
  font-weight: 800;
}
.intake-thankyou-email {
  margin: 6px 0 0;
  font-size: 13.5px;
  color: var(--text-secondary, #475569);
}
.intake-thankyou-event {
  margin: 12px 0 6px;
  padding: 10px 12px;
  background: #f0f7ff;
  border: 1px solid #cfe4ff;
  border-radius: 8px;
}
.intake-thankyou-event-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary, #475569);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  margin-bottom: 4px;
}
.intake-thankyou-event-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-primary, #0f172a);
}
.intake-thankyou-event-date {
  margin-top: 4px;
  font-size: 13.5px;
  color: var(--text-secondary, #475569);
}
.intake-thankyou-event-actions {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.intake-download-panel {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
  margin-top: 12px;
  background: #fff;
}
.intake-download-meta {
  font-size: 13.5px;
  color: var(--text-secondary, #475569);
  margin-bottom: 10px;
}
.intake-download-ready-label {
  color: #059669;
  font-weight: 700;
}
.intake-download-preparing-label {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #475569;
}
.intake-download-actions {
  gap: 10px;
}
.intake-card {
  background: white;
  border-radius: 12px;
  padding: 20px;
  box-shadow: var(--shadow);
  border: 1px solid var(--border);
}
.intake-inline-error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
  border-radius: 8px;
  padding: 10px 14px;
  font-size: 0.875rem;
  margin-bottom: 14px;
}
.intake-inline-error-dismiss {
  background: none;
  border: none;
  color: #b91c1c;
  cursor: pointer;
  font-size: 1rem;
  padding: 0 2px;
  flex-shrink: 0;
  line-height: 1;
}
.intake-language-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 4px 0 12px;
  padding: 4px;
  background: rgba(0, 0, 0, 0.04);
  border-radius: 999px;
}
.intake-language-btn {
  background: transparent;
  border: none;
  color: inherit;
  cursor: pointer;
  font-size: 0.88rem;
  padding: 6px 16px;
  border-radius: 999px;
  font-weight: 600;
  letter-spacing: 0.01em;
  transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}
.intake-language-btn:disabled {
  cursor: default;
}
/* English button — active = navy blue */
.intake-language-btn--en.intake-language-btn--active {
  background: #1e3a5f;
  color: #fff;
  box-shadow: 0 1px 4px rgba(30, 58, 95, 0.35);
}
/* Spanish button — active = deep green (flag color) */
.intake-language-btn--es.intake-language-btn--active {
  background: #c60b1e;
  color: #fff;
  box-shadow: 0 1px 4px rgba(198, 11, 30, 0.35);
}
/* Inactive hover effects */
.intake-language-btn--en:not(:disabled):hover {
  background: rgba(30, 58, 95, 0.1);
}
.intake-language-btn--es:not(:disabled):hover {
  background: rgba(198, 11, 30, 0.1);
}
.intake-language-status {
  font-size: 0.75rem;
  padding: 0 6px;
}
.draft-restored-banner {
  margin: 8px 0 12px;
  padding: 10px 12px;
  border: 1px solid #86efac;
  border-radius: 8px;
  background: #f0fdf4;
  color: #166534;
  font-size: 13px;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px;
  margin-bottom: 8px;
}
.bound-client-card {
  border: 1px solid var(--border);
  background: var(--bg-alt);
  border-radius: 10px;
  padding: 12px 14px;
  margin-bottom: 12px;
}
.bound-client-label {
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
.bound-client-name {
  font-size: 16px;
  font-weight: 700;
  margin-bottom: 4px;
}
.form-group label {
  display: block;
  font-weight: 600;
  margin-bottom: 4px;
}
.form-group input,
.form-group textarea,
.field-inputs input,
.field-inputs textarea {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
}
.form-group input[type='date'],
.field-inputs input[type='date'] {
  min-height: 40px;
  line-height: 1.2;
  -webkit-appearance: none;
}
.clients-block {
  display: grid;
  gap: 12px;
  margin-bottom: 12px;
}
.clients-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.clients-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.multi-client-plan-block {
  margin: 16px 0;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-left: 4px solid #2c80bc;
  background: #f7fbff;
  border-radius: 10px;
}
.multi-client-plan-block h4 {
  margin: 0 0 4px 0;
  font-size: 15px;
  color: #1d4f73;
}
.multi-client-plan-desc {
  margin: 0 0 10px 0;
  font-size: 13px;
}
.multi-client-consent-panel {
  flex-basis: 100%;
  margin-top: 12px;
  padding: 14px 16px;
  border: 1px solid #f0c66d;
  background: #fff8e6;
  border-radius: 10px;
}
.multi-client-consent-panel h4 {
  margin: 0 0 6px 0;
  font-size: 15px;
  color: #8a6d1d;
}
.multi-client-consent-panel p {
  margin: 0 0 8px 0;
  color: #5b4a17;
}
.multi-client-consent-bullets {
  margin: 0 0 12px 18px;
  padding: 0;
  color: #5b4a17;
}
.multi-client-consent-bullets li {
  margin: 4px 0;
}
.multi-client-consent-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.multi-client-decline-notice {
  flex-basis: 100%;
  margin-top: 6px;
  padding: 12px 14px;
  border: 1px solid #cfd9e3;
  background: #f4f7fb;
  border-radius: 10px;
  color: #2c3e50;
}
.multi-client-decline-notice p {
  margin: 0 0 6px 0;
}
.multi-client-consent-confirmed {
  flex-basis: 100%;
  font-size: 12px;
  font-style: italic;
}
.client-card {
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px;
  background: var(--bg-alt);
  display: grid;
  gap: 10px;
}
.client-card-alt {
  background: #f3f6fb;
}
.client-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.consent-box {
  background: var(--bg-alt);
  border: 1px solid var(--border);
  padding: 12px;
  border-radius: 10px;
  margin: 12px 0;
}
.captcha-block {
  margin: 12px 0;
}
.captcha-block-top {
  margin-bottom: 20px;
  padding: 12px 0;
  border-bottom: 1px solid var(--border-color, #e0e0e0);
}
.captcha-block-start {
  margin: 16px 0 20px;
  padding: 12px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.captcha-block-start .recaptcha-widget {
  display: flex;
  flex-direction: column;
  align-items: center;
}
.recaptcha-verify-first {
  margin-bottom: 8px;
  font-weight: 500;
}
.recaptcha-widget > div:first-child {
  min-height: 78px;
}
.bundle-list {
  margin-top: 12px;
  display: grid;
  gap: 8px;
}
.bundle-title {
  font-weight: 600;
}
.bundle-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
}
.bundle-item--pending {
  background: var(--bg, #fff);
  border-style: dashed;
  color: var(--muted, #64748b);
}
.multi-child-prep {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
}
.multi-child-prep-header {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 14px;
}
.multi-child-prep-header--ready {
  color: var(--success, #166534);
}
.check-mark {
  font-size: 18px;
  line-height: 1;
}
.actions {
  margin-top: 12px;
  display: flex;
  gap: 10px;
}
.doc-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 12px 0;
}
.doc-nav-bottom {
  margin-top: 18px;
}
.doc-preview {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  background: var(--bg);
  min-height: 320px;
}
.pdf-preview-container {
  width: 100%;
  display: flex;
  flex-direction: column;
}
.page-notice {
  margin: 12px 0 4px;
  padding: 8px 12px;
  border-radius: 6px;
  background: #fff4e5;
  border: 1px solid #f5c27a;
  color: #7a4b00;
  font-size: 13px;
}
.page-notice-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
  justify-content: flex-end;
}
.note {
  color: var(--text-secondary);
  font-style: italic;
  margin-top: 12px;
}
.field-inputs {
  margin: 8px 0;
  padding: 10px 12px;
  background: #f8f9fa;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.helper-text {
  color: var(--text-secondary);
  font-size: 12px;
  margin-bottom: 3px;
  line-height: 1.35;
}
.input-error {
  border-color: #dc3545;
  box-shadow: 0 0 0 2px rgba(220, 53, 69, 0.55), 0 0 10px rgba(220, 53, 69, 0.35);
}
.required-missing-glow {
  border: 1px solid rgba(220, 53, 69, 0.55);
  border-radius: 10px;
  padding: 10px;
  background: rgba(220, 53, 69, 0.04);
  box-shadow: 0 0 0 2px rgba(220, 53, 69, 0.2), 0 0 14px rgba(220, 53, 69, 0.22);
  animation: requiredPulse 1.2s ease-in-out infinite;
}
.required-missing-glow .radio-group,
.required-missing-glow .checkbox-row {
  border-radius: 8px;
}
@keyframes requiredPulse {
  0% { box-shadow: 0 0 0 2px rgba(220, 53, 69, 0.18), 0 0 10px rgba(220, 53, 69, 0.14); }
  50% { box-shadow: 0 0 0 2px rgba(220, 53, 69, 0.28), 0 0 18px rgba(220, 53, 69, 0.3); }
  100% { box-shadow: 0 0 0 2px rgba(220, 53, 69, 0.18), 0 0 10px rgba(220, 53, 69, 0.14); }
}
.error-text {
  color: #dc3545;
  font-size: 12px;
  margin-top: 4px;
}
.optional-indicator {
  color: var(--text-secondary, #52665d);
  margin-left: 0.35rem;
  font-size: 0.8em;
  font-weight: 400;
}
.required-indicator {
  color: #dc3545;
  margin-left: 4px;
  font-weight: 600;
}
.intake-card {
  position: relative;
}
.dev-fill-button {
  position: absolute;
  top: 16px;
  right: 16px;
  z-index: 50;
}
.btn.btn-outline {
  background: transparent;
  border: 1px solid var(--border);
}
.public-intake .btn {
  padding: 8px 12px;
  font-size: 14px;
}
.public-intake .btn.btn-sm {
  padding: 6px 10px;
  font-size: 13px;
}

.info-block {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-alt);
}

.info-title {
  font-weight: 600;
  margin-bottom: 4px;
}

.info-text {
  color: var(--text-secondary);
  font-size: 13px;
}

.field-inputs select {
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
}

.radio-group {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  margin-top: 6px;
}

.radio-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  padding-left: 2px;
}
.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 14px;
}
.checkbox-row > input[type='checkbox'] {
  box-sizing: border-box;
  width: 18px;
  min-width: 18px;
  max-width: 18px;
  height: 18px;
  min-height: 18px;
  padding: 0;
  margin-top: 3px;
  flex: 0 0 18px;
}
.checkbox-row > span { min-width: 0; overflow-wrap: anywhere; }
.upload-step {
  margin: 16px 0;
}
.job-ack-card {
  margin-top: 12px;
  padding: 12px;
  border: 1px solid #dbeafe;
  border-radius: 10px;
  background: #f8fbff;
}
.job-ack-text {
  max-height: 180px;
  overflow: auto;
  white-space: pre-wrap;
  margin-bottom: 10px;
}
.job-ack-file {
  margin-bottom: 10px;
}
.job-ack-zoom-controls {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
}
.job-ack-pdf {
  width: 100%;
  min-height: 420px;
  border: 1px solid #dbeafe;
  border-radius: 10px;
  background: #fff;
}
.reference-card {
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  padding: 10px;
  margin-bottom: 10px;
  background: #fff;
}
.references-step .references-form-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 0.65rem;
}
.references-step .references-form-grid .form-group {
  grid-column: 1 / -1;
  min-width: 0;
  width: 100%;
}
.references-step .references-form-grid input {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
}
@media (min-width: 720px) {
  .references-step .references-form-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.registration-step {
  margin: 16px 0;
}

/* ── Registration event card (intake step) ── */
.reg-event-card {
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  background: #fff;
  margin-bottom: 16px;
}
.reg-event-banner {
  width: 100%;
  background: var(--df-primary, var(--primary, #1e4d3b));
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
}
.reg-event-img {
  width: 100%;
  max-height: 220px;
  object-fit: cover;
  display: block;
}
.reg-event-img-placeholder {
  font-size: 56px;
  padding: 24px;
  line-height: 1;
}
.reg-event-body {
  padding: 16px 18px 8px;
}
.reg-event-title {
  margin: 0 0 6px;
  font-size: 18px;
  font-weight: 700;
  color: var(--text-primary);
}
.reg-event-date {
  margin: 0 0 6px;
  font-weight: 600;
  color: var(--df-primary, var(--primary, #1e4d3b));
  font-size: 14px;
}
.reg-event-summary {
  margin: 0 0 8px;
  font-size: 14px;
  line-height: 1.45;
}
.reg-event-cost {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
}
.reg-event-link {
  font-size: 13px;
  color: var(--df-primary, var(--primary, #1e4d3b));
  display: inline-block;
  margin-bottom: 4px;
}
.reg-event-meta {
  margin: 0 0 6px;
  font-size: 13px;
}
.reg-event-eligibility {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 8px;
}
.reg-eligibility-badge {
  font-size: 12px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 20px;
  background: #e8f5e9;
  color: #2e7d32;
  border: 1px solid #a5d6a7;
}
.reg-event-confirm-note {
  background: var(--bg-alt);
  border-top: 1px solid var(--border);
  padding: 12px 18px;
  font-size: 14px;
  color: var(--text-secondary);
}

/* ── Registration success card (step 3) ── */
.reg-success-card {
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  background: #fff;
  margin-bottom: 20px;
}
/* Parent-facing "thank you" banner that sits at the top of the
   registration success card. Warm, enthusiastic, but not loud — the goal
   is to reassure a family that clicked "submit" a minute ago that their
   registration actually landed and that we're excited they chose us. */
.reg-thankyou-banner {
  padding: 22px 22px 16px;
  background: linear-gradient(135deg, #ecfdf5 0%, #e0f2fe 100%);
  border-bottom: 1px solid rgba(15, 23, 42, 0.06);
}
.reg-thankyou-title {
  font-size: 22px;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: -0.01em;
  margin-bottom: 8px;
}
.reg-thankyou-lead {
  margin: 0 0 12px;
  font-size: 15px;
  line-height: 1.55;
  color: #0f172a;
}
.reg-thankyou-registered-for {
  list-style: none;
  padding: 0;
  margin: 0 0 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.reg-thankyou-registered-for li {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 14.5px;
  color: #0f172a;
  background: rgba(255, 255, 255, 0.55);
  padding: 8px 12px;
  border-radius: 8px;
  border: 1px solid rgba(16, 185, 129, 0.25);
}
.reg-thankyou-registered-check {
  color: #059669;
  font-weight: 800;
  font-size: 14px;
  line-height: 1;
}
.reg-thankyou-email {
  margin: 10px 0 0;
  font-size: 13.5px;
  color: var(--text-secondary, #475569);
}
.reg-success-event {
  background: var(--df-primary, var(--primary, #1e4d3b));
  color: #fff;
  padding: 20px 20px 16px;
}
.reg-success-event-title {
  font-size: 20px;
  font-weight: 700;
  margin-bottom: 6px;
}
.reg-success-event-date {
  font-size: 14px;
  opacity: 0.92;
  margin-bottom: 14px;
}
.reg-success-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.reg-success-account {
  padding: 16px 20px 20px;
}
.reg-success-account-label {
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-secondary);
  margin-bottom: 4px;
}
.reg-success-username {
  font-size: 17px;
  font-weight: 700;
  color: var(--text-primary);
  word-break: break-all;
  margin-bottom: 8px;
}
.reg-success-account-hint {
  font-size: 13px;
  color: var(--text-secondary);
  margin-bottom: 12px;
  line-height: 1.45;
}
.reg-success-account-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}

.demographics-step {
  margin: 16px 0;
}
.demographics-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
@media (max-width: 600px) {
  .demographics-grid {
    grid-template-columns: 1fr;
  }
}
.demographics-grid .form-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.demographics-grid .form-group label {
  font-weight: 600;
  font-size: 14px;
}
.field-error {
  color: var(--color-danger, #dc2626);
  font-size: 12px;
  margin-top: 2px;
}

.clinical-questions-step {
  margin: 8px 0;
  display: grid;
  gap: 8px;
}
/* Grouped clinical batteries (e.g. PSC-17). When two or more adjacent fields
   share identical helper text, the group is framed as a panel with one
   instruction at the top so parents aren't reading the same sentence on every
   item. */
.clinical-field-group {
  display: grid;
  gap: 8px;
}
.clinical-field-group--shared {
  padding: 14px 16px 8px;
  background: #f6f9ff;
  border: 1px solid #dce7f8;
  border-radius: 12px;
}
.clinical-group-header {
  font-size: 14.5px;
  font-weight: 600;
  color: #1f2937;
  padding-bottom: 10px;
  border-bottom: 1px dashed #cfdcee;
  margin-bottom: 2px;
}

.communications-step {
  margin: 16px 0;
  display: grid;
  gap: 12px;
}
.enrollment-provider-preferences { display: grid; gap: 12px; margin-bottom: 20px; padding: 18px; border: 1px solid #d7e3dc; border-radius: 12px; background: #f8fbf9; }
.enrollment-provider-preferences select { width: min(100%, 360px); padding: 10px; border: 1px solid #bdcec3; border-radius: 8px; background: white; }
.enrollment-provider-preferences button { justify-self: start; }
.enrollment-scheduling-preferences { display: grid; gap: 10px; margin: 4px 0; padding: 14px; border: 1px solid #d7e3dc; border-radius: 10px; min-width: 0; }
.enrollment-scheduling-preferences p { margin: 0; color: #526257; }
.enrollment-preference-options { display: flex; flex-wrap: wrap; gap: 10px 18px; }
.enrollment-preference-options label { display: inline-flex; align-items: center; gap: 6px; font-weight: 400; }
.enrollment-preference-options input { width: auto; margin: 0; }
.enrollment-scheduling-preferences textarea, .enrollment-scheduling-preferences > input { box-sizing: border-box; width: 100%; padding: 10px; border: 1px solid #bdcec3; border-radius: 8px; background: white; }
.provider-match-step {
  margin: 16px 0;
}
.clinical-review-hold {
  margin-bottom: 12px;
}
.family-roster-step {
  display: grid;
  gap: 1rem;
}
.family-roster-card {
  border: 1px solid var(--df-border, #d7e3dc);
  border-radius: 12px;
  padding: 1rem 1.1rem;
  background: var(--df-surface, #fff);
}
.family-roster-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 0.75rem;
}
.provider-match-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--border, #d7e3dc);
  border-radius: 12px;
  background: #fff;
}
.provider-match-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.provider-match-table th,
.provider-match-table td {
  text-align: left;
  padding: 10px 12px;
  border-bottom: 1px solid #e6eee9;
  vertical-align: middle;
}
.provider-match-table th {
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #4b5563;
  background: #f6f9f7;
}
.provider-match-sort {
  border: 0;
  background: transparent;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  font-weight: 700;
}
.provider-waitlist {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f3f4f6;
  color: #374151;
  font-size: 12px;
  font-weight: 650;
}
.provider-open {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  background: #e7f3ea;
  color: #1b3d2f;
  font-size: 12px;
  font-weight: 650;
}
.spanish-clarification-step {
  margin: 16px 0;
  display: grid;
  gap: 12px;
}
.communications-campaign-card {
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: #fff;
}
.intake-inline-editor {
  display: grid;
  gap: 0.45rem;
  margin: 0 0 1rem;
  padding: 0.75rem 0.85rem;
  border: 1px dashed #9bb5a6;
  border-radius: 10px;
  background: #f7fbf8;
}
.intake-inline-editor-label {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 700;
  color: #1b3d2f;
}
.intake-inline-editor label {
  display: grid;
  gap: 0.2rem;
  font-size: 0.78rem;
  font-weight: 650;
}
.intake-inline-editor input,
.intake-inline-editor textarea,
.intake-inline-editor select {
  width: 100%;
  border: 1px solid #d7e3dc;
  border-radius: 8px;
  padding: 0.35rem 0.5rem;
  font: inherit;
  box-sizing: border-box;
}
.reminder-contacts-step {
  display: grid;
  gap: 0.75rem;
}
.reminder-contact-card {
  border: 1px solid #d7e3dc;
  border-radius: 12px;
  padding: 0.75rem 0.85rem;
  background: #fff;
  display: grid;
  gap: 0.55rem;
}
.reminder-contact-card.is-included {
  border-color: #1b3d2f;
}
.reminder-contact-head {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  align-items: flex-start;
}
.reminder-contact-head p {
  margin: 0.15rem 0 0;
  font-size: 0.82rem;
}
.reminder-include {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.82rem;
  font-weight: 650;
  white-space: nowrap;
}
.reminder-contact-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.45rem 0.65rem;
}
.reminder-contact-fields label {
  display: grid;
  gap: 0.15rem;
  font-size: 0.78rem;
  font-weight: 650;
}
.reminder-contact-fields input {
  min-height: 2.2rem;
  border: 1px solid #d7e3dc;
  border-radius: 8px;
  padding: 0.3rem 0.5rem;
  font: inherit;
}
.communications-campaign-card h4 {
  margin: 0 0 8px;
}
.communications-disclosure {
  margin: 0 0 8px;
  color: var(--text-secondary);
  line-height: 1.45;
  font-size: 14px;
}
.communications-provider-terms {
  margin: 4px 0 0 18px;
  padding: 0;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.5;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.registration-options {
  display: grid;
  gap: 8px;
}
.registration-schedule-blocks {
  display: grid;
  gap: 6px;
  margin-bottom: 10px;
}
.registration-schedule-item {
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
}
.registration-option {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-alt);
}
.registration-option small {
  display: block;
  margin-top: 2px;
}
.upload-step input[type="file"] {
  margin: 10px 0;
  padding: 8px;
}
.uploaded-files {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.uploaded-file-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: var(--bg-alt);
  border-radius: 8px;
  font-size: 14px;
}
.signature-block {
  margin-top: 16px;
  border-radius: 8px;
  transition: box-shadow 0.2s;
}
.signature-block--flash {
  animation: signatureFlash 0.55s ease-in-out 0s 4 alternate;
}
@keyframes signatureFlash {
  0%   { box-shadow: 0 0 0 0px rgba(239,68,68,0); }
  100% { box-shadow: 0 0 0 6px rgba(239,68,68,0.55), 0 0 18px rgba(239,68,68,0.3); }
}
.doc-nav-btn--pulse {
  animation: navBtnPulse 0.55s ease-in-out 0s 4 alternate;
}
@keyframes navBtnPulse {
  0%   { box-shadow: 0 0 0 0px rgba(234,137,12,0); transform: scale(1); }
  100% { box-shadow: 0 0 0 6px rgba(234,137,12,0.45), 0 0 14px rgba(234,137,12,0.25); transform: scale(1.04); }
}
.signature-confirm {
  margin-top: 10px;
  font-weight: 600;
}
.signature-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.signature-reuse-prompt {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px dashed var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
}
.signature-reuse-text {
  font-weight: 600;
  color: var(--text-primary, #1f2933);
}
.signature-reuse-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}
.saved-sig-prompt {
  margin-top: 12px;
  padding: 12px 16px;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 10px;
  background: var(--bg-alt, #f8fafc);
}
.saved-sig-prompt p {
  margin: 0 0 10px;
  font-size: 14px;
}
.saved-sig-prompt-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.signature-summary-top {
  font-size: 13px;
  padding: 8px 12px;
  background: var(--bg-alt);
  border: 1px solid var(--border);
  border-radius: 8px;
  margin-bottom: 12px;
  color: var(--text-secondary);
}
.signature-summary {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-alt);
  margin-bottom: 10px;
}
.signature-summary .summary-row {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 14px;
}
.html-preview {
  max-height: 480px;
  overflow: auto;
}
.pdf-iframe {
  width: 100%;
  min-height: 480px;
  border: none;
}
.muted {
  color: var(--text-secondary);
}

.cover-step {
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover-card {
  width: 100%;
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-alt);
  text-align: center;
  display: grid;
  gap: 12px;
  justify-items: center;
}

.cover-logo img {
  max-width: min(360px, 72vw);
  max-height: clamp(140px, 22vh, 200px);
  object-fit: contain;
}

.cover-title {
  font-size: 22px;
  font-weight: 700;
}

.cover-subtitle {
  color: var(--text-secondary);
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  z-index: 3000;
}

.modal {
  background: #fff;
  width: min(780px, 95vw);
  border-radius: 12px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.2);
  border: 1px solid var(--border);
  max-height: 85vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}

.modal-body {
  padding: 12px 16px 16px;
  overflow: auto;
  display: grid;
  gap: 12px;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.answer-section {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px;
  display: grid;
  gap: 8px;
  background: var(--bg-alt);
}

.answer-title {
  font-weight: 600;
}

.answer-row {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(220px, 2fr) auto;
  gap: 8px;
  align-items: start;
  font-size: 14px;
}

.answer-label {
  font-weight: 600;
}

.answer-value {
  white-space: pre-wrap;
}

.summary-text {
  white-space: pre-wrap;
  background: var(--bg-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px;
  font-size: 13px;
}

@media (max-width: 720px) {
  .public-intake.container {
    padding: 12px;
  }
  .intake-card {
    padding: 16px;
  }
  .form-grid {
    grid-template-columns: 1fr;
  }
  .clients-header,
  .client-card-header {
    flex-direction: column;
    align-items: flex-start;
  }
  .doc-nav {
    flex-direction: column;
    align-items: stretch;
  }
  .doc-meta {
    text-align: center;
  }
  .doc-preview {
    padding: 8px;
    min-height: 240px;
  }
  .html-preview {
    max-height: 60vh;
  }
  .actions {
    flex-direction: column;
  }
  .actions .btn,
  .actions a.btn {
    width: 100%;
  }
}

/* -----------------------------------------------------------------
   Public intake / digital forms — modern visual refresh.
   Feedback from parents (screenshot 3 + "really don't like how the form
   looks, not modern at all, bulky") was that our public form looked dated:
   heavy borders, thick section boxes, small tap targets, cramped labels,
   and hard 90s-era radio clusters. This block layers a cleaner skin on top
   of the existing structural styles without replacing them, so every
   form-type (smart_registration, smart_school_roi, intake, job_application,
   medical_records) inherits the polish automatically.

   Design goals:
     • Softer neutrals, gentler shadows, larger radii.
     • Generous padding + breathing room for inputs and section cards.
     • Taller, easier-to-tap inputs with a clear focus ring.
     • Unified modern button treatment (pill radius, subtle elevation).
     • Typography tweaks for readability on mobile.
   ----------------------------------------------------------------- */
.intake-card {
  border-radius: 18px;
  padding: 28px 32px;
  border: 1px solid rgba(15, 23, 42, 0.06);
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.04),
    0 10px 30px -12px rgba(15, 23, 42, 0.12);
}
.form-grid {
  gap: 10px;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  margin-bottom: 8px;
}
.form-group label {
  font-weight: 600;
  font-size: 13.5px;
  letter-spacing: 0.01em;
  color: #0f172a;
  margin-bottom: 6px;
}
.form-group input,
.form-group textarea,
.form-group select,
.field-inputs input,
.field-inputs textarea,
.field-inputs select {
  padding: 8px 11px;
  border-radius: 10px;
  border: 1px solid rgba(15, 23, 42, 0.14);
  background: #fff;
  font-size: 14px;
  line-height: 1.35;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
.form-group input:hover,
.form-group textarea:hover,
.form-group select:hover,
.field-inputs input:hover,
.field-inputs textarea:hover,
.field-inputs select:hover {
  border-color: rgba(15, 23, 42, 0.24);
}
.form-group input:focus,
.form-group textarea:focus,
.form-group select:focus,
.field-inputs input:focus,
.field-inputs textarea:focus,
.field-inputs select:focus {
  outline: none;
  border-color: var(--primary, #2563eb);
  box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12);
}
.form-group input[type='date'],
.field-inputs input[type='date'] {
  min-height: 38px;
}
.radio-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.radio-row {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  /* Parent feedback: the PSC-17 and Yes/No pills were rendering with almost no
     space between the circle and the label — the native <input type="radio">
     hugs the next inline element tighter than the 8px we thought we'd get from
     `gap`. Bump the gap to 12px and give the pill a slightly bigger horizontal
     pad so the circle doesn't look pinned to the very edge. */
  gap: 12px;
  padding: 10px 18px 10px 14px;
  border-radius: 999px;
  border: 1px solid rgba(15, 23, 42, 0.14);
  background: #fff;
  font-size: 14px;
  line-height: 1.25;
  cursor: pointer;
  min-height: 40px;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
/* Keep the radio/checkbox on the vertical center of the pill and guarantee a
   consistent hit area. Also pin `vertical-align: middle` for the rare browsers
   (older Safari) where the native control sits on the baseline and throws the
   label off-center inside narrow grid columns. */
.radio-row input[type='radio'],
.radio-row input[type='checkbox'] {
  accent-color: var(--primary, #2563eb);
  width: 16px;
  height: 16px;
  margin: 0;
  flex: 0 0 16px;
  vertical-align: middle;
  position: relative;
  top: 0;
}
.radio-row > span {
  flex: 1 1 auto;
  min-width: 0;
  /* Was `overflow-wrap: anywhere` which was mid-word-breaking short option
     labels ("Sometimes" → "Sometim" + "es"). `break-word` only breaks words
     that genuinely don't fit, which is what we want inside narrow pills. */
  overflow-wrap: break-word;
  word-break: normal;
  white-space: normal;
  line-height: 1.3;
}
.radio-row:hover {
  border-color: rgba(15, 23, 42, 0.28);
  background: #f8fafc;
}
/* Highlight a selected pill — we can't use :has() reliably everywhere, so
   rely on the radio row sitting on a slightly tinted bg when its input is
   checked. */
.radio-row input:checked + span {
  color: var(--primary, #2563eb);
  font-weight: 600;
}
/* When a pill sits inside a narrow grid column the text can wrap — make sure
   the pill flexes full-width in that case so the circle stays left-aligned
   with the label text instead of stacking on top of it. */
.radio-group .radio-row {
  max-width: 100%;
}
.clients-block {
  gap: 10px;
}
.client-card {
  border-radius: 14px;
  padding: 12px 14px;
  background: #fafbff;
  border: 1px solid rgba(15, 23, 42, 0.06);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}
.client-card-alt {
  background: #f5f8ff;
}
.client-card-header strong {
  font-size: 15px;
  letter-spacing: 0.01em;
}
.clients-header h4,
.field-inputs h4,
.multi-client-plan-block h4,
.multi-client-consent-panel h4 {
  font-weight: 700;
  letter-spacing: -0.01em;
}
.multi-client-plan-block {
  border-radius: 14px;
  border-color: rgba(44, 128, 188, 0.18);
  background: #f2f8ff;
}
.multi-client-consent-panel {
  border-radius: 14px;
}
.multi-client-decline-notice,
.multi-client-consent-confirmed {
  border-radius: 12px;
}
.bound-client-card {
  border-radius: 14px;
  padding: 16px 18px;
  border-color: rgba(15, 23, 42, 0.08);
  background: #fafbff;
}
.consent-box {
  border-radius: 14px;
  padding: 16px 18px;
  background: #fafbff;
}
.draft-restored-banner {
  border-radius: 12px;
  padding: 12px 14px;
  font-size: 13.5px;
}
.intake-inline-error-banner {
  border-radius: 12px;
  padding: 12px 16px;
  font-size: 14px;
}
/* Button polish. Scoped to .btn so we don't fight with library buttons that
   already style themselves. Preserves existing color variants (primary,
   secondary, outline, link) and just updates geometry + elevation. */
.btn {
  border-radius: 10px;
  padding: 10px 18px;
  font-weight: 600;
  letter-spacing: 0.01em;
  font-size: 14px;
  transition: transform 0.05s ease, box-shadow 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.btn.btn-primary {
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06), 0 4px 14px -6px rgba(37, 99, 235, 0.45);
}
.btn.btn-primary:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 4px rgba(15, 23, 42, 0.08), 0 10px 22px -8px rgba(37, 99, 235, 0.55);
}
.btn.btn-secondary,
.btn.btn-outline {
  background: #fff;
  border: 1px solid rgba(15, 23, 42, 0.14);
  color: #0f172a;
}
.btn.btn-secondary:hover,
.btn.btn-outline:hover {
  border-color: rgba(15, 23, 42, 0.28);
  background: #f8fafc;
}
.btn.btn-sm {
  padding: 7px 13px;
  font-size: 13px;
  border-radius: 8px;
}
.btn.btn-xs {
  padding: 5px 10px;
  font-size: 12px;
  border-radius: 8px;
}
.btn:disabled,
.btn[disabled] {
  opacity: 0.55;
  transform: none !important;
  box-shadow: none !important;
  cursor: not-allowed;
}
/* Section headings inside the intake card. */
.intake-card h2,
.intake-card h3,
.intake-card h4 {
  letter-spacing: -0.01em;
}
/* Soft background for the whole surface keeps the card lifted. */
:global(.signing-view-body),
:global(.public-intake-body) {
  background: linear-gradient(180deg, #f8fafc 0%, #eef2f7 100%);
}

.intake-card--job-landing {
  width: min(1420px, 100%);
  padding: 0;
  overflow: hidden;
  border-radius: 8px;
  background: #f8fcfa;
}
.intake-card--job-landing .cover-step {
  align-items: stretch;
}
.job-landing-shell {
  width: 100%;
  color: #102033;
}
.job-landing-icon-svg {
  display: block;
  width: 1em;
  height: 1em;
  flex: 0 0 auto;
}
.job-landing-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 32px;
  background: rgba(255, 255, 255, 0.92);
  border-bottom: 1px solid rgba(15, 23, 42, 0.08);
}
.job-landing-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  font-size: 22px;
  font-weight: 800;
  color: #132033;
}
.job-landing-brand img {
  width: auto;
  height: 58px;
  max-width: 150px;
  object-fit: contain;
}
.job-landing-brand span {
  min-width: 0;
  overflow-wrap: break-word;
}
.job-landing-secure {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: #334155;
  text-align: left;
  flex: 0 0 auto;
}
.job-landing-secure-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: #e8f7ee;
  color: #258451;
}
.job-landing-secure strong,
.job-landing-secure small {
  display: block;
}
.job-landing-secure strong {
  font-size: 13px;
}
.job-landing-secure small {
  margin-top: 2px;
  font-size: 12px;
  color: #64748b;
}
.job-landing-hero {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(320px, 0.78fr);
  gap: 34px;
  align-items: center;
  padding: 48px 68px 28px;
}
.job-landing-hero--no-image {
  grid-template-columns: minmax(0, 820px);
  justify-content: center;
  text-align: center;
}
.job-landing-copy {
  min-width: 0;
}
.job-landing-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 14px;
  border: 1px solid rgba(36, 145, 82, 0.34);
  border-radius: 999px;
  color: #258451;
  background: #f6fff9;
  font-weight: 800;
  font-size: 13px;
  margin-bottom: 20px;
}
.job-landing-eyebrow .job-landing-icon-svg {
  width: 15px;
  height: 15px;
}
.job-landing-copy h1 {
  margin: 0;
  font-size: 56px;
  line-height: 1.05;
  letter-spacing: 0;
  color: #102033;
}
.job-landing-copy h1 span {
  display: block;
}
.job-landing-title-highlight {
  color: #2fa26b;
}
.job-landing-lead {
  margin-top: 22px;
  font-size: 26px;
  line-height: 1.22;
  font-weight: 800;
  color: #18304c;
}
.job-landing-accent {
  width: 86px;
  height: 3px;
  margin: 20px 0 18px;
  border-radius: 999px;
  background: #2fa26b;
}
.job-landing-hero--no-image .job-landing-accent {
  margin-left: auto;
  margin-right: auto;
}
.job-landing-description {
  margin: 0;
  color: #4b5b72;
  font-size: 17px;
  line-height: 1.65;
  white-space: pre-line;
}
.job-landing-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 18px;
}
.job-landing-hero--no-image .job-landing-meta {
  justify-content: center;
}
.job-landing-meta-pill {
  padding: 7px 12px;
  border: 1px solid rgba(15, 23, 42, 0.1);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.78);
  color: #334155;
  font-size: 13px;
  font-weight: 700;
}
.job-landing-image {
  position: relative;
  margin: 0;
  align-self: center;
  width: 100%;
}
.job-landing-image img {
  position: relative;
  z-index: 2;
  display: block;
  width: 100%;
  background: transparent;
}
.job-landing-image--preframed img {
  width: 100%;
  max-width: 560px;
  margin-left: auto;
  aspect-ratio: auto;
  object-fit: contain;
  border-radius: 0;
  box-shadow: none;
}
.job-landing-image--organic img {
  aspect-ratio: 1.45 / 1;
  object-fit: cover;
  border-radius: 42% 58% 40% 60% / 48% 40% 55% 45%;
  box-shadow: 0 24px 60px -34px rgba(15, 23, 42, 0.58);
}
.job-landing-image:not(.job-landing-image--preframed):not(.job-landing-image--organic) img {
  aspect-ratio: 1.45 / 1;
  object-fit: cover;
  border-radius: 44px 44px 44px 8px;
  box-shadow: 0 24px 60px -34px rgba(15, 23, 42, 0.58);
}
.job-landing-leaf-accent {
  position: absolute;
  z-index: 1;
  left: -72px;
  bottom: -24px;
  width: 190px;
  height: 190px;
  pointer-events: none;
  opacity: 0.78;
}
.job-landing-leaf-accent::before {
  content: "";
  position: absolute;
  left: 54px;
  bottom: 34px;
  width: 120px;
  height: 68px;
  border-bottom: 3px solid rgba(84, 190, 135, 0.5);
  border-radius: 0 0 90px 90px;
  transform: rotate(10deg);
}
.job-landing-leaf-accent span {
  position: absolute;
  width: 48px;
  height: 28px;
  border-radius: 48px 0 48px 0;
  background: linear-gradient(135deg, rgba(83, 194, 137, 0.18), rgba(83, 194, 137, 0.5));
  transform-origin: 100% 100%;
}
.job-landing-leaf-accent span:nth-child(1) {
  left: 18px;
  bottom: 78px;
  transform: rotate(26deg);
}
.job-landing-leaf-accent span:nth-child(2) {
  left: 48px;
  bottom: 106px;
  transform: rotate(-18deg) scale(0.9);
}
.job-landing-leaf-accent span:nth-child(3) {
  left: 72px;
  bottom: 70px;
  transform: rotate(30deg) scale(0.82);
}
.job-landing-leaf-accent span:nth-child(4) {
  left: 98px;
  bottom: 98px;
  transform: rotate(-28deg) scale(0.68);
}
.job-landing-leaf-accent span:nth-child(5) {
  left: 28px;
  bottom: 42px;
  transform: rotate(8deg) scale(0.72);
}
.job-landing-feature-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin: 20px 58px 0;
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}
.job-landing-feature-card {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
  padding: 14px 16px;
  text-align: left;
  border: 1px solid color-mix(in srgb, var(--job-landing-accent, #1a8c54) 28%, #e2e8f0);
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 8px 20px -16px rgba(15, 23, 42, 0.35);
}
.job-landing-feature-copy {
  min-width: 0;
}
.job-landing-feature-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  margin-bottom: 0;
  border-radius: 999px;
  background: #e8f7ee;
  color: #258451;
  font-size: 1.35rem;
}
.job-landing-feature-card h3 {
  margin: 0 0 3px;
  font-size: 0.92rem;
  line-height: 1.25;
  font-weight: 700;
  color: #102033;
}
.job-landing-feature-card p {
  margin: 0;
  color: #64748b;
  line-height: 1.4;
  font-size: 0.82rem;
}
.job-landing-description-section {
  margin: 24px 58px 0;
  padding: 22px 24px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 10px 28px -18px rgba(15, 23, 42, 0.14);
  text-align: left;
}
.job-landing-description-section :deep(.jds) {
  text-align: left;
}
.job-landing-start-card {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  align-items: center;
  gap: 28px;
  width: min(820px, calc(100% - 48px));
  margin: 0 auto;
  padding: 34px 42px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.94);
  box-shadow: 0 18px 48px -36px rgba(15, 23, 42, 0.55);
}
.job-landing-hero + .job-landing-start-card {
  margin-top: 16px;
}
.job-landing-feature-grid + .job-landing-start-card {
  margin-top: 16px;
}
.job-landing-description-section + .job-landing-start-card {
  margin-top: 16px;
}
.job-landing-start-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 92px;
  height: 92px;
  border-radius: 999px;
  background: #e8f7ee;
  color: #258451;
  font-size: 42px;
}
.job-landing-start-body h2 {
  margin: 0 0 6px;
  font-size: 26px;
  line-height: 1.2;
  color: #102033;
}
.job-landing-start-body p {
  margin: 0 0 14px;
  color: #64748b;
}
.job-landing-start-card .captcha-block-start {
  align-items: flex-start;
  text-align: left;
  margin: 12px 0;
  padding: 0;
}
.job-landing-start-card .captcha-block-start .recaptcha-widget {
  align-items: flex-start;
}
.job-landing-start-btn {
  width: min(420px, 100%);
  justify-content: center;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  background: #2fa26b;
  border-color: #2fa26b;
}
.job-landing-start-note {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 10px;
  color: #64748b;
  font-size: 13px;
}
.job-landing-start-note .job-landing-icon-svg {
  width: 15px;
  height: 15px;
  color: #94a3b8;
}
.job-landing-trust-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;
  width: min(1180px, calc(100% - 72px));
  margin: 18px auto 24px;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.72);
}
.job-landing-trust-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  padding: 14px 22px;
  border-right: 1px solid rgba(15, 23, 42, 0.08);
}
.job-landing-trust-item:last-child {
  border-right: 0;
}
.job-landing-trust-icon {
  color: #258451;
  font-size: 24px;
  line-height: 1;
  flex: 0 0 auto;
}
.job-landing-trust-item strong,
.job-landing-trust-item small {
  display: block;
}
.job-landing-trust-item strong {
  color: #334155;
  font-size: 15px;
}
.job-landing-trust-item small {
  margin-top: 3px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.3;
}

@media (max-width: 720px) {
  .intake-card {
    padding: 18px 16px;
    border-radius: 14px;
  }
  .client-card {
    padding: 16px;
    border-radius: 14px;
  }
  .form-group input,
  .form-group textarea,
  .form-group select,
  .field-inputs input,
  .field-inputs textarea,
  .field-inputs select {
    font-size: 16px; /* keeps iOS from zooming the viewport */
  }
  .btn {
    padding: 11px 18px;
    font-size: 14px;
  }
}

@media (max-width: 980px) {
  .job-landing-header {
    padding: 16px 20px;
  }
  .job-landing-hero {
    grid-template-columns: 1fr;
    padding: 34px 24px 22px;
  }
  .job-landing-copy h1 {
    font-size: 44px;
  }
  .job-landing-lead {
    font-size: 23px;
  }
  .job-landing-image--organic img {
    border-radius: 28px 28px 28px 8px;
  }
  .job-landing-image:not(.job-landing-image--preframed):not(.job-landing-image--organic) img {
    border-radius: 28px 28px 28px 8px;
  }
  .job-landing-leaf-accent {
    left: -34px;
    bottom: -18px;
    transform: scale(0.8);
    transform-origin: left bottom;
  }
  .job-landing-feature-grid {
    grid-template-columns: 1fr;
    margin: 16px 24px 0;
  }
  .job-landing-description-section {
    margin: 16px 24px 0;
    padding: 18px 16px;
  }
  .job-landing-start-card {
    width: calc(100% - 32px);
    grid-template-columns: 1fr;
    justify-items: center;
    text-align: center;
    padding: 28px 22px;
  }
  .job-landing-start-card .captcha-block-start,
  .job-landing-start-card .captcha-block-start .recaptcha-widget {
    align-items: center;
    text-align: center;
  }
  .job-landing-trust-row {
    width: calc(100% - 32px);
    grid-template-columns: 1fr;
  }
  .job-landing-trust-item {
    border-right: 0;
    border-bottom: 1px solid rgba(15, 23, 42, 0.08);
  }
  .job-landing-trust-item:last-child {
    border-bottom: 0;
  }
}

@media (max-width: 640px) {
  .intake-card--job-landing {
    border-radius: 12px;
  }
  .job-landing-header {
    flex-direction: column;
    align-items: flex-start;
  }
  .job-landing-brand {
    font-size: 18px;
  }
  .job-landing-brand img {
    height: 48px;
    max-width: 120px;
  }
  .job-landing-hero {
    padding: 28px 18px 18px;
  }
  .job-landing-copy h1 {
    font-size: 34px;
  }
  .job-landing-lead {
    font-size: 21px;
  }
  .job-landing-description {
    font-size: 15px;
  }
  .job-landing-leaf-accent {
    display: none;
  }
  .job-landing-feature-grid {
    grid-template-columns: 1fr;
    margin: 0 14px;
  }
  .job-landing-start-card {
    width: calc(100% - 20px);
  }
  .job-landing-start-icon {
    width: 76px;
    height: 76px;
    font-size: 34px;
  }
  .job-landing-start-body h2 {
    font-size: 22px;
  }
}

.df-loading,
.df-fatal {
  padding: 2.5rem 1rem;
  text-align: center;
  color: var(--df-muted, #5c6b63);
}

.public-intake :deep(.form-group) label,
.public-intake :deep(.form-grid label) {
  font-weight: 600;
  font-size: 0.875rem;
  color: var(--df-text, #1a2e24);
}

.public-intake :deep(.form-grid) {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 0.4rem 0.65rem;
  align-items: start;
}

.public-intake :deep(.form-group--span-12) {
  grid-column: span 12;
}

.public-intake :deep(.form-group--span-8) {
  grid-column: span 8;
}

.public-intake :deep(.form-group--span-6) {
  grid-column: span 6;
}

.public-intake :deep(.form-group--span-4) {
  grid-column: span 4;
}

.public-intake :deep(.form-group--span-3) {
  grid-column: span 3;
}

.intake-step-body {
  width: 100%;
  max-width: 52rem;
  margin: 0 auto;
}

.public-intake :deep(.intake-section) {
  margin-bottom: 1.1rem;
  padding-bottom: 1rem;
  border-bottom: 1px solid var(--df-border, #e2e6e3);
}

.public-intake :deep(.intake-section:last-child) {
  border-bottom: none;
  padding-bottom: 0;
}

.public-intake :deep(.custom-fields),
.public-intake :deep(.clients-block),
.public-intake :deep(.multi-client-plan-block) {
  margin-bottom: 1.1rem;
}

.public-intake :deep(.form-group) {
  margin-bottom: 0;
}

.public-intake :deep(.form-group label) {
  margin-bottom: 3px;
}

.public-intake :deep(.field-inputs .form-grid) {
  gap: 0.45rem 0.7rem;
}

.public-intake :deep(.field-inputs h4) {
  margin: 0 0 0.35rem;
  font-size: 1rem;
}

.public-intake :deep(.radio-group) {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 0.35rem 0.65rem;
  margin-bottom: 0;
}

.public-intake :deep(.radio-group .radio-row) {
  margin: 0;
}

.public-intake :deep(.client-card),
.public-intake :deep(.bound-client-card),
.public-intake :deep(.multi-client-plan-block),
.public-intake :deep(.multi-client-consent-panel) {
  border: 1px solid var(--df-border, #e2e6e3);
  border-radius: var(--df-radius, 14px);
  padding: 0.75rem 0.9rem;
  background: var(--df-surface, #fff);
  margin-bottom: 0.65rem;
}

.public-intake :deep(.step h3),
.public-intake :deep(.step h4) {
  color: var(--df-primary, #1e4d3b);
}

.public-intake :deep(.custom-fields h4),
.public-intake :deep(.clients-header h4) {
  margin: 0.45rem 0 0.15rem;
  font-size: 1rem;
}

.public-intake :deep(.custom-fields .muted) {
  margin-bottom: 0.35rem !important;
  font-size: 0.82rem;
  line-height: 1.35;
}

@media (max-width: 700px) {
  .intake-step-body {
    max-width: none;
  }

  .public-intake :deep(.form-group--span-3),
  .public-intake :deep(.form-group--span-4),
  .public-intake :deep(.form-group--span-6),
  .public-intake :deep(.form-group--span-8) {
    grid-column: span 12;
  }

  .df-shell--form-mode .df-choice-grid {
    grid-template-columns: 1fr;
  }
}

.df-cover-secondary-actions {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.df-not-my-school {
  min-width: 220px;
}

.df-need-help {
  border: none;
  background: transparent;
  color: var(--df-primary, #1e4d3b);
  font-weight: 600;
  cursor: pointer;
  text-decoration: underline;
  padding: 4px 8px;
}

.splash-support-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: grid;
  place-items: center;
  z-index: 80;
  padding: 16px;
}

.splash-support-modal {
  width: min(480px, 100%);
  background: #fff;
  border-radius: 16px;
  padding: 20px;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
}

.splash-support-modal h3 {
  margin: 0 0 6px;
}

.splash-support-form {
  display: grid;
  gap: 10px;
  margin-top: 12px;
}

.splash-support-form label {
  display: grid;
  gap: 4px;
  font-weight: 600;
  font-size: 0.9rem;
}

.splash-support-form input,
.splash-support-form textarea {
  border: 1px solid #d1d5db;
  border-radius: 10px;
  padding: 10px 12px;
  font: inherit;
}

.splash-support-honeypot {
  position: absolute;
  left: -9999px;
  opacity: 0;
  height: 0;
  width: 0;
}

.splash-support-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.splash-support-modal .success {
  color: #047857;
  margin: 0;
}

.intake-interview-page {
  margin-top: 0.2rem;
}

.intake-interview-page :deep(.df-field) {
  margin-bottom: 0.35rem;
  gap: 0.12rem;
}

.intake-interview-page :deep(.df-field-help) {
  font-size: 0.74rem;
  line-height: 1.3;
}

.intake-interview-page :deep(.df-choice-group) {
  margin: 0.08rem 0 0.12rem;
}

.df-section-kicker {
  margin: 1.15rem 0 0.35rem;
  font-size: 0.78rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--df-primary, #1e4d3b);
  font-weight: 700;
}

.intake-interview-page :deep(.df-field-label) {
  font-size: 0.98rem;
  line-height: 1.4;
}

.intake-child-banner {
  margin: 0 0 0.75rem;
  font-size: 0.92rem;
  font-weight: 650;
  color: var(--df-primary, #1e4d3b);
}

.child-review-card {
  border: 1px solid var(--df-border, #d7e3dc);
  border-radius: 12px;
  padding: 1rem 1.1rem;
  background: var(--df-surface, #fff);
  margin-bottom: 1.25rem;
}

.child-review-summary {
  display: grid;
  gap: 0.65rem;
  margin: 0.75rem 0 1rem;
}

.child-review-summary div {
  display: grid;
  gap: 0.15rem;
}

.child-review-summary dt {
  font-size: 0.75rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--df-muted, #5b6b63);
}

.child-review-summary dd {
  margin: 0;
  font-size: 0.95rem;
  line-height: 1.45;
  color: #1f2937;
  word-break: break-word;
}

.doc-sig-applied,
.doc-sig-reuse {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  margin-top: 0.5rem;
}
.doc-sig-saved-label {
  font-weight: 700;
  color: #166534;
}
.doc-sig-preview {
  max-width: 280px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  background: #fff;
}
.doc-sig-thumb {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  border: 1px solid #99f6e4;
  background: #f0fdfa;
  border-radius: 10px;
  padding: 10px 12px;
  cursor: pointer;
  max-width: 320px;
  text-align: left;
  font: inherit;
  font-weight: 700;
  color: #0f766e;
}
.doc-sig-thumb img {
  max-width: 240px;
  max-height: 72px;
  object-fit: contain;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}

.child-review-add {
  margin-top: 1.25rem;
  padding: 1.1rem 1.2rem;
  border: 1.5px dashed var(--df-primary, #1e4d3b);
  border-radius: 14px;
  background: color-mix(in srgb, var(--df-primary, #1e4d3b) 6%, #fff);
}
.child-review-add-btn {
  min-height: 3.1rem;
  padding: 0.85rem 1.4rem;
  font-size: 1.05rem;
  font-weight: 700;
  width: min(100%, 22rem);
}

.public-intake :deep(.df-notice) {
  margin: 0.35rem 0 1rem;
}

.public-intake.public-intake--office-start.df-page--scenic-side {
  /* Fit height with a centered crop — between tight cover-zoom and letterboxing. */
  background-position: center center;
  background-size: auto 100%;
  background-repeat: no-repeat;
  background-color: #1c3d52;
}

/* Drop the opaque “panel over the scenic photo” on office start. */
.public-intake.public-intake--office-start.df-page--scenic-side :deep(.df-sidebar) {
  background: transparent !important;
  border-right: none !important;
  box-shadow: none !important;
  overflow: visible !important;
}

.public-intake.public-intake--office-start.df-page--scenic-side :deep(.df-main::before) {
  display: none !important;
}

.public-intake.public-intake--office-start :deep(.df-shell),
.public-intake.public-intake--office-start :deep(.df-sidebar),
.public-intake.public-intake--office-start :deep(.df-main),
.public-intake.public-intake--office-start :deep(.df-main-body),
.public-intake.public-intake--office-start :deep(.df-sidebar-inner) {
  overflow: visible;
}

.public-intake.public-intake--office-start :deep(.df-main-body--cover),
.public-intake :deep(.df-shell--cover-mode:has(.intake-start-page) .df-main-body--cover) {
  max-width: none;
  width: 100%;
  align-items: stretch;
  justify-content: flex-start;
  text-align: left;
  padding-top: clamp(0.75rem, 2vh, 1.25rem);
  padding-bottom: clamp(1.25rem, 3vh, 2rem);
  padding-left: clamp(0.75rem, 2vw, 1.5rem);
  padding-right: clamp(0.75rem, 2vw, 1.5rem);
  overflow: visible;
  box-sizing: border-box;
}

.public-intake.public-intake--office-start :deep(.df-shell--cover-mode) {
  --df-sidebar-w: clamp(220px, 22vw, 300px);
  align-items: stretch;
}

.public-intake.public-intake--office-start :deep(.df-sidebar) {
  width: var(--df-sidebar-w);
  min-width: var(--df-sidebar-w);
  max-width: var(--df-sidebar-w);
  flex-shrink: 0;
  box-sizing: border-box;
  padding: clamp(1rem, 2vw, 1.5rem) clamp(0.75rem, 1.5vw, 1.1rem);
}

.intake-start-page {
  width: 100%;
  position: relative;
  display: flex;
  flex-direction: column;
}

.intake-start-welcome {
  margin: 0 0 1rem 0.15rem;
}

.intake-start-welcome-block,
.intake-start-glad-block {
  position: relative;
  width: min(780px, 100%);
  max-width: 100%;
  margin-bottom: 0.45rem;
  z-index: 3;
  background: rgba(255, 255, 255, 0.5);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-radius: 16px;
  padding: 0.55rem 1.25rem 0.65rem;
  border: 1px solid rgba(255, 255, 255, 0.45);
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.06);
  box-sizing: border-box;
}

.intake-start-welcome-block {
  width: min(920px, 100%);
  padding: 0.6rem 1.5rem 0.7rem;
}

.intake-start-welcome-block .intake-start-welcome-title {
  display: block;
  width: 100%;
}

.intake-start-glad-block {
  width: fit-content;
  max-width: min(780px, 100%);
}

.intake-start-block {
  position: relative;
  width: 100%;
}

.intake-start-block--help {
  margin-top: auto;
}

.intake-start-block--editing,
.intake-start-rail--editing .intake-start-block {
  outline: 1px dashed rgba(29, 78, 216, 0.3);
  outline-offset: 6px;
  border-radius: 12px;
  cursor: move;
  z-index: 6;
}

.intake-start-block--selected {
  outline: 2px dashed rgba(29, 78, 216, 0.65);
  z-index: 8;
}

.intake-start-block-tools {
  position: absolute;
  top: -1.4rem;
  left: 0;
  display: flex;
  gap: 0.35rem;
  z-index: 7;
}

/* The rail has no room above its first block, so keep those chips inside. */
.intake-start-block--brand .intake-start-block-tools,
.intake-start-block--help .intake-start-block-tools {
  top: 0.15rem;
  left: 0.15rem;
}

.intake-start-block-tools .ajl-hide,
.intake-start-block-tools .ajl-drag {
  position: static;
  border: 0;
  border-radius: 999px;
  padding: 0.15rem 0.55rem;
  font-size: 0.7rem;
  font-weight: 700;
  cursor: grab;
}

.intake-start-block-tools .ajl-drag {
  background: #1d4ed8;
  color: #fff;
}

.intake-start-block-tools .ajl-hide {
  background: #fff;
  color: #7f1d1d;
  border: 1px solid #fecaca;
}

.intake-start-welcome-title {
  margin: 0;
  font-family: 'Great Vibes', cursive;
  font-size: inherit;
  line-height: 1.12;
  color: #123c6d;
  text-align: inherit;
  white-space: normal;
  overflow-wrap: normal;
  word-break: normal;
}

.intake-start-welcome-glad {
  margin: 0.2rem 0 0.75rem;
  font-weight: 700;
  font-size: inherit;
  color: #10231f;
  text-align: inherit;
  text-decoration: underline;
  text-decoration-color: #f5c518;
  text-underline-offset: 0.28rem;
}

.intake-start-rail {
  display: flex;
  flex-direction: column;
  height: 100%;
  gap: 1.1rem;
  color: #123c6d;
}

.intake-start-logo {
  height: auto;
  object-fit: contain;
  display: block;
}

.intake-start-logo-fallback {
  width: 3rem;
  height: 3rem;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: rgba(18, 60, 109, 0.1);
  color: #123c6d;
  font-weight: 700;
}

.intake-start-tagline {
  margin: 0.55rem 0 0;
  letter-spacing: 0.1em;
  font-size: 0.68rem;
  text-transform: uppercase;
  font-weight: 700;
  color: #1f6b4a;
}

.intake-start-script {
  margin: 0.25rem 0 0;
  font-family: 'Great Vibes', cursive;
  line-height: 1.05;
  color: #123c6d;
}

.intake-start-values {
  list-style: none;
  margin: 0.75rem 0 0;
  padding: 0;
  display: grid;
  gap: 0.55rem;
  font-size: 0.84rem;
  line-height: 1.35;
}

.intake-start-values li {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.intake-start-help {
  border: 1px solid rgba(18, 60, 109, 0.16);
  background: rgba(255, 255, 255, 0.55);
  border-radius: 12px;
  padding: 0.75rem 0.8rem;
}

.intake-start-help h2 {
  margin: 0 0 0.25rem;
  font-size: 1rem;
}

.intake-start-help p,
.intake-start-help-line {
  margin: 0 0 0.35rem;
  color: inherit;
  text-decoration: none;
  display: block;
  font-weight: 600;
}

.intake-start-help-btn {
  width: 100%;
  margin-top: 0.4rem;
  border: 0;
  border-radius: 999px;
  padding: 0.65rem 0.85rem;
  background: #3b82f6;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}

.intake-start-page .ajl-inline {
  width: 100%;
  border: 1px dashed #94a3b8;
  background: #fff;
  color: #111827;
  font: inherit;
  border-radius: 8px;
  padding: 0.2rem 0.4rem;
}

.intake-start-page .ajl-inline--area {
  resize: both;
  min-width: 8rem;
  max-width: 100%;
}

.public-intake.public-intake--office-start :deep(.intake-start-rail .ajl-inline) {
  width: 100%;
  border: 1px dashed #94a3b8;
  background: #fff;
  color: #111827;
  font: inherit;
  border-radius: 8px;
  padding: 0.2rem 0.4rem;
}

.intake-start-editbar {
  position: sticky;
  top: 0;
  z-index: 40;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.75rem;
  width: 100%;
  padding: 0.5rem 0.65rem;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(10px);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
}

.intake-start-edit-target {
  font-size: 0.72rem;
  font-weight: 800;
  color: #0f172a;
  background: #fde68a;
  border-radius: 999px;
  padding: 0.25rem 0.7rem;
  white-space: nowrap;
}

.intake-start-page .ajl-align-group {
  display: inline-flex;
  gap: 2px;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  padding: 2px;
}

.intake-start-page .ajl-align-btn {
  border: 0;
  background: transparent;
  border-radius: 999px;
  padding: 0.2rem 0.6rem;
  font-size: 0.85rem;
  font-weight: 700;
  color: #334155;
  cursor: pointer;
  line-height: 1.2;
}

.intake-start-page .ajl-align-btn--active {
  background: #1d4ed8;
  color: #fff;
}

.intake-start-page .ajl-edit-field {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #111827;
  background: rgba(255, 255, 255, 0.9);
  border-radius: 999px;
  padding: 0.25rem 0.55rem;
}

.intake-start-page .ajl-edit-field input[type='range'] {
  max-width: 8.5rem;
}

.intake-start-edit-hint,
.intake-start-edit-ok {
  font-size: 0.8rem;
  color: #123c6d;
}

.intake-start-edit-error {
  font-size: 0.8rem;
  color: #b42318;
}

.intake-start-page .ajl-edit-btn {
  border: 0;
  border-radius: 999px;
  padding: 0.4rem 0.85rem;
  background: #1f6b4a;
  color: #fff;
  font-weight: 700;
  cursor: pointer;
}

.intake-start-page .ajl-edit-btn--ghost {
  background: rgba(255, 255, 255, 0.85);
  color: #123c6d;
  border: 1px solid rgba(18, 60, 109, 0.2);
}

.public-intake {
  max-width: 100%;
  overflow-x: hidden;
}

.intake-start-card {
  position: relative;
  z-index: 1;
  background: rgba(255, 255, 255, 0.62);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.5);
  border-radius: 24px;
  padding: clamp(0.95rem, 2vw, 1.45rem);
  box-shadow: 0 16px 40px rgba(15, 23, 42, 0.08);
  width: min(780px, 100%);
  max-width: 100%;
  box-sizing: border-box;
  margin: 0 auto;
  text-align: left;
}

.intake-start-card--editing {
  outline: 1px dashed rgba(29, 78, 216, 0.45);
  cursor: move;
}

.intake-start-card .ajl-drag {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 4;
  border: 0;
  border-radius: 999px;
  padding: 0.25rem 0.6rem;
  background: #1d4ed8;
  color: #fff;
  font-size: 0.75rem;
  font-weight: 700;
  cursor: grab;
}

.intake-start-card .ajl-resize {
  position: absolute;
  z-index: 4;
  background: #1d4ed8;
  border: 2px solid #fff;
}

.intake-start-card .ajl-resize--e,
.intake-start-block .ajl-resize--e {
  top: 50%;
  right: -7px;
  width: 12px;
  height: 28px;
  margin-top: -14px;
  border-radius: 999px;
  cursor: ew-resize;
}

.intake-start-block .ajl-resize {
  position: absolute;
  z-index: 7;
  background: #1d4ed8;
  border: 2px solid #fff;
}

.intake-start-heart {
  width: 3rem;
  height: 3rem;
  margin: 0 auto 0.85rem;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--df-primary, #1b3d2f) 14%, #fff);
  color: var(--df-primary, #1b3d2f);
  font-size: 1.35rem;
}

.intake-start-page .ai-page-title {
  text-align: center;
}

.intake-start-page .ai-page-lead {
  text-align: center;
  max-width: 42rem;
  margin-left: auto;
  margin-right: auto;
}

.intake-start-col-num {
  color: var(--df-primary, #1b3d2f);
  margin-right: 0.2rem;
}

.intake-start-list--checks {
  list-style: none;
  padding-left: 0;
}

.intake-start-list--checks li {
  position: relative;
  padding-left: 1.35rem;
  margin-bottom: 0.4rem;
}

.intake-start-list--checks li::before {
  content: '✓';
  position: absolute;
  left: 0;
  color: var(--df-primary, #1b3d2f);
  font-weight: 700;
}

.intake-start-basics-icon {
  margin-right: 0.35rem;
}

.intake-start-continue {
  width: 100%;
  margin-top: 1.35rem;
  min-height: 3rem;
  border-radius: 12px;
  font-weight: 700;
}

.intake-start-support {
  margin: 0.85rem 0 0;
  text-align: center;
  color: var(--df-muted, #64748b);
  font-size: 0.88rem;
}

.intake-start-support-link {
  border: 0;
  background: none;
  padding: 0;
  color: var(--df-primary, #1b3d2f);
  font-weight: 700;
  cursor: pointer;
  text-decoration: underline;
}

.intake-start-page select {
  width: 100%;
  min-height: 2.5rem;
  border-radius: 10px;
  border: 1px solid var(--df-border, #dce8e2);
  padding: 0.45rem 0.7rem;
  background: #fff;
}

.intake-start-page .ai-pathway-card {
  min-height: 3.35rem;
  text-align: left;
  padding: 0.65rem 0.85rem;
}

.intake-start-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1.25rem;
  margin: 1.25rem 0 1.75rem;
}

.intake-start-col-title,
.intake-start-basics-title {
  margin: 0 0 0.65rem;
  font-size: 1rem;
  color: var(--df-primary, #1b3d2f);
}

.intake-start-page .intake-start-basics-title {
  text-align: center;
  margin-top: 0.35rem;
}

.intake-start-page .intake-identity-grid {
  max-width: none;
  margin-left: 0;
  margin-right: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem 0.75rem;
  align-items: flex-end;
}

.intake-start-page .intake-identity-grid .form-group {
  grid-column: auto;
  margin: 0;
  min-width: 0;
}

.intake-start-page .intake-identity-grid .form-group--name { width: 13.5rem; }
.intake-start-page .intake-identity-grid .form-group--middle { width: 10.5rem; }
.intake-start-page .intake-identity-grid .form-group--phone,
.intake-start-page .intake-identity-grid .form-group--dob { width: 11.25rem; }
.intake-start-page .intake-identity-grid .form-group--email { width: 18.5rem; }
.intake-start-page .intake-identity-grid .form-group--rel { width: 16rem; }

.intake-start-page .intake-identity-grid input,
.intake-start-page .intake-identity-grid select {
  width: 100%;
}

.intake-start-dependents {
  width: 100%;
  display: grid;
  gap: 0.45rem;
  margin: 0;
  padding: 0.65rem 0.75rem 0.75rem;
  border: 1px solid #d7e3dc;
  border-radius: 12px;
  background: #fff;
}

.intake-start-dependents-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
}

.intake-start-dependents-head strong {
  color: var(--df-primary, #1b3d2f);
  font-size: 0.95rem;
}

.intake-add-dependent {
  border: 1px solid var(--df-primary, #1b3d2f);
  background: #fff;
  color: var(--df-primary, #1b3d2f);
  border-radius: 8px;
  padding: 0.28rem 0.65rem;
  font-weight: 700;
  font-size: 0.8rem;
  cursor: pointer;
}

.intake-start-child {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 0.55rem;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  align-items: flex-end;
}

.intake-start-child .form-group {
  margin: 0;
  flex: 1 1 8.5rem;
}

.intake-start-child-head {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.92rem;
}

.intake-start-add-child {
  display: flex;
  align-items: center;
  min-height: 4.5rem;
}

.intake-start-consent,
.intake-start-consent-note {
  width: 100%;
}

@media (max-width: 720px) {
  .intake-start-page .intake-identity-grid .form-group--name,
  .intake-start-page .intake-identity-grid .form-group--middle,
  .intake-start-page .intake-identity-grid .form-group--phone,
  .intake-start-page .intake-identity-grid .form-group--dob,
  .intake-start-page .intake-identity-grid .form-group--email,
  .intake-start-page .intake-identity-grid .form-group--rel {
    width: 100%;
  }
  .intake-start-child {
    flex: 1 1 100%;
  }
}

.intake-start-child-remove,
.intake-same-as-me {
  border: 0;
  background: none;
  cursor: pointer;
  padding: 0;
  font-weight: 700;
}

.intake-start-child-remove {
  color: #64748b;
  font-size: 0.82rem;
}

.intake-same-as-me {
  margin-left: 0.45rem;
  color: var(--df-primary, #1b3d2f);
  font-size: 0.8rem;
  text-decoration: underline;
}

.intake-same-as-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.75rem;
  margin-bottom: 0.25rem;
}
.intake-same-as-actions .intake-same-as-me {
  margin-left: 0;
}

.intake-start-add-child,
.intake-start-consent,
.intake-start-consent-note {
  grid-column: 1 / -1;
}

.intake-start-add-child {
  margin: 0.15rem 0 0.2rem;
}

.intake-start-consent-note {
  margin: 0;
  color: #64748b;
  font-size: 0.88rem;
}

.intake-start-list {
  margin: 0;
  padding-left: 1.1rem;
  color: var(--df-muted, #64748b);
  font-size: 0.92rem;
  line-height: 1.55;
}

.intake-who-stack {
  display: grid;
  gap: 0.65rem;
}

.intake-who-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
}

.intake-who-icon {
  display: inline-flex;
  width: 2.25rem;
  height: 2.25rem;
  align-items: center;
  justify-content: center;
  font-size: 1.35rem;
  margin-bottom: 0.35rem;
}

.intake-card-section {
  background: #fff;
  border: 1px solid var(--df-border, #dce8e2);
  border-radius: 16px;
  padding: 1.15rem 1.2rem 1.25rem;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.intake-pager-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.intake-pager-meta {
  color: var(--df-muted, #64748b);
  font-size: 0.85rem;
  font-weight: 600;
}

.intake-continue-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 2.75rem;
  padding: 0.7rem 1.25rem;
  border-radius: 12px;
}

.intake-save-later-btn,
.intake-back-btn {
  min-height: 2.5rem;
  border-radius: 12px;
}

.intake-secondary-actions {
  margin-top: 1.25rem;
}

@media (max-width: 900px) {
  .intake-start-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 720px) {
  .intake-who-grid {
    grid-template-columns: 1fr;
  }

  .intake-pager-footer {
    flex-direction: column;
    align-items: stretch;
  }

  .intake-pager-meta {
    text-align: center;
    order: -1;
  }
}

.intake-pager-actions {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.intake-sex-row,
.intake-sex-plus-wrap {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-top: 0.4rem;
}

.intake-sex-plus {
  width: auto;
  min-height: 2.5rem;
  padding: 0.5rem 0.8rem;
  border-radius: 12px;
  border: 1px solid #1f6b4a;
  background: #fff;
  color: #1f6b4a;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.4;
  cursor: pointer;
}

.intake-sex-plus-input {
  flex: 1 1 220px;
  min-width: 12rem;
}

.question-soft-skip {
  outline: 2px solid #f59e0b;
  outline-offset: 4px;
  border-radius: 12px;
}

.intake-return-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: rgba(15, 23, 42, 0.45);
  display: grid;
  place-items: center;
  padding: 1.25rem;
}

.intake-return-card {
  width: min(560px, 100%);
  background: #fff;
  border-radius: 16px;
  padding: 1.25rem 1.35rem;
  box-shadow: 0 18px 40px rgba(15, 23, 42, 0.2);
}

.intake-return-card h3 {
  margin: 0 0 0.5rem;
}

.intake-return-hipaa {
  color: #9a3412;
  font-size: 0.9rem;
}

.intake-return-url {
  width: 100%;
  margin: 0.75rem 0;
}

.intake-return-actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.office-complete-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(16rem, 18rem);
  gap: 1.5rem;
  align-items: start;
}
.office-complete-pager {
  margin: 0.35rem 0 0.45rem;
  font-size: 0.88rem;
  font-weight: 700;
  color: #3d5c52;
}
.office-complete-bar {
  height: 8px;
  border-radius: 999px;
  background: #dce8e2;
  overflow: hidden;
  margin-bottom: 1.1rem;
}
.office-complete-bar span {
  display: block;
  width: 100%;
  height: 100%;
  background: #2f6b4f;
}
.office-complete-card {
  background: #fff;
  border: 1px solid #d7e3dc;
  border-radius: 20px;
  padding: 1.4rem 1.5rem 1.15rem;
  box-shadow: 0 10px 28px rgba(20, 40, 30, 0.08);
}
.office-complete-hero {
  text-align: center;
  margin-bottom: 1.1rem;
}
.office-complete-check {
  width: 3.4rem;
  height: 3.4rem;
  margin: 0 auto 0.75rem;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: #e7f4ec;
  color: #1f6b4a;
  font-size: 1.5rem;
  font-weight: 800;
}
.office-complete-hero h2 {
  margin: 0 0 0.35rem;
  font-family: Georgia, 'Times New Roman', serif;
  color: #16382c;
}
.office-complete-received {
  margin: 0 0 0.35rem;
  font-weight: 700;
}
.office-complete-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.85rem;
  margin: 0.5rem 0 1rem;
}
.office-complete-grid div {
  background: #f7fbf8;
  border-radius: 12px;
  padding: 0.75rem 0.85rem;
}
.office-complete-grid strong,
.office-complete-grid p {
  display: block;
  margin: 0.15rem 0 0;
}
.office-complete-next {
  background: #eef6f1;
  border-radius: 14px;
  padding: 0.9rem 1rem;
}
.office-complete-next h3,
.office-complete-aside h3,
.office-complete-support h4 {
  margin: 0 0 0.55rem;
}
.office-complete-next ol,
.office-complete-aside-list {
  margin: 0;
  padding-left: 1.15rem;
  display: grid;
  gap: 0.45rem;
}
.office-complete-download {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  align-items: flex-start;
  margin-top: 1rem;
  padding-top: 0.85rem;
  border-top: 1px solid #d7e3dc;
}
.office-complete-portal {
  margin-top: 1.35rem;
  padding: 1.15rem 1.2rem;
  border: 2px solid #0f766e;
  border-radius: 14px;
  background: linear-gradient(180deg, #f0fdfa 0%, #ffffff 48%);
  box-shadow: 0 10px 28px rgba(15, 118, 110, 0.08);
  display: block;
}
.office-complete-portal-head h3 {
  margin: 0 0 0.35rem;
  font-size: 1.2rem;
  color: #0f766e;
}
.office-complete-portal-head p {
  margin: 0 0 0.85rem;
  color: #374151;
}
.office-complete-portal-creds {
  display: grid;
  gap: 0.65rem;
  margin-bottom: 0.9rem;
}
.office-complete-portal-creds > div {
  display: grid;
  gap: 0.15rem;
}
.office-complete-portal-creds span {
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #6b7280;
  font-weight: 700;
}
.office-complete-portal-creds strong {
  font-size: 1rem;
  word-break: break-word;
}
.office-temp-pw {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  background: #ecfdf5;
  border: 1px dashed #5eead4;
  border-radius: 8px;
  padding: 0.4rem 0.55rem;
  display: inline-block;
}
.office-complete-portal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.intake-start-custody {
  width: 100%;
  display: grid;
  gap: 0.35rem;
  padding: 0.65rem 0.75rem 0.75rem;
  border: 1px solid #d7e3dc;
  border-radius: 12px;
  background: #fff;
}
.intake-start-custody--school {
  margin: 0.85rem 0 1.1rem;
  padding: 1rem 1.05rem 1.15rem;
  border-color: color-mix(in srgb, var(--df-primary, #1e4d3b) 22%, #d7e3dc);
  border-radius: 14px;
  background: color-mix(in srgb, var(--df-primary, #1e4d3b) 4%, #fff);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.intake-start-custody--school :deep(.ogi-title) {
  font-size: 1.02rem;
  font-weight: 700;
  color: var(--df-primary, #1e4d3b);
  margin-bottom: 0.35rem;
}
.intake-start-custody--school :deep(.ogi-rights),
.intake-start-custody--school :deep(.ogi-row label) {
  font-size: 0.9rem;
  font-weight: 600;
  color: #1f2937;
}
.intake-start-custody--school :deep(.ogi-rights select),
.intake-start-custody--school :deep(.ogi input),
.intake-start-custody--school :deep(.ogi select) {
  min-height: 2.65rem;
  border-radius: 10px;
  border: 1px solid #d7e0db;
  background: #fff;
  padding: 0.55rem 0.75rem;
  font: inherit;
}
.intake-start-custody--school :deep(.ogi-info),
.intake-start-custody--school :deep(.ogi-details) {
  font-size: 0.84rem;
  line-height: 1.45;
  color: #475569;
}
.intake-start-custody--school :deep(.ogi-upload) {
  border: 1px dashed #b7c9be;
  border-radius: 12px;
  background: #fff;
  padding: 0.75rem;
}
.intake-start-custody select,
.intake-start-custody input {
  width: 100%;
  min-height: 2.35rem;
}
.office-email-copy {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  width: 100%;
  margin-top: 0.5rem;
}
.office-email-copy input {
  flex: 1 1 12rem;
  min-height: 2.4rem;
  border: 1px solid #d7e3dc;
  border-radius: 10px;
  padding: 0.35rem 0.65rem;
}
.office-complete-download-error {
  margin: 0.45rem 0 0;
  color: #b42318;
  font-size: 0.9rem;
}
.office-complete-aside {
  display: grid;
  gap: 1rem;
}
.office-complete-support {
  background: #f7fbf8;
  border-radius: 14px;
  padding: 0.9rem 1rem;
  display: grid;
  gap: 0.35rem;
}
.office-complete-support a {
  color: inherit;
  font-weight: 700;
  text-decoration: none;
}
.clinical-instrument-card {
  border: 1px solid #d7e3dc;
  border-radius: 16px;
  padding: 1rem 1.1rem 0.35rem;
  margin-bottom: 1rem;
  background: #fbfefc;
}
.clinical-instrument-head {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
  align-items: flex-start;
  margin-bottom: 0.75rem;
}
.clinical-instrument-kicker {
  display: inline-block;
  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #1f6b4a;
  background: #e7f4ec;
  border-radius: 999px;
  padding: 0.15rem 0.55rem;
  margin-bottom: 0.35rem;
}
.clinical-instrument-title {
  margin: 0.15rem 0 0.35rem;
  font-size: 1.15rem;
  color: #16382c;
}
.public-intake .packet-section-step,
.public-intake .smart-disclosure-step,
.public-intake .doc-preview,
.ai-layout-main--full {
  max-width: none;
  width: 100%;
}
@media (max-width: 960px) {
  .office-complete-layout,
  .office-complete-grid {
    grid-template-columns: 1fr;
  }
  .clinical-instrument-head {
    flex-direction: column;
  }
  .public-intake :deep(.df-shell) {
    min-width: 0;
  }
  .intake-start-card {
    width: 100% !important;
    max-width: 100%;
    transform: none !important;
    padding: 1.15rem 1rem calc(1.5rem + env(safe-area-inset-bottom, 0px));
  }
  .intake-start-page .ai-page-title {
    font-size: clamp(1.4rem, 7vw, 1.85rem);
    overflow-wrap: anywhere;
  }
  .intake-start-page .ai-page-lead {
    max-width: 100%;
    font-size: 0.95rem;
  }
  .intake-start-grid {
    grid-template-columns: 1fr;
  }
  .public-intake :deep(input),
  .public-intake :deep(select),
  .public-intake :deep(textarea) {
    font-size: 16px;
    max-width: 100%;
  }
}

.reminder-consent-panel {
  margin-top: 1.25rem;
  padding: 1.15rem 1.1rem;
  border: 1px solid rgba(16, 35, 31, 0.12);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.5);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  text-align: left;
}
.reminder-consent-panel--office {
  margin: 0 0 1rem;
}
.reminder-consent-title {
  margin: 0 0 0.4rem;
  font-size: 1.1rem;
  font-weight: 700;
  color: #10231f;
}
.reminder-consent-lead {
  margin: 0 0 0.75rem;
  font-size: 0.95rem;
  line-height: 1.5;
  color: #334155;
}
.reminder-consent-fields {
  margin-bottom: 0.75rem;
}
.reminder-consent-more {
  background: none;
  border: 0;
  padding: 0;
  color: #1f6b4a;
  font-weight: 600;
  font-size: 0.9rem;
  cursor: pointer;
  text-decoration: underline;
}
.reminder-consent-more-body {
  margin: 0.55rem 0 0;
  font-size: 0.88rem;
  line-height: 1.5;
  color: #475569;
}
.reminder-consent-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  margin-top: 1rem;
}
.reminder-consent-actions .btn--selected,
.reminder-consent-actions .btn--selected:hover,
.reminder-consent-actions .btn--selected:focus {
  background: #1f6b4a;
  color: #fff;
  border-color: #1f6b4a;
}
.reminder-consent-decline-hint {
  margin: 0.75rem 0 0;
  font-size: 0.85rem;
  line-height: 1.45;
}
/* Keep the first enrollment step focused on the request and the first fields. */
.public-intake.public-intake--compact-start { background:#f3f7f4; color:#203e34; }
.public-intake--compact-start :deep(.df-shell),
.public-intake--compact-start :deep(.df-main) { background:transparent; }
.public-intake--compact-start :deep(.df-main::before),
.public-intake--compact-start :deep(.df-main-decor) { display:none; }
.public-intake--compact-start :deep(.df-main-header) { width:100%; max-width:1000px; margin:0 auto; padding:16px 24px 0; box-sizing:border-box; background:transparent; }
.public-intake.public-intake--compact-start :deep(.df-main-body--cover) { max-width:1000px; margin:0 auto; padding:16px 24px 40px; }
.public-intake--compact-start :deep(.intake-back-btn) { border:0; background:transparent; padding:8px 0; box-shadow:none; font-size:13px; min-height:36px; }
.public-intake--compact-start .intake-start-meta { display:flex; flex-wrap:wrap; gap:6px 18px; color:#617469; font-size:12px; padding-bottom:16px; border-bottom:1px solid #e5ebe7; }
.public-intake--compact-start .intake-start-grid { display:block; margin:20px 0 12px; }
.public-intake--compact-start .intake-start-col-title,
.public-intake--compact-start .intake-start-basics-title { text-align:left; font-family:inherit; font-weight:650; font-size:15px; color:#243e32; margin:0 0 10px; }
.public-intake--compact-start .intake-start-col-num,
.public-intake--compact-start .intake-start-basics-icon { display:none; }
.public-intake--compact-start .intake-who-stack { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; }
.public-intake--compact-start .intake-who-stack .ai-pathway-card { display:flex; flex-direction:row; justify-content:flex-start; align-items:center; gap:8px; min-height:52px; padding:10px; margin:0; border:1px solid #d3dfd7; border-radius:9px; background:#fff; box-shadow:none; text-align:left; }
.public-intake--compact-start .intake-who-stack .ai-pathway-card:hover { border-color:#659a7b; background:#f6faf7; transform:none; }
.public-intake--compact-start .intake-who-stack .ai-pathway-card--selected { border:2px solid #246346; padding:9px; background:#edf6f0; }
.public-intake--compact-start .intake-who-stack .ai-pathway-card:focus-visible { outline:3px solid #7cb29b; outline-offset:3px; }
.public-intake--compact-start .intake-who-stack .ai-pathway-card-title { font-family:inherit; font-size:13px; font-weight:600; color:#254a38; line-height:1.35; margin:0; }
.public-intake--compact-start .intake-who-icon { width:22px; height:22px; flex-shrink:0; font-size:18px; line-height:1; margin:0; }
.intake-start-preparation { margin:12px 0 22px; text-align:left; font-size:13px; color:#4b6757; }
.intake-start-preparation summary { cursor:pointer; width:fit-content; padding:4px 0; }
.intake-start-preparation ul { display:grid; grid-template-columns:1fr 1fr; gap:6px 24px; padding-left:20px; margin:10px 0; font-size:12px; }
.public-intake--compact-start .intake-identity-grid { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); gap:14px 12px; max-width:none; margin:0; text-align:left; align-items:end; }
.public-intake--compact-start .intake-identity-grid .form-group { width:auto; min-width:0; margin:0; grid-column:span 2; }
.public-intake--compact-start .intake-identity-grid label { font-size:12px; font-weight:600; margin:0 0 5px; color:#364c3f; display:block; text-align:left; }
.public-intake--compact-start .intake-identity-grid input,
.public-intake--compact-start .intake-identity-grid select { width:100%; min-height:42px; border:1px solid #ccd9d0; border-radius:7px; padding:8px 10px; background:#fff; font:inherit; font-size:15px; box-sizing:border-box; }
.public-intake--compact-start .intake-identity-grid input.input-error,
.public-intake--compact-start .intake-identity-grid select.input-error { border-color:#b42318; box-shadow:0 0 0 1px #b42318; }
.public-intake--compact-start .intake-start-dependents,
.public-intake--compact-start .intake-start-consent,
.public-intake--compact-start .intake-start-consent-note,
.public-intake--compact-start .intake-start-custody { grid-column:1 / -1; }
.public-intake--compact-start .intake-start-continue { width:auto; min-width:220px; min-height:44px; padding:12px 22px; margin:22px 0 0; font-size:14px; border-radius:8px; background:#20583f; color:white; }
.public-intake--compact-start .reminder-consent-panel { margin:20px 0 0; padding:14px 16px; border-radius:10px; }
.public-intake--compact-start .reminder-consent-title { font-size:15px; }
.public-intake--compact-start .reminder-consent-lead { font-size:13px; }
.public-intake--compact-start .intake-start-support { text-align:left; font-size:12px; margin-top:12px; }
.intake-start-validation p { margin:0 0 8px; }
.intake-start-validation ul { margin:0; padding-left:20px; }
.intake-start-validation button { border:0; padding:4px 0; background:transparent; color:inherit; font:inherit; text-align:left; text-decoration:underline; cursor:pointer; }
.public-intake--compact-start :deep(.office-enrollment-card) { container-type:inline-size; }
@container (max-width:600px) {
 .public-intake--compact-start .intake-identity-grid { grid-template-columns:minmax(0,1fr); }
 .public-intake--compact-start .intake-identity-grid .form-group { grid-column:1 / -1; grid-row:auto; width:auto; min-width:0; }
 .public-intake--compact-start .intake-start-child { display:grid; grid-template-columns:minmax(0,1fr); width:100%; }
}
@media(max-width:600px) {
 .public-intake--compact-start :deep(.df-main-header) { padding:10px 16px 0; }
 .public-intake.public-intake--compact-start :deep(.df-main-body--cover) { padding:12px 12px 28px; }
 .public-intake--compact-start .intake-who-stack { grid-template-columns:1fr 1fr; }
 .public-intake--compact-start .intake-identity-grid { grid-template-columns:minmax(0,1fr); gap:12px; }
 .public-intake--compact-start .intake-identity-grid .form-group { grid-column:1 / -1; grid-row:auto; }
 .public-intake--compact-start .intake-identity-grid input,
 .public-intake--compact-start .intake-identity-grid select { font-size:16px; }
 .public-intake--compact-start .intake-start-continue { width:100%; }
 .intake-start-preparation ul { grid-template-columns:1fr; }
}
</style>
