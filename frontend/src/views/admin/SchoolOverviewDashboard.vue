<template>
  <div class="school-overview-page" :class="{'scb-school-workspace':orgType==='school'}">
    <div class="school-overview-page__inner">
    <div v-if="orgType==='school'" class="scb-workspace-identity"><SchoolCareBridgeBrand compact/><p>{{ isAllPortalsPage ? 'Your connected school portals' : 'Your school partnerships at a glance' }}</p></div>
    <div class="page-header" data-tour="schools-overview-header">
      <div class="page-header__title">
        <h1 data-tour="schools-overview-title">{{ pageTitle }}</h1>
        <span class="badge badge-info">Admin</span>
      </div>

      <div class="page-header__toolbar" data-tour="schools-overview-actions">
        <div class="toolbar-group">
          <router-link v-if="orgType === 'school'" class="btn btn-secondary btn-sm" :to="{path: orgSlug ? `/${orgSlug}/admin/provider-availability` : '/admin/provider-availability', query: {tab:'provider_days', ...(selectedAgencyId ? {agencyId:String(selectedAgencyId)} : {})}}">Provider Days</router-link>
          <router-link class="btn btn-secondary btn-sm" to="/admin/clients" title="Back to Client Management">
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 19l-7-7m0 0l7-7m-7 7h18"></path></svg>
            Clients
          </router-link>
          <router-link class="btn btn-secondary btn-sm" :to="hubTo" title="School Portals Hub">
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"></path></svg>
            Hub
          </router-link>
          <router-link
            v-if="!isAllPortalsPage && orgType === 'school'"
            class="btn btn-secondary btn-sm"
            :to="showAllPortalsTo"
            title="All school portals"
          >All portals</router-link>
          <router-link
            v-if="isAllPortalsPage"
            class="btn btn-secondary btn-sm"
            :to="schoolOverviewTo"
            title="School overview metrics"
          >
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"></path></svg>
            Overview
          </router-link>
        </div>

        <span class="toolbar-divider" aria-hidden="true" />

        <div class="toolbar-group">
          <router-link v-if="canManageContactPlans" class="btn btn-secondary btn-sm" :to="orgSlug ? `/${orgSlug}/admin/school-contact-plans` : '/admin/school-contact-plans'">School contact plans</router-link>
          <button
            v-if="canManageYearUpdate"
            type="button"
            class="btn btn-sm btn-year-update"
            :class="showYearUpdatePanel ? 'btn-primary' : 'btn-secondary'"
            title="Enable, push, and track the collaborative year update"
            @click="toggleYearUpdateSettings"
          >
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"></path><circle cx="12" cy="12" r="3"></circle></svg>
            {{ showYearUpdatePanel ? 'School overview' : 'Year update' }}
          </button>
          <button
            v-if="canManageSchoolsHere && orgType === 'school'"
            type="button"
            class="btn btn-sm"
            :class="showOnboardingPanel ? 'btn-primary' : 'btn-secondary'"
            title="Invite schools or print a self-serve onboarding QR"
            @click="toggleOnboardingPanel"
          >
            {{ showOnboardingPanel ? 'School overview' : 'Onboarding' }}
          </button>
          <button
            v-if="canManageSchoolsHere"
            class="btn btn-primary btn-sm"
            type="button"
            @click="showAddSchoolModal = true"
          >
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 4v16m8-8H4"></path></svg>
            Add school
          </button>
          <router-link
            v-if="canManageMarketingCampaigns"
            to="/admin/marketing-campaigns"
            class="btn btn-secondary btn-sm"
            title="School Marketing Campaign"
          >
            Marketing
          </router-link>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="loading || schools.length === 0"
            title="Post announcement to school portals"
            @click="openBulkAnnouncementModal"
          >
            Announce
          </button>
          <button
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="loading || !selectedAgencyId"
            title="Request school events"
            @click="openSchoolEventRequestModal"
          >
            Events
          </button>
          <DistrictScheduleLinkButton
            v-if="selectedAgencyId && orgType === 'school'"
            :agency-id="selectedAgencyId"
          />
          <button
            class="btn btn-secondary btn-sm btn-icon-only"
            type="button"
            :disabled="loading"
            title="Refresh"
            @click="refresh"
          >
            <svg class="btn-icon btn-icon--solo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"></path></svg>
            <span class="sr-only">{{ loading ? 'Refreshing' : 'Refresh' }}</span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="!showYearUpdatePanel && !showOnboardingPanel" class="controls" data-tour="schools-overview-controls">
      <div v-if="isSuperAdmin" class="control" data-tour="schools-overview-agency">
        <label class="control-label">Agency</label>
        <select v-model="selectedAgencyId" class="control-select">
          <option v-for="a in agencyOptions" :key="a.id" :value="String(a.id)">
            {{ a.name }}
          </option>
        </select>
      </div>

      <div class="control control-search">
        <label class="control-label">Search</label>
        <div class="search-row">
          <input
            v-model="searchQuery"
            class="control-input-search"
            type="text"
            :placeholder="searchPlaceholder"
            data-tour="schools-overview-search"
          />
          <svg style="width:16px;height:16px;color:#9ca3af;margin-right:8px;" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
          <div v-if="districtOptions.length > 1" class="district-buttons" role="group" aria-label="District filter">
            <button
              v-for="d in districtOptions"
              :key="`district-${d.value}`"
              type="button"
              class="district-btn"
              :class="{ active: selectedDistrict === d.value }"
              @click="selectedDistrict = d.value"
            >
              {{ d.label }}
            </button>
          </div>
        </div>
      </div>

      <div class="control">
        <label class="control-label">Sort</label>
        <select v-model="sortBy" class="control-select">
          <option value="school_name-asc">Name (A - Z)</option>
          <option value="school_name-desc">Name (Z - A)</option>
          <option value="district_name-asc">District (A - Z)</option>
          <option value="district_name-desc">District (Z - A)</option>
        </select>
      </div>
    </div>

    <div
      v-else-if="isSuperAdmin && showYearUpdatePanel"
      class="controls"
      data-tour="schools-year-update-agency"
    >
      <div class="control" data-tour="schools-overview-agency">
        <label class="control-label">Agency</label>
        <select v-model="selectedAgencyId" class="control-select">
          <option v-for="a in agencyOptions" :key="a.id" :value="String(a.id)">
            {{ a.name }}
          </option>
        </select>
      </div>
    </div>

    <div v-if="announcementFlash" class="success-banner">{{ announcementFlash }}</div>
    <div v-if="schoolEventRequestFlash" class="success-banner">{{ schoolEventRequestFlash }}</div>

    <div
      v-if="canManageYearUpdate && !showYearUpdatePanel && !showOnboardingPanel && selectedAgencyId"
      class="year-update-hint"
    >
      <span>Collaborative year update — enable, push to schools, and track progress from the Year update button.</span>
      <button type="button" class="btn btn-secondary btn-sm btn-year-update" @click="openYearUpdateSettings">
        Open year update
      </button>
    </div>

    <div
      v-if="showYearUpdatePanel && canManageYearUpdate && selectedAgencyId"
      id="school-reinit-admin"
      class="year-update-panel-wrap"
    >
      <div class="year-update-panel-bar">
        <button type="button" class="btn btn-secondary btn-sm" @click="closeYearUpdateSettings">
          ← Back to {{ isAllPortalsPage ? 'school portals' : 'school overview' }}
        </button>
      </div>
      <SchoolReinitAdminPanel :agency-id="selectedAgencyId" />
    </div>

    <div
      v-if="showOnboardingPanel && canManageSchoolsHere && selectedAgencyId"
      id="school-onboarding-admin"
      class="year-update-panel-wrap"
    >
      <div class="year-update-panel-bar">
        <button type="button" class="btn btn-secondary btn-sm" @click="closeOnboardingPanel">
          ← Back to {{ isAllPortalsPage ? 'school portals' : 'school overview' }}
        </button>
      </div>
      <SchoolOnboardingAdminPanel
        embedded
        :agency-id="selectedAgencyId"
        :organization-slug="orgSlug"
        @school-created="onSchoolCreated"
      />
    </div>

    <template v-if="!showYearUpdatePanel && !showOnboardingPanel">
    <div v-if="!isAllPortalsPage && schoolEventsOverview.events?.length" class="school-events-section">
      <div class="school-events-header">
        <strong>School events ({{ schoolEventsOverview.year }})</strong>
        <span class="school-events-count">{{ schoolEventsOverview.events.length }} posted</span>
      </div>
      <div class="school-events-list">
        <div v-for="ev in schoolEventsOverview.events.slice(0, 12)" :key="`se-${ev.id}`" class="school-event-row">
          <div>
            <strong>{{ ev.title }}</strong>
            <span class="muted"> · {{ ev.schoolName || 'School' }}</span>
          </div>
          <div class="muted small">
            {{ formatAnnouncementDate(ev.startsAt) }}
            <span v-if="ev.outreachTableInvited"> · Outreach table</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="!isAllPortalsPage && schoolEventsMissingCount > 0" class="school-events-missing-banner">
      {{ schoolEventsMissingCount }} {{ schoolEventsMissingCount === 1 ? 'school has' : 'schools have' }} not yet posted a Back to School or Spring event this year.
    </div>

    <div v-if="bulkAnnouncements.length > 0" class="bulk-announcements-section">
      <div class="bulk-announcements-header">
        <strong>Posted school portal announcements</strong>
        <span class="bulk-count">{{ bulkAnnouncements.length }}</span>
      </div>
      <div class="bulk-announcements-list">
        <div
          v-for="a in bulkAnnouncements"
          :key="a.bulk_group_id"
          class="bulk-announcement-card"
          :class="{ active: a.is_active, expired: !a.is_active && new Date(a.ends_at) < new Date() }"
        >
          <div class="ba-main">
            <div class="ba-status">
              <span v-if="a.is_active" class="ba-badge ba-badge-active">Active</span>
              <span v-else-if="new Date(a.starts_at) > new Date()" class="ba-badge ba-badge-scheduled">Scheduled</span>
              <span v-else class="ba-badge ba-badge-expired">Expired</span>
              <span class="ba-badge" :class="a.display_type === 'splash' ? 'ba-badge-splash' : 'ba-badge-banner'">{{ a.display_type === 'splash' ? 'Splash' : 'Banner' }}</span>
              <span v-if="a.audience && a.audience !== 'everyone'" class="ba-badge ba-badge-audience">{{ bulkAudienceLabel(a.audience) }}</span>
              <span class="ba-portals">{{ a.portal_count }} {{ a.portal_count === 1 ? 'portal' : 'portals' }}</span>
            </div>
            <div v-if="a.title" class="ba-title">{{ a.title }}</div>
            <div class="ba-message">{{ a.message }}</div>
            <div class="ba-meta">
              <span>{{ formatAnnouncementDate(a.starts_at) }} — {{ formatAnnouncementDate(a.ends_at) }}</span>
              <span v-if="a.created_by_name" class="ba-creator">by {{ a.created_by_name }}</span>
            </div>
          </div>
          <div class="ba-actions">
            <button type="button" class="btn btn-secondary btn-xs" @click="openEditBulkAnnouncement(a)">Edit</button>
            <button type="button" class="btn btn-danger btn-xs" @click="confirmDeleteBulkAnnouncement(a)">Delete</button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="error" class="error">{{ error }}</div>
    <div v-else-if="loading" class="loading">Loading school overview…</div>

    <div v-else class="cards-wrap">
      <div class="total-schools-count">
        Total schools: {{ filteredSchools.length }}
      </div>

      <div v-if="filteredSchools.length === 0" class="empty-state">
        {{ emptyStateText }}
      </div>

      <!-- Show All School Portals: small cards -->
      <div
        v-else-if="isAllPortalsPage"
        class="portal-cards-grid"
        data-tour="schools-overview-cards"
      >
        <div
          v-for="s in filteredSchools"
          :key="s.school_id"
          class="portal-card"
          data-tour="schools-overview-card"
        >
          <div class="portal-card__head" @click="openSchool(s)">
            <div class="portal-card-logo">
              <img
                v-if="schoolLogoUrl(s) && !failedCardLogoIds.has(String(s.school_id))"
                :src="schoolLogoUrl(s)"
                :alt="`${s.school_name} logo`"
                class="portal-card-logo-img"
                @error="onCardLogoError(s.school_id)"
              />
              <div v-else class="portal-card-logo-fallback" aria-hidden="true">
                {{ schoolInitials(s) }}
              </div>
            </div>
            <div class="portal-card-body">
              <div class="portal-card-name">{{ s.school_name }}</div>
              <div v-if="s.district_name" class="portal-card-meta">{{ s.district_name }}</div>
            </div>
          </div>
          <div class="portal-card__actions">
            <button type="button" class="portal-card-action portal-card-action--primary" @click="openSchool(s)">
              Open portal
            </button>
            <button
              v-if="canOpenSchoolInternalNotes"
              type="button"
              class="portal-card-action"
              @click="openSchoolNotes(s)"
            >
              Notes
            </button>
            <button type="button" class="portal-card-action portal-card-action--accent" @click="openSchoolReinit(s)">
              Year update
            </button>
            <button
              type="button"
              class="portal-card-action portal-card-action--token"
              @click="copySchoolReinitToken(s)"
            >
              {{ tokenCopyFlashId === String(s.school_id) ? 'Copied!' : 'Copy token' }}
            </button>
          </div>
        </div>
      </div>

      <!-- School Overview: full stats cards -->
      <div v-else class="cards-grid" data-tour="schools-overview-cards">
        <div
          v-for="s in filteredSchools"
          :key="s.school_id"
          class="school-card"
          data-tour="schools-overview-card"
          role="button"
          tabindex="0"
          :class="{ 'skills-active': canSeeSkillBuildersSchoolOverviewUi && s.skills_group_occurring_now }"
          @click="openSchool(s)"
          @keydown.enter.prevent="openSchool(s)"
          @keydown.space.prevent="openSchool(s)"
        >
          <div class="card-head">
            <div class="card-head-left">
              <div class="card-logo">
                <img
                  v-if="schoolLogoUrl(s) && !failedCardLogoIds.has(String(s.school_id))"
                  :src="schoolLogoUrl(s)"
                  :alt="`${s.school_name} logo`"
                  class="card-logo-img"
                  @error="onCardLogoError(s.school_id)"
                />
                <div v-else class="card-logo-fallback" aria-hidden="true">
                  {{ schoolInitials(s) }}
                </div>
              </div>
              <div class="card-title">
                <div class="school-name">{{ s.school_name }}</div>
                <div class="school-meta">
                  <span class="pill">{{ formatOrgType(s.organization_type) }}</span>
                  <span v-if="s.district_name" class="pill pill-muted">{{ s.district_name }}</span>
                  <button
                    v-if="canSeeSkillBuildersSchoolOverviewUi && Number(s.skills_groups_count || 0) > 0"
                    type="button"
                    class="sg-icon-btn"
                    title="Open Skills Groups in School Portal"
                    @click.stop="goToSchoolSkillsGroups(s)"
                  >
                    <img v-if="skillBuildersIconUrl" :src="skillBuildersIconUrl" alt="" class="sg-icon-img" />
                    <PortalIcon v-else name="plan" class="sg-icon-fallback" />
                  </button>
                  <template v-if="canSeeSkillBuildersSchoolOverviewUi">
                    <span
                      v-for="g in (Array.isArray(s.active_skills_groups) ? s.active_skills_groups : [])"
                      :key="`asg-${s.school_id}-${g.skills_group_id}`"
                      class="pill pill-sg-badge"
                      title="Active Skills Group participants"
                    >
                      SG
                      <span class="sg-count">{{ Number(g.participants_count || 0) }}</span>
                    </span>
                  </template>
                  <span v-if="organizationLifecycle(s)==='onboarding'" class="pill pill-warn">Onboarding</span>
                  <span v-else-if="!s.is_active && !s.is_archived" class="pill pill-warn">Inactive</span>
                  <span v-if="s.is_archived" class="pill pill-warn">Archived</span>
                  <span v-if="canSeeSkillBuildersSchoolOverviewUi && s.skills_group_occurring_now" class="pill pill-accent">Skills Group Live</span>
                </div>
              </div>
            </div>
            <div class="card-cta">Open</div>
          </div>

          <div class="stats-grid">
            <div
              class="stat stat-clickable"
              role="button"
              tabindex="0"
              @click.stop="cycleStudentStatus(s)"
              @keydown.enter.prevent="cycleStudentStatus(s)"
              @keydown.space.prevent="cycleStudentStatus(s)"
            >
              <div class="stat-label">{{ studentStatusLabel(s) }}</div>
              <div class="stat-value">{{ studentStatusValue(s) }}</div>
            </div>
            <div class="stat">
              <div class="stat-label">Providers</div>
              <div class="stat-value">{{ s.providers_count }}</div>
            </div>
            <div
              class="stat stat-notifications"
              :class="{ active: Number(s.notifications_count || 0) > 0 }"
              role="button"
              tabindex="0"
              @click.stop="openSchoolNotifications(s)"
              @keydown.enter.prevent="openSchoolNotifications(s)"
              @keydown.space.prevent="openSchoolNotifications(s)"
            >
              <div class="stat-label">Notifications</div>
              <div class="stat-value" :class="{ attention: Number(s.notifications_count || 0) > 0 }">
                {{ s.notifications_count }}
              </div>
            </div>
            <div
              class="stat stat-comments"
              :class="{ active: Number(s.notifications_comments_count || 0) > 0 }"
              role="button"
              tabindex="0"
              @click.stop="openSchoolNotificationsFiltered(s, 'comments')"
              @keydown.enter.prevent="openSchoolNotificationsFiltered(s, 'comments')"
              @keydown.space.prevent="openSchoolNotificationsFiltered(s, 'comments')"
            >
              <div class="stat-label">New Comments</div>
              <div class="stat-value" :class="{ attention: Number(s.notifications_comments_count || 0) > 0 }">
                {{ s.notifications_comments_count }}
              </div>
            </div>
            <div
              class="stat stat-messages"
              :class="{ active: Number(s.notifications_messages_count || 0) > 0 }"
              role="button"
              tabindex="0"
              @click.stop="openSchoolNotificationsFiltered(s, 'messages')"
              @keydown.enter.prevent="openSchoolNotificationsFiltered(s, 'messages')"
              @keydown.space.prevent="openSchoolNotificationsFiltered(s, 'messages')"
            >
              <div class="stat-label">New Messages</div>
              <div class="stat-value" :class="{ attention: Number(s.notifications_messages_count || 0) > 0 }">
                {{ s.notifications_messages_count }}
              </div>
            </div>
            <div class="stat">
              <div class="stat-label">Slots Available</div>
              <div class="stat-value">{{ s.slots_available }}</div>
            </div>
            <div
              class="stat stat-clickable"
              role="button"
              tabindex="0"
              :title="`${Number(s.waitlist_count || 0)} student${Number(s.waitlist_count || 0) === 1 ? '' : 's'} on the waitlist. Click to open the roster.`"
              @click.stop="openSchoolRoster(s, { status: 'waitlist' })"
              @keydown.enter.prevent="openSchoolRoster(s, { status: 'waitlist' })"
              @keydown.space.prevent="openSchoolRoster(s, { status: 'waitlist' })"
            >
              <div class="stat-label">Waitlist</div>
              <div class="stat-value">{{ s.waitlist_count }}</div>
            </div>
            <div
              v-for="tile in overviewActionTiles(s)"
              :key="`${s.school_id}-${tile.key}`"
              class="stat stat-clickable"
              :class="tile.toneClass"
              role="button"
              tabindex="0"
              :title="tile.hover"
              @click.stop="openSchoolRoster(s, tile.query)"
              @keydown.enter.prevent="openSchoolRoster(s, tile.query)"
              @keydown.space.prevent="openSchoolRoster(s, tile.query)"
            >
              <div class="stat-label">{{ tile.label }}</div>
              <div class="stat-value" :class="{ danger: tile.warn && Number(tile.count) > 0 }">{{ tile.count }}</div>
            </div>
            <div
              v-if="canSeeSkillBuildersSchoolOverviewUi"
              class="stat stat-clickable"
              role="button"
              tabindex="0"
              @click.stop="openSkillsUnassigned(s)"
              @keydown.enter.prevent="openSkillsUnassigned(s)"
              @keydown.space.prevent="openSkillsUnassigned(s)"
            >
              <div class="stat-label">Skills Groups</div>
              <div class="stat-value">{{ Number(s.skills_clients_unassigned_count || 0) }}</div>
            </div>
          </div>

          <div class="school-card-reinit-actions" @click.stop>
            <button type="button" class="btn btn-primary btn-sm" @click="openSchoolReinit(s)">
              Collaborative update
            </button>
            <button type="button" class="btn btn-primary btn-sm school-card-token-btn" @click="copySchoolReinitToken(s)">
              {{ tokenCopyFlashId === String(s.school_id) ? 'Copied!' : 'Copy token' }}
            </button>
          </div>
        </div>
      </div>
    </div>
    </template>

    <div v-if="showBulkAnnouncementModal" class="modal-overlay" @click.self="closeBulkAnnouncementModal">
      <div class="modal announcement-modal" @click.stop>
        <div class="modal-header">
          <div>
            <strong>Post announcement to school portals</strong>
            <div class="modal-subtitle">This will post to each selected school portal.</div>
          </div>
          <button class="close" type="button" aria-label="Close" @click="closeBulkAnnouncementModal">×</button>
        </div>
        <div class="modal-body announcement-modal-body">
          <div class="form-row">
            <div class="form-group">
              <label>Scope</label>
              <select v-model="announcementScope" class="control-select">
                <option value="all">{{ allAnnouncementScopeLabel }}</option>
                <option v-for="d in announcementDistrictScopeOptions" :key="`announce-${d.value}`" :value="d.value">
                  District: {{ d.label }}
                </option>
              </select>
            </div>
            <div class="form-group">
              <label>Targets</label>
              <div class="scope-preview">
                {{ announcementTargetSummary }}
              </div>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label>Type</label>
              <select v-model="announcementDisplayType" class="control-select">
                <option value="announcement">Scrolling banner</option>
                <option value="splash">Splash page</option>
              </select>
            </div>
            <div class="form-group">
              <label>Audience</label>
              <select v-model="announcementAudience" class="control-select">
                <option value="everyone">Everyone</option>
                <option value="school_staff_only">School staff only</option>
                <option value="providers_only">Providers only</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label>Title (optional)</label>
            <input
              v-model="announcementTitle"
              class="control-input"
              type="text"
              maxlength="255"
              placeholder="Announcement"
            />
          </div>

          <div class="form-group">
            <label>Message</label>
            <textarea
              v-model="announcementMessage"
              class="announcement-textarea"
              rows="5"
              maxlength="1200"
              :placeholder="announcementDisplayType === 'splash' ? 'Type the splash page message.' : 'Type the scrolling message that should appear across the selected school portals.'"
            />
            <div class="hint-row">
              <span>{{ announcementMessage.length }}/1200</span>
              <span>Announcements are time-limited to 2 weeks max.</span>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label>Starts</label>
              <input v-model="announcementStartsAt" class="control-input" type="datetime-local" />
            </div>
            <div class="form-group">
              <label>Ends</label>
              <input v-model="announcementEndsAt" class="control-input" type="datetime-local" />
            </div>
          </div>

          <div v-if="announcementError" class="error">{{ announcementError }}</div>

          <div class="announcement-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="announcementSaving || announcementTargetOrganizations.length === 0 || !announcementMessage.trim() || !announcementStartsAt || !announcementEndsAt"
              @click="submitBulkAnnouncement"
            >
              {{ announcementSaving ? 'Posting…' : 'Post announcement' }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="announcementSaving" @click="closeBulkAnnouncementModal">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showEditAnnouncementModal" class="modal-overlay" @click.self="closeEditAnnouncementModal">
      <div class="modal announcement-modal" @click.stop>
        <div class="modal-header">
          <div>
            <strong>Edit announcement</strong>
            <div class="modal-subtitle">
              Changes apply to all {{ editAnnouncement.portal_count }} {{ editAnnouncement.portal_count === 1 ? 'portal' : 'portals' }} in this group.
            </div>
          </div>
          <button class="close" type="button" aria-label="Close" @click="closeEditAnnouncementModal">×</button>
        </div>
        <div class="modal-body announcement-modal-body">
          <div class="form-row">
            <div class="form-group">
              <label>Type</label>
              <select v-model="editDisplayType" class="control-select">
                <option value="announcement">Scrolling banner</option>
                <option value="splash">Splash page</option>
              </select>
            </div>
            <div class="form-group">
              <label>Audience</label>
              <select v-model="editAudience" class="control-select">
                <option value="everyone">Everyone</option>
                <option value="school_staff_only">School staff only</option>
                <option value="providers_only">Providers only</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label>Title (optional)</label>
            <input
              v-model="editTitle"
              class="control-input"
              type="text"
              maxlength="255"
              placeholder="Announcement"
            />
          </div>

          <div class="form-group">
            <label>Message</label>
            <textarea
              v-model="editMessage"
              class="announcement-textarea"
              rows="5"
              maxlength="1200"
              :placeholder="editDisplayType === 'splash' ? 'Type the splash page message.' : 'Type the scrolling message.'"
            />
            <div class="hint-row">
              <span>{{ editMessage.length }}/1200</span>
              <span>Announcements are time-limited to 2 weeks max.</span>
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label>Starts</label>
              <input v-model="editStartsAt" class="control-input" type="datetime-local" />
            </div>
            <div class="form-group">
              <label>Ends</label>
              <input v-model="editEndsAt" class="control-input" type="datetime-local" />
            </div>
          </div>

          <div v-if="editError" class="error">{{ editError }}</div>

          <div class="announcement-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="editSaving || !editMessage.trim() || !editStartsAt || !editEndsAt"
              @click="submitEditAnnouncement"
            >
              {{ editSaving ? 'Saving…' : 'Save changes' }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="editSaving" @click="closeEditAnnouncementModal">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showSchoolEventRequestModal" class="modal-overlay" @click.self="closeSchoolEventRequestModal">
      <div class="modal announcement-modal" @click.stop>
        <div class="modal-header">
          <div>
            <strong>Request school event submissions</strong>
            <div class="modal-subtitle">
              Email school staff at schools that have not yet posted the selected event type this year.
            </div>
          </div>
          <button class="close" type="button" aria-label="Close" @click="closeSchoolEventRequestModal">×</button>
        </div>
        <div class="modal-body announcement-modal-body">
          <div class="form-group">
            <label>Event type</label>
            <select v-model="schoolEventRequestCategory" class="control-select">
              <option value="back_to_school">Back to School</option>
              <option value="fall_check_in">Fall School Check-in</option>
              <option value="spring">Spring School Check-in</option>
            </select>
          </div>
          <div class="form-group">
            <label>Custom message (optional)</label>
            <textarea
              v-model="schoolEventRequestMessage"
              class="announcement-textarea"
              rows="4"
              maxlength="1200"
              placeholder="Please input your school's back to school event info"
            />
          </div>
          <div class="hint-row">
            <span>{{ schoolEventRequestTargetCount }} schools missing this event · {{ schoolEventsOverview.year || new Date().getFullYear() }}</span>
          </div>
          <div v-if="schoolEventRequestError" class="error">{{ schoolEventRequestError }}</div>
          <div class="announcement-actions">
            <button type="button" class="btn btn-secondary" :disabled="schoolEventRequestSaving" @click="closeSchoolEventRequestModal">
              Cancel
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="schoolEventRequestSaving || schoolEventRequestTargetCount === 0"
              @click="submitSchoolEventRequest"
            >
              {{ schoolEventRequestSaving ? 'Sending…' : 'Send emails' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <AddSchoolScopedModal
      v-model="showAddSchoolModal"
      :affiliated-agency-id="affiliatedAgencyIdForModal"
      @created="onSchoolCreated"
    />

    <div v-if="showDeleteConfirmModal" class="modal-overlay" @click.self="closeDeleteConfirmModal">
      <div class="modal delete-confirm-modal" @click.stop>
        <div class="modal-header">
          <div>
            <strong>Delete scrolling announcement</strong>
          </div>
          <button class="close" type="button" aria-label="Close" @click="closeDeleteConfirmModal">×</button>
        </div>
        <div class="modal-body">
          <p>
            This will remove the scrolling banner from
            <strong>{{ deleteTarget?.portal_count || 0 }} {{ (deleteTarget?.portal_count || 0) === 1 ? 'portal' : 'portals' }}</strong>.
            This action cannot be undone.
          </p>
          <div v-if="deleteTarget?.message" class="delete-preview">
            <div v-if="deleteTarget.title" class="delete-preview-title">{{ deleteTarget.title }}</div>
            {{ deleteTarget.message }}
          </div>
          <div v-if="deleteError" class="error">{{ deleteError }}</div>
          <div class="announcement-actions">
            <button
              type="button"
              class="btn btn-danger"
              :disabled="deleteSaving"
              @click="submitDeleteAnnouncement"
            >
              {{ deleteSaving ? 'Deleting…' : 'Delete announcement' }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="deleteSaving" @click="closeDeleteConfirmModal">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>

    <div v-if="showSchoolNotesModal" class="modal-overlay" @click.self="closeSchoolNotesModal">
      <div class="modal school-notes-modal" @click.stop>
        <div class="modal-header">
          <div>
            <strong>Internal notes</strong>
            <div class="modal-subtitle">
              {{ schoolNotesTarget?.school_name || 'School' }} — admin team only
            </div>
          </div>
          <button class="close" type="button" aria-label="Close" @click="closeSchoolNotesModal">×</button>
        </div>
        <div class="modal-body school-notes-modal-body">
          <div v-if="schoolNotesError" class="error">{{ schoolNotesError }}</div>
          <div v-if="schoolNotesLoading" class="loading">Loading notes…</div>
          <div v-else-if="schoolNotes.length === 0" class="empty-state school-notes-empty">
            No internal notes yet for this school.
          </div>
          <div v-else class="school-notes-list">
            <div v-for="n in schoolNotes" :key="n.id" class="school-note-item">
              <div class="school-note-meta">
                <strong>{{ schoolNoteAuthorLabel(n) }}</strong>
                <span class="muted">{{ formatAnnouncementDate(n.created_at) }}</span>
              </div>
              <div class="school-note-message">{{ n.message }}</div>
            </div>
          </div>

          <div class="form-group school-notes-compose">
            <label>Add note</label>
            <textarea
              v-model="schoolNotesDraft"
              class="announcement-textarea"
              rows="3"
              maxlength="8000"
              placeholder="Internal note visible only to admin, super admin, and CPA…"
            />
          </div>
          <div class="announcement-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="schoolNotesSaving || !String(schoolNotesDraft || '').trim()"
              @click="submitSchoolNote"
            >
              {{ schoolNotesSaving ? 'Saving…' : 'Save note' }}
            </button>
            <button type="button" class="btn btn-secondary" :disabled="schoolNotesSaving" @click="closeSchoolNotesModal">
              Close
            </button>
          </div>
        </div>
      </div>
    </div>

    </div> <!-- end school-overview-page__inner -->
  </div>
</template>

<script setup>
import { organizationLifecycle } from '../../utils/organizationLifecycle.js';
import PortalIcon from '../../components/portal/PortalIcon.vue';
import SchoolCareBridgeBrand from '../../components/schoolcarebridge/SchoolCareBridgeBrand.vue';
import {useSchoolCareBridgeBranding} from '../../composables/useSchoolCareBridgeBranding';
import '../../styles/schoolCareBridgeWorkspaceBrand.css';
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../../services/api';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import { useBrandingStore } from '../../store/branding';
import { toUploadsUrl } from '../../utils/uploadsUrl';
import { canAccessSchoolPortalsSurfaces } from '../../utils/schoolPortalsAccess.js';
import { resolveSchoolPortalSlug, schoolPortalDashboardPath } from '../../utils/schoolPortalQuickNav.js';
import { canAccessSkillBuildersSchoolProgramSurfaces } from '../../utils/skillBuildersSchoolProgramAccess.js';
import AddSchoolScopedModal from '../../components/admin/AddSchoolScopedModal.vue';
import SchoolReinitAdminPanel from '../../components/admin/SchoolReinitAdminPanel.vue';
import DistrictScheduleLinkButton from '../../components/school/DistrictScheduleLinkButton.vue';
import SchoolOnboardingAdminPanel from '../../components/admin/SchoolOnboardingAdminPanel.vue';

const authStore = useAuthStore();
const agencyStore = useAgencyStore();
const route = useRoute();
const router = useRouter();
const brandingStore = useBrandingStore();

const loading = ref(false);
const error = ref('');
const schools = ref([]);
const searchQuery = ref('');
const sortBy = ref('school_name-asc');
const selectedDistrict = ref('all');
const failedCardLogoIds = ref(new Set());
const showBulkAnnouncementModal = ref(false);
const announcementSaving = ref(false);
const announcementFlash = ref('');
const announcementError = ref('');
const announcementScope = ref('all');
const announcementTitle = ref('');
const announcementMessage = ref('');
const announcementDisplayType = ref('announcement');
const announcementAudience = ref('everyone');
const announcementStartsAt = ref('');
const announcementEndsAt = ref('');

const bulkAnnouncements = ref([]);
const showEditAnnouncementModal = ref(false);
const editAnnouncement = ref(null);
const editTitle = ref('');
const editMessage = ref('');
const editDisplayType = ref('announcement');
const editAudience = ref('everyone');
const editStartsAt = ref('');
const editEndsAt = ref('');
const editSaving = ref(false);
const editError = ref('');

const showDeleteConfirmModal = ref(false);
const deleteTarget = ref(null);
const deleteSaving = ref(false);
const deleteError = ref('');
const showAddSchoolModal = ref(false);

const showSchoolNotesModal = ref(false);
const schoolNotesTarget = ref(null);
const schoolNotes = ref([]);
const schoolNotesDraft = ref('');
const schoolNotesLoading = ref(false);
const schoolNotesSaving = ref(false);
const schoolNotesError = ref('');

const schoolEventsOverview = ref({ year: new Date().getFullYear(), schools: [], events: [], missingBySchool: {} });
const showSchoolEventRequestModal = ref(false);
const schoolEventRequestCategory = ref('back_to_school');
const schoolEventRequestMessage = ref('');
const schoolEventRequestSaving = ref(false);
const schoolEventRequestError = ref('');
const schoolEventRequestFlash = ref('');

const schoolEventsMissingCount = computed(() => {
  const missing = schoolEventsOverview.value?.missingBySchool || {};
  return Object.values(missing).filter((cats) => Array.isArray(cats) && cats.length > 0).length;
});

const schoolEventRequestTargetCount = computed(() => {
  const missing = schoolEventsOverview.value?.missingBySchool || {};
  const cat = schoolEventRequestCategory.value;
  return Object.values(missing).filter((cats) => Array.isArray(cats) && cats.includes(cat)).length;
});

const orgSlug = computed(() => (typeof route.params?.organizationSlug === 'string' ? route.params.organizationSlug : ''));
const hubTo = computed(() => (orgSlug.value ? `/${orgSlug.value}/admin/school-portals-hub` : '/admin/school-portals-hub'));
const schoolOverviewTo = computed(() =>
  orgSlug.value ? `/${orgSlug.value}/admin/schools/overview?orgType=school` : '/admin/schools/overview?orgType=school'
);

const toLocalDatetimeInputValue = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return [
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  ].join('T');
};

const buildAnnouncementDefaults = () => {
  const start = new Date();
  start.setMinutes(start.getMinutes() + 5);
  start.setSeconds(0, 0);
  const end = new Date(start.getTime() + 48 * 60 * 60 * 1000);
  announcementStartsAt.value = toLocalDatetimeInputValue(start);
  announcementEndsAt.value = toLocalDatetimeInputValue(end);
};

function schoolLogoUrl(school) {
  const candidates = [
    school?.logo_path,
    school?.icon_file_path,
    school?.icon_path,
    school?.logo_url,
    school?.icon_url
  ];
  const raw = candidates.find((v) => String(v || '').trim());
  if (!raw) return null;
  const s = String(raw).trim();
  if (s.startsWith('http://') || s.startsWith('https://')) return s;
  return toUploadsUrl(s);
}

function schoolInitials(school) {
  const parts = String(school?.school_name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'OR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function onCardLogoError(schoolId) {
  failedCardLogoIds.value = new Set([...failedCardLogoIds.value, String(schoolId)]);
}

const isSuperAdmin = computed(() => String(authStore.user?.role || '').toLowerCase() === 'super_admin');
const canManageContactPlans = computed(() => [2,450].includes(Number(selectedAgencyId.value)) && orgType.value === 'school' && ['admin','super_admin'].includes(String(authStore.user?.role || '').toLowerCase()));
const canManageMarketingCampaigns = computed(() => {
  const r = String(authStore.user?.role || '').toLowerCase();
  return ['admin', 'support', 'super_admin'].includes(r);
});

const orgType = computed(() => {
  const t = String(route.query?.orgType || '').trim().toLowerCase();
  if (t === 'school' || t === 'program' || t === 'learning') return t;
  return 'school';
});
const isAllPortalsPage = computed(() => String(route.name || '') === 'SchoolPortals' || String(route.name || '') === 'OrganizationSchoolPortals');
const showAllPortalsTo = computed(() => {
  const slug = typeof route.params?.organizationSlug === 'string' ? route.params.organizationSlug : '';
  return slug ? `/${slug}/admin/school-portals` : '/admin/school-portals';
});

useSchoolCareBridgeBranding(() => isAllPortalsPage.value ? 'All school portals' : 'School overview', () => orgType.value === 'school');
const pageTitle = computed(() => {
  if (isAllPortalsPage.value) return 'Show All School Portals';
  if (orgType.value === 'program') return 'Program Overview';
  if (orgType.value === 'learning') return 'Learning Overview';
  return 'School Overview';
});

const searchPlaceholder = computed(() => {
  if (isAllPortalsPage.value) return 'Search by school/program/learning portal name…';
  if (orgType.value === 'program') return 'Search by program name…';
  if (orgType.value === 'learning') return 'Search by learning org name…';
  return 'Search by school name…';
});

const emptyStateText = computed(() => {
  if (isAllPortalsPage.value) return 'No affiliated school/program/learning portals found for this agency.';
  if (orgType.value === 'program') return 'No affiliated programs or learning orgs found for this agency.';
  if (orgType.value === 'learning') return 'No affiliated learning orgs found for this agency.';
  return 'No affiliated schools found for this agency.';
});

const districtOptions = computed(() => {
  const values = new Set();
  for (const s of schools.value || []) {
    const name = String(s?.district_name || '').trim();
    if (name) values.add(name);
  }
  const sorted = Array.from(values).sort((a, b) => a.localeCompare(b));
  return [{ label: 'All', value: 'all' }, ...sorted.map((d) => ({ label: d, value: d }))];
});

const announcementDistrictScopeOptions = computed(() => districtOptions.value.filter((item) => item.value !== 'all'));

const agencyOptions = ref([]);
const selectedAgencyId = ref('');

const overviewAgencyRowForGate = computed(() => {
  if (isSuperAdmin.value) {
    const id = parseInt(String(selectedAgencyId.value || ''), 10);
    if (!Number.isFinite(id) || id < 1) return null;
    return (agencyOptions.value || []).find((a) => Number(a?.id) === id) || null;
  }
  return agencyStore.currentAgency?.value || agencyStore.currentAgency || null;
});

const canManageYearUpdate = computed(() => {
  if (orgType.value !== 'school') return false;
  return isBackofficeManager.value && canManageSchoolsHere.value;
});

function openYearUpdateSettings() {
  showOnboardingPanel.value = false;
  showYearUpdatePanel.value = true;
  const q = { ...route.query, yearUpdate: '1' };
  delete q.onboarding;
  router.replace({ query: q }).catch(() => {});
  nextTick(() => {
    document.getElementById('school-reinit-admin')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function closeYearUpdateSettings() {
  showYearUpdatePanel.value = false;
  const q = { ...route.query };
  delete q.yearUpdate;
  router.replace({ query: q }).catch(() => {});
}

function toggleYearUpdateSettings() {
  if (showYearUpdatePanel.value) closeYearUpdateSettings();
  else openYearUpdateSettings();
}

function openOnboardingPanel() {
  showYearUpdatePanel.value = false;
  showOnboardingPanel.value = true;
  const q = { ...route.query, onboarding: '1' };
  delete q.yearUpdate;
  router.replace({ query: q }).catch(() => {});
  nextTick(() => {
    document.getElementById('school-onboarding-admin')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function closeOnboardingPanel() {
  showOnboardingPanel.value = false;
  const q = { ...route.query };
  delete q.onboarding;
  router.replace({ query: q }).catch(() => {});
}

function toggleOnboardingPanel() {
  if (showOnboardingPanel.value) closeOnboardingPanel();
  else openOnboardingPanel();
}

const isBackofficeManager = computed(() => {
  const r = String(authStore.user?.role || '').toLowerCase();
  return r === 'admin' || r === 'support' || r === 'super_admin';
});

const canManageSchoolsHere = computed(() => {
  if (!isBackofficeManager.value) return false;
  if (orgType.value === 'program' || orgType.value === 'learning') return false;
  if (isSuperAdmin.value) return true;
  const row = overviewAgencyRowForGate.value;
  if (!row) return false;
  const pb = brandingStore.platformBranding || {};
  return canAccessSchoolPortalsSurfaces({
    userRole: authStore.user?.role,
    agencyFeatureFlags: row.feature_flags ?? row.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      row.tenant_available_agency_features_json ?? row.tenantAvailableAgencyFeaturesJson
  });
});

/** Open notes: admin + super_admin always; CPA only when School Portals surfaces are enabled. */
const canOpenSchoolInternalNotes = computed(() => {
  if (!isAllPortalsPage.value) return false;
  const role = String(authStore.user?.role || '').toLowerCase();
  if (role === 'admin' || role === 'super_admin') return true;
  if (role !== 'clinical_practice_assistant') return false;
  if (isSuperAdmin.value) return true;
  const row = overviewAgencyRowForGate.value;
  if (!row) return false;
  const pb = brandingStore.platformBranding || {};
  return canAccessSchoolPortalsSurfaces({
    userRole: authStore.user?.role,
    agencyFeatureFlags: row.feature_flags ?? row.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      row.tenant_available_agency_features_json ?? row.tenantAvailableAgencyFeaturesJson
  });
});

const canSeeSkillBuildersSchoolOverviewUi = computed(() => {
  if (orgType.value === 'program' || orgType.value === 'learning') return false;
  if (isSuperAdmin.value) return true;
  const row = overviewAgencyRowForGate.value;
  if (!row) return false;
  const pb = brandingStore.platformBranding || {};
  return canAccessSkillBuildersSchoolProgramSurfaces({
    userRole: authStore.user?.role,
    agencyFeatureFlags: row.feature_flags ?? row.featureFlags,
    platformAvailableAgencyFeaturesJson: pb.available_agency_features_json ?? pb.availableAgencyFeaturesJson,
    tenantAvailableAgencyFeaturesOverrideJson:
      row.tenant_available_agency_features_json ?? row.tenantAvailableAgencyFeaturesJson
  });
});

const affiliatedAgencyIdForModal = computed(() => {
  const fromPicker = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (Number.isFinite(fromPicker) && fromPicker > 0) return fromPicker;
  const cur = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  if (cur?.id && String(cur.organization_type || 'agency').toLowerCase() === 'agency') {
    return Number(cur.id);
  }
  const fromStore = isSuperAdmin.value ? (agencyStore.agencies?.value || agencyStore.agencies) : (agencyStore.userAgencies?.value || agencyStore.userAgencies);
  const first = (fromStore || []).find((a) => String(a?.organization_type || 'agency').toLowerCase() === 'agency');
  return first?.id ? Number(first.id) : null;
});

const onSchoolCreated = async () => {
  await refresh();
};

const studentStatusBySchool = ref({});
const studentStatusOrder = ['current', 'packet', 'screener', 'waitlist'];

const selectedAgencyName = computed(() => {
  const agencyId = Number(selectedAgencyId.value || 0);
  const fromPicker = (agencyOptions.value || []).find((item) => Number(item?.id || 0) === agencyId);
  if (fromPicker?.name) return String(fromPicker.name).trim();
  const current = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  return String(current?.name || '').trim() || 'this agency';
});

const announcementEntityLabelPlural = computed(() => {
  if (isAllPortalsPage.value) return 'portals';
  if (orgType.value === 'program') return 'programs';
  if (orgType.value === 'learning') return 'learning orgs';
  return 'schools';
});

const allAnnouncementScopeLabel = computed(() => `All ${announcementEntityLabelPlural.value} in ${selectedAgencyName.value}`);

const studentStatusKeyFor = (school) => {
  const sid = String(school?.school_id || '');
  if (!sid) return 'current';
  return studentStatusBySchool.value?.[sid] || 'current';
};

const studentStatusLabel = (school) => {
  const key = studentStatusKeyFor(school);
  if (key === 'packet') return 'Students (Packet)';
  if (key === 'screener') return 'Students (Screener)';
  if (key === 'waitlist') return 'Students (Waitlist)';
  return 'Students (Current)';
};

const studentStatusValue = (school) => {
  const key = studentStatusKeyFor(school);
  if (key === 'packet') return Number(school?.clients_packet || 0);
  if (key === 'screener') return Number(school?.clients_screener || 0);
  if (key === 'waitlist') return Number(school?.waitlist_count || 0);
  return Number(school?.clients_current || 0);
};

const overviewActionTiles = (school) => {
  const n = (v) => Number(v || 0);
  const people = (count) => `${count} ${count === 1 ? 'student' : 'students'}`;
  const tile = ({ key, label, count, hover, query, warn = true }) => ({
    key,
    label,
    count,
    hover,
    query,
    toneClass: count > 0 ? (warn ? 'stat-action' : 'stat-action-ok') : '',
    warn: warn && count > 0
  });
  const tiles = [
    tile({
      key: 'fall_confirmation',
      label: 'Fall confirmation',
      count: n(school?.action_fall_confirmation) || n(school?.clients_confirmation_pending),
      hover: `${people(n(school?.action_fall_confirmation) || n(school?.clients_confirmation_pending))} still need fall confirmation. Click to open the roster filtered to them.`,
      query: { action: 'fall_confirmation' }
    }),
    tile({
      key: 'agency_insurance',
      label: 'Insurance clearance',
      count: n(school?.action_agency_insurance),
      hover: `${people(n(school?.action_agency_insurance))} still need agency insurance clearance, including during the confirmation break. Click to open the roster.`,
      query: { action: 'agency_insurance' }
    }),
    tile({
      key: 'ready_to_schedule',
      label: 'Ready to schedule',
      count: n(school?.clients_ready_to_schedule),
      hover: `${people(n(school?.clients_ready_to_schedule))} are marked Ready to schedule. Click to open the roster.`,
      query: { status: 'ready_to_schedule' },
      warn: false
    }),
    tile({
      key: 'scheduled',
      label: 'Scheduled',
      count: n(school?.clients_scheduled),
      hover: `${people(n(school?.clients_scheduled))} are currently scheduled. Click to open the roster.`,
      query: { status: 'scheduled' },
      warn: false
    })
  ];
  const extras = [
    tile({
      key: 'agency_intake',
      label: 'Agency intake',
      count: n(school?.action_agency_intake),
      hover: `${people(n(school?.action_agency_intake))} are still in agency intake. Click to open the roster.`,
      query: { action: 'agency_intake' }
    }),
    tile({
      key: 'new_client',
      label: 'New client',
      count: n(school?.action_new_client),
      hover: `${people(n(school?.action_new_client))} have new-client provider action items. Click to open the roster.`,
      query: { action: 'new_client' }
    }),
    tile({
      key: 'agency_clearance',
      label: 'Agency clearance',
      count: n(school?.action_agency_clearance),
      hover: `${people(n(school?.action_agency_clearance))} still need agency clearance (disclosure and/or insurance). Click to open the roster.`,
      query: { action: 'agency_clearance' }
    }),
    tile({
      key: 'roi_followup',
      label: 'ROI follow-up',
      count: n(school?.action_roi_followup),
      hover: `${people(n(school?.action_roi_followup))} have ROI renewal action items. Click to open the roster.`,
      query: { action: 'roi_followup' }
    }),
    tile({
      key: 'confirm_services',
      label: 'Confirm started',
      count: n(school?.action_confirm_services),
      hover: `${people(n(school?.action_confirm_services))} still need services-started confirmation. Click to open the roster.`,
      query: { action: 'confirm_services' }
    })
  ];
  return [...tiles, ...extras.filter((item) => Number(item.count) > 0)];
};

const openSchoolRoster = (school, { status = '', action = '' } = {}) => {
  const path = schoolPortalDashboardPath(resolveSchoolPortalSlug(school));
  if (!path) return;
  const params = new URLSearchParams();
  params.set('sp', 'roster');
  if (status) params.set('status', status);
  if (action) params.set('action', action);
  router.push(`${path}?${params.toString()}`);
};

const resolveDefaultAgencyId = () => {
  const current = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  const currentType = String(current?.organization_type || 'agency').toLowerCase();
  if (current?.id && currentType === 'agency') return String(current.id);

  const fromStore = isSuperAdmin.value ? (agencyStore.agencies?.value || agencyStore.agencies) : (agencyStore.userAgencies?.value || agencyStore.userAgencies);
  const firstAgency = (fromStore || []).find((a) => String(a?.organization_type || 'agency').toLowerCase() === 'agency');
  return firstAgency?.id ? String(firstAgency.id) : '';
};

const fetchAgenciesForPicker = async () => {
  if (!isSuperAdmin.value) return;
  try {
    const res = await api.get('/agencies');
    const raw = Array.isArray(res.data) ? res.data : [];
    agencyOptions.value = raw
      .filter((a) => String(a?.organization_type || 'agency').toLowerCase() === 'agency')
      .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')));
  } catch {
    agencyOptions.value = [];
  }
};

const fetchOverview = async () => {
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!agencyId) {
    schools.value = [];
    return;
  }
  try {
    loading.value = true;
    error.value = '';
    failedCardLogoIds.value = new Set();
    const res = await api.get('/dashboard/school-overview', { params: { agencyId, orgType: orgType.value || undefined } });
    schools.value = res.data?.schools || [];
  } catch (e) {
    schools.value = [];
    error.value = e?.response?.data?.error?.message || 'Failed to load school overview';
  } finally {
    loading.value = false;
  }
};

const refresh = async () => {
  await Promise.all([fetchOverview(), fetchBulkAnnouncements(), fetchSchoolEventsOverview()]);
};

const fetchSchoolEventsOverview = async () => {
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!agencyId) {
    schoolEventsOverview.value = { year: new Date().getFullYear(), schools: [], events: [], missingBySchool: {} };
    return;
  }
  try {
    const res = await api.get('/school-portal/school-events/overview', { params: { agencyId } });
    schoolEventsOverview.value = res.data || { year: new Date().getFullYear(), schools: [], events: [], missingBySchool: {} };
  } catch {
    schoolEventsOverview.value = { year: new Date().getFullYear(), schools: [], events: [], missingBySchool: {} };
  }
};

const openSchoolEventRequestModal = () => {
  schoolEventRequestError.value = '';
  schoolEventRequestMessage.value = '';
  schoolEventRequestCategory.value = 'back_to_school';
  showSchoolEventRequestModal.value = true;
};

const closeSchoolEventRequestModal = () => {
  showSchoolEventRequestModal.value = false;
  schoolEventRequestError.value = '';
};

const submitSchoolEventRequest = async () => {
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!agencyId) return;
  try {
    schoolEventRequestSaving.value = true;
    schoolEventRequestError.value = '';
    const res = await api.post('/school-portal/school-events/request-submissions', {
      agencyId,
      category: schoolEventRequestCategory.value,
      message: schoolEventRequestMessage.value.trim() || null,
      year: schoolEventsOverview.value?.year || new Date().getFullYear()
    });
    schoolEventRequestFlash.value = `Requested event info from ${res.data?.emailedSchools || 0} schools (${res.data?.emailedRecipients || 0} recipients).`;
    closeSchoolEventRequestModal();
    await fetchSchoolEventsOverview();
  } catch (e) {
    schoolEventRequestError.value = e?.response?.data?.error?.message || 'Failed to send request emails';
  } finally {
    schoolEventRequestSaving.value = false;
  }
};

const openBulkAnnouncementModal = () => {
  announcementFlash.value = '';
  announcementError.value = '';
  announcementScope.value = selectedDistrict.value && selectedDistrict.value !== 'all' ? selectedDistrict.value : 'all';
  announcementTitle.value = '';
  announcementMessage.value = '';
  announcementDisplayType.value = 'announcement';
  announcementAudience.value = 'everyone';
  buildAnnouncementDefaults();
  showBulkAnnouncementModal.value = true;
};

const closeBulkAnnouncementModal = () => {
  if (announcementSaving.value) return;
  showBulkAnnouncementModal.value = false;
  announcementError.value = '';
};

const filteredSchools = computed(() => {
  const q = String(searchQuery.value || '').trim().toLowerCase();
  const district = String(selectedDistrict.value || 'all');
  const withDistrict = district && district !== 'all'
    ? (schools.value || []).filter((s) => String(s?.district_name || '').trim() === district)
    : (schools.value || []);
  const base = q
    ? withDistrict.filter((s) => String(s?.school_name || '').toLowerCase().includes(q))
    : withDistrict;

  const [field, dirRaw] = String(sortBy.value || 'school_name-asc').split('-');
  const dir = dirRaw === 'desc' ? -1 : 1;
  const norm = (v) => String(v || '').trim().toLowerCase();
  const getVal = (s) => {
    if (field === 'district_name') return norm(s?.district_name || '');
    if (field === 'school_name') return norm(s?.school_name || '');
    return norm(s?.[field]);
  };

  return base.slice().sort((a, b) => {
    const av = getVal(a);
    const bv = getVal(b);
    const cmp = av.localeCompare(bv);
    if (cmp !== 0) return cmp * dir;
    return Number(a?.school_id || 0) - Number(b?.school_id || 0);
  });
});

const announcementTargetOrganizations = computed(() => {
  const scope = String(announcementScope.value || 'all');
  if (scope === 'all') return schools.value || [];
  return (schools.value || []).filter((item) => String(item?.district_name || '').trim() === scope);
});

const announcementTargetSummary = computed(() => {
  const count = announcementTargetOrganizations.value.length;
  const label = announcementEntityLabelPlural.value;
  if (String(announcementScope.value || 'all') === 'all') {
    return `${count} ${label} in ${selectedAgencyName.value}`;
  }
  return `${count} ${label} in district ${announcementScope.value}`;
});

const submitBulkAnnouncement = async () => {
  try {
    announcementSaving.value = true;
    announcementError.value = '';
    announcementFlash.value = '';
    await api.post('/school-portal/bulk-announcements', {
      organizationIds: announcementTargetOrganizations.value.map((item) => Number(item?.school_id || 0)).filter(Boolean),
      title: String(announcementTitle.value || '').trim() || null,
      message: String(announcementMessage.value || '').trim(),
      display_type: announcementDisplayType.value || 'announcement',
      audience: announcementAudience.value || 'everyone',
      starts_at: announcementStartsAt.value,
      ends_at: announcementEndsAt.value
    });
    const typeLabel = announcementDisplayType.value === 'splash' ? 'Splash page' : 'Scrolling announcement';
    announcementFlash.value = `${typeLabel} posted to ${announcementTargetSummary.value}.`;
    showBulkAnnouncementModal.value = false;
    await fetchBulkAnnouncements();
  } catch (e) {
    announcementError.value = e?.response?.data?.error?.message || 'Failed to post scrolling announcement';
  } finally {
    announcementSaving.value = false;
  }
};

const fetchBulkAnnouncements = async () => {
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!agencyId) {
    bulkAnnouncements.value = [];
    return;
  }
  try {
    const res = await api.get('/school-portal/bulk-announcements', { params: { agencyId } });
    bulkAnnouncements.value = Array.isArray(res.data) ? res.data : [];
  } catch {
    bulkAnnouncements.value = [];
  }
};

const bulkAudienceLabel = (aud) => {
  const map = { everyone: 'Everyone', school_staff_only: 'School staff only', providers_only: 'Providers only' };
  return map[aud] || 'Everyone';
};

const formatAnnouncementDate = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

const openEditBulkAnnouncement = (a) => {
  editAnnouncement.value = a;
  editTitle.value = a.title || '';
  editMessage.value = a.message || '';
  editDisplayType.value = a.display_type || 'announcement';
  editAudience.value = a.audience || 'everyone';
  editStartsAt.value = toLocalDatetimeInputValue(a.starts_at);
  editEndsAt.value = toLocalDatetimeInputValue(a.ends_at);
  editError.value = '';
  editSaving.value = false;
  showEditAnnouncementModal.value = true;
};

const closeEditAnnouncementModal = () => {
  if (editSaving.value) return;
  showEditAnnouncementModal.value = false;
  editAnnouncement.value = null;
  editError.value = '';
};

const submitEditAnnouncement = async () => {
  const groupId = editAnnouncement.value?.bulk_group_id;
  if (!groupId) return;
  try {
    editSaving.value = true;
    editError.value = '';
    await api.put(`/school-portal/bulk-announcements/${groupId}`, {
      title: String(editTitle.value || '').trim() || null,
      message: String(editMessage.value || '').trim(),
      display_type: editDisplayType.value || 'announcement',
      audience: editAudience.value || 'everyone',
      starts_at: editStartsAt.value,
      ends_at: editEndsAt.value
    });
    announcementFlash.value = 'Announcement updated successfully.';
    showEditAnnouncementModal.value = false;
    editAnnouncement.value = null;
    await fetchBulkAnnouncements();
  } catch (e) {
    editError.value = e?.response?.data?.error?.message || 'Failed to update announcement';
  } finally {
    editSaving.value = false;
  }
};

const confirmDeleteBulkAnnouncement = (a) => {
  deleteTarget.value = a;
  deleteError.value = '';
  deleteSaving.value = false;
  showDeleteConfirmModal.value = true;
};

const closeDeleteConfirmModal = () => {
  if (deleteSaving.value) return;
  showDeleteConfirmModal.value = false;
  deleteTarget.value = null;
  deleteError.value = '';
};

const submitDeleteAnnouncement = async () => {
  const groupId = deleteTarget.value?.bulk_group_id;
  if (!groupId) return;
  try {
    deleteSaving.value = true;
    deleteError.value = '';
    await api.delete(`/school-portal/bulk-announcements/${groupId}`);
    announcementFlash.value = 'Scrolling announcement deleted.';
    showDeleteConfirmModal.value = false;
    deleteTarget.value = null;
    await fetchBulkAnnouncements();
  } catch (e) {
    deleteError.value = e?.response?.data?.error?.message || 'Failed to delete announcement';
  } finally {
    deleteSaving.value = false;
  }
};

const formatOrgType = (t) => {
  const k = String(t || '').toLowerCase();
  if (!k) return 'Org';
  if (k === 'school') return 'School';
  if (k === 'program') return 'Program';
  if (k === 'learning') return 'Learning';
  return k;
};

const openSchool = (school) => {
  const slug = resolveSchoolPortalSlug(school);
  const path = schoolPortalDashboardPath(slug);
  if (!path) return;
  router.push(path);
};

const tokenCopyFlashId = ref('');
const tokenCopyBusy = ref(false);
const showYearUpdatePanel = ref(false);
const showOnboardingPanel = ref(false);

const openSchoolReinit = (school) => {
  const schoolId = parseInt(String(school?.school_id || ''), 10);
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!Number.isFinite(schoolId) || schoolId < 1 || !Number.isFinite(agencyId) || agencyId < 1) return;
  const orgSlug = typeof route.params.organizationSlug === 'string' ? route.params.organizationSlug : '';
  if (orgSlug) {
    router.push({
      name: 'OrganizationSchoolReinitAdmin',
      params: { organizationSlug: orgSlug, schoolOrganizationId: String(schoolId) },
      query: { agencyId: String(agencyId) },
    });
  } else {
    router.push({
      name: 'SchoolReinitAdmin',
      params: { schoolOrganizationId: String(schoolId) },
      query: { agencyId: String(agencyId) },
    });
  }
};

const copySchoolReinitToken = async (school) => {
  const schoolId = parseInt(String(school?.school_id || ''), 10);
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!Number.isFinite(schoolId) || schoolId < 1 || !Number.isFinite(agencyId) || agencyId < 1) return;
  if (tokenCopyBusy.value) return;
  tokenCopyBusy.value = true;
  try {
    const res = await api.post('/school-reinit/tokens', {
      agencyId,
      schoolOrganizationId: schoolId,
      ensure: true,
    });
    const path = res.data?.path || `/school-reinit/${res.data?.token}`;
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt('Copy this collaborative update link:', url);
    }
    tokenCopyFlashId.value = String(schoolId);
    setTimeout(() => {
      if (tokenCopyFlashId.value === String(schoolId)) tokenCopyFlashId.value = '';
    }, 2000);
  } catch (e) {
    window.alert(e?.response?.data?.error?.message || e?.message || 'Failed to create share token');
  } finally {
    tokenCopyBusy.value = false;
  }
};

const schoolNoteAuthorLabel = (note) => {
  const first = String(note?.author_first_name || '').trim();
  const last = String(note?.author_last_name || '').trim();
  const name = `${first} ${last}`.trim();
  if (name) return name;
  return String(note?.author_email || 'Admin').trim() || 'Admin';
};

const closeSchoolNotesModal = () => {
  showSchoolNotesModal.value = false;
  schoolNotesTarget.value = null;
  schoolNotes.value = [];
  schoolNotesDraft.value = '';
  schoolNotesError.value = '';
  schoolNotesLoading.value = false;
  schoolNotesSaving.value = false;
};

const openSchoolNotes = async (school) => {
  if (!canOpenSchoolInternalNotes.value) return;
  const schoolId = parseInt(String(school?.school_id || ''), 10);
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  if (!Number.isFinite(schoolId) || schoolId < 1 || !Number.isFinite(agencyId) || agencyId < 1) return;

  schoolNotesTarget.value = school;
  schoolNotesDraft.value = '';
  schoolNotesError.value = '';
  schoolNotes.value = [];
  showSchoolNotesModal.value = true;
  schoolNotesLoading.value = true;
  try {
    const res = await api.get(`/dashboard/school-overview/${schoolId}/internal-notes`, {
      params: { agencyId }
    });
    schoolNotes.value = Array.isArray(res.data?.notes) ? res.data.notes : [];
  } catch (e) {
    schoolNotesError.value = e?.response?.data?.error?.message || 'Failed to load notes';
  } finally {
    schoolNotesLoading.value = false;
  }
};

const submitSchoolNote = async () => {
  const schoolId = parseInt(String(schoolNotesTarget.value?.school_id || ''), 10);
  const agencyId = selectedAgencyId.value ? parseInt(String(selectedAgencyId.value), 10) : null;
  const message = String(schoolNotesDraft.value || '').trim();
  if (!Number.isFinite(schoolId) || schoolId < 1 || !Number.isFinite(agencyId) || agencyId < 1 || !message) return;

  schoolNotesSaving.value = true;
  schoolNotesError.value = '';
  try {
    const res = await api.post(`/dashboard/school-overview/${schoolId}/internal-notes`, {
      agencyId,
      message
    });
    const created = res.data?.note;
    if (created) {
      schoolNotes.value = [created, ...(schoolNotes.value || [])];
    } else {
      await openSchoolNotes(schoolNotesTarget.value);
    }
    schoolNotesDraft.value = '';
  } catch (e) {
    schoolNotesError.value = e?.response?.data?.error?.message || 'Failed to save note';
  } finally {
    schoolNotesSaving.value = false;
  }
};

const skillBuildersIconUrl = computed(() => {
  try {
    return brandingStore.getAdminQuickActionIconUrl('skill_builders_availability', agencyStore.currentAgency || null);
  } catch {
    return null;
  }
});

const goToSchoolSkillsGroups = (school) => {
  const path = schoolPortalDashboardPath(resolveSchoolPortalSlug(school));
  if (!path) return;
  router.push(`${path}?sp=skills`);
};

const openSchoolNotifications = (school) => {
  const path = schoolPortalDashboardPath(resolveSchoolPortalSlug(school));
  if (!path) return;
  router.push(`${path}?sp=notifications`);
};

const openSchoolNotificationsFiltered = (school, filter) => {
  const path = schoolPortalDashboardPath(resolveSchoolPortalSlug(school));
  if (!path) return;
  const key = filter === 'messages' ? 'messages' : 'comments';
  router.push(`${path}?sp=notifications&notif=${key}`);
};

const cycleStudentStatus = (school) => {
  const sid = String(school?.school_id || '');
  if (!sid) return;
  const current = studentStatusKeyFor(school);
  const idx = studentStatusOrder.indexOf(current);
  const next = studentStatusOrder[(idx + 1) % studentStatusOrder.length] || 'current';
  studentStatusBySchool.value = { ...studentStatusBySchool.value, [sid]: next };
};

const sumSkillsParticipants = (school) => {
  const groups = Array.isArray(school?.active_skills_groups) ? school.active_skills_groups : [];
  return groups.reduce((acc, g) => acc + Number(g?.participants_count || 0), 0);
};

const openSkillsUnassigned = (school) => {
  const path = schoolPortalDashboardPath(resolveSchoolPortalSlug(school));
  if (!path) return;
  router.push(`${path}?sp=skills&skillsUnassigned=1`);
};

let schoolOverviewBooted = false;
watch(
  () => selectedAgencyId.value,
  async (next, prev) => {
    if (!schoolOverviewBooted || String(next) === String(prev)) return;
    await Promise.all([fetchOverview(), fetchBulkAnnouncements(), fetchSchoolEventsOverview()]);
  }
);

watch(
  () => districtOptions.value.map((item) => item.value).join('|'),
  () => {
    const scope = String(announcementScope.value || 'all');
    if (scope === 'all') return;
    const stillExists = districtOptions.value.some((item) => item.value === scope);
    if (!stillExists) announcementScope.value = 'all';
  }
);

onMounted(async () => {
  if (!Array.isArray(agencyStore.userAgencies) || agencyStore.userAgencies.length === 0) {
    await agencyStore.fetchUserAgencies();
  }
  await fetchAgenciesForPicker();
  selectedAgencyId.value = resolveDefaultAgencyId();
  schoolOverviewBooted = true;
  // Year update / onboarding are separate views toggled by toolbar buttons (or query flags).
  // School overview / portals remain the default landing content.
  showYearUpdatePanel.value = String(route.query?.yearUpdate || '') === '1';
  showOnboardingPanel.value = String(route.query?.onboarding || '') === '1' && !showYearUpdatePanel.value;
  await Promise.all([fetchOverview(), fetchBulkAnnouncements(), fetchSchoolEventsOverview()]);
  if (showYearUpdatePanel.value) {
    nextTick(() => {
      document.getElementById('school-reinit-admin')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  } else if (showOnboardingPanel.value) {
    nextTick(() => {
      document.getElementById('school-onboarding-admin')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
});
</script>

<style scoped>
.school-overview-page {
  width: 100%;
  max-width: 100%;
  padding: 0.5rem 0 2rem;
  box-sizing: border-box;
}

.school-overview-page__inner {
  width: 100%;
  max-width: none;
  margin: 0;
  padding: 0 clamp(12px, 1.5vw, 28px);
  box-sizing: border-box;
}

.btn-icon {
  width: 16px;
  height: 16px;
  margin-right: 6px;
  vertical-align: text-bottom;
}

.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
  padding: 14px 16px;
  background: #fff;
  border: 1px solid var(--border, #e2e8f0);
  border-radius: 12px;
  flex-wrap: wrap;
}
.page-header__title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.page-header__title h1 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 800;
  letter-spacing: -0.02em;
}
.page-header__toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: flex-end;
  flex: 1;
  min-width: 0;
}
.toolbar-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.toolbar-divider {
  width: 1px;
  height: 28px;
  background: var(--border, #e2e8f0);
  flex-shrink: 0;
}
@media (max-width: 900px) {
  .page-header {
    flex-direction: column;
    align-items: stretch;
  }
  .page-header__toolbar {
    justify-content: flex-start;
  }
  .toolbar-divider {
    display: none;
  }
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
.header-actions .btn,
.page-header__toolbar .btn {
  display: inline-flex;
  align-items: center;
  border-radius: 8px;
  padding: 7px 12px;
  font-weight: 600;
  font-size: 12px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  white-space: nowrap;
}
.page-header__toolbar .btn-sm {
  padding: 6px 10px;
}
.page-header__toolbar .btn-icon-only {
  padding: 6px 8px;
}
.page-header__toolbar .btn-secondary {
  background: #f8fafc;
  border: 1px solid var(--border, #e2e8f0);
  color: var(--text-primary, #1e293b);
}
.page-header__toolbar .btn-primary {
  background: var(--primary, #065f46);
  border-color: var(--primary, #065f46);
  color: white;
}
.btn-year-update.btn-primary {
  color: #fff !important;
}
.btn-year-update:not(.btn-primary) {
  border-color: color-mix(in srgb, var(--primary, #065f46) 35%, #e2e8f0) !important;
  color: var(--primary, #065f46) !important;
}
.year-update-panel-wrap {
  scroll-margin-top: 80px;
}
.year-update-panel-bar {
  display: flex;
  justify-content: flex-start;
  margin-bottom: 10px;
}
.year-update-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 14px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--primary, #065f46) 25%, #e2e8f0);
  background: color-mix(in srgb, var(--primary, #065f46) 6%, #fff);
  font-size: 0.88rem;
  color: var(--text-primary, #1e293b);
}
.btn-icon--solo {
  margin-right: 0;
}

.controls {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  align-items: end;
  margin-bottom: 16px;
}
.control {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.control-label {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.control-input,
.control-select {
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 12px;
  background: white;
  font-size: 13px;
}
.control-search {
  flex: 1;
  min-width: 320px;
}
.search-row {
  display: flex;
  align-items: center;
  gap: 10px;
  background: white;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 4px;
}
.control-input-search {
  flex: 1;
  border: none;
  background: transparent;
  padding: 6px 12px;
  box-shadow: none;
  outline: none;
}
.district-buttons {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-right: 4px;
}
.district-btn {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  border-radius: 6px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
}
.district-btn:hover {
  background: var(--bg-alt);
}
.district-btn.active {
  background: color-mix(in srgb, var(--primary, #15803d) 12%, #fff);
  color: var(--primary, #166534);
}

.total-schools-count {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary);
  margin-bottom: 12px;
}

.cards-wrap {
  margin-top: 24px;
}

/* Small portal cards (Show All School Portals) */
.portal-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 16px;
}
@media (max-width: 600px) {
  .portal-cards-grid {
    grid-template-columns: 1fr;
  }
}

.portal-card {
  border: 1px solid var(--border, #e2e8f0);
  background: #fff;
  border-radius: 12px;
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  text-align: left;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
}
.portal-card__head {
  display: flex;
  align-items: center;
  gap: 12px;
  cursor: pointer;
  min-width: 0;
}
.portal-card:hover {
  border-color: color-mix(in srgb, var(--primary, #15803d) 40%, #e2e8f0);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.05);
}
.portal-card-logo {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background: var(--bg-alt, #f8fafc);
  border: 1px solid var(--border, #e2e8f0);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}
.portal-card-logo-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.portal-card-logo-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-secondary, #64748b);
}
.portal-card-body {
  min-width: 0;
  flex: 1;
}
.portal-card-name {
  font-weight: 700;
  color: var(--text-primary, #1e293b);
  font-size: 0.92rem;
  line-height: 1.3;
}
.portal-card-meta {
  font-size: 0.72rem;
  color: var(--text-secondary, #64748b);
  margin-top: 2px;
}
.portal-card__actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.portal-card-action {
  border: 1px solid var(--border, #e2e8f0);
  background: #f8fafc;
  color: var(--text-primary, #334155);
  border-radius: 8px;
  padding: 7px 8px;
  font-size: 0.72rem;
  font-weight: 700;
  cursor: pointer;
  text-align: center;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.portal-card-action:hover {
  background: #fff;
  border-color: color-mix(in srgb, var(--primary, #15803d) 35%, #e2e8f0);
  color: var(--primary, #15803d);
}
.portal-card-action--primary {
  background: var(--primary, #15803d);
  border-color: var(--primary, #15803d);
  color: #fff;
}
.portal-card-action--primary:hover {
  filter: brightness(1.05);
  color: #fff;
}
.portal-card-action--accent {
  color: var(--primary, #15803d);
  border-color: color-mix(in srgb, var(--primary, #15803d) 30%, #e2e8f0);
  background: color-mix(in srgb, var(--primary, #15803d) 8%, #fff);
}
.portal-card-action--token {
  grid-column: span 2;
  background: var(--primary, #15803d);
  border-color: var(--primary, #15803d);
  color: #fff;
}
.portal-card-action--token:hover {
  filter: brightness(1.05);
  color: #fff;
}
.portal-card-action--outline {
  grid-column: span 2;
}
.school-card-reinit-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
}
.school-card-token-btn {
  background: var(--primary, #15803d) !important;
  border-color: var(--primary, #15803d) !important;
  color: #fff !important;
  font-weight: 800;
}
.school-card-token-btn:hover {
  filter: brightness(1.05);
  color: #fff !important;
}

.school-notes-modal {
  max-width: 560px;
  width: min(560px, 94vw);
}
.school-notes-modal-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.school-notes-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: min(360px, 45vh);
  overflow: auto;
  padding-right: 2px;
}
.school-note-item {
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: var(--bg-alt, #f8fafc);
}
.school-note-meta {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 12px;
  margin-bottom: 6px;
}
.school-note-message {
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 14px;
  line-height: 1.4;
  color: var(--text-primary);
}
.school-notes-empty {
  margin: 0;
  padding: 12px 0;
}
.school-notes-compose {
  margin-top: 4px;
}

.cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
}
@media (max-width: 780px) {
  .cards-grid {
    grid-template-columns: 1fr;
  }
}
.school-card {
  text-align: left;
  background: white;
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 16px;
  cursor: pointer;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.school-card:hover {
  border-color: var(--primary);
  box-shadow: var(--shadow);
  transform: translateY(-1px);
}
.school-card.skills-active {
  border-color: var(--accent);
  box-shadow: var(--shadow);
}

.card-head {
  display: flex;
  justify-content: space-between;
  align-items: start;
  gap: 10px;
  margin-bottom: 12px;
}
.card-head-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.card-logo {
  width: 40px;
  height: 40px;
  border-radius: 8px;
  background: var(--bg-alt);
  border: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  flex-shrink: 0;
}
.card-logo-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.card-logo-fallback {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-secondary);
}
.school-name {
  font-weight: 900;
  font-size: 14px;
  color: var(--text-primary);
  line-height: 1.2;
}
.school-meta {
  margin-top: 6px;
  display: inline-flex;
  gap: 8px;
  flex-wrap: wrap;
}
.pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 700;
  border: 1px solid var(--border);
  background: var(--bg-alt);
  color: var(--text-secondary);
}
.pill-icon {
  padding: 3px 8px;
  cursor: pointer;
  gap: 6px;
}
.pill-icon:hover {
  background: rgba(255, 255, 255, 0.08);
}
.pill-icon-img {
  width: 14px;
  height: 14px;
  object-fit: contain;
  display: block;
}

/* Skills icon should not be nested in a "pill" bubble */
.sg-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  border-radius: 6px;
}
.sg-icon-btn:hover {
  background: rgba(0, 0, 0, 0.05);
}
.sg-icon-img {
  width: 28px;
  height: 28px;
  object-fit: contain;
  display: block;
}
.sg-icon-fallback {
  font-size: 12px;
  font-weight: 900;
  color: var(--text-secondary);
}
.pill-warn {
  background: rgba(245, 158, 11, 0.12);
  border-color: rgba(245, 158, 11, 0.35);
  color: #92400e;
}
.pill-accent {
  background: rgba(249, 115, 22, 0.12);
  border-color: rgba(249, 115, 22, 0.35);
  color: #9a3412;
}
.pill-sg-badge {
  background: rgba(16, 185, 129, 0.10);
  border-color: rgba(16, 185, 129, 0.28);
  color: #065f46;
  gap: 6px;
}
.sg-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.18);
  border: 1px solid rgba(16, 185, 129, 0.35);
  font-size: 12px;
  font-weight: 900;
  line-height: 1;
}
.card-cta {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary);
  white-space: nowrap;
  padding-top: 2px;
}

.card-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.btn-xs {
  padding: 6px 10px;
  font-size: 12px;
  line-height: 1.1;
}

.btn-danger {
  background: #dc2626;
  border-color: #dc2626;
  color: white;
}
.btn-danger:hover {
  background: #b91c1c;
  border-color: #b91c1c;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 980px) {
  .stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 680px) {
  .stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.stat {
  background: var(--bg-alt);
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px;
}
.stat-notifications {
  cursor: pointer;
  border-color: #bae6fd;
  background: #e0f2fe;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.stat-clickable {
  cursor: pointer;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.stat-clickable:hover {
  border-color: var(--primary);
  box-shadow: var(--shadow);
  transform: translateY(-1px);
}
.stat-comments {
  cursor: pointer;
  border-color: #99f6e4;
  background: #ccfbf1;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.stat-comments:hover {
  border-color: #5eead4;
  box-shadow: var(--shadow);
  transform: translateY(-1px);
}
.stat-comments .stat-label {
  color: #0f766e;
}
.stat-comments .stat-value {
  color: #115e59;
}
.stat-messages {
  cursor: pointer;
  border-color: #e9d5ff;
  background: #f3e8ff;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.stat-messages:hover {
  border-color: #d8b4fe;
  box-shadow: var(--shadow);
  transform: translateY(-1px);
}
.stat-messages .stat-label {
  color: #6b21a8;
}
.stat-messages .stat-value {
  color: #581c87;
}
.stat-action {
  cursor: pointer;
  border-color: #fde68a;
  background: #fffbeb;
}
.stat-action .stat-label {
  color: #b45309;
}
.stat-action .stat-value {
  color: #92400e;
}
.stat-action-ok {
  cursor: pointer;
  border-color: #bbf7d0;
  background: #f0fdf4;
}
.stat-action-ok .stat-label {
  color: #166534;
}
.stat-action-ok .stat-value {
  color: #14532d;
}
.stat-action:hover,
.stat-action-ok:hover {
  box-shadow: var(--shadow);
  transform: translateY(-1px);
}
.stat-notifications:hover {
  border-color: #7dd3fc;
  box-shadow: var(--shadow);
  transform: translateY(-1px);
}
.stat-notifications.active {
  border-color: #38bdf8;
  background: #bae6fd;
}
.stat-notifications .stat-label {
  color: #0284c7;
}
.stat-notifications .stat-value {
  color: #0369a1;
}
.stat-value.attention {
  color: inherit;
}
.stat-label {
  font-size: 11px;
  color: var(--text-secondary);
  font-weight: 700;
  line-height: 1.1;
  margin-bottom: 2px;
}
.stat-value {
  margin-top: 2px;
  font-size: 16px;
  font-weight: 900;
  color: var(--text-primary);
}
.stat-value.danger {
  color: #dc2626;
}

.empty-state {
  text-align: center;
  padding: 28px;
  color: var(--text-secondary);
  background: white;
  border: 1px dashed var(--border);
  border-radius: 12px;
}

.success-banner {
  margin-bottom: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(16, 185, 129, 0.25);
  background: rgba(16, 185, 129, 0.12);
  color: #065f46;
  font-weight: 700;
}

.bulk-announcements-section {
  margin-bottom: 16px;
}
.bulk-announcements-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.bulk-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.18);
  border: 1px solid rgba(16, 185, 129, 0.35);
  font-size: 12px;
  font-weight: 900;
  color: #065f46;
}
.bulk-announcements-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.bulk-announcement-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: #fff;
  transition: border-color 0.18s ease;
}
.bulk-announcement-card.active {
  border-color: rgba(16, 185, 129, 0.5);
  background: rgba(16, 185, 129, 0.04);
}
.bulk-announcement-card.expired {
  opacity: 0.6;
}
.ba-main {
  flex: 1;
  min-width: 0;
}
.ba-status {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.ba-badge {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.ba-badge-active {
  background: rgba(16, 185, 129, 0.18);
  color: #065f46;
  border: 1px solid rgba(16, 185, 129, 0.35);
}
.ba-badge-scheduled {
  background: rgba(14, 165, 233, 0.12);
  color: #0c4a6e;
  border: 1px solid rgba(14, 165, 233, 0.3);
}
.ba-badge-expired {
  background: rgba(0, 0, 0, 0.06);
  color: var(--text-secondary);
  border: 1px solid var(--border);
}
.ba-badge-splash {
  background: rgba(168, 85, 247, 0.12);
  color: #6b21a8;
  border: 1px solid rgba(168, 85, 247, 0.3);
}
.ba-badge-banner {
  background: rgba(59, 130, 246, 0.12);
  color: #1e40af;
  border: 1px solid rgba(59, 130, 246, 0.3);
}
.ba-badge-audience {
  background: rgba(245, 158, 11, 0.12);
  color: #92400e;
  border: 1px solid rgba(245, 158, 11, 0.3);
}
.ba-portals {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 600;
}
.ba-title {
  font-weight: 800;
  font-size: 14px;
  color: var(--text-primary);
  margin-bottom: 2px;
}
.ba-message {
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.4;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 60px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ba-meta {
  margin-top: 6px;
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: var(--text-secondary);
}
.ba-creator {
  font-style: italic;
}
.ba-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex-shrink: 0;
}

.delete-confirm-modal {
  width: min(480px, calc(100vw - 32px));
}
.delete-preview {
  margin: 12px 0;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-alt);
  font-size: 13px;
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 100px;
  overflow: auto;
}
.delete-preview-title {
  font-weight: 800;
  margin-bottom: 4px;
}

.announcement-modal {
  width: min(720px, calc(100vw - 32px));
}

.announcement-modal-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.modal-subtitle {
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 13px;
}

.form-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-group label {
  font-size: 12px;
  font-weight: 800;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.scope-preview {
  min-height: 44px;
  display: flex;
  align-items: center;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-alt);
  color: var(--text-primary);
  font-weight: 700;
}

.announcement-textarea {
  width: 100%;
  min-height: 120px;
  resize: vertical;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  background: white;
  font: inherit;
}

.hint-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-secondary);
  font-size: 12px;
}

.announcement-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

@media (max-width: 720px) {
  .form-row {
    grid-template-columns: 1fr;
  }

  .hint-row,
  .announcement-actions {
    flex-direction: column;
    align-items: stretch;
  }
}

.school-events-section {
  margin: 16px 0;
  padding: 14px 16px;
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 10px;
  background: var(--surface-elevated, #fff);
}
.school-events-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
}
.school-events-count {
  font-size: 0.85rem;
  color: var(--text-muted, #6b7280);
}
.school-events-list {
  display: grid;
  gap: 8px;
}
.school-event-row {
  padding: 8px 0;
  border-top: 1px solid var(--border-color, #f3f4f6);
}
.school-event-row:first-child {
  border-top: none;
  padding-top: 0;
}
.school-events-missing-banner {
  margin: 0 0 16px;
  padding: 10px 12px;
  border-radius: 8px;
  background: #fffbeb;
  color: #92400e;
  font-size: 0.92rem;
}
</style>

