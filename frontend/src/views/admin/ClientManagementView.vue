<template>
  <div class="container client-mgmt-page auricwell-client-workspace">
    <div class="page-header cm-page-header" data-tour="clients-header">
      <div class="cm-header-copy">
        <AuricWellBrand context="Client management" /><h1 data-tour="clients-title">Client Management</h1>
        <p class="cm-subtitle">
          Manage client submissions, documentation, and affiliations
          <span v-if="usingServerPagination"> across all tenants</span>
          <span v-else-if="scopedTenantLabel"> for {{ scopedTenantLabel }}</span>.
        </p>
      </div>
      <div class="header-actions cm-header-actions" data-tour="clients-actions">
        <router-link
          v-if="canBackofficeEdit"
          :to="schoolOverviewLink"
          class="cm-hbtn cm-hbtn--ghost"
        >
          All schools
        </router-link>
        <button
          v-if="authStore.user?.role === 'super_admin'"
          @click="openDeleteImportedModal"
          class="cm-hbtn cm-hbtn--ghost cm-hbtn--danger"
          :disabled="deleteImportedWorking"
        >
          Delete imported…
        </button>
        <button
          v-if="isSuperAdmin && usingServerPagination"
          @click="showHiddenTenantsModal = true"
          class="cm-hbtn cm-hbtn--ghost"
          title="Configure which tenants show in the platform-wide client list"
          type="button"
        >
          Tenant visibility
        </button>
        <button
          v-if="canBackofficeEdit"
          type="button"
          class="cm-hbtn cm-hbtn--ghost"
          @click="cmViewMode = 'duplicates'"
        >Show Duplicates</button>
        <button
          v-if="canBackofficeEdit"
          type="button"
          class="cm-hbtn cm-hbtn--ghost"
          @click="identityReviewMode = 'tests'"
        >Show Tests</button>
        <PostClientToExchangeButton />
        <button type="button" class="cm-hbtn cm-hbtn--ghost" :disabled="loading" @click="refreshWorkspace">Refresh</button>
        <button v-if="canSeeRenewalFlags && activeAgencyId" type="button" class="cm-hbtn cm-hbtn--ghost" @click="clientUpdateOpen = true">Add client for selected updates</button>
        <button v-if="canUpdateCharts && recordImportQueue.length" type="button" class="cm-hbtn cm-hbtn--ghost" :disabled="loading" @click="openChartUpdates()">Bring clients up to date{{ selectedIds.size ? ` (${recordImportQueue.length} selected)` : '' }}</button>
        <button v-if="canUpdateCharts" type="button" class="cm-hbtn cm-hbtn--ghost" @click="openOfficeClientModal">+ Add client from TherapyNotes</button>
        <button @click="openCreateClientModal" class="cm-hbtn cm-hbtn--primary">+ Add client</button>
      </div>
    </div>

    <div v-if="canChooseListAgency" class="filter-group cm-filter-row">
        <select
          v-if="canChooseListAgency"
          v-model="platformTenantFilter"
          @change="handlePlatformTenantChange"
          class="filter-select"
          aria-label="Agency"
        >
          <option value="">All authorized agencies</option>
          <option v-for="tenant in availableTenantFilters" :key="tenant.id" :value="String(tenant.id)">
            {{ tenant.name }}
          </option>
        </select>
    </div>

    <!-- View mode tabs -->
    <div class="cm-view-tabs">
      <button
        type="button"
        class="cm-view-tab"
        :class="{ active: cmViewMode === 'clients' }"
        @click="cmViewMode = 'clients'"
      >
        All Clients
        <span v-if="totalCountForDisplay" class="cm-view-badge cm-view-badge--neutral">{{ totalCountForDisplay }}</span>
      </button>
      <button
        type="button"
        class="cm-view-tab"
        :class="{ active: cmViewMode === 'intakes' }"
        @click="cmViewMode = 'intakes'"
      >
        New Enrollments
        <span v-if="pendingIntakeCount" class="cm-view-badge">{{ pendingIntakeCount }}</span>
      </button>
        <button
          v-if="canSeeClientExchange"
          type="button"
          class="cm-view-tab"
          :class="{ active: cmViewMode === 'exchange' }"
          @click="cmViewMode = 'exchange'"
        >
          Client Exchange
          <span v-if="exchangeListingCount" class="cm-view-badge cm-view-badge--blue">{{ exchangeListingCount }}</span>
        </button>
        <button
          v-if="canBackofficeEdit"
          type="button"
          class="cm-view-tab"
          :class="{ active: cmViewMode === 'duplicates' }"
          @click="cmViewMode = 'duplicates'"
        >
          Possible duplicates
          <span v-if="nameDuplicateGroupCount" class="cm-view-badge cm-view-badge--warn">{{ nameDuplicateGroupCount }}</span>
        </button>
        <button v-if="canBackofficeEdit" type="button" class="cm-view-tab" :class="{ active: cmViewMode === 'inactive' }" @click="cmViewMode = 'inactive'">Inactive</button>
      </div>

    <!-- Inline Intakes view -->
    <div v-if="cmViewMode === 'intakes'" class="cm-inline-panel">
      <OfficeIntakeQueuePanel
        :agency-ids="directoryAgencyIds"
        :demo="devFillFilter || 'all'"
        @update:demo="devFillFilter = $event === 'all' ? '' : $event"
        @count="pendingIntakeCount = $event"
      />
    </div>

    <!-- Inline Exchange view -->
    <div v-else-if="cmViewMode === 'exchange'" class="cm-inline-panel cm-inline-panel--exchange">
      <ClientExchangePanel :directory-agency="canChooseListAgency ? platformTenantFilter || 'all' : undefined" />
    </div>

    <div v-else-if="cmViewMode === 'duplicates'" class="cm-inline-panel">
      <ClientNameDuplicatesPanel
        :directory-agency="canChooseListAgency ? platformTenantFilter || 'all' : undefined"
        @open-client="openClientDetail"
        @merged="fetchClients(); loadSideCounts()"
      />
    </div>

    <div v-else-if="cmViewMode === 'inactive'" class="cm-inline-panel">
      <InactiveClientsPanel :agency-ids="directoryAgencyIds" :demo="devFillFilter || 'exclude'" @open-client="openClientDetail" @reopened="loadSideCounts(); fetchClients()" />
    </div>

    <template v-else>

    <div v-if="!loading && !error" class="cm-summary-grid" data-tour="clients-summary">
      <button type="button" class="cm-summary-card cm-summary-total" :aria-pressed="!summaryFilter" @click="setSummaryFilter('')">
        <div class="cm-summary-icon">👥</div>
        <div>
          <div class="cm-summary-value">{{ clientSummary.total }}</div>
          <div class="cm-summary-label">Total Clients</div>
          <div class="cm-summary-meta">{{ summaryScopeLabel }}</div>
        </div>
      </button>
      <button type="button" class="cm-summary-card cm-summary-completed" :aria-pressed="summaryFilter === 'completed'" @click="setSummaryFilter('completed')">
        <div class="cm-summary-icon">✓</div>
        <div>
          <div class="cm-summary-value">{{ clientSummary.completed }}</div>
          <div class="cm-summary-label">Current / complete</div>
          <div class="cm-summary-meta">{{ clientSummary.completedPct }}% of total</div>
        </div>
      </button>
      <button type="button" class="cm-summary-card cm-summary-pending" :aria-pressed="summaryFilter === 'pending'" @click="setSummaryFilter('pending')">
        <div class="cm-summary-icon">⏳</div>
        <div>
          <div class="cm-summary-value">{{ clientSummary.pending }}</div>
          <div class="cm-summary-label">Pending / Packet</div>
          <div class="cm-summary-meta">{{ clientSummary.pendingPct }}% of total</div>
        </div>
      </button>
      <button type="button" class="cm-summary-card cm-summary-attention" :aria-pressed="summaryFilter === 'attention'" @click="setSummaryFilter('attention')">
        <div class="cm-summary-icon">!</div>
        <div>
          <div class="cm-summary-value">{{ clientSummary.attention }}</div>
          <div class="cm-summary-label">Needs Attention</div>
          <div class="cm-summary-meta">{{ clientSummary.attentionPct }}% of total</div>
        </div>
      </button>
    </div>

    <!-- Filters and Search -->
    <div class="cm-toolbar-card" data-tour="clients-filters">
      <div class="cm-search-row">
        <div class="cm-search-wrap">
          <span class="cm-search-icon" aria-hidden="true">⌕</span>
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Search name, birthdate, phone, guardian, provider, or code…"
            class="search-input cm-search-input"
            @input="onSearchInput"
            @keydown.enter.prevent="applyFilters"
            data-tour="clients-search"
          />
        </div>
        <ClientDisplayModeToggle />
        <button v-if="canSeeRenewalFlags" type="button" class="cm-packet-btn" :aria-pressed="renewalFlagFilter === 'paper_packet_roi'" @click="renewalFlagFilter = renewalFlagFilter === 'paper_packet_roi' ? '' : 'paper_packet_roi'; applyFilters()">Process packets<span v-if="packetReviewCount != null"> · {{ packetReviewCount }}</span></button>
        <button v-if="summaryFilter" type="button" class="cm-filter-clear" @click="setSummaryFilter('')">{{ summaryFilterLabel }} ×</button>
      </div>
      <div class="cm-search-hints muted">
        <span>Try:</span>
        <button
          v-for="hint in searchHints"
          :key="hint"
          type="button"
          class="cm-search-hint"
          @click="applySearchHint(hint)"
        >{{ hint }}</button>
      </div>

      <div class="filter-group cm-filter-row">
        <select v-model="clientStatusFilter" @change="applyFilters" class="filter-select" aria-label="Client status">
          <option value="">All Client Statuses</option>
          <option v-for="status in directoryStatusOptions" :key="status.value" :value="status.value">{{ status.label }}</option>
        </select>
        <select v-model="workflowStatusFilter" @change="applyFilters" class="filter-select" aria-label="Workflow status">
          <option value="">All Workflow Statuses</option>
          <option v-for="ws in WORKFLOW_STATUS_OPTIONS" :key="ws.value" :value="ws.value">
            {{ ws.label }}
          </option>
        </select>
        <select aria-label="QA and demo filter" v-model="devFillFilter" @change="applyFilters" class="filter-select">
          <option value="">All records</option>
          <option value="only">QA / demos only</option>
          <option value="exclude">Hide QA / demos</option>
        </select>
        <select
          v-if="canSeeRenewalFlags"
          v-model="renewalFlagFilter"
          @change="applyFilters"
          class="filter-select"
          aria-label="Needs"
        >
          <option value="">All needs</option>
          <option value="any">Needs attention</option>
          <option value="up_to_date">Up to date</option>
          <option value="client_setup">Client setup / records import</option>
          <option value="expired_roi">Expired ROI</option>
          <option value="school_transfer">School transfer</option>
          <option value="staff_roi_gap">Staff ROI gap</option>
          <option value="paper_packet_roi">Set staff ROI (paper packet)</option>
          <option value="reactivated">Needs full packet</option>
        </select>
        <div v-if="showSchoolSearch" class="school-search">
          <input
            v-model="schoolSearchQuery"
            type="text"
            class="school-search-input"
            placeholder="Search schools..."
            @focus="schoolSearchOpen = true"
            @input="schoolSearchOpen = true"
            @keydown.esc="schoolSearchOpen = false"
          />
          <div v-if="schoolSearchOpen && schoolSearchResults.length" class="school-search-menu">
            <button
              v-for="s in schoolSearchResults"
              :key="s.id"
              type="button"
              class="school-search-item"
              @click="selectSchool(s)"
            >
              <span class="school-search-name">{{ s.name }}</span>
              <span class="school-search-meta">School</span>
            </button>
          </div>
        </div>
        <div style="display: flex; gap: 8px; align-items: center;">
          <select v-model="organizationFilter" @change="applyFilters" class="filter-select" aria-label="Affiliation">
            <option value="">All affiliations / schools</option>
            <option v-for="org in availableAffiliations" :key="org.id" :value="org.id">
              {{ chartOrganizationLabel(org.name, org.organization_type) }}
            </option>
          </select>
          <button
            v-if="selectedAffiliation"
            class="btn btn-secondary btn-sm"
            type="button"
            @click="goToAffiliationDashboard"
          >
            {{ selectedAffiliation.name }} Dashboard
          </button>
        </div>
        <select v-model="providerFilter" @change="applyFilters" class="filter-select" aria-label="Active provider">
          <option value="">All active providers</option>
          <option v-for="provider in availableProviders" :key="provider.id" :value="provider.id">
            {{ provider.first_name }} {{ provider.last_name }}
          </option>
        </select>
        <label class="checkbox-label" style="display:flex; align-items:center; gap: 8px;">
          <input type="checkbox" v-model="skillsOnly" @change="applyFilters" />
          <span>Skills clients only</span>
        </label>
        <label v-if="canBackofficeEdit" class="cm-inline-checkbox">
          <input type="checkbox" v-model="includeInactive" @change="applyFilters" />
          <span>Include Inactive</span>
        </label>
        <select v-model="referralEntryFilter" @change="applyFilters" class="filter-select" aria-label="Referring company">
          <option value="">All referring companies</option>
          <option v-for="entry in referralFilterEntries" :key="entry.id" :value="entry.id">{{ entry.name }}</option>
        </select>
        <select v-if="referralEntryFilter" v-model="referralDirectionFilter" @change="applyFilters" class="filter-select" aria-label="Referral direction">
          <option value="incoming">Referred by</option><option value="outgoing">Referred to</option>
        </select>
        <select v-model="sortBy" @change="applyFilters" class="filter-select" aria-label="Sort clients">
          <option value="submission_date-desc">Sort: Submission Date (Newest)</option>
          <option value="submission_date-asc">Sort: Submission Date (Oldest)</option>
          <option value="initials-asc">Sort: Initials / Name (A-Z)</option>
          <option value="initials-desc">Sort: Initials / Name (Z-A)</option>
          <option value="agency_name-asc">Sort: Agency (A-Z)</option>
          <option value="agency_name-desc">Sort: Agency (Z-A)</option>
          <option value="organization_name-asc">Sort: Affiliation (A-Z)</option>
          <option value="organization_name-desc">Sort: Affiliation (Z-A)</option>
          <option value="client_status_label-asc">Sort: Client Status (A-Z)</option>
          <option value="client_status_label-desc">Sort: Client Status (Z-A)</option>
          <option value="provider_name-asc">Sort: Provider (A-Z)</option>
          <option value="provider_name-desc">Sort: Provider (Z-A)</option>
          <option value="insurance_type_label-asc">Sort: Insurance (A-Z)</option>
          <option value="insurance_type_label-desc">Sort: Insurance (Z-A)</option>
          <option value="last_activity_at-desc">Sort: Last Activity (Newest)</option>
          <option value="last_activity_at-asc">Sort: Last Activity (Oldest)</option>
        </select>

        <div class="columns-control">
          <button class="btn btn-secondary btn-sm cm-columns-btn" type="button" @click="columnsOpen = !columnsOpen">
            Columns
          </button>
          <div v-if="columnsOpen" class="columns-menu" @click.stop>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.affiliation" />
              <span>Affiliation</span>
            </label>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.clientStatus" />
              <span>Client Status</span>
            </label>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.provider" />
              <span>Provider</span>
            </label>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.submissionDate" />
              <span>Submission Date</span>
            </label>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.paperwork" />
              <span>Paperwork</span>
            </label>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.insurance" />
              <span>Insurance</span>
            </label>
            <label class="columns-item">
              <input type="checkbox" v-model="columnPrefs.lastActivity" />
              <span>Last Activity</span>
            </label>
            <label v-if="canSeeRenewalFlags" class="columns-item">
              <input type="checkbox" v-model="columnPrefs.renewal" />
              <span>Needs</span>
            </label>
          </div>
        </div>
      </div>

      <div class="pagination-bar cm-pagination-bar" data-tour="clients-pagination">
        <div class="pagination-left">
          <span v-if="!loading && !error" class="pagination-meta">
            Showing {{ pagedClients.length }} of {{ totalCountForDisplay }}
          </span>
          <select v-model="pageSize" class="filter-select page-size">
            <option :value="25">25 / page</option>
            <option :value="50">50 / page</option>
            <option :value="100">100 / page</option>
          </select>
        </div>
        <div class="pagination-right">
          <button class="btn btn-secondary btn-sm" :disabled="currentPage <= 1" @click="currentPage--">
            Prev
          </button>
          <span class="pagination-meta">Page {{ currentPage }} / {{ totalPages }}</span>
          <button class="btn btn-secondary btn-sm" :disabled="currentPage >= totalPages" @click="currentPage++">
            Next
          </button>
        </div>
      </div>
    </div>

    <ClientPortalInviteDialog v-if="portalInviteClientIds.length" :client-ids="portalInviteClientIds" @close="portalInviteClientIds = []" />
    <div v-if="canUpdateCharts && filteredClients.length" class="bulk-left" style="margin:12px 0;flex-wrap:wrap">
      <button class="btn btn-secondary btn-sm" type="button" :disabled="loading || selectingAllMatching" @click="selectAllMatchingClients">
        {{ selectingAllMatching ? 'Selecting…' : 'Select all matching active clients' }}
      </button>
      <button v-if="selectedIds.size && recordImportQueue.length" class="btn btn-primary btn-sm" type="button" :disabled="loading || selectingAllMatching" @click="openChartUpdates()">Bring selected clients up to date ({{ recordImportQueue.length }})</button>
    </div>
    <div v-if="canInvitePortal && activeFilteredClients.length" class="bulk-left" style="margin:12px 0;flex-wrap:wrap">
      <span>Portal invitations: filter by provider, school, or status, then select clients.</span>
      <button class="btn btn-secondary btn-sm" type="button" :disabled="loading || activeFilteredClients.length > 200" @click="openPortalInvites(activeFilteredClients.map(c => c.id))">
        {{ usingServerPagination ? 'Invite clients on this page' : 'Invite all matching clients' }} ({{ activeFilteredClients.length }})
      </button>
      <small v-if="activeFilteredClients.length > 200">Narrow the filters or select up to 200 clients at a time.</small>
    </div>
    <!-- Initial empty load — only show full loading screen when we have nothing yet -->
    <div v-if="loading && clients.length === 0" class="loading">Loading clients…</div>
    <div v-else-if="error" class="error" role="alert">
      {{ error }} <button type="button" class="btn btn-secondary btn-sm" @click="fetchClients()">Retry</button>
    </div>
    <div v-else-if="!loading && filteredClients.length === 0" class="empty-state">
      <p v-if="devFillFilter === 'exclude'">No clients match with Hide QA / demos on.</p>
      <p v-else-if="devFillFilter === 'only'">No clients match QA / demos only.</p>
      <p v-else>No clients match your filters.</p>
    </div>
    <!-- Subtle refresh banner while reloading an already-populated list -->
    <div v-if="loading && clients.length > 0" class="cm-refresh-banner">
      <span class="cm-refresh-spinner"></span> Refreshing…
    </div>

    <div v-if="pagedClients.length > 0 || (!loading && filteredClients.length > 0)" class="clients-table-container" data-tour="clients-table-container">
      <div v-if="inactiveMergeSelection.size" class="bulk-bar" aria-label="Client charts to compare">
        <span>{{ inactiveMergeSelection.size }} inactive client chart{{ inactiveMergeSelection.size === 1 ? '' : 's' }} selected for merge</span>
        <button class="btn btn-secondary btn-sm" type="button" @click="inactiveMergeSelection = new Map()">Clear inactive selection</button>
        <button v-if="selectedMergePair.length >= 2" class="btn btn-primary btn-sm" type="button" :disabled="bulkWorking || loading" @click="manualMergeCharts = selectedMergePair">Merge accounts</button>
        <span v-else>Select 2–20 charts total to compare them.</span>
      </div>
      <div v-if="selectedIds.size > 0" class="bulk-bar">
        <div class="bulk-left">
          <strong>{{ selectedIds.size }}</strong> selected
          <button class="btn btn-secondary btn-sm" type="button" @click="clearSelection">Clear</button>
        </div>
        <div class="bulk-right">
          <button v-if="!inactiveMergeSelection.size && selectedMergePair.length >= 2" class="btn btn-secondary btn-sm" type="button" :disabled="bulkWorking || loading" @click="manualMergeCharts = selectedMergePair">Merge accounts</button>
          <button v-if="canInvitePortal" class="btn btn-primary btn-sm" type="button" :disabled="selectedIds.size > 200 || loading" @click="openPortalInvites(selectedIds)">Invite selected to portal</button>
          <div class="bulk-group">
            <select v-model="bulkPromoteYear" class="filter-select">
              <option value="">Add to school year…</option>
              <option :value="nextSchoolYear">Next: {{ nextSchoolYear }}</option>
              <option :value="currentSchoolYear">Current: {{ currentSchoolYear }}</option>
            </select>
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              :disabled="!bulkPromoteYear || bulkWorking"
              @click="bulkPromoteToNextYear"
              title="Adds the selected year without replacing the client's current school year"
            >
              Add year
            </button>
          </div>

          <div class="bulk-group">
            <select v-model="bulkAffiliationId" class="filter-select">
              <option value="">Move to affiliation…</option>
              <option v-for="org in availableAffiliations" :key="org.id" :value="String(org.id)">{{ chartOrganizationLabel(org.name, org.organization_type) }}</option>
            </select>
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              :disabled="!bulkAffiliationId || bulkWorking"
              @click="bulkMoveAffiliation"
            >
              Move
            </button>
          </div>

          <div v-if="canBackofficeEdit" class="bulk-group">
            <select v-model="bulkClientStatusId" class="filter-select">
              <option value="">Set client status…</option>
              <option v-for="s in clientStatuses" :key="s.id" :value="String(s.id)">{{ s.label }}</option>
            </select>
            <button
              class="btn btn-secondary btn-sm"
              type="button"
              :disabled="!bulkClientStatusId || bulkWorking"
              @click="bulkSetClientStatus"
            >
              Set
            </button>
          </div>

          <div class="bulk-group">
            <button v-if="canBackofficeEdit" type="button" class="btn btn-secondary btn-sm" :disabled="bulkWorking" @click="openBulkProviderAssignment">Change provider…</button>
          </div>

          <div class="bulk-group">
            <button
              v-if="canSeeRenewalFlags"
              class="btn btn-primary btn-sm"
              type="button"
              :disabled="bulkWorking || bulkRenewalBusy"
              @click="bulkPushRenewals"
            >
              {{ bulkRenewalBusy ? 'Sending…' : 'Send needed updates' }}
            </button>

            <button
              v-if="selectedDevFillCount > 0"
              class="btn btn-danger btn-sm"
              type="button"
              :disabled="bulkWorking"
              @click="openBulkDeleteDevFillModal"
            >
              Delete Dev Fill ({{ selectedDevFillCount }})
            </button>
          </div>
        </div>
      </div>
      <table class="clients-table cm-clients-table" data-tour="clients-table">
        <thead>
          <tr>
            <th style="width: 34px;">
              <input type="checkbox" :checked="allPageSelected" @change.stop="toggleSelectAllPage($event)" />
            </th>
            <th class="cm-sortable col-initials" :aria-sort="ariaSortFor('initials')" @click="toggleColumnSort('initials')">
              {{ clientDisplayLabel }}
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('initials') }}</span>
            </th>
            <th
              v-if="usingServerPagination && columnPrefs.affiliation"
              class="cm-sortable"
              :aria-sort="ariaSortFor('agency_name')"
              @click="toggleColumnSort('agency_name')"
            >
              Agency
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('agency_name') }}</span>
            </th>
            <th
              v-if="columnPrefs.affiliation"
              class="cm-sortable"
              :aria-sort="ariaSortFor('organization_name')"
              @click="toggleColumnSort('organization_name')"
            >
              Affiliation
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('organization_name') }}</span>
            </th>
            <th
              v-if="columnPrefs.clientStatus"
              class="cm-sortable"
              :aria-sort="ariaSortFor('client_status_label')"
              @click="toggleColumnSort('client_status_label')"
            >
              Client Status
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('client_status_label') }}</span>
            </th>
            <th
              v-if="columnPrefs.provider"
              class="cm-sortable"
              :aria-sort="ariaSortFor('provider_name')"
              @click="toggleColumnSort('provider_name')"
            >
              Provider / Referred
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('provider_name') }}</span>
            </th>
            <th
              v-if="columnPrefs.submissionDate"
              class="cm-sortable"
              :aria-sort="ariaSortFor('submission_date')"
              @click="toggleColumnSort('submission_date')"
            >
              Submitted
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('submission_date') }}</span>
            </th>
            <th v-if="columnPrefs.paperwork">Document Status</th>
            <th
              v-if="columnPrefs.insurance"
              class="cm-sortable"
              :aria-sort="ariaSortFor('insurance_type_label')"
              @click="toggleColumnSort('insurance_type_label')"
            >
              Insurance
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('insurance_type_label') }}</span>
            </th>
            <th
              v-if="columnPrefs.lastActivity"
              class="cm-sortable"
              :aria-sort="ariaSortFor('last_activity_at')"
              @click="toggleColumnSort('last_activity_at')"
            >
              Last Activity
              <span class="cm-sort-indicator" aria-hidden="true">{{ sortIndicatorFor('last_activity_at') }}</span>
            </th>
            <th v-if="canSeeRenewalFlags && columnPrefs.renewal" class="col-renewal">Needs</th>
            <th v-if="canBackofficeEdit" class="col-demo">Demo</th>
            <th class="col-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr 
            v-for="client in pagedClients" 
            :key="client.id"
            @click="pinClientPanel(client)"
            @contextmenu="followUpTask?.openContextMenu($event, client)"
            class="client-row cm-client-row"
            :class="{ 'cm-client-row--inactive': isInactive(client), 'cm-client-row--active': quickViewClient?.id === client.id, 'cm-client-row--pinned': quickViewClient?.id === client.id && quickViewPinned }"
            :style="getClientRowStyle(client)"
          >
            <td class="select-cell" @click.stop>
              <input v-if="!isInactive(client)" type="checkbox" :checked="selectedIds.has(client.id)" @change.stop="toggleSelected(client.id)" />
              <input v-else-if="canSelectInactiveForMerge(client)" type="checkbox" :checked="inactiveMergeSelection.has(client.id)" :aria-label="`Compare inactive chart ${getClientDisplay(client)}`" @change.stop="toggleInactiveMerge(client)" />
            </td>
            <td
              data-label="Name" class="initials-cell col-initials"
              @click.stop="openClientDetail(client)"
              @mouseenter="scheduleQuickView(client)"
              @mouseleave="cancelQuickView"
              style="cursor:pointer;"
              :title="`${getClientDisplay(client)} — open profile`"
            >
              <ClientAgencyLogo :agency="clientAgencyBrand(client)" class="cm-client-agency-logo" />
              <span class="cm-initials-badge" :style="getInitialsStyle(client)">{{ getClientDisplay(client) }}</span>
              <span v-if="isInactive(client)" class="cm-inactive-badge">Inactive</span>
              <span
                v-if="nameDuplicateClientIds.has(client.id)"
                class="cm-dupe-chip"
                title="Another client at this tenant has the same first and last name"
              >Possible duplicate</span>
            </td>
            <td v-if="usingServerPagination && columnPrefs.affiliation" data-label="Agency">
              <span class="cm-affiliation-badge" :style="getAffiliationBadgeStyle(client)">
                {{ client.agency_name || '—' }}
              </span>
            </td>
            <td v-if="columnPrefs.affiliation" data-label="Affiliation">
              <a
                v-if="client.organization_slug && affiliationDisplayLabel(client) !== 'Office'"
                :href="`/${client.organization_slug}/dashboard`"
                target="_blank"
                rel="noopener"
                class="cm-affiliation-badge cm-affiliation-link"
                :style="getAffiliationBadgeStyle(client)"
                @click.stop
              >
                {{ affiliationDisplayLabel(client) }}
              </a>
              <span v-else class="cm-affiliation-badge" :style="getAffiliationBadgeStyle(client)">
                {{ affiliationDisplayLabel(client) }}
              </span>
            </td>
            <td
              v-if="columnPrefs.clientStatus" data-label="Status"
              @mouseenter="scheduleQuickView(client)"
              @mouseleave="cancelQuickView"
            >
              <span class="cm-status-pill" :style="getStatusPillStyle(client)">
                {{ formatClientStatus(client) }}
              </span>
            </td>
            <td v-if="columnPrefs.provider" data-label="Clinician">
              <button v-if="canBackofficeEdit && !isInactive(client)" type="button" class="cm-provider-label cm-provider-assign" :style="getProviderLabelStyle(client)" :aria-label="`${client.provider_name ? 'Manage' : 'Assign'} provider for ${getClientDisplay(client)}`" @click.stop="openDirectoryAssignment(client)">
                {{ client.provider_name || 'Unassigned' }}
              </button>
              <span v-else class="cm-provider-label" :style="getProviderLabelStyle(client)">
                {{ client.provider_name || 'Unassigned' }}
              </span>
              <span v-if="client.provider_name" :title="assignmentTooltip(client)" class="cm-referral-date">
                Assigned <template v-if="client.assigned_at || client.provider_assigned_at"> {{ formatDate(client.assigned_at || client.provider_assigned_at) }}</template>
              </span>
            </td>
            <td v-if="columnPrefs.submissionDate" data-label="Submitted">{{ formatDate(client.submission_date) }}</td>
            <td v-if="columnPrefs.paperwork" data-label="Paperwork">
              <span class="cm-doc-status" :class="`cm-doc-${getDocumentStatusTone(client)}`">
                <span class="cm-doc-icon" aria-hidden="true">{{ getDocumentStatusIcon(client) }}</span>
                {{ formatDocumentStatusSummary(client) }}
              </span>
            </td>
            <td v-if="columnPrefs.insurance" data-label="Coverage">{{ client.insurance_type_label || client.primary_insurer_name || '-' }}</td>
            <td v-if="columnPrefs.lastActivity" data-label="Activity">{{ formatDate(client.last_activity_at) || '-' }}</td>
            <td v-if="canSeeRenewalFlags && columnPrefs.renewal" class="renewal-cell col-renewal" @click.stop>
              <RenewalFlagsChips v-if="!client.renewalFlags?.paperPacketRoiSetup && !client.renewalFlags?.paperPacketVisionReview" :flags="client.renewalFlags" compact />
              <button
                v-if="client.renewalFlags?.paperPacketRoiSetup || client.renewalFlags?.paperPacketVisionReview"
                type="button"
                class="btn cm-packet-btn btn-xs cm-renewal-btn"
                @click.stop="openClientPaperProcessing(client)"
              >
                Process paper packet
              </button>
              <button
                v-else-if="client.renewalFlags?.needsClientRenewal"
                type="button"
                class="btn btn-primary btn-xs cm-renewal-btn"
                @click.stop="openClientRenewal(client)"
              >
                Review needs
              </button>
            </td>
            <td v-if="canBackofficeEdit" class="select-cell col-demo" @click.stop>
              <span v-if="Number(client.created_via_dev_fill)" class="cm-dev-fill-badge" title="Created via Dev Fill">Dev Fill</span>
              <span v-if="Number(client.is_demo)" title="Demo/test clients stay off official documents">Demo</span>
            </td>
            <td class="actions-cell col-actions" @click.stop @mouseenter="closeClientPanel()">
              <details class="cm-row-actions" @toggle="positionRowMenu" @click.stop @keydown.esc="$event.currentTarget.open=false">
                <summary class="btn btn-secondary btn-sm cm-kebab-btn" aria-label="More actions">⋮</summary>
              <div class="cm-action-menu" @click.capture="closeRowMenu($event)">
              <button v-if="isInactive(client)" type="button" class="btn btn-secondary btn-sm" @click.stop="openClientDetail(client)">Open client</button>
              <template v-else>
              <button type="button" class="btn btn-secondary btn-xs" @click.stop="followUpTask?.open(client);closeRowMenu($event)">Follow-up task</button>
              <button v-if="canUpdateCharts && requiresClientRecordImport(client)" type="button" class="btn btn-secondary btn-xs" @click.stop="openChartUpdates(client);closeRowMenu($event)">Bring up to date</button>
              <QuickPostClientToExchange v-if="canBackofficeEdit" :client="client" @posted="loadSideCounts" />
              <button v-if="canInvitePortal" @click.stop="openPortalInvites([client.id])" class="btn btn-secondary btn-xs">Invite to portal</button>
              <button @click.stop="openQuickView(client)" class="btn btn-primary btn-xs cm-view-btn" title="Quick preview">
                Preview
              </button>
              <button
                v-if="canSeeRenewalFlags && !columnPrefs.renewal"
                type="button"
                class="btn btn-secondary btn-xs"
                title="Client needs"
                @click.stop="openClientRenewal(client)"
              >
                Review needs
              </button>

                <button type="button" class="btn btn-secondary btn-sm" @click.stop="openClientDetail(client)">Open client</button>
                <button v-if="canBackofficeEdit" type="button" class="btn btn-secondary btn-sm" :aria-pressed="!!Number(client.is_demo)" @click.stop="toggleClientDemo(client,!Number(client.is_demo));closeRowMenu($event)">{{Number(client.is_demo)?'Demo: on — turn off':'Demo: off — turn on'}}</button>
                <div v-if="canMarkInactive" class="client-end-services"><button type="button" class="btn btn-danger btn-sm" @click.stop="terminationClient = client;closeRowMenu($event)">Mark inactive / final follow-up</button></div>
              </template>
              </div>
              </details>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    </template><!-- /v-else cmViewMode=clients -->

    <!-- Header dialogs belong to the workspace, regardless of the selected tab. -->
    <ClientUpdateModal :open="clientUpdateOpen" :agency-id="activeAgencyId" @close="clientUpdateOpen = false" @created="fetchClients" @sent="clientUpdateOpen = false" />
    <!-- Create Client Modal -->
    <ClientRecordsCreateModal v-if="showCreateModal && canUpdateCharts" :agencies="agenciesForCreate" :initial-agency-id="createAgencyEffectiveId || activeAgencyId" @close="showCreateModal=false" @created="fetchClients" @open-existing="openClientDetail" />
    <div v-if="showCreateModal && !canUpdateCharts" class="modal-overlay" @click.self="closeCreateModal">
      <div class="modal-content" @click.stop>
        <h3>Add client</h3>
        <p v-if="createdClientRecord" class="hint">Client #{{ createdClientRecord.id }} is saved. Continue below to finish importing, assigning, or posting this same client.</p>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div v-if="!createdClientRecord" class="form-group" role="group" aria-label="Client creation method">
          <button type="button" class="btn" :class="createMode === 'paste' ? 'btn-primary' : 'btn-secondary'" @click="createMode = 'paste'">Paste records</button>
          <button type="button" class="btn" :class="createMode === 'manual' ? 'btn-primary' : 'btn-secondary'" @click="createMode = 'manual'">Manual entry</button>
          <button type="button" class="btn" :class="createMode === 'fax' ? 'btn-primary' : 'btn-secondary'" @click="createMode = 'fax'">From fax</button>
          <button type="button" class="btn" :class="createMode === 'paper' ? 'btn-primary' : 'btn-secondary'" @click="createMode = 'paper'">School paper packet</button>
        </div>
        <form @submit.prevent="createClient">
          <fieldset :disabled="creating || !!createdClientRecord" style="border: 0; padding: 0; margin: 0; min-width: 0;">
          <section v-if="createMode === 'paste'" class="form-group">
            <p>Paste any records you have, review the client details, then choose how to save.</p>
            <label>Demographics</label>
            <textarea v-model="createRecords.demographics" rows="5" @blur="!newClient.full_name && createRecords.demographics.trim() && readCreateDemographics()" placeholder="Paste name, date of birth, contact details…"></textarea>
            <button type="button" class="btn btn-secondary" :disabled="parsingCreateDemographics || !createRecords.demographics.trim()" @click="readCreateDemographics">{{ parsingCreateDemographics ? 'Reading…' : 'Fill details from demographics' }}</button>
            <template v-for="section in createSupplementarySections" :key="section.key">
              <label>{{ section.label }}</label>
              <textarea v-model="createRecords[section.key]" rows="4" :placeholder="`Paste ${section.label.toLowerCase()}…`"></textarea>
            </template>
            <label>Intake</label>
            <textarea v-model="createRecords.intake" rows="5" placeholder="Paste the intake note…"></textarea>
            <label>Most recent treatment plan</label>
            <textarea v-model="createRecords.plan" rows="5" placeholder="Paste the most recent treatment plan…"></textarea>
            <small>Save the client to open the same section-by-section import, autosaved drafts, and payer verification used for existing clients. The provider is affiliated after import is finished.</small>
          </section>
          <ClientMatchingPreferences v-model="createMatchingPreferences" :max-selections="0" />
          <ClientSchedulePreferences v-model="createSchedule" />
          <div class="form-group">
            <label>Agency</label>
            <select v-if="canChooseCreateAgency" v-model="createAgencyId">
              <option value="" disabled>Select agency...</option>
              <option v-for="a in agenciesForCreate" :key="a.id" :value="String(a.id)">
                {{ a.name }}
              </option>
            </select>
            <input v-else :value="createAgencyName" disabled />
            <small v-if="!createAgencyEffectiveId">Unable to determine agency for this account.</small>
          </div>
          <div class="form-group">
            <label>Organization (School / Program / Learning / Clinical) *</label>
            <select v-model="newClient.organization_id" required>
              <option value="">Select organization...</option>
              <option v-for="org in availableOrganizations" :key="org.id" :value="org.id">
                {{ chartOrganizationLabel(org.name, org.organization_type) }}
              </option>
            </select>
            <small v-if="loadingOrganizations">Loading organizations…</small>
            <small v-else-if="!availableOrganizations.length">No affiliated organizations found for this agency.</small>
          </div>
          <div v-if="createMode === 'paper'" class="form-group"><p>Upload a school packet, review existing client matches, then process the packet from Client actions.</p><button type="button" class="btn btn-primary" :disabled="!selectedPaperSchoolSlug" @click="standalonePaperOpen=true">Upload school paper packet</button><p v-if="!selectedPaperSchoolSlug">Select a school above.</p></div>
          <FaxClientIntake v-if="createMode === 'fax'" :agency-id="createAgencyEffectiveId" :organization-id="newClient.organization_id" :received-source="receivedFaxSource" @change="onFaxChange" />
          <div class="form-group">
            <label>Client Type *</label>
            <select v-model="newClient.client_type" required>
              <option value="" disabled>Select client type...</option>
              <option v-for="opt in allowedCreateClientTypes" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
            <small>
              Choose the workspace and client type for the service this client will receive.
            </small>
            <small v-if="!(allowedCreateClientTypes || []).length" style="color: var(--danger, #d92d20);">
              No client types are enabled for this agency. Configure affiliations and portal variant first.
            </small>
          </div>
          <div class="form-group">
            <label>Full name</label>
            <input v-model="newClient.full_name" type="text" @blur="fillCreateInitials" />
          </div>
          <div class="form-group">
            <label>Date of birth</label><input v-model="newClient.date_of_birth" type="date" />
          </div>
          <div class="form-group">
            <label>Initials *</label>
            <input 
              v-model="newClient.initials" 
              type="text" 
              required 
              maxlength="10"
              placeholder="Abc Def"
            />
            <small>Case is preserved (max 10 characters).</small>
          </div>
          <div class="form-group">
            <label>Provider</label>
            <select v-model="newClient.provider_id" :disabled="!canBackofficeEdit || providerOptionsLoading || !newClient.organization_id">
              <option :value="null">Not assigned</option>
              <option v-for="provider in availableProvidersForOrg" :key="provider.id" :value="provider.id">
                {{ provider.first_name }} {{ provider.last_name }}
              </option>
            </select>
            <small v-if="providerOptionsLoading">Loading provider schedules…</small>
            <small v-else-if="newClient.organization_id && (availableProvidersForOrg || []).length === 0">
              No providers found for this organization.
            </small>
          </div>
          <div class="form-group" v-if="newClient.provider_id && selectedOrgIsSchool">
            <label>Provider available day (optional)</label>
            <select v-model="newClient.service_day">
              <option value="">Select day…</option>
              <option v-for="d in availableServiceDays" :key="d" :value="d">{{ d }}</option>
            </select>
            <small v-if="selectedProviderDayAssignment">
              Slots: <strong>{{ selectedProviderDayAssignment.slots_available }}</strong> / {{ selectedProviderDayAssignment.slots_total }}
              <span v-if="Number(selectedProviderDayAssignment.slots_available) <= 0" style="color: var(--danger, #d92d20);">
                (Over capacity if you add another current client)
              </span>
            </small>
            <small v-else>Days are sourced from the provider’s schedule for this organization.</small>
          </div>
          <div v-if="newClient.provider_id && newClient.client_type !== 'learning'" class="form-group">
            <label for="create-client-alert">Client Alert <span class="hint">(optional, for the person receiving this client)</span></label>
            <textarea
              id="create-client-alert"
              v-model="newClient.client_alert"
              rows="3"
              maxlength="2000"
              placeholder="Optional referral note for the assignee. Example: no contact info, please inquire with school client or referral contact for contact info."
            />
          </div>
          <div class="form-group">
            <label>Client Status</label>
            <select v-model="newClient.client_status_id">
              <option :value="null">—</option>
              <option v-for="s in clientStatuses" :key="s.id" :value="s.id">{{ s.label }}</option>
            </select>
          </div>
          <div class="form-group">
            <label>Insurance (optional)</label>
            <select v-model="newClient.insurance_type_id" :disabled="createInsuranceLoading">
              <option :value="null">Not recorded</option>
              <option v-for="it in createInsuranceTypes" :key="it.id" :value="it.id">{{ it.label }}</option>
            </select>
            <small v-if="createInsuranceLoading">Loading insurance types…</small>
            <small v-else-if="createInsuranceError">{{ createInsuranceError }}</small>
          </div>
          <div class="form-group">
            <label>Referral Date</label>
            <input v-model="newClient.referral_date" type="date" />
            <small>Defaults to today.</small>
          </div>
          <div class="form-group">
            <label>Document Date</label>
            <input v-model="newClient.doc_date" type="date" />
            <small>Optional. Tracks the effective date for the current paperwork status.</small>
          </div>
          <div class="form-group" v-if="selectedOrgIsSchool">
            <label>Document delivery method</label>
            <select v-model="newClient.paperwork_delivery_method_id" :disabled="deliveryMethodsLoading">
              <option :value="null">—</option>
              <option v-for="m in deliveryMethods" :key="m.id" :value="m.id">{{ m.label }}</option>
            </select>
            <small>How paperwork was obtained (e.g., emailed, sent home, portal, school email, unknown).</small>
          </div>
          <div class="form-group">
            <label>Client primary language</label>
            <select
              class="filter-select"
              :value="newClient.primary_client_language || ''"
              :disabled="languagesLoading"
              @change="handleLanguageSelectChange('client', $event)"
            >
              <option value="">—</option>
              <option v-for="l in languageOptions" :key="l.id" :value="l.label">{{ l.label }}</option>
              <option value="__add__">Add language…</option>
            </select>
            <div v-if="addingLanguageFor === 'client'" style="margin-top: 8px; display: flex; gap: 8px; align-items: center;">
              <input v-model="newLanguageLabel" type="text" placeholder="Enter language (e.g., Haitian Creole)" />
              <button class="btn btn-primary btn-sm" type="button" :disabled="savingLanguage || !newLanguageLabel.trim()" @click="saveNewLanguage('client')">
                {{ savingLanguage ? 'Saving…' : 'Save' }}
              </button>
              <button class="btn btn-secondary btn-sm" type="button" :disabled="savingLanguage" @click="cancelAddLanguage">
                Cancel
              </button>
            </div>
          </div>
          <div class="form-group">
            <label>Guardian primary language</label>
            <select
              class="filter-select"
              :value="newClient.primary_parent_language || ''"
              :disabled="languagesLoading"
              @change="handleLanguageSelectChange('guardian', $event)"
            >
              <option value="">—</option>
              <option v-for="l in languageOptions" :key="l.id" :value="l.label">{{ l.label }}</option>
              <option value="__add__">Add language…</option>
            </select>
            <div v-if="addingLanguageFor === 'guardian'" style="margin-top: 8px; display: flex; gap: 8px; align-items: center;">
              <input v-model="newLanguageLabel" type="text" placeholder="Enter language (e.g., Haitian Creole)" />
              <button class="btn btn-primary btn-sm" type="button" :disabled="savingLanguage || !newLanguageLabel.trim()" @click="saveNewLanguage('guardian')">
                {{ savingLanguage ? 'Saving…' : 'Save' }}
              </button>
              <button class="btn btn-secondary btn-sm" type="button" :disabled="savingLanguage" @click="cancelAddLanguage">
                Cancel
              </button>
            </div>
          </div>
          <div v-if="selectedOrgIsSchool" class="form-group">
            <label>School Year</label>
            <select v-model="newClient.school_year">
              <option value="">Select school year…</option>
              <option v-for="sy in newClientSchoolYearOptions" :key="sy" :value="sy">{{ sy }}</option>
            </select>
            <small>Optional. Format: YYYY-YYYY</small>
          </div>
          <div v-if="selectedOrgIsSchool" class="form-group">
            <label>Grade</label>
            <select v-model="newClient.grade" class="filter-select">
              <option v-for="o in STANDARD_GRADE_SELECT_OPTIONS" :key="`nc-grade-${o.value}`" :value="o.value">{{
                o.label
              }}</option>
            </select>
            <small>Optional. Uses K and 1st–12th; school-year rollover advances to the next grade when applicable.</small>
          </div>
          <div class="form-group">
            <label class="checkbox-label" style="display:flex; align-items:center; gap: 8px;">
              <input type="checkbox" v-model="newClient.skills" />
              <span>Skills client</span>
            </label>
            <small>Marks this client as eligible for Skills Groups.</small>
          </div>
          <div class="form-group">
            <label>Submission Date *</label>
            <input v-model="newClient.submission_date" type="date" required />
          </div>
          <div v-if="false" class="form-group">
            <label>Document Status</label>
            <div class="hint" style="margin-bottom: 6px;">
              Select which items are <strong>Needed</strong>. When none are needed, status is <strong>Completed</strong>.
            </div>
            <div style="padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-alt);">
              <div class="check-row" style="margin-bottom: 6px;">
                <label class="check-left">
                  <input type="checkbox" :checked="createDocsIsCompleted" disabled />
                  <span class="check-label"><strong>Completed</strong></span>
                </label>
                <div class="check-right">
                  <span v-if="createDocsIsCompleted" class="badge badge-success">Yes</span>
                  <span v-else class="badge badge-secondary">No</span>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="creating || !createPaperworkStatuses.length"
                    @click="markCreateDocsCompleted"
                    style="margin-left: 10px;"
                  >
                    Mark completed
                  </button>
                </div>
              </div>

              <div v-if="createPaperworkStatusesLoading" class="hint">Loading…</div>
              <div v-else-if="createPaperworkStatusesError" class="error" style="margin: 0;">{{ createPaperworkStatusesError }}</div>
              <div v-else>
                <div v-for="s in createPaperworkStatuses" :key="s.id" class="check-row">
                  <label class="check-left">
                    <input
                      type="checkbox"
                      :disabled="creating"
                      :checked="createDocsNeededIds.includes(Number(s.id))"
                      @change="toggleCreateDocNeeded(s.id, $event)"
                    />
                    <span class="check-label">{{ s.label }}</span>
                  </label>
                  <div class="check-right">
                    <span v-if="createDocsNeededIds.includes(Number(s.id))" class="badge badge-warning">Needed</span>
                    <span v-else class="badge badge-secondary">Received</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
          </fieldset>
          <label v-if="createdClientRecord && createOutcome === 'assign' && canBackofficeEdit" class="form-group">
            Provider for this saved client
            <select v-model="newClient.provider_id" :disabled="creating">
              <option :value="null">Select provider…</option>
              <option v-for="provider in availableProvidersForOrg" :key="provider.id" :value="provider.id">{{ provider.first_name }} {{ provider.last_name }}</option>
            </select>
          </label>
          <div class="modal-actions">
            <button type="button" @click="closeCreateModal" :disabled="creating" class="btn btn-secondary">{{ createdClientRecord ? 'Close' : 'Cancel' }}</button>
            <button v-if="createdClientRecord" type="submit" class="btn btn-primary" :disabled="creating">{{ creating ? 'Saving…' : 'Continue saving this client' }}</button>
            <template v-else>
              <button type="submit" class="btn btn-primary" :disabled="!canSubmitCreate || !newClient.provider_id" @click="createOutcome = 'assign'">Assign and save</button>
              <button v-if="canBackofficeEdit" type="submit" class="btn btn-secondary" :disabled="!canSubmitCreate" @click="createOutcome = 'unassigned'">Save unassigned</button>
              <button v-if="canBackofficeEdit && canSeeClientExchange" type="submit" class="btn btn-primary" :disabled="!canSubmitCreate" @click="createOutcome = 'exchange'">Save and post to exchange</button>
            </template>
          </div>
        </form>
      </div>
    </div>

    <ClientEhrBringUpToDatePanel
      v-if="createdClientRecord && createMode === 'paste'"
      :open="showCreatedRecordsImport" :client-id="createdClientRecord.id" :agency-id="createdClientRecord.agency_id || createAgencyEffectiveId"
      :client-label="newClient.full_name || newClient.initials" :initial-texts="createRecords" creation-flow require-verified-payers
      @close="showCreatedRecordsImport = false" @imported="onCreatedRecordsImported"
    />

    <ClientChartUpdateModal v-if="chartUpdateClient" :initial-client="chartUpdateClient" :agency-id="effectiveAgencyScopeId" :selected-clients="chartUpdateQueue" @close="closeChartUpdates" @updated="fetchClients" />

    <!-- Rollover Modal (extra confirmation gates) -->
    <div v-if="showRolloverModal" class="modal-overlay" @click.self="closeRolloverModal">
      <div class="modal-content" @click.stop style="max-width: 720px;">
        <h3>{{ rolloverAction === 'reset_docs' ? 'Reset Documentation' : 'Add Clients to Next School Year' }}</h3>
        <p style="margin-top: 6px; color: var(--text-secondary);">
          <template v-if="rolloverAction === 'reset_docs'">
            This is a high-impact action. It will reset documentation status for many clients at once (sets paperwork to “New Docs” and clears delivery/doc dates).
          </template>
          <template v-else>
            This adds the next school year to each client without replacing their current school year.
            Prior-year membership stays; paperwork is reset to “New Docs” for the upcoming year.
          </template>
        </p>

        <div v-if="rolloverAction !== 'reset_docs'" class="form-group" style="margin-top: 12px;">
          <label>To School Year</label>
          <input :value="normalizeSchoolYearLabel(nextSchoolYear)" disabled />
          <small>Target year is calculated automatically.</small>
        </div>

        <div class="form-group">
          <label>Scope</label>
          <select v-model="rolloverScope">
            <option v-if="organizationFilter" value="selected">Selected affiliation only</option>
            <option value="all">All affiliations</option>
          </select>
          <small v-if="organizationFilter && rolloverScope === 'selected'">
            Will rollover clients in: <strong>{{ selectedAffiliation?.name || 'selected affiliation' }}</strong>
          </small>
          <small v-else-if="rolloverScope === 'all'">
            Will rollover all non-archived clients you have access to.
          </small>
        </div>

        <div class="modal-actions" style="justify-content: flex-start; gap: 10px; margin-top: 8px;">
          <button class="btn btn-secondary" type="button" :disabled="rolloverWorking" @click="runRolloverPreview">
            {{ rolloverWorking ? 'Previewing…' : 'Preview impact' }}
          </button>
          <span v-if="rolloverPreview" class="muted">
            Preview: <strong>{{ Number(rolloverPreview?.willUpdate || 0) }}</strong> client(s) will be updated.
          </span>
        </div>

        <div v-if="rolloverPreview" style="margin-top: 14px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-alt);">
          <div style="color: var(--text-secondary); font-size: 13px;">
            <template v-if="rolloverAction === 'reset_docs'">
              Confirm you want to reset documentation for <strong>{{ Number(rolloverPreview?.willUpdate || 0) }}</strong> client(s).
            </template>
            <template v-else>
              Confirm you want to <strong>add</strong>
              <strong>{{ normalizeSchoolYearLabel(nextSchoolYear) }}</strong>
              to <strong>{{ Number(rolloverPreview?.willUpdate || 0) }}</strong> client(s)
              (current school year is kept).
            </template>
          </div>
          <div style="margin-top: 10px;">
            <label style="display: flex; gap: 8px; align-items: center;">
              <input type="checkbox" v-model="rolloverConfirmChecked" />
              <span v-if="rolloverAction === 'reset_docs'">I understand this will reset documentation status to “New Docs”.</span>
              <span v-else>I understand this will reset paperwork fields to “New Docs”.</span>
            </label>
          </div>
          <div class="form-group" style="margin-top: 10px;">
            <label>Type to confirm</label>
            <input v-model="rolloverConfirmText" type="text" :placeholder="rolloverConfirmPhrase" />
            <small>Required: <strong>{{ rolloverConfirmPhrase }}</strong></small>
          </div>
        </div>

        <div class="modal-actions" style="margin-top: 14px;">
          <button type="button" class="btn btn-secondary" :disabled="rolloverWorking" @click="closeRolloverModal">
            Cancel
          </button>
          <button
            type="button"
            class="btn btn-danger"
            :disabled="!canExecuteRollover || rolloverWorking"
            @click="executeRollover"
          >
            {{ rolloverWorking ? 'Working…' : (rolloverAction === 'reset_docs' ? 'Reset docs' : 'Add school year') }}
          </button>
        </div>
      </div>
    </div>

    <!-- Delete Imported Clients Modal (superadmin only) -->
    <div v-if="showDeleteImportedModal" class="modal-overlay" @click.self="closeDeleteImportedModal">
      <div class="modal-content" @click.stop style="max-width: 720px;">
        <h3>Delete Imported Clients</h3>
        <p style="margin-top: 6px; color: var(--text-secondary);">
          This will permanently delete clients that were created via bulk import (<code>source = BULK_IMPORT</code>) for the currently selected agency.
        </p>

        <div class="form-group" style="margin-top: 12px;">
          <label>Agency</label>
          <input :value="String(activeAgencyId || '')" disabled />
          <small>Uses the active agency from the header context.</small>
        </div>

        <div class="modal-actions" style="justify-content: flex-start; gap: 10px; margin-top: 8px;">
          <button class="btn btn-secondary" type="button" :disabled="deleteImportedWorking || !activeAgencyId" @click="runDeleteImportedPreview">
            {{ deleteImportedWorking ? 'Previewing…' : 'Preview impact' }}
          </button>
          <span v-if="deleteImportedPreview" class="muted">
            Preview: <strong>{{ Number(deleteImportedPreview?.willDeleteClients || 0) }}</strong> client(s) will be deleted.
          </span>
        </div>

        <div v-if="deleteImportedPreview" style="margin-top: 14px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-alt);">
          <div style="color: var(--text-secondary); font-size: 13px;">
            Confirm you want to delete <strong>{{ Number(deleteImportedPreview?.willDeleteClients || 0) }}</strong> bulk-imported client(s).
          </div>
          <div style="margin-top: 10px;">
            <label style="display: flex; gap: 8px; align-items: center;">
              <input type="checkbox" v-model="deleteImportedConfirmChecked" />
              <span>I understand this permanently deletes client records.</span>
            </label>
          </div>
          <div class="form-group" style="margin-top: 10px;">
            <label>Type to confirm</label>
            <input v-model="deleteImportedConfirmText" type="text" :placeholder="deleteImportedConfirmPhrase" />
            <small>Required: <strong>{{ deleteImportedConfirmPhrase }}</strong></small>
          </div>
        </div>

        <div class="modal-actions" style="margin-top: 14px;">
          <button type="button" class="btn btn-secondary" :disabled="deleteImportedWorking" @click="closeDeleteImportedModal">
            Cancel
          </button>
          <button
            type="button"
            class="btn btn-danger"
            :disabled="!canExecuteDeleteImported || deleteImportedWorking"
            @click="executeDeleteImported"
          >
            {{ deleteImportedWorking ? 'Deleting…' : 'Delete imported clients' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Bulk Dev Fill delete modal -->
    <div v-if="showBulkDeleteDevFillModal" class="modal-overlay" @click.self="closeBulkDeleteDevFillModal">
      <div class="modal-content" style="max-width: 560px;" @click.stop>
        <h3>Delete {{ selectedDevFillCount }} Dev Fill client{{ selectedDevFillCount === 1 ? '' : 's' }}</h3>
        <p class="muted" style="margin-top: 8px;">
          Dev Fill records can be permanently removed. Real (non–Dev Fill) clients must be compliance-archived instead.
        </p>
        <div v-if="bulkDeleteDevFillPreview?.requiresConfirmation" class="warning-box" style="margin-top: 12px;">
          <strong>Affiliated records found.</strong>
          <p style="margin: 8px 0 0;">Some selected clients have linked guardians or siblings. Confirm to delete all related Dev Fill records together.</p>
          <ul style="margin: 8px 0 0 18px;">
            <li v-for="p in bulkDeleteDevFillPreview.previews" :key="p.client.id">
              {{ p.client.label }}
              <span v-if="p.guardians?.length"> — {{ p.guardians.length }} guardian(s)</span>
            </li>
          </ul>
          <label style="display: flex; gap: 8px; margin-top: 10px; align-items: flex-start;">
            <input v-model="bulkDeleteDevFillConfirmCascade" type="checkbox" />
            <span>Delete all related Dev Fill guardians and clients</span>
          </label>
        </div>
        <div v-if="bulkDeleteDevFillError" class="error" style="margin-top: 10px;">{{ bulkDeleteDevFillError }}</div>
        <div class="modal-actions" style="margin-top: 14px;">
          <button type="button" class="btn btn-secondary" :disabled="bulkDeleteDevFillWorking" @click="closeBulkDeleteDevFillModal">Cancel</button>
          <button
            type="button"
            class="btn btn-danger"
            :disabled="bulkDeleteDevFillWorking || (bulkDeleteDevFillPreview?.requiresConfirmation && !bulkDeleteDevFillConfirmCascade)"
            @click="confirmBulkDeleteDevFill"
          >
            {{ bulkDeleteDevFillWorking ? 'Deleting…' : 'Permanently delete' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Duplicate / archived client modal -->
    <div v-if="dupesModalOpen" class="modal-overlay" @click.self="closeDupesModal">
      <div class="modal-content" @click.stop style="max-width: 860px;">
        <h3>{{ dupesCanForceCreate ? 'Inactive client found' : 'Similar client code found' }}</h3>
        <p style="margin-top: 6px; color: var(--text-secondary);">
          We found one or more clients with the same code in the database. If it’s the same student, reopen enrollment instead of creating a duplicate.
        </p>

        <div style="margin-top: 12px; overflow-x: auto;">
          <table class="clients-table" style="min-width: 780px;">
            <thead>
              <tr>
                <th>Agency</th>
                <th>Affiliation</th>
                <th>Prior Provider</th>
                <th>Client Status</th>
                <th>Inactive?</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="m in dupesMatches" :key="m.clientId">
                <td>{{ m.agencyName || '-' }}</td>
                <td>{{ m.organizationName || '-' }}</td>
                <td>{{ m.providerName || '-' }}</td>
                <td>{{ m.clientStatusLabel || '-' }}</td>
                <td>{{ String(m.workflowStatus || '').toUpperCase() === 'ARCHIVED' ? 'Yes' : 'No' }}</td>
                <td>
                  <button
                    class="btn btn-primary btn-sm"
                    type="button"
                    :disabled="String(m.workflowStatus || '').toUpperCase() !== 'ARCHIVED'"
                    @click="unarchiveMatch(m)"
                  >
                    Reopen enrollment
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="modal-actions" style="margin-top: 14px;">
          <button type="button" class="btn btn-secondary" @click="closeDupesModal">Close</button>
          <button
            v-if="dupesCanForceCreate"
            type="button"
            class="btn btn-primary"
            :disabled="creating"
            @click="createClientAnyway"
          >
            {{ creating ? 'Creating…' : 'Create new anyway' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Bulk Import Modal -->
    <BulkClientImporter
      v-if="showBulkImportModal"
      @close="showBulkImportModal = false"
      @imported="handleBulkImported"
    />

    <!-- Superadmin: Hidden Tenants Settings Modal -->
    <div v-if="showHiddenTenantsModal" class="modal-overlay" @click.self="showHiddenTenantsModal = false">
      <div class="modal-content" @click.stop style="max-width: 480px;">
        <h3 style="margin-bottom: 4px;">Platform Tenant Visibility</h3>
        <p style="color: var(--text-secondary); font-size: 13px; margin-bottom: 16px;">
          Choose which tenants appear in the platform-wide client list. Hidden tenants are excluded by default; you can still filter to them individually.
        </p>
        <div style="display: flex; flex-direction: column; gap: 4px; max-height: 320px; overflow-y: auto;">
          <label
            v-for="tenant in allTenantFilters"
            :key="tenant.id"
            class="columns-item"
            style="padding: 8px 10px; border-radius: 8px; background: var(--bg-alt);"
          >
            <input
              type="checkbox"
              :checked="!hiddenTenantIds.has(Number(tenant.id))"
              @change="toggleHiddenTenant(tenant.id, $event)"
            />
            <span style="font-weight: 500;">{{ tenant.name }}</span>
          </label>
        </div>
        <div class="modal-actions" style="margin-top: 16px; justify-content: flex-end;">
          <button type="button" class="btn btn-secondary" @click="showHiddenTenantsModal = false">Done</button>
        </div>
      </div>
    </div>

    <!-- Shared with the public demo; hover/pin behavior stays in the shared composable. -->
    <ClientFollowUpTask ref="followUpTask" :agency-id="effectiveAgencyScopeId" />
    <ClientQuickLook can-follow-up :client="quickViewClient" :pinned="quickViewPinned" :can-edit="canBackofficeEdit" :can-assign="canBackofficeEdit"
      :presentation="{ getInitialsStyle, getClientDisplay, getStatusPillStyle, formatClientStatus, affiliationDisplayLabel, formatDate, getDocumentStatusTone, getDocumentStatusIcon, formatDocumentStatusSummary, roiExpiryClass }"
      @enter="cancelQuickViewClose" @leave="scheduleQuickViewClose" @close="closeClientPanel"
      @follow-up="followUpTask?.open($event)" @client-contextmenu="(event, client) => followUpTask?.openContextMenu(event, client)"
      @open="openClientDetail" @edit-status="startEditStatus" @assign-provider="openDirectoryAssignment" />

    <BulkClientProviderAssignment v-if="bulkProviderClients && canBackofficeEdit" :clients="bulkProviderClients" :initial-agency-id="effectiveAgencyScopeId" @close="bulkProviderClients=null" @updated="onBulkProvidersUpdated" />
    <div v-if="directoryAssignmentClient && canBackofficeEdit" class="modal-overlay cm-provider-assign-overlay" @click.self="closeDirectoryAssignment" @keydown.esc.stop.prevent="closeDirectoryAssignment">
      <section ref="directoryAssignmentDialog" class="modal-content cm-provider-dialog" role="dialog" aria-modal="true" aria-labelledby="directory-assignment-title" tabindex="-1">
        <header class="cm-provider-dialog-header">
          <div><h3 id="directory-assignment-title">Providers · {{ getClientDisplay(directoryAssignmentClient) }}</h3><p>{{ directoryAssignmentAgencyName }}</p></div>
          <button type="button" class="btn btn-secondary" @click="closeDirectoryAssignment">Close</button>
        </header>
        <ClientServiceEnrollments ref="directoryAssignmentEditor" :key="`${directoryAssignmentClient.id}:${directoryAssignmentAgencyId}`" :client-id="directoryAssignmentClient.id" :agency-id="directoryAssignmentAgencyId" :start-assigning="true" @updated="onDirectoryAssignmentUpdated" />
      </section>
    </div>

    <dialog v-if="manualMergeCharts" ref="manualMergeDialog" class="cm-merge-dialog" aria-label="Merge selected accounts"
      @cancel.prevent="closeManualMerge">
      <ClientNameDuplicatesPanel :selected-records="manualMergeCharts" @open-client="openManualMergeChart"
        @close="closeManualMerge" @merged="finishManualMerge" @busy="manualMergeBusy = $event" />
    </dialog>

    <IdentityReviewDrawer
      v-if="identityReviewMode"
      persona="clients"
      :mode="identityReviewMode"
      :agency-id="effectiveAgencyScopeId"
      @close="identityReviewMode = null"
      @changed="fetchClients"
      @open-client="identityReviewMode = null; openClientDetail($event)"
    />

    <ClientRenewalPushModal
      v-if="renewalModalClient?.id"
      :open="renewalModalOpen"
      :client-id="renewalModalClient.id"
      :agency-id="renewalModalClient.agency_id"
      :roi-expires-at="renewalModalClient.roi_expires_at"
      :school-name="renewalModalClient.organization_type === 'school' ? renewalModalClient.organization_name : ''"
      :agency-name="renewalModalClient.agency_name || 'ITSCO'"
      :client-initials="renewalModalClient.initials || ''"
      :initial-options="renewalModalClient.renewalFlags?.recommended || null"
      @close="closeClientRenewal"
      @sent="() => { closeClientRenewal(); fetchClients(); }"
    />

  </div>
  <ClientTerminationDialog v-if="terminationClient" :key="terminationClient.id" :client-id="Number(terminationClient.id)" :client-name="getClientDisplay(terminationClient)" :agency-id="Number(terminationClient.agency_id)" @close="terminationClient = null" @saved="terminationClient = null; fetchClients(); loadSideCounts()" />
  <ReferralUpload v-if="standalonePaperOpen && selectedPaperSchoolSlug" :organization-slug="selectedPaperSchoolSlug" @close="standalonePaperOpen=false" @submitted="onPaperUploaded" />
</template>

<script setup>
import { createScopedListRead } from '../../services/scopedListRead';
import { offersAssignmentService, chartOrganizationLabel } from '../../utils/clientRosterContext.js';
import ClientQuickLook from '../../components/clients/ClientQuickLook.vue';
import ClientTerminationDialog from '../../components/admin/ClientTerminationDialog.vue';
import InactiveClientsPanel from '../../components/admin/InactiveClientsPanel.vue';
import ClientFollowUpTask from '../../components/clients/ClientFollowUpTask.vue';
import ClientServiceEnrollments from '../../components/admin/ClientServiceEnrollments.vue';
import BulkClientProviderAssignment from '../../components/admin/BulkClientProviderAssignment.vue';
import { useClientQuickLook } from '../../composables/useClientQuickLook.js';
import ClientPortalInviteDialog from '../../components/clients/ClientPortalInviteDialog.vue';
import PostClientToExchangeButton from '../../components/clientExchange/PostClientToExchangeButton.vue';
const ReferralUpload = defineAsyncComponent(() => import('../../components/school/ReferralUpload.vue'));
import FaxClientIntake from '../../components/clients/FaxClientIntake.vue';
import AuricWellBrand from '../../components/auricwell/AuricWellBrand.vue';
import '../../styles/auricwellClients.css';
import { ref, reactive, computed, nextTick, onMounted, onBeforeUnmount, watch, defineAsyncComponent } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import { useAgencyStore } from '../../store/agency';
import api from '../../services/api';
import BulkClientImporter from '../../components/admin/BulkClientImporter.vue';
import { loadEnrollmentRows } from '../../utils/enrollmentPresentation.js';
import OfficeIntakeQueuePanel from '../../components/admin/OfficeIntakeQueuePanel.vue';
import ClientExchangePanel from '../../components/clientExchange/ClientExchangePanel.vue';
import ClientNameDuplicatesPanel from '../../components/admin/ClientNameDuplicatesPanel.vue';
import IdentityReviewDrawer from '../../components/admin/IdentityReviewDrawer.vue';
import ClientDisplayModeToggle from '../../components/admin/ClientDisplayModeToggle.vue';
import { useClientDisplayMode } from '../../composables/useClientDisplayMode.js';
import { STANDARD_GRADE_SELECT_OPTIONS, normalizeGradeForSave } from '../../utils/clientGrade.js';
import { useRouteTenantAgencyId } from '../../composables/useRouteTenantAgencyId.js';
import { canSeeClientExchangeNav, clientExchangePath } from '../../utils/clientExchangeNav.js';
import {
  rowAccentStyle,
  affiliationBadgeStyle,
  affiliationDisplayLabel,
  initialsStyle,
  statusPillStyle,
  documentStatusTone,
  summarizeClients,
  clientStatusTone,
  hashHue,
  colorFromHue
} from '../../utils/clientManagementVisuals.js';
import { parseClientManagementSearch, matchesParsedSearch, SEARCH_HINTS } from '../../utils/clientManagementSearch.js';
import ClientEhrBringUpToDatePanel from '../../components/admin/clientChart/ClientEhrBringUpToDatePanel.vue';
import ClientChartUpdateModal from '../../components/admin/clientChart/ClientChartUpdateModal.vue';
import { requiresClientRecordImport } from '../../utils/clientRecordImport.js';
import ClientRecordsCreateModal from '../../components/admin/clientChart/ClientRecordsCreateModal.vue';
import ClientAgencyLogo from '../../components/clients/ClientAgencyLogo.vue';
import ClientMatchingPreferences from '../../components/public/ClientMatchingPreferences.vue';
import ClientSchedulePreferences from '../../components/clientExchange/ClientSchedulePreferences.vue';
import { normalizeExchangeSchedule } from '../../utils/clientExchangeSchedule.js';
import QuickPostClientToExchange from '../../components/clientExchange/QuickPostClientToExchange.vue';
import { generatedClientInitials } from '../../utils/clientInitials';
import { finishClientCreation } from '../../utils/clientCreationOutcome.js';
import ClientRenewalPushModal from '../../components/admin/ClientRenewalPushModal.vue';
import ClientUpdateModal from '../../components/admin/ClientUpdateModal.vue';
import RenewalFlagsChips from '../../components/admin/RenewalFlagsChips.vue';
import { clientManagementWorkspaceKey, rememberClientManagementWorkspace, readClientManagementWorkspace, isActiveClientManagementProvider } from '../../utils/clientManagementWorkspace.js';

const authStore = useAuthStore();
const agencyStore = useAgencyStore();
const route = useRoute();
const router = useRouter();
const workspacePath = route.path;

const canSeeClientExchange = computed(() => canSeeClientExchangeNav(authStore.user?.role));
const clientExchangeLink = computed(() => clientExchangePath(route.params?.organizationSlug));
const searchHints = SEARCH_HINTS;

// View-mode switcher: 'clients' | 'intakes' | 'exchange' | 'duplicates'
const cmViewMode = ref('clients');
const terminationClient = ref(null);
const identityReviewMode = ref(null);
const pendingIntakeCount = ref(0);
const exchangeListingCount = ref(0);
const nameDuplicateGroupCount = ref(0);
const nameDuplicateClientIds = ref(new Set());
const { quickViewClient, quickViewPinned, pinClientPanel, closeClientPanel, openQuickView,
  scheduleQuickView, cancelQuickView, cancelQuickViewClose, scheduleQuickViewClose } = useClientQuickLook();
const directoryAssignmentClient = ref(null);
const directoryAssignmentEditor = ref(null);
const directoryAssignmentDialog = ref(null);
const directoryAssignmentAgencyId = computed(() => Number(effectiveAgencyScopeId.value || directoryAssignmentClient.value?.agency_id));
const directoryAssignmentAgencyName = computed(() => {
  const id = directoryAssignmentAgencyId.value;
  return [...(agencyStore.agencies || []), ...(agencyStore.userAgencies || [])].find(agency => Number(agency.id) === id)?.name || directoryAssignmentClient.value?.agency_name || 'Agency';
});
let directoryAssignmentTrigger = null;
async function openDirectoryAssignment(client) {
  if (!canBackofficeEdit.value || !Number(client?.id) || !Number(effectiveAgencyScopeId.value || client.agency_id)) return;
  directoryAssignmentTrigger = document.activeElement;
  cancelQuickView();
  closeClientPanel();
  directoryAssignmentClient.value = client;
  await nextTick();
  directoryAssignmentDialog.value?.focus();
}
function closeDirectoryAssignment() {
  if (directoryAssignmentEditor.value?.prepareLeave?.() === false) return;
  directoryAssignmentClient.value = null;
  if (directoryAssignmentTrigger?.isConnected) directoryAssignmentTrigger.focus();
}
async function onDirectoryAssignmentUpdated() {
  await fetchClients({ background: true });
}

let sideCountVersion = 0;
async function loadSideCounts() {
  const version = ++sideCountVersion;
  const selectedAgency = effectiveAgencyScopeId.value;
  const agencyIds = directoryAgencyIds.value;
  const demo = devFillFilter.value || 'all';
  const [intake, exchange, duplicates] = await Promise.allSettled([
    cmViewMode.value === 'intakes'
      ? Promise.resolve(null)
      : loadEnrollmentRows(api, '/client-exchange/pending-office-clients', agencyIds, demo, { includeSchool: 'true' }),
    activeAgencyId.value ? api.get('/client-exchange/listings', {
      params: { agencyId: selectedAgency || activeAgencyId.value }, skipGlobalLoading: true
    }) : Promise.resolve(null),
    canBackofficeEdit.value ? api.get('/clients/name-duplicates', {
      params: selectedAgency ? { agencyId: selectedAgency } : {}, skipGlobalLoading: true
    }) : Promise.resolve(null)
  ]);
  if (version !== sideCountVersion) return;
  if (cmViewMode.value !== 'intakes') pendingIntakeCount.value = intake.value?.rows?.length || 0;
  exchangeListingCount.value = (exchange.value?.data?.listings || [])
    .filter(listing => ['open', 'requested'].includes(listing.status)).length;
  const groups = duplicates.value?.data?.groups || [];
  nameDuplicateGroupCount.value = groups.length;
  nameDuplicateClientIds.value = new Set(groups.flatMap(group => (group.members || []).map(member => Number(member.id))));
}

const serverSummary = ref(null);
const parsedSearch = ref({ freeText: '' });

const scopedTenantLabel = computed(() => {
  const id = effectiveAgencyScopeId.value;
  if (!id) return '';
  const row = (allTenantFilters.value || []).find((t) => Number(t.id) === Number(id));
  return row?.name || '';
});

const summaryScopeLabel = computed(() => {
  if (usingServerPagination.value && !effectiveAgencyScopeId.value) return 'All authorized agencies';
  if (scopedTenantLabel.value) return scopedTenantLabel.value;
  return 'Current scope';
});

const clientSummary = computed(() => {
  if (usingServerPagination.value && serverSummary.value) {
    const s = serverSummary.value;
    const total = Number(s.total || 0);
    const pct = (n) => (total > 0 ? ((Number(n || 0) / total) * 100).toFixed(1) : '0.0');
    return {
      total,
      completed: Number(s.completed || 0),
      pending: Number(s.pending || 0),
      attention: Number(s.attention || 0),
      completedPct: pct(s.completed),
      pendingPct: pct(s.pending),
      attentionPct: pct(s.attention)
    };
  }
  return summarizeClients(filteredClients.value);
});

const isInactive = client => String(client?.status || '').toUpperCase() === 'ARCHIVED'
  || ['inactive', 'terminated'].includes(String(client?.client_status_key || '').toLowerCase());
const getClientRowStyle = (client) => isInactive(client) ? {} : rowAccentStyle(client, { platformMode: usingServerPagination.value });
const getAffiliationBadgeStyle = (client) => affiliationBadgeStyle(client, { platformMode: usingServerPagination.value });
const getInitialsStyle = (client) => initialsStyle(client, { platformMode: usingServerPagination.value });
const getStatusPillStyle = (client) => isInactive(client) ? {} : statusPillStyle(client);
const getDocumentStatusTone = (client) => documentStatusTone(client);
const getDocumentStatusIcon = (client) => {
  const tone = documentStatusTone(client);
  if (tone === 'completed') return '✓';
  if (tone === 'attention') return '⚠';
  if (tone === 'pending') return '⏳';
  return '•';
};
const getProviderLabelStyle = (client) => {
  if (usingServerPagination.value) return {};
  const hue = hashHue(client?.directory_provider_id || client?.provider_id || client?.provider_name || 'unassigned');
  return { color: colorFromHue(hue, { sat: 55, light: 34 }) };
};

const applySearchHint = (hint) => {
  searchQuery.value = hint;
  applyFilters();
};

const applyParsedSearchFilters = (parsed) => {
  if (!parsed) return;
  if (parsed.tenantId && usingServerPagination.value) {
    platformTenantFilter.value = String(parsed.tenantId);
  }
  if (parsed.organizationId) {
    organizationFilter.value = String(parsed.organizationId);
  }
  if (parsed.providerId) {
    providerFilter.value = String(parsed.providerId);
  } else if (parsed.providerQuery && !parsed.providerId) {
    providerFilter.value = '';
  }
  if (parsed.clientStatusId) {
    clientStatusFilter.value = String(parsed.clientStatusId);
  }
  if (parsed.workflowStatus) {
    workflowStatusFilter.value = parsed.workflowStatus;
  }
};
const isSuperAdmin = computed(() => String(authStore.user?.role || '').toLowerCase() === 'super_admin');
const tenantSourceOrganizations = computed(() => (
  isSuperAdmin.value ? (agencyStore.agencies || []) : (agencyStore.userAgencies || [])
));
const { routeTenantAgencyId } = useRouteTenantAgencyId(route, tenantSourceOrganizations);

const canMarkInactive = computed(()=>['admin','support','super_admin'].includes(String(authStore.user?.role || '').toLowerCase()));
const canBackofficeEdit = computed(() => {
  const r = String(authStore.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support', 'staff'].includes(r);
});

/** Renewal flags + push: admin / super_admin / support (not staff/providers). */
const canSeeRenewalFlags = computed(() => {
  const r = String(authStore.user?.role || '').toLowerCase();
  return ['super_admin', 'admin', 'support'].includes(r);
});

const renewalFlagFilter = ref('');
const renewalModalOpen = ref(false);
const renewalModalClient = ref(null);
const bulkRenewalBusy = ref(false);

function openClientRenewal(client) {
  renewalModalClient.value = client || null;
  renewalModalOpen.value = true;
}

function openClientPaperProcessing(client) {
  const id = Number(client?.id || 0);
  if (!id) return;
  closeClientPanel();
  const orgSlug = String(route.params?.organizationSlug || '').trim();
  const path = orgSlug ? `/${orgSlug}/admin/clients/${id}` : `/admin/clients/${id}`;
  router.push({ path, query: { tab: 'phi', packet: 'latest' } });
}

function closeClientRenewal() {
  renewalModalOpen.value = false;
  renewalModalClient.value = null;
}

async function bulkPushRenewals() {
  const ids = Array.from(selectedIds.value || []);
  if (!ids.length || !canSeeRenewalFlags.value) return;
  const flagged = clients.value.filter((c) => ids.includes(c.id) && c.renewalFlags?.needsClientRenewal);
  const msg = flagged.length
    ? `Push Client Renewal for ${ids.length} selected client(s)?\n${flagged.length} have renewal flags; options will follow each client’s recommendations (new hub tokens).`
    : `Push Client Renewal for ${ids.length} selected client(s)? Recommended options will be used when available.`;
  if (!window.confirm(msg)) return;
  bulkRenewalBusy.value = true;
  try {
    const resp = await api.post('/clients/bulk/renewals', {
      clientIds: ids,
      send: true,
      useRecommended: true
    });
    const ok = Number(resp.data?.successCount || 0);
    const fail = Number(resp.data?.failureCount || 0);
    window.alert(`Renewal push complete: ${ok} sent, ${fail} failed.`);
    selectedIds.value = new Set();
    await fetchClients();
  } catch (e) {
    window.alert(e?.response?.data?.error?.message || e?.message || 'Bulk renewal failed');
  } finally {
    bulkRenewalBusy.value = false;
  }
}

const schoolOverviewLink = computed(() => {
  const slug = route.params?.organizationSlug;
  const base = typeof slug === 'string' && slug ? `/${slug}/admin/schools/overview` : '/admin/schools/overview';
  return `${base}?orgType=school`;
});

// Client table column visibility (persisted locally per user)
const columnsOpen = ref(false);
const columnsStorageKey = computed(() => `client_mgmt_columns_v1_${authStore.user?.id || 'anon'}`);
const columnPrefs = ref({
  affiliation: true,
  clientStatus: true,
  provider: true,
  submissionDate: true,
  paperwork: false,
  insurance: true,
  lastActivity: true,
  renewal: true
});

const loadColumnPrefs = () => {
  try {
    const raw = localStorage.getItem(columnsStorageKey.value);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      columnPrefs.value = { ...columnPrefs.value, ...parsed };
    }
  } catch {
    // ignore
  }
};

watch(
  () => columnPrefs.value,
  (v) => {
    try {
      localStorage.setItem(columnsStorageKey.value, JSON.stringify(v));
    } catch {
      // ignore
    }
  },
  { deep: true }
);

const clients = ref([]);
const loading = ref(false);
const workspaceReady = ref(false);
let clientRequestSequence = 0;
let lastClientRequestParams = '';
const error = ref('');
const searchQuery = ref('');
const clientStatusFilter = ref('');
const workflowStatusFilter = ref('');
const devFillFilter = ref('exclude');
const organizationFilter = ref('');
const providerFilter = ref('');
const skillsOnly = ref(false);
const includeInactive = ref(true);
const sortBy = ref('submission_date-desc');

const DATE_SORT_FIELDS = new Set(['submission_date', 'last_activity_at', 'referral_date']);
const DEFAULT_DESC_FIELDS = new Set(['submission_date', 'last_activity_at']);

function sortParts() {
  const [field, order] = String(sortBy.value || 'submission_date-desc').split('-');
  return { field: field || 'submission_date', order: order === 'asc' ? 'asc' : 'desc' };
}

function ariaSortFor(field) {
  const parts = sortParts();
  if (parts.field !== field) return 'none';
  return parts.order === 'asc' ? 'ascending' : 'descending';
}

function sortIndicatorFor(field) {
  const parts = sortParts();
  if (parts.field !== field) return '↕';
  return parts.order === 'asc' ? '▲' : '▼';
}

function toggleColumnSort(field) {
  const parts = sortParts();
  if (parts.field === field) {
    sortBy.value = `${field}-${parts.order === 'asc' ? 'desc' : 'asc'}`;
  } else {
    sortBy.value = `${field}-${DEFAULT_DESC_FIELDS.has(field) ? 'desc' : 'asc'}`;
  }
  applyFilters();
}

const {
  displayMode,
  isSchoolStaffRole,
  getClientLabel: getClientDisplay,
} = useClientDisplayMode();

const clientDisplayLabel = computed(() => {
  if (isSchoolStaffRole.value) return 'Initials';
  if (displayMode.value === 'full_name') return 'Name';
  if (displayMode.value === 'code') return 'Code';
  return 'Initials';
});

const WORKFLOW_STATUS_OPTIONS = [
  { value: 'PACKET', label: 'Packet' },
  { value: 'SCREENER', label: 'Screener' },
  { value: 'RETURNING', label: 'Returning' },
  { value: 'PENDING_REVIEW', label: 'Pending Review' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'ON_HOLD', label: 'On Hold' },
  { value: 'DECLINED', label: 'Declined' }
];
const showCreateModal = ref(false);
const clientUpdateOpen = ref(false);
const chartUpdateClient = ref(null);
const canUpdateCharts = computed(() => ['super_admin','admin','support','provider','provider_plus'].includes(String(authStore.user?.role || '').toLowerCase()));
function clientAgencyBrand(client) {
  const rows = [...(agencyStore.userAgencies || []), ...(agencyStore.agencies || []), ...(allTenantFilters.value || []), agencyStore.currentAgency];
  return { id: client.agency_id, name: client.agency_name, ...Object.assign({}, ...rows.filter(agency => Number(agency?.id) === Number(client.agency_id))) };
}

const chartUpdateQueue = ref(null);
const recordImportQueue = computed(() => {
  const selected = [...selectedClientRecords.value.values()].filter(row => selectedIds.value.has(row.id));
  return (selected.length ? selected : activeFilteredClients.value).filter(requiresClientRecordImport);
});
function openChartUpdates(client = null) {
  chartUpdateQueue.value = client ? [client].filter(requiresClientRecordImport) : [...recordImportQueue.value];
  chartUpdateClient.value = chartUpdateQueue.value[0] || null;
}
function closeChartUpdates() { chartUpdateClient.value = null; chartUpdateQueue.value = null; }


const openCreateClientModal = async () => {
  showCreateModal.value = true;
  if(canUpdateCharts.value)return;
  createOutcome.value = canBackofficeEdit.value ? 'unassigned' : 'assign';
  if (!canBackofficeEdit.value) newClient.value.provider_id = authStore.user?.id || null;
  // Ensure agency is set so org dropdown can populate immediately.
  if (!createAgencyId.value && activeAgencyId.value) {
    createAgencyId.value = String(activeAgencyId.value);
  }
  await fetchLinkedOrganizations();
  if (!(allowedCreateClientTypes.value || []).some((o) => o.value === newClient.value.client_type)) {
    newClient.value.client_type = allowedCreateClientTypes.value?.[0]?.value || '';
  }
  await fetchCreatePaperworkStatuses();
  await fetchCreateInsuranceTypes();
  await fetchLanguageOptions();
};
async function openOfficeClientModal() {
  createMode.value = 'paste';
  await openCreateClientModal();
  if(canUpdateCharts.value)return;
  if (allowedCreateClientTypes.value.some(option => option.value === 'clinical')) newClient.value.client_type = 'clinical';
  const clinicalOrganizations = availableOrganizations.value.filter(org => ['clinical','office'].includes(String(org.organization_type || '').toLowerCase()));
  if (clinicalOrganizations.length === 1) newClient.value.organization_id = clinicalOrganizations[0].id;
}
const showBulkImportModal = ref(false);
const creating = ref(false);
const linkedOrganizations = ref([]);
const loadingOrganizations = ref(false);
const clientStatuses = ref([]);
const directoryStatusCatalog = ref([]);
const directoryStatusOptions = computed(() => {
  if (effectiveAgencyScopeId.value && clientStatuses.value.length) {
    return clientStatuses.value.map(status => ({ value: String(status.id), label: status.label }));
  }
  const byKey = new Map([['current', 'Current']]);
  for (const status of directoryStatusCatalog.value) {
    const key = String(status.status_key || '').toLowerCase();
    if (key && !byKey.has(key)) byKey.set(key, status.label);
  }
  return [...byKey].map(([key, label]) => ({ value: `key:${key}`, label })).sort((a, b) => a.label.localeCompare(b.label));
});

// Create-client: Insurance (optional)
const createInsuranceTypes = ref([]);
const createInsuranceLoading = ref(false);
const createInsuranceError = ref('');

const fetchCreateInsuranceTypes = async () => {
  try {
    createInsuranceLoading.value = true;
    createInsuranceError.value = '';
    const agencyId = createAgencyEffectiveId.value ? Number(createAgencyEffectiveId.value) : null;
    if (!agencyId) {
      createInsuranceTypes.value = [];
      createInsuranceError.value = 'Unable to determine agency for insurance types.';
      return;
    }
    const r = await api.get('/client-settings/insurance-types', { params: { agencyId }, skipGlobalLoading: true });
    const rows = Array.isArray(r.data) ? r.data : [];
    createInsuranceTypes.value = rows
      .filter((s) => s && (s.is_active === undefined || s.is_active === 1 || s.is_active === true))
      .sort((a, b) => String(a?.label || '').localeCompare(String(b?.label || '')));
  } catch (e) {
    createInsuranceTypes.value = [];
    createInsuranceError.value = e.response?.data?.error?.message || 'Failed to load insurance types';
  } finally {
    createInsuranceLoading.value = false;
  }
};

// Create-client: Document Status (Needed/Received) selection
const createPaperworkStatuses = ref([]);
const createPaperworkStatusesLoading = ref(false);
const createPaperworkStatusesError = ref('');
const createDocsNeededIds = ref([]);
const createDocsIsCompleted = computed(() => (createDocsNeededIds.value || []).length === 0);

// Create-client: Language dropdowns (global catalog)
const languageOptions = ref([]);
const languagesLoading = ref(false);
const languagesError = ref('');
const addingLanguageFor = ref(''); // '' | 'client' | 'guardian'
const newLanguageLabel = ref('');
const savingLanguage = ref(false);

const fetchLanguageOptions = async () => {
  try {
    languagesLoading.value = true;
    languagesError.value = '';
    const r = await api.get('/client-settings/languages', { skipGlobalLoading: true });
    const rows = Array.isArray(r.data) ? r.data : [];
    languageOptions.value = rows
      .filter((x) => x && (x.is_active === undefined || x.is_active === 1 || x.is_active === true))
      .sort((a, b) => String(a?.label || '').localeCompare(String(b?.label || '')));
  } catch (e) {
    languageOptions.value = [];
    languagesError.value = e.response?.data?.error?.message || 'Failed to load languages';
  } finally {
    languagesLoading.value = false;
  }
};

const cancelAddLanguage = () => {
  addingLanguageFor.value = '';
  newLanguageLabel.value = '';
};

const handleLanguageSelectChange = (which, evt) => {
  const v = String(evt?.target?.value || '');
  if (v === '__add__') {
    addingLanguageFor.value = which;
    newLanguageLabel.value = '';
    return;
  }
  if (which === 'client') newClient.value.primary_client_language = v;
  else newClient.value.primary_parent_language = v;
  cancelAddLanguage();
};

const saveNewLanguage = async (which) => {
  const label = String(newLanguageLabel.value || '').trim();
  if (!label) return;
  try {
    savingLanguage.value = true;
    const r = await api.post('/client-settings/languages', { label });
    await fetchLanguageOptions();
    const savedLabel = String(r.data?.label || label).trim();
    if (which === 'client') newClient.value.primary_client_language = savedLabel;
    else newClient.value.primary_parent_language = savedLabel;
    cancelAddLanguage();
  } catch (e) {
    alert(e.response?.data?.error?.message || e.message || 'Failed to add language');
  } finally {
    savingLanguage.value = false;
  }
};

const DOCUMENT_STATUS_KEYS_ORDER = [
  'completed',
  're_auth',
  'new_insurance',
  'insurance_payment_auth',
  'emailed_packet',
  'roi',
  'renewal',
  'new_docs',
  'disclosure_consent',
  'balance'
];

const fetchCreatePaperworkStatuses = async () => {
  try {
    createPaperworkStatusesLoading.value = true;
    createPaperworkStatusesError.value = '';
    const agencyId = createAgencyEffectiveId.value ? Number(createAgencyEffectiveId.value) : null;
    if (!agencyId) {
      createPaperworkStatuses.value = [];
      createDocsNeededIds.value = [];
      createPaperworkStatusesError.value = 'Unable to determine agency for document statuses.';
      return;
    }
    const r = await api.get('/client-settings/paperwork-statuses', { params: { agencyId }, skipGlobalLoading: true });
    const rows = Array.isArray(r.data) ? r.data : [];
    const active = rows.filter((s) => s && (s.is_active === undefined || s.is_active === 1 || s.is_active === true));
    // Exclude "completed" from selectable-needed list (completed is computed/derived),
    // but keep a deterministic order based on the fixed key list.
    const byKey = new Map(active.map((s) => [String(s.status_key || s.statusKey || '').toLowerCase(), s]));
    const ordered = DOCUMENT_STATUS_KEYS_ORDER
      .filter((k) => k !== 'completed')
      .map((k) => byKey.get(k))
      .filter(Boolean);
    // Fallback: append any unknown active statuses (stable sort by label).
    const known = new Set(ordered.map((s) => Number(s.id)));
    const extras = active
      .filter((s) => String(s.status_key || s.statusKey || '').toLowerCase() !== 'completed')
      .filter((s) => !known.has(Number(s.id)))
      .sort((a, b) => String(a?.label || '').localeCompare(String(b?.label || '')));
    createPaperworkStatuses.value = [...ordered, ...extras];
    // Default: everything is Needed (matches seed behavior).
    createDocsNeededIds.value = createPaperworkStatuses.value.map((s) => Number(s.id)).filter((n) => Number.isFinite(n));
  } catch (e) {
    createPaperworkStatuses.value = [];
    createDocsNeededIds.value = [];
    createPaperworkStatusesError.value = e.response?.data?.error?.message || 'Failed to load document statuses';
  } finally {
    createPaperworkStatusesLoading.value = false;
  }
};

const toggleCreateDocNeeded = (statusId, event) => {
  const id = statusId ? Number(statusId) : null;
  if (!id) return;
  const checked = !!event?.target?.checked; // checked = Needed
  const cur = new Set((createDocsNeededIds.value || []).map((x) => Number(x)));
  if (checked) cur.add(id);
  else cur.delete(id);
  createDocsNeededIds.value = Array.from(cur);
};

const markCreateDocsCompleted = () => {
  createDocsNeededIds.value = [];
};

let searchDebounceTimer = null;
const applyFilters = () => {
  if (String(searchQuery.value || '').includes(':')) {
    parsedSearch.value = parseClientManagementSearch(searchQuery.value, {
      providers: availableProviders.value,
      organizations: availableAffiliations.value,
      tenants: allTenantFilters.value,
      clientStatuses: clientStatuses.value
    });
    applyParsedSearchFilters(parsedSearch.value);
  } else {
    parsedSearch.value = { freeText: String(searchQuery.value || '').trim() };
  }
  if (usingServerPagination.value && currentPage.value !== 1) {
    currentPage.value = 1;
    return;
  }
  currentPage.value = 1;
  fetchClients();
};

const onSearchInput = () => {
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(() => {
    if (String(searchQuery.value || '').includes(':')) {
      applyFilters();
      return;
    }
    parsedSearch.value = { freeText: String(searchQuery.value || '').trim() };
    if (usingServerPagination.value && currentPage.value !== 1) {
      currentPage.value = 1;
      return;
    }
    currentPage.value = 1;
    fetchClients();
  }, 250);
};

const currentPage = ref(1);
const pageSize = ref(50);
const platformTenantFilter = ref('');
const summaryFilter = ref('');
const summaryFilterLabel = computed(() => ({ completed:'Current / complete', pending:'Pending / packet', attention:'Needs attention' }[summaryFilter.value] || 'All clients'));
function setSummaryFilter(value) { summaryFilter.value = value; applyFilters(); }
const packetReviewCount = computed(() => serverSummary.value?.packetReview ?? (usingServerPagination.value ? null : clients.value.filter(c => c.renewalFlags?.paperPacketRoiSetup || c.renewalFlags?.paperPacketVisionReview).length));
const serverTotal = ref(0);

// Bulk selection + actions
const selectedIds = ref(new Set());
const followUpTask = ref(null);
const selectedClientRecords = ref(new Map());
const bulkProviderClients=ref(null);
function openBulkProviderAssignment(){
  if(!canBackofficeEdit.value)return;
  bulkProviderClients.value=[...selectedIds.value].map(id=>selectedClientRecords.value.get(id)).filter(Boolean);
}
async function onBulkProvidersUpdated(result){
  const updated=new Set(result.successfulIds||[]);
  selectedIds.value=new Set([...selectedIds.value].filter(id=>!updated.has(id)));
  for(const id of updated)selectedClientRecords.value.delete(id);
  await fetchClients({background:true});
}

const manualMergeCharts = ref(null);
const manualMergeDialog = ref(null);
const manualMergeBusy = ref(false);
const inactiveMergeSelection = ref(new Map());
const canSelectInactiveForMerge = client => canMarkInactive.value
  && !client.merged_into_client_id
  && client.identifier_code !== ('M' + String(Number(client.id) % 100000).padStart(5, '0'));
function toggleInactiveMerge(client) {
  const next = new Map(inactiveMergeSelection.value);
  if (next.has(client.id)) next.delete(client.id);
  else next.set(client.id, client);
  inactiveMergeSelection.value = next;
}
const selectedMergePair = computed(() => {
  if (!canMarkInactive.value || selectedIds.value.size + inactiveMergeSelection.value.size < 2 || selectedIds.value.size + inactiveMergeSelection.value.size > 20) return [];
  return [...[...selectedIds.value].map(id => selectedClientRecords.value.get(id)), ...inactiveMergeSelection.value.values()].filter(Boolean);
});
watch(manualMergeDialog, dialog => dialog?.showModal(), { flush: 'post' });
function closeManualMerge() { if (!manualMergeBusy.value) manualMergeCharts.value = null; }
function openManualMergeChart(chart) {
  closeManualMerge();
  openClientDetail(chart);
}
function finishManualMerge() {
  inactiveMergeSelection.value = new Map();
  clearSelection();
  fetchClients();
  loadSideCounts();
}
const selectingAllMatching = ref(false);
const bulkWorking = ref(false);
const showBulkDeleteDevFillModal = ref(false);
const bulkDeleteDevFillWorking = ref(false);
const bulkDeleteDevFillError = ref('');
const bulkDeleteDevFillPreview = ref(null);
const bulkDeleteDevFillConfirmCascade = ref(false);

const selectedDevFillCount = computed(() => {
  const ids = [...selectedIds.value];
  return ids.filter((id) => {
    const c = clients.value.find((row) => Number(row.id) === Number(id));
    return c && Number(c.created_via_dev_fill) === 1;
  }).length;
});
const bulkAffiliationId = ref('');
const bulkClientStatusId = ref('');
const bulkPromoteYear = ref('');

const createMode = ref('paste');
const standalonePaperOpen = ref(false);
const selectedPaperSchoolSlug = computed(() => { const school=availableOrganizations.value.find(org=>Number(org.id)===Number(newClient.value.organization_id)); return school?.organization_type==='school' ? school.slug : null; });
async function onPaperUploaded(){standalonePaperOpen.value=false;showCreateModal.value=false;await fetchClients();}
const receivedFaxSource = computed(() => {
  const faxId = String(route.query.faxId || ''), practiceId = String(route.query.faxPracticeId || '');
  const agencyId = Number(route.query.faxAgencyId);
  return faxId && practiceId && agencyId > 0 ? { faxId, practiceId, agencyId } : null;
});
async function openCreateClientFromRoute() {
  if (route.query?.new !== '1') return;
  if (receivedFaxSource.value) {
    createAgencyId.value = String(receivedFaxSource.value.agencyId);
    createMode.value = 'fax';
  }
  await openCreateClientModal();
}
const faxReview = ref(null);
const createOutcome = ref('unassigned');
const createdClientRecord = ref(null);
const createdRecordsImported = ref(false);
const createdDocumentsSaved = ref(false);
const showCreatedRecordsImport = ref(false);
const createSchedule = ref({});
const createMatchingPreferences = ref({});
const createSupplementarySections = [
  { key: 'insurance', label: 'Insurance' }, { key: 'payer', label: 'Payer information' }, { key: 'billingComments', label: 'Billing comments' },
  { key: 'contacts', label: 'Additional contacts' }, { key: 'comments', label: 'Patient comments' }
];
const createRecords = reactive({ demographics: '', intake: '', plan: '', insurance: '', payer: '', billingComments: '', contacts: '', comments: '' });

const parsingCreateDemographics = ref(false);
let createDemographicsVersion = 0;
const canSubmitCreate = computed(() => !creating.value && !parsingCreateDemographics.value
  && (createdClientRecord.value || createMode.value !== 'fax' || faxReview.value?.ready) && createAgencyEffectiveId.value
  && newClient.value.organization_id && newClient.value.client_type && String(newClient.value.initials || '').trim()
  && newClient.value.submission_date);
function fillCreateInitials() {
  if (!newClient.value.initials && newClient.value.full_name) {
    newClient.value.initials = generatedClientInitials(newClient.value.full_name);
  }
}
async function readCreateDemographics() {
  const version = ++createDemographicsVersion;
  parsingCreateDemographics.value = true;
  error.value = '';
  try {
    const { data } = await api.post('/clients/demographics/preview', { text: createRecords.demographics });
    if (version !== createDemographicsVersion || !showCreateModal.value) return;
    if (data.parsed?.fullName) { newClient.value.full_name = data.parsed.fullName; fillCreateInitials(); }
    else error.value = 'Name could not be read. Enter the full name and initials below; the demographics can still be imported.';
  } catch (e) { if (version === createDemographicsVersion) error.value = e.response?.data?.error?.message || 'Unable to read demographics'; }
  finally { if (version === createDemographicsVersion) parsingCreateDemographics.value = false; }
}
async function onCreatedRecordsImported() {
  createdRecordsImported.value = true;
  showCreatedRecordsImport.value = false;
  await createClient();
}

function onFaxChange(review) {
  faxReview.value = review;
  if (review.fullName) {
    newClient.value.initials = review.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part.slice(0,3)).join('').slice(0,10);
  }
}
// New client form
const newClient = ref({
  organization_id: null,
  client_type: '',
  initials: '',
  full_name: '',
  date_of_birth: '',
  provider_id: null,
  client_alert: '',
  provider_make_primary: true,
  service_day: '',
  client_status_id: null,
  insurance_type_id: null,
  school_year: '',
  grade: '',
  skills: false,
  submission_date: new Date().toISOString().split('T')[0],
  referral_date: new Date().toISOString().split('T')[0],
  doc_date: '',
  paperwork_delivery_method_id: null,
  primary_client_language: '',
  primary_parent_language: ''
});

const dupesModalOpen = ref(false);
const dupesMatches = ref([]);
const dupesForNewClient = ref(null);

const activeAgencyId = computed(() => {
  if (routeTenantAgencyId.value) return routeTenantAgencyId.value;

  const current = agencyStore.currentAgency?.value ?? agencyStore.currentAgency;
  if (!current?.id) {
    // Platform mode for super-admin is explicit: no current agency means "all tenants".
    if (isSuperAdmin.value) return null;
  }
  const currentType = String(current?.organization_type || current?.organizationType || 'agency').toLowerCase();

  // Direct root tenant (agency / life_coach / consultant): use its id
  if (current?.id && ['agency', 'life_coach', 'consultant'].includes(currentType)) return current.id;

  // School/program/learning: resolve parent agency (clients belong to the agency, not the school)
  if (['school', 'program', 'learning', 'clinical'].includes(currentType)) {
    const parentFromCurrent = Number(current?.affiliated_agency_id || current?.affiliatedAgencyId || 0);
    if (parentFromCurrent > 0) return parentFromCurrent;
    // Fallback: match against userAgencies (current may be a partial record without affiliated_agency_id)
    const orgId = Number(current?.id || 0);
    if (orgId > 0) {
      const fromStore = authStore.user?.role === 'super_admin' ? agencyStore.agencies : agencyStore.userAgencies;
      const match = (fromStore || []).find((a) => Number(a?.id || 0) === orgId);
      const parentFromList = Number(match?.affiliated_agency_id || match?.affiliatedAgencyId || 0);
      if (parentFromList > 0) return parentFromList;
    }
  }

  // Fallback: pick first root-tenant org from the user's list
  const fromStore = isSuperAdmin.value ? agencyStore.agencies : agencyStore.userAgencies;
  const firstAgency = (fromStore || []).find((a) =>
    ['agency', 'life_coach', 'consultant'].includes(String(a?.organization_type || a?.organizationType || 'agency').toLowerCase())
  );
  return firstAgency?.id || null;
});
const canChooseListAgency = computed(() => isSuperAdmin.value
  || (canBackofficeEdit.value && allTenantFilters.value.length > 1));
const directoryAgencyIds = computed(() => effectiveAgencyScopeId.value
  ? [effectiveAgencyScopeId.value] : availableTenantFilters.value.map(tenant => Number(tenant.id)));
const usingServerPagination = computed(() => true);

const effectiveAgencyScopeId = computed(() => {
  if (canChooseListAgency.value) return Number(platformTenantFilter.value) || null;
  return Number(activeAgencyId.value) || null;
});

const allTenantFilters = computed(() => {
  return (tenantSourceOrganizations.value || [])
    .filter((o) => ['agency','life_coach','consultant'].includes(String(o?.organization_type || o?.organizationType || 'agency').toLowerCase()))
    .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')));
});

// Hidden-tenant settings (super_admin, per-user, persisted in localStorage)
const hiddenTenantsStorageKey = computed(() =>
  `cmv_hidden_tenants_v1_${authStore.user?.id || 'anon'}`
);
const hiddenTenantIds = ref(new Set());
const showHiddenTenantsModal = ref(false);

const loadHiddenTenants = () => {
  try {
    const raw = localStorage.getItem(hiddenTenantsStorageKey.value);
    const arr = raw ? JSON.parse(raw) : [];
    hiddenTenantIds.value = new Set(Array.isArray(arr) ? arr.map(Number) : []);
  } catch {
    hiddenTenantIds.value = new Set();
  }
};

const saveHiddenTenants = () => {
  try {
    localStorage.setItem(
      hiddenTenantsStorageKey.value,
      JSON.stringify(Array.from(hiddenTenantIds.value))
    );
  } catch {
    // ignore
  }
};

const toggleHiddenTenant = (id, event) => {
  const num = Number(id);
  const visible = !!event?.target?.checked;
  const next = new Set(hiddenTenantIds.value);
  if (visible) {
    next.delete(num);
  } else {
    next.add(num);
  }
  hiddenTenantIds.value = next;
  saveHiddenTenants();
  // Refetch so the list updates immediately
  currentPage.value = 1;
  fetchClients();
};

const availableTenantFilters = computed(() => {
  return allTenantFilters.value.filter(
    (o) => !hiddenTenantIds.value.has(Number(o.id))
  );
});

// Create-client modal: allow selecting agency when user has multiple agencies
const createAgencyId = ref('');
const agenciesForCreate = computed(() => {
  const base =
    authStore.user?.role === 'super_admin'
      ? (Array.isArray(agencyStore.agencies) ? agencyStore.agencies : [])
      : (Array.isArray(agencyStore.userAgencies) ? agencyStore.userAgencies : []);
  const list = base;
  return list
    .filter((o) => String(o?.organization_type || 'agency').toLowerCase() === 'agency')
    .sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')));
});
const canChooseCreateAgency = computed(() => {
  return (agenciesForCreate.value || []).length > 1 && authStore.user?.role !== 'school_staff';
});
const createAgencyEffectiveId = computed(() => {
  const chosen = createAgencyId.value ? parseInt(String(createAgencyId.value), 10) : null;
  return chosen || activeAgencyId.value || null;
});
const createAgencyName = computed(() => {
  const id = createAgencyEffectiveId.value;
  if (!id) return '';
  const row = (agenciesForCreate.value || []).find((a) => Number(a?.id) === Number(id)) || null;
  return row?.name || String(id);
});
const selectedCreateAgency = computed(() => {
  const id = Number(createAgencyEffectiveId.value || 0);
  if (!id) return null;
  return (agenciesForCreate.value || []).find((a) => Number(a?.id) === id) || null;
});
const parseAgencyFeatureFlags = (agency) => {
  const raw = agency?.feature_flags ?? agency?.featureFlags ?? null;
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try { return JSON.parse(raw); } catch { return {}; }
  }
  return {};
};
const currentPortalVariant = computed(() => {
  const flags = parseAgencyFeatureFlags(selectedCreateAgency.value);
  return String(flags?.portalVariant || 'healthcare_provider').trim().toLowerCase();
});

const fetchLinkedOrganizations = async () => {
  try {
    loadingOrganizations.value = true;
    const agencyId = showCreateModal.value ? createAgencyEffectiveId.value : effectiveAgencyScopeId.value;
    if (!agencyId && canChooseListAgency.value) {
      const results=await Promise.allSettled(allTenantFilters.value.map(async agency=>{
        const {data}=await api.get(`/agencies/${agency.id}/affiliated-organizations`,{skipGlobalLoading:true});
        return (Array.isArray(data)?data:[]).map(org=>({...org,affiliated_agency_id:Number(agency.id)}));
      }));
      linkedOrganizations.value=[...new Map(results.filter(result=>result.status==='fulfilled').flatMap(result=>result.value).map(org=>[Number(org.id),org])).values()];
      return;
    }
    if (!agencyId) { linkedOrganizations.value=[]; return; }

    // Agency-side: prefer affiliation-based list (schools/programs/learning). Fallback to legacy agency↔school links if needed.
    try {
      const resp = await api.get(`/agencies/${agencyId}/affiliated-organizations`, { skipGlobalLoading: true });
      const rows = Array.isArray(resp.data) ? resp.data : [];
      linkedOrganizations.value = rows
        .filter((o) => String(o?.organization_type || '').toLowerCase() !== 'agency')
        .map((o) => ({
          id: o.id,
          name: o.name,
          slug: o.slug || o.portal_url || null,
          organization_type: o.organization_type,
          is_active: o.is_active !== false,
          district_name: o.district_name || null,
          affiliated_agency_id: Number(agencyId)
        }));
    } catch (e) {
      // Legacy fallback (schools only)
      const response = await api.get(`/agencies/${agencyId}/schools`, { skipGlobalLoading: true });
      const rows = response.data || [];
      linkedOrganizations.value = rows.map((r) => ({
        id: r.school_organization_id,
        name: r.school_name,
        slug: r.school_slug,
        organization_type: r.school_organization_type,
        is_active: r.school_is_active,
        district_name: r.district_name || null,
        affiliated_agency_id: Number(agencyId)
      }));
    }

    // Solo practitioner tenants: allow the tenant itself as the client organization.
    const createAgency = selectedCreateAgency.value || agencyStore.currentAgency?.value || agencyStore.currentAgency;
    const createType = String(createAgency?.organization_type || createAgency?.organizationType || '').toLowerCase();
    if (
      (createType === 'life_coach' || createType === 'consultant') &&
      Number(createAgency?.id || 0) === Number(agencyId) &&
      !(linkedOrganizations.value || []).some((o) => Number(o?.id) === Number(agencyId))
    ) {
      linkedOrganizations.value = [
        {
          id: Number(agencyId),
          name: createAgency?.name || 'Practice',
          slug: createAgency?.slug || createAgency?.portal_url || null,
          organization_type: createType,
          is_active: true,
          district_name: null,
          affiliated_agency_id: Number(agencyId)
        },
        ...(linkedOrganizations.value || [])
      ];
    }
  } catch (err) {
    console.error('Failed to fetch linked organizations:', err);
    linkedOrganizations.value = [];
  } finally {
    loadingOrganizations.value = false;
  }
};

// Get available organizations (school/program/learning/clinical + practitioner self)
const availableOrganizations = computed(() => {
  // We intentionally show only orgs linked to the active agency, so client creation is valid.
  return linkedOrganizations.value || [];
});

const allowedCreateClientTypes = computed(() => {
  const set = new Set();
  for (const org of availableOrganizations.value || []) {
    const t = String(org?.organization_type || '').trim().toLowerCase();
    if (t === 'school') set.add('school');
    if (t === 'learning') {
      set.add('learning');
      set.add('clinical');
    }
    if (t === 'clinical' || t === 'program') set.add('clinical');
    if (t === 'life_coach' || t === 'consultant') set.add('basic_nonclinical');
  }
  if (currentPortalVariant.value === 'employee') set.add('basic_nonclinical');
  const order = ['school', 'learning', 'clinical', 'basic_nonclinical'];
  const labels = {
    basic_nonclinical: availableOrganizations.value.some(org => org.organization_type === 'life_coach') ? 'Coaching' : 'Basic (Non-Clinical)',
    school: 'School',
    learning: 'Learning',
    clinical: 'Clinical'
  };
  return order.filter((k) => set.has(k)).map((value) => ({ value, label: labels[value] || value }));
});

const availableSchools = computed(() => {
  return (availableOrganizations.value || []).filter(
    (o) => String(o?.organization_type || '').toLowerCase() === 'school'
  );
});

const showSchoolSearch = computed(() => {
  // Only show when the user actually has schools in scope (superadmin = platform-wide).
  return (availableSchools.value || []).length > 0;
});

const schoolSearchQuery = ref('');
const schoolSearchOpen = ref(false);

const schoolSearchResults = computed(() => {
  const list = availableSchools.value || [];
  const q = String(schoolSearchQuery.value || '').trim().toLowerCase();
  const ranked = q
    ? list
        .filter((s) => String(s?.name || '').toLowerCase().includes(q))
        .slice(0, 20)
    : list.slice(0, 12);
  return ranked;
});

const selectSchool = (school) => {
  if (!school?.id) return;
  organizationFilter.value = String(school.id);
  // Keep the typed value stable as a “selection”
  schoolSearchQuery.value = school.name || '';
  schoolSearchOpen.value = false;
  applyFilters();
};

const availableAffiliations = computed(() => {
  return (availableOrganizations.value || []).filter(
    (o) => String(o?.organization_type || '').toLowerCase() !== 'agency'
  );
});

const selectedAffiliation = computed(() => {
  const id = Number(organizationFilter.value);
  if (!id) return null;
  return (availableAffiliations.value || []).find((o) => Number(o?.id) === id) || null;
});

const goToAffiliationDashboard = () => {
  if (!selectedAffiliation.value?.slug) return;
  router.push(`/${selectedAffiliation.value.slug}/dashboard`);
};

// Get available providers
const availableProviders = ref([]);
const providerOptionsLoading = ref(false);
const providerAssignmentsForOrg = ref([]);
const affiliatedProvidersForOrg = ref([]); // providers linked to school even if not scheduled yet

const deliveryMethodsLoading = ref(false);
const deliveryMethods = ref([]);

const selectedNewClientOrg = computed(() => {
  const id = Number(newClient.value?.organization_id);
  if (!id) return null;
  return (availableOrganizations.value || []).find((o) => Number(o?.id) === id) || null;
});

const selectedOrgIsSchool = computed(() => {
  return String(selectedNewClientOrg.value?.organization_type || '').toLowerCase() === 'school';
});

const providersWithOpenSlotsForOrg = computed(() => {
  const set = new Set();
  for (const a of providerAssignmentsForOrg.value || []) {
    if (!a) continue;
    const active = a.is_active === undefined ? true : !!a.is_active;
    if (!active) continue;
    // Hide full days for individual booking: only treat a provider as "available" if they have
    // at least one active day with slots_available > 0. If slots_available is missing, treat as available (best-effort).
    const avail = a.slots_available;
    const hasCapacity = avail === null || avail === undefined ? true : Number(avail) > 0;
    if (hasCapacity) set.add(Number(a.provider_user_id));
  }
  return set;
});

const creationProviderCatalog = ref([]);
const availableProvidersForOrg = computed(() => {
  if (!newClient.value.organization_id) return [];
  const kind = newClient.value.client_type === 'learning' ? 'tutoring'
    : ['clinical','school'].includes(newClient.value.client_type) ? 'counseling' : null;
  const eligible = creationProviderCatalog.value.filter(person => offersAssignmentService(person,createAgencyEffectiveId.value,kind));
  if (!selectedOrgIsSchool.value) return eligible;
  const allowed = new Set([...providersWithOpenSlotsForOrg.value,...affiliatedProvidersForOrg.value.map(p => Number(p.id))]);
  return allowed.size ? eligible.filter(person => allowed.has(Number(person.id))) : eligible;
});

const availableServiceDays = computed(() => {
  const providerId = Number(newClient.value?.provider_id);
  if (!providerId) return [];
  const days = [];
  // Allow temporary provider assignment even when no day is configured yet.
  days.push('Unknown');
  for (const a of providerAssignmentsForOrg.value || []) {
    if (!a) continue;
    if (Number(a.provider_user_id) !== providerId) continue;
    const active = a.is_active === undefined ? true : !!a.is_active;
    if (!active) continue;
    const avail = a.slots_available;
    const hasCapacity = avail === null || avail === undefined ? true : Number(avail) > 0;
    if (!hasCapacity) continue;
    if (a.day_of_week) days.push(String(a.day_of_week));
  }
  // stable ordering Mon–Fri
  const order = new Map([['Monday', 1], ['Tuesday', 2], ['Wednesday', 3], ['Thursday', 4], ['Friday', 5]]);
  const uniq = Array.from(new Set(days));
  // Keep Unknown first, then weekday order.
  return uniq.sort((a, b) => {
    if (a === 'Unknown' && b !== 'Unknown') return -1;
    if (b === 'Unknown' && a !== 'Unknown') return 1;
    return (order.get(a) || 99) - (order.get(b) || 99);
  });
});

const selectedProviderDayAssignment = computed(() => {
  const providerId = Number(newClient.value?.provider_id);
  const day = String(newClient.value?.service_day || '');
  if (!providerId || !day) return null;
  return (
    (providerAssignmentsForOrg.value || []).find(
      (a) => Number(a?.provider_user_id) === providerId && String(a?.day_of_week || '') === day
    ) || null
  );
});

async function toggleClientDemo(client, on) {
  try {
    await api.patch(`/clients/${client.id}/demo`, { isDemo: on });
    client.is_demo = on ? 1 : 0;
  } catch (e) {
    console.error(e);
  }
}

const referralEntryFilter = ref(String(route.query.referral_entry_id || ''));
const referralDirectionFilter = ref('incoming');
const referralFilterEntries = ref([]);
watch(effectiveAgencyScopeId, async id => {
  referralFilterEntries.value = [];
  if (!id) return;
  try { const { data } = await api.get('/client-referral-links/directory', { params: { agencyId: id } }); referralFilterEntries.value = data.entries || []; } catch { /* surfaced when selecting a referral filter */ }
}, { immediate: true });
const directoryRead = createScopedListRead();
const fetchClients = async ({ background = false } = {}) => {
  const requestSequence = ++clientRequestSequence;
  try {
    if (!background) loading.value = true;
    error.value = '';
    
    const params = new URLSearchParams();
    const scopedAgencyId = effectiveAgencyScopeId.value;
    if (scopedAgencyId) params.append('agency_id', String(scopedAgencyId));
    if (canBackofficeEdit.value) params.set('includeInactive', String(includeInactive.value));
    if (referralEntryFilter.value) { params.append('referral_entry_id', referralEntryFilter.value); params.append('referral_direction', referralDirectionFilter.value); }
    const statusFilter = clientStatusFilter.value;
    if (statusFilter.startsWith('key:')) params.append('client_status_key', statusFilter.slice(4));
    else if (statusFilter) params.append('client_status_id', statusFilter);
    if (workflowStatusFilter.value) params.append('status', workflowStatusFilter.value);
    if (summaryFilter.value) params.append('summary_tone', summaryFilter.value);
    if (devFillFilter.value === 'only') params.append('demo', 'only');
    if (devFillFilter.value === 'exclude') params.append('demo', 'exclude');
    if (organizationFilter.value) params.append('organization_id', organizationFilter.value);
    if (providerFilter.value) params.append('provider_id', providerFilter.value);
    const parsed = parseClientManagementSearch(searchQuery.value, {
      providers: availableProviders.value,
      organizations: availableAffiliations.value,
      tenants: allTenantFilters.value,
      clientStatuses: clientStatuses.value
    });
    parsedSearch.value = parsed;
    const searchForApi = parsed.freeText || (searchQuery.value.includes(':') ? '' : searchQuery.value);
    if (searchForApi) params.append('search', searchForApi);
    if (skillsOnly.value) params.append('skills', 'true');
    if (canSeeRenewalFlags.value && renewalFlagFilter.value) {
      params.append('renewalFlag', renewalFlagFilter.value);
    }
    if (usingServerPagination.value) {
      params.append('paginate', 'true');
      params.append('page', String(currentPage.value));
      params.append('per_page', String(pageSize.value));
      const parts = sortParts();
      params.append('sort', parts.field === 'initials' && displayMode.value === 'full_name' ? 'full_name' : parts.field);
      params.append('order', parts.order);
      // When in full platform mode (no tenant filter chosen), exclude hidden tenants.
      // If a specific tenant is selected, show it regardless of hidden status.
      if (!scopedAgencyId && hiddenTenantIds.value.size > 0) {
        const visibleIds = allTenantFilters.value
          .map((t) => Number(t.id))
          .filter((id) => !hiddenTenantIds.value.has(id));
        if (visibleIds.length > 0) {
          params.append('agency_ids', visibleIds.join(','));
        }
      }
    }

    lastClientRequestParams = params.toString();
    const response = await directoryRead.read(signal =>
      api.get(`/clients?${params.toString()}`, { signal, skipGlobalLoading: true })
    );
    if (requestSequence !== clientRequestSequence) return;
    const payload = response.data;
    const raw = Array.isArray(payload) ? payload : payload?.items;
    if (!Array.isArray(raw)) throw new Error('Invalid client directory response');
    const tenantById = new Map((allTenantFilters.value || []).map((t) => [Number(t?.id), t]));
    const orgById = new Map((linkedOrganizations.value || []).map((o) => [Number(o?.id), o]));
    clients.value = (Array.isArray(raw) ? raw : [])
      .filter(c => String(c?.status || '').toUpperCase() !== 'ARCHIVED'
        || (canBackofficeEdit.value && includeInactive.value && isInactive(c)))
      .filter((c) => matchesParsedSearch(c, parsed))
      .map((c) => {
      const orgId = Number(c?.organization_id);
      const org = orgById.get(orgId) || null;
      const agencyId = Number(c?.agency_id || 0);
      const tenant = tenantById.get(agencyId) || null;
      return {
        ...c,
        agency_name: tenant?.name || c.agency_name || null,
        // Used by client-table sort option "District"
        district_name: org?.district_name || ''
      };
    });
    if (quickViewClient.value) {
      const refreshed = clients.value.find(client => Number(client.id) === Number(quickViewClient.value.id));
      if (refreshed) quickViewClient.value = refreshed;
    }
    if (usingServerPagination.value) {
      serverTotal.value = Number(payload?.total || 0);
      serverSummary.value = payload?.summary || null;
    } else {
      serverTotal.value = clients.value.length;
      serverSummary.value = null;
    }
  } catch (err) {
    if (requestSequence !== clientRequestSequence) return;
    clients.value = [];
    serverTotal.value = 0;
    serverSummary.value = null;
    error.value = err?.response?.data?.error?.message || 'Could not load clients with the selected filters.';
  } finally {
    if (requestSequence === clientRequestSequence) loading.value = false;
  }
};

let statusRequestSequence = 0;
const fetchClientStatuses = async () => {
  const request = ++statusRequestSequence;
  const agencyId = effectiveAgencyScopeId.value;
  const results = await Promise.allSettled(directoryAgencyIds.value.map(async id => {
    const { data } = await api.get('/client-settings/client-statuses', { params: { agencyId: id }, skipGlobalLoading: true });
    return data.filter(status => status && (status.is_active === undefined || status.is_active === 1 || status.is_active === true));
  }));
  if (request !== statusRequestSequence) return;
  const catalog = results.flatMap(result => result.status === 'fulfilled' ? result.value : []);
  clientStatuses.value = agencyId ? catalog : [];
  directoryStatusCatalog.value = catalog;
};

const fetchProviders = async () => {
  try {
    const agencyId = showCreateModal.value ? createAgencyEffectiveId.value : effectiveAgencyScopeId.value;
    if (!agencyId && canChooseListAgency.value) {
      const results=await Promise.allSettled(allTenantFilters.value.map(async agency=>{
        const {data}=await api.get('/provider-scheduling/providers',{params:{agencyId:agency.id},skipGlobalLoading:true});
        return Array.isArray(data)?data:data?.providers||[];
      }));
      availableProviders.value=[...new Map(results.filter(result=>result.status==='fulfilled').flatMap(result=>result.value).map(provider=>[Number(provider.id),provider])).values()];
      return;
    }
    if (!agencyId) { availableProviders.value=[]; return; }
    const response = await api.get('/provider-scheduling/providers', { params: { agencyId, activeProvidersOnly: true }, skipGlobalLoading: true });
    availableProviders.value = response.data || [];
  } catch (err) {
    console.error('Failed to fetch providers:', err);
  }
};

let createProviderRequest = 0;
const fetchProviderAssignmentsForOrg = async () => {
  const run = ++createProviderRequest;
  const agencyId = createAgencyEffectiveId.value, orgId = Number(newClient.value?.organization_id);
  creationProviderCatalog.value = [];
  providerAssignmentsForOrg.value = []; affiliatedProvidersForOrg.value = [];
  providerOptionsLoading.value = Boolean(agencyId && orgId);
  if (!agencyId || !orgId) return;
  try {
    const config = { params:{agencyId,schoolOrganizationId:orgId}, skipGlobalLoading:true };
    const [catalog, schedules, affiliated] = await Promise.all([
      api.get('/office-clients/providers',{params:{agencyIds:String(agencyId),serviceAssignments:'1'},skipGlobalLoading:true}),
      selectedOrgIsSchool.value ? api.get('/provider-scheduling/assignments',config) : null,
      selectedOrgIsSchool.value ? api.get('/provider-scheduling/affiliated-providers',config) : null
    ]);
    if (run !== createProviderRequest) return;
    creationProviderCatalog.value = (catalog.data?.providers || []).map(p=>({...p,first_name:p.firstName,last_name:p.lastName}));
    providerAssignmentsForOrg.value = schedules?.data || [];
    affiliatedProvidersForOrg.value = affiliated?.data || [];
  } catch (e) {
    if (run === createProviderRequest) error.value = e.response?.data?.error?.message || 'Could not load providers for this agency.';
  } finally {
    if (run === createProviderRequest) providerOptionsLoading.value = false;
  }
};

const fetchDeliveryMethodsForSchool = async () => {
  const agencyId = effectiveAgencyScopeId.value;
  const orgId = Number(newClient.value?.organization_id);
  if (!agencyId || !orgId || !selectedOrgIsSchool.value) {
    deliveryMethods.value = [];
    return;
  }
  try {
    deliveryMethodsLoading.value = true;
    const resp = await api.get(`/school-settings/${orgId}/paperwork-delivery-methods`, { params: { agencyId }, skipGlobalLoading: true });
    deliveryMethods.value = (resp.data || []).filter((m) => m && (m.is_active === 1 || m.is_active === true));
  } catch {
    deliveryMethods.value = [];
  } finally {
    deliveryMethodsLoading.value = false;
  }
};

const filteredClients = computed(() => {
  let filtered = [...clients.value];

  const statusRank = (client) => {
    const tone = clientStatusTone(client);
    if (tone === 'attention') return 0;
    if (tone === 'pending') return 1;
    if (tone === 'completed') return 2;
    return 3;
  };

  const compareSortField = (a, b, sortField, sortOrder) => {
    let aVal;
    let bVal;
    if (sortField === 'initials') {
      aVal = getClientDisplay(a);
      bVal = getClientDisplay(b);
    } else {
      aVal = a[sortField];
      bVal = b[sortField];
    }

    if (sortField === 'submission_date' || sortField === 'last_activity_at') {
      aVal = parseDateForDisplay(aVal);
      bVal = parseDateForDisplay(bVal);
    } else {
      aVal = (aVal || '').toString().toLowerCase();
      bVal = (bVal || '').toString().toLowerCase();
    }

    if (sortOrder === 'asc') {
      return aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
    }
    return aVal < bVal ? 1 : aVal > bVal ? -1 : 0;
  };

  const compareGrouping = (a, b) => {
    if (usingServerPagination.value) {
      const tenantCmp = String(a.agency_name || '').localeCompare(String(b.agency_name || ''));
      if (tenantCmp !== 0) return tenantCmp;
    } else {
      const providerCmp = String(a.provider_name || 'zzz').localeCompare(String(b.provider_name || 'zzz'));
      if (providerCmp !== 0) return providerCmp;
    }
    return statusRank(a) - statusRank(b);
  };

  // User-selected sort is primary; provider/tenant/status grouping is tie-breaker only.
  const [sortField, sortOrder] = sortBy.value.split('-');
  filtered.sort((a, b) => {
    const primary = compareSortField(a, b, sortField, sortOrder);
    if (primary !== 0) return primary;
    return compareGrouping(a, b);
  });

  return filtered;
});

const activeFilteredClients = computed(() => filteredClients.value.filter(client => !isInactive(client)));

const totalPages = computed(() => {
  if (usingServerPagination.value) {
    const total = Number(serverTotal.value || 0);
    return Math.max(1, Math.ceil(total / pageSize.value));
  }
  return Math.max(1, Math.ceil(filteredClients.value.length / pageSize.value));
});

const pagedClients = computed(() => {
  if (usingServerPagination.value) {
    return filteredClients.value;
  }
  const start = (currentPage.value - 1) * pageSize.value;
  return filteredClients.value.slice(start, start + pageSize.value);
});

const totalCountForDisplay = computed(() => {
  if (usingServerPagination.value) return Number(serverTotal.value || 0);
  return filteredClients.value.length;
});

const allPageSelected = computed(() => {
  const page = (pagedClients.value || []).filter(client => !isInactive(client));
  if (!page.length) return false;
  for (const c of page) {
    if (!selectedIds.value.has(c.id)) return false;
  }
  return true;
});

const toggleSelected = (id) => {
  const set = new Set(selectedIds.value);
  if (set.has(id)) set.delete(id);
  else {
    set.add(id);
    const client = clients.value.find(client => client.id === id);
    if (client) selectedClientRecords.value.set(id, client);
  }
  selectedIds.value = set;
};

const toggleSelectAllPage = (evt) => {
  const checked = !!evt?.target?.checked;
  const set = new Set(selectedIds.value);
  for (const c of (pagedClients.value || []).filter(client => !isInactive(client))) {
    if (checked) { set.add(c.id); selectedClientRecords.value.set(c.id, c); }
    else set.delete(c.id);
  }
  selectedIds.value = set;
};

async function selectAllMatchingClients() {
  if (selectingAllMatching.value || loading.value) return;
  selectingAllMatching.value = true;
  try {
    const matches = new Map();
    if (!usingServerPagination.value) {
      for (const client of filteredClients.value.filter(client => !isInactive(client))) matches.set(client.id, client);
    } else {
      const params = new URLSearchParams(lastClientRequestParams);
      params.set('paginate', 'true'); params.set('per_page', '200');
      let page = 1, loaded = 0, total = Infinity;
      while (loaded < total) {
        params.set('page', String(page++));
        const { data } = await api.get(`/clients?${params}`, { skipGlobalLoading: true });
        const rows = Array.isArray(data) ? data : data.items || [];
        total = Array.isArray(data) ? rows.length : Number(data.total);
        if (!Number.isFinite(total) || (!rows.length && loaded < total)) throw new Error('The matching client list was incomplete. Please retry.');
        loaded += rows.length;
        for (const client of rows) {
          if (!isInactive(client) && String(client.status || '').toUpperCase() !== 'ARCHIVED' && matchesParsedSearch(client, parsedSearch.value)) matches.set(client.id, client);
        }
      }
    }
    selectedClientRecords.value = matches;
    selectedIds.value = new Set(matches.keys());
  } catch (err) { error.value = err.response?.data?.error?.message || err.message || 'Unable to select matching clients'; }
  finally { selectingAllMatching.value = false; }
}

const portalInviteClientIds = ref([]);
const canInvitePortal = computed(() => ['super_admin','admin','support','staff','provider','provider_plus','intern','intern_plus','clinical_practice_assistant'].includes(authStore.user?.role));
function openPortalInvites(ids) { portalInviteClientIds.value = [...ids]; }
const clearSelection = () => {
  selectedIds.value = new Set();
  selectedClientRecords.value = new Map();
  bulkAffiliationId.value = '';
  bulkClientStatusId.value = '';
  bulkPromoteYear.value = '';
};

const normalizeSchoolYearLabel = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (m) return `${m[1]}-${m[2]}`;
  const m2 = s.match(/^(\d{4})\s*\/\s*(\d{4})$/);
  if (m2) return `${m2[1]}-${m2[2]}`;
  return s;
};

const currentSchoolYear = computed(() => {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const start = m >= 6 ? y : y - 1;
  return `${start}-${start + 1}`;
});

const newClientSchoolYearOptions = computed(() => {
  const cur = String(currentSchoolYear.value);
  const startYear = parseInt(cur.slice(0, 4), 10);
  const set = new Set();
  for (let offset = -2; offset <= 2; offset += 1) {
    const y = startYear + offset;
    set.add(`${y}-${y + 1}`);
  }
  const existing = String(newClient.value?.school_year || '').trim();
  if (/^\d{4}-\d{4}$/.test(existing)) set.add(existing);
  return Array.from(set).sort();
});

const nextSchoolYear = computed(() => {
  const c = String(currentSchoolYear.value);
  const m = c.match(/^(\d{4})-(\d{4})$/);
  if (!m) return '';
  const a = parseInt(m[1], 10);
  const b = parseInt(m[2], 10);
  return `${a + 1}-${b + 1}`;
});

const bulkPromoteToNextYear = async () => {
  const ids = Array.from(selectedIds.value || []);
  if (!ids.length) return;
  const toSchoolYear = normalizeSchoolYearLabel(bulkPromoteYear.value || nextSchoolYear.value);
  if (!toSchoolYear) return;
  bulkWorking.value = true;
  try {
    await api.post('/clients/bulk/promote-school-year', { clientIds: ids, toSchoolYear, resetDocs: true, paperworkStatusKey: 'new_docs' });
    await fetchClients();
    clearSelection();
  } catch (e) {
    console.error('Bulk promote failed:', e);
    alert(e.response?.data?.error?.message || e.message || 'Bulk promote failed');
  } finally {
    bulkWorking.value = false;
  }
};

const rolloverWorking = ref(false);
const rolloverPreview = ref(null);

const showRolloverModal = ref(false);
const rolloverScope = ref('all'); // 'selected' | 'all'
const rolloverConfirmChecked = ref(false);
const rolloverConfirmText = ref('');
const rolloverAction = ref('rollover'); // 'rollover' | 'reset_docs'

const rolloverConfirmPhrase = computed(() => {
  if (rolloverAction.value === 'reset_docs') return 'RESET DOCS';
  return `ADD ${normalizeSchoolYearLabel(nextSchoolYear.value)}`;
});

const openRolloverModal = (action = 'rollover') => {
  rolloverPreview.value = null;
  rolloverConfirmChecked.value = false;
  rolloverConfirmText.value = '';
  rolloverScope.value = organizationFilter.value ? 'selected' : 'all';
  rolloverAction.value = action === 'reset_docs' ? 'reset_docs' : 'rollover';
  showRolloverModal.value = true;
};

const closeRolloverModal = () => {
  showRolloverModal.value = false;
};

const resolveRolloverOrgId = () => {
  if (rolloverScope.value === 'selected') {
    const orgId = organizationFilter.value ? parseInt(String(organizationFilter.value), 10) : null;
    return orgId || null;
  }
  return null;
};

const runRolloverPreview = async () => {
  const toSchoolYear = normalizeSchoolYearLabel(nextSchoolYear.value);
  if (rolloverAction.value !== 'reset_docs' && !toSchoolYear) return;
  const orgId = resolveRolloverOrgId();
  if (rolloverScope.value === 'selected' && !orgId) {
    alert('Select an affiliation in the filter first, or choose “All affiliations”.');
    return;
  }
  rolloverWorking.value = true;
  try {
    const preview = await api.post('/clients/bulk/rollover-school-year', {
      organizationId: orgId || undefined,
      toSchoolYear: rolloverAction.value === 'reset_docs' ? undefined : toSchoolYear,
      resetDocs: true,
      paperworkStatusKey: 'new_docs',
      keepSchoolYear: rolloverAction.value === 'reset_docs',
      confirm: false
    });
    rolloverPreview.value = preview.data;
  } catch (e) {
    console.error('Rollover preview failed:', e);
    alert(e.response?.data?.error?.message || e.message || 'Rollover preview failed');
  } finally {
    rolloverWorking.value = false;
  }
};

const canExecuteRollover = computed(() => {
  if (!rolloverPreview.value) return false;
  if (!rolloverConfirmChecked.value) return false;
  const want = String(rolloverConfirmPhrase.value || '').trim().toUpperCase();
  const got = String(rolloverConfirmText.value || '').trim().toUpperCase();
  return Boolean(want) && got === want;
});

const executeRollover = async () => {
  const toSchoolYear = normalizeSchoolYearLabel(nextSchoolYear.value);
  if (rolloverAction.value !== 'reset_docs' && !toSchoolYear) return;
  const orgId = resolveRolloverOrgId();
  rolloverWorking.value = true;
  try {
    await api.post('/clients/bulk/rollover-school-year', {
      organizationId: orgId || undefined,
      toSchoolYear: rolloverAction.value === 'reset_docs' ? undefined : toSchoolYear,
      resetDocs: true,
      paperworkStatusKey: 'new_docs',
      keepSchoolYear: rolloverAction.value === 'reset_docs',
      confirm: true
    });
    await fetchClients();
    closeRolloverModal();
  } catch (e) {
    console.error('Rollover failed:', e);
    alert(e.response?.data?.error?.message || e.message || 'Rollover failed');
  } finally {
    rolloverWorking.value = false;
  }
};

// Delete bulk-imported clients (superadmin-only, strongly gated)
const showDeleteImportedModal = ref(false);
const deleteImportedWorking = ref(false);
const deleteImportedPreview = ref(null);
const deleteImportedConfirmChecked = ref(false);
const deleteImportedConfirmText = ref('');
const deleteImportedConfirmPhrase = computed(() => 'DELETE IMPORTED CLIENTS');

const openDeleteImportedModal = () => {
  deleteImportedPreview.value = null;
  deleteImportedConfirmChecked.value = false;
  deleteImportedConfirmText.value = '';
  showDeleteImportedModal.value = true;
};

const closeDeleteImportedModal = () => {
  showDeleteImportedModal.value = false;
};

const runDeleteImportedPreview = async () => {
  const agencyId = activeAgencyId.value;
  if (!agencyId) {
    alert('No active agency found.');
    return;
  }
  deleteImportedWorking.value = true;
  try {
    const r = await api.delete(`/clients/bulk-import?agencyId=${encodeURIComponent(String(agencyId))}`);
    deleteImportedPreview.value = r.data || null;
  } catch (e) {
    console.error('Delete imported preview failed:', e);
    alert(e.response?.data?.error?.message || e.message || 'Preview failed');
  } finally {
    deleteImportedWorking.value = false;
  }
};

const canExecuteDeleteImported = computed(() => {
  if (!deleteImportedPreview.value) return false;
  if (!deleteImportedConfirmChecked.value) return false;
  const want = String(deleteImportedConfirmPhrase.value || '').trim().toUpperCase();
  const got = String(deleteImportedConfirmText.value || '').trim().toUpperCase();
  return Boolean(want) && got === want;
});

const executeDeleteImported = async () => {
  const agencyId = activeAgencyId.value;
  if (!agencyId) return;
  deleteImportedWorking.value = true;
  try {
    await api.delete(`/clients/bulk-import?agencyId=${encodeURIComponent(String(agencyId))}&confirm=true`);
    await fetchClients();
    closeDeleteImportedModal();
  } catch (e) {
    console.error('Delete imported failed:', e);
    alert(e.response?.data?.error?.message || e.message || 'Delete failed');
  } finally {
    deleteImportedWorking.value = false;
  }
};

const runBulk = async (fn) => {
  const ids = Array.from(selectedIds.value || []);
  if (!ids.length) return;
  bulkWorking.value = true;
  try {
    // Small concurrency limit to avoid hammering the API.
    const concurrency = 5;
    let i = 0;
    const workers = Array.from({ length: concurrency }).map(async () => {
      while (i < ids.length) {
        const id = ids[i++];
        // eslint-disable-next-line no-await-in-loop
        await fn(id);
      }
    });
    await Promise.all(workers);
    await fetchClients();
    clearSelection();
  } catch (e) {
    console.error('Bulk action failed:', e);
    alert(e.response?.data?.error?.message || e.message || 'Bulk action failed');
  } finally {
    bulkWorking.value = false;
  }
};



const openBulkDeleteDevFillModal = async () => {
  bulkDeleteDevFillError.value = '';
  bulkDeleteDevFillConfirmCascade.value = false;
  bulkDeleteDevFillPreview.value = null;
  const devFillIds = [...selectedIds.value].filter((id) => {
    const c = clients.value.find((row) => Number(row.id) === Number(id));
    return c && Number(c.created_via_dev_fill) === 1;
  });
  if (!devFillIds.length) return;
  try {
    const { data } = await api.post('/clients/bulk/delete-preview', { clientIds: devFillIds });
    bulkDeleteDevFillPreview.value = data;
  } catch (err) {
    bulkDeleteDevFillError.value = err?.response?.data?.error?.message || 'Could not load delete preview';
  }
  showBulkDeleteDevFillModal.value = true;
};

const closeBulkDeleteDevFillModal = () => {
  if (bulkDeleteDevFillWorking.value) return;
  showBulkDeleteDevFillModal.value = false;
};

const confirmBulkDeleteDevFill = async () => {
  const devFillIds = [...selectedIds.value].filter((id) => {
    const c = clients.value.find((row) => Number(row.id) === Number(id));
    return c && Number(c.created_via_dev_fill) === 1;
  });
  if (!devFillIds.length) return;
  bulkDeleteDevFillWorking.value = true;
  bulkDeleteDevFillError.value = '';
  try {
    await api.post('/clients/bulk/delete-dev-fill', {
      clientIds: devFillIds,
      confirmCascade: bulkDeleteDevFillConfirmCascade.value
    });
    selectedIds.value = new Set();
    closeBulkDeleteDevFillModal();
    await fetchClients();
  } catch (err) {
    const code = err?.response?.data?.error?.code;
    if (code === 'AFFILIATED_DELETE_CONFIRMATION_REQUIRED') {
      bulkDeleteDevFillPreview.value = err?.response?.data?.error?.preview || bulkDeleteDevFillPreview.value;
      bulkDeleteDevFillError.value = err?.response?.data?.error?.message || 'Confirmation required';
    } else {
      bulkDeleteDevFillError.value = err?.response?.data?.error?.message || 'Failed to delete Dev Fill clients';
    }
  } finally {
    bulkDeleteDevFillWorking.value = false;
  }
};

const bulkMoveAffiliation = async () => {
  const orgId = bulkAffiliationId.value ? parseInt(String(bulkAffiliationId.value), 10) : null;
  if (!orgId) return;
  await runBulk((id) => api.put(`/clients/${id}`, { organization_id: orgId }));
};

const bulkSetClientStatus = async () => {
  const csId = bulkClientStatusId.value ? parseInt(String(bulkClientStatusId.value), 10) : null;
  if (!canBackofficeEdit.value || !csId) return;
  await runBulk((id) => api.put(`/clients/${id}`, { client_status_id: csId }));
};

const handlePlatformTenantChange = async () => {
  clearSelection();
  organizationFilter.value = '';
  providerFilter.value = '';
  clientStatusFilter.value = '';
  workflowStatusFilter.value = '';
  schoolSearchQuery.value = '';
  schoolSearchOpen.value = false;
  currentPage.value = 1;
  await Promise.all([fetchLinkedOrganizations(), fetchClientStatuses(), fetchProviders()]);
  await fetchClients();
};

const parseDateForDisplay = (dateValue) => {
  if (!dateValue) return new Date(0);
  const s = String(dateValue);
  const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymd) {
    const y = parseInt(ymd[1], 10);
    const m = parseInt(ymd[2], 10) - 1;
    const d = parseInt(ymd[3], 10);
    return new Date(y, m, d);
  }
  return new Date(s);
};

const formatDate = (dateString) => {
  if (!dateString) return '-';
  const date = parseDateForDisplay(dateString);
  return date.toLocaleDateString();
};

const formatDocumentStatusSummary = (client) => {
  if (!client) return '-';
  const statusKey = String(client.paperwork_status_key || '').toLowerCase();
  if (statusKey === 'all_needed') {
    return client.paperwork_status_label || 'All Needed';
  }
  const cnt = client.paperwork_needed_count;
  if (cnt !== undefined && cnt !== null && cnt !== '') {
    const n = Number(cnt);
    if (Number.isFinite(n)) {
      if (n <= 0) return 'Completed';
      if (n > 1) return 'Multiple Needed';
      const lbl = String(client.paperwork_status_label || '').trim();
      return lbl ? `${lbl} Needed` : 'Needed';
    }
  }
  // Fallback to legacy single status label (if checklist not available).
  return client.paperwork_status_label || '-';
};

const formatDocumentStatus = (status) => {
  const statusMap = {
    'NONE': 'None',
    'UPLOADED': 'Uploaded',
    'PACKET': 'Packet',
    'APPROVED': 'Approved',
    'REJECTED': 'Rejected'
  };
  return statusMap[status] || status;
};

function assignmentTooltip(client) {
  const actor=client.assigned_by_name || client.provider_assigned_by_name;
  return `Assigned to ${client.provider_name || 'provider'}${actor ? ` by ${actor}` : ' · Assigning staff member not recorded'}${client.referral_date ? ` · ${formatDate(client.referral_date)}` : ''}`;
}

const formatClientStatus = (client) => {
  const label = String(client?.client_status_label || '').trim();
  if (label) return label;
  const status = String(client?.status || '').toUpperCase();
  const map = {
    'PACKET': 'Packet',
    'SCREENER': 'Screener',
    'RETURNING': 'Returning',
    'PENDING_REVIEW': 'Pending',
    'ACTIVE': 'Current',
    'ON_HOLD': 'Waitlist',
    'DECLINED': 'Declined',
    'ARCHIVED': 'Inactive'
  };
  return map[status] || (status ? status.toLowerCase() : '-');
};



const cancelEdit = () => {
  // kept for legacy callers; provider inline editing removed
};

// Workflow editing removed; "status" is now treated as an internal archive flag.

/** ROI expiry CSS class — red if expired/within 30 days, amber if within 90 days. */
function roiExpiryClass(client) {
  if (!client?.roi_expires_at) return '';
  const diffDays = (new Date(client.roi_expires_at) - Date.now()) / 86_400_000;
  if (diffDays < 0) return 'cm-roi--expired';
  if (diffDays < 30) return 'cm-roi--soon';
  if (diffDays < 90) return 'cm-roi--warn';
  return 'cm-roi--ok';
}

/** Full-page client profile (same pattern as admin user / provider profiles). */
const openClientDetail = (client) => {
  const id = Number(client?.id || 0);
  if (!id) return;
  closeClientPanel();
  const orgSlug = String(route.params?.organizationSlug || '').trim();
  const path = orgSlug ? `/${orgSlug}/admin/clients/${id}` : `/admin/clients/${id}`;
  router.push({ path });
};
function closeRowMenu(event){const menu=event?.target?.closest?.('details.cm-row-actions');if(menu)menu.open=false;}
function positionRowMenu(event){
 const details=event.target;if(!details.open)return;
 document.querySelectorAll('details.cm-row-actions[open]').forEach(other=>{if(other!==details)other.open=false;});
 const menu=details.querySelector('.cm-action-menu'),anchor=details.getBoundingClientRect();if(!menu)return;
 menu.style.left=`${Math.max(8,Math.min(window.innerWidth-220,anchor.right-210))}px`;
 const height=Math.min(menu.scrollHeight,window.innerHeight*.75);
 menu.style.top=`${Math.max(8,anchor.bottom+height>window.innerHeight?anchor.top-height:anchor.bottom+4)}px`;
}

const dupesCanForceCreate = ref(false);

const openDupesModal = (matches, { canForceCreate = false } = {}) => {
  dupesMatches.value = Array.isArray(matches) ? matches : [];
  dupesForNewClient.value = { ...newClient.value };
  dupesCanForceCreate.value = !!canForceCreate;
  dupesModalOpen.value = true;
};

const createClient = async ({ forceCreate = false } = {}) => {
  if (creating.value) return;
  try {
    creating.value = true;
    error.value = '';
    const schedule = normalizeExchangeSchedule(createSchedule.value);
    if (createOutcome.value === 'assign' && !newClient.value.provider_id) throw new Error('Select a provider before assigning this client');

    // The agency_id must be the parent agency org. Prefer active agency context, but fall back
    // to the selected organization's affiliation (super admin / platform-wide org picker).
    const orgId = Number(createdClientRecord.value?.organization_id || newClient.value?.organization_id) || null;
    const org = orgId ? (linkedOrganizations.value || []).find((o) => Number(o?.id) === orgId) : null;
    const agencyId = Number(createdClientRecord.value?.agency_id) || createAgencyEffectiveId.value || (org?.affiliated_agency_id ? Number(org.affiliated_agency_id) : null);

    if (!agencyId) {
      error.value = 'Unable to determine agency. Please ensure you are associated with an agency.';
      creating.value = false;
      return;
    }

    if (createMode.value === 'paper') { error.value = 'Use Upload school paper packet to review and submit this packet.'; return; }
    if (!createdClientRecord.value && createMode.value === 'fax' && !faxReview.value?.ready) {
      error.value = 'Review the fax fields and select a referring organization first.';
      return;
    }
    // Normalize optional fields
    const payload = {
      ...newClient.value,
      client_type: String(newClient.value?.client_type || '').toLowerCase(),
      school_year: normalizeSchoolYearLabel(newClient.value.school_year) || null,
      grade: normalizeGradeForSave(newClient.value.grade),
      insurance_type_id: newClient.value.insurance_type_id ? Number(newClient.value.insurance_type_id) : null,
      doc_date: newClient.value.doc_date ? String(newClient.value.doc_date).slice(0, 10) : null,
      // Assign provider/day in a second call so slot adjustments are enforced centrally.
      provider_id: canBackofficeEdit.value ? null : Number(authStore.user?.id),
      service_day: null,
      agency_id: agencyId,
      source: 'ADMIN_CREATED',
      ...(createMode.value === 'fax' && !createdClientRecord.value ? { faxIntake: faxReview.value, full_name: faxReview.value.fullName } : {}),
      ...(forceCreate ? { forceCreate: true } : {})
    };

    const created = createdClientRecord.value || (await api.post('/clients', payload)).data;
    if (!created?.id) throw new Error('The client could not be saved');
    createdClientRecord.value = created;
    const warningMeta = created?.warningMeta || null;
    const archivedMatches = Array.isArray(warningMeta?.matches)
      ? warningMeta.matches.filter((m) => String(m?.workflowStatus || '').toUpperCase() === 'ARCHIVED')
      : [];
    const shouldOfferUnarchive = !forceCreate && !!(warningMeta?.canUnarchive || archivedMatches.length);

    const warnings = Array.isArray(created?.warnings) ? created.warnings : [];
    if (warnings.length > 0 && !shouldOfferUnarchive) {
      // Non-blocking warnings (duplicates, etc.)
      alert(`Client created with warnings:\n- ${warnings.join('\n- ')}`);
    }

    // Apply Document Status selections (Needed/Received)
    if (created?.id && !createdDocumentsSaved.value && (createPaperworkStatuses.value || []).length) {
      try {
        const updates = (createPaperworkStatuses.value || []).map((s) => ({
          paperwork_status_id: Number(s.id),
          is_needed: (createDocsNeededIds.value || []).includes(Number(s.id))
        }));
        await api.put(`/clients/${created.id}/document-status`, { updates });
        createdDocumentsSaved.value = true;
      } catch (e) {
        const msg = e?.response?.data?.error?.message || 'Document Status could not be saved';
        error.value = `Client was created, but Document Status could not be saved: ${msg}. Please open the client and set Document Status again.`;
        await fetchClients();
        return;
      }
    }

    const hasRecords = createMode.value === 'paste' && Object.values(createRecords).some(text => text.trim());
    if (hasRecords && !createdRecordsImported.value) {
      showCreatedRecordsImport.value = true;
      return;
    }
    const listing = await finishClientCreation({ api, clientId: created.id, agencyId, organizationId: Number(created.organization_id) || orgId,
      schedule, matchingPreferences: createMatchingPreferences.value, outcome: createOutcome.value, providerId: newClient.value.provider_id,
      serviceKind:newClient.value.client_type==='learning'?'tutoring':null, serviceDay: newClient.value.service_day, isSchool: selectedOrgIsSchool.value, clientAlert: newClient.value.client_alert });
    await fetchClients();
    if (listing?.notifications?.failed) {
      error.value = 'Client saved and posted, but some notification emails could not be sent. The listing is available in Client Exchange.';
      // Keep the existing client in view; retrying will reuse its listing.
      return;
    }
    closeDupesModal();
    if (shouldOfferUnarchive) openDupesModal(warningMeta.matches || archivedMatches, { canForceCreate: false });
    creating.value = false;
    closeCreateModal();
  } catch (err) {
    console.error('Client save could not complete', { status: err.response?.status || null });
    const status = err.response?.status;
    const data = err.response?.data || {};
    const meta = data?.errorMeta || data?.error?.errorMeta || null;
    if (status === 409 && meta?.matches && Array.isArray(meta.matches)) {
      openDupesModal(meta.matches, {
        canForceCreate: !!meta.canUnarchive || meta.code === 'ARCHIVED_MATCH'
      });
      return;
    }
    error.value = `${createdClientRecord.value ? 'Client is saved; completion needs attention. ' : ''}${data?.error?.message || data?.error || err.message || 'Failed to create client'}`;
  } finally {
    creating.value = false;
  }
};

const createClientAnyway = async () => {
  await createClient({ forceCreate: true });
};

const closeCreateModal = () => {
  if (creating.value || showCreatedRecordsImport.value) return;
  createMode.value = 'paste';
  createDemographicsVersion++;
  parsingCreateDemographics.value = false;
  if (createdClientRecord.value) fetchClients();
  createdClientRecord.value = null;
  createdRecordsImported.value = false;
  createdDocumentsSaved.value = false;
  createOutcome.value = canBackofficeEdit.value ? 'unassigned' : 'assign';
  createSchedule.value = {};
  createMatchingPreferences.value = {};
  for (const key of Object.keys(createRecords)) createRecords[key] = '';
  faxReview.value = null;
  showCreateModal.value = false;
  if (receivedFaxSource.value) {
    const query = { ...route.query };
    for (const key of ['new', 'faxId', 'faxPracticeId', 'faxAgencyId']) delete query[key];
    router.replace({ query });
  }
  createAgencyId.value = '';
  cancelAddLanguage();
  newClient.value = {
    organization_id: null,
    client_type: '',
    initials: '',
    full_name: '',
    provider_id: null,
    client_alert: '',
    provider_make_primary: true,
    service_day: '',
    client_status_id: null,
    insurance_type_id: null,
    school_year: '',
    grade: '',
    submission_date: new Date().toISOString().split('T')[0],
    referral_date: new Date().toISOString().split('T')[0],
    doc_date: '',
    paperwork_delivery_method_id: null,
    primary_client_language: '',
    primary_parent_language: ''
  };
  createDocsNeededIds.value = [];
};

const closeDupesModal = () => {
  dupesModalOpen.value = false;
  dupesMatches.value = [];
  dupesForNewClient.value = null;
  dupesCanForceCreate.value = false;
};

const unarchiveMatch = async (m) => {
  if (!m?.clientId) return;
  const payload = {
    organization_id: dupesForNewClient.value?.organization_id || undefined,
    provider_id: dupesForNewClient.value?.provider_id ?? undefined
  };
  try {
    await api.post(`/clients/${m.clientId}/unarchive`, payload);
    await fetchClients();
    closeDupesModal();
    closeCreateModal();
  } catch (e) {
    alert(e.response?.data?.error?.message || e.message || 'Failed to unarchive client');
  }
};

const handleBulkImported = () => {
  fetchClients();
};

/** Legacy ?clientId= deep links → canonical full-page profile URL. */
const openClientFromQuery = async () => {
  const raw = route.query?.clientId;
  const id = raw ? parseInt(String(raw), 10) : null;
  if (!id) return;
  const orgSlug = String(route.params?.organizationSlug || '').trim();
  const path = orgSlug ? `/${orgSlug}/admin/clients/${id}` : `/admin/clients/${id}`;
  const query = {};
  const tab = String(route.query?.tab || '').trim();
  if (tab) query.tab = tab;
  const docId = Number(route.query?.documentId);
  if (Number.isFinite(docId) && docId > 0) query.documentId = String(docId);
  try {
    await router.replace({ path, query: Object.keys(query).length ? query : {} });
  } catch (e) {
    console.warn('Failed to redirect client deep link:', e?.message || e);
  }
};

const listPreferences = { platformTenantFilter, clientStatusFilter, workflowStatusFilter, devFillFilter, organizationFilter, providerFilter, skillsOnly, sortBy, pageSize, renewalFlagFilter, summaryFilter, cmViewMode, includeInactive };
const listPreferencesKey = computed(() => `client-management-preferences-v2:${authStore.user?.id || 'anon'}`);
function restoreListPreferences() {
  try { const saved = JSON.parse(localStorage.getItem(listPreferencesKey.value) || '{}'); for (const [key, target] of Object.entries(listPreferences)) if (Object.hasOwn(saved,key) && typeof saved[key] === typeof target.value) target.value = saved[key]; } catch { /* Preferences are optional. */ }
}
watch(() => Object.fromEntries(Object.entries(listPreferences).map(([key,target]) => [key,target.value])), value => { try { localStorage.setItem(listPreferencesKey.value,JSON.stringify(value)); } catch {} }, { deep:true });
watch(displayMode, () => { if (usingServerPagination.value && sortParts().field === 'initials') fetchClients(); });
const workspaceState = {
  clients, clientStatuses, directoryStatusCatalog, availableProviders, linkedOrganizations, serverTotal, serverSummary,
  searchQuery, parsedSearch, clientStatusFilter, workflowStatusFilter, devFillFilter,
  organizationFilter, providerFilter, skillsOnly, includeInactive, sortBy, currentPage, pageSize, platformTenantFilter,
  renewalFlagFilter, cmViewMode, pendingIntakeCount, exchangeListingCount, nameDuplicateGroupCount,
  referralEntryFilter, referralDirectionFilter, referralFilterEntries, schoolSearchQuery
};
let activeWorkspaceKey = null;
function currentWorkspaceKey() {
  return clientManagementWorkspaceKey({ userId: authStore.user?.id, role: authStore.user?.role,
    sessionId: localStorage.getItem('sessionId'), agencyId: activeAgencyId.value, path: workspacePath });
}
async function refreshWorkspace() {
  void Promise.allSettled([fetchLinkedOrganizations(), fetchClientStatuses(), fetchProviders()]);
  await fetchClients();
  loadSideCounts();
}
onBeforeUnmount(() => {
  clientRequestSequence++;
  directoryRead.cancel();
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  if (!authStore.user?.id || !activeWorkspaceKey || activeWorkspaceKey !== currentWorkspaceKey() || !workspaceReady.value || error.value) return;
  rememberClientManagementWorkspace(activeWorkspaceKey, {
    state: Object.fromEntries(Object.entries(workspaceState).map(([key, value]) => [key, value.value])),
    selectedIds: [...selectedIds.value], selectedClients: [...selectedClientRecords.value.values()],
    duplicateIds: [...nameDuplicateClientIds.value], requestParams: lastClientRequestParams
  });
});
onMounted(async () => {
  restoreListPreferences();
  loadColumnPrefs();
  if (isSuperAdmin.value) {
    loadHiddenTenants();
  }
  if (isSuperAdmin.value) {
    // Super admins: fetchAgencies() already populates agencies + userAgencies is unused for them.
    // Calling fetchUserAgencies() would incorrectly snap currentAgency back to a default tenant.
    if (!agencyStore.agencies?.length) await agencyStore.fetchAgencies();
  } else {
    if (!agencyStore.userAgencies?.length) await agencyStore.fetchUserAgencies();
  }
  activeWorkspaceKey = currentWorkspaceKey();
  const savedWorkspace = readClientManagementWorkspace(activeWorkspaceKey);
  if (savedWorkspace) {
    for (const [key, value] of Object.entries(savedWorkspace.state)) if (workspaceState[key]) workspaceState[key].value = value;
    selectedIds.value = new Set(savedWorkspace.selectedIds);
    selectedClientRecords.value = new Map(savedWorkspace.selectedClients.map(client => [client.id, client]));
    nameDuplicateClientIds.value = new Set(savedWorkspace.duplicateIds);
    lastClientRequestParams = savedWorkspace.requestParams;
    await nextTick();
    workspaceReady.value = true;
    loadSideCounts();
    fetchClients({ background: true });
    await openClientFromQuery();
    await openCreateClientFromRoute();
    return;
  }
  loadSideCounts();
  // Default the create modal agency to the resolved active agency.
  if (!createAgencyId.value && activeAgencyId.value) {
    createAgencyId.value = String(activeAgencyId.value);
  }
  const pickersReady = Promise.all([fetchLinkedOrganizations(), fetchClientStatuses(), fetchProviders()]);
  // Deep-link: /admin/clients?client_status_key=prospective
  const statusKeyQ = String(route.query?.client_status_key || route.query?.clientStatusKey || '').trim().toLowerCase();
  if (statusKeyQ) await pickersReady;
  if (statusKeyQ) {
    const match = clientStatuses.value.find(status => String(status.status_key || '').toLowerCase() === statusKeyQ);
    clientStatusFilter.value = match ? String(match.id) : `key:${statusKeyQ}`;
  }
  await nextTick();
  workspaceReady.value = true;
  await fetchClients();
  await openClientFromQuery();
  await openCreateClientFromRoute();


});

watch(
  () => createAgencyEffectiveId.value,
  async () => {
    if (!showCreateModal.value || createdClientRecord.value) return;
    // Changing agency in the create modal should refresh org/provider/status dropdowns.
    newClient.value.organization_id = null;
    newClient.value.provider_id = canBackofficeEdit.value ? null : authStore.user?.id || null;
    newClient.value.service_day = '';
    newClient.value.insurance_type_id = null;
    await fetchLinkedOrganizations();
    if (!(allowedCreateClientTypes.value || []).some((o) => o.value === newClient.value.client_type)) {
      newClient.value.client_type = allowedCreateClientTypes.value?.[0]?.value || '';
    }
    await fetchClientStatuses();
    await fetchProviders();
    await fetchCreatePaperworkStatuses();
    await fetchCreateInsuranceTypes();
  }
);

watch(
  () => newClient.value?.organization_id,
  async () => {
    // Reset downstream selections when org changes
    newClient.value.provider_id = canBackofficeEdit.value ? null : authStore.user?.id || null;
    newClient.value.service_day = '';
    newClient.value.paperwork_delivery_method_id = null;
    deliveryMethods.value = [];
    providerAssignmentsForOrg.value = [];

    const selectedOrg = selectedNewClientOrg.value;
    const selectedOrgType = String(selectedOrg?.organization_type || '').toLowerCase();
    const allowed = new Set((allowedCreateClientTypes.value || []).map((o) => String(o.value || '').toLowerCase()));
    if (selectedOrgType === 'learning' && allowed.has('learning')) {
      newClient.value.client_type = 'learning';
    } else if (selectedOrgType === 'life_coach' && allowed.has('basic_nonclinical')) {
      newClient.value.client_type = 'basic_nonclinical';
    } else if ((selectedOrgType === 'program' || selectedOrgType === 'clinical') && allowed.has('clinical')) {
      newClient.value.client_type = 'clinical';
    } else if (selectedOrgType === 'school' && allowed.has('school')) {
      newClient.value.client_type = 'school';
    } else if (!allowed.has(String(newClient.value.client_type || '').toLowerCase())) {
      newClient.value.client_type = allowedCreateClientTypes.value?.[0]?.value || '';
    }

    await fetchProviderAssignmentsForOrg();
    await fetchDeliveryMethodsForSchool();
  }
);

watch(
  () => allowedCreateClientTypes.value,
  (opts) => {
    const allowed = new Set((opts || []).map((o) => String(o.value || '').toLowerCase()));
    const cur = String(newClient.value?.client_type || '').toLowerCase();
    if (!allowed.has(cur)) {
      newClient.value.client_type = opts?.[0]?.value || '';
    }
  },
  { deep: true }
);

watch(
  () => newClient.value?.provider_id,
  () => {
    // Force day re-selection when provider changes
    newClient.value.service_day = '';
  }
);

watch(() => route.query?.clientId, async () => {
  await openClientFromQuery();
});

// Refetch when active agency scope changes (route slug or header tenant selection).
watch(() => activeAgencyId.value, (newId, oldId) => {
  if (!workspaceReady.value || newId === oldId) return;
  clearSelection();
  platformTenantFilter.value = '';
  activeWorkspaceKey = currentWorkspaceKey();
  currentPage.value = 1;
  if (!createAgencyId.value && newId) {
    createAgencyId.value = String(newId);
  }
  fetchLinkedOrganizations();
  fetchClientStatuses();
  fetchProviders();
  fetchClients();
});

watch([() => directoryAgencyIds.value.join(','), devFillFilter, cmViewMode], () => {
  if (workspaceReady.value) loadSideCounts();
});

watch(() => pageSize.value, (newSize, oldSize) => {
  if (!workspaceReady.value || !usingServerPagination.value) return;
  if (newSize === oldSize) return;
  if (currentPage.value !== 1) {
    currentPage.value = 1;
    return;
  }
  fetchClients();
});

watch(() => currentPage.value, (newPage, oldPage) => {
  if (!workspaceReady.value || !usingServerPagination.value) return;
  if (newPage === oldPage) return;
  fetchClients();
});
</script>

<style scoped>
.cm-merge-dialog { width: min(960px, calc(100% - 2rem)); max-height: calc(100% - 2rem); padding: 1.25rem; border: 1px solid var(--border, #d9e2ef); border-radius: 12px; color: var(--text-primary); background: var(--card-bg, white); }
.cm-merge-dialog::backdrop { background: rgb(15 23 42 / 52%); }

.cm-inline-checkbox { display: inline-flex; align-items: center; gap: 8px; }
.cm-clients-table .cm-client-row--inactive td { background: #eef0f3; }
[data-theme="dark"] .cm-clients-table .cm-client-row--inactive td { background: #29323c; }
.cm-inactive-badge { display: inline-block; margin-inline-start: 6px; border-radius: 999px; padding: 3px 8px; background: #dce0e5; color: #344054; font-weight: 600; }
.cm-client-agency-logo { width: 22px; height: 22px; object-fit: contain; vertical-align: middle; margin-right: 6px; border-radius: 5px; }
.cm-row-actions { position: relative; }
.cm-row-actions summary { cursor: pointer; list-style: none; }
.cm-row-actions[open] { z-index: 5; }
.cm-row-actions button { display: block; min-width: 120px; padding: 8px; background: var(--bg-primary,#fff); color:var(--text-primary,#17345c); border: 1px solid #ddd; }

.client-mgmt-page {
  --cm-purple: #7c3aed;
  --cm-green: #12b76a;
  --cm-amber: #f79009;
  --cm-red: #f04438;
  --cm-surface: var(--bg-card, var(--bg));
  --cm-border: var(--border);
  --cm-muted: var(--text-secondary);
  padding-top: 24px;
  padding-bottom: 48px;
}

.cm-page-header {
  align-items: center;
  gap: 16px;
  margin-bottom: 16px;
}
.cm-refresh-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;
  color: var(--app-muted, #64748b);
  padding: 4px 0 8px;
}
@keyframes cm-spin {
  to { transform: rotate(360deg); }
}
.cm-refresh-spinner {
  display: inline-block;
  width: 12px;
  height: 12px;
  border: 2px solid var(--app-line, #cbd5e1);
  border-top-color: var(--primary, #2d6a4f);
  border-radius: 50%;
  animation: cm-spin 0.7s linear infinite;
}

.cm-header-copy h1 {
  margin: 0 0 4px;
  font-size: 1.45rem;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.cm-subtitle {
  margin: 0;
  color: var(--cm-muted);
  font-size: 0.85rem;
  max-width: 52rem;
}

.cm-header-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

/* Modern compact header buttons */
.cm-hbtn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0.38rem 0.85rem;
  border-radius: 8px;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.12s;
  white-space: nowrap;
}
.cm-hbtn--ghost {
  background: transparent;
  color: var(--text-secondary, #374151);
  border-color: var(--border, #e5e7eb);
}
.cm-hbtn--ghost:hover { background: var(--surface-muted, #f3f4f6); }
.cm-hbtn--danger { color: var(--app-text-red, #b91c1c); }
.cm-hbtn--primary {
  background: var(--primary, #2d6a4f);
  color: #fff;
  border-color: transparent;
  box-shadow: 0 1px 4px rgba(45, 106, 79, 0.25);
}
.cm-hbtn--primary:hover { filter: brightness(1.07); }

/* View mode tabs */
.cm-view-tabs {
  display: flex;
  gap: 2px;
  margin-bottom: 1rem;
  background: var(--surface-muted, #f1f5f9);
  border-radius: 10px;
  padding: 4px;
  width: fit-content;
}
.cm-view-tab {
  background: transparent;
  border: none;
  padding: 7px 18px;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary, #6b7280);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: all 0.12s;
}
.cm-view-tab.active {
  background: var(--card-bg, #fff);
  color: var(--text, #111827);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.09);
}
.cm-view-badge {
  background: #2d6a4f;
  color: #fff;
  border-radius: 999px;
  padding: 0 7px;
  font-size: 11px;
  font-weight: 800;
}
.cm-view-badge--neutral {
  background: var(--surface-muted, #e5e7eb);
  color: var(--text-secondary, #374151);
}
.cm-view-badge--blue {
  background: #2563eb;
  color: #fff;
}
.cm-view-badge--warn {
  background: #c2410c;
  color: #fff;
}
.cm-inline-panel {
  padding-bottom: 2rem;
}
.cm-inline-panel--exchange {
  max-width: none;
}
/* Open-profile arrow button */
.cm-open-btn {
  padding: 0.2rem 0.45rem;
  font-size: 0.78rem;
}
/* Active row highlight */
.cm-client-row--active {
  background: var(--app-surface-muted, #f0fdf4) !important;
}
.cm-client-row--pinned {
  background: var(--app-tint-green, #dcfce7) !important;
  box-shadow: inset 3px 0 0 #16a34a;
}

.cm-summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-bottom: 18px;
}

.cm-summary-card {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  background: var(--cm-surface);
  border: 1px solid var(--cm-border);
  border-radius: 14px;
  padding: 16px 18px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.cm-summary-icon {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  font-size: 18px;
  font-weight: 700;
  flex-shrink: 0;
}

.cm-summary-total .cm-summary-icon { background: var(--app-surface-muted, #f4f3ff); color: var(--cm-purple); }
.cm-summary-completed .cm-summary-icon { background: var(--app-surface-muted, #ecfdf3); color: var(--cm-green); }
.cm-summary-pending .cm-summary-icon { background: var(--app-surface-muted, #fffaeb); color: var(--cm-amber); }
.cm-summary-attention .cm-summary-icon { background: var(--app-surface-muted, #fef3f2); color: var(--cm-red); }

.cm-summary-value {
  font-size: 1.65rem;
  font-weight: 700;
  line-height: 1.1;
  color: var(--app-ink, #101828);
}

.cm-summary-label {
  font-size: 0.92rem;
  font-weight: 600;
  color: var(--app-ink, #344054);
  margin-top: 2px;
}

.cm-summary-meta {
  font-size: 0.8rem;
  color: var(--cm-muted);
  margin-top: 2px;
}

.cm-toolbar-card {
  margin-bottom: 16px;
  padding: 16px 18px;
  background: var(--cm-surface);
  border: 1px solid var(--cm-border);
  border-radius: 14px;
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.cm-search-row {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
}

.cm-search-wrap {
  position: relative;
  flex: 1 1 320px;
}

.cm-search-icon {
  position: absolute;
  left: 14px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--cm-muted);
  font-size: 18px;
  pointer-events: none;
}

.cm-search-input {
  width: 100%;
  min-width: 0;
  padding: 11px 14px 11px 40px;
  border: 1px solid var(--cm-border);
  border-radius: 12px;
  font-size: 14px;
  background: var(--app-surface, #fcfcfd);
}

.cm-search-input:focus {
  outline: none;
  border-color: var(--app-line, #b692f6);
  box-shadow: 0 0 0 4px rgba(124, 58, 237, 0.12);
}

.cm-display-toggle {
  border-radius: 12px;
  border-color: var(--cm-border);
  overflow: hidden;
}

.cm-display-toggle .display-mode-btn.active {
  background: var(--cm-purple);
}

.cm-search-hints {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 10px;
  font-size: 12px;
}

.cm-search-hint {
  border: 1px solid var(--cm-border);
  background: var(--app-surface-muted, #f9fafb);
  color: var(--app-muted, #475467);
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}

.cm-search-hint:hover {
  background: var(--app-surface-muted, #f4f3ff);
  border-color: var(--app-line, #d9d6fe);
  color: var(--app-text-violet, #5925dc);
}

.cm-filter-row {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--app-line, #f2f4f7);
}

.cm-pagination-bar {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--app-line, #f2f4f7);
}

.cm-columns-btn {
  border-radius: 10px;
}

.clients-table-container {
  overflow-x: auto;
  background: var(--cm-surface);
  border-radius: 14px;
  border: 1px solid var(--cm-border);
  box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
}

.cm-clients-table thead {
  background: var(--bg-alt);
}

.cm-clients-table {
  table-layout: fixed;
  width: 100%;
}

.cm-clients-table th {
  font-size: 11px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--app-muted, #667085);
  padding: 10px 8px;
  user-select: none;
}

.cm-clients-table td {
  padding: 10px 8px;
  vertical-align: middle;
}

.cm-sortable {
  cursor: pointer;
}

.cm-sortable:hover {
  color: var(--app-text-green, #0f766e);
}

.cm-sort-indicator {
  display: inline-block;
  margin-left: 0.25rem;
  font-size: 0.65rem;
  opacity: 0.7;
}

.cm-client-row {
  border-left: 4px solid transparent;
  background: linear-gradient(90deg, var(--cm-row-accent-soft, transparent) 0%, transparent 28%);
}

.cm-client-row:hover {
  background: linear-gradient(90deg, var(--cm-row-accent-soft, var(--bg-alt)) 0%, var(--bg-alt) 28%);
}

.cm-clients-table .col-initials {
  width: 17%;
  max-width: 210px;
}

.cm-clients-table .col-renewal {
  width: 108px;
}

.cm-clients-table .col-demo {
  width: 58px;
}

.cm-clients-table .col-actions {
  width: 118px;
}

.client-row .initials-cell {
  font-weight: 600;
  text-decoration: none;
  overflow: hidden;
}

.cm-initials-badge {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  padding: 4px 8px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 11px;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.renewal-cell {
  min-width: 0;
}

.renewal-cell .renewal-flags {
  max-width: 100%;
}

.cm-renewal-btn {
  margin-top: 4px;
  width: 100%;
  max-width: 96px;
}

.btn-xs {
  padding: 3px 7px;
  font-size: 11px;
  line-height: 1.25;
}

.actions-cell {
  white-space: nowrap;
}

.actions-cell .btn {
  width: auto;
  flex: 0 0 auto;
  padding: 3px 7px;
  font-size: 11px;
}

.actions-cell .btn + .btn {
  margin-left: 4px;
}
.cm-dupe-chip {
  display: inline-flex;
  align-items: center;
  margin-left: 6px;
  padding: 3px 7px;
  border-radius: 999px;
  background: var(--app-tint-red, #ffedd5);
  color: var(--app-text-red, #9a3412);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.02em;
}

.cm-affiliation-badge {
  display: inline-flex;
  align-items: center;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 12px;
  font-weight: 600;
  max-width: 220px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.cm-affiliation-link {
  cursor: pointer;
  text-decoration: none;
}

.cm-status-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}

.cm-provider-label {
  font-weight: 600;
  font-size: 13px;
  display: block;
}
.cm-provider-assign { border:0; padding:0; background:transparent; font:inherit; text-align:left; text-decoration:underline; cursor:pointer; }
.modal-overlay.cm-provider-assign-overlay { z-index:11000; }
.modal-content.cm-provider-dialog { width:min(960px,96vw); max-width:960px; max-height:90dvh; overflow:auto; }
.cm-provider-dialog-header { display:flex; align-items:start; justify-content:space-between; gap:16px; }
.cm-provider-dialog-header h3 { margin:0; }
.cm-provider-dialog-header p { margin:6px 0 0; }
.cm-referral-date {
  display: block;
  font-size: 11px;
  color: var(--text-secondary, #6b7280);
  margin-top: 1px;
}

.cm-doc-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
}

.cm-doc-completed { color: var(--app-text-green, #027a48); }
.cm-doc-pending { color: var(--app-text-red, #b54708); }
.cm-doc-attention { color: var(--app-text-red, #b42318); }
.cm-doc-neutral { color: var(--app-muted, #475467); }

.cm-doc-icon {
  font-size: 12px;
  line-height: 1;
}

.cm-view-btn {
  border-radius: 10px;
}

.cm-kebab-btn {
  border-radius: 10px;
  min-width: 34px;
  padding-inline: 8px;
}

@media (max-width: 1100px) {
  .cm-summary-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 720px) {
  .cm-summary-grid {
    grid-template-columns: 1fr;
  }

  .cm-page-header {
    flex-direction: column;
  }
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 24px;
}

.header-actions {
  display: flex;
  gap: 12px;
}

.table-controls {
  margin-bottom: 20px;
  padding: 16px;
  background: var(--bg-alt);
  border-radius: 8px;
}

.filter-group {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  align-items: center;
}

.columns-control {
  position: relative;
}

.columns-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 30;
  background: var(--bg-card, var(--bg));
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: var(--shadow);
  padding: 10px 12px;
  min-width: 210px;
}

.columns-item {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 13px;
  color: var(--text-primary);
  padding: 4px 0;
}

.search-input {
  flex: 1;
  min-width: 200px;
  padding: 8px 12px;
  border: 2px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
}

.filter-select {
  padding: 8px 12px;
  border: 2px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
  min-width: 150px;
}

.display-mode-toggle {
  display: flex;
  border: 2px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
  flex-shrink: 0;
}
.display-mode-btn {
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 500;
  background: var(--bg-alt, #f9f9f9);
  border: none;
  border-right: 1px solid var(--border);
  cursor: pointer;
  color: var(--text-secondary, #666);
  transition: background 0.15s, color 0.15s;
}
.display-mode-btn:last-child { border-right: none; }
.display-mode-btn.active {
  background: var(--color-primary, #2d6a4f);
  color: #fff;
}
.display-mode-btn:hover:not(.active) {
  background: var(--border, #e0e0e0);
}

.school-search {
  position: relative;
  min-width: 220px;
}

.school-search-input {
  width: 100%;
  padding: 8px 12px;
  border: 2px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
}

.school-search-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  right: 0;
  z-index: 20;
  background: var(--bg-card, var(--bg));
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: var(--shadow);
  max-height: 280px;
  overflow: auto;
  padding: 6px;
}

.school-search-item {
  width: 100%;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 10px;
  border: 0;
  background: transparent;
  cursor: pointer;
  border-radius: 8px;
  text-align: left;
  font: inherit;
}

.school-search-item:hover {
  background: var(--bg-alt);
}

.school-search-name {
  font-weight: 600;
}

.school-search-meta {
  color: var(--text-secondary);
  font-size: 12px;
}

.link-button {
  padding: 0;
  border: none;
  background: transparent;
  color: var(--primary);
  cursor: pointer;
  text-decoration: underline;
  font: inherit;
}

.link-button:hover {
  opacity: 0.85;
}

.bulk-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  background: var(--bg-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
  margin-bottom: 10px;
}

.bulk-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.bulk-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.bulk-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.bulk-group .btn {
  width: auto;
  flex: 0 0 auto;
}

.select-cell {
  width: 34px;
}

.btn-danger {
  background: var(--danger, #d92d20);
  color: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08);
}

.btn-danger:hover {
  opacity: 0.92;
}

.pagination-bar {
  margin-top: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.pagination-left,
.pagination-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.pagination-meta {
  color: var(--text-secondary);
  font-size: 13px;
}

.page-size {
  min-width: 140px;
}

.clients-table-container {
  overflow-x: auto;
  background: var(--bg-card, var(--bg));
  border-radius: 8px;
  border: 1px solid var(--border);
}

.clients-table {
  width: 100%;
  border-collapse: collapse;
}

.clients-table thead {
  background: var(--bg-alt);
}

.clients-table th {
  padding: 8px 10px;
  text-align: left;
  font-weight: 600;
  color: var(--text-primary);
  border-bottom: 2px solid var(--border);
  white-space: nowrap;
}

.clients-table td {
  padding: 8px 10px;
  border-bottom: 1px solid var(--border);
  color: var(--text-primary);
}

.client-row {
  cursor: pointer;
  transition: background 0.2s;
}

.client-row:hover {
  background: var(--bg-alt);
}

.inline-select {
  padding: 4px 8px;
  border: 2px solid var(--primary);
  border-radius: 4px;
  font-size: 13px;
  background: var(--bg-card, var(--bg));
}

.editable-field {
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  transition: background 0.2s;
}

.editable-field:hover {
  background: var(--bg-alt);
}

.doc-status-badge {
  display: inline-block;
  padding: 4px 8px;
  border-radius: 6px;
  font-size: 12px;
  font-weight: 500;
}

.doc-none {
  background: var(--app-surface-muted, #e2e3e5);
  color: var(--app-ink, #383d41);
}

.doc-uploaded {
  background: var(--app-tint-amber, #fff3cd);
  color: var(--app-text-red, #856404);
}

.doc-approved {
  background: var(--app-tint-green, #d4edda);
  color: var(--app-ink, #155724);
}

.doc-rejected {
  background: var(--app-tint-red, #f8d7da);
  color: var(--app-text-red, #721c24);
}

.empty-state {
  text-align: center;
  padding: 60px 20px;
  color: var(--text-secondary);
}

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.6);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.modal-content {
  background: var(--app-surface, white);
  padding: 32px;
  border-radius: 12px;
  max-width: 600px;
  width: 90%;
  max-height: 90vh;
  overflow-y: auto;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 24px;
  padding-top: 24px;
  border-top: 2px solid var(--border);
}

.form-group {
  margin-bottom: 20px;
}

.form-group label {
  display: block;
  margin-bottom: 8px;
  font-weight: 500;
  color: var(--text-primary);
}

.form-group input,
.form-group select {
  width: 100%;
  padding: 10px 12px;
  border: 2px solid var(--border);
  border-radius: 6px;
  font-size: 14px;
}

.form-group small {
  display: block;
  margin-top: 4px;
  color: var(--text-secondary);
  font-size: 12px;
}

.cm-dev-fill-badge {
  display: inline-block;
  margin-right: 8px;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  background: var(--app-tint-amber, #fef3c7);
  color: var(--app-text-red, #92400e);
  border: 1px solid var(--app-line, #fcd34d);
}
@media (max-width: 720px) {
 .cm-clients-table, .cm-clients-table tbody { display:block; width:100%; min-width:0; }
 .cm-clients-table thead { display:none; }
 .cm-clients-table .cm-client-row { display:flex; flex-direction:column; margin:12px 0; padding:12px; border:1px solid var(--border,#dbe3e7); border-radius:12px; }
 .cm-clients-table .cm-client-row td { display:flex; flex-wrap:wrap; align-items:center; gap:8px; width:auto; min-width:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; padding:6px 0; border:0; }
 .cm-clients-table td[data-label]::before { content:attr(data-label); flex:0 0 82px; font-size:12px; color:var(--text-secondary,#536570); }
 .cm-clients-table .cm-initials-badge, .cm-clients-table .cm-affiliation-badge { min-width:0; max-width:100%; white-space:normal; overflow-wrap:anywhere; }
 .cm-clients-table .actions-cell { position:static; justify-content:flex-start; }
}
.client-mgmt-page{max-width:none;width:100%;padding:14px 18px}.cm-clients-table .col-initials{min-width:180px;max-width:270px}.cm-clients-table td,.cm-clients-table th{padding-left:10px;padding-right:10px}.cm-header-copy h1{margin:4px 0}

.cm-summary-grid { gap:8px; margin-bottom:12px; }
.cm-summary-card { padding:10px 12px; gap:9px; align-items:center; text-align:left; font:inherit; cursor:pointer; }
.cm-summary-card:hover, .cm-summary-card[aria-pressed="true"] { border-color:#b7c9e2; background:#f3f7fc; }
.cm-summary-icon { width:30px; height:30px; border-radius:8px; font-size:15px; }
.cm-summary-value { font-size:1.25rem; }.cm-summary-label { font-size:.8rem; }.cm-summary-meta { font-size:.72rem; }
.cm-clients-table { table-layout:auto; width:100%; }
.cm-clients-table th, .cm-clients-table td { padding:7px 8px; font-size:12px; }
.cm-clients-table .col-initials { width:auto; min-width:120px; max-width:220px; }
.cm-clients-table .col-actions { width:150px; min-width:150px; }
.cm-clients-table td { max-width:185px; overflow-wrap:anywhere; }
.cm-initials-badge { white-space:normal; text-align:left; border-radius:8px; }
.cm-status-pill, .cm-affiliation-badge { white-space:normal; padding:4px 7px; }
.actions-cell { white-space:normal; }
.cm-row-actions { display:inline-block; vertical-align:top; margin-left:4px; }
.cm-row-actions[open] { position:relative; }
.cm-row-actions[open] > .cm-action-menu { position:fixed;display:grid;gap:6px;box-sizing:border-box;padding:10px;white-space:normal;width:210px;max-height:75vh;overflow:auto;border:1px solid var(--border,#cbd8e9);border-radius:10px;background:var(--bg-primary,#fff);box-shadow:0 8px 24px #132e4826;z-index:100; }
.cm-row-actions .cm-action-menu :deep(button){width:100%;margin:0;text-align:left;white-space:normal;height:auto;background:var(--bg-primary,#fff);color:var(--text-primary,#17345c);}
.cm-row-actions .cm-action-menu .btn-danger{color:#b42318;}
.cm-packet-btn { border:1px solid #efbad2; background:#fce6f0; color:#9b245a; border-radius:8px; padding:6px 10px; font:inherit; font-size:12px; font-weight:650; cursor:pointer; }
.cm-packet-btn[aria-pressed="true"] { background:#f8cde0; }.cm-filter-clear { border:0; background:#eef3fa; color:#17345c; padding:6px 10px; border-radius:8px; cursor:pointer; }
@media(max-width:720px) { .cm-summary-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }.cm-clients-table .col-initials,.cm-clients-table .col-actions { min-width:0; max-width:100%; } }

</style>
