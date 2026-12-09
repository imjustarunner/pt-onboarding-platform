<template>
  <BrandingProvider>
    <AccountSecurityNotice v-if="isAuthenticated && (hideGlobalNavForSchoolStaff || isImmersiveJoinRoute || route.meta?.familyCommandCenter)" class="security-fallback" />
    <FamilySharingNoticeHost v-if="isAuthenticated && user?.id && !isLoginEntry && !secureCommunicationRouteExcluded && !isPublicOfficeRoute" :user-id="user.id" :scope-key="secureCommentsScopeGeneration" :enabled="!(sessionLockStore.isLocked && !sessionLockStore.bootVerifying) && !sessionLockStore.warningActive" />
    <SecureSessionCommentsHost v-if="isAuthenticated && canUseSessionComments(user?.role) && user?.id && !isLoginEntry && !secureCommunicationRouteExcluded && !isPublicOfficeRoute && !route.meta?.publicMarketingHub && !route.meta?.fundthred" :user-id="user.id" :family="isFamilyPortalAccount" :scope-key="secureCommentsScopeGeneration" :enabled="!(sessionLockStore.isLocked && !sessionLockStore.bootVerifying) && !sessionLockStore.warningActive" />
    <InsuranceVerificationGate v-if="isAuthenticated && !sessionLockStore.isLocked && !sessionLockStore.warningActive" />
    <OfficeArrivalSplash v-if="isAuthenticated && !isFamilyPortalAccount && user?.id && !isLoginEntry && !(sessionLockStore.isLocked && !sessionLockStore.bootVerifying) && !sessionLockStore.warningActive && !isPublicOfficeRoute && !route.meta?.publicMarketingHub && !route.meta?.fundthred" :key="user.id" />
    <BillingFollowupSplash v-if="!appRemindersSnoozed && !route.meta?.auricwellPreview && canSeeMedicalBilling && isAuthenticated && user?.id && !isLoginEntry && !sessionLockStore.isLocked && !sessionLockStore.warningActive && !isPublicOfficeRoute && !route.meta?.publicMarketingHub && !route.meta?.fundthred" :key="`billing-followup-${user.id}`" />
    <SchoolContactPlanSplash
      v-if="isAuthenticated && !isFamilyPortalAccount && user?.id && !isLoginEntry && !isImmersiveJoinRoute && !isPublicOfficeRoute && !route.meta?.publicMarketingHub && !route.meta?.fundthred && !['AccountSecurity', 'OrganizationAccountSecurity'].includes(route.name)"
      :agency-id="agencyStore.currentAgency?.id"
      :user-id="user.id"
      :provider-name="[user.firstName || user.first_name, user.lastName || user.last_name].filter(Boolean).join(' ')"
      :messages-path="orgTo('/messages')"
      :locked="sessionLockStore.isLocked || sessionLockStore.warningActive"
      @logout="handleLogout"
    />
    <router-view v-if="route.meta?.familyCommandCenter" />
    <div v-else class="preview-root" :data-preview-viewport="effectivePreviewViewport">
      <div id="app" :inert="!applicantInterviewMode && !isLoginEntry && (sessionLockStore.isLocked || sessionLockStore.warningActive)" :aria-hidden="!applicantInterviewMode && !isLoginEntry && (sessionLockStore.isLocked || sessionLockStore.warningActive) ? 'true' : undefined" :class="{ 'conversa-app': isAuthenticated, 'is-native': isNative, 'is-platform-hq': isPlatformHqShell, 'is-clinical-workspace': clinicalWorkspaceActive, 'nlu-tutoring-ui': nluTutoringUi }">
      <div v-if="pageLoading && !isPayrollRoute && !isScheduleRoute && !isClientWorkspaceRoute && !isDashboardRoute && !isLearningRoute && !applicantInterviewMode && !isLoginEntry && !isPublicOfficeRoute && !route.meta?.publicMarketingHub" class="agency-loading-overlay" aria-label="Loading">
        <div class="agency-loading-card">
          <div class="agency-loading-logo"><BrandingLogo :logoUrl="loaderLogoUrl" size="xlarge" class="loader-logo" /></div>
          <div class="agency-loading-text">{{ loadingText }}</div>
        </div>
      </div>
      <nav v-if="isAuthenticated && !hideGlobalNavForSchoolStaff && !isImmersiveJoinRoute" class="navbar" :class="{ 'navbar--platform': isPlatformContext }">
        <div class="container">
          <div class="nav-content">
            <button class="mobile-menu-toggle" @click="mobileMenuOpen = !mobileMenuOpen" aria-label="Toggle menu">
              <span class="hamburger-line" :class="{ active: mobileMenuOpen }"></span>
              <span class="hamburger-line" :class="{ active: mobileMenuOpen }"></span>
              <span class="hamburger-line" :class="{ active: mobileMenuOpen }"></span>
            </button>
            <div class="nav-brand">
              <div class="brand-switcher" @click.stop>
                <button class="brand-trigger" @click="toggleBrandMenu" :title="`Switch Tenant (${currentBrandLabel})`">
                  <BrandingLogo :logoUrl="navBarLogoUrl" size="medium" class="nav-logo" />
                  <span v-if="canOpenBrandMenu" class="brand-caret">▾</span>
                </button>

                <div v-if="brandMenuOpen && canOpenBrandMenu" class="brand-menu">
                  <div class="brand-menu-title">Switch Tenant</div>

                  <button
                    v-if="brandingStore.isSuperAdmin"
                    class="brand-option"
                    :class="{ active: !agencyStore.currentAgency }"
                    @click="selectPlatformBrand"
                  >
                    Platform
                  </button>

                  <div class="brand-menu-section">Tenants</div>
                  <button
                    v-for="a in brandAgencies"
                    :key="a.id"
                    class="brand-option"
                    :class="{ active: agencyStore.currentAgency?.id === a.id }"
                    @click="selectAgencyBrand(a)"
                  >
                    {{ a.name }}
                  </button>

                  <template v-if="canUseDemoViewSwitch">
                    <div class="brand-menu-section">Demo View</div>
                    <button
                      v-for="opt in demoRoleOptions"
                      :key="opt.role"
                      class="brand-option"
                      :class="{ active: activeDemoRole === opt.role }"
                      :disabled="demoSwitchInFlight"
                      @click="switchDemoView(opt.role)"
                    >
                      {{ demoSwitchInFlight && activeDemoRole !== opt.role ? 'Switching...' : opt.label }}
                    </button>
                  </template>
                </div>
              </div>
              <h1 v-if="navTitleText" class="nav-title">{{ navTitleText }}</h1>
              <span v-if="isSummitStatsChallengeChrome" class="sstc-nav-brand-label">{{ summitTeamBrandLabel }}</span>
              <IndirectTimeClockChip class="itc-chip--brand" />
            </div>
            <div v-if="showSstcSurfaceSwitcher" class="nav-surface-switcher">
              <label class="nav-surface-switcher-label" for="sstc-surface-select">View</label>
              <select
                id="sstc-surface-select"
                class="nav-surface-switcher-select"
                :value="sstcSurfaceSelectValue"
                title="Switch between employer portal and Summit clubs"
                @change="onSstcSurfaceSelect($event)"
              >
                <option value="summit">Summit / My clubs</option>
                <option value="work">Employer dashboard</option>
              </select>
            </div>
            <div
              ref="navLinksWrapperEl"
              class="nav-links-wrapper"
              :class="{
                'nav-menus-open': navDropdownOpen,
                'nav-links-scrollable': navLinksCanScroll,
                'nav-links-fade-start': navLinksFadeStart,
                'nav-links-fade-end': navLinksFadeEnd
              }"
              :title="navLinksCanScroll ? 'Scroll sideways to see more menu items' : undefined"
            >
              <div class="nav-links">
              <AccountSecurityNotice v-if="isAuthenticated" />
              <!--
                Desktop word links / dropdowns: admin · super_admin · support only.
                Everyone else uses the hamburger (sandwich) sidebar for these items.
                My Dashboard + everything after the word-nav block stay in the top bar for all roles.
              -->
              <template v-if="showDesktopHeaderWordNav">
              <!-- SSTC Summit: primary nav order (matches mobile sidebar) -->
              <template v-if="isSummitStatsChallengeChrome && isAuthenticated && isSscClubManager">
                <router-link :to="mySettingsNavTo" @click="closeMobileMenu">My Settings</router-link>
                <router-link :to="myAccountNavTo" @click="closeMobileMenu">My Account</router-link>
                <router-link :to="myDashboardTo" @click="(e) => { onMyDashboardClick(e); closeMobileMenu(); }">
                  Manager Dashboard
                </router-link>
                <template v-if="myClubPublicNav">
                  <router-link
                    v-if="!myClubPublicNav.isDropdown"
                    :to="myClubPublicNav.to"
                    @click="closeMobileMenu"
                  >{{ myClubPublicNav.label }}</router-link>
                  <div
                    v-else
                    class="nav-dropdown"
                    @click.stop
                    @mouseenter="onNavMenuEnter('myClubs')"
                    @mouseleave="onNavMenuLeave('myClubs')"
                  >
                    <button
                      type="button"
                      class="nav-dropdown-trigger"
                      title="My Clubs"
                      :aria-expanded="myClubsMenuOpen ? 'true' : 'false'"
                      @click.stop="myClubsMenuOpen = !myClubsMenuOpen"
                    >
                      <span class="nav-dropdown-label">{{ myClubPublicNav.label }}</span> <span class="brand-caret">▾</span>
                    </button>
                    <div v-if="myClubsMenuOpen" class="nav-dropdown-menu">
                      <router-link
                        v-for="club in sstcMyClubsList"
                        :key="`mc-${club.id}`"
                        :to="club.to"
                        @click.stop="closeMyClubsMenu"
                      >{{ club.name }}</router-link>
                    </div>
                  </div>
                </template>
                <template v-if="sstcActiveSeasonNav">
                  <div v-if="!sstcActiveSeasonNav.isDropdown" class="nav-season-group">
                    <router-link
                      :to="sstcActiveSeasonNav.to"
                      class="nav-active-season-link"
                      @click="closeMobileMenu"
                    >{{ sstcActiveSeasonNav.label }}</router-link>
                    <router-link
                      v-if="sstcActiveSeasonList[0]?.teamTo"
                      :to="sstcActiveSeasonList[0].teamTo"
                      class="nav-team-sub-link"
                      @click="closeMobileMenu"
                    >↳ {{ sstcActiveSeasonList[0].myTeamName }}</router-link>
                  </div>
                  <div
                    v-else
                    class="nav-dropdown nav-active-season-dropdown"
                    @click.stop
                    @mouseenter="onNavMenuEnter('activeSeasons')"
                    @mouseleave="onNavMenuLeave('activeSeasons')"
                  >
                    <button
                      type="button"
                      class="nav-dropdown-trigger nav-active-season-link"
                      title="Active Seasons"
                      :aria-expanded="activeSeasonsMenuOpen ? 'true' : 'false'"
                      @click.stop="activeSeasonsMenuOpen = !activeSeasonsMenuOpen"
                    >
                      <span class="nav-dropdown-label">{{ sstcActiveSeasonNav.label }}</span> <span class="brand-caret">▾</span>
                    </button>
                    <div v-if="activeSeasonsMenuOpen" class="nav-dropdown-menu">
                      <template v-for="s in sstcActiveSeasonList" :key="`as-mgr-${s.id}`">
                        <router-link :to="s.to" @click.stop="closeActiveSeasonsMenu">
                          <span class="active-season-club">{{ s.clubName }}</span>
                          <span class="active-season-name">{{ s.name }}</span>
                        </router-link>
                        <router-link
                          v-if="s.teamTo"
                          :to="s.teamTo"
                          class="nav-team-dropdown-sub"
                          @click.stop="closeActiveSeasonsMenu"
                        >↳ {{ s.myTeamName }}</router-link>
                      </template>
                    </div>
                  </div>
                </template>
                <div
                  class="nav-dropdown"
                  @click.stop
                  @mouseenter="onNavMenuEnter('clubManagement')"
                  @mouseleave="onNavMenuLeave('clubManagement')"
                >
                  <button
                    type="button"
                    class="nav-dropdown-trigger"
                    title="Club Management"
                    :aria-expanded="clubManagementMenuOpen ? 'true' : 'false'"
                    @click.stop="clubManagementMenuOpen = !clubManagementMenuOpen"
                  >
                    <span class="nav-dropdown-label">Club Management</span> <span class="brand-caret">▾</span>
                  </button>
                  <div v-if="clubManagementMenuOpen" class="nav-dropdown-menu">
                    <router-link :to="orgTo('/club/seasons')" @click.stop="closeClubManagementMenu">Season Management</router-link>
                    <router-link :to="orgTo('/admin/users')" @click.stop="closeClubManagementMenu">Members</router-link>
                    <router-link :to="orgTo('/admin/surveys')" @click.stop="closeClubManagementMenu">Surveys</router-link>
                    <router-link :to="orgTo('/admin/company-events')" @click.stop="closeClubManagementMenu">Club Events</router-link>
                    <router-link :to="orgTo('/club/settings')" @click.stop="closeClubManagementMenu">Club Settings</router-link>
                  </div>
                </div>
                <router-link :to="notificationsNavTo" @click="closeMobileMenu">Notifications</router-link>
                <router-link
                  v-if="showSscMessagesLink"
                  :to="orgTo('/messages')"
                  @click="closeMobileMenu"
                ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
                <router-link :to="orgTo('/clubs')" @click="closeMobileMenu">Browse Clubs</router-link>
              </template>
              <template v-else-if="isSummitStatsChallengeChrome && isAuthenticated">
                <router-link :to="mySettingsNavTo" @click="closeMobileMenu">My Settings</router-link>
                <router-link :to="myAccountNavTo" @click="closeMobileMenu">My Account</router-link>
                <template v-if="sstcMemberMyClubNav">
                  <router-link
                    v-if="!sstcMemberMyClubNav.isDropdown"
                    :to="sstcMemberMyClubNav.to"
                    @click="closeMobileMenu"
                  >{{ sstcMemberMyClubNav.label }}</router-link>
                  <div
                    v-else
                    class="nav-dropdown"
                    @click.stop
                    @mouseenter="onNavMenuEnter('myClubs')"
                    @mouseleave="onNavMenuLeave('myClubs')"
                  >
                    <button
                      type="button"
                      class="nav-dropdown-trigger"
                      title="My Clubs"
                      :aria-expanded="myClubsMenuOpen ? 'true' : 'false'"
                      @click.stop="myClubsMenuOpen = !myClubsMenuOpen"
                    >
                      <span class="nav-dropdown-label">{{ sstcMemberMyClubNav.label }}</span> <span class="brand-caret">▾</span>
                    </button>
                    <div v-if="myClubsMenuOpen" class="nav-dropdown-menu">
                      <router-link
                        v-for="club in sstcMyClubsList"
                        :key="`mc-mem-${club.id}`"
                        :to="club.to"
                        @click.stop="closeMyClubsMenu"
                      >{{ club.name }}</router-link>
                    </div>
                  </div>
                </template>
                <template v-if="sstcActiveSeasonNav">
                  <div v-if="!sstcActiveSeasonNav.isDropdown" class="nav-season-group">
                    <router-link
                      :to="sstcActiveSeasonNav.to"
                      class="nav-active-season-link"
                      @click="closeMobileMenu"
                    >{{ sstcActiveSeasonNav.label }}</router-link>
                    <router-link
                      v-if="sstcActiveSeasonList[0]?.teamTo"
                      :to="sstcActiveSeasonList[0].teamTo"
                      class="nav-team-sub-link"
                      @click="closeMobileMenu"
                    >↳ {{ sstcActiveSeasonList[0].myTeamName }}</router-link>
                  </div>
                  <div
                    v-else
                    class="nav-dropdown nav-active-season-dropdown"
                    @click.stop
                    @mouseenter="onNavMenuEnter('activeSeasons')"
                    @mouseleave="onNavMenuLeave('activeSeasons')"
                  >
                    <button
                      type="button"
                      class="nav-dropdown-trigger nav-active-season-link"
                      title="Active Seasons"
                      :aria-expanded="activeSeasonsMenuOpen ? 'true' : 'false'"
                      @click.stop="activeSeasonsMenuOpen = !activeSeasonsMenuOpen"
                    >
                      <span class="nav-dropdown-label">{{ sstcActiveSeasonNav.label }}</span> <span class="brand-caret">▾</span>
                    </button>
                    <div v-if="activeSeasonsMenuOpen" class="nav-dropdown-menu">
                      <template v-for="s in sstcActiveSeasonList" :key="`as-mem-${s.id}`">
                        <router-link :to="s.to" @click.stop="closeActiveSeasonsMenu">
                          <span class="active-season-club">{{ s.clubName }}</span>
                          <span class="active-season-name">{{ s.name }}</span>
                        </router-link>
                        <router-link
                          v-if="s.teamTo"
                          :to="s.teamTo"
                          class="nav-team-dropdown-sub"
                          @click.stop="closeActiveSeasonsMenu"
                        >↳ {{ s.myTeamName }}</router-link>
                      </template>
                    </div>
                  </div>
                </template>
                <router-link
                  v-if="sstcMemberShowClubEvents"
                  :to="orgTo('/admin/company-events')"
                  @click="closeMobileMenu"
                >Club Events</router-link>
                <router-link :to="notificationsNavTo" @click="closeMobileMenu">Notifications</router-link>
                <router-link
                  v-if="showSscMessagesLink"
                  :to="orgTo('/messages')"
                  @click="closeMobileMenu"
                ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
                <router-link :to="orgTo('/clubs')" @click="closeMobileMenu">Browse Clubs</router-link>
              </template>
              <template v-else>
              <DashboardNavMenu v-if="!isSscClubManager && isPrivilegedPortalUser" :to="myDashboardTo" :items="dashboardMobileNavItems" :context-key="dashboardMenuContextKey"
                @select="onDashboardDesktopSectionClick" @open-dashboard="closeMobileMenu" />
              <router-link v-else :to="myDashboardTo" @click="(e) => { onMyDashboardClick(e); closeMobileMenu(); }">
                {{ isSscClubManager ? 'Manager Dashboard' : 'Dashboard' }}
              </router-link>
              <router-link
                v-if="isSummitStatsChallengeChrome"
                :to="orgTo('/clubs')"
                @click="closeMobileMenu"
              >
                Browse Clubs
              </router-link>
              <!-- Minimal top-nav for non-admin users with limited access -->
              <router-link
                v-if="canSeeApplicantsTopNavLink"
                :to="orgTo('/admin/hiring/applicants')"
                @click="closeMobileMenu"
              >
                Applications
              </router-link>
              <router-link
                v-if="canSeePayrollTopNavLink"
                :to="orgTo('/admin/payroll')"
                @click="closeMobileMenu"
              >
                Payroll
              </router-link>
              <router-link
                v-if="canSeeCredentialingTopNavLink"
                :to="orgTo('/admin/credentialing')"
                @click="closeMobileMenu"
              >
                Credentialing
              </router-link>
              <router-link
                v-if="canSeeSkillBuildersAvailabilityTopNav"
                :to="orgTo('/admin/skill-builders-availability')"
                @click="closeMobileMenu"
              >
                Event availability
              </router-link>
              <router-link
                v-if="showSscMessagesLink"
                :to="orgTo('/messages')"
                @click="closeMobileMenu"
              >
                <img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages
              </router-link>
              </template>
              <button
                v-if="canShowAdminDashboardIcon"
                type="button"
                class="nav-icon-btn"
                :title="adminDashboardIconTitle"
                aria-label="Admin dashboard"
                @click="onAdminDashboardIconClick"
              >
                <img v-if="adminDashboardIconUrl" :src="adminDashboardIconUrl" alt="" class="nav-icon-img" />
                <span v-else aria-hidden="true">🏢</span>
              </button>
              <!-- Portal navigation (admins must see this even if ACTIVE_EMPLOYEE) -->
              <template v-if="canSeePortalNav && canSeeFullPortalNav">

                <router-link
                  v-if="showOnDemandLink && !isSscSstcTenant"
                  :to="orgTo('/my-learning')"
                >My Learning</router-link>

                <div
                  v-if="!isSscSstcTenant"
                  class="nav-dropdown"
                  @click.stop
                  @mouseenter="onNavMenuEnter('directory')"
                  @mouseleave="onNavMenuLeave('directory')"
                >
                  <button
                    type="button"
                    class="nav-dropdown-trigger"
                    title="Directory"
                    :aria-expanded="directoryMenuOpen ? 'true' : 'false'"
                    @click.stop="toggleDirectoryMenu"
                  >
                    <span class="nav-dropdown-label">Directory</span>
                    <span
                      v-if="directoryBadgeCount > 0"
                      class="nav-badge nav-badge-pulse"
                      :title="directoryBadgeTitle"
                    >
                      {{ formatNavBadgeCount(directoryBadgeCount) }}
                    </span>
                    <span class="brand-caret">▾</span>
                  </button>
                  <div v-if="directoryMenuOpen" class="nav-dropdown-menu nav-dropdown-menu-wide">
                    <button v-if="isSuperAdminUser" type="button" class="nav-dropdown-trigger" @click="selectPlatformBrand">
                      Superadmin Dashboard
                    </button>
                    <div
                      v-if="canSeeEventsProgramsNavGroup && !isAffiliationContext"
                      class="nav-dropdown-group nav-dropdown-group-collapsible nav-dropdown-group-flyout"
                      @mouseenter="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout('events')"
                      @mouseleave="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout(null)"
                    >
                      <button
                        type="button"
                        class="nav-dropdown-group-trigger"
                        :aria-expanded="directorySkillBuildersNavExpanded ? 'true' : 'false'"
                        @click.stop="setDirectoryFlyout(directorySkillBuildersNavExpanded ? null : 'events')"
                      >
                        <span>Events &amp; programs</span>
                        <span
                          v-if="eventPortalRegistrantBadgeCount > 0"
                          class="nav-badge nav-badge-pulse"
                          :title="`${eventPortalRegistrantBadgeCount} event registration workflow item(s)`"
                        >{{ eventPortalRegistrantBadgeCount }}</span>
                        <span class="nav-dropdown-group-caret" :class="{ open: directorySkillBuildersNavExpanded }" aria-hidden="true">▸</span>
                      </button>
                      <div v-show="directorySkillBuildersNavExpanded" class="nav-dropdown-group-items">
                        <router-link
                          v-if="canSeeSchoolSkillBuildersProgramCoordinatorNav"
                          :to="orgTo('/admin/skill-builders-availability')"
                        >Event availability</router-link>
                        <router-link
                          v-if="canOpenSkillBuildersProgramsFromNav"
                          :to="skillBuildersProgramsDashboardTo"
                        >Programs &amp; events</router-link>
                        <router-link
                          v-if="canSeeSchoolSkillBuildersProgramCoordinatorNav"
                          :to="orgTo('/admin/skill-builders-client-management')"
                        >Client management</router-link>
                        <router-link
                          v-if="showBookClubPortalLink && isAdmin"
                          :to="orgTo('/admin/book-club')"
                        >Book Club</router-link>
                        <router-link
                          v-if="canSeeSkillBuildersMyAvailabilityNav"
                          :to="orgTo('/admin/skill-builders-my-availability')"
                        >Availability</router-link>
                        <template v-if="canSeeProgramWorkspacesTopNav && programWorkspaceOrgs.length">
                          <div class="nav-dropdown-group-label">Program workspaces</div>
                          <router-link
                            v-for="org in programWorkspaceOrgs"
                            :key="`pws-dir-${org.id}`"
                            :to="programWorkspaceHref(org)"
                            @click="closeAllNavMenus"
                          >{{ org.name }}</router-link>
                        </template>
                        <template v-if="canSeeEventPortalsTopNav && eventPortalsForNav.length">
                          <div class="nav-dropdown-group-label">Event portals</div>
                          <router-link
                            v-for="ev in eventPortalsForNav"
                            :key="`ep-dir-${ev.id}`"
                            :to="eventPortalHref(ev)"
                            @click="closeAllNavMenus"
                          >
                            {{ ev.title || `Event ${ev.id}` }}
                            <span
                              v-if="eventPortalRegistrantCount(ev) > 0"
                              class="nav-badge nav-badge-pulse"
                              :title="`${eventPortalRegistrantCount(ev)} registration workflow item(s)`"
                            >
                              {{ eventPortalRegistrantCount(ev) }}
                            </span>
                          </router-link>
                        </template>
                      </div>
                    </div>
                    <div
                      v-if="!isSscSstcTenant"
                      class="nav-dropdown-group nav-dropdown-group-collapsible nav-dropdown-group-flyout"
                      @mouseenter="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout('public')"
                      @mouseleave="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout(null)"
                    >
                      <button
                        type="button"
                        class="nav-dropdown-group-trigger"
                        :aria-expanded="directoryPublicLinksNavExpanded ? 'true' : 'false'"
                        @click.stop="toggleDirectoryPublicLinksNav"
                      >
                        <span>Public links</span>
                        <span class="nav-dropdown-group-caret" :class="{ open: directoryPublicLinksNavExpanded }" aria-hidden="true">▸</span>
                      </button>
                      <div v-show="directoryPublicLinksNavExpanded" class="nav-dropdown-group-items directory-public-links-items">
                        <div v-if="directoryPublicLinksLoading" class="nav-dropdown-muted">Loading…</div>
                        <template v-else>
                          <div v-if="directoryPublicLinksError" class="nav-dropdown-error">{{ directoryPublicLinksError }}</div>
                          <template v-else>
                            <template v-if="directoryPublicLinksData.intakeLinks.length">
                              <div class="nav-dropdown-group-label">Digital forms</div>
                              <a
                                v-for="row in directoryPublicLinksData.intakeLinks"
                                :key="'intake-' + row.id"
                                class="nav-dropdown-external-link"
                                :href="buildFormUrl(row.publicKey, row.formType)"
                                target="_blank"
                                rel="noopener noreferrer"
                                @click.stop
                              >
                                {{ row.title }}
                                <span class="nav-dropdown-external-hint">{{ intakeFormDirectoryLabel(row.formType) }}</span>
                              </a>
                            </template>
                            <template v-if="directoryPublicLinksData.marketingHubs.length">
                              <div class="nav-dropdown-group-label">Websites</div>
                              <template v-for="hub in directoryPublicLinksData.marketingHubs" :key="'hub-' + hub.slug">
                                <a class="nav-dropdown-external-link" :href="marketingHubPublicUrl(hub.slug)" target="_blank" rel="noopener noreferrer" @click.stop>{{ hub.title }}</a>
                                <router-link v-if="user?.role === 'super_admin'" class="nav-dropdown-external-link" :to="marketingEditorPath(hub.slug)" @click.stop>Edit {{ hub.title }}</router-link>
                              </template>
                            </template>
                            <template v-if="directoryPublicLinksData.publicEventPages.length">
                              <div class="nav-dropdown-group-label">Event pages</div>
                              <a
                                v-for="row in directoryPublicLinksData.publicEventPages"
                                :key="'events-page-' + row.url"
                                class="nav-dropdown-external-link"
                                :href="row.url"
                                target="_blank"
                                rel="noopener noreferrer"
                                @click.stop
                              >
                                {{ row.label }}
                              </a>
                            </template>
                            <template v-if="directoryPublicLinksData.providerFinder">
                              <div class="nav-dropdown-group-label">Provider availability</div>
                              <a
                                class="nav-dropdown-external-link"
                                :href="directoryPublicLinksData.providerFinder.url"
                                target="_blank"
                                rel="noopener noreferrer"
                                @click.stop
                              >
                                {{ directoryPublicLinksData.providerFinder.label }}
                              </a>
                            </template>
                            <div
                              v-if="!hasDirectoryPublicLinkRows && !directoryPublicLinksError"
                              class="nav-dropdown-muted"
                            >
                              No active public links for your access.
                            </div>
                          </template>
                          <router-link
                            v-if="canSeeDigitalFormsNav"
                            :to="orgTo('/admin/digital-forms')"
                            @click.stop
                          >Manage digital forms</router-link>
                          <router-link
                            v-if="String(user?.role || '').toLowerCase() === 'super_admin'"
                            :to="orgTo('/admin/public-marketing-pages')"
                            @click.stop
                          >
                            Manage public pages
                          </router-link>
                        </template>
                      </div>
                    </div>
                    <div
                      v-if="showAffiliationsNav"
                      class="nav-dropdown-group nav-dropdown-group-collapsible nav-dropdown-group-flyout affiliations-nav"
                      @mouseenter="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout('affiliations')"
                      @mouseleave="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout(null)"
                    >
                      <button
                        type="button"
                        class="nav-dropdown-group-trigger"
                        :aria-expanded="directoryAffiliationsNavExpanded ? 'true' : 'false'"
                        @click.stop="setDirectoryFlyout(directoryAffiliationsNavExpanded ? null : 'affiliations')"
                      >
                        <span>Affiliations</span>
                        <span class="nav-dropdown-group-caret" :class="{ open: directoryAffiliationsNavExpanded }" aria-hidden="true">▸</span>
                      </button>
                      <div v-show="directoryAffiliationsNavExpanded" class="nav-dropdown-group-items">
                        <button
                          v-for="row in affiliationPortalLinks"
                          :key="`dir-aff-${row.id}`"
                          type="button"
                          class="nav-dropdown-button-link affiliations-nav-link"
                          @click="openAffiliationPortalLink(row)"
                        >
                          <span class="affiliations-nav-name">{{ row.name }}</span>
                          <span class="affiliations-nav-type">{{ row.typeLabel }}</span>
                        </button>
                      </div>
                    </div>
                    <div
                      class="nav-dropdown-sep"
                      v-if="canSeeProgramOverviewNav || canSeeClientsNavGroup || canSeeReferralDirectoryNavLink || canSeeProviderBookingNav"
                    />
                    <div class="directory-bottom-links">
                      <router-link :to="orgTo('/library')" v-if="canSeeLibraryNav" @click="closeAllNavMenus">Tools and Resources</router-link>
                      <router-link :to="orgTo('/admin/schools/overview?orgType=program')" v-if="canSeeProgramOverviewNav" @click="closeAllNavMenus">Program Overview</router-link>
                      <router-link :to="orgTo('/admin/find-providers')" v-if="canSeeProviderBookingNav" @click="closeAllNavMenus">Provider Booking Interface</router-link>
                      <router-link :to="orgTo('/admin/users')" v-if="user?.role !== 'support' && (isAdmin || isSupervisor(user) || user?.role === 'clinical_practice_assistant')" @click="closeAllNavMenus">{{ isSscSstcTenant ? 'Members' : 'Users' }}</router-link>
                      <router-link :to="orgTo('/admin/guardians')" v-if="isAdmin && !isAffiliationContext" @click="closeAllNavMenus">Guardians</router-link>
                      <div
                        v-if="canSeeClientsNavGroup"
                        class="nav-dropdown-group nav-dropdown-group-collapsible nav-dropdown-group-flyout directory-clients-flyout"
                        @mouseenter="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout('clients')"
                        @mouseleave="userPreferencesStore.navHoverMenusEnabled !== false && setDirectoryFlyout(null)"
                      >
                        <div class="nav-dropdown-group-trigger nav-dropdown-group-trigger-split directory-clients-trigger">
                          <router-link
                            v-if="canSeeClientsManagementNav"
                            :to="orgTo('/admin/clients')"
                            class="nav-dropdown-group-link"
                            @click="closeAllNavMenus"
                          >Clients</router-link>
                          <span v-else class="nav-dropdown-group-link nav-dropdown-group-link-static">Clients</span>
                          <button
                            type="button"
                            class="nav-dropdown-group-caret-btn"
                            :aria-expanded="directoryClientsNavExpanded ? 'true' : 'false'"
                            aria-label="Show client links"
                            @click.stop="setDirectoryFlyout(directoryClientsNavExpanded ? null : 'clients')"
                          >
                            <span class="nav-dropdown-group-caret" :class="{ open: directoryClientsNavExpanded }" aria-hidden="true">▸</span>
                          </button>
                        </div>
                        <div v-show="directoryClientsNavExpanded" class="nav-dropdown-group-items">
                          <router-link
                            v-if="canSeeOfficeClientManagementNav"
                            :to="orgTo('/admin/office-hub')"
                            @click="closeAllNavMenus"
                          >Office Hub</router-link>
                          <router-link
                            v-if="canSeeOfficeClientManagementNav"
                            :to="orgTo('/admin/office-clients')"
                            @click="closeAllNavMenus"
                          >Office Clients</router-link>
                          <router-link
                            v-if="canSeeClientsManagementNav"
                            :to="orgTo('/admin/clients')"
                            @click="closeAllNavMenus"
                          >Client Management</router-link>
                          <router-link
                            v-if="canSeeClientExchangeNavLink"
                            :to="orgTo('/client-exchange')"
                            @click="closeAllNavMenus"
                          >Client Exchange</router-link>
                        </div>
                      </div>
                      <router-link :to="orgTo('/admin/referral-directory')" v-if="canSeeReferralDirectoryNavLink" @click="closeAllNavMenus">Referral Directory</router-link>
                    </div>
                  </div>
                </div>

                <div
                  class="nav-dropdown"
                  @click.stop
                  @mouseenter="onNavMenuEnter('management')"
                  @mouseleave="onNavMenuLeave('management')"
                >
                  <button
                    type="button"
                    class="nav-dropdown-trigger"
                    title="Management"
                    :aria-expanded="managementMenuOpen ? 'true' : 'false'"
                    @click.stop="toggleManagementMenu"
                  >
                    <span class="nav-dropdown-label">Management</span>
                    <span
                      v-if="managementHubsPendingCount > 0"
                      class="nav-badge nav-badge-pulse"
                      :title="managementHubsPendingTitle"
                    >
                      {{ formatNavBadgeCount(managementHubsPendingCount) }}
                    </span>
                    <span class="brand-caret">▾</span>
                  </button>
                  <div v-if="managementMenuOpen" class="nav-dropdown-menu nav-dropdown-menu-wide">
                    <router-link :to="adminDashboardNavTo" v-if="isTrueAdmin" >Admin Dashboard</router-link>
                    <router-link
                      :to="operationsDashboardTo"
                      v-if="showOperationsDashboardLink"
                    >Operations Dashboard</router-link>
                    <div
                      class="nav-dropdown-sep"
                      v-if="showManagementDashboardLinks && showManagementHubLinks"
                    />
                    <router-link
                      v-if="canSeeWorkforceOperationsNav"
                      :to="orgTo('/workforce-operations')"
                      @click="closeAllNavMenus"
                    >
                      <span class="product-nav-label"><img v-if="navBrandLogoUrl" :src="navBrandLogoUrl" alt="" />Workforce Operations</span>
                      <span
                        v-if="workforceOperationsPendingCount > 0"
                        class="nav-badge nav-badge-pulse"
                        :title="workforceOperationsPendingTitle"
                      >
                        {{ formatNavBadgeCount(workforceOperationsPendingCount) }}
                      </span>
                    </router-link>
                    <router-link v-if="canSeeAuricWellManagementNav" :to="auricwellManagementTo" @click="closeAllNavMenus"><span class="product-nav-label"><img src="/auricwell/mark.svg" alt=""/>AuricWell</span></router-link>
                    <router-link v-if="canSeeFinanceOperationsNav" :to="orgTo('/finance-operations')" @click="closeAllNavMenus"><span class="product-nav-label"><img src="/assets/fundthred/icon.svg" alt=""/>FundThred</span></router-link>
                    <router-link
                      v-if="canSeePeopleOperationsNav"
                      :to="orgTo('/people-operations')"
                      @click="closeAllNavMenus"
                    >
                      <span class="product-nav-label"><img src="/assets/plotline/icon.svg" alt=""/>PlotLine People Operations</span>
                      <span
                        v-if="peopleOperationsPendingCount > 0"
                        class="nav-badge nav-badge-pulse"
                        :title="peopleOperationsPendingTitle"
                      >
                        {{ formatNavBadgeCount(peopleOperationsPendingCount) }}
                      </span>
                    </router-link>
                    <router-link
                      v-if="canSeeSchoolPortalsNav || canSeeSchoolClientsNav"
                      :to="orgTo('/school-operations')"
                      class="school-mgmt-trigger"
                      :class="{ 'school-mgmt-flash': schoolMgmtFlashActive }"
                      @click="closeAllNavMenus"
                    >
                      <span class="school-mgmt-label product-nav-label"><img src="/assets/schoolcarebridge/icon.png" alt=""/>School Care Bridge</span>
                      <span
                        v-if="schoolOperationsPendingCount > 0"
                        class="nav-badge nav-badge-pulse"
                        :title="schoolOperationsPendingTitle"
                      >
                        {{ formatNavBadgeCount(schoolOperationsPendingCount) }}
                      </span>
                    </router-link>
                    <div
                      class="nav-dropdown-sep"
                      v-if="showManagementBillingLinks && showManagementContentAboveBilling"
                    />
                    <router-link :to="orgTo('/admin/diagnosis-review')" v-if="clinicalWorkspaceActive && canOpenDiagnosisReview" @click="closeAllNavMenus">Diagnosis Review</router-link>
                    <router-link :to="orgTo('/admin/medical-billing')" v-if="canSeeMedicalBilling" @click="closeAllNavMenus">Billing &amp; Claims</router-link>
                    <router-link :to="orgTo('/admin/learning-billing')" v-if="canSeePayrollManagement && learningBillingNavEnabled" >Learning Billing</router-link>
                    <router-link :to="orgTo('/admin/budget-management')" v-if="canSeeBudgetManagement" >Budget Management</router-link>

                    <div
                      class="nav-dropdown-sep"
                      v-if="showManagementDigitalFormsLink && (showManagementContentAboveBilling || showManagementBillingLinks)"
                    />

                    <router-link
                      v-if="isSscSstcTenant && canSeeDigitalFormsNav"
                      :to="orgTo('/admin/digital-forms')"
                    >Digital forms</router-link>

                    <div
                      class="nav-dropdown-sep"
                      v-if="canSeeManagementSettingsNav && showManagementContentAboveSettings"
                    />

                    <router-link :to="settingsNavTo" v-if="canSeeManagementSettingsNav" >Settings</router-link>
                  </div>
                </div>

                <div
                  class="nav-dropdown"
                  v-if="showEngagementMenu"
                  @click.stop
                  @mouseenter="onNavMenuEnter('engagement')"
                  @mouseleave="onNavMenuLeave('engagement')"
                >
                  <button
                    type="button"
                    class="nav-dropdown-trigger"
                    title="Communications"
                    :aria-expanded="engagementMenuOpen ? 'true' : 'false'"
                    @click.stop="toggleEngagementMenu"
                  >
                    <span class="nav-dropdown-label">Communications</span>
                    <span
                      v-if="communicationsTotalAttentionCount > 0"
                      class="nav-badge nav-badge-pulse"
                      :title="`${communicationsTotalAttentionCount} item(s) need attention`"
                    >
                      {{ formatNavBadgeCount(communicationsTotalAttentionCount) }}
                    </span>
                    <span class="brand-caret">▾</span>
                  </button>
                  <div v-if="engagementMenuOpen" class="nav-dropdown-menu">
                    <router-link
                      v-if="canUseCommunicationsCenter"
                      :to="orgTo('/admin/communications')"
                    >
                      <span>Communications management</span>
                      <span
                        v-if="communicationsCenterAttentionCount > 0"
                        class="nav-badge nav-badge-pulse"
                        :title="`${communicationsUnreadMessagesCount} unread · ${communicationsSupportAttentionCount} tickets · ${communicationsQualityIssuesCount} quality · ${communicationsPendingCount} pending`"
                      >
                        {{ formatNavBadgeCount(communicationsCenterAttentionCount) }}
                      </span>
                    </router-link>
                    <router-link
                      v-if="canUseChats && !canUseCommunicationsCenter"
                      :to="orgTo('/messages')"
                    ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
                    <router-link
                      v-if="canUseAgencyCampaigns && !isSscSstcTenant"
                      :to="orgTo('/admin/communications/campaigns')"
                    >Campaigns</router-link>
                    <router-link
                      v-if="canUseCommunicationsCenter && !isSscSstcTenant"
                      :to="orgTo('/admin/contacts')"
                    >Contacts</router-link>
                    <router-link :to="notificationsNavTo" >
                      <span>Notifications</span>
                      <span
                        v-if="notificationsUnreadCount > 0"
                        class="nav-badge nav-badge-pulse"
                        :title="`${notificationsUnreadCount} unread notification(s)`"
                      >
                        {{ notificationsUnreadCount }}
                      </span>
                    </router-link>
                    <router-link
                      :to="ticketsNavLink"
                      v-if="!isAffiliationContext && !canUseCommunicationsCenter && canUseStandaloneTickets"
                    >
                      <span>Tickets</span>
                      <span
                        v-if="communicationsOpenTicketsCount > 0"
                        class="nav-badge nav-badge-pulse"
                        :title="`${communicationsOpenTicketsCount} open ticket(s)`"
                      >
                        {{ communicationsOpenTicketsCount }}
                      </span>
                    </router-link>
                    <router-link
                      v-if="canShowScheduleTopNav && !isSscSstcTenant"
                      :to="myScheduleNavLink"
                    >
                      <span>My Schedule</span>
                      <span
                        v-if="showBuildingsPendingBadge && buildingsPendingCount > 0"
                        class="nav-badge"
                        :title="availabilityPendingTitle"
                      >
                        {{ buildingsPendingCount }}
                      </span>
                    </router-link>
                    <router-link v-if="user?.role === 'supervisor'" :to="orgTo('/supervisor/availability-lab')" >
                      Find Providers
                    </router-link>
                  </div>
                </div>
              </template>

                <div
                  v-if="canSeeToolsNav"
                  class="nav-dropdown nav-tools-dropdown"
                  @click.stop
                  @mouseenter="onNavMenuEnter('tools')"
                  @mouseleave="onNavMenuLeave('tools')"
                >
                  <button
                    type="button"
                    class="nav-dropdown-trigger"
                    title="Tools and Resources"
                    :aria-expanded="toolsMenuOpen ? 'true' : 'false'"
                    @click.stop="toggleToolsMenu"
                  >
                    <span class="nav-dropdown-label">Tools and Resources</span> <span class="brand-caret">▾</span>
                  </button>
                  <div v-if="toolsMenuOpen" class="nav-dropdown-menu nav-tools-menu" @click.stop>
                    <div class="nav-tools-panel">
                      <div class="nav-tools-categories">
                        <router-link
                          v-if="canSeeLibraryNav || hasCapability('canViewLibrary')"
                          :to="orgTo('/library')"
                          class="nav-tools-cat nav-tools-cat--library"
                          @click="closeAllNavMenus"
                        >
                          <span class="nav-tools-cat-label">Library</span>
                          <span class="nav-tools-cat-chevron" aria-hidden="true">›</span>
                        </router-link>
                        <router-link
                          v-if="canSeeReferralDirectoryNavLink"
                          :to="orgTo('/admin/referral-directory')"
                          class="nav-tools-cat"
                          @click="closeAllNavMenus"
                        >
                          <span class="nav-tools-cat-label">Referral Directory</span>
                          <span class="nav-tools-cat-chevron" aria-hidden="true">›</span>
                        </router-link>
                        <router-link
                          :to="myDocumentsTo"
                          class="nav-tools-cat"
                          @click="closeAllNavMenus"
                        >
                          <span class="nav-tools-cat-label">My Documents</span>
                          <span class="nav-tools-cat-chevron" aria-hidden="true">›</span>
                        </router-link>
                        <button
                          v-for="cat in toolsNavCategories"
                          :key="cat.id"
                          type="button"
                          class="nav-tools-cat"
                          :class="{ active: toolsFlyoutCategory === cat.id }"
                          @mouseenter="toolsFlyoutCategory = cat.id"
                          @focus="toolsFlyoutCategory = cat.id"
                          @click="openToolsHubTab(cat.tab)"
                        >
                          <span class="nav-tools-cat-label">{{ cat.label }}</span>
                          <span class="nav-tools-cat-chevron" aria-hidden="true">›</span>
                        </button>
                      </div>
                      <div class="nav-tools-flyout">
                        <template v-if="toolsFlyoutCategory === 'games'">
                          <template v-if="canSeeGamesNav">
                            <div
                              v-for="game in catalogGamesForNav"
                              :key="game.id"
                              class="nav-tools-item"
                            >
                              <button type="button" class="nav-tools-item-main" @click="openRegistryGame(game)">
                                {{ game.displayName }}
                              </button>
                              <div class="nav-tools-item-actions">
                                <button type="button" title="Open" @click="openRegistryGame(game)">Open</button>
                                <button
                                  v-if="isEmbeddedSessionActivity(game)"
                                  type="button"
                                  title="Use in session"
                                  @click="openRegistryGameInSession(game)"
                                >Session</button>
                                <template v-if="isStandaloneLaunchable(game)">
                                  <button type="button" title="Copy link" @click="copyToolsGameLink(game)">Share</button>
                                  <button type="button" title="Assign to client" @click="openToolsAssign('game', gameAsToolsAssignTool(game))">Assign</button>
                                  <button type="button" title="Add to appointment" @click="goToolsScheduleWithTool(game.displayName || game.id)">Appt</button>
                                </template>
                              </div>
                            </div>
                            <span v-if="!catalogGamesForNav.length" class="nav-dropdown-empty">No games or activities available</span>
                          </template>
                          <span v-else class="nav-dropdown-empty">Games and Activities not enabled for your account</span>
                        </template>
                        <template v-else-if="toolsFlyoutCategory === 'assessments'">
                          <div
                            v-for="tool in assessmentToolsForNav"
                            :key="tool.id"
                            class="nav-tools-item"
                          >
                            <button type="button" class="nav-tools-item-main" @click="openToolsAssessment(tool)">
                              {{ tool.title }}
                            </button>
                            <div class="nav-tools-item-actions">
                              <button type="button" title="Open" @click="openToolsAssessment(tool)">Open</button>
                              <button type="button" title="Copy link" @click="copyToolsAssessmentLink(tool)">Share</button>
                              <button type="button" title="Assign to client" @click="openToolsAssign('assessment', tool)">Assign</button>
                              <button type="button" title="Add to appointment" @click="goToolsScheduleWithTool(tool.title)">Appt</button>
                            </div>
                          </div>
                        </template>
                        <template v-else>
                          <div
                            v-for="tool in aiToolsForNav"
                            :key="tool.id"
                            class="nav-tools-item"
                            :class="{ 'nav-tools-item--disabled': tool.status === 'coming_soon' }"
                          >
                            <button
                              type="button"
                              class="nav-tools-item-main"
                              :disabled="tool.status === 'coming_soon'"
                              @click="openToolsAi(tool)"
                            >
                              {{ tool.title }}
                              <span v-if="tool.status === 'coming_soon'" class="nav-tools-soon">Soon</span>
                            </button>
                            <div v-if="tool.status === 'live'" class="nav-tools-item-actions">
                              <button type="button" title="Open" @click="openToolsAi(tool)">Open</button>
                              <button type="button" title="Copy link" @click="copyToolsAiLink(tool)">Share</button>
                            </div>
                          </div>
                        </template>
                      </div>
                    </div>
                  </div>
                </div>

              <div v-if="showGlobalAvailabilityToggle" class="nav-availability" @click.stop>
                <div class="nav-availability-label">Office Availability</div>
                <label class="switch" :title="globalAvailabilityTitle">
                  <input type="checkbox" :checked="globalAvailabilityOpen" @change="onToggleGlobalAvailability" />
                  <span class="slider" />
                </label>
                <button class="nav-availability-info" type="button" @click="showAvailabilityHint = !showAvailabilityHint" aria-label="Availability help">
                  i
                </button>
                <div v-if="showAvailabilityHint" class="nav-availability-hint">
                  <strong>Office Available</strong> can stay on even when you have no open schedule slots.
                  Client Exchange posts go to people who are Office Available.
                </div>
              </div>
              </template>
              <!-- Non-admin desktop: My Dashboard stays in the top bar (other word links are in the hamburger). -->
              <DashboardNavMenu v-if="isAuthenticated && !showDesktopHeaderWordNav && desktopMyDashboardLabel === 'My Dashboard'"
                :to="myDashboardTo" :items="dashboardMobileNavItems" :context-key="dashboardMenuContextKey"
                @select="onDashboardDesktopSectionClick" @open-dashboard="closeMobileMenu" />
              <router-link
                v-else-if="isAuthenticated && !showDesktopHeaderWordNav"
                :to="myDashboardTo"
                class="nav-my-dashboard-link"
                @click="(e) => { onMyDashboardClick(e); closeMobileMenu(); }"
              >
                {{ desktopMyDashboardLabel }}
              </router-link>
              <span
                v-if="showOpsDashboardTopBarLink"
                ref="opsCycleNavAnchorRef"
                class="ops-cycle-nav-anchor"
              >
                <router-link
                  :to="opsCycleNavTo"
                  class="nav-my-dashboard-link"
                  @click="onOpsCycleNavClick"
                >
                  {{ opsCycleNavLabel }}
                </router-link>
                <OpsCycleNavCoachmark
                  :anchor-el="opsCycleNavAnchorRef"
                  :enabled="useOpsCycleNav"
                />
              </span>
              <div class="nav-right-group">
                <FamilyLaunchButton v-if="isTruthyFlag(currentAgencyFeatureFlags?.familyCommandCenterEnabled)" :agency-id="agencyStore.currentAgency?.id" />
                <button
                  v-if="showFocusMusicNav"
                  type="button"
                  class="nav-icon-btn nav-focus-music-btn"
                  title="Focus Music"
                  aria-label="Focus Music"
                  @click="openFocusMusic"
                >
                  <span aria-hidden="true">🎵</span>
                </button>
                <NavSearchBar v-if="isAuthenticated" />
                <AskAssistantLauncher v-if="isAuthenticated" />
                <AppearanceSelect />
                <WeatherChip />
                <router-link
                  v-if="canShowScheduleIcon && !isSscSstcTenant"
                  :to="myScheduleNavLink"
                  class="nav-icon-btn"
                  title="My Schedule"
                  aria-label="My Schedule"
                >
                  <img v-if="scheduleIconUrl" :src="scheduleIconUrl" alt="" class="nav-icon-img" />
                  <span v-else aria-hidden="true">📅</span>
                </router-link>
                <router-link
                  v-if="canShowSettingsIcon"
                  :to="settingsNavTo"
                  class="nav-icon-btn"
                  title="Settings"
                  aria-label="Settings"
                >
                  <img v-if="settingsIconUrl" :src="settingsIconUrl" alt="" class="nav-icon-img" />
                  <span v-else aria-hidden="true">⚙</span>
                </router-link>
                <router-link
                  v-if="showNotificationsObnoxiousBadge"
                  :to="notificationsNavTo"
                  class="nav-obnoxious-badge"
                  :title="`${notificationsUnreadCount} unread notification(s)`"
                  aria-label="Notifications"
                >
                  {{ notificationsUnreadCount }}
                </router-link>
                <router-link
                  v-if="showNotificationsCompactBadge"
                  :to="notificationsNavTo"
                  class="nav-compact-badge nav-badge-pulse"
                  :title="`${notificationsUnreadCount} unread notification(s)`"
                  aria-label="Notifications"
                >
                  {{ notificationsUnreadCount }}
                </router-link>
                <TestAccountSwitcher @open-change="testAccountMenuOpen = $event" />
                <LogoutStatusSplit
                  class="nav-logout-split"
                  @logout="handleLogout"
                  @timeout="onLogoutTimeoutPrompt"
                />
              </div>
              </div>
            </div>
          </div>
        </div>
      </nav>
      <WorkspaceNavigation v-if="isAuthenticated && isSuperAdminUser && !hideGlobalNavForSchoolStaff && !isImmersiveJoinRoute" :actor="user" :slug="agencyStore.currentAgency?.slug" interface-name="main" />
      <div
        v-if="isAuthenticated && !hideGlobalNavForSchoolStaff && !isImmersiveJoinRoute && indirectTimeSessionStore.isClockedIn"
        class="itc-hang-wrap"
      >
        <IndirectTimeClockChip variant="hang" />
      </div>
      <div v-if="sstcClubBannerImageUrl" class="sstc-club-banner-strip" aria-hidden="true">
        <img :src="sstcClubBannerImageUrl" alt="" class="sstc-club-banner-img" />
      </div>
      <SummitStatsContextBar :visible="showSummitStatsClubContextBar" />
      <!-- Mobile Sidebar (available on all screen sizes) -->
      <div
        v-if="isAuthenticated && !hideGlobalNavForSchoolStaff && !isImmersiveJoinRoute"
        class="mobile-sidebar"
        :class="{ open: mobileMenuOpen }"
      >
        <div class="mobile-sidebar-content">
          <div class="mobile-sidebar-header">
            <NavSearchBar v-if="isAuthenticated" />
            <BrandingLogo size="medium" class="mobile-logo" :logoUrl="navBarLogoUrl" />
            <h2 v-if="navTitleText" class="mobile-title">{{ navTitleText }}</h2>
            <p v-if="isSummitStatsChallengeChrome" class="mobile-brand-label">{{ summitTeamBrandLabel }}</p>
            <button class="mobile-close" @click="mobileMenuOpen = false" aria-label="Close menu">×</button>
          </div>
          <IndirectTimeClockChip
            v-if="indirectTimeSessionStore.isClockedIn"
            variant="banner"
            class="mobile-itc-banner-host"
            @navigated="closeMobileMenu"
          />
          <button
            v-if="showFocusMusicNav"
            type="button"
            class="mobile-nav-link mobile-nav-link-assistant"
            @click="openFocusMusic(); closeMobileMenu();"
          >
            🎵 Focus Music
          </button>
          <button
            v-if="isAuthenticated"
            type="button"
            class="mobile-nav-link mobile-nav-link-assistant"
            @click="openAssistantFromMobile"
          >
            Assistant
          </button>
          <div class="mobile-nav-links">
            <AppearanceSelect class="mobile-appearance" />
            <div v-if="showSstcSurfaceSwitcher" class="mobile-surface-switcher">
              <label class="mobile-surface-switcher-label" for="sstc-surface-select-mobile">View</label>
              <select
                id="sstc-surface-select-mobile"
                class="mobile-surface-switcher-select"
                :value="sstcSurfaceSelectValue"
                title="Switch between employer portal and Summit clubs"
                @change="onSstcSurfaceSelect($event)"
              >
                <option value="summit">Summit / My clubs</option>
                <option value="work">Employer dashboard</option>
              </select>
            </div>
            <div v-if="showAffiliationsNav" class="mobile-nav-group mobile-nav-group-collapsible">
              <button
                type="button"
                class="mobile-nav-group-trigger mobile-nav-link"
                :aria-expanded="affiliationsNavExpanded ? 'true' : 'false'"
                @click.stop="affiliationsNavExpanded = !affiliationsNavExpanded"
              >
                <span>Affiliations</span>
                <span class="mobile-nav-group-caret" :class="{ open: affiliationsNavExpanded }" aria-hidden="true">▸</span>
              </button>
              <template v-if="affiliationsNavExpanded">
                <button
                  v-for="row in affiliationPortalLinks"
                  :key="`mob-aff-${row.id}`"
                  type="button"
                  class="mobile-nav-link mobile-nav-sublink affiliations-nav-link"
                  @click="openAffiliationPortalLink(row)"
                >
                  <span class="affiliations-nav-name">{{ row.name }}</span>
                  <span class="affiliations-nav-type">{{ row.typeLabel }}</span>
                </button>
              </template>
            </div>
            <router-link v-if="showOnDemandLink && !isSscSstcTenant" :to="orgTo('/my-learning')" @click="closeMobileMenu" class="mobile-nav-link">My Learning</router-link>
            <template v-if="isSummitStatsChallengeChrome && isAuthenticated && isSscClubManager">
              <router-link :to="mySettingsNavTo" @click="closeMobileMenu" class="mobile-nav-link">My Settings</router-link>
              <router-link :to="myAccountNavTo" @click="closeMobileMenu" class="mobile-nav-link">My Account</router-link>
              <router-link :to="myDashboardTo" @click="(e) => { onMyDashboardClick(e); closeMobileMenu(); }" class="mobile-nav-link">Manager Dashboard</router-link>
              <template v-if="myClubPublicNav">
                <router-link
                  v-if="!myClubPublicNav.isDropdown"
                  :to="myClubPublicNav.to"
                  @click="closeMobileMenu"
                  class="mobile-nav-link"
                >{{ myClubPublicNav.label }}</router-link>
                <details
                  class="mobile-nav-group mobile-nav-group-collapsible"
                  :open="mobileMyClubsExpanded"
                  @toggle="mobileMyClubsExpanded = $event.target.open"
                >
                  <summary class="mobile-nav-group-trigger">
                    <span>{{ myClubPublicNav.label }}</span>
                    <span class="mobile-nav-group-caret" aria-hidden="true">▸</span>
                  </summary>
                  <router-link
                    v-for="club in sstcMyClubsList"
                    :key="`mob-mc-mgr-${club.id}`"
                    :to="club.to"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >{{ club.name }}</router-link>
                </details>
              </template>
              <template v-if="sstcActiveSeasonNav">
                <template v-if="!sstcActiveSeasonNav.isDropdown">
                  <router-link
                    :to="sstcActiveSeasonNav.to"
                    class="mobile-nav-link mobile-nav-active-season-link"
                    @click="closeMobileMenu"
                  >{{ sstcActiveSeasonNav.label }}</router-link>
                  <router-link
                    v-if="sstcActiveSeasonList[0]?.teamTo"
                    :to="sstcActiveSeasonList[0].teamTo"
                    class="mobile-nav-link mobile-nav-sublink"
                    @click="closeMobileMenu"
                  >↳ {{ sstcActiveSeasonList[0].myTeamName }}</router-link>
                </template>
                <details
                  class="mobile-nav-group mobile-nav-group-collapsible"
                  :open="mobileActiveSeasonsExpanded"
                  @toggle="mobileActiveSeasonsExpanded = $event.target.open"
                >
                  <summary class="mobile-nav-group-trigger mobile-nav-active-season-trigger">
                    <span>{{ sstcActiveSeasonNav.label }}</span>
                    <span class="mobile-nav-group-caret" aria-hidden="true">▸</span>
                  </summary>
                  <template v-for="s in sstcActiveSeasonList" :key="`mob-as-mgr-${s.id}`">
                    <router-link
                      :to="s.to"
                      @click="closeMobileMenu"
                      class="mobile-nav-link mobile-nav-sublink"
                    >{{ s.clubName }} — {{ s.name }}</router-link>
                    <router-link
                      v-if="s.teamTo"
                      :to="s.teamTo"
                      @click="closeMobileMenu"
                      class="mobile-nav-link mobile-nav-sublink mobile-nav-team-sublink"
                    >↳ {{ s.myTeamName }}</router-link>
                  </template>
                </details>
              </template>
              <details
                class="mobile-nav-group mobile-nav-group-collapsible"
                :open="mobileClubMgmtExpanded"
                @toggle="mobileClubMgmtExpanded = $event.target.open"
              >
                <summary class="mobile-nav-group-trigger">
                  <span>Club Management</span>
                  <span class="mobile-nav-group-caret" aria-hidden="true">▸</span>
                </summary>
                <router-link :to="orgTo('/club/seasons')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Season Management</router-link>
                <router-link :to="orgTo('/admin/users')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Members</router-link>
                <router-link :to="orgTo('/admin/surveys')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Surveys</router-link>
                <router-link :to="orgTo('/admin/company-events')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Club Events</router-link>
                <router-link :to="orgTo('/club/settings')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Club Settings</router-link>
              </details>
              <router-link :to="notificationsNavTo" @click="closeMobileMenu" class="mobile-nav-link">Notifications</router-link>
              <router-link
                v-if="showSscMessagesLink"
                :to="orgTo('/messages')"
                @click="closeMobileMenu"
                class="mobile-nav-link"
              ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
              <router-link :to="orgTo('/clubs')" @click="closeMobileMenu" class="mobile-nav-link">Browse Clubs</router-link>
            </template>
            <template v-else-if="isSummitStatsChallengeChrome && isAuthenticated">
              <router-link :to="mySettingsNavTo" @click="closeMobileMenu" class="mobile-nav-link">My Settings</router-link>
              <router-link :to="myAccountNavTo" @click="closeMobileMenu" class="mobile-nav-link">My Account</router-link>
              <template v-if="sstcMemberMyClubNav">
                <router-link
                  v-if="!sstcMemberMyClubNav.isDropdown"
                  :to="sstcMemberMyClubNav.to"
                  @click="closeMobileMenu"
                  class="mobile-nav-link"
                >{{ sstcMemberMyClubNav.label }}</router-link>
                <details
                  class="mobile-nav-group mobile-nav-group-collapsible"
                  :open="mobileMyClubsExpanded"
                  @toggle="mobileMyClubsExpanded = $event.target.open"
                >
                  <summary class="mobile-nav-group-trigger">
                    <span>{{ sstcMemberMyClubNav.label }}</span>
                    <span class="mobile-nav-group-caret" aria-hidden="true">▸</span>
                  </summary>
                  <router-link
                    v-for="club in sstcMyClubsList"
                    :key="`mob-mc-mem-${club.id}`"
                    :to="club.to"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >{{ club.name }}</router-link>
                </details>
              </template>
              <template v-if="sstcActiveSeasonNav">
                <template v-if="!sstcActiveSeasonNav.isDropdown">
                  <router-link
                    :to="sstcActiveSeasonNav.to"
                    class="mobile-nav-link mobile-nav-active-season-link"
                    @click="closeMobileMenu"
                  >{{ sstcActiveSeasonNav.label }}</router-link>
                  <router-link
                    v-if="sstcActiveSeasonList[0]?.teamTo"
                    :to="sstcActiveSeasonList[0].teamTo"
                    class="mobile-nav-link mobile-nav-sublink"
                    @click="closeMobileMenu"
                  >↳ {{ sstcActiveSeasonList[0].myTeamName }}</router-link>
                </template>
                <details
                  class="mobile-nav-group mobile-nav-group-collapsible"
                  :open="mobileActiveSeasonsExpanded"
                  @toggle="mobileActiveSeasonsExpanded = $event.target.open"
                >
                  <summary class="mobile-nav-group-trigger mobile-nav-active-season-trigger">
                    <span>{{ sstcActiveSeasonNav.label }}</span>
                    <span class="mobile-nav-group-caret" aria-hidden="true">▸</span>
                  </summary>
                  <template v-for="s in sstcActiveSeasonList" :key="`mob-as-mem-${s.id}`">
                    <router-link
                      :to="s.to"
                      @click="closeMobileMenu"
                      class="mobile-nav-link mobile-nav-sublink"
                    >{{ s.clubName }} — {{ s.name }}</router-link>
                    <router-link
                      v-if="s.teamTo"
                      :to="s.teamTo"
                      @click="closeMobileMenu"
                      class="mobile-nav-link mobile-nav-sublink mobile-nav-team-sublink"
                    >↳ {{ s.myTeamName }}</router-link>
                  </template>
                </details>
              </template>
              <router-link
                v-if="sstcMemberShowClubEvents"
                :to="orgTo('/admin/company-events')"
                @click="closeMobileMenu"
                class="mobile-nav-link"
              >Club Events</router-link>
              <router-link :to="notificationsNavTo" @click="closeMobileMenu" class="mobile-nav-link">Notifications</router-link>
              <router-link
                v-if="showSscMessagesLink"
                :to="orgTo('/messages')"
                @click="closeMobileMenu"
                class="mobile-nav-link"
              ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
              <router-link :to="orgTo('/clubs')" @click="closeMobileMenu" class="mobile-nav-link">Browse Clubs</router-link>
            </template>
            <template v-else>
            <router-link :to="myDashboardTo" @click="(e) => { onMyDashboardClick(e); closeMobileMenu(); }" class="mobile-nav-link">
              {{ isSscClubManager ? 'Manager Dashboard' : isPrivilegedPortalUser ? 'My Dashboard' : 'Dashboard' }}
            </router-link>
            <router-link
              v-if="!canSeeLibraryNav && hasCapability('canViewLibrary') && !hideGlobalNavForSchoolStaff"
              :to="orgTo('/library')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Tools and Resources</router-link>
            <div
              v-if="dashboardMobileNavItems.length"
              class="mobile-nav-group mobile-nav-group-collapsible"
            >
              <button
                type="button"
                class="mobile-nav-group-trigger"
                :aria-expanded="mobileDashboardSectionsExpanded ? 'true' : 'false'"
                @click="mobileDashboardSectionsExpanded = !mobileDashboardSectionsExpanded"
              >
                <span>Dashboard sections</span>
                <span class="mobile-nav-group-caret" :class="{ open: mobileDashboardSectionsExpanded }" aria-hidden="true">▸</span>
              </button>
              <template v-if="mobileDashboardSectionsExpanded">
                <button
                  v-for="item in dashboardMobileNavItems"
                  :key="`dash-mob-${item.id}`"
                  type="button"
                  class="mobile-nav-link mobile-nav-sublink mobile-nav-button"
                  :class="{ 'mobile-nav-sublink--nested': !!item.nestedUnder }"
                  @click="onDashboardMobileNavClick(item)"
                >
                  {{ item.label }}
                  <span v-if="item.badgeCount" class="nav-badge">{{ item.badgeCount }}</span>
                </button>
              </template>
            </div>
            <router-link
              v-if="isSummitStatsChallengeChrome"
              :to="orgTo('/clubs')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Browse Clubs</router-link>
            <router-link
              v-if="showOpsDashboardTopBarLink"
              :to="opsCycleNavTo"
              @click="onOpsCycleNavClick"
              class="mobile-nav-link"
            >
              {{ opsCycleNavLabel }}
            </router-link>
            <router-link
              v-if="canSeeApplicantsTopNavLink"
              :to="orgTo('/admin/hiring/applicants')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Applications</router-link>
            <router-link
              v-if="canSeePayrollTopNavLink"
              :to="orgTo('/admin/payroll')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Payroll</router-link>
            <router-link
              v-if="canSeeCredentialingTopNavLink"
              :to="orgTo('/admin/credentialing')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Credentialing</router-link>
            <router-link
              v-if="canSeeSkillBuildersAvailabilityNav && !isAffiliationContext"
              :to="orgTo('/admin/skill-builders-availability')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Event availability</router-link>
            <router-link
              v-if="showSscMessagesLink"
              :to="orgTo('/messages')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
            </template>
            <router-link
              v-if="hasCapability('canJoinProgramEvents') && user?.role !== 'provider' && !isSscSstcTenant"
              :to="orgTo('/office')"
              @click="closeMobileMenu"
              class="mobile-nav-link"
            >Office</router-link>

            <div v-if="canSeeToolsNav" class="mobile-nav-group mobile-nav-group-collapsible">
              <button
                type="button"
                class="mobile-nav-group-trigger"
                :aria-expanded="mobileToolsExpanded ? 'true' : 'false'"
                @click="mobileToolsExpanded = !mobileToolsExpanded"
              >
                <span>Tools and Resources</span>
                <span class="mobile-nav-group-caret" :class="{ open: mobileToolsExpanded }" aria-hidden="true">▸</span>
              </button>
              <template v-if="mobileToolsExpanded">
                <router-link
                  v-if="canSeeLibraryNav || hasCapability('canViewLibrary')"
                  :to="orgTo('/library')"
                  class="mobile-nav-link mobile-nav-sublink"
                  @click="closeMobileMenu"
                >Library</router-link>
                <router-link
                  v-if="canSeeReferralDirectoryNavLink"
                  :to="orgTo('/admin/referral-directory')"
                  class="mobile-nav-link mobile-nav-sublink"
                  @click="closeMobileMenu"
                >Referral Directory</router-link>
                <router-link
                  :to="myDocumentsTo"
                  class="mobile-nav-link mobile-nav-sublink"
                  @click="closeMobileMenu"
                >My Documents</router-link>
                <button
                  v-for="cat in toolsNavCategories"
                  :key="`m-tools-cat-${cat.id}`"
                  type="button"
                  class="mobile-nav-link mobile-nav-sublink mobile-nav-button"
                  @click="openToolsHubTab(cat.tab); closeMobileMenu()"
                >{{ cat.label }}</button>
                <template v-if="canSeeGamesNav">
                  <button
                    v-for="game in catalogGamesForNav"
                    :key="`m-game-${game.id}`"
                    type="button"
                    class="mobile-nav-link mobile-nav-sublink mobile-nav-button"
                    @click="openRegistryGame(game); closeMobileMenu()"
                  >{{ isEmbeddedSessionActivity(game) ? 'Activity' : 'Game' }} — {{ game.displayName }}</button>
                </template>
                <button
                  v-for="tool in assessmentToolsForNav"
                  :key="`m-assess-${tool.id}`"
                  type="button"
                  class="mobile-nav-link mobile-nav-sublink mobile-nav-button"
                  @click="openToolsAssessment(tool); closeMobileMenu()"
                >{{ tool.title }}</button>
                <button
                  v-for="tool in aiToolsForNav"
                  :key="`m-ai-${tool.id}`"
                  type="button"
                  class="mobile-nav-link mobile-nav-sublink mobile-nav-button"
                  :disabled="tool.status === 'coming_soon'"
                  @click="openToolsAi(tool); closeMobileMenu()"
                >{{ tool.title }}{{ tool.status === 'coming_soon' ? ' (Soon)' : '' }}</button>
              </template>
            </div>

            <template v-if="canSeePortalNav && canSeeFullPortalNav">
              <!-- Directory (mirrors top-nav dropdown) -->
              <div v-if="!isSscSstcTenant" class="mobile-nav-group mobile-nav-group-collapsible">
                <button
                  type="button"
                  class="mobile-nav-group-trigger"
                  :aria-expanded="mobileDirectoryExpanded ? 'true' : 'false'"
                  @click="mobileDirectoryExpanded = !mobileDirectoryExpanded"
                >
                  <span>Directory</span>
                  <span
                    v-if="directoryBadgeCount > 0"
                    class="nav-badge nav-badge-pulse"
                    :title="directoryBadgeTitle"
                  >
                    {{ formatNavBadgeCount(directoryBadgeCount) }}
                  </span>
                  <span class="mobile-nav-group-caret" :class="{ open: mobileDirectoryExpanded }" aria-hidden="true">▸</span>
                </button>
                <template v-if="mobileDirectoryExpanded">
                  <button v-if="isSuperAdminUser" type="button" class="mobile-nav-link" @click="selectPlatformBrand">Superadmin Dashboard</button>
              <div v-if="canSeeEventsProgramsNavGroup && !isAffiliationContext" class="mobile-nav-group mobile-nav-group-collapsible">
                <button
                  type="button"
                  class="mobile-nav-group-trigger"
                  :aria-expanded="directorySkillBuildersNavExpanded ? 'true' : 'false'"
                  @click="directorySkillBuildersNavExpanded = !directorySkillBuildersNavExpanded"
                >
                  <span>Events &amp; programs</span>
                  <span
                    v-if="eventPortalRegistrantBadgeCount > 0"
                    class="nav-badge nav-badge-pulse"
                    :title="`${eventPortalRegistrantBadgeCount} event registration workflow item(s)`"
                  >{{ eventPortalRegistrantBadgeCount }}</span>
                  <span class="mobile-nav-group-caret" :class="{ open: directorySkillBuildersNavExpanded }" aria-hidden="true">▸</span>
                </button>
                <template v-if="directorySkillBuildersNavExpanded">
                  <router-link
                    v-if="canSeeSchoolSkillBuildersProgramCoordinatorNav"
                    :to="orgTo('/admin/skill-builders-availability')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Event availability</router-link>
                  <router-link
                    v-if="canOpenSkillBuildersProgramsFromNav"
                    :to="skillBuildersProgramsDashboardTo"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Programs &amp; events</router-link>
                  <router-link
                    v-if="canSeeSchoolSkillBuildersProgramCoordinatorNav"
                    :to="orgTo('/admin/skill-builders-client-management')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Client management</router-link>
                  <router-link
                    v-if="showBookClubPortalLink && isAdmin"
                    :to="orgTo('/admin/book-club')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Book Club</router-link>
                  <router-link
                    v-if="canSeeSkillBuildersMyAvailabilityNav"
                    :to="orgTo('/admin/skill-builders-my-availability')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Availability</router-link>
                  <template v-if="canSeeProgramWorkspacesTopNav && programWorkspaceOrgs.length">
                    <div class="nav-dropdown-group-label mobile-nav-sublabel">Program workspaces</div>
                    <router-link
                      v-for="org in programWorkspaceOrgs"
                      :key="`pws-mob-${org.id}`"
                      :to="programWorkspaceHref(org)"
                      @click="closeMobileMenu"
                      class="mobile-nav-link mobile-nav-sublink"
                    >{{ org.name }}</router-link>
                  </template>
                  <template v-if="canSeeEventPortalsTopNav && eventPortalsForNav.length">
                    <div class="nav-dropdown-group-label mobile-nav-sublabel">Event portals</div>
                    <router-link
                      v-for="ev in eventPortalsForNav"
                      :key="`ep-mob-${ev.id}`"
                      :to="eventPortalHref(ev)"
                      @click="closeMobileMenu"
                      class="mobile-nav-link mobile-nav-sublink"
                    >
                      {{ ev.title || `Event ${ev.id}` }}
                      <span
                        v-if="eventPortalRegistrantCount(ev) > 0"
                        class="nav-badge nav-badge-pulse"
                        style="margin-left: 8px;"
                      >
                        {{ eventPortalRegistrantCount(ev) }}
                      </span>
                    </router-link>
                  </template>
                </template>
              </div>

              <div v-if="!isSscSstcTenant" class="mobile-nav-group mobile-nav-group-collapsible">
                <button
                  type="button"
                  class="mobile-nav-group-trigger"
                  :aria-expanded="directoryPublicLinksNavExpanded ? 'true' : 'false'"
                  @click="toggleDirectoryPublicLinksNav"
                >
                  <span>Public links</span>
                  <span class="mobile-nav-group-caret" :class="{ open: directoryPublicLinksNavExpanded }" aria-hidden="true">▸</span>
                </button>
                <template v-if="directoryPublicLinksNavExpanded">
                  <div v-if="directoryPublicLinksLoading" class="mobile-nav-link mobile-nav-sublink nav-dropdown-muted">Loading…</div>
                  <template v-else>
                    <div v-if="directoryPublicLinksError" class="mobile-nav-link mobile-nav-sublink nav-dropdown-error">{{ directoryPublicLinksError }}</div>
                    <template v-else>
                      <div v-if="directoryPublicLinksData.intakeLinks.length" class="nav-dropdown-group-label mobile-nav-sublabel">Digital forms</div>
                      <a
                        v-for="row in directoryPublicLinksData.intakeLinks"
                        :key="'m-intake-' + row.id"
                        class="mobile-nav-link mobile-nav-sublink nav-dropdown-external-link"
                        :href="buildFormUrl(row.publicKey, row.formType)"
                        target="_blank"
                        rel="noopener noreferrer"
                        @click="closeMobileMenu"
                      >
                        {{ row.title }}
                        <span class="nav-dropdown-external-hint">{{ intakeFormDirectoryLabel(row.formType) }}</span>
                      </a>
                      <div v-if="directoryPublicLinksData.marketingHubs.length" class="nav-dropdown-group-label mobile-nav-sublabel">Websites</div>
                      <template v-for="hub in directoryPublicLinksData.marketingHubs" :key="'m-hub-' + hub.slug">
                                <a class="mobile-nav-link mobile-nav-sublink nav-dropdown-external-link" :href="marketingHubPublicUrl(hub.slug)" target="_blank" rel="noopener noreferrer" @click="closeMobileMenu">{{ hub.title }}</a>
                                <router-link v-if="user?.role === 'super_admin'" class="mobile-nav-link mobile-nav-sublink nav-dropdown-external-link" :to="marketingEditorPath(hub.slug)" @click="closeMobileMenu">Edit {{ hub.title }}</router-link>
                              </template>
                      <div v-if="directoryPublicLinksData.publicEventPages.length" class="nav-dropdown-group-label mobile-nav-sublabel">Event pages</div>
                      <a
                        v-for="row in directoryPublicLinksData.publicEventPages"
                        :key="'m-events-page-' + row.url"
                        class="mobile-nav-link mobile-nav-sublink nav-dropdown-external-link"
                        :href="row.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        @click="closeMobileMenu"
                      >
                        {{ row.label }}
                      </a>
                      <template v-if="directoryPublicLinksData.providerFinder">
                        <div class="nav-dropdown-group-label mobile-nav-sublabel">Provider availability</div>
                        <a
                          class="mobile-nav-link mobile-nav-sublink nav-dropdown-external-link"
                          :href="directoryPublicLinksData.providerFinder.url"
                          target="_blank"
                          rel="noopener noreferrer"
                          @click="closeMobileMenu"
                        >
                          {{ directoryPublicLinksData.providerFinder.label }}
                        </a>
                      </template>
                      <div
                        v-if="!hasDirectoryPublicLinkRows && !directoryPublicLinksError"
                        class="mobile-nav-link mobile-nav-sublink nav-dropdown-muted"
                      >
                        No active public links for your access.
                      </div>
                    </template>
                    <router-link
                      v-if="canSeeDigitalFormsNav"
                      :to="orgTo('/admin/digital-forms')"
                      class="mobile-nav-link mobile-nav-sublink"
                      @click="closeMobileMenu"
                    >Manage digital forms</router-link>
                    <router-link
                      v-if="String(user?.role || '').toLowerCase() === 'super_admin'"
                      :to="orgTo('/admin/public-marketing-pages')"
                      class="mobile-nav-link mobile-nav-sublink"
                      @click="closeMobileMenu"
                    >Manage public pages</router-link>
                  </template>
                </template>
              </div>

                  <div class="directory-bottom-links">
                  <router-link :to="orgTo('/library')" v-if="canSeeLibraryNav" @click="closeMobileMenu" class="mobile-nav-group-trigger">Tools and Resources</router-link>
                  <router-link :to="orgTo('/admin/schools/overview?orgType=program')" v-if="canSeeProgramOverviewNav" @click="closeMobileMenu" class="mobile-nav-group-trigger">Program Overview</router-link>
                  <router-link :to="orgTo('/admin/find-providers')" v-if="canSeeProviderBookingNav" @click="closeMobileMenu" class="mobile-nav-group-trigger">Provider Booking Interface</router-link>
                  <router-link :to="orgTo('/admin/users')" v-if="user?.role !== 'support' && (isAdmin || isSupervisor(user) || user?.role === 'clinical_practice_assistant')" @click="closeMobileMenu" class="mobile-nav-group-trigger">{{ isSscSstcTenant ? 'Members' : 'Users' }}</router-link>
                  <router-link :to="orgTo('/admin/guardians')" v-if="isAdmin && !isAffiliationContext" @click="closeMobileMenu" class="mobile-nav-group-trigger">Guardians</router-link>
                  <div v-if="canSeeClientsNavGroup" class="directory-clients-flyout mobile-clients-nav-split">
                    <router-link
                      v-if="canSeeClientsManagementNav"
                      :to="orgTo('/admin/clients')"
                      @click="closeMobileMenu"
                      class="mobile-nav-group-trigger mobile-nav-group-link"
                    >Clients</router-link>
                    <span v-else class="mobile-nav-group-trigger mobile-nav-group-link-static">Clients</span>
                    <button
                      type="button"
                      class="mobile-nav-group-caret-btn"
                      :aria-expanded="directoryClientsNavExpanded ? 'true' : 'false'"
                      aria-label="Show client links"
                      @click.stop="directoryClientsNavExpanded = !directoryClientsNavExpanded"
                    >
                      <span class="mobile-nav-group-caret" :class="{ open: directoryClientsNavExpanded }" aria-hidden="true">▸</span>
                    </button>
                    <template v-if="directoryClientsNavExpanded">
                      <router-link
                        v-if="canSeeOfficeClientManagementNav"
                        :to="orgTo('/admin/office-hub')"
                        @click="closeMobileMenu"
                        class="mobile-nav-link mobile-nav-sublink mobile-clients-sublink"
                      >Office Hub</router-link>
                      <router-link
                        v-if="canSeeOfficeClientManagementNav"
                        :to="orgTo('/admin/office-clients')"
                        @click="closeMobileMenu"
                        class="mobile-nav-link mobile-nav-sublink mobile-clients-sublink"
                      >Office Clients</router-link>
                      <router-link
                        v-if="canSeeClientsManagementNav"
                        :to="orgTo('/admin/clients')"
                        @click="closeMobileMenu"
                        class="mobile-nav-link mobile-nav-sublink mobile-clients-sublink"
                      >Client Management</router-link>
                      <router-link
                        v-if="canSeeClientExchangeNavLink"
                        :to="orgTo('/client-exchange')"
                        @click="closeMobileMenu"
                        class="mobile-nav-link mobile-nav-sublink mobile-clients-sublink"
                      >Client Exchange</router-link>
                    </template>
                  </div>
                  <router-link :to="orgTo('/admin/referral-directory')" v-if="canSeeReferralDirectoryNavLink" @click="closeMobileMenu" class="mobile-nav-group-trigger">Referral Directory</router-link>
                  </div>
                </template>
              </div>

              <!-- Management (mirrors top-nav dropdown) -->
              <div class="mobile-nav-group mobile-nav-group-collapsible">
                <button
                  type="button"
                  class="mobile-nav-group-trigger"
                  :aria-expanded="mobileManagementExpanded ? 'true' : 'false'"
                  @click="mobileManagementExpanded = !mobileManagementExpanded"
                >
                  <span>Management</span>
                  <span
                    v-if="managementHubsPendingCount > 0"
                    class="nav-badge nav-badge-pulse"
                    :title="managementHubsPendingTitle"
                  >
                    {{ formatNavBadgeCount(managementHubsPendingCount) }}
                  </span>
                  <span class="mobile-nav-group-caret" :class="{ open: mobileManagementExpanded }" aria-hidden="true">▸</span>
                </button>
                <template v-if="mobileManagementExpanded">
                  <router-link :to="adminDashboardNavTo" v-if="isTrueAdmin" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Admin Dashboard</router-link>
                  <router-link
                    :to="operationsDashboardTo"
                    v-if="showOperationsDashboardLink"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Operations Dashboard</router-link>
                  <router-link
                    v-if="canSeeWorkforceOperationsNav"
                    :to="orgTo('/workforce-operations')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >
                    <span class="product-nav-label"><img v-if="navBrandLogoUrl" :src="navBrandLogoUrl" alt="" />Workforce Operations</span>
                    <span
                      v-if="workforceOperationsPendingCount > 0"
                      class="nav-badge nav-badge-pulse"
                      :title="workforceOperationsPendingTitle"
                      style="margin-left: 8px;"
                    >
                      {{ formatNavBadgeCount(workforceOperationsPendingCount) }}
                    </span>
                  </router-link>
                  <router-link v-if="canSeeAuricWellManagementNav" :to="auricwellManagementTo" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink"><span class="product-nav-label"><img src="/auricwell/mark.svg" alt=""/>AuricWell</span></router-link>
                  <router-link v-if="canSeeFinanceOperationsNav" :to="orgTo('/finance-operations')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink"><span class="product-nav-label"><img src="/assets/fundthred/icon.svg" alt=""/>FundThred</span></router-link>
                  <router-link
                    v-if="canSeePeopleOperationsNav"
                    :to="orgTo('/people-operations')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >
                    <span class="product-nav-label"><img src="/assets/plotline/icon.svg" alt=""/>PlotLine People Operations</span>
                    <span
                      v-if="peopleOperationsPendingCount > 0"
                      class="nav-badge nav-badge-pulse"
                      :title="peopleOperationsPendingTitle"
                      style="margin-left: 8px;"
                    >
                      {{ formatNavBadgeCount(peopleOperationsPendingCount) }}
                    </span>
                  </router-link>
                  <router-link
                    v-if="canSeeSchoolPortalsNav || canSeeSchoolClientsNav"
                    :to="orgTo('/school-operations')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink school-mgmt-trigger"
                    :class="{ 'school-mgmt-flash': schoolMgmtFlashActive }"
                  >
                    <span class="school-mgmt-label product-nav-label"><img src="/assets/schoolcarebridge/icon.png" alt=""/>School Care Bridge</span>
                    <span
                      v-if="schoolOperationsPendingCount > 0"
                      class="nav-badge nav-badge-pulse"
                      :title="schoolOperationsPendingTitle"
                      style="margin-left: 8px;"
                    >
                      {{ formatNavBadgeCount(schoolOperationsPendingCount) }}
                    </span>
                  </router-link>
                  <div
                    v-if="showManagementBillingLinks && showManagementContentAboveBilling"
                    class="mobile-nav-sep"
                  />
                  <router-link :to="orgTo('/admin/diagnosis-review')" v-if="clinicalWorkspaceActive && canOpenDiagnosisReview" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Diagnosis Review</router-link>
                  <router-link :to="orgTo('/admin/medical-billing')" v-if="canSeeMedicalBilling" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Billing &amp; Claims</router-link>
                  <router-link :to="orgTo('/admin/learning-billing')" v-if="canSeePayrollManagement && learningBillingNavEnabled" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Learning Billing</router-link>
                  <router-link :to="orgTo('/admin/budget-management')" v-if="canSeeBudgetManagement" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Budget Management</router-link>
                  <div
                    v-if="showManagementDigitalFormsLink && (showManagementContentAboveBilling || showManagementBillingLinks)"
                    class="mobile-nav-sep"
                  />
                  <router-link v-if="showManagementDigitalFormsLink" :to="orgTo('/admin/digital-forms')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Digital forms</router-link>
                  <div
                    v-if="canSeeManagementSettingsNav && showManagementContentAboveSettings"
                    class="mobile-nav-sep"
                  />
                  <router-link :to="settingsNavTo" v-if="canSeeManagementSettingsNav" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Settings</router-link>
                </template>
              </div>

              <!-- Communications (mirrors top-nav dropdown) -->
              <div v-if="showEngagementMenu" class="mobile-nav-group mobile-nav-group-collapsible">
                <button
                  type="button"
                  class="mobile-nav-group-trigger"
                  :aria-expanded="mobileCommsExpanded ? 'true' : 'false'"
                  @click="mobileCommsExpanded = !mobileCommsExpanded"
                >
                  <span>Communications</span>
                  <span v-if="communicationsTotalAttentionCount > 0" class="nav-badge nav-badge-pulse" style="margin-left: 8px;" :title="`${communicationsTotalAttentionCount} item(s) need attention`">{{ formatNavBadgeCount(communicationsTotalAttentionCount) }}</span>
                  <span class="mobile-nav-group-caret" :class="{ open: mobileCommsExpanded }" aria-hidden="true">▸</span>
                </button>
                <template v-if="mobileCommsExpanded">
                  <router-link
                    v-if="canUseCommunicationsCenter"
                    :to="orgTo('/admin/communications')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >
                    <span>Communications management</span>
                    <span class="mobile-obnoxious-badge" v-if="communicationsCenterAttentionCount > 0">{{ communicationsCenterAttentionCount }}</span>
                  </router-link>
                  <router-link
                    v-if="canUseChats && !canUseCommunicationsCenter"
                    :to="orgTo('/messages')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  ><span class="conversa-nav-label"><img class="conversa-nav-mark" :src="CONVERSA_ICON_URL" alt="" />Messages</span><span v-if="communicationsCountsStore.unreadBadge?.text" class="nav-badge" :title="communicationsCountsStore.unreadBadge.title">{{ communicationsCountsStore.unreadCountStatus === 'complete' ? formatNavBadgeCount(communicationsUnreadMessagesCount) : communicationsCountsStore.unreadBadge.text }}</span></router-link>
                  <router-link v-if="canUseAgencyCampaigns && !isSscSstcTenant" :to="orgTo('/admin/communications/campaigns')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Campaigns</router-link>
                  <router-link
                    v-if="canUseCommunicationsCenter && !isSscSstcTenant"
                    :to="orgTo('/admin/contacts')"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >Contacts</router-link>
                  <router-link :to="notificationsNavTo" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink mobile-nav-link-obnoxious">
                    <span>Notifications</span>
                    <span class="mobile-obnoxious-badge" v-if="notificationsUnreadCount > 0">{{ notificationsUnreadCount }}</span>
                  </router-link>
                  <router-link
                    :to="ticketsNavLink"
                    v-if="!isAffiliationContext && !canUseCommunicationsCenter && canUseStandaloneTickets"
                    @click="closeMobileMenu"
                    class="mobile-nav-link mobile-nav-sublink"
                  >
                    <span>Tickets</span>
                    <span class="mobile-obnoxious-badge" v-if="communicationsOpenTicketsCount > 0">{{ communicationsOpenTicketsCount }}</span>
                  </router-link>
                  <router-link v-if="canShowScheduleTopNav && !isSscSstcTenant" :to="myScheduleNavLink" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">
                    <span>My Schedule</span>
                    <span v-if="showBuildingsPendingBadge && buildingsPendingCount > 0" class="nav-badge" style="margin-left: 8px;" :title="availabilityPendingTitle">{{ buildingsPendingCount }}</span>
                  </router-link>
                  <router-link v-if="user?.role === 'supervisor'" :to="orgTo('/supervisor/availability-lab')" @click="closeMobileMenu" class="mobile-nav-link mobile-nav-sublink">Find Providers</router-link>
                </template>
              </div>
            </template>
            <div v-if="showGlobalAvailabilityToggle" class="mobile-nav-availability" @click.stop>
              <div class="mobile-nav-availability-row">
                <span class="mobile-nav-availability-label">Office Availability</span>
                <label class="switch" :title="globalAvailabilityTitle">
                  <input type="checkbox" :checked="globalAvailabilityOpen" @change="onToggleGlobalAvailability" />
                  <span class="slider" />
                </label>
              </div>
              <p v-if="showAvailabilityHint" class="mobile-nav-availability-hint">
                <strong>Office Available</strong> can stay on even with no open schedule slots.
                Client Exchange notifies people who are Office Available.
              </p>
            </div>
            <button
              v-if="!isAffiliationContext && !isSummitStatsChallengeChrome"
              type="button"
              class="btn btn-secondary tutorial-toggle mobile-tutorial-toggle"
              :class="{ active: tutorialStore.enabled }"
              :aria-pressed="tutorialStore.enabled ? 'true' : 'false'"
              @click="tutorialStore.setEnabled(!tutorialStore.enabled)"
            >
              Tutorial {{ tutorialStore.enabled ? 'On' : 'Off' }}
            </button>
          </div>
          <div class="mobile-sidebar-footer">
            <LogoutStatusSplit
              class="mobile-logout"
              @logout="handleLogout"
              @timeout="onLogoutTimeoutPrompt"
            />
          </div>
        </div>
      </div>
      <!-- Mobile Sidebar Overlay -->
      <div
        v-if="isAuthenticated && !hideGlobalNavForSchoolStaff && !isImmersiveJoinRoute && mobileMenuOpen"
        class="mobile-overlay"
        @click="mobileMenuOpen = false"
      ></div>
      <main :class="{ 'main-no-global-chrome': hideGlobalNavForSchoolStaff || isImmersiveJoinRoute }">
        <AppVersionReloadBanner :authenticated="isAuthenticated" />

        <!-- Keep legacy selector for non-super-admin users; super admins use the top-nav switcher.
             Hidden on SSTC / affiliation portals: the context bar below the navbar replaces it. -->
        <AgencySelector
          v-if="isAuthenticated && !brandingStore.isSuperAdmin && !hideGlobalNavForSchoolStaff && !isImmersiveJoinRoute && !isSummitStatsChallengeChrome && !String(route.path || '').includes('/tickets') && !String(route.path || '').includes('/counseling')"
        />

        <div class="app-status-tools">
          <div v-if="!appRemindersSnoozed && (showPayrollPendingToast || showPreHireToast || showApplicantsToast)" class="app-corner-toasts" aria-live="polite">
            <div
              v-if="showPayrollPendingToast"
              class="payroll-pending-toast-wrap"
              role="status"
            >
              <button type="button" class="payroll-pending-toast" @click="goToPayrollPending()">
                <span class="payroll-pending-toast-icon" aria-hidden="true">💼</span>
                <span>
                  <strong>{{ payrollNewCount }}</strong> new payroll submission{{ payrollNewCount !== 1 ? 's' : '' }}
                </span>
              </button>
              <button
                type="button"
                class="toast-dismiss-btn payroll-pending-toast-dismiss"
                aria-label="Dismiss these updates"
                title="Dismiss these updates"
                @pointerdown.prevent.stop="dismissPayrollPendingToast"
                @click.prevent.stop="dismissPayrollPendingToast"
              >✕</button>
            </div>
            <div
              v-if="showPreHireToast"
              class="hiring-toast-wrap hiring-toast-wrap--prehire"
              role="status"
            >
              <button type="button" class="hiring-toast" @click="goToPreHireFromToast()">
                <span class="hiring-toast-icon" aria-hidden="true">🤝</span>
                <span>
                  <strong>{{ preHireToastCount }}</strong> new in pre-hire
                  <span v-if="preHireToastNames.length" class="hiring-toast-names">
                    — {{ preHireToastNames.slice(0, 3).join(', ') }}{{ preHireToastNames.length > 3 ? ` +${preHireToastNames.length - 3} more` : '' }}
                  </span>
                </span>
              </button>
              <button
                type="button"
                class="toast-dismiss-btn hiring-toast-dismiss"
                aria-label="Dismiss these updates"
                title="Dismiss these updates"
                @pointerdown.prevent.stop="dismissPreHireToast"
                @click.prevent.stop="dismissPreHireToast"
              >✕</button>
            </div>
            <div
              v-if="showApplicantsToast"
              class="hiring-toast-wrap hiring-toast-wrap--applicants"
              role="status"
            >
              <button type="button" class="hiring-toast" @click="goToApplicantsFromToast()">
                <span class="hiring-toast-icon" aria-hidden="true">📋</span>
                <span>
                  <strong>{{ applicantsToastCount }}</strong> new application{{ applicantsToastCount !== 1 ? 's' : '' }}
                  <span v-if="applicantsToastNames.length" class="hiring-toast-names">
                    — {{ applicantsToastNames.slice(0, 3).join(', ') }}{{ applicantsToastNames.length > 3 ? ` +${applicantsToastNames.length - 3} more` : '' }}
                  </span>
                </span>
              </button>
              <button
                type="button"
                class="toast-dismiss-btn hiring-toast-dismiss"
                aria-label="Dismiss these updates"
                title="Dismiss these updates"
                @pointerdown.prevent.stop="dismissApplicantsToast"
                @click.prevent.stop="dismissApplicantsToast"
              >✕</button>
            </div>
          </div>
          <WebsiteChatDesk v-if="isAuthenticated && !clinicalWorkspaceActive && ['admin','support','super_admin'].includes(String(user?.role||'').toLowerCase()) && !route.meta?.publicMarketingHub && !hideGlobalNavForSchoolStaff" />
        </div>

        <div
          v-if="showPasswordExpiryBanner"
          class="pw-expiry-banner"
          role="alert"
        >
          <span class="pw-expiry-icon" aria-hidden="true">⚠️</span>
          <span class="pw-expiry-text">
            Your password expires in <strong>{{ user.passwordExpiresInDays }} {{ user.passwordExpiresInDays === 1 ? 'day' : 'days' }}</strong>.
            <router-link to="/change-password" class="pw-expiry-link">Change it now</router-link> to avoid being locked out.
          </span>
          <button class="pw-expiry-dismiss" @click="dismissPasswordExpiryBanner" aria-label="Dismiss">✕</button>
        </div>

        <!-- Use path (not fullPath) so query-only updates don't destroy/recreate the page (avoids flash + repeated dashboard_view logs). -->
        <AppReminderControls v-if="isAuthenticated && !isFamilyPortalAccount && user?.id && !isImmersiveJoinRoute && !route.meta?.publicMarketingHub" :user-id="user.id" />
        <ProviderAvailabilityNotice :user-id="user?.id" v-if="!appRemindersSnoozed && isAuthenticated && !clinicalWorkspaceActive && !route.meta?.publicMarketingHub && !hideGlobalNavForSchoolStaff" />
        <SchoolCareBridgeBrand v-if="route.path.startsWith('/schoolcarebridge/app/') && !route.meta.schoolCareBridgeEntry && route.name !== 'SchoolCareBridgeOperations'" style="margin: 10px auto" />
        <MeetingRouteHost :can-minimize="isAuthenticated" />
        <TenantLegalFooter v-if="route.meta?.publicMarketingHub" />
      </main>
      <PublicTranslateWidget v-if="showPublicTranslateWidget" />
      <PublicWebsiteEditorBar v-if="route.meta?.publicMarketingHub" />
      <PublicWebsiteAnalytics v-if="route.meta?.publicMarketingHub" />
      <PublicWebsiteChat v-if="route.meta?.publicMarketingHub && !isAuthenticated" />
      <ChildcareClockNotice v-if="isAuthenticated && !isFamilyPortalAccount && !isImmersiveJoinRoute" />
      <MomentumStickiesOverlay v-if="showMomentumStickiesShell" />
      <AddStickyFab v-if="showMomentumStickiesShell" />
      <AddToStickyContextMenu v-if="showMomentumStickiesShell" />
      <!-- <RegistrationPromoToastRail v-if="isAuthenticated" /> -->
      <HelperWidget v-if="isAuthenticated && !isImmersiveJoinRoute && !hideGlobalNavForSchoolStaff" />
      <BetaFeedbackWidget v-if="isAuthenticated && !isNative && !isImmersiveJoinRoute && !hideGlobalNavForSchoolStaff" />
      <EmailComposerDock v-if="!applicantInterviewMode" :owner-id="user?.id" :locked="sessionLockStore.isLocked || sessionLockStore.warningActive" />
      <HowToVideoWidget
        v-if="isAuthenticated && !isImmersiveJoinRoute && !isPublicIntakeRoute && !isPublicOfficeRoute && !sessionLockStore.isLocked && !sessionLockStore.warningActive"
        :key="user?.id"
        :agency-slug="agencyStore.currentAgency?.slug"
        :user-id="user?.id"
        :role="user?.role"
        :agency-id="agencyStore.currentAgency?.id"
      />
      <SuperAdminBuilderPanel v-if="isAuthenticated && !clinicalWorkspaceActive && brandingStore.isSuperAdmin && !hideGlobalNavForSchoolStaff" />
      <TourManager v-if="isAuthenticated && !clinicalWorkspaceActive && !isSummitStatsChallengeChrome && !hideGlobalNavForSchoolStaff" />
      <!-- School staff get DM-only Messages (no global nav); other hidden-chrome verticals stay without it.
           Side rail is opt-in (default off) — enable from full Team chat. -->
      <PlatformChatDrawer
        v-if="sideChatRailEnabled && isAuthenticated && !isImmersiveJoinRoute && !isPublicIntakeRoute && !isSscSstcTenant && (String(user?.role || '').toLowerCase() === 'school_staff' || !hideGlobalNavForSchoolStaff)"
      />
      <SessionLockScreen
        v-if="!applicantInterviewMode && authStore.isAuthenticated && !isLoginEntry"
        :is-locked="sessionLockStore.isLocked"
        @unlock="onSessionUnlock"
        @logout="onSessionLockLogout"
      />
      <!-- Branded 10‑min Timedown stays visible for everyone. Privileged roles also get
           StatusPromptModal on top (Away / Meal / stay signed in up to 2h). -->
      <InactivityWarningModal
        v-if="!applicantInterviewMode && !isLoginEntry && (isAuthenticated || sessionLockStore.warningActive)"
        :suppress-actions="statusPromptOpenForActions || sessionLockStore.isLocked"
      />
      <NoteAidClockInPromptModal v-if="isAuthenticated" />
      <StatusPromptModal v-if="!applicantInterviewMode" />
      <PlannedOutLoginConflictModal
        :open="plannedOutConflictOpen"
        :planned-out="plannedOutConflict"
        @close="plannedOutConflictOpen = false"
        @resolved="onPlannedOutConflictResolved"
      />
      <AwaySessionOverlay />
      <LoginSplashModal
        v-if="loginSplashVisible && loginSplashSeasons.length && !isAdminLike"
        :seasons="loginSplashSeasons"
        :last-logout-at="loginSplashLastLogout"
        @dismiss="loginSplashVisible = false"
      />
      <PrivilegedLoginBriefingModal
        v-if="isAuthenticated && !route.path.startsWith('/schoolcarebridge')"
        :login-trigger="privilegedLoginBriefingTrigger"
      />
      <ProviderLoginBriefingModal
        v-if="isAuthenticated && !route.path.startsWith('/schoolcarebridge')"
        :login-trigger="privilegedLoginBriefingTrigger"
      />
      <ProviderUpdateReminderSplash
        v-if="!appRemindersSnoozed && isAuthenticated && !isFamilyPortalAccount && !(sessionLockStore.isLocked && !sessionLockStore.bootVerifying) && !isImmersiveJoinRoute && !route.meta?.familyCommandCenter"
        :login-trigger="privilegedLoginBriefingTrigger"
      />
      <PoweredByFooter v-if="isAuthenticated && !['GuardianPortal', 'OrganizationGuardianPortal'].includes(route.name) && !isImmersiveJoinRoute && !isPublicIntakeRoute && !route.meta?.fundthred" />
      <Teleport to="body">
        <div
          v-if="!appRemindersSnoozed && showLoginNotificationsModal && !isOnNotificationsRoute"
          class="notifications-alert-overlay"
          @click.self="remindMeNextLogin"
        >
          <div class="notifications-alert-card" role="dialog" aria-modal="true" aria-live="polite">
            <div class="notifications-alert-title">
              You have {{ notificationsUnreadCount }} {{ notificationsUnreadLabel }}
            </div>
            <div class="notifications-alert-body">
              Review what needs your attention, or snooze until you're ready.
            </div>
            <div class="notifications-alert-actions notifications-alert-actions-column">
              <button class="btn btn-primary" type="button" @click.stop="goToNotifications">
                View notifications
              </button>
              <div class="snooze-row">
                <span class="snooze-label">Snooze:</span>
                <button class="btn btn-secondary btn-sm" type="button" @click.stop="snoozeReminder1h">
                  1 hour
                </button>
                <button class="btn btn-secondary btn-sm" type="button" @click.stop="snoozeReminder3h">
                  3 hours
                </button>
                <button class="btn btn-secondary btn-sm" type="button" @click.stop="snoozeReminderTomorrow">
                  Tomorrow
                </button>
              </div>
              <div class="snooze-row">
                <button class="btn btn-secondary btn-sm" type="button" @click.stop="remindMeNextLogin">
                  Remind me later (next login)
                </button>
                <button
                  class="btn btn-secondary btn-sm"
                  type="button"
                  :disabled="sendingTextReminder"
                  @click.stop="textMeReminder"
                >
                  {{ sendingTextReminder ? 'Sending…' : 'Text me this' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </Teleport>
      <button
        v-if="!appRemindersSnoozed && showNotificationsNudge"
        class="notifications-nudge"
        type="button"
        :title="`Open notifications (${notificationsUnreadCount} unread)`"
        :aria-label="`Open notifications (${notificationsUnreadCount} unread)`"
        @click="goToNotifications"
      >
        <span class="notifications-nudge-label">Notifications</span>
        <span :class="['notifications-nudge-count', { 'notifications-nudge-flash': notificationsNudgeFlash }]">
          {{ notificationsUnreadCount }}
        </span>
      </button>
      <div
        v-if="!appRemindersSnoozed && newNotificationToastVisible"
        class="new-notification-toast-wrap"
        role="alert"
      >
        <button
          type="button"
          class="new-notification-toast"
          @click="goToNotifications"
        >
          <span class="new-notification-toast-icon" aria-hidden="true">{{ liveNotificationToast.icon || '🔔' }}</span>
          <span class="live-notification-toast-copy">
            <strong>{{ liveNotificationToast.title || 'New notification' }}</strong>
            <small v-if="liveNotificationToast.message">{{ liveNotificationToast.message }}</small>
          </span>
        </button>
        <button
          type="button"
          class="toast-dismiss-btn new-notification-toast-dismiss"
          aria-label="Dismiss"
          @click.stop="dismissNewNotificationToast"
        >×</button>
      </div>
      <AnnouncementToasts
        v-if="!appRemindersSnoozed && isAuthenticated && !isFamilyPortalAccount && user?.id && (agencyStore.currentAgency?.id || agencyStore.userAgencies?.length) && !(sessionLockStore.isLocked && !sessionLockStore.bootVerifying) && !sessionLockStore.warningActive"
        :storage-key="`staff:${user.id}:agency:${agencyStore.currentAgency?.id || 'platform'}`"
        :load-items="loadOfficeToasts"
        :record-event="recordOfficeToastEvent"
      />
      <CompanyEventAnnouncements v-if="!appRemindersSnoozed && isAuthenticated && !isFamilyPortalAccount && user?.id && !(sessionLockStore.isLocked && !sessionLockStore.bootVerifying) && !sessionLockStore.warningActive" :key="`event-updates-${user.id}`" :user-id="user.id" :visit-id="authStore.loginVisitId" :agency-id="agencyStore.currentAgency?.id" />
      <ActiveMeetingToasts v-if="!appRemindersSnoozed && isAuthenticated && !isFamilyPortalAccount && user?.id" :key="user.id" :user-id="user.id" />
      <TimeCapsuleRevealSplashModal v-if="isAuthenticated && hasCapability('canManageHiring')" />
      <ToolsAssignModal
        v-if="toolsAssignState"
        :kind="toolsAssignState.kind"
        :tool="toolsAssignState.tool"
        :agency-id="toolsAgencyId"
        :organization-slug="navBucketSlug || ''"
        :org-to="orgTo"
        @close="toolsAssignState = null"
      />
      <FocusMusicModal
        :open="focusMusic.modalOpen.value"
        :sidebar-playlists="focusMusic.sidebarPlaylists.value"
        :full-library-playlist-id="focusMusic.fullLibraryPlaylistId"
        :my-focus-playlist-id="focusMusic.myFocusPlaylistId"
        :is-full-library-active="focusMusic.isFullLibraryActive.value"
        :is-my-focus-active="focusMusic.isMyFocusActive.value"
        :platform-playlists="focusMusic.platformPlaylists.value"
        :can-manage-platform-playlists="focusMusic.canManagePlatformPlaylists.value"
        :managing-platform-id="focusMusic.managingPlatformId.value"
        :managing-platform-playlist="focusMusic.managingPlatformPlaylist.value"
        :is-platform-expanded="focusMusic.isPlatformExpanded"
        :active-playlist="focusMusic.activePlaylist.value"
        :active-playlist-id="focusMusic.activePlaylistId.value"
        :playlist-tracks="focusMusic.playlistTracks.value"
        :library-tracks="focusMusic.libraryTracks.value"
        :all-tracks="focusMusic.tracks.value"
        :loop-track-ids="focusMusic.loopTrackIds.value"
        :show-library="focusMusic.showLibrary.value"
        :shuffle-enabled="focusMusic.shuffleEnabled.value"
        :loading="focusMusic.loading.value"
        :load-error="focusMusic.loadError.value"
        :current-track="focusMusic.currentTrack.value"
        :current-track-id="focusMusic.currentTrackId.value"
        :playing="focusMusic.playing.value"
        :loop-mode="focusMusic.loopMode.value"
        :current-time="focusMusic.currentTime.value"
        :duration="focusMusic.duration.value"
        :progress-pct="focusMusic.progressPct.value"
        :volume="focusMusic.volume.value"
        :format-time="focusMusic.formatTime"
        @close="focusMusic.closeModal()"
        @play="focusMusic.playTrack($event)"
        @toggle-loop="focusMusic.toggleLoopTrack($event)"
        @add-track="focusMusic.addTrackToPlaylist($event)"
        @add-platform-track="({ platformId, trackId }) => focusMusic.addTrackToPlatformPlaylist(platformId, trackId)"
        @remove-track="focusMusic.removeTrackFromPlaylist($event)"
        @select-playlist="focusMusic.selectPlaylist($event)"
        @create-playlist="focusMusic.createPlaylist()"
        @rename-playlist="({ id, name }) => focusMusic.renamePlaylist(id, name)"
        @delete-playlist="focusMusic.deletePlaylist($event)"
        @toggle-library="focusMusic.toggleLibrary()"
        @toggle-platform-expand="focusMusic.togglePlatformExpand($event)"
        @import-platform-playlist="focusMusic.importPlatformPlaylist($event)"
        @copy-platform-playlist="focusMusic.copyPlatformPlaylist($event)"
        @create-platform-playlist="focusMusic.createPlatformPlaylist()"
        @delete-platform-playlist="focusMusic.deletePlatformPlaylist($event)"
        @start-managing-platform="focusMusic.startManagingPlatform($event)"
        @stop-managing-platform="focusMusic.stopManagingPlatform()"
        @set-loop-mode="focusMusic.setLoopMode($event)"
        @set-shuffle-enabled="focusMusic.setShuffleEnabled($event)"
        @toggle-shuffle="focusMusic.toggleShuffle()"
        @start-looping="focusMusic.startLooping()"
        @toggle-play="focusMusic.togglePlay()"
        @prev="focusMusic.playPrev()"
        @next="focusMusic.playNext()"
        @set-volume="focusMusic.setVolume($event)"
        @end="focusMusic.endSession()"
      />
      <FocusMusicToast
        v-if="showFocusMusicNav && focusMusic.showToast.value"
        :track="focusMusic.currentTrack.value"
        :playlist-name="focusMusic.playbackPlaylistName.value"
        :playing="focusMusic.playing.value"
        :shuffle-enabled="focusMusic.shuffleEnabled.value"
        :loop-mode="focusMusic.loopMode.value"
        @toggle-play="focusMusic.togglePlay()"
        @next="focusMusic.playNext()"
        @end="focusMusic.endSession()"
        @open-modal="openFocusMusic()"
        @toggle-shuffle="focusMusic.toggleShuffle()"
        @toggle-loop-mode="focusMusic.toggleLoopMode()"
      />
      <ActiveTaskDock v-if="isAuthenticated" />
      <CommandPalette v-if="isAuthenticated" />
      </div>
    </div>
  </BrandingProvider>
</template>

<script setup>
import {canPollWorkspace,useSessionPolling} from './composables/useSessionPolling';

import { canAccessTicketDesk } from './utils/ticketAccess.js';
import WorkspaceNavigation from './components/WorkspaceNavigation.vue';
import { CONVERSA_ICON_URL } from './constants/conversa';
import { clinicalWorkspaceActive } from './composables/useClinicalWorkspace';
import { isSecureCommunicationRouteExcluded } from './utils/secureCommunicationRoute';
import SchoolCareBridgeBrand from './components/schoolcarebridge/SchoolCareBridgeBrand.vue';
import { schoolCareBridgeBrowserBrand } from './composables/useSchoolCareBridgeBranding.js';
import { schoolPortalLoaderLogo } from './utils/schoolPortalLoader.js';
import AppearanceSelect from './components/AppearanceSelect.vue';
import { PLATFORM_BRAND } from './config/platformBrand.js';
import { settingsLocationForAgency } from './navigation/settingsDestinations.js';
import { ref, computed, watch, onMounted, onUnmounted, unref, nextTick, provide } from 'vue';
import { Capacitor } from '@capacitor/core';
const isNative = Capacitor.isNativePlatform();
import { useAuthStore } from './store/auth';
import EmailComposerDock from './components/messages/EmailComposerDock.vue';
import AccountSecurityNotice from './components/AccountSecurityNotice.vue';
import { newQueueItems } from './utils/queueAttention.js';
import InsuranceVerificationGate from './components/billing/InsuranceVerificationGate.vue';
import SchoolContactPlanSplash from './components/school/SchoolContactPlanSplash.vue';
import SecureSessionCommentsHost from './components/session-comments/SecureSessionCommentsHost.vue';
import FamilySharingNoticeHost from './components/session-comments/FamilySharingNoticeHost.vue';
import { canUseSessionComments } from './components/session-comments/sessionComments';
import { useBrandingStore } from './store/branding';
import './styles/nluTutoring.css';
import { serviceWorkspace } from './utils/nluWorkspace.js';
import { useAgencyStore } from './store/agency';
import { useOrganizationStore } from './store/organization';
import { captureOrganizationNavigation } from './utils/organizationNavigation.js';
import { useTutorialStore } from './store/tutorial';
import HowToVideoWidget from './components/HowToVideoWidget.vue';
import { useNotificationStore } from './store/notifications';
import { useCommunicationsCountsStore } from './store/communicationsCounts';
import { useSessionLockStore } from './store/sessionLock';
import { useUserPreferencesStore } from './store/userPreferences';
import { useRouter, useRoute } from 'vue-router';
import { isSchoolOnboardingDemoRoute } from './utils/schoolOnboardingDemoContext.js';
import { resolveHostImpliedPortalSlug } from './utils/orgScopedPath.js';
import { resolvePreferredAgencySlug } from './utils/demoTenant.js';
import AppVersionReloadBanner from './components/AppVersionReloadBanner.vue';
import { isSessionEntryRoute } from './utils/loginHandoff';
import { applicantInterviewMode } from './utils/applicantInterviewMode';
import { startActivityTracking, stopActivityTracking, resetActivityTimer, getLastActivityConfigFetchedAt } from './utils/activityTracker';
import { isSupervisor } from './utils/helpers.js';
import { canSeeClientExchangeNav } from './utils/clientExchangeNav.js';
import {
  canAccessPeopleOperationsHub,
  canAccessFinanceOperationsHub,
  getNextOpsCycleDestination,
  isOpsCycleNavRole,
  workspaceNavContextFromStores
} from './utils/workspaceNavAccess.js';
import { buildFormUrl } from './utils/publicIntakeUrl.js';
import { isMedicalBillingEnabled, parseAgencyFeatureFlags, canAccessBillingWorkspace } from './config/medicalBillingAccess.js';
import {
  canUseSessionRecordingRole,
  isSessionRecordingEnabledForAgencyFlags
} from './config/sessionRecordingAccess.js';
import api from './services/api';
import CompanyEventAnnouncements from './components/notifications/CompanyEventAnnouncements.vue';
import AnnouncementToasts from './components/notifications/AnnouncementToasts.vue';
import AppReminderControls from './components/notifications/AppReminderControls.vue';
import { useAppReminderSnooze } from './composables/useAppReminderSnooze.js';
import { loadStaffAnnouncementToasts } from './utils/staffAnnouncementToasts';
import ActiveMeetingToasts from './components/meetings/ActiveMeetingToasts.vue';
import { listActivities } from './services/counselingApi.js';
import { launchActivity, isStandaloneLaunchable, isToolsCatalogActivity, isEmbeddedSessionActivity, resolveStandaloneUrl } from './services/launchActivity.js';
import {
  TOOLS_CATEGORIES,
  ASSESSMENT_TOOLS,
  getAiToolsForNav,
  getAssessmentPublicUrl,
  toolsAidsHubLocation
} from './navigation/toolsCatalog.js';
import { useDashboardNavigation } from './composables/useDashboardNavigation.js';
import DashboardNavMenu from './components/DashboardNavMenu.vue';
import { getToolOverrides, applyToolOverride } from './navigation/toolsCatalogOverrides.js';
import { ensureHourlySessionForNoteAid } from './utils/noteAidIndirectSession.js';
import ToolsAssignModal from './components/tools/ToolsAssignModal.vue';
import AgencySelector from './components/AgencySelector.vue';
import PlatformChatDrawer from './components/PlatformChatDrawer.vue';
import { isChatSideRailEnabled } from './utils/chatSideRail.js';
import BrandingProvider from './components/BrandingProvider.vue';
import BrandingLogo from './components/BrandingLogo.vue';
import PoweredByFooter from './components/PoweredByFooter.vue';
import TenantLegalFooter from './components/legal/TenantLegalFooter.vue';
import TourManager from './components/TourManager.vue';
import SuperAdminBuilderPanel from './components/SuperAdminBuilderPanel.vue';
import HelperWidget from './components/HelperWidget.vue';
import BetaFeedbackWidget from './components/BetaFeedbackWidget.vue';
import MeetingRouteHost from './components/meetings/MeetingRouteHost.vue';
import MomentumStickiesOverlay from './components/momentum/MomentumStickiesOverlay.vue';
import ChildcareClockNotice from './components/childcare/ChildcareClockNotice.vue';
import AddStickyFab from './components/momentum/AddStickyFab.vue';
import AddToStickyContextMenu from './components/momentum/AddToStickyContextMenu.vue';
import { useMomentumListAddon } from './composables/useMomentumListAddon';
import { useFocusMusicPlayer } from './composables/useFocusMusicPlayer';
import FocusMusicModal from './components/focusMusic/FocusMusicModal.vue';
import ActiveTaskDock from './components/tasks/ActiveTaskDock.vue';
import FocusMusicToast from './components/focusMusic/FocusMusicToast.vue';
import { useReminderSnooze, isLoginNotificationDismissed, markLoginNotificationDismissed } from './composables/useReminderSnooze';
import WeatherChip from './components/WeatherChip.vue';
import IndirectTimeClockChip from './components/IndirectTimeClockChip.vue';
import AskAssistantLauncher from './components/assistant/AskAssistantLauncher.vue';
import NavSearchBar from './components/NavSearchBar.vue';
import CommandPalette from './components/CommandPalette.vue';
import { useAskAssistant } from './composables/useAskAssistant';
import { useIndirectTimeSessionStore } from './store/indirectTimeSession';
import SessionLockScreen from './components/SessionLockScreen.vue';
import FamilyLaunchButton from './components/family/FamilyLaunchButton.vue';
import InactivityWarningModal from './components/InactivityWarningModal.vue';
import NoteAidClockInPromptModal from './components/NoteAidClockInPromptModal.vue';
import StatusPromptModal from './components/StatusPromptModal.vue';
import PlannedOutLoginConflictModal from './components/PlannedOutLoginConflictModal.vue';
import BillingFollowupSplash from './components/billing/BillingFollowupSplash.vue';
import OfficeArrivalSplash from './components/kiosk/OfficeArrivalSplash.vue';
import { isOfficePath } from './utils/officeSite.js';
import AwaySessionOverlay from './components/AwaySessionOverlay.vue';
import LogoutStatusSplit from './components/LogoutStatusSplit.vue';
import TestAccountSwitcher from './components/TestAccountSwitcher.vue';
import OpsCycleNavCoachmark from './components/OpsCycleNavCoachmark.vue';
import LoginSplashModal from './components/LoginSplashModal.vue';
import PrivilegedLoginBriefingModal from './components/admin/PrivilegedLoginBriefingModal.vue';
import ProviderLoginBriefingModal from './components/provider/ProviderLoginBriefingModal.vue';
import ProviderUpdateReminderSplash from './components/provider/ProviderUpdateReminderSplash.vue';
import { isProviderLoginBriefingUser } from './utils/providerLoginBriefing';
import { usePresenceSessionStore } from './store/presenceSession';
import { availabilityBandForPerson } from './utils/presenceStatus';
import { getStatusPromptMode, subscribeStatusPrompt } from './utils/statusPromptBridge';
import RegistrationPromoToastRail from './components/RegistrationPromoToastRail.vue';
import TimeCapsuleRevealSplashModal from './components/hiring/TimeCapsuleRevealSplashModal.vue';
import PublicTranslateWidget from './components/public/PublicTranslateWidget.vue';
import PublicWebsiteChat from './components/public/PublicWebsiteChat.vue';
import WebsiteChatDesk from './components/tickets/WebsiteChatDesk.vue';
import ProviderAvailabilityNotice from './components/availability/ProviderAvailabilityNotice.vue';
import PublicWebsiteEditorBar from './components/public/PublicWebsiteEditorBar.vue';
import { marketingEditorPath } from './utils/publicWebsiteEditing';
import PublicWebsiteAnalytics from './components/public/PublicWebsiteAnalytics.vue';
import {
  shouldShowPublicTranslate,
  clearLegacyGoogleTranslateCookie
} from './utils/publicTranslateWidget.js';
import { toUploadsUrl } from './utils/uploadsUrl';
import { openTenantWorkspace, openPlatformWorkspace } from './services/workspaceNavigation';
import {isPayrollWorkspacePath} from './services/sharedReads';
import { begin as beginLoading, end as endLoading, isLoading as globalLoading, getLoadingTextRef } from './utils/pageLoader';
import { isSchoolPortalShellActive } from './utils/schoolPortalShell.js';
import { useSummitStatsChallengeChrome } from './composables/useSummitStatsChallengeChrome';
import { isBookClubAgency } from './utils/bookClubAgency.js';
import {
  listNestedPortalOrgs,
  nestedOrganizationTypeLabel,
  resolveNestedOrgNavigation
} from './utils/organizationTypes.js';
import { isSummitPlatformRouteSlug } from './utils/summitPlatformSlugs.js';
import { isStandalonePwa } from './utils/pwa';
import { getDashboardRoute } from './utils/router';
import { goToLogTime } from './utils/indirectTimeNav';
import {
  resolveSummitStatsSlug,
  isDualHomedSummitUser,
  isSummitScopedOrg
} from './utils/summitRoutingContext.js';
import {
  getSstcSurfaceChoice,
  setSstcSurfaceChoice,
  getPreferredWorkAgencyId,
  setPreferredWorkAgencyId
} from './utils/sstcSurfaceChoice.js';
import { canAccessSchoolPortalsSurfaces } from './utils/schoolPortalsAccess.js';
import { canAccessSkillBuildersSchoolProgramSurfaces } from './utils/skillBuildersSchoolProgramAccess.js';
import SummitStatsContextBar from './components/summit/SummitStatsContextBar.vue';
import { SUMMIT_STATS_TEAM_CHALLENGE_NAME } from './constants/summitStatsBranding.js';

const authStore = useAuthStore();
const isFamilyPortalAccount = computed(() => ['client_guardian', 'guardian', 'client'].includes(String(authStore.user?.role || '').toLowerCase()));
const brandingStore = useBrandingStore();
const agencyStore = useAgencyStore();
const secureCommentsScopeGeneration = ref(0);
watch(
  () => [authStore.token || '', Number(authStore.user?.id || 0), Number(agencyStore.currentAgency?.id || 0)],
  ([nextToken, nextUid, nextAid], [prevToken, prevUid, prevAid]) => {
    // Do not double-bump on initial null -> agencyId hydration for the same user/session.
    if (nextToken === prevToken && nextUid === prevUid && !prevAid && nextAid) return;
    secureCommentsScopeGeneration.value++;
  },
  { flush: 'sync' }
);
const indirectTimeSessionStore = useIndirectTimeSessionStore();
const isSummitStatsChallengeChrome = useSummitStatsChallengeChrome();
const summitTeamBrandLabel = SUMMIT_STATS_TEAM_CHALLENGE_NAME;

const currentAgencyIdForAddon = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  // School/guardian shells must not hit /billing/:id/addons (403 noise + freeze risk).
  if (
    role === 'school_staff'
    || role === 'client_guardian'
    || role === 'guardian'
    || role === 'client'
    || role === 'kiosk'
  ) {
    return null;
  }
  return agencyStore.currentAgency?.id ?? null;
});
const { momentumListEnabled } = useMomentumListAddon(currentAgencyIdForAddon);
const focusMusicUserId = computed(() => isFamilyPortalAccount.value ? null : authStore.user?.id ?? null);
const focusMusic = useFocusMusicPlayer({ userIdRef: focusMusicUserId });
provide('focusMusic', focusMusic);
const showFocusMusicNav = computed(() => {
  if (!isAuthenticated.value) return false;
  // Not for SSTC / school staff / guardians / clients
  if (isSscSstcTenant.value || isSummitStatsChallengeChrome.value) return false;
  const role = String(authStore.user?.role || '').toLowerCase();
  if (
    role === 'school_staff'
    || role === 'guardian'
    || role === 'client'
    || role === 'client_guardian'
    || role === 'kiosk'
  ) {
    return false;
  }
  if (!agencyStore.currentAgency?.id) return false;
  const flags = currentAgencyFeatureFlags.value || {};
  // Focus Package supersedes Focus Music; either flag keeps access for grandfathered tenants
  if (flags.focusPackageEnabled === true) return true;
  if (flags.focusPackageEnabled === false && flags.focusMusicEnabled === false) return false;
  return flags.focusMusicEnabled !== false;
});
const openFocusMusic = () => {
  focusMusic.openModal();
};
const onPauseFocusAudio = () => {
  try { focusMusic.endSession(); } catch { /* ignore */ }
};
if (typeof window !== 'undefined') {
  window.addEventListener('pt:pause-focus-audio', onPauseFocusAudio);
  // Do not pause on tab hide — focus music should keep playing in the background.
  // Only idle timeout (pt:pause-focus-audio from activityTracker) ends the session.
}
const userIdForSnooze = computed(() => authStore.user?.id ?? null);
const sessionIdForDefer = computed(() => {
  try {
    return localStorage.getItem('sessionId') || null;
  } catch {
    return null;
  }
});
const {
  isSnoozed,
  isDeferredForSession,
  snooze1h,
  snooze3h,
  snoozeTomorrow,
  deferUntilNextLogin
} = useReminderSnooze(userIdForSnooze, sessionIdForDefer);
const { snoozed: appRemindersSnoozed } = useAppReminderSnooze(userIdForSnooze);
const sendingTextReminder = ref(false);
const organizationStore = useOrganizationStore();
const tutorialStore = useTutorialStore();

watch(isSummitStatsChallengeChrome, (v) => {
  if (v) tutorialStore.setEnabled(false);
});
const notificationStore = useNotificationStore();
/** Declared before engagement-menu computeds that watch unread count (avoids TDZ when showEngagementMenu is evaluated early). */
const notificationsUnreadCount = computed(() => Number(notificationStore.unreadCount || 0));
const communicationsCountsStore = useCommunicationsCountsStore();
const sessionLockStore = useSessionLockStore();
const presenceSessionStore = usePresenceSessionStore();
const statusPromptBridgeMode = ref(getStatusPromptMode());
const statusPromptOpenForActions = computed(
  () => !!presenceSessionStore.promptOpen || !!statusPromptBridgeMode.value
);
let _unsubStatusPromptBridge = null;
onMounted(() => {
  _unsubStatusPromptBridge = subscribeStatusPrompt((m) => {
    statusPromptBridgeMode.value = m || null;
  }, 'app');
});
onUnmounted(() => {
  if (typeof _unsubStatusPromptBridge === 'function') _unsubStatusPromptBridge();
});
const userPreferencesStore = useUserPreferencesStore();
const router = useRouter();
const route = useRoute();
const canOpenDiagnosisReview = computed(() => ['admin', 'agency_admin', 'super_admin', 'provider', 'provider_plus', 'supervisor', 'intern', 'intern_plus', 'clinical_practice_assistant'].includes(String(user.value?.role || '').toLowerCase()));
const nluTutoringUi = computed(() => !clinicalWorkspaceActive.value && (
  serviceWorkspace(authStore.user,agencyStore.currentAgency || {}).learningOnly
  || (typeof window!=='undefined' && /(?:^|\.)nextleveluplcc\.com$/i.test(window.location.hostname)
    && (/\/(?:login|guardian|find-tutor|tutoring-profile|students)(?:\/|$)/.test(route.path) || route.query.serviceType==='tutoring'))
));
const goToIndirectLogTime = () => {
  goToLogTime(router, route);
};

function syncIndirectTimeSessionPolling() {
  if (
    authStore.isAuthenticated &&
    indirectTimeSessionStore.canUseLogTime &&
    indirectTimeSessionStore.agencyId
  ) {
    indirectTimeSessionStore.startPolling();
  } else {
    indirectTimeSessionStore.stopPolling();
    indirectTimeSessionStore.resetAll();
  }
}
watch(
  () => [
    authStore.isAuthenticated,
    agencyStore.currentAgency?.id
  ],
  syncIndirectTimeSessionPolling
);

const showPublicTranslateWidget = computed(() => shouldShowPublicTranslate(route));

// One-time sweep: legacy googtrans cookies from the old Google Translate
// widget can cause the page to show stale translated markup. Clear it on
// app boot so the new i18n-based toggle has a clean slate.
clearLegacyGoogleTranslateCookie();

const mobileMenuOpen = ref(false);

// Active season nav — fetched once when the SSTC chrome is active so every user
// can see quick-access links to the current seasons (one per club) directly
// in the nav bar. When the user belongs to 2+ clubs, the nav renders a
// dropdown so they can jump between each club's currently-running season.
const activeNavSeason = ref(null);
const activeNavSeasons = ref([]);
const activeNavSeasonLoading = ref(false);

const loadNavActiveSeason = async () => {
  if (!isSummitStatsChallengeChrome.value || !isAuthenticated.value) {
    activeNavSeason.value = null;
    activeNavSeasons.value = [];
    return;
  }
  const agencies = agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? [];
  const arr = Array.isArray(agencies) ? agencies : [];
  const clubs = arr.filter(
    (a) => String(a?.organization_type || a?.organizationType || '').toLowerCase() === 'affiliation'
  );
  if (!clubs.length) {
    activeNavSeason.value = null;
    activeNavSeasons.value = [];
    return;
  }
  activeNavSeasonLoading.value = true;
  try {
    const results = await Promise.all(
      clubs.map(async (club) => {
        const clubId = Number(club?.id || 0);
        if (!clubId) return null;
        try {
          const { data } = await api.get('/learning-program-classes', {
            params: { organizationId: clubId },
            skipGlobalLoading: true
          });
          const classes = Array.isArray(data?.classes) ? data.classes : [];
          const active = classes.find((c) => c.status === 'active');
          if (!active) return null;
          return {
            id: Number(active.id),
            name: active.class_name || active.className || 'Active Season',
            clubId,
            clubName: String(club?.name || '').trim() || 'Club'
          };
        } catch {
          return null;
        }
      })
    );
    const seasons = results.filter(Boolean);
    // Enrich each season with the user's team membership (non-blocking, best-effort)
    try {
      const { data: mySummary } = await api.get('/learning-program-classes/my/summary', { skipGlobalLoading: true });
      const myTeams = Array.isArray(mySummary?.teams) ? mySummary.teams : [];
      for (const s of seasons) {
        const teamEntry = myTeams.find((t) => Number(t.challenge_id ?? t.challengeId) === Number(s.id));
        if (teamEntry) {
          s.myTeamId = Number(teamEntry.team_id ?? teamEntry.teamId);
          s.myTeamName = teamEntry.team_name ?? teamEntry.teamName ?? null;
        }
      }
    } catch {
      // best-effort — team sub-links just won't show
    }
    activeNavSeasons.value = seasons;
    activeNavSeason.value = activeNavSeasons.value[0]
      ? {
          id: activeNavSeasons.value[0].id,
          class_name: activeNavSeasons.value[0].name,
          status: 'active'
        }
      : null;
  } catch {
    activeNavSeason.value = null;
    activeNavSeasons.value = [];
  } finally {
    activeNavSeasonLoading.value = false;
  }
};

function routeLooksLikePublicIntake(r) {
  const name = String(r?.name || '');
  if (name === 'PublicIntakeSigning' || name === 'PublicIntakeSigningShort') return true;
  if (name === 'PublicSchoolReferralFinder' || r?.meta?.publicSchoolReferral) return true;
  if (name === 'PublicDistrictSchedule' || name === 'FlatPublicDistrictSchedule' || r?.meta?.publicDistrictSchedule) return true;
  const path = String(r?.path || '');
  return /^\/intake\//.test(path) || /^\/i\//.test(path) || /\/school-referral(?:\/|$)/.test(path) || /\/district-schedule(?:\/|$)/.test(path);
}

// Global loading overlay (tracks API calls + navigation + icon preloads).
// Calendars show their own inline progress; unrelated requests must not cover them.
// Dashboards keep their inline progress while independent panels load.
const isDashboardRoute = computed(() => [
  'Dashboard', 'OrganizationDashboard', 'AdminDashboard', 'OrganizationAdminDashboard',
  'TenantAdminDashboard', 'OrganizationTenantAdminDashboard',
  'OperationsDashboard', 'OrganizationOperationsDashboard', 'OrganizationClubManagerDashboard'
].includes(route.name));
const isLearningRoute = computed(() => ['MyLearning', 'OrganizationMyLearning'].includes(route.name));
const isClientWorkspaceRoute = computed(() => /\/admin\/clients(?:\/|$)/.test(String(route.path || '')));
const isScheduleRoute = computed(() => {
  const path = String(route.path || '');
  if (/\/(?:my-schedule|buildings\/schedule|office\/schedule|schedule\/staff|schedule\/board\/[^/]+|provider-mobile\/schedule)\/?$/.test(path)) return true;
  if (!/\/dashboard\/?$/.test(path)) return false;
  return route.query?.tab === 'my_schedule'
    || (!route.query?.tab && !route.query?.my && userPreferencesStore.defaultLandingPage === 'schedule');
});
// Public intake and schedule pages must also avoid the initial overlay flash.
const pageLoading = ref(!routeLooksLikePublicIntake(route) && !isScheduleRoute.value && !isDashboardRoute.value && !isLearningRoute.value);
const loadingText = getLoadingTextRef();
let loadingStartedAt = 0;
/** Only show overlay after continuous load — avoids flash storms from brief nav/API pulses. */
const LOADER_SHOW_DELAY_MS = 200;
/** Platform HQ swaps: show dark fullscreen loader immediately (no white flash). */
const PLATFORM_LOADER_SHOW_DELAY_MS = 0;
/** Once shown, keep visible briefly so it doesn't strobe if pending count blips. */
const LOADER_MIN_VISIBLE_MS = 150;
let loaderShowTimer = null;
let loaderHideTimer = null;

const isVideoUrl = (url) => /\.mp4($|\?)/i.test(String(url || ''));

/** True Plot Twist HQ context: no tenant selected (Platform chip). Never while a tenant is active. */
const isPlatformContext = computed(
  () => brandingStore.isSuperAdmin && !agencyStore.currentAgency
);

/** Platform load videos only in HQ / no-tenant context. */
const isPlatformLevelLoader = computed(
  () => isPlatformContext.value && !String(route.params?.organizationSlug || '').trim()
);

/** Dark HQ shell background only on unscoped HQ surfaces while in platform context. */
const isPlatformHqShell = computed(() => {
  if (!isPlatformContext.value) return false;
  if (String(route.query?.classic || '') === '1') return false;
  if (String(route.params?.organizationSlug || '').trim()) return false;
  return isPlatformHqRoute(route) || hideGlobalNavForSchoolStaff.value;
});

/** True only while swapping between Plot Twist HQ surfaces (tickets ↔ command center, etc.). */
const preferPlatformNavigationLoad = ref(false);

function isPlatformHqRoute(r) {
  if (!r) return false;
  if (String(r.params?.organizationSlug || '').trim()) return false;
  const path = String(r.path || '');
  if (path === '/admin' || path === '/admin-dashboard' || path === '/dashboard') return true;
  if (r.meta?.platformCommandCenter === true) return true;
  return false;
}

// Loading follows the active organization identity and appearance.
const loaderLogoUrl = computed(() => {
  const schoolLogo = schoolPortalLoaderLogo(route, window.location.hostname, schoolCareBridgeBrowserBrand.value);
  if (schoolLogo) return schoolLogo;
  if (isPlatformLevelLoader.value) return PLATFORM_BRAND.logo;
  const chrome = brandingStore.displayChromeIconUrl;
  if (chrome) return chrome;
  const a = agencyStore.currentAgency;
  if (a?.logo_path) return toUploadsUrl(a.logo_path);
  if (a?.icon_file_path) return toUploadsUrl(a.icon_file_path);
  if (a?.logo_url) return a.logo_url;
  // portalAgency is set by the route's portal theme (e.g. the sstc org's icon when at /sstc/…).
  // This catches org icons uploaded via admin → org settings → Organization Icon.
  const portalLogo = brandingStore.portalAgency?.logoUrl;
  if (portalLogo) return portalLogo;
  const resolved = brandingStore.displayLogoUrl;
  if (resolved) return resolved;
  const pb = brandingStore.platformBranding;
  return pb?.organization_logo_url || null;
});

// Top-left logo: club logo first, then the portal-agency logo (SSTC org icon when at /sstc/…),
// then platform branding.  Keeps the navbar always showing something meaningful.
const navBrandLogoUrl = computed(() => {
  const chrome = brandingStore.displayChromeIconUrl;
  if (chrome) return chrome;
  const resolved = brandingStore.displayLogoUrl;
  if (resolved) return resolved;
  const portalLogo = brandingStore.portalAgency?.logoUrl;
  if (portalLogo) return portalLogo;
  if (isSummitStatsChallengeChrome.value) {
    const pb = brandingStore.platformBranding;
    return pb?.organization_logo_url || null;
  }
  return null;
});

/** Public club page config (banner, etc.) — may be JSON string on agency row. */
function parseAgencyPublicPageConfig(agency) {
  if (!agency) return null;
  const raw = agency.public_page_config ?? agency.publicPageConfig;
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? raw : null;
}

/** When viewing an affiliation (club), prefer its logo in nav over the SSTC portal slug logo. */
const sstcAffiliationNavLogoUrl = computed(() => {
  if (!isSummitStatsChallengeChrome.value) return null;
  const a = agencyStore.currentAgency;
  if (!a?.id) return null;
  const t = String(a.organization_type || a.organizationType || '').toLowerCase();
  if (t !== 'affiliation') return null;
  if (a.icon_file_path) return toUploadsUrl(a.icon_file_path);
  if (a.logo_path) return toUploadsUrl(a.logo_path);
  if (a.logo_url && /^https?:\/\//i.test(String(a.logo_url))) return String(a.logo_url);
  return null;
});

const sstcClubBannerImageUrl = computed(() => {
  if (!isSummitStatsChallengeChrome.value) return null;
  const a = agencyStore.currentAgency;
  if (!a?.id) return null;
  const t = String(a.organization_type || a.organizationType || '').toLowerCase();
  if (t !== 'affiliation') return null;
  const cfg = parseAgencyPublicPageConfig(a);
  const u = String(cfg?.bannerImageUrl || '').trim();
  return u || null;
});

const navBarLogoUrl = computed(() => sstcAffiliationNavLogoUrl.value || navBrandLogoUrl.value);

function suppressSchoolPortalFullscreenLoader() {
  if (!isSchoolPortalShellActive.value) return;
  if (loaderShowTimer) {
    clearTimeout(loaderShowTimer);
    loaderShowTimer = null;
  }
  if (loaderHideTimer) {
    clearTimeout(loaderHideTimer);
    loaderHideTimer = null;
  }
  pageLoading.value = false;
}

const isPublicOfficeRoute = computed(() => isOfficePath(route.path));
const isPublicIntakeRoute = computed(() => routeLooksLikePublicIntake(route));

function suppressPublicIntakeFullscreenLoader() {
  if (!isPublicIntakeRoute.value) return;
  if (loaderShowTimer) {
    clearTimeout(loaderShowTimer);
    loaderShowTimer = null;
  }
  if (loaderHideTimer) {
    clearTimeout(loaderHideTimer);
    loaderHideTimer = null;
  }
  pageLoading.value = false;
}
if (isPublicIntakeRoute.value) suppressPublicIntakeFullscreenLoader();

function suppressScheduleFullscreenLoader() {
  if (loaderShowTimer) {
    clearTimeout(loaderShowTimer);
    loaderShowTimer = null;
  }
  if (loaderHideTimer) {
    clearTimeout(loaderHideTimer);
    loaderHideTimer = null;
  }
  pageLoading.value = false;
}

const isPayrollRoute=computed(()=>isPayrollWorkspacePath(route.path));
function syncPageLoading(isOn) {
  try {
    if (isPayrollRoute.value || isScheduleRoute.value || isClientWorkspaceRoute.value || isDashboardRoute.value || isLearningRoute.value) {
      suppressScheduleFullscreenLoader();
      return;
    }
    if (isSchoolPortalShellActive.value) {
      suppressSchoolPortalFullscreenLoader();
      return;
    }
    if (isPublicIntakeRoute.value) {
      suppressPublicIntakeFullscreenLoader();
      return;
    }
    if (isOn) {
      if (loaderHideTimer) {
        clearTimeout(loaderHideTimer);
        loaderHideTimer = null;
      }
      if (pageLoading.value || loaderShowTimer) return;
      const showDelay = preferPlatformNavigationLoad.value
        ? PLATFORM_LOADER_SHOW_DELAY_MS
        : LOADER_SHOW_DELAY_MS;
      loaderShowTimer = window.setTimeout(() => {
        loaderShowTimer = null;
        try {
          if (!globalLoading.value || isScheduleRoute.value || isClientWorkspaceRoute.value || isDashboardRoute.value || isLearningRoute.value) return;
          loadingStartedAt = Date.now();
          pageLoading.value = true;
        } catch {
          /* ignore — can race logout teardown */
        }
      }, showDelay);
      return;
    }
    if (loaderShowTimer) {
      clearTimeout(loaderShowTimer);
      loaderShowTimer = null;
    }
    if (!pageLoading.value) return;
    const elapsed = Date.now() - loadingStartedAt;
    const wait = Math.max(0, LOADER_MIN_VISIBLE_MS - elapsed);
    loaderHideTimer = window.setTimeout(() => {
      loaderHideTimer = null;
      try {
        if (!globalLoading.value) {
          pageLoading.value = false;
          preferPlatformNavigationLoad.value = false;
        }
      } catch {
        /* ignore — can race logout teardown */
      }
    }, wait);
  } catch {
    /* ignore — can race logout teardown */
  }
}
watch(globalLoading, syncPageLoading);
watch(isPayrollRoute,()=>syncPageLoading(globalLoading.value),{flush:'sync'});
// Re-evaluate even when a request stays pending across navigation or a tab change.
watch(isScheduleRoute, () => syncPageLoading(globalLoading.value), { flush: 'sync' });
watch(isClientWorkspaceRoute, () => syncPageLoading(globalLoading.value), { flush: 'sync' });
watch(isDashboardRoute, () => syncPageLoading(globalLoading.value), { flush: 'sync' });
watch(isLearningRoute, () => syncPageLoading(globalLoading.value), { flush: 'sync' });
watch(isSchoolPortalShellActive, (active) => {
  if (active) suppressSchoolPortalFullscreenLoader();
});
watch(isPublicIntakeRoute, (active) => {
  if (active) suppressPublicIntakeFullscreenLoader();
});

// Keep the branded loading indicator visible during platform navigation.
let hqNavLoadId = null;
router.beforeEach((to, from) => {
  try {
    const atPlatform = isPlatformContext.value;
    if (
      atPlatform &&
      from?.matched?.length &&
      to.path !== from.path &&
      isPlatformHqRoute(to) &&
      isPlatformHqRoute(from)
    ) {
      preferPlatformNavigationLoad.value = true;
      if (hqNavLoadId) {
        endLoading(hqNavLoadId);
        hqNavLoadId = null;
      }
      hqNavLoadId = beginLoading('Loading…');
    }
  } catch {
    // ignore
  }
});
router.afterEach(() => {
  if (!hqNavLoadId) return;
  const id = hqNavLoadId;
  hqNavLoadId = null;
  // Keep the fullscreen clip up through the remount gap, then release.
  window.setTimeout(() => {
    try {
      endLoading(id);
    } catch {
      // ignore
    }
  }, 280);
});

// ---- Superadmin viewport preview (Desktop/Tablet/Mobile) ----
const PREVIEW_STORAGE_KEY = 'superadminPreviewViewport';

const previewViewport = ref('desktop'); // desktop | tablet | mobile

const loadPreviewViewport = () => {
  try {
    const raw = localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (raw === 'mobile' || raw === 'tablet' || raw === 'desktop') {
      previewViewport.value = raw;
      return;
    }
  } catch {
    // ignore
  }
  previewViewport.value = 'desktop';
};

const applyPreviewToDocument = (viewport) => {
  try {
    // Not strictly required for scoped CSS, but useful for debugging / future global styles.
    document.documentElement.dataset.previewViewport = viewport;
    document.documentElement.dataset.previewNav = viewport === 'desktop' ? 'full' : 'hamburger';
  } catch {
    // ignore
  }
};

const isSuperAdminUser = computed(() => authStore.user?.role === 'super_admin');

const effectivePreviewViewport = computed(() => {
  if (!isSuperAdminUser.value) return 'desktop';
  return previewViewport.value;
});

const onPreviewUpdated = (e) => {
  if (!isSuperAdminUser.value) return;
  const next = e?.detail?.viewport;
  if (next === 'mobile' || next === 'tablet' || next === 'desktop') {
    previewViewport.value = next;
    applyPreviewToDocument(next);
  }
};

watch(effectivePreviewViewport, (next) => {
  applyPreviewToDocument(next);
});

// ---- Brand switcher + nav dropdowns (top-nav) ----
const navLinksWrapperEl = ref(null);
const navLinksCanScroll = ref(false);
const navLinksFadeStart = ref(false);
const navLinksFadeEnd = ref(false);
let navLinksResizeObserver = null;
let navLinksBoundEl = null;

const updateNavLinksScrollState = () => {
  const el = navLinksWrapperEl.value;
  if (!el) {
    navLinksCanScroll.value = false;
    navLinksFadeStart.value = false;
    navLinksFadeEnd.value = false;
    return;
  }
  const maxScroll = el.scrollWidth - el.clientWidth;
  const canScroll = maxScroll > 2;
  navLinksCanScroll.value = canScroll;
  // Edge fades via overlays (not mask-image) — mask + overflow-x scroll
  // was blanking/corrupting the row until a scroll-back forced a repaint.
  navLinksFadeStart.value = canScroll && el.scrollLeft > 2;
  navLinksFadeEnd.value = canScroll && el.scrollLeft < maxScroll - 2;
};

const onNavWheelScroll = (e) => {
  const el = navLinksWrapperEl.value;
  if (!el) return;

  // Let wheel scroll inside open dropdown / flyout panels (e.g. long Digital forms list).
  const scrollable = e.target?.closest?.('.nav-dropdown-menu, .nav-dropdown-group-items');
  if (scrollable) {
    const canScrollY = scrollable.scrollHeight > scrollable.clientHeight + 2;
    const canScrollX = scrollable.scrollWidth > scrollable.clientWidth + 2;
    if ((canScrollY && Math.abs(e.deltaY) > 0) || (canScrollX && Math.abs(e.deltaX) > 0)) {
      return;
    }
  }

  // Only hijack when the nav actually overflows horizontally
  if (el.scrollWidth <= el.clientWidth + 2) return;
  // Prefer native horizontal trackpad gestures; convert vertical wheel to scroll-x.
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  el.scrollLeft += e.deltaY;
  updateNavLinksScrollState();
};

function unbindNavLinksScrollHelpers() {
  if (navLinksBoundEl) {
    navLinksBoundEl.removeEventListener('wheel', onNavWheelScroll);
    navLinksBoundEl.removeEventListener('scroll', updateNavLinksScrollState);
    navLinksBoundEl = null;
  }
  if (navLinksResizeObserver) {
    navLinksResizeObserver.disconnect();
    navLinksResizeObserver = null;
  }
  window.removeEventListener('resize', updateNavLinksScrollState);
}

function bindNavLinksScrollHelpers() {
  unbindNavLinksScrollHelpers();
  const el = navLinksWrapperEl.value;
  if (!el) return;
  navLinksBoundEl = el;
  // Non-passive so vertical wheel can scroll the overflowed nav row.
  el.addEventListener('wheel', onNavWheelScroll, { passive: false });
  el.addEventListener('scroll', updateNavLinksScrollState, { passive: true });
  updateNavLinksScrollState();
  if (typeof ResizeObserver !== 'undefined') {
    navLinksResizeObserver = new ResizeObserver(() => updateNavLinksScrollState());
    navLinksResizeObserver.observe(el);
    // Also watch the inner row so newly mounted links remeasure overflow.
    const inner = el.querySelector('.nav-links');
    if (inner) navLinksResizeObserver.observe(inner);
  }
  window.addEventListener('resize', updateNavLinksScrollState);
}

watch(
  navLinksWrapperEl,
  (el) => {
    if (el) bindNavLinksScrollHelpers();
    else unbindNavLinksScrollHelpers();
  },
  { flush: 'post', immediate: true }
);

const brandMenuOpen = ref(false);
const directoryMenuOpen = ref(false);
/** Collapsible subgroups under Directory (desktop dropdown + mobile sidebar). */
const directorySchedulesNavExpanded = ref(false);
const directorySkillBuildersNavExpanded = ref(false);
const directoryPublicLinksNavExpanded = ref(false);
const directoryClientsNavExpanded = ref(false);
const managementSchoolsNavExpanded = ref(false);
const managementSchoolPortalsNavExpanded = ref(false);
const affiliationsNavExpanded = ref(false);
const directoryAffiliationsNavExpanded = ref(false);
/** Brief double-flash so School Management reads as clickable. */
const schoolMgmtFlashActive = ref(false);
let schoolMgmtFlashTimer = null;
const triggerSchoolMgmtFlash = () => {
  if (schoolMgmtFlashTimer) clearTimeout(schoolMgmtFlashTimer);
  schoolMgmtFlashActive.value = false;
  requestAnimationFrame(() => {
    schoolMgmtFlashActive.value = true;
    schoolMgmtFlashTimer = setTimeout(() => {
      schoolMgmtFlashActive.value = false;
      schoolMgmtFlashTimer = null;
    }, 1200);
  });
};
const directoryPublicLinksLoading = ref(false);
const directoryPublicLinksError = ref('');
const directoryPublicLinksData = ref({
  intakeLinks: [],
  marketingHubs: [],
  providerFinder: null,
  publicEventPages: []
});
const managementMenuOpen = ref(false);
const toolsMenuOpen = ref(false);
const testAccountMenuOpen = ref(false);
const toolsFlyoutCategory = ref('assessments');
const toolsAssignState = ref(null);
const navMenuHoverTimer = ref(null);
const clubManagementMenuOpen = ref(false);
const mobileClubMgmtExpanded = ref(false);
const myClubsMenuOpen = ref(false);
const mobileMyClubsExpanded = ref(false);
const activeSeasonsMenuOpen = ref(false);
const mobileActiveSeasonsExpanded = ref(false);
const engagementMenuOpen = ref(false);

// Mobile sidebar top-level group expansion state (mirrors the top-nav dropdowns:
// Directory / Management / Communications). Kept separate from the
// desktop *MenuOpen refs so opening a mobile group never affects the desktop bar.
const mobileDirectoryExpanded = ref(false);
const mobileManagementExpanded = ref(false);
const mobileCommsExpanded = ref(false);
const mobileToolsExpanded = ref(false);
const mobileDashboardSectionsExpanded = ref(true);

const navDropdownOpen = computed(() => {
  return (
    directoryMenuOpen.value ||
    managementMenuOpen.value ||
    engagementMenuOpen.value ||
    toolsMenuOpen.value ||
    testAccountMenuOpen.value ||
    clubManagementMenuOpen.value ||
    myClubsMenuOpen.value ||
    activeSeasonsMenuOpen.value
  );
});

// Recheck when dropdowns/flyouts change layout width of the link row.
watch(navDropdownOpen, () => nextTick(updateNavLinksScrollState));

const clearNavMenuHoverTimer = () => {
  if (navMenuHoverTimer.value) {
    clearTimeout(navMenuHoverTimer.value);
    navMenuHoverTimer.value = null;
  }
};

let navMenuOpenTimer = null;
const clearNavMenuOpenTimer = () => {
  if (navMenuOpenTimer) {
    clearTimeout(navMenuOpenTimer);
    navMenuOpenTimer = null;
  }
};

const closeAllNavMenus = () => {
  clearNavMenuHoverTimer();
  clearNavMenuOpenTimer();
  brandMenuOpen.value = false;
  directoryMenuOpen.value = false;
  managementMenuOpen.value = false;
  engagementMenuOpen.value = false;
  toolsMenuOpen.value = false;
  clubManagementMenuOpen.value = false;
  myClubsMenuOpen.value = false;
  activeSeasonsMenuOpen.value = false;
  mobileMyClubsExpanded.value = false;
  mobileActiveSeasonsExpanded.value = false;
  mobileClubMgmtExpanded.value = false;
};

const onDocumentClick = () => closeAllNavMenus();

const canSwitchBrand = computed(() => {
  if (!isAuthenticated.value) return false;
  // Super admins can switch Platform <-> any agency.
  if (brandingStore.isSuperAdmin) return true;
  // Multi-agency admins/support can switch between their agencies.
  const list = (agencyStore.userAgencies || []).filter((a) => String(a.organization_type || 'agency').toLowerCase() === 'agency');
  return list.length > 1;
});

const brandAgencies = computed(() => {
  const list = brandingStore.isSuperAdmin ? (agencyStore.agencies || []) : (agencyStore.userAgencies || []);
  return (list || []).filter((a) => String(a.organization_type || 'agency').toLowerCase() === 'agency');
});

const currentBrandLabel = computed(() => {
  if (brandingStore.isSuperAdmin && !agencyStore.currentAgency) return 'Platform';
  return agencyStore.currentAgency?.name || 'Agency';
});

const demoSwitchInFlight = ref(false);
const demoRoleOptions = [
  { role: 'provider', label: 'Provider View' },
  { role: 'provider_plus', label: 'Provider+ View' },
  { role: 'staff', label: 'Staff View' },
  { role: 'support', label: 'Support View' },
  { role: 'admin', label: 'Admin View' },
  { role: 'school_staff', label: 'School Staff View' },
  { role: 'client_guardian', label: 'Guardian View' }
];
const demoAllowlistedEmails = computed(() => {
  const csv = String(import.meta.env.VITE_DEMO_MODE_USER_ALLOWLIST || 'williams@itsco.health');
  return new Set(csv.split(',').map((v) => String(v || '').trim().toLowerCase()).filter(Boolean));
});
const canUseDemoViewSwitch = computed(() => {
  if (!isAuthenticated.value) return false;
  const email = String(authStore.user?.email || '').trim().toLowerCase();
  if (!email) return false;
  return demoAllowlistedEmails.value.has(email);
});
const activeDemoRole = computed(() => String(authStore.user?.role || '').trim().toLowerCase());
const canOpenBrandMenu = computed(() => canSwitchBrand.value || canUseDemoViewSwitch.value);

const toggleBrandMenu = async () => {
  if (!canOpenBrandMenu.value) return;

  // If the list is empty/suspicious, refresh it (can happen after context switches).
  try {
    if (canSwitchBrand.value && brandingStore.isSuperAdmin) {
      const n = Array.isArray(agencyStore.agencies) ? agencyStore.agencies.length : 0;
      // Membership overwrites used to shrink this to 0–1; heal when opening the menu.
      if (n === 0 || n <= 1) {
        await agencyStore.fetchAgencies();
      }
    } else if (canSwitchBrand.value) {
      if (!agencyStore.userAgencies || agencyStore.userAgencies.length === 0) {
        await agencyStore.fetchUserAgencies();
      }
    }
  } catch {
    // ignore
  }

  brandMenuOpen.value = !brandMenuOpen.value;
};

const closeBrandMenu = () => {
  brandMenuOpen.value = false;
};

function applyDirectorySubgroupStateFromRoute() {
  const p = route.path || '';
  const inSchedules = /\/schedule(\/|$)/.test(p) || /\/buildings/.test(p);
  const inSkillBuilders = p.includes('skill-builders');
  const inPublicLinks =
    p.includes('/intake/') ||
    p.includes('/find-provider') ||
    /\/p\/[^/]+/.test(p);
  const overviewOrgType = String(route.query?.orgType || 'school').trim().toLowerCase();
  const inSchoolPortals =
    p.includes('/school-portals') ||
    (p.includes('/schools/overview') && overviewOrgType === 'school');
  const inSchools =
    inSchoolPortals ||
    p.includes('/caseload-hub') ||
    p.includes('/school-clients');
  const inWorkforceOps = p.includes('/workforce-operations');
  const inClients = p.includes('/admin/clients') || p.includes('/client-exchange');
  // Desktop Directory uses right flyouts — don't auto-open a panel from the
  // route (keeps the main list scannable). Mobile accordion still syncs below.
  if (typeof window !== 'undefined' && window.matchMedia('(min-width: 769px)').matches) {
    directorySchedulesNavExpanded.value = false;
    directorySkillBuildersNavExpanded.value = false;
    directoryPublicLinksNavExpanded.value = false;
    directoryClientsNavExpanded.value = false;
    managementSchoolsNavExpanded.value = false;
    managementSchoolPortalsNavExpanded.value = false;
    return;
  }
  directorySchedulesNavExpanded.value = inSchedules;
  directorySkillBuildersNavExpanded.value = inSkillBuilders;
  directoryPublicLinksNavExpanded.value = inPublicLinks;
  directoryClientsNavExpanded.value = inClients;
  managementSchoolsNavExpanded.value = inSchools;
  managementSchoolPortalsNavExpanded.value = inSchoolPortals;
  if (inWorkforceOps || inSchools) {
    mobileManagementExpanded.value = true;
  }
}

/** Desktop Directory: exclusive right-side flyout (one subgroup open at a time). */
function adjustDirectoryFlyoutPanels() {
  if (typeof window === 'undefined') return;
  nextTick(() => {
    const margin = 12;
    document
      .querySelectorAll('.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-items')
      .forEach((panel) => {
        panel.classList.remove('nav-flyout-flip-left');
        panel.style.removeProperty('max-width');
        if (!panel.offsetParent) return;
        const rect = panel.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;
        if (rect.right > window.innerWidth - margin) {
          panel.classList.add('nav-flyout-flip-left');
          const flipped = panel.getBoundingClientRect();
          if (flipped.left < margin) {
            panel.classList.remove('nav-flyout-flip-left');
            panel.style.maxWidth = `${Math.max(280, window.innerWidth - margin * 2)}px`;
          }
        }
      });
  });
}

function setDirectoryFlyout(key) {
  directorySchedulesNavExpanded.value = key === 'schedules';
  directorySkillBuildersNavExpanded.value = key === 'events';
  directoryPublicLinksNavExpanded.value = key === 'public';
  directoryClientsNavExpanded.value = key === 'clients';
  directoryAffiliationsNavExpanded.value = key === 'affiliations';
  if (key === 'public') loadDirectoryPublicLinks();
  if (key) adjustDirectoryFlyoutPanels();
}

function setManagementFlyout(key) {
  managementSchoolsNavExpanded.value = key === 'schools';
  if (key !== 'schools') managementSchoolPortalsNavExpanded.value = false;
  if (key) adjustDirectoryFlyoutPanels();
}

/** School Management row matches other Management flyouts; click toggles the panel. */
function onManagementSchoolMgmtTriggerClick() {
  setManagementFlyout(managementSchoolsNavExpanded.value ? null : 'schools');
}

const toggleDirectoryMenu = () => {
  const next = !directoryMenuOpen.value;
  closeAllNavMenus();
  directoryMenuOpen.value = next;
  if (next) {
    applyDirectorySubgroupStateFromRoute();
  }
};

const toggleDirectoryPublicLinksNav = () => {
  const opening = !directoryPublicLinksNavExpanded.value;
  if (typeof window !== 'undefined' && window.matchMedia('(min-width: 769px)').matches) {
    setDirectoryFlyout(opening ? 'public' : null);
    return;
  }
  directoryPublicLinksNavExpanded.value = opening;
  if (opening) loadDirectoryPublicLinks();
};
const toggleManagementMenu = () => {
  const next = !managementMenuOpen.value;
  closeAllNavMenus();
  managementMenuOpen.value = next;
};
const toggleEngagementMenu = () => {
  const next = !engagementMenuOpen.value;
  closeAllNavMenus();
  engagementMenuOpen.value = next;
};

const ensureToolsFlyoutCategory = () => {
  const cats = toolsNavCategories.value.map((c) => c.id);
  if (!cats.includes(toolsFlyoutCategory.value)) {
    toolsFlyoutCategory.value = cats[0] || 'assessments';
  }
};

const toggleToolsMenu = () => {
  const next = !toolsMenuOpen.value;
  closeAllNavMenus();
  toolsMenuOpen.value = next;
  if (next) ensureToolsFlyoutCategory();
};

const navMenuOpenByKey = {
  directory: directoryMenuOpen,
  management: managementMenuOpen,
  engagement: engagementMenuOpen,
  tools: toolsMenuOpen,
  clubManagement: clubManagementMenuOpen,
  myClubs: myClubsMenuOpen,
  activeSeasons: activeSeasonsMenuOpen
};

const isNavMenuOpen = (key) => Boolean(navMenuOpenByKey[key]?.value);

const openNavMenuByKey = (key) => {
  const menuRef = navMenuOpenByKey[key];
  if (!menuRef) return;
  menuRef.value = true;
  if (key === 'tools') ensureToolsFlyoutCategory();
  if (key === 'directory') {
    applyDirectorySubgroupStateFromRoute();
  }
  if (key === 'management') {
    applyDirectorySubgroupStateFromRoute();
    triggerSchoolMgmtFlash();
  }
};

const closeNavMenuByKey = (key) => {
  const menuRef = navMenuOpenByKey[key];
  if (menuRef) menuRef.value = false;
};

/** Cap badge text so huge counts (e.g. 14817) don't blow the top nav layout. */
const formatNavBadgeCount = (n) => {
  const num = Number(n) || 0;
  if (num <= 0) return '';
  if (num > 99) return '99+';
  return String(num);
};

/**
 * Desktop hover open with a short dwell so sliding across Directory en route to Tools
 * doesn't instantly steal the menu. Click still toggles immediately.
 */
const NAV_HOVER_OPEN_DELAY_MS = 220;
const NAV_HOVER_CLOSE_DELAY_MS = 280;

const onNavMenuEnter = (key) => {
  // User setting: My Settings → Open menus on hover
  if (userPreferencesStore.navHoverMenusEnabled === false) return;
  clearNavMenuHoverTimer();
  clearNavMenuOpenTimer();
  if (isNavMenuOpen(key)) return;
  navMenuOpenTimer = setTimeout(() => {
    navMenuOpenTimer = null;
    if (!isNavMenuOpen(key)) {
      closeAllNavMenus();
      openNavMenuByKey(key);
    }
  }, NAV_HOVER_OPEN_DELAY_MS);
};

const onNavMenuLeave = (key) => {
  if (userPreferencesStore.navHoverMenusEnabled === false) return;
  clearNavMenuOpenTimer();
  clearNavMenuHoverTimer();
  navMenuHoverTimer.value = setTimeout(() => {
    closeNavMenuByKey(key);
    navMenuHoverTimer.value = null;
  }, NAV_HOVER_CLOSE_DELAY_MS);
};

const toolsNavCategories = computed(() => {
  return TOOLS_CATEGORIES.filter((cat) => {
    if (cat.id === 'games') return canSeeGamesNav.value;
    return true;
  });
});

const assessmentToolsForNav = computed(() => {
  const uid = authStore.user?.id || authStore.user?.userId || 'anon';
  const overrides = getToolOverrides(uid);
  return ASSESSMENT_TOOLS.map((t) => applyToolOverride(t, overrides[t.id]));
});
const aiToolsForNav = computed(() => {
  const uid = authStore.user?.id || authStore.user?.userId || 'anon';
  const overrides = getToolOverrides(uid);
  const flags = parseAgencyFeatureFlags(agencyStore.currentAgency?.feature_flags);
  const agencyId = Number(agencyStore.currentAgency?.id || 0);
  const role = String(user.value?.role || authStore.user?.role || '').toLowerCase();
  return getAiToolsForNav()
    .map((t) => applyToolOverride(t, overrides[t.id]))
    .filter((t) => {
      if (t.id !== 'session-recording') return true;
      if (!isSessionRecordingEnabledForAgencyFlags(flags)) return false;
      return canUseSessionRecordingRole({ role, agencyId });
    });
});

const toolsAgencyId = computed(
  () => agencyStore.currentAgency?.id || agencyStore.currentAgency?.value?.id || user.value?.agencyId
);

const registryGames = ref([]);

const catalogGamesForNav = computed(() =>
  (registryGames.value || []).filter((a) => isToolsCatalogActivity(a))
);

const loadRegistryGames = async () => {
  if (!authStore.isAuthenticated) {
    registryGames.value = [];
    return;
  }
  try {
    const agencyId = agencyStore.currentAgency?.id || agencyStore.currentAgency?.value?.id || user.value?.agencyId;
    const role = String(user.value?.role || '').toLowerCase();
    const list = await listActivities({
      agencyId,
      includePlanned: role === 'super_admin' ? 'true' : undefined,
      includeDisabled: role === 'super_admin' ? 'true' : undefined
    });
    registryGames.value = list;
  } catch (err) {
    console.warn('[games-nav] failed to load activity registry', err);
    // Fallback so Thought Explorer remains reachable if API/migration is not applied yet
    registryGames.value = [
      {
        id: 'thought-explorer',
        displayName: 'Thought Explorer',
        status: 'live_current',
        launchMode: 'standalone',
        entryUrl: '/games-content/thought-explorer-main/dist/index.html'
      }
    ];
  }
};

const openRegistryGame = (game) => {
  toolsMenuOpen.value = false;
  if (isEmbeddedSessionActivity(game)) {
    router.push(orgTo(`/counseling/practice/${encodeURIComponent(game.id)}`));
    return;
  }
  launchActivity(game, { mode: 'standalone' });
};

const openRegistryGameInSession = (game) => {
  toolsMenuOpen.value = false;
  router.push(orgTo('/counseling'));
};

const openToolsHubTab = (tab) => {
  toolsMenuOpen.value = false;
  router.push(toolsAidsHubLocation(tab, orgTo)).catch(() => {});
};

const openToolsAssessment = (tool) => {
  toolsMenuOpen.value = false;
  const url = getAssessmentPublicUrl(window.location.origin, tool.path, navBucketSlug.value || '');
  window.open(url, '_blank', 'noopener,noreferrer');
};

const copyToolsAssessmentLink = async (tool) => {
  const url = getAssessmentPublicUrl(window.location.origin, tool.path, navBucketSlug.value || '');
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // ignore
  }
};

const gameAsToolsAssignTool = (game) => ({
  id: game.id,
  title: game.displayName || game.id,
  openUrl: resolveStandaloneUrl(game) || ''
});

const copyToolsGameLink = async (game) => {
  const url = resolveStandaloneUrl(game);
  if (!url) return;
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // ignore
  }
};

const openToolsAi = async (tool) => {
  if (tool.status === 'coming_soon' || !tool.routePath) return;
  toolsMenuOpen.value = false;
  const query = {};
  if (tool.id === 'note-aid') {
    const { fromIndirectSession } = await ensureHourlySessionForNoteAid();
    if (fromIndirectSession) {
      query.fromIndirectSession = '1';
      query.launchIntent = 'note';
    }
  }
  router.push({ path: orgTo(tool.routePath), query }).catch(() => {});
};

const copyToolsAiLink = async (tool) => {
  if (!tool.routePath) return;
  const path = orgTo(tool.routePath);
  const url = `${window.location.origin}${path.startsWith('/') ? path : `/${path}`}`;
  try {
    await navigator.clipboard?.writeText(url);
  } catch {
    // ignore
  }
};

const openToolsAssign = (kind, tool) => {
  toolsMenuOpen.value = false;
  toolsAssignState.value = { kind, tool };
};

const goToolsScheduleWithTool = (toolLabel) => {
  toolsMenuOpen.value = false;
  router.push({
    path: orgTo('/workforce-operations'),
    query: { tool: String(toolLabel || '').slice(0, 80) }
  });
};

const pushWithSlug = (slug) => {
  const slugNorm = String(slug || '').trim().toLowerCase();
  const hostPortal = String(brandingStore.portalHostPortalUrl || '').trim().toLowerCase();
  const flatHost = Boolean(hostPortal && slugNorm && hostPortal === slugNorm);

  const full = route.fullPath || '/';
  const [pathPart, queryPart] = String(full).split('?');
  const currentSlug = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug : null;

  let nextPath = pathPart;
  if (currentSlug) {
    const oldPrefix = `/${currentSlug}`;
    if (nextPath === oldPrefix) nextPath = `/${slug}`;
    else if (nextPath.startsWith(`${oldPrefix}/`)) nextPath = `/${slug}${nextPath.slice(oldPrefix.length)}`;
    else nextPath = `/${slug}${nextPath}`;
  } else {
    nextPath = `/${slug}${nextPath}`;
  }

  if (flatHost) {
    const p = `/${slug}`;
    if (nextPath === p) nextPath = '/';
    else if (nextPath.startsWith(`${p}/`)) {
      const tail = nextPath.slice(p.length) || '/';
      if (tail === '/provider-mobile' || tail.startsWith('/provider-mobile/')) {
        nextPath = `${p}${tail}`;
      } else {
        nextPath = tail;
      }
    }
  }

  router.push(queryPart ? `${nextPath}?${queryPart}` : nextPath);
};

const stripSlug = () => {
  const currentSlug = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug : null;
  if (!currentSlug) return;

  const full = route.fullPath || '/';
  const [pathPart, queryPart] = String(full).split('?');
  const oldPrefix = `/${currentSlug}`;

  let nextPath = pathPart;
  if (nextPath === oldPrefix) nextPath = '/';
  else if (nextPath.startsWith(`${oldPrefix}/`)) nextPath = nextPath.slice(oldPrefix.length) || '/';

  router.push(queryPart ? `${nextPath}?${queryPart}` : nextPath);
};

const isScheduleSurfacePath = (path) => {
  const p = String(path || '');
  return /\/(my-schedule|schedule)(\/|$)/i.test(p)
    || /\/buildings\/schedule/i.test(p)
    || /\/provider-mobile\/schedule/i.test(p)
    || /\/office\/schedule/i.test(p)
    || (/\/dashboard(\/|$)/i.test(p) && String(route.query?.tab || '') === 'my_schedule');
};

/** Admin/work pages where tenant switch should keep you on the same screen. */
const isPreservableWorkSurfacePath = (path) => {
  const p = String(path || '');
  // Any nested /admin/... page (not bare /admin or /:slug/admin)
  if (/\/admin\/.+/i.test(p)) return true;
  if (/\/(tickets|my-learning|on-demand-training)(\/|$)/i.test(p)) return true;
  return false;
};

/**
 * Keep the current deep page and only change tenant slug.
 * Avoids pushWithSlug's host-portal "flat" stripping, which was bouncing course
 * builder URLs from /itsco/admin/modules/... back to unscoped /admin/modules/...
 */
const ORGANIZATION_ROUTE_NAME_MAP = {
  CourseBuilder: 'OrganizationCourseBuilder',
  ModuleManager: 'OrganizationModuleManager',
  ModuleContentEditor: 'OrganizationModuleContentEditor',
  Module: 'OrganizationModule',
  MyLearning: 'OrganizationMyLearning',
  OnDemandModuleView: 'OrganizationOnDemandModuleView',
  OnDemandTrainingLibrary: 'OrganizationOnDemandTrainingLibrary'
};

const stayOnSurfaceWithTenantSlug = (slug) => {
  const slugNorm = String(slug || '').trim().toLowerCase();
  if (!slugNorm) return;

  const currentSlug = typeof route.params.organizationSlug === 'string'
    ? String(route.params.organizationSlug).trim().toLowerCase()
    : '';

  // Already on this tenant's scoped URL — do not navigate.
  if (currentSlug && currentSlug === slugNorm) return router.replace({ path: route.path, query: route.query, hash: route.hash, force: true });

  const routeName = route.name ? String(route.name) : '';
  if (routeName && (currentSlug || ORGANIZATION_ROUTE_NAME_MAP[routeName])) {
    const nextName = currentSlug
      ? routeName
      : (ORGANIZATION_ROUTE_NAME_MAP[routeName] || routeName);
    router.push({
      name: nextName,
      params: { ...route.params, organizationSlug: slugNorm },
      query: { ...route.query }
    }).catch(() => {});
    return;
  }

  // Unscoped fallback: prefix without flat-host stripping.
  const bare = currentSlug
    ? String(route.path || '/').replace(new RegExp(`^/${currentSlug}(?=/|$)`, 'i'), '') || '/'
    : String(route.path || '/');
  const nextPath = `/${slugNorm}${bare.startsWith('/') ? bare : `/${bare}`}`;
  router.push({ path: nextPath, query: { ...route.query } }).catch(() => {});
};

const selectAgencyBrand = async (a) => {
  try {
    closeBrandMenu();
    if (!a) return;
    if (brandingStore.isSuperAdmin) {
      await openTenantWorkspace(a, router);
      return;
    }
    const full = a;
    const slug = full.slug || full.portal_url;
    if (!slug) return;
    const slugNorm = String(slug).trim().toLowerCase();
    const currentSlug = typeof route.params.organizationSlug === 'string'
      ? String(route.params.organizationSlug).trim().toLowerCase()
      : '';
    const alreadyThisTenant =
      Number(agencyStore.currentAgency?.id) === Number(full.id)
      && (!currentSlug || currentSlug === slugNorm);

    agencyStore.chooseOrganization(full);

    // Tenant selection must restore that org's theme (never leave Platform HQ palette/dark shell).
    try {
      brandingStore.setActiveRouteSlug(slugNorm);
      brandingStore.syncDocumentThemeFromSelectedAgency({ skipRouteSlugGuard: true });
      // Refresh logos/icons too — color sync alone leaves a stale portalAgency mark
      // (e.g. NLU brain stuck after returning to ITSCO on the same host).
      brandingStore.fetchAgencyTheme(slugNorm).catch(() => {});
    } catch {
      // ignore
    }

    // Re-selecting the active tenant while already on its surface: no navigation.
    if (alreadyThisTenant && isPreservableWorkSurfacePath(route.path)) {
      return router.replace({ path: route.path, query: route.query, hash: route.hash, force: true });
    }

    // Stay on schedule / My Schedule when switching brand there — never bounce to admin.
    // Appointment editors also use a local tenant field and must not hard-navigate.
    if (isScheduleSurfacePath(route.path)) {
      if (route.params.organizationSlug) {
        if (currentSlug === slugNorm) return router.replace({ path: route.path, query: route.query, hash: route.hash, force: true });
        const nextParams = { ...route.params, organizationSlug: slugNorm };
        router.push({ name: route.name, params: nextParams, query: route.query }).catch(() => {});
        return;
      }
      // Unscoped schedule: agency context already updated; keep the current page.
      return;
    }

    // Deep admin/work surfaces (course builder, modules list, tickets, etc.): keep the
    // same page and only swap tenant slug — do not bounce to tenant admin home.
    if (isPreservableWorkSurfacePath(route.path)) {
      stayOnSurfaceWithTenantSlug(slugNorm);
      return;
    }

    pushWithSlug(slugNorm);
  } catch (error) {
    window.alert(error?.message || 'Could not open the tenant workspace.');
  }
};

const selectPlatformBrand = async () => {
  closeBrandMenu();
  closeAllNavMenus();
  closeMobileMenu();
  if (brandingStore.isSuperAdmin) await openPlatformWorkspace(router);
};

const switchDemoView = async (nextRole) => {
  if (demoSwitchInFlight.value) return;
  const normalizedRole = String(nextRole || '').trim().toLowerCase();
  if (!normalizedRole) return;
  const activeAgencyId = Number(agencyStore.currentAgency?.id || 0);
  if (!activeAgencyId) {
    window.alert('Choose a brand/agency first, then switch demo view.');
    return;
  }
  demoSwitchInFlight.value = true;
  try {
    const response = await api.post('/auth/demo/switch-view', {
      role: normalizedRole,
      agencyId: activeAgencyId
    });
    const payload = response?.data || {};
    if (payload.user) {
      authStore.setAuth(payload.token || null, payload.user, payload.sessionId || null);
    }
    if (payload.selectedAgency) {
      agencyStore.setCurrentAgency(payload.selectedAgency);
      const slug = payload.selectedAgency.slug || payload.selectedAgency.portal_url;
      if (slug) pushWithSlug(slug);
    }
    closeBrandMenu();
  } catch (error) {
    const msg = error?.response?.data?.error?.message || 'Failed to switch demo view.';
    window.alert(msg);
  } finally {
    demoSwitchInFlight.value = false;
  }
};

const closeMobileMenu = () => {
  mobileMenuOpen.value = false;
  mobileClubMgmtExpanded.value = false;
  mobileMyClubsExpanded.value = false;
  mobileActiveSeasonsExpanded.value = false;
  affiliationsNavExpanded.value = false;
};

const { openAsk: openAskAssistant } = useAskAssistant();

const openAssistantFromMobile = () => {
  closeMobileMenu();
  openAskAssistant('', 'ask');
};

const affiliationMembershipOrgs = computed(() => {
  const fromUser = Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : [];
  const fromAgencies = Array.isArray(agencyStore.agencies) ? agencyStore.agencies : [];
  return fromUser.length ? fromUser : fromAgencies;
});

const affiliationPortalLinks = computed(() => {
  return listNestedPortalOrgs(affiliationMembershipOrgs.value).map((org) => {
    const nav = resolveNestedOrgNavigation(org, affiliationMembershipOrgs.value);
    return {
      id: Number(org.id || 0),
      name: String(org.name || 'Organization').trim(),
      typeLabel: nestedOrganizationTypeLabel(org),
      path: nav.path,
      org,
      nav
    };
  }).filter((row) => row.id > 0 && row.path);
});

// Affiliations removed from Directory — open nested orgs via school/program portal UIs instead.
const showAffiliationsNav = computed(() => false);

const openAffiliationPortalLink = async (row) => {
  if (!row?.org) return;
  const nav = row.nav || resolveNestedOrgNavigation(row.org, affiliationMembershipOrgs.value);
  try {
    if (nav.setCurrentAgencyToNested) {
      const hydrated = await agencyStore.hydrateAgencyById?.(row.org.id);
      agencyStore.setCurrentAgency(hydrated || row.org);
    } else if (nav.setCurrentAgencyToParent && nav.parent) {
      agencyStore.setCurrentAgency(nav.parent);
    }
  } catch {
    if (nav.parent) agencyStore.setCurrentAgency(nav.parent);
  }
  closeAllNavMenus();
  closeMobileMenu();
  if (nav.path) await router.push(nav.path);
};

const closeClubManagementMenu = () => {
  clubManagementMenuOpen.value = false;
  closeMobileMenu();
};

const closeMyClubsMenu = () => {
  myClubsMenuOpen.value = false;
  mobileMyClubsExpanded.value = false;
  closeMobileMenu();
};

const closeActiveSeasonsMenu = () => {
  activeSeasonsMenuOpen.value = false;
  mobileActiveSeasonsExpanded.value = false;
  closeMobileMenu();
};

watch(mobileMenuOpen, (open) => {
  if (open) {
    applyDirectorySubgroupStateFromRoute();
  }
});

watch(() => route.path, () => {
  clubManagementMenuOpen.value = false;
  myClubsMenuOpen.value = false;
  mobileMyClubsExpanded.value = false;
  activeSeasonsMenuOpen.value = false;
  mobileActiveSeasonsExpanded.value = false;
});

// Navigation title - only show if it's not "PlotTwistCo" and there's a valid platform template name.
// Hidden on SSTC / club portals: the logo alone + context bar serves as identity there.
const navTitleText = computed(() => {
  if (isSummitStatsChallengeChrome.value) return null;
  const term = (brandingStore.peopleOpsTerm || '').trim();
  const orgName = brandingStore.displayName || brandingStore.platformBranding?.organization_name || '';
  const title = brandingStore.navigationTitle || (term ? `${orgName} ${term}`.trim() : orgName.trim());
  if (!title || title.includes('PlotTwistCo')) {
    return null;
  }
  if (!orgName || orgName === 'PlotTwistCo') {
    return null;
  }
  return title;
});

const isLoginEntry = computed(() => isSessionEntryRoute(route));
const isAuthenticated = computed(() => authStore.isAuthenticated && !isLoginEntry.value && !applicantInterviewMode.value);

const passwordExpiryBannerDismissed = ref(false);
const showPasswordExpiryBanner = computed(() =>
  isAuthenticated.value &&
  !passwordExpiryBannerDismissed.value &&
  user.value?.passwordExpiresSoon === true &&
  !user.value?.requiresPasswordChange
);
const dismissPasswordExpiryBanner = () => { passwordExpiryBannerDismissed.value = true; };
const sessionSettingsKey = computed(() => {
  const raw =
    agencyStore.currentAgency?.session_settings_json ??
    agencyStore.currentAgency?.sessionSettings ??
    null;
  if (!raw) return '';
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw);
  } catch {
    return '';
  }
});
const user = computed(() => authStore.user);

const userAgenciesListForSurface = computed(() => {
  const u = user.value;
  const fromUser = Array.isArray(u?.agencies) ? u.agencies : [];
  if (fromUser.length) return fromUser;
  const fromStore = agencyStore.userAgencies?.value ?? agencyStore.userAgencies;
  return Array.isArray(fromStore) ? fromStore : [];
});

const showSstcSurfaceSwitcher = computed(() => {
  if (!isAuthenticated.value || isStandalonePwa()) return false;
  const orgs = userAgenciesListForSurface.value;
  if (orgs.length < 2) return false;
  const cur = agencyStore.currentAgency?.value ?? agencyStore.currentAgency ?? null;
  const summitSlug = resolveSummitStatsSlug({
    organizationContext: organizationStore.organizationContext || null,
    currentAgency: cur,
    orgs
  });
  return isDualHomedSummitUser({ summitSlug, orgs });
});

const sstcSurfaceSelectValue = computed(() => {
  const stored = getSstcSurfaceChoice();
  if (stored === 'work' || stored === 'summit') return stored;
  const slug = String(route.params?.organizationSlug || '').trim().toLowerCase();
  if (isSummitPlatformRouteSlug(slug)) return 'summit';
  return 'work';
});

const onSstcSurfaceSelect = async (e) => {
  const v = String(e?.target?.value || '');
  if (v !== 'work' && v !== 'summit') return;
  setSstcSurfaceChoice(v);
  const orgs = userAgenciesListForSurface.value;
  const cur = agencyStore.currentAgency?.value ?? agencyStore.currentAgency ?? null;
  const curId = Number(cur?.id || 0);
  if (v === 'work') {
    const workOrgs = orgs.filter((o) => !isSummitScopedOrg(o));
    const prefId = getPreferredWorkAgencyId();
    const pick =
      (cur && !isSummitScopedOrg(cur) && workOrgs.some((o) => Number(o.id) === curId) ? cur : null) ||
      (prefId ? workOrgs.find((o) => Number(o?.id) === prefId) : null) ||
      workOrgs[0];
    if (pick?.id) {
      setPreferredWorkAgencyId(Number(pick.id));
      agencyStore.chooseOrganization(pick);
    }
  } else {
    const summitOrgs = orgs.filter((o) => isSummitScopedOrg(o));
    const pick =
      (cur && isSummitScopedOrg(cur) && summitOrgs.some((o) => Number(o.id) === curId) ? cur : null) ||
      summitOrgs.find(
        (o) => String(o?.organization_type || o?.organizationType || '').toLowerCase() === 'affiliation'
      ) ||
      summitOrgs[0];
    if (pick) agencyStore.setCurrentAgency(pick);
  }
  mobileMenuOpen.value = false;
  await router.replace(getDashboardRoute());
};

const hideGlobalNavForSchoolStaff = computed(() => {
  const path = String(route.path || '');
  // Public digital forms — full-screen participant experience (guest or admin preview).
  if (
    route.meta?.hideNav === true ||
    /^\/(?:intake|i|preferences-form)\/[^/]+/.test(path) ||
    /^\/registration-receipt\/[^/]+/.test(path) ||
    /^\/public\/hiring\/reference\/[^/]+/.test(path) ||
    /^\/office-intake\/[^/]+/.test(path) ||
    /\/office-intake$/.test(path) ||
    /\/school-referral(?:\/|$)/.test(path) ||
    /^\/join\//.test(path) ||
    /\/join\/(?:counseling|tutoring|coaching|consulting)(?:\/|$)/.test(path) ||
    /^\/careers(\/|$)/.test(path)
  ) {
    return true;
  }
  // School-onboarding Hogwarts demo mounts the real School Portal shell — hide platform chrome.
  if (/^\/school-onboarding\/demo\/?$/i.test(path) || route.name === 'SchoolOnboardingStandaloneDemo') {
    return true;
  }
  if (/^\/school-onboarding\/[^/]+\/demo\/?$/i.test(path) || route.name === 'SchoolOnboardingDemo') {
    return true;
  }
  if (!isAuthenticated.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  // School staff should only use the School Portal UX (no global nav / personal dashboard).
  if (role === 'school_staff') return true;
  // Client / guardian accounts use the family portal, not staff chrome (presence, chats, etc.).
  if (role === 'client_guardian' || role === 'guardian' || role === 'client') return true;
  // Admins/providers opening a school portal: hide tenant My Dashboard chrome.
  if (isSchoolPortalShellActive.value) return true;
  // Life coach / consultant verticals use their own sidebar shells (no typical header).
  const orgType = String(
    organizationStore.organizationContext?.organizationType ||
      agencyStore.currentAgency?.organization_type ||
      agencyStore.currentAgency?.organizationType ||
      ''
  ).toLowerCase();
  if (orgType === 'life_coach' || orgType === 'consultant') return true;
  // Plot Twist HQ chrome only in Platform context (no tenant selected).
  // If a tenant is selected, keep that tenant's global nav even for superadmins.
  if ((role === 'super_admin' || role === 'superadmin') && String(route.query?.classic || '') !== '1') {
    const inPlatformContext = agencyStore.platformMode || !agencyStore.currentAgency;
    if (!inPlatformContext) return false;
    if (String(route.params?.organizationSlug || '').trim()) return false;
    const path = String(route.path || '');
    const onHqHome = path === '/admin' || path === '/admin-dashboard';
    const onPersonalDashboard = path === '/dashboard';
    const onUnscopedHqSurface = route.meta?.platformCommandCenter === true;
    if (onHqHome || onPersonalDashboard || onUnscopedHqSurface) return true;
  }
  return false;
});

/** Team-meeting / supervision join rooms + Quick View — hide app chrome that squeezes mobile layout. */
const secureCommunicationRouteExcluded = computed(() => isSecureCommunicationRouteExcluded(route));
const isImmersiveJoinRoute = computed(() => {
  if (clinicalWorkspaceActive.value) return true;
  if (['AdaptiveJoinHub','AdaptiveJoinService','OrganizationAdaptiveJoinAlt','OrganizationAdaptiveJoinService'].includes(route.name)) return true;
  if (route.path.startsWith('/schoolcarebridge') || route.meta?.publicQuickView === true || route.meta?.publicMarketingHub === true || route.meta?.publicPageDesignPreview === true) return true;
  const path = String(route.path || '');
  return (
    path.startsWith('/quick-view/')
    || /^\/interview\/[^/]+\/video\//.test(path)
    || /\/join\/(?:team-meeting|supervision)\//.test(path)
  );
});

// Mount Momentum Stickies only after auth+addon settle and setup finishes.
// Prevents post-login races (and any remaining TDZ) from crashing the login redirect chain.
const momentumStickiesShellReady = ref(false);
watch(
  [isAuthenticated, momentumListEnabled, hideGlobalNavForSchoolStaff, isImmersiveJoinRoute],
  ([auth, enabled, hideNav, immersive]) => {
    if (auth && enabled && !hideNav && !immersive) {
      void nextTick(() => {
        momentumStickiesShellReady.value = true;
      });
      return;
    }
    momentumStickiesShellReady.value = false;
  },
  { flush: 'post', immediate: true }
);
const showMomentumStickiesShell = computed(
  () =>
    momentumStickiesShellReady.value &&
    isAuthenticated.value &&
    momentumListEnabled.value &&
    !hideGlobalNavForSchoolStaff.value &&
    !isImmersiveJoinRoute.value
);

const capabilities = computed(() => user.value?.capabilities || null);
const hasCapability = (key) => {
  const caps = capabilities.value;
  // Backward-compat: if capabilities are not present yet, don't hide UI.
  if (!caps || typeof caps !== 'object') return true;
  const keys = Object.keys(caps);
  if (keys.length === 0) return true;
  return !!caps?.[key];
};
const isAdmin = computed(() => {
  const role = user.value?.role;
  return role === 'admin' || role === 'super_admin' || role === 'support';
});

const isAdminLike = computed(() => {
  const role = String(user.value?.role || '').toLowerCase();
  return role === 'admin' || role === 'super_admin' || role === 'superadmin' || role === 'support';
});

/** Desktop top-bar word links/dropdowns — only admin / super_admin / support. */
const showDesktopHeaderWordNav = computed(() => isAdminLike.value);

/** Label for the always-visible desktop My Dashboard link (non-admin top bar). */
const desktopMyDashboardLabel = computed(() => {
  if (isSscClubManager.value) return 'Manager Dashboard';
  if (isPrivilegedPortalUser.value) return 'My Dashboard';
  return 'Dashboard';
});

const isTrueAdmin = computed(() => {
  const role = user.value?.role;
  return role === 'admin' || role === 'super_admin';
});

// SSTC/affiliation context: current org is a club (affiliation). Simplified nav: Team Lead Dashboards, Schedule, Members, Settings.
const isAffiliationContext = computed(() => {
  const t = String(agencyStore.currentAgency?.organization_type || '').toLowerCase();
  return t === 'affiliation';
});

const canSeeClientsManagementNav = computed(
  () => (isAdmin.value || user.value?.role === 'provider') && !isAffiliationContext.value
);
const canSeeClientExchangeNavLink = computed(
  () => canSeeClientExchangeNav(user.value?.role) && !isAffiliationContext.value
);
const canSeeOfficeClientManagementNav = computed(() => {
  if (isAffiliationContext.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  return [
    'admin',
    'super_admin',
    'support',
    'staff',
    'provider_plus',
    'clinical_practice_assistant'
  ].includes(role);
});
const canSeeClientsNavGroup = computed(
  () =>
    canSeeClientsManagementNav.value
    || canSeeClientExchangeNavLink.value
    || canSeeOfficeClientManagementNav.value
);

const isSscSstcTenant = computed(() => {
  const routeSlug = String(route.params?.organizationSlug || '').trim().toLowerCase();
  const agencySlug = String(agencyStore.currentAgency?.slug || agencyStore.currentAgency?.portal_url || '').trim().toLowerCase();
  const slug = routeSlug || agencySlug;
  return isSummitPlatformRouteSlug(slug);
});

/** Summit club managers (including assistant managers): dedicated dashboard + manager nav. */
const isSscClubManager = computed(() => {
  if (!isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  return role === 'club_manager' || role === 'assistant_manager';
});

/** Club name + team row below the navbar (SSTC / club portals only). */
const showSummitStatsClubContextBar = computed(() => {
  if (!isSummitStatsChallengeChrome.value || hideGlobalNavForSchoolStaff.value) return false;
  const a = agencyStore.currentAgency;
  if (!a?.id) return false;
  if (isBookClubAgency(a)) return false;
  const t = String(a.organization_type || a.organizationType || '').toLowerCase();
  return t === 'affiliation';
});

const canSeeFullPortalNav = computed(() => {
  // Full Directory / Management menus for backoffice and operations roles.
  // Limited-access users (payroll/hiring-only, plain supervisors) should not see it.
  if (isSscSstcTenant.value) return false;
  const role = user.value?.role;
  return (
    role === 'admin' ||
    role === 'super_admin' ||
    role === 'support' ||
    role === 'clinical_practice_assistant' ||
    role === 'provider_plus'
  );
});

/** Organization Library in Directory for roles that see Directory. */
const canSeeLibraryNav = computed(
  () =>
    canSeeFullPortalNav.value &&
    hasCapability('canViewLibrary') &&
    !hideGlobalNavForSchoolStaff.value
);

/** Referral directory in Directory / Management menus: only under `canSeePortalNav && canSeeFullPortalNav` parents; excludes affiliation. */
const canSeeReferralDirectoryNavLink = computed(() => canSeeFullPortalNav.value && !isAffiliationContext.value);

const parseFeatureFlags = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw || {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
};

const isTruthyFlag = (v) => {
  if (v === true || v === 1) return true;
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
};

const currentAgencyFeatureFlags = computed(() => {
  const a = agencyStore.currentAgency;
  return parseFeatureFlags(a?.feature_flags);
});

/** True when the current tenant has the People Operations add-on enabled. */
const hasPeopleOpsFeature = computed(() =>
  isTruthyFlag(currentAgencyFeatureFlags.value?.peopleOpsEnabled)
);

/** True when the current tenant has the Hiring Process add-on enabled. */
const hasHiringFeature = computed(() =>
  isTruthyFlag(currentAgencyFeatureFlags.value?.hiringEnabled)
);

/** Super admins always see Games. Other users need per-user games entitlement. */
const canSeeGamesNav = computed(() => {
  if (!authStore.isAuthenticated) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isSummitStatsChallengeChrome.value) return false;
  if (isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  if (role === 'super_admin') return true;
  return isTruthyFlag(user.value?.has_games_access) || isTruthyFlag(user.value?.hasGamesAccess);
});

/** Tools mega-menu: only roles that get the full top portal navigation. */
const canSeeToolsNav = computed(() => {
  if (!authStore.isAuthenticated) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isSummitStatsChallengeChrome.value) return false;
  if (isSscSstcTenant.value) return false;
  return canSeeFullPortalNav.value;
});

function syncRegistryGamesNav(v) {
  if (v) loadRegistryGames();
  else registryGames.value = [];
}
watch(canSeeGamesNav, syncRegistryGamesNav);

/** School Portals nav (Overview + All school portals). Same roles as prior School Overview links; gated by platform + tenant flags. */
const canSeeSchoolPortalsNav = computed(() => {
  if (!authStore.isAuthenticated) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isSummitStatsChallengeChrome.value) return false;
  if (isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  if (!(role === 'super_admin' || isAdmin.value)) return false;
  if (isAffiliationContext.value) return false;
  const agency = agencyStore.currentAgency?.value || agencyStore.currentAgency || {};
  const pb = brandingStore.platformBranding || {};
  return canAccessSchoolPortalsSurfaces({
    userRole: user.value?.role,
    agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
  });
});

/** School Clients: same platform + tenant gate as School Portals; includes staff (prior nav behavior). */
const canSeeSchoolClientsNav = computed(() => {
  if (!authStore.isAuthenticated) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isSummitStatsChallengeChrome.value) return false;
  if (isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  if (!(role === 'super_admin' || isAdmin.value || role === 'staff')) return false;
  if (isAffiliationContext.value) return false;
  const agency = agencyStore.currentAgency?.value || agencyStore.currentAgency || {};
  const pb = brandingStore.platformBranding || {};
  return canAccessSchoolPortalsSurfaces({
    userRole: user.value?.role,
    agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
  });
});

/** Program tab of school overview: show when either school portals or Skill Builders school program is provisioned. */
const canSeeProgramOverviewNav = computed(() => {
  if (!authStore.isAuthenticated) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isSummitStatsChallengeChrome.value) return false;
  if (isSscSstcTenant.value) return false;
  if (!(user.value?.role === 'super_admin' || isAdmin.value)) return false;
  if (isAffiliationContext.value) return false;
  const agency = agencyStore.currentAgency?.value || agencyStore.currentAgency || {};
  const pb = brandingStore.platformBranding || {};
  const opts = {
    userRole: user.value?.role,
    agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
  };
  return (
    canAccessSchoolPortalsSurfaces(opts) || canAccessSkillBuildersSchoolProgramSurfaces(opts)
  );
});

const showBookClubPortalLink = computed(() => {
  if (!authStore.isAuthenticated) return false;
  if (isSummitStatsChallengeChrome.value) return false;
  if (isSscSstcTenant.value) return false;
  const pathSlug = String(route.params?.organizationSlug || '').trim().toLowerCase();
  if (isSummitPlatformRouteSlug(pathSlug)) return false;
  return isTruthyFlag(currentAgencyFeatureFlags.value?.bookClubEnabled);
});

const noteAidEnabled = computed(() => isTruthyFlag(currentAgencyFeatureFlags.value?.noteAidEnabled));
const canUseAgencyCampaigns = computed(() => {
  if (isSscSstcTenant.value) return false;
  const enabled = isTruthyFlag(currentAgencyFeatureFlags.value?.agency_campaigns_enabled);
  if (!enabled) return false;
  const r = user.value?.role;
  return (
    isAdmin.value ||
    r === 'support' ||
    r === 'staff' ||
    r === 'super_admin' ||
    r === 'clinical_practice_assistant' ||
    r === 'provider_plus'
  );
});
const canUseCommunicationsCenter = computed(() => {
  if (isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  return role === 'admin' || role === 'support' || role === 'super_admin';
});
const canUseStandaloneTickets = computed(() => String(user.value?.role || '').toLowerCase() === 'school_staff' || canAccessTicketDesk(user.value, agencyStore.currentAgency?.id));

const canUseEngagementFeed = computed(() => {
  if (isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  // Engagement Feed lives under Communications Center for admin/support;
  // other roles no longer get a top-nav feed entry.
  return canUseCommunicationsCenter.value || (
    role === 'clinical_practice_assistant' ||
    role === 'provider_plus' ||
    role === 'schedule_manager' ||
    role === 'provider' ||
    role === 'staff' ||
    role === 'school_staff'
  );
});
const canUseChats = computed(() => {
  if (isSscSstcTenant.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  const messagingRole =
    canUseCommunicationsCenter.value ||
    role === 'clinical_practice_assistant' ||
    role === 'provider_plus' ||
    role === 'schedule_manager' ||
    role === 'provider' ||
    role === 'staff' ||
    role === 'school_staff';
  return messagingRole && hasCapability('canUseChat');
});
const showSscMessagesLink = computed(() => {
  return isAuthenticated.value && isSscSstcTenant.value && hasCapability('canUseChat');
});
// Must be declared before showEngagementMenu (watch(..., { immediate: true }) evaluates it during setup).
const canShowScheduleTopNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  return isTrueAdmin.value && hasCapability('canJoinProgramEvents');
});
const showEngagementMenu = computed(() => {
  if (isSscSstcTenant.value) return false;
  return (
    canUseCommunicationsCenter.value ||
    canUseChats.value ||
    canUseStandaloneTickets.value ||
    canUseAgencyCampaigns.value ||
    canShowScheduleTopNav.value ||
    noteAidEnabled.value ||
    notificationsUnreadCount.value > 0
  );
});

const showAvailabilityHint = ref(false);
const savingAvailability = ref(false);
const sideChatRailEnabled = ref(isChatSideRailEnabled());
const onSideChatRailChanged = (ev) => {
  sideChatRailEnabled.value = !!(ev?.detail?.enabled ?? isChatSideRailEnabled());
};
onMounted(() => {
  window.addEventListener('pt-chat-side-rail-changed', onSideChatRailChanged);
});
onUnmounted(() => {
  window.removeEventListener('pt-chat-side-rail-changed', onSideChatRailChanged);
});
const showGlobalAvailabilityToggle = computed(() => {
  if (isSummitStatsChallengeChrome.value || nluTutoringUi.value) return false;
  const role = String(user.value?.role || '').toLowerCase();
  return [
    'provider',
    'provider_plus',
    'intern',
    'intern_plus',
    'supervisor',
    'clinical_practice_assistant'
  ].includes(role);
});
const globalAvailabilityOpen = computed(() => {
  const v = user.value?.in_office_available;
  return v === true || v === 1 || v === '1';
});
const globalAvailabilityTitle = computed(() =>
  globalAvailabilityOpen.value
    ? 'Office Available — you appear in Client Exchange / office routing'
    : 'Not Office Available — you will not be included in Office Available smart groups'
);

const onToggleGlobalAvailability = async (e) => {
  try {
    const nextVal = !!e?.target?.checked;
    if (!user.value?.id) return;
    savingAvailability.value = true;
    await api.put(`/users/${user.value.id}`, { inOfficeAvailable: nextVal });
    await authStore.refreshUser();
    showAvailabilityHint.value = true;
    window.setTimeout(() => {
      showAvailabilityHint.value = false;
    }, 8000);
  } catch (err) {
    console.error('Failed to update office availability:', err);
    try {
      await authStore.refreshUser();
    } catch {
      /* ignore */
    }
    alert(err.response?.data?.error?.message || 'Failed to update Office Availability');
  } finally {
    savingAvailability.value = false;
  }
};

const currentAgencyId = computed(() => {
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  return a?.id || null;
});

const schoolClientsAgencyId = computed(() => {
  const current = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  const currentType = String(current?.organization_type || current?.organizationType || 'agency').toLowerCase();
  if (current?.id && currentType === 'agency') return Number(current.id);
  if (['school', 'program', 'learning', 'clinical'].includes(currentType)) {
    const parentFromCurrent = Number(current?.affiliated_agency_id || current?.affiliatedAgencyId || 0);
    if (parentFromCurrent > 0) return parentFromCurrent;
    const orgId = Number(current?.id || 0);
    if (orgId > 0) {
      const source = user.value?.role === 'super_admin' ? (agencyStore.agencies || []) : (agencyStore.userAgencies || []);
      const match = source.find((a) => Number(a?.id || 0) === orgId);
      const parentFromList = Number(match?.affiliated_agency_id || match?.affiliatedAgencyId || 0);
      if (parentFromList > 0) return parentFromList;
    }
  }
  const source = user.value?.role === 'super_admin' ? (agencyStore.agencies || []) : (agencyStore.userAgencies || []);
  const firstAgency = source.find((a) => String(a?.organization_type || a?.organizationType || 'agency').toLowerCase() === 'agency');
  return firstAgency?.id ? Number(firstAgency.id) : null;
});

const hasDirectoryPublicLinkRows = computed(() => {
  const d = directoryPublicLinksData.value;
  return (
    (d.intakeLinks?.length || 0) > 0 ||
    (d.marketingHubs?.length || 0) > 0 ||
    !!d.providerFinder ||
    (d.publicEventPages?.length || 0) > 0
  );
});

/** Matches /admin/digital-forms route access (IntakeLinksView). */
const canSeeDigitalFormsNav = computed(() => {
  const r = String(user.value?.role || '').toLowerCase();
  return ['admin', 'support', 'staff', 'super_admin'].includes(r);
});

const intakeFormDirectoryLabel = (formType) => {
  const t = String(formType || '').toLowerCase();
  if (t === 'internal_preferences') return 'Preferences';
  if (t === 'smart_registration') return 'Smart registration';
  if (t === 'hiring_reference' || t === 'hiring-reference') return 'Hiring reference';
  if (t === 'company_event_vote') return 'Event vote / RSVP';
  return 'Digital intake';
};

const marketingHubPublicUrl = (slug) => {
  const s = String(slug || '').trim().toLowerCase();
  if (!s) return '#';
  const origin = String(typeof window !== 'undefined' ? window.location?.origin || '' : '')
    .replace(/\/$/, '');
  return `${origin}/p/${encodeURIComponent(s)}`;
};

const loadDirectoryPublicLinks = async () => {
  directoryPublicLinksLoading.value = true;
  directoryPublicLinksError.value = '';
  try {
    const aid = schoolClientsAgencyId.value || currentAgencyId.value;
    const params = {};
    if (aid) params.agencyId = aid;
    const { data } = await api.get('/directory/public-links', { params, skipGlobalLoading: true });
    directoryPublicLinksData.value = {
      intakeLinks: Array.isArray(data?.intakeLinks) ? data.intakeLinks : [],
      marketingHubs: data?.marketingHubs || [],
      providerFinder: data?.providerFinder || null,
      publicEventPages: data?.publicEventPages || []
    };
  } catch (e) {
    directoryPublicLinksError.value = e.response?.data?.error?.message || 'Failed to load public links';
    directoryPublicLinksData.value = { intakeLinks: [], marketingHubs: [], providerFinder: null, publicEventPages: [] };
  } finally {
    directoryPublicLinksLoading.value = false;
    if (directoryPublicLinksNavExpanded.value) {
      adjustDirectoryFlyoutPanels();
    }
  }
};

watch([schoolClientsAgencyId, currentAgencyId], () => {
  if (directoryPublicLinksNavExpanded.value) {
    loadDirectoryPublicLinks();
  }
});

watch(directoryMenuOpen, (open) => {
  if (open && directoryPublicLinksNavExpanded.value) {
    loadDirectoryPublicLinks();
  }
});

const canSeePayrollManagement = computed(() => {
  if (user.value?.role === 'super_admin') return true;
  const caps = user.value?.capabilities || {};
  if (!caps.canManagePayroll) return false;
  // Only show when current agency is permitted.
  const ids = Array.isArray(user.value?.payrollAgencyIds) ? user.value.payrollAgencyIds : [];
  if (!currentAgencyId.value) return false;
  return ids.includes(currentAgencyId.value);
});

const canSeeMedicalBilling = computed(() => canAccessBillingWorkspace(user.value));

const canSeeAvailabilityIntake = computed(() => {
  if (isSscSstcTenant.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support', 'clinical_practice_assistant', 'provider_plus', 'staff'].includes(r);
});

const showSchoolClientsPendingBadge = computed(() => canSeeSchoolClientsNav.value);
const schoolClientsPendingCount = ref(0);
let schoolClientsPendingInterval = null;

// ---- Pending payroll submissions badge + toast ----
const payrollPendingCount = ref(0);
const payrollPendingItems = ref([]); // [{ userId, name, types, count }]
const payrollPendingTypeCounts = ref({});
const payrollPendingToastVisible = ref(false);
const payrollNewCount = ref(0);
const showPayrollPendingToast = computed(() => payrollPendingToastVisible.value && payrollNewCount.value > 0);
let payrollPendingInterval = null;
const queueAttentionKey = kind => `queue-attention-v1:${user.value?.id}:${currentAgencyId.value}:${kind}`;
const fetchPayrollPendingSubmissions = async () => {
  if (!canPollWorkspace()) return;
  if (!isAuthenticated.value || !canSeePayrollManagement.value || !currentAgencyId.value) {
    payrollPendingCount.value = 0;
    payrollPendingItems.value = [];
    return;
  }
  try {
    const requestedScope=queueAttentionKey('payroll');
    const resp = await api.get('/payroll/pending-submissions-summary', {
      params: { agencyId: Number(currentAgencyId.value) },
      skipGlobalLoading: true
    });
    if(requestedScope!==queueAttentionKey('payroll'))return;
    payrollPendingCount.value = Number(resp.data?.totalCount || 0);
    payrollPendingItems.value = Array.isArray(resp.data?.ptoSubmissions) ? resp.data.ptoSubmissions : [];
    payrollPendingTypeCounts.value = resp.data?.typeCounts || {};
    const key = queueAttentionKey('payroll');
    const fresh = await newQueueItems(localStorage,key,(resp.data?.eventKeys || []).map(key => ({key})));
    if (key !== queueAttentionKey('payroll')) return;
    if (fresh.length) { payrollNewCount.value = fresh.length; payrollPendingToastVisible.value = true; }
    else if (!payrollPendingCount.value) payrollPendingToastVisible.value = false;
  } catch {
    // best-effort
  }
};

const dismissPayrollPendingToast = () => {
  payrollPendingToastVisible.value = false;
};

const goToPayrollPending = (opts = {}) => {
  payrollPendingToastVisible.value = false;
  const query = {};
  if (opts.tab) {
    query.tab = String(opts.tab);
  } else {
    // Land on the first tab that actually has pending items so event times
    // (and other non-PTO types) are visible after clicking the toast.
    const tc = payrollPendingTypeCounts.value || {};
    const order = ['pto', 'event_time', 'time', 'mileage', 'reimbursement', 'medcancel'];
    const first = order.find((k) => Number(tc[k] || 0) > 0);
    if (first) query.tab = first;
  }
  if (opts.userId) query.userId = String(opts.userId);
  router.push({ path: orgTo('/admin/payroll/pending'), query });
};

const goToPayrollStage = () => {
  goToPayrollPending({ tab: 'pto' });
};

// ---- Hiring attention toasts (pre-hire + applicants) ----
const canSeeHiringToasts = computed(() =>
  isAuthenticated.value &&
  !isFamilyPortalAccount.value &&
  String(user.value?.role || '').toLowerCase() !== 'school_staff' &&
  hasHiringFeature.value &&
  hasCapability('canManageHiring') &&
  !!currentAgencyId.value
);

const preHireToastCount = ref(0);
const preHireToastNames = ref([]);
const preHireToastVisible = ref(false);
const showPreHireToast = computed(
  () => preHireToastVisible.value && preHireToastCount.value > 0
);

const applicantsToastCount = ref(0);
const applicantsToastNames = ref([]);
const applicantsToastVisible = ref(false);
const showApplicantsToast = computed(
  () => applicantsToastVisible.value && applicantsToastCount.value > 0
);

let hiringToastInterval = null;

const hiringToastFirstName = (u) => {
  const first = String(u?.first_name || '').trim();
  if (first) return first;
  const full = `${u?.first_name || ''} ${u?.last_name || ''}`.trim();
  if (full) return full.split(/\s+/)[0];
  return String(u?.personal_email || u?.email || 'Candidate').split('@')[0];
};

const fetchPeopleOperationsNavCounts = async () => {
  if (!canPollWorkspace()) return;
  if (
    !isAuthenticated.value
    || !canSeePeopleOperationsNav.value
    || !currentAgencyId.value
    || !hasHiringFeature.value
    || !hasCapability('canManageHiring')
  ) {
    peopleOpsApplicationsPendingCount.value = 0;
    peopleOpsOnboardingPendingCount.value = 0;
    return;
  }
  const params = { agencyId: Number(currentAgencyId.value) };
  try {
    const [dashRes, onboardRes] = await Promise.all([
      api.get('/hiring/dashboard', { params, skipGlobalLoading: true }).catch(() => null),
      api.get('/hiring/onboarding-candidates', { params, skipGlobalLoading: true }).catch(() => null)
    ]);
    const stats = dashRes?.data || {};
    peopleOpsApplicationsPendingCount.value = Number(
      stats.pendingReviews
      ?? stats.totalApplicants
      ?? stats.stageCounts?.totalActive
      ?? 0
    );
    const onboardList = Array.isArray(onboardRes?.data)
      ? onboardRes.data
      : (onboardRes?.data?.candidates || []);
    peopleOpsOnboardingPendingCount.value = onboardList.filter(
      (e) => Number(e.progress_pct || 0) < 100
    ).length;
  } catch {
    peopleOpsApplicationsPendingCount.value = 0;
    peopleOpsOnboardingPendingCount.value = 0;
  }
};

const fetchHiringAttentionToasts = async () => {
  if (!canPollWorkspace()) return;
  if (!canSeeHiringToasts.value) {
    preHireToastCount.value = 0;
    preHireToastNames.value = [];
    applicantsToastCount.value = 0;
    applicantsToastNames.value = [];
    return;
  }
  const agencyId = Number(currentAgencyId.value);
  const requestedScope=queueAttentionKey('hiring');
  try {
    const [preRes, appRes] = await Promise.all([
      api.get('/hiring/prehire-candidates', {
        params: { agencyId },
        skipGlobalLoading: true
      }).catch(() => ({ data: [] })),
      api.get('/hiring/candidates', {
        params: { agencyId, status: 'PROSPECTIVE', limit: 200 },
        skipGlobalLoading: true
      }).catch(() => ({ data: [] }))
    ]);

    if(requestedScope!==queueAttentionKey('hiring'))return;
    const preList = Array.isArray(preRes.data) ? preRes.data : [];


    const appRaw = Array.isArray(appRes.data)
      ? appRes.data
      : (Array.isArray(appRes.data?.candidates) ? appRes.data.candidates : []);
    // Keep toast focused on active applicants (exclude anyone still in pre-hire statuses).
    const preHireStatuses = new Set(['PENDING_SETUP', 'PREHIRE_OPEN', 'PREHIRE_REVIEW']);
    const appList = appRaw.filter((u) => !preHireStatuses.has(String(u?.status || '').toUpperCase()));


    const scope = queueAttentionKey('hiring');
    for (const [kind, rows, count, names, visible] of [
      ['prehire',preList,preHireToastCount,preHireToastNames,preHireToastVisible],
      ['applications',appList,applicantsToastCount,applicantsToastNames,applicantsToastVisible]
    ]) {
      const fresh = await newQueueItems(localStorage,`${scope}:${kind}`,rows.map(row => ({key:`${row.id}:${row.status || ''}`,row})));
      if (scope !== queueAttentionKey('hiring')) return;
      if (fresh.length) { count.value = fresh.length; names.value = fresh.map(item => hiringToastFirstName(item.row)); visible.value = true; }
      else if (!rows.length) visible.value = false;
    }
  } catch {
    // best-effort
  }
};

const dismissPreHireToast = () => {
  preHireToastVisible.value = false;
};

const dismissApplicantsToast = () => {
  applicantsToastVisible.value = false;
};

const goToPreHireFromToast = () => {
  preHireToastVisible.value = false;
  router.push({ path: orgTo('/admin/pre-hire') });
};

const goToApplicantsFromToast = () => {
  applicantsToastVisible.value = false;
  router.push({ path: orgTo('/admin/hiring/applicants') });
};
const MIN_PENDING_DATE = '2026-02-01';
const fetchSchoolClientsPendingCount = async () => {
  if (!canPollWorkspace()) return;
  if (!isAuthenticated.value || !showSchoolClientsPendingBadge.value || !schoolClientsAgencyId.value) {
    schoolClientsPendingCount.value = 0;
    return;
  }
  try {
    const resp = await api.get('/compliance-corner/pending-clients', {
      params: { agencyId: Number(schoolClientsAgencyId.value), minPendingEnteredAt: MIN_PENDING_DATE },
      skipGlobalLoading: true
    });
    schoolClientsPendingCount.value = Number(resp?.data?.count || 0);
  } catch {
    // best-effort nav badge
  }
};

const canAccessSkillBuildersSchoolProgramTenant = computed(() => {
  const agency = agencyStore.currentAgency?.value || agencyStore.currentAgency || {};
  const pb = brandingStore.platformBranding || {};
  return canAccessSkillBuildersSchoolProgramSurfaces({
    userRole: user.value?.role,
    agencyFeatureFlags: agency.feature_flags ?? agency.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      agency.tenant_available_agency_features_json ?? agency.tenantAvailableAgencyFeaturesJson
  });
});

const canSeeSkillBuildersAvailabilityNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  if (r === 'super_admin') return true;
  const roleAllowed =
    r === 'admin' ||
    r === 'support' ||
    r === 'clinical_practice_assistant' ||
    r === 'provider_plus';
  const programCoordinator =
    user.value?.has_skill_builder_coordinator_access === true ||
    user.value?.has_skill_builder_coordinator_access === 1 ||
    user.value?.has_skill_builder_coordinator_access === '1';
  if (canAccessSkillBuildersSchoolProgramTenant.value) {
    return roleAllowed || programCoordinator;
  }
  return roleAllowed;
});

const canSeeSkillBuildersAvailabilityTopNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  return canSeeSkillBuildersAvailabilityNav.value && r !== 'super_admin' && r !== 'admin';
});

/** Directory “Programs & events” and related entry points (dedicated page + portal links). */
const canOpenSkillBuildersProgramsFromNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  if (['super_admin', 'admin', 'staff', 'support'].includes(r)) return true;
  const programCoordinator =
    user.value?.has_skill_builder_coordinator_access === true ||
    user.value?.has_skill_builder_coordinator_access === 1 ||
    user.value?.has_skill_builder_coordinator_access === '1';
  if (programCoordinator) return true;
  if (!canAccessSkillBuildersSchoolProgramTenant.value) return false;
  const elig =
    user.value?.skill_builder_eligible === true ||
    user.value?.skill_builder_eligible === 1 ||
    user.value?.skill_builder_eligible === '1';
  const providerLike = ['provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant'].includes(r);
  return !!(elig && providerLike);
});

/** Program coordinator flag or roles that share coordinator-style program tooling (not school SB–specific). */
const hasProgramCoordinatorAccess = computed(() => {
  const r = String(user.value?.role || '').toLowerCase();
  if (['clinical_practice_assistant', 'provider_plus', 'admin', 'super_admin', 'support'].includes(r)) return true;
  return (
    user.value?.has_skill_builder_coordinator_access === true ||
    user.value?.has_skill_builder_coordinator_access === 1 ||
    user.value?.has_skill_builder_coordinator_access === '1'
  );
});

// ---- Top-nav quick access: Program workspaces + Event portals ----
const canSeeProgramWorkspacesTopNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  if (isAffiliationContext.value) return false;
  // Requires coordinator-style tooling access (admin/staff/support also qualify).
  return hasProgramCoordinatorAccess.value === true;
});

const canSeeEventPortalsTopNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  if (isAffiliationContext.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  // Providers + coordinators should be able to open event portals directly.
  const providerLike = ['provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant'].includes(r);
  return providerLike || hasProgramCoordinatorAccess.value === true;
});

/** Program orgs user can open in Program Hub modal (coordinator tooling). */
const programWorkspaceOrgs = ref([]);
let programWorkspaceOrgsGeneration = 0;
async function loadProgramWorkspaceOrgs() {
  const generation = ++programWorkspaceOrgsGeneration;
  programWorkspaceOrgs.value = [];
  if (!isAuthenticated.value) return;
  if (!canSeeProgramWorkspacesTopNav.value || !canAccessSkillBuildersSchoolProgramTenant.value) return;
  const aid = Number(agencyStore.currentAgency?.id || 0);
  if (!aid) return;
  try {
    const { getStartupData } = await import('./services/startupRequests');
    const res = await getStartupData('/availability/admin/skill-builders/options', {
      params: { agencyId: aid },
      skipGlobalLoading: true
    });
    const orgs = Array.isArray(res.data?.organizations) ? res.data.organizations : [];
    if (generation === programWorkspaceOrgsGeneration) {
      programWorkspaceOrgs.value = orgs.filter((o) => String(o.organizationType || '').toLowerCase() !== 'school');
    }
  } catch {
    if (generation === programWorkspaceOrgsGeneration) programWorkspaceOrgs.value = [];
  }
}

watch(
  [canSeeProgramWorkspacesTopNav, () => agencyStore.currentAgency?.id, () => user.value?.id],
  () => { void loadProgramWorkspaceOrgs(); }
);

const programWorkspaceHref = (org) => {
  const id = Number(org?.id || 0);
  if (!id) return orgTo('/admin/program-events');
  const qs = new URLSearchParams();
  qs.set('programOrgId', String(id));
  return `${orgTo('/admin/program-events')}?${qs.toString()}`;
};

/** Event portals for providers (assigned) and coordinators (directory/active). */
const assignedEventPortals = ref([]);
const directoryEventPortals = ref([]);

// --- Storm guards for event-portal loaders ---
// These loaders are driven by reactive watchers. If any dependency ever flaps
// (or a tenant's data provokes repeated re-evaluation), the loaders could fire
// in a tight loop and exhaust the browser's socket pool
// (net::ERR_INSUFFICIENT_RESOURCES), preventing the app from loading at all.
// The guards below make that impossible: at most one in-flight request per
// loader, and a minimum interval between identical (per-agency) calls.
const EVENT_PORTAL_MIN_INTERVAL_MS = 5000;
let assignedPortalsInflight = false;
let assignedPortalsLastKey = '';
let assignedPortalsLastAt = 0;
let directoryPortalsInflight = false;
let directoryPortalsLastKey = '';
let directoryPortalsLastAt = 0;

async function loadAssignedEventPortals() {
  if (!isAuthenticated.value) { assignedEventPortals.value = []; return; }
  if (!canSeeEventPortalsTopNav.value || (!hasProgramCoordinatorAccess.value && !canAccessSkillBuildersSchoolProgramTenant.value)) { assignedEventPortals.value = []; return; }
  const aid = Number(agencyStore.currentAgency?.id || 0);
  if (!aid) { assignedEventPortals.value = []; return; }
  // Collapse duplicate/looping invocations: skip if one is already running or
  // if we just loaded the same agency within the throttle window.
  const key = String(aid);
  const now = Date.now();
  if (assignedPortalsInflight) return;
  if (key === assignedPortalsLastKey && now - assignedPortalsLastAt < EVENT_PORTAL_MIN_INTERVAL_MS) return;
  assignedPortalsInflight = true;
  assignedPortalsLastKey = key;
  assignedPortalsLastAt = now;
  try {
    const res = await api.get('/skill-builders/me/assigned-events', {
      params: { agencyId: aid },
      skipGlobalLoading: true
    });
    const rows = Array.isArray(res.data?.events) ? res.data.events : [];
    assignedEventPortals.value = rows;
  } catch {
    assignedEventPortals.value = [];
  } finally {
    assignedPortalsInflight = false;
  }
}

async function loadDirectoryEventPortals() {
  if (!isAuthenticated.value) { directoryEventPortals.value = []; return; }
  if (!canSeeEventPortalsTopNav.value) { directoryEventPortals.value = []; return; }
  // Only coordinators/admins need the directory-derived list.
  if (!hasProgramCoordinatorAccess.value) { directoryEventPortals.value = []; return; }
  const aid = Number(agencyStore.currentAgency?.id || 0);
  if (!aid) { directoryEventPortals.value = []; return; }
  // Fetch events for each program org individually (program-company-events
  // includes events without skills groups, which the directory endpoint misses).
  const orgs = programWorkspaceOrgs.value || [];
  if (!orgs.length) { directoryEventPortals.value = []; return; }
  // Collapse duplicate/looping invocations (see storm-guard note above).
  const key = `${aid}:${orgs.length}`;
  const now = Date.now();
  if (directoryPortalsInflight) return;
  if (key === directoryPortalsLastKey && now - directoryPortalsLastAt < EVENT_PORTAL_MIN_INTERVAL_MS) return;
  directoryPortalsInflight = true;
  directoryPortalsLastKey = key;
  directoryPortalsLastAt = now;
  const all = [];
  const seenIds = new Set();
  for (const org of orgs) {
    try {
      const res = await api.get('/availability/admin/program-company-events', {
        params: { agencyId: aid, organizationId: org.id },
        skipGlobalLoading: true
      });
      const rows = Array.isArray(res.data?.events) ? res.data.events : [];
      for (const ev of rows) {
        const id = Number(ev?.id || 0);
        if (!id || seenIds.has(id)) continue;
        // Directory nav should only surface active portals (program hub can still list inactive).
        const active = ev.isActive !== false && ev.is_active !== 0 && ev.is_active !== false;
        if (!active) continue;
        seenIds.add(id);
        all.push({ ...ev, programOrgSlug: org.slug || null });
      }
    } catch {
      // best-effort; skip this org
    }
  }
  directoryEventPortals.value = all;
  directoryPortalsInflight = false;
}

watch(
  () => [
    canSeeEventPortalsTopNav.value,
    hasProgramCoordinatorAccess.value,
    agencyStore.currentAgency?.id,
    user.value?.id
  ],
  () => {
    void loadAssignedEventPortals();
    void loadDirectoryEventPortals();
  }
);

// Re-run event portal load once program orgs are available (they load asynchronously).
watch(
  () => programWorkspaceOrgs.value.length,
  (len) => {
    if (len > 0) void loadDirectoryEventPortals();
  }
);

const eventPortalsForNav = computed(() => {
  const assigned = Array.isArray(assignedEventPortals.value) ? assignedEventPortals.value : [];
  if (assigned.length) return assigned.slice(0, 25);
  const dir = Array.isArray(directoryEventPortals.value) ? directoryEventPortals.value : [];
  return dir.slice(0, 25);
});

const eventPortalRegistrantCount = (ev) => {
  const n = Number(ev?.registrantsCount ?? ev?.registrants_count ?? ev?.counts?.registrants ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const eventPortalRegistrantBadgeCount = computed(() =>
  eventPortalsForNav.value.reduce((sum, ev) => sum + eventPortalRegistrantCount(ev), 0)
);

const directoryBadgeCount = computed(() => {
  // Match what Directory can show: event-portal workflow items only.
  // Pending school clients live under Management → School Operations, not Directory rows.
  if (canSeeEventsProgramsNavGroup.value && !isAffiliationContext.value && canSeeEventPortalsTopNav.value) {
    return eventPortalRegistrantBadgeCount.value;
  }
  return 0;
});

const directoryBadgeTitle = computed(() => {
  if (eventPortalRegistrantBadgeCount.value > 0) {
    return `${eventPortalRegistrantBadgeCount.value} event registration workflow item(s)`;
  }
  return 'No directory items need attention';
});

/** Build the href for an event portal link, using the program org slug when available. */
const eventPortalHref = (ev) => {
  const id = Number(ev?.id || ev || 0);
  if (!id) return orgTo('/dashboard');
  const progSlug = String(ev?.programOrgSlug || ev?.program_portal_slug || '').trim().toLowerCase();
  if (progSlug) return `/${progSlug}/skill-builders/event/${id}`;
  return orgTo(`/skill-builders/event/${id}`);
};

/** School Skill Builders program admin links (availability grid + SB client management). */
const canSeeSchoolSkillBuildersProgramCoordinatorNav = computed(
  () => hasProgramCoordinatorAccess.value && canAccessSkillBuildersSchoolProgramTenant.value
);

const canSeeSkillBuildersMyAvailabilityNav = computed(() => {
  if (!canAccessSkillBuildersSchoolProgramTenant.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  const elig =
    user.value?.skill_builder_eligible === true ||
    user.value?.skill_builder_eligible === 1 ||
    user.value?.skill_builder_eligible === '1';
  const providerLike = ['provider', 'provider_plus', 'intern', 'intern_plus', 'clinical_practice_assistant'].includes(r);
  return !!(elig && providerLike);
});

const canSeeEventsProgramsNavGroup = computed(
  () =>
    hasProgramCoordinatorAccess.value ||
    canOpenSkillBuildersProgramsFromNav.value ||
    canSeeSkillBuildersMyAvailabilityNav.value ||
    (showBookClubPortalLink.value && isAdmin.value) ||
    (canSeeEventPortalsTopNav.value && eventPortalsForNav.value.length > 0)
);

const skillBuildersProgramsDashboardTo = computed(() => orgTo('/admin/program-events'));

/** Same roles as router `SCHEDULE_HUB_ROLES` for /schedule and /buildings/*. */
const canSeeScheduleBuildingsDirectoryNav = computed(() => {
  if (isSscSstcTenant.value) return false;
  const r = String(user.value?.role || '').toLowerCase();
  return ['admin', 'support', 'super_admin', 'clinical_practice_assistant', 'staff', 'provider_plus'].includes(r);
});

const canSeeWorkforceOperationsNav = computed(() => canSeeScheduleBuildingsDirectoryNav.value);

const canSeeFinanceOperationsNav = computed(() => canAccessFinanceOperationsHub({
  role: user.value?.role,
  user: user.value,
  agencyFeatureFlags: currentAgencyFeatureFlags.value,
  isSscSstcTenant: isSscSstcTenant.value,
  isAffiliationContext: isAffiliationContext.value
}));

const canSeePeopleOperationsNav = computed(() =>
  canAccessPeopleOperationsHub({
    role: user.value?.role,
    user: user.value,
    isAffiliationContext: isAffiliationContext.value,
    isSscSstcTenant: isSscSstcTenant.value,
    hasHiringFeature: hasHiringFeature.value,
    hasPeopleOpsFeature: hasPeopleOpsFeature.value,
    agencyFeatureFlags: currentAgencyFeatureFlags.value
  })
);

const canSeeProviderManagementNav = computed(() => {
  const r = user.value?.role;
  return (r === 'super_admin' || isAdmin.value || r === 'staff' || r === 'provider_plus') && !isAffiliationContext.value;
});

const canSeeManagementHubsNav = computed(
  () =>
    canSeeWorkforceOperationsNav.value
    || canSeeFinanceOperationsNav.value
    || canSeePeopleOperationsNav.value
    || canSeeSchoolPortalsNav.value
    || canSeeSchoolClientsNav.value
    || canSeeProviderManagementNav.value
);

const canSeeManagementDashboardsNav = computed(
  () => isTrueAdmin.value || showOperationsDashboardLink.value || user.value?.role === 'super_admin'
);

const showManagementDashboardLinks = computed(
  () => isTrueAdmin.value || showOperationsDashboardLink.value || user.value?.role === 'super_admin'
);

const showManagementHubLinks = computed(
  () =>
    canSeeWorkforceOperationsNav.value
    || canSeeFinanceOperationsNav.value
    || canSeePeopleOperationsNav.value
    || canSeeSchoolPortalsNav.value
    || canSeeSchoolClientsNav.value
);

const showManagementBillingLinks = computed(
  () => canSeeMedicalBilling.value || (canSeePayrollManagement.value && learningBillingNavEnabled.value) || canSeeBudgetManagement.value
);

const showManagementDigitalFormsLink = computed(
  () => isSscSstcTenant.value && canSeeDigitalFormsNav.value
);

const canSeeManagementSettingsNav = computed(
  () => (canCreateEdit.value || user.value?.role === 'support') && user.value?.role !== 'clinical_practice_assistant'
);

const showManagementContentAboveBilling = computed(
  () => showManagementDashboardLinks.value || showManagementHubLinks.value
);

const showManagementContentAboveSettings = computed(
  () =>
    showManagementContentAboveBilling.value
    || showManagementBillingLinks.value
    || showManagementDigitalFormsLink.value
);

const peopleOpsApplicationsPendingCount = ref(0);
const peopleOpsOnboardingPendingCount = ref(0);

const peopleOperationsPendingCount = computed(() =>
  peopleOpsApplicationsPendingCount.value + peopleOpsOnboardingPendingCount.value
);

const peopleOperationsPendingTitle = computed(() => {
  const parts = [];
  if (peopleOpsApplicationsPendingCount.value > 0) {
    parts.push(`${peopleOpsApplicationsPendingCount.value} application(s)`);
  }
  if (peopleOpsOnboardingPendingCount.value > 0) {
    parts.push(`${peopleOpsOnboardingPendingCount.value} in onboarding`);
  }
  return parts.join(' · ') || 'No People Operations items need attention';
});

const workforceOperationsPendingCount = computed(() => {
  if (!canSeeWorkforceOperationsNav.value) return 0;
  return buildingsPendingCount.value;
});

const workforceOperationsPendingTitle = computed(() =>
  availabilityPendingTitle.value || 'No Workforce Operations items need attention'
);

const schoolOperationsPendingCount = computed(() => {
  if (!canSeeSchoolPortalsNav.value && !canSeeSchoolClientsNav.value) return 0;
  return schoolAvailabilityPendingCount.value + schoolClientsPendingCount.value;
});

const schoolOperationsPendingTitle = computed(() => {
  const parts = [];
  if (schoolAvailabilityPendingCount.value > 0) {
    parts.push(`${schoolAvailabilityPendingCount.value} school availability request(s)`);
  }
  if (schoolClientsPendingCount.value > 0) {
    parts.push(`${schoolClientsPendingCount.value} pending school client(s)`);
  }
  return parts.join(' · ') || 'No School Operations items need attention';
});

const managementHubsPendingCount = computed(() => {
  let count = 0;
  if (canSeeWorkforceOperationsNav.value) count += workforceOperationsPendingCount.value;
  if (canSeePeopleOperationsNav.value) count += peopleOperationsPendingCount.value;
  if (canSeeSchoolPortalsNav.value || canSeeSchoolClientsNav.value) {
    count += schoolOperationsPendingCount.value;
  }
  return count;
});

const managementHubsPendingTitle = computed(() => {
  const parts = [];
  if (workforceOperationsPendingCount.value > 0) {
    parts.push(`${workforceOperationsPendingCount.value} in Workforce Operations`);
  }
  if (peopleOperationsPendingCount.value > 0) {
    parts.push(`${peopleOperationsPendingCount.value} in People Operations`);
  }
  if (schoolOperationsPendingCount.value > 0) {
    parts.push(`${schoolOperationsPendingCount.value} in School Operations`);
  }
  return parts.join(' · ') || 'No operations hubs need attention';
});

const availabilityIntakeNavLink = computed(() => {
  const base = orgTo('/admin/availability-intake');
  const agencyId = agencyStore.currentAgency?.id;
  return agencyId ? `${base}?agencyId=${agencyId}` : base;
});

const officeApprovalsNavLink = computed(() => {
  const base = orgTo('/admin/office-approvals');
  const agencyId = agencyStore.currentAgency?.id;
  return agencyId ? `${base}?agencyId=${agencyId}&tab=requests` : `${base}?tab=requests`;
});

const learningBillingNavEnabled = computed(() => {
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency || {};
  const orgType = String(a.organization_type || '').toLowerCase();
  if (orgType !== 'learning') return false;
  const flags = typeof a.feature_flags === 'string'
    ? (() => {
      try { return JSON.parse(a.feature_flags); } catch { return {}; }
    })()
    : (a.feature_flags || {});
  return flags.learningProgramBillingEnabled === true;
});

const canSeeBudgetManagement = computed(() => {
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency || {};
  const flags = parseFeatureFlags(a?.feature_flags);
  if (!flags.budgetManagementEnabled) return false;
  if (canSeePayrollManagement.value) return true;
  const caps = user.value?.capabilities || {};
  if (!caps.canAccessBudgetManagement) return false;
  const deptIds = Array.isArray(user.value?.departmentAgencyIds) ? user.value.departmentAgencyIds : [];
  return currentAgencyId.value && deptIds.includes(currentAgencyId.value);
});

const canSeeCredentialing = computed(() => {
  if (user.value?.role === 'super_admin') return true;
  const caps = user.value?.capabilities || {};
  if (!caps.canManageCredentialing) return false;
  const ids = Array.isArray(user.value?.credentialingAgencyIds) ? user.value.credentialingAgencyIds : [];
  return (user.value?.agencyAccess?.permissions.can_manage_credentialing === true || ['admin', 'staff', 'support'].includes(user.value?.role)) && ids.map(Number).includes(Number(currentAgencyId.value));
});

const canSeeApplicantsTopNavLink = computed(() => {
  if (isSscSstcTenant.value) return false;
  return !canSeeFullPortalNav.value && hasCapability('canManageHiring');
});

const canSeePayrollTopNavLink = computed(() => {
  if (isSscSstcTenant.value) return false;
  return !canSeeFullPortalNav.value && canSeePayrollManagement.value;
});

const canSeeCredentialingTopNavLink = computed(() => {
  if (isSscSstcTenant.value) return false;
  return !canSeeFullPortalNav.value && canSeeCredentialing.value;
});

const isPrivilegedPortalUser = computed(() => {
  const role = user.value?.role;
  return role === 'admin' || role === 'super_admin' || role === 'support' || isSupervisor(user.value) || role === 'clinical_practice_assistant' || role === 'provider_plus';
});

const isOnDemandUser = computed(() => {
  return user.value?.type === 'approved_employee' ||
    user.value?.status === 'ACTIVE_EMPLOYEE' ||
    user.value?.status === 'TERMINATED_PENDING' ||
    user.value?.status === 'active' ||
    user.value?.status === 'completed';
});

const canSeePortalNav = computed(() => {
  // Admins (and other privileged roles) must always see portal nav even if ACTIVE_EMPLOYEE.
  return isPrivilegedPortalUser.value || !isOnDemandUser.value;
});

const showOnDemandLink = computed(() => {
  return user.value?.role !== 'super_admin' && isOnDemandUser.value && hasCapability('canViewTraining') && !isAffiliationContext.value && !isSscSstcTenant.value;
});

const canCreateEdit = computed(() => {
  const role = user.value?.role;
  return role === 'admin' || role === 'super_admin';
});

const canShowSettingsIcon = computed(() => {
  const u = authStore.user;
  if (!u) return false;
  // Mirror Settings link: admin/support keep access regardless of supervisor (supervisor is additive).
  return !isSscSstcTenant.value && (canCreateEdit.value || u?.role === 'support') && u?.role !== 'clinical_practice_assistant' && u?.role !== 'provider_plus';
});

const canShowScheduleIcon = computed(() => {
  const u = authStore.user;
  if (!u) return false;
  const role = String(u?.role || '').toLowerCase();
  return role !== 'school_staff' && !isSscSstcTenant.value;
});

const settingsIconUrl = computed(() => {
  try {
    return brandingStore.getAdminQuickActionIconUrl('settings', agencyStore.currentAgency || null);
  } catch {
    return null;
  }
});

const scheduleIconUrl = computed(() => {
  try {
    // Use the same icon source as the "My Schedule" dashboard card (agency override first).
    return brandingStore.getDashboardCardIconUrl('my_schedule', agencyStore.currentAgency || undefined);
  } catch {
    return null;
  }
});

const canShowAdminDashboardIcon = computed(() => {
  const u = authStore.user;
  if (!u) return false;
  // Club managers have a dedicated "Manager Dashboard" nav link — no icon needed.
  if (isSscClubManager.value) return false;
  return isTrueAdmin.value && !isSscSstcTenant.value;
});

const isOnTenantAdminDashboard = computed(() => {
  const p = String(route.path || '');
  return /\/admin-dashboard(\/|$)/i.test(p) || /\/[^/]+\/admin(\/|$)/i.test(p) && !/\/admin\//i.test(p);
});

/** Summit club managers (and assistant managers) use a dedicated route (not global /admin). */
const adminDashboardNavTo = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  if ((role === 'club_manager' || role === 'assistant_manager') && isSscSstcTenant.value) {
    return orgTo('/club_manager_dashboard');
  }
  // In a tenant URL (or selected tenant), always land on the org-scoped management dashboard —
  // not unscoped /admin-dashboard (that clears tenant + hides global nav for superadmin).
  const routeSlug = String(route.params?.organizationSlug || '').trim();
  const agencySlug = String(
    agencyStore.currentAgency?.slug || agencyStore.currentAgency?.portal_url || ''
  ).trim();
  const slug = routeSlug || agencySlug;
  if (slug) {
    return `/${slug}/admin-dashboard`;
  }
  return '/admin';
});

const adminDashboardIconTitle = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  const isSuper = role === 'super_admin' || role === 'superadmin';
  if (isSuper) return 'Admin dashboard';
  if (!isSuper && isOnTenantAdminDashboard.value) {
    return 'Switch to next tenant dashboard';
  }
  return 'Admin dashboard';
});

function agencySlugOf(a) {
  return String(a?.slug || a?.portal_url || '').trim();
}

function cycleableTenantAgencies() {
  const list = Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : [];
  return list.filter((a) => {
    if (!a?.id || !agencySlugOf(a)) return false;
    const t = String(a.organization_type || a.organizationType || '').toLowerCase();
    // Prefer real agency tenants (skip pure affiliations / schools if nested under agency)
    if (t === 'affiliation' || t === 'school' || t === 'program') return false;
    return true;
  });
}

async function goToTenantAdminDashboard(agency) {
  if (!agency) return;
  const slug = agencySlugOf(agency);
  if (!slug) return;
  try {
    agencyStore.chooseOrganization(agency);
    brandingStore.setActiveRouteSlug(slug.toLowerCase());
    brandingStore.syncDocumentThemeFromSelectedAgency({ skipRouteSlugGuard: true });
  } catch { /* ignore */ }
  await router.push(`/${slug}/admin-dashboard`).catch(() => {});
}

async function onAdminDashboardIconClick() {
  const role = String(authStore.user?.role || '').toLowerCase();
  const isSuper = role === 'super_admin' || role === 'superadmin';

  if (isSuper) {
    await router.push(adminDashboardNavTo.value).catch(() => {});
    return;
  }

  // Non-superadmin: if already on a tenant admin dashboard, cycle to the next tenant.
  if (isOnTenantAdminDashboard.value) {
    const tenants = cycleableTenantAgencies();
    if (tenants.length > 1) {
      const currentId = Number(agencyStore.currentAgency?.id || 0);
      const idx = Math.max(0, tenants.findIndex((a) => Number(a.id) === currentId));
      const next = tenants[(idx + 1) % tenants.length];
      await goToTenantAdminDashboard(next);
      return;
    }
  }

  await router.push(adminDashboardNavTo.value).catch(() => {});
}

const adminDashboardIconUrl = computed(() => {
  try {
    // Prefer configured Company Profile icon (or fallbacks) so this stays consistent with Settings icons.
    const u = brandingStore.getAdminQuickActionIconUrl('admin_dashboard', agencyStore.currentAgency || null);
    if (u) return u;
  } catch {
    // ignore
  }
  // Fallback: organization logo icon (if configured) or branded logo.
  return brandingStore.displayLogoUrl || null;
});

/**
 * Slug used for global top-nav links (My Dashboard, Schedule, etc.).
 * School staff: always the school (or child portal) slug only.
 * Everyone else: never use a school/program/learning slug — use parent agency (or affiliation parent) so nav does not
 * “carry” a school segment outside the school portal.
 */
const navBucketSlug = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  if (role === 'super_admin' || role === 'superadmin') {
    return route.params.organizationSlug || brandingStore.portalHostPortalUrl || null;
  }

  const slugFromRoute = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug.trim() : '';
  const agency = agencyStore.currentAgency?.value ?? agencyStore.currentAgency;
  const list = agencyStore.userAgencies?.value ?? agencyStore.userAgencies ?? authStore.user?.agencies ?? [];
  const arr = Array.isArray(list) ? list : [];

  const findBySlug = (s) => {
    if (!s) return null;
    const n = String(s).toLowerCase();
    return (
      arr.find((o) => {
        const sl = String(o?.slug || o?.portal_url || o?.portalUrl || '').trim().toLowerCase();
        return sl === n;
      }) || null
    );
  };

  const parentOfAffiliation = (o) => {
    if (!o) return null;
    const t = String(o?.organization_type || o?.organizationType || '').toLowerCase();
    if (t !== 'affiliation') return null;
    const p = String(o.parent_slug || o.parentSlug || '').trim();
    return p || null;
  };

  const parentOfPortalChild = (o) => {
    if (!o) return null;
    const t = String(o?.organization_type || o?.organizationType || '').toLowerCase();
    if (t !== 'school' && t !== 'program' && t !== 'learning') return null;
    const p = String(o.parent_slug || o.parentSlug || '').trim();
    return p || null;
  };

  if (role === 'school_staff') {
    if (slugFromRoute) return slugFromRoute;
    const s = agency?.slug || agency?.portal_url || agency?.portalUrl;
    if (s) return String(s).trim();
    const oc = organizationStore.organizationContext?.value ?? organizationStore.organizationContext;
    return oc?.slug ? String(oc.slug).trim() : null;
  }

  const routeOrg = slugFromRoute ? findBySlug(slugFromRoute) : null;
  const affParent = parentOfAffiliation(routeOrg) || parentOfAffiliation(agency);
  if (affParent) return affParent;

  const portalParent = parentOfPortalChild(routeOrg) || parentOfPortalChild(agency);
  if (portalParent) return portalParent;

  if (slugFromRoute) return slugFromRoute;
  const preferredSlug = resolvePreferredAgencySlug(agency, arr, slugFromRoute);
  if (preferredSlug) return preferredSlug;
  const orgContext = organizationStore.organizationContext?.value ?? organizationStore.organizationContext;
  if (orgContext?.slug) return String(orgContext.slug).trim();
  return null;
});

const canSeeAuricWellManagementNav = computed(() => !!agencyStore.currentAgency?.id && ['admin', 'super_admin'].includes(String(user.value?.role || '').toLowerCase()));
const auricwellManagementTo = computed(() => ({
  path: orgTo('/auricwell-operations'),
  query: { agencyId: String(agencyStore.currentAgency?.id || '') }
}));

const settingsNavTo = computed(() => settingsLocationForAgency(agencyStore.currentAgency, {
  platform: agencyStore.platformMode && !agencyStore.currentAgency
}));

const orgTo = (path) => {
  const slug = navBucketSlug.value;
  if (!slug) return path;
  const hostPortal = String(brandingStore.portalHostPortalUrl || '').trim().toLowerCase();
  const s = String(slug || '').trim().toLowerCase();
  if (hostPortal && s && hostPortal === s) return path;
  return `/${slug}${path}`;
};

/** Cross-agency inbox — never org-slug prefix (avoids Demo ITSCO snap for real admins). */
const notificationsNavTo = computed(() => {
  if (isAdminLike.value) {
    return { path: '/notifications', query: { scope: 'managed' } };
  }
  return '/notifications';
});

/** SSTC affiliations the signed-in user belongs to, normalized for the
 *  "My Clubs" nav. Each entry links to that club's public page. */
const sstcMyClubsList = computed(() => {
  return (agencyStore.userAgencies || [])
    .filter(
      (a) => String(a?.organization_type || a?.organizationType || '').toLowerCase() === 'affiliation'
    )
    .map((a) => {
      const id = Number(a?.id);
      if (!Number.isFinite(id) || id < 1) return null;
      return {
        id,
        name: String(a?.name || a?.slug || 'Club').trim() || 'Club',
        to: orgTo(`/clubs/${id}`)
      };
    })
    .filter(Boolean);
});

/** Summit club managers: link to public club home (one club) or multi-club dropdown. */
const myClubPublicNav = computed(() => {
  if (!isSscClubManager.value) return null;
  const clubs = sstcMyClubsList.value;
  if (!clubs.length) return null;
  if (clubs.length === 1) {
    return { label: 'My Club', to: clubs[0].to, isDropdown: false };
  }
  // 2+ clubs: render a dropdown of public-page links (handled in template).
  return { label: 'My Clubs', to: null, isDropdown: true };
});

/** SSTC members (non club managers): My Club / My Clubs — includes applicants with no affiliation yet (hub lists applications + contact manager). */
const sstcMemberMyClubNav = computed(() => {
  if (!isSummitStatsChallengeChrome.value || hideGlobalNavForSchoolStaff.value) return null;
  if (isSscClubManager.value) return null;
  const clubs = sstcMyClubsList.value;
  if (!clubs.length) {
    return { label: 'My Club', to: orgTo('/my_club_dashboard'), isDropdown: false };
  }
  if (clubs.length === 1) {
    return { label: 'My Club', to: clubs[0].to, isDropdown: false };
  }
  return { label: 'My Clubs', to: null, isDropdown: true };
});

/** All currently-live seasons across the user's SSTC clubs, normalized for the
 *  active-season nav. Each entry links to that season's page. */
const sstcActiveSeasonList = computed(() => {
  return (activeNavSeasons.value || []).map((s) => ({
    id: s.id,
    name: s.name,
    clubName: s.clubName,
    to: orgTo(`/season/${s.id}`),
    myTeamId: s.myTeamId || null,
    myTeamName: s.myTeamName || null,
    teamTo: s.myTeamId ? orgTo(`/season/${s.id}/team/${s.myTeamId}`) : null
  }));
});

/** Active season nav link — shown for every SSTC user when a season is currently live.
 *  Single season → direct link; multiple → dropdown of all live seasons across clubs. */
const sstcActiveSeasonNav = computed(() => {
  if (!isSummitStatsChallengeChrome.value || !isAuthenticated.value) return null;
  const list = sstcActiveSeasonList.value;
  if (!list.length) return null;
  if (list.length === 1) {
    return { label: list[0].name, to: list[0].to, isDropdown: false };
  }
  return { label: 'Active Seasons', to: null, isDropdown: true };
});

/** Member has at least one active club affiliation — show Club Events in nav. */
const sstcMemberShowClubEvents = computed(() => {
  if (isSscClubManager.value) return false;
  const clubs = (agencyStore.userAgencies || []).filter(
    (a) => String(a?.organization_type || a?.organizationType || '').toLowerCase() === 'affiliation'
  );
  return clubs.some((a) => a && (a.is_active === undefined || Number(a.is_active) === 1));
});

const ticketsNavLink = computed(() => orgTo('/tickets'));

const schoolAvailabilityRequestsNavLink = computed(() => ({
  path: orgTo('/admin/school-approvals'),
  query: {
    tab: 'adjustments',
    ...(currentAgencyId.value ? { agencyId: String(currentAgencyId.value) } : {})
  }
}));

const myScheduleNavLink = computed(() => {
  // Full-screen My Schedule (not embedded in My Dashboard).
  return orgTo('/my-schedule');
});

// Dashboard URL pattern by role (org slug e.g. "itsco" when user is in that agency's context):
// - Superadmin: My Dashboard = /dashboard (platform personal), Admin = /admin (nav "Admin Dashboard").
// - Admin (agency): My Dashboard = /itsco/dashboard, Admin = /itsco/admin (orgTo handles slug).
// - Staff (agency): My Dashboard = /itsco/dashboard, Agency dashboard = /itsco/agencydashboard (see orgTo('/agencydashboard') for staff nav if that route exists).
const myDashboardTo = computed(() => {
  const u = authStore.user;
  if (!u) return '/dashboard';
  const role = String(u.role || '').toLowerCase();
  const isProviderPlusExperienceRole =
    role === 'provider_plus' || role === 'clinical_practice_assistant';

  if (isSscSstcTenant.value) {
    if (role === 'club_manager' || role === 'assistant_manager') return orgTo('/club_manager_dashboard');
    return orgTo('/my_club_dashboard');
  }

  // "My Dashboard" should always land on the user's personal dashboard, not admin.
  if (role === 'super_admin' || role === 'superadmin') return orgTo('/dashboard');
  if (isProviderPlusExperienceRole) return orgTo('/dashboard');
  if (role === 'admin' || role === 'support' || role === 'staff' || role === 'provider' || isSupervisor(u)) {
    return orgTo('/dashboard');
  }

  // Keep existing behavior for non-portal roles (guardian, kiosk, etc.).
  return orgTo('/dashboard');
});

const dashboardNavigationEnabled = computed(() => isAuthenticated.value
  && !hideGlobalNavForSchoolStaff.value && !isSscSstcTenant.value);
const { items: dashboardMobileNavItems, contextKey: dashboardMenuContextKey } = useDashboardNavigation({
  user: computed(() => authStore.user), agency: computed(() => agencyStore.currentAgency),
  organizations: computed(() => agencyStore.userAgencies), brandingStore,
  dashboardTo: myDashboardTo, momentumListEnabled, enabled: dashboardNavigationEnabled,
  auricwell: computed(() => route.meta?.auricwellPreview === true)
});
watch(() => dashboardNavigationEnabled.value && brandingStore.dashboardIconOrganization?.id, id => {
  if (id) void agencyStore.hydrateAgencyById(id);
}, { immediate: true });

/** Direct link to personal My Documents (dashboard account tab). */
const myDocumentsTo = computed(() => {
  const dash = myDashboardTo.value;
  if (dash && typeof dash === 'object') {
    return {
      ...dash,
      query: { ...(dash.query || {}), tab: 'my', my: 'documents' }
    };
  }
  const path = String(dash || '/dashboard');
  return { path, query: { tab: 'my', my: 'documents' } };
});

/** Personal My Dashboard surfaces (used by My Dashboard nav click handling). */
const isMyDashboardRoute = computed(() => {
  const p = String(route.path || '');
  return /(^|\/)(dashboard|mydashboard)(\/|$)/i.test(p);
});

/** "My Account" = personal account/security page; "My Dashboard" = club home. */
const myAccountNavTo = computed(() => {
  if (isSscSstcTenant.value) {
    // SSTC: My Account stays inside the Summit member dashboard instead of falling into the shared provider dashboard.
    return { path: orgTo('/my_club_dashboard'), query: { view: 'account' } };
  }
  const t = myDashboardTo.value;
  const path = typeof t === 'string' ? t : (t?.path || '/dashboard');
  return { path, query: { tab: 'my' } };
});

/** Personal My Settings (appearance, hover menus, notifications) inside My Account. */
const mySettingsNavTo = computed(() => {
  if (isSscSstcTenant.value) {
    return { path: orgTo('/my_club_dashboard'), query: { view: 'account', my: 'preferences' } };
  }
  const t = myDashboardTo.value;
  const path = typeof t === 'string' ? t : (t?.path || '/dashboard');
  return { path, query: { tab: 'my', my: 'preferences' } };
});

const showOperationsDashboardLink = computed(() => {
  if (isSscSstcTenant.value) return false;
  const role = String(authStore.user?.role || '').toLowerCase();
  return role === 'provider_plus' || role === 'clinical_practice_assistant' || role === 'admin' || role === 'super_admin';
});

/** Direct Operations Dashboard link in the top bar for CPA / Provider+ (also in hamburger + Management menu). */
const showOpsDashboardTopBarLink = computed(() => {
  if (!showOperationsDashboardLink.value) return false;
  const role = String(authStore.user?.role || '').toLowerCase();
  return role === 'provider_plus' || role === 'clinical_practice_assistant';
});

const opsCycleNavAnchorRef = ref(null);

const canSeeProviderBookingNav = computed(() => {
  const role = String(authStore.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'clinical_practice_assistant', 'provider_plus'].includes(role)
    && !isAffiliationContext.value;
});

const operationsDashboardTo = computed(() => {
  // Same superadmin slug pitfall as Admin Dashboard — keep tenant context.
  const routeSlug = String(route.params?.organizationSlug || '').trim();
  const agencySlug = String(
    agencyStore.currentAgency?.slug || agencyStore.currentAgency?.portal_url || ''
  ).trim();
  const slug = routeSlug || agencySlug;
  if (slug) return `/${slug}/operations-dashboard`;
  return '/operations-dashboard';
});

const opsCycleNavContext = computed(() => {
  const routeSlug = String(route.params?.organizationSlug || '').trim();
  const agencySlug = String(
    agencyStore.currentAgency?.slug || agencyStore.currentAgency?.portal_url || ''
  ).trim();
  return workspaceNavContextFromStores({
    role: authStore.user?.role,
    slug: routeSlug || agencySlug,
    agency: agencyStore.currentAgency,
    branding: brandingStore,
    user: authStore.user,
    isAffiliationContext: isAffiliationContext.value,
    hasHiringFeature: hasHiringFeature.value,
    hasPeopleOpsFeature: hasPeopleOpsFeature.value
  });
});

const useOpsCycleNav = computed(() =>
  showOpsDashboardTopBarLink.value && isOpsCycleNavRole(authStore.user?.role)
);

const opsCycleNavTarget = computed(() => {
  if (!useOpsCycleNav.value) return null;
  return getNextOpsCycleDestination(opsCycleNavContext.value, route.path);
});

const opsCycleNavTo = computed(() => opsCycleNavTarget.value?.path || operationsDashboardTo.value);

const opsCycleNavLabel = computed(() => opsCycleNavTarget.value?.label || 'Operations Dashboard');

const onOpsCycleNavClick = (e) => {
  if (!useOpsCycleNav.value) return;
  const target = opsCycleNavTarget.value;
  if (!target?.path) return;
  e.preventDefault();
  closeMobileMenu();
  router.push(target.path).catch(() => {});
};

// Use the rail's own click handler after reaching the dashboard so custom sections behave identically.
const onDashboardDesktopSectionClick = (item) => {
  closeMobileMenu();
  const target = myDashboardTo.value;
  const path = typeof target === 'string' ? target : target?.path || '/dashboard';
  const query = { ...(isMyDashboardRoute.value ? route.query : {}), dashboardCard: item.id };
  const navigate = isMyDashboardRoute.value ? router.replace : router.push;
  navigate({ path, query }).catch(() => {});
};
// When already on My Dashboard (possibly a drill-in tab), force Overview / clear tab query.
const onMyDashboardClick = (e) => {
  const target = myDashboardTo.value;
  const targetPath = typeof target === 'string' ? target : (target?.path || '/dashboard');
  const curPath = String(route.path || '').replace(/\/$/, '') || '/';
  const wantPath = String(targetPath || '').replace(/\/$/, '') || '/';
  const onSameDashboard = curPath === wantPath || isMyDashboardRoute.value;

  if (!onSameDashboard) return;

  e.preventDefault();
  const q = { ...(route.query || {}) };
  const hadDrillIn = q.tab != null || q.my != null;
  for (const key of ['tab', 'my', 'section', 'profileField', 'profileCategory']) delete q[key];
  if (hadDrillIn || route.fullPath !== wantPath) {
    router.push({ path: wantPath, query: q, hash: '' }).catch(() => {});
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
};

/** Navigate from hamburger "Dashboard sections" (mirrors rail cards). */
const onDashboardMobileNavClick = (item) => {
  if (!item) return;

  // Keep menu open when expanding a nest so Tools children (AI Tools, etc.) appear.
  const isNest =
    item.kind === 'nest' ||
    item.id === 'tools_nest' ||
    item.id === 'portals_nest' ||
    item.id === 'momentum_nest';

  if (
    item.id === 'tools_assessments' ||
    item.id === 'tools_games' ||
    item.id === 'tools_ai' ||
    item.id === 'tools_aids'
  ) {
    closeMobileMenu();
    const tab =
      item.toolsTab ||
      (item.id === 'tools_games' ? 'games' : item.id === 'tools_ai' ? 'ai' : 'assessments');
    router.push(toolsAidsHubLocation(tab, orgTo)).catch(() => {});
    return;
  }

  if (item.id === 'tools_nest') {
    // Expand nest on dashboard and leave the menu open so AI Tools / Assessments show up.
    const dash = myDashboardTo.value;
    const dashPath = typeof dash === 'string' ? dash : (dash?.path || '/dashboard');
    router.push({ path: dashPath, query: { expandNest: 'tools_nest' } }).catch(() => {});
    return;
  }

  closeMobileMenu();
  if (item.to) {
    router.push(String(item.to)).catch(() => {});
    return;
  }
  const dash = myDashboardTo.value;
  const dashPath = typeof dash === 'string' ? dash : (dash?.path || '/dashboard');
  if (item.id === 'my') {
    router.push({ path: dashPath, query: { tab: 'my', my: 'account' } }).catch(() => {});
    return;
  }
  if (item.id === 'tasks_hub') {
    router.push(orgTo('/tasks')).catch(() => {});
    return;
  }
  if (isNest) {
    router.push({ path: dashPath, query: { expandNest: item.id } }).catch(() => {});
    return;
  }
  router.push({ path: dashPath, query: { tab: item.id } }).catch(() => {});
};

const handleLogout = async () => {
  // Straight logout — status/Away is the separate "Set timeout / Away" menu item.
  try {
    await authStore.logout('user_logout', { skipStatusPrompt: true });
  } catch (err) {
    throw err;
  }
};

/** "Set timeout / Away" from Logout ▾ — close sidebar so the status card is usable. */
const onLogoutTimeoutPrompt = async () => {
  // Close after prompt is requested; never close the menu in the same tick as
  // opening the status modal (that aborted Vue's flush — modal never painted).
  await nextTick();
  mobileMenuOpen.value = false;
};

const onSessionUnlock = () => {
  sessionLockStore.unlock();
  sessionLockStore.dismissWarning();
  resetActivityTimer();
};

const onSessionLockLogout = async () => {
  stopActivityTracking({ dismissWarning: false });
  mobileMenuOpen.value = false;
  const { getLoginUrlForRedirect, getCurrentPortalSlugFromHostCache, getCurrentPortalSlugFromPath } =
    await import('./utils/loginRedirect');
  const {
    resolveSessionTimeoutTenantKey,
    rememberSessionEndedContext,
    markSessionEndedRedirecting
  } = await import('./utils/sessionTimeoutBranding');
  markSessionEndedRedirecting();
  const loginUrl = getLoginUrlForRedirect(unref(authStore.user), null, { timeout: true });
  const agency = agencyStore.currentAgency || {};
  const tenantKey = resolveSessionTimeoutTenantKey({
    slug: agency.slug || agency.portal_url || agency.portalUrl,
    portalUrl: agency.portal_url || agency.portalUrl,
    agencyName: agency.name,
    hostSlug: getCurrentPortalSlugFromHostCache() || getCurrentPortalSlugFromPath() || ''
  });
  rememberSessionEndedContext({ loginUrl, tenantKey });
  await authStore.logout('timeout', {
    redirectTo: `/session-ended?tenant=${encodeURIComponent(tenantKey)}&login=${encodeURIComponent(loginUrl)}`
  });
};

// ---- Buildings pending availability badge (admin/staff/CPA) ----
const showBuildingsPendingBadge = computed(() => {
  const r = String(authStore.user?.role || '').toLowerCase();
  return r === 'super_admin' || r === 'admin' || r === 'support' || r === 'clinical_practice_assistant' || r === 'provider_plus' || r === 'staff';
});

const buildingsPendingCount = ref(0);
const officeAvailabilityPendingCount = ref(0);
const schoolAvailabilityPendingCount = ref(0);
const availabilityPendingTitle = computed(() => (
  `${officeAvailabilityPendingCount.value} office request(s) · ${schoolAvailabilityPendingCount.value} school request(s)`
));
let buildingsPendingInterval = null;

const fetchBuildingsPendingCounts = async () => {
  if (!canPollWorkspace()) return;
  if (!isAuthenticated.value) return;
  if (!showBuildingsPendingBadge.value) return;
  try {
    const resp = await api.get('/availability/admin/pending-counts', {
      params: currentAgencyId.value ? { agencyId: Number(currentAgencyId.value) } : undefined,
      skipGlobalLoading: true
    });
    officeAvailabilityPendingCount.value = Number(resp?.data?.officeRequestsPending || 0);
    schoolAvailabilityPendingCount.value = Number(resp?.data?.schoolRequestsPending || 0);
    buildingsPendingCount.value = Number(resp?.data?.total || 0);
  } catch {
    // ignore (badge is best-effort)
  }
};

watch(() => route.meta?.familyCommandCenter, family => {
  if (family) stopActivityTracking();
  else if (isAuthenticated.value) startActivityTracking();
});

function syncAuthenticatedSideEffects(authenticated) {
  if (route.meta?.familyCommandCenter) { stopActivityTracking(); return; }
  if (authenticated) {
    maybeShowLoginSplash();
    startActivityTracking();
    void maybePromptPlannedOutConflict();
    fetchBuildingsPendingCounts();
    if (buildingsPendingInterval) clearInterval(buildingsPendingInterval);
    buildingsPendingInterval = setInterval(fetchBuildingsPendingCounts, 2 * 60 * 1000);
  } else {
    stopActivityTracking();
    plannedOutConflictOpen.value = false;
    plannedOutConflict.value = null;
    buildingsPendingCount.value = 0;
    officeAvailabilityPendingCount.value = 0;
    schoolAvailabilityPendingCount.value = 0;
    if (buildingsPendingInterval) clearInterval(buildingsPendingInterval);
    buildingsPendingInterval = null;
  }
}
watch(isAuthenticated, syncAuthenticatedSideEffects);
watch(currentAgencyId, () => { void fetchBuildingsPendingCounts(); });

// Reload the active season nav whenever the user logs in/out or their agency list changes.
watch(
  [isAuthenticated, () => agencyStore.userAgencies, isSummitStatsChallengeChrome],
  () => { void loadNavActiveSeason(); },
  { immediate: false }
);

function syncSchoolClientsPending([authenticated, showBadge, agencyId]) {
  if (schoolClientsPendingInterval) clearInterval(schoolClientsPendingInterval);
  schoolClientsPendingInterval = null;
  if (authenticated && showBadge && agencyId) {
    fetchSchoolClientsPendingCount();
    schoolClientsPendingInterval = setInterval(fetchSchoolClientsPendingCount, 2 * 60 * 1000);
    return;
  }
  schoolClientsPendingCount.value = 0;
}
watch(
  [isAuthenticated, showSchoolClientsPendingBadge, schoolClientsAgencyId],
  syncSchoolClientsPending
);

function syncPayrollPendingPolling([authenticated, canSee, agencyId]) {
  payrollPendingToastVisible.value=false;payrollNewCount.value=0;
  if (payrollPendingInterval) clearInterval(payrollPendingInterval);
  payrollPendingInterval = null;
  if (authenticated && canSee && agencyId) {
    fetchPayrollPendingSubmissions();
    payrollPendingInterval = setInterval(fetchPayrollPendingSubmissions, 3 * 60 * 1000);
    return;
  }
  payrollPendingCount.value = 0;
  payrollPendingItems.value = [];
}
watch(
  [isAuthenticated, canSeePayrollManagement, currentAgencyId],
  syncPayrollPendingPolling
);

function syncHiringToastPolling() {
  preHireToastVisible.value=false;applicantsToastVisible.value=false;preHireToastCount.value=0;applicantsToastCount.value=0;preHireToastNames.value=[];applicantsToastNames.value=[];
  if (hiringToastInterval) clearInterval(hiringToastInterval);
  hiringToastInterval = null;
  if (canSeeHiringToasts.value) {
    fetchHiringAttentionToasts();
    fetchPeopleOperationsNavCounts();
    hiringToastInterval = setInterval(() => {
      fetchHiringAttentionToasts();
      fetchPeopleOperationsNavCounts();
    }, 3 * 60 * 1000);
    return;
  }
  preHireToastCount.value = 0;
  preHireToastNames.value = [];
  applicantsToastCount.value = 0;
  applicantsToastNames.value = [];
  peopleOpsApplicationsPendingCount.value = 0;
  peopleOpsOnboardingPendingCount.value = 0;
}
watch(
  [isAuthenticated, hasHiringFeature, currentAgencyId, () => hasCapability('canManageHiring'), canSeePeopleOperationsNav],
  syncHiringToastPolling,
  { immediate: true }
);

watch(sessionSettingsKey, (nextKey, prevKey) => {
  if (nextKey === prevKey) return;
  if (!prevKey && Date.now() - getLastActivityConfigFetchedAt() < 15000) return;
  if (isAuthenticated.value && !route.meta?.familyCommandCenter) {
    startActivityTracking({ force: true });
  }
});

// ---- Obnoxious notifications badge (admin/support) ----
const communicationsPendingCount = computed(() => Number(communicationsCountsStore.pendingDeliveryCount || 0));
const communicationsOpenTicketsCount = computed(() => Number(communicationsCountsStore.openTicketsCount || 0));
const communicationsUnreadMessagesCount = computed(() => Number(communicationsCountsStore.unreadMessagesCount || 0));
const communicationsSupportAttentionCount = computed(() => Number(communicationsCountsStore.supportAttentionCount || 0));
const communicationsQualityIssuesCount = computed(() => Number(communicationsCountsStore.qualityIssuesCount || 0));
/** Communications Center dropdown badge: messages + tickets + automation quality/pending. */
const communicationsCenterAttentionCount = computed(() =>
  communicationsUnreadMessagesCount.value +
  communicationsSupportAttentionCount.value +
  communicationsQualityIssuesCount.value +
  communicationsPendingCount.value
);

const communicationsTotalAttentionCount = computed(() => {
  let count = 0;

  if (canUseCommunicationsCenter.value) {
    count += communicationsCenterAttentionCount.value;
  } else {
    count += communicationsUnreadMessagesCount.value;
    if (!isAffiliationContext.value && canUseStandaloneTickets.value) count += communicationsOpenTicketsCount.value;
  }

  count += notificationsUnreadCount.value;

  if (canShowScheduleTopNav.value && !isSscSstcTenant.value && showBuildingsPendingBadge.value) {
    count += buildingsPendingCount.value;
  }

  return count;
});
const showNotificationsObnoxiousBadge = computed(() => {
  if (!isAuthenticated.value) return false;
  if (!isAdminLike.value) return false;
  return notificationsUnreadCount.value > 0;
});
const showNotificationsCompactBadge = computed(() => {
  if (!isAuthenticated.value) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isAdminLike.value) return false;
  return notificationsUnreadCount.value > 0;
});

const shouldUseLoginNotificationsModal = computed(() => {
  if (!isAuthenticated.value) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  if (isAdminLike.value) return false;
  if (isProviderLoginBriefingUser(user.value)) return false;
  return true;
});
const isOnNotificationsRoute = computed(() => String(route.path || '').includes('/notifications'));
const notificationsUnreadLabel = computed(() => (
  notificationsUnreadCount.value === 1 ? 'notification' : 'notifications'
));
const showLoginNotificationsModal = ref(false);
const notificationsNudgeVisible = ref(false);
const loginNotificationGateConsumed = ref(false);
const privilegedLoginBriefingTrigger = ref(0);

const resetLoginNotificationGate = () => {
  loginNotificationGateConsumed.value = false;
};

const handleFreshLoginSignal = () => {
  resetLoginNotificationGate();
  privilegedLoginBriefingTrigger.value = Date.now();
  void maybePromptPlannedOutConflict({ force: true });
};

const plannedOutConflictOpen = ref(false);
const plannedOutConflict = ref(null);

function plannedOutConflictDismissKey(poId) {
  return `plannedOutConflictDismissed:${poId || 'none'}`;
}

async function maybePromptPlannedOutConflict({ force = false } = {}) {
  if (!isAuthenticated.value) return;
  try {
    const data = await presenceSessionStore.refreshFromServer();
    const po = data?.planned_out || null;
    const active = !!(data?.planned_out_active && po?.id);
    if (!active) {
      plannedOutConflictOpen.value = false;
      plannedOutConflict.value = null;
      return;
    }
    // Prompt when unavailable (must choose), or when force-login and any active out.
    const avail = String(po.availability || 'unavailable').toLowerCase();
    if (avail !== 'unavailable' && !force) return;
    try {
      const key = plannedOutConflictDismissKey(po.id);
      if (!force && sessionStorage.getItem(key) === '1') return;
    } catch {
      /* ignore */
    }
    plannedOutConflict.value = po;
    plannedOutConflictOpen.value = true;
  } catch {
    /* ignore */
  }
}

function onPlannedOutConflictResolved({ action } = {}) {
  const id = plannedOutConflict.value?.id;
  if (id && action !== 'end') {
    try {
      sessionStorage.setItem(plannedOutConflictDismissKey(id), '1');
    } catch {
      /* ignore */
    }
  }
  plannedOutConflictOpen.value = false;
  plannedOutConflict.value = null;
}

const closeLoginNotificationsPrompt = ({ showNudge = false, defer = false } = {}) => {
  if (defer) deferUntilNextLogin();
  // Always mark dismissed in sessionStorage so any gate reset can't re-open the modal.
  // signalFreshLogin() clears this on the next fresh login, so it is safe to always set.
  markLoginNotificationDismissed();
  loginNotificationGateConsumed.value = true;
  showLoginNotificationsModal.value = false;
  if (showNudge && notificationsUnreadCount.value > 0) {
    notificationsNudgeVisible.value = true;
    triggerNotificationsNudgeFlash();
  } else {
    notificationsNudgeVisible.value = false;
  }
  clearJustLoggedIn();
};

// ── Login splash (SSTC: team delta stats since last logout) ──────────────────
const loginSplashVisible = ref(false);
const loginSplashSeasons = ref([]);
const loginSplashLastLogout = ref(null);

const maybeShowLoginSplash = async () => {
  if (!isAuthenticated.value) return;
  if (!isSummitStatsChallengeChrome.value) return;
  // Only show on the very first authenticated page load (i.e. right after login)
  let justLoggedIn = false;
  try { justLoggedIn = window.sessionStorage.getItem('justLoggedIn') === 'true'; } catch { /* ignore */ }
  if (!justLoggedIn) return;

  try {
    // Check user preference first
    const prefRes = await api.get('/summit-stats/me/notification-preferences', { skipGlobalLoading: true, skipAuthRedirect: true });
    if (prefRes.data?.prefs?.loginSplash === false) return; // user disabled splash

    const r = await api.get('/summit-stats/me/login-splash', { skipGlobalLoading: true, skipAuthRedirect: true });
    const seasons = r.data?.seasons || [];
    if (!seasons.length) return;
    loginSplashSeasons.value = seasons;
    loginSplashLastLogout.value = r.data?.lastLogoutAt || null;
    // Small delay so the page settles before the modal appears
    setTimeout(() => { loginSplashVisible.value = true; }, 1200);
  } catch {
    // best-effort — never block login flow on splash errors
  }
};
const notificationsNudgeFlash = ref(false);
const notificationsCountsLoadedOnce = ref(false);
const showNotificationsNudge = computed(() => {
  if (!shouldUseLoginNotificationsModal.value) return false;
  if (isOnNotificationsRoute.value) return false;
  if (notificationsUnreadCount.value <= 0) return false;
  return notificationsNudgeVisible.value;
});

const clearJustLoggedIn = () => {
  try {
    window.sessionStorage.removeItem('justLoggedIn');
    window.sessionStorage.removeItem('justLoggedInAt');
  } catch {
    // ignore
  }
};

const triggerNotificationsNudgeFlash = () => {
  notificationsNudgeFlash.value = true;
  window.setTimeout(() => {
    notificationsNudgeFlash.value = false;
  }, 1800);
};

// Play a short notification sound when new notifications arrive (browser may require prior user interaction)
const playNotificationSound = () => {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    osc.type = 'sine';
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Autoplay blocked or unsupported; ignore
  }
};

const loadOfficeToasts = () => loadStaffAnnouncementToasts({
  request: (path, options) => api.get(path, options), userId: user.value?.id,
  currentAgencyId: agencyStore.currentAgency?.id, agencies: agencyStore.userAgencies
});
const recordOfficeToastEvent = (item, eventType) => api.post(
  `/agencies/${item.agency_id || agencyStore.currentAgency?.id}/announcements/${item.id}/events`,
  { eventType }, { skipGlobalLoading: true }
);

// Live toast when new notification arrives (shown to all authenticated users)
const newNotificationToastVisible = ref(false);
const newNotificationToastTimer = ref(null);
const liveNotificationToast = ref({ id: null, title: '', message: '', icon: '🔔' });
const notificationUpdateCursor = ref(0);
const notificationUpdatesInitialized = ref(false);
const notificationToastQueue = ref([]);
const seenNotificationToastIds = new Set();

const dismissNewNotificationToast = () => {
  newNotificationToastVisible.value = false;
  if (newNotificationToastTimer.value) {
    clearTimeout(newNotificationToastTimer.value);
    newNotificationToastTimer.value = null;
  }
  showNextNotificationToast();
};

function showNextNotificationToast() {
  if (newNotificationToastVisible.value || notificationToastQueue.value.length === 0) return;
  const candidate = notificationToastQueue.value.shift();
  const pref = candidate.notification_preference || {};
  liveNotificationToast.value = {
    id: candidate.id,
    title: candidate.title || candidate.catalog?.label || 'New notification',
    message: candidate.message || '',
    icon: candidate.catalog?.icon || '🔔'
  };
  newNotificationToastVisible.value = true;
  if (newNotificationToastTimer.value) clearTimeout(newNotificationToastTimer.value);
  if (pref.toastDurationMode !== 'dismissable') {
    const seconds = Number(pref.toastDurationSeconds || 8);
    newNotificationToastTimer.value = setTimeout(() => {
      newNotificationToastVisible.value = false;
      newNotificationToastTimer.value = null;
      showNextNotificationToast();
    }, seconds * 1000);
  }
  if (pref.sound === true) playNotificationSound();
}

let notificationUpdateInFlight=false;
const showNewNotificationToast = async () => {
  if (!canPollWorkspace() || notificationUpdateInFlight) return;
  notificationUpdateInFlight=true;
  try {
    if (!notificationUpdatesInitialized.value) {
      await initializeNotificationUpdateCursor();
      return;
    }
    const items = [];
    let updates = { items: [], latestId: notificationUpdateCursor.value, hasMore: false };
    do {
      updates = await notificationStore.fetchUpdates(notificationUpdateCursor.value);
      notificationUpdateCursor.value = Math.max(notificationUpdateCursor.value, Number(updates.latestId || 0));
      items.push(...(updates.items || []));
    } while (updates.hasMore && updates.items?.length);
    if (!notificationUpdatesInitialized.value) {
      for (const item of items) seenNotificationToastIds.add(String(item.id));
      notificationUpdatesInitialized.value = true;
      return;
    }
    const candidates = [];
    let localPresence = null;
    let localPresenceLoaded = false;
    const loadLocalPresenceOnce = async () => {
      if (localPresenceLoaded) return localPresence;
      localPresenceLoaded = true;
      try {
        localPresence = await presenceSessionStore.refreshFromServer();
      } catch {
        localPresence = null;
      }
      return localPresence;
    };
    const isLocallyAvailableForMeetingToast = async () => {
      const presence = await loadLocalPresenceOnce();
      const band = availabilityBandForPerson(presence || {
        status: 'offline',
        presence_reason: presenceSessionStore.myReason,
        status_label: presenceSessionStore.myStatusLabel
      });
      const wire = String(presence?.status || '').toLowerCase();
      return band === 'available' && (wire === 'online' || wire === 'active' || !wire);
    };
    for (const item of items) {
      const key = String(item.id);
      if (seenNotificationToastIds.has(key)) continue;
      seenNotificationToastIds.add(key);
      const type = String(item.type || item.notification_type || '').trim();
      if (type === 'kiosk_checkin') continue; // Dedicated acknowledgment splash.
      const meta = item.metadata || item.meta || {};
      if (
        meta.refreshSchedule === true
        || type === 'supervision_session_scheduled'
        || type === 'team_meeting_scheduled'
      ) {
        try {
          window.dispatchEvent(new CustomEvent('pt-schedule-refresh', {
            detail: { reason: type || 'schedule_booked', notificationId: item.id }
          }));
        } catch {
          /* ignore */
        }
      }
      const wantsToast = item.notification_preference?.toast === true;
      if (!wantsToast) continue;
      // Meeting/supervision invites: toast only when the recipient is logged in and Available.
      // Away / busy / offline still get the inbox notification.
      if (type === 'team_meeting_scheduled' || type === 'supervision_session_scheduled') {
        if (!(await isLocallyAvailableForMeetingToast())) continue;
      }
      candidates.push(item);
    }
    notificationToastQueue.value.push(...candidates);
    showNextNotificationToast();
  } catch {
    // Best-effort live notification polling.
  } finally { notificationUpdateInFlight=false; }
};

const maybeShowLoginNotificationsModal = () => {
  if (!isAuthenticated.value) return;
  if (!notificationsCountsLoadedOnce.value) return;
  // sessionStorage flag is the most reliable dismiss signal — check it first.
  if (isLoginNotificationDismissed()) return;

  let justLoggedIn = false;
  try {
    justLoggedIn = window.sessionStorage.getItem('justLoggedIn') === 'true';
  } catch {
    justLoggedIn = false;
  }

  if (loginNotificationGateConsumed.value) {
    if (justLoggedIn) clearJustLoggedIn();
    return;
  }
  if (!justLoggedIn) return;

  if (isProviderLoginBriefingUser(user.value)) {
    clearJustLoggedIn();
    return;
  }

  // Consume immediately so duplicate count fetches cannot re-open the modal.
  loginNotificationGateConsumed.value = true;

  try {
    if (isDeferredForSession.value) return;
    if (isSnoozed.value) return;
    if (
      shouldUseLoginNotificationsModal.value &&
      notificationsUnreadCount.value > 0 &&
      !isOnNotificationsRoute.value
    ) {
      showLoginNotificationsModal.value = true;
      notificationsNudgeVisible.value = false;
    }
  } finally {
    clearJustLoggedIn();
  }
};

const dismissLoginNotifications = () => {
  closeLoginNotificationsPrompt({ showNudge: true });
};

const remindMeNextLogin = () => {
  closeLoginNotificationsPrompt({ defer: true });
};

const snoozeReminder1h = () => {
  snooze1h();
  dismissLoginNotifications();
};

const snoozeReminder3h = () => {
  snooze3h();
  dismissLoginNotifications();
};

const snoozeReminderTomorrow = () => {
  snoozeTomorrow();
  dismissLoginNotifications();
};

const textMeReminder = async () => {
  if (sendingTextReminder.value) return;
  sendingTextReminder.value = true;
  try {
    await api.post('/me/send-reminder-sms', { useDigest: true });
    dismissLoginNotifications();
  } catch (e) {
    const msg = e?.response?.data?.error?.message || 'Failed to send text';
    window.alert(msg);
  } finally {
    sendingTextReminder.value = false;
  }
};


const goToNotifications = async () => {
  markLoginNotificationDismissed();
  loginNotificationGateConsumed.value = true;
  clearJustLoggedIn();
  showLoginNotificationsModal.value = false;
  notificationsNudgeVisible.value = false;
  newNotificationToastVisible.value = false;
  notificationToastQueue.value = [];
  if (newNotificationToastTimer.value) {
    clearTimeout(newNotificationToastTimer.value);
    newNotificationToastTimer.value = null;
  }
  closeAllNavMenus();
  // Render the Teleported modal removal before changing routes. Batching both
  // updates can leave the old modal vnode mounted until a refresh if the large
  // app-shell route render is interrupted.
  await nextTick();
  if (!isOnNotificationsRoute.value) await router.push(notificationsNavTo.value);
};

let notificationsInterval = null;
let notificationsCountsFetchInFlight = false;
const shouldFetchNotificationsCounts = computed(() => {
  if (!isAuthenticated.value) return false;
  if (hideGlobalNavForSchoolStaff.value) return false;
  return true;
});
const fetchNotificationsCounts = async () => {
  if (!canPollWorkspace()) return;
  if (!shouldFetchNotificationsCounts.value) return;
  if (notificationsCountsFetchInFlight) return;
  notificationsCountsFetchInFlight = true;
  try {
    await notificationStore.fetchCounts();
    notificationsCountsLoadedOnce.value = true;
    maybeShowLoginNotificationsModal();
  } catch {
    // best-effort badge; ignore errors
  } finally {
    notificationsCountsFetchInFlight = false;
  }
};

const initializeNotificationUpdateCursor = async () => {
  if (!canPollWorkspace()) return;
  if (notificationUpdatesInitialized.value) return;
  const updates = await notificationStore.fetchUpdates(0, true);
  notificationUpdateCursor.value = Number(updates.latestId || 0);
  notificationUpdatesInitialized.value = true;
};

let notificationUpdatesInterval = null;

function syncNotificationsCounts(enabled) {
  if (enabled) {
    fetchNotificationsCounts();
    void initializeNotificationUpdateCursor();
    if (notificationsInterval) clearInterval(notificationsInterval);
    notificationsInterval = setInterval(fetchNotificationsCounts, 2 * 60 * 1000);
    // Faster schedule/invite sync than the 2-minute badge poll.
    if (notificationUpdatesInterval) clearInterval(notificationUpdatesInterval);
    notificationUpdatesInterval = setInterval(() => {
      void showNewNotificationToast();
    }, 20 * 1000);
  } else {
    showLoginNotificationsModal.value = false;
    notificationsNudgeVisible.value = false;
    notificationsCountsLoadedOnce.value = false;
    notificationUpdatesInitialized.value = false;
    notificationUpdateCursor.value = 0;
    notificationToastQueue.value = [];
    seenNotificationToastIds.clear();
    if (notificationsInterval) clearInterval(notificationsInterval);
    notificationsInterval = null;
    if (notificationUpdatesInterval) clearInterval(notificationUpdatesInterval);
    notificationUpdatesInterval = null;
  }
}
watch(shouldFetchNotificationsCounts, syncNotificationsCounts);


let communicationsCountsInterval = null;
/** Avoid `{ immediate: true }` here: it runs during setup() and has repeatedly hit TDZ with minified bundles. */
function syncCommunicationsCountsWithEngagementMenu(enabled) {
  if (enabled) {
    void communicationsCountsStore.fetchCounts();
    if (communicationsCountsInterval) clearInterval(communicationsCountsInterval);
    communicationsCountsInterval = setInterval(() => communicationsCountsStore.fetchCounts(), 2 * 60 * 1000);
  } else {
    if (communicationsCountsInterval) clearInterval(communicationsCountsInterval);
    communicationsCountsInterval = null;
  }
}
watch(showEngagementMenu, syncCommunicationsCountsWithEngagementMenu);
useSessionPolling(() => {
  if (!isAuthenticated.value) return;
  void fetchBuildingsPendingCounts(); void fetchSchoolClientsPendingCount();
  void fetchPayrollPendingSubmissions(); void fetchPeopleOperationsNavCounts(); void fetchHiringAttentionToasts();
  if (shouldFetchNotificationsCounts.value) { void fetchNotificationsCounts(); void showNewNotificationToast(); }
  if (showEngagementMenu.value) void communicationsCountsStore.fetchCounts();
});
watch(() => agencyStore.currentAgency?.id, (nextId, prevId) => {
  if (nextId === prevId) return;
  if (showEngagementMenu.value) void communicationsCountsStore.fetchCounts();
});

watch(() => route.path, (path, prevPath) => {
  if (!path || path === prevPath) return;
  if (path.includes('/admin/communications') || path.includes('/tickets')) {
    void communicationsCountsStore.fetchCounts();
  } else if (path.includes('/messages') && !communicationsCountsStore.unreadCountKnown) {
    void communicationsCountsStore.fetchCounts();
  }
});

watch(isOnNotificationsRoute, (onNotifications) => {
  if (onNotifications) {
    showLoginNotificationsModal.value = false;
    notificationsNudgeVisible.value = false;
    newNotificationToastVisible.value = false;
    notificationToastQueue.value = [];
    if (newNotificationToastTimer.value) {
      clearTimeout(newNotificationToastTimer.value);
      newNotificationToastTimer.value = null;
    }
  }
});

watch(notificationsUnreadCount, (next, prev) => {
  // When count drops to zero, clear modals/nudges
  if (next <= 0) {
    showLoginNotificationsModal.value = false;
    notificationsNudgeVisible.value = false;
    return;
  }
  // Only for non-admin: manage login modal and nudge
  if (shouldUseLoginNotificationsModal.value) {
    if (notificationsNudgeVisible.value && next > prev) {
      triggerNotificationsNudgeFlash();
    }
  }
  // For ALL authenticated users: live toast when NEW notification arrives
  if (!isAuthenticated.value || isOnNotificationsRoute.value) return;
  if (prev === undefined || next <= prev) return;
  void showNewNotificationToast();
});

watch(() => route.params.organizationSlug, async (newSlug) => {
  if (isSchoolOnboardingDemoRoute(route)) return;
  if (newSlug) {
    await organizationStore.fetchBySlug(newSlug);
  } else if (!newSlug) {
    organizationStore.clearOrganization();
  }
});

onMounted(async () => {
  const initialOrganizationIsCurrent = captureOrganizationNavigation(authStore);
  document.addEventListener('click', onDocumentClick);
  window.addEventListener('app:just-logged-in', handleFreshLoginSignal);
  window.addEventListener('school-clients-pending-changed', fetchSchoolClientsPendingCount);
  router.afterEach(() => closeAllNavMenus());

  // Run all initial syncs that were previously `{ immediate: true }` watchers.
  // Deferring to nextTick guarantees every setup() declaration is fully initialized,
  // preventing TDZ crashes in minified bundles.
  void nextTick(() => {
    syncPageLoading(globalLoading.value);
    applyPreviewToDocument(effectivePreviewViewport.value);
    syncAuthenticatedSideEffects(isAuthenticated.value);
    syncSchoolClientsPending([isAuthenticated.value, showSchoolClientsPendingBadge.value, schoolClientsAgencyId.value]);
    syncNotificationsCounts(shouldFetchNotificationsCounts.value);
    syncCommunicationsCountsWithEngagementMenu(showEngagementMenu.value);
    syncIndirectTimeSessionPolling();
    syncRegistryGamesNav(canSeeGamesNav.value);
    syncPayrollPendingPolling([
      isAuthenticated.value,
      canSeePayrollManagement.value,
      currentAgencyId.value
    ]);
    if (isSummitStatsChallengeChrome.value) tutorialStore.setEnabled(false);
    void loadProgramWorkspaceOrgs();
    void loadAssignedEventPortals();
    void loadDirectoryEventPortals();
    void loadNavActiveSeason();
    // Organization context from route
    if (!initialOrganizationIsCurrent()) return;
    const slug = route.params.organizationSlug;
    if (isSchoolOnboardingDemoRoute(route)) {
      // Hogwarts demo sets organization + ITSCO branding in SchoolOnboardingDemoView.
    } else if (slug) {
      organizationStore.fetchBySlug(slug);
    } else {
      organizationStore.clearOrganization();
    }
  });

  // Initialize superadmin preview mode (if enabled locally).
  if (isSuperAdminUser.value) {
    loadPreviewViewport();
  }

  window.addEventListener('superadmin-preview-updated', onPreviewUpdated);

  // Hydrate organization context and portal theme concurrently without blocking first paint
  // behind a full-screen loading overlay (main.js and router.beforeEach already prime them).
  const routeSlug = typeof route.params.organizationSlug === 'string'
    ? String(route.params.organizationSlug).trim()
    : '';
  void Promise.allSettled([
    routeSlug ? organizationStore.fetchBySlug(routeSlug) : Promise.resolve(),
    !isSchoolOnboardingDemoRoute(route)
      ? brandingStore.initializePortalTheme().then(() => (
          routeSlug && initialOrganizationIsCurrent()
            ? brandingStore.fetchAgencyTheme(routeSlug)
            : null
        ))
      : Promise.resolve()
  ]);

  // Do not hold the global loader on agency catalog / prefs / refreshUser.
  // These were sequentially awaited and blocked first paint for ~6–9s on ITSCO (esp. super_admin GET /agencies).
  if (isAuthenticated.value && !route.meta?.familyCommandCenter) {
    void startActivityTracking();

    void (async () => {
      try {
        if (authStore.user?.role === 'super_admin') {
          if (!Array.isArray(agencyStore.agencies) || agencyStore.agencies.length === 0) {
            await agencyStore.fetchAgencies();
          }
        } else if (!Array.isArray(agencyStore.userAgencies) || agencyStore.userAgencies.length === 0) {
          await agencyStore.fetchUserAgencies();
        }
      } catch {
        // ignore
      }
    })();

    void (async () => {
      const uid = authStore.user?.id;
      if (uid) {
        try {
          const { default: api } = await import('./services/api');
          const { applyThemePreference, getConfiguredThemePreference, setThemePreference } = await import('./utils/darkMode');
          const {
            applyAccessibilityPrefs,
            getStoredAccessibilityPrefs,
            getStoredNavHoverMenusEnabled,
            setStoredNavHoverMenusEnabled
          } = await import('./utils/accessibilityPrefs');
          const { useUserPreferencesStore } = await import('./store/userPreferences');
          const res = await api.get(`/users/${uid}/preferences`, { skipGlobalLoading: true });
          const data = res?.data || {};
          const theme = getConfiguredThemePreference(uid, data);
          if (theme) setThemePreference(uid, theme);
          else applyThemePreference('light');
          const storedNavHover = getStoredNavHoverMenusEnabled(uid);
          const navHover = storedNavHover !== null ? storedNavHover : data.nav_hover_menus_enabled !== false;
          setStoredNavHoverMenusEnabled(uid, navHover);
          const prefsStore = useUserPreferencesStore();
          prefsStore.setFromApi({ ...data, nav_hover_menus_enabled: navHover });
          try {
            const { useTutorialStore } = await import('./store/tutorial');
            useTutorialStore().hydrateFromPreferences?.(uid, data);
          } catch { /* ignore */ }
          const density = data.layout_density || 'standard';
          document.documentElement.removeAttribute('data-layout-density');
          if (density !== 'standard') document.documentElement.setAttribute('data-layout-density', density);
          const storedA11y = getStoredAccessibilityPrefs(uid);
          applyAccessibilityPrefs({
            highContrast: storedA11y?.highContrast ?? !!data.high_contrast_mode,
            largerText: storedA11y?.largerText ?? !!data.larger_text,
            reducedMotion: storedA11y?.reducedMotion ?? !!data.reduced_motion
          });
        } catch {
          /* ignore - use localStorage fallback */
        }
      }

      try {
        if (authStore.user && authStore.refreshUser && !authStore.isRecentlyVerified?.()) {
          await authStore.refreshUser();
        }
      } catch (err) {
        console.error('Error checking user role:', err);
      }
    })();
  }
});

// Do not begin a global loader on every route change — soft navigations (query/replace)
// were opening/closing "Loading…" in <5ms and flashing the overlay via LOADER_MIN.
// Longer API work still drives the overlay through the axios interceptor.

onUnmounted(() => {
  unbindNavLinksScrollHelpers();
  document.removeEventListener('click', onDocumentClick);
  window.removeEventListener('app:just-logged-in', handleFreshLoginSignal);
  window.removeEventListener('school-clients-pending-changed', fetchSchoolClientsPendingCount);
  window.removeEventListener('superadmin-preview-updated', onPreviewUpdated);
  stopActivityTracking();
  if (buildingsPendingInterval) clearInterval(buildingsPendingInterval);
  buildingsPendingInterval = null;
  if (notificationsInterval) clearInterval(notificationsInterval);
  notificationsInterval = null;
  if (schoolClientsPendingInterval) clearInterval(schoolClientsPendingInterval);
  schoolClientsPendingInterval = null;
});
</script>

<style scoped>
.preview-root {
  min-height: 100vh;
}

.agency-loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--bg) 94%, transparent);
  backdrop-filter: blur(4px);
}

.agency-loading-card {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  padding: 22px 22px 18px;
  border-radius: 16px;
  background: var(--bg-card);
  color: var(--text-primary);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-lg);
  min-width: min(420px, 90vw);
  /* Clip logos during 360° spin (diagonal exceeds unrotated width/height). */
  overflow: hidden;
}

.agency-loading-logo {
  /* Square frame: rotated logo’s circumscribed circle stays inside. */
  width: clamp(7.25rem, 30vw, 10.5rem);
  height: clamp(7.25rem, 30vw, 10.5rem);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.agency-loading-logo :deep(.loader-logo) {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Spin the actual logo image (when present). */
:deep(.loader-logo .logo-image) {
  animation: agencyLogoSpin 1.05s linear infinite;
  transform-origin: 50% 50%;
  /* Override fixed xlarge height + unbounded width so spin cannot escape the frame. */
  height: auto !important;
  width: auto;
  max-width: 68%;
  max-height: 68%;
  object-fit: contain;
}

@keyframes agencyLogoSpin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.agency-loading-text {
  font-weight: 800;
  color: var(--text-primary);
  letter-spacing: -0.01em;
}

/* Constrain app width in preview modes */
.preview-root[data-preview-viewport="tablet"] #app,
.preview-root[data-preview-viewport="mobile"] #app {
  margin: 0 auto;
  border: 1px solid rgba(0, 0, 0, 0.15);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
  border-radius: 16px;
  overflow: hidden;
  position: relative;
  /* Create a containing block so `position: fixed` UI (drawer/overlay) stays inside the preview frame */
  transform: translateZ(0);
  height: 100vh;
  max-height: 100vh;
  overflow-y: auto;
  background: var(--bg-card);
}

/* In preview frames, keep drawer/overlay constrained to the frame canvas. */
.preview-root[data-preview-viewport="tablet"] .mobile-sidebar,
.preview-root[data-preview-viewport="mobile"] .mobile-sidebar {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  max-height: 100%;
}

.preview-root[data-preview-viewport="tablet"] .mobile-overlay,
.preview-root[data-preview-viewport="mobile"] .mobile-overlay {
  position: absolute;
  inset: 0;
}

.preview-root[data-preview-viewport="tablet"] #app {
  width: 768px;
  max-width: 768px;
}

.preview-root[data-preview-viewport="mobile"] #app {
  width: 390px;
  max-width: 390px;
}

/* Force hamburger-only nav in preview modes (even on wide desktop windows) */
.preview-root[data-preview-viewport="tablet"] .nav-links-wrapper,
.preview-root[data-preview-viewport="mobile"] .nav-links-wrapper {
  display: none !important;
}

/* Add some backdrop contrast in preview modes */
.preview-root[data-preview-viewport="tablet"],
.preview-root[data-preview-viewport="mobile"] {
  background: #f1f5f9;
  padding: 18px 10px;
}

.navbar {
  position: relative;
  isolation: isolate;
  background:
    linear-gradient(
      125deg,
      color-mix(in srgb, var(--primary) 88%, #0f172a 12%) 0%,
      var(--primary) 38%,
      color-mix(in srgb, var(--primary) 72%, var(--secondary, #0d9488) 28%) 100%
    );
  color: white;
  padding: 20px 0;
  /* Push content below the iOS Dynamic Island / notch / status bar */
  padding-top: max(20px, env(safe-area-inset-top, 20px));
  box-shadow:
    0 8px 32px rgba(15, 23, 42, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.14);
  border-bottom: none;
  width: 100%;
  max-width: 100vw;
  flex-shrink: 0;
  z-index: 10100;
  /* clip stops the bar from expanding the page horizontally while still
     allowing position:absolute dropdowns to paint outside (clip ≠ hidden) */
  overflow-x: clip;
  overflow-y: visible;
  box-sizing: border-box;
}
.navbar.navbar--platform { background: #1D2633; }
.navbar.navbar--platform::after { background: #B80016; }
.navbar::before {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  background:
    radial-gradient(ellipse 90% 140% at 8% -30%, rgba(255, 255, 255, 0.16), transparent 58%),
    radial-gradient(ellipse 70% 100% at 92% 120%, rgba(255, 255, 255, 0.08), transparent 52%),
    linear-gradient(180deg, rgba(255, 255, 255, 0.06) 0%, transparent 42%);
}
.navbar::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  pointer-events: none;
  z-index: 1;
  background: linear-gradient(
    90deg,
    var(--accent),
    color-mix(in srgb, var(--accent) 55%, var(--secondary, #0d9488) 45%),
    color-mix(in srgb, var(--secondary, #0d9488) 80%, #fff 20%)
  );
}
.navbar .container,
.navbar .nav-content {
  position: relative;
  z-index: 2;
}
/* Directory right-flyouts extend horizontally past the bar */
.navbar:has(.nav-dropdown-menu-wide) {
  overflow: visible;
}

/* Native app: extra safety in case env() isn't supported */
.is-native .navbar {
  padding-top: max(44px, env(safe-area-inset-top, 44px));
}

.navbar .container {
  overflow: visible;
  max-width: 100%;
  width: 100%;
  min-width: 0;
  padding-left: 20px;
  padding-right: 20px;
  box-sizing: border-box;
}

.navbar .nav-title,
.navbar .brand-trigger,
.navbar .mobile-menu-toggle,
.navbar .nav-availability-label,
.navbar .nav-availability-info {
  color: var(--header-text-color, #fff) !important;
}

.nav-content {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 28px;
  max-width: 100%;
  min-width: 0;
  /* Allow dropdowns (e.g., Switch Tenant) to render outside navbar row */
  overflow: visible;
  position: relative;
  /* Breathing room so content never jams against the left/right edges */
  padding-left: 8px;
  padding-right: 8px;
}

.nav-brand {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-shrink: 0;
  min-width: 0;
}

.brand-switcher {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.brand-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: transparent;
  border: none;
  padding: 0;
  cursor: pointer;
  color: inherit;
}

.brand-caret {
  font-size: 12px;
  opacity: 1;
  margin-left: 2px;
}

.brand-menu {
  position: absolute;
  top: calc(100% + 10px);
  left: 0;
  min-width: 220px;
  background: var(--bg-card);
  color: var(--text-primary);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: var(--shadow-lg);
  padding: 10px;
  z-index: 1100;
}

.nav-dropdown {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.nav-dropdown-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: none;
  color: white;
  padding: 6px 12px;
  border-radius: 6px; /* match nav links */
  font-weight: 400;
  cursor: pointer;
  transition: background-color 0.2s;
  font-size: 16px;
  font-family: var(--agency-font-family, var(--font-body));
}

.nav-dropdown-trigger:hover {
  background-color: rgba(255,255,255,0.1);
}

.nav-dropdown-label {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

/* On smaller screens, truncate nav dropdown labels (e.g. Communications → Comm...) */
@media (max-width: 1100px) {
  .nav-dropdown-trigger .nav-dropdown-label {
    max-width: 5em;
  }
}

@media (max-width: 992px) {
  .nav-dropdown-trigger .nav-dropdown-label {
    max-width: 4em;
  }
}

.nav-dropdown-menu {
  position: absolute;
  top: calc(100% + 2px);
  left: 50%;
  transform: translateX(-50%);
  min-width: 220px;
  /* Ensure the dropdown never goes off-screen horizontally on narrow viewports */
  max-width: min(320px, calc(100vw - 24px));
  /* Show full menu height; parent nav row reserves space via .nav-menus-open */
  max-height: none;
  overflow-y: visible;
  background: var(--bg-card);
  color: var(--text-primary);
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: var(--shadow-lg);
  padding: 10px;
  z-index: 1100;
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* Match top-nav text sizing */
}

.nav-dropdown-menu::before {
  content: '';
  position: absolute;
  top: -14px;
  left: -10px;
  right: -10px;
  height: 14px;
}

.nav-dropdown-menu {
  font-size: 16px;
}

.nav-dropdown-sep {
  height: 1px;
  background: #e2e8f0;
  margin: 8px 4px;
}

.nav-dropdown-menu a {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  /* IMPORTANT: override .nav-links a { color: white } */
  color: var(--text-primary) !important;
  text-decoration: none;
  /* Match top-nav link typography */
  font-size: inherit;
  font-weight: 400;
  font-family: var(--agency-font-family, var(--font-body));
}

.nav-dropdown-menu .nav-badge {
  flex-shrink: 0;
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  /* Explicit colors so badges are visible on white dropdown (--danger may be unset) */
  background: var(--danger, var(--error, #CC3D3D)) !important;
  color: white !important;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 700;
  border-radius: 999px;
}

.nav-dropdown-menu a:hover {
  background: #f8fafc;
}

.nav-dropdown-empty {
  display: block;
  padding: 8px 10px;
  color: var(--text-secondary, #64748b);
  font-size: 0.85rem;
}

.nav-tools-dropdown .nav-tools-menu {
  left: 0;
  transform: none;
  min-width: min(520px, calc(100vw - 24px));
  max-width: min(560px, calc(100vw - 24px));
  padding: 8px;
}
.nav-tools-panel {
  display: grid;
  grid-template-columns: 150px 1fr;
  gap: 6px;
  min-height: 220px;
}
.nav-tools-categories {
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-right: 1px solid #e2e8f0;
  padding-right: 6px;
}
.nav-tools-cat {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  border: none;
  background: transparent;
  text-align: left;
  padding: 10px 10px;
  border-radius: 10px;
  cursor: pointer;
  color: var(--text-primary);
  font-size: 0.95rem;
  font-family: var(--agency-font-family, var(--font-body));
  text-decoration: none;
  box-sizing: border-box;
}
.nav-tools-cat:hover,
.nav-tools-cat.active {
  background: #f0fdfa;
  color: #0f766e;
}
.nav-tools-cat-label { font-weight: 600; }
.nav-tools-cat-chevron { color: #94a3b8; }
.nav-tools-flyout {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: min(60vh, 360px);
  overflow-y: auto;
  padding-left: 4px;
}
.nav-tools-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-radius: 10px;
  padding: 4px 4px 4px 8px;
}
.nav-tools-item:hover {
  background: #f8fafc;
}
.nav-tools-item--disabled {
  opacity: 0.7;
}
.nav-tools-item-main {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
  padding: 6px 4px;
  color: var(--text-primary);
  font-size: 0.9rem;
  font-family: var(--agency-font-family, var(--font-body));
  display: flex;
  align-items: center;
  gap: 8px;
}
.nav-tools-item-main:disabled {
  cursor: default;
  color: #64748b;
}
.nav-tools-soon {
  font-size: 0.68rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: #92400e;
  background: #fef3c7;
  border-radius: 999px;
  padding: 2px 6px;
}
.nav-tools-item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  opacity: 0.35;
}
.nav-tools-item:hover .nav-tools-item-actions,
.nav-tools-item:focus-within .nav-tools-item-actions {
  opacity: 1;
}
.nav-tools-item-actions button {
  border: 1px solid #e2e8f0;
  background: var(--bg-card);
  border-radius: 8px;
  padding: 3px 6px;
  font-size: 0.68rem;
  font-weight: 700;
  color: #475569;
  cursor: pointer;
}
.nav-tools-item-actions button:hover {
  border-color: #99f6e4;
  color: #0f766e;
}

.nav-dropdown-menu-wide {
  min-width: 280px;
  /* Flyouts extend to the right — do not clip them */
  overflow: visible;
  max-height: none;
}
.nav-dropdown-group {
  padding: 2px 0 4px;
}

/* Directory subgroups: open to the right so the main list stays scannable */
.nav-dropdown-menu-wide .nav-dropdown-group-flyout {
  position: relative;
  padding: 0;
}
.nav-dropdown-menu-wide .nav-dropdown-group {
  padding: 0;
  margin: 0;
}
.nav-dropdown-menu-wide .directory-bottom-links {
  display: flex;
  flex-direction: column;
  gap: 0;
}
.nav-dropdown-menu-wide .directory-bottom-links > a {
  width: 100%;
  box-sizing: border-box;
  margin: 0;
  justify-content: flex-start;
}
.nav-dropdown-menu-wide .directory-bottom-links > .directory-clients-flyout {
  padding: 0;
  margin: 0;
}
.nav-dropdown-menu-wide .directory-bottom-links > .directory-clients-flyout > .nav-dropdown-group-trigger,
.nav-dropdown-menu-wide .directory-bottom-links > .directory-clients-flyout > .directory-clients-trigger {
  width: 100%;
}
.nav-dropdown-group-trigger-split,
.directory-clients-trigger {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 10px;
}
.nav-dropdown-group-trigger-split:hover,
.directory-clients-trigger:hover {
  background: #f8fafc;
}
.nav-dropdown-group-link {
  flex: 1;
  min-width: 0;
  padding: 0;
  margin: 0;
  color: var(--text-primary) !important;
  text-decoration: none !important;
  font: inherit;
  font-weight: 400;
  background: transparent !important;
}
/* Beat `.nav-dropdown-menu a { padding: 8px 10px }` so Clients lines up with sibling links */
.nav-dropdown-menu .nav-dropdown-group-link {
  padding: 0 !important;
}
.nav-dropdown-group-link-static {
  flex: 1;
  min-width: 0;
  color: var(--text-primary);
}
.mobile-clients-nav-split {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.mobile-clients-sublink {
  flex: 1 1 100%;
  margin-left: 12px;
}
.mobile-nav-group-link {
  flex: 1;
  min-width: 0;
  text-decoration: none !important;
  color: inherit !important;
}
.mobile-nav-group-link-static {
  flex: 1;
  min-width: 0;
}
.mobile-nav-group-caret-btn {
  border: none;
  background: transparent;
  padding: 4px 8px;
  margin: 0;
  cursor: pointer;
  color: inherit;
}
.nav-dropdown-menu-wide a.nav-dropdown-group-trigger {
  text-decoration: none;
}
.nav-dropdown-menu-wide .nav-dropdown-sep {
  margin-left: 0;
  margin-right: 0;
}
.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-items {
  position: absolute;
  left: calc(100% - 6px);
  top: 0;
  z-index: 1200;
  min-width: 280px;
  max-width: min(560px, calc(100vw - 24px));
  width: max-content;
  max-height: min(70vh, 520px);
  overflow-x: auto;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: #cbd5e1 transparent;
  /* Override inline nested indent styles so the main Directory list stays flush */
  margin: 0 !important;
  padding: 8px !important;
  border: 1px solid #e2e8f0 !important;
  border-left: 1px solid #e2e8f0 !important;
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: var(--bg-card);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14);
}

.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-items.nav-flyout-flip-left {
  left: auto;
  right: calc(100% - 6px);
}

.directory-public-links-items {
  min-width: 320px;
  max-width: min(640px, calc(100vw - 24px)) !important;
}
.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-items a {
  padding-left: 10px;
}
/* Nested lists only inside a flyout panel — never on the main Directory column */
.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-items .nav-dropdown-group-items-nested {
  position: static;
  margin: 0 0 4px 8px;
  padding: 2px 0 2px 8px;
  max-height: none;
  overflow: visible;
  border: none;
  border-left: 2px solid #e2e8f0;
  border-radius: 0;
  box-shadow: none;
  background: transparent;
}
.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-trigger:hover,
.nav-dropdown-menu-wide .nav-dropdown-group-flyout:hover > .nav-dropdown-group-trigger {
  background: #f0fdfa;
}
/* Keep caret pointing right for flyouts (submenu cue) */
.nav-dropdown-menu-wide .nav-dropdown-group-flyout > .nav-dropdown-group-trigger .nav-dropdown-group-caret.open {
  transform: none;
  opacity: 0.9;
  color: #0f766e;
}
.nav-dropdown-group-label {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-secondary, #64748b);
  padding: 6px 10px 4px;
}
.nav-dropdown-group-trigger {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 0;
  padding: 8px 10px;
  background: transparent;
  border: none;
  border-radius: 10px;
  cursor: pointer;
  text-align: left;
  font: inherit;
  font-size: inherit;
  font-weight: 400;
  text-transform: none;
  letter-spacing: normal;
  /* Match `.nav-dropdown-menu a` so collapsible rows read like normal links */
  color: var(--text-primary) !important;
}
.nav-dropdown-group-trigger:hover {
  background: #f8fafc;
  color: var(--text-primary) !important;
}
.nav-dropdown-group-caret {
  display: inline-block;
  flex-shrink: 0;
  font-size: 12px;
  line-height: 1;
  opacity: 0.55;
  transition: transform 0.15s ease;
}
.nav-dropdown-group-caret.open {
  transform: rotate(90deg);
}
.nav-dropdown-group-caret-btn {
  border: none;
  background: transparent;
  padding: 0 2px;
  margin: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  color: inherit;
}
.school-mgmt-trigger {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
}
.school-mgmt-label {
  flex: 1;
  text-align: left;
  font-weight: 600;
}
.school-mgmt-link {
  flex: 1;
  padding: 0 !important;
  margin: 0 !important;
  color: inherit !important;
  text-decoration: none !important;
  font-weight: 600;
  background: transparent !important;
}
.school-portals-nav {
  padding: 0;
}
.school-portals-nav > .nav-dropdown-group-trigger {
  padding-left: 10px;
  font-size: 15px;
}
.school-portals-nav-label {
  flex: 1;
}
.affiliations-nav-link {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  text-align: left;
  background: transparent;
  border: 0;
  cursor: pointer;
  color: inherit;
  font: inherit;
}
.affiliations-nav-name {
  font-weight: 600;
}
.affiliations-nav-type {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.72;
}
button.nav-dropdown-button-link {
  padding: 8px 12px;
}
button.nav-dropdown-button-link:hover {
  background: rgba(15, 23, 42, 0.06);
}
.school-mgmt-flash {
  animation: school-mgmt-flash-twice 1.1s ease-in-out 1;
}
@keyframes school-mgmt-flash-twice {
  0%,
  100% {
    background: transparent;
    box-shadow: none;
  }
  15%,
  35% {
    background: rgba(14, 116, 144, 0.16);
    box-shadow: inset 0 0 0 1px rgba(14, 116, 144, 0.35);
  }
  50% {
    background: transparent;
    box-shadow: none;
  }
  65%,
  85% {
    background: rgba(14, 116, 144, 0.16);
    box-shadow: inset 0 0 0 1px rgba(14, 116, 144, 0.35);
  }
}
.nav-dropdown-group-items {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 0 10px 10px;
  padding-left: 8px;
  border-left: 2px solid #e2e8f0;
}
.nav-dropdown-group-items a {
  padding-left: 10px;
  font-size: 15px;
}

.directory-public-links-items .nav-dropdown-group-label:first-of-type {
  padding-top: 2px;
}
.nav-dropdown-muted {
  font-size: 14px;
  color: var(--text-secondary, #64748b);
  padding: 6px 10px;
}
.nav-dropdown-error {
  font-size: 14px;
  color: #b91c1c;
  padding: 6px 10px;
}
.nav-dropdown-external-link {
  display: block;
  padding: 6px 10px;
  padding-left: 10px;
  font-size: 15px;
  color: var(--text-primary);
  text-decoration: none;
  border-radius: 8px;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
  line-height: 1.35;
}
.nav-dropdown-external-link:hover {
  background: #f8fafc;
}
.nav-dropdown-external-hint {
  display: block;
  font-size: 12px;
  font-weight: 400;
  opacity: 0.72;
  margin-top: 2px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.mobile-nav-sublabel.nav-dropdown-group-label {
  padding: 10px 12px 4px 20px;
  margin: 0;
}

.brand-menu-title {
  font-weight: 800;
  font-size: 13px;
  margin-bottom: 8px;
  color: var(--text-primary);
}

.brand-menu-section {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary);
  margin: 8px 0 6px;
}

.brand-option {
  width: 100%;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  padding: 8px 10px;
  border-radius: 10px;
  cursor: pointer;
  color: var(--text-primary);
  font-size: 13px;
}

.brand-option:hover {
  background: #f8fafc;
  border-color: #e2e8f0;
}

.brand-option.active {
  background: #eef2ff;
  border-color: #c7d2fe;
  color: #1e3a8a;
}

.nav-logo {
  flex-shrink: 0;
}

.nav-title {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
  text-transform: uppercase;
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 1;
  min-width: 0;
}

.sstc-nav-brand-label {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  color: #1e3a8a;
  background: #eef2ff;
  border: 1px solid #c7d2fe;
  border-radius: 999px;
  padding: 4px 10px;
  line-height: 1;
}

.nav-surface-switcher {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  margin-right: 6px;
}
.nav-surface-switcher-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--header-text-color, #fff);
  opacity: 0.92;
  white-space: nowrap;
}
.nav-surface-switcher-select {
  font-size: 13px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  background: rgba(255, 255, 255, 0.12);
  color: var(--header-text-color, #fff);
  max-width: 210px;
}

.mobile-surface-switcher {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 16px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
}
.mobile-surface-switcher-label {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
}
.mobile-surface-switcher-select {
  font-size: 15px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  width: 100%;
}

/* Wrapper for nav-links — horizontal scroll when items overflow (common under ~1600px).
   Do NOT use mask-image / -webkit-mask-image here: with overflow-x:auto it causes
   intermittent blank/corrupt paint on scroll (fixed only by scrolling back). Use
   absolute ::before/::after fades instead. */
.nav-links-wrapper {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-x: contain;
  touch-action: pan-x;
  scrollbar-width: thin;
  scrollbar-color: rgba(255, 255, 255, 0.45) transparent;
  /* Isolate scroll layer so dropdowns / brand menu aren't dragged into bad compositing */
  transform: translateZ(0);
}

.nav-links-wrapper::before,
.nav-links-wrapper::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  width: 28px;
  pointer-events: none;
  z-index: 3;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.nav-links-wrapper::before {
  left: 0;
  background: linear-gradient(90deg, color-mix(in srgb, var(--primary) 92%, #0f172a 8%), transparent);
}
.nav-links-wrapper::after {
  right: 0;
  background: linear-gradient(270deg, color-mix(in srgb, var(--primary) 92%, #0f172a 8%), transparent);
}
.navbar--platform .nav-links-wrapper::before { background: linear-gradient(90deg, #1D2633, transparent); }
.navbar--platform .nav-links-wrapper::after { background: linear-gradient(270deg, #1D2633, transparent); }
.nav-links-wrapper.nav-links-fade-start::before,
.nav-links-wrapper.nav-links-fade-end::after {
  opacity: 1;
}

.nav-links-wrapper::-webkit-scrollbar {
  height: 6px;
}
.nav-links-wrapper::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.4);
  border-radius: 999px;
}
.nav-links-wrapper::-webkit-scrollbar-track {
  background: transparent;
}

.nav-links {
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: nowrap;
  flex-shrink: 0;
  min-width: max-content;
}

.nav-right-group {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-left: auto;
  flex-shrink: 0;
  position: relative;
  overflow: visible;
}

/* Dropdowns/flyouts paint below the scroll row without disabling horizontal scroll */
.nav-links-wrapper.nav-menus-open {
  overflow-x: auto;
  overflow-y: hidden;
  /* Tall enough for Management / Communications (30+ items) without inner scroll */
  padding-bottom: 1400px;
  margin-bottom: -1400px;
}
.nav-links-wrapper.nav-menus-open::before,
.nav-links-wrapper.nav-menus-open::after {
  opacity: 0;
}

/* Brand Switch Tenant menu must not be clipped when overflow-x:clip collapses both axes */
.navbar:has(.brand-menu) {
  overflow: visible;
}

.nav-availability {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: 10px;
  padding-left: 10px;
  border-left: 1px solid var(--border);
  position: relative;
}
.nav-availability-label {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 700;
}
.nav-availability-info {
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--text-secondary);
  font-size: 12px;
  line-height: 16px;
  padding: 0;
  cursor: pointer;
}
.nav-availability-hint {
  position: absolute;
  right: 0;
  top: calc(100% + 8px);
  width: min(420px, 75vw);
  background: var(--bg-card);
  border: 1px solid var(--border);
  box-shadow: var(--shadow);
  border-radius: 12px;
  padding: 10px 12px;
  font-size: 12px;
  color: var(--text-primary);
  z-index: 1000;
}
.switch {
  position: relative;
  display: inline-block;
  width: 44px;
  height: 24px;
}
.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.slider {
  position: absolute;
  cursor: pointer;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: #cbd5e1;
  transition: .2s;
  border-radius: 999px;
  border: 1px solid var(--border);
}
.slider:before {
  position: absolute;
  content: "";
  height: 18px;
  width: 18px;
  left: 3px;
  bottom: 2px;
  background-color: var(--bg-card);
  transition: .2s;
  border-radius: 50%;
  box-shadow: 0 1px 2px rgba(0,0,0,0.18);
}
.switch input:checked + .slider {
  background-color: var(--primary);
}
.switch input:checked + .slider:before {
  transform: translateX(20px);
}

.nav-links a {
  color: white;
  text-decoration: none;
  padding: 6px 12px;
  border-radius: 5px;
  transition: background-color 0.3s;
  white-space: nowrap;
  flex-shrink: 0;
  font-size: 16px;
}

.nav-links a:hover,
.nav-links a.router-link-active {
  background-color: rgba(255,255,255,0.1);
}

/* ── Active-season quick-access link ──────────────────────────── */
.nav-active-season-link.nav-active-season-link {
  color: #ff6b35 !important;
  font-weight: 700;
  letter-spacing: 0.01em;
  position: relative;
  animation: season-pulse 2.2s ease-in-out infinite;
}
.nav-active-season-link.nav-active-season-link:hover,
.nav-active-season-link.nav-active-season-link.router-link-active {
  background-color: rgba(255, 107, 53, 0.18) !important;
  color: #ff8c5e !important;
}
@keyframes season-pulse {
  0%, 100% { opacity: 1; }
  50%       { opacity: 0.65; }
}

/* Active-season dropdown rows: stack club name (small caps) over the season title. */
.nav-active-season-dropdown .nav-dropdown-menu a {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  line-height: 1.25;
}
.nav-active-season-dropdown .active-season-club {
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  opacity: 0.7;
}
.nav-active-season-dropdown .active-season-name {
  font-size: 0.95rem;
  font-weight: 600;
}

/* Team sub-link under a single active season in the nav */
.nav-season-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.nav-team-sub-link {
  display: block;
  padding: 3px 10px 3px 20px;
  font-size: 0.8rem;
  font-weight: 600;
  color: #ff9560 !important;
  text-decoration: none;
  opacity: 0.9;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nav-team-sub-link:hover {
  opacity: 1;
  background: rgba(255,107,53,0.1);
  border-radius: 4px;
}
/* Team sub-link inside the multi-season dropdown */
.nav-team-dropdown-sub {
  display: block !important;
  padding: 4px 16px 6px 28px !important;
  font-size: 0.8rem !important;
  font-weight: 600 !important;
  color: #ff9560 !important;
  text-decoration: none;
  border-left: 2px solid rgba(255,107,53,0.3);
  margin: -4px 0 4px 12px;
}
.nav-team-dropdown-sub:hover {
  background: rgba(255,107,53,0.1) !important;
  color: #ff6b35 !important;
}

.nav-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  max-width: 3.25rem;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  margin-left: 8px;
  font-size: 12px;
  font-weight: 800;
  background: var(--danger);
  color: white;
  overflow: hidden;
  white-space: nowrap;
  flex-shrink: 0;
}

.nav-badge-pulse {
  animation: obnoxiousPulse 1.35s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .nav-badge-pulse,
  .nav-obnoxious-badge {
    animation: none !important;
  }
}

.nav-obnoxious-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 34px;
  height: 34px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--danger);
  color: white;
  font-weight: 900;
  font-size: 16px;
  letter-spacing: -0.02em;
  border: 2px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 8px 18px rgba(0, 0, 0, 0.25);
  animation: obnoxiousPulse 1.35s ease-in-out infinite;
  text-decoration: none;
}
.nav-obnoxious-badge:hover {
  transform: translateY(-1px);
}
@keyframes obnoxiousPulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.08); }
}

.nav-compact-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--danger);
  color: white;
  font-weight: 900;
  font-size: 14px;
  letter-spacing: -0.02em;
  border: 2px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 6px 14px rgba(0, 0, 0, 0.2);
  text-decoration: none;
}
.nav-compact-badge:hover {
  transform: translateY(-1px);
}

.notifications-alert-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10060;
  padding: 20px;
  pointer-events: auto;
}

.notifications-alert-card {
  background: var(--bg-card);
  border-radius: 16px;
  border: 1px solid var(--border);
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
  padding: 18px 20px;
  width: min(460px, 92vw);
  display: flex;
  flex-direction: column;
  gap: 10px;
  pointer-events: auto;
}

.notifications-alert-title {
  font-size: 18px;
  font-weight: 900;
  color: var(--text-primary);
}

.notifications-alert-body {
  font-size: 14px;
  color: var(--text-secondary);
}

.notifications-alert-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}

.notifications-alert-actions-column {
  flex-direction: column;
  align-items: stretch;
}

.snooze-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.snooze-label {
  font-size: 13px;
  color: var(--text-secondary);
  margin-right: 4px;
}

.notifications-nudge {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 1500;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  box-shadow: 0 16px 30px rgba(15, 23, 42, 0.2);
  cursor: pointer;
  font-weight: 800;
}

.notifications-nudge:hover {
  transform: translateY(-1px);
}

.notifications-nudge-label {
  font-size: 14px;
}

.notifications-nudge-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--danger);
  color: white;
  font-size: 12px;
  font-weight: 900;
  box-shadow: 0 8px 16px rgba(239, 68, 68, 0.35);
}

.notifications-nudge-flash {
  animation: notificationsNudgeFlash 1.2s ease-in-out 0s 2;
}

@keyframes notificationsNudgeFlash {
  0% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.6);
  }
  50% {
    transform: scale(1.14);
    box-shadow: 0 0 0 12px rgba(239, 68, 68, 0);
  }
  100% {
    transform: scale(1);
    box-shadow: 0 0 0 0 rgba(239, 68, 68, 0);
  }
}

.new-notification-toast-wrap {
  position: fixed;
  top: 16px;
  right: 20px;
  z-index: 1550;
  display: inline-flex;
  align-items: stretch;
  max-width: min(420px, calc(100vw - 40px));
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.22);
  overflow: hidden;
  animation: newNotificationToastIn 0.3s ease-out;
}
.new-notification-toast {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px;
  border: none;
  background: transparent;
  color: var(--text-primary);
  cursor: pointer;
  font-weight: 700;
  font-size: 14px;
  font: inherit;
  text-align: left;
}
.new-notification-toast:hover {
  background: var(--bg-secondary);
}
.new-notification-toast-icon {
  font-size: 18px;
  flex-shrink: 0;
}
.live-notification-toast-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.live-notification-toast-copy small {
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.new-notification-toast-wrap .new-notification-toast-dismiss {
  border-radius: 0;
  flex-shrink: 0;
}

/* ── Payroll pending submissions toast ── */
.security-fallback { position:fixed; top:8px; right:12px; z-index:10100; background:var(--bg-card,#fff); border-radius:8px; }
.app-status-tools {
  display: contents;
}
.app-corner-toasts {
  position: fixed;
  bottom: 24px;
  right: 20px;
  z-index: 10120;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  max-width: min(440px, calc(100vw - 40px));
  pointer-events: none;
}
.app-corner-toasts > * {
  pointer-events: auto;
}
/* Browser zoom reduces the CSS viewport just like a narrow phone screen. Keep
   persistent actions in normal flow so they cannot cover the page's controls. */
@media (max-width: 960px), (max-height: 500px) {
  .app-status-tools {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 12px;
  }
  .app-corner-toasts {
    position: static;
    width: 100%;
    max-width: none;
    align-items: stretch;
    z-index: auto;
    margin: 8px 0;
  }
  .app-corner-toasts .hiring-toast,
  .app-corner-toasts .payroll-pending-toast {
    padding: 8px 10px;
    overflow-wrap: anywhere;
  }
}

.payroll-pending-toast-wrap {
  display: inline-flex;
  align-items: stretch;
  width: 100%;
  border-radius: 12px;
  border: 1px solid #b6d4b3;
  background: #f0fdf0;
  box-shadow: 0 8px 24px rgba(22, 101, 52, 0.18);
  overflow: visible;
  animation: newNotificationToastIn 0.3s ease-out;
}

.hiring-toast-wrap {
  display: inline-flex;
  align-items: stretch;
  width: 100%;
  border-radius: 12px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
  overflow: visible;
  animation: newNotificationToastIn 0.3s ease-out;
}
.hiring-toast-wrap--prehire {
  border: 1px solid #fdba74;
  background: #fff7ed;
}
.hiring-toast-wrap--applicants {
  border: 1px solid #93c5fd;
  background: #eff6ff;
}
.hiring-toast {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 14px;
  font: inherit;
  text-align: left;
}
.hiring-toast-wrap--prehire .hiring-toast { color: #9a3412; }
.hiring-toast-wrap--prehire .hiring-toast:hover { background: #ffedd5; }
.hiring-toast-wrap--applicants .hiring-toast { color: #1e3a8a; }
.hiring-toast-wrap--applicants .hiring-toast:hover { background: #dbeafe; }
.hiring-toast-icon { font-size: 18px; flex-shrink: 0; }
.hiring-toast-names { font-weight: 400; font-size: 13px; opacity: 0.9; }
.hiring-toast-dismiss {
  position: relative;
  z-index: 3;
  pointer-events: auto;
  min-width: 44px;
  background: rgba(254, 226, 226, 0.55);
  color: #b91c1c;
}
.hiring-toast-wrap--prehire .hiring-toast-dismiss { border-left: 1px solid #fdba74; }
.hiring-toast-wrap--applicants .hiring-toast-dismiss { border-left: 1px solid #93c5fd; }
.payroll-pending-toast {
  flex: 1;
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px;
  border: none;
  background: transparent;
  color: #14532d;
  cursor: pointer;
  font-size: 14px;
  font: inherit;
  text-align: left;
}
.payroll-pending-toast:hover { background: #dcfce7; }
.payroll-pending-toast-icon { font-size: 18px; flex-shrink: 0; }
.payroll-pending-toast-names { font-weight: 400; color: #166534; font-size: 13px; }
.payroll-pending-toast-dismiss {
  position: relative;
  z-index: 3;
  pointer-events: auto;
  min-width: 44px;
  background: rgba(254, 226, 226, 0.55);
  color: #b91c1c;
  border-left: 1px solid #b6d4b3;
}

/* ── Nav payroll item with pending badge + sub-dropdown ── */
.nav-payroll-item {
  position: relative;
}
.nav-payroll-link {
  display: flex;
  align-items: center;
  gap: 6px;
}
.nav-payroll-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: #166534;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.nav-payroll-inline {
  display: none;
  margin: 4px 0 2px 10px;
  border-left: 2px solid #b2dfce;
  padding-left: 8px;
}
.nav-payroll-item:hover .nav-payroll-inline {
  display: block;
}
.nav-payroll-inline-head {
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-muted, #6b7280);
  padding: 2px 0 3px;
}
.nav-payroll-inline-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  width: 100%;
  gap: 6px;
  padding: 3px 6px 3px 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  text-align: left;
  color: var(--text-primary);
  border-radius: 4px;
}
.nav-payroll-inline-row:hover { background: var(--bg-secondary); }
.nav-payroll-sub-name { font-weight: 600; font-size: 12px; }
.nav-payroll-sub-types { font-size: 11px; color: var(--text-muted, #6b7280); }
.nav-payroll-sub-more {
  padding: 2px 0 4px;
  font-size: 11px;
  color: var(--text-muted, #6b7280);
}

.toast-dismiss-btn {
  position: relative;
  z-index: 2;
  background: transparent;
  border: none;
  border-left: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 18px;
  padding: 8px 12px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  align-self: stretch;
  border-radius: 0 12px 12px 0;
  flex-shrink: 0;
}
.toast-dismiss-btn:hover {
  background: #fee;
  color: #b91c1c;
}

@keyframes newNotificationToastIn {
  from {
    opacity: 0;
    transform: translateY(-12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Join reminder toast – 5 min before + during meeting */
.join-reminder-toast {
  position: fixed;
  top: 16px;
  right: 20px;
  z-index: 1550;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 12px 18px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--bg-card);
  color: var(--text-primary);
  box-shadow: 0 12px 28px rgba(15, 23, 42, 0.22);
  font-size: 14px;
  animation: newNotificationToastIn 0.3s ease-out;
}
.join-reminder-toast-icon {
  font-size: 18px;
  flex-shrink: 0;
}
.join-reminder-toast-message {
  font-weight: 600;
}
.join-reminder-toast-btn {
  padding: 6px 14px;
  border-radius: 8px;
  font-weight: 700;
  font-size: 13px;
  background: var(--primary, #2563eb);
  color: white;
  border: none;
  cursor: pointer;
  flex-shrink: 0;
}
.join-reminder-toast-btn:hover {
  filter: brightness(1.08);
}
.join-reminder-toast-dismiss {
  position: relative;
  z-index: 2;
  padding: 2px 8px;
  font-size: 18px;
  line-height: 1;
  color: var(--text-secondary);
  background: transparent;
  border: none;
  cursor: pointer;
  flex-shrink: 0;
}
.join-reminder-toast-dismiss:hover {
  color: var(--text-primary);
}

.mobile-nav-link-obnoxious {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.mobile-obnoxious-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  background: var(--danger);
  color: white;
  font-weight: 900;
  font-size: 14px;
  border: 2px solid rgba(255, 255, 255, 0.85);
  animation: obnoxiousPulse 1.35s ease-in-out infinite;
}

.nav-links .btn {
  white-space: nowrap;
  flex-shrink: 0;
  width: auto;
  min-width: auto;
  padding: 8px 16px;
}

.itc-hang-wrap {
  display: flex;
  justify-content: center;
  padding: 0 16px;
  margin-top: -2px;
  position: relative;
  z-index: 20;
}
.itc-hang {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  border: none;
  border-radius: 0 0 12px 12px;
  background: #14532d;
  color: #fff;
  padding: 8px 16px 10px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(20, 83, 45, 0.28);
}
.itc-hang:hover { background: #166534; }
.itc-hang--break,
.itc-hang.break {
  background: #92400e;
}
.itc-hang--break:hover,
.itc-hang.break:hover {
  background: #b45309;
}
.itc-hang-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
  background: #86efac;
  box-shadow: 0 0 0 0 rgba(134, 239, 172, 0.55);
  animation: itcHangPulse 1.6s ease-out infinite;
}
.itc-hang-status {
  font-size: 0.7rem;
  letter-spacing: 0.06em;
}
.itc-hang-timer {
  font-variant-numeric: tabular-nums;
  font-size: 1rem;
  font-weight: 800;
}
.itc-hang-cta {
  font-size: 0.8rem;
  opacity: 0.9;
  margin-left: 4px;
}
@keyframes itcHangPulse {
  0% { box-shadow: 0 0 0 0 rgba(134, 239, 172, 0.55); }
  70% { box-shadow: 0 0 0 8px rgba(134, 239, 172, 0); }
  100% { box-shadow: 0 0 0 0 rgba(134, 239, 172, 0); }
}

/* Password expiry warning banner */
.pw-expiry-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  background: #fef3c7;
  border-bottom: 1px solid #f59e0b;
  padding: 10px 20px;
  font-size: 14px;
  color: #92400e;
}
.pw-expiry-icon { font-size: 16px; flex-shrink: 0; }
.pw-expiry-text { flex: 1; }
.pw-expiry-link {
  color: #92400e;
  font-weight: 700;
  text-decoration: underline;
  margin-left: 6px;
}
.pw-expiry-link:hover { color: #78350f; }
.pw-expiry-dismiss {
  background: none;
  border: none;
  color: #92400e;
  font-size: 16px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: 4px;
  line-height: 1;
  flex-shrink: 0;
}
.pw-expiry-dismiss:hover { background: #fde68a; }

.preferences-link {
  color: #ecf0f1;
  text-decoration: none;
  padding: 8px 16px;
  border-radius: 6px;
  transition: background-color 0.2s;
  font-size: 14px;
}

.preferences-link:hover {
  background-color: rgba(255, 255, 255, 0.1);
}

/* Mobile Menu Toggle Button (always visible, positioned on left) */
.mobile-menu-toggle {
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  width: 30px;
  height: 30px;
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 0;
  z-index: 1001;
  flex-shrink: 0;
  margin-right: 12px;
  margin-left: 0;
  order: -1; /* Place before nav-brand */
}

@media (min-width: 768px) {
  .navbar .mobile-menu-toggle {
    margin-left: 0;
  }
}

@media (min-width: 1200px) {
  .navbar .mobile-menu-toggle {
    margin-left: 0;
  }
}

.hamburger-line {
  width: 100%;
  height: 3px;
  background-color: #fff;
  border-radius: 2px;
  transition: all 0.3s ease;
  transform-origin: center;
}

.hamburger-line.active:nth-child(1) {
  transform: rotate(45deg) translate(8px, 8px);
}

.hamburger-line.active:nth-child(2) {
  opacity: 0;
}

.hamburger-line.active:nth-child(3) {
  transform: rotate(-45deg) translate(8px, -8px);
}

/* Club banner (affiliation public page) under main nav on Summit / club surfaces */
.sstc-club-banner-strip {
  width: 100%;
  max-height: 120px;
  overflow: hidden;
  background: rgba(30, 58, 138, 0.15);
  line-height: 0;
  flex-shrink: 0;
}

.sstc-club-banner-img {
  width: 100%;
  max-height: 120px;
  object-fit: cover;
  display: block;
}

/* Mobile Sidebar (available on all screen sizes) */
.mobile-sidebar {
  position: fixed;
  top: 0;
  left: 0;
  width: 280px;
  height: 100vh;
  height: 100dvh;
  max-height: 100dvh;
  background-color: var(--primary);
  color: var(--header-text-color, #fff);
  transform: translateX(-100%);
  transition: transform 0.3s ease;
  z-index: 1000;
  box-shadow: 2px 0 10px rgba(0, 0, 0, 0.2);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.mobile-sidebar.open {
  transform: translateX(0);
}

.mobile-sidebar-content {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
}

.mobile-sidebar-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px;
  border-bottom: 2px solid var(--accent, rgba(255, 255, 255, 0.2));
  position: relative;
  flex-shrink: 0;
}

.mobile-logo {
  flex-shrink: 0;
}

.mobile-title {
  font-size: 16px;
  font-weight: 700;
  margin: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mobile-brand-label {
  margin: 0;
  font-size: 12px;
  font-weight: 700;
  color: rgba(255, 255, 255, 0.9);
  letter-spacing: 0.02em;
  text-transform: uppercase;
  max-width: calc(100% - 70px);
}

.mobile-close {
  position: absolute;
  top: 20px;
  right: 20px;
  background: none;
  border: none;
  color: var(--header-text-color, #fff);
  font-size: 32px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  transition: background-color 0.2s;
}

.mobile-close:hover {
  background-color: rgba(255, 255, 255, 0.1);
}

.mobile-itc-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: calc(100% - 32px);
  margin: 12px 16px 0;
  border: 1px solid rgba(134, 239, 172, 0.45);
  background: rgba(22, 101, 52, 0.35);
  color: #fff;
  border-radius: 10px;
  padding: 10px 12px;
  font-weight: 700;
  font-size: 0.85rem;
  cursor: pointer;
  flex-shrink: 0;
}
.mobile-itc-banner strong {
  font-variant-numeric: tabular-nums;
  font-size: 1rem;
}

.mobile-nav-links {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  padding: 20px 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
}

.mobile-nav-link {
  color: var(--header-text-color, #fff);
  text-decoration: none;
  padding: 16px 20px;
  transition: background-color 0.2s;
  border-left: 3px solid transparent;
  display: block;
}

/* Drawer buttons that reuse .mobile-nav-link (Dashboard sections, etc.) */
button.mobile-nav-link {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  border-left: 3px solid transparent;
  font: inherit;
  cursor: pointer;
  color: var(--header-text-color, #fff);
}

.mobile-nav-link:hover,
.mobile-nav-link.router-link-active {
  background-color: rgba(255, 255, 255, 0.1);
  border-left-color: var(--accent, white);
}

.mobile-nav-button {
  width: 100%;
  text-align: left;
  background: transparent;
  border: none;
  font: inherit;
  cursor: pointer;
  color: inherit;
}

.mobile-nav-link-assistant {
  width: calc(100% - 40px);
  margin: 0 20px 12px;
  text-align: left;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 10px;
  font-weight: 600;
  border-left: 3px solid rgba(45, 212, 191, 0.85);
}

.mobile-nav-link-assistant:hover {
  background: rgba(255, 255, 255, 0.14);
}

/* ── Active-season quick-access link (mobile sidebar) ─────────── */
.mobile-nav-active-season-link.mobile-nav-active-season-link {
  color: #ff6b35 !important;
  font-weight: 700;
  border-left-color: #ff6b35 !important;
  animation: season-pulse 2.2s ease-in-out infinite;
}
.mobile-nav-active-season-link.mobile-nav-active-season-link:hover,
.mobile-nav-active-season-link.mobile-nav-active-season-link.router-link-active {
  background-color: rgba(255, 107, 53, 0.15) !important;
  color: #ff8c5e !important;
}

.mobile-nav-group {
  padding: 6px 0 10px;
}
.mobile-nav-group-label {
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: rgba(255, 255, 255, 0.55);
  padding: 4px 20px 10px;
}
/* <details> reset — hide the native disclosure triangle */
details.mobile-nav-group-collapsible {
  display: block;
}
details.mobile-nav-group-collapsible > summary {
  list-style: none;
  display: flex;
}
details.mobile-nav-group-collapsible > summary::-webkit-details-marker {
  display: none;
}
.mobile-nav-group-trigger {
  width: 100%;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 16px 20px;
  background: transparent;
  border: none;
  border-left: 3px solid transparent;
  border-radius: 0;
  cursor: pointer;
  text-align: left;
  font: inherit;
  font-size: inherit;
  font-weight: 400;
  text-transform: none;
  letter-spacing: normal;
  /* Match `.mobile-nav-link` */
  color: var(--header-text-color, #fff);
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
  user-select: none;
}
.mobile-nav-group-trigger:hover {
  background-color: rgba(255, 255, 255, 0.1);
  border-left-color: var(--accent, white);
  color: var(--header-text-color, #fff);
}
a.mobile-nav-group-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  box-sizing: border-box;
  text-decoration: none;
}
a.mobile-nav-group-trigger.router-link-active {
  background-color: rgba(255, 255, 255, 0.1);
  border-left-color: var(--accent, white);
}
.mobile-sidebar .directory-bottom-links {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
  margin: 0;
}
.mobile-sidebar .directory-bottom-links > .directory-clients-flyout {
  padding: 0;
  margin: 0;
}
.mobile-sidebar .directory-bottom-links .mobile-nav-group-trigger {
  width: 100%;
}
.mobile-nav-group-caret {
  display: inline-block;
  flex-shrink: 0;
  font-size: 12px;
  line-height: 1;
  opacity: 0.75;
  transition: transform 0.15s ease;
}
/* Caret for JS-toggled groups (non-details, e.g. desktop directory nav) */
.mobile-nav-group-caret.open {
  transform: rotate(90deg);
}
/* Caret for native <details> groups */
details[open].mobile-nav-group-collapsible .mobile-nav-group-caret {
  transform: rotate(90deg);
}
.mobile-nav-sublink {
  padding-top: 12px !important;
  padding-bottom: 12px !important;
  padding-left: 28px !important;
  font-size: 15px;
}
.mobile-nav-sublink--nested {
  padding-left: 42px !important;
  font-size: 14px;
}
.mobile-nav-team-sublink {
  padding-left: 42px !important;
  font-weight: 800;
}
.mobile-nav-nested-sublink {
  padding-left: 42px !important;
}

.mobile-sidebar-footer {
  padding: 20px;
  padding-bottom: max(20px, env(safe-area-inset-bottom, 0px));
  border-top: 2px solid var(--accent, rgba(255, 255, 255, 0.2));
  flex-shrink: 0;
  background-color: var(--primary);
  /* Logout ▾ menu is teleported to body; keep footer from clipping its trigger. */
  overflow: visible;
  position: relative;
  z-index: 2;
}

.mobile-logout {
  width: 100%;
}

.tutorial-toggle.active {
  background-color: rgba(255, 255, 255, 0.18);
  border-color: rgba(255, 255, 255, 0.35);
}

.mobile-tutorial-toggle {
  margin: 10px 20px 0;
}

.mobile-nav-availability {
  margin: 12px 20px 0;
  padding: 12px 14px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.mobile-nav-availability-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.mobile-nav-availability-label {
  font-size: 0.92rem;
  font-weight: 650;
  color: inherit;
}
.mobile-nav-availability-hint {
  margin: 10px 0 0;
  font-size: 0.8rem;
  line-height: 1.4;
  opacity: 0.9;
}

.mobile-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: rgba(0, 0, 0, 0.5);
  z-index: 999;
  animation: fadeIn 0.3s ease;
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.nav-icon-btn {
  width: 36px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  background: rgba(255, 255, 255, 0.06);
  color: white;
  font-weight: 900;
  line-height: 1;
}
.nav-icon-btn:hover {
  background: rgba(255, 255, 255, 0.12);
}
.nav-my-settings-btn .nav-my-settings-label {
  font-size: 11px;
  font-weight: 900;
  letter-spacing: 0.02em;
  text-transform: uppercase;
}
.nav-icon-img {
  width: 18px;
  height: 18px;
  object-fit: contain;
  display: block;
  filter: brightness(0) invert(1);
}
.nav-account-btn {
  overflow: hidden;
  flex: 0 0 36px;
  width: 36px;
  min-width: 36px;
  max-width: 36px;
  padding: 0;
}
.nav-account-btn :deep(.nav-account-avatar),
.nav-account-btn :deep(.avatar) {
  width: 28px !important;
  height: 28px !important;
  min-width: 28px !important;
  min-height: 28px !important;
  flex-shrink: 0 !important;
}
.nav-account-btn :deep(.avatar__img) {
  width: 100% !important;
  height: 100% !important;
  object-fit: cover;
  display: block;
}

/*
 * Tablet / narrow desktop: keep ONE horizontal row inside the green bar and scroll it.
 * Wrapping was pushing weather / notifications / logout into a second row or past the bar,
 * leaving a blank strip on the right on iPad (especially landscape).
 */
@media (max-width: 1200px) and (min-width: 769px) {
  .nav-content {
    align-items: center;
  }

  .nav-links {
    flex-wrap: nowrap;
  }

  .nav-availability {
    margin-left: 0;
    padding-left: 0;
    border-left: none;
  }
}

@media (max-width: 768px) {
  .nav-links-wrapper {
    display: none;
  }

  .nav-title {
    font-size: 18px;
  }
}

/*
 * Compact top-bar right group on screens too narrow to display all icons.
 * Logout is always reachable via the hamburger sidebar, so we hide it from
 * the desktop bar below 1100 px to prevent it being clipped by overflow-x:clip.
 * The WeatherChip also disappears on mobile (≤768 px) to reclaim horizontal space.
 */
@media (max-width: 1100px) {
  .nav-right-group {
    gap: 8px;
  }

  /* Logout is in the sidebar — remove it from the top bar at narrower widths */
  .nav-right-group > .btn,
  .nav-right-group > .nav-logout-split {
    display: none;
  }
}

@media (max-width: 768px) {
  /* On small phones the right group must not overflow the bar */
  .nav-right-group {
    gap: 4px;
  }

  /* Keep the clocked-in chip visible even when other right-side chrome is trimmed */
  .nav-right-group :deep(.itc-chip) {
    display: inline-flex;
  }
}

/* Responsive: Adjust sidebar width on very small screens */
@media (max-width: 480px) {
  .mobile-sidebar {
    width: 100%;
    max-width: 320px;
  }
}

main {
  flex: 1 0 auto;
  width: 100%;
  min-height: 0;
  /* No top padding — full-bleed page headers (ops/admin dashboards) sit flush under the nav.
     Pages that need breathing room add it in their own layout. */
  padding: 0;
  display: flex;
  flex-direction: column;
}

/* School staff / portal-only routes should not reserve space for global chrome. */
main.main-no-global-chrome {
  min-height: 100vh;
  padding: 0;
}

#app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--bg, var(--bg-primary, #ffffff));
  color: var(--text-primary, inherit);
}

/* Preserve the selected appearance during platform route remounts. */
#app.is-platform-hq {
  background: var(--bg);
  color: var(--text-primary);
}

/* ── Native app (Capacitor) nav layout ───────────────────────────────
   Logo moves to the far right; hamburger stays left; app label centered.
   ------------------------------------------------------------------- */
.is-native .nav-content {
  justify-content: space-between;
}
/* Push brand-switcher (logo) to the right end */
.is-native .nav-brand {
  order: 3;
  margin-left: auto;
}
/* Hide desktop nav links on native (sidebar handles navigation) */
.is-native .nav-links-wrapper {
  display: none !important;
}
/* Hide the nav-title text — we show summitTeamBrandLabel instead */
.is-native .nav-title {
  display: none;
}
/* Show the SSTC brand label ("Summit Stats Team Challenge") prominently */
.is-native .sstc-nav-brand-label {
  display: block;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: rgba(255,255,255,0.9);
  white-space: nowrap;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* Hide brand dropdown caret on native (not needed) */
.is-native .brand-caret {
  display: none;
}

</style>

<style>
/* Unscoped: prevent horizontal scroll / rubber-band bounce on all platforms */
html, body {
  overflow-x: hidden;
  overscroll-behavior-x: none;
}
html.is-native body,
html.is-native #app {
  touch-action: pan-y;
  overscroll-behavior: none;
  -webkit-overflow-scrolling: touch;
}
#app {
  overflow-x: hidden;
  max-width: 100vw;
  /* Symmetric horizontal inset so season dashboard isn’t shifted when L/R safe-area differ (e.g. iOS). */
  padding-left: max(env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
  padding-right: max(env(safe-area-inset-left, 0px), env(safe-area-inset-right, 0px));
  box-sizing: border-box;
}
</style>

<style scoped>
.product-nav-label{display:inline-flex;align-items:center;gap:8px}.product-nav-label img{width:20px;height:20px;object-fit:contain;flex-shrink:0}
</style>
