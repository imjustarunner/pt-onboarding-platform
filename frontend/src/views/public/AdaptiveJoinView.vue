<template>
  <AdaptiveIntakeShell v-if="isProviderEnrollment" enrollment-layout cover-mode :branding="config?.branding" :program-title="config?.agency?.name || 'Enrollment'" :logo-url="thankYouLogoUrl" :language="locale" @update:language="setPublicLocale">
  <section class="provider-enrollment-entry" aria-labelledby="provider-enrollment-title">
    <h1 id="provider-enrollment-title"> {{ tx("Full enrollment with your desired provider") }} </h1>
    <p> {{ tx("Selecting a provider does not guarantee placement. Our support team or a care coordinator will contact you to coordinate care.") }} </p>
    <p v-if="loading" role="status"> {{ tx("Checking availability and opening full enrollment…") }} </p>
    <p v-else-if="loadError" role="alert">{{loadError}}</p>
    <template v-else-if="providerEntryOptions.length">
      <h2> {{ tx("How would you like to meet?") }} </h2>
      <p> {{ tx("Choose a setting to continue to the full enrollment packet.") }} </p>
      <button v-for="option in providerEntryOptions" :key="option.format" type="button" class="df-btn df-btn-primary" @click="continueProviderEnrollment(option.format)">{{option.label}} · {{option.status==='waitlist'?'Join this provider’s waitlist':'Request this provider'}}</button>
    </template>
    <button type="button" class="df-btn df-btn-secondary" :disabled="loading" @click="continueWithoutProvider"> {{ tx("Enroll without a preferred provider") }} </button>
  </section>
  </AdaptiveIntakeShell>
  <div
    v-else-if="showJoinBoot"
    class="ajl-boot"
    role="status"
    aria-live="polite"
  >{{ tx('Loading enrollment…') }}</div>
  <AdaptiveJoinLanding
    v-else-if="config && !loadError && !submitted && phase === 'pathway'"
    :config="config"
    :agency-slug="agencySlug"
    :service-type="resolvedServiceType"
    :quick="quickCard"
    :full="fullCard"
    :contact-phone="joinContactPhone"
    :contact-tel="joinContactTel"
    :contact-email="joinContactEmail"
    :can-edit="canEditLanding"
    @continue="onPathwayContinue"
    @contact-support="openJoinSupport"
    @tenant-updated="onJoinTenantUpdated"
  />
  <AdaptiveIntakeShell
    v-else-if="!loading || submitted || phase !== 'pathway'"
    class="ai-shell-host--join-flow"
    :branding="config?.branding"
    enrollment-layout
    :logo-url="thankYouLogoUrl"
    :language="locale"
    @update:language="setPublicLocale"
    :trust-items="resolvedServiceType && resolvedServiceType !== 'counseling' ? [{ icon: 'shield', label: 'Secure online registration' }, { icon: 'check', label: 'Real people. Personal support.' }] : undefined"
    :program-title="config?.agency?.name || 'Join'"
    :form-title="tx(pageTitle)"
    form-subtitle="Enrollment"
    :pathway-badge="pathwayBadge"
    :progress-steps="localizedSidebarSteps"
    :progress-index="stepIndex"
    :sidebar-steps="localizedSidebarSteps"
    :decor-hero-url="decorHero.url"
    :decor-hero-alt="decorHero.alt"
    :decor-hero-frame-style="decorHero.frameStyle"
    :decor-hero-image-position="decorHero.imagePosition"
    :scenic-sidebar-url="joinQuestionnaireScenicUrl"
    :cover-mode="loading || !!loadError || submitted || phase === 'pathway'"
    :wide="phase === 'quick' || submitted"
    :contact-phone-display="joinContactPhone"
    :contact-phone-tel="joinContactTel"
    :contact-email="joinContactEmail"
    :show-contact-support-action="!!joinContactEmail"
    :contact-support-label="tx('Send a message')"
    :sidebar-editing="editingSidebar"
    @contact-support="openJoinSupport"
    @update-sidebar-label="onSidebarLabel"
  >
    <template #header-left>
      <router-link v-if="phase === 'pathway' && publicWebsitePath(agencySlug)" :to="publicWebsitePath(agencySlug)" class="df-btn df-btn-secondary"> {{ tx("← Back to website") }} </router-link>
      <button
        v-if="phase !== 'pathway' && !submitted"
        type="button"
        class="df-btn df-btn-secondary"
        style="padding: 0.35rem 0.75rem; font-size: 0.85rem;"
        @click="phase = 'pathway'"
      > {{ tx("← Back to welcome") }} </button>
    </template>

    <div v-if="loading" class="df-loading"> {{ tx("Loading…") }} </div>
    <div v-else-if="loadError" class="df-banner df-banner--warn">{{ loadError }}</div>

    <AdaptiveIntakeThankYou
      v-else-if="submitted"
      :agency-slug="agencySlug"
      :agency-name="config?.agency?.name || ''"
      :agency-custom-domain="config?.agency?.customDomain || config?.agency?.custom_domain || ''"
      :confirmation="confirmation"
      :support-contact="config?.supportContact"
      :logo-url="thankYouLogoUrl"
    />

    <template v-else-if="phase === 'quick'">
      <div class="ai-join-stage">
      <p v-if="canKeepQuickDraft" class="ai-draft-notice">
        {{ tx('Your answers are kept in this tab for up to 12 hours, until you submit or clear them.') }}
        <button type="button" class="ai-clear-draft" @click="restartQuickForm">{{ tx('Clear answers and start over') }}</button>
      </p>
      <div v-if="canEditLanding || canDevFill" class="ai-join-devfill">
        <template v-if="canEditLanding">
          <template v-if="!editingSidebar">
            <button type="button" @click="startEditSidebar">Edit progress guide</button>
          </template>
          <template v-else>
            <button type="button" @click="cancelEditSidebar">Cancel</button>
            <button type="button" :disabled="savingSidebar" @click="saveSidebarSteps">
              {{ savingSidebar ? 'Saving…' : 'Save progress guide' }}
            </button>
          </template>
        </template>
        <button v-if="canDevFill" type="button" @click="devFillQuick">Dev Fill</button>

        <div v-if="isCounselingJoin && canEditLanding" class="ai-join-subjects-edit" role="group" aria-label="Who-for enrollment options">
          <span class="ai-join-subjects-label">Who can enroll</span>
          <label
            v-for="key in enrollmentSubjectKeys"
            :key="key"
            class="ai-join-subject-toggle"
          >
            <input
              type="checkbox"
              :checked="!!enrollmentSubjectsDraft[key]"
              :disabled="savingSubjectsToggle"
              @change="toggleEnrollmentSubject(key)"
            />
            {{ enrollmentSubjectLabels[key] }}
          </label>
        </div>
        <a
          v-if="isCounselingJoin"
          class="ai-join-view-page"
          :href="`/${encodeURIComponent(agencySlug)}/choose-provider`"
          target="_blank"
          rel="noopener noreferrer"
        >View page</a>
      </div>
      <div v-if="editingSidebar" class="ai-join-sidebar-editor">
        <strong>Progress guide</strong>
        <p>These labels show above the form. Change them here, then save.</p>
        <label v-for="(step, i) in sidebarDraft" :key="step.id || i">
          Step {{ i + 1 }}
          <input v-model="step.label" />
        </label>
        <span v-if="sidebarSaveError" class="ai-join-sidebar-error">{{ sidebarSaveError }}</span>
        <span v-if="sidebarSaveOk" class="ai-join-sidebar-ok">{{ sidebarSaveOk }}</span>
      </div>
      <div class="ai-join-sheet ai-join-panel">
      <p v-if="resolvedServiceType==='tutoring'" class="ai-join-eyebrow"> {{ tx("Learning enrollment") }} · {{learningForm.program==='bridge'?'Cognitive & Emotional Enrichment / Bridge':learningForm.program==='academic-acceleration'?'Academic Acceleration':'Tutoring'}}</p><p v-if="pathwayBadge" class="ai-join-eyebrow">{{ tx(pathwayBadge) }}</p>
      <!-- Step: who for + basics -->
      <div v-if="quickStep === 0" class="ai-join-form">
        <header class="ai-join-header">
          <h1 class="ai-page-title"> {{ tx("Let's get to know you.") }} </h1>
          <p v-if="isCoGuardianInvitee" class="ai-page-lead"> {{ tx("You are completing your own information. You will not see what the other parent submitted. You can edit your name, phone, and email (email is your username).") }} </p>
          <p v-else class="ai-page-lead"> {{ tx("Just the basics so we can reach out—this only takes a few minutes.") }} </p>
          <p class="ai-page-lead">{{ tx('Fields marked * are required. Fields marked optional can be left blank.') }}</p>
        </header>

        <section v-if="!isCoGuardianInvitee" class="ai-join-section">
          <p class="ai-who-label"> {{ tx("Who are you looking for services for?") }} </p>
          <p v-if="form.whoFor === 'couple'" class="ai-page-lead" style="margin-top:0.35rem;"> {{ tx("Tell us who would be participating so we can help you find the right provider.") }} </p>
          <p v-else-if="form.whoFor === 'family'" class="ai-page-lead" style="margin-top:0.35rem;"> {{ tx("Tell us who may participate. You can include adults and children.") }} </p>
          <div class="ai-who-grid" role="radiogroup" :aria-label="tx('Who are you looking for services for?')">
            <button
              v-for="opt in whoForOptions"
              :key="opt.value"
              type="button"
              role="radio"
              class="ai-who-card"
              :class="{ 'ai-who-card--selected': form.whoFor === opt.value }"
              :aria-checked="form.whoFor === opt.value"
              @click="chooseWhoFor(opt.value)"
            >
              <span class="ai-who-card-radio" aria-hidden="true" />
              <span class="ai-who-card-copy">
                <span class="ai-who-card-title">{{ tx(opt.label) }}</span>
                <span class="ai-who-card-desc">{{ tx(opt.description) }}</span>
              </span>
            </button>
          </div>
        </section>

        <section class="ai-join-section">
          <h2 class="ai-join-section-title"> {{ tx("Your information") }} </h2>
          <div class="ai-join-grid">
            <div class="ai-span-4">
              <DigitalFormField v-model="form.respondent.firstName" label="First name" required />
            </div>
            <div class="ai-span-4">
              <DigitalFormField v-model="form.respondent.middleName" label="Middle name" optional-badge />
            </div>
            <div class="ai-span-4">
              <DigitalFormField v-model="form.respondent.lastName" label="Last name" required />
            </div>
          </div>
          <div class="ai-join-grid">
            <div class="ai-span-4">
              <DigitalFormField
                v-model="form.respondent.email"
                type="email"
                label="Email"
                placeholder="name@gmail.com"
                required
                :email-domain-hints="true"
                :error="fieldErrors.email"
                @blur="validateBasicsField('email')"
              />
            </div>
            <div class="ai-span-4">
              <DigitalFormField
                v-model="form.respondent.phone"
                type="tel"
                label="Phone"
                required
                :error="fieldErrors.phone"
                @blur="validateBasicsField('phone')"
              />
            </div>
            <div v-if="!isDependentWhoFor" class="ai-span-4">
              <DigitalFormField
                v-model="form.birthdate"
                type="date"
                :label="whoForDobLabel"
                required
              />
            </div>
          </div>
          <div v-if="form.whoFor === 'family'" class="ai-join-grid" style="margin-top:0.75rem;">
            <div class="ai-span-6">
              <DigitalFormField
                v-model="form.familyRole"
                type="select"
                label="Your role in the family"
                required
                :options="familyRoleOptions"
              />
            </div>
          </div>
        </section>

        <!-- Couple: partner -->
        <section v-if="form.whoFor === 'couple'" class="ai-join-section">
          <h2 class="ai-join-section-title"> {{ tx("Your partner") }} </h2>
          <div class="ai-join-grid">
            <div class="ai-span-4">
              <DigitalFormField v-model="form.partner.firstName" label="First name" required />
            </div>
            <div class="ai-span-4">
              <DigitalFormField v-model="form.partner.middleName" label="Middle name" optional-badge />
            </div>
            <div class="ai-span-4">
              <DigitalFormField v-model="form.partner.lastName" label="Last name" required />
            </div>
          </div>
          <div class="ai-join-grid">
            <div class="ai-span-4">
              <DigitalFormField v-model="form.partner.dateOfBirth" type="date" label="Date of birth" required />
            </div>
            <div class="ai-span-4">
              <DigitalFormField v-model="form.partner.email" type="email" label="Email" optional-badge />
            </div>
            <div class="ai-span-4">
              <DigitalFormField v-model="form.partner.phone" type="tel" label="Phone" optional-badge />
            </div>
          </div>
          <DigitalFormField
            v-model="form.notifyPartner"
            type="select"
            label="Should your partner receive information about this request?"
            required
            :options="notifyPartnerOptions"
          />
          <p class="ai-page-lead" style="margin-top:0.5rem;"> {{ tx("This controls communications only. We do not automatically send your partner everything you enter.") }} </p>
        </section>

        <!-- Family: roster -->
        <section v-if="form.whoFor === 'family'" class="ai-join-section">
          <h2 class="ai-join-section-title"> {{ tx("Family members") }} </h2>
          <p class="ai-page-lead"> {{ tx("Add everyone who may participate. Adult / minor is determined from date of birth.") }} </p>
          <div
            v-for="(member, idx) in form.familyMembers"
            :key="'fm-' + idx"
            class="ai-add-dependent-form"
            style="margin-bottom:1rem;"
          >
            <div class="ai-add-dependent-head">
              <h2> {{ tx("Family member") }} {{ idx + 1 }}</h2>
              <button
                v-if="form.familyMembers.length > 1"
                type="button"
                class="ai-add-dependent-remove"
                @click="removeFamilyMember(idx)"
              > {{ tx("Remove") }} </button>
            </div>
            <div class="ai-join-grid">
              <div class="ai-span-4">
                <DigitalFormField v-model="member.firstName" label="First name" required />
              </div>
              <div class="ai-span-4">
                <DigitalFormField v-model="member.middleName" label="Middle name" optional-badge />
              </div>
              <div class="ai-span-4">
                <DigitalFormField v-model="member.lastName" label="Last name" required />
              </div>
            </div>
            <div class="ai-join-grid">
              <div class="ai-span-4">
                <DigitalFormField v-model="member.dateOfBirth" type="date" label="Date of birth" required />
              </div>
              <div class="ai-span-4">
                <DigitalFormField v-model="member.relationshipToPrimary" label="Relationship to you" required />
              </div>
              <div class="ai-span-4">
                <DigitalFormField
                  v-model="member.participationStatus"
                  type="select"
                  label="Who do you expect to participate?"
                  optional-badge
                  :options="participationOptions"
                />
              </div>
            </div>
            <div v-if="isAdultDob(member.dateOfBirth)" class="ai-join-grid">
              <div class="ai-span-6">
                <DigitalFormField v-model="member.email" type="email" label="Email (optional)" />
              </div>
              <div class="ai-span-6">
                <DigitalFormField v-model="member.phone" type="tel" label="Phone (optional)" />
              </div>
            </div>
          </div>
          <button type="button" class="df-btn df-btn-secondary" @click="addFamilyMember"> {{ tx("+ Add family member") }} </button>
        </section>

        <section class="ai-join-section">
          <h2 class="ai-join-section-title"> {{ tx("Address") }} </h2>
          <template v-if="form.whoFor === 'couple'">
            <DigitalFormField
              v-model="form.partnersSameAddress"
              type="select"
              label="Do you currently live at the same address?"
              required
              :options="[
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' }
              ]"
            />
          </template>
          <template v-else-if="form.whoFor === 'family'">
            <DigitalFormField
              v-model="form.sameHousehold"
              type="select"
              label="Does everyone primarily live in the same household?"
              required
              :options="[
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' }
              ]"
            />
            <DigitalFormField
              v-if="form.sameHousehold === 'no'"
              v-model="form.householdsInvolved"
              type="select"
              label="How many households are involved?"
              optional-badge
              :options="[
                { value: '2', label: '2' },
                { value: '3plus', label: '3+' }
              ]"
            />
            <p v-if="form.sameHousehold === 'no'" class="ai-page-lead"> {{ tx("Detailed addresses for each household can be collected during full enrollment.") }} </p>
          </template>
          <p v-if="form.whoFor === 'couple' || form.whoFor === 'family'" class="ai-page-lead"> {{ tx("Primary household / contact address") }} </p>
          <div class="ai-join-grid">
            <div class="ai-span-12">
              <DigitalFormField v-model="form.address.street" :address-autocomplete="joinAddressAutocomplete(form.address, 'primary')" label="Street address" required />
            </div>
            <div class="ai-span-5">
              <DigitalFormField v-model="form.address.apt" label="Apartment, suite, or unit" optional-badge />
            </div>
            <div class="ai-span-2">
              <DigitalFormField v-model="form.address.zip" label="ZIP" required />
            </div>
            <div class="ai-span-3">
              <DigitalFormField v-model="form.address.city" label="City" required />
            </div>
            <div class="ai-span-2">
              <DigitalFormField v-model="form.address.state" label="State" required />
            </div>
          </div>
          <template v-if="form.whoFor === 'couple' && form.partnersSameAddress === 'no'">
            <h3 class="ai-join-section-title" style="margin-top:1rem;"> {{ tx("Partner address") }} </h3>
            <div class="ai-join-grid">
              <div class="ai-span-12">
                <DigitalFormField v-model="form.partner.address.street" :address-autocomplete="joinAddressAutocomplete(form.partner.address, 'partner')" label="Street address" required />
              </div>
              <div class="ai-span-5">
                <DigitalFormField v-model="form.partner.address.apt" label="Apartment, suite, or unit" optional-badge />
              </div>
              <div class="ai-span-2">
                <DigitalFormField v-model="form.partner.address.zip" label="ZIP" required />
              </div>
              <div class="ai-span-3">
                <DigitalFormField v-model="form.partner.address.city" label="City" required />
              </div>
              <div class="ai-span-2">
                <DigitalFormField v-model="form.partner.address.state" label="State" required />
              </div>
            </div>
          </template>
        </section>

        <template v-if="isDependentWhoFor">
          <section class="ai-join-section">
            <h2 class="ai-join-section-title"> {{ tx("Dependent information") }} </h2>
            <p class="ai-dependent-heading"> {{ tx("Dependent 1") }} </p>
            <div class="ai-join-grid">
              <div class="ai-span-4">
                <DigitalFormField v-model="form.client.firstName" label="First name" required />
              </div>
              <div class="ai-span-4">
                <DigitalFormField v-model="form.client.middleName" label="Middle name" optional-badge />
              </div>
              <div class="ai-span-4 ai-join-last-with-action">
                <button
                  v-if="form.respondent.lastName"
                  type="button"
                  class="ai-same-as-me"
                  @click="form.client.lastName = form.respondent.lastName"
                > {{ tx("Same as me") }} </button>
                <DigitalFormField v-model="form.client.lastName" label="Last name" required />
              </div>
              <div class="ai-span-4">
                <DigitalFormField v-model="form.dependentBirthdate" type="date" :label="whoForDobLabel" required />
              </div>
            </div>
          </section>
          <section v-if="!isCoGuardianInvitee" class="ai-join-section ai-join-section--custody">
            <h2 class="ai-join-section-title"> {{ tx("Custody & guardianship") }} </h2>
            <OtherGuardianIntakeFields
              class="ai-other-guardian"
              :model="form.otherGuardian"
              :copy="localizedGuardianCopy" :locale="locale"
              :error="otherGuardianError"
              required
            />
          </section>
        </template>
      </div>

      <!-- Step: needs -->
      <div v-else-if="quickStep === 1" class="ai-join-form">
        <h1 class="ai-page-title"> {{ tx("What support are you looking for?") }} </h1>
        <p class="ai-page-lead">{{ tx(concernsLead) }}</p>
        <p v-if="config?.exchangeEssentialsRequired" class="ai-page-lead">{{ tx('Required: select at least one concern below or describe the support you want in the goals field.') }}</p>
        <div class="ai-concern-grid">
          <button
            v-for="c in concernOptions"
            :key="c.value"
            type="button"
            class="ai-pathway-card ai-concern-chip"
            :class="{ 'ai-pathway-card--selected': form.concerns.includes(c.value) }"
            @click="toggleConcern(c.value)"
          >
            <strong>{{ tx(c.label) }}</strong>
          </button>
        </div>
        <DigitalFormField
          v-model="form.accomplishGoal"
          type="textarea"
          :label="accomplishGoalLabel"
          optional-badge
          :rows="3"
        />
        <DigitalFormField
          v-model="form.notes"
          type="textarea"
          label="Anything else you'd like us to know? (optional)"
          :rows="3"
        />
      </div>

      <!-- Step: preferences -->
      <div v-else-if="quickStep === 2" class="ai-join-form"><LearningEnrollmentQuestions v-if="resolvedServiceType==='tutoring'" v-model="learningForm" :grade-required="false" :agency-slug="agencySlug" />
        <h1 class="ai-page-title"> {{ tx("Preferences & availability") }} </h1>
        <p class="ai-page-lead"> {{ tx("Please provide the details our team needs to find appropriate care.") }} </p>
        <div class="field-row">
          <DigitalFormField
            v-model="form.preferences.preferredModality"
            type="select"
            label="Preferred format"
            :optional-badge="!config?.exchangeEssentialsRequired"
            :required="config?.exchangeEssentialsRequired"
            :placeholder="config?.exchangeEssentialsRequired ? 'Select…' : 'No preference'"
            :options="modalityOptions"
          />
          <DigitalFormField v-if="!config?.exchangeEssentialsRequired"
            v-model="form.preferences.preferredTimeOfDay"
            type="select"
            label="Preferred time of day"
            optional-badge
            placeholder="No preference"
            :options="timeOptions"
          />
        </div>
        <template v-if="config?.exchangeEssentialsRequired">
          <DigitalFormField v-if="form.preferences.preferredModality !== 'virtual'" v-model="form.preferences.preferredLocation" type="select" label="In-person service city" :placeholder="homeServiceLocation ? 'Use my home city' : 'Select…'" :required="!homeServiceLocation" :options="EXCHANGE_CITIES.map(city=>({value:city,label:city}))" />
          <p v-if="form.preferences.preferredModality !== 'virtual'">{{ tx('When you leave the service city blank, we use Denver or Colorado Springs from your home address. Choose a city above if you prefer another location.') }}</p>
          <ClientSchedulePreferences v-model="form.preferences.exchangeSchedule" required :missing-fields="showQuickValidation ? matchingIssues.map(issue => issue.key) : []" />
        </template>
        <DigitalFormField v-else
          v-model="form.preferences.preferredDaysRaw"
          label="Preferred days (optional)"
          placeholder="e.g. Tuesdays, weekends, Thursday afternoons"
        />
        <DigitalFormField
          v-model="payerMethod"
          type="select"
          label="Insurance or self-pay"
          placeholder="Select…"
          :required="!!config?.exchangeEssentialsRequired"
          :optional-badge="!config?.exchangeEssentialsRequired"
          :options="[{ value: 'insurance', label: 'Use insurance' }, { value: 'self_pay', label: 'Self-pay' }]"
        />
        <DigitalFormField v-if="payerMethod === 'insurance'" v-model="insurancePlan" label="Insurance plan name" :required="!!config?.exchangeEssentialsRequired" />
      </div>

      <!-- Step: consent / contact permission -->
      <div v-else-if="quickStep === 4" class="ai-join-form">
        <h1 class="ai-page-title"> {{ tx("Permission to contact you") }} </h1>
        <p class="ai-page-lead"> {{ tx("Please review and accept the following before submitting.") }} </p>
        <div class="ai-consent-box">
          <div class="ai-consent-icon" aria-hidden="true">🔒</div>
          <div class="ai-consent-body">
            <h3 class="ai-consent-heading"> {{ tx("Contact authorization") }} </h3>
            <p> {{ tx("By submitting this interest form, I authorize") }} {{ config?.agency?.name || 'this organization' }} {{ tx("to contact me via phone, email, or text at the information I provided above, for the purpose of scheduling services and providing follow-up care coordination.") }} </p>
            <p> {{ tx("I understand that submitting this form does not guarantee service and does not create a treatment relationship. My information will be handled confidentially in accordance with HIPAA and applicable privacy laws.") }} </p>
            <p class="ai-consent-footnote"> {{ tx("You may withdraw consent at any time by contacting the organization directly.") }} </p>
          </div>
        </div>
        <label class="ai-consent-check">
          <input type="checkbox" v-model="form.consentGiven" />
          <span> {{ tx("I have read and agree to the above authorization") }} </span>
        </label>
      </div>

      <!-- Step: review -->
      <div v-else class="ai-join-form">
        <h1 class="ai-page-title"> {{ tx("Review & submit") }} </h1>
        <p class="ai-page-lead"> {{ tx("Confirm the details below. Our team will follow up within 1–2 business days.") }} </p>
        <div class="ai-help-card" style="margin-bottom: 1rem;">
          <p><strong> {{ tx("For:") }} </strong> {{ tx(whoForLabel) }}</p>
          <p><strong> {{ tx("Contact:") }} </strong> {{ [form.respondent.firstName, form.respondent.middleName, form.respondent.lastName].filter(Boolean).join(' ') }} · {{ form.respondent.email }} · {{ form.respondent.phone }}</p>
          <p v-if="isDependentWhoFor">
            <strong> {{ tx("Dependent 1:") }} </strong> {{ form.client.firstName }} {{ form.client.middleName }} {{ form.client.lastName }}
          </p>
          <p v-if="form.whoFor === 'couple'">
            <strong> {{ tx("Partner:") }} </strong> {{ form.partner.firstName }} {{ form.partner.middleName }} {{ form.partner.lastName }}
            <span v-if="form.partner.dateOfBirth"> · {{ formatBirthdate(form.partner.dateOfBirth) }}</span>
            <span v-if="form.notifyPartner"> {{ tx("· Notify:") }} {{ tx(form.notifyPartner === 'yes' ? 'Yes' : 'Not yet') }}</span>
          </p>
          <template v-if="form.whoFor === 'family'">
            <p><strong> {{ tx("Your role:") }} </strong> {{ familyRoleOptions.find((o) => o.value === form.familyRole)?.label || form.familyRole }}</p>
            <p v-for="(m, i) in form.familyMembers" :key="'rev-fm-' + i">
              <strong> {{ tx("Member") }} {{ i + 1 }}:</strong> {{ m.firstName }} {{ m.middleName }} {{ m.lastName }}
              <span v-if="m.dateOfBirth"> · {{ formatBirthdate(m.dateOfBirth) }}</span>
              <span v-if="m.relationshipToPrimary"> · {{ m.relationshipToPrimary }}</span>
              <span v-if="m.participationStatus"> · {{ m.participationStatus.replace(/_/g, ' ') }}</span>
            </p>
          </template>
          <p v-if="form.additionalDependent.enabled">
            <strong> {{ tx("Dependent 2:") }} </strong> {{ form.additionalDependent.firstName }} {{ form.additionalDependent.middleName }} {{ form.additionalDependent.lastName }}
            <span v-if="form.additionalDependent.dateOfBirth"> · {{ formatBirthdate(form.additionalDependent.dateOfBirth) }}</span>
          </p>
          <p v-if="selectedBirthdate"><strong> {{ tx("Date of birth:") }} </strong> {{ formatBirthdate(selectedBirthdate) }}</p>
          <p v-if="formattedHomeAddress"><strong> {{ tx("Home address:") }} </strong> {{ formattedHomeAddress }}</p>
          <p v-if="form.concerns.length"><strong> {{ tx("Interests:") }} </strong> {{ concernLabels }}</p>
          <p v-if="form.accomplishGoal"><strong> {{ tx("Goals:") }} </strong> {{ form.accomplishGoal }}</p>
          <p v-if="form.notes"><strong> {{ tx("Additional notes:") }} </strong> {{ form.notes }}</p>
          <p v-if="form.preferences.preferredModality">
            <strong> {{ tx("Format:") }} </strong> {{ tx(modalityLabel(form.preferences.preferredModality)) }}
          </p>
          <p v-if="form.preferences.preferredModality !== 'virtual' && resolvedServiceLocation"><strong>{{ tx('In-person service city') }}:</strong> {{ tx(resolvedServiceLocation) }}</p>
          <p v-for="(line, i) in exchangeScheduleLines(form.preferences.exchangeSchedule, tx)" :key="'schedule-' + i">{{ line }}</p>
          <p v-if="form.preferences.preferredTimeOfDay">
            <strong> {{ tx("Preferred time:") }} </strong> {{ tx(timeLabel(form.preferences.preferredTimeOfDay)) }}
          </p>
          <p v-if="form.preferences.preferredDaysRaw">
            <strong> {{ tx("Preferred days:") }} </strong> {{ form.preferences.preferredDaysRaw }}
          </p>
          <p v-if="form.preferences.insuranceOrPayment">
            <strong> {{ tx("Insurance / payment:") }} </strong> {{ tx(form.preferences.insuranceOrPayment) }}
          </p>
          <p> {{ tx("You can request a provider when completing the full enrollment packet.") }} </p>
          <div v-if="form.consentGiven" class="ai-review-ack">
            <strong> {{ tx("You acknowledged:") }} </strong>
            <ul>
              <li> {{ tx("Contact authorization — the team may reach you by phone, email, or text to schedule and coordinate care.") }} </li>
              <li> {{ tx("This form does not guarantee service or create a treatment relationship.") }} </li>
              <li> {{ tx("Your information will be handled confidentially under HIPAA and applicable privacy laws.") }} </li>
              <li> {{ tx("You may withdraw consent at any time by contacting the organization.") }} </li>
            </ul>
          </div>
        </div>
        <template v-if="isDependentWhoFor">
          <div v-if="!form.additionalDependent.enabled" class="ai-add-dependent">
            <button type="button" class="df-btn df-btn-secondary" @click="form.additionalDependent.enabled = true"> {{ tx("+ Add another dependent") }} </button>
            <p> {{ tx("Only a few extra details — this dependent stays linked to this same contact.") }} </p>
          </div>
          <div v-else class="ai-add-dependent-form">
            <div class="ai-add-dependent-head">
              <h2> {{ tx("Dependent 2") }} </h2>
              <button type="button" class="ai-add-dependent-remove" @click="clearAdditionalDependent"> {{ tx("Remove") }} </button>
            </div>
            <div class="field-row field-row--compact">
              <DigitalFormField v-model="form.additionalDependent.firstName" label="First name" required size="compact" />
              <DigitalFormField v-model="form.additionalDependent.middleName" label="Middle name" optional-badge size="compact" />
              <div>
                <button
                  v-if="form.client.lastName || form.respondent.lastName"
                  type="button"
                  class="ai-same-as-me"
                  @click="form.additionalDependent.lastName = form.client.lastName || form.respondent.lastName"
                > {{ tx("Same as first child") }} </button>
                <DigitalFormField v-model="form.additionalDependent.lastName" label="Last name" required size="compact" />
              </div>
              <DigitalFormField v-model="form.additionalDependent.dateOfBirth" type="date" label="Date of birth" required size="xs" />
            </div>
            <LearningEnrollmentQuestions v-if="resolvedServiceType==='tutoring'" v-model="additionalLearningForm" :grade-required="false" :agency-slug="agencySlug"/>
            <DigitalFormField
              v-model="form.additionalDependent.notes"
              type="textarea"
              label="Anything specific we should know about this dependent? (optional)"
              :rows="2"
            />
          </div>
        </template>
      </div>

      <div v-if="showQuickValidation && quickValidationIssues.length" ref="quickValidationEl" class="df-banner df-banner--warn ai-join-validation" role="alert" tabindex="-1">
        <strong>{{ tx('Please complete the following before continuing:') }}</strong>
        <ul><li v-for="issue in quickValidationIssues" :key="issue.key">{{ tx(issue.message) }}</li></ul>
      </div>
      <div v-if="submitError" class="df-banner df-banner--warn" role="alert">{{ tx(submitError) }}</div>
      <div class="df-actions ai-join-actions">
        <button type="button" class="df-btn df-btn-secondary" @click="goBack"> {{ tx("Back") }} </button>
        <button
          type="button"
          class="df-btn df-btn-primary ai-join-continue"
          :disabled="submitting"
          @click="onQuickContinue"
        >
          <span>{{ tx(quickStep >= 5 ? (submitting ? 'Submitting…' : 'Submit interest form') : 'Continue') }}</span>
          <span v-if="quickStep < 5" class="ai-join-continue-arrow" aria-hidden="true">→</span>
        </button>
      </div>
      </div>
      </div>
    </template>
  </AdaptiveIntakeShell>
</template>

<script setup>
import ClientSchedulePreferences from '../../components/clientExchange/ClientSchedulePreferences.vue';
import {EXCHANGE_CITIES,missingExchangeEssentials} from '../../navigation/clientExchangeEssentials.js';
import {resolveExchangeLocation} from '../../navigation/clientExchangeLocation.js';
import { normalizeExchangeSchedule, exchangeScheduleLines } from '../../utils/clientExchangeSchedule.js';

import { i18n, setPublicLocale } from '../../i18n.js';
import { translateJoinEnrollment, JOIN_ENROLLMENT_ES } from '../../utils/joinEnrollmentCopy.js';
import LearningEnrollmentQuestions from '../../components/learning/LearningEnrollmentQuestions.vue';
import {publicWebsitePath} from '../../utils/publicWebsitePath';
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import OtherGuardianIntakeFields from '../../components/public-intake/OtherGuardianIntakeFields.vue';
import api from '../../services/api';
import { DigitalFormField } from '../../components/digital-form';
import { useAuthStore } from '../../store/auth';
import {
  AdaptiveIntakeShell,
  AdaptiveJoinLanding,
  AdaptiveIntakeThankYou
} from '../../components/adaptive-intake';
import ChooseProviderDirectory from '../../components/public/ChooseProviderDirectory.vue';
import PublicProviderSlotPicker from '../../components/publicServices/PublicProviderSlotPicker.vue';
import { mergeCareersPageWithDefaults } from '../../utils/careersAssets.js';
import {
  resolveSchoolOnboardingSupportEmail,
  resolveSchoolOnboardingSupportPhone
} from '../../utils/schoolGroupEmailSuggestions.js';
import {
  isValidEmailAddress,
  isValidUsPhone,
  normalizeUsPhoneForSubmit
} from '../../utils/contactInput.js';
import {
  JOIN_BOOT_THEME_URL,
  mergeQuickSidebarSteps,
  restoreJoinWelcomeCopy,
  mergeJoinLayout,
  readJoinLandingCache,
  writeJoinLandingCache,
  normalizeEnrollmentSubjects,
  isEnrollmentSubjectEnabled,
  ENROLLMENT_SUBJECT_KEYS,
  ENROLLMENT_SUBJECT_LABELS
} from '../../utils/joinLandingTemplate.js';
import { pickTenantBackgroundUrl, pickTenantWelcomeUrl } from '../../utils/tenantBrandAssets.js';
import { lookupUsZipCityState } from '../../utils/usZipAutofill.js';
import { providerEnrollmentFormats, fullProviderEnrollmentPath } from '../../utils/providerEnrollmentEntry.js';

const locale = i18n.global.locale;
const publishedSpanish = ref({});
const tx = text => translateJoinEnrollment(text, locale.value, publishedSpanish.value);
provide('enrollmentTranslate', tx);
provide('enrollmentLocale', locale);

const route = useRoute();
const router = useRouter();
if (['en', 'es'].includes(route.query.lang)) setPublicLocale(route.query.lang);
const authStore = useAuthStore();
const entryProviderId = computed(() => Number(route.query.providerId || route.query.preferredProviderUserId || 0));
const isProviderEnrollment = computed(() => route.query.enrollmentSource === 'provider' || entryProviderId.value > 0);
const providerEntrySchedule = ref(null);
const providerEntryOptions = computed(() => providerEnrollmentFormats(providerEntrySchedule.value));
const agencySlug = computed(() =>
  String(route.params.organizationSlug || route.params.agencySlug || '').trim()
);

const serviceType = computed(() => String(route.params.serviceType || '').trim().toLowerCase()==='learning'?'tutoring':String(route.params.serviceType||'').trim().toLowerCase());
const additionalLearningForm=ref({version:1,program:'tutoring'});
const learningForm = ref({version:1,packageId:String(route.query.packageId||''),program:['bridge','academic-acceleration','tutoring'].includes(route.query.program)?route.query.program:'tutoring',format:route.query.program==='bridge'?'small-group':''});
const resolvedServiceType = computed(() =>
  serviceType.value || String(config.value?.activeService?.serviceType || '').trim().toLowerCase()
);
function joinAddressAutocomplete(address, person) {
  return {
    model: address,
    fields: { street: 'street', city: 'city', state: 'state', postalCode: 'zip' },
    locale: locale.value,
    publicContext: { kind: 'adaptive-join', token: agencySlug.value, serviceType: resolvedServiceType.value },
    scopeKey: `${agencySlug.value}:${resolvedServiceType.value}:${person}`
  };
}

const loading = ref(true);
const loadError = ref('');
const joinCacheService = service => route.query.program === 'bridge' ? 'tutoring-bridge' : service;
const cachedJoin = readJoinLandingCache(
  String(route.params.organizationSlug || route.params.agencySlug || '').trim(),
  joinCacheService(serviceType.value || 'counseling')
);
if (cachedJoin?.copy) {
  cachedJoin.copy = restoreJoinWelcomeCopy(cachedJoin.copy, cachedJoin.agency?.name);
  if (cachedJoin.copy.layout) cachedJoin.copy.layout = mergeJoinLayout(cachedJoin.copy.layout);
}
const config = ref((cachedJoin?.agency || cachedJoin?.pathways) ? cachedJoin : null);
const thankYouLogoUrl = computed(() => {
  const branding = config.value?.branding || {};
  const fromApi = String(
    branding.logoUrl
    || branding.agencyLogoUrl
    || branding.organizationLogoUrl
    || config.value?.agency?.logo_url
    || config.value?.agency?.logoUrl
    || ''
  ).trim();
  if (fromApi) return fromApi;
  if (String(agencySlug.value || '').toLowerCase() === 'itsco') {
    return '/assets/provider-action/itsco-logo.png';
  }
  return '';
});
const bootThemeUrl = computed(() =>
  String(
    pickTenantWelcomeUrl(agencySlug.value)
    || config.value?.themeImageUrl
    || JOIN_BOOT_THEME_URL
  ).trim()
);
const joinQuestionnaireScenicUrl = computed(() => {
  if (phase.value === 'pathway' || submitted.value) return '';
  return pickTenantBackgroundUrl(agencySlug.value);
});
const phase = ref('pathway');
const selectedPathway = ref('');
const quickStep = ref(0);
const submitting = ref(false);
const submitError = ref('');
const showQuickValidation = ref(false);
const quickValidationEl = ref(null);
const submitted = ref(false);
const confirmation = ref(null);
const editingSidebar = ref(false);
const savingSidebar = ref(false);
const sidebarSaveError = ref('');
const sidebarSaveOk = ref('');
const sidebarDraft = ref([]);
const showJoinBoot = computed(() =>
  !config.value && loading.value && !loadError.value && !submitted.value && phase.value === 'pathway'
);
const isCoGuardianInvitee = computed(() => Boolean(String(route.query.coGuardian || '').trim()));
const otherGuardianError = ref('');
const otherGuardianCopy = {
  title: 'Custody & other guardian',
  lead: 'If another parent has legal rights, our team will reach out so they can complete their own intake. They will not see what you submit.',
  ageOfConsentNote: 'We follow applicable Colorado law and professional ethics. In Colorado, a minor 12 or older may be able to consent to psychotherapy in some situations. This is information, not legal advice.',
  noEmailWarning: 'We reach out on your behalf. A correct email is best; if you only have a phone number, our team will call to complete their intake.',
  resources: [
    {
      label: 'Colorado age of consent for psychotherapy (CSI / GT alert, 2019)',
      url: 'https://resources.csi.state.co.us/wp-content/uploads/2022/07/GT-Alert_Colorado-Lowers-Age-of-Consent-for-Psychotherapy-Services-to-12-Years-Old.pdf'
    },
    {
      label: 'Colorado HB17-1320 (related bill history)',
      url: 'https://leg.colorado.gov/bills/hb17-1320'
    }
  ],
  rightsLabel: 'Another parent/guardian with legal rights who will complete their own intake?',
  selectOption: 'Select',
  yes: 'Yes — send them their intake',
  no: 'No other guardian with those rights',
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email (becomes their username)',
  phone: 'Phone',
  relationship: 'Relationship',
  reachOutNote: 'We will reach out to them on your behalf. Please provide their correct email (best) or phone. If you do not have either, upload any court documents you have. Missing contact information can delay start of care.',
  courtDocsLabel: 'Upload court documents (encrypted)',
  courtDocsHelp: 'Files are stored encrypted.',
  viewConsentDetails: 'View custody and consent details',
  chooseFiles: 'Choose Files',
  noFileChosen: 'No file chosen',
  firstPlaceholder: 'First',
  lastPlaceholder: 'Last',
  relationshipPlaceholder: 'e.g., Co-parent, Guardian',
  emailPlaceholder: 'name@email.com',
  phonePlaceholder: '(555) 123-4567',
  close: 'Close'
};

const localizedGuardianCopy = computed(() => Object.fromEntries(Object.entries(otherGuardianCopy).map(([k,v]) => [k, typeof v === 'string' ? tx(v) : v])));

function otherGuardianContactOk() {
  const rights = String(form.otherGuardian.hasLegalRights || '').trim().toLowerCase();
  if (!rights) return false;
  if (rights !== 'yes' && rights !== 'shared') return true;
  const emailOk = String(form.otherGuardian.email || '').includes('@');
  const phoneOk = String(form.otherGuardian.phone || '').replace(/\D/g, '').length >= 7;
  const filesOk = Array.isArray(form.otherGuardian.courtFiles) && form.otherGuardian.courtFiles.length > 0;
  return emailOk || phoneOk || filesOk;
}

const fieldErrors = reactive({
  email: '',
  phone: ''
});

const providers = ref([]);
const providersLoading = ref(false);
const providersError = ref('');
const savingChooseToggle = ref(false);

const isCounselingJoin = computed(() => resolvedServiceType.value === 'counseling');
// Provider choice belongs to the full enrollment packet.
const showChooseProvider = computed(() => false);

const form = reactive({
  whoFor: 'myself',
  respondent: { firstName: '', middleName: '', lastName: '', email: '', phone: '' },
  client: { firstName: '', middleName: '', lastName: '' },
  birthdate: '',
  dependentBirthdate: '',
  address: { street: '', apt: '', city: '', state: '', zip: '' },
  partner: {
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    email: '',
    phone: '',
    address: { street: '', apt: '', city: '', state: '', zip: '' }
  },
  notifyPartner: '',
  partnersSameAddress: '',
  familyRole: '',
  sameHousehold: '',
  householdsInvolved: '',
  familyMembers: [
    {
      firstName: '',
      middleName: '',
      lastName: '',
      dateOfBirth: '',
      relationshipToPrimary: '',
      participationStatus: '',
      email: '',
      phone: ''
    }
  ],
  additionalDependent: {
    enabled: false,
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    notes: ''
  },
  otherGuardian: {
    hasLegalRights: '',
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    relationship: '',
    courtFiles: []
  },
  concerns: [],
  accomplishGoal: '',
  notes: '',
  preferences: {
    preferredLocation: '',
    exchangeSchedule: {},
    preferredModality: '',
    preferredTimeOfDay: '',
    preferredDaysRaw: '',
    insuranceOrPayment: ''
  },
  preferredProviderUserId: null,
  consentGiven: false
});

// Keep the API's payer string while requiring a deliberate UI choice.
const payerSelection = ref('');
const emptyQuickForm = JSON.parse(JSON.stringify(form));
const draftReady = ref(false);
const canKeepQuickDraft = computed(() => isCounselingJoin.value && !isProviderEnrollment.value && !isCoGuardianInvitee.value);
const quickDraftKey = computed(() => `interest-draft:v1:${agencySlug.value}:${resolvedServiceType.value}`);
const draftLifetimeMs = 12 * 60 * 60 * 1000;

function clearQuickDraft() {
  try { sessionStorage.removeItem(quickDraftKey.value); } catch { /* Storage may be unavailable. */ }
}
async function restartQuickForm() {
  draftReady.value = false;
  Object.assign(form, JSON.parse(JSON.stringify(emptyQuickForm)));
  payerSelection.value = '';
  quickStep.value = 0;
  showQuickValidation.value = false;
  submitError.value = '';
  clearQuickDraft();
  await nextTick();
  draftReady.value = true;
}
function restoreQuickDraft() {
  if (!canKeepQuickDraft.value) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(quickDraftKey.value) || 'null');
    if (!saved) return;
    if (saved.version !== 1 || !Number.isFinite(saved.savedAt) || Date.now() - saved.savedAt >= draftLifetimeMs) {
      clearQuickDraft(); return;
    }
    // Restore known fields only, keeping file handles and verification out of storage.
    const restore = (base, value) => {
      if (Array.isArray(base)) return Array.isArray(value) ? value.slice(0, 50).map(item => base.length ? restore(base[0], item) : item).filter(item => item != null) : base;
      if (base && typeof base === 'object') return Object.fromEntries(Object.entries(base).map(([key, initial]) => [key, restore(initial, value?.[key])]));
      return typeof value === typeof base ? value : base;
    };
    const recovered = restore(emptyQuickForm, saved.form);
    recovered.otherGuardian.courtFiles = [];
    recovered.concerns = recovered.concerns.filter(value => typeof value === 'string');
    recovered.preferences.exchangeSchedule = normalizeExchangeSchedule(saved.form?.preferences?.exchangeSchedule || {});
    if (!['myself', 'child', 'couple', 'family'].includes(recovered.whoFor)) return;
    if (!recovered.familyMembers.length) recovered.familyMembers = JSON.parse(JSON.stringify(emptyQuickForm.familyMembers));
    Object.assign(form, recovered);
    payerSelection.value = ['insurance', 'self_pay'].includes(saved.payerSelection) ? saved.payerSelection : '';
    selectedPathway.value = 'quick';
    phase.value = 'quick';
    // Return to basics if an uploaded file was the only custody evidence.
    const needsCourtFile = ['yes', 'shared'].includes(recovered.otherGuardian.hasLegalRights) && !recovered.otherGuardian.email && !recovered.otherGuardian.phone;
    quickStep.value = !needsCourtFile && [0, 1, 2, 4, 5].includes(saved.step) ? saved.step : 0;
  } catch { clearQuickDraft(); }
}
watch([form, quickStep, payerSelection, phase, submitted], () => {
  if (!draftReady.value || !canKeepQuickDraft.value) return;
  if (submitted.value) { clearQuickDraft(); return; }
  if (phase.value !== 'quick') return;
  try {
    sessionStorage.setItem(quickDraftKey.value, JSON.stringify({
      version: 1, savedAt: Date.now(), step: quickStep.value, payerSelection: payerSelection.value,
      form: { ...form, otherGuardian: { ...form.otherGuardian, courtFiles: [] } }
    }));
  } catch { /* A blocked or full storage area must not prevent enrollment. */ }
}, { deep: true });
const insurancePlan = computed({
  get: () => payerMethod.value === 'insurance' ? form.preferences.insuranceOrPayment : '',
  set: value => { form.preferences.insuranceOrPayment = value; }
});
const payerMethod = computed({
  get: () => payerSelection.value || (/^self[- ]?pay$/i.test(form.preferences.insuranceOrPayment) ? 'self_pay' : form.preferences.insuranceOrPayment ? 'insurance' : ''),
  set: value => {
    payerSelection.value = value;
    form.preferences.insuranceOrPayment = value === 'self_pay' ? 'Self-pay' : '';
  }
});
const whoForOptionsAll = [
  { value: 'myself', label: 'Myself', description: 'I will be the client receiving services.' },
  {
    value: 'child',
    label: 'My child / dependent',
    description: 'I am a parent or guardian completing this for a dependent.'
  },
  {
    value: 'representative',
    label: 'An adult I represent',
    description: 'I am an authorized representative completing enrollment for another adult.'
  },
  {
    value: 'couple',
    label: 'A couple',
    description: 'Two adults seeking couples therapy together.'
  },
  {
    value: 'family',
    label: 'A family',
    description: 'Two or more people seeking family therapy.'
  }
];

const enrollmentSubjectKeys = ENROLLMENT_SUBJECT_KEYS;
const enrollmentSubjectLabels = ENROLLMENT_SUBJECT_LABELS;
const enrollmentSubjectsDraft = reactive(
  normalizeEnrollmentSubjects(config.value?.copy?.enrollmentSubjects)
);
const savingSubjectsToggle = ref(false);

const enrollmentSubjects = computed(() =>
  normalizeEnrollmentSubjects(
    config.value?.copy?.enrollmentSubjects || enrollmentSubjectsDraft
  )
);

const whoForOptions = computed(() =>
  whoForOptionsAll.filter((opt) => isEnrollmentSubjectEnabled(enrollmentSubjects.value, opt.value))
);

const familyRoleOptions = [
  { value: 'parent', label: 'Parent' },
  { value: 'spouse_partner', label: 'Spouse/partner' },
  { value: 'adult_child', label: 'Adult child' },
  { value: 'guardian', label: 'Guardian' },
  { value: 'other', label: 'Other' }
];

const participationOptions = [
  { value: 'participating', label: 'Participating' },
  { value: 'may_participate', label: 'May participate' },
  { value: 'not_participating', label: 'Not currently participating' }
];

const notifyPartnerOptions = [
  { value: 'yes', label: 'Yes' },
  { value: 'not_yet', label: 'Not yet' }
];

const modalityOptions = [
  { value: 'in_person', label: 'In person' },
  { value: 'virtual', label: 'Virtual' },
  { value: 'either', label: 'No preference' }
];

const timeOptions = [
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
  { value: 'flexible', label: 'Flexible' }
];

const sidebarSteps = computed(() => {
  if (phase.value === 'pathway') {
    return [
      { id: 'start', label: 'Get Started' },
      { id: 'about', label: 'About You' },
      { id: 'prefs', label: 'Preferences' },
      { id: 'review', label: 'Review & Submit' }
    ];
  }
  if (editingSidebar.value && sidebarDraft.value.length) {
    return showChooseProvider.value
      ? sidebarDraft.value
      : sidebarDraft.value.filter((s) => s.id !== 'providers' && !/provider/i.test(String(s.label || '')));
  }
  return mergeQuickSidebarSteps(config.value?.copy?.quickSidebarSteps, {
    includeProviders: showChooseProvider.value
  });
});

const localizedSidebarSteps = computed(() => sidebarSteps.value.map(s => ({ ...s, label: tx(s.label) })));

const stepIndex = computed(() => {
  if (phase.value === 'pathway') return 0;
  let qs = quickStep.value;
  if (!showChooseProvider.value && qs >= 4) qs -= 1;
  return Math.min(qs, Math.max(0, sidebarSteps.value.length - 1));
});

const pathwayBadge = computed(() => {
  const svc = config.value?.activeService?.displayName;
  if (svc) return svc;
  if (phase.value === 'quick') return config.value?.copy?.quickTitle || 'Initial Interest Form';
  if (selectedPathway.value === 'full') return config.value?.copy?.fullTitle || 'Client Enrollment Packet';
  return '';
});

const pageTitle = computed(() => {
  if (submitted.value) return 'Thank you';
  if (phase.value === 'quick') {
    const idx = stepIndex.value;
    return sidebarSteps.value[idx]?.label || 'Initial Interest Form';
  }
  return 'Get Started';
});

const isDependentWhoFor = computed(() => form.whoFor === 'child' || form.whoFor === 'legal');
const selectedBirthdate = computed(() => isDependentWhoFor.value ? form.dependentBirthdate : form.birthdate);

const whoForDobLabel = computed(() => {
  if (form.whoFor === 'myself' || form.whoFor === 'couple' || form.whoFor === 'family') return 'Date of birth';
  return 'Dependent date of birth';
});

const concernsLead = computed(() => {
  if (form.whoFor === 'couple') {
    return 'Select anything that describes what you would like help with. You do not need to agree on everything before starting therapy.';
  }
  if (form.whoFor === 'family') {
    return 'Select what best describes why your family is looking for support.';
  }
  if (form.whoFor === 'myself') {
    return 'Select anything that has been a real problem recently. You can share more detail below.';
  }
  return 'Select all that apply for this dependent. You can share more detail below.';
});

const accomplishGoalLabel = computed(() => {
  if (form.whoFor === 'couple') return 'What would you most like to be different?';
  if (form.whoFor === 'family') return 'What would you most like to see improve for your family?';
  return 'What would you like to accomplish?';
});

const concernOptions = computed(() => {
  const clinical = String(config.value?.vertical || '').toLowerCase() === 'clinical'
    || String(resolvedServiceType.value || '').toLowerCase() === 'counseling';
  if (clinical) {
    if (form.whoFor === 'myself') {
      return config.value?.selfConcernOptions || config.value?.concernOptions || [];
    }
    if (form.whoFor === 'couple') {
      return config.value?.coupleConcernOptions || [];
    }
    if (form.whoFor === 'family') {
      return config.value?.familyConcernOptions || [];
    }
    return config.value?.dependentConcernOptions || config.value?.concernOptions || [];
  }
  return config.value?.concernOptions || [];
});

// Translate only published option labels and agency-authored step names, never answers.
watch(() => [locale.value, config.value], async ([language, settings], _, onCleanup) => {
  if (language !== 'es' || !settings) return;
  let cancelled = false;
  onCleanup(() => { cancelled = true; });
  const labels = ['concernOptions', 'selfConcernOptions', 'dependentConcernOptions', 'coupleConcernOptions', 'familyConcernOptions']
    .flatMap(key => (settings[key] || []).map(option => option.label));
  labels.push(settings.activeService?.displayName, ...(settings.copy?.quickSidebarSteps || []).map(step => step.label));
  const strings = [...new Set(labels.filter(label => typeof label === 'string' && label && !JOIN_ENROLLMENT_ES[label] && !publishedSpanish.value[label]))];
  if (!strings.length) return;
  try {
    const { data } = await api.post('/public/translations/translate-strings', { strings, lang: 'es' }, { skipAuthRedirect: true, skipGlobalLoading: true });
    if (!cancelled) publishedSpanish.value = { ...publishedSpanish.value, ...data?.translations };
  } catch { /* Static labels stay translated if custom translations are unavailable. */ }
}, { immediate: true });

const whoForLabel = computed(
  () => whoForOptions.value.find((o) => o.value === form.whoFor)?.label || form.whoFor
);

const concernLabels = computed(() =>
  form.concerns
    .map((v) => tx(concernOptions.value.find((c) => c.value === v)?.label || v))
    .join(', ')
);

const formattedHomeAddress = computed(() => {
  const a = form.address || {};
  const line1 = [a.street, a.apt].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
  const line2 = [a.city, a.state, a.zip].map((v) => String(v || '').trim()).filter(Boolean).join(', ');
  return [line1, line2].filter(Boolean).join(', ');
});

const providerSelectionError=ref('');
let changingProvider=false;
async function selectPreferredProvider(id,skip=false) {
  if(changingProvider)return;
  changingProvider=true;providerSelectionError.value='';
  try {
    const key=`provider-hold:${agencySlug.value}`;
    let held;try{held=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
    if(held && Number(held.providerId)!==Number(id)) {
      if(held.token) await api.post(`/public/agency-services/${encodeURIComponent(agencySlug.value)}/release-hold`,{token:held.token},{skipAuthRedirect:true});
      sessionStorage.removeItem(key);
    }
    form.preferredProviderUserId=id;
    if(skip)quickStep.value=4;
  }catch{providerSelectionError.value='Could not release the previous weekly hold. Please try again before changing providers.';}
  finally{changingProvider=false;}
}

const selectedLearningPackage=computed(()=>providers.value.find(p=>Number(p.id)===Number(form.preferredProviderUserId))?.tutoringProfile?.packages?.find(p=>p.id===learningForm.value.packageId));
const preferredProviderLabel = computed(() => {
  if (!form.preferredProviderUserId) return tx('Let the team choose / first available');
  const match = (providers.value || []).find((p) => Number(p.id) === Number(form.preferredProviderUserId));
  return match?.displayName || match?.name || 'Preferred provider selected';
});

const consentAcknowledgmentLines = [
  'Contact authorization — the team may reach you by phone, email, or text to schedule and coordinate care.',
  'This form does not guarantee service or create a treatment relationship.',
  'Your information will be handled confidentially under HIPAA and applicable privacy laws.',
  'You may withdraw consent at any time by contacting the organization.'
];

function modalityLabel(value) {
  return modalityOptions.find((o) => o.value === value)?.label || value;
}

function timeLabel(value) {
  return timeOptions.find((o) => o.value === value)?.label || value;
}

function formatBirthdate(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString(locale.value === 'es' ? 'es-US' : 'en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

const quickCard = computed(() => {
  const c = config.value?.copy || {};
  return {
    title: resolvedServiceType.value === 'tutoring' ? 'Learning Interest Form' : c.quickTitle ?? 'Initial Interest Form',
    tagline: c.quickTagline ?? 'A short form to get you started.',
    description: c.quickDescription ?? 'Perfect if you are exploring services and want our team to follow up.',
    duration: c.quickDuration ?? '1–5 min',
    bullets: c.quickBullets ?? ['Basic contact information', 'Reason for seeking support', 'Preferred communication'],
    cta: c.quickCta ?? 'Start Form →',
    footer: c.quickFooter ?? 'You will complete the full client enrollment packet at a later time.'
  };
});

const fullCard = computed(() => {
  const c = config.value?.copy || {};
  return {
    programTitle: resolvedServiceType.value === 'tutoring' && (route.query.program === 'bridge' || learningForm.value.program === 'bridge') ? (locale.value === 'es' ? 'Inscripción de Terapia + Tutoría' : 'Therapy + Tutoring Enrollment') : undefined,
    title: resolvedServiceType.value === 'evaluation' ? 'Testing / Evaluation Enrollment' : resolvedServiceType.value === 'tutoring' ? (learningForm.value.program === 'bridge' ? 'Therapy + Tutoring Enrollment' : 'Tutoring Enrollment') : c.fullTitle ?? 'Client Enrollment Packet',
    tagline: c.fullTagline ?? 'A comprehensive enrollment experience.',
    description: c.fullDescription ?? 'Best when you are ready to provide full information for personalized care.',
    duration: c.fullDuration ?? '10–20 min',
    bullets: c.fullBullets ?? ['All basic information', 'Detailed history & concerns', 'Documents & signatures'],
    cta: c.fullCta ?? 'Start Full Enrollment Packet →',
    footer: c.fullFooter ?? 'Following the completion, you will be ready to begin services with a provider.',
    enabled: !!(config.value?.pathways?.full?.enabled && config.value?.pathways?.full?.publicKey),
    disabledReason: config.value?.pathways?.full?.disabledReason
  };
});

const decorHero = computed(() => {
  if (phase.value === 'quick' || submitted.value) {
    return { url: '', alt: '', frameStyle: 'preframed', imagePosition: 'center center' };
  }
  const slug = config.value?.agency?.slug || agencySlug.value;
  const name = config.value?.agency?.name || '';
  const page = mergeCareersPageWithDefaults(config.value?.decorHero || {}, { slug, agencyName: name });
  return {
    url: String(page.heroImageUrl || '').trim(),
    alt: String(page.heroImageAlt || `${name || 'Organization'} intake`).trim(),
    frameStyle: String(page.heroFrameStyle || 'preframed').trim().toLowerCase(),
    imagePosition: String(page.heroImagePosition || 'center center').trim()
  };
});

const joinSupportAgency = computed(() => {
  const sc = config.value?.supportContact || {};
  let phone = String(sc.phone || config.value?.agency?.phone || '').trim();
  const phoneExtension = String(sc.phoneExtension || '').trim();
  if (phoneExtension && /\s*(?:ext\.?|x)\s*\S+$/i.test(phone)) {
    phone = phone.replace(/\s*(?:ext\.?|x)\s*\S+$/i, '').trim();
  }
  return {
    slug: config.value?.agency?.slug || agencySlug.value,
    portal_url: config.value?.agency?.slug || agencySlug.value,
    phone,
    phone_number: phone,
    phoneExtension,
    phone_extension: phoneExtension,
    supportEmail: sc.email,
    support_team_email: sc.email,
    onboarding_team_email: config.value?.agency?.onboarding_team_email
  };
});
const joinContactEmail = computed(() =>
  resolveSchoolOnboardingSupportEmail(joinSupportAgency.value)
  || String(config.value?.supportContact?.email || '').trim()
);
const joinContactPhoneInfo = computed(() => resolveSchoolOnboardingSupportPhone(joinSupportAgency.value));
const joinContactPhone = computed(() => joinContactPhoneInfo.value?.display || '');
const joinContactTel = computed(() => String(joinContactPhoneInfo.value?.tel || '').replace(/^tel:/, ''));

function onJoinTenantUpdated(payload = {}) {
  if (!config.value) return;
  if (payload.branding) config.value.branding = payload.branding;
  if (payload.supportContact) config.value.supportContact = payload.supportContact;
  const st = resolvedServiceType.value || 'counseling';
  writeJoinLandingCache(agencySlug.value, st, config.value);
}

const canEditLanding = computed(() => {
  if (!authStore.isAuthenticated) return false;
  const user = authStore.user;
  const role = String(user?.role || '').toLowerCase();
  if (role !== 'admin' && role !== 'super_admin' && role !== 'support') return false;
  if (role === 'super_admin') return true;
  const agencyId = Number(config.value?.agency?.id || 0);
  if (!agencyId) return false;
  const lists = [user?.agencyIds, user?.agencies];
  try {
    const stored = JSON.parse(localStorage.getItem('userAgencies') || 'null');
    if (stored) lists.push(stored);
  } catch { /* ignore */ }
  return lists.some((list) =>
    Array.isArray(list) && list.some((a) => Number(a?.id ?? a) === agencyId)
  );
});

const canDevFill = computed(() => {
  if (!authStore.isAuthenticated) return false;
  const user = authStore.user;
  const role = String(user?.role || '').toLowerCase();
  if (!['admin', 'super_admin', 'support', 'staff'].includes(role)) return false;
  if (role === 'super_admin') return true;
  const agencyId = Number(config.value?.agency?.id || 0);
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

const devFillUsed = ref(false);

function openJoinSupport() {
  if (!agencySlug.value) return;
  router.push(`/${encodeURIComponent(agencySlug.value)}/support?topic=intake_join`);
}

const basicsIssues = computed(() => {
  const issues = [];
  const required = (key, value, message) => { if (!String(value || '').trim()) issues.push({ key, message }); };
  required('whoFor', form.whoFor, 'Choose who will receive services.');
  required('firstName', form.respondent.firstName, 'First name is required.');
  required('lastName', form.respondent.lastName, 'Last name is required.');
  if (!isValidEmailAddress(form.respondent.email)) issues.push({ key: 'email', message: 'Enter a valid email address.' });
  if (!isValidUsPhone(form.respondent.phone)) issues.push({ key: 'phone', message: 'Enter a valid 10-digit US phone number.' });
  required('birthdate', selectedBirthdate.value, 'Date of birth is required.');
  required('street', form.address.street, 'Street address is required.');
  required('city', form.address.city, 'City is required.');
  required('state', form.address.state, 'State is required.');
  required('zip', form.address.zip, 'ZIP code is required.');
  if (form.whoFor === 'couple') {
    required('partnerFirst', form.partner.firstName, 'Your partner’s first name is required.');
    required('partnerLast', form.partner.lastName, 'Your partner’s last name is required.');
    required('partnerDob', form.partner.dateOfBirth, 'Your partner’s date of birth is required.');
    required('notifyPartner', form.notifyPartner, 'Choose whether to notify your partner.');
    required('partnersSameAddress', form.partnersSameAddress, 'Choose whether you and your partner live at the same address.');
    if (form.partnersSameAddress === 'no' && ['street', 'city', 'state', 'zip'].some(key => !String(form.partner.address?.[key] || '').trim())) {
      issues.push({ key: 'partnerAddress', message: 'Complete your partner’s street address, city, state, and ZIP code.' });
    }
  } else if (form.whoFor === 'family') {
    required('familyRole', form.familyRole, 'Choose your role in the family.');
    required('sameHousehold', form.sameHousehold, 'Choose whether everyone lives in the same household.');
    if (!form.familyMembers.length || form.familyMembers.some(member => ['firstName', 'lastName', 'dateOfBirth', 'relationshipToPrimary'].some(key => !String(member[key] || '').trim()))) {
      issues.push({ key: 'familyMembers', message: 'Each family member needs a first name, last name, date of birth, and relationship to you.' });
    }
  } else if (isDependentWhoFor.value) {
    required('clientFirst', form.client.firstName, 'The dependent’s first name is required.');
    if (!isCoGuardianInvitee.value) {
      required('clientLast', form.client.lastName, 'The dependent’s last name is required.');
      if (!otherGuardianContactOk()) issues.push({ key: 'guardian', message: 'Answer the custody question and provide the other guardian’s email, phone, or court documents when applicable.' });
    }
  }
  return issues;
});
const homeServiceLocation = computed(() => resolveExchangeLocation({ address_city: form.address.city, address_state: form.address.state }).serviceLocation);
const resolvedServiceLocation = computed(() => form.preferences.preferredModality === 'virtual' ? '' : (form.preferences.preferredLocation || homeServiceLocation.value));
const matchingIssues = computed(() => {
  if (!config.value?.exchangeEssentialsRequired) return [];
  const p = form.preferences;
  const location = resolveExchangeLocation({ address_city: form.address.city, address_state: form.address.state }, { preferredLocation: p.preferredLocation });
  const messages = {
    modality: 'Choose a preferred format.',
    location: 'Choose an in-person service city: Denver, Colorado Springs, or either location.',
    insurance: 'Enter your insurance plan name or self-pay.',
    days: 'Choose at least one available day or a specific day/time option.',
    times: 'Choose at least one available time or a specific day/time option.',
    concerns: 'Select at least one concern or describe the support you want on the What support page.'
  };
  const issues = missingExchangeEssentials({ preferences: { modality: p.preferredModality, ...location, insurance: p.insuranceOrPayment, schedule: p.exchangeSchedule }, presentingProblems: [form.accomplishGoal, ...form.concerns] })
    .map(issue => ({ ...issue, message: messages[issue.key] }));
  try { normalizeExchangeSchedule(p.exchangeSchedule); }
  catch (error) { issues.push({ key: 'schedule', message: error.message }); }
  return issues;
});
const quickValidationIssues = computed(() => {
  if (quickStep.value === 0) return basicsIssues.value;
  if (quickStep.value === 1) return matchingIssues.value.filter(issue => issue.key === 'concerns');
  if (quickStep.value === 2) return matchingIssues.value;
  if (quickStep.value === 4 && !form.consentGiven) return [{ key: 'consent', message: 'Please read and accept the contact authorization before continuing.' }];
  if (quickStep.value === 5 && isDependentWhoFor.value && form.additionalDependent.enabled
    && ['firstName', 'lastName', 'dateOfBirth'].some(key => !String(form.additionalDependent[key] || '').trim())) {
    return [{ key: 'additionalDependent', message: 'The additional dependent needs a first name, last name, and date of birth.' }];
  }
  return [];
});
const canContinueQuick = computed(() => quickValidationIssues.value.length === 0);
async function showValidation() {
  showQuickValidation.value = true;
  await nextTick();
  quickValidationEl.value?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  quickValidationEl.value?.focus?.();
}

function validateBasicsField(field) {
  if (field === 'email') {
    const email = form.respondent.email.trim();
    if (!email) {
      fieldErrors.email = 'Email is required.';
    } else if (!isValidEmailAddress(email)) {
      fieldErrors.email = 'Enter a valid email (e.g. name@gmail.com).';
    } else {
      fieldErrors.email = '';
    }
    return;
  }
  if (field === 'phone') {
    const phone = form.respondent.phone.trim();
    if (!phone) {
      fieldErrors.phone = 'Phone is required.';
    } else if (!isValidUsPhone(phone)) {
      fieldErrors.phone = 'Enter a valid 10-digit US phone number.';
    } else {
      fieldErrors.phone = '';
    }
  }
}

function validateBasicsFields() {
  validateBasicsField('email');
  validateBasicsField('phone');
  return !fieldErrors.email && !fieldErrors.phone;
}

function startEditSidebar() {
  sidebarDraft.value = mergeQuickSidebarSteps(config.value?.copy?.quickSidebarSteps);
  editingSidebar.value = true;
  sidebarSaveError.value = '';
  sidebarSaveOk.value = '';
}

function cancelEditSidebar() {
  editingSidebar.value = false;
  sidebarDraft.value = [];
  sidebarSaveError.value = '';
}

function onSidebarLabel({ index, label }) {
  if (!sidebarDraft.value[index]) return;
  sidebarDraft.value[index] = { ...sidebarDraft.value[index], label };
}

async function saveSidebarSteps() {
  const slug = agencySlug.value;
  if (!slug) {
    sidebarSaveError.value = 'Unable to save.';
    return;
  }
  savingSidebar.value = true;
  sidebarSaveError.value = '';
  try {
    const steps = mergeQuickSidebarSteps(sidebarDraft.value);
    const existing = { ...(config.value?.copy || {}), quickSidebarSteps: steps };
    const { data } = await api.patch(`/public/adaptive-intake/${encodeURIComponent(slug)}/landing`, {
      serviceType: resolvedServiceType.value || serviceType.value || 'counseling',
      copy: existing
    }, { skipGlobalLoading: true });
    if (config.value) {
      config.value.copy = { ...(config.value.copy || {}), ...(data?.copy || existing), quickSidebarSteps: steps };
      writeJoinLandingCache(slug, resolvedServiceType.value || serviceType.value || 'counseling', config.value);
    }
    editingSidebar.value = false;
    sidebarSaveOk.value = 'Saved.';
    setTimeout(() => { sidebarSaveOk.value = ''; }, 4000);
  } catch (e) {
    sidebarSaveError.value = e?.response?.data?.error?.message || e?.message || 'Could not save.';
  } finally {
    savingSidebar.value = false;
  }
}

function chooseWhoFor(value) {
  const next = String(value || '').trim();
  if (!isEnrollmentSubjectEnabled(enrollmentSubjects.value, next)) return;
  if (form.whoFor === next) return;
  form.whoFor = next;
  form.concerns.splice(0, form.concerns.length);
  loadProviders();
}

async function toggleEnrollmentSubject(key) {
  const k = String(key || '').trim();
  if (!ENROLLMENT_SUBJECT_KEYS.includes(k)) return;
  const next = normalizeEnrollmentSubjects({
    ...enrollmentSubjectsDraft,
    [k]: !enrollmentSubjectsDraft[k]
  });
  Object.assign(enrollmentSubjectsDraft, next);
  savingSubjectsToggle.value = true;
  try {
    const existing = {
      ...(config.value?.copy || {}),
      enrollmentSubjects: { ...enrollmentSubjectsDraft }
    };
    const { data } = await api.patch(`/public/adaptive-intake/${encodeURIComponent(agencySlug.value)}/landing`, {
      serviceType: resolvedServiceType.value || serviceType.value || 'counseling',
      copy: existing
    }, { skipGlobalLoading: true });
    if (config.value) {
      config.value.copy = {
        ...(config.value.copy || {}),
        ...(data?.copy || existing),
        enrollmentSubjects: normalizeEnrollmentSubjects(
          data?.copy?.enrollmentSubjects || enrollmentSubjectsDraft
        )
      };
      Object.assign(
        enrollmentSubjectsDraft,
        normalizeEnrollmentSubjects(config.value.copy.enrollmentSubjects)
      );
      writeJoinLandingCache(
        agencySlug.value,
        resolvedServiceType.value || serviceType.value || 'counseling',
        config.value
      );
    }
    if (!isEnrollmentSubjectEnabled(enrollmentSubjects.value, form.whoFor)) {
      const first = whoForOptions.value[0]?.value || 'myself';
      form.whoFor = first;
      form.concerns.splice(0, form.concerns.length);
      loadProviders();
    }
  } catch (e) {
    Object.assign(
      enrollmentSubjectsDraft,
      normalizeEnrollmentSubjects(config.value?.copy?.enrollmentSubjects)
    );
    providersError.value = e?.response?.data?.error?.message || e?.message || 'Could not save enrollment options.';
  } finally {
    savingSubjectsToggle.value = false;
  }
}

function emptyFamilyMember() {
  return {
    firstName: '',
    middleName: '',
    lastName: '',
    dateOfBirth: '',
    relationshipToPrimary: '',
    participationStatus: '',
    email: '',
    phone: ''
  };
}

function addFamilyMember() {
  form.familyMembers.push(emptyFamilyMember());
}

function removeFamilyMember(idx) {
  if (form.familyMembers.length <= 1) return;
  form.familyMembers.splice(idx, 1);
}

function isAdultDob(dob) {
  const raw = String(dob || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const d = new Date(`${raw}T12:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age -= 1;
  return age >= 18;
}

function clearAdditionalDependent() {
  form.additionalDependent.enabled = false;
  form.additionalDependent.firstName = '';
  form.additionalDependent.middleName = '';
  form.additionalDependent.lastName = '';
  form.additionalDependent.dateOfBirth = '';
  form.additionalDependent.notes = '';
}

let addressViewActive = true;
onBeforeUnmount(() => { addressViewActive = false; });
watch(() => form.address.zip, async (zip) => {
  const source = form.address, scope = `${agencySlug.value}:${resolvedServiceType.value}`;
  const found = await lookupUsZipCityState(zip);
  if (!found || !addressViewActive || source !== form.address || zip !== form.address.zip || scope !== `${agencySlug.value}:${resolvedServiceType.value}`) return;
  // A broad ZIP result must not overwrite a selected street's locality or a
  // manually reviewed value while its request was in flight.
  if (!source.city) source.city = found.city || '';
  if (!source.state) source.state = found.state || '';
});

const DEV_FILL_PEOPLE = [
  { first: 'Noah', last: 'Haddad', child: 'Amira', dob: '1985-10-24' },
  { first: 'Renee', last: 'Salazar', child: 'Mateo', dob: '1991-03-08' },
  { first: 'Curtis', last: 'Whitfield', child: 'June', dob: '1978-07-19' }
];

function devFillQuick() {
  devFillUsed.value = true;
  const person = DEV_FILL_PEOPLE[Math.floor(Math.random() * DEV_FILL_PEOPLE.length)];
  const stamp = Math.floor(Math.random() * 90) + 10;
  form.whoFor = form.whoFor || 'myself';
  Object.assign(form.respondent, {
    firstName: person.first,
    middleName: '',
    lastName: person.last,
    email: `${person.first}.${person.last}${stamp}@example.com`.toLowerCase(),
    phone: '7195557878'
  });
  form.client.firstName = person.child;
  form.client.middleName = '';
  form.client.lastName = person.last;
  if (isDependentWhoFor.value) form.dependentBirthdate = person.dob;
  else form.birthdate = person.dob;
  Object.assign(form.address, {
    street: '412 Cascade Avenue',
    apt: 'Unit 3',
    city: 'Colorado Springs',
    state: 'CO',
    zip: '80903'
  });
  if (!form.concerns.length) {
    const first = concernOptions.value[0]?.value;
    if (first) form.concerns.push(first);
  }
  form.accomplishGoal = 'I want steadier routines and better ways to handle stress before it builds up.';
  form.notes = 'Weekday afternoons are easiest for us, and we would rather meet in person to start.';
  Object.assign(form.preferences, {
    preferredModality: 'in_person',
    preferredTimeOfDay: 'afternoon',
    preferredDaysRaw: 'Tuesdays, Thursdays',
    insuranceOrPayment: 'Aetna PPO'
  });
  form.consentGiven = true;
  validateBasicsFields();
}

function toggleConcern(value) {
  const exclusive = new Set(['none', 'none_describe']);
  if (exclusive.has(value)) {
    form.concerns.splice(0, form.concerns.length, value);
    return;
  }
  const noneIdx = form.concerns.findIndex((v) => exclusive.has(v));
  if (noneIdx >= 0) form.concerns.splice(noneIdx, 1);
  const i = form.concerns.indexOf(value);
  if (i >= 0) form.concerns.splice(i, 1);
  else form.concerns.push(value);
}

function joinWelcomePath() {
  const slug = agencySlug.value;
  const svc = resolvedServiceType.value || serviceType.value || 'counseling';
  if (!slug) return '';
  if (route.params.organizationSlug) {
    return `/${encodeURIComponent(slug)}/join/${encodeURIComponent(svc)}`;
  }
  return `/join/${encodeURIComponent(slug)}/${encodeURIComponent(svc)}`;
}

function goBack() {
  showQuickValidation.value = false;
  submitError.value = '';
  if (phase.value === 'quick' && quickStep.value > 0) {
    let prev = quickStep.value - 1;
    if (prev === 3 && !showChooseProvider.value) prev = 2;
    quickStep.value = prev;
    return;
  }
  if (phase.value === 'quick') {
    phase.value = 'pathway';
    quickStep.value = 0;
    return;
  }
  const welcome = joinWelcomePath();
  if (welcome && route.path !== welcome) {
    router.push(welcome);
  }
}

function onPathwayContinue(pathway) {
  if (isProviderEnrollment.value) return;
  if (pathway === 'full') {
    if (serviceType.value === 'tutoring' && learningForm.value.program === 'bridge' && route.query.program !== 'bridge') {
      window.location.assign(`/join/${encodeURIComponent(agencySlug.value)}/learning?program=bridge`);
      return;
    }
    const key = config.value?.pathways?.full?.publicKey;
    if (!key) return;
    if (route.query.program === 'bridge' && !key.startsWith('office-intake-bridge-')) return;
    router.push({path:`/intake/${key}`,query:{...route.query,lang:locale.value,program:serviceType.value==='tutoring'?learningForm.value.program:undefined}});
    return;
  }
  phase.value = 'quick';
  quickStep.value = 0;
  loadProviders();
}

async function continueProviderEnrollment(format) {
  try {
    const destination = fullProviderEnrollmentPath({
      config: config.value,
      schedule: providerEntrySchedule.value,
      providerId: entryProviderId.value,
      serviceType: resolvedServiceType.value,
      format,
      query: { ...route.query, lang: locale.value }
    });
    const key = `provider-hold:${agencySlug.value}`;
    let selected;
    try { selected = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { /* no stored selection */ }
    const keepingTime = Number(selected?.providerId) === entryProviderId.value
      && selected?.serviceType === resolvedServiceType.value && selected?.modality === format
      && (selected.preferenceOnly === true || providerEntryOptions.value.find(option => option.format === format)?.status === 'accepting');
    if (selected && !keepingTime) {
      if (selected.token) await api.post(`/public/agency-services/${encodeURIComponent(agencySlug.value)}/release-hold`, { token: selected.token }, { skipAuthRedirect: true });
      sessionStorage.removeItem(key);
    }
    await router.replace(destination);
  } catch (e) {
    loadError.value = e.message;
  }
}

async function continueWithoutProvider() {
  try {
    const key = `provider-hold:${agencySlug.value}`;
    let selected;
    try { selected = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { /* no stored selection */ }
    if (Number(selected?.providerId) === entryProviderId.value) {
      if (selected.token) await api.post(`/public/agency-services/${encodeURIComponent(agencySlug.value)}/release-hold`, { token: selected.token }, { skipAuthRedirect: true });
      sessionStorage.removeItem(key);
    }
    await router.replace({ path: route.path, query: { lang: locale.value } });
    loadError.value = '';
    providerEntrySchedule.value = null;
  } catch {
    loadError.value = 'Could not release your previously selected time. Please try again.';
  }
}

async function loadProviderEnrollment() {
  if (!Number.isSafeInteger(entryProviderId.value) || entryProviderId.value <= 0) {
    throw new Error('This provider link is incomplete. Return to the provider’s profile or enroll without a preferred provider.');
  }
  if (!config.value?.pathways?.full?.enabled || !config.value.pathways.full.publicKey) {
    throw new Error('Full enrollment is not available right now. Please contact our team for help enrolling with this provider.');
  }
  const { data } = await api.get(`/public/agency-services/${encodeURIComponent(agencySlug.value)}/providers/${entryProviderId.value}/schedule-summary`, {
    params: { serviceType: resolvedServiceType.value }, skipAuthRedirect: true, skipGlobalLoading: true
  });
  providerEntrySchedule.value = data;
  if (!providerEntryOptions.value.length) throw new Error('This provider is closed to new clients. Please choose another provider or enroll without a preferred provider.');
  const requestedFormat = String(route.query.format || '').toUpperCase();
  if (requestedFormat) await continueProviderEnrollment(requestedFormat);
  else if (providerEntryOptions.value.length === 1) await continueProviderEnrollment(providerEntryOptions.value[0].format);
}

watch(()=>[learningForm.value.program,learningForm.value.grade,learningForm.value.subject,learningForm.value.format],()=>{form.preferredProviderUserId=null;if(phase.value==='quick')loadProviders();});
let learningProviderGeneration=0;

async function loadProviders() {
  if (!showChooseProvider.value && resolvedServiceType.value !== 'tutoring') return;
  const generation=++learningProviderGeneration;
  providersLoading.value = true;
  providersError.value = '';
  try {
    const serviceMode =
      form.whoFor === 'couple'
        ? 'couple'
        : form.whoFor === 'family'
          ? 'family'
          : form.whoFor === 'child' || form.whoFor === 'legal'
            ? 'child'
            : 'individual';
    const { data } = await api.get(
      `/public/agency-services/${encodeURIComponent(agencySlug.value)}/${resolvedServiceType.value==='tutoring'?'tutors':'choose-providers'}`,
      { params: resolvedServiceType.value==='tutoring'?{learningProgram:learningForm.value.program,learningFormat:learningForm.value.format,gradeLevel:learningForm.value.grade,subject:learningForm.value.subject,programType:learningForm.value.format==='in-person'?'IN_PERSON':'VIRTUAL'}:{ serviceMode } }
    );
    if(generation!==learningProviderGeneration)return;
    providers.value = Array.isArray(data?.providers) ? data.providers.map(p=>({...p,...(resolvedServiceType.value==='tutoring'?{waitlist:!p.acceptingNewClients}: {})})) : (resolvedServiceType.value==='tutoring'?[]:config.value?.providerPreview || []);
  } catch (e) {
    if(generation!==learningProviderGeneration)return;
    if(resolvedServiceType.value==='tutoring'){providers.value=[];providersError.value=e?.response?.data?.error?.message||'We can help match your learner after reviewing the inquiry.';return;}
    try {
      const fallback = await api.get(`/public/adaptive-intake/${agencySlug.value}/providers`);
      providers.value = fallback.data?.providers || config.value?.providerPreview || [];
    } catch {
      providers.value = config.value?.providerPreview || [];
    }
    if (!providers.value.length) {
      providersError.value = e?.response?.data?.error?.message || '';
    }
  } finally {
    if(generation===learningProviderGeneration)providersLoading.value = false;
  }
}

async function toggleChooseProvider(event) {
  const enabled = !!event?.target?.checked;
  savingChooseToggle.value = true;
  try {
    const { data } = await api.patch(`/public/adaptive-intake/${agencySlug.value}/landing`, {
      serviceType: resolvedServiceType.value || 'counseling',
      copy: { showChooseProvider: enabled }
    });
    if (config.value) {
      config.value.copy = { ...(config.value.copy || {}), ...(data?.copy || {}), showChooseProvider: enabled };
    }
  } catch (e) {
    providersError.value = e?.response?.data?.error?.message || e.message || 'Failed to save toggle';
    if (event?.target) event.target.checked = showChooseProvider.value;
  } finally {
    savingChooseToggle.value = false;
  }
}

function validateMatchingEssentials() {
  if (!matchingIssues.value.length) return true;
  quickStep.value = matchingIssues.value.every(issue => issue.key === 'concerns') ? 1 : 2;
  void showValidation();
  return false;
}
async function onQuickContinue() {
  submitError.value = '';
  if (quickStep.value === 0) validateBasicsFields();
  if (!canContinueQuick.value) {
    await showValidation();
    return;
  }
  showQuickValidation.value = false;
  otherGuardianError.value = '';
  if (quickStep.value < 5) {
    let next = quickStep.value + 1;
    if (next === 3 && !showChooseProvider.value) next = 4;
    quickStep.value = next;
    return;
  }
  await submitQuick();
}

async function submitQuick() {
  if(!validateMatchingEssentials())return;
  submitting.value = true;
  submitError.value = '';
  try {
    const preferredDays = String(form.preferences.preferredDaysRaw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const respondent = {
      ...form.respondent,
      email: form.respondent.email.trim(),
      phone: normalizeUsPhoneForSubmit(form.respondent.phone)
    };
    if (isCoGuardianInvitee.value) {
      const token = String(route.query.coGuardian || '').trim();
      const { data } = await api.post(`/public/adaptive-intake/co-guardian/${encodeURIComponent(token)}/quick`, {
        contact: respondent,
        answers: {
          whoFor: form.whoFor,
          respondent,
          client: { ...form.client },
          birthdate: selectedBirthdate.value,
          homeAddress: formattedHomeAddress.value,
          address: { ...form.address },
          concerns: form.concerns,
          accomplishGoal: form.accomplishGoal.trim() || null,
          notes: form.notes,
          preferences: {
            preferredLocation: resolvedServiceLocation.value || null,
        exchangeSchedule: config.value?.exchangeEssentialsRequired ? form.preferences.exchangeSchedule : undefined,
        preferredModality: form.preferences.preferredModality || null,
            preferredTimeOfDay: form.preferences.preferredTimeOfDay || null,
            preferredDays,
            insuranceOrPayment: form.preferences.insuranceOrPayment || null
          }
        }
      });
      confirmation.value = data?.confirmation || null;
      submitted.value = true;
      return;
    }
    const clientPayload =
      form.whoFor === 'myself' || form.whoFor === 'couple' || form.whoFor === 'family'
        ? {
            firstName: form.respondent.firstName,
            middleName: form.respondent.middleName,
            lastName: form.respondent.lastName
          }
        : { ...form.client };

    const additionalDependents =
      isDependentWhoFor.value && form.additionalDependent.enabled
        ? [{
            firstName: form.additionalDependent.firstName,
            middleName: form.additionalDependent.middleName,
            lastName: form.additionalDependent.lastName,
            dateOfBirth: form.additionalDependent.dateOfBirth,
            learning: resolvedServiceType.value==='tutoring'?additionalLearningForm.value:undefined,
            notes: form.additionalDependent.notes
          }]
        : [];

    const partnerPayload = form.whoFor === 'couple'
      ? {
          firstName: form.partner.firstName,
          middleName: form.partner.middleName,
          lastName: form.partner.lastName,
          dateOfBirth: form.partner.dateOfBirth,
          email: form.partner.email,
          phone: form.partner.phone,
          address: form.partnersSameAddress === 'no' ? { ...form.partner.address } : null
        }
      : null;

    const familyMembersPayload = form.whoFor === 'family'
      ? form.familyMembers.map((m) => ({
          firstName: m.firstName,
          middleName: m.middleName,
          lastName: m.lastName,
          dateOfBirth: m.dateOfBirth,
          relationshipToPrimary: m.relationshipToPrimary,
          participationStatus: m.participationStatus,
          email: m.email || null,
          phone: m.phone || null
        }))
      : [];

    const { data } = await api.post(`/public/adaptive-intake/${agencySlug.value}/quick`, {
      serviceType: serviceType.value || config.value?.activeService?.serviceType || null,
      createdViaDevFill: devFillUsed.value && canDevFill.value,
      whoFor: form.whoFor,
      respondent: {
        ...form.respondent,
        email: form.respondent.email.trim(),
        phone: normalizeUsPhoneForSubmit(form.respondent.phone)
      },
      client: clientPayload,
      birthdate: selectedBirthdate.value,
      homeAddress: formattedHomeAddress.value,
      address: { ...form.address },
      concerns: form.concerns,
      accomplishGoal: form.accomplishGoal.trim() || null,
      notes: form.notes,
      preferences: {
        learning: resolvedServiceType.value==='tutoring'?learningForm.value:undefined,
        preferredLocation: resolvedServiceLocation.value || null,
        exchangeSchedule: config.value?.exchangeEssentialsRequired ? form.preferences.exchangeSchedule : undefined,
        preferredModality: form.preferences.preferredModality || null,
        preferredTimeOfDay: form.preferences.preferredTimeOfDay || null,
        preferredDays,
        insuranceOrPayment: form.preferences.insuranceOrPayment || null
      },
      consentGiven: form.consentGiven,
      acknowledgments: form.consentGiven ? consentAcknowledgmentLines : [],
      additionalDependents,
      otherGuardian: isDependentWhoFor.value ? { ...form.otherGuardian } : null,
      partner: partnerPayload,
      notifyPartner: form.notifyPartner,
      partnersSameAddress: form.partnersSameAddress,
      sameAddress: form.partnersSameAddress,
      familyRole: form.familyRole,
      sameHousehold: form.sameHousehold,
      householdsInvolved: form.householdsInvolved,
      familyMembers: familyMembersPayload
    });
    confirmation.value = data?.confirmation || null;
    submitted.value = true;

  } catch (e) {
    submitError.value = e?.response?.data?.error?.message || e?.message || 'Unable to submit';
  } finally {
    submitting.value = false;
  }
}

async function applyCoGuardianInviteFromQuery() {
  const token = String(route.query.coGuardian || '').trim();
  if (!token) return;
  try {
    const { data } = await api.get(`/public/adaptive-intake/co-guardian/${encodeURIComponent(token)}`);
    const invite = data?.invite;
    if (!invite) return;
    phase.value = 'quick';
    selectedPathway.value = 'quick';
    form.whoFor = 'child';
    if (invite.contact) {
      if (invite.contact.firstName) form.respondent.firstName = invite.contact.firstName;
      if (invite.contact.lastName) form.respondent.lastName = invite.contact.lastName;
      if (invite.contact.email) form.respondent.email = invite.contact.email;
      if (invite.contact.phone) form.respondent.phone = invite.contact.phone;
    }
    const deps = Array.isArray(invite.dependents) ? invite.dependents : [];
    if (deps[0]?.firstName) form.client.firstName = deps[0].firstName;
    if (deps[1]?.firstName) {
      form.additionalDependent.enabled = true;
      form.additionalDependent.firstName = deps[1].firstName;
    }
  } catch {
    /* keep the normal join flow */
  }
}

onMounted(async () => {
  loading.value = true;
  loadError.value = '';
  try {
    if (!agencySlug.value) {
      loadError.value = 'Missing organization.';
      return;
    }
    const params = serviceType.value ? { serviceType: serviceType.value, ...(route.query.program === 'bridge' ? { program: 'bridge' } : {}) } : {};
    const { data } = await api.get(`/public/adaptive-intake/${agencySlug.value}`, {
      params: { ...params, includeProviderPreview: false },
      skipGlobalLoading: true
    });
    config.value = data;
    if (config.value?.copy) {
      config.value.copy = restoreJoinWelcomeCopy(config.value.copy, config.value.agency?.name);
      if (config.value.copy.layout) {
        config.value.copy.layout = mergeJoinLayout(config.value.copy.layout);
      }
      Object.assign(
        enrollmentSubjectsDraft,
        normalizeEnrollmentSubjects(config.value.copy.enrollmentSubjects)
      );
    }
    writeJoinLandingCache(agencySlug.value, joinCacheService(resolvedServiceType.value || serviceType.value || 'counseling'), data);
    providers.value = data?.providerPreview || [];

    if (isProviderEnrollment.value) {
      await loadProviderEnrollment();
      return;
    }
    await applyCoGuardianInviteFromQuery();

    const services = Array.isArray(data?.intakeServices) ? data.intakeServices : [];
    if (!isCoGuardianInvitee.value && services.length > 1 && !data?.activeService && !serviceType.value) {
      await router.replace(joinWelcomePath() || `/join/${encodeURIComponent(agencySlug.value)}/counseling`);
      return;
    }
    restoreQuickDraft();
    draftReady.value = true;
    if (services.length === 0) {
      loadError.value = 'No intake services are available right now.';
    }
  } catch (e) {
    loadError.value = e?.response?.data?.error?.message || (isProviderEnrollment.value ? e?.message : '') || 'Unable to load intake.';
  } finally {
    loading.value = false;
  }
});
</script>

<style scoped>
.provider-enrollment-entry{max-width:720px;margin:8vh auto;padding:32px;background:#fff;border:1px solid #d9e6df;border-radius:18px;color:#173e35;line-height:1.7}.provider-enrollment-entry button{display:block;width:100%;margin:12px 0;text-align:center}.provider-enrollment-entry>a{display:block;margin-top:24px;color:#176144}@media(max-width:760px){.provider-enrollment-entry{margin:20px;padding:22px}}

.ajl-boot {
  min-height: 100dvh;
  background-size: cover;
  background-position: center;
  background-color: #0f3d3a;
}
.ai-draft-notice { font-size: 0.85rem; margin: 0 0 1rem; }
.ai-clear-draft { background: none; border: none; text-decoration: underline; color: inherit; cursor: pointer; }
.ai-join-stage {
  width: 100%;
}
.ai-join-form {
  width: 100%;
}
.ai-join-header {
  max-width: 38rem;
  margin-bottom: 1.75rem;
}
.ai-join-header .ai-page-lead {
  margin-bottom: 0;
}
.ai-join-section {
  margin-top: 1.65rem;
}
.ai-join-section:first-of-type {
  margin-top: 0;
}
.ai-join-section-title {
  margin: 0 0 0.85rem;
  font-size: 0.92rem;
  font-weight: 700;
  color: var(--df-primary, #1b3d2f);
  letter-spacing: 0.01em;
}
.ai-join-grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 1rem 1.15rem;
  margin-bottom: 0.35rem;
}
.ai-span-2 { grid-column: span 2; }
.ai-span-3 { grid-column: span 3; }
.ai-span-4 { grid-column: span 4; }
.ai-span-5 { grid-column: span 5; }
.ai-span-6 { grid-column: span 6; }
.ai-span-12 { grid-column: span 12; }
.ai-join-panel :deep(.df-field),
.ai-join-panel :deep(.df-field--compact),
.ai-join-panel :deep(.df-field--xs),
.ai-join-panel :deep(.df-field--email) {
  max-width: none;
  width: 100%;
  margin-bottom: 0;
}
.ai-join-panel :deep(.df-field-label) {
  font-size: 0.84rem;
}
.ai-join-panel :deep(.df-input),
.ai-join-panel :deep(.df-select),
.ai-join-panel :deep(.df-textarea) {
  min-height: 3rem;
  border-radius: 11px;
  background: #fff;
  border-color: #d7e0db;
  padding: 0.7rem 0.9rem;
}
.ai-join-panel :deep(.df-email-domain-hints) {
  margin-top: 0.35rem;
  gap: 0.3rem;
}
.ai-join-panel :deep(.df-email-domain-hints-label) {
  font-size: 0.7rem;
  font-weight: 600;
  color: #64748b;
}
.ai-join-panel :deep(.df-email-domain-chip) {
  padding: 0.12rem 0.45rem;
  font-size: 0.68rem;
  font-weight: 600;
  border-radius: 999px;
  background: #fff;
  border: 1px solid #d5ddd8;
  color: #475569;
  box-shadow: none;
}
.ai-join-panel :deep(.df-email-domain-chip:hover:not(:disabled)) {
  background: #f8faf9;
  border-color: #b7c7be;
  color: var(--df-primary, #1b3d2f);
}
.ai-join-actions {
  margin-top: 0;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.ai-join-continue {
  min-width: 9rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
}
.ai-join-continue-arrow {
  font-size: 1.05em;
  line-height: 1;
}
.ai-join-devfill {
  position: relative;
  z-index: 50;
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.4rem;
  margin-bottom: 0.65rem;
  align-items: center;
}
.ai-join-choose-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.78rem;
  font-weight: 600;
  color: #334155;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #cbd5e1;
  border-radius: 999px;
  padding: 0.25rem 0.65rem;
}
.ai-join-subjects-edit {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem 0.7rem;
  font-size: 0.78rem;
  font-weight: 600;
  color: #334155;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  padding: 0.3rem 0.7rem;
}
.ai-join-subjects-label {
  font-weight: 700;
  color: #123c6d;
}
.ai-join-subject-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  cursor: pointer;
  user-select: none;
}
.ai-join-view-page {
  font-size: 0.78rem;
  font-weight: 700;
  color: #0f766e;
  text-decoration: none;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid #99f6e4;
  border-radius: 999px;
  padding: 0.25rem 0.7rem;
}
.ai-join-view-page:hover { text-decoration: underline; }
.ai-join-sidebar-editor {
  position: relative;
  z-index: 40;
  margin-bottom: 1rem;
  padding: 0.85rem 1rem;
  border: 1px dashed #94a3b8;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.95);
  display: grid;
  gap: 0.45rem;
}
.ai-join-sidebar-editor strong {
  font-size: 0.92rem;
}
.ai-join-sidebar-editor p {
  margin: 0;
  font-size: 0.82rem;
  color: #475569;
}
.ai-join-sidebar-editor label {
  display: grid;
  gap: 0.2rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #334155;
}
.ai-join-sidebar-editor input {
  font: inherit;
  font-weight: 500;
  padding: 0.35rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
}
.ai-join-sidebar-error {
  color: #b42318;
  font-size: 0.8rem;
}
.ai-join-sidebar-ok {
  color: #166534;
  font-size: 0.8rem;
}
.ai-join-devfill button {
  border: 1px dashed #94a3b8;
  background: #fff;
  border-radius: 999px;
  padding: 0.3rem 0.8rem;
  font-size: 0.75rem;
  font-weight: 700;
  color: #334155;
  cursor: pointer;
}
.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.75rem;
}
.ai-who-label {
  margin: 0 0 0.65rem;
  font-size: 0.78rem;
  font-weight: 700;
  color: #35584a;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.ai-who-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.85rem;
}
.ai-who-card {
  appearance: none;
  -webkit-appearance: none;
  display: flex;
  align-items: flex-start;
  gap: 0.7rem;
  text-align: left;
  width: 100%;
  min-height: 6.25rem;
  padding: 1rem 1.05rem;
  border-radius: 15px;
  border: 1px solid #d5ddd8;
  background: #fff;
  color: inherit;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.ai-who-card:hover {
  border-color: color-mix(in srgb, var(--df-primary, #1b3d2f) 35%, #d5ddd8);
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.05);
}
.ai-who-card--selected {
  background: color-mix(in srgb, var(--df-secondary, #2d6a4f) 12%, #fff);
  border-color: var(--df-primary, #1b3d2f);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--df-primary, #1b3d2f) 35%, transparent);
}
.ai-who-card-radio {
  width: 1.05rem;
  height: 1.05rem;
  margin-top: 0.15rem;
  flex-shrink: 0;
  border-radius: 999px;
  border: 1.5px solid #94a3b8;
  background: #fff;
  position: relative;
}
.ai-who-card--selected .ai-who-card-radio {
  border-color: var(--df-primary, #1b3d2f);
  background: var(--df-primary, #1b3d2f);
  box-shadow: inset 0 0 0 3px #fff;
}
.ai-who-card-copy {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  min-width: 0;
}
.ai-who-card-title {
  font-size: 0.98rem;
  font-weight: 700;
  color: var(--df-primary, #1b3d2f);
  line-height: 1.25;
}
.ai-who-card-desc {
  font-size: 0.8rem;
  color: #64748b;
  line-height: 1.4;
}
.ai-dependent-heading {
  margin: 0 0 0.65rem;
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--df-secondary, #2d6a4f);
}
.ai-join-last-with-action {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  min-width: 0;
}
.ai-same-as-me {
  display: inline-block;
  align-self: flex-end;
  margin: 0 0 0.25rem;
  border: 0;
  background: none;
  padding: 0;
  color: var(--df-primary, #1b3d2f);
  font-size: 0.78rem;
  font-weight: 700;
  text-decoration: underline;
  cursor: pointer;
}
.ai-add-dependent {
  margin-top: 1rem;
}
.ai-add-dependent p {
  margin: 0.4rem 0 0;
  font-size: 0.85rem;
  color: #64748b;
}
.ai-add-dependent-form {
  margin-top: 1rem;
  padding: 0.75rem 0.85rem;
  border: 1px solid #d7e3dc;
  border-radius: 12px;
}
.ai-add-dependent-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.45rem;
}
.ai-add-dependent-head h2 {
  margin: 0;
  font-size: 1.02rem;
}
.ai-add-dependent-remove {
  border: 0;
  background: none;
  color: #64748b;
  font-weight: 700;
  cursor: pointer;
}
.ai-join-form :deep(.ai-concern-chip.ai-pathway-card--selected) {
  background: color-mix(in srgb, var(--df-secondary, #2d6a4f) 14%, #fff);
  border-color: var(--df-primary, #1b3d2f);
  color: var(--df-primary, #1b3d2f);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--df-primary, #1b3d2f) 30%, transparent);
}
.ai-join-form :deep(.ai-concern-chip.ai-pathway-card--selected strong) {
  color: var(--df-primary, #1b3d2f);
}
.ai-review-ack {
  margin-top: 0.85rem;
  padding-top: 0.75rem;
  border-top: 1px solid #e5e7eb;
}
.ai-review-ack ul {
  margin: 0.4rem 0 0;
  padding-left: 1.15rem;
}
.ai-other-guardian {
  margin-top: 0.15rem;
  max-width: 42rem;
}
.ai-join-section--custody :deep(.ogi-title) {
  display: none;
}
.ai-join-section--custody :deep(.ogi-rights) {
  display: grid;
  gap: 0.45rem;
  font-size: 0.9rem;
  font-weight: 600;
  color: #1f2937;
}
.ai-join-section--custody :deep(.ogi-rights select),
.ai-join-section--custody :deep(.ogi input),
.ai-join-section--custody :deep(.ogi select) {
  width: 100%;
  max-width: 100%;
  min-height: 3rem;
  border-radius: 11px;
  border: 1px solid #d7e0db;
  background: #fff;
  padding: 0.7rem 0.9rem;
  font: inherit;
}
.ai-concern-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(11.5rem, 1fr));
  gap: 0.65rem;
  margin-bottom: 1rem;
}
.ai-concern-grid .ai-concern-chip {
  text-align: left;
  align-items: flex-start;
  justify-content: flex-start;
  padding: 0.7rem 0.8rem;
  min-height: 3.4rem;
}
.ai-concern-grid .ai-concern-chip strong {
  font-size: 0.84rem;
  line-height: 1.3;
  font-weight: 600;
}
@media (max-width: 900px) {
  .ai-who-grid {
    grid-template-columns: 1fr;
  }
  .ai-span-2,
  .ai-span-3,
  .ai-span-4,
  .ai-span-5,
  .ai-span-6 {
    grid-column: span 6;
  }
  .ai-span-12 {
    grid-column: span 12;
  }
}
@media (max-width: 640px) {
  .field-row {
    grid-template-columns: 1fr;
  }
  .ai-span-2,
  .ai-span-3,
  .ai-span-4,
  .ai-span-5,
  .ai-span-6,
  .ai-span-12 {
    grid-column: span 12;
  }
  .ai-join-actions {
    flex-direction: column-reverse;
  }
  .ai-join-actions .df-btn {
    width: 100%;
  }
  .ai-join-continue {
    min-width: 0;
  }
}
/* Consent step */
.ai-consent-box {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 12px;
  padding: 1.2rem 1.25rem;
  margin-bottom: 1.2rem;
}
.ai-consent-icon {
  font-size: 1.5rem;
  flex-shrink: 0;
  margin-top: 0.1rem;
}
.ai-consent-heading {
  font-size: 1rem;
  font-weight: 700;
  margin: 0 0 0.6rem;
}
.ai-consent-body p {
  margin: 0 0 0.65rem;
  font-size: 0.9rem;
  line-height: 1.6;
  color: #1a2f2a;
}
.ai-consent-footnote {
  font-size: 0.8rem !important;
  color: #4b5563 !important;
}
.ai-consent-check {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
  cursor: pointer;
  font-size: 0.9rem;
  font-weight: 500;
  color: #111827;
}
.ai-consent-check input[type="checkbox"] {
  width: 1.1rem;
  height: 1.1rem;
  margin-top: 0.15rem;
  accent-color: var(--primary, #2d6a4f);
  flex-shrink: 0;
  cursor: pointer;
}
</style>
