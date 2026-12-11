<template>
  <div class="provider-clients-tab">
    <nav class="pct-cat-nav" role="tablist" aria-label="Clients sections">
      <button
        v-for="sec in allSections"
        :key="sec.id"
        type="button"
        role="tab"
        :aria-selected="activeSection === sec.id" :aria-label="sectionBadgeLabel(sec)"
        :class="['pct-cat-tab', { 'is-active': activeSection === sec.id }]"
        @click="setSection(sec.id)"
      >
        <span class="pct-cat-icon-wrap"><span class="pct-cat-icon" aria-hidden="true" v-html="sectionIcons[sec.iconKey]" /><span v-if="Number(sec.leftBadge)>0" class="pct-cat-badge pct-cat-badge--left" :title="sec.leftBadgeTitle">{{sec.leftBadge}}</span><span v-if="Number(sec.badge)>0" class="pct-cat-badge" :title="sec.badgeTitle">{{sec.badge}}</span></span>
        <span class="pct-cat-label">{{ sec.label }}</span>

      </button>
    </nav>

    <ProviderEnrollmentWaitlist
      v-if="!profileEmbed && serverMemberships !== null && !loading && Number(currentUserId) === Number(authStore.user?.id)" v-show="activeSection==='waitlist'" @loaded="waitlistCount=$event.count"
      :provider-id="Number(currentUserId)"
      :initially-expanded="true"
      :agency-ids="officeWaitlistAgencyIds"
    />

    <ReferralDirectoryPanel v-if="!profileEmbed && activeSection === 'referrals'" embedded />

    <ClientCheckinSubmissions v-else-if="!profileEmbed && activeSection === 'checkins'" :create-client-to="providerOnboardingTo" @updated="loadCheckinCount" />

    <ClientExchangePanel v-else-if="!profileEmbed && activeSection === 'exchange'" @counts="acceptExchangeCounts" />

    <template v-else-if="activeSection!=='waitlist' && (!profileEmbed || ['all','school','office','virtual','new'].includes(activeSection))">
      <header class="pct-page-header">
        <div class="pct-page-header__text">
          <h2 class="pct-page-title">{{ sectionTitle }}</h2>
          <p v-if="sectionHint" class="pct-page-subtitle">{{ sectionHint }}</p>
        </div>
      </header>

      <p v-if="documentTestNotice" role="status">{{ documentTestNotice }}</p>
      <p v-if="documentTestError" role="alert">{{ documentTestError }}</p>
      <div class="pct-toolbar">
        <button v-if="!profileEmbed && currentUserId && currentUserId === Number(authStore.user?.id)"
          type="button" class="pct-btn pct-btn--ghost" title="Email my clients" aria-label="Email my clients"
          @click="openEmailComposer(router, { audience: 'my_clients' })">
          <span aria-hidden="true">✉</span>
        </button>
        <PostClientToExchangeButton v-if="!profileEmbed" />
        <button v-if="canCreateDocumentTestCharts" class="pct-btn pct-btn--ghost" type="button" :disabled="creatingDocumentTestCharts"
          @click="createDocumentTestCharts">{{ creatingDocumentTestCharts?'Preparing test clients…':'Create document test clients' }}</button>
        <button v-if="!profileEmbed && agencyId" class="pct-btn pct-btn--ghost" @click="showNewReferral = true">New exchange referral</button>
        <router-link v-if="!profileEmbed" class="pct-btn pct-btn--ghost" :to="{ path: `${route.params?.organizationSlug ? '/' + route.params.organizationSlug : ''}/admin/clients`, query: { new: '1' } }">Add client</router-link>
        <template v-if="activeSection === 'school'">
          <label class="pct-field">
            <span class="pct-field__label">School</span>
            <select class="pct-control" v-model="selectedSchoolOrgId" @change="setSection('school')">
              <option value="all">All schools</option>
              <option v-for="s in schools" :key="s.schoolOrganizationId" :value="Number(s.schoolOrganizationId)">
                {{ s.name }}
              </option>
            </select>
          </label>
          <label class="pct-field">
            <span class="pct-field__label">Fiscal year</span>
            <select class="pct-control" v-model="selectedFiscalYearStart">
              <option v-for="fy in fiscalYearOptions" :key="fy.startYmd" :value="fy.startYmd">
                {{ fy.label }}
              </option>
            </select>
          </label>
          <label v-if="showSkillBuildersRosterToggle" class="pct-check">
            <input v-model="skillBuildersOnlyFilter" type="checkbox" />
            <span>Skill Builders clients only</span>
          </label>
        </template>
        <label class="pct-check" v-if="activeSection === 'all' || activeSection === 'school' || activeSection === 'office'">
          <input v-model="showTerminated" type="checkbox" />
          <span>Show terminated</span>
        </label>
        <button class="pct-link-btn" type="button" @click="toggleCodesMode" :disabled="loading || officeLoading">
          {{ clientLabelMode === 'codes' ? 'Show initials' : 'Show codes' }}
        </button>
        <button
          class="pct-btn pct-btn--ghost"
          type="button"
          @click="toggleFullNames"
          :disabled="loading || officeLoading"
        >
          {{ clientLabelMode === 'full_name' ? 'Show initials' : 'Show full names' }}
        </button>
        <div
          v-if="activeSection === 'all'"
          class="pct-columns-control"
          @keydown.escape="allColumnsOpen = false"
        >
          <button
            class="pct-btn pct-btn--ghost"
            type="button"
            :aria-expanded="allColumnsOpen"
            @click="allColumnsOpen = !allColumnsOpen"
          >
            Columns
          </button>
          <div v-if="allColumnsOpen" class="pct-columns-menu" @click.stop>
            <label v-for="col in ALL_CLIENT_OPTIONAL_COLUMNS" :key="col.key" class="pct-columns-item">
              <input v-model="allColumnPrefs[col.key]" type="checkbox" />
              <span>{{ col.label }}</span>
            </label>
          </div>
        </div>
        <button
          v-if="canEhrPatientImport"
          class="pct-btn pct-btn--ghost"
          type="button"
          @click="showEhrPatientListModal = true"
        >
          Paste patient list
        </button>
        <button
          class="pct-btn pct-btn--primary"
          type="button"
          @click="refreshCurrentScope(); refreshFeedback(); refreshSessionSnapshots()"
          :disabled="loading || officeLoading"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
            <polyline points="23 4 23 10 17 10" />
            <polyline points="1 20 1 14 7 14" />
            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
          </svg>
          {{ (loading || officeLoading) ? 'Loading…' : 'Refresh' }}
        </button>
      </div>

      <label v-if="rosterAgencies.length>1" class="pct-field pct-agency-filter"><span class="pct-field__label">Agency</span>
        <select class="pct-control" v-model="rosterAgencyId"><option value="all">All agencies</option><option v-for="agency in rosterAgencies" :key="agency.id" :value="String(agency.id)">{{ agency.name }}</option></select>
      </label>
      <label v-if="['all','office','virtual'].includes(activeSection)" class="pct-field pct-agency-filter"><span class="pct-field__label">Service</span>
        <select v-model="rosterServiceFilter" class="pct-control">
          <option value="all">All services</option><option value="counseling">Clinical</option><option value="tutoring">Learning</option>
        </select>
      </label>
      <p v-if="!loading && schoolOverview.some(row=>row.count===null) && activeSection!=='office'" role="alert">School rosters could not load completely. Refresh to retry.</p>
      <p v-if="sessionDatesError" role="alert">{{ sessionDatesError }}</p>
      <p v-if="feedbackError && activeSection!=='school'" role="alert">{{ feedbackError }}</p>
      <CaseloadFeedbackSummary v-if="activeSection!=='school'" :by-client="feedbackByClient" />

      <!-- All Clients -->
      <template v-if="activeSection === 'all' || activeSection === 'virtual'">
        <div v-if="error" class="error">{{ error }}</div>
        <div v-if="officeError" class="error">{{ officeError }}</div>
        <div v-if="!loading && !officeLoading && sortedCombinedClientsList.length === 0 && !officeError" class="muted empty-state">
          No clients assigned to this provider yet.
        </div>
        <div v-else class="office-clients-table-wrap">
          <table class="office-clients-table">
            <thead>
              <tr>
                <th
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('client')"
                  @click="toggleAllColumnSort('client')"
                >
                  Client
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('client') }}</span>
                </th>
                <th
                  v-if="allColumnPrefs.setting"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('setting')"
                  @click="toggleAllColumnSort('setting')"
                >
                  Setting
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('setting') }}</span>
                </th>
                <th
                  v-if="allColumnPrefs.school && hasProgramColumn"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('school')"
                  @click="toggleAllColumnSort('school')"
                >
                  School / program
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('school') }}</span>
                </th>
                <th
                  v-if="rosterAgencies.length>1"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('agency')"
                  @click="toggleAllColumnSort('agency')"
                >
                  Agency
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('agency') }}</span>
                </th>
                <th
                  v-if="allColumnPrefs.insurance"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('insurance')"
                  @click="toggleAllColumnSort('insurance')"
                >
                  Insurance Type
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('insurance') }}</span>
                </th>
                <th
                  v-if="allColumnPrefs.status"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('status')"
                  @click="toggleAllColumnSort('status')"
                >
                  Status
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('status') }}</span>
                </th>
                <th
                  v-if="allColumnPrefs.sessions"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('sessions')"
                  @click="toggleAllColumnSort('sessions')"
                >
                  Sessions (FY)
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('sessions') }}</span>
                </th>
                <th
                  v-if="allColumnPrefs.since"
                  class="pct-sortable"
                  :aria-sort="allAriaSortFor('since')"
                  @click="toggleAllColumnSort('since')"
                >
                  Since
                  <span class="pct-sort-indicator" aria-hidden="true">{{ allSortIndicatorFor('since') }}</span>
                </th>
                <th v-for="column in appointmentColumns" :key="column.key" :aria-sort="allAriaSortFor(column.key)">
                  <button type="button" class="pct-link-btn" @click="toggleAllColumnSort(column.key)">{{ column.label }} {{ allSortIndicatorFor(column.key) }}</button>
                </th>
                <th title="Unread secure messages and filed email / SMS conversations">Messages</th><th class="pct-feedback-cell">Feedback</th><th>Chart</th>
                <th v-if="canEhrPatientImport && sortedCombinedClientsList.some(requiresClientRecordImport)">Chart setup</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="c in sortedCombinedClientsList"
                :key="c.id"
                :class="{ 'is-terminated': isTerminatedClient(c) }"
                :style="c.agencyPrimaryColor ? { '--pct-row-accent': c.agencyPrimaryColor } : null"
              >
                <td>
                  <div class="pct-client-cell">
                    <div class="pct-agency-logos">
                      <template v-for="b in c.agencyBrands" :key="`logo-${c.id}-${b.agencyId}`">
                        <button v-if="linkedChartForAgency(c, b.agencyId)" type="button" class="pct-chart-logo-button"
                          :title="`Open ${b.agencyName || b.name || 'agency'} chart`" :aria-label="`Open ${b.agencyName || b.name || 'agency'} chart`"
                          @click="openClientProfile(linkedChartForAgency(c, b.agencyId))">
                          <ClientAgencyLogo :agency="b" class="pct-agency-logo" />
                        </button>
                        <ClientAgencyLogo v-else :agency="b" class="pct-agency-logo" />
                      </template>
                    </div>
                    <div class="pct-client-charts">
                      <button type="button" class="pct-client-link" :title="officeHoverTitle(c)"
                        @mouseenter="hoverQuickView(c,sortedCombinedClientsList)" @mouseleave="closeQuickViewLater" @focusin="hoverQuickView(c,sortedCombinedClientsList)" @focusout="closeQuickViewLater" @click="openClientProfile(scopedRosterClient(c),sortedCombinedClientsList)">
                        {{ formatOfficeClientLabel(c) }}
                      </button>
                    </div>
                  </div>
                </td>
                <td v-if="allColumnPrefs.setting">{{ c.setting || '—' }}</td>
                <td v-if="allColumnPrefs.school && hasProgramColumn">{{ rosterOrganizationLabel(c) }}</td>
                <td v-if="rosterAgencies.length>1">{{ rosterAgencyLabel(c) }}</td>
                <td v-if="allColumnPrefs.insurance">{{ formatInsuranceTypeLabel(c) }}</td>
                <td v-if="allColumnPrefs.status">{{ officeStatusLabel(c) }}</td>
                <td v-if="allColumnPrefs.sessions"><button type="button" class="pct-link-btn" @click="openQuickView(c,sortedCombinedClientsList)">{{ officeSessionTotal(c) }}</button></td>
                <td v-if="allColumnPrefs.since">{{ formatSinceDate(c.submission_date) }}</td>
                <td v-for="column in appointmentColumns" :key="column.key">{{ appointmentLabel(c,column.key) }}</td>
                <td><button type="button" class="pct-link-btn" @click="openQuickView(c,sortedCombinedClientsList)">{{ unreadLabel(c) }}</button></td><td class="pct-feedback-cell"><ClientFeedbackSummary v-if="hasOfficeRosterContext(c)" :summaries="feedbackByClient[c.id]" :loading="feedbackLoading" :unavailable="!!feedbackError" /></td>
                <td><button v-if="!c.learning_roster_only" type="button" class="pct-link-btn" @click="openClientProfile(c, sortedCombinedClientsList)">Open chart</button>
                  <button v-if="tutoringAssignment(c)" type="button" class="pct-link-btn" @click="bookTutoring(c)">Schedule tutoring</button></td>
                <td v-if="canEhrPatientImport && sortedCombinedClientsList.some(requiresClientRecordImport)">
                  <button
                    v-if="requiresClientRecordImport(c)"
                    type="button"
                    class="pct-link-btn"
                    @click="openBringUpToDate(c)"
                  >
                    Bring up to date
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <!-- School Clients -->
      <template v-else-if="activeSection === 'school'">
        <div v-if="error" class="error">{{ error }}</div>
        <div v-else-if="officeError" class="error">{{ officeError }}</div>
        <p v-if="schoolSelectionUnavailable && !loading" role="alert">
          This school is not available for this provider in the selected agency. Choose another school or switch to the agency for this assignment.
        </p>

        <ClientListGrid ref="schoolGrid"
          v-if="selectedSchoolOrgId && schools.length && !schoolSelectionUnavailable"
          :organization-slug="organizationSlug"
          :organization-id="Number(selectedSchoolOrgId) || null"
          :parent-agency-id="selectedSchoolAgencyId"
          :organization-name="selectedSchoolName"
          :clients-override="schoolClientsForGrid"
          :session-snapshots="sessionSnapshots"
          :filter-agency-id="rosterAgencyId==='all' ? null : Number(rosterAgencyId)"
          roster-scope="provider"
          :roster-provider-user-id="rosterProviderUserId"
          :skill-builders-only="skillBuildersOnlyFilter"
          :client-label-mode="clientLabelMode"
          :psychotherapy-totals-by-client-id="sessionTotalsByClientId"
          :hide-terminated="!showTerminated"
          :show-terminated-toggle="false"
          :show-search="true"
          search-placeholder="Search school clients…"
          edit-mode="inline"
          @preview-client="client => openQuickView(client, schoolPreviewClients)"
          @hover-client="client => hoverQuickView(client, schoolPreviewClients)"
          @leave-client="closeQuickViewLater"
          @edit-client="onSchoolRosterEditClient"
          @update:needsAttentionCount="(count) => emit('update:needsAttentionCount', count)"
        />

        <div
          v-if="schoolBillingTableClients.length && !schoolSelectionUnavailable"
          class="office-clients-table-wrap"
          :style="schools.length ? 'margin-top: 16px;' : ''"
        >

          <table class="office-clients-table">
            <thead>
              <tr>
                <th>Client</th>
                <th v-if="rosterAgencies.length>1">Agency</th>
                <th>Status</th>
                <th>Sessions (FY)</th>
                <th>Since</th><th>Chart</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in schoolBillingTableClients.filter(agencyMatches)" :key="c.id" :class="{ 'is-terminated': isTerminatedClient(c) }">
                <td>
                  <button
                    type="button"
                    class="pct-client-link"
                    :title="officeHoverTitle(c)"
                    @mouseenter="hoverQuickView(c,schoolBillingTableClients)" @mouseleave="closeQuickViewLater" @focusin="hoverQuickView(c,schoolBillingTableClients)" @focusout="closeQuickViewLater" @click="openClientProfile(scopedRosterClient(c),schoolBillingTableClients)"
                  >
                    {{ formatOfficeClientLabel(c) }}
                  </button>
                </td>
                <td v-if="rosterAgencies.length>1">{{ rosterAgencyLabel(c) }}</td>
                <td>{{ officeStatusLabel(c) }}</td>
                <td><button type="button" class="pct-link-btn" @click="openQuickView(c,sortedCombinedClientsList)">{{ officeSessionTotal(c) }}</button></td>
                <td>{{ formatSinceDate(c.submission_date) }}</td><td><button type="button" class="pct-link-btn" @click="openClientProfile(c,schoolBillingTableClients)">Open chart</button></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          v-else-if="!schools.length && !loading && !officeLoading && !schoolBillingTableClients.length"
          class="muted empty-state"
        >
          No in-school clients yet. Clients with Place of Service 03 on a billing import appear here.
        </div>
      </template>

      <!-- Office Clients -->
      <template v-else-if="activeSection === 'office'">
        <div v-if="officeAcceptance" class="pct-acceptance">
          <strong>{{ officeAcceptance.acceptanceLabel }}</strong>
          <span class="muted tiny">
            Declined if posted to Client Exchange within {{ officeAcceptance.windowDays || 30 }} days of assignment.
            <template v-if="officeAcceptance.declinedCount">
              · {{ officeAcceptance.declinedCount }} declined via exchange
            </template>
            <template v-if="officeAcceptance.pendingCount">
              · {{ officeAcceptance.pendingCount }} still in review window
            </template>
          </span>
        </div>
        <div v-if="officeError" class="error">{{ officeError }}</div>
        <div v-if="!officeLoading && visibleOfficeClients.length === 0 && !officeError" class="muted empty-state">
          No office clients in this selection.
        </div>
        <div v-else class="office-clients-table-wrap">
          <table class="office-clients-table">
            <thead>
              <tr>
                <th>Client</th>
                <th v-if="rosterAgencies.length>1"><button type="button" class="pct-link-btn" @click="toggleAllColumnSort('agency')">Agency {{ allSortIndicatorFor('agency') }}</button></th>
                <th>Status</th>
                <th>Sessions (FY)</th>
                <th v-for="column in appointmentColumns" :key="column.key"><button type="button" class="pct-link-btn" @click="toggleAllColumnSort(column.key)">{{ column.label }} {{ allSortIndicatorFor(column.key) }}</button></th>
                <th>Since</th><th title="Unread secure messages and filed email / SMS conversations">Messages</th><th class="pct-feedback-cell">Feedback</th><th>Chart</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in visibleOfficeClients" :key="c.id" :class="{ 'is-terminated': isTerminatedClient(c) }">
                <td>
                  <button
                    type="button"
                    class="pct-client-link"
                    :title="officeHoverTitle(c)"
                    @mouseenter="hoverQuickView(c,visibleOfficeClients)" @mouseleave="closeQuickViewLater" @focusin="hoverQuickView(c,visibleOfficeClients)" @focusout="closeQuickViewLater" @click="openClientProfile(scopedRosterClient(c),visibleOfficeClients)"
                  >
                    {{ formatOfficeClientLabel(c) }}
                  </button>
                  <div v-if="c.linkedCaseloadCharts?.length" class="pct-agency-logos pct-office-chart-links">
                    <button v-for="chart in c.linkedCaseloadCharts" :key="chart.id" type="button" class="pct-chart-logo-button"
                      :title="`Open ${chart.agency_name || chart.agencyName || 'agency'} chart`" :aria-label="`Open ${chart.agency_name || chart.agencyName || 'agency'} chart`" @click="openClientProfile(chart)">
                      <ClientAgencyLogo :agency="chart.agencyBrands?.[0] || { name: chart.agency_name }" class="pct-agency-logo" />
                    </button>
                  </div>
                </td>
                <td v-if="rosterAgencies.length>1">{{ rosterAgencyLabel(c) }}</td>
                <td>{{ officeStatusLabel(c) }}</td>
                <td><button type="button" class="pct-link-btn" @click="openQuickView(c,sortedCombinedClientsList)">{{ officeSessionTotal(c) }}</button></td>
                <td v-for="column in appointmentColumns" :key="column.key">{{ appointmentLabel(c,column.key) }}</td><td>{{ formatSinceDate(c.submission_date) }}</td><td><button type="button" class="pct-link-btn" @click="openQuickView(c,visibleOfficeClients)">{{ unreadLabel(c) }}</button></td><td class="pct-feedback-cell"><ClientFeedbackSummary :summaries="feedbackByClient[c.id]" :loading="feedbackLoading" :unavailable="!!feedbackError" /></td><td><button v-if="!c.learning_roster_only" type="button" class="pct-link-btn" @click="openClientProfile(c,visibleOfficeClients)">Open chart</button>
                  <button v-if="tutoringAssignment(c)" type="button" class="pct-link-btn" @click="bookTutoring(c)">Schedule tutoring</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <!-- New Clients (pending school + pending office) -->
      <template v-else-if="activeSection === 'new'">
        <div v-if="pendingError" class="error">{{ pendingError }}</div>
        <div v-if="officeError" class="error">{{ officeError }}</div>

        <section class="new-block">
          <div class="new-block-head">
            <strong>School client actions</strong>
          </div>
          <ul v-if="pendingSchoolPreviews.length" class="pct-pending-school">
            <li v-for="client in pendingSchoolPreviews" :key="client.id" class="pct-client-cell"
                @mouseenter="hoverQuickView(client,pendingSchoolPreviews)" @mouseleave="closeQuickViewLater"
                @focusin="hoverQuickView(client,pendingSchoolPreviews)" @focusout="closeQuickViewLater">
              <button type="button" class="pct-client-link" @click="openClientProfile(client,pendingSchoolPreviews)">
                {{ formatOfficeClientLabel(client) }}
              </button>
              <span v-if="client.organization_name">{{ client.organization_name }}</span>
            </li>
          </ul>
          <p class="muted tiny">
            Use Action / Next Step on your school roster, or
            <router-link class="pct-inline-link" :to="providerOnboardingTo">
              Open Client Action Needed
            </router-link>
            for fall confirmation and new-client steps.
          </p>
        </section>

        <section class="new-block">
          <div class="new-block-head">
            <strong>Pending office clients</strong>
            <span class="pending-count-badge" :class="{ pulse: pendingOfficeClients.length }">
              {{ pendingOfficeClients.length }}
            </span>
          </div>
          <p class="muted tiny">
            New intakes assigned to you outside school affiliations that are still pending. Mark current after you accept them.
            Posting to Client Exchange within 30 days of assignment counts as not accepting the referral.
            <template v-if="officeAcceptance?.acceptanceLabel">
              Your ratio: {{ officeAcceptance.acceptanceLabel }}.
            </template>
          </p>
          <div v-if="officeLoading" class="muted">Loading…</div>
          <div v-else-if="!pendingOfficeClients.length" class="muted empty-state compact">No pending office clients.</div>
          <div v-else class="office-clients-table-wrap">
            <table class="office-clients-table">
              <thead>
                <tr>
                  <th>Client</th>
                  <th v-if="rosterAgencies.length>1">Agency</th>
                  <th>Preferred</th>
                  <th>Since</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in pendingOfficeClients" :key="c.id">
                  <td class="pct-client-cell" @mouseenter="hoverQuickView(c,pendingOfficeClients)"
                      @mouseleave="closeQuickViewLater" @focusin="hoverQuickView(c,pendingOfficeClients)" @focusout="closeQuickViewLater">
                    <button
                      type="button"
                      class="pct-client-link"
                      :title="officeHoverTitle(c)"
                      @click="openClientProfile(c, pendingOfficeClients)"
                    >
                      {{ formatOfficeClientLabel(c) }}
                    </button>
                  </td>
                  <td v-if="rosterAgencies.length>1">{{ rosterAgencyLabel(c) }}</td>
                  <td>{{ formatPreferred(c) }}</td>
                  <td>{{ c.submission_date || '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>
    </template>

    <ClientFollowUpTask ref="followUpTask" :agency-id="followUpAgencyId" />
    <section v-if="tutoringBooking" ref="tutoringPanel" class="pct-tutoring-panel" aria-label="Schedule tutoring">
      <button type="button" class="pct-btn pct-btn--ghost" @click="tutoringBooking = null">Close scheduling</button>
      <TutoringBookingCalendar :key="`${tutoringBooking.agency_id}:${tutoringBooking.id}`" :user-id="currentUserId"
        :agency-id="tutoringBooking.agency_id" :booking-client-id="tutoringBooking.id" booking-service="tutoring"
        :mode="currentUserId===Number(authStore.user?.id)?'self':'admin'" compact-page-chrome :show-company-events-calendar-button="false" />
    </section>
    <ClientQuickView v-if="quickClient" :key="`quick-${quickClient.agency_id}-${quickClient.id}`" :client="quickClient"
      :label="formatOfficeClientLabel(quickClient)" :label-mode="clientLabelMode" :status="officeStatusLabel(quickClient)" :school="isSchoolSettingClient(quickClient)"
      :snapshot="sessionSnapshots[sessionSnapshotKey(quickClient)]" @close="closeQuickView"
      @follow-up="openFollowUp" @fiscal-sessions="onFiscalSessions" @open-chart="openQuickChart" @school-workspace="openSchoolWorkspace" @keep-open="keepQuickView" @leave="closeQuickViewLater" />
    <Teleport to="body">
      <div v-if="profileLoading" class="pct-profile-loading-overlay" role="status" aria-live="polite">
        <div class="pct-profile-loading-card muted">Loading client…</div>
      </div>
      <div v-if="profileClient" class="pct-client-detail-lift">
        <ClientDetailPanel
          :key="`pct-client-${profileClient.id}`"
          :client="profileClient"
          :client-label-mode="clientLabelMode"
          :initial-tab="profileInitialTab"
          :overview-snapshot="sessionSnapshots[sessionSnapshotKey(profileClient)]"
          :school-organization-id="profileClient.organization_id"
          return-label="Back to My Clients"
          :current-client-index="profileClientIndex"
          :navigation-count="profileNavClients.length"
          @close="closeClientProfile"
          @updated="onClientProfileUpdated"
          @navigate="onProfileNavigate"
        />
      </div>
    </Teleport>

    <EhrPatientListImportModal
      :open="showEhrPatientListModal"
      :provider-user-id="currentUserId"
      :provider-label="subjectUserName"
      :agency-id="agencyId"
      @close="showEhrPatientListModal = false"
      @imported="onEhrPatientListImported"
    />
    <NewReferralModal v-if="showNewReferral && agencyId" :agency-id="agencyId" @close="showNewReferral = false" @posted="showNewReferral = false; load()" />
    <ClientEhrBringUpToDatePanel
      :open="!!bringUpClient"
      :client-id="bringUpClient?.id || 0"
      :agency-id="agencyId || bringUpClient?.agency_id || 0"
      :client-label="bringUpClientLabel"
      @close="bringUpClient = null"
      @done="onBringUpDone"
    />
  </div>
</template>

<script setup>
import ProviderEnrollmentWaitlist from '../provider/ProviderEnrollmentWaitlist.vue';
import { isSchoolCareBridgeOnly } from '../../utils/schoolCareBridgeTenant.js';
import ClientCheckinSubmissions from '../kiosk/ClientCheckinSubmissions.vue';
import PostClientToExchangeButton from '../clientExchange/PostClientToExchangeButton.vue';
import { nextTick, computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue';
import { openEmailComposer } from '../../utils/emailComposerWindow';
import { useRoute, useRouter } from 'vue-router';
import { useAgencyStore } from '../../store/agency';
import { useAuthStore } from '../../store/auth';
import api from '../../services/api';
import { requiresClientRecordImport } from '../../utils/clientRecordImport.js';
import ClientListGrid from '../school/ClientListGrid.vue';
import ClientFeedbackSummary from '../kiosk/ClientFeedbackSummary.vue';
import CaseloadFeedbackSummary from '../kiosk/CaseloadFeedbackSummary.vue';
import { useClientFeedbackSummaries } from '../../composables/useClientFeedbackSummaries.js';
import ClientQuickView from './ClientQuickView.vue';
import ClientFollowUpTask from '../clients/ClientFollowUpTask.vue';
import {useDirectoryQuickView} from '../../composables/useDirectoryQuickView.js';
import {useClientSessionSnapshots,sessionSnapshotKey,sessionDateLabel} from '../../composables/useClientSessionSnapshots.js';
import ClientDetailPanel from '../admin/ClientDetailPanel.vue';
import ReferralDirectoryPanel from '../referralDirectory/ReferralDirectoryPanel.vue';
import ClientExchangePanel from '../clientExchange/ClientExchangePanel.vue';
import EhrPatientListImportModal from '../admin/EhrPatientListImportModal.vue';
import NewReferralModal from '../clientExchange/NewReferralModal.vue';
import ClientEhrBringUpToDatePanel from '../admin/clientChart/ClientEhrBringUpToDatePanel.vue';
import ClientAgencyLogo from '../clients/ClientAgencyLogo.vue';
import { resolveMembershipLogoUrl } from '../../utils/peerTenantBrand';
import { hasOfficeService, hasSchoolRosterContext, rosterOrganizationLabel, rosterStatusLabel, rosterClientServices, serviceRosterSetting } from '../../utils/clientRosterContext.js';
const TutoringBookingCalendar = defineAsyncComponent(() => import('../schedule/ScheduleAvailabilityGrid.vue'));

const props = defineProps({
  /** school | office | new | exchange | referrals */
  initialSection: { type: String, default: '' },
  /** Profile tab: load caseload for this user instead of signed-in user */
  subjectUserId: { type: Number, default: null },
  subjectAgencyId: { type: Number, default: null },
  /** Display name for the profile provider (patient-list paste copy) */
  subjectUserName: { type: String, default: '' },
  /** Profile embed: only In School + In Office (no exchange/referrals/new) */
  profileEmbed: { type: Boolean, default: false },
});

const emit = defineEmits(['update:needsAttentionCount', 'update:pendingClientsCount']);

const route = useRoute();
const showNewReferral = ref(false);
const router = useRouter();
const agencyStore = useAgencyStore();
const authStore = useAuthStore();

const VALID_SECTIONS = new Set(['all', 'school', 'office', 'new', 'exchange', 'referrals', 'checkins','waitlist']);

function normalizeSection(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'caseload' || s === 'all-clients' || s === 'all clients') return 'all';
  if (s === 'in-school' || s === 'school-clients') return 'school';
  if (s === 'in-office' || s === 'office-clients') return 'office';
  if (s === 'virtual') return 'virtual';
  if (s === 'new-clients' || s === 'pending') return 'new';
  if (s === 'client-exchange') return 'exchange';
  if (VALID_SECTIONS.has(s)) return s;
  return 'all';
}

const activeSection = ref(
  normalizeSection(
    props.initialSection ||
      route.query.clients ||
      route.query.clientsSection ||
      'all'
  )
);

const organizationSlug = computed(() => String(route.params.organizationSlug || '').trim());
const providerOnboardingTo = computed(() => {
  if (organizationSlug.value) {
    return { path: `/${organizationSlug.value}/provider/client-onboarding` };
  }
  return { path: '/provider/client-onboarding' };
});
const agencyId = computed(() => {
  if (props.subjectAgencyId) return Number(props.subjectAgencyId);
  const a = agencyStore.currentAgency?.value || agencyStore.currentAgency;
  return a?.id || null;
});

/** Membership agencies for cross-tenant caseload (exclude nested schools/programs when possible). */
const serverMemberships=ref(null);
let rosterLoadVersion=0;
const membershipAgencies = computed(() => {
  const raw = serverMemberships.value || (Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : []);
  const list = serverMemberships.value !== null || raw.length
    ? raw
    : (Array.isArray(agencyStore.agencies) ? agencyStore.agencies : []);
  return (list || [])
    .map((a) => {
      const id = Number(a?.id || 0);
      if (!id) return null;
      const type = String(a?.organization_type || a?.organizationType || 'agency').toLowerCase();
      if (['school','program'].includes(type)||[false,0,'0'].includes(a.is_active)||Number(a.is_archived)===1) return null;
      return a;
    })
    .filter(Boolean);
});

const caseloadAgencies=computed(()=>props.subjectAgencyId?[membershipAgencies.value.find(a=>Number(a.id)===Number(props.subjectAgencyId))||{id:Number(props.subjectAgencyId)}]:membershipAgencies.value.length?membershipAgencies.value:agencyId.value?[{id:Number(agencyId.value)}]:[]);
const officeWaitlistAgencyIds = computed(() => {
  if (serverMemberships.value === null) return [];
  return membershipAgencies.value
    .filter(agency => Number(agency.is_direct_membership) === 1 && !isSchoolCareBridgeOnly(agency))
    .map(agency => Number(agency.id));
});
const exchangeAgencyIds = computed(() => caseloadAgencies.value
  .filter(agency => !isSchoolCareBridgeOnly(agency)).map(agency => Number(agency.id)));

function parseAgencyPrimary(agency) {
  try {
    const raw = agency?.color_palette || agency?.colorPalette || agency?.primary_color || '';
    if (typeof raw === 'string' && raw.startsWith('#')) return raw;
    const p = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});
    const c = String(p.primary || p.primaryColor || '').trim();
    if (/^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
  } catch {
    /* ignore */
  }
  return '#2d6a4f';
}

function agencyLogoUrl(agency) {
  return resolveMembershipLogoUrl(agency) || '';
}

function agencyBrandMeta(agencyIdVal) {
  const id = Number(agencyIdVal || 0);
  const hit = (membershipAgencies.value || []).find((a) => Number(a.id) === id)
    || (Number(agencyStore.currentAgency?.id) === id ? agencyStore.currentAgency : null);
  if (!hit) return { agencyId: id, agencyName: '', primaryColor: '#2d6a4f', logoUrl: '' };
  return {
    ...hit,
    agencyId: id,
    agencyName: String(hit.name || '').trim(),
    primaryColor: parseAgencyPrimary(hit),
    logoUrl: agencyLogoUrl(hit)
  };
}

function decorateClientAgency(row, agencyIdVal) {
  const brand = agencyBrandMeta(agencyIdVal || row?.agency_id);
  if (!brand.agencyName) brand.agencyName = row?.agency_name || '';
  const existing = Array.isArray(row?.agencyBrands) ? row.agencyBrands : [];
  const brands = [...existing];
  if (brand.agencyId && !brands.some((b) => Number(b.agencyId) === brand.agencyId)) {
    brands.push(brand);
  }
  return {
    ...row,
    agency_id: Number(agencyIdVal || row?.agency_id || 0) || row?.agency_id,
    agencyBrands: brands,
    agencyPrimaryColor: brands[0]?.primaryColor || brand.primaryColor,
    agencyLogoUrl: brands[0]?.logoUrl || brand.logoUrl,
    agencyName: brands.map((b) => b.agencyName).filter(Boolean).join(' · ') || brand.agencyName
  };
}

const schools = ref([]);
const schoolAffiliatedClientIds = ref(new Set());
const selectedSchoolOrgId = ref(null);
const selectedFiscalYearStart = ref('');
const clientLabelMode = ref('initials');
const officeClients = computed(() => assignedProviderClients.value.filter(isPosOfficeClient));
const assignedProviderClients = ref([]);
const billingPosByClientId = ref({});
const officeLoading = ref(false);
const officeError = ref('');
const officeAcceptance = ref(null);

const isAllSchools = computed(() => selectedSchoolOrgId.value === 'all');
const selectedSchoolAgencyId = computed(() => isAllSchools.value ? null : Number(schools.value.find(school => Number(school.schoolOrganizationId) === Number(selectedSchoolOrgId.value))?.caseloadAgencyId || agencyId.value) || null);
const schoolSelectionUnavailable = computed(() => !!route.query.schoolId
  && !schools.value.some(school => Number(school.schoolOrganizationId) === Number(route.query.schoolId)));

const selectedSchoolName = computed(() => {
  const id = selectedSchoolOrgId.value;
  if (!id || id === 'all') return '';
  const s = (schools.value || []).find((x) => Number(x.schoolOrganizationId) === Number(id));
  return s?.name || '';
});
const loading = ref(false);
const allClients = ref([]);
const schoolRosters = ref({});
const skillBuildersOnlyFilter = ref(false);
const error = ref('');
const sessionTotalsByClientId = ref(null);
const showTerminated = ref(false);
const pendingClients = ref([]);
const pendingError = ref('');
const MIN_PENDING_DATE = '2026-02-01';
const terminatedOfficeExtras = ref([]);
const profileClient = ref(null);
const profileLoading = ref(false);
const profileNavClients = ref([]);

const profileClientIndex = computed(() => {
  const id = Number(profileClient.value?.id || 0);
  if (!id) return -1;
  return profileNavClients.value.findIndex((c) => Number(c?.id) === id);
});

const currentUserId = computed(() => {
  const subject = Number(props.subjectUserId || 0);
  if (subject > 0) return subject;
  return Number(authStore.user?.id || 0) || null;
});

const actorRole = computed(() => String(authStore.user?.role || '').toLowerCase());
const canCreateDocumentTestCharts=computed(()=>!props.profileEmbed&&Number(agencyId.value)===450&&
  Number(currentUserId.value)===Number(authStore.user?.id)&&['provider','provider_plus','supervisor','intern','intern_plus'].includes(actorRole.value));
const creatingDocumentTestCharts=ref(false),documentTestNotice=ref(''),documentTestError=ref('');
async function createDocumentTestCharts(){
  if(!canCreateDocumentTestCharts.value||creatingDocumentTestCharts.value)return;
  creatingDocumentTestCharts.value=true;documentTestNotice.value='';documentTestError.value='';
  try{
    const {data}=await api.post('/clinical-document-requests/qa-fixtures',{});
    documentTestNotice.value=(data.charts||[]).map(chart=>chart.name).join(', ')+' are assigned to you. Sample emails go to testing@itsco.health.';
    await loadOfficeClients();
  }catch(e){documentTestError.value=e.response?.data?.error?.message||'The test clients could not be prepared.';}
  finally{creatingDocumentTestCharts.value=false;}
}
const canEhrPatientImport = computed(
  () =>
    props.profileEmbed === true &&
    (actorRole.value === 'admin' || actorRole.value === 'super_admin') &&
    Number(currentUserId.value || 0) > 0
);

const showEhrPatientListModal = ref(false);
const bringUpClient = ref(null);
const bringUpClientLabel = computed(() => {
  const c = bringUpClient.value;
  if (!c) return '';
  return String(c.full_name || c.fullName || c.initials || `Client ${c.id}` || '').trim();
});

function openBringUpToDate(client) {
  if (!client?.id || !requiresClientRecordImport(client)) return;
  bringUpClient.value = client;
}

async function onEhrPatientListImported() {
  await refreshCurrentScope();
}

function onBringUpDone() {
  bringUpClient.value = null;
}

const rosterProviderUserId = computed(() => {
  const uid = Number(currentUserId.value || 0);
  const me = Number(authStore.user?.id || 0);
  if (!uid) return null;
  if (props.profileEmbed || (me && uid !== me)) return uid;
  return null;
});

const showSkillBuildersRosterToggle = computed(() => {
  const u = authStore.user;
  return u?.skill_builder_eligible === true || u?.skill_builder_eligible === 1 || u?.skill_builder_eligible === '1';
});

const pendingClientsFiltered = computed(() => {
  const selected = selectedSchoolOrgId.value;
  const base = Array.isArray(pendingClients.value) ? pendingClients.value : [];
  const rows =
    !selected || selected === 'all'
      ? base
      : base.filter((r) => Number(r?.organization_id || 0) === Number(selected || 0));
  return rows.slice().sort((a, b) => Number(b?.tracking_days || 0) - Number(a?.tracking_days || 0));
});

const isPendingStatus = (status) => {
  const s = String(status || '').toLowerCase();
  return s === 'pending' || s === 'packet' || s === 'prospective' || s === 'waitlist' || s === 'screener';
};

function collapseLinkedCaseloadRows(rows) {
  const groups = new Map();
  for (const chart of rows) {
    const key = chart.caseload_identity || `chart:${chart.id}`;
    const first = groups.get(key);
    if (!first) {
      groups.set(key, { ...chart, linkedCaseloadCharts: [] });
      continue;
    }
    if (first.setting && chart.setting && first.setting !== chart.setting) {
      first.setting = 'In School & Office';
    }
    for (const field of ['schoolName', 'agency_name']) {
      const values = [first[field], chart[field]].flatMap(value => String(value || '').split(' · '));
      first[field] = [...new Set(values.filter(value => value && value !== '—'))].join(' · ') || first[field];
    }
    first.linkedCaseloadCharts.push(chart);
    first.agencyBrands = [...new Map([...first.agencyBrands || [], ...chart.agencyBrands || []]
      .map(brand => [brand.agencyId, brand])).values()];
  }
  return [...groups.values()];
}

function linkedChartForAgency(client, agencyId) {
  return client.linkedCaseloadCharts?.find(chart => Number(chart.agency_id) === Number(agencyId));
}

const isTerminatedClient = (c) =>
  String(c?.client_status_key || c?.status || '').toLowerCase() === 'terminated';

const useOwnCaseload = computed(() => !rosterProviderUserId.value && !props.subjectAgencyId);

const mergedAssignedClients = computed(() => {
  const byId = new Map();
  for (const c of assignedProviderClients.value || []) {
    byId.set(Number(c.id), useOwnCaseload.value ? decorateClientAgency(c, c.agency_id) : c);
  }
  if (showTerminated.value) {
    for (const c of terminatedOfficeExtras.value || []) {
      if (!byId.has(Number(c.id))) byId.set(Number(c.id), c);
    }
  }
  return Array.from(byId.values());
});

const mergedOfficeClients = computed(() => mergedAssignedClients);

const clientPosFlags = (clientId) => {
  const key = String(clientId || '');
  return billingPosByClientId.value[key] || billingPosByClientId.value[Number(clientId)] || {};
};

const isOnSchoolRoster = (clientId) => schoolAffiliatedClientIds.value?.has?.(Number(clientId));

const isPosSchoolClient = (c) => !!clientPosFlags(c?.id).seenAtSchool;

/** True when the client record itself is school-affiliated (independent of my-roster sync). */
const hasSchoolOrganizationOnRecord = hasSchoolRosterContext;

const isSchoolSettingClient = (c) =>
  isOnSchoolRoster(c?.id) || isPosSchoolClient(c) || hasSchoolOrganizationOnRecord(c);

const isPosOfficeClient = (c) => {
  const flags = clientPosFlags(c?.id);
  const settings = rosterClientServices(c).map(serviceRosterSetting);
  if (settings.length && settings.every(setting => setting === 'Virtual')) return false;
  if (flags.seenAtOffice || hasOfficeService(c)) return true;
  if (flags.seenAtSchool) return false;
  // Do not default school-affiliated clients to office when my-roster is empty/out of sync.
  if (isSchoolSettingClient(c)) return false;
  return true;
};

const filterActiveAssignedClients = (rows) =>
  (rows || []).filter((c) => {
    // Assigned clients remain visible while enrollment review is pending.
    if (!showTerminated.value && isTerminatedClient(c)) return false;
    return true;
  });

const currentSchoolBillingClients = computed(() =>
  filterActiveAssignedClients(mergedAssignedClients.value).filter((c) => isSchoolSettingClient(c))
);

const schoolBillingTableClients = computed(() =>
  currentSchoolBillingClients.value.filter((c) => !isOnSchoolRoster(c?.id) || !schools.value.length)
);

const officeChartRows = computed(() =>
  filterActiveAssignedClients(mergedAssignedClients.value).filter((c) => isPosOfficeClient(c))
);
const currentOfficeClients = computed(() => collapseLinkedCaseloadRows(officeChartRows.value));

const combinedClientsList = computed(() => {
  const byId = new Map();

  for (const c of currentSchoolBillingClients.value || []) {
    const id = Number(c?.id);
    if (!id) continue;
    const flags = clientPosFlags(id);
    byId.set(id, {
      ...c,
      setting: flags.seenAtOffice ? 'In School & Office' : 'In School',
      schoolName: c.organization_name || '—',
    });
  }

  for (const c of officeChartRows.value) {
    const id = Number(c?.id);
    if (!id) continue;
    const existing = byId.get(id);
    if (existing) {
      existing.setting = 'In School & Office';
      continue;
    }
    byId.set(id, {
      ...c,
      setting: 'In Office',
      schoolName: c.organization_name || '—',
    });
  }

  // School roster clients from loadAllRosters() — merge by id so All Clients includes them
  for (const c of filterActiveAssignedClients(allClients.value) || []) {
    const id = Number(c?.id);
    if (!id) continue;
    const existing = byId.get(id);
    if (existing) {
      if (!existing.schoolName || existing.schoolName === '—') {
        existing.schoolName = c.organization_name || existing.schoolName;
      }
      if (existing.setting === 'In Office') existing.setting = 'In School & Office';
      continue;
    }
    const flags = clientPosFlags(id);
    byId.set(id, {
      ...c,
      setting: flags.seenAtOffice ? 'In School & Office' : 'In School',
      schoolName: c.organization_name || '—',
    });
  }

  // Include assignments whose default is virtual and has no office billing history.
  for (const c of filterActiveAssignedClients(mergedAssignedClients.value)) {
    if (!byId.has(Number(c.id)) && rosterClientServices(c).some(service => serviceRosterSetting(service) === 'Virtual')) byId.set(Number(c.id), { ...c, setting: 'Virtual', schoolName: '—' });
  }
  return collapseLinkedCaseloadRows([...byId.values()]).map(client => {
    const settings = [...new Set(rosterClientServices(client).map(serviceRosterSetting))];
    return settings.includes('Virtual') ? { ...client, setting: settings.join(' & ') } : client;
  });
});

const hasProgramColumn = computed(() => combinedClientsList.value.some(client => rosterOrganizationLabel(client) !== '—'));

const ALL_CLIENT_OPTIONAL_COLUMNS = [
  { key: 'setting', label: 'Setting' },
  { key: 'school', label: 'School / program' },
  { key: 'insurance', label: 'Insurance Type' },
  { key: 'status', label: 'Status' },
  { key: 'sessions', label: 'Sessions (FY)' },
  { key: 'since', label: 'Since' },
];

const allColumnsOpen = ref(false);
const allColumnPrefs = ref({
  setting: true,
  school: true,
  type: true,
  insurance: true,
  status: true,
  sessions: false,
  since: false,
});
const allSortBy = ref('client');
const allSortDir = ref('asc');

const allColumnsStorageKey = computed(
  () => `provider_all_clients_columns_v1_${authStore.user?.id || 'anon'}`
);

function loadAllColumnPrefs() {
  try {
    const raw = window.localStorage.getItem(allColumnsStorageKey.value);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      allColumnPrefs.value = { ...allColumnPrefs.value, ...parsed };
    }
  } catch {
    /* ignore */
  }
}

watch(
  allColumnPrefs,
  (v) => {
    try {
      window.localStorage.setItem(allColumnsStorageKey.value, JSON.stringify(v));
    } catch {
      /* ignore */
    }
  },
  { deep: true }
);

function allAriaSortFor(field) {
  if (allSortBy.value !== field) return 'none';
  return allSortDir.value === 'asc' ? 'ascending' : 'descending';
}

function allSortIndicatorFor(field) {
  if (allSortBy.value !== field) return '↕';
  return allSortDir.value === 'asc' ? '▲' : '▼';
}

function toggleAllColumnSort(field) {
  if (allSortBy.value === field) {
    allSortDir.value = allSortDir.value === 'asc' ? 'desc' : 'asc';
    return;
  }
  allSortBy.value = field;
  allSortDir.value = field === 'sessions' || field === 'since' ? 'desc' : 'asc';
}

function allClientSortValue(c, field) {
  if (field === 'client') return formatOfficeClientLabel(c);
  if (field === 'setting') return String(c?.setting || '');
  if (field === 'school') return rosterOrganizationLabel(c);
  if (field === 'agency') return rosterAgencyLabel(c);
  if (['nextAt','lastAt','lastCompletedAt'].includes(field)) return new Date(sessionSnapshots.value[sessionSnapshotKey(c)]?.[field] || 0).getTime();
  if (field === 'insurance') return formatInsuranceTypeLabel(c);
  if (field === 'status') return officeStatusLabel(c);
  if (field === 'sessions') {
    return fiscalSnapshots.value[sessionSnapshotKey(scopedRosterClient(c))]?.total ?? -1;
  }
  if (field === 'since') {
    const d = c?.submission_date ? new Date(c.submission_date).getTime() : 0;
    return Number.isFinite(d) ? d : 0;
  }
  return '';
}

const followUpTask=ref(null),followUpAgencyId=ref(null);
async function openFollowUp(client){followUpAgencyId.value=Number(client.agency_id);closeQuickView();await nextTick();followUpTask.value?.open?.(client);}
const fiscalSnapshots=ref({});
function onFiscalSessions({clientId,agencyId,totals}){fiscalSnapshots.value={...fiscalSnapshots.value,[`${agencyId}:${clientId}`]:totals};}
const rosterAgencyId=ref('all'),profileInitialTab=ref(''),schoolGrid=ref(null);
const rosterServiceFilter = ref('all'), tutoringPanel = ref(null), tutoringBooking = ref(null);
const scopedServices = client => rosterClientServices(client, rosterAgencyId.value === 'all' ? null : rosterAgencyId.value);
const matchesService = client => rosterServiceFilter.value === 'all'
  || scopedServices(client).some(service => service.service_kind === rosterServiceFilter.value);
const matchesServiceSetting = (client, setting) => scopedServices(client).some(service =>
  serviceRosterSetting(service) === setting && (rosterServiceFilter.value === 'all' || service.service_kind === rosterServiceFilter.value));
const tutoringAssignment = client => scopedServices(client).find(service => service.service_kind === 'tutoring');
async function bookTutoring(client) {
  const service = tutoringAssignment(client);
  if (!service) return;
  tutoringBooking.value = { ...client, id: Number(service.clientId), agency_id: Number(service.agency_id) };
  await nextTick();
  tutoringPanel.value?.scrollIntoView?.({ block: 'start' });
}
const {selectedUser:quickClient,scheduleOpen:scheduleQuickView,keepOpen:keepQuickView,scheduleClose:closeQuickViewLater,close:closeQuickView}=useDirectoryQuickView({outsideSelector:'.client-quick-view,.pct-client-cell,.school-client-preview',key:c=>`${c.agency_id}:${c.id}`});
function hoverQuickView(client,navList){if(Array.isArray(navList))profileNavClients.value=navList;scheduleQuickView(scopedRosterClient(client));}
const rosterAgencies=computed(()=>{
  const agencies=new Map();
  for(const client of combinedClientsList.value.flatMap(c=>[c,...(c.linkedCaseloadCharts||[])])){
    if(client.agency_id) agencies.set(Number(client.agency_id),{id:Number(client.agency_id),name:client.agency_name || client.agencyName || `Agency #${client.agency_id}`});
    for (const service of rosterClientServices(client)) if (service.agency_name) agencies.set(Number(service.agency_id), { id: Number(service.agency_id), name: service.agency_name });
  }
  return [...agencies.values()].sort((a,b)=>a.name.localeCompare(b.name));
});
const rosterAgencyLabel=c=>[...new Set([c,...(c.linkedCaseloadCharts||[])].map(row=>row.agency_name||row.agencyName).filter(Boolean))].join(' · ') || '—';
const scopedRosterClient=c=>rosterAgencyId.value==='all'?c:([c,...(c.linkedCaseloadCharts||[])].find(row=>Number(row.agency_id)===Number(rosterAgencyId.value)) || c);
const agencyMatches=c=>rosterAgencyId.value==='all' || [c,...(c.linkedCaseloadCharts||[])].some(row=>Number(row.agency_id)===Number(rosterAgencyId.value)) || scopedServices(c).length > 0;
const hasOfficeRosterContext=c=>officeChartRows.value.some(row=>Number(row.id)===Number(c.id) || (c.linkedCaseloadCharts||[]).some(chart=>Number(chart.id)===Number(row.id)));
const feedbackClients=computed(()=>combinedClientsList.value.filter(hasOfficeRosterContext));
const {snapshots:sessionSnapshots,error:sessionDatesError,refresh:refreshSessionSnapshots}=useClientSessionSnapshots(combinedClientsList);
const unreadLabel=c=>{const s=sessionSnapshots.value[sessionSnapshotKey(c)];return s?.messagesLoading ? 'Loading…' : !s || s.messagesUnavailable ? 'Unavailable' : ((s.unreadFamilyMessages||0)+(s.unreadCorrespondence||0)) ? `${(s.unreadFamilyMessages||0)+(s.unreadCorrespondence||0)} unread${s.correspondenceUnavailable?' +':''}` : s.correspondenceUnavailable?'Not fully checked':'—';};
const appointmentColumns=[{key:'nextAt',label:'Next appointment'},{key:'lastAt',label:'Last scheduled'},{key:'lastCompletedAt',label:'Last completed'}];
const appointmentLabel=(client,key)=>{
  const value=sessionSnapshots.value[sessionSnapshotKey(client)];
  return value?.loading ? 'Loading…' : value?.unavailable ? 'Unavailable' : sessionDateLabel(value?.[key]);
};
const visibleOfficeClients=computed(()=>{
  const field=allSortBy.value,dir=allSortDir.value==='desc'?-1:1;
  return currentOfficeClients.value.filter(agencyMatches).filter(client => rosterServiceFilter.value === 'all' || matchesServiceSetting(client, 'In Office')).map(scopedRosterClient).sort((a,b)=>{
    const av=allClientSortValue(a,field),bv=allClientSortValue(b,field);
    const cmp=typeof av==='number' && typeof bv==='number' ? av-bv : String(av).localeCompare(String(bv),undefined,{sensitivity:'base'});
    return cmp*dir || formatOfficeClientLabel(a).localeCompare(formatOfficeClientLabel(b));
  });
});
function openQuickView(client,navList){quickClient.value=rosterAgencyId.value==='all' ? client : ([client,...(client.linkedCaseloadCharts||[])].find(row=>Number(row.agency_id)===Number(rosterAgencyId.value)) || client);profileInitialTab.value='';if(Array.isArray(navList))profileNavClients.value=navList;}
function openQuickChart(client,tab=''){quickClient.value=null;openClientProfile(client,null,tab);}
function openSchoolWorkspace(client){quickClient.value=null;setSection('school');selectedSchoolOrgId.value=Number(client.organization_id)||'all';nextTick(()=>schoolGrid.value?.openOverview(client));}
watch(rosterAgencyId,()=>{quickClient.value=null;});
const { byClient: feedbackByClient, loading: feedbackLoading, error: feedbackError, refresh: refreshFeedback } = useClientFeedbackSummaries(feedbackClients, currentUserId);

const sortedCombinedClientsList = computed(() => {
  const field = allSortBy.value;
  const dir = allSortDir.value === 'desc' ? -1 : 1;
  const rows = (combinedClientsList.value || []).filter(agencyMatches).filter(matchesService)
    .filter(client => activeSection.value !== 'virtual' || matchesServiceSetting(client, 'Virtual'))
    .map(scopedRosterClient);
  rows.sort((a, b) => {
    const av = allClientSortValue(a, field);
    const bv = allClientSortValue(b, field);
    if (typeof av === 'number' && typeof bv === 'number') {
      if (av === bv) return formatOfficeClientLabel(a).localeCompare(formatOfficeClientLabel(b));
      return (av - bv) * dir;
    }
    const cmp = String(av).localeCompare(String(bv), undefined, { sensitivity: 'base' });
    if (cmp !== 0) return cmp * dir;
    return formatOfficeClientLabel(a).localeCompare(formatOfficeClientLabel(b));
  });
  return rows;
});

const schoolClientsForGrid = computed(() => {
  if (isAllSchools.value) return allClients.value.filter(agencyMatches);
  return null;
});

const schoolPreviewClients = computed(() => allClients.value.filter(client =>
  agencyMatches(client) && (isAllSchools.value || Number(client.organization_id) === Number(selectedSchoolOrgId.value))
));
const pendingSchoolPreviews = computed(() => {
  const pendingIds = new Set(pendingClientsFiltered.value.map(client => Number(client.id)));
  return schoolPreviewClients.value.filter(client => pendingIds.has(Number(client.id)));
});

const officeStatusLabel = (c) => rosterStatusLabel(c, { school: isSchoolSettingClient(c) });

const officeSessionTotal = (c) => {
  const value=fiscalSnapshots.value[sessionSnapshotKey(scopedRosterClient(c))];
  return value ? `${value.total}${value.unavailable || value.imported?'*':''}` : 'View count';
};

const pendingOfficeClients = computed(() =>
  (officeClients.value || []).filter((c) => isPendingStatus(c.status))
);

const newClientsCount = computed(
  () => pendingClientsFiltered.value.length + pendingOfficeClients.value.length
);

const exchangeCounts=ref({matches:null,requestable:null}),checkinCount=ref(null),waitlistCount=ref(null);
let countGeneration=0,checkinGeneration=0;
function sectionBadgeLabel(section){return [section.label,Number(section.leftBadge)>0?`${section.leftBadge} matches`:'',Number(section.badge)>0?`${section.badge} ${section.badgeTitle||'clients'}`:''].filter(Boolean).join(', ');}
async function loadCheckinCount(){if(props.profileEmbed)return;const own=++checkinGeneration;try{const {data}=await api.get('/kiosk/client-checkins/counts',{skipGlobalLoading:true});if(own===checkinGeneration)checkinCount.value=Number(data.unassigned)||0;}catch{if(own===checkinGeneration)checkinCount.value=null;}}
async function loadNavigationCounts(){if(props.profileEmbed)return;const own=++countGeneration,ids=exchangeAgencyIds.value;void loadCheckinCount();const results=await Promise.allSettled(ids.map(agencyId=>api.get('/client-exchange/counts',{params:{agencyId},skipGlobalLoading:true,headers:{'X-Agency-Id':String(agencyId)}})));if(own!==countGeneration)return;const ok=results.filter(r=>r.status==='fulfilled');exchangeCounts.value=ok.length?{matches:ok.reduce((sum,r)=>sum+(Number(r.value.data?.matches)||0),0),requestable:ok.reduce((sum,r)=>sum+(Number(r.value.data?.requestable)||0),0)}:{matches:null,requestable:null};}
function acceptExchangeCounts(data){const ids=exchangeAgencyIds.value.map(Number).sort().join(',');if(data.complete&&(data.agencyIds||[]).map(Number).sort().join(',')===ids)exchangeCounts.value={matches:data.matches,requestable:data.requestable};}
const sectionIcons = {
  waitlist:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',

  all: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  school: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  office: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22V12h6v10"/><path d="M8 6h.01M16 6h.01M12 6h.01M8 10h.01M16 10h.01M12 10h.01"/></svg>',
  new: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>',
  exchange: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  referrals: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><line x1="8" y1="7" x2="16" y2="7"/><line x1="8" y1="11" x2="14" y2="11"/></svg>',
};

const schoolOverview = computed(() => (schools.value || []).map(school => {
  const id = Number(school.schoolOrganizationId);
  const rows = schoolRosters.value[id];
  return { id, name: school.name, count: Array.isArray(rows)
    ? new Set(rows.filter(client => showTerminated.value || !isTerminatedClient(client)).map(client => client.id)).size : null };
}));


const primarySections = computed(() => {
  const schoolCount = new Set([
    ...(currentSchoolBillingClients.value || []).map((c) => Number(c?.id)).filter(Boolean),
    ...(filterActiveAssignedClients(allClients.value) || []).map((c) => Number(c?.id)).filter(Boolean)
  ]).size;
  return [
    { id: 'all', label: 'All Clients', iconKey: 'all', badge: combinedClientsList.value.length },
    { id: 'school', label: 'School Clients', iconKey: 'school', badge: schoolCount },
    { id: 'office', label: 'Office Clients', iconKey: 'office', badge: currentOfficeClients.value.length || 0 },
    { id: 'virtual', label: 'Virtual Clients', iconKey: 'office', badge: combinedClientsList.value.filter(c => rosterClientServices(c).some(s => serviceRosterSetting(s) === 'Virtual')).length },
    { id: 'new', label: 'New Clients', iconKey: 'new', badge: newClientsCount.value || 0 },
    { id: 'exchange', label: 'Client Exchange', iconKey: 'exchange', leftBadge:exchangeCounts.value.matches,leftBadgeTitle:'Matched to you',badge:exchangeCounts.value.requestable,badgeTitle:'You can request' }
  ];
});

const allSections = computed(() => {
  if (props.profileEmbed) {
    return [
      { id: 'all', label: 'All Clients', iconKey: 'all', badge: combinedClientsList.value.length },
      {
        id: 'school',
        label: 'By School',
        iconKey: 'school',
        badge: primarySections.value.find(section => section.id === 'school').badge
      },
      { id: 'office', label: 'In Office', iconKey: 'office', badge: currentOfficeClients.value.length || 0 },
      primarySections.value.find(section => section.id === 'virtual')
    ].filter(section => section.id !== 'school' || loading.value || error.value || schools.value.length || section.badge > 0);
  }
  return [
    ...primarySections.value,
    { id: 'checkins', label: 'Recurring check-ins', iconKey: 'office', badge:checkinCount.value,badgeTitle:'Unassigned visits' },
    {id:'waitlist',label:'My waitlist',iconKey:'waitlist',badge:waitlistCount.value,badgeTitle:'People waiting'},
    { id: 'referrals', label: 'Referral directory', iconKey: 'referrals', badge: 0 },
  ];
});

const sectionTitle = computed(() => {
  if (activeSection.value === 'all') return 'All Clients';
  if (activeSection.value === 'school') return props.profileEmbed ? 'Schools & clients' : 'School Clients';
  if (activeSection.value === 'office') return props.profileEmbed ? 'In Office Clients' : 'Office Clients';
  if (activeSection.value === 'virtual') return 'Virtual Clients';
  if (activeSection.value === 'new') return 'New Clients';
  return 'Clients';
});

const sectionHint = computed(() => {
  if (activeSection.value === 'all') {
    return props.profileEmbed
      ? 'Every client assigned to this provider across school and office settings.'
      : 'All clients on your caseload across school and office settings.';
  }
  if (activeSection.value === 'school') {
    return props.profileEmbed
      ? 'School-based clients assigned to this provider. Select a school to see its roster.'
      : 'Your assigned school clients.';
  }
  if (activeSection.value === 'office') {
    return props.profileEmbed
      ? 'Clients assigned to you outside school affiliations — office, virtual, tutoring, and other non-school settings.'
      : 'In-office, virtual, tutoring, and other clients not on a school affiliation roster.';
  }
  if (activeSection.value === 'new') {
    return 'Pending school and office clients that still need a day, acceptance, or paperwork progress.';
  }
  return '';
});

function setSection(id) {
  const next = normalizeSection(id);
  activeSection.value = next;
  const q = { ...route.query, tab: 'clients', clients: activeSection.value,
    schoolId: next === 'school' && Number(selectedSchoolOrgId.value) > 0 ? String(selectedSchoolOrgId.value) : undefined };
  router.replace({ query: q }).catch(() => {});
  if (activeSection.value === 'office' || activeSection.value === 'new') {
    loadOfficeClients();
  }
}

/** Fiscal year Jul 1 – Jun 30 (psychotherapy compliance aligned) */
const computeFiscalYearStartYmd = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return '';
  const y = dt.getFullYear();
  const m = dt.getMonth() + 1;
  const startYear = m >= 7 ? y : y - 1;
  return `${startYear}-07-01`;
};

const fiscalYearOptions = computed(() => {
  const now = new Date();
  const currentStart = computeFiscalYearStartYmd(now);
  const startYear = Number(currentStart.slice(0, 4));
  const years = [startYear, startYear - 1, startYear - 2];
  return years.map((y) => ({
    startYmd: `${y}-07-01`,
    label: `Jul ${y} – Jun ${y + 1}`,
  }));
});

const persistClientLabelMode = () => {
  try {
    window.localStorage.setItem('dashboardClientLabelMode', clientLabelMode.value);
  } catch {
    /* ignore */
  }
};

const toggleFullNames = () => {
  clientLabelMode.value = clientLabelMode.value === 'full_name' ? 'initials' : 'full_name';
  persistClientLabelMode();
};

const toggleCodesMode = () => {
  clientLabelMode.value = clientLabelMode.value === 'codes' ? 'initials' : 'codes';
  persistClientLabelMode();
};

const emitPendingCount = () => {
  emit('update:pendingClientsCount', Number(newClientsCount.value || 0));
};

const formatPendingClientLabel = (row) => {
  const code = String(row?.client_identifier_code || '').trim();
  const initials = String(row?.client_initials || '').trim();
  const fullName = String(row?.client_full_name || '').trim();
  if (clientLabelMode.value === 'full_name') return fullName || initials || code || `Client #${row?.client_id || '?'}`;
  if (clientLabelMode.value === 'initials') return initials || code || `Client #${row?.client_id || '?'}`;
  return code || initials || `Client #${row?.client_id || '?'}`;
};

const formatSinceDate = (raw) => {
  if (!raw) return '—';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toISOString().slice(0, 10);
  } catch {
    return '—';
  }
};

function onSchoolRosterEditClient(payload) {
  profileInitialTab.value='';
  const client = payload?.client || payload;
  const list = Array.isArray(schoolClientsForGrid.value) && schoolClientsForGrid.value.length
    ? schoolClientsForGrid.value
    : (client ? [client] : null);
  openClientProfile(client, list);
}

async function openClientProfile(client, navList = null, initialTab='') {
  if (client?.learning_roster_only) return bookTutoring(client);
  closeQuickView();
  profileInitialTab.value=initialTab;
  const id = Number(client?.id || client?.client_id || 0);
  if (!id) return;
  const rosterSnap = client && typeof client === 'object' ? { ...client } : null;
  if (Array.isArray(navList)) {
    profileNavClients.value = navList;
  } else if (!profileNavClients.value.some((c) => Number(c?.id) === id)) {
    profileNavClients.value = client?.id ? [client] : [{ id }];
  }
  // Show the roster row immediately so the chart chrome paints without a blocking overlay.
  profileClient.value = rosterSnap ? { ...rosterSnap, id } : { id };
  profileLoading.value = false;
  try {
    const chartAgency = Number(client?.agency_id || 0);
    const r = await api.get(`/clients/${id}`, {
      ...(chartAgency ? { headers: { 'X-Agency-Id': String(chartAgency) } } : {}),
      skipGlobalLoading: true
    });
    if (Number(profileClient.value?.id) !== id) return;
    const full = r.data ? { ...r.data } : null;
    if (full && rosterSnap) {
      full.organization_id = full.organization_id || rosterSnap.organization_id;
      full.organization_name = full.organization_name || rosterSnap.organization_name;
      full.service_day = full.service_day || rosterSnap.service_day;
      full.provider_day_pairs = full.provider_day_pairs || rosterSnap.provider_day_pairs;
      full.provider_name = full.provider_name || rosterSnap.provider_name;
      full.school_year = full.school_year || rosterSnap.school_year;
      if (full.grade == null) full.grade = rosterSnap.grade;
      if (!full.agencyBrands && rosterSnap.agencyBrands) full.agencyBrands = rosterSnap.agencyBrands;
    }
    if (full) profileClient.value = full;
  } catch (e) {
    if (Number(profileClient.value?.id) !== id) return;
    window.alert(e.response?.data?.error?.message || e.message || 'Failed to load client');
  }
}

function closeClientProfile() {
  closeQuickView();
  profileClient.value = null;
}

defineExpose({ closeClientProfile });

async function onProfileNavigate({ direction }) {
  profileInitialTab.value='';
  const idx = profileClientIndex.value;
  const list = profileNavClients.value;
  const nextIdx = direction === 'previous' ? idx - 1 : idx + 1;
  if (nextIdx < 0 || nextIdx >= list.length) return;
  await openClientProfile(list[nextIdx], list);
}

function onClientProfileUpdated(payload) {
  refreshCurrentScope();
  if (payload?.keepOpen && payload?.client) {
    profileClient.value = { ...payload.client };
  } else if (!payload?.keepOpen) {
    closeClientProfile();
  }
}

const formatOfficeClientLabel = (c) => {
  if (clientLabelMode.value === 'full_name') return c?.full_name || c?.initials || `Client #${c?.id}`;
  if (clientLabelMode.value === 'codes') return c?.identifier_code || c?.initials || `Client #${c?.id}`;
  return c?.initials || c?.identifier_code || `Client #${c?.id}`;
};

const officeHoverTitle = (c) => {
  const full = String(c?.full_name || '').trim();
  const initials = String(c?.initials || '').trim();
  return full || initials || '';
};


const formatInsuranceTypeLabel = (c) =>
  String(c?.primary_insurer_name || c?.insurance_type_label || '').trim() || '—';

const loadBillingPosFlags = async () => {
  const version = rosterLoadVersion, providerId = currentUserId.value, aid = agencyId.value;
  if (!aid || !providerId) {
    billingPosByClientId.value = {};
    return;
  }
  try {
    const r = await api.get('/billing-reports/provider-client-pos', {
      params: {
        agencyId: aid,
        providerUserId: providerId,
      },
      skipGlobalLoading: true,
    });
    if (version !== rosterLoadVersion || providerId !== currentUserId.value) return;
    billingPosByClientId.value = r.data?.byClientId || {};
    // Merge lifetime school affiliations (COA/CPA/client_type) into roster set.
    const affiliated = Array.isArray(r.data?.schoolAffiliatedClientIds)
      ? r.data.schoolAffiliatedClientIds
      : [];
    if (affiliated.length) {
      const next = new Set(schoolAffiliatedClientIds.value || []);
      for (const raw of affiliated) {
        const id = Number(raw);
        if (id) next.add(id);
      }
      schoolAffiliatedClientIds.value = next;
    }
  } catch {
    if (version === rosterLoadVersion && providerId === currentUserId.value) billingPosByClientId.value = {};
  }
};

const pendingStageLabel = (row) => {
  if (row.pending_stage === 'no_parent_contact') return 'No parent contact date';
  if (row.pending_stage === 'no_first_session') return 'No first session date';
  if (!row.service_day && row.no_service_day) return 'No assigned day';
  return row.pending_stage || 'Pending';
};

const formatPreferred = (c) => {
  const prefs = c?.intake_preferences || c?.intake_preferences_json || null;
  let p = prefs;
  if (typeof p === 'string') {
    try {
      p = JSON.parse(p);
    } catch {
      p = null;
    }
  }
  if (!p || typeof p !== 'object') return '—';
  const parts = [p.preferredDay || p.day, p.preferredTime || p.time, p.modality || p.place].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
};

const loadOfficeAcceptance = async () => {
  const version = rosterLoadVersion, providerId = currentUserId.value, aid = agencyId.value;
  if (!aid || !providerId) {
    officeAcceptance.value = null;
    return;
  }
  try {
    const r = await api.get('/client-exchange/acceptance-metrics', {
      params: {
        agencyId: aid,
        providerUserId: providerId,
      },
      skipGlobalLoading: true,
    });
    if (version !== rosterLoadVersion || providerId !== currentUserId.value) return;
    officeAcceptance.value = r.data?.provider || null;
    if (officeAcceptance.value && !officeAcceptance.value.windowDays) {
      officeAcceptance.value.windowDays = r.data?.windowDays || 30;
    }
  } catch {
    if (version === rosterLoadVersion && providerId === currentUserId.value) officeAcceptance.value = null;
  }
};

const loadOfficeClients = async () => {
  const version=rosterLoadVersion,providerId=currentUserId.value;
  if (!currentUserId.value) {
    assignedProviderClients.value = [];
    billingPosByClientId.value = {};
    return;
  }
  officeLoading.value = true;
  officeError.value = '';
  try {
    if (useOwnCaseload.value) {
      const { data } = await api.get('/clients', {
        params: { caseload: 'mine', includeServiceContext: 1, learningRoster: 1 },
        skipGlobalLoading: true
      });
      if (version !== rosterLoadVersion || providerId !== currentUserId.value) return;
      assignedProviderClients.value = (Array.isArray(data) ? data : data?.items || [])
        .filter(row => Number(row.id) > 0 && String(row.status || '').toUpperCase() !== 'ARCHIVED');
      return;
    }
    const agencyIds = (caseloadAgencies.value || [])
      .map((a) => Number(a.id))
      .filter((id) => id > 0);
    const idsToFetch = agencyIds.length
      ? agencyIds
      : (agencyId.value ? [Number(agencyId.value)] : []);
    if (!idsToFetch.length) {
      assignedProviderClients.value = [];
      return;
    }
    const responses = await Promise.all(idsToFetch.map(async aid => {
      try {
        const { data } = await api.get('/clients', {
          params: { agency_id: aid, provider_id: providerId, includeServiceContext: 1, learningRoster: 1 },
          headers: { 'X-Agency-Id': String(aid) },
          skipGlobalLoading: true
        });
        return { aid, rows: Array.isArray(data) ? data : data?.items || [] };
      } catch {
        return { aid, rows: [], failed: true };
      }
    }));
    if(version!==rosterLoadVersion||providerId!==currentUserId.value)return;
    const failures=(responses||[]).filter(r=>r.failed);
    if(failures.length)officeError.value='Some agency caseloads could not be loaded: '+failures.map(r=>caseloadAgencies.value.find(a=>Number(a.id)===r.aid)?.name||`agency #${r.aid}`).join(', ')+'. Refresh to retry.';
    const byId = new Map();
    for (const { aid, rows } of responses || []) {
      for (const raw of rows || []) {
        if (String(raw?.status || '').toUpperCase() === 'ARCHIVED') continue;
        const id = Number(raw?.id || 0);
        if (!id) continue;
        const decorated = decorateClientAgency(raw, aid);
        const existing = byId.get(id);
        if (existing) {
          byId.set(id, decorateClientAgency({ ...existing, service_contexts: [...(existing.service_contexts || []), ...(decorated.service_contexts || [])] }, aid));
        } else {
          byId.set(id, decorated);
        }
      }
    }
    assignedProviderClients.value = Array.from(byId.values());
  } catch (e) {
    if(version!==rosterLoadVersion||providerId!==currentUserId.value)return;
    officeError.value = e?.response?.data?.error?.message || e?.message || 'Failed to load office clients';
  } finally {
    if(version===rosterLoadVersion&&providerId===currentUserId.value){officeLoading.value = false;emitPendingCount();}
  }
};

const rosterRequests = new Map();
function requestSchoolRoster(school, { skillBuildersOnly = false } = {}) {
  const schoolId = Number(school.schoolOrganizationId);
  const parentAgencyId = Number(school.caseloadAgencyId || agencyId.value);
  const providerUserId = rosterProviderUserId.value;
  const key = [rosterLoadVersion, schoolId, parentAgencyId, providerUserId, skillBuildersOnly].join(':');
  if (!rosterRequests.has(key)) {
    const request = api.get(`/school-portal/${schoolId}/my-roster`, {
      headers: { 'X-Agency-Id': String(parentAgencyId) },
      params: { ...(providerUserId ? { providerUserId } : {}), ...(skillBuildersOnly ? { skillBuildersOnly } : {}) },
      skipGlobalLoading: true
    }).then(({ data }) => Array.isArray(data) ? data : []).finally(() => rosterRequests.delete(key));
    rosterRequests.set(key, request);
  }
  return rosterRequests.get(key);
}

async function refreshSchoolAffiliatedClientIds() {
  const version=rosterLoadVersion,providerId=currentUserId.value;
  // Preserve affiliation IDs already discovered via billing/COA so my-roster gaps
  // do not wipe "In School" for historically school-affiliated clients.
  const ids = new Set();
  const list = schools.value || [];
  if (!list.length || !currentUserId.value) {
    return ids;
  }
  const results = await Promise.all(list.map(school => requestSchoolRoster(school).catch(() => [])));
  for (const rows of results) {
    for (const c of rows) {
      const id = Number(c?.id);
      if (id) ids.add(id);
    }
  }
  if (version === rosterLoadVersion && providerId === currentUserId.value) {
    schoolAffiliatedClientIds.value = new Set([...schoolAffiliatedClientIds.value, ...ids]);
  }
  return ids;
}

const loadSchools = async () => {
  const version=rosterLoadVersion,providerId=currentUserId.value;
  if (!currentUserId.value) return;
  // /users/me/agencies also returns parent navigation entries inferred from
  // child organizations. Those rows do not have a staff practice membership.
  const scopes = !props.profileEmbed && serverMemberships.value !== null
    ? caseloadAgencies.value.filter(agency => ![false, 0, '0'].includes(agency.is_direct_membership)
      && ![false, 0, '0'].includes(agency.membership_is_active))
    : caseloadAgencies.value;
  const results=await Promise.allSettled(scopes.map(async agency=>{
    const params={agencyId:Number(agency.id)},config={params,skipGlobalLoading:true,headers:{'X-Agency-Id':String(agency.id)}};
    const r=props.profileEmbed?await api.get(`/payroll/users/${currentUserId.value}/assigned-schools`,config):await api.get('/payroll/me/assigned-schools',config);
    return (Array.isArray(r.data)?r.data:[]).map(school=>({...school,caseloadAgencyId:Number(agency.id)}));
  }));
  if(version!==rosterLoadVersion||providerId!==currentUserId.value)return;
  schools.value=[...new Map(results.filter(r=>r.status==='fulfilled').flatMap(r=>r.value).map(school=>[Number(school.schoolOrganizationId),school])).values()];
  const failures = results.flatMap((result, index) => result.status === 'rejected' ? [{ error: result.reason, agency: scopes[index] }] : []);
  if (failures.some(item => item.error?.response?.status === 423)) {
    error.value = 'Unlock your session, then refresh to load school assignments.';
  } else if (failures.length) {
    const names = failures.map(({ agency }) => agency.name || `agency #${agency.id}`).join(', ');
    error.value = `School assignments could not be loaded for ${names}. Refresh to retry.`;
  }
  applySchoolQuery();
};

function applySchoolQuery() {
  const requested = Number(route.query.schoolId);
  selectedSchoolOrgId.value = Number.isSafeInteger(requested) && requested > 0
    && schools.value.some(school => Number(school.schoolOrganizationId) === requested) ? requested : 'all';
}

const loadAllRosters = async () => {
  const version=rosterLoadVersion,providerId=currentUserId.value;
  const list = schools.value || [];
  if (list.length === 0) {
    allClients.value = [];
    return;
  }
  try {
    const skillBuildersOnly = skillBuildersOnlyFilter.value;
    const results = await Promise.all(
        list.map(school => requestSchoolRoster(school, { skillBuildersOnly })
          .then(rows => ({ school, rows }))
          .catch(() => ({ school, rows: null }))
      )
    );
    if(version!==rosterLoadVersion||providerId!==currentUserId.value||skillBuildersOnly!==skillBuildersOnlyFilter.value)return;
    schoolRosters.value = Object.fromEntries(results.map(({ school, rows }) => [Number(school.schoolOrganizationId), rows]));
    const byId = new Map();
    for (const { school, rows } of results) {
      for (const c of rows || []) {
        const id = c?.id;
        if (!id || byId.has(id)) continue;
        byId.set(id, decorateClientAgency({
          ...c,
          organization_id: c.organization_id ?? Number(school.schoolOrganizationId),
          organization_name: c.organization_name ?? school.name,
        }, c.agency_id || school.caseloadAgencyId));
      }
    }
    allClients.value = Array.from(byId.values());
  } catch {
    if(version===rosterLoadVersion&&providerId===currentUserId.value)allClients.value = [];
  }
};

const loadSessionTotals = async () => {
  if (!agencyId.value) return;
  try {
    const params = {
      agencyId: agencyId.value,
      fiscalYearStart: selectedFiscalYearStart.value,
    };
    if (rosterProviderUserId.value) params.providerUserId = rosterProviderUserId.value;
    const r = await api.get('/billing-reports/session-totals', { params, skipGlobalLoading: true });
    sessionTotalsByClientId.value = r.data?.byClientId || {};
  } catch {
    sessionTotalsByClientId.value = {};
  }
};

const loadTerminatedOfficeExtras = async () => {
  if (!showTerminated.value || !agencyId.value || !currentUserId.value) {
    terminatedOfficeExtras.value = [];
    return;
  }
  try {
    const r = await api.get('/billing-reports/provider-clients', {
      params: {
        agencyId: agencyId.value,
        providerUserId: currentUserId.value,
        includeTerminated: 1,
      },
      skipGlobalLoading: true,
    });
    const rows = Array.isArray(r.data?.clients) ? r.data.clients : [];
    terminatedOfficeExtras.value = rows.filter((c) => {
      if (!isTerminatedClient(c)) return false;
      return isPosOfficeClient(c) && !isOnSchoolRoster(c?.id);
    });
  } catch {
    terminatedOfficeExtras.value = [];
  }
};

const loadPendingClients = async () => {
  const version=rosterLoadVersion,providerId=currentUserId.value;
  if (!providerId) {pendingClients.value=[];pendingError.value='';emitPendingCount();return;}
  const results=await Promise.allSettled(caseloadAgencies.value.map(agency=>api.get('/compliance-corner/pending-clients',{
    params:{agencyId:Number(agency.id),providerUserId:Number(providerId),minPendingEnteredAt:MIN_PENDING_DATE},
    headers:{'X-Agency-Id':String(agency.id)},skipGlobalLoading:true
  })));
  if(version!==rosterLoadVersion||providerId!==currentUserId.value)return;
  pendingClients.value=[...new Map(results.filter(r=>r.status==='fulfilled').flatMap(r=>Array.isArray(r.value.data?.results)?r.value.data.results:[]).map(row=>[Number(row.id),row])).values()];
  pendingError.value=results.some(r=>r.status==='rejected')?'Some agency pending clients could not be loaded. Refresh to retry.':'';
  emitPendingCount();
};

const load = async () => {
  const version=++rosterLoadVersion,providerId=currentUserId.value;
  try {
    loading.value = true;
    error.value = '';
    if (!selectedFiscalYearStart.value) {
      selectedFiscalYearStart.value = fiscalYearOptions.value[0]?.startYmd || '';
    }

    const isCurrent = () => version === rosterLoadVersion && providerId === currentUserId.value;
    const membershipsTask = props.profileEmbed ? Promise.resolve() :
      api.get('/users/me/agencies', { skipGlobalLoading: true }).then(({ data }) => {
        if (isCurrent() && Array.isArray(data)) serverMemberships.value = data;
      }).catch(() => {
        if (isCurrent()) error.value = 'Agency memberships could not be refreshed. Refresh to retry.';
      });

    if (!useOwnCaseload.value) await membershipsTask;
    if (!isCurrent()) return;
    await loadOfficeClients();
    if (!isCurrent()) return;
    loading.value = false;

    await membershipsTask;
    if (!isCurrent()) return;
    const schoolsTask = loadSchools().then(async () => {
      if (version !== rosterLoadVersion) return;
      await Promise.all([loadAllRosters(), refreshSchoolAffiliatedClientIds()]);
    });
    const secondaryTasks = [loadBillingPosFlags(), loadOfficeAcceptance(), loadSessionTotals(), loadTerminatedOfficeExtras()];
    if (!props.profileEmbed) secondaryTasks.push(loadPendingClients(), loadNavigationCounts());
    await Promise.all([schoolsTask, ...secondaryTasks]);
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to load clients';
  } finally {
    if(version===rosterLoadVersion)loading.value = false;
  }
};

const refreshCurrentScope = () => {
  if (activeSection.value === 'office' || activeSection.value === 'new') {
    return Promise.all([loadOfficeClients(), loadBillingPosFlags(), loadOfficeAcceptance(), loadPendingClients(), loadSessionTotals(), loadTerminatedOfficeExtras(),loadNavigationCounts()]);
  }
  if (activeSection.value === 'all') {
    return load();
  }
  if (activeSection.value === 'exchange') return Promise.resolve();
  return load();
};

onMounted(() => {
  try {
    const saved = window.localStorage.getItem('dashboardClientLabelMode');
    if (saved === 'codes' || saved === 'initials' || saved === 'full_name') clientLabelMode.value = saved;
  } catch {
    /* ignore */
  }
  loadAllColumnPrefs();
  const fromQuery = normalizeSection(
    route.query.clients || props.initialSection || (props.profileEmbed ? 'all' : 'school')
  );
  activeSection.value = String(route.query.waitlist||'')==='1'&&!props.profileEmbed?'waitlist':fromQuery;
  load();
});

onUnmounted(() => {
  countGeneration++;checkinGeneration++;rosterLoadVersion++;
  allColumnsOpen.value = false;
});

watch(() => agencyId.value, load);
watch(() => route.query.schoolId, applySchoolQuery);
watch(
  () => route.query.clients,
  (v) => {
    if (v) activeSection.value = normalizeSection(v);
  }
);
watch(
  () => props.initialSection,
  (v) => {
    if (v) activeSection.value = normalizeSection(v);
  }
);
watch(() => selectedFiscalYearStart.value, () => loadSessionTotals().catch(() => {}));
watch(showTerminated, () => {
  loadTerminatedOfficeExtras().catch(() => {});
});
watch(() => currentUserId.value, () => {
  assignedProviderClients.value = []; schoolRosters.value = {}; allClients.value = [];
  schoolAffiliatedClientIds.value = new Set(); billingPosByClientId.value = {};
  serverMemberships.value=null;exchangeCounts.value={matches:null,requestable:null};checkinCount.value=null;waitlistCount.value=null;
  selectedSchoolOrgId.value = 'all';
  load();
});
watch(() => newClientsCount.value, () => emitPendingCount());

watch(
  () => selectedSchoolOrgId.value,
  async (id) => {
    if (!id) emit('update:needsAttentionCount', 0);
    if (id === 'all') await loadAllRosters();
    emitPendingCount();
  },
  { immediate: true }
);

watch(skillBuildersOnlyFilter, async () => {
  if (isAllSchools.value) await loadAllRosters();
});
</script>

<style scoped>
.pct-tutoring-panel { margin-block: 1rem; padding: 1rem; border: 1px solid var(--border, #dbe4ef); border-radius: 12px; }
.pct-school-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr)); gap: 12px; }
.pct-school-card { display: grid; gap: 8px; padding: 16px; text-align: left; border: 1px solid var(--pct-border); border-radius: 12px; background: var(--bg-card, white); color: inherit; cursor: pointer; }
.pct-school-card[aria-pressed="true"] { border-color: var(--pct-green); background: var(--bg-secondary, #f0fdf4); }
.pct-school-card:focus-visible { outline: 2px solid var(--pct-green); outline-offset: 3px; }
.pct-school-card span { color: var(--pct-muted); }

.provider-clients-tab {
  --pct-green: #166534;
  --pct-border: var(--border, #e5e7eb);
  --pct-muted: var(--text-secondary, #6b7280);
  display: grid;
  gap: 20px;
  min-width: 0;
  max-width: 100%;
  font-family: var(--font-body, 'Inter', system-ui, sans-serif);
  color: var(--text-primary, #111827);
}

.pct-cat-nav {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--pct-border);
  padding-bottom: 0;
  margin-bottom: 4px;
}

.pct-cat-tab {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  min-width: 108px;
  padding: 12px 16px 14px;
  border: none;
  border-bottom: 3px solid transparent;
  margin-bottom: -1px;
  background: transparent;
  color: var(--pct-muted);
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease;
  position: relative;
}

.pct-cat-tab:hover {
  color: var(--text-secondary, #374151);
}

.pct-cat-tab.is-active {
  color: var(--pct-green);
  border-bottom-color: var(--pct-green);
}

.pct-cat-icon-wrap{position:relative;display:inline-flex;padding:0 28px}.pct-cat-icon-wrap .pct-cat-badge{top:-8px;right:0}.pct-cat-badge--left{right:auto!important;left:0!important}
.pct-cat-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
}

.pct-cat-label {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  white-space: nowrap;
}

.pct-cat-tab.is-active .pct-cat-label {
  font-weight: 700;
}

.pct-cat-badge {
  position: absolute;
  top: 6px;
  right: 10px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: #c2410c;
  color: #fff;
  font-size: 11px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.pct-page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.pct-page-title {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--text-primary, #111827);
}

.pct-page-subtitle {
  margin: 6px 0 0;
  font-size: 14px;
  color: var(--pct-muted);
  max-width: 42rem;
  line-height: 1.5;
}

.pct-toolbar > * {min-width:0;max-width:100%;box-sizing:border-box}
.pct-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px;
  padding: 14px 16px;
  background: var(--bg-card, #fff);
  border: 1px solid var(--pct-border);
  border-radius: 10px;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
}

.pct-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 160px;
}

.pct-field__label {
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary, #374151);
}

.pct-control {
  box-sizing:border-box;
  max-width:100%;
  border: 1px solid var(--pct-border);
  border-radius: 8px;
  background: var(--bg-card, #fff);
  padding: 0 12px;
  min-width: 180px;
  min-height: 42px;
  font-size: 14px;
  color: var(--text-primary, #111827);
}

.pct-check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 0 4px;
  font-size: 14px;
  color: var(--text-secondary, #374151);
  cursor: pointer;
  user-select: none;
}

.pct-check input {
  margin: 0;
  width: 16px;
  height: 16px;
  accent-color: var(--pct-green);
}

.pct-link-btn {
  align-self: flex-end;
  border: none;
  background: transparent;
  padding: 10px 4px;
  min-height: 42px;
  color: var(--pct-muted);
  text-decoration: underline;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.pct-link-btn:hover:not(:disabled) {
  color: var(--pct-green);
}

.pct-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 42px;
  padding: 0 16px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  white-space: nowrap;
}

.pct-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.pct-btn--ghost {
  background: var(--bg-card, #fff);
  color: var(--text-secondary, #374151);
  border-color: var(--pct-border);
}

.pct-btn--ghost:hover:not(:disabled) {
  background: var(--bg-muted, #f9fafb);
}

.pct-columns-control {
  position: relative;
}

.pct-columns-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  background: var(--bg-card, #fff);
  border: 1px solid var(--pct-border);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
  padding: 10px 12px;
  min-width: 200px;
}

.pct-columns-item {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 13px;
  color: var(--text-primary, #111827);
  padding: 4px 0;
  cursor: pointer;
}

.pct-sortable {
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}

.pct-sortable:hover {
  color: var(--pct-green);
}

.pct-sort-indicator {
  display: inline-block;
  margin-left: 0.25rem;
  font-size: 0.65rem;
  opacity: 0.7;
}

.pct-btn--primary {
  background: var(--pct-green);
  color: #fff;
  margin-left: auto;
}

.pct-btn--primary:hover:not(:disabled) {
  background: #14532d;
}

.tiny { font-size: 0.8rem; }
.pct-inline-link {
  color: #0e7490;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.pct-acceptance {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid #dbeafe;
  background: #eff6ff;
  border-radius: 12px;
  margin-bottom: 12px;
}
.pct-acceptance strong {
  color: #1e3a8a;
  font-size: 0.95rem;
}
.new-block {
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 12px 14px;
  background: var(--bg-card, #fff);
}
.new-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.pending-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  border: 1px solid rgba(217, 45, 32, 0.4);
  background: rgba(217, 45, 32, 0.16);
  color: #9a1f14;
  font-weight: 900;
  font-size: 12px;
}
.pending-count-badge.pulse {
  animation: pendingPulse 1.1s ease-in-out infinite;
}
.pending-strip-table-wrap { overflow-x: auto; }
.pending-strip-table,
.office-clients-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--bg-card, #fff);
  border: 1px solid var(--border);
  border-radius: 10px;
}
.pending-strip-table th,
.pending-strip-table td,
.office-clients-table th,
.office-clients-table td {
  border-bottom: 1px solid var(--border);
  padding: 8px 10px;
  text-align: left;
  font-size: 12px;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
  font-weight: 800;
}
@keyframes pendingPulse {
  0% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.06); opacity: 0.72; }
  100% { transform: scale(1); opacity: 1; }
}
.error { color: #c33; }
.muted { color: var(--text-secondary); }
.office-clients-table-wrap { overflow-x: auto; max-width:100%; }
.office-clients-table { min-width:1120px; table-layout:auto; }
.office-clients-table th:first-child,.office-clients-table td:first-child { min-width:235px; width:235px; }
.office-clients-table th,.office-clients-table td { overflow-wrap:normal; word-break:normal; }
.office-clients-table .pct-feedback-cell { width:230px; max-width:260px; }
.pct-feedback-cell :deep(.feedback-summary) { min-width:0; max-width:260px; }
.office-clients-table td:last-child { width:95px; }
.office-clients-table .pct-link-btn { white-space:normal; }
.pct-client-cell { min-width:215px; }
.pct-pending-school { list-style:none; padding:0; margin:.5rem 0; }
.pct-pending-school li { padding:.35rem 0; }
.pct-pending-school li span { margin-left:.7rem; }
.office-clients-table tr.is-terminated td { color: #9a1f14; opacity: 0.9; }
.pct-client-cell {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}
.pct-client-charts { display: grid; gap: 4px; justify-items: start; min-width: 0; }
.pct-chart-logo-button { display: inline-flex; padding: 0; border: 0; background: transparent; border-radius: 5px; cursor: pointer; }
.pct-office-chart-links { margin-top: 4px; }
.pct-agency-logos {
  width: 40px;
  min-height: 20px;
  display: grid;
  grid-template-columns: repeat(2, 18px);
  align-items: center;
  justify-items: center;
  gap: 3px;
}
.pct-agency-logo {
  width: 18px;
  height: 18px;
  border-radius: 4px;
  object-fit: contain;
  background: var(--bg-card, #fff);
  border: 1px solid #e2e8f0;
}
.pct-agency-dot {
  width: 10px;
  height: 10px;
  border-radius: 999px;
  display: inline-block;
}
.pct-client-link {
  min-width: 0;
  overflow-wrap: normal;
  word-break: normal;
  white-space: normal;
  appearance: none;
  background: none;
  border: none;
  padding: 0;
  margin: 0;
  font: inherit;
  color: var(--primary, #2563eb);
  font-weight: 700;
  cursor: pointer;
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.pct-client-link:hover {
  color: var(--primary-dark, #1d4ed8);
}
.pct-profile-loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 3999;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 23, 42, 0.28);
}
.pct-profile-loading-card {
  padding: 16px 22px;
  border-radius: 12px;
  background: var(--bg-card, #fff);
  border: 1px solid var(--border, #e2e8f0);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.12);
  font-weight: 600;
}
.pct-client-detail-lift :deep(.modal-overlay) {
  z-index: 4000;
}
.empty-state {
  border: 1px dashed var(--border, #e2e8f0);
  border-radius: 10px;
  padding: 20px;
  text-align: center;
}
.empty-state.compact { padding: 12px; }
@media (max-width: 900px) {
  .pct-cat-tab {
    min-width: 88px;
    padding: 10px 10px 12px;
  }
  .pct-cat-label {
    font-size: 12px;
    white-space: normal;
    max-width: 88px;
  }
}

@media (max-width: 640px) {
  .pct-toolbar > * {min-width:0;max-width:100%;box-sizing:border-box}
.pct-toolbar {
    flex-direction: column;
    align-items: stretch;
  }
  .pct-field,
  .pct-control {
    min-width: 0;
    width: 100%;
  }
  .pct-btn--primary {
    margin-left: 0;
    width: 100%;
  }
  .pct-link-btn,
  .pct-btn--ghost {
    width: 100%;
  }
}

.office-clients-table tbody tr {
  background-color: color-mix(in srgb, var(--bg-card, #fff) 93%, var(--pct-row-accent, transparent));
  box-shadow: inset 3px 0 0 var(--pct-row-accent, transparent);
}
[data-theme='dark'] .provider-clients-tab .pct-cat-tab.is-active {
  color: #a7e8bd;
  border-color: #7bc89a;
}
[data-theme='dark'] .provider-clients-tab .pct-inline-link { color: #8bd9e6; }
[data-theme='dark'] .office-clients-table tr.is-terminated td { color: #ffaba6; }
[data-theme='dark'] .pct-acceptance {
  background: #172c42;
  border-color: #3e5d78;
}
[data-theme='dark'] .pct-acceptance strong { color: #bedbff; }
</style>
