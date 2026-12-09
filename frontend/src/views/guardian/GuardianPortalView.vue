<template>
  <ClinicalWorkspaceFrame :enabled="clinicalGuardianContext" mode="clinical" :immersive="clinicalGuardianContext" hide-header>
  <FamilyPortalShell family-navigation :learning="learningOnlyPortalContext" :logo-is-symbol="!schoolWorkspaceActive && (auricWellPortalBrand || !!careAgencyMark)" :brand-name="loading ? 'Loading your portal…' : schoolWorkspaceActive ? 'SchoolCareBridge' : auricWellPortalBrand ? 'AuricWell' : careAgencyName || 'Your portal'" :brand-subtitle="ft(portalAccountLabel)" :test-environment="isQaPortal" :logo-url="loading ? '' : schoolWorkspaceActive ? '/assets/schoolcarebridge/wordmark.svg' : auricWellPortalBrand ? AURICWELL_MARK_URL : careAgencyMark || careAgencyLogo" :agency-name="!loading && familyAgencies.length === 1 ? careAgencyName : ''" :agency-logo="auricWellPortalBrand ? careAgencyMark || careAgencyLogo : ''" :primary-color="schoolWorkspaceActive ? '#176b50' : auricWellPortalBrand ? '#2467a7' : brandingStore.primaryColor" :title="ft(portalTitle)" :subtitle="ft(portalSubtitle)" :user-name="userName" :navigation="portalNavigation" :active="activePanel" :support-key="'help'" @navigate="navigatePortal">
    <template #header-tools>
      <label class="family-language">{{ familyLocale === 'es' ? 'Idioma' : 'Language' }}
        <select :value="familyLocale" @change="setFamilyLocale($event.target.value)"><option value="en">{{ ft("English") }}</option><option value="es">{{ ft("Español") }}</option></select>
      </label>
    </template>
    <template #context>
      <button v-if="hasSchoolAffiliations && selectedChildRecordAccess && selectedSchool" type="button" class="school-connection-link" @click="navigatePortal('schoolcarebridge')"><img src="/assets/schoolcarebridge/wordmark.svg" alt="SchoolCareBridge" />{{ selectedSchool.name }}</button>
      <PortalMessageAlert v-if="secondaryWidgetsReady && !isSuperadminPreview && authStore.user?.id" :key="authStore.user.id" :spanish="familyLocale==='es'" @open="navigatePortal('family_messages')" />
      <p v-if="activePanel==='family_messages'" class="family-message-context" role="status">{{ ft("All authorized family profiles · Choose a client and service in Messages below.") }}</p>
      <div v-else-if="allFamilyProfiles.length" class="family-context">
        <PortalContextPicker v-if="familyAgencies.length > 1 && !singlePersonChartTabs" :label="ft('Agency')" :model-value="currentAgencyId" :groups="agencyPickerGroups" @update:model-value="chooseAgency" />
        <PortalContextPicker v-if="familyMembers.length > 1" class="family-profile-picker" :label="ft('Viewing')" :model-value="`${currentAgencyId}:${selectedChildId}`" :groups="profilePickerGroups" :placeholder="ft('Choose a profile')" :hint="ft('Choose a family member and organization. Each service keeps its own information.')" @select="option => chooseFamilyProfile(option.clientId, null, option.agencyId)" />
        <div v-if="familyMembers.length===1" class="single-profile family-current-profile"><small>{{ ft('Viewing') }}</small><strong>{{ profileLabel(selectedChild) }}</strong></div>
        <ClientChartSwitcher v-if="selectedFamilyPerson?.charts.length > 1" family :charts="affiliationChoices(selectedFamilyPerson)" :current-id="selectedChildId" :label="`Agency affiliations for ${profileLabel(selectedFamilyPerson.person)}`" @select="chart => chooseFamilyProfile(chart.id,null,chart.agencyId)" />
        <PortalContextPicker v-if="selectedServices.length > 1" :label="ft(limitedServicePortal?'Past provider':'Service & team')" :model-value="selectedService?.id" :groups="servicePickerGroups" @update:model-value="chooseService" />
        <div v-else-if="selectedService" class="single-profile"><small>{{ ft(limitedServicePortal?"Past provider":"Service & team") }}</small><strong>{{ft(selectedService.label)}} · {{selectedService.provider_name || ft(selectedService.service_kind==='tutoring'?"Tutor being assigned":"Provider being assigned")}}</strong></div>
        <button class="more-family" type="button" @click="navigatePortal('family')">{{ ft(familyHomeLabel) }} <span>{{ familyMembers.length }}</span></button>
      </div>
    </template>
    <GuardianAppointmentResponsePrompt v-if="secondaryWidgetsReady && !loading && !isSuperadminPreview && !route.query.appointmentAction"
      :profiles="readableFamilyProfiles" @change-appointment="openAppointmentResponse" />
    <FamilyContactReferrals v-if="secondaryWidgetsReady && !loading && !isSuperadminPreview && authStore.user?.id" :show-empty="route.query.referrals === '1'" />
    <FamilyAgencyContacts v-if="!loading && !isSuperadminPreview && ['help','notifications','account'].includes(activePanel)" :profiles="allFamilyProfiles" @messages="agency => chooseFamilyProfile(agency.clientId, 'messages', agency.agencyId)" />
    <PlatformPreviewBanner
      v-if="isSuperadminPreview"
      :title="`Previewing ${currentAgencyName || 'tenant'} guardian portal`"
      subtitle="This platform preview keeps guardian-linked private data hidden while preserving the tenant portal shell."
    />
    <div v-if="error" class="error">{{ error }}</div>
    <div v-else-if="loading" class="loading">{{ ft("Loading your dashboard…") }}</div>

    <PastProvidersPanel @help="navigatePortal('help')" v-else-if="!isSuperadminPreview && activePanel==='past_providers' && selectedChildRecordAccess" :key="`past:${currentAgencyId}:${selectedChildId}`" :client-id="Number(selectedChildId)" />
    <EndedServicePortal v-else-if="limitedServicePortal && selectedChildRecordAccess" :key="`ended:${currentAgencyId}:${selectedChildId}:${selectedServiceId}`" :client-id="Number(selectedChildId)" :agency-id="Number(selectedChildAgencyId)" :user-id="authStore.user?.id" :service="selectedService" :access="selectedServiceAccess" :panel="activePanel" :learning="standardsLearningVisible" />
    <div v-else :key="`${currentAgencyId}:${selectedChildId}:${selectedServiceId}`" class="layout guardian-layout">
      <GuardianPendingEnrollment :learning-only="learningOnlyPortalContext" v-if="!isSuperadminPreview" :key="`pending:${selectedChildAgencyId}:${selectedChildId}`" :agency-id="selectedChildAgencyId || currentAgencyId" :client-id="selectedChildId" @state="pendingEnrollmentState = $event" />
      <p v-if="onboardingRequired && activePanel !== 'onboarding'" class="onboarding-prompt" role="status"><span class="onboarding-dot" aria-hidden="true"></span><span>{{ ft("Please complete onboarding for") }} <strong>{{ profileLabel(selectedChild) }}</strong> {{ ft("so your new portal is accurate.") }}</span><button type="button" @click="navigatePortal('onboarding')">{{ ft("Continue onboarding") }}</button></p>
      <PortalMigrationChecklist :profiles="readableFamilyProfiles" v-if="!isSuperadminPreview && selectedChildId && selectedChildRecordAccess" v-show="activePanel === 'onboarding'" :key="`${selectedChildAgencyId}:${selectedChildId}`" :agency-id="selectedChildAgencyId" :client-id="selectedChildId" :client-type="selectedChildClientType" :active="activePanel === 'onboarding'" @state="onMigrationState" @navigate="navigatePortal" @finished="navigatePortal('overview')" />
      <PortalPaymentTasks v-if="!isSuperadminPreview && selectedChildId && selectedChildRecordAccess && activePanel === 'updates'"
        :agency-id="selectedChildAgencyId" :client-id="selectedChildId" hide-empty />
      <ClientUpdateChecklist v-if="!isSuperadminPreview && selectedChildId && selectedChildRecordAccess && activePanel === 'updates'" :key="`updates:${selectedChildAgencyId}:${selectedChildId}`" :profiles="readableFamilyProfiles" :agency-id="selectedChildAgencyId" :client-id="selectedChildId" :client-type="selectedChildClientType" />
      <AuricWellPortalGuide v-if="!isSuperadminPreview && activePanel === 'help'" :agency-id="selectedChildAgencyId" :client-id="selectedChildId" :brand-name="auricWellPortalBrand ? 'AuricWell' : careAgencyName || 'Your portal'" :learning="standardsLearningVisible" @navigate="navigatePortal" />
      <ClientSupportAccounts v-if="!isSuperadminPreview && activePanel === 'assistance'" />
      <GuardianEnrollmentStart v-if="!isSuperadminPreview && activePanel === 'enroll'" :agency-id="currentAgencyId" :language="familyLocale" />
      <GuardianInvitations v-if="secondaryWidgetsReady && !isSuperadminPreview && activePanel === 'family'" :agency-id="selectedChildAgencyId || currentAgencyId" :language="familyLocale" />
      <FamilyNotificationChoices v-if="activePanel === 'notifications' && !isSuperadminPreview && selectedChildRecordAccess" :agency-id="selectedChildAgencyId" :client-id="selectedChildId" :profiles="readableFamilyProfiles" :learning="familyProfilesLearningOnly(readableFamilyProfiles)" />

      <div v-if="programs.length === 0 && children.length === 0 && !['account','messages','payment_methods','billing','assistance','enroll'].includes(activePanel)" class="empty-state">
        <p>{{ ft("No children or programs are linked to this guardian account yet.") }}</p>
        <p class="hint">{{ ft("Ask your organization to add you as a guardian on the child’s record.") }}</p>
      </div>

      <template v-else>
        <div v-if="restrictedRecordPanel" class="panel guardian-panel" role="status">
          <h2>{{ ft('Your profile is linked') }}</h2>
          <p>{{ pendingEnrollmentState.pending
            ? ft('Complete your own enrollment above to continue. The other guardian’s private answers remain hidden.')
            : ft('Detailed records are not available under your current access. Open Tasks & documents to review any pending enrollment, or contact the office about your access.') }}</p>
        </div>
        <div v-else-if="!standalonePanel" class="detail guardian-detail">
          <div class="panel guardian-panel">
            <section v-if="activePanel === 'family'" class="family-overview" aria-label="All family profiles">
              <GuardianSchoolReleaseNotice v-if="!isSuperadminPreview && schoolReleasePeople.length" :people="schoolReleasePeople" @open="openSchoolRelease" />
              <nav v-if="familyMembers.length > 1" class="family-roster" :aria-label="ft('Your family members')">
                <button v-for="group in familyMembers" type="button" :key="group.key" @click="chooseFamilyProfile(group.person.client_id)">{{ profileLabel(group.person) }}</button>
              </nav>
              <FamilyBillingShortcuts v-if="secondaryWidgetsReady && !isSuperadminPreview && portalNavigation.some(item => item.key === 'family_billing')"
                :agencies="billingAgencies" :profiles="allFamilyProfiles" :guardian-user-id="authStore.user?.id"
                @card-setup="openFamilyCardSetup" @billing-profile="openBillingProfile" />
              <FamilyPendingDocuments v-if="secondaryWidgetsReady && !isSuperadminPreview && documentProfileIds.length" :client-ids="documentProfileIds" />
              <FamilyDashboard :profiles="allFamilyProfiles" :preview="isSuperadminPreview" :navigation="portalNavigation" @navigate="navigatePortal" @profile="chooseFamilyProfile" /><h2>{{ familyMembers.length > 1 ? ft("Your family members") : ft("Your profile") }}</h2><p>{{ ft("Choose a profile to see their appointments, documents, and next steps.") }}</p>
              <div class="family-profile-grid"><template v-for="group in familyMembers" :key="group.key"><article v-for="person in [group.person]" :key="person.client_id" class="family-profile-card">
                <ClientChartSwitcher v-if="group.charts.length > 1" family :charts="affiliationChoices(group)" :current-id="person.client_id" :label="`Agency affiliations for ${profileLabel(person)}`" @select="chart => chooseFamilyProfile(chart.id,null,chart.agencyId)" />
                <div class="profile-logos"><img v-if="profileAgencyIcon(person)" :src="profileAgencyIcon(person)" :alt="person.agency_name"/><img v-if="profileSchool(person)?.logo" :src="profileSchool(person).logo" :alt="profileSchool(person).name"/></div><strong>{{ profileLabel(person) }}</strong><span>{{ displayOrganization(person.agency_name) }}<template v-if="profileSchool(person)"> · {{ profileSchool(person).name }}</template></span>
                <p v-if="!familyProfileHasRecordAccess(person)" role="status">{{ ft('Detailed records are restricted. Open Tasks & documents to review any pending enrollment, or ask the office about your access.') }}</p>
                <details><summary>{{ ft("Profile details") }}</summary><p>{{ ['learning','tutoring'].includes(person.client_type) ? ft("Tutoring") : ft("Counseling and care") }}</p><p v-if="person.organization_type === 'school'">{{ ft("School:") }} {{ person.organization_name }}</p><p>{{ person.relationship_type === 'self' ? ft("Your own client profile") : ft("Dependent linked to your account") }}</p></details>
                <div v-if="person.care_contexts?.length" class="family-service-links"><template v-for="context in person.care_contexts" :key="context.agency_id"><button v-for="service in context.services" :key="service.id" type="button" @click="chooseFamilyProfile(person.client_id,null,context.agency_id,service.id)">{{displayOrganization(context.agency_name)}} · {{ft(service.label)}}<small>{{service.provider_name || ft(service.service_kind==='tutoring'?"Tutor being assigned":"Provider being assigned")}}</small></button><button v-if="!context.services.length" @click="chooseFamilyProfile(person.client_id,null,context.agency_id)">{{displayOrganization(context.agency_name)}} →</button></template></div><button v-else type="button" @click="chooseFamilyProfile(person.client_id)">{{ ft("Open profile →") }}</button>
                <button v-if="profileSchool(person)" type="button" class="school-connection-link" @click="chooseFamilyProfile(person.client_id,'schoolcarebridge',person.agency_id)"><img src="/assets/schoolcarebridge/wordmark.svg" alt="SchoolCareBridge" />{{ profileSchool(person).name }} →</button>
              </article></template></div>
            </section>

            <GuardianSchoolCareBridge :time-zone="portalAgency?.timezone || 'America/Denver'" v-else-if="activePanel === 'schoolcarebridge' && hasSchoolAffiliations" :schools="schoolAffiliations.map(s=>({...s,name:displayOrganization(s.name)}))" :client-id="selectedChildId" v-model:school-id="selectedSchoolId" :client-name="childDisplayName(selectedChild)" @navigate="openAuricWellPanel" />
            <template v-else-if="activePanel === 'tutoring'">
              <GuardianTutoringDashboard :progress-allowed="selectedGuardianPermissions.canViewProgress!==false" @appointments="navigatePortal('appointments')" embedded
                :key="`${currentAgencyId}-${selectedChildId}-${selectedServiceId || 0}`"
                v-if="selectedChildId"
                :client-id="selectedChildId"
                :student-name="selectedChild ? childDisplayName(selectedChild) : 'your student'"
                :guardian-first-name="String(authStore.user?.first_name || authStore.user?.firstName || '').trim()"
                :organization-slug="guardianPathSlug"
              />
              <p v-else class="hint">{{ ft("Select a child to view their tutoring dashboard.") }}</p>
            </template>
            <template v-else-if="activePanel === 'overview'">
              <template v-if="selectedInlineEvent"><button class="btn btn-secondary" @click="selectedInlineEvent = null">{{ ft("Back to dashboard") }}</button><GuardianSkillBuildersEventView :event-id-prop="selectedInlineEvent.eventId" :program-event-mode="selectedInlineEvent.programMode" :inline="true" :hide-actions="true" /></template>
              <template v-else>
                <GuardianSchoolReleaseNotice v-if="!isSuperadminPreview && selectedSchoolRelease" :people="[selectedSchoolRelease]" @open="openSchoolRelease" />
                <FamilyPortalHome :documents-available="portalNavigation.some(item=>item.key==='documents')" :client-first-name="selectedFirstName" :agency-id="currentAgencyId" :client-id="selectedChildId" :show-plan="portalPlanAllowed" :learning="standardsLearningVisible" :preview="isSuperadminPreview" :events="programOverviewEvents" :programs="selectedPrograms.map(p=>({...p,name:displayOrganization(p.name)}))" @navigate="navigatePortal" @event="openInlineEventFromWorkspace" @program="openProgramWorkspace" />
              </template>
            </template>
            <template v-else-if="activePanel === 'plan'">
              <GuardianPlanProgressPanel v-if="portalPlanAllowed" :client-id="selectedChildId" :agency-id="selectedChildAgencyId" :client-type="selectedChildClientType" />
              <p v-else class="hint">{{ ft(learningOnlySelectedProfile ? 'Learning-plan access is not shared with this account. Contact your tutoring team to review permissions.' : 'Plan access is not available for this relationship. Contact your care team to review permissions.') }}</p>
            </template>
            <GuardianRecordsPanel v-else-if="activePanel === 'records'" :client-id="selectedChildId" :agency-id="selectedChildAgencyId" @help="navigatePortal('help')" @messages="navigatePortal('messages')" />
            <template v-else-if="activePanel === 'registrations'">
              <div class="panel-head">
                <div class="panel-title">{{ ft("Upcoming registrations") }}</div>
                <div class="panel-subtitle">{{ ft("Choose from programs available to your family.") }}</div>
              </div>
              <ProgramParticipation v-if="!isSuperadminPreview" guardian :client-id="Number(selectedChildId)" :agency-id="Number(selectedChildAgencyId)" :refresh-key="programHistoryRevision" />
              <div class="reg-catalog-head">
                <div>
                  <div class="reg-catalog-title">{{ ft("Open events and enrollments") }}</div>
                  <p class="reg-catalog-sub muted">
                    {{ ft("Tap") }} <strong>{{ ft("Register") }}</strong> {{ ft("to continue. If an event has a linked digital form, you will be routed directly to it.") }}
                  </p>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" :disabled="regCatalogLoading" @click="fetchRegistrationCatalog">
                  {{ regCatalogLoading ? ft("Loading…") : ft("Refresh") }}
                </button>
              </div>
              <p v-if="registrationNotice" role="status">{{ registrationNotice }}</p>
              <div v-if="regCatalogError" class="error" style="font-size: 13px;">{{ regCatalogError }}</div>
              <ul v-else-if="regCatalogItems.length" class="reg-catalog-list">
                <li v-for="item in regCatalogItems" :key="`panel-${item.kind}-${item.id}`" class="reg-catalog-row">
                  <div class="reg-catalog-meta">
                    <div class="reg-catalog-item-title">{{ item.title }}</div>
                    <div class="muted small">{{ registrationKindLabel(item.kind) }} · {{ formatRegistrationWhen(item) }}</div>
                    <div v-if="item.unitCents || item.priceCents" class="muted small">
                      <template v-if="item.priceMode==='per_session'">${{ (item.unitCents/100).toFixed(2) }} per session · {{ item.sessionCount }} scheduled</template>
                      <span v-if="item.priceCents"> ${{ (item.priceCents/100).toFixed(2) }} registration total</span>
                    </div>
                    <div v-if="item.medicaidEligible || item.cashEligible" class="muted small">
                      {{ registrationPayerLine(item) }}
                    </div>
                    <div v-if="item.linkedIntakeTitle && item.kind === 'company_event'" class="muted small">
                      {{ ft("Form:") }} {{ item.linkedIntakeTitle }}
                    </div>
                  </div>
                  <div class="reg-catalog-actions">
                    <button type="button" class="btn btn-primary btn-sm" :disabled="isSuperadminPreview" @click="openRegistrationEnroll(item)">{{ ft("Register") }}</button>
                  </div>
                </li>
              </ul>
              <p v-else-if="!regCatalogLoading" class="hint" style="margin: 0;">{{ standardsLearningVisible ? 'No tutoring programs are open for registration right now. Book a session or message your tutoring office.' : 'No programs are open for registration right now. Contact your team for the next options.' }} <button type="button" @click="navigatePortal('appointments')">{{ ft("View appointments") }}</button></p>
            </template>
            <template v-else-if="activePanel === 'appointments'"><p v-if="isSuperadminPreview">{{ ft("Appointment details are available in the signed-in guardian account.") }}</p><GuardianAppointmentsPanel @help="navigatePortal('help')" family-notifications @service-ended="serviceEnded" @notifications="navigatePortal('notifications')" v-else :client-id="selectedChildId" :agency-id="selectedChildAgencyId" /></template>
            <GuardianProgressRecords v-else-if="['checkins','evaluations'].includes(activePanel) && !isSuperadminPreview" :client-id="selectedChildId" :client-name="selectedFirstName" :kind="activePanel" :learning="standardsLearningVisible" @help="navigatePortal('help')"/>
            <template v-else-if="activePanel === 'documents'">
              <p v-if="isSuperadminPreview">{{ ft("Documents are available in the signed-in family account.") }}</p>
              <template v-else><GuardianSchoolReleaseForm v-if="profileSchool(selectedChild) && pendingEnrollmentState.loaded && !pendingEnrollmentState.pending" :client-id="selectedChildId" @completed="schoolReleaseVersion++" /><FamilyPendingDocuments :client-ids="[selectedChildId]" /><PortalSafetyPlans v-if="selectedChildId" :key="`safety:${selectedChildId}`" :client-id="selectedChildId" compact /><GuardianIntakeDocuments :key="`signed-documents:${selectedChildId}:${schoolReleaseVersion}`" :client-id="selectedChildId" :school="hasSchoolAffiliations" :learning="standardsLearningVisible" /><GuardianSharedFiles :client-id="selectedChildId" :learning="standardsLearningVisible" /><details class="account-documents"><summary>{{ ft("Other forms assigned to your account") }}</summary><DocumentsTab /></details></template>
            </template>

            <template v-else-if="activePanel === 'child'">
              <div class="panel-head">
                <div class="panel-title">{{ ft("Client details") }}</div>
                <div class="panel-subtitle">{{ ft("Review and update information for this profile.") }}</div>
              </div>
              <div v-if="!selectedChild" class="guardian-preview-surface">
                <p class="hint" style="margin: 0;">
                  {{ isSuperadminPreview
                    ? 'Platform preview does not include linked children. In production, pick a dependent to open notes, intake PDFs, and learning progress.'
                    : 'Select a child from the overview above to open this panel.' }}
                </p>
              </div>
              <div v-else-if="selectedChild" class="child-panel-content">
                <p v-if="selectedChild.no_view" role="status">{{ pendingEnrollmentState.pending ? 'Your children are linked. Complete your own enrollment above to continue. The other guardian’s private answers remain hidden.' : 'Your children are linked, but detailed records are not available under your current access. Contact your care team if this needs review.' }}</p>
                <GuardianClientDetails :show-school-fields="hasSchoolAffiliations || standardsLearningVisible" :learning-only="learningOnlySelectedProfile" v-if="!isSuperadminPreview && !selectedChild.guardian_portal_locked && !selectedChild.no_view" :client-id="Number(selectedChildId)" />
                <GuardianLearningInvitations v-if="!isSuperadminPreview && standardsLearningVisible && selectedChildRecordAccess" :key="`learning-invites:${selectedChildAgencyId}:${selectedChildId}`" :client-id="selectedChildId" :agency-id="selectedChildAgencyId" :client-name="selectedFirstName" />
                <GuardianCareAccess :learning-only="learningOnlySelectedProfile" v-if="!isSuperadminPreview && !selectedChild.guardian_portal_locked" :client-id="selectedChildId" :client-name="selectedFirstName" :user-id="authStore.user?.id" @messages="navigatePortal('messages')" @help="navigatePortal('help')" />
                <div v-if="selectedChild.guardian_portal_locked" class="locked-banner">
                  {{ ft("This client is 18 or older. Guardian-managed waivers, intake documents, and related guardian actions are not available for privacy and compliance.") }}
                </div>
                <div v-if="!clinicalGuardianContext && !standardsLearningVisible" class="child-details">
                  <div v-if="selectedChildFullName" class="row">
                    <div class="label">{{ ft("Name") }}</div>
                    <div class="value">{{ selectedChildFullName }}</div>
                  </div>
                  <div class="row">
                    <div class="label">{{ ft("Initials") }}</div>
                    <div class="value">{{ selectedChild.initials }}</div>
                  </div>
                  <div class="row">
                    <div class="label">{{ ft("Program") }}</div>
                    <div class="value">{{ selectedChild.organization_name }}</div>
                  </div>
                  <div class="row">
                    <div class="label">{{ ft("Relationship") }}</div>
                    <div class="value">{{ selectedChild.relationship_title || 'Guardian' }}</div>
                  </div>
                  <div class="row">
                    <div class="label">{{ ft("Status") }}</div>
                    <div class="value">{{ formatClientStatus(selectedChild.status) }}</div>
                  </div>
                  <div class="row">
                    <div class="label">{{ ft("Docs") }}</div>
                    <div class="value">{{ formatDocStatus(selectedChild.document_status) }}</div>
                  </div>
                </div>

                <div v-if="standardsLearningVisible" class="learning-progress-block">
                  <div class="learning-progress-head">
                    <h4 style="margin: 0;">{{ ft("Learning progress") }}</h4>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      :disabled="learningProgressLoading || !selectedChildId"
                      @click="loadSelectedChildLearningProgress"
                    >
                      {{ learningProgressLoading ? ft("Loading…") : ft("Refresh") }}
                    </button>
                  </div>
                  <p class="hint" style="margin: 6px 0 10px;">
                    {{ ft("Standards-aligned goals and trends for") }} {{ childDisplayName(selectedChild) }}.
                  </p>
                  <div v-if="learningProgressError" class="error" style="font-size: 13px;">{{ learningProgressError }}</div>
                  <div v-else-if="learningProgressLoading" class="hint">{{ ft("Loading learning progress…") }}</div>
                  <template v-else>
                    <div class="learning-progress-grid">
                      <div class="learning-progress-card">
                        <div class="learning-progress-card-title">{{ ft("Domain trends") }}</div>
                        <ul v-if="learningDomainRows.length" class="learning-progress-list">
                          <li v-for="row in learningDomainRows" :key="`d-${row.domain_id}`">
                            <strong>{{ row.domain_title || row.domain_code || `Domain ${row.domain_id}` }}</strong>
                            <span class="muted small">
                              · {{ Number(row.evidence_count || 0) }} {{ ft("data points") }}
                              <template v-if="row.avg_score != null"> {{ ft("· avg") }} {{ formatLearningScore(row.avg_score) }}</template>
                            </span>
                          </li>
                        </ul>
                        <p v-else class="hint" style="margin: 0;">{{ ft("No domain data yet.") }}</p>
                      </div>
                      <div class="learning-progress-card">
                        <div class="learning-progress-card-title">{{ ft("Active goals") }}</div>
                        <ul v-if="learningGoalRows.length" class="learning-progress-list">
                          <li v-for="g in learningGoalRows.slice(0, 5)" :key="`g-${g.id}`">
                            <strong>{{ g.skill_title || `Skill ${g.skill_id}` }}</strong>
                            <span class="muted small"> · {{ g.status }} {{ ft("· target") }} {{ formatLearningDate(g.target_date) }}</span>
                          </li>
                        </ul>
                        <p v-else class="hint" style="margin: 0;">{{ ft("No goals set yet.") }}</p>
                      </div>
                    </div>
                    <div class="learning-progress-card" style="margin-top: 10px;">
                      <div class="learning-progress-card-title">{{ ft("Recommended next skills") }}</div>
                      <ul v-if="learningRecommendationRows.length" class="learning-progress-list">
                        <li v-for="r in learningRecommendationRows.slice(0, 4)" :key="`r-${r.domain_id}-${r.skill_id}`">
                          <strong>{{ r.skill_title || `Skill ${r.skill_id}` }}</strong>
                          <span class="muted small">
                            · {{ r.domain_title || `Domain ${r.domain_id}` }}
                            · {{ r.recommended_difficulty_shift }}
                          </span>
                        </li>
                      </ul>
                      <p v-else class="hint" style="margin: 0;">{{ ft("No recommendations yet.") }}</p>
                    </div>

                    <GuardianClinicalBooking learning :client-id="Number(selectedChildId)" :agency-id="selectedChildAgencyId" :service-id="selectedServiceId" @booked="loadSelectedChildLearningProgress" />

                    <!-- Upcoming tutoring sessions -->
                    <div class="learning-progress-card upcoming-sessions-card" style="margin-top: 10px;">
                      <div class="learning-progress-card-title">
                        {{ ft("Upcoming tutoring sessions") }}
                        <span v-if="upcomingTutoringSessions.length" class="upcoming-count-badge">{{ upcomingTutoringSessions.length }}</span>
                      </div>
                      <ul v-if="upcomingTutoringSessions.length" class="learning-progress-list upcoming-list">
                        <li
                          v-for="session in upcomingTutoringSessions"
                          :key="`up-${session.id}`"
                          class="upcoming-session-row"
                        >
                          <div class="upcoming-session-info">
                            <strong>{{ session.subject_label ? `${session.subject_label} tutoring` : (session.title || 'Tutoring session') }}</strong>
                            <span v-if="session.provider_name" class="muted small"> · {{ session.provider_name }}</span>
                          </div>
                          <div class="upcoming-session-meta muted small">
                            {{ fmtUpcomingDate(session.starts_at) }}
                            <span v-if="session.delivery_context === 'in_person'"> {{ ft("· In-person") }}</span>
                            <span v-else> {{ ft("· Virtual") }}</span>
                          </div>
                          <button
                            v-if="session.session_url && session.delivery_context !== 'in_person'"
                            type="button"
                            class="btn btn-primary btn-sm upcoming-launch-btn"
                            @click="router.push(session.session_url)"
                          >
                            {{ ft("Join session") }}
                          </button>
                        </li>
                      </ul>
                      <p v-else class="hint" style="margin: 0;">
                        {{ ft("No upcoming sessions scheduled. Once a tutoring session is confirmed, it will appear here with a launch button.") }}
                      </p>
                    </div>

                    <div class="learning-progress-card" style="margin-top: 10px;">
                      <div class="learning-progress-card-title">{{ ft("Recent tutoring sessions") }}</div>
                      <p class="hint" style="margin: 0 0 10px;">
                        {{ ft("Session summaries, learning progress, practice activities, and materials shared by the tutor.") }}
                      </p>
                      <ul v-if="tutoringSummaries.length" class="learning-progress-list">
                        <li
                          v-for="summary in tutoringSummaries"
                          :key="`ts-${summary.sessionId}`"
                          style="display: flex; flex-direction: column; gap: 4px; padding: 8px 0; border-bottom: 1px solid rgba(0,0,0,0.06);"
                        >
                          <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px;">
                            <strong>{{ summary.title }}</strong>
                            <span class="muted small">{{ formatLearningDate(summary.date) }}</span>
                          </div>
                          <div class="muted small">{{ summary.summary }}</div>
                          <div
                            v-if="summary.standardsMastered.length || summary.standardsNeedingReview.length"
                            style="display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px;"
                          >
                            <span
                              v-for="(s, i) in summary.standardsMastered.slice(0, 3)"
                              :key="`m-${summary.sessionId}-${i}`"
                              class="tutoring-chip tutoring-chip-success"
                            >
                              {{ ft("Mastered:") }} {{ formatStandardChip(s) }}
                            </span>
                            <span
                              v-for="(s, i) in summary.standardsNeedingReview.slice(0, 3)"
                              :key="`r-${summary.sessionId}-${i}`"
                              class="tutoring-chip tutoring-chip-warn"
                            >
                              {{ ft("Review:") }} {{ formatStandardChip(s) }}
                            </span>
                          </div>
                          <div style="display: flex; gap: 8px; margin-top: 6px;">
                            <button type="button" class="btn btn-secondary btn-sm" @click="openTutoringSession(summary)">
                              {{ ft("Open session") }}
                            </button>
                            <button
                              type="button"
                              class="btn btn-secondary btn-sm"
                              :disabled="!summary.homeworkUrl"
                              @click="downloadBrandedHomework(summary)"
                            >
                              {{ summary.homeworkUrl ? 'Download homework' : 'Homework pending' }}
                            </button>
                          </div>
                        </li>
                      </ul>
                      <p v-else class="hint" style="margin: 0;">
                        {{ ft("No tutoring sessions yet. Once a session ends, AI summaries and branded homework will appear here.") }}
                      </p>
                    </div>

                    <div class="learning-progress-card" style="margin-top: 10px;">
                      <div class="learning-progress-card-title">{{ ft("Published progress reports") }}</div>
                      <ul v-if="losPublishedReports.length" class="learning-progress-list">
                        <li v-for="r in losPublishedReports" :key="`pr-${r.id}`" style="padding: 8px 0; border-bottom: 1px solid rgba(0,0,0,0.06);">
                          <div style="display: flex; justify-content: space-between; gap: 8px;">
                            <strong>{{ r.title }}</strong>
                            <span class="muted small">{{ formatLearningDate(r.publishedAt) }}</span>
                          </div>
                          <div class="muted small">{{ r.subjectLabel }} · {{ r.reportType }}</div>
                          <p v-if="r.previewText" class="hint" style="margin: 6px 0 0;">{{ r.previewText }}</p>
                        </li>
                      </ul>
                      <p v-else class="hint" style="margin: 0;">{{ ft("No published tutoring progress reports yet.") }}</p>
                    </div>

                    <div class="learning-progress-card" style="margin-top: 10px;">
                      <div class="learning-progress-card-title">{{ ft("Practice / homework") }}</div>
                      <ul v-if="losPractice.length" class="learning-progress-list">
                        <li v-for="a in losPractice" :key="`pa-${a.id}`" style="padding: 8px 0; border-bottom: 1px solid rgba(0,0,0,0.06);">
                          <div style="display: flex; justify-content: space-between; gap: 8px;">
                            <strong>{{ a.title }}</strong>
                            <span class="muted small">{{ a.status }}</span>
                          </div>
                          <div class="muted small">{{ a.subjectLabel }}</div>
                          <p v-if="a.instructions" class="hint" style="margin: 6px 0 0;">{{ a.instructions }}</p>
                          <ol v-if="a.items?.length" style="margin: 6px 0 0; padding-left: 1.2rem;">
                            <li v-for="(item, idx) in a.items.slice(0, 5)" :key="idx">{{ item.prompt || item }}</li>
                          </ol>
                        </li>
                      </ul>
                      <p v-else class="hint" style="margin: 0;">{{ ft("No practice assignments yet.") }}</p>
                    </div>

                    <div v-if="losParentUpdates.length" class="learning-progress-card" style="margin-top: 10px;">
                      <div class="learning-progress-card-title">{{ ft("After-session updates") }}</div>
                      <ul class="learning-progress-list">
                        <li v-for="u in losParentUpdates" :key="`pu-${u.id}`" style="padding: 8px 0; border-bottom: 1px solid rgba(0,0,0,0.06);">
                          <div style="display: flex; justify-content: space-between; gap: 8px;">
                            <strong>{{ u.subjectLabel }}</strong>
                            <span class="muted small">{{ formatLearningDate(u.at) }}</span>
                          </div>
                          <p class="hint" style="margin: 6px 0 0; white-space: pre-wrap;">{{ u.text }}</p>
                        </li>
                      </ul>
                    </div>
                  </template>
                </div>

                <GuardianPlanProgressPanel
                  :visible="standardsLearningVisible && planProgressVisible && portalPlanAllowed"
                  :client-id="selectedChildId"
                  :agency-id="selectedChildAgencyId"
                  :client-type="selectedChildClientType"
                />

                <div v-if="!clinicalGuardianContext && !standardsLearningVisible && !selectedChild.guardian_portal_locked" class="intake-docs-block">
                  <h4 style="margin: 20px 0 8px;">{{ ft("Intake documents") }}</h4>
                  <p class="hint" style="margin-bottom: 10px;">
                    {{ ft("PDFs you signed on a digital intake form for this child (when the submission is tied to your guardian account).") }}
                  </p>
                  <div v-if="intakeDocsLoading" class="hint">{{ ft("Loading…") }}</div>
                  <ul v-else-if="intakeSignedDocs.length" class="intake-docs-list">
                    <li v-for="d in intakeSignedDocs" :key="d.id" class="intake-docs-row">
                      <div>
                        <div class="intake-doc-title">{{ d.document_template_name || 'Document' }}</div>
                        <div class="muted small">{{ d.intake_link_title || 'Intake' }} · {{ formatIntakeSignedAt(d.signed_at) }}</div>
                      </div>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        :disabled="intakeDocOpeningId === d.id"
                        @click="openIntakeSignedDoc(d)"
                      >
                        {{ intakeDocOpeningId === d.id ? 'Opening…' : 'View' }}
                      </button>
                    </li>
                  </ul>
                  <p v-else class="hint">{{ ft("No intake-signed documents found for this child yet.") }}</p>
                </div>

                <div v-if="!clinicalGuardianContext && !standardsLearningVisible" class="guardian-checkin-hint">
                  <p class="hint" style="margin: 0; padding: 8px 10px; background: var(--bg-muted, #f0f4f8); border-radius: 6px;">
                    <strong>{{ ft("Program check-in:") }}</strong> {{ ft("Use the kiosk at the front desk when you drop off or pick up.") }}
                  </p>
                </div>
                <div v-if="!clinicalGuardianContext && !standardsLearningVisible" class="guardian-daily-notes">
                  <h4 style="margin: 16px 0 8px;">{{ ft("Daily Notes") }}</h4>
                  <p class="hint" style="margin-bottom: 10px;">{{ ft("Staff updates for") }} {{ selectedChild.initials }}.</p>
                  <div style="display: flex; gap: 12px; align-items: center; margin-bottom: 10px;">
                    <label>{{ ft("Date") }}</label>
                    <input v-model="guardianNoteDate" type="date" class="input" style="max-width: 160px;" @change="loadGuardianDailyNotes" />
                  </div>
                  <div v-if="guardianNotesLoading" class="hint">{{ ft("Loading…") }}</div>
                  <div v-else-if="guardianDailyNotes.length > 0" class="guardian-notes-list">
                    <div v-for="n in guardianDailyNotes" :key="n.id" class="guardian-note-item">
                      <span class="guardian-note-initials">[{{ n.author_initials || '?' }}]</span>
                      <span class="guardian-note-message">{{ n.message }}</span>
                      <span class="guardian-note-time">{{ formatNoteTime(n.created_at) }}</span>
                    </div>
                  </div>
                  <div v-else-if="guardianNoteDate" class="hint">{{ ft("No notes for this date.") }}</div>
                </div>
              </div>
              <div v-else class="hint">{{ ft("Select a child from the overview above.") }}</div>
            </template>

            <template v-else-if="['messages','family_messages'].includes(activePanel)">
              <SecureSessionCommentHistory v-if="!isSuperadminPreview" :client-id="activePanel === 'family_messages' ? null : selectedChildId" family />
              <GuardianMessagesPanel @context-change="context => {if(activePanel==='family_messages')familyMessageServiceKind=context?.serviceKind||'';}" :family-wide="activePanel==='family_messages'" :service-kind="activePanel==='family_messages'?'':selectedService?.service_kind" :learning="activePanel !== 'family_messages' && learningOnlySelectedProfile" v-if="!isSuperadminPreview" :key="activePanel === 'family_messages' ? `all:${authStore.user?.id}` : `${authStore.user?.id}:${selectedChildId}:${currentAgencyId}:${selectedServiceId || 0}`" :client-id="activePanel === 'family_messages' ? null : selectedChildId" :initial-thread-id="route.query.familyThreadId || route.query.threadId" :initial-message-id="route.query.familyMessageId || route.query.messageId" />
              <div v-else class="hint">{{ ft("Guardian messaging is hidden in platform preview.") }}</div>
            </template>

            <template v-else-if="activePanel === 'notification_history'">
              <template v-if="!isSuperadminPreview && selectedChildId">
                <GuardianInvitations :agency-id="selectedChildAgencyId || currentAgencyId" :client-id="selectedChildId" :language="familyLocale" />
                <p v-if="selectedChild?.no_view" role="status">{{ ft("Communication history is not available under your current access. Your own enrollment invitation is shown above.") }}</p>
                <ClientNotificationHistory v-else :client-id="selectedChildId" :language="familyLocale" guardian />
              </template>
            </template>
            <template v-else-if="activePanel === 'account'">
              <FamilyAccountSettings :agency-id="selectedChildAgencyId" :client-id="selectedChildId" @notifications="navigatePortal('notifications')" />
            </template>

            <FamilyPayments :card-agency-id="cardAgencyId" :billing-profile="billingProfile" @clear-profile="billingProfile=null" v-else-if="activePanel === 'family_billing' && !isSuperadminPreview" :agencies="billingAgencies" :profiles="allFamilyProfiles" :guardian-user-id="authStore.user?.id" />
            <template v-else-if="activePanel === 'billing'">
              <div v-if="isSuperadminPreview" class="guardian-preview-surface">
                <p class="hint" style="margin: 0;">
                  {{ ft("Guardians with a selected child see session charges, balances, and learning billing here when the program has billing enabled. This preview does not load ledger data.") }}
                </p>
              </div>
              <template v-else>
                <FamilyLedgerPanel :service-id="selectedServiceId" :learning-only="learningOnlySelectedProfile" :agency-id="selectedChildAgencyId" :client-id="selectedChildId" />
                <FamilyCostEstimates v-if="!learningOnlySelectedProfile" :agency-id="Number(selectedChildAgencyId)" :client-id="Number(selectedChildId)" />
                <HistoricalBillingRequest v-if="!learningOnlySelectedProfile" :learning-only="learningOnlySelectedProfile" :agency-id="selectedChildAgencyId" :client-id="selectedChildId" />
                <GuardianBillingTab v-if="learningBillingVisible" :agency-id="currentAgencyId" :client-id="selectedChildId" />
              </template>
            </template>

            <template v-else-if="activePanel === 'dependents'">
              <div class="panel-head">
                <div class="panel-title">{{ ft("Dependents") }}</div>
                <div class="panel-subtitle">{{ ft("Health, allergy, and emergency contact information for each child on your account.") }}</div>
              </div>
              <div v-if="isSuperadminPreview" class="guardian-preview-surface">
                <p class="hint" style="margin: 0;">
                  {{ ft("Dependent health and emergency contacts load here for real guardian accounts. Preview keeps this area empty so tenant PHI is not shown.") }}
                </p>
              </div>
              <GuardianDependentsTab
                v-else
                :agency-id="currentAgencyId"
                :guardian-user-id="authStore.user?.id"
                :client-id="selectedChildId"
              />
            </template>

            <template v-else-if="activePanel === 'payment_methods'">
              <div v-if="isSuperadminPreview" class="guardian-preview-surface">
                <p class="hint" style="margin: 0;">
                  {{ learningOnlySelectedProfile ? 'Saved payment methods appear here for authorized payers. Preview does not query payment records.' : 'Saved cards (processor tokens) and insurance profiles from enrollment appear here for guardians. Preview does not query payment or coverage records.' }}
                </p>
              </div>
              <p v-else-if="selectedChild?.no_view" role="status">{{ learningOnlySelectedProfile ? 'Your children are linked. Payment information is not available under your current access. Complete your own enrollment above, or contact your learning team.' : 'Your children are linked. Insurance and billing information is not available under your current access. Complete your own enrollment above, or contact your care team.' }}</p>
              <GuardianPaymentInsuranceTab
                v-else
                :learning-only="learningOnlySelectedProfile"
                :agency-id="selectedChildAgencyId"
                :guardian-user-id="authStore.user?.id"
                :client-id="selectedChildId"
              />
            </template>

            <template v-else-if="activePanel === 'contact'">
              <div class="panel-head">
                <div class="panel-title">{{ ft("Reminder contacts") }}</div>
                <div class="panel-subtitle">
                  {{ ft("Add people who should get appointment reminders for") }}
                  {{ selectedChild ? childDisplayName(selectedChild) : 'your child' }} {{ ft("without portal access.") }}
                </div>
              </div>
              <div v-if="isSuperadminPreview" class="guardian-preview-surface">
                <p class="hint" style="margin: 0;">
                  {{ ft("Contact management is available for real guardian accounts. Preview keeps this empty.") }}
                </p>
              </div>
              <ClientAffiliatedContactsPanel
                v-else-if="selectedChildId"
                mode="guardian"
                :client-id="selectedChildId"
                :client-initials="selectedChildInitials"
                title="Appointment reminder contacts"
              />
              <p v-else class="hint">{{ ft("Select a child to manage reminder contacts.") }}</p>
            </template>

            <template v-else>
              <div class="panel-head">
                <div class="panel-title">{{ ft("Choose a section") }}</div>
              </div>
              <p>{{ ft("Use the menu to open your appointments, documents, messages, or account settings.") }}</p><button type="button" @click="navigatePortal('family')">{{ ft("Family overview") }}</button>
            </template>
          </div>
        </div>
      </template>
      </div>

    <div v-if="registrationEnrollOpen" class="modal-overlay" @click.self="closeRegistrationEnroll">
      <div class="modal modal-wide">
        <div class="modal-header">
          <h3 style="margin:0;">{{ ft("Register") }}</h3>
          <button class="btn-close" type="button" @click="closeRegistrationEnroll">×</button>
        </div>
        <div class="modal-body">
          <p v-if="registrationEnrollTarget" class="muted" style="margin-top:0;">
            <strong>{{ registrationEnrollTarget.title }}</strong>
            · {{ registrationEnrollTarget ? registrationKindLabel(registrationEnrollTarget.kind) : '' }}
            <span v-if="registrationEnrollTarget.priceCents"> · ${{ (registrationEnrollTarget.priceCents/100).toFixed(2) }} per participant</span>
          </p>
          <a v-if="registrationEnrollTarget?.linkedIntakePublicKey" :href="buildPublicIntakeUrl(registrationEnrollTarget.linkedIntakePublicKey)">Complete the registration form for another participant</a>
          <div v-if="registrationEnrollError" class="error" style="font-size: 13px; margin-bottom: 10px;">{{ registrationEnrollError }}</div>
          <p v-if="!registrationEnrollDependents.length" class="hint">{{ ft("No eligible participants for this registration.") }}</p>
          <template v-else>
            <div class="form-group" style="margin-bottom: 12px;">
              <div class="lbl">{{ ft("Select participants") }}</div>
              <div v-for="d in registrationEnrollDependents" :key="d.clientId" class="reg-enroll-check">
                <label>
                  <input v-model="registrationEnrollSelected" type="checkbox" :value="d.clientId" />
                  {{ d.fullName || d.initials || `Client #${d.clientId}` }}
                </label>
                <label v-if="registrationEnrollSelected.includes(d.clientId) && registrationEnrollPayerType==='cash' && registrationEnrollTarget?.classCredits?.[d.clientId]?.length">
                  Payment <select v-model="registrationCredits[d.clientId]"><option :value="undefined">Pay registration fee</option>
                    <option v-for="credit in registrationEnrollTarget.classCredits[d.clientId]" :key="credit.id" :value="credit.id">{{ credit.name }} · use one class credit ({{ credit.remaining }} available)</option>
                  </select>
                </label>
              </div>
            </div>
            <div v-if="registrationPayerChoiceNeeded" class="form-group">
              <label class="lbl">{{ ft("Coverage / payer") }}</label>
              <select v-model="registrationEnrollPayerType" class="input">
                <option value="">{{ ft("Choose…") }}</option>
                <option v-if="registrationEnrollTarget?.medicaidEligible" value="medicaid">{{ ft("Medicaid") }}</option>
                <option v-if="registrationEnrollTarget?.cashEligible" value="cash">{{ ft("Cash / self-pay") }}</option>
              </select>
            </div>
          </template>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" type="button" @click="closeRegistrationEnroll">{{ ft("Cancel") }}</button>
          <button
            class="btn btn-primary"
            type="button"
            :disabled="registrationEnrollSaving || !registrationEnrollDependents.length || !registrationEnrollSelected.length || (registrationPayerChoiceNeeded && !registrationEnrollPayerType)"
            @click="submitRegistrationEnroll"
          >
            {{ registrationEnrollSaving ? 'Saving…' : 'Confirm' }}
          </button>
        </div>
      </div>
    </div>
    <template #footer><ServiceUseNotice v-if="!loading" :organization-slug="guardianPathSlug" :service-type="activePanel==='family_messages' ? (familyMessageServiceKind==='counseling'?'counseling':'tutoring') : learningOnlyPortalContext ? 'tutoring' : selectedService?.service_kind || ''" /></template>
  </FamilyPortalShell>

  </ClinicalWorkspaceFrame>
</template>

<script setup>
import {provide} from 'vue';
import { provideFamilyLocale } from '../../composables/useFamilyLocale';
import PortalSafetyPlans from '../../components/safetyPlans/PortalSafetyPlans.vue';
import GuardianSharedFiles from '../../components/guardian/GuardianSharedFiles.vue';
import GuardianProgressRecords from '../../components/guardian/GuardianProgressRecords.vue';
import EndedServicePortal from '../../components/guardian/EndedServicePortal.vue';
import PastProvidersPanel from '../../components/guardian/PastProvidersPanel.vue';
import {endedServiceAccess,LIMITED_SERVICE_PANELS} from '../../utils/servicePortalAccess';
import FamilyAgencyContacts from '../../components/guardian/FamilyAgencyContacts.vue';
import FamilyBillingShortcuts from '../../components/guardian/FamilyBillingShortcuts.vue';
import FamilyDashboard from '../../components/guardian/FamilyDashboard.vue';
import FamilyContactReferrals from '../../components/guardian/FamilyContactReferrals.vue';
import GuardianEnrollmentStart from '../../components/guardian/GuardianEnrollmentStart.vue';
import FamilyPayments from '../../components/guardian/FamilyPayments.vue';
import { resolveFamilyPortalOrganization, familyPortalClients, familyCareAgencies, familyProfileHasRecordAccess, familyProfilesLearningOnly, familyPeople } from '../../utils/familyPortalContext.js';
import { nluCompactMark } from '../../utils/tenantBrandAssets';
import { AURICWELL_MARK_URL } from '../../constants/auricwellBrand';
import GuardianSchoolCareBridge from '../../components/guardian/GuardianSchoolCareBridge.vue';
import GuardianSchoolReleaseForm from '../../components/guardian/GuardianSchoolReleaseForm.vue';
import GuardianSchoolReleaseNotice from '../../components/guardian/GuardianSchoolReleaseNotice.vue';
import { isClinicalClient } from '../../utils/clinicalWorkspace';
import ClinicalWorkspaceFrame from '../../components/clinicalWorkspace/ClinicalWorkspaceFrame.vue';
import { computed, defineAsyncComponent, onMounted, ref, watch, nextTick } from 'vue';
import FamilyPortalShell from '../../components/portal/FamilyPortalShell.vue';
import ServiceUseNotice from '../../components/legal/ServiceUseNotice.vue';
import PortalContextPicker from '../../components/portal/PortalContextPicker.vue';
import FamilyPortalHome from '../../components/portal/FamilyPortalHome.vue';
import {createPortalCareApi} from '../../composables/usePortalCareApi';
import { useBrandingStore } from '../../store/branding';
const brandingStore = useBrandingStore();
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { useGuardianStore } from '../../store/guardian';
import { useRoute, useRouter } from 'vue-router';
import api from '../../services/api';
import { buildPublicIntakeUrl } from '../../utils/publicIntakeUrl';
import GuardianIntakeDocuments from '../../components/guardian/GuardianIntakeDocuments.vue';
import GuardianPendingEnrollment from '../../components/guardian/GuardianPendingEnrollment.vue';
import GuardianLearningInvitations from '../../components/guardian/GuardianLearningInvitations.vue';
import GuardianAppointmentResponsePrompt from '../../components/guardian/GuardianAppointmentResponsePrompt.vue';
import GuardianProgramSelector from '../../components/GuardianProgramSelector.vue';
import PlatformPreviewBanner from '../../components/admin/PlatformPreviewBanner.vue';
import { tenantLegalProfiles } from '../../content/tenantLegalProfiles.js';
import PortalMigrationChecklist from '../../components/guardian/PortalMigrationChecklist.vue';
import PortalPaymentTasks from '../../components/portal/PortalPaymentTasks.vue';
import GuardianRecordsPanel from '../../components/guardian/GuardianRecordsPanel.vue';
import GuardianBillingTab from '../../components/guardian/GuardianBillingTab.vue';
import GuardianInvitations from '../../components/guardian/GuardianInvitations.vue';
import GuardianPaymentInsuranceTab from '../../components/guardian/GuardianPaymentInsuranceTab.vue';
import ClientChartSwitcher from '../../components/clients/ClientChartSwitcher.vue';
import FamilyLedgerPanel from '../../components/billing/FamilyLedgerPanel.vue';
import PortalMessageAlert from '../../components/guardian/PortalMessageAlert.vue';
import GuardianMessagesPanel from '../../components/guardian/GuardianMessagesPanel.vue';
import GuardianTutoringDashboard from '../../components/guardian/GuardianTutoringDashboard.vue';
import {normalizeTenantBrandKey} from '../../utils/tenantBrandAssets';
import { fetchGuardianLearningFeed } from '../../services/tutoringLearningOs';

// Lazy-load heavy secondary guardian portal panels so mobile cold entry stays fast.
const FamilyAccountSettings = defineAsyncComponent(() => import('../../components/guardian/FamilyAccountSettings.vue'));
const ProgramParticipation = defineAsyncComponent(() => import('../../components/ProgramParticipation.vue'));
const DocumentsTab = defineAsyncComponent(() => import('../../components/dashboard/DocumentsTab.vue'));
const FamilyPendingDocuments = defineAsyncComponent(() => import('../../components/guardian/FamilyPendingDocuments.vue'));
const GuardianClientDetails = defineAsyncComponent(() => import('../../components/guardian/GuardianClientDetails.vue'));
const GuardianCareAccess = defineAsyncComponent(() => import('../../components/guardian/GuardianCareAccess.vue'));
const GuardianAppointmentsPanel = defineAsyncComponent(() => import('../../components/guardian/GuardianAppointmentsPanel.vue'));
const ClinicalDisclosurePanel = defineAsyncComponent(() => import('../../components/billing/ClinicalDisclosurePanel.vue'));
const GuardianBillingNeeds = defineAsyncComponent(() => import('../../components/billing/GuardianBillingNeeds.vue'));
const FamilyNotificationChoices = defineAsyncComponent(() => import('../../components/guardian/FamilyNotificationChoices.vue'));
const ClientUpdateChecklist = defineAsyncComponent(() => import('../../components/guardian/ClientUpdateChecklist.vue'));
const AuricWellPortalGuide = defineAsyncComponent(() => import('../../components/guardian/AuricWellPortalGuide.vue'));
const FamilyCostEstimates = defineAsyncComponent(() => import('../../components/billing/FamilyCostEstimates.vue'));
const HistoricalBillingRequest = defineAsyncComponent(() => import('../../components/billing/HistoricalBillingRequest.vue'));
const ClientSupportAccounts = defineAsyncComponent(() => import('../../components/guardian/ClientSupportAccounts.vue'));
const GuardianDependentsTab = defineAsyncComponent(() => import('../../components/guardian/GuardianDependentsTab.vue'));
const GuardianPlanProgressPanel = defineAsyncComponent(() => import('../../components/guardian/GuardianPlanProgressPanel.vue'));
const GuardianSkillBuildersEventView = defineAsyncComponent(() => import('./GuardianSkillBuildersEventView.vue'));
const GuardianClinicalBooking = defineAsyncComponent(() => import('../../components/guardian/GuardianClinicalBooking.vue'));
const ClientNotificationHistory = defineAsyncComponent(() => import('../../components/conversa/ClientNotificationHistory.vue'));
const SecureSessionCommentHistory = defineAsyncComponent(() => import('../../components/session-comments/SecureSessionCommentHistory.vue'));
const ClientAffiliatedContactsPanel = defineAsyncComponent(() => import('../../components/client/ClientAffiliatedContactsPanel.vue'));

const authStore = useAuthStore();
const agencyStore = useAgencyStore();
// The verified family context is independent of employee/default membership refreshes.
const selectedPortalAgency = ref(null);
const portalAgency = computed(() => selectedPortalAgency.value || agencyStore.currentAgency);
const guardianStore = useGuardianStore();
const route = useRoute();
const router = useRouter();
const isSuperadminPreview = computed(() => {
  return String(authStore.user?.role || '').trim().toLowerCase() === 'super_admin' &&
    String(route.query?.previewMode || '').trim().toLowerCase() === 'superadmin';
});
const previewAgencyId = computed(() => {
  return Number(route.query?.previewAgencyId || portalAgency.value?.id || 0) || null;
});
const previewParams = computed(() => {
  if (!isSuperadminPreview.value) return {};
  return {
    previewMode: 'superadmin',
    ...(previewAgencyId.value ? { previewAgencyId: previewAgencyId.value } : {})
  };
});

const loading = ref(true);
const error = ref('');
const overview = ref({ children: [], programs: [] });

const sbEvents = ref([]);
const sbLoading = ref(false);
const sbError = ref('');
const showPastSbEvents = ref(false);

const genEvents = ref([]);
const genLoading = ref(false);
const genError = ref('');

const regCatalogItems = ref([]);
const regCatalogLoading = ref(false);
const regCatalogError = ref('');
const registrationNotice = ref('');
const programHistoryRevision = ref(0);
const registrationCredits = ref({});
const registrationEnrollOpen = ref(false);
const registrationEnrollTarget = ref(null);
const registrationEnrollDependents = ref([]);
const registrationEnrollSelected = ref([]);
const registrationEnrollPayerType = ref('');
const registrationEnrollSaving = ref(false);
const registrationEnrollError = ref('');

const activePanel = ref(['past_providers','records','enroll','assistance','checkins','evaluations','overview','family','family_billing','family_messages','onboarding','updates','help','schoolcarebridge','tutoring','registrations','history','appointments','documents','child','billing','payment_methods','messages','account','dependents','contact','plan','notifications','notification_history'].includes(route.query.panel) ? route.query.panel : 'family');
const pendingEnrollmentState = ref({ loaded: false, pending: false });
const selectedChildId = computed({
  get: () => guardianStore.selectedChildId,
  set: (v) => guardianStore.setSelectedChild(v)
});
const standalonePanel = computed(() => ['onboarding','updates','help','assistance','enroll','notifications'].includes(activePanel.value));
const isQaPortal = computed(() => authStore.user?.automationActor?.kind === 'qa_automation' || /(?:^|-)qa(?:-|$)/i.test(portalAgency.value?.slug || ''));
const selectedInlineEvent = ref(null); // { eventId:number, programMode:boolean } | null

const formatDocStatus = (s) => {
  const m = { NONE: 'None', UPLOADED: 'Uploaded', PACKET: 'Packet', APPROVED: 'Approved', REJECTED: 'Rejected' };
  return m[s] || s || '-';
};

const formatClientStatus = (s) => {
  const m = {
    PENDING_REVIEW: 'Pending',
    ACTIVE: 'Current',
    ON_HOLD: 'Waitlist',
    DECLINED: 'Declined',
    ARCHIVED: 'Archived',
    PACKET: 'Packet',
    SCREENER: 'Screener',
    RETURNING: 'Returning'
  };
  return m[s] || s || '-';
};

const formatOrgType = (t) => {
  const k = String(t || '').toLowerCase();
  if (!k) return 'Org';
  if (k === 'school') return 'School';
  if (k === 'program') return 'Program';
  if (k === 'learning') return 'Learning';
  return k;
};

const programs = computed(() => Array.isArray(overview.value?.programs) ? overview.value.programs : []);
const allFamilyProfiles = computed(() => {
  const linked = Array.isArray(overview.value?.children) ? [...overview.value.children] : [];
  if (overview.value?.me && !linked.some(c => Number(c.client_id) === Number(overview.value.me.client_id))) linked.unshift(overview.value.me);
  return linked;
});
const readableFamilyProfiles = computed(() => allFamilyProfiles.value.filter(familyProfileHasRecordAccess));
const documentProfileIds = computed(() => readableFamilyProfiles.value.filter(profile => {
  const permissions = familyPermissions(profile);
  return permissions.canViewDocs !== false && !permissions.billingOnly;
}).map(profile => profile.client_id));
const familyMembers = computed(() => familyPeople(allFamilyProfiles.value, selectedChildId.value));
const children = computed(() => familyPortalClients(allFamilyProfiles.value, portalAgency.value));
const affiliationChoices = group => group.charts.map(chart => ({ id: chart.client_id, agencyId: chart.agency_id, agencyName: chart.agency_name, agencySlug: chart.agency_slug, logo_url: chart.agency_logo_url }));
const selectedFamilyPerson = computed(() => familyMembers.value.find(group => group.charts.some(chart => Number(chart.client_id) === Number(selectedChildId.value))));
const singlePersonChartTabs = computed(() => familyMembers.value.length === 1 && familyMembers.value[0].charts.length > 1 && familyAgencies.value.every(agency => familyMembers.value[0].charts.some(chart => Number(chart.agency_id) === Number(agency.id))));
watch(children, (list) => {
  if (!list.some(c => Number(c.client_id) === Number(selectedChildId.value))) selectedChildId.value = Number(list[0]?.client_id || 0) || null;
});
const currentAgencyId = computed(() => Number(portalAgency.value?.id || 0) || null);
const dashboardAgencyId = computed(() => previewAgencyId.value || currentAgencyId.value || null);
const totalEnrolledEventCount = computed(() => sbUpcomingGrouped.value.length + genCurrentEvents.value.length);
const pendingDocumentCount = computed(() => {
  return (children.value || []).filter((child) => String(child?.document_status || '').toUpperCase() !== 'APPROVED').length;
});
const registrationPreviewItems = computed(() => (regCatalogItems.value || []).slice(0, 3));
const learningBillingVisible = computed(() => {
  const orgType = String(portalAgency.value?.organization_type || '').toLowerCase();
  if (orgType !== 'learning') return false;
  const flags = portalAgency.value?.feature_flags || portalAgency.value?.featureFlags || {};
  return Boolean(flags?.learningProgramBillingEnabled === true);
});

const parseFeatureFlags = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
};

const selectedServiceId=ref(Number(route.query.serviceId)||null);
const familyMessageServiceKind=ref('');
const rememberedServiceByProfile=new Map();
const selectedServices=computed(()=>children.value.find(c=>Number(c.client_id)===Number(selectedChildId.value))?.services||[]);
function defaultFamilyService(services) {
 return services.find(s => Number(s.provider_user_id) > 0 && Number(s.is_active ?? 1) === 1) || services[0] || null;
}
const selectedService=computed(()=>selectedServices.value.find(s=>Number(s.id)===Number(selectedServiceId.value))||defaultFamilyService(selectedServices.value));
// The saved active child can differ from a deep link's child while overview
// loads. Normalize only after that context is settled, keeping the URL service.
watch([selectedServices,loading,()=>route.query.serviceId],([services,isLoading,requested])=>{
  if(isLoading)return;
  const fromUrl=services.find(service=>Number(service.id)===Number(requested));
  if(fromUrl)selectedServiceId.value=Number(fromUrl.id);
  else if(!services.some(service=>Number(service.id)===Number(selectedServiceId.value)))selectedServiceId.value=Number(defaultFamilyService(services)?.id)||null;
});
const portalCareContext=computed(()=>({clientId:selectedChildId.value,agencyId:currentAgencyId.value,serviceId:selectedService.value?.id,serviceKind:selectedService.value?.service_kind}));
provide('portalCareContext',portalCareContext);
const clientApi=createPortalCareApi(api,portalCareContext);
const standardsLearningVisible = computed(() => {
  const selected = selectedChild.value;
  if (selected?.client_type) return ['learning','tutoring'].includes(String(selected.client_type).toLowerCase());
  const orgType = String(portalAgency.value?.organization_type || '').toLowerCase();
  const flags = parseFeatureFlags(portalAgency.value?.feature_flags || portalAgency.value?.featureFlags);
  return orgType === 'learning' || flags.standardsLearningEnabled === true;
});

const selectedChild = computed(() => {
  const id = Number(selectedChildId.value);
  if (!id) return null;
  const child=(children.value || []).find((c) => Number(c?.client_id) === id);
  return child?{...child,client_type:selectedService.value?({tutoring:'learning',counseling:'clinical'}[selectedService.value.service_kind]||selectedService.value.service_kind):child.client_type}:null;
});

const selectedServiceAccess=computed(()=>endedServiceAccess(selectedChild.value,selectedService.value));
const limitedServicePortal=computed(()=>!isSuperadminPreview.value&&selectedServiceAccess.value.limited);
watch([limitedServicePortal,activePanel],()=>{if(limitedServicePortal.value&&!LIMITED_SERVICE_PANELS.includes(activePanel.value))activePanel.value='overview';});
const selectedChildRecordAccess = computed(() => familyProfileHasRecordAccess(selectedChild.value));
const restrictedRecordPanel = computed(() => !isSuperadminPreview.value && selectedChild.value?.no_view
  && ['overview','tutoring','schoolcarebridge','plan','appointments','documents','child','checkins','evaluations',
    'billing','payment_methods','dependents','contact','updates','onboarding','notifications'].includes(activePanel.value));

const { ft, locale: familyLocale, setLocale: setFamilyLocale } = provideFamilyLocale({
  userId: computed(() => authStore.user?.id),
  requestedLocale: computed(() => route.query.lang),
  enrollmentLocale: computed(() => selectedChild.value?.portal_language || allFamilyProfiles.value[0]?.portal_language)
});

const selectedChildAgencyId = computed(() => {
  const fromChild = Number(selectedChild.value?.agency_id || 0);
  if (fromChild) return fromChild;
  return Number(portalAgency.value?.id || 0) || null;
});

const schoolAffiliations = computed(() => {
  const profile = allFamilyProfiles.value.find(person => Number(person.client_id) === Number(selectedChildId.value));
  if (!familyProfileHasRecordAccess(profile)) return [];
  return selectedChild.value?.school_affiliations || [];
});
const hasSchoolAffiliations = computed(() => schoolAffiliations.value.length > 0);
const selectedSchoolId = ref(null);
const selectedSchool = computed(() => schoolAffiliations.value.find(s => Number(s.organization_id) === Number(selectedSchoolId.value)) || schoolAffiliations.value[0] || null);
const schoolWorkspaceLabel = computed(() => selectedSchool.value ? `${displayOrganization(selectedSchool.value.name)}${selectedSchool.value.status === 'former' ? ' · Former school' : ''}` : '');
const careAgencyName = computed(() => selectedChild.value?.agency_name || tenantAgencyName.value || currentAgencyName.value);
const clinicalGuardianContext = computed(() => !!selectedChild.value && !standardsLearningVisible.value && (isClinicalClient(selectedChild.value) || hasSchoolAffiliations.value || (!selectedChild.value.client_type && ['agency','clinical'].includes(selectedChild.value.organization_type))));
const auricWellPortalBrand=computed(()=>clinicalGuardianContext.value&&normalizeTenantBrandKey(portalAgency.value?.slug||selectedChild.value?.agency_slug)!=='nlu');
const learningOnlySelectedProfile = computed(() => selectedService.value
  ? selectedService.value.service_kind === 'tutoring'
  : familyProfilesLearningOnly(selectedChild.value ? [selectedChild.value] : allFamilyProfiles.value));
const learningOnlyPortalContext = computed(() => ['family','family_billing','family_messages','account','assistance','enroll'].includes(activePanel.value) ? familyProfilesLearningOnly(allFamilyProfiles.value) : learningOnlySelectedProfile.value);
const guardianWorkspaceMode = ref('clinical');
const schoolWorkspaceActive = computed(() => activePanel.value === 'schoolcarebridge' && hasSchoolAffiliations.value && selectedChildRecordAccess.value);
function openAuricWellPanel(panel) { navigatePortal(panel); }
watch(selectedChildId, () => { pendingEnrollmentState.value = { loaded: false, pending: false }; selectedSchoolId.value = null; migrationState.value = null; });

const selectedChildClientType = computed(() => {
  const explicit = String(selectedChild.value?.client_type || '').toLowerCase();
  if (explicit) return explicit;
  const orgType = String(
    selectedChild.value?.organization_type || portalAgency.value?.organization_type || ''
  ).toLowerCase();
  if (orgType === 'learning' || orgType === 'clinical') return orgType;
  return '';
});

const planProgressVisible = computed(() => {
  if (!selectedChildId.value) return false;
  const t = selectedChildClientType.value;
  const orgType = String(
    selectedChild.value?.organization_type || portalAgency.value?.organization_type || ''
  ).toLowerCase();
  return t === 'learning' || t === 'clinical' || orgType === 'learning' || orgType === 'clinical';
});

const selectedChildFullName = computed(() => {
  const n = String(selectedChild.value?.full_name || '').trim();
  return n || '';
});

const currentAgencyName = computed(() => String(portalAgency.value?.name || '').trim() || '');

const currentProgramRow = computed(() => {
  const id = Number(portalAgency.value?.id || 0);
  return (programs.value || []).find((p) => Number(p?.id) === id) || null;
});

const programLogoUrl = computed(() => {
  const fromStore = String(portalAgency.value?.logo_url || portalAgency.value?.logoUrl || '').trim();
  if (fromStore) return fromStore;
  return String(currentProgramRow.value?.logo_url || '').trim() || null;
});

const tenantAgencyName = computed(() => String(currentProgramRow.value?.billing_agency_name || '').trim());

const tenantAgencyLogoUrl = computed(() => String(currentProgramRow.value?.billing_agency_logo_url || '').trim() || null);

function initialsFromLabel(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const a = parts[0][0] || '';
  const b = parts[parts.length - 1][0] || '';
  return `${a}${b}`.toUpperCase() || '?';
}

const tenantAgencyInitials = computed(() => initialsFromLabel(tenantAgencyName.value) || 'A');

const programAgencyInitials = computed(() => initialsFromLabel(currentAgencyName.value) || 'P');

const dualBranding = computed(() => {
  const progId = Number(portalAgency.value?.id || 0);
  const billId = Number(currentProgramRow.value?.billing_agency_id || 0);
  return Boolean(progId && billId && billId !== progId);
});

const familyAgencies = computed(() => familyCareAgencies(allFamilyProfiles.value).map(a=>({...([...(agencyStore.userAgencies||[]),...programs.value].find(m=>Number(m.id)===a.id)||{}),...a})));
const billingAgencies = computed(() => {
  const agencies = new Map(familyAgencies.value.map(agency => [Number(agency.id),agency]));
  for (const org of programs.value) {
    const id = Number(org.billing_agency_id || (['agency','learning'].includes(org.organization_type) && org.id));
    if (id && !agencies.has(id)) agencies.set(id,{id,name:org.billing_agency_name || org.name});
  }
  return [...agencies.values()];
});
const agencyPickerGroups = computed(() => [{ options: familyAgencies.value.map(agency => ({ value: agency.id, label: agency.name })) }]);
const profilePickerGroups = computed(() => familyAgencies.value.map(agency => ({
  label: agency.name,
  options: familyPortalClients(allFamilyProfiles.value, agency).map(profile => ({
    value: `${agency.id}:${profile.client_id}`,
    clientId: profile.client_id,
    agencyId: agency.id,
    label: profileLabel(profile),
    initials: initialsFromLabel(childDisplayName(profile).split(' — ')[0]),
    description: profile.relationship_type === 'self' ? ft('Your profile') : profileSchool(profile)?.name || ft('Family member')
  }))
})).filter(group => group.options.length));
const servicePickerGroups = computed(() => [
 {label:ft('Current services & providers'),past:false},{label:ft('Past providers'),past:true}
].map(group=>({label:group.label,options:selectedServices.value.filter(service=>(Number(service.is_active)===0)===group.past).map(service=>({value:service.id,label:ft(service.label),description:`${service.provider_name||ft('Provider being assigned')} · ${ft(service.status_label||(Number(service.is_active)===0?'Discontinued services':'Active services'))}`}))})).filter(group=>group.options.length));
function profileAgencyLogo(profile) { return profile?.agency_logo_url || tenantLegalProfiles[profile?.agency_slug]?.logo || ''; }
const profileAgencyIcon = profile => nluCompactMark(profile?.agency_slug, profile?.agency_name) || profileAgencyLogo(profile);
const portalAccountLabel = computed(() => !allFamilyProfiles.value.length || allFamilyProfiles.value.some(p => p.relationship_type !== 'self') ? 'Family portal' : familyProfilesLearningOnly(allFamilyProfiles.value) ? 'Learning portal' : 'Wellness portal');
const familyHomeLabel = computed(() => portalAccountLabel.value === 'Family portal' ? 'My family / dashboard' : 'My dashboard');
const selectedFirstName = computed(() => String(selectedChild.value?.full_name || '').split(' — ')[0].trim().split(/\s+/)[0] || 'Client');
const selectedPrograms = computed(() => programs.value.filter(p => [Number(selectedChild.value?.agency_id),Number(selectedChild.value?.organization_id)].includes(Number(p.id))));
function displayOrganization(name) {return isQaPortal.value?String(name||'').replace(/\s*[—-]\s*DEMO$/i,''):name;}
function profileSchool(person) {
  if (!familyProfileHasRecordAccess(person)) return null;
  const school = person?.school_affiliations?.find(item => item.status === 'current');
  return school ? {name:displayOrganization(school.name), logo:school.logo_url} : null;
}
const schoolReleasePeople = computed(() => allFamilyProfiles.value.filter(person => familyProfileHasRecordAccess(person) && profileSchool(person)).map(person => ({ clientId: person.client_id, childName: childDisplayName(person), schoolName: profileSchool(person)?.name || '' })));
const selectedSchoolRelease = computed(() => schoolReleasePeople.value.find(person => Number(person.clientId) === Number(selectedChildId.value)) || null);
function openSchoolRelease(clientId) {
  if (Number(selectedChildId.value) !== Number(clientId)) return chooseFamilyProfile(clientId, 'documents');
  navigatePortal('documents');
}
const careAgencyMark = computed(() => nluCompactMark(
  selectedChild.value ? selectedChild.value.agency_slug : portalAgency.value?.slug, careAgencyName.value
));
const careAgencyLogo = computed(() => profileAgencyLogo(selectedChild.value) || programLogoUrl.value || tenantAgencyLogoUrl.value || '');
function profileLabel(profile) { return profile ? `${childDisplayName(profile)}${profile.relationship_type === 'self' ? ' (you)' : ''}` : 'Choose a profile'; }
async function chooseFamilyProfile(id, panel = null, agencyId = null, serviceId = null, queryOverrides = {}) {
  const profile = allFamilyProfiles.value.find(p => Number(p.client_id) === Number(id));
  const contexts=profile?.care_contexts?.length?profile.care_contexts:(profile?[{...profile,services:profile.services||[]}]:[]);
  const aid=agencyId||(contexts.some(c=>Number(c.agency_id)===currentAgencyId.value)?currentAgencyId.value:profile?.agency_id);
  const agency = profile && familyAgencies.value.find(a => Number(a.id) === Number(aid));
  if (!profile || !agency?.slug) return;
  if(selectedChildId.value&&selectedServiceId.value)rememberedServiceByProfile.set(`${currentAgencyId.value}:${selectedChildId.value}`,selectedServiceId.value);
  selectedPortalAgency.value = agency; agencyStore.setCurrentAgency(agency); selectedChildId.value = Number(profile.client_id);
  const remembered=rememberedServiceByProfile.get(`${aid}:${profile.client_id}`);
  const wanted=Number(serviceId)||remembered;
  const services=contexts.find(c=>Number(c.agency_id)===Number(aid))?.services||[];
  const service=services.find(s=>Number(s.id)===Number(wanted))||defaultFamilyService(services);selectedServiceId.value=Number(service?.id)||null;
  if(selectedServiceId.value)rememberedServiceByProfile.set(`${aid}:${profile.client_id}`,selectedServiceId.value);
  activePanel.value = familyPermissions(profile).billingOnly ? 'billing' : panel || ((service?service.service_kind==='tutoring':['learning','tutoring'].includes(profile.client_type)) ? 'tutoring' : 'overview');
  await router.replace({path:`/${encodeURIComponent(agency.slug)}/guardian`,query:{portal:agency.slug,clientId:profile.client_id,serviceId:selectedServiceId.value||undefined,panel:activePanel.value,...queryOverrides}});
  scrollPortalTop();
}
function openAppointmentResponse(appointment, action) {
  return chooseFamilyProfile(appointment.clientId, 'appointments', appointment.agencyId, null,
    { appointmentId:appointment.id, appointmentAction:action });
}
function chooseAgency(id) {
  const profiles=familyPortalClients(allFamilyProfiles.value,{id,organization_type:'agency'});
  const profile=profiles.find(p=>Number(p.client_id)===Number(selectedChildId.value))||profiles[0];
  if(profile)return chooseFamilyProfile(profile.client_id,null,Number(id));
}
function chooseService(id){return chooseFamilyProfile(selectedChildId.value,null,currentAgencyId.value,Number(id));}
const migrationState = ref(null);
const onboardingRequired = computed(() => migrationState.value?.enrolled && migrationState.value.items?.some(item => !item.complete && !item.waiting));
function onMigrationState(data) {
  migrationState.value = data;
}
async function scrollPortalTop() { await nextTick(); const main = document.getElementById('family-portal-content'); main?.scrollIntoView?.({block:'start',behavior:'instant'}); main?.focus?.({preventScroll:true}); }

const dashboardTabs = computed(() => {
  const preview = isSuperadminPreview.value;
  const pm = (normal, shell) => (preview ? shell : normal);

  const tabs = [];
  if (standardsLearningVisible.value) {
    tabs.push({
      key: 'tutoring',
      label: 'Dashboard',
      meta: pm('Tutoring progress & practice', 'Tutoring dashboard')
    });
  }
  tabs.push(
    { key: 'overview', label: standardsLearningVisible.value ? 'Profile overview' : 'Dashboard', meta: pm('Home base', 'Preview shell') },
    { key: 'registrations', label: 'Registrations', meta: upcomingRegistrationRailSubtitle.value },
    { key: 'documents', label: 'Documents', meta: pm('Forms and signatures', 'Where forms live') },
    { key:'past_providers',label:learningOnlySelectedProfile.value?'Past tutors':'Past providers',meta:'Previous provider assignments and returning to services' },
    { key: 'appointments', label: 'Appointments', meta: pm('Schedule and change requests', 'Appointments') },
    { key:'notification_history',label:'Communication history',meta:'Emails, texts, invitations and reminders' }
  );
  if (hasSchoolAffiliations.value) tabs.push({ key:'schoolcarebridge', label:schoolWorkspaceLabel.value || 'School', meta:schoolWorkspaceLabel.value });
  if (selectedChild.value) {
    tabs.push({
      key: 'child',
      label: standardsLearningVisible.value ? 'My Student' : 'Child details',
      meta: childDisplayName(selectedChild.value)
    });
  } else if (preview) {
    tabs.push({ key: 'child', label: 'Child details', meta: 'Hidden in preview' });
  }
  {
    tabs.push({
      key: 'billing',
      label: 'Billing',
      meta: pm('Payers, payments and coverage', 'Billing shell')
    });
  }
  tabs.push(
    { key: 'messages', label: 'Secure messages', meta: pm('Provider chat', 'Messaging shell') },

    {
      key: 'payment_methods',
      label: learningOnlySelectedProfile.value ? 'Payments' : 'Payment & insurance',
      meta: learningOnlySelectedProfile.value ? pm('Saved payment methods', 'Payment methods (live data)') : pm('Cards and coverage', 'Cards & coverage (live data)')
    },
    { key: 'notifications', label: 'Notification setup', meta: pm('Reminders and text enrollment', 'Notification setup') },
    { key: 'account', label: 'Settings', meta: pm('Profile and security', 'Profile and security shell') }
  );
  return tabs;
});

const portalGrants = ref([]);
function familyPermissions(profile) {
  try {
    const value = profile?.permissions_json;
    return (typeof value === 'string' ? JSON.parse(value) : value) || {};
  } catch {
    return {canViewDocs:false, canSignDocs:false, learningOnly:true};
  }
}
const selectedGuardianPermissions = computed(() => familyPermissions(selectedChild.value));
const restrictedLearningGuardian=computed(()=>selectedGuardianPermissions.value.learningOnly===true);
let portalGrantRequest = 0;
const billingOnlyAccess = computed(() => selectedGuardianPermissions.value.billingOnly === true);
const portalPlanAllowed = computed(() => !billingOnlyAccess.value && !isSuperadminPreview.value && !!selectedChildId.value && (!standardsLearningVisible.value || selectedGuardianPermissions.value.canViewProgress!==false) && (!restrictedLearningGuardian.value || selectedGuardianPermissions.value.canViewProgress===true) && (standardsLearningVisible.value || selectedChild.value?.relationship_type === 'self' || portalGrants.value.some(g => Number(g.clientId) === Number(selectedChildId.value) && Number(g.guardianUserId) === Number(authStore.user?.id) && g.scopes?.includes('treatment_plan'))));
const portalNavigation = computed(() => {
  if(limitedServicePortal.value)return [{key:'overview',label:'Service status',icon:'dashboard'},{key:'past_providers',label:learningOnlySelectedProfile.value?'Past tutors':'Past providers',icon:'team'},{key:'history',label:'Session history',icon:'sessions'},{key:'billing',label:'Invoices & receipts',icon:'billing'},{key:'payment_methods',label:'Payment methods & authorizations',icon:'shield'},{key:'documents',label:'Signed copies',icon:'documents'},{key:'records',label:'Request my records',icon:'documents'},{key:'account',label:'Account settings',icon:'account'},{key:'help',label:'Billing & records help',icon:'support'},{key:'signout',label:'Sign out',icon:'account'}].map(item=>({...item,label:ft(item.label),group:ft('Limited service portal')}));
  const icons = {overview:'dashboard',tutoring:'dashboard',registrations:'sessions',documents:'tasks',child:'child',dependents:'child',billing:'billing',payment_methods:'shield',account:'account',messages:'messages',notifications:'tasks',notification_history:'messages'};
  const labels = {overview:'Dashboard',documents:'Tasks & documents',billing:'Invoices & receipts',payment_methods:learningOnlySelectedProfile.value?'Payments':'Insurance & payments',child:selectedChild.value ? learningOnlySelectedProfile.value ? `${selectedFirstName.value}’s tutoring info` : `${selectedFirstName.value} · ${familyLocale.value === 'es' ? 'información' : 'information'}` : 'Client information'};
  const items = dashboardTabs.value.filter(t => !(standardsLearningVisible.value && t.key === 'overview')).map(t => ({...t,label:labels[t.key] || t.label,icon:icons[t.key]}));
  if(!isSuperadminPreview.value && selectedChildId.value && items.some(item=>item.key==='documents'))items.push({key:'updates',label:'Selected updates',icon:'tasks'});
  if (!learningOnlySelectedProfile.value) items.push({key:'checkins',label:'Check-ins & trends',icon:'plan'},{key:'evaluations',label:'Evaluations',icon:'documents'});
  if (portalPlanAllowed.value) items.splice(3,0,{key:'plan',label:ft(standardsLearningVisible.value?'{name}’s learning plan':'{name}’s care plan',{name:selectedFirstName.value}),icon:'plan'});

  if(onboardingRequired.value) items.unshift({key:'onboarding',label:'Complete onboarding',icon:'tasks'});
  items.unshift({key:'family',label:allFamilyProfiles.value.every(p=>p.relationship_type==='self')?'My overview':'Family overview',icon:'dashboard'},{key:'family_billing',label:'Balances & payments',icon:'billing'},{key:'family_messages',label:'All secure messages',icon:'messages'});
  if(allFamilyProfiles.value.some(p=>p.relationship_type !== 'self'))items.push({key:'assistance',label:'Accounts I help with',icon:'account'});
  if (!isSuperadminPreview.value) items.push({key:'enroll',label:familyLocale.value === 'es' ? 'Inscribir a un hijo o a mí' : 'Enroll in services',icon:'sessions'});
  if (!learningOnlySelectedProfile.value) items.push({key:'records',label:'Request my records',icon:'documents'});
  items.push({key:'help',label:'Portal help & feedback',icon:'support'});
  items.push({key:'contact',label:'Reminder contacts',icon:'support'},{key:'signout',label:'Sign out',icon:'account'});
  const accountKeys=['assistance','family','family_billing','family_messages','notifications','account','records','help','enroll'];
  const ordered=[...items.filter(i=>accountKeys.includes(i.key)),...items.filter(i=>!accountKeys.includes(i.key)&&i.key!=='signout'),...items.filter(i=>i.key==='signout')];
  const available=ordered.filter(i=>(!billingOnlyAccess.value || ['family','family_billing','billing','payment_methods','notifications','account','help','signout'].includes(i.key)) && (!learningOnlySelectedProfile.value || i.key !== 'assistance')
    && !(restrictedLearningGuardian.value && ['billing','payment_methods','family_billing'].includes(i.key))
    && !(selectedGuardianPermissions.value.canViewDocs===false && i.key==='documents'));
  return available.map(i=>({...i,secondary:['overview','registrations','past_providers','notification_history','billing','updates','checkins','evaluations','assistance','enroll','contact','messages','payment_methods','notifications'].includes(i.key),label:ft(i.label),group:i.key==='signout'?ft('Account'):accountKeys.includes(i.key)?ft('Family & account'):`${ft('Viewing')} ${selectedFirstName.value}`}));
});
const activityAreas = new Set(['family','overview','appointments','documents','plan','notifications','notification_history',
  'messages','family_messages','account','billing','family_billing','payment_methods','onboarding','updates','help','tutoring','checkins','records']);
watch([activePanel, loading], ([area, isLoading], previous) => {
  if (!isLoading && !isSuperadminPreview.value && activityAreas.has(area) && (area !== previous?.[0] || previous?.[1])) {
    void api.post('/guardian-portal/activity', {area}, {skipGlobalLoading:true}).catch(() => {});
  }
}, {flush:'post'});
watch(billingOnlyAccess,limited=>{if(limited&&!['family','family_billing','billing','payment_methods','notifications','account','help'].includes(activePanel.value))activePanel.value='billing';});
const portalTitle = computed(() => limitedServicePortal.value ? ft(selectedServiceAccess.value.statusLabel) : activePanel.value === 'onboarding' ? 'Welcome to your new portal' : activePanel.value === 'family' ? familyHomeLabel.value : ['overview','tutoring'].includes(activePanel.value) ? `${familyLocale.value === 'es' ? 'Bienvenido' : 'Welcome'}${(authStore.user?.first_name || authStore.user?.firstName) ? ', ' + (authStore.user.first_name || authStore.user.firstName) : ''}!` : portalNavigation.value.find(t => t.key === activePanel.value)?.label || 'Your portal');
const portalSubtitle = computed(() => limitedServicePortal.value ? 'Billing, receipts, records, and account support remain available.' : ['overview','tutoring'].includes(activePanel.value) ? (familyLocale.value === 'es' ? `El proceso de ${standardsLearningVisible.value ? 'aprendizaje' : 'atención'} de ${selectedFirstName.value}, sus citas y próximos pasos.` : `${selectedFirstName.value}’s ${standardsLearningVisible.value ? 'learning' : 'care'} journey, appointments, and next steps.`) : ({schoolcarebridge:'Your school, service day, provider, and release of information.',billing:'Your assigned balances, payment plans, and downloadable receipts.',payment_methods:learningOnlySelectedProfile.value?'Manage your saved payment methods.':'Manage your private insurance coverage and payment methods.',plan:'Review the goals and progress shared with your account.',documents:'Complete forms, review documents, and stay up to date.',family_messages:'Choose a family member and service from the conversations you are authorized to use.',messages:learningOnlySelectedProfile.value?'A shared conversation with authorized guardians and your learning team.':'A shared conversation with authorized guardians and your care team.'}[activePanel.value] || 'Manage the information shared with your account.'));
const cardAgencyId = ref(null), billingProfile = ref(null);
function openBillingProfile(profile) {
  if (!portalNavigation.value.some(item => item.key === 'family_billing') || isSuperadminPreview.value) return;
  navigatePortal('family_billing');
  billingProfile.value = {agencyId:profile.agencyId,clientId:profile.clientId};
}
function openFamilyCardSetup(agencyId) {
  if (!portalNavigation.value.some(item => item.key === 'family_billing') || isSuperadminPreview.value) return;
  navigatePortal('family_billing');
  cardAgencyId.value = agencyId;
}
function clearBillingEntry() { cardAgencyId.value = null; billingProfile.value = null; }
watch([currentAgencyId, selectedChildId, selectedServiceId, () => authStore.user?.id],clearBillingEntry);
watch(activePanel, panel => { if (panel !== 'family_billing') clearBillingEntry(); });
function navigatePortal(key) {
  if(limitedServicePortal.value&&!LIMITED_SERVICE_PANELS.includes(key))return;
  if (key === 'signout') { authStore.logout(); return; }
  if (key === 'dependents') key = 'family';
  if (billingOnlyAccess.value && !['family','family_billing','billing','payment_methods','notifications','account','help','signout'].includes(key)) return;
  if (key === 'records') { activePanel.value = key; router.replace({query:{...route.query,clientId:selectedChildId.value,panel:key}}); scrollPortalTop(); return; }
  if (!['onboarding','updates','overview'].includes(key) && !portalNavigation.value.some(item => item.key === key)) return;
  if (key === 'waivers') { router.push(guardianWaiversLink.value); return; }
  if (key === 'overview' && standardsLearningVisible.value && !limitedServicePortal.value) key = 'tutoring';
  activePanel.value = key; selectedInlineEvent.value = null;
  const query={...route.query,panel:key};
  if(key==='family_messages'){delete query.clientId;delete query.serviceId;}else{query.clientId=selectedChildId.value;query.serviceId=selectedServiceId.value||undefined;}
  router.replace({query}); scrollPortalTop();
}
watch(()=>[route.query.panel,route.query.clientId,route.query.serviceId],([panel,clientId,serviceId])=>{if(panel==='family_messages'&&(clientId||serviceId)){const query={...route.query};delete query.clientId;delete query.serviceId;void router.replace({query});}},{immediate:true});
watch(() => route.query.panel, key => { if ((!limitedServicePortal.value||LIMITED_SERVICE_PANELS.includes(key))&&(['onboarding','updates','family','help','overview'].includes(key) || portalNavigation.value.some(item => item.key === key))) { activePanel.value=key; } });
let lastGrantsAgencyId = null;
watch(() => [currentAgencyId.value, isSuperadminPreview.value], async ([aid, preview]) => {
  if (!aid || preview) {
    lastGrantsAgencyId = null;
    portalGrants.value = [];
    return;
  }
  if (lastGrantsAgencyId === Number(aid) && portalGrants.value.length > 0) return;
  const request = ++portalGrantRequest;
  portalGrants.value = [];
  try {
    const { data } = await api.get('/family-billing/clinical-access', { params: { agencyId: aid }, skipGlobalLoading: true });
    if (request === portalGrantRequest) {
      lastGrantsAgencyId = Number(aid);
      portalGrants.value = data.grants || [];
    }
  } catch { /* Clinical panels stay hidden until access is confirmed. */ }
}, { immediate: true });

const registrationPayerChoiceNeeded = computed(() => {
  const t = registrationEnrollTarget.value;
  if (!t) return false;
  return !!(t.medicaidEligible && t.cashEligible);
});

const docStatusTone = (status) => {
  const normalized = String(status || '').trim().toUpperCase();
  if (normalized === 'APPROVED') return 'tone-good';
  if (normalized === 'REJECTED') return 'tone-bad';
  if (!normalized || normalized === 'NONE') return 'tone-muted';
  return 'tone-warn';
};

const userName = computed(() => {
  const u = authStore.user || {};
  const n = `${String(u.first_name || u.firstName || '').trim()} ${String(u.last_name || u.lastName || '').trim()}`.trim();
  return n || '—';
});

const userEmail = computed(() => String(authStore.user?.email || '').trim() || '—');

const changePasswordTo = computed(() => {
  const slug = String(route.params.organizationSlug || '').trim();
  return slug ? `/${slug}/change-password` : '/change-password';
});

/** Slug for guardian-prefixed routes (URL or first program). */
const guardianPathSlug = computed(() => {
  const p = String(route.params.organizationSlug || '').trim();
  if (p) return p;
  const list = programs.value || [];
  const cur = list.find((x) => Number(x?.id) === Number(portalAgency.value?.id));
  const pick = cur || list[0];
  return String(pick?.slug || pick?.portal_url || '').trim() || '';
});

const guardianWaiversLink = computed(() => {
  const slug = guardianPathSlug.value;
  if (slug) return `/${slug}/guardian/waivers`;
  return '/guardian/waivers';
});

const highlightEventId = computed(() => {
  const n = Number(route.query.highlight || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
});

function formatEnrolledAt(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { dateStyle: 'medium' });
  } catch {
    return '';
  }
}

function isRecentlyEnrolledGroup(g) {
  if (!g?.enrolledAt) return false;
  const t = new Date(g.enrolledAt).getTime();
  if (!Number.isFinite(t)) return false;
  return Date.now() - t < 48 * 60 * 60 * 1000;
}

function sbCardShouldPulse(g) {
  if (highlightEventId.value && highlightEventId.value === g.companyEventId) return true;
  return isRecentlyEnrolledGroup(g);
}

const sbGrouped = computed(() => {
  const map = new Map();
  for (const e of sbEvents.value || []) {
    const id = Number(e.companyEventId);
    if (!id) continue;
    if (!map.has(id)) {
      map.set(id, {
        companyEventId: id,
        agencyId: Number(e.agencyId),
        title: e.title,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        schoolName: e.schoolName,
        schoolSlug: e.schoolSlug,
        enrolledAt: e.enrolledAt || null,
        children: []
      });
    } else {
      const row = map.get(id);
      const next = e.enrolledAt ? new Date(e.enrolledAt).getTime() : 0;
      const cur = row.enrolledAt ? new Date(row.enrolledAt).getTime() : 0;
      if (Number.isFinite(next) && (!Number.isFinite(cur) || next > cur)) {
        row.enrolledAt = e.enrolledAt;
      }
    }
    map.get(id).children.push({ clientId: e.clientId, initials: e.clientInitials });
  }
  return [...map.values()].sort((a, b) => {
    const tb = new Date(b.endsAt || b.startsAt || 0).getTime();
    const ta = new Date(a.endsAt || a.startsAt || 0).getTime();
    return tb - ta;
  });
});

function sbEndMs(g) {
  const t = g?.endsAt ? new Date(g.endsAt).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

const sbUpcomingGrouped = computed(() => {
  const now = Date.now();
  return sbGrouped.value.filter((g) => !sbEndMs(g) || sbEndMs(g) >= now);
});

const sbPastGrouped = computed(() => {
  const now = Date.now();
  return sbGrouped.value.filter((g) => sbEndMs(g) > 0 && sbEndMs(g) < now);
});

function genEndMs(g) {
  const t = g?.endsAt ? new Date(g.endsAt).getTime() : NaN;
  return Number.isFinite(t) ? t : 0;
}

const genCurrentEvents = computed(() => {
  const now = Date.now();
  return (genEvents.value || []).filter((g) => {
    const t = genEndMs(g);
    return !t || t >= now;
  });
});

function formatSbCardWhen(g) {
  const a = g?.startsAt ? new Date(g.startsAt) : null;
  const b = g?.endsAt ? new Date(g.endsAt) : null;
  if (a && Number.isFinite(a.getTime())) {
    try {
      const opt = { dateStyle: 'medium' };
      const end = b && Number.isFinite(b.getTime()) ? b.toLocaleDateString(undefined, opt) : '';
      return end ? `${a.toLocaleDateString(undefined, opt)} – ${end}` : a.toLocaleDateString(undefined, opt);
    } catch {
      return '';
    }
  }
  return '';
}

function childDisplayName(c) {
  const n = String(c?.full_name || '').trim();
  if (n) return n;
  if (c?.initials) return `Child (${c.initials})`;
  return 'Child';
}

const selectedChildInitials = computed(() => {
  const c = selectedChild.value;
  if (!c) return '';
  if (c.initials) return String(c.initials).toUpperCase();
  const name = String(c.full_name || '').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase();
});

function programChildrenLine(p) {
  const parts = (p?.children || []).map((c) => {
    const n = String(c?.full_name || '').trim();
    return n || String(c?.initials || '').trim();
  }).filter(Boolean);
  return parts.length ? `Child: ${parts.join(', ')}` : '';
}

function childLabels(g) {
  const byId = new Map((children.value || []).map((c) => [Number(c.client_id), c]));
  const parts = (g.children || []).map((ch) => {
    const row = byId.get(Number(ch.clientId));
    if (row) return childDisplayName(row);
    return String(ch.initials || `#${ch.clientId}`).trim();
  }).filter(Boolean);
  return parts.length ? parts.join(', ') : 'Your child';
}

function registrationKindLabel(kind) {
  const k = String(kind || '');
  if (k === 'company_event') return 'Skill Builders event';
  if (k === 'learning_class') return 'Learning class';
  return k || 'Offering';
}

function formatRegistrationWhen(item) {
  const a = item?.startsAt ? new Date(item.startsAt) : null;
  const b = item?.endsAt ? new Date(item.endsAt) : null;
  if (a && Number.isFinite(a.getTime())) {
    try {
      const opt = { dateStyle: 'medium' };
      const end = b && Number.isFinite(b.getTime()) ? b.toLocaleDateString(undefined, opt) : '';
      return end ? `${a.toLocaleDateString(undefined, opt)} – ${end}` : a.toLocaleDateString(undefined, opt);
    } catch {
      return '';
    }
  }
  return '';
}

function registrationPayerLine(item) {
  const bits = [];
  if (item?.medicaidEligible) bits.push('Medicaid');
  if (item?.cashEligible) bits.push('Cash / self-pay');
  return bits.length ? `Enrollment: ${bits.join(' · ')}` : '';
}

async function openLearningClassWorkspace(item) {
  const classId = Number(item?.id || 0);
  if (!classId) return;
  try {
    const resp = await api.get(`/learning-class-sessions/classes/${classId}/join-resolve`, { skipGlobalLoading: true });
    const joinPath = String(resp.data?.joinPath || '').trim();
    const sessionId = Number(resp.data?.preferredSessionId || 0);
    if (joinPath) {
      if (sessionId > 0) {
        router.push(`${joinPath}?sessionId=${sessionId}`);
      } else {
        router.push(joinPath);
      }
      return;
    }
  } catch {
    // fallback to local slug resolution
  }
  const slug =
    String(route.params.organizationSlug || '').trim().toLowerCase() ||
    String(portalAgency.value?.slug || portalAgency.value?.portal_url || '').trim().toLowerCase();
  router.push(slug ? `/${slug}/learning/classes/${classId}` : `/learning/classes/${classId}`);
}

const panelTitle = computed(() => {
  if (activePanel.value === 'overview') return 'Family overview';
  if (activePanel.value === 'billing') return 'Billing';
  if (activePanel.value === 'messages') return 'Secure messages';
  if (activePanel.value === 'notifications') return 'Notifications';
  if (activePanel.value === 'policy') return 'Policy & Procedures';
  return 'Your portal';
});

const currentProgramSummary = computed(() => {
  const programName = String(portalAgency.value?.name || '').trim() || 'Selected program';
  return `Open cards below to view active enrolled events for ${programName}.`;
});

const upcomingRegistrationCount = computed(() => (regCatalogItems.value || []).length);
const upcomingRegistrationRailSubtitle = computed(() => {
  const n = Number(upcomingRegistrationCount.value || 0);
  if (!n) return 'No open internal registrations';
  if (n === 1) return '1 event open now';
  return `${n} events open now`;
});

const programOverviewEvents = computed(() => {
  const skillRows = sbUpcomingGrouped.value.map((g) => ({
    key: `sb-${g.companyEventId}`,
    eventId: Number(g.companyEventId),
    programMode: false,
    title: g.title || `Event #${g.companyEventId}`,
    metaPrimary: formatSbCardWhen(g) || 'Skill Builders event',
    metaSecondary: `${g.schoolName || 'School'} · ${childLabels(g)}`
  }));
  const programRows = genCurrentEvents.value.map((g) => ({
    key: `pg-${g.companyEventId}`,
    eventId: Number(g.companyEventId),
    programMode: true,
    title: g.title || `Event #${g.companyEventId}`,
    metaPrimary: g.programName || g.agencyName || 'Program event',
    metaSecondary: (g.myClients || []).map((c) => c.initials || c.fullName || `#${c.clientId}`).join(', ') || 'Your child'
  }));
  return [...skillRows, ...programRows];
});

function openInlineSkillBuilderEvent(g) {
  const id = Number(g?.companyEventId || 0);
  if (!id) return;
  activePanel.value = 'overview';
  selectedInlineEvent.value = { eventId: id, programMode: false };
}

function openInlineProgramEvent(g) {
  const id = Number(g?.companyEventId || 0);
  if (!id) return;
  activePanel.value = 'overview';
  selectedInlineEvent.value = { eventId: id, programMode: true };
}

function openInlineEventFromWorkspace(evt) {
  const id = Number(evt?.eventId || 0);
  if (!id) return;
  activePanel.value = 'overview';
  selectedInlineEvent.value = { eventId: id, programMode: !!evt?.programMode };
}

const resolveTargetSlug = (program) => {
  const slug = String(program?.slug || program?.portal_url || '').trim();
  return slug || null;
};

const isActiveProgram = (p) => Number(portalAgency.value?.id || 0) === Number(p?.id || 0);

const selectProgram = async (program) => {
  if (!program?.id) return;
  selectedPortalAgency.value = program; agencyStore.setCurrentAgency(program);

  const slug = resolveTargetSlug(program);
  if (!slug) return;

  if (route.params.organizationSlug) {
    const nextParams = { ...route.params, organizationSlug: slug };
    await router.push({ name: route.name, params: nextParams, query: route.query });
    return;
  }
  await router.push(`/${slug}/guardian`);
};

const openProgramWorkspace = async (program) => {
  await selectProgram(program);
  activePanel.value = 'overview';
  selectedInlineEvent.value = null;
};

const initProgramContext = async () => {
  const slug = String(route.query.portal || route.params.organizationSlug || '').toLowerCase();
  const requestedPerson = allFamilyProfiles.value.find(p => Number(p.client_id) === Number(route.query.clientId));
  const target = familyAgencies.value.find(a => String(a.slug).toLowerCase() === slug)
    || (requestedPerson && familyAgencies.value.find(a => Number(a.id) === Number(requestedPerson.agency_id)))
    || familyAgencies.value.find(a => Number(a.id) === Number(portalAgency.value?.id)) || familyAgencies.value[0];
  if (!target) return;
  selectedPortalAgency.value = target; agencyStore.setCurrentAgency(target);
  if (String(route.params.organizationSlug || '').toLowerCase() !== String(target.slug).toLowerCase()) {
    await router.replace({path:`/${encodeURIComponent(target.slug)}/guardian`,query:{...route.query,portal:target.slug,panel:route.query.panel || 'family'}});
  }
};

const fetchSkillBuilderEvents = async () => {
  const aid = Number(portalAgency.value?.id || 0);
  const effectiveAgencyId = Number(dashboardAgencyId.value || 0);
  if (!effectiveAgencyId) {
    sbEvents.value = [];
    return;
  }
  sbLoading.value = true;
  sbError.value = '';
  try {
    const resp = await api.get('/guardian-portal/skill-builders/events', {
      params: { agencyId: effectiveAgencyId, ...previewParams.value },
      skipGlobalLoading: true
    });
    sbEvents.value = Array.isArray(resp.data?.events) ? resp.data.events : [];
  } catch (err) {
    sbError.value = err.response?.data?.error?.message || 'Could not load Skill Builders events';
    sbEvents.value = [];
  } finally {
    sbLoading.value = false;
  }
};

const fetchGenEvents = async () => {
  genLoading.value = true;
  genError.value = '';
  try {
    const resp = await api.get('/guardian-portal/company-events', {
      params: previewParams.value,
      skipGlobalLoading: true
    });
    genEvents.value = Array.isArray(resp.data?.events) ? resp.data.events : [];
  } catch (err) {
    genError.value = err.response?.data?.error?.message || 'Could not load enrolled events';
    genEvents.value = [];
  } finally {
    genLoading.value = false;
  }
};

const fetchRegistrationCatalog = async () => {
  if (!(programs.value || []).length && !dashboardAgencyId.value) {
    regCatalogItems.value = [];
    return;
  }
  regCatalogLoading.value = true;
  regCatalogError.value = '';
  try {
    const resp = await api.get('/guardian-portal/registration/catalog', {
      params: {
        ...(dashboardAgencyId.value ? { agencyId: dashboardAgencyId.value } : {}),
        ...previewParams.value
      },
      skipGlobalLoading: true
    });
    regCatalogItems.value = (resp.data?.items || []).filter(item => !selectedChildId.value || !item.eligibleClientIds || item.eligibleClientIds.includes(Number(selectedChildId.value)));
  } catch (err) {
    regCatalogError.value = err.response?.data?.error?.message || 'Could not load registration catalog';
    regCatalogItems.value = [];
  } finally {
    regCatalogLoading.value = false;
  }
};

const openRegistrationEnroll = async (item) => {
  if (item?.kind === 'company_event' && !item.completedFormClientIds?.length) {
    const key = String(item?.linkedIntakePublicKey || '').trim();
    if (key) {
      const url = buildPublicIntakeUrl(key);
      if (url) {
        window.location.assign(url);
        return;
      }
    }
  }
  registrationEnrollTarget.value = item;
  registrationCredits.value = {};
  registrationNotice.value = '';
  registrationEnrollSelected.value = [];
  registrationEnrollPayerType.value = '';
  registrationEnrollError.value = '';
  const aid = Number(item?.agencyId || dashboardAgencyId.value || 0);
  if (!aid) return;
  registrationEnrollDependents.value = (item.participants || []).filter(d =>
    !item.linkedIntakeId || item.completedFormClientIds?.includes(Number(d.clientId)));
  if (item?.medicaidEligible && !item?.cashEligible) registrationEnrollPayerType.value = 'medicaid';
  else if (!item?.medicaidEligible && item?.cashEligible) registrationEnrollPayerType.value = 'cash';
  registrationEnrollOpen.value = true;
};

const closeRegistrationEnroll = () => {
  registrationEnrollOpen.value = false;
  registrationEnrollTarget.value = null;
  registrationEnrollDependents.value = [];
  registrationEnrollSelected.value = [];
  registrationEnrollPayerType.value = '';
  registrationEnrollError.value = '';
};

const submitRegistrationEnroll = async () => {
  const target = registrationEnrollTarget.value;
  const aid = Number(target?.agencyId || portalAgency.value?.id || 0);
  const ids = (registrationEnrollSelected.value || []).map((x) => Number(x)).filter((n) => n > 0);
  if (!aid || !target || !ids.length) return;
  if (registrationPayerChoiceNeeded.value && !registrationEnrollPayerType.value) return;
  registrationEnrollSaving.value = true;
  registrationEnrollError.value = '';
  try {
    const body = {
      agencyId: aid,
      clientIds: ids,
      expectedPriceCents: target.priceCents,
      classCredits: registrationEnrollPayerType.value === 'cash' ? registrationCredits.value : {},
      ...(registrationEnrollPayerType.value ? { payerType: registrationEnrollPayerType.value } : {})
    };
    let resp;
    if (target.kind === 'company_event') {
      resp = await api.post(`/guardian-portal/registration/company-events/${target.id}/enroll`, body);
    } else if (target.kind === 'learning_class') {
      resp = await api.post(`/guardian-portal/registration/learning-classes/${target.id}/enroll`, body);
    } else {
      registrationEnrollError.value = 'Unknown offering type';
      return;
    }
    const results = Array.isArray(resp.data?.results) ? resp.data.results : [];
    programHistoryRevision.value++;
    const orders = results.filter(r => r.orderStatus);
    registrationNotice.value = orders.length ? orders.map(r => r.orderStatus === 'open' ? 'Registration awaits payment in Billing.' :
      r.orderStatus === 'paid' ? 'Payment recorded. Registration is being confirmed.' : 'The registration balance is awaiting billing review.').filter((v,i,a) => i===a.indexOf(v)).join(' ') : '';
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      registrationEnrollError.value = registrationNotice.value + ' ' + failed.map((r) => r.error || 'Failed').join('; ');
      return;
    }
    closeRegistrationEnroll();
    if (orders.some(r => r.orderStatus==='open') && orders.every(r=>Number(r.clientId)===Number(selectedChildId.value))) navigatePortal('billing');
    await fetchRegistrationCatalog();
    await fetchSkillBuilderEvents();
    if (target.kind === 'company_event') await fetchGenEvents();
  } catch (err) {
    registrationEnrollError.value = err.response?.data?.error?.message || err.message || 'Enrollment failed';
  } finally {
    registrationEnrollSaving.value = false;
  }
};

let lastEventsAgencyId = null;
let lastRegCatalogAgencyId = null;

const secondaryWidgetsReady = ref(false);
let secondaryWidgetsTimer = null;
const scheduleSecondaryWidgets = () => {
  if (secondaryWidgetsReady.value || secondaryWidgetsTimer) return;
  secondaryWidgetsTimer = setTimeout(() => {
    secondaryWidgetsTimer = null;
    secondaryWidgetsReady.value = true;
  }, 150);
};

const fetchOverview = async ({ useLoginHandoff = false } = {}) => {
  try {
    loading.value = true;
    error.value = '';
    let data = null;
    if (useLoginHandoff && !isSuperadminPreview.value && typeof window !== 'undefined' && window.__PT_PREFETCH_GUARDIAN_OVERVIEW__) {
      const prefetchedPromise = window.__PT_PREFETCH_GUARDIAN_OVERVIEW__;
      delete window.__PT_PREFETCH_GUARDIAN_OVERVIEW__;
      try {
        const prefetched = await prefetchedPromise;
        if (prefetched && typeof prefetched === 'object') data = prefetched;
      } catch { /* fallback to standard API fetch */ }
    }
    if (!data && useLoginHandoff && !isSuperadminPreview.value && typeof guardianStore.consumeLoginOverview === 'function') {
      let sid = null;
      try { sid = localStorage.getItem('sessionId'); } catch { /* ignore */ }
      data = guardianStore.consumeLoginOverview(authStore.user?.id, sid);
    }
    if (!data) {
      const resp = await api.get('/guardian-portal/overview', {
        params: previewParams.value,
        skipGlobalLoading: true
      });
      data = resp.data;
    }
    overview.value = data || { children: [], programs: [] };
    await initProgramContext();
    const requestedChild = Number(route.query.clientId);
    if (children.value.some(child => Number(child.client_id) === requestedChild)) selectedChildId.value = requestedChild;
    const firstChildId = Number(children.value[0]?.client_id || 0) || null;
    const currentChildStillExists = children.value.some((child) => Number(child?.client_id) === Number(selectedChildId.value || 0));
    if (!currentChildStillExists) {
      selectedChildId.value = firstChildId;
    }
    // Unblock primary family dashboard render immediately; defer nonessential
    // secondary widgets & program events until after first paint / panel open.
    loading.value = false;
    scheduleSecondaryWidgets();
    if (!limitedServicePortal.value && ['overview', 'registrations'].includes(activePanel.value)) {
      const aid = Number(portalAgency.value?.id || 0) || null;
      if (aid !== lastEventsAgencyId) {
        lastEventsAgencyId = aid;
        void fetchSkillBuilderEvents();
      }
      if (!genEvents.value.length && !genLoading.value) {
        void fetchGenEvents();
      }
      if (activePanel.value === 'registrations' && aid !== lastRegCatalogAgencyId) {
        lastRegCatalogAgencyId = aid;
        void fetchRegistrationCatalog();
      }
    }
  } catch (err) {
    error.value = err.response?.data?.error?.message || 'Failed to load guardian dashboard';
    overview.value = { children: [], programs: [] };
  } finally {
    loading.value = false;
  }
};

const serviceEnded=async result=>{await router.replace({query:{...route.query,clientId:selectedChildId.value,panel:'overview',serviceExit:result.id}});await fetchOverview();};

const refreshAll = async () => {
  lastEventsAgencyId = null;
  lastRegCatalogAgencyId = null;
  await fetchOverview();
  if (!limitedServicePortal.value && ['overview', 'registrations'].includes(activePanel.value)) {
    await fetchGenEvents();
  }
};

watch(
  () => portalAgency.value?.id,
  (aid) => {
    if (limitedServicePortal.value || loading.value) return;
    const nextAid = Number(aid || 0) || null;
    if (['overview', 'registrations'].includes(activePanel.value) && nextAid && nextAid !== lastEventsAgencyId) {
      lastEventsAgencyId = nextAid;
      void fetchSkillBuilderEvents();
    }
    if (activePanel.value === 'registrations' && nextAid && nextAid !== lastRegCatalogAgencyId) {
      lastRegCatalogAgencyId = nextAid;
      void fetchRegistrationCatalog();
    }
  }
);

watch(activePanel, (panel) => {
  if (!limitedServicePortal.value && ['overview', 'registrations'].includes(panel)) {
    const aid = Number(portalAgency.value?.id || 0) || null;
    if (aid && aid !== lastEventsAgencyId) {
      lastEventsAgencyId = aid;
      void fetchSkillBuilderEvents();
    }
    if (!genEvents.value.length && !genLoading.value) {
      void fetchGenEvents();
    }
    if (panel === 'registrations' && aid !== lastRegCatalogAgencyId) {
      lastRegCatalogAgencyId = aid;
      void fetchRegistrationCatalog();
    }
  }
});

const openChild = (c) => {
  selectedChildId.value = Number(c?.client_id) || null;
  activePanel.value = 'child';
};

const intakeSignedDocs = ref([]);
let intakeDocumentsRequest = 0;
const intakeDocsLoading = ref(false);
const intakeDocOpeningId = ref(null);

const formatIntakeSignedAt = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return '';
  }
};

const loadIntakeSignedDocumentsForChild = async () => {
  const request = ++intakeDocumentsRequest;
  const id = Number(selectedChildId.value);
  if (!id || !selectedChildRecordAccess.value) {
    intakeDocsLoading.value = false;
    intakeSignedDocs.value = [];
    return;
  }
  const ch = (children.value || []).find((c) => Number(c.client_id) === id);
  if (ch?.guardian_portal_locked) {
    intakeSignedDocs.value = [];
    return;
  }
  intakeDocsLoading.value = true;
  try {
    const { data } = await clientApi.get(`/guardian-portal/clients/${id}/intake-documents`);
    if (request === intakeDocumentsRequest && selectedChildRecordAccess.value) intakeSignedDocs.value = Array.isArray(data?.documents) ? data.documents : [];
  } catch {
    if (request === intakeDocumentsRequest) intakeSignedDocs.value = [];
  } finally {
    if (request === intakeDocumentsRequest) intakeDocsLoading.value = false;
  }
};

const openIntakeSignedDoc = async (d) => {
  const scopeKey=`${currentAgencyId.value}:${selectedServiceId.value}`;
  const cid = Number(selectedChildId.value);
  if (!cid || !d?.id || !selectedChildRecordAccess.value) return;
  intakeDocOpeningId.value = d.id;
  try {
    if (d.kind === 'enrollment_copy') {
      const {data}=await clientApi.get(`/guardian-portal/clients/${cid}/enrollment-copies/${d.submissionId}/download`,{params:{agencyId:selectedChildAgencyId.value},responseType:'blob'});
      if(cid!==Number(selectedChildId.value)||!selectedChildRecordAccess.value||scopeKey!==`${currentAgencyId.value}:${selectedServiceId.value}`)return;
      const href=URL.createObjectURL(data),a=document.createElement('a');a.href=href;a.download=`enrollment-${d.submissionId}.pdf`;a.click();setTimeout(()=>URL.revokeObjectURL(href),30000);return;
    }
    const { data } = await clientApi.get(`/guardian-portal/clients/${cid}/intake-documents/${d.id}/download-url`);
    if (cid !== Number(selectedChildId.value) || !selectedChildRecordAccess.value || scopeKey!==`${currentAgencyId.value}:${selectedServiceId.value}`) return;
    const url = data?.url;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  } catch {
    // ignore
  } finally {
    intakeDocOpeningId.value = null;
  }
};

const guardianNoteDate = ref('');
const guardianDailyNotes = ref([]);
const guardianNotesLoading = ref(false);
const learningProgressLoading = ref(false);
const learningProgressError = ref('');
const learningDomainRows = ref([]);
const learningGoalRows = ref([]);
const learningRecommendationRows = ref([]);

// New for virtual tutoring dashboard integration
const tutoringSessions = ref([]);
const tutoringSummaries = ref([]);
const upcomingTutoringSessions = ref([]);
const losPublishedReports = ref([]);
const losPractice = ref([]);
const losParentUpdates = ref([]);


const formatLearningScore = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(1);
};

const formatLearningDate = (value) => {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return String(value);
    return d.toLocaleDateString(undefined, { dateStyle: 'medium' });
  } catch {
    return String(value);
  }
};

const fmtUpcomingDate = (value) => {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return String(value);
    return d.toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return String(value);
  }
};

let learningProgressRequest=0;
const loadSelectedChildLearningProgress = async () => {
  const request=++learningProgressRequest;
  const scope={agencyId:currentAgencyId.value,serviceId:selectedServiceId.value};
  learningDomainRows.value=[];learningGoalRows.value=[];learningRecommendationRows.value=[];tutoringSessions.value=[];upcomingTutoringSessions.value=[];tutoringSummaries.value=[];losPublishedReports.value=[];losPractice.value=[];losParentUpdates.value=[];
  const clientId = Number(selectedChildId.value || 0);
  if (!clientId || limitedServicePortal.value || !standardsLearningVisible.value || !selectedChildRecordAccess.value) {
    learningProgressLoading.value=false;
    learningDomainRows.value = [];
    learningGoalRows.value = [];
    learningRecommendationRows.value = [];
    tutoringSessions.value = [];
    upcomingTutoringSessions.value = [];
    losPublishedReports.value = [];
    losPractice.value = [];
    losParentUpdates.value = [];
    return;
  }
  learningProgressLoading.value = true;
  learningProgressError.value = '';
  try {
    const [domainsRes, goalsRes, recommendationsRes] = await Promise.all([
      api.get(`/learning-progress/students/${clientId}/domains`, { params:scope,skipGlobalLoading: true }),
      api.get(`/learning-progress/students/${clientId}/goals`, { params:scope,skipGlobalLoading: true }),
      api.get(`/learning-recommendations/students/${clientId}`, { params:scope,skipGlobalLoading: true })
    ]);
    if(request!==learningProgressRequest)return;
    learningDomainRows.value = Array.isArray(domainsRes.data?.domains) ? domainsRes.data.domains : [];
    learningGoalRows.value = Array.isArray(goalsRes.data?.goals) ? goalsRes.data.goals : [];
    learningRecommendationRows.value = Array.isArray(recommendationsRes.data?.recommendations)
      ? recommendationsRes.data.recommendations
      : [];
  } catch (err) {
    if(request!==learningProgressRequest)return;
    learningProgressError.value = err.response?.data?.error?.message || 'Could not load learning progress';
    learningDomainRows.value = [];
    learningGoalRows.value = [];
    learningRecommendationRows.value = [];
  } finally {
    if(request===learningProgressRequest)learningProgressLoading.value = false;
  }

  // Tutoring sessions load independently so a 404 here cannot wipe the learning panel.
  try {
    const [pastRes, upcomingRes] = await Promise.all([
      api.get(`/learning-progress/students/${clientId}/tutoring-sessions`, { params:scope,skipGlobalLoading: true }),
      api.get(`/learning-progress/students/${clientId}/tutoring-sessions?upcoming=1`, { params:scope,skipGlobalLoading: true })
    ]);
    if(request!==learningProgressRequest)return;
    tutoringSessions.value = Array.isArray(pastRes.data?.sessions) ? pastRes.data.sessions : [];
    upcomingTutoringSessions.value = Array.isArray(upcomingRes.data?.sessions) ? upcomingRes.data.sessions : [];

  } catch {
    if(request!==learningProgressRequest)return;
    tutoringSessions.value = [];
    upcomingTutoringSessions.value = [];
  }

  let signedSummaries = [];
  try {
    const feed = await fetchGuardianLearningFeed(clientId,scope);
    if(request!==learningProgressRequest)return;
    const subjects = Array.isArray(feed?.subjects) ? feed.subjects : [];
    signedSummaries = Array.isArray(feed?.signedSessionSummaries) ? feed.signedSessionSummaries : [];
    const reports = [];
    const practice = [];
    const updates = [];
    for (const row of subjects) {
      const subjectLabel = row.subject?.subject_label || row.subject?.subject_key || 'Subject';
      for (const r of row.publishedReports || []) {
        const content = r.content || {};
        reports.push({
          id: r.id,
          title: r.title,
          reportType: r.reportType || r.report_type,
          publishedAt: r.publishedAt || r.published_at,
          subjectLabel,
          previewText:
            content.parentFriendlySummary ||
            content.summary ||
            (r.contentHtml ? String(r.contentHtml).replace(/<[^>]+>/g, ' ').slice(0, 180) : '')
        });
      }
      for (const a of row.practice || []) {
        practice.push({
          id: a.id,
          title: a.title,
          status: a.status,
          instructions: a.instructions,
          subjectLabel,
          items: a.practiceItems || a.practice_items_json || []
        });
      }
      for (const u of row.recentParentUpdates || []) {
        updates.push({
          id: u.id,
          at: u.at,
          text: u.text,
          subjectLabel
        });
      }
    }
    losPublishedReports.value = reports.slice(0, 12);
    losPractice.value = practice.filter((a) => a.status !== 'cancelled').slice(0, 12);
    losParentUpdates.value = updates.slice(0, 8);
  } catch {
    if(request!==learningProgressRequest)return;
    losPublishedReports.value = [];
    losPractice.value = [];
    losParentUpdates.value = [];
  }

  const publishedBySession = new Map(signedSummaries.map(summary => [Number(summary.sessionId), summary]));
  tutoringSummaries.value = tutoringSessions.value.map((s) => {
    const published = publishedBySession.get(Number(s.id));
    const ai = s.ai_summary_json || {};
    return {
      sessionId: s.id,
      title: (published?.subjectLabel || s.subject_label) ? `${published?.subjectLabel || s.subject_label} tutoring` : (s.title || 'Tutoring session'),
      date: s.ends_at || s.starts_at,
      summary: published ? [published.summary.workedOn, published.summary.howItWent, published.summary.homePractice].filter(Boolean).join(' · ') : ai.summary || (ai.keyConceptsCovered?.length ? `Topics covered: ${ai.keyConceptsCovered.join(', ')}.` : 'Your tutor has not shared a session summary yet.'),
      strengths: Array.isArray(ai.strengths) ? ai.strengths : [],
      needsWork: Array.isArray(ai.needsWork) ? ai.needsWork : [],
      progress: Number.isFinite(Number(ai.overallProgress)) ? Number(ai.overallProgress) : null,
      standardsMastered: Array.isArray(ai.standardsMastered) ? ai.standardsMastered : [],
      standardsNeedingReview: Array.isArray(ai.standardsNeedingReview) ? ai.standardsNeedingReview : [],
      homeworkUrl: s.primary_assignment_id
        ? `/api/learning-assignments/${s.primary_assignment_id}/download?branded=true`
        : null,
      sessionUrl: s.session_url
    };
  });
};

const openTutoringSession = (summary) => {
  if (!summary?.sessionUrl) return;
  router.push(summary.sessionUrl);
};

const downloadBrandedHomework = (summary) => {
  if (!summary?.homeworkUrl) {
    alert('Homework is still being generated by the AI tutor. It will appear here as soon as the session analysis completes.');
    return;
  }
  window.open(summary.homeworkUrl, '_blank');
};

const formatStandardChip = (s) => {
  if (!s) return '';
  if (typeof s === 'string') return s;
  const parts = [];
  if (s.cas) parts.push(`CAS ${s.cas}`);
  if (s.ccss) parts.push(s.ccss);
  if (s.usdoe && !parts.length) parts.push(s.usdoe);
  return parts.join(' · ');
};

let dailyNotesRequest=0;
const loadGuardianDailyNotes = async () => {
  const request=++dailyNotesRequest;
  const clientId = selectedChildId.value;
  const date = guardianNoteDate.value;
  if (!clientId || standardsLearningVisible.value || Number(selectedChild.value?.primary_agency_id||selectedChildAgencyId.value)!==Number(selectedChildAgencyId.value) || limitedServicePortal.value || !date || !selectedChildRecordAccess.value) {
    guardianDailyNotes.value = [];
    guardianNotesLoading.value = false;
    return;
  }
  guardianNotesLoading.value = true;
  try {
    const { data } = await clientApi.get(`/clients/${clientId}/daily-notes`, { params: { note_date: date } });
    if(request===dailyNotesRequest)guardianDailyNotes.value = data?.notes ?? [];
  } catch {
    if(request===dailyNotesRequest)guardianDailyNotes.value = [];
  } finally {
    if(request===dailyNotesRequest)guardianNotesLoading.value = false;
  }
};
const formatNoteTime = (dt) => {
  if (!dt) return '';
  const d = new Date(dt);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};

let lastIntakeDocsKey = '';
watch(
  [loading, selectedChildId, selectedChildRecordAccess, currentAgencyId, selectedServiceId, clinicalGuardianContext, standardsLearningVisible],
  ([isLoading, id, hasAccess, aid, sid, isClinical, isLearning]) => {
    // Wait until initial overview hydration settles before firing child-scoped
    // requests; avoids duplicate intake-documents and premature daily-notes calls
    // before clinicalGuardianContext and selectedServiceId resolve.
    if (isLoading) return;
    const nextIntakeKey = `${id || ''}:${aid || ''}:${sid || ''}:${hasAccess ? 1 : 0}`;
    if (!id || !hasAccess) {
      intakeSignedDocs.value = [];
      lastIntakeDocsKey = '';
    } else if (nextIntakeKey !== lastIntakeDocsKey) {
      lastIntakeDocsKey = nextIntakeKey;
      intakeSignedDocs.value = [];
      void loadIntakeSignedDocumentsForChild();
    }
    if (isLearning) {
      void loadSelectedChildLearningProgress();
    }
    // Daily notes block is only rendered on the child overview panel for non-clinical, non-learning portals.
    if (id && hasAccess && !isClinical && !isLearning && activePanel.value === 'overview') {
      guardianDailyNotes.value = [];
      guardianNoteDate.value = new Date().toISOString().slice(0, 10);
      void loadGuardianDailyNotes();
    } else {
      guardianDailyNotes.value = [];
    }
  },
  { immediate: true }
);

watch(
  [dashboardTabs, loading],
  ([tabs, isLoading]) => {
    if (isLoading) return;
    const allowedKeys = new Set((tabs || []).map((tab) => String(tab?.key || '')));
    // Extra panels outside dashboardTabs
    allowedKeys.add('contact');
    allowedKeys.add('billing');
    allowedKeys.add('payment_methods');
    allowedKeys.add('dependents');
    allowedKeys.add('messages');
    allowedKeys.add('account');
    allowedKeys.add('notifications');
    for(const key of ['records','past_providers','assistance','checkins','evaluations','onboarding','family','family_billing','family_messages','enroll','updates','help','plan','notification_history']) allowedKeys.add(key);
    if (!allowedKeys.has(activePanel.value)) {
      activePanel.value = standardsLearningVisible.value && allowedKeys.has('tutoring')
        ? 'tutoring'
        : 'overview';
    }
  },
  { immediate: true }
);

watch(
  standardsLearningVisible,
  (visible) => {
    if (visible && activePanel.value === 'overview') {
      activePanel.value = 'tutoring';
    }
  },
  { immediate: true }
);



onMounted(async () => {
  try {
    const access = await api.get('/dependent-portal/status', { skipGlobalLoading: true });
    if (access.data?.personalPortal) { await router.replace('/my-portal'); return; }
  } catch {
    // This check only redirects a dependent's personal portal. A failure here
    // must not replace the family dashboard with a dead-end message.
  }
  await fetchOverview({ useLoginHandoff: true });
});

watch(
  () => portalAgency.value?.id,
  () => {
    if (standardsLearningVisible.value) void loadSelectedChildLearningProgress();
  }
);
</script>

<style scoped>
.school-connection-link {display:flex;align-items:center;gap:10px;flex-wrap:wrap}.school-connection-link img {width:100px;height:auto}

.family-language{display:flex;justify-content:flex-end;align-items:center;gap:8px;font-size:13px}.family-language select{padding:6px;border:1px solid #c7d6e6;border-radius:6px;background:white}
.family-service-links{display:grid;gap:8px}.family-service-links small{display:block;font-weight:400;margin-top:4px}

.family-context{display:flex;align-items:end;flex-wrap:wrap;gap:16px;margin-top:16px}.family-context>.context-picker{flex:1 1 180px}.family-context>.family-profile-picker{flex:1.4 1 240px}.family-context>.single-profile{flex:1 1 180px;overflow-wrap:anywhere}.family-context .single-profile small{font-size:13px;font-weight:600;margin-bottom:5px}.family-context .single-profile strong{font-size:15px;line-height:1.5}.single-profile{flex:1;min-width:0}.single-profile small,.single-profile strong{display:block}.single-profile small{font-size:11px;color:#52647c}.single-profile strong{font-size:14px}.more-family{padding:10px;border:1px solid #c9d8e7;border-radius:8px;color:#173451;background:white;cursor:pointer;white-space:nowrap}.more-family span{background:#e9f1fa;border-radius:20px;padding:2px 5px}.family-profile-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:16px}.family-profile-card{display:grid;gap:9px;text-align:left;padding:22px;background:#fff;border:1px solid #c9d8e7;border-radius:14px;color:#173451;cursor:pointer;font:inherit}.family-profile-card button{padding:12px;background:#16457c;color:white;border:0;border-radius:8px;font:600 14px system-ui;cursor:pointer}.family-profile-card details{font-size:13px}.account-documents{margin:20px 0;padding:16px;background:white;border:1px solid #dce5ef;border-radius:12px}.account-documents summary{cursor:pointer;font-weight:600}.profile-logos{display:flex;align-items:center;gap:20px}.family-profile-card img{width:100px;height:50px;object-fit:contain;object-position:left}.family-profile-card strong{font-size:18px}.family-profile-card small{color:#52647c}.family-profile-card button small{display:block;color:#e3edf9;margin-top:4px}.onboarding-prompt{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:16px;border:1px solid #b9cfe6;border-radius:12px;background:#eef5fc;color:#173451}.onboarding-prompt button{padding:10px;border-radius:8px;background:#16457c;border:0;color:#fff;cursor:pointer}.onboarding-dot{width:10px;height:10px;flex-shrink:0;border-radius:50%;background:#2467a7;animation:onboarding-pulse 2s ease-in-out infinite}.onboarding-billing-notice{padding:14px;background:#fff5dc;border-radius:10px;color:#644d1a}.guardian-layout{scroll-margin-top:160px}#family-portal-content{scroll-margin-top:160px}@keyframes onboarding-pulse{50%{box-shadow:0 0 0 6px #2467a720}}@media(prefers-reduced-motion:reduce){.onboarding-dot{animation:none}}@media(max-width:560px){.family-context{gap:12px}.family-context>.context-picker,.family-context>.single-profile{flex-basis:100%}.family-context>.more-family{width:100%}.more-family{font-size:12px}.family-profile-grid{grid-template-columns:1fr}}

.portal-client-summary{display:flex;align-items:center;gap:28px;padding:26px;background:white;border:1px solid #e2eaf4;border-radius:12px;margin-bottom:24px;box-shadow:0 3px 14px #193e7310;flex-wrap:wrap}.portal-client-identity{display:flex;align-items:center;gap:20px;flex:1;min-width:220px}.client-portrait{width:78px;height:78px;border-radius:50%;background:var(--portal-tint);color:var(--portal-accent);display:grid;place-items:center;font-size:27px;font-weight:700;flex-shrink:0}.portal-client-identity h2{font-size:23px;letter-spacing:-.5px;margin:0}.portal-client-identity p{color:#596d87;margin:5px 0 10px}.client-status{font-size:12px;padding:5px 10px;background:#edf5f2;color:#24614e;border-radius:20px}.portal-client-picker{font-size:12px;color:#526784;display:grid;gap:7px}.portal-client-picker select{padding:10px 12px;border:1px solid #d7e2ee;border-radius:7px;max-width:250px;color:#233957;background:white;font:inherit;font-size:14px}.portal-program-picker{display:grid;gap:10px;max-width:220px;min-width:0}.portal-program-picker :deep(.program-selector){min-width:0;width:100%}.portal-program-picker :deep(.selector-group){min-width:0;width:100%}.portal-program-picker :deep(select){min-width:0;max-width:100%;width:100%}.guardian-layout{display:block!important}.guardian-detail{display:block!important}.guardian-panel{border:0!important;background:transparent!important;padding:0!important;box-shadow:none!important}.guardian-panel :deep(.family-billing),.guardian-panel :deep(.family-ledger){color:#233653}.guardian-panel :deep(h3){color:#162b4b}.guardian-panel :deep(.billing-card){border-color:#e2eaf4;border-radius:12px;box-shadow:0 3px 14px #193e7310}.guardian-panel :deep(button){border-radius:8px}.guardian-panel :deep(.btn-primary){background:var(--portal-accent);color:var(--portal-on-accent);border-color:var(--portal-accent)}
@media(max-width:760px){.portal-client-summary{padding:18px;gap:18px}.portal-client-identity{min-width:0;flex-basis:100%}.client-portrait{width:60px;height:60px;font-size:22px}.portal-client-identity h2{font-size:21px}.portal-client-picker{flex:1;min-width:0}.portal-client-picker select{width:100%;max-width:100%}.portal-program-picker{max-width:100%;flex:1;min-width:130px}}

.guardian-dashboard {
  padding: 20px;
}

.header {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 18px;
}

.name {
  font-size: 22px;
  font-weight: 700;
  color: var(--text-primary);
}

.subtitle {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
}

.header-actions {
  display: flex;
  gap: 12px;
  align-items: flex-end;
}

.guardian-brand-cluster {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.guardian-brand-unit {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px 6px 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid rgba(244, 114, 65, 0.16);
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.08);
  max-width: min(320px, 100%);
}

.guardian-brand-logo {
  width: 36px;
  height: 36px;
  object-fit: contain;
  border-radius: 8px;
  background: #fff;
  flex-shrink: 0;
}

.guardian-brand-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 8px;
  background: rgba(249, 115, 22, 0.12);
  color: #9a3412;
  font-weight: 800;
  font-size: 13px;
  flex-shrink: 0;
}

.guardian-brand-label {
  font-weight: 700;
  font-size: 13px;
  color: #7c2d12;
  line-height: 1.2;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.guardian-brand-sep {
  width: 1px;
  height: 28px;
  background: rgba(148, 163, 184, 0.45);
  flex-shrink: 0;
}

.guardian-preview-surface {
  margin-top: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  background: rgba(248, 250, 252, 0.95);
  border: 1px solid rgba(148, 163, 184, 0.25);
}

.loading {
  color: var(--text-secondary);
}

.error {
  color: #b91c1c;
}

.layout {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.guardian-header-badge {
  display: inline-flex;
  align-items: center;
  padding: 10px 14px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid rgba(244, 114, 65, 0.16);
  color: #7c2d12;
  font-weight: 700;
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.08);
}

.guardian-layout {
  gap: 18px;
}

.guardian-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(320px, 0.85fr);
  gap: 18px;
  padding: 28px;
  border-radius: 28px;
  background:
    radial-gradient(circle at top left, rgba(255, 255, 255, 0.95), transparent 40%),
    linear-gradient(135deg, #fff4e8 0%, #ffe1dc 42%, #eef6ff 100%);
  border: 1px solid rgba(244, 114, 65, 0.16);
  box-shadow: 0 28px 50px rgba(15, 23, 42, 0.09);
}

.guardian-eyebrow,
.overview-card-kicker,
.guardian-alert-label,
.guardian-spotlight-kicker {
  font-size: 12px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  font-weight: 800;
  color: #c2410c;
}

.guardian-hero-title {
  margin: 10px 0 8px;
  font-size: clamp(2rem, 3vw, 3rem);
  line-height: 1;
  color: #1f2a44;
}

.guardian-hero-subtitle {
  max-width: 620px;
  margin: 0;
  color: #52607a;
  font-size: 15px;
}

.guardian-stat-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin-top: 20px;
}

.guardian-stat-card {
  padding: 16px;
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.2);
}

.guardian-stat-card--accent {
  background: linear-gradient(135deg, rgba(251, 146, 60, 0.16), rgba(255, 255, 255, 0.92));
  border-color: rgba(249, 115, 22, 0.22);
}

.guardian-stat-value {
  font-size: 28px;
  font-weight: 800;
  color: #1f2a44;
}

.guardian-stat-label {
  margin-top: 6px;
  color: #667085;
  font-size: 13px;
}

.guardian-hero-side {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.guardian-toolbar,
.guardian-hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
}

.guardian-spotlight-card,
.overview-card,
.overview-section,
.guardian-alert-card {
  border-radius: 22px;
  background: rgba(255, 255, 255, 0.92);
  border: 1px solid rgba(148, 163, 184, 0.18);
  box-shadow: 0 18px 36px rgba(15, 23, 42, 0.08);
}

.guardian-spotlight-card {
  padding: 20px;
}

.guardian-spotlight-head,
.overview-card-head,
.overview-section-head,
.family-card-head,
.program-card-head,
.event-overview-card-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.guardian-spotlight-title,
.overview-section h3,
.overview-card h3 {
  margin: 6px 0 0;
  color: #1f2a44;
  font-size: 22px;
}

.guardian-spotlight-copy {
  margin: 10px 0 0;
  color: #52607a;
}

.guardian-alert-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}

.guardian-alert-card {
  padding: 18px;
  text-align: left;
  color: inherit;
  cursor: pointer;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.guardian-alert-card:hover,
.quick-action-card:hover,
.family-card:hover,
.program-card:hover,
.event-overview-card:hover,
.guardian-tab:hover {
  transform: translateY(-2px);
  box-shadow: 0 22px 34px rgba(15, 23, 42, 0.1);
}

.guardian-alert-card--warm {
  background: linear-gradient(135deg, rgba(255, 237, 213, 0.95), rgba(255, 255, 255, 0.98));
}

.guardian-alert-card--cool {
  background: linear-gradient(135deg, rgba(224, 242, 254, 0.95), rgba(255, 255, 255, 0.98));
}

.guardian-alert-card--ink {
  background: linear-gradient(135deg, rgba(238, 242, 255, 0.96), rgba(255, 255, 255, 0.98));
}

.guardian-alert-title {
  margin-top: 10px;
  font-size: 20px;
  font-weight: 800;
  color: #1f2a44;
}

.guardian-alert-copy {
  margin-top: 8px;
  color: #52607a;
  font-size: 14px;
}

.guardian-workspace-tabs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px;
}

.guardian-tab {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 14px 16px;
  border-radius: 18px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  background: rgba(255, 255, 255, 0.88);
  color: inherit;
  text-align: left;
  cursor: pointer;
  text-decoration: none;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.guardian-tab.active {
  border-color: rgba(59, 130, 246, 0.3);
  background: linear-gradient(135deg, rgba(219, 234, 254, 0.92), rgba(255, 255, 255, 0.96));
}

.guardian-tab-subtle {
  background: rgba(248, 250, 252, 0.9);
}

.guardian-tab-label {
  font-weight: 800;
  color: #1f2a44;
}

.guardian-tab-meta {
  font-size: 12px;
  color: #667085;
}

.guardian-detail,
.guardian-panel {
  width: 100%;
}

.guardian-panel {
  padding: 22px;
  border-radius: 26px;
}

.overview-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(280px, 0.8fr);
  gap: 14px;
}

.overview-card,
.overview-section {
  padding: 18px;
}

.quick-actions-grid,
.family-card-grid,
.program-card-grid,
.event-card-grid {
  display: grid;
  gap: 12px;
}

.quick-actions-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin-top: 14px;
}

.family-card-grid,
.program-card-grid,
.event-card-grid {
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
}

.quick-action-card,
.family-card,
.program-card,
.event-overview-card {
  width: 100%;
  padding: 16px;
  border-radius: 18px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: rgba(248, 250, 252, 0.94);
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.quick-action-title,
.family-card-title,
.program-card-title,
.event-overview-title {
  font-weight: 800;
  color: #1f2a44;
}

.quick-action-copy,
.family-card-sub,
.program-card-copy,
.event-overview-meta {
  margin-top: 6px;
  color: #52607a;
  font-size: 14px;
}

.family-card--selected,
.program-card--active {
  border-color: rgba(59, 130, 246, 0.35);
  background: linear-gradient(135deg, rgba(219, 234, 254, 0.88), rgba(255, 255, 255, 0.96));
}

.family-card-meta,
.family-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.family-card-link {
  font-size: 13px;
  font-weight: 700;
  color: #2563eb;
}

.family-card-link-muted {
  color: #667085;
}

.guardian-chip,
.guardian-tone-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 6px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.guardian-chip {
  background: rgba(241, 245, 249, 0.92);
  color: #475467;
}

.guardian-chip-muted {
  background: rgba(248, 250, 252, 1);
  color: #667085;
}

.guardian-tone-pill {
  border: 1px solid transparent;
}

.tone-good {
  background: rgba(220, 252, 231, 0.95);
  color: #166534;
  border-color: rgba(34, 197, 94, 0.2);
}

.tone-warn {
  background: rgba(254, 243, 199, 0.96);
  color: #92400e;
  border-color: rgba(245, 158, 11, 0.2);
}

.tone-bad {
  background: rgba(254, 226, 226, 0.96);
  color: #b91c1c;
  border-color: rgba(239, 68, 68, 0.2);
}

.tone-muted {
  background: rgba(241, 245, 249, 0.95);
  color: #667085;
  border-color: rgba(148, 163, 184, 0.2);
}

.guardian-insight-list {
  margin: 14px 0 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.guardian-insight-list li {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 14px;
  border-radius: 16px;
  background: rgba(248, 250, 252, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.16);
}

.guardian-insight-list strong {
  font-size: 22px;
  color: #1f2a44;
}

.overview-section {
  margin-top: 14px;
}

.empty-state {
  color: var(--text-secondary);
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  box-shadow: var(--shadow-sm);
}

.hint {
  font-size: 13px;
}

.learning-progress-block {
  margin-top: 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 12px;
  background: var(--bg-alt);
}

.learning-progress-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.learning-progress-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.learning-progress-card {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 10px;
  background: #fff;
}

.upcoming-sessions-card {
  border-color: rgba(99, 102, 241, 0.35);
  background: rgba(99, 102, 241, 0.03);
}

.book-sessions-card {
  border-color: rgba(34, 197, 94, 0.35);
  background: rgba(34, 197, 94, 0.03);
}

.book-sessions-body {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.book-sessions-provider {
  font-size: 14px;
  font-weight: 600;
  color: #1a1a2e;
}

.book-sessions-meta {
  margin-top: 2px;
}

.upcoming-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #6366f1;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  border-radius: 999px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  margin-left: 6px;
  vertical-align: middle;
}

.upcoming-list {
  padding-left: 0;
  list-style: none;
}

.upcoming-session-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 0;
  border-bottom: 1px solid rgba(99, 102, 241, 0.15);
}

.upcoming-session-row:last-child {
  border-bottom: none;
}

.upcoming-session-info {
  font-size: 14px;
}

.upcoming-session-meta {
  font-size: 12px;
  color: #6b7280;
}

.upcoming-launch-btn {
  align-self: flex-start;
  margin-top: 6px;
  background: #6366f1;
  border-color: #6366f1;
  color: #fff;
}

.upcoming-launch-btn:hover {
  background: #4f46e5;
  border-color: #4f46e5;
}

.learning-progress-card-title {
  font-weight: 700;
  margin-bottom: 6px;
}

.learning-progress-list {
  margin: 0;
  padding-left: 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.tutoring-chip {
  display: inline-block;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  white-space: nowrap;
}

.tutoring-chip-success {
  background: rgba(16, 185, 129, 0.12);
  color: #065f46;
  border-color: rgba(16, 185, 129, 0.35);
}

.tutoring-chip-warn {
  background: rgba(245, 158, 11, 0.12);
  color: #92400e;
  border-color: rgba(245, 158, 11, 0.35);
}

.top-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.top-card--full {
  grid-column: 1 / -1;
}

.reg-events-summary {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reg-events-summary-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  text-decoration: none;
  color: inherit;
  background: var(--bg-alt);
  transition: border-color 0.15s ease;
}
button.reg-events-summary-link {
  width: 100%;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.reg-events-summary-link:hover {
  border-color: var(--primary);
}

.re-title {
  font-weight: 700;
  font-size: 14px;
}

.re-meta {
  font-size: 12px;
}

.re-enrolled {
  font-size: 11px;
}

@keyframes sb-card-pulse-glow {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.35);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(59, 130, 246, 0.12);
  }
}

.sb-g-card--pulse {
  animation: sb-card-pulse-glow 2s ease-in-out infinite;
  border-color: var(--primary);
}

@media (prefers-reduced-motion: reduce) {
  .sb-g-card--pulse {
    animation: none;
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.25);
  }
}
.sb-g-cards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sb-g-card {
  display: block;
  text-decoration: none;
  color: inherit;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-alt);
  transition: border-color 0.15s ease;
}
button.sb-g-card {
  width: 100%;
  text-align: left;
  font: inherit;
  cursor: pointer;
}
.sb-g-card:hover {
  border-color: var(--primary);
}
.sb-g-card-past {
  opacity: 0.92;
}
.sb-g-title {
  font-weight: 800;
  font-size: 14px;
}
.sb-g-meta {
  font-size: 12px;
  margin-top: 2px;
}
.sb-g-past {
  margin-top: 10px;
}
.sb-g-past-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 13px;
  cursor: pointer;
  color: var(--text-secondary);
}
@media (max-width: 900px) {
  .guardian-hero,
  .overview-grid {
    grid-template-columns: 1fr;
  }

  .guardian-stat-grid,
  .guardian-alert-grid,
  .quick-actions-grid {
    grid-template-columns: 1fr 1fr;
  }

  .top-cards {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 700px) {
  .guardian-dashboard {
    padding: 14px;
  }

  .header {
    align-items: flex-start;
  }

  .guardian-hero {
    padding: 20px;
    border-radius: 22px;
  }

  .guardian-stat-grid,
  .guardian-alert-grid,
  .quick-actions-grid,
  .guardian-workspace-tabs {
    grid-template-columns: 1fr;
  }
}

.top-card {
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  box-shadow: var(--shadow-sm);
}

.top-card-title {
  font-weight: 800;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.top-card-desc {
  color: var(--text-secondary);
}

.panel-inline-actions {
  margin-bottom: 10px;
}

.guardian-checkin-hint {
  margin-top: 12px;
}

.guardian-daily-notes {
  border-top: 1px solid var(--border);
  padding-top: 12px;
  margin-top: 12px;
}

.guardian-notes-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.guardian-note-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  font-size: 13px;
  background: var(--bg-muted, #f8f9fa);
  border-radius: 6px;
}

.guardian-note-initials {
  font-weight: 700;
  color: var(--primary);
  flex-shrink: 0;
}

.guardian-note-message {
  flex: 1;
}

.guardian-note-time {
  color: var(--text-secondary);
  font-size: 12px;
  flex-shrink: 0;
  font-size: 13px;
}

.main {
  display: grid;
  grid-template-columns: 340px 1fr;
  gap: 14px;
  align-items: start;
}

.rail {
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px;
  box-shadow: var(--shadow-sm);
}

.rail-section + .rail-section {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}

.rail-heading {
  font-weight: 800;
  color: var(--text-primary);
  font-size: 12px;
  letter-spacing: 0.3px;
  text-transform: uppercase;
  margin-bottom: 8px;
}

.rail-card {
  width: 100%;
  text-align: left;
  border: 1px solid var(--border);
  background: var(--bg-alt);
  border-radius: 12px;
  padding: 10px 10px;
  cursor: pointer;
  transition: all 0.15s ease;
  margin-bottom: 8px;
}

a.rail-card {
  display: block;
  text-decoration: none;
  color: inherit;
  box-sizing: border-box;
}

.rail-card:hover {
  border-color: var(--primary);
  box-shadow: var(--shadow-sm);
}

.rail-card.active {
  border-color: var(--primary);
  background: rgba(79, 70, 229, 0.06);
}

.rail-card--pulse {
  animation: sb-card-pulse-glow 2s ease-in-out infinite;
}

.rail-card--locked {
  opacity: 0.55;
  cursor: not-allowed;
}

.locked-banner {
  padding: 10px 12px;
  background: var(--bg-muted, #f1f5f9);
  border-radius: 8px;
  margin-bottom: 14px;
  font-size: 14px;
  line-height: 1.45;
}

.intake-docs-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.intake-docs-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
}

.intake-doc-title {
  font-weight: 600;
  font-size: 14px;
}

.rail-card-coming-soon {
  opacity: 0.92;
}

.rail-card-title {
  font-weight: 800;
  color: var(--text-primary);
  margin-bottom: 4px;
}

.rail-card-sub {
  font-size: 12px;
  color: var(--text-secondary);
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.pill {
  font-size: 12px;
  background: white;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 3px 8px;
  color: var(--text-secondary);
}

.pill-muted {
  background: var(--bg-alt);
}

.detail .panel {
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  box-shadow: var(--shadow-sm);
}

.panel-head {
  margin-bottom: 12px;
}

.panel-title {
  font-weight: 800;
  color: var(--text-primary);
  margin-bottom: 2px;
}

.panel-subtitle {
  font-size: 13px;
  color: var(--text-secondary);
}

.child-details {
  display: grid;
  gap: 10px;
}

.row {
  display: grid;
  grid-template-columns: 140px 1fr;
  gap: 10px;
  align-items: baseline;
}

.label {
  color: var(--text-secondary);
  font-weight: 700;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.3px;
}

.value {
  color: var(--text-primary);
  font-weight: 600;
}

.link {
  color: var(--primary);
  font-weight: 700;
  text-decoration: none;
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 18px;
  z-index: 50;
}

.modal {
  width: 100%;
  max-width: 560px;
  background: white;
  border-radius: 12px;
  border: 1px solid var(--border);
  box-shadow: var(--shadow);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
}

.btn-close {
  border: none;
  background: transparent;
  font-size: 20px;
  cursor: pointer;
  color: var(--text-secondary);
}

.modal-body {
  padding: 14px;
  color: var(--text-secondary);
}

.modal-footer {
  padding: 12px 14px;
  border-top: 1px solid var(--border);
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.modal-wide {
  max-width: 640px;
}

.reg-catalog-card {
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px;
  box-shadow: var(--shadow-sm);
}

.reg-catalog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.reg-catalog-title {
  font-weight: 800;
  font-size: 15px;
  color: var(--text-primary);
}

.reg-catalog-sub {
  font-size: 13px;
  margin: 4px 0 0;
}

.reg-catalog-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reg-catalog-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
}

.reg-catalog-item-title {
  font-weight: 700;
  font-size: 14px;
}

.reg-catalog-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.reg-self-stub {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}

.reg-self-title {
  font-weight: 700;
  font-size: 14px;
}

.reg-enroll-check {
  margin: 6px 0;
  font-size: 14px;
}

.reg-enroll-check label {
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
}

@media (max-width: 980px) {
  .main {
    grid-template-columns: 1fr;
  }
}

.family-roster{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.family-roster button{min-height:44px;padding:6px 14px;border:1px solid #c5d2df;border-radius:22px;color:#233f60;background:white;font:600 14px system-ui}
.family-language select{min-height:44px}
@media(max-width:760px){
  .family-context{align-items:center;gap:5px 10px;margin:0}
  .family-context>.context-picker,.family-context>.family-profile-picker,.family-context>.single-profile{flex:1 1 38%;min-width:0}
  .family-context>.more-family{width:auto;min-height:44px;font-size:13px}
  .family-context :deep(.picker-trigger){min-height:44px;padding:4px 8px}
  .family-context :deep(.picker-value small){display:none}
  .family-language{font-size:0;gap:0}.family-language select{font-size:14px}
  .family-profile-card{padding:12px;gap:6px}.family-profile-card img{width:70px;height:28px}
}
</style>
