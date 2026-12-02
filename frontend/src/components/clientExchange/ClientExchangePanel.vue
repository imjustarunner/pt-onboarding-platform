<template>
  <div class="cep-root">
    <!-- Page Header -->
    <div class="cep-page-header">
      <div class="cep-header-copy">
        <h1 class="cep-title">Client Exchange</h1>
        <p class="cep-subtitle">
          Refer a client for a transfer or additional services, through the exchange or directly to a therapist.
        </p>
      </div>
      <div class="cep-header-actions">
        <button class="cep-btn cep-btn--ghost" type="button" @click="load" :disabled="loading">
          {{ loading ? 'Loading…' : '↺ Refresh' }}
        </button>
        <button class="cep-btn cep-btn--primary" type="button" :disabled="!agencyId" @click="showNewReferral = true">+ New client referral</button>
        <button class="cep-btn cep-btn--primary" type="button" @click="openPostModal" :disabled="!agencyId">
          Internal referral
        </button>
      </div>
    </div>

    <details class="cep-banner cep-banner--info" :open="exchangeHelpOpen" @toggle="onExchangeHelpToggle"><summary>How Client Exchange works</summary><p>

      All authorized agency providers can browse general exchange listings and see their own match status, including when closed or waitlisted.
      Direct referrals are limited to their recipient and referring team. Notifications go to matching providers who are open for new clients.
      Clinical means therapy; Learning means tutoring or learning services; Coaching / Consulting is nonclinical.
      </p><button type="button" class="cep-btn cep-btn--ghost cep-btn--sm" @click="exchangeHelpOpen=false">Got it — collapse</button>
    </details>

    <label v-if="directoryAgency === undefined && (agencies.length > 1 || !agencyId)">
      Agency
      <select :value="selectedAgency === 'all' ? 'all' : agencyId || ''" @change="selectedAgency = $event.target.value">
        <option v-if="canBrowseAll" value="all">All authorized agencies</option>
        <option value="">Select an agency…</option>
        <option v-for="agency in agencies" :key="agency.id" :value="agency.id">{{ agency.name }}</option>
      </select>
    </label>

    <p v-if="selectedAgency === 'all' && canBrowseAll" class="cep-scope-note">Browsing {{ browseAgencyIds.length }} authorized agencies. Select an agency to create a new referral.</p>
    <!-- Stats row -->
    <div class="cep-stats">
      <button type="button" class="cep-stat" :aria-pressed="activeTab === 'open'" @click="activeTab = 'open'">
        <div class="cep-stat-icon cep-stat-icon--blue">⇄</div>
        <div>
          <div class="cep-stat-value">{{ openListings.length }}</div>
          <div class="cep-stat-label">Open listings</div>
        </div>
      </button>
      <button type="button" class="cep-stat" :aria-pressed="activeTab === 'closed'" @click="activeTab = 'closed'">
        <div class="cep-stat-icon cep-stat-icon--green">✓</div>
        <div>
          <div class="cep-stat-value">{{ closedListings.length }}</div>
          <div class="cep-stat-label">Closed / assigned</div>
        </div>
      </button>
      <button type="button" class="cep-stat" :aria-pressed="activeTab === 'requests'" @click="activeTab = 'requests'">
        <div class="cep-stat-icon cep-stat-icon--purple">⏳</div>
        <div>
          <div class="cep-stat-value">{{ pendingRequestCount }}</div>
          <div class="cep-stat-label">Pending requests</div>
        </div>
      </button>
      <button type="button" class="cep-stat" :aria-pressed="activeTab === 'mine'" @click="activeTab = 'mine'">
        <div class="cep-stat-icon cep-stat-icon--amber">👥</div>
        <div>
          <div class="cep-stat-value">{{ myListings.length }}</div>
          <div class="cep-stat-label">My activity</div>
        </div>
      </button>
    </div>

    <!-- Tabs + search -->
    <div class="cep-toolbar">
      <div class="cep-tabs" role="tablist">
        <button type="button" class="cep-tab" :class="{ active: activeTab === 'open' }" @click="activeTab = 'open'">
          Open listings
          <span v-if="openListings.length" class="cep-count">{{ openListings.length }}</span>
        </button>
        <button type="button" class="cep-tab" :class="{ active: activeTab === 'mine' }" @click="activeTab = 'mine'">
          My activity
        </button>
        <button type="button" class="cep-tab" :class="{ active: activeTab === 'requests' }" @click="activeTab = 'requests'">
          Manage requests <span v-if="manageableListings.length" class="cep-count">{{ manageableListings.length }}</span>
        </button>
        <button type="button" class="cep-tab" :class="{ active: activeTab === 'closed' }" @click="activeTab = 'closed'">
          Closed / withdrawn
        </button>
        <button type="button" class="cep-tab" :class="{ active: activeTab === 'schools' }" :disabled="!agencyId" @click="activeTab = 'schools'">School opportunities</button>
      </div>



      <DirectorySortControls v-if="activeTab !== 'schools'" v-model:field="sortField" v-model:order="sortOrder"
        :fields="sortFields" label="Sort exchange listings" />
      <div v-if="activeTab !== 'schools'" class="cep-search-wrap">
        <span class="cep-search-icon" aria-hidden="true">⌕</span>
        <input
          v-model="searchQuery"
          type="text"
          placeholder="Search by age, teen, adult, concern, modality…"
          class="cep-search-input"
        />
        <button v-if="searchQuery" class="cep-search-clear" type="button" @click="searchQuery = ''">✕</button>
      </div>
    </div>

    <div v-if="postingReceipt" class="cep-banner cep-banner--info" role="status">{{ postingReceipt }}</div>
    <div v-if="error" class="cep-banner cep-banner--warn">{{ error }}</div>

    <!-- Split layout -->
    <SchoolStaffingWaitlists v-if="activeTab === 'schools' && agencyId" :agency-id="Number(agencyId)" :allow-management="false" />
    <div v-else class="cep-layout" :class="{ 'cep-layout--split': !!selectedListing }">
      <!-- Left: list -->
      <div class="cep-list-col">
        <!-- Open tab -->
        <template v-if="activeTab === 'open' || activeTab === 'requests'">
          <div v-if="!loading && visibleOpen.length === 0" class="cep-empty">
            {{ activeTab === 'requests' ? 'No requests awaiting your assignment.' : searchQuery ? 'No results for your search.' : 'No open listings right now.' }}
          </div>
          <ListingCard
            v-for="listing in visibleOpen"
            :key="listing.id"
            :listing="listing"
            :current-user-id="currentUserId"
            :is-backoffice="listing.canViewAudit ?? isBackoffice"
            :selected="selectedListingId === listing.id"
            :client-label="listingClientLabel(listing)"
            compact
            :requests="requestsByListing[listing.id] || []"
            :requests-loading="requestsLoadingId === listing.id"
            :can-request="canRequest(listing)"
            :request-pending="hasPendingClaim(listing)"
            @select="selectListing(listing)"
            @request="onCardRequest"
            @withdraw="onWithdraw"
            @expand="onExpand"
            @approve="onApprove"
            @deny="onDeny"
          />
        </template>

        <!-- Mine tab -->
        <template v-else-if="activeTab === 'mine'">
          <div class="cep-sub-heading">Listings I posted or currently hold</div>
          <div v-if="!loading && myListings.length === 0" class="cep-empty">
            You haven't posted any clients to the exchange.
          </div>
          <ListingCard
            v-for="listing in visibleMine"
            :key="listing.id"
            :listing="listing"
            :current-user-id="currentUserId"
            :is-backoffice="listing.canViewAudit ?? isBackoffice"
            :selected="selectedListingId === listing.id"
            :client-label="listingClientLabel(listing)"
            compact
            :requests="requestsByListing[listing.id] || []"
            :requests-loading="requestsLoadingId === listing.id"
            :can-request="canRequest(listing)"
            :request-pending="hasPendingClaim(listing)"
            @select="selectListing(listing)"
            @request="onCardRequest"
            @withdraw="onWithdraw"
            @expand="onExpand"
            @approve="onApprove"
            @deny="onDeny"
          />

          <div class="cep-sub-heading" style="margin-top: 1rem;">My requests</div>
          <div v-if="!loading && myRequests.length === 0" class="cep-empty">
            You haven't requested any clients.
          </div>
          <div v-else class="cep-request-list">
            <div v-for="r in myRequests" :key="r.id" class="cep-request-row">
              <div>
                <span class="cep-status-badge" :class="`cep-status-${r.status}`">{{ r.status }}</span>
              </div>
              <div class="cep-request-dates">Requested {{ formatDate(r.createdAt) }}</div>
              <div class="cep-request-listing-status">Listing: {{ r.listingStatus }}</div>
              <button type="button" class="cep-btn cep-btn--ghost cep-btn--sm" @click="openClaimListing(r.listingId)">View client</button>
              <div v-if="r.message" class="cep-request-msg">{{ r.message }}</div>
            </div>
          </div>
        </template>

        <!-- Closed tab -->
        <template v-else>
          <div v-if="!loading && closedListings.length === 0" class="cep-empty">Nothing here yet.</div>
          <ListingCard
            v-for="listing in visibleClosed"
            :key="listing.id"
            :listing="listing"
            :current-user-id="currentUserId"
            :is-backoffice="listing.canViewAudit ?? isBackoffice"
            :selected="selectedListingId === listing.id"
            :client-label="listingClientLabel(listing)"
            compact
            :requests="requestsByListing[listing.id] || []"
            :requests-loading="requestsLoadingId === listing.id"
            :can-request="canRequest(listing)"
            :request-pending="hasPendingClaim(listing)"
            @select="selectListing(listing)"
            @request="onCardRequest"
            @expand="onExpand"
          />
        </template>
      </div>

      <!-- Right: detail panel -->
      <div v-if="selectedListing" ref="detailScroll" class="cep-detail-col">
        <div class="cep-detail-header">
          <div class="cep-detail-header-left">
            <div class="cep-detail-id-row">
              <span class="cep-status-badge" :class="`cep-status-${selectedListing.status}`">
                {{ selectedListing.status }}
              </span>
              <span v-if="selectedListing.isDemo" class="cep-status-badge">Demo · staff only</span>
              <strong class="cep-detail-client-label">{{ listingClientLabel(selectedListing) }}</strong>
              <span class="cep-detail-type">{{ formatClientType(selectedListing.clientType) }}</span>
            </div>
            <p class="cep-detail-posted">Referral #{{ selectedListing.id }} · Posted {{ formatDate(selectedListing.createdAt) }}</p>
          </div>
          <nav class="cep-profile-nav" aria-label="Referral profiles">
            <button type="button" class="cep-btn cep-btn--ghost cep-btn--sm" :disabled="profileIndex < 1" @click="stepProfile(-1)">Previous</button>
            <span v-if="profileIndex >= 0">{{ profileIndex + 1 }} of {{ currentTabList.length }}</span>
            <button type="button" class="cep-btn cep-btn--ghost cep-btn--sm" :disabled="profileIndex < 0 || profileIndex + 1 >= currentTabList.length" @click="stepProfile(1)">Next</button>
            <button type="button" class="cep-close-detail" @click="selectedListingId = null" aria-label="Close referral profile">✕</button>
          </nav>
        </div>

        <section class="cep-detail-section cep-own-request" aria-label="Your request">
          <div v-if="selectedRequest">
            <strong>Your request · {{ selectedRequest.status }}</strong>
            <div>Requested {{ formatDate(selectedRequest.createdAt) }}<span v-if="selectedRequest.resolvedAt"> · Updated {{ formatDate(selectedRequest.resolvedAt) }}</span></div>
          </div>
          <strong v-else>You haven’t requested this client</strong>
          <button v-if="selectedRequest?.status === 'pending'" type="button" class="cep-btn cep-btn--ghost cep-btn--sm"
                  :disabled="actionPending" @click="onWithdrawMyRequest(selectedRequest)">Withdraw my request</button>
        </section>

        <section class="cep-detail-section">
          <ExchangeMatchStatus :fit="selectedListing.viewerFit" />
          <ClientExchangeSummary :listing="selectedListing" />
          <ClientExchangeEssentialsEditor v-if="isBackoffice" :key="selectedListing.id" :listing="selectedListing" @saved="onPreferencesSaved(selectedListing.id)" />
          <ClientExchangeAuditPanel v-if="selectedListing.canViewAudit ?? isBackoffice" :listing-id="selectedListing.id" :revision="auditRevision" @changed="onExpand(selectedListing.id)" />
          <ExchangeMatchingAudit v-if="!(selectedListing.canViewAudit ?? isBackoffice) && selectedListing.canManageClaims" :listing-id="selectedListing.id" />
          <router-link v-if="selectedListing.clientId && (isBackoffice || isCurrentProviderFor(selectedListing))" class="cep-btn cep-btn--ghost cep-btn--sm" :to="clientRecordPath(selectedListing)">Open client record</router-link>
        </section>

        <section class="cep-detail-section">
          <div class="cep-detail-section-title">Notes</div>
          <p v-if="selectedListing.notes">{{ selectedListing.notes }}</p>
          <p v-else class="cep-muted">No notes provided.</p>
        </section>

        <section v-if="selectedListing.currentProviderName" class="cep-detail-section">
          <div class="cep-detail-section-title">Current provider</div>
          <p>{{ selectedListing.currentProviderName }}</p>
        </section>

        <p>{{ selectedListing.referralKind === 'additional_service' ? 'Additional services · current therapist retained' : 'Transfer' }} · {{ selectedListing.serviceType || 'individual' }} <span v-if="selectedListing.targetProviderUserId">· Direct referral</span></p>
        <section v-if="selectedListing.referralKind === 'transfer' && ['open','requested'].includes(selectedListing.status) && (isBackoffice || isCurrentProviderFor(selectedListing))" class="cep-detail-section">
          <p>Ending care with the former therapist while seeking a new one? Keep the client available for reassignment. This ends the former assignment without terminating agency care. Review any future appointments separately.</p>
          <button class="cep-btn cep-btn--ghost" :disabled="actionPending" @click="keepInExchange(selectedListing.id)">Keep client in Exchange</button>
        </section>
        <!-- Requests for this listing -->
        <section class="cep-detail-section">
          <div class="cep-detail-section-title">
            Requests
            <span v-if="selectedListing.pendingRequestCount > 0" class="cep-pending-badge">
              {{ selectedListing.pendingRequestCount }} pending
            </span>
          </div>
          <div v-if="requestsLoadingId === selectedListing.id" class="cep-muted">Loading…</div>
          <div v-else-if="!requestsByListing[selectedListing.id]?.length" class="cep-muted">No requests yet.</div>
          <div v-else class="cep-requests-list">
            <div v-for="r in requestsByListing[selectedListing.id]" :key="r.id" class="cep-request-item">
              <div class="cep-request-item-top">
                <strong>{{ r.requestingProviderName || `Provider #${r.requestingProviderUserId}` }}</strong>
                <span class="cep-status-badge" :class="`cep-status-${r.status}`">{{ r.status }}</span>
              </div>
              <p v-if="r.message" class="cep-request-item-msg">{{ r.message }}</p>
              <ExchangeMatchStatus :fit="r.fit" />
              <p v-if="r.fit?.canRequest && r.fit?.canAssign === false" class="cep-muted">Resolve or waive the remaining fit differences in the matching audit before assignment. You can still deny this request.</p>
              <p v-if="r.acknowledgedWarnings?.length" class="cep-muted">The provider acknowledged these differences when requesting: {{ r.acknowledgedWarnings.map(w => w.message).join(' ') }}</p>
              <div v-if="r.status === 'pending' && selectedListing.canManageClaims" class="cep-request-item-actions">
                <button type="button" class="cep-btn cep-btn--primary cep-btn--sm" :disabled="actionPending || r.fit?.canAssign === false || r.fit?.canRequest === false" @click="onApprove({ requestId: r.id, listingId: selectedListing.id })">
                  {{ selectedListing.currentProviderUserId ? 'Transfer to provider' : 'Assign to provider' }}
                </button>
                <button type="button" class="cep-btn cep-btn--ghost cep-btn--sm" :disabled="actionPending" @click="onDeny({ requestId: r.id, listingId: selectedListing.id })">
                  Deny
                </button>
              </div>
            </div>
          </div>
          <button
            type="button"
            class="cep-btn cep-btn--ghost cep-btn--sm"
            style="margin-top: 0.5rem;"
            @click="onExpand(selectedListing.id)"
          >
            {{ requestsLoadingId === selectedListing.id ? 'Loading…' : 'Refresh requests' }}
          </button>
        </section>

        <!-- Actions -->
        <section class="cep-detail-section cep-detail-section--actions">
          <template v-if="canRequest(selectedListing)">
            <div class="cep-detail-section-title">Request this client</div>
            <p class="cep-muted">Multiple providers can request this client. The current provider or support team will select the assignment.</p>
            <label for="exchange-request-note">{{ exchangeRequestNeedsPlan(selectedListing.viewerFit) ? 'Required: explain how you will offer the requested visit format and office location.' : 'Note for the reviewing team (optional)' }}</label>
            <textarea
              id="exchange-request-note"
              v-model="requestMessages[selectedListing.id]"
              rows="2"
              class="cep-request-textarea"
              :required="exchangeRequestNeedsPlan(selectedListing.viewerFit)"
              :minlength="exchangeRequestNeedsPlan(selectedListing.viewerFit) ? 20 : undefined"
              maxlength="2000"
              :placeholder="exchangeRequestNeedsPlan(selectedListing.viewerFit) ? 'Describe the change you will make before care begins (at least 20 characters)…' : 'Optional note for the reviewing team…'"
            ></textarea>
            <div v-if="selectedListing.viewerFit?.adjustments?.length" class="cep-banner cep-banner--warn">
              <strong>This client does not currently match your profile:</strong>
              <ul><li v-for="warning in selectedListing.viewerFit.adjustments" :key="warning.code">{{ warning.message }}</li></ul>
              <label><input type="checkbox" :checked="warningsAcknowledged(selectedListing)" @change="acknowledgeWarnings(selectedListing, $event.target.checked)" /> I understand these differences. The support team must review them before this client can be assigned.</label>
            </div>
            <div class="cep-detail-action-row">
              <button type="button" class="cep-btn cep-btn--primary" :disabled="actionPending || !warningsAcknowledged(selectedListing) || !exchangeRequestPlanValid(selectedListing.viewerFit, requestMessages[selectedListing.id])" @click="submitRequest(selectedListing)">
                {{ actionPending ? 'Saving…' : 'Request this client' }}
              </button>
            </div>
          </template>
          <template v-if="canWithdraw(selectedListing)">
            <button type="button" class="cep-btn cep-btn--ghost" @click="onWithdraw(selectedListing.id)">
              Withdraw listing
            </button>
          </template>
        </section>
      </div>

    </div>

    <!-- Post listing modal -->
    <NewReferralModal v-if="showNewReferral" :agency-id="agencyId" @close="showNewReferral = false" @posted="onPosted" />
    <PostListingModal
      v-if="showPostModal"
      :agency-id="agencyId"
      :is-backoffice="isBackoffice"
      @close="showPostModal = false"
      @posted="onPosted"
    />
  </div>
</template>

<script setup>
import {exchangeRequestNeedsPlan,exchangeRequestPlanValid} from '../../navigation/clientExchangePolicy.js';
import { exchangeStaffRole,canRequestExchangeListing,exchangeNavigationCounts,exchangeListingFitRank } from '../../navigation/clientExchangePolicy.js';
const emit=defineEmits(['counts']);
import { rateLimitRetryAt } from '../../utils/rateLimitRetry.js';
import ClientExchangeAuditPanel from './ClientExchangeAuditPanel.vue';
import SchoolStaffingWaitlists from '../school/SchoolStaffingWaitlists.vue';
import { computed, watch, ref, reactive } from 'vue';
import { useRoute } from 'vue-router';
import { useClientExchangeAgency } from '../../composables/useClientExchangeAgency';
import ClientExchangeEssentialsEditor from './ClientExchangeEssentialsEditor.vue';
import { useAuthStore } from '../../store/auth';
import {
  buildExchangeListingSearchContext,
  matchesQueueSearch
} from '../../utils/clientQueueSearch.js';
import api from '../../services/api';
import DirectorySortControls from '../admin/DirectorySortControls.vue';
import { sortDirectoryRows } from '../../utils/directorySort.js';
import ExchangeMatchStatus from './ExchangeMatchStatus.vue';
import ExchangeMatchingAudit from './ExchangeMatchingAudit.vue';
import ListingCard from './ListingCard.vue';
import PostListingModal from './PostListingModal.vue';
import ClientExchangeSummary from './ClientExchangeSummary.vue';
import NewReferralModal from './NewReferralModal.vue';

const showNewReferral = ref(false);

const props = defineProps({ directoryAgency: String });
const route = useRoute();
const { agencyId, agencies, selected: selectedAgency, canBrowseAll, browseAgencyIds } = useClientExchangeAgency({allowAll:true, directoryAgency: () => props.directoryAgency});
const authStore = useAuthStore();

const currentUserId = computed(() => Number(authStore.user?.id || 0) || null);
const isBackoffice = computed(() => {
  return exchangeStaffRole(authStore.user?.role);
});

const activeTab = ref('open');
const loading = ref(false);
const error = ref('');
const listings = ref([]);
const myRequests = ref([]);
const requestsByListing = ref({});
const requestsLoadingId = ref(null);
const detailRequestVersions = new Map();
const showPostModal = ref(false);
const selectedListingId = ref(null);
const detailScroll = ref(null);
const searchQuery = ref('');
const sortField = ref('fit');
const sortOrder = ref('asc');
const agencyNames = computed(() => new Map(agencies.value.map(agency => [Number(agency.id), agency.name])));
const sortFields = {
  fit: { label: 'Match for my caseload', value: exchangeListingFitRank },
  created: { label: 'Date posted', value: row => Date.parse(row.createdAt) || Number(row.id) },
  activity: { label: 'Last updated', value: row => Date.parse(row.updatedAt) },
  client: { label: 'Client initials', value: row => row.clientInitials },
  agency: { label: 'Agency', value: row => agencyNames.value.get(Number(row.agencyId)) },
  status: { label: 'Listing status', value: row => row.status },
  provider: { label: 'Current provider', value: row => row.currentProviderName },
  type: { label: 'Service type', value: row => row.serviceType },
  referral: { label: 'Referral type', value: row => row.referralKind },
  requests: { label: 'Pending requests', value: row => Number(row.pendingRequestCount || 0) }
};
const viewPreferenceKey = `exchange-view-v2:${authStore.user?.id || 'anon'}`;
try {
  const saved = JSON.parse(localStorage.getItem(viewPreferenceKey) || '{}');
  const olderField = { newest: 'created', oldest: 'created', agency: 'agency' }[saved.sort];
  if (Object.hasOwn(sortFields, saved.field || olderField)) {
    sortField.value = saved.field || olderField;
    sortOrder.value = saved.order === 'desc' || saved.sort === 'newest' ? 'desc' : 'asc';
  }
  if (['open', 'closed', 'requests', 'mine'].includes(saved.tab)) activeTab.value = saved.tab;
} catch {}
watch([activeTab, sortField, sortOrder], () => {
  try {
    localStorage.setItem(viewPreferenceKey, JSON.stringify({ tab: activeTab.value, field: sortField.value, order: sortOrder.value }));
  } catch {}
});
const sortedListings = computed(() => sortDirectoryRows(
  [...listings.value].sort((a, b) => b.id - a.id),
  (sortFields[sortField.value] || sortFields.fit).value,
  sortOrder.value
));
const actionPending = ref(false);
const postingReceipt = ref('');
const auditRevision = ref(0);
const requestMessages = reactive({});

const selectedListing = computed(() => {
  if (!selectedListingId.value) return null;
  return listings.value.find((l) => l.id === selectedListingId.value) || null;
});

const openListings = computed(() => sortedListings.value.filter((l) => l.status === 'open' || l.status === 'requested'));
const closedListings = computed(() => sortedListings.value.filter((l) => ['approved', 'withdrawn', 'closed'].includes(l.status)));
const myListings = computed(() =>
  sortedListings.value.filter(
    (l) => Number(l.postedByUserId) === currentUserId.value || Number(l.currentProviderUserId) === currentUserId.value
  )
);
const pendingRequestCount = computed(() => openListings.value.reduce((s, l) => s + (l.pendingRequestCount || 0), 0));

const visibleMine=computed(()=>myListings.value.filter(matchSearch));
const visibleClosed=computed(()=>closedListings.value.filter(matchSearch));
const currentTabList = computed(() => {
  if (activeTab.value === 'open' || activeTab.value === 'requests') return visibleOpen.value;
  if (activeTab.value === 'mine') {
    const requestedIds = new Set(myRequests.value.map(request => request.listingId));
    return [...visibleMine.value, ...sortedListings.value.filter(listing =>
      requestedIds.has(listing.id) && !myListings.value.some(row => row.id === listing.id) && matchSearch(listing))];
  }
  return visibleClosed.value;
});

const searchTokens = computed(() => String(searchQuery.value || '').toLowerCase().split(/\s+/).filter(Boolean));

function listingClientLabel(listing) {
  return listing?.clientInitials || (listing ? `Client referral #${listing.id}` : '—');
}

function matchSearch(listing) {
  if (!searchTokens.value.length) return true;
  const ctx = buildExchangeListingSearchContext(listing);
  return matchesQueueSearch(ctx.haystack, searchTokens.value, {
    ageBands: ctx.ageBands,
    numericAges: ctx.numericAges
  });
}

const filteredOpen = computed(() => openListings.value.filter(matchSearch));
const profileIndex = computed(() => currentTabList.value.findIndex(row => row.id === selectedListingId.value));
const selectedRequest = computed(() => myRequests.value
  .filter(request => request.listingId === selectedListingId.value)
  .sort((a,b) => Number(b.status === 'pending') - Number(a.status === 'pending') || b.id - a.id)[0]);
function stepProfile(direction) {
  const listing = currentTabList.value[profileIndex.value + direction];
  if (profileIndex.value >= 0 && listing) selectListing(listing);
}
const manageableListings = computed(() => openListings.value.filter(l => l.canManageClaims && l.pendingRequestCount > 0));
const visibleOpen = computed(() => activeTab.value === 'requests' ? manageableListings.value.filter(matchSearch) : filteredOpen.value);

function formatDate(v) {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return String(v);
  }
}

function formatClientType(t) {
  if (t === 'clinical') return 'Clinical / Therapy';
  if (t === 'learning') return 'Learning / Tutoring';
  if (t === 'basic_nonclinical') return 'Coaching / Consulting';
  return t || '—';
}

function isCurrentProviderFor(listing) {
  return Number(listing.currentProviderUserId) === Number(currentUserId.value);
}

function hasPendingClaim(listing) {
  return myRequests.value.some(r => r.listingId === listing.id && r.status === 'pending');
}
function canRequest(listing) {return canRequestExchangeListing(listing,{user:authStore.user,requests:myRequests.value});}

function clientRecordPath(listing) {
  const agency = agencies.value.find(a => Number(a.id) === Number(listing.agencyId));
  const slug = agency?.slug || route.params?.organizationSlug;
  return `${slug ? '/' + slug : ''}/admin/clients/${listing.clientId}`;
}
function openClaimListing(id) {
  const listing = listings.value.find(l => l.id === id);
  if (listing) selectListing(listing);
}

function canWithdraw(listing) {
  if (!['open', 'requested'].includes(listing.status)) return false;
  return isBackoffice.value || Number(listing.postedByUserId) === currentUserId.value || isCurrentProviderFor(listing);
}

function selectListing(listing) {
  selectedListingId.value = listing.id;
  if (detailScroll.value) detailScroll.value.scrollTop = 0;
  onExpand(listing.id);
}

function onCardRequest(listing) {
  if (exchangeRequestNeedsPlan(listing.viewerFit) || (listing.viewerFit?.adjustments || []).length > 0) {
    selectListing(listing);
    return;
  }
  submitRequest(listing);
}

let loadVersion = 0;
async function load() {
  const version = ++loadVersion;
  const ids=[...browseAgencyIds.value];
  if (!ids.length) { loading.value=false; return; }
  loading.value = true;
  error.value = '';
  try {
    const results=await Promise.allSettled(ids.map(async id=>{
      const [listingResponse,requestResponse]=await Promise.all([
        api.get('/client-exchange/listings',{params:{agencyId:id}}),
        api.get('/client-exchange/my-requests',{params:{agencyId:id}})
      ]);
      return {listings:listingResponse.data?.listings||[],requests:requestResponse.data?.requests||[]};
    }));
    if(version!==loadVersion)return;
    const successful=results.filter(result=>result.status==='fulfilled').map(result=>result.value);
    listings.value=[...new Map(successful.flatMap(result=>result.listings).map(row=>[row.id,row])).values()];
    myRequests.value=[...new Map(successful.flatMap(result=>result.requests).map(row=>[row.id,row])).values()];
    const missing=ids.filter((id,index)=>results[index].status==='rejected');
    emit('counts',{...exchangeNavigationCounts(listings.value,myRequests.value,authStore.user),agencyIds:ids,complete:!missing.length});
    if(missing.length)error.value=`Some agencies could not be loaded: ${missing.map(id=>agencies.value.find(a=>Number(a.id)===id)?.name||id).join(', ')}. Refresh to retry.`;
    const linked = listings.value.find(l => l.id === Number(route.query?.listingId));
    if (linked && !selectedListingId.value) {
      activeTab.value = ['open', 'requested'].includes(linked.status) ? 'open' : 'closed';
      selectListing(linked);
    }
  } catch (e) {
    if (version === loadVersion) error.value = e?.response?.data?.error?.message || e?.message || 'Failed to load Client Exchange';
  } finally {
    if (version === loadVersion) loading.value = false;
  }
}

async function onPreferencesSaved(listingId) {
  if (await onExpand(listingId, { preferencesSaved: true }) && selectedListingId.value === listingId) auditRevision.value++;
}

async function onExpand(listingId, { preferencesSaved = false } = {}) {
  const requestedAgencyId = agencyId.value;
  const requestedLoadVersion=loadVersion;
  const version=(detailRequestVersions.get(listingId)||0)+1;
  detailRequestVersions.set(listingId,version);
  requestsLoadingId.value = listingId;
  try {
    const res = await api.get(`/client-exchange/listings/${listingId}`);
    if(loadVersion!==requestedLoadVersion||agencyId.value!==requestedAgencyId||detailRequestVersions.get(listingId)!==version)return false;
    requestsByListing.value = { ...requestsByListing.value, [listingId]: res.data?.requests || [] };
    if (res.data?.listing) listings.value = listings.value.map(l => l.id === listingId ? res.data.listing : l);
    if(selectedListingId.value===listingId)error.value = '';
    return true;
  } catch (e) {
    if(loadVersion!==requestedLoadVersion||agencyId.value!==requestedAgencyId||detailRequestVersions.get(listingId)!==version||selectedListingId.value!==listingId)return false;
    const retry = Number(e?.response?.status) === 429
      ? ` Please wait until ${new Date(rateLimitRetryAt(e)).toLocaleTimeString()} before refreshing.` : ' Please refresh to see the current details.';
    error.value = preferencesSaved
      ? `Matching details were saved, but the listing and matching audit could not be refreshed.${retry}`
      : (e?.response?.data?.error?.message || e?.message || 'Failed to load requests');
    return false;
  } finally {
    if(detailRequestVersions.get(listingId)===version&&requestsLoadingId.value===listingId)requestsLoadingId.value = null;
  }
}

const exchangeHelpOpen=ref(true);
const exchangeHelpKey=computed(()=>`client-exchange-help-v1:${authStore.user?.id || 'visitor'}:${agencyId.value || 'none'}`);
watch(exchangeHelpKey,key=>{try{exchangeHelpOpen.value=localStorage.getItem(key)!=='collapsed';}catch{exchangeHelpOpen.value=true;}},{immediate:true});
function onExchangeHelpToggle(event){exchangeHelpOpen.value=event.target.open;if(!event.target.open)try{localStorage.setItem(exchangeHelpKey.value,'collapsed');}catch{ /* Browser storage is optional. */ }}

const warningAcknowledgements = reactive({});
function warningsAcknowledged(listing) {
  return (listing.viewerFit?.adjustments || []).every(w => (warningAcknowledgements[listing.id] || []).includes(w.fingerprint));
}
function acknowledgeWarnings(listing, acknowledged) {
  warningAcknowledgements[listing.id] = acknowledged ? (listing.viewerFit?.adjustments || []).map(w => w.fingerprint) : [];
}

async function submitRequest(listing) {
  if (actionPending.value || !warningsAcknowledged(listing) || !exchangeRequestPlanValid(listing.viewerFit, requestMessages[listing.id])) return;
  actionPending.value = true;
  const msg = requestMessages[listing.id] || '';
  try {
    await api.post(`/client-exchange/listings/${listing.id}/requests`, { message: msg, ...(listing.viewerFit?.adjustments?.length ? { acknowledgedWarnings: warningAcknowledgements[listing.id] || [] } : {}) });
    requestMessages[listing.id] = '';
    warningAcknowledgements[listing.id] = [];
    await load();
    await onExpand(listing.id);
  } catch (e) {
    if (e?.response?.data?.fit) {
      listings.value = listings.value.map(row => row.id === listing.id ? { ...row, viewerFit: e.response.data.fit } : row);
      warningAcknowledgements[listing.id] = [];
    }
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to request listing';
  } finally { actionPending.value = false; }
}

async function keepInExchange(listingId) {
  if(actionPending.value)return;
  actionPending.value=true;
  try { await api.post(`/client-exchange/listings/${listingId}/keep-in-exchange`);await load();await onExpand(listingId); }
  catch(e){error.value=e?.response?.data?.error?.message || 'Could not keep this client available for transfer';}
  finally {actionPending.value=false;}
}

async function onWithdrawMyRequest(request) {
  if (actionPending.value) return;
  actionPending.value = true;
  error.value = '';
  try {
    const { data } = await api.post(`/client-exchange/requests/${request.id}/withdraw`, {}, {
      headers: { 'X-Agency-Id': String(selectedListing.value.agencyId) }
    });
    myRequests.value = myRequests.value.map(row => row.id === request.id ? { ...row, ...data.request } : row);
    await load();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || 'Could not withdraw your request';
  } finally {
    actionPending.value = false;
  }
}

async function onWithdraw(listingId) {
  try {
    await api.post(`/client-exchange/listings/${listingId}/withdraw`);
    selectedListingId.value = null;
    await load();
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to withdraw listing';
  }
}

async function onApprove({ requestId, listingId }) {
  if (actionPending.value) return;
  actionPending.value = true;
  try {
    await api.post(`/client-exchange/requests/${requestId}/approve`);
    await load();
    await onExpand(listingId);
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to approve request';
  } finally { actionPending.value = false; }
}

async function onDeny({ requestId, listingId }) {
  if (actionPending.value) return;
  actionPending.value = true;
  try {
    await api.post(`/client-exchange/requests/${requestId}/deny`);
    await load();
    await onExpand(listingId);
  } catch (e) {
    error.value = e?.response?.data?.error?.message || e?.message || 'Failed to deny request';
  } finally { actionPending.value = false; }
}

function openPostModal() {
  showPostModal.value = true;
}

async function onPosted(listing) {
  showPostModal.value = false;
  showNewReferral.value = false;
  postingReceipt.value = listing?.isDemo ? `Demo referral #${listing.id} saved for staff testing. Providers cannot see it or receive notifications. Review matching results and report status in the staff audit.` : listing?.id
    ? `Referral #${listing.id} ${listing.alreadyPosted ? 'already exists; the saved details are shown below.' : 'posted. Review the saved details and matching results below.'}`
    : 'Referral saved. Refresh or select the referral to review its details.';
  await load();
  const saved = listings.value.find(row => row.id === Number(listing?.id));
  if (saved) {
    searchQuery.value = '';
    activeTab.value = ['open', 'requested'].includes(saved.status) ? 'open' : 'closed';
    selectListing(saved);
  }
}

watch(() => route.query?.listingId, (id) => {
  const linked = listings.value.find(listing => listing.id === Number(id));
  if (linked) {
    activeTab.value = ['open', 'requested'].includes(linked.status) ? 'open' : 'closed';
    selectListing(linked);
  }
});

watch(() => browseAgencyIds.value.join(','), () => {
  listings.value = [];
  myRequests.value = [];
  requestsByListing.value = {};
  selectedListingId.value = null;
  showPostModal.value = false;
  postingReceipt.value = '';
  error.value = '';
  loading.value = false;
  load();
}, { immediate: true });
</script>

<style scoped>
/* ── Root ──────────────────────────────────────────── */
.cep-root {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

/* ── Header ────────────────────────────────────────── */
.cep-page-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 1rem;
  flex-wrap: wrap;
}
.cep-title {
  font-size: 1.45rem;
  font-weight: 700;
  margin: 0 0 0.2rem;
}
.cep-subtitle {
  margin: 0;
  color: var(--text-secondary, #64748b);
  font-size: 0.85rem;
}
.cep-header-actions {
  display: flex;
  gap: 0.5rem;
}

/* ── Stats ─────────────────────────────────────────── */
.cep-stats {
  display: flex;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.cep-stat {
  flex: 1 1 140px;
  background: var(--card-bg, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 12px;
  padding: 0.85rem 1rem;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
}
.cep-stat-icon {
  width: 2.4rem;
  height: 2.4rem;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.1rem;
  flex-shrink: 0;
}
.cep-stat-icon--blue { background: #dbeafe; }
.cep-stat-icon--green { background: #dcfce7; }
.cep-stat-icon--purple { background: #ede9fe; }
.cep-stat-icon--amber { background: #fef9c3; }
.cep-stat-value {
  font-size: 1.35rem;
  font-weight: 700;
  line-height: 1;
}
.cep-stat-label {
  font-size: 0.75rem;
  color: var(--text-secondary, #64748b);
  margin-top: 0.15rem;
}

/* ── Toolbar ───────────────────────────────────────── */
.cep-toolbar {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}
.cep-tabs {
  display: inline-flex;
  gap: 2px;
  background: var(--surface-muted, #f1f5f9);
  border-radius: 9px;
  padding: 4px;
  flex-shrink: 0;
}
.cep-tab {
  background: transparent;
  border: none;
  padding: 7px 15px;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-secondary, #6b7280);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.cep-tab.active {
  background: var(--card-bg, #fff);
  color: var(--text, #111);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}
.cep-count {
  background: #2563eb1a;
  color: #1d4ed8;
  border-radius: 999px;
  padding: 0 7px;
  font-size: 11px;
  font-weight: 800;
}
.cep-search-wrap {
  flex: 1 1 200px;
  position: relative;
  display: flex;
  align-items: center;
}
.cep-search-icon {
  position: absolute;
  left: 0.6rem;
  color: var(--text-secondary, #9ca3af);
  pointer-events: none;
}
.cep-search-input {
  width: 100%;
  padding: 0.4rem 1.8rem 0.4rem 2rem;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  font-size: 0.88rem;
  background: var(--card-bg, #fff);
}
.cep-search-input:focus {
  outline: 2px solid var(--primary, #2d6a4f);
  outline-offset: -1px;
  border-color: transparent;
}
.cep-search-clear {
  position: absolute;
  right: 0.5rem;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-secondary, #9ca3af);
  font-size: 0.82rem;
}

/* ── Banner ────────────────────────────────────────── */
.cep-banner { border-radius: 8px; padding: 0.65rem 0.85rem; }
.cep-banner--warn { background: #fef9c3; color: #713f12; border: 1px solid #fde68a; }
.cep-banner--info { background: #eff6ff; color: #1e3a5f; border: 1px solid #bfdbfe; }

/* ── Layout ────────────────────────────────────────── */
.cep-layout {
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 14px;
  overflow: hidden;
  background: var(--card-bg, #fff);
}
.cep-layout--split {
  display: grid;
  grid-template-columns: minmax(220px, 28%) minmax(0, 1fr);
  min-height: 500px;
}
@media (max-width: 900px) {
  .cep-layout--split { grid-template-columns: 1fr; }
}

/* ── List column ───────────────────────────────────── */
.cep-list-col {
  border-right: 1px solid var(--border, #e5e7eb);
  overflow-y: auto;
  max-height: 76vh;
  display: flex;
  flex-direction: column;
  gap: 0;
}
.cep-sub-heading {
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-secondary, #9ca3af);
  padding: 0.6rem 1rem 0.35rem;
  border-bottom: 1px solid var(--border, #f1f5f9);
}
.cep-empty {
  padding: 2rem;
  text-align: center;
  color: var(--text-secondary, #6b7280);
  font-size: 0.88rem;
}

/* ── Request rows (mine tab) ───────────────────────── */
.cep-request-list { padding: 0.5rem 0; }
.cep-request-row {
  padding: 0.65rem 1rem;
  border-bottom: 1px solid var(--border, #f1f5f9);
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem 0.85rem;
  align-items: baseline;
  font-size: 0.85rem;
}
.cep-request-dates { color: var(--text-secondary, #6b7280); }
.cep-request-listing-status { color: var(--text-secondary, #6b7280); }
.cep-request-msg { width: 100%; color: var(--text, #374151); }

/* ── List column in split mode ─────────────────────── */
.cep-layout--split .cep-list-col {
  border-right: 1px solid var(--border, #e5e7eb);
}

/* ── Detail column ─────────────────────────────────── */
.cep-detail-col {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  max-height: 76vh;
}
.cep-detail-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  padding: 0.65rem 0.9rem;
  border-bottom: 1px solid var(--border, #e5e7eb);
  position: sticky;
  top: 0;
  background: #fff;
  z-index: 2;
  gap: 0.5rem;
}
.cep-detail-header-left { flex: 1; min-width: 0; }
.cep-profile-nav { display: flex; gap: .4rem; flex-wrap: wrap; align-items: center; }
.cep-profile-nav span { font-size: .8rem; white-space: nowrap; }
.cep-own-request { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: .5rem; background: var(--bg-muted, #f5f7f6); }
@media (max-width: 600px) {
  .cep-detail-header { flex-direction: column; }
  .cep-layout--split .cep-list-col { max-height: 24vh; }
}
.cep-detail-id-row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
  margin-bottom: 0.2rem;
}
.cep-detail-client-label {
  font-size: 0.95rem;
  color: var(--text, #111827);
}
.cep-detail-type {
  font-size: 0.78rem;
  color: var(--text-secondary, #6b7280);
  font-weight: 600;
}
.cep-detail-code {
  color: var(--text-secondary, #6b7280);
  font-size: 0.78rem;
}
.cep-detail-posted {
  margin: 0;
  font-size: 0.75rem;
  color: var(--text-secondary, #9ca3af);
}
.cep-close-detail {
  background: none;
  border: none;
  cursor: pointer;
  color: var(--text-secondary, #9ca3af);
  font-size: 0.9rem;
  padding: 0.2rem 0.3rem;
  border-radius: 4px;
  flex-shrink: 0;
  line-height: 1;
}
.cep-close-detail:hover { background: #f3f4f6; color: #374151; }
.cep-detail-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.3rem;
  padding: 0.6rem 0.9rem;
  border-bottom: 1px solid var(--border, #f1f5f9);
}
.cep-chip {
  background: #f0fdf4;
  color: #14532d;
  border-radius: 999px;
  padding: 0.12rem 0.55rem;
  font-size: 0.75rem;
  font-weight: 600;
}

/* ── Sections ──────────────────────────────────────── */
.cep-detail-section {
  padding: 0.65rem 0.9rem;
  border-bottom: 1px solid var(--border, #f1f5f9);
}
.cep-detail-section--actions {
  background: #f8fafc;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.cep-detail-section-title {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-secondary, #94a3b8);
  margin-bottom: 0.4rem;
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.cep-pending-badge {
  background: #fef3c7;
  color: #b45309;
  border-radius: 999px;
  padding: 0.1rem 0.55rem;
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: none;
  letter-spacing: 0;
}
.cep-muted { color: var(--text-secondary, #94a3b8); font-size: 0.85rem; }
.cep-detail-section p { margin: 0; font-size: 0.9rem; line-height: 1.55; }

/* ── Requests in detail panel ──────────────────────── */
.cep-requests-list { display: flex; flex-direction: column; gap: 0.5rem; }
.cep-request-item {
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  padding: 0.6rem 0.75rem;
}
.cep-request-item-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
}
.cep-request-item-msg {
  font-size: 0.82rem;
  color: var(--text-secondary, #6b7280);
  margin: 0 0 0.3rem;
}
.cep-request-item-actions {
  display: flex;
  gap: 0.4rem;
  margin-top: 0.35rem;
}
.cep-request-textarea {
  width: 100%;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  padding: 0.5rem 0.65rem;
  font-size: 0.88rem;
  resize: vertical;
  box-sizing: border-box;
  background: #fff;
}
.cep-detail-action-row {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

/* ── Status badges ─────────────────────────────────── */
.cep-status-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 0.15rem 0.65rem;
  font-size: 0.75rem;
  font-weight: 700;
}
.cep-status-open { background: #dcfce7; color: #14532d; }
.cep-status-requested { background: #dbeafe; color: #1d4ed8; }
.cep-status-approved { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
.cep-status-withdrawn { background: #f3f4f6; color: #6b7280; }
.cep-status-closed { background: #f3f4f6; color: #6b7280; }
.cep-status-pending { background: #fef9c3; color: #92400e; }
.cep-status-denied { background: #fee2e2; color: #991b1b; }

/* ── Buttons ───────────────────────────────────────── */
.cep-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  padding: 0.45rem 0.9rem;
  border-radius: 8px;
  font-size: 0.875rem;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: all 0.12s;
}
.cep-btn--sm { padding: 0.3rem 0.65rem; font-size: 0.82rem; }
.cep-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.cep-btn--primary {
  background: var(--primary, #2d6a4f);
  color: #fff;
  border-color: var(--primary, #2d6a4f);
}
.cep-btn--primary:not(:disabled):hover { filter: brightness(1.07); }
.cep-btn--ghost {
  background: transparent;
  color: var(--primary, #2d6a4f);
  border-color: var(--primary, #2d6a4f);
}
.cep-btn--ghost:not(:disabled):hover { background: #f0fdf4; }

.cep-stats { gap:8px; }.cep-stat { padding:10px 12px; font:inherit; text-align:left; cursor:pointer; min-height:0; }.cep-stat:hover,.cep-stat[aria-pressed="true"] { border-color:#b8cbe2; background:#f3f7fc; }.cep-stat-icon { width:30px; height:30px; }.cep-stat-value { font-size:1.25rem; }.cep-stat-label { font-size:12px; }.cep-scope-note { color:#60718a; font-size:13px; }.cep-toolbar select { border:1px solid #d4dfec; border-radius:8px; padding:8px; font:inherit; color:#17345c; background:#fff; }
</style>
