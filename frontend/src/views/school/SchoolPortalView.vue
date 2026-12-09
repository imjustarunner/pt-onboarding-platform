<template>
  <div
    class="school-portal"
    :class="{
      'scb-school-workspace': schoolCareBridgeWorkspace,
      'sidebar-collapsed': sidebarCollapsed,
      'sidebar-mobile-open': sidebarMobileOpen
    }"
  >
    <PlatformPreviewBanner
      v-if="(props.previewMode || onboardingDemoToken) && !props.publicDemoToken"
      :eyebrow="onboardingDemoToken ? 'School onboarding demo' : 'Platform Preview'"
      :title="onboardingDemoToken ? 'Juniper Lantern Academy demo — view only' : `Previewing ${organizationDisplayName} portal`"
      :subtitle="previewBannerSubtitle"
    >
      <template v-if="onboardingDemoToken" #actions>
        <button type="button" class="so-demo-banner-btn ghost" @click="leaveOnboardingDemo('explore_demo')">
          ← Back to onboarding
        </button>
        <button type="button" class="so-demo-banner-btn primary" @click="leaveOnboardingDemo('review_submit')">
          Continue to review →
        </button>
      </template>
    </PlatformPreviewBanner>

    <div
      v-if="sidebarMobileOpen"
      class="sp-sidebar-backdrop"
      aria-hidden="true"
      @click="sidebarMobileOpen = false"
    />

    <aside
      class="sp-sidebar"
      :class="{ collapsed: sidebarCollapsed }"
      :aria-label="schoolCareBridgeWorkspace ? 'SchoolCareBridge navigation' : 'Portal navigation'"
      data-tour="school-nav-rail"
    >
      <div class="sp-sidebar-brand">
        <SchoolCareBridgeBrand v-if="schoolCareBridgeWorkspace" compact />
        <div v-else-if="sidebarBrandLogoUrl" class="sp-sidebar-logo">
          <img :src="sidebarBrandLogoUrl" alt="" />
        </div>
        <div v-else class="sp-sidebar-logo sp-sidebar-logo-fallback" aria-hidden="true">
          {{ organizationDisplayName?.charAt(0) || 'S' }}
        </div>
      </div>

      <nav class="sp-sidebar-nav">
        <button
          data-tour="school-nav-home"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'home' }"
          @click="navigateSidebar(() => setPortalMode('home'))"
        >
          <span class="sp-nav-icon">
            <img v-if="homeIconUrl" :src="homeIconUrl" alt="" class="sp-nav-icon-img" />
            <PortalIcon v-else name="dashboard" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Portal Home</span>
        </button>

        <button
          data-tour="school-nav-days"
          class="sp-nav-item"
          type="button"
          :disabled="!canAccessSchedulingPanels"
          :title="!canAccessSchedulingPanels ? schedulingDisabledReason : ''"
          :class="{ active: portalMode === 'days', disabled: !canAccessSchedulingPanels }"
          @click="navigateSidebar(openDaysPanel)"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('days', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('days', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="sessions" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Days / Schedule</span>
        </button>

        <button
          data-tour="school-nav-providers"
          class="sp-nav-item"
          type="button"
          :disabled="!canAccessSchedulingPanels"
          :title="!canAccessSchedulingPanels ? schedulingDisabledReason : ''"
          :class="{ active: portalMode === 'providers', disabled: !canAccessSchedulingPanels }"
          @click="navigateSidebar(openProvidersPanel)"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('providers', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('providers', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="providers" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Providers</span>
        </button>

        <button
          data-tour="school-nav-roster"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'roster' }"
          @click="navigateSidebar(() => openRosterPanel())"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('roster', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('roster', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="people" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">{{ isProvider ? 'My roster' : 'Roster' }}</span>
        </button>

        <button
          v-if="canAccessSkillBuildersSchoolProgramNav"
          data-tour="school-nav-skills"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'skills' }"
          @click="navigateSidebar(() => setPortalMode('skills'))"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('skills_groups', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('skills_groups', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="plan" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Skill Builders</span>
        </button>

        <button
          data-tour="school-nav-events"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'events' }"
          @click="navigateSidebar(openSchoolEventsPanel)"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('events', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('events', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <div v-else class="sp-nav-icon-fallback" aria-hidden="true">
              <PortalIcon name="events" />
            </div>
          </span>
          <span class="sp-nav-label">Events &amp; Important Dates</span>
        </button>

        <button
          data-tour="school-nav-calendar"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'calendar' }"
          @click="navigateSidebar(openSchoolCalendarPanel)"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('calendar', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('calendar', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <div v-else class="sp-nav-icon-fallback" aria-hidden="true">
              <PortalIcon name="sessions" />
            </div>
          </span>
          <span class="sp-nav-label">School Calendar</span>
        </button>

        <button
          data-tour="school-nav-staff"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'school_staff' }"
          @click="navigateSidebar(() => setPortalMode('school_staff'))"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('school_staff', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('school_staff', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="people" class="sp-nav-fallback" />
            <span
              v-if="Number(store.portalStats?.school_staff_count) > 0"
              class="sp-nav-badge"
              :title="`${store.portalStats.school_staff_count} staff`"
            >
              {{ store.portalStats.school_staff_count }}
            </span>
          </span>
          <span class="sp-nav-label">School Staff</span>
        </button>

        <button
          data-tour="school-nav-settings"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'settings' }"
          @click="navigateSidebar(() => setPortalMode('settings'))"
        >
          <span class="sp-nav-icon">
            <img v-if="settingsIconUrl" :src="settingsIconUrl" alt="" class="sp-nav-icon-img" />
            <PortalIcon v-else name="settings" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Settings</span>
        </button>

        <button
          data-tour="school-nav-docs"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'documents', 'sp-nav-item--waiver-pending': waiverGateLocked }"
          @click="navigateSidebar(() => setPortalMode('documents'))"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('public_documents', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('public_documents', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="documents" class="sp-nav-fallback" />
            <span v-if="waiverGateLocked" class="waiver-pending-badge waiver-pending-badge--sm" aria-label="1 action required">1</span>
          </span>
          <span class="sp-nav-label">Docs / Links</span>
        </button>

        <button
          data-tour="school-nav-faq"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'faq' }"
          @click="navigateSidebar(() => setPortalMode('faq'))"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('faq', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('faq', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="help" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">FAQ</span>
        </button>

        <button
          data-tour="school-nav-notifications"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'notifications' }"
          @click="navigateSidebar(openNotificationsPanel)"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('announcements', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('announcements', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="notifications" class="sp-nav-fallback" />
            <span
              v-if="notificationsUnreadCount > 0"
              class="sp-nav-badge pulse"
              :title="`${notificationsUnreadCount} unread`"
            >
              {{ notificationsUnreadCount }}
            </span>
          </span>
          <span class="sp-nav-label">Notifications</span>
        </button>

        <button
          data-tour="school-nav-help"
          class="sp-nav-item"
          type="button"
          @click="navigateSidebar(() => { showHelpDesk = true; })"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('contact_admin', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('contact_admin', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="support" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Contact Admin</span>
        </button>

        <button
          data-tour="school-nav-messages"
          class="sp-nav-item"
          type="button"
          :class="{ active: portalMode === 'messages' }"
          @click="navigateSidebar(openMessages)"
        >
          <span class="sp-nav-icon">
            <img
              :src="CONVERSA_ICON_URL"
              alt=""
              class="sp-nav-icon-img"
            />
            <span
              v-if="messagesUnreadCount > 0"
              class="sp-nav-badge pulse"
              :title="`${messagesUnreadCount} unread`"
            >
              {{ messagesUnreadCount }}
            </span>
          </span>
          <span class="sp-nav-label">Messages by Conversa</span>
        </button>

        <button
          data-tour="school-nav-digital-forms"
          class="sp-nav-item"
          type="button"
          @click="navigateSidebar(() => openIntakeModal('qr'))"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('parent_qr', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('parent_qr', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="forms" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Digital Forms</span>
        </button>

        <button
          v-if="canSeePrintablePacketHub"
          data-tour="school-nav-printable-forms"
          class="sp-nav-item"
          type="button"
          @click="navigateSidebar(() => openPrintableModal())"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('digital_forms', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('digital_forms', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <div v-else class="sp-nav-icon-fallback" aria-hidden="true">
              <PortalIcon name="documents" />
            </div>
          </span>
          <span class="sp-nav-label">Printable Forms</span>
        </button>

        <button
          data-tour="school-nav-upload"
          class="sp-nav-item"
          type="button"
          @click="navigateSidebar(() => { showUploadModal = true; })"
        >
          <span class="sp-nav-icon">
            <img
              v-if="brandingStore.getSchoolPortalCardIconUrl('upload_packet', cardIconOrg)"
              :src="brandingStore.getSchoolPortalCardIconUrl('upload_packet', cardIconOrg)"
              alt=""
              class="sp-nav-icon-img"
            />
            <PortalIcon v-else name="upload" class="sp-nav-fallback" />
          </span>
          <span class="sp-nav-label">Upload Packet</span>
        </button>
      </nav>

      <p v-if="agencyExitError" class="error-message" role="alert">{{ agencyExitError }}</p>
      <div v-if="canExitSchoolPortalShell" class="sp-sidebar-exit" aria-label="Leave school portal">
        <button type="button" :disabled="agencyExitBusy" @click="exitToAgencyWorkspace('dashboard')" class="sp-nav-item sp-nav-item--exit">
          <span class="sp-nav-icon" aria-hidden="true">←</span>
          <span class="sp-nav-label">My Dashboard</span>
        </button>
        <button
          v-if="canExitToAdminDashboard"
          type="button" :disabled="agencyExitBusy" @click="exitToAgencyWorkspace('admin-dashboard')"
          class="sp-nav-item sp-nav-item--exit"
        >
          <span class="sp-nav-icon" aria-hidden="true">⌂</span>
          <span class="sp-nav-label">Admin Dashboard</span>
        </button>
        <router-link
          v-if="canBackToSchools"
          :to="backToSchoolsPath"
          class="sp-nav-item sp-nav-item--exit"
        >
          <span class="sp-nav-icon" aria-hidden="true">⊞</span>
          <span class="sp-nav-label">School Overview</span>
        </router-link>
        <router-link
          v-if="canBackToSchools"
          :to="allSchoolPortalsPath"
          class="sp-nav-item sp-nav-item--exit"
        >
          <span class="sp-nav-icon" aria-hidden="true">🏫</span>
          <span class="sp-nav-label">All Schools</span>
        </router-link>
      </div>

      <div class="sp-sidebar-footer">
        <div class="sp-sidebar-school-row">
          <div class="sp-sidebar-footer-logo-wrap">
            <div v-if="schoolLogoUrl" class="sp-sidebar-footer-logo">
              <img :src="schoolLogoUrl" alt="" />
            </div>
            <div v-else class="sp-sidebar-footer-logo sp-sidebar-footer-logo-fallback" aria-hidden="true">
              {{ organizationDisplayName?.charAt(0) || 'S' }}
            </div>
            <button
              v-if="canShowSchoolSettingsButton"
              type="button"
              class="sp-sidebar-logo-edit"
              :title="schoolLogoUrl ? 'Change school logo' : 'Add school logo'"
              :aria-label="schoolLogoUrl ? 'Change school logo' : 'Add school logo'"
              :disabled="schoolLogoUploading"
              @click="triggerSchoolLogoUpload"
            >{{ schoolLogoUrl ? '✎' : '+' }}</button>
            <input
              ref="schoolLogoInputRef"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              class="sp-sidebar-logo-input"
              @change="onSchoolLogoSelected"
            />
          </div>
          <div class="sp-sidebar-school-meta">
            <div class="sp-sidebar-school-name">{{ organizationDisplayName }}</div>
            <div v-if="tenantBrandName" class="sp-sidebar-tenant-name">{{ tenantBrandName }}</div>
          </div>
        </div>
        <button
          type="button"
          class="sp-sidebar-collapse"
          :aria-label="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          :title="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          @click="toggleSidebarCollapsed"
        >
          <span aria-hidden="true">{{ sidebarCollapsed ? '›' : '‹' }}</span>
        </button>
      </div>
    </aside>

    <div class="sp-main">
      <header class="sp-topbar">
        <button
          type="button"
          class="sp-mobile-menu-btn"
          aria-label="Open navigation"
          @click="sidebarMobileOpen = true"
        >
          ☰
        </button>
        <img v-if="schoolLogoUrl" :src="schoolLogoUrl" alt="" class="sp-header-school-logo" />
        <div class="sp-topbar-titles">
          <h1 data-tour="school-header-title">{{ organizationDisplayName }} Portal</h1>
          <p class="sp-topbar-subtitle"><strong>{{ tenantBrandName }}</strong><span v-if="tenantBrandName"> · </span>SchoolCareBridge · Schedule + roster</p>
        </div>
        <div class="sp-topbar-right">
          <NavSearchBar v-if="authStore.isAuthenticated && !props.previewMode && !props.publicDemoToken && !onboardingDemoToken" />
          <DistrictScheduleLinkButton
            v-if="affiliatedAgencyId && canManageSchoolPortalBackofficeNav"
            :agency-id="affiliatedAgencyId"
          />
          <router-link
            v-if="canManageMarketingCampaigns"
            to="/admin/marketing-campaigns"
            class="btn btn-primary btn-sm sp-marketing-btn"
            title="Manage campaigns shown on this portal"
          >
            School Marketing Campaign
          </router-link>
          <a class="sp-mh4kidz-button" href="https://mh4kidz.org" target="_blank" rel="noopener noreferrer" aria-label="MH4Kidz (opens in a new tab)">
            <img src="/assets/mh4kidz/logo.webp" alt="MH4Kidz" />
          </a>
          <button
            v-if="isSchoolStaff"
            type="button"
            class="btn btn-secondary btn-sm tutorial-toggle"
            :class="{ active: tutorialStore.enabled }"
            :aria-pressed="tutorialStore.enabled ? 'true' : 'false'"
            @click="tutorialStore.setEnabled(!tutorialStore.enabled)"
            title="Guided walkthrough + hover tips. Turn off and back on to resume where you left off."
          >
            Tutorial {{ tutorialStore.enabled ? 'On' : 'Off' }}
          </button>
          <TestAccountSwitcher compact force-check />
          <button
            v-if="canExitSchoolPortalShell"
            type="button" :disabled="agencyExitBusy" @click="exitToAgencyWorkspace('dashboard')"
            class="sp-back-dashboard"
            title="Return to My Dashboard"
          >
            <span class="sp-back-dashboard__arrow" aria-hidden="true">←</span>
            <span class="sp-back-dashboard__label">My Dashboard</span>
          </button>
          <div v-if="authStore.user?.id" class="sp-user-chip">
            <div class="sp-user-avatar" aria-hidden="true">{{ portalUserInitials }}</div>
            <div class="sp-user-meta">
              <div class="sp-user-name">{{ portalUserDisplayName }}</div>
              <div class="sp-user-role">{{ portalUserRoleLabel }}</div>
            </div>
            <button
              v-if="isSchoolStaff && !isPreviewOrDemo"
              type="button"
              class="btn btn-secondary btn-sm"
              @click="authStore.logout()"
            >
              Logout
            </button>
          </div>
        </div>
      </header>

      <AnnouncementMarquee
        v-if="bannerTexts.length > 0"
        :items="bannerTexts"
        variant="brand"
        aria-label="School announcements banner"
        interactive
        class="sp-marquee"
        @activate="openNotificationsPanel"
      />

      <div v-if="portalBootstrapLoading" class="sp-inline-bootstrap-loading" role="status" aria-live="polite">
        <span class="sp-inline-bootstrap-spinner" aria-hidden="true"></span>
        <span>Loading portal…</span>
      </div>

      <SurveyPromptCard v-if="authStore.user?.id && !isPreviewOrDemo" :splash="true" />

      <ProviderSchoolProfile
        v-if="demoProfileProviderId && organizationId"
        :school-organization-id="organizationId"
        :provider-user-id="demoProfileProviderId"
        :school-name="organizationDisplayName"
        public-demo-mode
        @open-client="openClient"
      />

      <div v-else class="portal-content" :class="{ 'is-home': portalMode === 'home' }">
        <div class="top-row" data-tour="school-top-actions">
          <div class="top-left">
            <div class="section-kicker">{{ portalSectionLabel }}</div>
          </div>
          <div class="top-actions">
            <div class="top-actions-utils">
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                @click="setPortalMode('settings')"
                title="Your settings"
                aria-label="Your settings"
              >
                Settings
              </button>
              <button
                v-if="canShowSchoolSettingsButton"
                class="btn btn-secondary btn-sm settings-icon-btn"
                type="button"
                @click="openSchoolSettings"
                title="Organization settings"
                aria-label="Organization settings"
              >
                <img v-if="settingsIconUrl" :src="settingsIconUrl" alt="" class="btn-icon-img" />
                <PortalIcon v-else name="settings" class="sp-nav-fallback" />
              </button>
              <div class="codes-toggle" data-tour="school-codes-toggle">
                <button
                  class="btn btn-secondary btn-sm"
                  type="button"
                  @click="toggleClientLabelMode"
                  :title="codesPrivacyHelp"
                >
                  {{ clientLabelMode === 'codes' ? 'Show initials' : 'Show codes' }}
                </button>
                <button
                  class="btn btn-sm"
                  :class="isShowingFullNames ? 'btn-primary' : 'btn-secondary'"
                  type="button"
                  :title="fullNamesButtonTitle"
                  @click="onShowFullNamesClick"
                >
                  {{ fullNamesButtonLabel }}
                </button>
                <button
                  class="btn btn-secondary btn-sm codes-info"
                  type="button"
                  :title="codesPrivacyHelp"
                  @click="showCodesHelp = !showCodesHelp"
                >
                  i
                </button>
                <div v-if="showCodesHelp" class="codes-help" role="note">
                  {{ codesPrivacyHelp }}
                </div>
              </div>
            </div>
            <div class="top-actions-primary">
              <button
                v-if="canExitSchoolPortalShell"
                type="button" :disabled="agencyExitBusy" @click="exitToAgencyWorkspace('dashboard')"
                class="btn btn-secondary btn-sm"
              >
                My Dashboard
              </button>
              <button
                v-if="canExitSchoolPortalShell && canExitToAdminDashboard"
                type="button" :disabled="agencyExitBusy" @click="exitToAgencyWorkspace('admin-dashboard')"
                class="btn btn-secondary btn-sm"
              >
                Admin Dashboard
              </button>

              <div
                v-if="showAdminSchoolSwitcher"
                class="admin-school-switcher"
                v-click-outside="() => adminSchoolSwitcherOpen = false"
              >
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  @click="adminSchoolSwitcherOpen = !adminSchoolSwitcherOpen"
                >
                  <span class="switcher-title">Switch school</span>
                  <span class="caret" :class="{ open: adminSchoolSwitcherOpen }"></span>
                </button>
                <div v-if="adminSchoolSwitcherOpen" class="switcher-dropdown">
                  <div class="switcher-search-box">
                    <input type="text" v-model="adminSchoolSwitcherSearch" placeholder="Search schools..." class="form-control form-control-sm" />
                  </div>
                  <div class="switcher-list">
                    <button
                      v-for="school in adminSchoolsFiltered"
                      :key="school.slug"
                      type="button"
                      class="switcher-item"
                      @click="goToAdminSchool(school.slug)"
                    >
                      <img v-if="school.logo" :src="school.logo" class="switcher-item-logo" alt="" />
                      <span v-else class="switcher-item-logo-fallback">{{ school.initials }}</span>
                      <span class="switcher-item-name">{{ school.name }}</span>
                    </button>
                    <div v-if="!adminSchoolsFiltered.length" class="switcher-empty">
                      No schools found.
                    </div>
                  </div>
                  <div class="switcher-footer">
                    <router-link :to="backToSchoolsPath" class="switcher-footer-link" @click="adminSchoolSwitcherOpen = false">
                      School Overview
                    </router-link>
                  </div>
                </div>
              </div>
              <router-link
                v-if="canManageSchoolPortalBackofficeNav"
                :to="backToSchoolsPath"
                class="btn btn-secondary btn-sm"
              >
                School Overview
              </router-link>
              <router-link
                v-if="canManageSchoolPortalBackofficeNav"
                :to="allSchoolPortalsPath"
                class="btn btn-secondary btn-sm"
              >
                All Schools
              </router-link>
              <button
                v-if="authStore.user?.id && !isPreviewOrDemo"
                class="btn btn-primary btn-sm"
                type="button"
                @click="openAnnouncementModal"
              >
                Create announcement
              </button>
              <button
                v-if="isSuperAdmin && organizationId && !isPreviewOrDemo"
                class="btn btn-secondary btn-sm"
                type="button"
                @click="openAdminToolsModal"
              >
                Admin Tools
              </button>
              <button
                v-if="isFakeySchoolForSplashTest"
                class="btn btn-secondary btn-sm"
                type="button"
                @click="openWeeklySplashPreview"
              >
                Weekly splash
              </button>
              <button
                v-if="canManageSchoolEvents"
                class="btn btn-primary btn-sm"
                type="button"
                @click="openPostSchoolEvent()"
              >
                Add school event
              </button>
            </div>
          </div>
        </div>

        <div class="main-layout">
          <div class="main-content">
          <div v-if="portalMode === 'days'" class="days-top-wrap">
            <div class="days-daybar-center" data-tour="school-days-daybar">
              <SchoolDayBar v-model="store.selectedWeekday" :days="store.days" />
            </div>
            <div v-if="canAccessSchedulingPanels" class="days-client-find" role="search">
              <label class="sr-only" for="school-days-client-find">Find client on schedules</label>
              <input
                id="school-days-client-find"
                v-model="daysClientFindQuery"
                class="input days-client-find-input"
                type="search"
                autocomplete="off"
                placeholder="Find client (name or initials)…"
                @keydown.enter.prevent="runDaysClientFind"
              />
              <button class="btn btn-secondary btn-sm" type="button" :disabled="daysClientFindWorking" @click="runDaysClientFind">
                {{ daysClientFindWorking ? '…' : 'Find' }}
              </button>
              <span v-if="daysClientFindMessage" class="days-client-find-msg muted">{{ daysClientFindMessage }}</span>
            </div>
            <DaysProviderCapacityStrip
              v-if="store.selectedWeekday && canAccessSchedulingPanels"
              :weekday="store.selectedWeekday"
              :providers="store.dayProviders"
              :loading="store.dayProvidersLoading"
              @focus-provider="scrollToDaysProvider"
            />
          </div>
          <div v-if="portalMode === 'home'" class="home">
        <div class="home-hero">
          <div class="home-greeting-card">
            <div class="home-greeting-copy">
              <h2 class="home-greeting-title">{{ homeGreeting }}</h2>
              <p class="home-greeting-sub">Here’s what’s happening at {{ organizationDisplayName }} today.</p>
            </div>
          </div>
          <div class="home-snapshot" data-tour="school-home-snapshot">
            <div class="home-snapshot-grid">
              <button class="home-metric" type="button" @click="openNotificationsPanel">
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="notifications" /></span>
                <span class="home-metric-value">{{ notificationsUnreadCount }}</span>
                <span class="home-metric-label">Notifications</span>
              </button>
              <button
                class="home-metric"
                type="button"
                :disabled="!canAccessSchedulingPanels"
                :title="!canAccessSchedulingPanels ? schedulingDisabledReason : ''"
                @click="openDaysPanel"
              >
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="sessions" /></span>
                <span class="home-metric-value">{{ atGlance.days }}</span>
                <span class="home-metric-label">Days supported</span>
              </button>
              <button class="home-metric" type="button" @click="openRosterPanel()">
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="people" /></span>
                <span class="home-metric-value">{{ atGlance.clients }}</span>
                <span class="home-metric-label">Clients being seen</span>
              </button>
              <button
                class="home-metric"
                type="button"
                :disabled="!canAccessSchedulingPanels"
                :title="!canAccessSchedulingPanels ? schedulingDisabledReason : ''"
                @click="openProvidersPanel"
              >
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="tasks" /></span>
                <span class="home-metric-value">{{ atGlance.slots }}</span>
                <span class="home-metric-label">Slots available</span>
              </button>
              <button class="home-metric" type="button" @click="openRosterPanel('pending')">
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="child" /></span>
                <span class="home-metric-value">{{ atGlance.pending }}</span>
                <span class="home-metric-label">Pending clients</span>
              </button>
              <button type="button" class="home-metric" @click="portalMode='roster'; rosterStatusFilterKey=''; rosterActionFilterKey='paper_roi_review'"><span class="home-metric-value">{{ atGlance.packets }}</span><span class="home-metric-label">Paper packets awaiting ROI review</span></button>
              <button class="home-metric" type="button" @click="openRosterPanel('waitlist')">
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="sessions" /></span>
                <span class="home-metric-value">{{ atGlance.waitlist }}</span>
                <span class="home-metric-label">Waitlist clients</span>
              </button>
              <button class="home-metric" type="button" @click="setPortalMode('school_staff')">
                <span class="home-metric-icon" aria-hidden="true"><PortalIcon name="building" /></span>
                <span class="home-metric-value">{{ atGlance.staff }}</span>
                <span class="home-metric-label">School staff</span>
              </button>
            </div>
          </div>
        </div>

        <div class="home-sections-head">
          <h3 class="home-sections-title">Choose a section</h3>
          <p class="home-sections-sub muted">Open a workspace, or use the sidebar anytime.</p>
        </div>

        <div class="portal-section-groups" data-tour="school-home-cards">

          <!-- ── Scheduling & Coverage ────────────────────────────── -->
          <div class="section-group">
            <div class="section-group-label">Scheduling &amp; Coverage</div>
            <div class="dashboard-card-grid">
              <button
                data-tour="school-home-card-providers"
                class="dash-card"
                type="button"
                :disabled="!canAccessSchedulingPanels"
                :title="!canAccessSchedulingPanels ? schedulingDisabledReason : ''"
                :class="{ disabled: !canAccessSchedulingPanels }"
                @click="openProvidersPanel"
              >
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('providers', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('providers', cardIconOrg)"
                    alt="Providers icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="providers" /></div>
                </div>
                <div class="dash-card-title">Providers</div>
                <div class="dash-card-desc">View provider cards, profiles, and messages.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button
                data-tour="school-home-card-days"
                class="dash-card"
                type="button"
                :disabled="!canAccessSchedulingPanels"
                :title="!canAccessSchedulingPanels ? schedulingDisabledReason : ''"
                :class="{ disabled: !canAccessSchedulingPanels }"
                @click="openDaysPanel"
              >
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('days', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('days', cardIconOrg)"
                    alt="Days icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="sessions" /></div>
                </div>
                <div class="dash-card-title">Days</div>
                <div class="dash-card-desc">Choose a weekday and view schedules.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button data-tour="school-home-card-roster" class="dash-card dash-card-default-roster" type="button" @click="scrollToHomeRoster">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('roster', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('roster', cardIconOrg)"
                    alt="Roster icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="people" /></div>
                </div>
                <div class="dash-card-title">Roster</div>
                <div class="dash-card-desc">View and sort the client roster.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button
                v-if="canAccessSkillBuildersSchoolProgramNav"
                data-tour="school-home-card-skills"
                class="dash-card"
                type="button"
                @click="setPortalMode('skills')"
              >
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('skills_groups', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('skills_groups', cardIconOrg)"
                    alt="Skills groups icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="plan" /></div>
                </div>
                <div class="dash-card-title">Skill Builders</div>
                <div class="dash-card-desc">After-school program groups, meetings, providers, and participants.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>
            </div>
          </div>

          <!-- ── Events & Calendar ──────────────────────────────────── -->
          <div class="section-group">
            <div class="section-group-label">Events &amp; Calendar</div>
            <div class="dashboard-card-grid">
              <button data-tour="school-home-card-events" class="dash-card" type="button" @click="openSchoolEventsPanel">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('events', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('events', cardIconOrg)"
                    alt="Events icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true">
                    <PortalIcon name="events" />
                  </div>
                </div>
                <div class="dash-card-title">Events &amp; Important Dates</div>
                <div class="dash-card-desc">School events, breaks, and important dates, including shared district dates.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                  <span v-if="schoolPortalEvents.length" class="dash-card-badge">{{ schoolPortalEvents.length }}</span>
                </div>
              </button>

              <button data-tour="school-home-card-calendar" class="dash-card" type="button" @click="openSchoolCalendarPanel">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('calendar', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('calendar', cardIconOrg)"
                    alt="School calendar icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true">
                    <PortalIcon name="sessions" />
                  </div>
                </div>
                <div class="dash-card-title">School calendar</div>
                <div class="dash-card-desc">Month view of holidays, days off, and parent events for this school.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>
            </div>
          </div>

          <!-- ── Staff & Communication ─────────────────────────────── -->
          <div class="section-group">
            <div class="section-group-label">Staff &amp; Communication</div>
            <div class="dashboard-card-grid">
              <button data-tour="school-home-card-settings" class="dash-card" type="button" @click="setPortalMode('settings')">
                <div class="dash-card-icon">
                  <img v-if="settingsIconUrl" :src="settingsIconUrl" alt="Settings icon" class="dash-card-icon-img" />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="settings" /></div>
                </div>
                <div class="dash-card-title">Settings</div>
                <div class="dash-card-desc">Change your school group email subscription and notification settings.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button data-tour="school-home-card-staff" class="dash-card" type="button" @click="setPortalMode('school_staff')">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('school_staff', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('school_staff', cardIconOrg)"
                    alt="School staff icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="people" /></div>
                </div>
                <div class="dash-card-title">School staff</div>
                <div class="dash-card-desc">Manage linked school staff accounts and requests.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                  <span v-if="Number(store.portalStats?.school_staff_count) >= 0" class="dash-card-badge">
                    {{ Number(store.portalStats?.school_staff_count || 0) }}
                  </span>
                </div>
              </button>

              <button data-tour="school-home-card-notifications" class="dash-card" type="button" @click="openLatestSchoolNotification">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('announcements', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('announcements', cardIconOrg)"
                    alt="Announcements icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="notifications" /></div>
                </div>
                <div class="dash-card-title">Notifications</div>
                <div class="dash-card-desc">
                  {{ notificationsNewestSnippet || 'School-wide updates and notifications.' }}
                </div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                  <span v-if="notificationsUnreadCount > 0" class="dash-card-badge dash-card-badge-pulse" :title="`${notificationsUnreadCount} unread`">
                    {{ notificationsUnreadCount }}
                  </span>
                </div>
              </button>

              <button data-tour="school-home-card-messages" class="dash-card" type="button" @click="openMessages">
                <div class="dash-card-icon">
                  <img
                    :src="CONVERSA_ICON_URL"
                    alt="Messages by Conversa icon"
                    class="dash-card-icon-img"
                  />
                </div>
                <div class="dash-card-title">Messages by Conversa</div>
                <div class="dash-card-desc">Chat with providers and school staff. New messages appear here.</div>
                <div class="dash-card-meta">
                  <span v-if="messagesUnreadCount > 0" class="dash-card-badge dash-card-badge-pulse" :title="`${messagesUnreadCount} unread`">
                    {{ messagesUnreadCount }}
                  </span>
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button data-tour="school-home-card-help" class="dash-card" type="button" @click="showHelpDesk = true">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('contact_admin', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('contact_admin', cardIconOrg)"
                    alt="Contact admin icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="support" /></div>
                </div>
                <div class="dash-card-title">Contact admin</div>
                <div class="dash-card-desc">Send a message to agency staff.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>
            </div>
          </div>

          <!-- ── Resources ─────────────────────────────────────────── -->
          <div class="section-group">
            <div class="section-group-label">Resources</div>
            <div class="dashboard-card-grid">
              <button
                data-tour="school-home-card-docs"
                class="dash-card"
                :class="{ 'dash-card--waiver-pending': waiverGateLocked }"
                type="button"
                @click="setPortalMode('documents')"
              >
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('public_documents', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('public_documents', cardIconOrg)"
                    alt="Public documents icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="documents" /></div>
                  <span v-if="waiverGateLocked" class="waiver-pending-badge" aria-label="1 action required">1</span>
                </div>
                <div class="dash-card-title">Docs / Links</div>
                <div class="dash-card-desc">Shared calendars and school-wide reference docs/links.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button data-tour="school-home-card-faq" class="dash-card" type="button" @click="setPortalMode('faq')">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('faq', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('faq', cardIconOrg)"
                    alt="FAQ icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="help" /></div>
                </div>
                <div class="dash-card-title">FAQ</div>
                <div class="dash-card-desc">Common questions and answers.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>
            </div>
          </div>

          <!-- ── Enrollment ─────────────────────────────────────────── -->
          <div class="section-group">
            <div class="section-group-label">Enrollment</div>
            <div class="dashboard-card-grid">
              <button
                data-tour="school-home-card-digital-intake"
                class="dash-card"
                :class="{ 'dash-card-pulse': shouldPulseDigitalForms }"
                type="button"
                @click="openIntakeModal('qr')"
              >
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('parent_qr', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('parent_qr', cardIconOrg)"
                    alt="Digital enrollment icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="forms" /></div>
                </div>
                <div class="dash-card-title">Digital enrollment</div>
                <div class="dash-card-desc">Share one link or QR code for families to enroll in English or Spanish.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>

              <button data-tour="school-home-card-upload" class="dash-card" type="button" @click="showUploadModal = true">
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('upload_packet', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('upload_packet', cardIconOrg)"
                    alt="Upload packet icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true"><PortalIcon name="upload" /></div>
                </div>
                <div class="dash-card-title">Upload packet</div>
                <div class="dash-card-desc">Upload a referral packet (no PHI exposed on portal).</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Upload ›</span>
                </div>
              </button>

              <button
                v-if="canSeePrintablePacketHub"
                class="dash-card"
                type="button"
                data-tour="school-home-card-manage-digital-intakes"
                @click="openPrintableModal()"
              >
                <div class="dash-card-icon">
                  <img
                    v-if="brandingStore.getSchoolPortalCardIconUrl('digital_forms', cardIconOrg)"
                    :src="brandingStore.getSchoolPortalCardIconUrl('digital_forms', cardIconOrg)"
                    alt="Referral packet hub icon"
                    class="dash-card-icon-img"
                  />
                  <div v-else class="dash-card-icon-fallback" aria-hidden="true">
                    <PortalIcon name="documents" />
                  </div>
                </div>
                <div class="dash-card-title">Printable Forms</div>
                <div class="dash-card-desc">View and download the EN/ES printable referral packet for parents.</div>
                <div class="dash-card-meta">
                  <span class="dash-card-cta">Open ›</span>
                </div>
              </button>
            </div>
          </div>

        </div>

        <div ref="homeRosterEl" class="home-roster" data-tour="school-home-roster">
          <div class="roster-header">
            <div class="roster-header-title-row">
              <h2 style="margin: 0;">{{ isProvider ? 'My roster' : 'School roster' }}</h2>
              <span class="school-year-pill">{{ currentSchoolYearLabel }} school year</span>
            </div>
            <div class="muted roster-header-sub">
              {{ isProvider ? 'My assigned clients (restricted fields)' : 'Assigned + unassigned (restricted fields)' }}
              <span class="roster-header-sep">·</span>
              <button type="button" class="btn-link" @click="openRosterPanel()">View prior school years on Roster</button>
            </div>
          </div>
          <ClientListGrid
            v-if="organizationId"
            :organization-slug="organizationSlug"
            :organization-id="organizationId"
            :organization-name="organizationDisplayName || organizationName"
            :roster-scope="isProvider ? 'provider' : 'school'"
            school-year-filter="current"
            :client-label-mode="clientLabelMode"
            :waitlist-school-count="waitlistSchoolCount"
            :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
            edit-mode="inline"
            :show-search="true"
            search-placeholder="Search roster…"
            @edit-client="openAdminClientEditor"
            @open-availability-request="openAvailabilityRequest"
          />
          <div v-else class="empty-state">Organization not loaded.</div>

          <div
            v-if="isSuperAdmin && organizationId && !isProvider"
            class="roster-role-previews"
            style="margin-top: 28px; display: grid; gap: 24px;"
          >
            <section class="roster-role-preview">
              <div class="roster-header">
                <h3 style="margin: 0;">School staff view</h3>
                <div class="muted">How school staff see this roster. Missing a client? Check the prior year.</div>
              </div>
              <ClientListGrid
                :organization-slug="organizationSlug"
                :organization-id="organizationId"
                :organization-name="organizationDisplayName || organizationName"
                roster-scope="school"
                view-as-role="school_staff"
                :preview-mode="true"
                school-year-filter="current"
                :client-label-mode="clientLabelMode"
                :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
                edit-mode="inline"
              />
            </section>
            <section class="roster-role-preview">
              <div class="roster-header">
                <h3 style="margin: 0;">Provider view</h3>
                <div class="muted">
                  Per-client Action / Next Step as providers see it. Superadmin can click an action to complete it.
                  Missing a client? Check the prior year.
                </div>
              </div>
              <ClientListGrid
                :organization-slug="organizationSlug"
                :organization-id="organizationId"
                :organization-name="organizationDisplayName || organizationName"
                roster-scope="school"
                view-as-role="provider"
                :preview-mode="true"
                school-year-filter="current"
                :client-label-mode="clientLabelMode"
                :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
                edit-mode="inline"
              />
            </section>
          </div>
        </div>
          </div>

          <div v-else-if="portalMode === 'days'">
        <div data-tour="school-days-panel">
          <div v-if="!store.selectedWeekday" class="empty-state center">
            Select a weekday to view schedules.
          </div>
          <DayPanel
            v-else-if="organizationId"
            :weekday="store.selectedWeekday"
            :school-organization-id="organizationId"
            :providers="store.dayProviders"
            :eligible-providers="store.eligibleProvidersForSelectedDay"
            :loading-providers="store.dayProvidersLoading"
            :providers-error="store.dayProvidersError"
            :panel-for="panelFor"
            :client-label-mode="clientLabelMode"
            :current-user-id="authStore.user?.id || null"
            :current-user-role="authStore.user?.role || ''"
            :highlight-client-id="daysHighlightClientId"
            :highlight-provider-user-id="daysHighlightProviderUserId"
            :provider-view-mode="isProvider"
            :can-manage-day-providers="canAddSchoolProviders"
            @add-day="handleAddDay"
            @add-provider="handleAddProvider"
            @open-client="openClient"
            @save-slots="handleSaveSlots"
            @move-slot="handleMoveSlot"
            @open-provider="goToProviderSchoolProfile"
            @request-availability="openAvailabilityRequest"
          />
          <div v-else class="empty-state">Organization not loaded.</div>
        </div>
          </div>

          <div v-else-if="portalMode === 'providers'">
        <div data-tour="school-providers-panel">
          <ProvidersDirectoryPanel
            v-if="organizationId"
            :school-organization-id="organizationId"
            :organization-slug="organizationSlug"
            :parent-agency-id="affiliatedAgencyId"
            :providers="store.eligibleProviders"
            :loading="store.eligibleProvidersLoading"
            :current-user-role="roleNorm"
            :can-add-provider="canAddSchoolProviders"
            @open-provider="goToProviderSchoolProfile"
            @message-provider="messageProvider"
            @provider-added="onSchoolProviderAdded"
          />
        </div>
          </div>

      <SkillsGroupsPanel
        v-else-if="portalMode === 'skills' && organizationId && canAccessSkillBuildersSchoolProgramNav"
        :organization-id="organizationId"
        :organization-slug="organizationSlug"
        :organization-display-name="organizationDisplayName || organizationName"
        :client-label-mode="clientLabelMode"
        :focus-unassigned="skillsUnassignedOnly"
      />

          <div v-else-if="portalMode === 'events'">
        <div data-tour="school-events-panel" class="school-events-panel">
          <div class="roster-header">
            <div>
              <h2>Events &amp; Important Dates</h2>
              <p class="muted">
                <template v-if="canRequestSchoolEventAssignment">
                  Open a staffable event to request assignment. An administrator will approve or deny your request.
                </template>
                <template v-else>
                  Upcoming school dates and events. Open the calendar for a month view.
                </template>
              </p>
            </div>
            <button
              v-if="canManageSchoolEvents"
              class="btn btn-primary btn-sm"
              type="button"
              @click="openPostSchoolEvent()"
            >
              + Add date or event
            </button>
          </div>
          <div v-if="schoolPortalEventsLoading" class="empty-state">Loading events…</div>
          <div v-else-if="schoolPortalEventsError" class="empty-state" role="alert">
            <p>{{ schoolPortalEventsError }}</p>
            <button type="button" class="btn btn-secondary btn-sm" @click="loadSchoolPortalEvents">Try again</button>
          </div>
          <ul v-else-if="schoolPortalEvents.length" class="school-events-list">
            <li v-for="ev in sortedSchoolPortalEvents" :key="ev.id" class="school-event-row">
              <div class="school-event-date" aria-hidden="true">
                <span>{{ new Date(ev.startsAt).toLocaleDateString('en-US', { month: 'short', timeZone: ev.timezone || 'America/Denver' }) }}</span>
                <strong>{{ new Date(ev.startsAt).toLocaleDateString('en-US', { day: 'numeric', timeZone: ev.timezone || 'America/Denver' }) }}</strong>
              </div>
              <div class="school-event-main">
                <strong>
                  {{ ev.title }}
                  <span
                    v-if="ev.schoolEventStatus && ev.schoolEventStatus !== 'scheduled'"
                    class="school-event-status"
                    :class="ev.schoolEventStatus"
                  >{{ formatSchoolEventStatus(ev.schoolEventStatus) }}</span>
                </strong>
                <span class="muted">
                  {{ formatSchoolEventWhen(ev) }}
                  <template v-if="formatSchoolEventReportBy(ev)"> · {{ formatSchoolEventReportBy(ev) }}</template>
                  · {{ formatSchoolEventCategory(ev.category) }}
                  · {{ ev.schoolEventStatus === 'canceled' ? 'Canceled' : (ev.isActive ? 'Published' : 'Inactive') }}
                  <template v-if="ev.outreachTableInvited"> · Outreach staffing</template>
                  <template v-if="isStaffableSchoolEvent(ev)">
                    ·
                    <template v-if="ev.currentUserAssigned || Number(ev.providersAssigned || 0) > 0">
                      {{ Number(ev.providersAssigned || 0) }}/{{ Number(ev.providersRequested || ev.minProvidersPerSession || 1) }} assigned
                    </template>
                    <template v-else>Open for staffing</template>
                  </template>
                  <template v-if="(ev.assignedProviders || []).length">
                    · {{ (ev.assignedProviders || []).map((p) => p.name).join(', ') }}
                  </template>
                </span>
              </div>
              <div class="school-event-actions">
                <button
                  v-if="canRequestSchoolEventAssignment && isStaffableSchoolEvent(ev)"
                  type="button"
                  class="btn btn-sm"
                  :class="ev.currentUserAssigned ? 'btn-secondary' : 'btn-primary'"
                  @click="openSchoolEventStaffing(ev)"
                >
                  {{ schoolEventAssignmentButtonLabel(ev) }}
                </button>
                <button
                  v-if="canManageSchoolEvents"
                  type="button"
                  class="btn btn-secondary btn-sm"
                  @click="openEditSchoolEvent(ev)"
                >
                  Edit
                </button>
                <button
                  v-if="canDeleteSchoolEvents"
                  type="button"
                  class="btn btn-secondary btn-sm school-event-delete"
                  :disabled="deletingSchoolEventId === ev.id"
                  @click="deleteSchoolEvent(ev)"
                >
                  {{ deletingSchoolEventId === ev.id ? 'Deleting…' : 'Delete' }}
                </button>
              </div>
            </li>
          </ul>
          <div v-else class="empty-state school-events-empty">
            <p>No events or important dates posted yet.</p>
            <button
              v-if="canManageSchoolEvents"
              type="button"
              class="btn btn-primary"
              @click="openPostSchoolEvent()"
            >
              + Add date or event
            </button>
          </div>
        </div>
          </div>

          <div v-else-if="portalMode === 'calendar'">
            <div v-if="!organizationId" class="empty-state">Organization not loaded.</div>
            <SchoolPortalCalendarPanel
              v-else
              ref="schoolCalendarPanelRef"
              :school-organization-id="organizationId"
              :can-manage="canManageSchoolEvents"
              :can-request-assignment="canRequestSchoolEventAssignment"
              :external-events="schoolPortalEvents"
              @add-event="onCalendarAddEvent"
              @edit-event="onCalendarEditEvent"
              @request-assignment="openSchoolEventStaffing"
              @request-reload="loadSchoolPortalEvents"
            />
          </div>

          <div v-else-if="portalMode === 'school_staff'">
        <div data-tour="school-staff-panel">
          <div v-if="!organizationId" class="empty-state">Organization not loaded.</div>
          <SchoolStaffPanel
            v-else
            :school-organization-id="organizationId"
            :school-name="organizationName"
            :show-codes-button="true"
            :client-label-mode="clientLabelMode"
            :show-school-switcher="showAdminSchoolSwitcher"
            :codes-privacy-help="codesPrivacyHelp"
            @toggle-client-label-mode="toggleClientLabelMode"
            @open-school-switcher="adminSchoolSwitcherOpen = true"
          />
        </div>
          </div>

          <div v-else-if="portalMode === 'settings'">
          <div v-if="showSchoolSelector" class="school-selector-wrap">
            <label for="school-selector" class="school-selector-label">School:</label>
            <select
              id="school-selector"
              v-model="selectedSchoolSlug"
              class="school-selector"
              aria-label="Switch school"
              @change="onSchoolSelect"
            >
              <option
                v-for="school in schoolStaffSchools"
                :key="school.slug"
                :value="school.slug"
              >
                {{ school.name }}
              </option>
            </select>
          </div>
            <div data-tour="school-settings-panel">
              <div v-if="!organizationId" class="empty-state">Organization not loaded.</div>
              <SchoolPortalSettingsPanel
                v-else
                :school-organization-id="organizationId"
                :read-only="isPreviewOrDemo"
              />
            </div>
          </div>

          <div v-else-if="portalMode === 'documents'">
        <div data-tour="school-docs-panel">
          <div v-if="!organizationId" class="empty-state">Organization not loaded.</div>
          <div v-else>
            <SchoolMyDocumentsPanel
              v-if="isSchoolStaff"
              :organization-id="organizationId"
            />
            <PublicDocumentsPanel
              :school-organization-id="organizationId"
              :organization-slug="organizationSlug"
            />
          </div>
        </div>
          </div>

          <div v-else-if="portalMode === 'faq'">
        <div data-tour="school-faq-panel">
          <div v-if="!organizationId" class="empty-state">Organization not loaded.</div>
          <FaqPanel v-else :school-organization-id="organizationId" />
        </div>
          </div>

          <div v-else-if="portalMode === 'roster'" class="roster">
        <div class="roster-header" data-tour="school-roster-header">
          <div class="roster-header-title-row">
            <h2 style="margin: 0;">{{ isProvider ? 'My roster' : 'School roster' }}</h2>
            <label v-if="priorSchoolYearOptions.length" class="school-year-picker">
              <span class="school-year-picker-label">Prior school year</span>
              <select v-model="rosterSchoolYearSelection" class="filter-select">
                <option value="current">Current ({{ currentSchoolYearLabel }})</option>
                <option v-for="y in priorSchoolYearOptions" :key="y" :value="y">{{ y }}</option>
              </select>
            </label>
            <span v-else class="school-year-pill">{{ currentSchoolYearLabel }} school year</span>
          </div>
          <div class="muted roster-header-sub">
            {{ rosterSchoolYearSelection === 'current'
              ? `Showing the ${currentSchoolYearLabel} school year.`
              : `Showing the ${rosterSchoolYearSelection} school year.` }}
            {{ isProvider ? 'My assigned clients (restricted fields).' : 'Assigned + unassigned (restricted fields).' }}
          </div>
        </div>
        <div data-tour="school-roster-panel">
          <ClientListGrid
            v-if="organizationId"
            :organization-slug="organizationSlug"
            :organization-id="organizationId"
            :organization-name="organizationDisplayName || organizationName"
            :roster-scope="isProvider ? 'provider' : 'school'"
            :school-year-filter="rosterSchoolYearFilterParam"
            :client-label-mode="clientLabelMode"
            :waitlist-school-count="waitlistSchoolCount"
            :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
            edit-mode="inline"
            v-model:statusFilterKey="rosterStatusFilterKey"
            v-model:actionFilterKey="rosterActionFilterKey"
            @edit-client="openAdminClientEditor"
            @open-availability-request="openAvailabilityRequest"
          />
          <div v-else class="empty-state">Organization not loaded.</div>
        </div>

        <!-- Superadmin: how school staff / providers see this roster (read-only preview) -->
        <div
          v-if="isSuperAdmin && organizationId && !isProvider"
          class="roster-role-previews"
          style="margin-top: 28px; display: grid; gap: 24px;"
        >
          <section class="roster-role-preview" data-tour="school-roster-as-school-staff">
            <div class="roster-header">
              <h3 style="margin: 0;">School staff view</h3>
              <div class="muted">Status + schedule only (no Action / Readiness). Soft ROI — docs pause when expired. Missing a client? Check the prior year.</div>
            </div>
            <ClientListGrid
              :organization-slug="organizationSlug"
              :organization-id="organizationId"
              :organization-name="organizationDisplayName || organizationName"
              roster-scope="school"
              view-as-role="school_staff"
              :preview-mode="true"
              :school-year-filter="rosterSchoolYearFilterParam"
              :client-label-mode="clientLabelMode"
              :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
              edit-mode="inline"
            />
          </section>
          <section class="roster-role-preview" data-tour="school-roster-as-provider">
            <div class="roster-header">
              <h3 style="margin: 0;">Provider view</h3>
              <div class="muted">
                Status + Action / Next Step as providers see it. This preview is the full school roster;
                a signed-in provider only sees clients assigned to them plus anyone they terminated this year.
                Missing a client? Check the prior year.
              </div>
            </div>
            <ClientListGrid
              :organization-slug="organizationSlug"
              :organization-id="organizationId"
              :organization-name="organizationDisplayName || organizationName"
              roster-scope="school"
              view-as-role="provider"
              :preview-mode="true"
              :school-year-filter="rosterSchoolYearFilterParam"
              :client-label-mode="clientLabelMode"
              :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
              edit-mode="inline"
            />
          </section>
        </div>
          </div>

          <div v-else-if="portalMode === 'messages'">
            <SchoolPortalMessagesPanel
              v-if="organizationId"
              :school-organization-id="organizationId"
              :providers="store.eligibleProviders"
              :providers-loading="store.eligibleProvidersLoading"
              @unread-update="messagesUnreadCount = $event"
            />
            <div v-else class="empty-state">Organization not loaded.</div>
          </div>

          <div v-else-if="portalMode === 'notifications'">
            <SchoolNotificationsPanel
              v-if="organizationId"
              :school-organization-id="organizationId"
              :client-label-mode="clientLabelMode"
              :initial-filter="notificationsFilter"
              :initial-create-open="notificationsCreateOpen"
              @close="setPortalMode('home')"
              @updated="onNotificationsUpdated"
              @open-ticket="openTicketFromNotification"
              @open-client="openClientFromNotification"
            />
            <div v-else class="empty-state">Organization not loaded.</div>
          </div>

          <!-- ── Referral Packet Hub panel ─────────────────────────────────── -->
          <div v-else-if="portalMode === 'printable_packets'">
            <div v-if="!organizationId" class="empty-state">Organization not loaded.</div>
            <div v-else class="printable-hub-panel">

              <!-- warning banner -->
              <div class="printable-hub-notice">
                <span class="printable-hub-notice-icon" aria-hidden="true">🖨️</span>
                <div>
                  <strong>For printing only.</strong>
                  These are paper-form versions of the school referral packet.
                  Do not share digitally unless on a device whose sole purpose is to print and submit.
                  Completed paper forms must be returned via the
                  <button class="printable-hub-inline-btn" type="button" @click="showUploadModal = true">Upload Packet</button>
                  function.
                </div>
              </div>

              <div v-if="printablePacketError" class="printable-hub-error">{{ printablePacketError }}</div>

              <!-- packet rows -->
              <div class="printable-hub-cards">
                <!-- English -->
                <div class="printable-hub-card">
                  <div class="printable-hub-card-header">
                    <span class="printable-hub-lang-badge printable-hub-lang-en">EN</span>
                    <div class="printable-hub-card-title">Referral Packet — English</div>
                  </div>
                  <div class="printable-hub-card-body">
                    <div class="printable-hub-qr-wrap">
                      <img
                        v-if="printablePacketQr.en"
                        :src="printablePacketQr.en"
                        alt="QR code for English printable packet"
                        class="printable-hub-qr"
                      />
                      <div v-else class="printable-hub-qr-placeholder">Generating QR…</div>
                      <div class="printable-hub-qr-hint">Scan to open on another device<br>(must be logged in to portal)</div>
                    </div>
                    <div class="printable-hub-actions">
                      <button
                        class="btn btn-primary btn-sm"
                        type="button"
                        :disabled="printablePacketLoading.en"
                        @click="openPrintablePacket('en')"
                      >
                        {{ printablePacketLoading.en ? 'Opening…' : 'View' }}
                      </button>
                      <button
                        class="btn btn-secondary btn-sm"
                        type="button"
                        :disabled="printablePacketLoading.en"
                        @click="printPrintablePacket('en')"
                      >
                        {{ printablePacketLoading.en ? 'Preparing…' : 'Print' }}
                      </button>
                      <button
                        class="btn btn-secondary btn-sm"
                        type="button"
                        :disabled="printablePacketLoading.en"
                        @click="downloadPrintablePacket('en')"
                      >
                        {{ printablePacketLoading.en ? 'Downloading…' : 'Download PDF' }}
                      </button>
                    </div>
                  </div>
                </div>

                <!-- Spanish -->
                <div class="printable-hub-card">
                  <div class="printable-hub-card-header">
                    <span class="printable-hub-lang-badge printable-hub-lang-es">ES</span>
                    <div class="printable-hub-card-title">Paquete de Referencia — Español</div>
                  </div>
                  <div class="printable-hub-card-body">
                    <div class="printable-hub-qr-wrap">
                      <img
                        v-if="printablePacketQr.es"
                        :src="printablePacketQr.es"
                        alt="QR code for Spanish printable packet"
                        class="printable-hub-qr"
                      />
                      <div v-else class="printable-hub-qr-placeholder">Generating QR…</div>
                      <div class="printable-hub-qr-hint">Scan to open on another device<br>(must be logged in to portal)</div>
                    </div>
                    <div class="printable-hub-actions">
                      <button
                        class="btn btn-primary btn-sm"
                        type="button"
                        :disabled="printablePacketLoading.es"
                        @click="openPrintablePacket('es')"
                      >
                        {{ printablePacketLoading.es ? 'Opening…' : 'View' }}
                      </button>
                      <button
                        class="btn btn-secondary btn-sm"
                        type="button"
                        :disabled="printablePacketLoading.es"
                        @click="printPrintablePacket('es')"
                      >
                        {{ printablePacketLoading.es ? 'Preparing…' : 'Print' }}
                      </button>
                      <button
                        class="btn btn-secondary btn-sm"
                        type="button"
                        :disabled="printablePacketLoading.es"
                        @click="downloadPrintablePacket('es')"
                      >
                        {{ printablePacketLoading.es ? 'Downloading…' : 'Download PDF' }}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <!-- digital forms footer link -->
              <div class="printable-hub-footer">
                Looking for digital forms instead?
                <button class="printable-hub-inline-btn" type="button" @click="openIntakeModal('qr')">
                  Open Digital Forms ›
                </button>
              </div>

            </div>
          </div>

          <div v-else class="empty-state">Organization not loaded.</div>
          </div>
        </div>
      </div>
    </div>

    <ClientModal
      v-if="selectedClient && organizationId"
      :client="selectedClient"
      :initial-pane="notificationClientPane || (route.query.pane === 'documents' ? 'documents' : null)"
      :school-organization-id="organizationId"
      :organization-slug="organizationSlug"
      :parent-agency-id="affiliatedAgencyId ? Number(affiliatedAgencyId) : null"
      :can-edit-action="canEditClientActions"
      :show-checklist-action="false"
      @open-edit="openClientEditorFromModal"
      @open-checklist="openChecklistFromModal"
      @client-updated="onPortalModalClientUpdated"
      @close="selectedClient = null"
    />

    <ClientDetailPanel
      v-if="adminSelectedClient"
      :client="adminSelectedClient"
      :school-organization-id="organizationId"
      :can-manage-school-assignments="canEditClientActions"
      :initial-tab="adminClientActiveTab"
      :current-client-index="adminClientCurrentIndex"
      :navigation-count="adminClientNavigationIds.length"
      @navigate="navigateAdminClient"
      @tab-change="handleAdminClientTabChange"
      @close="closeAdminClientEditor"
      @updated="handleAdminClientUpdated"
    />

    <QuickChecklistModal
      v-if="quickChecklistClient"
      :client="quickChecklistClient"
      @close="quickChecklistClient = null"
      @saved="loadNotificationsPreview"
    />

    <SchoolHelpDeskModal
      v-if="showHelpDesk && organizationId"
      :initial-ticket-id="helpDeskTicketId"
      :schoolOrganizationId="organizationId"
      @close="showHelpDesk = false; helpDeskTicketId = null"
    />

    <PostSchoolEventModal
      v-if="showPostSchoolEvent && organizationId"
      :school-organization-id="organizationId"
      :school-name="organizationName || organizationDisplayName || ''"
      :agency-id="affiliatedAgencyId"
      :initial-category="postSchoolEventCategory"
      :initial-date="postSchoolEventDate"
      :locked-category="!!postSchoolEventToken"
      :post-token="postSchoolEventToken"
      :edit-event="editingSchoolEvent"
      @close="closePostSchoolEvent"
      @saved="handleSchoolEventSaved"
      @deleted="handleSchoolEventSaved"
    />

    <div
      v-if="staffingEvent && schoolEventStaffingAgencyId"
      class="school-event-staffing-backdrop"
      @click.self="closeSchoolEventStaffing"
    >
      <SchoolEventStaffingPanel
        class="school-event-staffing-drawer"
        :event="staffingEvent"
        :agency-id="schoolEventStaffingAgencyId"
        @close="closeSchoolEventStaffing"
        @changed="onSchoolEventStaffingChanged"
      />
    </div>

    <SchoolEventPromptModal
      v-if="showSchoolEventPrompt && organizationId"
      :organization-id="organizationId"
      :category="schoolEventPromptCategory"
      :year="schoolEventPromptYear"
      @close="showSchoolEventPrompt = false"
      @post="openPostSchoolEventFromPrompt"
    />

    <div v-if="showFullNameWarning" class="modal-overlay" @click.self="cancelFullNameReveal">
      <div class="modal hipaa-full-name-modal" role="dialog" aria-labelledby="hipaa-full-name-title" @click.stop>
        <div class="modal-header">
          <strong id="hipaa-full-name-title">Show full names</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="cancelFullNameReveal">Cancel</button>
        </div>
        <div class="modal-body">
          <p class="hipaa-full-name-warn">
            Displaying full student names can significantly increase the inadvertent display of HIPAA-protected information
            on this screen, in screenshots, and to anyone who can see your display.
          </p>
          <p class="muted">
            Full names stay visible for 10 minutes, then labels return to initials or codes. You can turn names on again
            after that by repeating this acknowledgment.
          </p>
          <label class="hipaa-full-name-ack">
            <input v-model="fullNameAcknowledged" type="checkbox" />
            <span>I understand this risk and still want to display full names for 10 minutes.</span>
          </label>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" type="button" @click="cancelFullNameReveal">Cancel</button>
          <button
            class="btn btn-primary"
            type="button"
            :disabled="!fullNameAcknowledged"
            @click="confirmFullNameReveal"
          >
            Show full names for 10 minutes
          </button>
        </div>
      </div>
    </div>
    <div v-if="showAnnouncementModal" class="modal-overlay" @click.self="closeAnnouncementModal">
      <div class="modal school-announcement-modal" @click.stop>
        <div class="modal-header">
          <strong>Create announcement</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeAnnouncementModal" :disabled="announcementCreating">
            Close
          </button>
        </div>
        <div class="modal-body">
          <div class="muted" style="margin-bottom: 12px;">
            Post a scrolling school-wide banner without leaving this page.
          </div>
          <div class="announcement-form-grid">
            <label class="announcement-field">
              <span class="announcement-field-label">Title (optional)</span>
              <input
                v-model="announcementDraftTitle"
                class="announcement-input"
                type="text"
                maxlength="255"
                placeholder="e.g., School closed Monday"
              />
            </label>
            <label class="announcement-field">
              <span class="announcement-field-label">Starts</span>
              <input v-model="announcementDraftStartsAt" class="announcement-input" type="datetime-local" />
            </label>
            <label class="announcement-field">
              <span class="announcement-field-label">Ends (max 2 weeks)</span>
              <input v-model="announcementDraftEndsAt" class="announcement-input" type="datetime-local" />
            </label>
            <label class="announcement-field announcement-field-wide">
              <span class="announcement-field-label">Message</span>
              <textarea
                v-model="announcementDraftMessage"
                class="announcement-textarea"
                rows="4"
                maxlength="1200"
                placeholder="Type announcement..."
              />
            </label>
          </div>
          <div v-if="announcementCreateError" class="error" style="margin-top: 12px;">{{ announcementCreateError }}</div>
          <div v-if="announcementCreateSuccess" class="muted" style="margin-top: 12px; color: #065f46;">{{ announcementCreateSuccess }}</div>
          <div class="actions" style="margin-top: 16px;">
            <button
              class="btn btn-primary btn-sm"
              type="button"
              :disabled="announcementCreating || !canSubmitAnnouncement"
              @click="submitAnnouncementModal"
            >
              {{ announcementCreating ? 'Posting…' : 'Post announcement' }}
            </button>
            <button class="btn btn-secondary btn-sm" type="button" @click="closeAnnouncementModal" :disabled="announcementCreating">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>

    <section v-if="schoolOnboardingPhase?.activity?.length" class="card" style="margin:1rem 0;padding:1rem">
      <details><summary>School onboarding activity and emails</summary>
        <SchoolOnboardingActivity :events="schoolOnboardingPhase.activity" />
      </details>
    </section>

    <!-- Waiver nudge: auto-shown once per session on load, and on gated-content clicks -->
    <teleport to="body">
      <transition name="waiver-nudge-fade">
        <div
          v-if="showWaiverNudge"
          class="waiver-nudge-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Waiver signature required"
          @click.self="dismissWaiverNudge"
        >
          <div class="waiver-nudge-card">
            <div class="waiver-nudge-icon" aria-hidden="true">📋</div>
            <h3 class="waiver-nudge-title">One quick thing</h3>
            <p class="waiver-nudge-body">
              You have a <strong>School Staff Waiver</strong> ready to review and sign.
              Once signed, you'll have full access to client profiles and the roster.
              Everything else in the portal is open in the meantime.
            </p>
            <div class="waiver-nudge-actions">
              <button class="btn btn-primary waiver-nudge-cta" type="button" @click="goToWaiverFromNudge">
                Review &amp; sign waiver
              </button>
              <button class="btn btn-ghost waiver-nudge-dismiss" type="button" @click="dismissWaiverNudge">
                I'll do it later
              </button>
            </div>
          </div>
        </div>
      </transition>
    </teleport>

    <div
      v-if="showSchoolOnboardingSplash"
      class="blocking-splash"
      role="dialog"
      aria-modal="true"
      aria-label="School onboarding in progress"
    >
      <div class="blocking-splash-card so-phase-splash-card">
        <div class="blocking-splash-head">
          <img v-if="schoolLogoUrl" :src="schoolLogoUrl" alt="" class="blocking-splash-logo-img" />
          <div class="blocking-splash-brand">{{ schoolName || 'School Portal' }}</div>
        </div>
        <h3 class="blocking-splash-title">This school is currently in the onboarding phase</h3>
        <p class="blocking-splash-message">
          Portal setup is still in progress
          <template v-if="schoolOnboardingPhase?.completedSteps != null">
            ({{ schoolOnboardingPhase.completedSteps }}/{{ schoolOnboardingPhase.totalSteps || 6 }} steps).
          </template>
          <template v-else>.</template>
          You can open the onboarding link to help prefill details, or dismiss this notice and continue browsing the portal.
        </p>
        <div class="blocking-splash-actions so-phase-splash-actions">
          <button
            v-if="schoolOnboardingPhase?.onboardingLink"
            type="button"
            class="btn btn-primary"
            @click="openSchoolOnboardingInNewWindow"
          >
            Enter onboarding
          </button>
          <button type="button" class="btn btn-secondary" @click="dismissSchoolOnboardingSplash">
            Dismiss
          </button>
        </div>
      </div>
    </div>

    <!-- Fall re-initiation collaborative workflow splash -->
    <div
      v-if="showFallReinitSplash"
      class="blocking-splash fall-reinit-splash"
      role="dialog"
      aria-modal="true"
      aria-label="Fall school re-initiation"
    >
      <div class="blocking-splash-card fall-reinit-splash-card">
        <div class="blocking-splash-head">
          <div class="blocking-splash-brand">Fall re-initiation · {{ schoolName || 'School Portal' }}</div>
          <button type="button" class="btn btn-secondary btn-sm" @click="dismissFallReinitSplash">
            Complete later
          </button>
        </div>
        <SchoolReinitDashboard
          v-if="organizationId"
          mode="staff"
          embedded
          :school-organization-id="organizationId"
          :agency-id="affiliatedAgencyId || undefined"
          @finalized="onFallReinitFinalized"
        />
      </div>
    </div>

    <div
      v-if="currentSplashAnnouncement && !showFallReinitSplash"
      class="blocking-splash"
      role="dialog"
      aria-modal="true"
      aria-label="Announcement splash"
    >
      <div class="blocking-splash-card">
        <div class="blocking-splash-head">
          <img v-if="schoolLogoUrl" :src="schoolLogoUrl" alt="" class="blocking-splash-logo-img" />
          <div class="blocking-splash-brand">{{ schoolName || 'School Portal' }}</div>
        </div>
        <h3 class="blocking-splash-title">
          {{ splashTitleText }}
        </h3>
        <p class="blocking-splash-message">
          {{ currentSplashAnnouncement.message || '' }}
        </p>
        <div class="blocking-splash-meta" v-if="currentSplashAnnouncement.ends_at">
          Visible until {{ formatSplashEndsAt(currentSplashAnnouncement.ends_at) }}
        </div>
        <div class="blocking-splash-actions">
          <button type="button" class="btn btn-primary" @click="dismissCurrentSplash">
            Dismiss
          </button>
        </div>
      </div>
    </div>

    <ReviewPromptModal
      v-if="showReviewPrompt && reviewPromptConfig && !currentSplashAnnouncement"
      :config="reviewPromptConfig"
      @close="showReviewPrompt = false"
      @completed="onReviewPromptCompleted"
      @snooze="onReviewPromptSnooze"
      @dismiss="onReviewPromptDismiss"
    />

    <ClientTicketThreadModal
      v-if="showTicketModal && ticketModalClient && organizationId"
      :client="ticketModalClient"
      :school-organization-id="organizationId"
      :client-label-mode="clientLabelMode"
      :ticket-id="ticketModalTicketId"
      :initial-message-id="ticketModalMessageId"
      @close="closeTicketModal"
    />

    <ReferralUpload
      v-if="showUploadModal"
      :organization-slug="organizationSlug"
      :organization-options="schoolStaffSchools"
      @close="showUploadModal = false"
      @uploaded="handleUploadSuccess"
    />

    <div v-if="showWeeklyAvailabilityPrompt" class="modal-overlay" @click.self="dismissWeeklyAvailabilityPrompt">
      <div class="modal weekly-availability-modal" @click.stop>
        <div class="modal-header weekly-availability-header">
          <strong>Weekly availability check-in</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="dismissWeeklyAvailabilityPrompt">Close</button>
        </div>
        <div class="modal-body">
          <div v-if="slotVerificationPending" class="weekly-availability-pushed-banner">
            <strong>Slot verification requested.</strong>
            <span>
              {{ slotVerificationRequesterLabel }} asked you to confirm or update your slot availability for this school.
            </span>
            <div v-if="slotVerificationPending.message" class="weekly-availability-pushed-note">
              “{{ slotVerificationPending.message }}”
            </div>
          </div>
          <div class="weekly-availability-lead">
            Please confirm your school client availability this week.
          </div>
          <div class="weekly-availability-summary">
            You are assigned: <strong>{{ availabilityAssignedClientsTotal }}</strong> client{{ availabilityAssignedClientsTotal === 1 ? '' : 's' }}.
          </div>
          <div v-if="availabilityContextLoading" class="muted" style="margin-bottom: 8px;">Loading your availability…</div>
          <div v-if="availabilityContextError" class="error" style="margin-bottom: 8px;">{{ availabilityContextError }}</div>
          <ul v-else class="availability-weekly-list">
            <li v-for="d in availabilityDayOptions" :key="`weekly-${d.day_of_week}`">
              <strong>{{ d.day_of_week }}:</strong>
              {{ d.clients_assigned }} client{{ d.clients_assigned === 1 ? '' : 's' }} assigned,
              {{ d.slots_available }} slot{{ Number(d.slots_available) === 1 ? '' : 's' }} available,
              hours {{ formatSchoolPortalTimeRange(d.start_time, d.end_time) }}
            </li>
          </ul>
          <div class="muted" style="margin-top: 10px;">
            Please update your clients if needed. You may also update your availability.
          </div>
          <div v-if="availabilityConfirmSuccess" class="success" style="margin-top: 10px;">{{ availabilityConfirmSuccess }}</div>
          <div v-if="availabilityConfirmError" class="error" style="margin-top: 10px;">{{ availabilityConfirmError }}</div>
          <div class="weekly-availability-actions">
            <button
              class="btn btn-primary"
              type="button"
              :disabled="availabilityConfirming || !isProviderRoleForAvailability"
              @click="confirmWeeklyAvailability"
            >
              {{ availabilityConfirming ? 'Confirming…' : 'Confirm current availability' }}
            </button>
            <button class="btn btn-primary" type="button" @click="openAvailabilityRequest({ source: 'weekly_prompt' })">
              Update my availability
            </button>
            <a class="btn btn-secondary btn-sm" :href="additionalAvailabilityHref">
              Submit for additional availability
            </a>
            <button class="btn btn-secondary btn-sm" type="button" @click="dismissWeeklyAvailabilityPrompt">Dismiss for now</button>
          </div>
          <div v-if="!isProviderRoleForAvailability" class="muted" style="margin-top: 8px;">
            Confirm action is provider-only.
          </div>
        </div>
      </div>
    </div>

    <div v-if="showAvailabilityRequest" class="modal-overlay" @click.self="closeAvailabilityRequest">
      <div class="modal" @click.stop>
        <div class="modal-header">
          <strong>Update my availability</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeAvailabilityRequest">Close</button>
        </div>
        <div class="modal-body">
          <div class="muted" style="margin-bottom: 10px;">
            <strong>Change school day</strong> (move/add) still goes to admin for approval.
            <strong>Slots and hours</strong> on an existing day apply immediately; admins are notified to acknowledge.
          </div>
          <div v-if="availabilityContextLoading" class="muted" style="margin-bottom: 8px;">Loading your availability…</div>
          <div v-if="availabilityContextError" class="error" style="margin-bottom: 10px;">
            {{ availabilityContextError }}
          </div>

          <div class="form-grid" style="grid-template-columns: 1fr 1fr; gap: 12px;">
            <div class="form-group">
              <label>Day</label>
              <select v-model="availabilitySelectedDay">
                <option v-for="d in availabilityDayOptions" :key="`avail-day-${d.day_of_week}`" :value="d.day_of_week">
                  {{ d.day_of_week }} — {{ d.clients_assigned }} assigned / {{ d.slots_total }} slots
                </option>
              </select>
            </div>
            <div class="form-group">
              <label>Current slots</label>
              <div class="muted">
                {{ availabilityCurrentSlotsText }}
              </div>
            </div>
            <div class="form-group">
              <label>Move this day to (optional)</label>
              <select v-model="availabilityMoveToDay">
                <option value="">Keep {{ availabilitySelectedDay || 'this day' }} — change hours or slots only</option>
                <option v-for="d in availabilityMoveToDayOptions" :key="`move-to-${d.value}`" :value="d.value">
                  {{ d.label }}
                </option>
              </select>
              <div v-if="availabilityMoveToDay" class="error" style="margin-top: 6px; font-size: 12px;">
                If approved, you will be removed from {{ availabilitySelectedDay }} and added to {{ availabilityMoveToDay }}.
                Clients on {{ availabilitySelectedDay }} will be unassigned and need a day on {{ availabilityMoveToDay }}.
              </div>
            </div>
            <div class="form-group">
              <label>Change slots by (can be negative)</label>
              <input v-model.number="availabilityDeltaSlots" type="number" />
              <div class="muted" style="font-size: 12px; margin-top: 4px;">
                Requested total: <strong>{{ availabilityRequestedSlotsTotal }}</strong>
              </div>
              <div v-if="availabilityOverAssignedWarning" class="error" style="margin-top: 6px;">
                {{ availabilityOverAssignedWarning }}
              </div>
            </div>
            <div class="form-group">
              <label>Current hours</label>
              <div class="muted">
                {{ availabilityCurrentHoursText }}
              </div>
            </div>
            <div class="form-group">
              <label>Requested hours</label>
              <div style="display:flex; gap: 8px; align-items: center;">
                <input v-model="availabilityNewStart" type="time" style="width: 140px;" />
                <span class="muted">to</span>
                <input v-model="availabilityNewEnd" type="time" style="width: 140px;" />
              </div>
            </div>
            <div class="form-group" style="grid-column: 1 / -1;">
              <label>Note (optional)</label>
              <input v-model="availabilityNote" type="text" placeholder="e.g., 40min sessions; can see 10/day on Tuesdays" />
            </div>
            <div class="form-group" style="grid-column: 1 / -1;">
              <label>Change preview (from -> to)</label>
              <div class="muted">
                Slots: <strong>{{ availabilityFromToSummary.slots }}</strong>
              </div>
              <div class="muted">
                Hours: <strong>{{ availabilityFromToSummary.hours }}</strong>
              </div>
              <div class="muted">
                Day: <strong>{{ availabilityFromToSummary.day }}</strong>
              </div>
            </div>
          </div>

          <div style="display:flex; gap: 10px; align-items:center; margin-top: 12px;">
            <button
              class="btn btn-primary"
              type="button"
              :disabled="availabilitySubmitting || !availabilitySelectedDay || !availabilityHasScheduleChanges"
              @click="submitAvailabilityRequest"
            >
              {{ availabilitySubmitting
                ? 'Saving…'
                : 'Submit change for approval' }}
            </button>
            <div v-if="!availabilityHasScheduleChanges" class="muted" style="font-size: 13px;">
              Change hours, slot count, or the school day. If your schedule is correct, use Confirm current availability.
            </div>
            <a class="btn btn-secondary btn-sm" :href="additionalAvailabilityHref">
              Submit for additional availability
            </a>
            <div v-if="availabilityError" class="error" style="margin:0;">{{ availabilityError }}</div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="comingSoonKey" class="modal-overlay" @click.self="comingSoonKey = ''">
      <div class="modal" @click.stop>
        <div class="modal-header">
          <strong>{{ comingSoonTitle }}</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="comingSoonKey = ''">Close</button>
        </div>
        <div class="modal-body">
          <div class="muted" style="margin-bottom: 10px;">
            Coming soon.
          </div>
          <div class="muted">
            This feature isn’t available yet, but it’s planned for the School Portal. For now, please use your existing enrollment / packet workflows.
          </div>
        </div>
      </div>
    </div>

    <div v-if="showIntakeModal" class="modal-overlay" @click.self="closeIntakeModal">
      <div class="modal enrollment-modal" data-tour="school-digital-forms-panel" role="dialog" aria-modal="true" aria-labelledby="school-enrollment-title" @click.stop>
        <div class="modal-header enrollment-modal-header">
          <div>
            <img class="enrollment-brand" src="/assets/schoolcarebridge/wordmark.svg" alt="SchoolCareBridge" />
            <h2 id="school-enrollment-title">Digital enrollment</h2>
            <p>One packet. English and Spanish. Ready to share with families.</p>
          </div>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeIntakeModal">Close</button>
        </div>
        <div class="modal-body">
          <div v-if="intakeLinkLoading" class="muted">Loading enrollment…</div>
          <div v-else-if="intakeLinkError" class="error">{{ intakeLinkError }}</div>
          <div v-else-if="!primaryIntakeLink" class="muted">No enrollment packet is configured for this school yet.</div>
          <div v-else class="intake-link-body">
            <div class="intake-link-block enrollment-share-card">
              <div class="intake-link-meta">
                <strong>Family enrollment link</strong>
                <span class="enrollment-language-badge">English / Español</span>
              </div>
              <p class="enrollment-language-note">Families can switch languages using the flag button at the top of the form.</p>
              <div class="intake-link-row">
                <input class="intake-link-input" aria-label="Family enrollment link" :value="getIntakeLinkUrl(primaryIntakeLink)" readonly />
                <button class="btn btn-secondary btn-sm" type="button" @click="copyIntakeLink(primaryIntakeLink)">Copy link</button>
              </div>
              <div class="enrollment-staff-action">
                <span>Helping a family in person?</span>
                <button class="btn btn-primary btn-sm" type="button" @click="openIntakeApproval(primaryIntakeLink)">Approve &amp; launch</button>
              </div>
            </div>

            <div v-if="intakeModalMode === 'qr' && primaryIntakeLink" class="intake-qr intake-qr--standalone">
              <div class="intake-qr-note">
                <strong>Scan to enroll</strong>
                <span>The same bilingual packet, on any device.</span>
              </div>
              <img
                v-if="intakeQrFancyMode[primaryIntakeLink.public_key] && intakeQrFancyByKey[primaryIntakeLink.public_key]"
                :src="intakeQrFancyByKey[primaryIntakeLink.public_key]"
                alt="Bilingual enrollment QR code"
                class="intake-qr-img"
              />
              <img
                v-else-if="!intakeQrFancyMode[primaryIntakeLink.public_key] && intakeQrByKey[primaryIntakeLink.public_key]"
                :src="intakeQrByKey[primaryIntakeLink.public_key]"
                alt="Bilingual enrollment QR code"
                class="intake-qr-img"
              />
              <div v-else class="muted">Generating QR…</div>
              <div v-if="intakeQrByKey[primaryIntakeLink.public_key] || intakeQrFancyByKey[primaryIntakeLink.public_key]" class="printable-qr-actions">
                <button
                  class="btn btn-secondary btn-sm"
                  type="button"
                  @click="downloadEnrollmentQr"
                >↓ Download QR</button>
                <button
                  class="btn btn-ghost btn-sm"
                  type="button"
                  @click="intakeQrFancyMode[primaryIntakeLink.public_key] = !intakeQrFancyMode[primaryIntakeLink.public_key]"
                >
                  {{ intakeQrFancyMode[primaryIntakeLink.public_key] ? 'Switch to black & simple' : 'Switch to branded' }}
                </button>
              </div>
            </div>
          </div>
          <div class="intake-modal-footer">
            <p class="enrollment-storage-note">Enrollment information is stored and protected through AuricWell for your care team.</p>
            <button class="btn btn-secondary btn-sm" type="button" @click="goToDocsPanel">
              View all docs &amp; links
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Printable Forms modal ──────────────────────────────────────────── -->
    <div v-if="showPrintableModal" class="modal-overlay" @click.self="showPrintableModal = false">
      <div class="modal printable-modal" data-tour="school-printable-forms-panel" @click.stop>
        <div class="modal-header">
          <strong>Printable Forms</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="showPrintableModal = false">Close</button>
        </div>
        <div class="modal-body">
          <div class="printable-modal-notice">
            🖨️ <strong>For printing only.</strong>
            This public link opens the paper packet PDF (no login). Do not use it as a digital form.
            Completed packets must be submitted via
            <button
              class="printable-hub-inline-btn"
              type="button"
              @click="showPrintableModal = false; showUploadModal = true"
            >Upload Packet</button>.
          </div>

          <div v-if="printablePacketError" class="error" style="margin-bottom:12px;">{{ printablePacketError }}</div>

          <!-- English section (shown when NOT in Spanish mode) -->
          <div v-if="!showSpanishPrintable" class="intake-link-block">
            <div class="intake-link-meta">
              <span class="badge badge-outline">ENGLISH</span>
            </div>
            <div class="intake-link-row">
              <input class="intake-link-input" :value="printablePacketApiUrl('en')" readonly />
              <button class="btn btn-secondary btn-sm" type="button" @click="copyPrintableUrl('en')">Copy</button>
              <button
                class="btn btn-primary btn-sm"
                type="button"
                :disabled="printablePacketLoading.en"
                @click="openPrintablePacket('en')"
              >{{ printablePacketLoading.en ? 'Opening…' : 'Open PDF' }}</button>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                :disabled="printablePacketLoading.en"
                @click="printPrintablePacket('en')"
              >{{ printablePacketLoading.en ? 'Preparing…' : 'Print' }}</button>
            </div>
            <div class="printable-qr-section">
              <div class="printable-qr-img-wrap">
                <img v-if="currentPrintableQr('en')" :src="currentPrintableQr('en')" class="printable-qr-img" alt="English printable packet QR" />
                <div v-else class="printable-qr-placeholder">Generating QR…</div>
              </div>
              <div class="printable-qr-actions">
                <button class="btn btn-secondary btn-sm" type="button" :disabled="!currentPrintableQr('en')" @click="downloadQr('en')">↓ Download QR</button>
                <button class="btn btn-ghost btn-sm" type="button" @click="toggleQrMode('en')">
                  {{ fancyQrMode.en ? 'Switch to black & simple' : 'Switch to branded' }}
                </button>
              </div>
            </div>
          </div>

          <!-- Spanish section (shown when in Spanish mode) -->
          <div v-if="showSpanishPrintable" class="intake-link-block">
            <div class="intake-link-meta">
              <span class="badge badge-outline">ESPAÑOL</span>
            </div>
            <div class="intake-link-row">
              <input class="intake-link-input" :value="printablePacketApiUrl('es')" readonly />
              <button class="btn btn-secondary btn-sm" type="button" @click="copyPrintableUrl('es')">Copy</button>
              <button
                class="btn btn-primary btn-sm"
                type="button"
                :disabled="printablePacketLoading.es"
                @click="openPrintablePacket('es')"
              >{{ printablePacketLoading.es ? 'Opening…' : 'Open PDF' }}</button>
              <button
                class="btn btn-secondary btn-sm"
                type="button"
                :disabled="printablePacketLoading.es"
                @click="printPrintablePacket('es')"
              >{{ printablePacketLoading.es ? 'Preparing…' : 'Print' }}</button>
            </div>
            <div class="printable-qr-section">
              <div class="printable-qr-img-wrap">
                <img v-if="currentPrintableQr('es')" :src="currentPrintableQr('es')" class="printable-qr-img" alt="Spanish printable packet QR" />
                <div v-else class="printable-qr-placeholder">Generating QR…</div>
              </div>
              <div class="printable-qr-actions">
                <button class="btn btn-secondary btn-sm" type="button" :disabled="!currentPrintableQr('es')" @click="downloadQr('es')">↓ Download QR</button>
                <button class="btn btn-ghost btn-sm" type="button" @click="toggleQrMode('es')">
                  {{ fancyQrMode.es ? 'Switch to black & simple' : 'Switch to branded' }}
                </button>
              </div>
            </div>
          </div>

          <!-- Language swap button -->
          <button
            class="printable-es-toggle"
            type="button"
            @click="showSpanishPrintable = !showSpanishPrintable"
          >
            <span v-if="!showSpanishPrintable">🇲🇽 Switch to Spanish / Cambiar a Español</span>
            <span v-else>🇺🇸 Switch to English / Cambiar a Inglés</span>
          </button>

          <div class="intake-modal-footer">
            <button class="btn btn-secondary btn-sm" type="button" @click="showPrintableModal = false; openIntakeModal('qr')">
              Looking for digital enrollment? Open ›
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showSchoolSettings" class="settings-drawer-overlay" @click.self="showSchoolSettings = false">
      <div class="settings-drawer" @click.stop>
        <div class="settings-drawer-header">
          <strong>Organization settings</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="showSchoolSettings = false">Close</button>
        </div>
        <div class="settings-drawer-body">
          <OrganizationSettingsModal v-if="organizationId" :organization-id="organizationId" />
        </div>
      </div>
    </div>

    <div v-if="showIntakeApprovalModal" class="modal-overlay" @click.self="closeIntakeApproval">
      <div class="modal" @click.stop>
        <div class="modal-header">
          <strong>Confirm staff approval</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeIntakeApproval">Close</button>
        </div>
        <div class="modal-body">
          <div class="muted" style="margin-bottom: 10px;">
            Approve &amp; Launch is for staff-assisted sessions where the parent/guardian completes enrollment with you.
          </div>
          <div class="muted" style="margin-bottom: 10px;">
            We collect your last name to document who authorized the session and the client’s first name to note who enrollment is for.
            This is recorded on a verification page in the final packet for auditing.
          </div>
          <div class="muted" style="margin-bottom: 10px;">
            Staff: {{ staffDisplayName }}
          </div>
          <div class="form-group">
            <label>Staff last name</label>
            <input v-model="intakeApprovalStaffLastName" type="text" placeholder="Enter your last name" />
          </div>
          <div class="form-group">
            <label>Client first name</label>
            <input v-model="intakeApprovalClientFirstName" type="text" placeholder="Enter client first name" />
          </div>
          <label class="checkbox" style="margin-bottom: 12px;">
            <input v-model="intakeApprovalChecked" type="checkbox" />
            I confirm I am approving this enrollment.
          </label>
          <div v-if="intakeApprovalError" class="error" style="margin-bottom: 10px;">
            {{ intakeApprovalError }}
          </div>
          <div class="actions">
            <button class="btn btn-secondary btn-sm" type="button" @click="closeIntakeApproval">Cancel</button>
            <button
              class="btn btn-primary btn-sm"
              type="button"
              :disabled="!intakeApprovalChecked || intakeApprovalSubmitting"
              @click="approveAndLaunchIntake"
            >
              {{ intakeApprovalSubmitting ? 'Approving…' : 'Approve & Launch' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showAdminToolsModal" class="modal-overlay" @click.self="closeAdminToolsModal">
      <div class="modal" @click.stop>
        <div class="modal-header">
          <strong>Admin Tools</strong>
          <button class="btn btn-secondary btn-sm" type="button" @click="closeAdminToolsModal">Close</button>
        </div>
        <div class="modal-body">
          <p class="muted">
            Restore missing intake artifacts for this school portal. This rebuilds missing
            <strong>Intake Responses</strong> and <strong>Clinical Summary</strong> text documents
            from saved submission data.
          </p>
          <div v-if="adminToolsError" class="error">{{ adminToolsError }}</div>
          <div v-if="adminToolsResult" class="muted" style="margin-bottom: 10px;">
            Scanned {{ adminToolsResult.counters?.scannedSubmissions || 0 }} submissions ·
            Created {{ adminToolsResult.counters?.createdIntakeResponses || 0 }} intake response docs ·
            Created {{ adminToolsResult.counters?.createdClinicalSummaries || 0 }} clinical summaries
          </div>
          <div class="actions">
            <button class="btn btn-secondary btn-sm" type="button" @click="closeAdminToolsModal">
              Cancel
            </button>
            <button
              class="btn btn-primary btn-sm"
              type="button"
              :disabled="adminToolsRunning || !organizationId"
              @click="runRestoreIntakeArtifacts"
            >
              {{ adminToolsRunning ? 'Restoring…' : 'Restore Intake Artifacts' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Providers are now shown in-page via ProvidersDirectoryPanel -->

    <SchoolPortalTutorial
      v-if="authStore.user?.id && isSchoolStaff"
    />

    <SchoolMarketingSplash
      v-if="!isPreviewOrDemo && organizationId"
      :school-id="organizationId"
    />
  </div>
</template>

<script setup>
import { transferSchoolAgencySession } from '../../services/schoolAgencyWorkspace';

import NavSearchBar from '../../components/NavSearchBar.vue';
import { isSchoolScheduleClientLocked } from '../../utils/schoolStaffRoiLabels.js';
import PortalIcon from '../../components/portal/PortalIcon.vue';
import SchoolCareBridgeBrand from '../../components/schoolcarebridge/SchoolCareBridgeBrand.vue';
import {useSchoolCareBridgeBranding} from '../../composables/useSchoolCareBridgeBranding';
import '../../styles/schoolCareBridgeWorkspaceBrand.css';
import { CONVERSA_ICON_URL } from '../../constants/conversa';
import { computed, defineAsyncComponent, onMounted, onUnmounted, provide, reactive, ref, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  formatViewerEventWhen as formatSchoolEventWhenUtil,
  formatSchoolEventReportTime,
  timezoneAbbrevAt
} from '../../utils/timezones';
import { notifyHubSchoolEventsChanged } from '../../utils/hubSchoolEventsRefresh';
import {
  SCHOOL_PORTAL_FULL_NAME_MS,
  SCHOOL_PORTAL_FULL_NAME_PREV_KEY,
  SCHOOL_PORTAL_FULL_NAME_UNTIL_KEY,
  formatFullNameCountdown,
  formatSchoolPortalClientLabel
} from '../../utils/schoolPortalClientLabel.js';
import { useOrganizationStore } from '../../store/organization';
import { useBrandingStore } from '../../store/branding';
import { useAgencyStore } from '../../store/agency';
import { useTutorialStore } from '../../store/tutorial';
import {
  computeCurrentSchoolYearLabel,
  priorSchoolYearsFromAvailable
} from '../../utils/schoolYear.js';
import DistrictScheduleLinkButton from '../../components/school/DistrictScheduleLinkButton.vue';
import AnnouncementMarquee from '../../components/common/AnnouncementMarquee.vue';
import SchoolDayBar from '../../components/school/redesign/SchoolDayBar.vue';
import DaysProviderCapacityStrip from '../../components/school/redesign/DaysProviderCapacityStrip.vue';
import { openSchoolPacketNotification } from '../../utils/schoolPacketNotification.js';
import PlatformPreviewBanner from '../../components/admin/PlatformPreviewBanner.vue';
import { useSchoolPortalRedesignStore } from '../../store/schoolPortalRedesign';
import { useAuthStore } from '../../store/auth';
import api from '../../services/api';

// Lazy-load secondary School Portal panels and modals so School Home avoids downloading
// heavy admin/schedule/client-chart/dashboard modules (>3.5 MB) until actually opened.
const SchoolOnboardingActivity = defineAsyncComponent(() => import('../../components/school/SchoolOnboardingActivity.vue'));
const ClientListGrid = defineAsyncComponent(() => import('../../components/school/ClientListGrid.vue'));
const SchoolHelpDeskModal = defineAsyncComponent(() => import('../../components/school/SchoolHelpDeskModal.vue'));
const PostSchoolEventModal = defineAsyncComponent(() => import('../../components/school/PostSchoolEventModal.vue'));
const SchoolPortalCalendarPanel = defineAsyncComponent(() => import('../../components/school/SchoolPortalCalendarPanel.vue'));
const SchoolEventStaffingPanel = defineAsyncComponent(() => import('../../components/caseload-hub/SchoolEventStaffingPanel.vue'));
const SchoolEventPromptModal = defineAsyncComponent(() => import('../../components/school/SchoolEventPromptModal.vue'));
const SchoolPortalTutorial = defineAsyncComponent(() => import('../../components/school/SchoolPortalTutorial.vue'));
const ReviewPromptModal = defineAsyncComponent(() => import('../../components/school/ReviewPromptModal.vue'));
const ClientTicketThreadModal = defineAsyncComponent(() => import('../../components/school/ClientTicketThreadModal.vue'));
const ReferralUpload = defineAsyncComponent(() => import('../../components/school/ReferralUpload.vue'));
const DayPanel = defineAsyncComponent(() => import('../../components/school/redesign/DayPanel.vue'));
const ClientModal = defineAsyncComponent(() => import('../../components/school/redesign/ClientModal.vue'));
const SkillsGroupsPanel = defineAsyncComponent(() => import('../../components/school/redesign/SkillsGroupsPanel.vue'));
const ProvidersDirectoryPanel = defineAsyncComponent(() => import('../../components/school/redesign/ProvidersDirectoryPanel.vue'));
const ProviderSchoolProfile = defineAsyncComponent(() => import('../../components/school/redesign/ProviderSchoolProfile.vue'));
const SchoolStaffPanel = defineAsyncComponent(() => import('../../components/school/redesign/SchoolStaffPanel.vue'));
const SchoolPortalSettingsPanel = defineAsyncComponent(() => import('../../components/school/redesign/SchoolPortalSettingsPanel.vue'));
const SchoolPortalMessagesPanel = defineAsyncComponent(() => import('../../components/school/redesign/SchoolPortalMessagesPanel.vue'));
const PublicDocumentsPanel = defineAsyncComponent(() => import('../../components/school/redesign/PublicDocumentsPanel.vue'));
const SchoolMyDocumentsPanel = defineAsyncComponent(() => import('../../components/school/redesign/SchoolMyDocumentsPanel.vue'));
const SchoolNotificationsPanel = defineAsyncComponent(() => import('../../components/school/redesign/SchoolNotificationsPanel.vue'));
const FaqPanel = defineAsyncComponent(() => import('../../components/school/redesign/FaqPanel.vue'));
const ClientDetailPanel = defineAsyncComponent(() => import('../../components/admin/ClientDetailPanel.vue'));
const OrganizationSettingsModal = defineAsyncComponent(() => import('../../components/school/OrganizationSettingsModal.vue'));
const QuickChecklistModal = defineAsyncComponent(() => import('../../components/school/QuickChecklistModal.vue'));
const SurveyPromptCard = defineAsyncComponent(() => import('../../components/dashboard/SurveyPromptCard.vue'));
const SchoolMarketingSplash = defineAsyncComponent(() => import('../../components/marketing/SchoolMarketingSplash.vue'));
const SchoolReinitDashboard = defineAsyncComponent(() => import('../../components/school/reinit/SchoolReinitDashboard.vue'));
const TestAccountSwitcher = defineAsyncComponent(() => import('../../components/TestAccountSwitcher.vue'));
import { messageFromBlobError } from '../../utils/apiBlobError';
import { buildPublicSchoolPrintablePacketUrl } from '../../utils/publicSchoolPrintablePacketUrl';
import { buildSchoolEnrollmentUrl } from '../../utils/publicIntakeUrl';
import { selectSchoolEnrollmentLink } from '../../utils/schoolEnrollmentLink';
import { toUploadsUrl } from '../../utils/uploadsUrl';
import { isSupervisor } from '../../utils/helpers';
import { getSchoolStaffWaiverStatus as getSchoolStaffWaiverStatusForGate } from '../../utils/schoolStaffWaiverGate';
import { canAccessSchoolPortalsSurfaces } from '../../utils/schoolPortalsAccess.js';
import { canAccessSkillBuildersSchoolProgramSurfaces } from '../../utils/skillBuildersSchoolProgramAccess.js';
import { useSlotVerification } from '../../composables/useSlotVerification';
import QRCode from 'qrcode';

const props = defineProps({
  previewMode: {
    type: Boolean,
    default: false
  },
  publicDemoToken: {
    type: String,
    default: ''
  }
});

const route = useRoute();
const router = useRouter();
const organizationStore = useOrganizationStore();
const store = useSchoolPortalRedesignStore();
const authStore = useAuthStore();
const brandingStore = useBrandingStore();
const agencyStore = useAgencyStore();
const tutorialStore = useTutorialStore();

const onboardingDemoToken = computed(() =>
  String(props.publicDemoToken || route.query?.soDemo || '').trim()
);
const isPublicDemo = computed(() => !!onboardingDemoToken.value);
const isPreviewOrDemo = computed(() => props.previewMode || isPublicDemo.value);

const previewBannerSubtitle = computed(() => {
  if (onboardingDemoToken.value) {
    return 'Browse the Juniper Lantern Academy school portal. When you’re done, return to finish onboarding.';
  }
  if (
    String(route.name || '') === 'SchoolOnboardingDemo' ||
    String(route.name || '') === 'SchoolOnboardingStandaloneDemo'
  ) {
    return 'Demo school — view only. Browse freely; add/edit/delete actions are disabled.';
  }
  return 'This platform preview shows the tenant portal shell without acting like a live school staff session.';
});

function leaveOnboardingDemo(step = 'explore_demo') {
  const token = onboardingDemoToken.value;
  if (!token) return;
  const path =
    step === 'home' || !step
      ? `/school-onboarding/${token}`
      : `/school-onboarding/${token}/${step}`;
  router.push(path);
}

const vClickOutside = {
  mounted(el, binding) {
    el.__clickOutside__ = (e) => {
      if (!el.contains(e.target)) binding.value(e);
    };
    document.addEventListener('mousedown', el.__clickOutside__, true);
  },
  unmounted(el) {
    if (el.__clickOutside__) {
      document.removeEventListener('mousedown', el.__clickOutside__, true);
      el.__clickOutside__ = null;
    }
  }
};

const showHelpDesk = ref(false);
const helpDeskTicketId = ref(null);
const fallReinitStatus = ref(null); // payload from /school-reinit/me
const showFallReinitModal = ref(false);
const fallReinitSessionDismissed = ref(false);
const showPostSchoolEvent = ref(false);
const editingSchoolEvent = ref(null);
const postSchoolEventCategory = ref('back_to_school');
const postSchoolEventDate = ref('');
const postSchoolEventToken = ref('');
const showSchoolEventPrompt = ref(false);
const schoolEventPromptCategory = ref('back_to_school');
const schoolEventPromptYear = ref(new Date().getFullYear());
const schoolEventsMissingCategories = ref([]);
const schoolPortalEvents = ref([]);
const schoolPortalEventsLoading = ref(false);
const schoolPortalEventsError = ref('');
const schoolCalendarPanelRef = ref(null);

const formatSchoolEventWhen = (evOrStartsAt, endsAt, timezone) => {
  if (evOrStartsAt && typeof evOrStartsAt === 'object') {
    const ev = evOrStartsAt;
    return formatSchoolEventWhenUtil(ev.startsAt, ev.endsAt, ev.timezone);
  }
  return formatSchoolEventWhenUtil(evOrStartsAt, endsAt, timezone);
};

const formatSchoolEventReportBy = (ev) => {
  const t = formatSchoolEventReportTime(
    ev?.employeeReportTime,
    timezoneAbbrevAt(ev?.startsAt || new Date(), ev?.timezone)
  );
  return t ? `Report by ${t}` : '';
};

const formatSchoolEventCategory = (c) => {
  const map = {
    back_to_school: 'Back to School',
    fall_check_in: 'Fall School Check-in',
    spring: 'Spring School Check-in',
    first_day: 'First Day of School',
    open_house: 'Open House',
    resource_fair: 'Resource Fair',
    family_night: 'Family Night',
    orientation: 'Orientation',
    holiday: 'Holiday',
    day_off: 'Day off',
    sessions_prohibited: 'Sessions prohibited',
    other: 'Other'
  };
  return map[String(c || '')] || c || 'Event';
};

const formatSchoolEventStatus = (s) => {
  const v = String(s || '').toLowerCase();
  if (v === 'rescheduled') return 'Rescheduled';
  if (v === 'canceled' || v === 'cancelled') return 'Canceled';
  return 'Scheduled';
};

const sortedSchoolPortalEvents = computed(() => {
  const now = Date.now();
  return [...schoolPortalEvents.value].sort((a, b) => {
    const aPast = new Date(a.endsAt || a.startsAt).getTime() < now;
    const bPast = new Date(b.endsAt || b.startsAt).getTime() < now;
    if (aPast !== bPast) return aPast ? 1 : -1;
    const delta = new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime();
    return aPast ? -delta : delta;
  });
});

const loadSchoolPortalEvents = async () => {
  if (!organizationId.value) return;
  schoolPortalEventsLoading.value = true;
  schoolPortalEventsError.value = '';
  try {
    const res = await api.get(`/school-portal/${organizationId.value}/school-events`, { skipGlobalLoading: true });
    schoolPortalEvents.value = Array.isArray(res.data?.events) ? res.data.events : (Array.isArray(res.data) ? res.data : []);
  } catch (e) {
    schoolPortalEventsError.value = 'School events could not be loaded. Please try again.';
    schoolPortalEvents.value = [];
  } finally {
    schoolPortalEventsLoading.value = false;
  }
};

const openSchoolEventsPanel = async ({ syncQuery = true } = {}) => {
  await setPortalMode('events', { syncQuery });
  await loadSchoolPortalEvents();
};

const openSchoolCalendarPanel = async ({ syncQuery = true } = {}) => {
  await setPortalMode('calendar', { syncQuery });
  await loadSchoolPortalEvents();
};

const openPostSchoolEvent = (categoryOrOpts = 'back_to_school') => {
  editingSchoolEvent.value = null;
  if (categoryOrOpts && typeof categoryOrOpts === 'object') {
    const d = String(categoryOrOpts.date || '').trim();
    postSchoolEventDate.value = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
    postSchoolEventCategory.value = String(categoryOrOpts.category || 'back_to_school');
  } else {
    postSchoolEventDate.value = '';
    postSchoolEventCategory.value = String(categoryOrOpts || 'back_to_school');
  }
  showPostSchoolEvent.value = true;
};

const openEditSchoolEvent = (ev) => {
  if (!ev?.id || !canManageSchoolEvents.value) return;
  editingSchoolEvent.value = ev;
  postSchoolEventCategory.value = String(ev.category || 'back_to_school');
  postSchoolEventDate.value = '';
  postSchoolEventToken.value = '';
  showPostSchoolEvent.value = true;
};

const onCalendarAddEvent = (payload) => {
  if (!canManageSchoolEvents.value) return;
  openPostSchoolEvent(payload && typeof payload === 'object' ? payload : {});
};

const onCalendarEditEvent = (ev) => {
  if (!ev?.id) return;
  // Providers: open staffing/request panel for attendable events; school staff stay on edit-only.
  if (canRequestSchoolEventAssignment.value && isStaffableSchoolEvent(ev)) {
    openSchoolEventStaffing(ev);
    return;
  }
  if (canManageSchoolEvents.value) {
    openEditSchoolEvent(ev);
  }
};

const openPostSchoolEventFromPrompt = (category) => {
  showSchoolEventPrompt.value = false;
  openPostSchoolEvent(category);
};

const closePostSchoolEvent = () => {
  showPostSchoolEvent.value = false;
  postSchoolEventToken.value = '';
  postSchoolEventDate.value = '';
  editingSchoolEvent.value = null;
};

const handleSchoolEventSaved = async () => {
  await loadSchoolEventsMissing();
  await loadSchoolPortalEvents();
  notifyHubSchoolEventsChanged();
  showSchoolEventPrompt.value = false;
  editingSchoolEvent.value = null;
};

const deleteSchoolEvent = async (ev) => {
  if (!canDeleteSchoolEvents.value || !ev?.id || !organizationId.value) return;
  const title = String(ev.title || 'this event').trim();
  const ok = window.confirm(
    ev.isDistrictImportantDate ? `Delete "${title}" for the entire district? It will be removed from every school calendar.` : `Delete "${title}"? It will be removed from the school portal, calendar, and kiosk. This cannot be undone from the portal.`
  );
  if (!ok) return;
  deletingSchoolEventId.value = ev.id;
  schoolPortalEventsError.value = '';
  try {
    if (ev.isDistrictImportantDate) {
      await api.delete(`/school-portal/school-events/district-dates/${ev.id}`, { params: { agencyId: affiliatedAgencyId.value } });
    } else {
      await api.delete(`/school-portal/${organizationId.value}/school-events/${ev.id}`);
    }
    if (staffingEvent.value?.id === ev.id) staffingEvent.value = null;
    if (editingSchoolEvent.value?.id === ev.id) closePostSchoolEvent();
    await loadSchoolEventsMissing();
    await loadSchoolPortalEvents();
    notifyHubSchoolEventsChanged();
  } catch (e) {
    schoolPortalEventsError.value = e?.response?.data?.error?.message || 'Failed to delete event';
  } finally {
    deletingSchoolEventId.value = null;
  }
};

const promptDismissKey = (orgId, category, year) =>
  `schoolEventPromptDismiss:${orgId}:${category}:${year}`;

const loadSchoolEventsMissing = async () => {
  if (!organizationId.value || !isSchoolStaff.value || isPreviewOrDemo.value) return;
  try {
    const res = await api.get(`/school-portal/${organizationId.value}/school-events/missing`);
    schoolEventsMissingCategories.value = Array.isArray(res.data?.missingCategories)
      ? res.data.missingCategories
      : [];
    schoolEventPromptYear.value = Number(res.data?.year) || new Date().getFullYear();
  } catch {
    schoolEventsMissingCategories.value = [];
  }
};

const maybeShowSchoolEventPrompt = () => {
  if (!isSchoolStaff.value || isPreviewOrDemo.value || !organizationId.value) return;
  const year = schoolEventPromptYear.value;
  const orgId = organizationId.value;
  const missing = schoolEventsMissingCategories.value || [];
  const category = missing.includes('back_to_school')
    ? 'back_to_school'
    : (missing.includes('spring') ? 'spring' : null);
  if (!category) return;
  try {
    if (window.localStorage.getItem(promptDismissKey(orgId, category, year)) === '1') return;
  } catch {
    // ignore
  }
  schoolEventPromptCategory.value = category;
  showSchoolEventPrompt.value = true;
};

const applySchoolEventDeepLink = async () => {
  if (!isSchoolStaff.value || isPreviewOrDemo.value) return;
  const categoryRaw = String(route.query?.postSchoolEvent || route.query?.post_school_event || '').trim().toLowerCase();
  const token = String(route.query?.setk || '').trim();
  if (!categoryRaw && !token) return;

  let category = ['back_to_school', 'spring'].includes(categoryRaw) ? categoryRaw : 'back_to_school';
  if (token) {
    try {
      const res = await api.get(`/school-portal/school-events/post-token/${encodeURIComponent(token)}`);
      if (res.data?.eventCategory) category = res.data.eventCategory;
      postSchoolEventToken.value = token;
    } catch {
      // still open modal with query category if token invalid
    }
  }
  openPostSchoolEvent(category);
  try {
    const q = { ...(route.query || {}) };
    delete q.postSchoolEvent;
    delete q.post_school_event;
    delete q.setk;
    await router.replace({ query: q });
  } catch {
    // ignore
  }
};

const showReviewPrompt = ref(false);
const showTicketModal = ref(false);
const ticketModalClient = ref(null);
const ticketModalTicketId = ref(null);
const ticketModalMessageId = ref(null);
const showUploadModal = ref(false);
const comingSoonKey = ref(''); // 'parent_qr' | 'parent_sign' | 'packet_upload'
const showSchoolSettings = ref(false);
const affiliatedAgencyId = ref(null);
const schoolOnboardingPhase = ref(null);
const schoolOnboardingSplashDismissed = ref(false);
const SCHOOL_ONBOARDING_SPLASH_PREFIX = 'schoolOnboardingPhaseSplash';

const canSeeSchoolOnboardingSplash = computed(() =>
  !isPublicDemo.value &&
  !isPreviewOrDemo.value &&
  ['admin', 'support', 'super_admin'].includes(roleNorm.value)
);

const schoolOnboardingSplashStorageKey = computed(() => {
  const userId = Number(authStore.user?.id || 0);
  const orgId = Number(organizationId.value || 0);
  const inviteId = Number(schoolOnboardingPhase.value?.inviteId || 0);
  if (!userId || !orgId || !inviteId) return null;
  return `${SCHOOL_ONBOARDING_SPLASH_PREFIX}:${userId}:${orgId}:${inviteId}`;
});

const showSchoolOnboardingSplash = computed(() => {
  if (!canSeeSchoolOnboardingSplash.value) return false;
  if (schoolOnboardingSplashDismissed.value) return false;
  if (!schoolOnboardingPhase.value?.inProgress) return false;
  const key = schoolOnboardingSplashStorageKey.value;
  if (key) {
    try {
      if (localStorage.getItem(key) === '1') return false;
    } catch {
      // ignore
    }
  }
  return true;
});

function dismissSchoolOnboardingSplash() {
  schoolOnboardingSplashDismissed.value = true;
  const key = schoolOnboardingSplashStorageKey.value;
  if (!key) return;
  try {
    localStorage.setItem(key, '1');
  } catch {
    // ignore
  }
}

function openSchoolOnboardingInNewWindow() {
  const link = String(schoolOnboardingPhase.value?.onboardingLink || '').trim();
  if (!link) return;
  window.open(link, '_blank', 'noopener,noreferrer');
}

const showFallReinitSplash = computed(() => {
  if (!isSchoolStaff.value || isPreviewOrDemo.value || fallReinitSessionDismissed.value) return false;
  if (showFallReinitModal.value) return true;
  const data = fallReinitStatus.value;
  if (!data) return false;
  // Only after tenant Push to Schools
  if (!data.splashEnabled && !data.campaign?.isPushed) return false;
  if (data.dismissed) return false;
  const status = data.cycle?.status;
  if (status === 'finalized') return false;
  return true;
});
const loadFallReinitStatus = async () => {
  if (!isSchoolStaff.value || isPreviewOrDemo.value || !organizationId.value) {
    fallReinitStatus.value = null;
    return;
  }
  try {
    const res = await api.get('/school-reinit/me', {
      params: {
        schoolOrganizationId: organizationId.value,
        agencyId: affiliatedAgencyId.value || undefined,
        skipGlobalLoading: true,
      },
    });
    fallReinitStatus.value = res.data;
  } catch {
    fallReinitStatus.value = null;
  }
};
const dismissFallReinitSplash = async () => {
  fallReinitSessionDismissed.value = true;
  showFallReinitModal.value = false;
  const cycleId = fallReinitStatus.value?.cycle?.id;
  if (cycleId) {
    try {
      await api.post('/school-reinit/me/dismiss', { cycleId, skipGlobalLoading: true });
    } catch {
      // ignore
    }
  }
};
const onFallReinitFinalized = async () => {
  showFallReinitModal.value = false;
  await loadFallReinitStatus();
};
const showIntakeModal = ref(false);
const intakeModalMode = ref('qr'); // 'qr' | 'sign'
const intakeLinkLoading = ref(false);
const intakeLinkError = ref('');
const intakeLink = ref(null);
const intakeQrDataUrl = ref('');
const intakeQrByKey = ref({});
const intakeQrFancyByKey = ref({});
const intakeQrFancyMode = ref({});
const selectedIntakeLink = ref(null);
const showIntakeApprovalModal = ref(false);
const intakeApprovalChecked = ref(false);
const intakeApprovalSubmitting = ref(false);
const intakeApprovalError = ref('');
const intakeApprovalStaffLastName = ref('');
const intakeApprovalClientFirstName = ref('');
const showAdminToolsModal = ref(false);
const adminToolsRunning = ref(false);
const adminToolsError = ref('');
const adminToolsResult = ref(null);
const supervisorSuperviseeIds = ref([]);
const schedulingEligibilityResolved = ref(false);

// Provider availability modal (apply directly or send admin request)
const showAvailabilityRequest = ref(false);
const availabilityRequest = ref(null); // payload from ProviderPanel
const availabilityDayOptions = ref([]); // [{ day_of_week, slots_total, slots_available, start_time, end_time, clients_assigned }]
const availabilitySelectedDay = ref('');
const availabilityAssignedClientsTotal = ref(0);
const availabilityProviderName = ref('');
const availabilityContextLoading = ref(false);
const availabilityContextError = ref('');
const availabilityDeltaSlots = ref(0);
const availabilityNewStart = ref('');
const availabilityNewEnd = ref('');
const availabilityMoveToDay = ref('');
const availabilityNote = ref('');
const availabilitySubmitting = ref(false);
const availabilityError = ref('');
const showWeeklyAvailabilityPrompt = ref(false);
const availabilityConfirming = ref(false);
const availabilityConfirmSuccess = ref('');
const availabilityConfirmError = ref('');

const openComingSoon = (key) => {
  comingSoonKey.value = String(key || '');
};

const handleUploadSuccess = async (result = {}) => {
  // Upload and submit are separate actions. Refresh only once the packet has a saved client.
  // Keep the confirmation visible in the dialog until the user closes it.
  if (!result.clientId) return;
  schoolRosterRefreshToken.value += 1;
  await store.fetchPortalStats({ force: true });
};

// The API selects the current school packet. Its other active forms are not duplicates to display.
const primaryIntakeLink = computed(() => intakeLink.value);

const getIntakeLinkUrl = (link) => {
  const key = link?.public_key || '';
  if (!key) return '';
  return buildSchoolEnrollmentUrl(key);
};

const staffDisplayName = computed(() => {
  const user = authStore.user || {};
  const first = user.first_name || user.firstName || '';
  const last = user.last_name || user.lastName || '';
  const full = `${first} ${last}`.trim();
  return full || user.email || 'Staff member';
});

const loadIntakeLink = async () => {
  if (!organizationId.value) return;
  try {
    intakeLinkLoading.value = true;
    intakeLinkError.value = '';
    const resp = await api.get(`/public-intake/school/${organizationId.value}`);
    const link = selectSchoolEnrollmentLink(resp.data);
    intakeLink.value = link;
    intakeQrByKey.value = {};
    intakeQrFancyByKey.value = {};
    intakeQrFancyMode.value = {};
    if (link) {
      const url = getIntakeLinkUrl(link);
      intakeQrFancyMode.value[link.public_key] = true;
      // Generate simple first so modal has something to show immediately
      const simpleDataUrl = await QRCode.toDataURL(url, { width: 240, margin: 1 });
      intakeQrByKey.value[link.public_key] = simpleDataUrl;
      // Fancy QR in background
      buildFancyQrDataUrl(url, { schoolBrand: true }).then(({ simple, fancy }) => {
        intakeQrByKey.value = { ...intakeQrByKey.value, [link.public_key]: simple };
        intakeQrFancyByKey.value = { ...intakeQrFancyByKey.value, [link.public_key]: fancy };
      }).catch(() => {});
      intakeQrDataUrl.value = intakeQrByKey.value[link.public_key] || '';
    } else {
      intakeQrDataUrl.value = '';
    }
  } catch (e) {
    intakeLink.value = null;
    intakeQrByKey.value = {};
    intakeQrDataUrl.value = '';
    intakeLinkError.value = e.response?.data?.error?.message || 'Failed to load enrollment link';
  } finally {
    intakeLinkLoading.value = false;
  }
};

const openIntakeModal = async (mode) => {
  intakeModalMode.value = mode === 'sign' ? 'sign' : 'qr';
  showIntakeModal.value = true;
  dismissDigitalFormsPulse();
  await loadIntakeLink();
};

const closeIntakeModal = () => {
  showIntakeModal.value = false;
};

const goToDocsPanel = () => {
  showIntakeModal.value = false;
  setPortalMode('documents');
};

const openIntakeApproval = (link) => {
  selectedIntakeLink.value = link || null;
  intakeApprovalChecked.value = false;
  intakeApprovalError.value = '';
  intakeApprovalStaffLastName.value = '';
  intakeApprovalClientFirstName.value = '';
  showIntakeApprovalModal.value = true;
};

const closeIntakeApproval = () => {
  showIntakeApprovalModal.value = false;
};

const approveAndLaunchIntake = async () => {
  const activeLink = selectedIntakeLink.value || intakeLink.value;
  if (!activeLink?.public_key) return;
  const activeUrl = getIntakeLinkUrl(activeLink);
  if (!activeUrl) return;
  try {
    intakeApprovalSubmitting.value = true;
    intakeApprovalError.value = '';
    if (!intakeApprovalStaffLastName.value.trim() || !intakeApprovalClientFirstName.value.trim()) {
      intakeApprovalError.value = 'Staff last name and client first name are required.';
      return;
    }
    await api.post(`/public-intake/${activeLink.public_key}/approve`, {
      organizationId: organizationId.value,
      mode: 'staff_assisted',
      staffLastName: intakeApprovalStaffLastName.value.trim(),
      clientFirstName: intakeApprovalClientFirstName.value.trim()
    });
    closeIntakeApproval();
    const launchUrl = new URL(activeUrl);
    launchUrl.searchParams.set('mode', 'staff_assisted');
    launchUrl.searchParams.set('staff_last_name', intakeApprovalStaffLastName.value.trim());
    launchUrl.searchParams.set('client_first_name', intakeApprovalClientFirstName.value.trim());
    launchUrl.searchParams.set('approved_at', new Date().toISOString());
    window.open(launchUrl.toString(), '_blank', 'noopener');
  } catch (e) {
    intakeApprovalError.value = e.response?.data?.error?.message || 'Failed to approve intake link';
  } finally {
    intakeApprovalSubmitting.value = false;
  }
};

const copyIntakeLink = async (link) => {
  const url = getIntakeLinkUrl(link || intakeLink.value);
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // ignore
  }
};

const downloadEnrollmentQr = () => {
  const key = primaryIntakeLink.value?.public_key;
  const src = intakeQrFancyMode.value[key] && intakeQrFancyByKey.value[key]
    ? intakeQrFancyByKey.value[key] : intakeQrByKey.value[key];
  if (!src) return;
  const anchor = document.createElement('a');
  anchor.href = src;
  anchor.download = 'schoolcarebridge-enrollment-qr.png';
  anchor.click();
};

const comingSoonTitle = computed(() => {
  const k = String(comingSoonKey.value || '');
  if (k === 'parent_qr') return 'Parent QR code (Coming soon)';
  if (k === 'parent_sign') return 'Parent fill + sign (Coming soon)';
  if (k === 'packet_upload') return 'Upload packet (Coming soon)';
  return 'Coming soon';
});
const selectedClient = ref(null);
const notificationClientPane = ref(null);
const portalMode = ref('home'); // home | providers | days | roster | skills | events | calendar | school_staff | settings | documents | faq | messages
const portalBootstrapLoading = ref(false);
const rosterStatusFilterKey = ref(''); // client_status_key filter for roster panel
const rosterActionFilterKey = ref(''); // lifecycle action filter (fall_confirmation, agency_insurance, …)
const rosterSchoolYearSelection = ref('current'); // 'current' | YYYY-YYYY
const rosterSchoolYearsLoaded = ref(false);
const rosterAvailableSchoolYears = ref([]);
const currentSchoolYearLabel = computed(() => computeCurrentSchoolYearLabel());
const priorSchoolYearOptions = computed(() =>
  priorSchoolYearsFromAvailable(rosterAvailableSchoolYears.value, currentSchoolYearLabel.value)
);
const rosterSchoolYearFilterParam = computed(() => {
  const sel = String(rosterSchoolYearSelection.value || 'current').trim();
  return sel === 'current' ? 'current' : sel;
});
const adminSelectedClient = ref(null);
const adminClientLoading = ref(false);
const adminClientNavigationIds = ref([]);
const adminClientActiveTab = ref('');
const quickChecklistClient = ref(null);
const canEditClientActions = ref(false);
const cardIconOrg = ref(null); // affiliated agency record (for School Portal card icon overrides)
const showAnnouncementModal = ref(false);
const announcementDraftTitle = ref('');
const announcementDraftMessage = ref('');
const announcementDraftStartsAt = ref('');
const announcementDraftEndsAt = ref('');
const announcementCreating = ref(false);
const announcementCreateError = ref('');
const announcementCreateSuccess = ref('');

const daysClientFindQuery = ref('');
const daysClientFindWorking = ref(false);
const daysClientFindMessage = ref('');
const daysHighlightClientId = ref(null);
const daysHighlightProviderUserId = ref(null);
let daysFindHighlightTimer = null;

const requestedPortalMode = computed(() => String(route.query?.sp || '').trim().toLowerCase());

const demoProviderIdFromRoute = () => {
  const raw = route.query?.provider ?? route.query?.providerId ?? route.query?.provider_user_id ?? '';
  const n = Number.parseInt(String(raw || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};

const clearPublicDemoProviderQueryKeys = (query = {}) => {
  const q = { ...query };
  delete q.provider;
  delete q.providerId;
  delete q.provider_user_id;
  delete q.chat;
  return q;
};

const closeDemoProviderProfile = async ({ replace = true } = {}) => {
  if (!isPublicDemo.value || !demoProviderIdFromRoute()) return;
  const q = clearPublicDemoProviderQueryKeys(route.query || {});
  try {
    const nav = replace ? router.replace.bind(router) : router.push.bind(router);
    await nav({ path: route.path, query: q });
  } catch {
    // ignore navigation failures
  }
};
const notificationsFilter = computed(() => String(route.query?.notif || '').trim().toLowerCase());
const notificationsCreateOpen = computed(() => ['1', 'true', 'yes'].includes(String(route.query?.announcementCreate || '').trim().toLowerCase()));
const skillsUnassignedOnly = computed(() => {
  const raw = route.query?.skillsUnassigned ?? route.query?.skills_unassigned ?? '';
  return ['1', 'true', 'yes'].includes(String(raw || '').trim().toLowerCase());
});
const requestedClientId = computed(() => {
  const raw = route.query?.clientId ?? route.query?.client_id ?? '';
  const n = Number.parseInt(String(raw || ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
});

const PORTAL_MODES_WITH_SP = new Set([
  'providers',
  'days',
  'roster',
  'skills',
  'events',
  'calendar',
  'school_staff',
  'settings',
  'documents',
  'faq',
  'messages',
  'notifications'
]);

/** Keep panel mode in the URL so browser Back returns to school home, not the school picker. */
const syncPortalModeQuery = async (mode, { replace = false, queryExtras = null } = {}) => {
  const next = String(mode || 'home').trim().toLowerCase() || 'home';
  const currentSp = String(route.query?.sp || '').trim().toLowerCase();
  const desiredSp = next === 'home' || !PORTAL_MODES_WITH_SP.has(next) ? '' : next;
  let q = { ...(route.query || {}) };

  if (isPublicDemo.value) {
    q = clearPublicDemoProviderQueryKeys(q);
  }

  if (desiredSp) q.sp = desiredSp;
  else delete q.sp;

  if (next !== 'notifications') {
    delete q.notif;
    delete q.announcementCreate;
  }

  if (next !== 'roster') {
    delete q.status;
    delete q.action;
  }

  if (queryExtras && typeof queryExtras === 'object') {
    for (const [key, value] of Object.entries(queryExtras)) {
      if (value === undefined || value === null || value === '') delete q[key];
      else q[key] = value;
    }
  }

  const sameSp = (desiredSp || '') === (currentSp || '');
  const sameNotif = String(q.notif || '') === String(route.query?.notif || '');
  const sameCreate = String(q.announcementCreate || '') === String(route.query?.announcementCreate || '');
  const sameStatus = String(q.status || '') === String(route.query?.status || '');
  const sameAction = String(q.action || '') === String(route.query?.action || '');
  const demoProviderQueryChanged = isPublicDemo.value && ['provider', 'providerId', 'provider_user_id', 'chat'].some(
    (key) => String(q[key] || '') !== String(route.query?.[key] || '')
  );
  if (sameSp && sameNotif && sameCreate && sameStatus && sameAction && !demoProviderQueryChanged) return;

  try {
    const nav = replace ? router.replace.bind(router) : router.push.bind(router);
    await nav({ query: q });
  } catch {
    // ignore navigation failures (duplicate navigation, etc.)
  }
};

// Session key so the auto-greeting only shows once per login session per user+org.
const waiverNudgeSessionKey = computed(() => {
  const uid = authStore.user?.id || 'anon';
  const slug = organizationSlug.value || 'org';
  return `waiverNudgeSeen_${uid}_${slug}`;
});
const waiverNudgeAutoShownThisSession = () => {
  try { return sessionStorage.getItem(waiverNudgeSessionKey.value) === '1'; } catch { return false; }
};
const markWaiverNudgeSeenThisSession = () => {
  try { sessionStorage.setItem(waiverNudgeSessionKey.value, '1'); } catch {}
};

const goToWaiverFromNudge = async () => {
  markWaiverNudgeSeenThisSession();
  showWaiverNudge.value = false;
  await setPortalMode('documents');
};

const dismissWaiverNudge = () => {
  markWaiverNudgeSeenThisSession();
  showWaiverNudge.value = false;
};

const refreshWaiverGateStatus = async ({ force = false } = {}) => {
  if (!isSchoolStaff.value) {
    waiverGateStatus.value = null;
    return;
  }
  try {
    const status = await getSchoolStaffWaiverStatusForGate({
      api,
      authUser: authStore.user,
      organizationSlug: organizationSlug.value,
      forceRefresh: force
    });
    waiverGateStatus.value = status || null;
  } catch {
    waiverGateStatus.value = null;
  }
  // Auto-show the welcome nudge once per session when the waiver is still pending.
  if (waiverGateLocked.value && !waiverNudgeAutoShownThisSession()) {
    markWaiverNudgeSeenThisSession();
    showWaiverNudge.value = true;
  }
};

const setPortalMode = async (mode, { syncQuery = true, replace = false, queryExtras = null } = {}) => {
  const next = String(mode || '').trim().toLowerCase();
  if (!next) return;
  if (next === 'skills' && !canAccessSkillBuildersSchoolProgramNav.value) return;
  const changed = portalMode.value !== next;
  portalMode.value = next;
  const shouldSyncQuery = syncQuery && (
    changed ||
    queryExtras ||
    replace ||
    (isPublicDemo.value && demoProviderIdFromRoute())
  );
  if (shouldSyncQuery) {
    await syncPortalModeQuery(next, { replace, queryExtras });
  }
};

const applyRosterFiltersFromQuery = () => {
  rosterStatusFilterKey.value = String(route.query?.status || '').trim().toLowerCase();
  rosterActionFilterKey.value = String(route.query?.action || '').trim().toLowerCase();
};

const applyRequestedPortalMode = async (mode) => {
  const m = String(mode || '').trim().toLowerCase();
  if (m === 'roster') applyRosterFiltersFromQuery();
  else {
    rosterStatusFilterKey.value = '';
    rosterActionFilterKey.value = '';
  }
  if (!m) {
    if (portalMode.value !== 'home' && !waiverGateLocked.value) {
      await setPortalMode('home', { syncQuery: false });
    }
    return;
  }
  if (m === 'skills' && !canAccessSkillBuildersSchoolProgramNav.value) {
    try {
      const q = { ...(route.query || {}) };
      delete q.sp;
      delete q.skillsUnassigned;
      delete q.skills_unassigned;
      await router.replace({ query: q });
    } catch {
      // ignore
    }
    await setPortalMode('home', { syncQuery: false });
    return;
  }
  if (m === portalMode.value) return;

  if (m === 'providers') {
    await openProvidersPanel({ syncQuery: false });
    return;
  }
  if (m === 'days') {
    await openDaysPanel({ syncQuery: false });
    return;
  }
  if (m === 'notifications') {
    await openNotificationsPanel({ syncQuery: false });
    return;
  }
  if (m === 'messages') {
    await openMessages({ syncQuery: false });
    return;
  }
  if (m === 'events') {
    await openSchoolEventsPanel({ syncQuery: false });
    return;
  }
  if (m === 'calendar') {
    await openSchoolCalendarPanel({ syncQuery: false });
    return;
  }
  if (m === 'home') {
    await setPortalMode('home', { syncQuery: false });
    return;
  }
  // fall back to direct set for other known modes (URL already matches; don't push again)
  if (['roster', 'skills', 'school_staff', 'settings', 'documents', 'faq'].includes(m)) {
    await setPortalMode(m, { syncQuery: false });
  }
};

const openRosterPanel = (statusKey = '', actionKey = '') => {
  rosterStatusFilterKey.value = String(statusKey || '').trim().toLowerCase();
  rosterActionFilterKey.value = String(actionKey || '').trim().toLowerCase();
  void setPortalMode('roster', {
    queryExtras: {
      status: rosterStatusFilterKey.value || undefined,
      action: rosterActionFilterKey.value || undefined
    }
  });
};

const atGlance = computed(() => {
  if (store.portalStatsLoading) return { days: '—', clients: '—', slots: '—', pending: '—', packets: '—', waitlist: '—', staff: '—' };
  const s = store.portalStats || {};
  const days = Number.isFinite(Number(s.assigned_weekdays_count)) ? String(Number(s.assigned_weekdays_count)) : '0';
  const clients = Number.isFinite(Number(s.clients_assigned)) ? String(Number(s.clients_assigned)) : '0';
  const slots = Number.isFinite(Number(s.slots_available)) ? String(Number(s.slots_available)) : '0';
  const packets = String(Number(s.packets_pending) || 0);
  const pending = Number.isFinite(Number(s.clients_pending)) ? String(Number(s.clients_pending)) : '0';
  const waitlist = Number.isFinite(Number(s.clients_waitlist)) ? String(Number(s.clients_waitlist)) : '0';
  const staff = Number.isFinite(Number(s.school_staff_count)) ? String(Number(s.school_staff_count)) : '0';
  return { days, clients, slots, pending, packets, waitlist, staff };
});
const waitlistSchoolCount = computed(() => {
  const n = Number(store.portalStats?.clients_waitlist ?? 0);
  return Number.isFinite(n) && n >= 0 ? n : 0;
});

const roleNorm = computed(() =>
  isPublicDemo.value ? 'school_staff' : String(authStore.user?.role || '').toLowerCase()
);
const isSuperAdmin = computed(() => !isPublicDemo.value && roleNorm.value === 'super_admin');
const hasSupervisorCapability = computed(() => !isPublicDemo.value && isSupervisor(authStore.user));
// Caseload-bound roles always use "My roster". Supervisor privileges are additive and must
// never demote a provider/intern into supervisee-only school-roster mode.
const isProvider = computed(() =>
  ['provider', 'intern', 'intern_plus'].includes(roleNorm.value)
);
const isSupervisorProviderContext = computed(() => hasSupervisorCapability.value && isProvider.value);
const isSchoolStaff = computed(() => isPublicDemo.value || roleNorm.value === 'school_staff');
const canAddSchoolProviders = computed(() =>
  ['admin', 'support', 'super_admin'].includes(roleNorm.value) && !isPreviewOrDemo.value
);
const onSchoolProviderAdded = async () => {
  try {
    await store.fetchEligibleProviders();
    await store.fetchDays();
    await store.fetchPortalStats();
  } catch {
    // best-effort refresh
  }
};
/** School staff, assigned providers, and agency managers can add/edit events on this portal. */
const canManageSchoolEvents = computed(() => {
  // Public onboarding demo: show the Add flow (mutations are no-ops server-side).
  if (isPublicDemo.value) return !!authStore.user?.id;
  if (isPreviewOrDemo.value) return false;
  if (!authStore.user?.id) return false;
  return [
    'school_staff',
    'super_admin',
    'admin',
    'support',
    'staff',
    'clinical_practice_assistant',
    'provider_plus',
    'provider',
    'intern',
    'intern_plus'
  ].includes(roleNorm.value);
});
/** Admin / support / super_admin can permanently remove events from the portal. */
const canDeleteSchoolEvents = computed(() => {
  if (isPreviewOrDemo.value) return false;
  return ['super_admin', 'admin', 'support'].includes(roleNorm.value);
});
const deletingSchoolEventId = ref(null);
/** Providers (not school staff) can request assignment on attendable/staffable school events. */
const canRequestSchoolEventAssignment = computed(() => {
  if (isPreviewOrDemo.value) return false;
  if (!authStore.user?.id) return false;
  if (isSchoolStaff.value) return false;
  return [
    'provider',
    'provider_plus',
    'intern',
    'intern_plus',
    'clinical_practice_assistant',
    'admin',
    'support',
    'staff',
    'super_admin'
  ].includes(roleNorm.value);
});
const CALENDAR_ONLY_SCHOOL_EVENT_CATEGORIES = new Set([
  'holiday',
  'day_off',
  'sessions_prohibited',
  'first_day',
  'fall_check_in',
  'spring'
]);
const CALENDAR_ONLY_SCHOOL_EVENT_TYPES = new Set([
  'school_holiday',
  'school_day_off',
  'school_sessions_prohibited',
  'school_first_day',
  'school_fall_check_in',
  'school_spring_event'
]);
function isStaffableSchoolEvent(ev) {
  if (!ev?.id) return false;
  if (String(ev.schoolEventStatus || '').toLowerCase() === 'canceled') return false;
  const cat = String(ev.category || '').trim().toLowerCase();
  const typ = String(ev.eventType || '').trim().toLowerCase();
  if (CALENDAR_ONLY_SCHOOL_EVENT_CATEGORIES.has(cat) || CALENDAR_ONLY_SCHOOL_EVENT_TYPES.has(typ)) {
    return false;
  }
  // Attendable school events (Back to School, open house, etc.)
  return typ.startsWith('school_') || !!cat;
}
const staffingEvent = ref(null);
const schoolEventStaffingAgencyId = computed(() => {
  const fromEvent = Number(staffingEvent.value?.agencyId || 0);
  if (fromEvent) return fromEvent;
  const fromAffil = Number(affiliatedAgencyId.value || 0);
  return fromAffil || null;
});
function schoolEventAssignmentButtonLabel(ev) {
  if (ev?.currentUserAssigned) return 'Assigned';
  const st = String(ev?.currentUserRequestStatus || '').toLowerCase();
  if (st === 'pending') return 'Request pending';
  return 'Request to be assigned';
}
const openSchoolEventStaffing = (ev) => {
  if (!canRequestSchoolEventAssignment.value || !isStaffableSchoolEvent(ev)) return;
  staffingEvent.value = {
    ...ev,
    schoolId: ev.schoolId || ev.organizationId || organizationId.value,
    organizationId: ev.organizationId || organizationId.value,
    schoolName: ev.schoolName || organizationName.value || organizationDisplayName.value || ''
  };
};
const closeSchoolEventStaffing = () => {
  staffingEvent.value = null;
};
const onSchoolEventStaffingChanged = async () => {
  await loadSchoolPortalEvents();
  await schoolCalendarPanelRef.value?.reload?.();
};
const canManageMarketingCampaigns = computed(() => {
  if (isPreviewOrDemo.value) return false;
  const r = String(authStore.user?.role || '').toLowerCase();
  return ['admin', 'super_admin', 'support'].includes(r);
});
const waiverGateStatus = ref(null);
const showWaiverNudge = ref(false);
const waiverGateLocked = computed(() => (
  !isPublicDemo.value
  && isSchoolStaff.value
  && Boolean(waiverGateStatus.value?.required)
  && !Boolean(waiverGateStatus.value?.isSigned)
));
// Schools available to school staff (for multi-school selector)
const schoolStaffSchools = computed(() => {
  if (!isSchoolStaff.value) return [];
  const fromStore = agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? [];
  const agencies = Array.isArray(fromStore) && fromStore.length > 0 ? fromStore : [];
  const isPortalOrg = (a) => {
    const t = String(a?.organization_type || a?.organizationType || '').toLowerCase();
    if (t === 'school' || t === 'program' || t === 'learning') return true;
    // Affiliated child orgs sometimes lack organization_type — still treat as portals.
    return !!(a?.affiliated_agency_id || a?.affiliatedAgencyId);
  };
  const pickSlug = (a) => String(a?.portal_url || a?.portalUrl || a?.slug || '').trim() || null;
  const pickName = (a) => String(a?.name || a?.official_name || pickSlug(a) || 'School').trim() || 'School';
  const bySlug = new Map();
  for (const a of agencies.filter(isPortalOrg)) {
    const slug = pickSlug(a);
    if (!slug || bySlug.has(slug)) continue;
    bySlug.set(slug, { slug, name: pickName(a) });
  }
  return Array.from(bySlug.values());
});
const showSchoolSelector = computed(() =>
  !isPublicDemo.value && isSchoolStaff.value && schoolStaffSchools.value.length > 1
);
const selectedSchoolSlug = ref('');
const onSchoolSelect = () => {
  const slug = selectedSchoolSlug.value;
  if (!slug || slug === organizationSlug.value) return;
  router.push(`/${slug}/dashboard`);
};
const showAdminSchoolSwitcher = computed(() => ['super_admin', 'admin', 'support'].includes(roleNorm.value));
const adminSchoolSwitcherOpen = ref(false);
const adminSchoolSwitcherSearch = ref('');
const adminSchoolsList = computed(() => {
  if (!showAdminSchoolSwitcher.value) return [];
  const fromStore = roleNorm.value === 'super_admin' 
    ? (agencyStore.agencies?.value ?? agencyStore.agencies ?? [])
    : (agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? []);
  const agencies = Array.isArray(fromStore) ? fromStore : [];
  return agencies
    .filter(a => {
      const t = String(a?.organization_type || a?.organizationType || '').toLowerCase();
      return t === 'school';
    })
    .map(a => {
      const slug = String(a?.portal_url || a?.portalUrl || a?.slug || '').trim() || null;
      const name = String(a?.name || a?.official_name || slug || 'School').trim() || 'School';
      const logo = a?.logo_url || a?.logoUrl || null;
      return { slug, name, logo, initials: name.substring(0, 2).toUpperCase() };
    })
    .filter(s => s.slug)
    .sort((a, b) => a.name.localeCompare(b.name));
});
const adminSchoolsFiltered = computed(() => {
  const query = adminSchoolSwitcherSearch.value.toLowerCase().trim();
  if (!query) return adminSchoolsList.value;
  return adminSchoolsList.value.filter(s => s.name.toLowerCase().includes(query));
});
const goToAdminSchool = (slug) => {
  adminSchoolSwitcherOpen.value = false;
  if (!slug || slug === organizationSlug.value) return;
  router.push(`/${slug}/dashboard`);
};

const canBackToSchools = computed(() => ['super_admin', 'admin', 'staff', 'support'].includes(roleNorm.value));
const canManageSchoolPortalBackofficeNav = computed(() =>
  ['super_admin', 'admin', 'support'].includes(roleNorm.value)
);
const backToSchoolsPath = computed(() => {
  const orgType = String(organizationStore.organizationContext?.organizationType || organizationStore.currentOrganization?.organization_type || 'school').toLowerCase();
  const orgTypeParam = ['school', 'program', 'learning'].includes(orgType) ? orgType : 'school';
  const parentAgency = cardIconOrg.value;
  const parentSlug = parentAgency?.portal_url || parentAgency?.portalUrl || parentAgency?.slug;
  if (typeof parentSlug === 'string' && parentSlug.trim()) {
    return `/${parentSlug.trim()}/admin/schools/overview?orgType=${orgTypeParam}`;
  }
  return `/admin/schools/overview?orgType=${orgTypeParam}`;
});
const allSchoolPortalsPath = computed(() => {
  const slug = portalTenantSlug.value;
  if (slug) return `/${slug}/admin/school-portals`;
  return '/admin/school-portals';
});

/** Non-school-staff users lose global nav in the portal shell — offer explicit exit links. */
const canExitSchoolPortalShell = computed(() =>
  !isPublicDemo.value && !isPreviewOrDemo.value && !isSchoolStaff.value && authStore.user?.id
);
const portalTenantSlug = computed(() => {
  const parent = cardIconOrg.value;
  const fromParent = String(parent?.portal_url || parent?.portalUrl || parent?.slug || '').trim();
  if (fromParent) return fromParent;
  const fromAgency = String(
    agencyStore.currentAgency?.slug || agencyStore.currentAgency?.portal_url || ''
  ).trim();
  if (fromAgency) return fromAgency;
  return '';
});
const agencyExitBusy=ref(false),agencyExitError=ref('');
async function exitToAgencyWorkspace(section='dashboard') {
 if(agencyExitBusy.value)return;
 agencyExitBusy.value=true;agencyExitError.value='';
 try {
  await transferSchoolAgencySession({agencies:agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? [],parentId:Number(affiliatedAgencyId.value || cardIconOrg.value?.id),section,role:authStore.user?.role,userId:authStore.user?.id},{api,router});
 } catch(e){agencyExitError.value=e.response?.data?.error?.message||e.message||'Your agency workspace could not be opened. Sign in with your agency account.';}
 finally{agencyExitBusy.value=false;}
}
const portalMyDashboardPath = computed(() => {
  if (roleNorm.value === 'super_admin' || roleNorm.value === 'superadmin') return '/dashboard';
  const slug = portalTenantSlug.value;
  return slug ? `/${slug}/dashboard` : '/dashboard';
});
const canExitToAdminDashboard = computed(() =>
  ['super_admin', 'admin', 'support', 'staff'].includes(roleNorm.value)
);
const portalAdminDashboardPath = computed(() => {
  const slug = portalTenantSlug.value;
  if (slug) return `/${slug}/admin-dashboard`;
  if (roleNorm.value === 'super_admin' || roleNorm.value === 'superadmin') return '/admin';
  return '/admin-dashboard';
});
// Days / Providers stay available for providers. Supervisor privileges must not block
// those panels — the only school-portal restriction for providers is own-client roster.
const canAccessSchedulingPanels = computed(() => true);
const schedulingDisabledReason = computed(() => '');

const settingsIconUrl = computed(() => {
  return brandingStore.getAdminQuickActionIconUrl('settings', cardIconOrg.value || null);
});

const notificationsUnreadCount = ref(0);
const notificationsNewestSnippet = ref('');
const newestSchoolNotification = ref(null);
const openLatestSchoolNotification = () => {
  const item = newestSchoolNotification.value;
  if (item?.kind === 'doc' && item.client_id && !item.client_access_locked) return openClientFromNotification({ clientId: item.client_id, documentId: item.phi_document_id, filename: item.original_name, pane: 'documents' });
  return openNotificationsPanel();
};
const bannerItems = ref([]);
const scrollingBannerItems = computed(() => {
  const list = Array.isArray(bannerItems.value) ? bannerItems.value : [];
  return list.filter((a) => String(a?.display_type || 'announcement').toLowerCase() !== 'splash');
});

const splashAnnouncementItems = computed(() => {
  const list = Array.isArray(bannerItems.value) ? bannerItems.value : [];
  return list
    .filter((a) => String(a?.display_type || 'announcement').toLowerCase() === 'splash')
    .sort((a, b) => new Date(a?.starts_at || 0).getTime() - new Date(b?.starts_at || 0).getTime());
});

const SCHOOL_SPLASH_PREFIX = 'schoolPortalSplash';
const splashDismissVersion = ref(0);

const splashDismissKey = (item) => {
  const userId = Number(authStore.user?.id || 0);
  const orgId = Number(organizationId.value || 0);
  const splashId = Number(item?.id || 0);
  if (!userId || !orgId || !splashId) return null;
  return `${SCHOOL_SPLASH_PREFIX}:${userId}:${orgId}:${splashId}`;
};

const isSplashDismissed = (item) => {
  const key = splashDismissKey(item);
  if (!key) return false;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const untilTs = Number.parseInt(String(raw), 10);
    if (!Number.isFinite(untilTs) || untilTs <= Date.now()) {
      localStorage.removeItem(key);
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

const openSplashAnnouncements = computed(() => {
  void splashDismissVersion.value;
  return splashAnnouncementItems.value.filter((item) => !isSplashDismissed(item));
});

const currentSplashAnnouncement = computed(() => openSplashAnnouncements.value[0] || null);

const splashTitleText = computed(() => {
  const title = String(currentSplashAnnouncement.value?.title || '').trim();
  if (title && title.toLowerCase() !== 'announcement') return title;
  return 'Important announcement';
});

const formatSplashEndsAt = (dateLike) => {
  const dt = new Date(dateLike || 0);
  if (!Number.isFinite(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const dismissCurrentSplash = () => {
  const item = currentSplashAnnouncement.value;
  if (!item) return;
  const key = splashDismissKey(item);
  if (!key) return;
  const endsAt = new Date(item.ends_at || 0).getTime();
  const expiry = Number.isFinite(endsAt) && endsAt > Date.now() ? endsAt : Date.now() + 14 * 24 * 60 * 60 * 1000;
  try { localStorage.setItem(key, String(expiry)); } catch {}
  splashDismissVersion.value++;
};

const bannerTexts = computed(() => {
  const list = scrollingBannerItems.value;
  return list
    .map((a) => {
      const title = String(a?.title || '').trim();
      const msg = String(a?.message || '').trim();
      const t = title && title.toLowerCase() !== 'announcement' ? `${title}: ${msg}` : msg;
      return String(t || '').trim();
    })
    .filter(Boolean)
    .slice(0, 10);
});

const clientLabelMode = ref('codes'); // 'codes' | 'initials' | 'full_name'
const labelModeBeforeFullName = ref('codes');
const showCodesHelp = ref(false);
const showFullNameWarning = ref(false);
const fullNameAcknowledged = ref(false);
const fullNameUntil = ref(0);
const fullNameRemainingMs = ref(0);
let fullNameTickTimer = null;
const codesPrivacyHelp =
  'Codes hide identities more; initials are easier to recognize. Show full names only after acknowledging the HIPAA warning — names revert to codes or initials after 10 minutes.';
const isShowingFullNames = computed(
  () => clientLabelMode.value === 'full_name' && Date.now() < Number(fullNameUntil.value || 0)
);
const fullNamesButtonLabel = computed(() => {
  if (!isShowingFullNames.value) return 'Show full names';
  return `Hide full names (${formatFullNameCountdown(fullNameRemainingMs.value)})`;
});
const fullNamesButtonTitle = computed(() => {
  if (isShowingFullNames.value) {
    return `Full names are visible. They revert to ${labelModeBeforeFullName.value === 'initials' ? 'initials' : 'codes'} in ${formatFullNameCountdown(fullNameRemainingMs.value)}.`;
  }
  return 'Display full student names for 10 minutes after a HIPAA acknowledgment.';
});

const persistSafeLabelMode = (mode) => {
  const safe = mode === 'initials' ? 'initials' : 'codes';
  try {
    window.localStorage.setItem('schoolPortalClientLabelMode', safe);
  } catch {
    // ignore
  }
};

const clearFullNameSession = () => {
  try {
    window.sessionStorage.removeItem(SCHOOL_PORTAL_FULL_NAME_UNTIL_KEY);
    window.sessionStorage.removeItem(SCHOOL_PORTAL_FULL_NAME_PREV_KEY);
  } catch {
    // ignore
  }
};

const stopFullNameTimer = () => {
  if (fullNameTickTimer) {
    clearInterval(fullNameTickTimer);
    fullNameTickTimer = null;
  }
};

const revertFullNames = () => {
  stopFullNameTimer();
  const prev = labelModeBeforeFullName.value === 'initials' ? 'initials' : 'codes';
  clientLabelMode.value = prev;
  fullNameUntil.value = 0;
  fullNameRemainingMs.value = 0;
  persistSafeLabelMode(prev);
  clearFullNameSession();
};

const tickFullNameTimer = () => {
  const remaining = Number(fullNameUntil.value || 0) - Date.now();
  if (remaining <= 0) {
    revertFullNames();
    return;
  }
  fullNameRemainingMs.value = remaining;
};

const startFullNameTimer = (untilTs) => {
  stopFullNameTimer();
  fullNameUntil.value = untilTs;
  tickFullNameTimer();
  fullNameTickTimer = setInterval(tickFullNameTimer, 1000);
};

const onShowFullNamesClick = async () => {
  showCodesHelp.value = false;
  if (isShowingFullNames.value) {
    revertFullNames();
    return;
  }
  try {
    const { data } = await api.get('/account-security');
    if (!data.verified && data.required) {
      window.dispatchEvent(new Event('account-security-required'));
      router.push('/account-security');
      return;
    }
  } catch {
    router.push('/account-security');
    return;
  }
  fullNameAcknowledged.value = false;
  showFullNameWarning.value = true;
};

const cancelFullNameReveal = () => {
  showFullNameWarning.value = false;
  fullNameAcknowledged.value = false;
};

const confirmFullNameReveal = () => {
  if (!fullNameAcknowledged.value) return;
  const prev = clientLabelMode.value === 'initials' ? 'initials' : 'codes';
  labelModeBeforeFullName.value = prev;
  persistSafeLabelMode(prev);
  const until = Date.now() + SCHOOL_PORTAL_FULL_NAME_MS;
  try {
    window.sessionStorage.setItem(SCHOOL_PORTAL_FULL_NAME_UNTIL_KEY, String(until));
    window.sessionStorage.setItem(SCHOOL_PORTAL_FULL_NAME_PREV_KEY, prev);
  } catch {
    // ignore
  }
  clientLabelMode.value = 'full_name';
  showFullNameWarning.value = false;
  fullNameAcknowledged.value = false;
  startFullNameTimer(until);
};

const toggleClientLabelMode = () => {
  showCodesHelp.value = false;
  if (isShowingFullNames.value) {
    revertFullNames();
  }
  clientLabelMode.value = clientLabelMode.value === 'codes' ? 'initials' : 'codes';
  persistSafeLabelMode(clientLabelMode.value);
};

const parseJsonMaybe = (v) => {
  if (!v) return null;
  if (typeof v === 'object') return v;
  if (typeof v !== 'string') return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

const loadNotificationsPreview = async () => {
  try {
    const orgId = Number(organizationId.value || 0);
    const uid = authStore.user?.id;
    if (!orgId || !uid) {
      notificationsUnreadCount.value = 0;
      notificationsNewestSnippet.value = '';
    newestSchoolNotification.value = null;
      return;
    }

    const [prefResp, feedResp] = await Promise.all([
      api.get(`/users/${uid}/preferences`, { skipGlobalLoading: true }),
      api.get(`/school-portal/${orgId}/notifications/feed`, { skipGlobalLoading: true })
    ]);

    const pref = prefResp?.data || {};
    const raw = pref.school_portal_notifications_progress;
    const m = parseJsonMaybe(raw) || raw;
    const progress = m && typeof m === 'object' && m.by_org
      ? { ...m, dismissed_by_org: m.dismissed_by_org && typeof m.dismissed_by_org === 'object' ? m.dismissed_by_org : {} }
      : { by_org: m && typeof m === 'object' ? m : {}, by_org_kind: {}, by_org_client_kind: {}, dismissed_by_org: {} };
    const orgKey = String(orgId);
    const byOrg = progress?.by_org || {};
    const byOrgKind = progress?.by_org_kind?.[orgKey] || {};
    const byOrgClientKind = progress?.by_org_client_kind?.[orgKey] || {};

    const lastSeenForItem = (it) => {
      const kind = String(it?.kind || '').toLowerCase();
      const clientId = it?.client_id ? String(it.client_id) : '';
      if (clientId && byOrgClientKind[clientId]?.[kind]) {
        const t = new Date(byOrgClientKind[clientId][kind]).getTime();
        return Number.isFinite(t) ? t : 0;
      }
      if (byOrgKind[kind]) {
        const t = new Date(byOrgKind[kind]).getTime();
        return Number.isFinite(t) ? t : 0;
      }
      const iso = byOrg[orgKey] || '';
      return iso ? new Date(iso).getTime() : 0;
    };

    const dismissedList = progress?.dismissed_by_org?.[orgKey] || [];
    const dismissedSet = new Set(Array.isArray(dismissedList) ? dismissedList.map(String) : []);

    const feed = Array.isArray(feedResp?.data) ? feedResp.data : [];
    const unread = feed.filter((it) => {
      const id = String(it?.id ?? '');
      if (dismissedSet.has(id)) return false;
      const t = it?.created_at ? new Date(it.created_at).getTime() : 0;
      return Number.isFinite(t) && t > lastSeenForItem(it);
    });

    notificationsUnreadCount.value = unread.length;
    const newest = feed?.[0] || null;
    newestSchoolNotification.value = newest;
    const formatClientLabel = (it) => {
      if (it?.client_access_locked) return 'NO ROI';
      const code = String(it?.client_identifier_code || '').trim();
      const initials = String(it?.client_initials || '').trim();
      if (it?.client_force_code_only) return code || initials || '';
      return formatSchoolPortalClientLabel(
        {
          initials,
          identifier_code: code,
          full_name: it?.client_full_name,
          client_force_code_only: it?.client_force_code_only
        },
        clientLabelMode.value
      );
    };
    const formatNotificationMessage = (it) => {
      const raw = String(it?.message || '').trim();
      const kind = String(it?.kind || '').toLowerCase();
      if (kind === 'announcement') return raw;
      const label = formatClientLabel(it);
      if (!label) return raw;
      const idx = raw.indexOf(':');
      const suffix = idx >= 0 ? raw.slice(idx + 1).trim() : raw;
      return suffix ? `${label}: ${suffix}` : label;
    };
    const newestMsg = formatNotificationMessage(newest);
    notificationsNewestSnippet.value = newestMsg ? (newestMsg.length > 90 ? `${newestMsg.slice(0, 90)}…` : newestMsg) : '';
  } catch {
    notificationsUnreadCount.value = 0;
    notificationsNewestSnippet.value = '';
    newestSchoolNotification.value = null;
  }
};

const messagesUnreadCount = ref(0);
const fetchMessagesUnread = async () => {
  if (!authStore.user?.id) return;
  try {
    const resp = await api.get('/chat/threads', { skipGlobalLoading: true });
    const threads = Array.isArray(resp.data) ? resp.data : [];
    messagesUnreadCount.value = threads.reduce((s, t) => s + (Number(t.unread_count) || 0), 0);
  } catch {
    // ignore
  }
};
const openMessages = async ({ syncQuery = true } = {}) => {
  await setPortalMode('messages', { syncQuery });
  if (!Array.isArray(store.eligibleProviders) || store.eligibleProviders.length === 0) {
    await store.fetchEligibleProviders();
  }
  await fetchMessagesUnread();
};

const openNotificationsPanel = async ({ createAnnouncement = false, syncQuery = true } = {}) => {
  await setPortalMode('notifications', {
    syncQuery,
    ...(createAnnouncement ? { queryExtras: { announcementCreate: '1' } } : {})
  });
  // Preview will be refreshed by the panel itself on open/mark seen, but keep badge responsive.
  await Promise.all([loadNotificationsPreview(), loadBannerAnnouncements()]);
};

const schoolPortalNavigateMode = async (mode) => {
  const m = String(mode || 'home').trim().toLowerCase() || 'home';

  const closeTutorialPanels = () => {
    showHelpDesk.value = false;
    helpDeskTicketId.value = null;
    showUploadModal.value = false;
    closeIntakeModal();
  };

  if (m === 'home') {
    closeTutorialPanels();
    await setPortalMode('home');
    return;
  }
  if (m === 'days') {
    closeTutorialPanels();
    await openDaysPanel();
    return;
  }
  if (m === 'providers') {
    closeTutorialPanels();
    await openProvidersPanel();
    return;
  }
  if (m === 'events') {
    closeTutorialPanels();
    await openSchoolEventsPanel();
    return;
  }
  if (m === 'calendar') {
    closeTutorialPanels();
    await openSchoolCalendarPanel();
    return;
  }
  if (m === 'notifications') {
    closeTutorialPanels();
    await openNotificationsPanel();
    return;
  }
  if (m === 'messages') {
    closeTutorialPanels();
    await openMessages();
    return;
  }
  if (m === 'digital_forms') {
    closeTutorialPanels();
    await setPortalMode('home');
    await openIntakeModal('qr');
    return;
  }
  if (m === 'printable_forms' || m === 'printable_packets') {
    closeTutorialPanels();
    await openPrintableModal();
    return;
  }
  if (m === 'upload_packet') {
    closeTutorialPanels();
    await setPortalMode('home');
    showUploadModal.value = true;
    return;
  }
  if (m === 'contact_admin') {
    closeTutorialPanels();
    showHelpDesk.value = true;
    return;
  }
  closeTutorialPanels();
  await setPortalMode(m);
};

provide('schoolPortalNavigateMode', schoolPortalNavigateMode);

const onNotificationsUpdated = async () => {
  await Promise.all([loadNotificationsPreview(), loadBannerAnnouncements()]);
};

watch(
  () => clientLabelMode.value,
  () => {
    // Refresh notification preview when label mode changes.
    loadNotificationsPreview();
  }
);

const loadBannerAnnouncements = async () => {
  try {
    const orgId = Number(organizationId.value || 0);
    if (!orgId) {
      bannerItems.value = [];
      return;
    }
    const r = await api.get(`/school-portal/${orgId}/announcements/banner`, { skipGlobalLoading: true });
    bannerItems.value = Array.isArray(r.data) ? r.data : [];
  } catch {
    bannerItems.value = [];
  }
};

const toAnnouncementLocalInput = (date) => {
  const d = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const initAnnouncementDefaults = () => {
  const now = new Date();
  const ends = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  announcementDraftStartsAt.value = toAnnouncementLocalInput(now);
  announcementDraftEndsAt.value = toAnnouncementLocalInput(ends);
};

const canSubmitAnnouncement = computed(() => {
  if (!authStore.user?.id) return false;
  if (!organizationId.value) return false;
  if (!announcementDraftMessage.value.trim()) return false;
  if (!announcementDraftStartsAt.value || !announcementDraftEndsAt.value) return false;
  return true;
});

const openAnnouncementModal = () => {
  announcementCreateError.value = '';
  announcementCreateSuccess.value = '';
  announcementDraftTitle.value = '';
  announcementDraftMessage.value = '';
  initAnnouncementDefaults();
  showAnnouncementModal.value = true;
};

const closeAnnouncementModal = () => {
  if (announcementCreating.value) return;
  showAnnouncementModal.value = false;
  announcementCreateError.value = '';
};

const openAdminToolsModal = () => {
  adminToolsError.value = '';
  adminToolsResult.value = null;
  showAdminToolsModal.value = true;
};

const closeAdminToolsModal = () => {
  if (adminToolsRunning.value) return;
  showAdminToolsModal.value = false;
};

const runRestoreIntakeArtifacts = async () => {
  if (!isSuperAdmin.value || !organizationId.value) return;
  adminToolsRunning.value = true;
  adminToolsError.value = '';
  adminToolsResult.value = null;
  try {
    const resp = await api.post(`/school-portal/${organizationId.value}/admin-tools/restore-intake-artifacts`);
    adminToolsResult.value = resp.data || null;
  } catch (e) {
    adminToolsError.value = e?.response?.data?.error?.message || 'Failed to restore intake artifacts';
  } finally {
    adminToolsRunning.value = false;
  }
};

const submitAnnouncementModal = async () => {
  if (!canSubmitAnnouncement.value) return;
  announcementCreating.value = true;
  announcementCreateError.value = '';
  announcementCreateSuccess.value = '';
  try {
    await api.post(`/school-portal/${organizationId.value}/announcements`, {
      title: announcementDraftTitle.value.trim() || null,
      message: announcementDraftMessage.value.trim(),
      starts_at: new Date(announcementDraftStartsAt.value),
      ends_at: new Date(announcementDraftEndsAt.value)
    });
    announcementCreateSuccess.value = 'Announcement posted.';
    showAnnouncementModal.value = false;
    await Promise.all([loadNotificationsPreview(), loadBannerAnnouncements()]);
  } catch (e) {
    announcementCreateError.value = e?.response?.data?.error?.message || 'Failed to post announcement';
  } finally {
    announcementCreating.value = false;
  }
};

const canShowSchoolSettingsButton = computed(() => {
  if (!['super_admin', 'admin', 'staff'].includes(roleNorm.value)) return false;
  const affId = affiliatedAgencyId.value ? Number(affiliatedAgencyId.value) : null;
  if (!affId) return false;
  if (roleNorm.value === 'super_admin') return true;
  const list = Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : [];
  return list.some((a) => Number(a?.id) === Number(affId));
});

const loadSupervisorScheduleEligibility = async () => {
  if (!isSupervisorProviderContext.value) {
    schedulingEligibilityResolved.value = true;
    supervisorSuperviseeIds.value = [];
    return;
  }
  const userId = Number(authStore.user?.id || 0);
  if (!userId) {
    schedulingEligibilityResolved.value = true;
    supervisorSuperviseeIds.value = [];
    return;
  }
  schedulingEligibilityResolved.value = false;
  try {
    const response = await api.get(`/supervisor-assignments/supervisor/${userId}`);
    const rows = Array.isArray(response.data) ? response.data : [];
    supervisorSuperviseeIds.value = rows
      .map((r) => Number(r?.supervisee_id || 0))
      .filter(Boolean);
  } catch {
    supervisorSuperviseeIds.value = [];
  } finally {
    schedulingEligibilityResolved.value = true;
  }
};

const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const additionalAvailabilityHref = '/dashboard?tab=submit';
const WEEKLY_AVAILABILITY_PROMPT_KEY = 'schoolPortalWeeklyAvailabilityPrompt';

const parseServiceDays = (raw) => {
  const s = String(raw || '');
  if (!s.trim()) return [];
  return s
    .split(',')
    .map((d) => d.trim())
    .filter((d) => DAY_ORDER.includes(d));
};

const weekKeyForDate = (value = new Date()) => {
  const d = new Date(value);
  d.setHours(0, 0, 0, 0);
  const day = (d.getDay() + 6) % 7; // monday=0
  d.setDate(d.getDate() - day + 3); // thursday-based ISO week anchor
  const firstThursday = new Date(d.getFullYear(), 0, 4);
  firstThursday.setHours(0, 0, 0, 0);
  const firstDay = (firstThursday.getDay() + 6) % 7;
  firstThursday.setDate(firstThursday.getDate() - firstDay + 3);
  const weekNo = 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 24 * 60 * 60 * 1000));
  return `${d.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
};

const weeklyAvailabilityPromptStorageKey = computed(() => {
  const uid = Number(authStore.user?.id || 0);
  const orgId = Number(organizationId.value || 0);
  if (!uid || !orgId) return '';
  return `${WEEKLY_AVAILABILITY_PROMPT_KEY}:${uid}:${orgId}`;
});

const hasSeenWeeklyAvailabilityPrompt = () => {
  const k = weeklyAvailabilityPromptStorageKey.value;
  if (!k) return false;
  try {
    return localStorage.getItem(k) === weekKeyForDate(new Date());
  } catch {
    return false;
  }
};

const markWeeklyAvailabilityPromptSeen = () => {
  const k = weeklyAvailabilityPromptStorageKey.value;
  if (!k) return;
  try {
    localStorage.setItem(k, weekKeyForDate(new Date()));
  } catch {
    // ignore
  }
};

const isProviderRoleForAvailability = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  return ['provider', 'provider_plus', 'intern', 'intern_plus', 'supervisor', 'clinical_practice_assistant'].includes(role);
});

const slotVerification = useSlotVerification(() => organizationId.value);
const slotVerificationPending = ref(null);
const wasOpenedByPendingVerification = ref(false);
const slotVerificationRequesterLabel = computed(() => {
  const r = slotVerificationPending.value || {};
  const role = String(r.requested_by_role || '').replace(/_/g, ' ').trim();
  if (role) return `An ${role}`.replace('An staff', 'A staff member').replace('An super admin', 'A super admin');
  return 'A school admin';
});

const selectedAvailabilityAssignment = computed(() => {
  const day = String(availabilitySelectedDay.value || '');
  if (!day) return null;
  return (availabilityDayOptions.value || []).find((d) => String(d.day_of_week || '') === day) || null;
});

const resetAvailabilityDraftFromSelectedDay = () => {
  const day = selectedAvailabilityAssignment.value;
  availabilityDeltaSlots.value = 0;
  availabilityNote.value = '';
  availabilityError.value = '';
  availabilityMoveToDay.value = '';
  availabilityNewStart.value = String(day?.start_time || '').slice(0, 5) || '';
  availabilityNewEnd.value = String(day?.end_time || '').slice(0, 5) || '';
};

const availabilityMoveToDayOptions = computed(() => {
  const current = String(availabilitySelectedDay.value || '');
  const existing = new Set((availabilityDayOptions.value || []).map((d) => String(d.day_of_week)));
  return DAY_ORDER.filter((d) => d !== current).map((d) => ({
    value: d,
    label: existing.has(d) ? `${d} (already at this school)` : d
  }));
});

const ensureAvailabilityContext = async ({ force = false } = {}) => {
  if (!organizationId.value || !isProviderRoleForAvailability.value) return;
  if (!force && availabilityDayOptions.value.length > 0) return;
  try {
    availabilityContextLoading.value = true;
    availabilityContextError.value = '';
    const orgKey = organizationId.value;
    const uid = Number(authStore.user?.id || 0);
    const [providerResp, rosterResp] = await Promise.all([
      api.get(`/school-portal/${orgKey}/providers/scheduling`, { skipGlobalLoading: true }),
      api.get(`/school-portal/${orgKey}/my-roster`, { skipGlobalLoading: true })
    ]);
    const providers = Array.isArray(providerResp.data) ? providerResp.data : [];
    const mine = providers.find((p) => Number(p?.provider_user_id || 0) === uid) || null;
    const assignments = Array.isArray(mine?.assignments) ? mine.assignments : [];
    const roster = Array.isArray(rosterResp.data) ? rosterResp.data : [];
    availabilityAssignedClientsTotal.value = roster.length;
    availabilityProviderName.value = mine
      ? `${mine.first_name || ''} ${mine.last_name || ''}`.trim()
      : `${authStore.user?.first_name || ''} ${authStore.user?.last_name || ''}`.trim();

    const clientsByDay = new Map();
    for (const day of DAY_ORDER) clientsByDay.set(day, 0);
    for (const c of roster) {
      const days = parseServiceDays(c?.service_day);
      const uniqueDays = Array.from(new Set(days));
      for (const d of uniqueDays) {
        clientsByDay.set(d, Number(clientsByDay.get(d) || 0) + 1);
      }
    }

    const next = assignments
      .filter((a) => DAY_ORDER.includes(String(a?.day_of_week || '')))
      .map((a) => {
        const day = String(a.day_of_week || '');
        const clientsAssigned = Number(clientsByDay.get(day) || 0);
        const slotsTotal = Number(a?.slots_total ?? 0);
        const rawAvailable = Number(a?.slots_available);
        const slotsAvailable = Number.isFinite(rawAvailable) ? rawAvailable : (slotsTotal - clientsAssigned);
        return {
          day_of_week: day,
          slots_total: Number.isFinite(slotsTotal) ? slotsTotal : 0,
          slots_available: Number.isFinite(slotsAvailable) ? slotsAvailable : 0,
          start_time: String(a?.start_time || '').slice(0, 5) || '',
          end_time: String(a?.end_time || '').slice(0, 5) || '',
          clients_assigned: clientsAssigned
        };
      })
      .sort((a, b) => DAY_ORDER.indexOf(a.day_of_week) - DAY_ORDER.indexOf(b.day_of_week));

    availabilityDayOptions.value = next;
    if (!availabilitySelectedDay.value || !next.some((d) => d.day_of_week === availabilitySelectedDay.value)) {
      availabilitySelectedDay.value = next[0]?.day_of_week || '';
    }
  } catch (e) {
    availabilityContextError.value = e?.response?.data?.error?.message || 'Failed to load your school availability context';
    availabilityDayOptions.value = [];
    availabilitySelectedDay.value = '';
    availabilityAssignedClientsTotal.value = 0;
  } finally {
    availabilityContextLoading.value = false;
  }
};

const maybeOpenWeeklyAvailabilityPrompt = async () => {
  if (!isProviderRoleForAvailability.value) return;
  if (!organizationId.value) return;

  // Admin/staff/super_admin/support can push a slot verification request to a specific
  // provider. When that happens we MUST bypass the once-a-week localStorage gate so the
  // provider sees the modal on their next portal visit.
  let hasPendingPush = false;
  try {
    const pending = await slotVerification.fetchMyPending({ force: true });
    slotVerificationPending.value = pending || null;
    hasPendingPush = !!pending;
  } catch {
    slotVerificationPending.value = null;
  }

  if (!hasPendingPush && hasSeenWeeklyAvailabilityPrompt()) return;
  await ensureAvailabilityContext();
  if ((availabilityDayOptions.value || []).length === 0) return;
  availabilityConfirmSuccess.value = '';
  availabilityConfirmError.value = '';
  wasOpenedByPendingVerification.value = hasPendingPush;
  showWeeklyAvailabilityPrompt.value = true;
};

const dismissWeeklyAvailabilityPrompt = () => {
  showWeeklyAvailabilityPrompt.value = false;
  markWeeklyAvailabilityPromptSeen();
};

const openWeeklySplashPreview = async () => {
  availabilityConfirmSuccess.value = '';
  availabilityConfirmError.value = '';
  if (isProviderRoleForAvailability.value) {
    await ensureAvailabilityContext({ force: true });
  }
  showWeeklyAvailabilityPrompt.value = true;
};

const confirmWeeklyAvailability = async () => {
  if (!organizationId.value || !isProviderRoleForAvailability.value) return;
  availabilityConfirming.value = true;
  availabilityConfirmSuccess.value = '';
  availabilityConfirmError.value = '';
  try {
    const res = await api.post(`/school-portal/${organizationId.value}/provider-availability/confirm`);
    const count = Number(res?.data?.notifiedCount || 0);
    availabilityConfirmSuccess.value = count > 0
      ? `Confirmed. ${count} admin notification${count === 1 ? '' : 's'} sent.`
      : 'Confirmed. Admin notification sent.';
    // Backend already closes any pending push slot-verification request on confirm.
    slotVerification.clearMyPending();
    slotVerificationPending.value = null;
    wasOpenedByPendingVerification.value = false;
    markWeeklyAvailabilityPromptSeen();
    window.setTimeout(() => {
      showWeeklyAvailabilityPrompt.value = false;
    }, 700);
  } catch (e) {
    availabilityConfirmError.value = e?.response?.data?.error?.message || 'Failed to confirm availability';
  } finally {
    availabilityConfirming.value = false;
  }
};

const openAvailabilityRequest = async (payload) => {
  await ensureAvailabilityContext();
  availabilityRequest.value = payload || null;
  if (showWeeklyAvailabilityPrompt.value) dismissWeeklyAvailabilityPrompt();
  const requestedDay = String(payload?.weekday || '').trim();
  if (requestedDay && availabilityDayOptions.value.some((d) => d.day_of_week === requestedDay)) {
    availabilitySelectedDay.value = requestedDay;
  } else if (!availabilitySelectedDay.value) {
    availabilitySelectedDay.value = availabilityDayOptions.value[0]?.day_of_week || '';
  }
  resetAvailabilityDraftFromSelectedDay();
  showAvailabilityRequest.value = true;
};

const closeAvailabilityRequest = () => {
  showAvailabilityRequest.value = false;
  availabilityRequest.value = null;
  availabilitySelectedDay.value = '';
  availabilityDayOptions.value = [];
  availabilityAssignedClientsTotal.value = 0;
  availabilityProviderName.value = '';
  availabilityDeltaSlots.value = 0;
  availabilityNewStart.value = '';
  availabilityNewEnd.value = '';
  availabilityMoveToDay.value = '';
  availabilityNote.value = '';
  availabilityError.value = '';
  availabilityContextError.value = '';
};

const availabilityCurrentSlotsText = computed(() => {
  const d = selectedAvailabilityAssignment.value || {};
  const total = d.slots_total ?? null;
  const used = d.clients_assigned ?? null;
  if (total == null) return '—';
  if (used == null) return `${Number(total)} total`;
  return `${Number(used || 0)} assigned / ${Number(total)} total`;
});

const availabilityRequestedSlotsTotal = computed(() => {
  const d = selectedAvailabilityAssignment.value || {};
  const current = Number(d.slots_total ?? 0);
  const delta = Number(availabilityDeltaSlots.value || 0);
  const out = Number.isFinite(current) ? current + delta : delta;
  return Number.isFinite(out) ? out : '';
});

const availabilityOverAssignedWarning = computed(() => {
  const d = selectedAvailabilityAssignment.value || {};
  const assigned = Number(d.clients_assigned ?? 0);
  const requested = Number(availabilityRequestedSlotsTotal.value ?? NaN);
  if (!Number.isFinite(requested)) return '';
  if (requested < assigned) {
    return `Requested slots (${requested}) are below assigned clients (${assigned}) for this day.`;
  }
  return '';
});

const availabilityHasScheduleChanges = computed(() => {
  const moveTo = String(availabilityMoveToDay.value || '').trim();
  if (moveTo && moveTo !== String(availabilitySelectedDay.value || '')) return true;
  const d = selectedAvailabilityAssignment.value || {};
  const delta = Number(availabilityDeltaSlots.value || 0);
  if (delta !== 0) return true;
  const fromStart = String(d.start_time || '').slice(0, 5);
  const fromEnd = String(d.end_time || '').slice(0, 5);
  const toStart = String(availabilityNewStart.value || '').slice(0, 5);
  const toEnd = String(availabilityNewEnd.value || '').slice(0, 5);
  return toStart !== fromStart || toEnd !== fromEnd;
});

const formatSchoolPortalTime = (value) => {
  const raw = String(value || '').trim();
  if (!raw || raw === '—') return '—';
  const hhmm = raw.length >= 5 ? raw.slice(0, 5) : raw;
  const [hRaw, mRaw] = hhmm.split(':');
  const hh = Number(hRaw);
  const mm = Number(mRaw);
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return hhmm;
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`;
};

const formatSchoolPortalTimeRange = (start, end) => {
  const st = formatSchoolPortalTime(start);
  const et = formatSchoolPortalTime(end);
  if (st === '—' && et === '—') return '—';
  return `${st} to ${et}`;
};

const availabilityCurrentHoursText = computed(() => {
  const d = selectedAvailabilityAssignment.value || {};
  const st = String(d.start_time || '').slice(0, 5);
  const et = String(d.end_time || '').slice(0, 5);
  return formatSchoolPortalTimeRange(st, et);
});

const availabilityFromToSummary = computed(() => {
  const d = selectedAvailabilityAssignment.value || {};
  const fromSlots = Number(d.slots_total ?? 0);
  const toSlots = Number(availabilityRequestedSlotsTotal.value ?? fromSlots);
  const fromStart = String(d.start_time || '').slice(0, 5) || '—';
  const fromEnd = String(d.end_time || '').slice(0, 5) || '—';
  const toStart = String(availabilityNewStart.value || '').slice(0, 5) || fromStart;
  const toEnd = String(availabilityNewEnd.value || '').slice(0, 5) || fromEnd;
  return {
    slots: `${fromSlots} -> ${toSlots}`,
    hours: `${formatSchoolPortalTimeRange(fromStart, fromEnd)} -> ${formatSchoolPortalTimeRange(toStart, toEnd)}`,
    day: availabilityMoveToDay.value
      ? `${availabilitySelectedDay.value} -> ${availabilityMoveToDay.value}`
      : String(availabilitySelectedDay.value || '—')
  };
});

const submitAvailabilityRequest = async () => {
  if (!organizationId.value) return;
  const p = availabilityRequest.value || {};
  const selected = selectedAvailabilityAssignment.value || {};
  const providerUserId = Number(p.providerUserId || authStore.user?.id || 0);
  if (!providerUserId || !availabilitySelectedDay.value) return;
  if (!availabilityHasScheduleChanges.value) {
    availabilityError.value =
      'No schedule changes to submit. Update hours, slot count, or the school day, or use Confirm current availability if your schedule is already correct.';
    return;
  }
  try {
    availabilitySubmitting.value = true;
    availabilityError.value = '';

    const weekday = String(availabilitySelectedDay.value || '').trim();
    const providerName = String(availabilityProviderName.value || p.providerName || '').trim() || `Provider #${providerUserId}`;
    const currentSlots = selected.slots_total ?? null;
    const currentUsed = selected.clients_assigned ?? null;
    const delta = Number(availabilityDeltaSlots.value || 0);
    const requestedSlots = availabilityRequestedSlotsTotal.value;
    const currentHours = availabilityCurrentHoursText.value;
    const fromStart = String(selected.start_time || '').slice(0, 5);
    const fromEnd = String(selected.end_time || '').slice(0, 5);
    const toStart = String(availabilityNewStart.value || fromStart || '').slice(0, 5);
    const toEnd = String(availabilityNewEnd.value || fromEnd || '').slice(0, 5);
    const requestedHours =
      availabilityNewStart.value || availabilityNewEnd.value
        ? formatSchoolPortalTimeRange(availabilityNewStart.value || '—', availabilityNewEnd.value || '—')
        : '—';

    const moveTo = String(availabilityMoveToDay.value || '').trim();

    // The existing portal form saves a request; approved hours and slots remain unchanged.
    if (!moveTo || moveTo === weekday) {
      await api.post(`/school-portal/${organizationId.value}/provider-availability/apply`, {
        dayOfWeek: weekday,
        slotsTotal: Number(requestedSlots),
        fromSlotsTotal: Number(currentSlots || 0),
        fromStartTime: fromStart,
        fromEndTime: fromEnd,
        startTime: toStart,
        endTime: toEnd,
        allowOverAssigned: Number(requestedSlots) < Number(currentUsed || 0),
        note: availabilityNote.value.trim() || undefined
      });

      if (slotVerificationPending.value && isProviderRoleForAvailability.value) {
        try {
          await slotVerification.respondPending({
            kind: 'changes_requested',
            summary: `Requested availability change for ${weekday}: ${requestedSlots} slot(s) (${formatSchoolPortalTimeRange(toStart, toEnd)}).`
          });
          slotVerificationPending.value = null;
          wasOpenedByPendingVerification.value = false;
        } catch {
          /* non-blocking */
        }
      }

      availabilityConfirmSuccess.value = `Change requested for ${weekday}. Your approved hours and client spots remain unchanged until staff approve it.`;
      closeAvailabilityRequest();
      await ensureAvailabilityContext({ force: true }).catch(() => {});
      return;
    }

    // Day move / change: still requires approval.
    const requestNotes = [
      `School: ${organizationDisplayName.value || organizationName.value || ''}`.trim(),
      `Provider: ${providerName} (user_id=${providerUserId})`,
      weekday ? `Day: ${weekday}` : null,
      moveTo && moveTo !== weekday ? `Requested day: ${moveTo}` : null,
      moveTo && moveTo !== weekday ? 'Change type: day_move' : null,
      `Current slots: ${currentUsed != null && currentSlots != null ? `${Number(currentUsed || 0)} assigned / ${Number(currentSlots)} total` : (currentSlots != null ? `${Number(currentSlots)} total` : '—')}`,
      `Requested slots total: ${requestedSlots} (delta ${delta >= 0 ? '+' : ''}${delta})`,
      `Current hours: ${currentHours}`,
      `Requested hours: ${requestedHours}`,
      availabilityNote.value.trim() ? `Note: ${availabilityNote.value.trim()}` : null
    ].filter(Boolean).join(' | ');

    await api.post('/availability/school-requests', {
      agencyId: affiliatedAgencyId.value || undefined,
      requestKind: 'schedule_adjustment',
      preferredSchoolOrgIds: organizationId.value ? [Number(organizationId.value)] : undefined,
      notes: requestNotes,
      blocks: [
        {
          dayOfWeek: weekday,
          startTime: availabilityNewStart.value || String(selected.start_time || '').slice(0, 5),
          endTime: availabilityNewEnd.value || String(selected.end_time || '').slice(0, 5)
        }
      ]
    });

    if (slotVerificationPending.value && isProviderRoleForAvailability.value) {
      try {
        await slotVerification.respondPending({
          kind: 'changes_requested',
          summary: `Submitted day-change request for ${weekday} → ${moveTo}.`
        });
        slotVerificationPending.value = null;
        wasOpenedByPendingVerification.value = false;
      } catch {
        // Non-blocking
      }
    }

    const submittedDay = weekday || 'this day';
    const submitAnother = window.confirm(`Day-change request sent for ${submittedDay}. Submit another day update now?`);
    if (submitAnother) {
      await ensureAvailabilityContext({ force: true });
      resetAvailabilityDraftFromSelectedDay();
    } else {
      closeAvailabilityRequest();
    }
  } catch (e) {
    availabilityError.value = e?.response?.data?.error?.message || e?.message || 'Could not submit availability update.';
  } finally {
    availabilitySubmitting.value = false;
  }
};

watch(
  () => availabilitySelectedDay.value,
  () => {
    if (!showAvailabilityRequest.value) return;
    resetAvailabilityDraftFromSelectedDay();
  }
);

const ensureAffiliation = async () => {
  if (!organizationId.value) return;
  try {
    const r = await api.get(`/school-portal/${organizationId.value}/affiliation`, { skipGlobalLoading: true });
    const active = r?.data?.active_agency_id ?? null;
    affiliatedAgencyId.value = active ? Number(active) : null;
    canEditClientActions.value = !!r?.data?.can_edit_clients;
    schoolOnboardingPhase.value = r?.data?.school_onboarding || null;
    // Clear session dismiss if onboarding finished so a future invite can show again.
    if (!schoolOnboardingPhase.value?.inProgress) {
      schoolOnboardingSplashDismissed.value = false;
    }
    void loadRosterSchoolYears();

    const loadCardIcons = async () => {
      if (isSchoolStaff.value) { cardIconOrg.value = r.data?.school_agency || r.data?.active_agency || organizationStore.currentOrganization || null; return; }
      if (isPublicDemo.value && r?.data?.school_agency) {
        cardIconOrg.value = r.data.school_agency;
        return;
      }
      if (isPublicDemo.value && r?.data?.active_agency) {
        cardIconOrg.value = r.data.active_agency;
        return;
      }
      if (affiliatedAgencyId.value) {
        try {
          const a = await api.get(`/agencies/${affiliatedAgencyId.value}`, { skipGlobalLoading: true });
          cardIconOrg.value = a.data || null;
        } catch {
          cardIconOrg.value = null;
        }
      } else {
        cardIconOrg.value = null;
      }
    };
    void loadCardIcons();
    if (!isPublicDemo.value) {
      void checkReviewPrompt();
    }
  } catch {
    affiliatedAgencyId.value = null;
    cardIconOrg.value = null;
    canEditClientActions.value = false;
    schoolOnboardingPhase.value = null;
    rosterAvailableSchoolYears.value = [];
    rosterSchoolYearsLoaded.value = false;
  }
};

const loadRosterSchoolYears = async () => {
  if (!organizationId.value) return;
  try {
    const res = await api.get(`/school-portal/${organizationId.value}/roster-school-years`, {
      skipGlobalLoading: true
    });
    const years = Array.isArray(res.data?.school_years) ? res.data.school_years : [];
    rosterAvailableSchoolYears.value = years;
    rosterSchoolYearsLoaded.value = true;
    const sel = String(rosterSchoolYearSelection.value || 'current');
    if (sel !== 'current' && !priorSchoolYearsFromAvailable(years, currentSchoolYearLabel.value).includes(sel)) {
      rosterSchoolYearSelection.value = 'current';
    }
  } catch {
    rosterAvailableSchoolYears.value = [];
    rosterSchoolYearsLoaded.value = false;
  }
};

const deferSchoolPortalSecondaryLoads = () => {
  const run = async () => {
    const tasks = [];
    if (!isPublicDemo.value) {
      tasks.push(loadSupervisorScheduleEligibility());
      tasks.push(refreshWaiverGateStatus({ force: true }));
      tasks.push(loadSchoolEventsMissing());
      tasks.push(loadFallReinitStatus());
      tasks.push(maybeOpenWeeklyAvailabilityPrompt());
    }
    tasks.push(loadNotificationsPreview());
    tasks.push(loadSchoolPortalEvents());
    if (!isPublicDemo.value) {
      tasks.push(applySchoolEventDeepLink());
    }
    // Providers list is only needed for days/providers/messages — do not fetch on home.
    const needsProvidersNow = ['days', 'providers', 'messages'].includes(portalMode.value);
    if (needsProvidersNow) {
      tasks.push(store.fetchEligibleProviders());
    }
    await Promise.allSettled(tasks);
    if (!isPublicDemo.value && !showPostSchoolEvent.value) maybeShowSchoolEventPrompt();
  };
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => {
      void run();
    }, { timeout: 2000 });
  } else {
    setTimeout(() => {
      void run();
    }, 0);
  }
};

let bootstrappedSchoolId = null;
let bootstrapInFlightSchoolId = null;
const bootstrapSchoolPortal = async ({ force = false } = {}) => {
  const sid = Number(organizationId.value || 0);
  if (!sid) return;
  if (!force && (bootstrapInFlightSchoolId === sid || bootstrappedSchoolId === sid)) return;
  bootstrapInFlightSchoolId = sid;
  portalBootstrapLoading.value = true;
  try {
    store.reset();
    store.setSchoolId(sid);
    if (requestedPortalMode.value) {
      await applyRequestedPortalMode(requestedPortalMode.value);
    } else if (isSchoolStaff.value) {
      portalMode.value = 'home';
    }
    await Promise.all([
      ensureAffiliation(),
      store.fetchDays(),
      store.fetchPortalStats(),
      loadBannerAnnouncements()
    ]);
    bootstrappedSchoolId = sid;
    deferSchoolPortalSecondaryLoads();
    if (portalMode.value === 'days' && store.selectedWeekday) {
      await loadForDay(store.selectedWeekday);
    }
    await openClientFromQuery();
  } finally {
    if (bootstrapInFlightSchoolId === sid) bootstrapInFlightSchoolId = null;
    portalBootstrapLoading.value = false;
  }
};

const reviewPromptConfig = computed(() => {
  const cfg = cardIconOrg.value?.review_prompt_config;
  if (!cfg || !cfg.enabled) return null;
  const hasLink = (cfg.reviewLink && String(cfg.reviewLink).trim()) || (cfg.surveyLink && String(cfg.surveyLink).trim());
  if (!hasLink) return null;
  return cfg;
});

const userReviewPromptState = ref(null);

const checkReviewPrompt = async () => {
  if (!isSchoolStaff.value || !reviewPromptConfig.value || !affiliatedAgencyId.value) return;
  const uid = authStore.user?.id;
  if (!uid) return;
  try {
    const pref = (await api.get(`/users/${uid}/preferences`, { skipGlobalLoading: true })).data || {};
    userReviewPromptState.value = pref.review_prompt_state || null;
    const state = typeof pref.review_prompt_state === 'object' ? pref.review_prompt_state : null;
    const byAgency = state?.byAgency || {};
    const agencyState = byAgency[String(affiliatedAgencyId.value)] || {};
    if (agencyState.completed) return;
    const now = new Date();
    const dismissedUntil = agencyState.dismissedUntil ? new Date(agencyState.dismissedUntil) : null;
    if (dismissedUntil && now < dismissedUntil) return;
    const snoozeUntil = agencyState.snoozeUntil ? new Date(agencyState.snoozeUntil) : null;
    if (snoozeUntil && now < snoozeUntil) return;
    showReviewPrompt.value = true;
  } catch {
    // Don't show on error; avoid blocking the portal
  }
};

const updateReviewPromptState = async (updates) => {
  const uid = authStore.user?.id;
  if (!uid || !affiliatedAgencyId.value) return;
  const agencyKey = String(affiliatedAgencyId.value);
  const existing = userReviewPromptState.value && typeof userReviewPromptState.value === 'object'
    ? userReviewPromptState.value
    : {};
  const byAgency = { ...(existing.byAgency || {}) };
  byAgency[agencyKey] = { ...(byAgency[agencyKey] || {}), ...updates };
  const next = { ...existing, byAgency };
  try {
    await api.put(`/users/${uid}/preferences`, { review_prompt_state: next });
    userReviewPromptState.value = next;
  } catch {
    // best effort
  }
};

const onReviewPromptCompleted = () => {
  updateReviewPromptState({ completed: true });
};

const onReviewPromptSnooze = () => {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  updateReviewPromptState({ snoozeUntil: d.toISOString() });
};

const onReviewPromptDismiss = () => {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  updateReviewPromptState({ dismissedUntil: d.toISOString() });
};

const openSchoolSettings = async () => {
  // Ensure agency list exists so the role+affiliation gate behaves deterministically.
  try {
    if (roleNorm.value !== 'super_admin' && (!Array.isArray(agencyStore.userAgencies) || agencyStore.userAgencies.length === 0)) {
      await agencyStore.fetchUserAgencies();
    }
  } catch {
    // ignore
  }

  await ensureAffiliation();
  if (!canShowSchoolSettingsButton.value) {
    alert('You do not have access to this school’s affiliated agency settings.');
    return;
  }
  showSchoolSettings.value = true;
};

const openProvidersPanel = async ({ syncQuery = true } = {}) => {
  if (!canAccessSchedulingPanels.value) {
    await setPortalMode('home', { syncQuery });
    return;
  }
  await setPortalMode('providers', { syncQuery });
  if (!Array.isArray(store.eligibleProviders) || store.eligibleProviders.length === 0) {
    await store.fetchEligibleProviders();
  }
};

const openDaysPanel = async ({ syncQuery = true } = {}) => {
  if (!canAccessSchedulingPanels.value) {
    await setPortalMode('home', { syncQuery });
    return;
  }
  await setPortalMode('days', { syncQuery });
  if (!organizationId.value) return;
  try {
    await store.fetchDays();
  } catch {
    // ignore
  }
  if (!store.selectedWeekday) {
    const days = Array.isArray(store.days) ? store.days : [];
    const firstWithProviders = days.find((d) => d?.has_providers)?.weekday || null;
    const fallback = days?.[0]?.weekday || null;
    store.selectedWeekday = firstWithProviders || fallback || null;
  }
};

const homeRosterEl = ref(null);
const scrollToHomeRoster = () => {
  if (waiverGateLocked.value) {
    showWaiverNudge.value = true;
    return;
  }
  try {
    homeRosterEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch {
    // ignore
  }
};

const organizationSlug = computed(() =>
  route.params.organizationSlug
  || organizationStore.currentOrganization?.slug
  || organizationStore.currentOrganization?.portal_url
  || null
);
const isFakeySchoolForSplashTest = computed(() => {
  const slug = String(organizationSlug.value || '').trim().toLowerCase();
  return slug === 'fakey-school' || slug === 'fakeyschool' || slug.includes('fakey');
});

const organizationName = computed(() => {
  return organizationStore.organizationContext?.name || 
         organizationStore.currentOrganization?.name || 
         'School';
});

const organizationDisplayName = computed(() => {
  const org = organizationStore.currentOrganization;
  const official = String(org?.official_name || '').trim();
  return official || organizationName.value;
});

const schoolName = computed(() => organizationDisplayName.value || organizationName.value || '');

const schoolLogoUrl = computed(() => {
  const org = organizationStore.currentOrganization;
  const raw = org?.logo_path || org?.logo_url || null;
  return toUploadsUrl(raw);
});
const schoolLogoInputRef = ref(null);
const schoolLogoUploading = ref(false);

function triggerSchoolLogoUpload() {
  schoolLogoInputRef.value?.click?.();
}

async function onSchoolLogoSelected(event) {
  const file = event?.target?.files?.[0];
  if (event?.target) event.target.value = '';
  const orgId = Number(organizationId.value || 0);
  if (!file || !orgId) return;
  schoolLogoUploading.value = true;
  try {
    const body = new FormData();
    body.append('logo', file);
    const { data } = await api.post(`/school-portal/${orgId}/logo`, body);
    const org = organizationStore.currentOrganization;
    if (org && typeof org === 'object') {
      org.logo_path = data?.path || org.logo_path;
      org.logo_url = data?.url || org.logo_url;
    }
  } catch (e) {
    window.alert(e?.response?.data?.error?.message || 'Could not upload the school logo.');
  } finally {
    schoolLogoUploading.value = false;
  }
}

const sidebarBrandLogoUrl = computed(() => schoolLogoUrl.value);
const schoolCareBridgeWorkspace = computed(() => String(organizationStore.currentOrganization?.organization_type || 'school').toLowerCase() === 'school');
useSchoolCareBridgeBranding(organizationDisplayName, schoolCareBridgeWorkspace);

const tenantBrandName = computed(() => {
  return String(
    cardIconOrg.value?.name ||
    brandingStore.portalAgency?.name ||
    ''
  ).trim();
});

const homeIconUrl = computed(() => {
  if (isPublicDemo.value) {
    const org = organizationStore.currentOrganization;
    const schoolIcon = toUploadsUrl(org?.icon_file_path || org?.icon_path || null);
    if (schoolIcon) return schoolIcon;
  }
  const a = cardIconOrg.value || null;
  const raw = a?.icon_file_path || a?.icon_path || null;
  return toUploadsUrl(raw);
});

const SIDEBAR_COLLAPSE_KEY = 'schoolPortalSidebarCollapsed';
const sidebarCollapsed = ref(false);
const sidebarMobileOpen = ref(false);
try {
  sidebarCollapsed.value = localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === '1';
} catch {
  sidebarCollapsed.value = false;
}

const toggleSidebarCollapsed = () => {
  sidebarCollapsed.value = !sidebarCollapsed.value;
  try {
    localStorage.setItem(SIDEBAR_COLLAPSE_KEY, sidebarCollapsed.value ? '1' : '0');
  } catch {
    // ignore storage failures
  }
};

const navigateSidebar = async (action) => {
  sidebarMobileOpen.value = false;
  if (isPublicDemo.value && demoProviderIdFromRoute()) {
    await closeDemoProviderProfile();
  }
  if (typeof action === 'function') action();
};

const portalUserFirstName = computed(() => {
  if (isPublicDemo.value) {
    const u = authStore.user || {};
    const first = String(u.first_name || u.firstName || '').trim();
    if (first) return first;
    return 'there';
  }
  const u = authStore.user || {};
  const first = String(u.first_name || u.firstName || '').trim();
  if (first) return first;
  if (roleNorm.value === 'super_admin') return 'Admin';
  const email = String(u.email || '').trim();
  if (!email.includes('@')) return '';
  const local = email.split('@')[0].replace(/[._]+/g, ' ').trim();
  if (!local) return '';
  if (local.toLowerCase() === 'superadmin') return 'Admin';
  return local.charAt(0).toUpperCase() + local.slice(1);
});

const homeGreeting = computed(() => {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const name = portalUserFirstName.value || 'there';
  return `${part}, ${name}!`;
});

const portalUserDisplayName = computed(() => {
  const u = authStore.user || {};
  const first = String(u.first_name || u.firstName || '').trim();
  const last = String(u.last_name || u.lastName || '').trim();
  if (first && last) return `${first} ${last}`;
  if (first) return first;
  if (roleNorm.value === 'super_admin') return 'Super Admin';
  return portalUserFirstName.value || 'User';
});

const portalUserInitials = computed(() => {
  const u = authStore.user || {};
  const f = String(u.first_name || u.firstName || '').charAt(0);
  const l = String(u.last_name || u.lastName || '').charAt(0);
  const initials = `${f}${l}`.toUpperCase();
  if (initials) return initials;
  if (roleNorm.value === 'super_admin') return 'SA';
  const name = portalUserFirstName.value;
  if (name) return name.slice(0, 2).toUpperCase();
  return 'U';
});

const portalUserRoleLabel = computed(() => {
  const r = roleNorm.value;
  if (r === 'school_staff') return 'School staff';
  if (r === 'super_admin') return 'Super Admin';
  if (r === 'admin') return 'Admin';
  if (r === 'provider_plus') return 'Provider+';
  if (r === 'provider') return 'Provider';
  if (r === 'clinical_practice_assistant') return 'CPA';
  if (r === 'staff') return 'Staff';
  if (r === 'support') return 'Support';
  return r ? r.replace(/_/g, ' ') : 'User';
});

const portalSectionLabel = computed(() => {
  switch (portalMode.value) {
    case 'home': return 'Overview';
    case 'providers': return 'Providers';
    case 'roster': return isProvider.value ? 'My roster' : 'Roster';
    case 'skills': return 'Skill Builders';
    case 'school_staff': return 'School staff';
    case 'settings': return 'Settings';
    case 'messages': return 'Messages';
    case 'days': return 'Days / Schedule';
    case 'events': return 'Events';
    case 'calendar': return 'School calendar';
    case 'documents': return 'Docs / Links';
    case 'faq': return 'FAQ';
    case 'notifications': return 'Notifications';
    case 'printable_packets': return 'Printable Forms';
    default: return 'School Portal';
  }
});

const organizationId = computed(() => {
  return organizationStore.organizationContext?.id || 
         organizationStore.currentOrganization?.id || 
         null;
});

/** Bumped when any roster grid assigns a day / lifecycle action — keeps preview panes in sync. */
const schoolRosterRefreshToken = ref(0);
provide('schoolRosterRefreshToken', schoolRosterRefreshToken);

function digitalFormsPulseStorageKey(orgId) {
  return `school-portal-digital-forms-pulse-dismissed:${orgId}`;
}

const digitalFormsPulseDismissed = ref(false);

watch(
  organizationId,
  (id) => {
    if (!id) {
      digitalFormsPulseDismissed.value = true;
      return;
    }
    try {
      digitalFormsPulseDismissed.value = localStorage.getItem(digitalFormsPulseStorageKey(id)) === '1';
    } catch {
      digitalFormsPulseDismissed.value = false;
    }
  },
  { immediate: true }
);

function dismissDigitalFormsPulse() {
  digitalFormsPulseDismissed.value = true;
  const id = organizationId.value;
  if (!id) return;
  try {
    localStorage.setItem(digitalFormsPulseStorageKey(id), '1');
  } catch {
    /* ignore */
  }
}

const shouldPulseDigitalForms = computed(
  () => !!organizationId.value && !isPreviewOrDemo.value && !digitalFormsPulseDismissed.value
);

const demoProfileProviderId = computed(() => {
  if (!isPublicDemo.value) return null;
  return demoProviderIdFromRoute();
});

const manageSchoolDigitalIntakesTo = computed(() => {
  const slug = String(organizationSlug.value || '').trim();
  return slug ? `/${slug}/admin/school-digital-intakes` : '/admin/school-digital-intakes';
});

const referralPacketHubTo = computed(() => {
  const slug = String(organizationSlug.value || '').trim();
  return slug
    ? `/${slug}/admin/school-referral-hub?schoolOrganizationId=${organizationId.value}`
    : `/admin/school-referral-hub`;
});

// ── Printable Forms modal + fancy QR ─────────────────────────────────────────
const showPrintableModal = ref(false);
const showSpanishPrintable = ref(false);
const fancyQrMode = reactive({ en: true, es: true });
const printableQrFancy = reactive({ en: '', es: '' });
const printableQrSimple = reactive({ en: '', es: '' });
const printablePacketLoading = reactive({ en: false, es: false });
const printablePacketError = ref('');

function printablePacketApiUrl(locale) {
  const slug = String(organizationSlug.value || '').trim();
  const key = slug || organizationId.value;
  return buildPublicSchoolPrintablePacketUrl(key, locale, {
    origin: typeof window !== 'undefined' ? window.location.origin : '',
    apiBase: api.defaults?.baseURL || '/api'
  });
}

function currentPrintableQr(locale) {
  return fancyQrMode[locale] ? printableQrFancy[locale] : printableQrSimple[locale];
}
function toggleQrMode(locale) {
  fancyQrMode[locale] = !fancyQrMode[locale];
}
async function copyPrintableUrl(locale) {
  try { await navigator.clipboard.writeText(printablePacketApiUrl(locale)); } catch { /* silent */ }
}
function downloadQr(locale) {
  const dataUrl = currentPrintableQr(locale);
  if (!dataUrl) return;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `referral-packet-qr-${locale}.png`;
  a.click();
}

// Shared fancy QR builder — gradient + tenant logo center. Used by both modals.
async function buildFancyQrDataUrl(url, { schoolBrand = false } = {}) {
  const size = 300;
  const simple = await QRCode.toDataURL(url, { width: size, margin: 2 });

  try {
    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = size;
    tempCanvas.height = size;
    await new Promise((res, rej) => {
      QRCode.toCanvas(tempCanvas, url, { width: size, margin: 2 }, (err) => err ? rej(err) : res());
    });
    // Make white pixels transparent
    const tCtx = tempCanvas.getContext('2d');
    const img = tCtx.getImageData(0, 0, size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      if (img.data[i] > 180 && img.data[i + 1] > 180 && img.data[i + 2] > 180) img.data[i + 3] = 0;
    }
    tCtx.putImageData(img, 0, 0);

    // Gradient layer clipped to dark pixels
    const gL = document.createElement('canvas');
    gL.width = size; gL.height = size;
    const gCtx = gL.getContext('2d');
    const grad = gCtx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, schoolBrand ? '#007bb5' : '#14b8a6');
    grad.addColorStop(0.5, schoolBrand ? '#009bc1' : '#22c55e');
    grad.addColorStop(1, schoolBrand ? '#31a947' : '#eab308');
    gCtx.fillStyle = grad;
    gCtx.fillRect(0, 0, size, size);
    gCtx.globalCompositeOperation = 'destination-in';
    gCtx.drawImage(tempCanvas, 0, 0);

    // Composite onto white
    const fin = document.createElement('canvas');
    fin.width = size; fin.height = size;
    const fCtx = fin.getContext('2d');
    fCtx.fillStyle = '#ffffff';
    fCtx.fillRect(0, 0, size, size);
    fCtx.drawImage(gL, 0, 0);

    // White circle + logo
    const cx = size / 2, cy = size / 2, logoR = 26;
    fCtx.beginPath();
    fCtx.arc(cx, cy, logoR + 6, 0, Math.PI * 2);
    fCtx.fillStyle = '#ffffff';
    fCtx.fill();
    const logoSrc = schoolBrand ? '/assets/schoolcarebridge/icon.png' : homeIconUrl.value;
    if (logoSrc) {
      const logo = new Image();
      logo.crossOrigin = 'anonymous';
      logo.src = logoSrc;
      await new Promise(r => { logo.onload = r; logo.onerror = r; });
      fCtx.save();
      fCtx.beginPath();
      fCtx.arc(cx, cy, logoR, 0, Math.PI * 2);
      fCtx.clip();
      fCtx.drawImage(logo, cx - logoR, cy - logoR, logoR * 2, logoR * 2);
      fCtx.restore();
    }
    return { simple, fancy: fin.toDataURL('image/png') };
  } catch {
    return { simple, fancy: simple };
  }
}

async function generateFancyQr(locale) {
  const url = printablePacketApiUrl(locale);
  try {
    const { simple, fancy } = await buildFancyQrDataUrl(url);
    printableQrSimple[locale] = simple;
    printableQrFancy[locale] = fancy;
  } catch { /* silent */ }
}

async function openPrintableModal() {
  printablePacketError.value = '';
  showSpanishPrintable.value = false;
  Object.assign(printableQrFancy, { en: '', es: '' });
  Object.assign(printableQrSimple, { en: '', es: '' });
  Object.assign(fancyQrMode, { en: true, es: true });
  showPrintableModal.value = true;
  if (organizationId.value) {
    generateFancyQr('en');
    // Pre-generate Spanish in background so it's ready when expanded
    generateFancyQr('es');
  }
}

async function fetchPrintablePacketBlob(locale) {
  const res = await api.get(`/school-portal/${organizationId.value}/printable-packet`, {
    params: { locale, _ts: Date.now() },
    responseType: 'blob',
    timeout: 180000
  });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data], { type: 'application/pdf' });
  const type = String(blob.type || '').toLowerCase();
  if (type.includes('json') || (type.includes('text') && !type.includes('pdf'))) {
    const text = await blob.text();
    let message = 'Failed to generate printable packet';
    try {
      const parsed = JSON.parse(text);
      message = parsed?.error?.message || parsed?.message || message;
    } catch {
      if (text.trim()) message = text.trim().slice(0, 240);
    }
    throw new Error(message);
  }
  return blob;
}

async function openPrintablePacket(locale) {
  const url = printablePacketApiUrl(locale);
  if (!url) {
    printablePacketError.value = 'Printable packet link is not available for this school.';
    return;
  }
  printablePacketError.value = '';
  window.open(url, '_blank', 'noopener');
}

async function printPrintablePacket(locale) {
  if (printablePacketLoading[locale]) return;
  printablePacketLoading[locale] = true;
  printablePacketError.value = '';
  try {
    const blob = await fetchPrintablePacketBlob(locale);
    const blobUrl = URL.createObjectURL(blob);
    const w = window.open(blobUrl, '_blank', 'noopener');
    if (w) {
      const triggerPrint = () => {
        try { w.focus(); w.print(); } catch { /* ignore */ }
      };
      w.addEventListener?.('load', triggerPrint);
      setTimeout(triggerPrint, 1200);
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);
  } catch (e) {
    printablePacketError.value = await messageFromBlobError(e, 'Failed to print packet.');
  } finally {
    printablePacketLoading[locale] = false;
  }
}

async function downloadPrintablePacket(locale) {
  if (printablePacketLoading[locale]) return;
  printablePacketLoading[locale] = true;
  printablePacketError.value = '';
  try {
    const blob = await fetchPrintablePacketBlob(locale);
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `school-referral-packet-${locale}.pdf`;
    a.rel = 'noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } catch (e) {
    printablePacketError.value = await messageFromBlobError(e, 'Failed to download packet.');
  } finally {
    printablePacketLoading[locale] = false;
  }
}
// ─────────────────────────────────────────────────────────────────────────────

const canSeeManageSchoolDigitalIntakesLink = computed(() => {
  const r = roleNorm.value;
  if (!['super_admin', 'admin', 'support', 'staff'].includes(r)) return false;
  if (!organizationSlug.value || !organizationId.value) return false;
  const parent = cardIconOrg.value;
  if (!parent?.id) return false;
  const pb = brandingStore.platformBranding || {};
  return canAccessSchoolPortalsSurfaces({
    userRole: authStore.user?.role,
    agencyFeatureFlags: parent.feature_flags ?? parent.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      parent.tenant_available_agency_features_json ?? parent.tenantAvailableAgencyFeaturesJson
  });
});

// Printable Packet Hub is visible to all portal users (admins + school_staff).
const canSeePrintablePacketHub = computed(() => {
  if (!organizationId.value) return false;
  const parent = cardIconOrg.value;
  if (!parent?.id) return false;
  const pb = brandingStore.platformBranding || {};
  return canAccessSchoolPortalsSurfaces({
    userRole: authStore.user?.role,
    agencyFeatureFlags: parent.feature_flags ?? parent.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      parent.tenant_available_agency_features_json ?? parent.tenantAvailableAgencyFeaturesJson
  });
});

const canAccessSkillBuildersSchoolProgramNav = computed(() => {
  const parent = cardIconOrg.value;
  if (!parent?.id) return false;
  const pb = brandingStore.platformBranding || {};
  return canAccessSkillBuildersSchoolProgramSurfaces({
    userRole: authStore.user?.role,
    agencyFeatureFlags: parent.feature_flags ?? parent.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      parent.tenant_available_agency_features_json ?? parent.tenantAvailableAgencyFeaturesJson
  });
});

const panelFor = (providerUserId) => {
  const key = `${store.selectedWeekday}:${providerUserId}`;
  return store.providerPanels?.[key] || store.ensurePanel(store.selectedWeekday, providerUserId);
};

let loadForDaySeq = 0;

const loadForDay = async (weekday, { refreshSchoolWide = false, forcePanels = false } = {}) => {
  if (!organizationId.value) return;
  if (portalMode.value !== 'days') return;
  if (!weekday) return;
  const seq = ++loadForDaySeq;
  if (refreshSchoolWide) {
    await Promise.all([
      store.fetchDays({ force: true }),
      store.fetchPortalStats({ force: true }),
      store.fetchEligibleProviders({ force: true })
    ]);
  }
  if (seq !== loadForDaySeq) return;
  await store.fetchDayProviders(weekday);
  if (seq !== loadForDaySeq) return;
  const list = Array.isArray(store.dayProviders) ? store.dayProviders : [];
  const meId = Number(authStore.user?.id || 0);
  const providerDaysView = isProvider.value;
  await Promise.all(
    list.map((p) => {
      const pid = Number(p?.provider_user_id || 0);
      if (providerDaysView && pid !== meId) return Promise.resolve();
      return store.loadProviderPanel(weekday, p.provider_user_id, {
        force: forcePanels,
        includeSoftSchedule: !providerDaysView || pid === meId,
        includeCaseload: !providerDaysView || pid === meId
      });
    })
  );
};

const scrollToDaysProvider = (providerUserId) => {
  const id = Number(providerUserId || 0);
  if (!id) return;
  const el = document.getElementById(`school-provider-panel-${id}`);
  if (!el) return;
  try {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.classList.add('provider-panel-focus-flash');
    setTimeout(() => el.classList.remove('provider-panel-focus-flash'), 1600);
  } catch {
    // ignore
  }
};

const runDaysClientFind = async () => {
  daysClientFindMessage.value = '';
  const q = String(daysClientFindQuery.value || '').trim();
  if (q.length < 2) {
    daysClientFindMessage.value = 'Enter at least 2 characters.';
    return;
  }
  if (!organizationId.value) return;
  daysClientFindWorking.value = true;
  try {
    const r = await api.get(`/school-portal/${organizationId.value}/client-assignment-search`, { params: { q } });
    const matches = Array.isArray(r.data?.matches) ? r.data.matches : [];
    if (!matches.length) {
      daysClientFindMessage.value = 'No assigned clients matched that search.';
      return;
    }
    if (matches.length > 1) {
      daysClientFindMessage.value = `${matches.length} matches — opening the first. Refine your search to narrow results.`;
    }
    const m = matches[0];
    const weekday = String(m.weekday || '');
    if (!weekday) {
      daysClientFindMessage.value = 'Match had no weekday on file.';
      return;
    }
    store.selectedWeekday = weekday;
    daysHighlightClientId.value = Number(m.client_id) || null;
    daysHighlightProviderUserId.value = Number(m.provider_user_id) || null;
    if (daysFindHighlightTimer) clearTimeout(daysFindHighlightTimer);
    daysFindHighlightTimer = setTimeout(() => {
      daysHighlightClientId.value = null;
      daysHighlightProviderUserId.value = null;
      daysFindHighlightTimer = null;
    }, 14000);
    await loadForDay(weekday);
    await nextTick();
    try {
      const cid = daysHighlightClientId.value;
      const pid = daysHighlightProviderUserId.value;
      if (cid && pid) {
        const el = document.getElementById(`school-portal-client-highlight-${pid}-${cid}`);
        el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
      }
    } catch {
      // ignore
    }
  } catch (e) {
    daysClientFindMessage.value = e.response?.data?.error?.message || e.message || 'Search failed.';
  } finally {
    daysClientFindWorking.value = false;
  }
};

const handleAddDay = async () => {
  await store.addDay(store.selectedWeekday);
  await loadForDay(store.selectedWeekday, { refreshSchoolWide: true, forcePanels: true });
};

const handleAddProvider = async ({ providerUserId }) => {
  await store.addProviderToDay(store.selectedWeekday, providerUserId);
  await loadForDay(store.selectedWeekday, { refreshSchoolWide: true, forcePanels: true });
};

const handleSaveSlots = async ({ providerUserId, slots }) => {
  await store.saveSoftSlots(store.selectedWeekday, providerUserId, slots);
};

const handleMoveSlot = async ({ providerUserId, slotId, direction }) => {
  await store.moveSoftSlot(store.selectedWeekday, providerUserId, slotId, direction);
};

const isClientPortalLocked = (client) => String(authStore.user?.role || '').toLowerCase() === 'school_staff' && isSchoolScheduleClientLocked(client);

const resolveSelectedClientNavigationIds = (payload = null) => {
  const explicit = Array.isArray(payload?.navigationClientIds)
    ? payload.navigationClientIds.map((id) => Number(id || 0)).filter(Boolean)
    : [];
  if (explicit.length) return explicit;

  const fromClient = Array.isArray(payload?.client?.navigationClientIds)
    ? payload.client.navigationClientIds.map((id) => Number(id || 0)).filter(Boolean)
    : [];
  if (fromClient.length) return fromClient;

  const fromSelected = Array.isArray(selectedClient.value?.navigationClientIds)
    ? selectedClient.value.navigationClientIds.map((id) => Number(id || 0)).filter(Boolean)
    : [];
  if (fromSelected.length) return fromSelected;

  if (portalMode.value === 'days' && store.selectedWeekday) {
    const ids = [];
    for (const provider of store.dayProviders || []) {
      const panel = panelFor(provider?.provider_user_id);
      for (const client of panel?.caseloadClients || []) {
        const id = Number(client?.id || 0);
        if (id) ids.push(id);
      }
    }
    const uniqueIds = Array.from(new Set(ids));
    if (uniqueIds.length) return uniqueIds;
  }

  return [];
};

const openClient = (payload) => {
  notificationClientPane.value = payload?.pane === 'documents' ? 'documents' : null;
  const client = payload?.client || payload;
  if (isClientPortalLocked(client)) return;
  if (waiverGateLocked.value) {
    showWaiverNudge.value = true;
    return;
  }
  const navigationClientIds = resolveSelectedClientNavigationIds(payload);
  selectedClient.value = navigationClientIds.length
    ? { ...client, navigationClientIds }
    : client;
};

const onPortalModalClientUpdated = (payload) => {
  const cid = Number(payload?.clientId || 0);
  const skills = payload?.skills;
  if (cid && selectedClient.value && Number(selectedClient.value.id) === cid) {
    selectedClient.value = { ...selectedClient.value, skills: !!skills };
  }
};

const openClientEditorFromModal = async (client) => {
  const payload = client?.navigationClientIds
    ? client
    : (selectedClient.value?.navigationClientIds
        ? { ...client, navigationClientIds: selectedClient.value.navigationClientIds }
        : client);
  selectedClient.value = null;
  await openAdminClientEditor(payload);
};

const openChecklistFromModal = (client) => {
  selectedClient.value = null;
  quickChecklistClient.value = client;
};

const openClientFromQuery = async () => {
  if (!organizationId.value || !requestedClientId.value) return;
  try {
    const r = await api.get(`/school-portal/${organizationId.value}/clients`, {
      params: { clientId: requestedClientId.value }
    });
    const list = Array.isArray(r.data) ? r.data : [];
    const found = list.find((c) => Number(c?.id) === Number(requestedClientId.value));
    if (found && !isClientPortalLocked(found)) {
      selectedClient.value = found;
    }
  } catch {
    // ignore
  }
};

const loadNotificationClient = async (clientId) => {
  if (!organizationId.value || !clientId) return null;
  try {
    const r = await api.get(`/school-portal/${organizationId.value}/clients`, {
      params: { clientId }
    });
    const list = Array.isArray(r.data) ? r.data : [];
    return list.find((c) => Number(c?.id) === Number(clientId)) || null;
  } catch {
    return null;
  }
};

const openTicketFromNotification = async ({ ticketId, clientId, messageId } = {}) => {
  const cid = Number(clientId || 0), schoolId=Number(organizationId.value);
  if (!cid) {
    if(Number(ticketId)>0&&schoolId){helpDeskTicketId.value=Number(ticketId);showHelpDesk.value=true;}
    return;
  }
  const client = await loadNotificationClient(cid);
  if (schoolId!==Number(organizationId.value)||!client || isClientPortalLocked(client)) return;
  ticketModalClient.value = client;
  ticketModalTicketId.value = ticketId ? Number(ticketId) : null;
  ticketModalMessageId.value = messageId ? Number(messageId) : null;
  showTicketModal.value = true;
};

const openClientFromNotification = async ({ clientId, pane, documentId, filename } = {}) => {
  const cid = Number(clientId || 0);
  if (!cid) return;
  if(Number(documentId)>0){
    const schoolId=Number(organizationId.value),actorId=Number(authStore.user?.id),actorRole=authStore.user?.role;
    const current=()=>schoolId===Number(organizationId.value)&&actorId===Number(authStore.user?.id)&&actorRole===authStore.user?.role;
    try{return await openSchoolPacketNotification({clientId:cid,documentId,filename},{isCurrent:current});}
    catch(error){if(current())window.alert(error.message||'The packet could not be opened.');return;}
  }
  const client = await loadNotificationClient(cid);
  if (!client || isClientPortalLocked(client)) return;
  openClient({client,pane});
};

const closeTicketModal = () => {
  showTicketModal.value = false;
  ticketModalClient.value = null;
  ticketModalTicketId.value = null;
  ticketModalMessageId.value = null;
};

const adminClientCurrentIndex = computed(() => {
  const currentId = Number(adminSelectedClient.value?.id || 0);
  if (!currentId) return -1;
  return adminClientNavigationIds.value.findIndex((id) => Number(id) === currentId);
});

const fetchAdminClientById = async (clientId) => {
  const r = await api.get(`/clients/${clientId}`);
  return r.data || null;
};

const mergeClientWithRosterSnapshot = (full, snap) => {
  if (!full) return snap || null;
  if (!snap) return full;
  return {
    ...full,
    provider_name: full.provider_name || snap.provider_name || null,
    provider_day_pairs: snap.provider_day_pairs || full.provider_day_pairs || null,
    provider_id: full.provider_id || snap.provider_id || null,
    provider_ids: snap.provider_ids || full.provider_ids || null,
    service_day: snap.service_day || full.service_day || null,
    grade: full.grade ?? snap.grade ?? null,
    school_year: full.school_year ?? snap.school_year ?? null
  };
};

const openAdminClientEditor = async (payload) => {
  const client = payload?.client || payload;
  if (!client?.id) return;
  const rosterSnap = client;
  const navigationIds = resolveSelectedClientNavigationIds(payload);
  if (!adminSelectedClient.value) {
    adminClientActiveTab.value = isProvider.value ? 'checklist' : '';
  }
  adminClientNavigationIds.value = navigationIds.length > 0 ? navigationIds : [Number(client.id)];
  adminClientLoading.value = true;
  try {
    const full = await fetchAdminClientById(client.id);
    adminSelectedClient.value = mergeClientWithRosterSnapshot(full, rosterSnap);
  } catch (e) {
    console.error('Failed to open client editor:', e);
    alert(e.response?.data?.error?.message || e.message || 'Failed to open client editor');
    adminSelectedClient.value = null;
  } finally {
    adminClientLoading.value = false;
  }
};

const closeAdminClientEditor = () => {
  adminSelectedClient.value = null;
  adminClientNavigationIds.value = [];
  adminClientActiveTab.value = isProvider.value ? 'checklist' : '';
};

const handleAdminClientUpdated = (payload) => {
  if (payload?.client) {
    adminSelectedClient.value = payload.client;
  }
};

const handleAdminClientTabChange = (tab) => {
  adminClientActiveTab.value = String(tab || '');
};

const navigateAdminClient = async ({ direction }) => {
  const idx = adminClientCurrentIndex.value;
  if (idx < 0) return;
  const nextIdx = String(direction || '').toLowerCase() === 'previous' ? idx - 1 : idx + 1;
  const nextId = Number(adminClientNavigationIds.value[nextIdx] || 0);
  if (!nextId) return;
  adminClientLoading.value = true;
  try {
    const full = await fetchAdminClientById(nextId);
    adminSelectedClient.value = full;
  } catch (e) {
    console.error('Failed to navigate client editor:', e);
    alert(e.response?.data?.error?.message || e.message || 'Failed to load next client');
  } finally {
    adminClientLoading.value = false;
  }
};

const goToProviderSchoolProfile = (providerUserId, query = {}) => {
  const pid = Number(providerUserId || 0);
  if (!pid) return;
  if (isPublicDemo.value) {
    const q = {
      ...(route.query || {}),
      provider: String(pid),
      sp: String(portalMode.value || 'providers')
    };
    if (query?.chat) q.chat = '1';
    router.push({ path: route.path, query: q }).catch(() => {});
    return;
  }
  const slug = organizationSlug.value;
  if (!slug) return;
  const q = query && typeof query === 'object' ? query : {};
  router.push({ path: `/${slug}/providers/${pid}`, query: q });
};

const messageProvider = (providerUserId) => {
  goToProviderSchoolProfile(providerUserId, { chat: '1' });
};

onMounted(async () => {
  try {
    const saved = window.localStorage.getItem('schoolPortalClientLabelMode');
    if (saved === 'codes' || saved === 'initials') {
      clientLabelMode.value = saved;
      labelModeBeforeFullName.value = saved;
    }
    const until = Number(window.sessionStorage.getItem(SCHOOL_PORTAL_FULL_NAME_UNTIL_KEY) || 0);
    const prev = window.sessionStorage.getItem(SCHOOL_PORTAL_FULL_NAME_PREV_KEY);
    if (prev === 'codes' || prev === 'initials') labelModeBeforeFullName.value = prev;
    if (Number.isFinite(until) && until > Date.now()) {
      clientLabelMode.value = 'full_name';
      startFullNameTimer(until);
    } else {
      clearFullNameSession();
    }
  } catch {
    // ignore
  }
  // Ensure school staff have their agencies loaded for multi-school selector
  if (
    !isPublicDemo.value &&
    isSchoolStaff.value &&
    (!Array.isArray(agencyStore.userAgencies) || agencyStore.userAgencies.length === 0)
  ) {
    try {
      await agencyStore.fetchUserAgencies();
    } catch {
      // ignore
    }
  }
  // Load organization context if not already loaded
  if (!isPublicDemo.value && organizationSlug.value && !organizationStore.currentOrganization) {
    await organizationStore.fetchBySlug(organizationSlug.value);
  }
  if (organizationId.value) {
    await bootstrapSchoolPortal();
  }
});

onUnmounted(() => {
  stopFullNameTimer();
});

watch(organizationId, async (id) => {
  helpDeskTicketId.value = null;
  showHelpDesk.value = false;
  if (!id) return;
  await bootstrapSchoolPortal();
});

watch(
  () => [requestedPortalMode.value, route.query?.status, route.query?.action],
  async ([mode]) => {
    // Empty sp (browser Back from a panel) should restore school home, not leave the panel open.
    await applyRequestedPortalMode(mode);
  }
);

watch([rosterStatusFilterKey, rosterActionFilterKey], async ([status, action]) => {
  if (portalMode.value !== 'roster') return;
  if (String(route.query?.status || '') === String(status || '') && String(route.query?.action || '') === String(action || '')) {
    return;
  }
  await syncPortalModeQuery('roster', {
    replace: true,
    queryExtras: {
      status: status || '',
      action: action || ''
    }
  });
});

watch(canAccessSchedulingPanels, (allowed) => {
  if (allowed) return;
  if (portalMode.value === 'days' || portalMode.value === 'providers') {
    void setPortalMode('home');
  }
});

// Keep school selector in sync with current route
watch(
  () => [organizationSlug.value, schoolStaffSchools.value],
  () => {
    const slug = String(organizationSlug.value || '').trim().toLowerCase();
    const schools = schoolStaffSchools.value || [];
    const match = schools.find((s) => String(s.slug || '').trim().toLowerCase() === slug);
    if (match) selectedSchoolSlug.value = match.slug;
    else if (schools.length > 0 && !selectedSchoolSlug.value) selectedSchoolSlug.value = schools[0].slug;
  },
  { immediate: true }
);

watch(() => store.selectedWeekday, async (weekday) => {
  if (!organizationId.value || portalMode.value !== 'days') return;
  await loadForDay(weekday);
});
</script>

<style scoped>
.sp-nav-fallback,.sp-nav-icon-fallback svg{width:20px;height:20px;flex-shrink:0}.dash-card-icon-fallback svg{width:28px;height:28px}.home-metric-icon svg{width:21px;height:21px}
.sp-inline-bootstrap-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 16px 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.72);
  color: var(--text-muted, #64748b);
  font-size: 13px;
}

.sp-inline-bootstrap-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid rgba(15, 23, 42, 0.12);
  border-top-color: var(--primary, #2f6f4e);
  border-radius: 50%;
  animation: sp-inline-bootstrap-spin 0.7s linear infinite;
}

@keyframes sp-inline-bootstrap-spin {
  to {
    transform: rotate(360deg);
  }
}

.school-portal {
  --sp-sidebar-width: 200px;
  --sp-sidebar-collapsed-width: 68px;
  min-height: 100vh;
  background: var(--bg-alt, #f4f6f8);
  display: flex;
  align-items: stretch;
  padding: 0;
}

.sp-sidebar-backdrop {
  display: none;
}

.sp-sidebar {
  position: sticky;
  top: 0;
  align-self: flex-start;
  height: 100vh;
  width: var(--sp-sidebar-width);
  flex: 0 0 var(--sp-sidebar-width);
  display: flex;
  flex-direction: column;
  background: var(--primary);
  color: var(--header-text-color, #fff);
  z-index: 40;
  transition: width 0.18s ease, flex-basis 0.18s ease;
  overflow: hidden;
  border-radius: 0 18px 18px 0;
  box-shadow: 4px 0 24px rgba(15, 23, 42, 0.08);
}

.school-portal.sidebar-collapsed .sp-sidebar,
.sp-sidebar.collapsed {
  width: var(--sp-sidebar-collapsed-width);
  flex-basis: var(--sp-sidebar-collapsed-width);
}

.sp-sidebar-brand {
  padding: 18px 16px 10px;
  display: flex;
  justify-content: center;
}

.sp-sidebar-logo {
  width: 56px;
  height: 56px;
  border-radius: 16px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 1.25rem;
}

.sp-sidebar-logo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sp-sidebar-nav {
  flex: 1 1 auto;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sp-sidebar-exit {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.12);
}
.sp-nav-item--exit {
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.14);
}
.sp-nav-item--exit:hover {
  background: rgba(255, 255, 255, 0.12);
}

.sp-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  padding: 6px 8px;
  border-radius: 9px;
  cursor: pointer;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  transition: background 0.15s ease;
  border-left: 3px solid transparent;
}

.sp-nav-item:hover {
  background: rgba(255, 255, 255, 0.1);
}

.sp-nav-item.active {
  background: rgba(255, 255, 255, 0.16);
  border-left-color: rgba(255, 255, 255, 0.85);
}

.sp-nav-item.disabled,
.sp-nav-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.sp-nav-icon {
  position: relative;
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  border-radius: 7px;
  background: transparent;
  display: grid;
  place-items: center;
  overflow: visible;
  font-size: 11px;
  font-weight: 800;
  opacity: 0.95;
}

.sp-nav-icon-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 8px;
  display: block;
}

.sp-nav-icon-fallback {
  width: 100%;
  height: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.sp-nav-icon-fallback svg {
  width: 100%;
  height: 100%;
  display: block;
}

.sp-nav-label {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  opacity: 0.95;
}

.sp-nav-badge {
  position: absolute;
  top: -6px;
  right: -8px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.92);
  color: var(--primary);
  font-size: 10px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.sp-nav-badge.pulse {
  animation: homePillPulse 1.35s ease-in-out infinite;
}

.school-portal.sidebar-collapsed .sp-nav-label,
.sp-sidebar.collapsed .sp-nav-label,
.school-portal.sidebar-collapsed .sp-sidebar-school-meta,
.sp-sidebar.collapsed .sp-sidebar-school-meta {
  display: none;
}

.school-portal.sidebar-collapsed .sp-nav-item,
.sp-sidebar.collapsed .sp-nav-item {
  justify-content: center;
  padding: 10px 8px;
}

.sp-sidebar-footer {
  padding: 12px 14px 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.14);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sp-sidebar-school-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.sp-sidebar-footer-logo-wrap {
  position: relative;
  flex: 0 0 40px;
}
.sp-sidebar-footer-logo {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
  display: grid;
  place-items: center;
  font-weight: 800;
  font-size: 1rem;
}
.sp-sidebar-logo-edit {
  position: absolute;
  right: -6px;
  bottom: -6px;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  border: 0;
  background: #fff;
  color: #14532d;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
}
.sp-sidebar-logo-input {
  display: none;
}

.sp-sidebar-footer-logo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.sp-sidebar-school-meta {
  min-width: 0;
  flex: 1 1 auto;
}

.sp-sidebar-school-name {
  font-weight: 800;
  font-size: 13px;
  line-height: 1.25;
}

.sp-sidebar-tenant-name {
  margin-top: 2px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  opacity: 0.82;
}

.school-portal.sidebar-collapsed .sp-sidebar-school-row,
.sp-sidebar.collapsed .sp-sidebar-school-row {
  justify-content: center;
}

.school-portal.sidebar-collapsed .sp-sidebar-footer-logo,
.sp-sidebar.collapsed .sp-sidebar-footer-logo {
  width: 32px;
  height: 32px;
  flex-basis: 32px;
  border-radius: 10px;
}

.sp-sidebar-collapse {
  align-self: flex-start;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.1);
  color: inherit;
  cursor: pointer;
  font-size: 18px;
  line-height: 1;
  display: grid;
  place-items: center;
}

.sp-sidebar-collapse:hover {
  background: rgba(255, 255, 255, 0.18);
}

.school-portal.sidebar-collapsed .sp-sidebar-collapse,
.sp-sidebar.collapsed .sp-sidebar-collapse {
  align-self: center;
}

.sp-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  padding: 18px 28px 36px;
}

.sp-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}

.sp-mobile-menu-btn {
  display: none;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: #fff;
  cursor: pointer;
  font-size: 18px;
  flex: 0 0 auto;
}

.sp-topbar-titles {
  min-width: 0;
  flex: 1 1 auto;
}

.sp-topbar-titles h1 {
  margin: 0;
  font-size: 1.75rem;
  font-weight: 800;
  color: var(--primary);
  letter-spacing: -0.025em;
  line-height: 1.15;
}

.sp-topbar-subtitle {
  margin: 3px 0 0;
  font-size: 0.88rem;
  color: var(--text-secondary);
}

.sp-topbar-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex: 0 1 auto;
  flex-wrap: wrap;
}

.sp-back-dashboard {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--border, #e5e7eb);
  background: #fff;
  color: var(--primary, #1a5c3a);
  text-decoration: none;
  font-size: 0.88rem;
  font-weight: 600;
  white-space: nowrap;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.sp-back-dashboard:hover {
  background: color-mix(in srgb, var(--primary, #1a5c3a) 8%, #fff);
  border-color: color-mix(in srgb, var(--primary, #1a5c3a) 35%, #e5e7eb);
}
.sp-back-dashboard__arrow {
  font-size: 1rem;
  line-height: 1;
}
.sp-back-dashboard__label {
  line-height: 1.2;
}

.sp-marketing-btn {
  border-radius: 999px !important;
  padding-left: 14px !important;
  padding-right: 14px !important;
}

.sp-user-chip {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 5px 10px 5px 5px;
  border-radius: 999px;
  border: 1px solid var(--border, #e5e7eb);
  background: #fff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

.sp-user-avatar {
  width: 34px;
  height: 34px;
  border-radius: 999px;
  background: var(--primary);
  color: var(--header-text-color, #fff);
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 800;
}

.sp-user-meta {
  min-width: 0;
  line-height: 1.2;
}

.sp-user-name {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
}

.sp-user-role {
  font-size: 11px;
  color: var(--text-secondary);
}

.sp-marquee {
  margin-bottom: 12px;
}

.school-selector-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}
.school-selector-label {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--text-secondary);
  white-space: nowrap;
}
.school-selector-wrap .school-selector {
  padding: 6px 10px;
  font-size: 0.875rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: #fff;
  color: var(--text-primary);
  min-width: 160px;
  cursor: pointer;
}

/* legacy header tokens kept for any remaining nested use */
.portal-header {
  display: none;
}

.portal-banner {
  margin-top: 12px;
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.10);
  overflow: hidden;
  cursor: pointer;
}

.portal-banner-inner {
  position: relative;
  overflow: hidden;
  white-space: nowrap;
}

.portal-banner-track {
  display: inline-block;
  padding: 10px 12px;
  color: var(--header-text-color, #fff);
  font-weight: 800;
  animation: bannerMarquee 28s linear infinite;
  will-change: transform;
}

.portal-banner-item .sep {
  opacity: 0.75;
}

.portal-banner:hover {
  background: rgba(255, 255, 255, 0.14);
}

@keyframes bannerMarquee {
  0% { transform: translateX(0%); }
  100% { transform: translateX(-50%); }
}


.dash-card-badge {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: white;
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 800;
}

.dash-card-default-roster {
  border-color: color-mix(in srgb, var(--primary) 35%, #e5e7eb);
  background: color-mix(in srgb, var(--primary) 5%, #fff);
}

.home-roster {
  margin-top: 20px;
  padding: 16px 16px 8px;
  background: #fff;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 16px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.portal-content {
  background: #fff;
  border-radius: 18px;
  padding: 18px 22px 26px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  border: 1px solid var(--border, #e5e7eb);
  flex: 1 1 auto;
  /* Agency branding may set --text-primary to a light header tone; keep main
     content readable on the white school-portal canvas. */
  --text-primary: #1d2633;
  --text-secondary: #64748b;
  --text-muted: #94a3b8;
  color: var(--text-primary);
}

.portal-content :is(h1, h2, h3, h4, h5, h6, strong, label, th) {
  color: var(--text-primary);
}

.portal-content .muted,
.portal-content .muted-small {
  color: var(--text-secondary);
}

.portal-content.is-home {
  background: transparent;
  border: none;
  box-shadow: none;
  padding: 0;
}

.top-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 16px;
  flex-wrap: wrap;
}
.portal-content.is-home .top-row {
  padding: 12px 14px;
  background: #fff;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 14px;
  margin-bottom: 14px;
}
.top-left {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.section-kicker {
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.muted-small {
  color: var(--text-secondary);
  font-size: 13px;
}

.top-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.top-actions-utils,
.top-actions-primary {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.top-actions-utils {
  padding-right: 10px;
  border-right: 1px solid var(--border, #e5e7eb);
}
/* Keep School Portal header/action buttons compact and stable. */
.school-portal .btn {
  width: auto;
  min-width: 0;
  padding: 7px 12px;
  font-size: 12px;
  line-height: 1.2;
}

.school-portal .btn.btn-sm {
  padding: 6px 10px;
  font-size: 12px;
}

.settings-icon-btn {
  width: 34px;
  padding-left: 0;
  padding-right: 0;
  display: grid;
  place-items: center;
}
.btn-icon-img {
  width: 18px;
  height: 18px;
  object-fit: contain;
  display: block;
}

.codes-toggle {
  position: relative;
  display: inline-flex;
  gap: 8px;
  align-items: center;
}
.codes-info {
  width: 30px;
  padding-left: 0;
  padding-right: 0;
  font-weight: 900;
}
.codes-help {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: min(420px, 92vw);
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: var(--shadow);
  padding: 10px 12px;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.35;
  z-index: 50;
}
.hipaa-full-name-modal {
  max-width: 520px;
}
.hipaa-full-name-warn {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fef3c7;
  border: 1px solid #f59e0b;
  color: #78350f;
  font-size: 14px;
  line-height: 1.45;
  font-weight: 600;
}
.hipaa-full-name-ack {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin-top: 14px;
  font-size: 14px;
  line-height: 1.4;
  cursor: pointer;
}
.hipaa-full-name-ack input {
  margin-top: 3px;
}
.hipaa-full-name-modal .modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px 16px;
}

.main-layout {
  display: block;
}
.main-content {
  min-width: 0;
}

/* ── Waiver pending badge (Docs/Links card & sidebar) ─── */
@keyframes waiver-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(234, 88, 12, 0.65); }
  50%       { box-shadow: 0 0 0 6px rgba(234, 88, 12, 0); }
}
.waiver-pending-badge {
  position: absolute;
  top: -6px;
  right: -6px;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 4px;
  border-radius: 10px;
  background: #ea580c;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  animation: waiver-pulse 1.8s ease-in-out infinite;
  z-index: 2;
}
.waiver-pending-badge--sm {
  min-width: 16px;
  height: 16px;
  font-size: 10px;
  top: -4px;
  right: -4px;
}
.dash-card--waiver-pending {
  border-color: rgba(234, 88, 12, 0.45) !important;
}
.sp-nav-item--waiver-pending {
  position: relative;
}
/* ── Waiver nudge modal ──────────────────────────────── */
.waiver-nudge-fade-enter-active,
.waiver-nudge-fade-leave-active {
  transition: opacity 0.22s ease, transform 0.22s ease;
}
.waiver-nudge-fade-enter-from,
.waiver-nudge-fade-leave-to {
  opacity: 0;
  transform: scale(0.96);
}
.waiver-nudge-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.48);
  backdrop-filter: blur(3px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 9999;
  padding: 16px;
}
.waiver-nudge-card {
  background: var(--card-bg, #fff);
  border-radius: 20px;
  box-shadow:
    0 2px 8px rgba(0, 0, 0, 0.06),
    0 16px 48px rgba(0, 0, 0, 0.18);
  padding: 36px 32px 28px;
  width: min(440px, 94vw);
  text-align: center;
}
.waiver-nudge-icon {
  font-size: 2.8rem;
  margin-bottom: 12px;
  line-height: 1;
}
.waiver-nudge-title {
  margin: 0 0 10px;
  font-size: 1.22rem;
  font-weight: 700;
  color: var(--text-primary, #1e293b);
  letter-spacing: -0.01em;
}
.waiver-nudge-body {
  margin: 0 0 24px;
  font-size: 0.93rem;
  color: var(--text-secondary, #475569);
  line-height: 1.6;
}
.waiver-nudge-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  align-items: center;
}
.waiver-nudge-cta {
  width: 100%;
  max-width: 280px;
  font-weight: 600;
}
.waiver-nudge-dismiss {
  font-size: 0.84rem;
  color: var(--text-muted, #94a3b8);
  background: none;
  border: none;
  cursor: pointer;
  padding: 4px 8px;
}
.waiver-nudge-dismiss:hover {
  color: var(--text-secondary, #475569);
  text-decoration: underline;
}

.days-top-wrap {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 10px;
}
.days-client-find {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  max-width: 760px;
  margin-left: auto;
  margin-right: auto;
}
.days-client-find-input {
  flex: 1 1 220px;
  min-width: 160px;
}
.days-client-find-msg {
  flex: 1 1 100%;
  font-size: 13px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

.days-daybar-center :deep(.day-bar) {
  max-width: 760px;
  margin-left: auto;
  margin-right: auto;
}

.empty-state.center {
  text-align: center;
  padding: 24px 12px;
}

.home {
  padding: 0;
}

.home-hero {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 16px;
}

.home-greeting-card {
  background: #fff;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 14px;
  padding: 14px 16px;
  display: flex;
  align-items: center;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.home-greeting-title {
  margin: 0;
  font-size: 1.15rem;
  font-weight: 800;
  color: var(--text-primary);
  letter-spacing: -0.02em;
}

.home-greeting-sub {
  margin: 4px 0 0;
  color: var(--text-secondary);
  font-size: 0.88rem;
  line-height: 1.35;
}

.home-snapshot {
  margin: 0;
  min-width: 0;
}

.home-snapshot-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}

.home-metric {
  appearance: none;
  font: inherit;
  text-align: left;
  background: #fff;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 12px;
  padding: 10px 12px;
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-rows: auto auto;
  column-gap: 6px;
  row-gap: 2px;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}

.home-metric:hover {
  border-color: color-mix(in srgb, var(--primary) 45%, #cbd5e1);
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.06);
  transform: translateY(-1px);
}

.home-metric:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
}

.home-metric-icon {
  grid-column: 2;
  grid-row: 1;
  font-size: 14px;
  line-height: 1;
  opacity: 0.7;
  justify-self: end;
  align-self: start;
}

.home-metric-value {
  grid-column: 1;
  grid-row: 1;
  font-size: 1.35rem;
  font-weight: 800;
  color: var(--text-primary);
  letter-spacing: -0.03em;
  line-height: 1.1;
  align-self: end;
}

.home-metric-label {
  grid-column: 1 / span 2;
  grid-row: 2;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary);
  line-height: 1.25;
}

.home-sections-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin: 4px 2px 12px;
  flex-wrap: wrap;
}
.home-sections-title {
  margin: 0;
  font-size: 1rem;
  font-weight: 800;
  color: var(--text-primary);
}
.home-sections-sub {
  margin: 0;
  font-size: 12.5px;
}

.portal-section-groups {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.section-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.section-group-label {
  font-size: 0.7rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--text-secondary, #6b7280);
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border, #e8eaed);
}

@keyframes homePillPulse {
  0% { transform: scale(1); box-shadow: 0 0 0 rgba(47, 143, 131, 0.0); }
  55% { transform: scale(1.05); box-shadow: 0 0 0 6px rgba(47, 143, 131, 0.12); }
  100% { transform: scale(1); box-shadow: 0 0 0 rgba(47, 143, 131, 0.0); }
}

@keyframes dashCardAttentionPulse {
  0% {
    transform: scale(1);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), 0 0 0 0 rgba(47, 143, 131, 0.0);
    border-color: var(--border, #e8eaed);
  }
  50% {
    transform: scale(1.02);
    box-shadow: 0 8px 22px rgba(47, 143, 131, 0.18), 0 0 0 4px rgba(47, 143, 131, 0.14);
    border-color: color-mix(in srgb, var(--primary, #2f8f83) 55%, #e8eaed);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03), 0 0 0 0 rgba(47, 143, 131, 0.0);
    border-color: var(--border, #e8eaed);
  }
}

.dashboard-card-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.dash-card {
  text-align: left;
  background: #fff;
  border: 1px solid var(--border, #e8eaed);
  border-radius: 14px;
  padding: 14px;
  cursor: pointer;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.15s ease;
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto;
  grid-template-rows: auto auto;
  column-gap: 12px;
  row-gap: 4px;
  align-items: start;
  text-decoration: none;
  color: inherit;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
}
.dash-card.dash-card-pulse {
  animation: dashCardAttentionPulse 1.7s ease-in-out infinite;
  z-index: 1;
}
.dash-card:hover {
  border-color: color-mix(in srgb, var(--primary) 45%, #cbd5e1);
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.06);
  transform: translateY(-1px);
}
.dash-card.disabled,
.dash-card:disabled {
  opacity: 0.55;
  cursor: not-allowed;
  border-color: var(--border);
  box-shadow: none;
  transform: none;
}
.dash-card-icon {
  position: relative;
  width: 52px;
  height: 52px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, var(--primary) 14%, #e5e7eb);
  background: color-mix(in srgb, var(--primary) 7%, #fff);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  grid-row: 1 / span 2;
  grid-column: 1;
  align-self: start;
}
.dash-card-icon-img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.dash-card-icon-fallback {
  width: 32px;
  height: 32px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 900;
  font-size: 13px;
  color: var(--primary);
}
.dash-card-title {
  font-weight: 800;
  color: var(--text-primary);
  margin: 0;
  grid-row: 1;
  grid-column: 2;
  font-size: 0.95rem;
  line-height: 1.3;
  min-width: 0;
  align-self: center;
}
.dash-card-desc {
  color: var(--text-secondary);
  font-size: 12px;
  margin: 0;
  grid-row: 2;
  grid-column: 2 / span 2;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dash-card-meta {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  grid-row: 1;
  grid-column: 3;
  margin: 0;
  align-self: center;
  flex-shrink: 0;
  white-space: nowrap;
}
.dash-card-cta {
  font-size: 12px;
  font-weight: 700;
  color: var(--primary);
}

.dash-card-coming-soon {
  opacity: 0.92;
}
.dash-card-coming-soon:hover {
  border-color: rgba(245, 158, 11, 0.55);
  box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.12);
}

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1200;
}
.modal {
  width: 560px;
  max-width: 95vw;
  background: white;
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: var(--shadow);
}
.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}
.modal-body {
  padding: 14px 16px;
}
.availability-weekly-list {
  margin: 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
  font-size: 13px;
  color: var(--text-primary);
}

.weekly-availability-modal {
  border-color: rgba(14, 116, 76, 0.22);
  box-shadow: 0 16px 38px rgba(15, 23, 42, 0.2);
}

.weekly-availability-header {
  background: linear-gradient(
    135deg,
    var(--primary, var(--primary-color, #0f766e)) 0%,
    var(--secondary, #0b6b63) 100%
  );
  color: var(--header-text-color, #fff);
  border-bottom: none;
}

.weekly-availability-lead {
  font-size: 16px;
  font-weight: 700;
  color: #111827;
  margin-bottom: 8px;
}

.weekly-availability-summary {
  margin-bottom: 8px;
  color: #374151;
}

.weekly-availability-actions {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-top: 12px;
  flex-wrap: wrap;
}

.weekly-availability-pushed-banner {
  display: grid;
  gap: 4px;
  border: 1px solid rgba(245, 158, 11, 0.55);
  background: rgba(245, 158, 11, 0.10);
  color: #92400e;
  border-radius: 12px;
  padding: 10px 12px;
  margin-bottom: 12px;
  font-size: 14px;
}

.weekly-availability-pushed-note {
  font-style: italic;
  color: #78350f;
  font-size: 13px;
}

.school-announcement-modal {
  width: min(720px, 95vw);
}

.announcement-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.announcement-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.announcement-field-wide {
  grid-column: 1 / -1;
}

.announcement-field-label {
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.announcement-input,
.announcement-textarea {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: white;
  color: var(--text-primary);
  font: inherit;
}
.announcement-textarea {
  min-height: 112px;
  resize: vertical;
}
.announcement-input[type='datetime-local'] {
  color-scheme: light;
}

@media (max-width: 720px) {
  .announcement-form-grid {
    grid-template-columns: 1fr;
  }

  .announcement-field-wide {
    grid-column: auto;
  }
}

.intake-link-body {
  display: grid;
  gap: 12px;
}

.intake-modal-footer {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border, #e5e7eb);
  text-align: center;
}

.intake-link-row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.intake-link-block {
  display: grid;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
}

.intake-link-input {
  flex: 1;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg-alt);
  font-size: 13px;
}

.intake-qr {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
}
.intake-qr-img {
  width: 220px;
  height: 220px;
  border-radius: 6px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
}

.settings-drawer-overlay {
  position: fixed;
  inset: 0;
  background: rgba(17, 24, 39, 0.55);
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 14px;
  z-index: 2500;
}
.settings-drawer {
  height: min(96vh, 980px);
  width: min(1400px, 98vw);
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
}
.settings-drawer-header {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.settings-drawer-body {
  padding: 8px 10px 14px;
  overflow: auto;
  flex: 1;
}

.roster {
  margin-top: 16px;
  border-top: 1px solid var(--border);
  padding-top: 16px;
}
.roster-header {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  margin-bottom: 10px;
}
.roster-header-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.roster-header-sub {
  font-size: 13px;
  line-height: 1.45;
}
.roster-header-sep {
  margin: 0 6px;
  opacity: 0.55;
}
.school-year-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  color: #1e40af;
  background: #eff6ff;
  border: 1px solid #bfdbfe;
}
.school-year-picker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.school-year-picker-label {
  color: var(--text-secondary);
  font-weight: 500;
}
.school-year-picker .filter-select {
  min-width: 160px;
}
.school-events-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.school-event-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 10px;
  background: var(--bg-alt, #f9fafb);
}
.school-event-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  justify-content: flex-end;
  flex-shrink: 0;
}
.school-event-delete {
  color: #b91c1c;
  border-color: #fecaca;
}
.school-event-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.school-event-staffing-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  justify-content: flex-end;
  padding: 0.75rem;
}
.school-event-staffing-drawer {
  width: min(440px, 100%);
  max-height: calc(100vh - 1.5rem);
  overflow: auto;
  position: relative !important;
  top: auto !important;
}
.school-event-main strong {
  font-size: 0.95rem;
  color: #1d2633;
}
.school-events-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 20px 0;
}
.school-event-status {
  display: inline-flex;
  margin-left: 0.4rem;
  padding: 0.1rem 0.45rem;
  border-radius: 999px;
  font-size: 0.68rem;
  font-weight: 700;
  vertical-align: middle;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.school-event-status.rescheduled {
  background: #fef3c7;
  color: #92400e;
}
.school-event-status.canceled {
  background: #fee2e2;
  color: #991b1b;
}
.muted {
  color: var(--text-secondary);
  font-size: 13px;
}

@media (max-width: 1280px) {
  .home-snapshot-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
@media (max-width: 1100px) {
  .dashboard-card-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .home-snapshot-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .top-actions-utils {
    border-right: none;
    padding-right: 0;
  }
}
@media (max-width: 900px) {
  .sp-sidebar-backdrop {
    display: block;
    position: fixed;
    inset: 0;
    background: rgba(15, 23, 42, 0.45);
    z-index: 45;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.18s ease;
  }
  .school-portal.sidebar-mobile-open .sp-sidebar-backdrop {
    opacity: 1;
    pointer-events: auto;
  }
  .sp-sidebar {
    position: fixed;
    left: 0;
    top: 0;
    height: 100vh;
    width: min(280px, 86vw);
    flex-basis: auto;
    transform: translateX(-105%);
    transition: transform 0.2s ease;
    box-shadow: 0 12px 40px rgba(15, 23, 42, 0.28);
  }
  .school-portal.sidebar-collapsed .sp-sidebar,
  .sp-sidebar.collapsed {
    width: min(280px, 86vw);
    flex-basis: auto;
  }
  .school-portal.sidebar-mobile-open .sp-sidebar {
    transform: translateX(0);
  }
  .school-portal.sidebar-collapsed .sp-nav-label,
  .sp-sidebar.collapsed .sp-nav-label,
  .school-portal.sidebar-collapsed .sp-sidebar-school-meta,
  .sp-sidebar.collapsed .sp-sidebar-school-meta {
    display: block;
  }
  .sp-mobile-menu-btn {
    display: inline-grid;
    place-items: center;
  }
  .sp-main {
    padding: 14px 14px 24px;
  }
  .sp-topbar-titles h1 {
    font-size: 1.3rem;
  }
  .sp-user-meta {
    display: none;
  }
}
@media (max-width: 760px) {
  .dashboard-card-grid {
    grid-template-columns: 1fr;
  }
  .home-snapshot-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .top-actions {
    justify-content: flex-start;
    flex-wrap: wrap;
  }
  .sp-topbar {
    flex-wrap: wrap;
  }
}

[data-theme="dark"] .school-portal {
  background: var(--bg-alt, #0f172a);
}
[data-theme="dark"] .school-portal .portal-content {
  --text-primary: #e2e8f0;
  --text-secondary: #94a3b8;
  --text-muted: #64748b;
  color: var(--text-primary);
}
[data-theme="dark"] .school-portal .portal-content,
[data-theme="dark"] .school-portal .portal-content.is-home .top-row,
[data-theme="dark"] .home-metric,
[data-theme="dark"] .dash-card,
[data-theme="dark"] .sp-user-chip,
[data-theme="dark"] .home-greeting-card,
[data-theme="dark"] .home-roster {
  background: var(--card-bg, #111827);
  border-color: var(--border, #334155);
}
[data-theme="dark"] .portal-content.is-home {
  background: transparent;
  border: none;
  box-shadow: none;
}
[data-theme="dark"] .sp-mobile-menu-btn {
  background: var(--card-bg, #111827);
  color: var(--text-primary, #e2e8f0);
}
[data-theme="dark"] .school-selector-wrap .school-selector {
  background: var(--card-bg, #111827);
  color: var(--text-primary, #e2e8f0);
}

.blocking-splash {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  align-items: center;
  justify-content: center;
}

.blocking-splash-card {
  width: min(700px, 96vw);
  border-radius: 16px;
  background: var(--card-bg, #fff);
  box-shadow: 0 12px 48px rgba(0, 0, 0, 0.35);
  padding: 40px 36px 32px;
}

.so-phase-splash-card {
  width: min(520px, 94vw);
  text-align: left;
}

.so-phase-splash-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem;
  justify-content: flex-start;
}

.fall-reinit-splash-card {
  width: min(1100px, 98vw);
  max-height: 92vh;
  overflow: auto;
  padding: 0;
}
.fall-reinit-splash-card .blocking-splash-head {
  justify-content: space-between;
  padding: 12px 16px 0;
}
.sp-copy-token-btn {
  border-color: #0c4a6e !important;
  color: #0c4a6e !important;
  font-weight: 800;
}

.blocking-splash-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 18px;
}

.blocking-splash-logo-img {
  width: 48px;
  height: 48px;
  object-fit: contain;
  border-radius: 6px;
}

.blocking-splash-brand {
  font-weight: 800;
  color: var(--text-secondary);
}

.blocking-splash-title {
  margin: 0 0 8px 0;
  color: var(--primary, #4338ca);
  font-size: 1.4rem;
}

.blocking-splash-message {
  margin: 0;
  color: var(--text-primary);
  font-size: 1.08rem;
  line-height: 1.65;
  white-space: pre-wrap;
}

.blocking-splash-meta {
  margin-top: 10px;
  color: var(--text-secondary);
  font-size: 0.85rem;
}

.blocking-splash-actions {
  margin-top: 16px;
  display: flex;
  gap: 12px;
}

.admin-school-switcher {
  position: relative;
  display: inline-block;
}
.switcher-dropdown {
  position: absolute;
  top: 100%;
  left: 0;
  margin-top: 4px;
  background: var(--card-bg, #fff);
  border: 1px solid var(--border-color, #dee2e6);
  border-radius: 4px;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
  width: 260px;
  z-index: 1000;
  display: flex;
  flex-direction: column;
}
.switcher-search-box {
  padding: 8px;
  border-bottom: 1px solid var(--border-color, #dee2e6);
}
.switcher-list {
  max-height: 250px;
  overflow-y: auto;
}
.switcher-item {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 8px 12px;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
  border-bottom: 1px solid var(--border-light, #f8f9fa);
  transition: background 0.15s;
}
.switcher-item:last-child {
  border-bottom: none;
}
.switcher-item:hover {
  background: var(--hover-bg, #f8f9fa);
}
.switcher-item-logo,
.switcher-item-logo-fallback {
  width: 24px;
  height: 24px;
  border-radius: 4px;
  margin-right: 10px;
  object-fit: cover;
  flex-shrink: 0;
}
.switcher-item-logo-fallback {
  background: var(--border-color, #e9ecef);
  color: var(--text-secondary, #495057);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: bold;
}
.switcher-item-name {
  font-size: 13px;
  color: var(--text-primary, #212529);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.switcher-empty {
  padding: 12px;
  font-size: 13px;
  color: var(--text-secondary);
  text-align: center;
}
.switcher-footer {
  padding: 8px;
  border-top: 1px solid var(--border-color, #dee2e6);
  text-align: center;
  background: var(--card-bg, #fff);
  border-bottom-left-radius: 4px;
  border-bottom-right-radius: 4px;
}
.switcher-footer-link {
  font-size: 12px;
  color: var(--primary, #0d6efd);
  text-decoration: none;
  font-weight: 500;
}
.switcher-footer-link:hover {
  text-decoration: underline;
}
.switcher-title {
  display: inline-flex;
  align-items: center;
}
.admin-school-switcher .caret {
  display: inline-block;
  width: 0;
  height: 0;
  margin-left: 6px;
  vertical-align: middle;
  border-top: 4px solid;
  border-right: 4px solid transparent;
  border-left: 4px solid transparent;
  transition: transform 0.2s;
}
.admin-school-switcher .caret.open {
  transform: rotate(180deg);
}

.so-demo-banner-btn {
  border: none;
  border-radius: 8px;
  padding: 0.45rem 0.8rem;
  font: inherit;
  cursor: pointer;
  font-size: 0.85rem;
  font-weight: 600;
}
.so-demo-banner-btn.primary {
  background: #1d4ed8;
  color: #fff;
}
.so-demo-banner-btn.ghost {
  background: #eef2ff;
  color: #1e3a8a;
}

/* ── SchoolCareBridge digital enrollment ──────────────────────────────────── */
.enrollment-modal {
  max-width: 680px;
  border: 1px solid #c8e5ed;
  border-radius: 22px;
  overflow: auto;
  box-shadow: 0 24px 80px rgba(17, 67, 91, 0.2);
}
.enrollment-modal-header {
  align-items: flex-start;
  background: linear-gradient(125deg, #f0fbff, #f3fbed);
  padding: 24px;
  border-bottom: 1px solid #cfe8e8;
}
.enrollment-brand {
  display: block;
  width: min(260px, 100%);
  height: 60px;
  object-fit: contain;
  object-position: left center;
  margin-bottom: 14px;
}
.enrollment-modal-header h2 {
  margin: 0;
  color: #174f70;
  font-size: 1.35rem;
}
.enrollment-modal-header p {
  margin: 8px 0 0;
  color: #496a7c;
  font-size: 0.88rem;
  line-height: 1.5;
}
.enrollment-modal .modal-body { padding: 24px; }
.enrollment-share-card {
  border-color: #cce5ec;
  background: #f8fcfd;
  padding: 18px;
  gap: 12px;
  border-radius: 16px;
}
.enrollment-share-card .intake-link-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  color: #174f70;
}
.enrollment-language-badge {
  color: #26694c;
  background: #e8f6e9;
  border-radius: 20px;
  padding: 5px 10px;
  font-size: 0.75rem;
  font-weight: 600;
}
.enrollment-language-note,
.enrollment-storage-note {
  margin: 0;
  color: #526d7c;
  font-size: 0.82rem;
  line-height: 1.5;
}
.enrollment-share-card .intake-link-input {
  min-width: 0;
  background: #fff;
  border-color: #d4e5eb;
  color: #274d64;
}
.enrollment-staff-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  border-top: 1px solid #dcebed;
  padding-top: 14px;
  color: #526d7c;
  font-size: 0.82rem;
}
.enrollment-modal .btn-primary { background: #007fb1; border-color: #007fb1; }
.enrollment-modal .intake-qr--standalone {
  margin-top: 0;
  border-color: #cce5ec;
  border-radius: 16px;
  background: #fff;
  padding: 20px 16px;
  gap: 14px;
}
.intake-qr-note {
  display: grid;
  gap: 4px;
  font-size: 0.82rem;
  color: #526d7c;
  text-align: center;
  line-height: 1.5;
}
.intake-qr-note strong { color: #174f70; font-size: 1rem; }
.enrollment-storage-note { margin-bottom: 14px; }
@media (max-width: 480px) {
  .enrollment-modal-header,
  .enrollment-modal .modal-body { padding: 18px; }
  .enrollment-brand { width: 200px; height: 46px; }
  .enrollment-share-card { padding: 14px; }
  .enrollment-share-card .intake-link-row { flex-wrap: wrap; }
  .enrollment-share-card .intake-link-input { flex-basis: 100%; }
}

/* ── Printable Forms modal ─────────────────────────────────────────────────── */
.printable-modal {
  max-width: 600px;
}
.printable-modal-notice {
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 8px;
  padding: 12px 16px;
  margin-bottom: 20px;
  font-size: 0.91rem;
  color: #78350f;
  line-height: 1.5;
}
.printable-qr-section {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}
.printable-qr-img-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
}
.printable-qr-img {
  width: 220px;
  height: 220px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  box-shadow: 0 2px 8px rgba(0,0,0,0.06);
}
.printable-qr-placeholder {
  width: 220px;
  height: 220px;
  border: 1px dashed #d1d5db;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.85rem;
  color: #9ca3af;
  background: #f9fafb;
}
.printable-qr-actions {
  display: flex;
  gap: 8px;
  justify-content: center;
  flex-wrap: wrap;
}
.btn-ghost {
  background: transparent;
  border: 1px solid transparent;
  color: #6b7280;
  cursor: pointer;
  font-size: 0.82rem;
  padding: 4px 10px;
  border-radius: 5px;
  transition: background 0.15s;
}
.btn-ghost:hover {
  background: #f3f4f6;
  color: #374151;
}
.printable-es-toggle {
  width: 100%;
  margin: 16px 0 0;
  padding: 14px 18px;
  border: 2px dashed #86efac;
  border-radius: 10px;
  background: #f0fdf4;
  color: #166534;
  font-size: 0.97rem;
  font-weight: 600;
  cursor: pointer;
  text-align: center;
  transition: background 0.15s, border-color 0.15s;
}
.printable-es-toggle:hover {
  background: #dcfce7;
  border-color: #4ade80;
}

/* ── Referral Packet Hub panel ─────────────────────────────────────────────── */
.printable-hub-panel {
  padding: 24px 0;
  max-width: 900px;
}
.printable-hub-notice {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  background: #fffbeb;
  border: 1px solid #fcd34d;
  border-radius: 8px;
  padding: 14px 18px;
  margin-bottom: 28px;
  font-size: 0.93rem;
  color: #78350f;
  line-height: 1.5;
}
.printable-hub-notice-icon {
  font-size: 1.4rem;
  line-height: 1;
  flex-shrink: 0;
  margin-top: 1px;
}
.printable-hub-inline-btn {
  background: none;
  border: none;
  padding: 0;
  cursor: pointer;
  color: #0f766e;
  font-weight: 600;
  font-size: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.printable-hub-inline-btn:hover {
  color: #134e4a;
}
.printable-hub-error {
  background: #fef2f2;
  border: 1px solid #fca5a5;
  border-radius: 6px;
  color: #991b1b;
  padding: 10px 14px;
  font-size: 0.9rem;
  margin-bottom: 18px;
}
.printable-hub-cards {
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
}
.printable-hub-card {
  flex: 1 1 320px;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 10px;
  overflow: hidden;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0,0,0,0.05);
}
.printable-hub-card-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 18px 12px;
  border-bottom: 1px solid var(--border, #e5e7eb);
  background: #f9fafb;
}
.printable-hub-card-title {
  font-weight: 600;
  font-size: 1rem;
  color: #111827;
}
.printable-hub-lang-badge {
  border-radius: 4px;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 2px 7px;
  letter-spacing: 0.04em;
  flex-shrink: 0;
}
.printable-hub-lang-en {
  background: #eef2ff;
  color: #3730a3;
}
.printable-hub-lang-es {
  background: #ecfdf5;
  color: #065f46;
}
.printable-hub-card-body {
  padding: 20px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.printable-hub-qr-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}
.printable-hub-qr {
  width: 160px;
  height: 160px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
}
.printable-hub-qr-placeholder {
  width: 160px;
  height: 160px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  background: #f3f4f6;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 0.82rem;
  color: #6b7280;
}
.printable-hub-qr-hint {
  font-size: 0.75rem;
  color: #6b7280;
  text-align: center;
  line-height: 1.4;
}
.printable-hub-actions {
  display: flex;
  gap: 10px;
  justify-content: center;
  flex-wrap: wrap;
}
.printable-hub-footer {
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid var(--border, #e5e7eb);
  font-size: 0.9rem;
  color: #6b7280;
}
</style>

<style scoped>
.sp-header-school-logo { width: 52px; height: 52px; object-fit: contain; flex-shrink: 0; }
.sp-mh4kidz-button { display: inline-flex; align-items: center; justify-content: center; background: white; border: 1px solid var(--border); border-radius: 10px; padding: 6px 10px; }
.sp-mh4kidz-button img { width: 76px; height: 32px; object-fit: contain; }
.school-event-date { display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 54px; padding: 8px; border-radius: 10px; background: var(--bg-alt); }
.school-event-date span { text-transform: uppercase; font-size: 11px; }
.school-event-date strong { font-size: 22px; line-height: 1.2; }
.school-event-main { flex: 1; min-width: 0; }
.school-event-row { gap: 14px; }
</style>
