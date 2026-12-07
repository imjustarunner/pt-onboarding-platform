<template>
  <div :class="embedded ? 'settings-embedded' : 'settings-modal-overlay'" @click.self="embedded ? null : closeModal">
    <div :class="embedded ? 'settings-modal settings-modal-embedded' : 'settings-modal'">
      <div v-if="!embedded" class="modal-header">
        <h1>Settings</h1>
        <button @click="closeModal" class="btn-close" aria-label="Close settings">×</button>
      </div>
      
      <div v-if="showTenantEntryGate" class="settings-tenant-entry-gate">
        <div class="tenant-entry-gate-header">
          <h2 class="tenant-entry-title">Choose a tenant</h2>
          <p class="tenant-entry-subtitle">
            Pick a top-level agency to work in. You can switch anytime from the bar below. Or continue to platform-only tools (no tenant).
          </p>
          <input
            v-model="tenantPickerSearch"
            type="search"
            class="tenant-picker-search tenant-picker-search-wide"
            placeholder="Search tenants by name or slug…"
            aria-label="Search tenants"
          />
        </div>
        <div class="tenant-logo-grid" role="list">
          <button
            type="button"
            class="tenant-logo-card tenant-logo-card-platform"
            role="listitem"
            @click="enterPlatformToolsOnly"
          >
            <div class="tenant-logo-wrap tenant-logo-fallback">
              <img
                v-if="getSettingsIconUrl('platform-settings')"
                :src="getSettingsIconUrl('platform-settings')"
                alt=""
                class="tenant-entry-platform-icon"
              />
              <span v-else aria-hidden="true">⚙</span>
            </div>
            <span class="tenant-logo-name">{{ globalToolsLabel }}</span>
            <span class="tenant-logo-slug muted">No tenant — global settings</span>
          </button>
          <button
            v-for="a in filteredTopLevelTenants"
            :key="a.id"
            type="button"
            class="tenant-logo-card"
            :class="{ 'tenant-logo-card-active': isPickerTenantActive(a) }"
            role="listitem"
            :style="{ '--tenant-chip-tint': `hsl(${tenantHueFromId(a.id)} 40% 44%)` }"
            @click="selectTenantFromPicker(a)"
          >
            <div class="tenant-logo-wrap" :style="tenantLogoUrl(a) ? undefined : tenantAvatarWrapStyle(a)">
              <img v-if="tenantLogoUrl(a)" :src="tenantLogoUrl(a)" :alt="''" class="tenant-logo-img" />
              <span v-else class="tenant-logo-initials tenant-logo-initials-on-avatar">{{ tenantInitials(a) }}</span>
            </div>
            <span class="tenant-logo-name">{{ a.name }}</span>
            <span class="tenant-logo-slug muted">{{ a.slug || '—' }}</span>
          </button>
        </div>
      </div>

      <div
        v-else
        class="modal-body"
        :class="{ 'modal-body-with-tenant-shell': showTenantPickerShell }"
      >
        <div v-if="showTenantPickerShell" class="settings-tenant-picker-shell">
          <div class="tenant-picker-shell-head">
            <div class="tenant-picker-shell-title">
              {{ contextNounTitle }} context
            </div>
            <button v-if="agencyStore.currentAgency" type="button" class="tenant-picker-active-pill"
              :aria-expanded="showTenantPickerChoices" :aria-controls="tenantPickerId"
              :aria-label="`${agencyStore.currentAgency.name}: ${showTenantPickerChoices ? 'collapse' : 'change'} organization`"
              @click="toggleTenantPicker">
              <div
                class="tenant-picker-active-logo"
                :style="tenantLogoUrl(agencyStore.currentAgency) ? undefined : tenantAvatarWrapStyle(agencyStore.currentAgency)"
              >
                <img
                  v-if="tenantLogoUrl(agencyStore.currentAgency)"
                  :src="tenantLogoUrl(agencyStore.currentAgency)"
                  alt=""
                  class="tenant-logo-img-sm"
                />
                <span v-else class="tenant-logo-initials-sm tenant-logo-initials-on-avatar">{{
                  tenantInitials(agencyStore.currentAgency)
                }}</span>
              </div>
              <div class="tenant-picker-active-text">
                <span class="tenant-picker-active-name">{{ agencyStore.currentAgency.name }}</span>
                <span class="tenant-picker-active-meta muted">{{ agencyStore.currentAgency.slug }}</span>
              </div>
              <span class="tenant-picker-action">{{ showTenantPickerChoices ? 'Collapse' : 'Change' }}</span>
              <svg class="tenant-picker-chevron" :class="{ 'is-expanded': showTenantPickerChoices }" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="m5 7.5 5 5 5-5" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </button>
            <p v-else-if="isSuperAdmin && agencyStore.platformMode" class="tenant-picker-hint muted">
              Platform settings apply across organizations. Select an organization below for its own settings and payments.
            </p>
            <p v-else-if="!agencyStore.currentAgency" class="tenant-picker-hint muted">
              Select {{ isSuperAdmin ? 'a tenant' : 'an organization' }} below for its business journey, settings, and billing.
            </p>
          </div>
          <div
            v-if="showTenantPickerShell && tenantSettingsCardHubActive"
            class="tenant-workspace-quick-links"
          >
            <button type="button" class="btn btn-link tenant-quick-link" @click="selectItem('platform', 'tenant-ws-home')">
              Hub home
            </button>
            <button
              v-if="agencyStore.currentAgency"
              type="button"
              class="btn btn-link tenant-quick-link"
              @click="selectItem('platform', 'tenant-ws-org-directory')"
            >
              Organizations / Affiliations / Programs / Schools
            </button>
            <button
              v-if="isSuperAdmin && agencyStore.currentAgency"
              type="button"
              class="btn btn-link tenant-quick-link"
              @click="selectItem('platform', 'tenant-ws-global-platform')"
            >
              Platform-wide defaults
            </button>
          </div>
          <div v-if="showTenantPickerChoices" :id="tenantPickerId" class="tenant-picker-choices">
            <label class="tenant-picker-search-label" :for="`${tenantPickerId}-search`">Find an organization</label>
            <input :id="`${tenantPickerId}-search`" ref="tenantPickerSearchRef" v-model="tenantPickerSearch" type="search" class="tenant-picker-search" placeholder="Search organizations…" aria-label="Search organizations" />
          <div class="tenant-logo-scroller" role="group" aria-label="Settings organization">
            <button
              v-if="isSuperAdmin"
              type="button"
              class="tenant-logo-chip"
              :class="{ 'tenant-logo-chip-active': agencyStore.platformMode && !agencyStore.currentAgency }"
              @click="enterPlatformToolsOnly"
            >
              <div class="tenant-logo-wrap tenant-logo-wrap-sm tenant-logo-fallback">
                <img
                  v-if="getSettingsIconUrl('platform-settings')"
                  :src="getSettingsIconUrl('platform-settings')"
                  alt=""
                  class="tenant-chip-platform-icon"
                />
                <span v-else aria-hidden="true">⚙</span>
              </div>
              <span class="tenant-chip-label">{{ globalToolsLabel }}</span>
            </button>
            <button
              v-for="a in filteredTopLevelTenants"
              :key="`chip-${a.id}`"
              type="button"
              class="tenant-logo-chip"
              :class="{ 'tenant-logo-chip-active': isPickerTenantActive(a) }"
              :style="{ '--tenant-chip-tint': `hsl(${tenantHueFromId(a.id)} 40% 44%)` }"
              @click="selectTenantFromPicker(a)"
            >
              <div
                class="tenant-logo-wrap tenant-logo-wrap-sm"
                :style="tenantLogoUrl(a) ? undefined : tenantAvatarWrapStyle(a)"
              >
                <img v-if="tenantLogoUrl(a)" :src="tenantLogoUrl(a)" :alt="''" class="tenant-logo-img" />
                <span v-else class="tenant-logo-initials-sm tenant-logo-initials-on-avatar">{{ tenantInitials(a) }}</span>
              </div>
              <span class="tenant-chip-label">{{ a.name }}</span>
            </button>
          </div>
          </div>
        </div>

        <div class="settings-search-bar" data-tour="settings-search">
          <input
            v-model="settingsSearchQuery"
            type="search"
            class="settings-search-input"
            placeholder="Find a setting: Tax ID, EIN, timezone, billing…"
            aria-label="Search settings"
            role="combobox"
            aria-autocomplete="list"
            aria-controls="settings-search-results"
            :aria-expanded="settingsSearchOpen && settingsSearchResults.length > 0"
            :aria-activedescendant="settingsSearchOpen && settingsSearchResults.length ? `settings-hit-${settingsSearchHighlight}` : undefined"
            autocomplete="off"
            @focus="settingsSearchOpen = true"
            @keydown.down.prevent="settingsSearchMove(1)"
            @keydown.up.prevent="settingsSearchMove(-1)"
            @keydown.enter.prevent="settingsSearchSelectHighlighted"
            @keydown.esc="closeSettingsSearch"
          />
          <div
            v-if="settingsSearchOpen && settingsSearchResults.length"
            class="settings-search-dropdown"
            id="settings-search-results"
            role="listbox"
            aria-label="Matching settings"
          >
            <button
              v-for="(hit, idx) in settingsSearchResults"
              :key="hit.id"
              type="button"
              class="settings-search-option"
              :class="{ on: idx === settingsSearchHighlight }"
              role="option"
              :id="`settings-hit-${idx}`"
              :aria-selected="idx === settingsSearchHighlight"
              @click="jumpToSettingsHit(hit)"
            >
              <span class="settings-search-option-main">
                <span class="settings-search-option-label">{{ hit.label }}</span>
                <span v-if="hit.agencyTab ? hit.pathLabel : hit.description" class="settings-search-option-desc">
                  {{ hit.agencyTab ? hit.pathLabel : hit.description }}
                </span>
              </span>
              <span class="settings-search-option-cat">{{ hit.itemId === 'business-details' ? 'Business details' : hit.categoryLabel }}</span>
            </button>
          </div>
          <p
            v-else-if="settingsSearchOpen && settingsSearchQuery.trim() && !settingsSearchResults.length"
            class="settings-search-empty"
          >
            No matching settings
          </p>
        </div>

        <div
          class="settings-main-row"
          :class="{
            'settings-main-row--solo-hub': platformSettingsCardHubActive,
            'settings-main-row--no-sidebar': tenantSettingsCardHubActive || platformSettingsCardHubActive
          }"
        >
        <div v-if="!platformSettingsCardHubActive && !tenantSettingsCardHubActive" class="settings-sidebar">
          <div
            v-for="category in sidebarCategories"
            :key="category.id"
            class="category-section"
          >
            <button
              type="button"
              class="category-header"
              :class="{ open: isCategoryOpen(category.id) }"
              @click="toggleCategory(category.id)"
            >
              <span class="category-label">{{ category.label }}</span>
              <span class="category-caret">{{ isCategoryOpen(category.id) ? '▾' : '▸' }}</span>
            </button>
            <div v-show="isCategoryOpen(category.id)" class="category-items">
              <button
                v-for="item in category.items"
                :key="item.id"
                @click="selectItem(category.id, item.id)"
                :class="['category-item', { active: selectedCategory === category.id && selectedItem === item.id }]"
                :disabled="!item.visible"
              >
                <span class="item-icon">
                  <img 
                    v-if="getSettingsIconUrl(item.id)" 
                    :src="getSettingsIconUrl(item.id)" 
                    :alt="item.label"
                    class="icon-image"
                  />
                  <span v-else class="icon-emoji">{{ item.icon }}</span>
                </span>
                <span class="item-label">{{ item.label }}</span>
              </button>
            </div>
          </div>
          <p v-if="settingsSearchQuery.trim() && !sidebarCategories.length" class="settings-sidebar-empty">
            No matching settings
          </p>
        </div>
        
        <div class="settings-content" :class="{ 'settings-content--solo-hub': platformSettingsCardHubActive }">
          <div v-if="tenantHubDrillInActive" class="tenant-hub-back-row">
            <button type="button" class="btn btn-link tenant-hub-back-btn" @click="selectItem('platform', 'tenant-ws-home')">
              ← {{ isSuperAdmin ? 'Tenant home' : 'Home' }}
            </button>
          </div>
          <div v-if="platformHubDrillInActive" class="tenant-hub-back-row">
            <button type="button" class="btn btn-link tenant-hub-back-btn" @click="selectItem('platform', 'platform-ws-home')">
              ← Platform home
            </button>
          </div>
          <div v-if="selectedComponent" class="component-wrapper">
            <div
              v-if="selectedItemRequiresAgency && (!showTenantContextUi || isChallengeManagement || !showTenantPickerShell)"
              class="agency-context-bar"
            >
              <div class="agency-context-left">
                <label class="agency-context-label">{{ agencyContextLabel }}</label>

                <div v-if="lockAgencyContext" class="agency-context-single">
                  {{ lockedAgencyLabel }}
                </div>

                <div v-else-if="!isSuperAdmin && selectableAgencies.length === 1" class="agency-context-single">
                  {{ selectableAgencies[0].name }}
                </div>

                <select
                  v-else-if="!lockAgencyContext"
                  v-model="selectedAgencyId"
                  class="agency-context-select"
                  @change="handleAgencySelection"
                >
                  <option v-if="isSuperAdmin" value="">{{ agencyContextPlaceholder }}</option>
                  <option v-for="a in selectableAgencies" :key="a.id" :value="String(a.id)">
                    {{ a.name }}
                  </option>
                </select>

                <small v-if="isSuperAdmin && !lockAgencyContext" class="agency-context-help">
                  Super Admin accounts must select which tenant to manage for tenant-scoped settings.
                </small>
                <small v-else-if="isChallengeManagement && selectableAgencies.length === 0" class="agency-context-help">
                  No Learning or Affiliation organizations found. Add one in Organizations first.
                </small>
              </div>
            </div>

            <div v-if="selectedItemRequiresAgency && !agencyStore.currentAgency" class="empty-state" style="margin-top: 12px;">
              <p>{{ agencyContextEmptyMessage }}</p>
            </div>

            <div v-else-if="selectedItemAgencyOnly && !selectedAgencyIsAgencyOrg" class="empty-state" style="margin-top: 12px;">
              <p>Payroll settings are only available for agency organizations (not schools/programs).</p>
            </div>

            <component
              v-else
              ref="settingsContentRef"
              :is="selectedComponent"
              v-bind="componentProps"
              :key="`${selectedCategory}-${selectedItem}-${selectedItem === 'business-details' ? '' : route.query.agencyTab || ''}`"
            />
          </div>
          <div v-else class="empty-state">
            <p>Select a setting category to get started</p>
          </div>
        </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch, nextTick, useId , provide} from 'vue';
import '../../styles/settingsReadability.css';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../../store/auth';
import { useBrandingStore } from '../../store/branding';
import { useAgencyStore } from '../../store/agency';
import { useOrganizationStore } from '../../store/organization';
import { isSupervisor } from '../../utils/helpers.js';
import api from '../../services/api';
import { openTenantWorkspace, openPlatformWorkspace } from '../../services/workspaceNavigation';
import { toUploadsUrl } from '../../utils/uploadsUrl';
import { trackPromise } from '../../utils/pageLoader';
import { preloadImages } from '../../utils/preloadImages';
import {
  buildSettingsSearchTargets,
  filterSettingsSearchTargets,
  SETTINGS_SEARCH_DESCRIPTIONS
} from '../../navigation/settingsSearchCatalog.js';

// Import all existing components
import AgencyManagement from './AgencyManagement.vue';
import CompanyWorkspace from './CompanyWorkspace.vue';
import BusinessJourney from './BusinessJourney.vue';
import { normalizeSettingsDestination } from '../../navigation/settingsDestinations';
import BusinessOnboardingReview from './BusinessOnboardingReview.vue';
import { isRootTenant } from '../../navigation/organizationKinds';
import AgencyManagementTeamConfig from './AgencyManagementTeamConfig.vue';
import TenantBookingSettings from './TenantBookingSettings.vue';
import BillingServiceCodeSettings from '../billing/BillingServiceCodeSettings.vue';
import BillingFeeScheduleSettings from '../billing/BillingFeeScheduleSettings.vue';
import BillingRulesSettings from '../billing/BillingRulesSettings.vue';
import BillingPracticeSettings from '../billing/BillingPracticeSettings.vue';
import BrandingConfig from './BrandingConfig.vue';
import BrandingTemplatesManagement from './BrandingTemplatesManagement.vue';
import EmailTemplateManagement from './EmailTemplateManagement.vue';
import EmailSettingsPanel from './EmailSettingsPanel.vue';
import PlatformSettings from './PlatformSettings.vue';
import PlatformBillingManagement from './PlatformBillingManagement.vue';
import PlatformFeatureCatalogManagement from './PlatformFeatureCatalogManagement.vue';
import PlatformFeatureAuditView from './PlatformFeatureAuditView.vue';
import AgencyPlatformManagement from './AgencyPlatformManagement.vue';
import SuperadminTenantHub from './SuperadminTenantHub.vue';
import TenantSettingsCardHub from './TenantSettingsCardHub.vue';
import PlatformSettingsCardHub from './PlatformSettingsCardHub.vue';
import UserInfoFieldManagement from './UserInfoFieldManagement.vue';
import AgencyUserInfoFields from './AgencyUserInfoFields.vue';
import CustomChecklistItemManagement from './CustomChecklistItemManagement.vue';
import AgencyCustomChecklistItems from './AgencyCustomChecklistItems.vue';
import AssetsManagement from './AssetsManagement.vue';
import OnboardingPackageManagement from './OnboardingPackageManagement.vue';
import HiringPreHireSettings from './HiringPreHireSettings.vue';
import ArchiveManagement from './ArchiveManagement.vue';
import ClientCatalogManagement from './ClientCatalogManagement.vue';
import SchoolCatalogManagement from './SchoolCatalogManagement.vue';
import ProviderCatalogManagement from './ProviderCatalogManagement.vue';
import ProviderSchedulingManagement from './ProviderSchedulingManagement.vue';
import AvailabilityIntakeManagement from './AvailabilityIntakeManagement.vue';
import ViewportPreviewSettings from './ViewportPreviewSettings.vue';
import PayrollScheduleSettings from './PayrollScheduleSettings.vue';
import AgencyDepartmentsManagement from './AgencyDepartmentsManagement.vue';
import NoteAidKnowledgeBaseSettings from './NoteAidKnowledgeBaseSettings.vue';
import NarrivaGeneratorSettings from './NarrivaGeneratorSettings.vue';
import NoteAidCatalogSettings from './NoteAidCatalogSettings.vue';
import SmsNumbersManagement from './SmsNumbersManagement.vue';
import IntakeLinksView from '../../views/admin/IntakeLinksView.vue';
import ChallengeManagement from './ChallengeManagement.vue';
import ShiftProgramManagement from './ShiftProgramManagement.vue';
import AuditCenterSettingsLink from './AuditCenterSettingsLink.vue';
import TenantSupportSettingsPanel from './TenantSupportSettingsPanel.vue';

// Import placeholder components
import TeamRolesManagement from './TeamRolesManagement.vue';
import BillingManagement from './BillingManagement.vue';
import AgencyPaymentSettings from './AgencyPaymentSettings.vue';
import TenantFeaturesManagement from './TenantFeaturesManagement.vue';
import IntegrationsManagement from './IntegrationsManagement.vue';
import AuricWellManagement from './AuricWellManagement.vue';
import AuricWellTransitionPlan from './AuricWellTransitionPlan.vue';

const props = defineProps({
  embedded: { type: Boolean, default: false },
  // Optional initial selection (useful for embedded/portal contexts).
  initialCategoryId: { type: String, default: null },
  initialItemId: { type: String, default: null },
  // Optional initial agency selection and locked-agency context.
  initialAgencyId: { type: [String, Number], default: null },
  lockAgencyContext: { type: Boolean, default: false },
  // Prevent route query syncing (important for embedded usage inside other pages).
  disableRouteSync: { type: Boolean, default: false },
  // Optional school id (used by School Settings to preselect a school).
  initialSchoolId: { type: [String, Number], default: null },
  // null = follow `embedded` (hide tenant shell when embedded). true = show logo picker + URL sync even in embedded page layout (e.g. /admin/settings).
  showTenantContext: { type: Boolean, default: null }
});

const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const brandingStore = useBrandingStore();
const agencyStore = useAgencyStore();
const organizationStore = useOrganizationStore();
const normalizeSettingsSlug = (value) => String(value || '').trim().toLowerCase();
// Prefer canonical route slug; portal_url can differ or be empty on list rows.
const pickOrgSettingsSlug = (org) => normalizeSettingsSlug(org?.slug || org?.portal_url || org?.portalUrl || '');
const currentRouteSettingsSlug = computed(() => normalizeSettingsSlug(route.params?.organizationSlug || brandingStore.portalHostPortalUrl));

const showTenantContextUi = computed(() => {
  if (props.lockAgencyContext) return false;
  if (props.showTenantContext === true) return true;
  if (props.showTenantContext === false) return false;
  return !props.embedded;
});

const parseFeatureFlags = (raw) => {
  if (!raw) return {};
  if (typeof raw === 'object') return raw || {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw) || {}; } catch { return {}; }
  }
  return {};
};

const isTruthyFlag = (v) => {
  if (v === true || v === 1) return true;
  const s = String(v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes' || s === 'on';
};

const selectedCategory = ref(null);
const settingsContentRef = ref(null);
const prepareSettingsNavigation = async () => (await settingsContentRef.value?.beforeNavigate?.()) !== false;
const selectedItem = ref(null);
const selectedAgencyId = ref(agencyStore.currentAgency?.id ? String(agencyStore.currentAgency.id) : '');
const tenantPickerSearch = ref('');
const tenantPickerExpanded = ref(false);
const tenantPickerSearchRef = ref(null);
const tenantPickerId = `settings-organizations-${useId()}`;
const showTenantPickerChoices = computed(() => !agencyStore.currentAgency || tenantPickerExpanded.value);
const toggleTenantPicker = async () => {
  tenantPickerExpanded.value = !tenantPickerExpanded.value;
  if (tenantPickerExpanded.value) { await nextTick(); tenantPickerSearchRef.value?.focus(); }
};
watch(() => agencyStore.currentAgency?.id, () => { tenantPickerExpanded.value = false; tenantPickerSearch.value = ''; });

const settingsSearchQuery = ref('');
const settingsSearchOpen = ref(false);
const settingsSearchHighlight = ref(0);

// Sidebar accordion state
const expandedCategoryIds = ref(new Set());

const isCategoryOpen = (categoryId) => {
  return expandedCategoryIds.value.has(String(categoryId));
};

const toggleCategory = (categoryId) => {
  const id = String(categoryId);
  const next = new Set(expandedCategoryIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expandedCategoryIds.value = next;
};

// Define all settings categories and items
// PLATFORM: Super Admin only - platform-wide settings that agencies can override
// GENERAL, WORKFLOW, etc.: Agency-scoped or mixed
const allCategories = [
  {
    id: 'platform',
    label: 'PLATFORM',
    items: [
      { id: 'narriva-generators', label: 'Narriva generators & tester', icon: '🧠', component: 'NarrivaGeneratorSettings', roles: ['super_admin'], excludeSupervisor: true },
      { id: 'business-onboarding', label: 'New company requests', icon: '🚀', component: 'BusinessOnboardingReview', roles: ['super_admin'], excludeRoles: ['support', 'clinical_practice_assistant'], excludeSupervisor: true },
      {
        id: 'platform-ws-home',
        label: 'Platform home',
        icon: '🏠',
        component: 'PlatformSettingsCardHub',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'tenant-ws-home',
        label: 'Tenant home',
        icon: '🏠',
        component: 'TenantSettingsCardHub',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'tenant-ws-org-directory',
        label: 'Tenant organizations',
        icon: '📂',
        component: 'AgencyManagement',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'tenant-ws-global-platform',
        label: 'Platform-wide defaults',
        icon: '🔐',
        component: 'PlatformSettings',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'platform-settings',
        label: 'Platform Settings',
        icon: '🔐',
        component: 'PlatformSettings',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'platform-billing',
        label: 'Platform Billing',
        icon: '💳',
        component: 'PlatformBillingManagement',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'platform-feature-catalog',
        label: 'Feature Catalog & Pricing',
        icon: '🧮',
        component: 'PlatformFeatureCatalogManagement',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'platform-feature-audit',
        label: 'Feature audit log',
        icon: '📜',
        component: 'PlatformFeatureAuditView',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'platform-all-agencies',
        label: 'All organizations',
        icon: '🗂️',
        component: 'AgencyManagement',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'agency-platform',
        label: 'Tenant identity',
        icon: '🏛️',
        component: 'AgencyPlatformManagement',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true,
        requiresAgency: true
      },
      {
        id: 'tenant-overview',
        label: 'Overview',
        icon: '📋',
        component: 'SuperadminTenantHub',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true,
        requiresAgency: true
      }
    ]
  },
  {
    id: 'general',
    label: 'GENERAL',
    items: [
      {
        id: 'business-details',
        label: 'Business details',
        icon: '🏢',
        component: 'CompanyWorkspace',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      { id: 'business-journey', label: 'Business journey', icon: '🧭', component: 'BusinessJourney', roles: ['super_admin', 'admin'], excludeSupervisor: true, requiresAgency: true },
      { id: 'business-commercial', label: 'Agreement & pricing', icon: '🧾', component: 'BusinessJourney', roles: ['super_admin', 'admin'], excludeSupervisor: true, requiresAgency: true, props: { commercialOnly: true } },
      {
        id: 'booking-service-types',
        label: 'Booking & service types',
        icon: '📅',
        component: 'TenantBookingSettings',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true,
        requiresAgency: true
      },
      { id: 'service-codes', label: 'Service codes', icon: '📋', component: 'BillingServiceCodeSettings', roles: ['super_admin', 'admin', 'staff', 'support'], requiresAgency: true },
      { id: 'fee-schedule', label: 'Fee schedule', icon: '💵', component: 'BillingFeeScheduleSettings', roles: ['super_admin', 'admin', 'staff', 'support'], requiresAgency: true },
      { id: 'billing-rules', label: 'Billing rules', icon: '📘', component: 'BillingRulesSettings', roles: ['super_admin', 'admin', 'staff', 'support'], requiresAgency: true },
      { id: 'billing-settings', label: 'Billing settings', icon: '🏥', component: 'BillingPracticeSettings', roles: ['super_admin', 'admin', 'staff', 'support'], requiresAgency: true },
      {
        id: 'team-roles',
        label: 'Team & Roles',
        icon: '👥',
        component: 'TeamRolesManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'tenant-features',
        label: 'Features',
        icon: '🎛️',
        component: 'TenantFeaturesManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'payment-setup', label: 'Stripe & client payment setup', icon: '💳',
        component: 'AgencyPaymentSettings', requiresAgency: true,
        roles: ['super_admin', 'admin'], excludeRoles: ['support', 'clinical_practice_assistant'], excludeSupervisor: true
      },
      {
        id: 'billing',
        label: 'Platform subscription & invoices',
        icon: '💳',
        component: 'BillingManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      }
    ]
  },
  {
    id: 'workflow',
    label: 'WORKFLOW',
    items: [
      {
        id: 'client-settings',
        label: 'Client Settings',
        icon: '🧾',
        component: 'ClientCatalogManagement',
        requiresAgency: true,
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'school-settings',
        label: 'School Settings',
        icon: '🏫',
        component: 'SchoolCatalogManagement',
        requiresAgency: true,
        roles: ['super_admin', 'admin', 'staff'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'provider-settings',
        label: 'Provider Settings',
        icon: '🧑‍⚕️',
        component: 'ProviderCatalogManagement',
        requiresAgency: true,
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'provider-scheduling',
        label: 'Provider Scheduling',
        icon: '🗓️',
        component: 'ProviderSchedulingManagement',
        requiresAgency: true,
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'availability-intake',
        label: 'Provider Management',
        icon: '🧭',
        component: 'AvailabilityIntakeManagement',
        agencyOnly: true,
        requiresAgency: true,
        roles: ['super_admin', 'admin', 'support', 'clinical_practice_assistant', 'provider_plus', 'staff'],
        excludeSupervisor: true
      },
      {
        id: 'shift-programs',
        label: 'Shift Programs',
        icon: '⏱️',
        component: 'ShiftProgramManagement',
        requiresAgency: true,
        requiresShiftProgramsEnabled: true,
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'payroll-schedule',
        label: 'Payroll',
        icon: '💰',
        component: 'PayrollScheduleSettings',
        agencyOnly: true,
        requiresAgency: true,
        requiresPayrollEnabled: true,
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'departments',
        label: 'Departments',
        icon: '🏛️',
        component: 'AgencyDepartmentsManagement',
        agencyOnly: true,
        requiresAgency: true,
        requiresBudgetManagementEnabled: true,
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'hiring-prehire',
        label: 'Hiring & Pre-Hire',
        icon: '🤝',
        component: 'HiringPreHireSettings',
        requiresAgency: true,
        requiresOnboardingTrainingEnabled: true,
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'onboarding-setup', label: 'Onboarding', icon: '🌱', component: 'HiringPreHireSettings', props: { process: 'onboarding' }, requiresAgency: true, requiresOnboardingTrainingEnabled: true, roles: ['super_admin', 'admin', 'support'], excludeRoles: ['clinical_practice_assistant'], excludeSupervisor: true
      },
      {
        id: 'packages',
        label: 'Packages',
        icon: '📦',
        component: 'OnboardingPackageManagement',
        requiresAgency: true,
        requiresOnboardingTrainingEnabled: true,
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true,
        props: { readOnly: false }
      },
      {
        id: 'digital-forms',
        label: 'Digital Forms',
        icon: '🔗',
        component: 'IntakeLinksView',
        requiresAgency: true,
        requiresOnboardingTrainingEnabled: true,
        roles: ['super_admin', 'admin', 'support', 'staff'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'challenge-management',
        label: 'Seasons & weekly challenges',
        icon: '🏆',
        component: 'ChallengeManagement',
        requiresAgency: true,
        requiresLearningOrAffiliation: true,
        roles: ['super_admin', 'admin', 'support', 'staff', 'provider_plus'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'checklist-items',
        label: 'Checklist Items',
        icon: '📋',
        component: 'CustomChecklistItemManagement',
        roles: ['super_admin'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'checklist-items-agency',
        label: 'Checklist Items',
        icon: '📋',
        component: 'AgencyCustomChecklistItems',
        requiresOnboardingTrainingEnabled: true,
        roles: ['admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true,
        props: { assignOnly: false }
      },
      {
        id: 'field-definitions',
        label: 'Field Definitions',
        icon: '📝',
        component: 'UserInfoFieldManagement',
        roles: ['super_admin'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'field-definitions-agency',
        label: 'Field Definitions',
        icon: '📝',
        component: 'AgencyUserInfoFields',
        requiresOnboardingTrainingEnabled: true,
        roles: ['admin'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      }
    ]
  },
  {
    id: 'auricwell',
    label: 'AURICWELL',
    items: [
      { id: 'auricwell-management', label: 'AuricWell operations', icon: '🌿', component: 'AuricWellManagement', roles: ['super_admin', 'admin'], excludeSupervisor: true, requiresAgency: true },
      { id: 'auricwell-transition', label: 'Open transition workspace', icon: '📋', component: 'AuricWellTransitionPlan', roles: ['super_admin', 'admin'], excludeSupervisor: true, requiresAgency: true }
    ]
  },
  {
    id: 'theming',
    label: 'THEMING',
    items: [
      {
        id: 'branding-config',
        label: 'Branding Configuration',
        icon: '✨',
        component: 'BrandingConfig',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'branding-templates',
        label: 'Branding & Templates',
        icon: '🎨',
        component: 'BrandingTemplatesManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'assets',
        label: 'Assets (Icons/Fonts)',
        icon: '🖼️',
        component: 'AssetsManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      }
    ]
  },
  {
    id: 'ai',
    label: 'AI TOOLS',
    items: [
      {
        id: 'note-aid-kb',
        label: 'Note Workspace KB',
        icon: '🧠',
        component: 'NoteAidKnowledgeBaseSettings',
        roles: ['super_admin', 'admin'],
        excludeSupervisor: true,
        requiresAgency: true,
        requiresNoteAidEnabled: true
      },
      {
        id: 'note-aid-catalog',
        label: 'Note Workspace Catalog',
        icon: '🧰',
        component: 'NoteAidCatalogSettings',
        roles: ['super_admin', 'admin'],
        excludeSupervisor: true,
        requiresAgency: true,
        requiresNoteAidEnabled: true
      }
    ]
  },
  {
    id: 'system',
    label: 'SYSTEM',
    items: [
      {
        id: 'tenant-support',
        label: 'Support',
        icon: '🎫',
        component: 'TenantSupportSettingsPanel',
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true,
        requiresAgency: true
      },
      {
        id: 'audit-center',
        label: 'Audit Center',
        icon: '🛡️',
        component: 'AuditCenterSettingsLink',
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'viewport-preview',
        label: 'Viewport Preview',
        icon: '📱',
        component: 'ViewportPreviewSettings',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'communications',
        label: 'Communications',
        icon: '💬',
        component: 'EmailTemplateManagement',
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true,
        props: { readOnly: false }
      },
      {
        id: 'sms-numbers',
        label: 'Texting Numbers',
        icon: '📱',
        component: 'SmsNumbersManagement',
        roles: ['super_admin', 'admin', 'support'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true,
        requiresAgency: true
      },
      {
        id: 'email-settings',
        label: 'Email Settings',
        icon: '✉️',
        component: 'EmailSettingsPanel',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'integrations',
        label: 'Integrations',
        icon: '🔌',
        component: 'IntegrationsManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      },
      {
        id: 'management-team-config',
        label: 'Management Team',
        icon: '👥',
        component: 'AgencyManagementTeamConfig',
        roles: ['super_admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true,
        requiresAgency: true,
        agencyOnly: true
      },
      {
        id: 'archive',
        label: 'Archive',
        icon: '🗑️',
        component: 'ArchiveManagement',
        roles: ['super_admin', 'admin'],
        excludeRoles: ['support', 'clinical_practice_assistant'],
        excludeSupervisor: true
      }
    ]
  }
];

const isSuperAdmin = computed(() => authStore.user?.role === 'super_admin');

const contextNoun = computed(() => (isSuperAdmin.value ? 'tenant' : 'organization'));
const contextNounTitle = computed(() => 'Organization');
const contextPlural = computed(() => (isSuperAdmin.value ? 'tenants' : 'organizations'));

/** Full sidebar tree for the signed-in user; tenant workspace hub items are excluded here so they only appear in the slim hub sidebar. */
const roleFilteredCategories = computed(() => {
  const userRole = authStore.user?.role;
  const userRoleNorm = String(userRole || '').toLowerCase();
  const isUserSupervisor = isSupervisor(authStore.user);
  const shouldApplySupervisorExclusion =
    isUserSupervisor &&
    ['supervisor', 'clinical_practice_assistant', 'provider_plus'].includes(userRoleNorm);
  const flags = parseFeatureFlags(agencyStore.currentAgency?.feature_flags);
  const noteAidEnabled = isTruthyFlag(flags?.noteAidEnabled);
  const shiftProgramsEnabled = isTruthyFlag(flags?.shiftProgramsEnabled);
  const payrollEnabled = isTruthyFlag(flags?.payrollEnabled);
  const onboardingTrainingEnabled = isTruthyFlag(flags?.onboardingTrainingEnabled);

  return allCategories
    .map((category) => ({
      ...category,
      items: category.items
        .filter((item) => {
          if (String(item.id || '').startsWith('tenant-ws-')) return false;
          if (String(item.id || '').startsWith('platform-ws-')) return false;
          if (item.id === 'platform-all-agencies') return false;

          if (item.roles && !item.roles.includes(userRole)) {
            return false;
          }

          if (item.excludeRoles && item.excludeRoles.includes(userRole)) {
            return false;
          }

          if (item.excludeSupervisor && shouldApplySupervisorExclusion) {
            return false;
          }

          if (userRole === 'support') {
            const supportAllowedItems = ['packages', 'checklist-items-agency', 'communications', 'sms-numbers'];
            if (!supportAllowedItems.includes(item.id)) {
              return false;
            }
            if (item.id === 'packages' || item.id === 'communications') {
              item.props = { readOnly: true };
            }
            if (item.id === 'checklist-items-agency') {
              item.props = { assignOnly: true };
            }
          }

          if (item.requiresNoteAidEnabled && !noteAidEnabled) {
            return false;
          }
          if (item.requiresShiftProgramsEnabled && !shiftProgramsEnabled) {
            return false;
          }
          if (item.requiresBudgetManagementEnabled) {
            const budgetEnabled = isTruthyFlag(flags?.budgetManagementEnabled);
            if (!budgetEnabled) return false;
          }
          if (item.requiresPayrollEnabled && !payrollEnabled) {
            return false;
          }
          if (item.requiresOnboardingTrainingEnabled && !onboardingTrainingEnabled) {
            return false;
          }
          if (
            item.id === 'platform-settings' &&
            userRoleNorm === 'super_admin' &&
            agencyStore.currentAgency
          ) {
            return false;
          }
          if (item.id === 'challenge-management') {
            const a = agencyStore.currentAgency;
            if (!a?.id) return false;
            const ot = String(a.organization_type || a.organizationType || '').toLowerCase();
            if (ot !== 'agency') return false;
            const key = String(a.slug || a.portal_url || a.portalUrl || '').trim().toLowerCase();
            if (key !== 'sstc') return false;
          }
          return true;
        })
        .map((item) => {
          let label = item.label;
          if (item.id === 'tenant-overview' && agencyStore.currentAgency?.name) {
            label = `${agencyStore.currentAgency.name} Overview`;
          }
          return { ...item, label, visible: true };
        })
    }))
    .filter((category) => category.items.length > 0);
});

/** Card hub + slim sidebar for super_admin and admin when a tenant is selected (not Platform chip). */
const tenantSettingsCardHubActive = computed(() => {
  if (!showTenantContextUi.value) return false;
  if (agencyStore.platformMode) return false;
  if (!agencyStore.currentAgency?.id) return false;
  const r = String(authStore.user?.role || '').toLowerCase();
  return r === 'super_admin' || r === 'admin';
});

/** Embedded settings screens should lock to the active tenant when one is selected. */
const settingsScopedAgencyId = computed(() => {
  const id = Number(agencyStore.currentAgency?.id || 0);
  return Number.isFinite(id) && id > 0 ? id : null;
});

const globalToolsLabel = computed(() => {
  return 'Platform settings';
});

const tenantHubSidebarCategory = computed(() => {
  const cat = allCategories.find((c) => c.id === 'platform');
  const pick = (id) => cat?.items?.find((i) => i.id === id);
  const items = [];
  const home = pick('tenant-ws-home');
  if (home) items.push({ ...home, visible: true });
  if (isSuperAdmin.value) {
    const dir = pick('tenant-ws-org-directory');
    const glob = pick('tenant-ws-global-platform');
    if (dir) items.push({ ...dir, visible: true });
    if (glob) items.push({ ...glob, visible: true });
  }
  return {
    id: 'platform',
    label: isSuperAdmin.value ? 'PLATFORM' : 'HOME',
    items
  };
});

const tenantHubSecondaryBlocks = computed(() => {
  if (!tenantSettingsCardHubActive.value) return [];
  const blocks = [];
  const mapItems = (items, catId) =>
    items.map((i) => ({
      category: catId,
      item: i.id,
      label: i.label,
      icon: i.icon,
      description: HUB_CARD_DESC.value[i.id] || '',
      superadminOnly: !!(i.roles?.length === 1 && i.roles[0] === 'super_admin')
    }));

  const workflow = roleFilteredCategories.value.find((x) => x.id === 'workflow');
  if (workflow?.items?.length) {
    const byId = Object.fromEntries(workflow.items.map((i) => [i.id, i]));
    const pick = (ids) => ids.map((id) => byId[id]).filter(Boolean);
    const onboarding = pick([
      'packages',
      'digital-forms',
      'checklist-items',
      'checklist-items-agency',
      'field-definitions',
      'field-definitions-agency'
    ]);
    const peopleCatalog = pick(['client-settings', 'school-settings', 'provider-settings']);
    const scheduling = pick(['provider-scheduling', 'availability-intake', 'shift-programs']);
    // Promoted into Tenant hub “Pay & workforce”; still listed here so the hub can pull them.
    const peopleOps = pick(['payroll-schedule', 'departments', 'hiring-prehire', 'onboarding-setup']);
    const programs = pick(['challenge-management']);
    const used = new Set(
      [...onboarding, ...peopleCatalog, ...scheduling, ...peopleOps, ...programs].map((i) => i.id)
    );
    const other = workflow.items.filter((i) => !used.has(i.id));

    // Order matches company onboarding: bring people in → catalogs → schedule → pay → programs
    if (onboarding.length) {
      blocks.push({
        title: 'Onboarding & forms',
        hint: 'Packages, enrollment links, checklists, and profile fields — get new people into the system.',
        items: mapItems(onboarding, 'workflow')
      });
    }
    if (peopleCatalog.length) {
      blocks.push({
        title: 'People & catalogs',
        hint: 'Clients, schools, and providers for this organization.',
        items: mapItems(peopleCatalog, 'workflow')
      });
    }
    if (scheduling.length) {
      blocks.push({
        title: 'Scheduling',
        hint: 'Templates, availability, and shift programs.',
        items: mapItems(scheduling, 'workflow')
      });
    }
    if (peopleOps.length) {
      blocks.push({
        title: 'Pay & workforce',
        hint: 'Payroll schedules/policies, departments, and hiring — when enabled.',
        items: mapItems(peopleOps, 'workflow')
      });
    }
    if (programs.length) {
      blocks.push({
        title: 'Programs & challenges',
        hint: 'Learning / affiliation program surfaces.',
        items: mapItems(programs, 'workflow')
      });
    }
    if (other.length) {
      blocks.push({
        title: 'Other workflow',
        hint: 'Additional tenant workflow tools.',
        items: mapItems(other, 'workflow')
      });
    }
  }

  const pushWholeCategory = (title, hint, catId) => {
    const c = roleFilteredCategories.value.find((x) => x.id === catId);
    if (!c?.items?.length) return;
    blocks.push({
      title,
      hint,
      items: mapItems(c.items, c.id)
    });
  };
  pushWholeCategory('AuricWell', 'Practice operations and the EHR transition plan, using shared client records and schedules.', 'auricwell');
  pushWholeCategory('Look & brand', 'Colors, logos, templates, and shared creative assets.', 'theming');
  pushWholeCategory('AI tools', 'Note Workspace and related AI configuration.', 'ai');

  const systemCat = roleFilteredCategories.value.find((x) => x.id === 'system');
  if (systemCat?.items?.length) {
    const supportItem = systemCat.items.find((i) => i.id === 'tenant-support');
    const rest = systemCat.items.filter((i) => i.id !== 'tenant-support');
    if (rest.length) {
      blocks.push({
        title: 'System & communications',
        hint: 'Email, SMS, integrations, and archive.',
        items: mapItems(rest, 'system')
      });
    }
    if (supportItem) {
      blocks.push({
        title: 'Support',
        hint: 'Organization help desk and Plot Twist Co platform tickets.',
        items: mapItems([supportItem], 'system')
      });
    }
  }
  return blocks;
});

/** Card-only layout for superadmin in Platform mode (no tenant) — replaces the left settings rail. */
const platformSettingsCardHubActive = computed(() => {
  if (!showTenantContextUi.value) return false;
  if (!isSuperAdmin.value) return false;
  if (!agencyStore.platformMode) return false;
  if (agencyStore.currentAgency?.id) return false;
  return true;
});

const HUB_CARD_DESC = computed(() => ({
  'auricwell-management': 'A shared home for provider imports, clients, clinical records, schedules, billing, and practice settings.',
  'auricwell-transition': 'Move a provider’s caseload using reviewed chart/contact/insurance paste, medical PDF volumes, weekly agenda import, and linked school appointments.',
  'booking-service-types':
    `Verticals this ${contextNoun.value} sells (counseling, tutoring, coaching, consulting), plus services, packages, and session notifications.`,
  'client-settings': `Programs, paths, and client catalog for this ${contextNoun.value}.`,
  'school-settings': `School catalog and portal links — ${contextNoun.value}-scoped.`,
  'provider-settings': `Provider records and catalog — ${contextNoun.value}-scoped.`,
  'provider-scheduling': `Scheduling templates and rules — ${contextNoun.value}-scoped.`,
  'availability-intake': `Provider availability and intake — agency ${contextPlural.value}.`,
  'shift-programs': `Shift programs and publishing — needs ${contextNoun.value} + feature flag.`,
  'payroll-schedule': `Pay schedules and payroll policies (PTO, mileage, Med Cancel, holidays).`,
  departments: `Org departments — ${contextNoun.value} with budget management.`,
  'hiring-prehire': `Hiring and pre-hire setup — requires Onboarding & Training.`,
  packages: `Onboarding packages — requires Onboarding & Training for this ${contextNoun.value}.`,
  'digital-forms': 'Intake and digital form links — requires Onboarding & Training.',
  'challenge-management': 'Seasons and challenges — Learning or Affiliation orgs.',
  'checklist-items':
    `Platform-wide checklist templates (superadmin). Affects defaults for all ${contextPlural.value} unless an ${contextNoun.value} overrides.`,
  'checklist-items-agency': `${contextNounTitle.value} checklist assignments — requires Onboarding & Training.`,
  'field-definitions':
    `Platform-wide profile field catalog (superadmin). Shared field definitions across ${contextPlural.value}.`,
  'field-definitions-agency': `${contextNounTitle.value} profile field assignments — requires Onboarding & Training.`,
  'branding-config': `Colors, fonts, logos — usually edited per ${contextNoun.value}.`,
  'branding-templates': 'Email and document templates.',
  assets: 'Icons, fonts, and shared creative assets.',
  'note-aid-kb': `Note Workspace knowledge base — ${contextNoun.value} with Note Workspace enabled.`,
  'note-aid-catalog': `Enable/disable Note Workspaces, custom aids, people scope, and session/claim attach flags.`,
  'tenant-support':
    `Contact organization support or Plot Twist Co platform support for this ${contextNoun.value}.`,
  communications: 'Transactional email templates.',
  'sms-numbers': `Texting numbers — ${contextNoun.value}-scoped.`,
  'email-settings': 'SMTP and platform email defaults.',
  integrations: 'Third-party connections and API-related settings.',
  'management-team-config': `Executive visibility — agency ${contextPlural.value}.`,
  archive: 'Soft-deleted records and restore tools.'
}));

const platformHubSecondaryBlocks = computed(() => {
  if (!platformSettingsCardHubActive.value) return [];
  const blocks = [];
  const pushBlock = (title, hint, catId, excludeIds = []) => {
    const c = roleFilteredCategories.value.find((x) => x.id === catId);
    if (!c?.items?.length) return;
    const items = c.items
      .filter((i) => !excludeIds.includes(i.id))
      .map((i) => ({
        category: c.id,
        item: i.id,
        label: i.label,
        icon: i.icon,
        description: HUB_CARD_DESC.value[i.id] || '',
        superadminOnly: !!(i.roles?.length === 1 && i.roles[0] === 'super_admin')
      }));
    if (!items.length) return;
    blocks.push({ title, hint, items });
  };
  pushBlock(
    'Workflow',
    'Most tools here need an active tenant — select one above, or use the selector inside the screen.',
    'workflow'
  );
  pushBlock(
    'Theming & assets',
    'Brand and creative assets are applied per tenant after you choose one above.',
    'theming'
  );
  pushBlock('AI tools', 'Options appear when platform and tenant flags allow Note Workspace and related features.', 'ai');
  pushBlock(
    'System & communications',
    'Email, texting, integrations, archive, and agency-scoped audit history.',
    'system',
    ['viewport-preview']
  );
  return blocks;
});

const visibleCategories = computed(() => {
  if (platformSettingsCardHubActive.value) {
    return [];
  }
  if (tenantSettingsCardHubActive.value) {
    return [];
  }
  return roleFilteredCategories.value;
});

/** Live search targets: standalone settings + nested Company Profile tabs/sections. */
const settingsSearchTargets = computed(() => {
  const catalogItems = [];
  for (const cat of roleFilteredCategories.value || []) {
    for (const item of cat.items || []) {
      catalogItems.push({
        id: item.id,
        label: item.label,
        categoryId: cat.id,
        categoryLabel: cat.label,
        description: HUB_CARD_DESC.value[item.id] || SETTINGS_SEARCH_DESCRIPTIONS[item.id] || ''
      });
    }
  }

  // Hub-only / quick-link surfaces that are filtered out of the sidebar tree.
  if (isSuperAdmin.value) {
    catalogItems.push({
      id: 'platform-all-agencies',
      label: 'All organizations',
      categoryId: 'platform',
      categoryLabel: 'PLATFORM',
      description: SETTINGS_SEARCH_DESCRIPTIONS['platform-all-agencies']
    });
    if (tenantSettingsCardHubActive.value) {
      catalogItems.push(
        {
          id: 'tenant-ws-org-directory',
          label: 'Organizations / Affiliations / Programs / Schools',
          categoryId: 'platform',
          categoryLabel: 'PLATFORM',
          description: SETTINGS_SEARCH_DESCRIPTIONS['tenant-ws-org-directory']
        },
        {
          id: 'tenant-ws-global-platform',
          label: 'Platform-wide defaults',
          categoryId: 'platform',
          categoryLabel: 'PLATFORM',
          description: SETTINGS_SEARCH_DESCRIPTIONS['tenant-ws-global-platform']
        }
      );
    }
  }

  return buildSettingsSearchTargets({
    catalogItems,
    isSuperAdmin: isSuperAdmin.value,
    includeCompanyProfile: catalogItems.some(item => ['business-details', 'company-profile'].includes(item.id))
  });
});

const settingsSearchResults = computed(() =>
  filterSettingsSearchTargets(settingsSearchQuery.value, settingsSearchTargets.value)
);

/** Sidebar categories filtered by the active settings search query. */
const sidebarCategories = computed(() => {
  const q = String(settingsSearchQuery.value || '').trim();
  const cats = visibleCategories.value || [];
  if (!q) return cats;
  const hitIds = new Set(filterSettingsSearchTargets(q, settingsSearchTargets.value, 200).map((h) => h.id));
  return cats
    .map((cat) => ({
      ...cat,
      items: (cat.items || []).filter((i) => hitIds.has(i.id))
    }))
    .filter((cat) => cat.items.length > 0);
});

watch(settingsSearchResults, () => {
  settingsSearchHighlight.value = 0;
});

watch(settingsSearchQuery, (q) => {
  if (String(q || '').trim()) {
    settingsSearchOpen.value = true;
    // Expand matching sidebar categories while filtering.
    const next = new Set(expandedCategoryIds.value);
    for (const cat of sidebarCategories.value) next.add(String(cat.id));
    expandedCategoryIds.value = next;
  }
});

function closeSettingsSearch() {
  settingsSearchOpen.value = false;
  settingsSearchHighlight.value = 0;
}

function settingsSearchMove(delta) {
  const n = settingsSearchResults.value.length;
  if (!n) return;
  settingsSearchOpen.value = true;
  settingsSearchHighlight.value = (settingsSearchHighlight.value + delta + n) % n;
}

function settingsSearchSelectHighlighted() {
  const hit = settingsSearchResults.value[settingsSearchHighlight.value];
  if (hit) jumpToSettingsHit(hit);
}

function jumpToSettingsHit(hit) {
  if (!hit) return;
  settingsSearchQuery.value = '';
  closeSettingsSearch();
  const agencyTab = hit.agencyTab || null;
  const settingField = hit.field || null;
  // Company Profile nested jumps need a tenant when possible.
  if (hit.itemId === 'business-details' && agencyStore.currentAgency?.id) {
    openTenantHubArea({ category: 'general', item: 'business-details', agencyTab, settingField });
    return;
  }
  if (platformSettingsCardHubActive.value) {
    openPlatformHubArea({ category: hit.categoryId, item: hit.itemId, agencyTab, settingField });
  } else if (tenantSettingsCardHubActive.value) {
    openTenantHubArea({ category: hit.categoryId, item: hit.itemId, agencyTab, settingField });
  } else {
    selectItem(hit.categoryId, hit.itemId, { agencyTab, settingField });
  }
}

function onSettingsSearchDocClick(e) {
  const wraps = document.querySelectorAll('[data-tour="settings-search"]');
  for (const wrap of wraps) {
    if (wrap.contains(e.target)) return;
  }
  closeSettingsSearch();
}

const tenantHubDrillInActive = computed(() => {
  if (!tenantSettingsCardHubActive.value) return false;
  const id = selectedItem.value;
  if (!id) return false;
  return !['tenant-ws-home', 'tenant-ws-org-directory', 'tenant-ws-global-platform'].includes(id);
});

const platformHubDrillInActive = computed(() => {
  if (!platformSettingsCardHubActive.value) return false;
  const id = selectedItem.value;
  if (!id) return false;
  return id !== 'platform-ws-home';
});

// Component mapping
const componentMap = {
  AgencyManagement,
  CompanyWorkspace,
  BusinessJourney,
  BusinessOnboardingReview,
  AgencyPlatformManagement,
  SuperadminTenantHub,
  TenantSettingsCardHub,
  PlatformSettingsCardHub,
  AgencyManagementTeamConfig,
  TenantBookingSettings,
  BillingServiceCodeSettings,
  BillingFeeScheduleSettings,
  BillingRulesSettings,
  BillingPracticeSettings,
  BrandingConfig,
  BrandingTemplatesManagement,
  EmailTemplateManagement,
  EmailSettingsPanel,
  PlatformSettings,
  PlatformBillingManagement,
  PlatformFeatureCatalogManagement,
  PlatformFeatureAuditView,
  UserInfoFieldManagement,
  AgencyUserInfoFields,
  CustomChecklistItemManagement,
  AgencyCustomChecklistItems,
  AssetsManagement,
  OnboardingPackageManagement,
  HiringPreHireSettings,
  ArchiveManagement,
  ClientCatalogManagement,
  SchoolCatalogManagement,
  ProviderCatalogManagement,
  ProviderSchedulingManagement,
  AvailabilityIntakeManagement,
  ShiftProgramManagement,
  ViewportPreviewSettings,
  PayrollScheduleSettings,
  AgencyDepartmentsManagement,
  NoteAidKnowledgeBaseSettings,
  NarrivaGeneratorSettings,
  NoteAidCatalogSettings,
  SmsNumbersManagement,
  TeamRolesManagement,
  BillingManagement,
  AgencyPaymentSettings,
  TenantFeaturesManagement,
  IntegrationsManagement,
  AuricWellManagement,
  AuricWellTransitionPlan,
  IntakeLinksView,
  ChallengeManagement,
  AuditCenterSettingsLink,
  TenantSupportSettingsPanel
};

const selectedComponent = computed(() => {
  if (!selectedCategory.value || !selectedItem.value) {
    return null;
  }
  
  const category = allCategories.find(c => c.id === selectedCategory.value);
  if (!category) return null;
  
  const item = category.items.find(i => i.id === selectedItem.value);
  if (!item) return null;
  
  return componentMap[item.component] || null;
});

const isAgencyOrg = isRootTenant;

const selectableAgencies = computed(() => {
  const list = isSuperAdmin.value ? (agencyStore.agencies || []) : (agencyStore.userAgencies || agencyStore.agencies || []);
  const activeCategory = selectedCategory.value;
  const activeItem = selectedItem.value;
  const activeIsPayroll = activeCategory === 'workflow' && activeItem === 'payroll-schedule';
  const activeIsManagementTeam = activeItem === 'management-team-config';
  const activeIsAvailabilityIntake = activeCategory === 'workflow' && activeItem === 'availability-intake';
  const activeIsDepartments = activeCategory === 'workflow' && activeItem === 'departments';
  const activeIsChallengeManagement = activeCategory === 'workflow' && activeItem === 'challenge-management';
  const needsAgencyOnly = activeIsPayroll || activeIsManagementTeam || activeIsAvailabilityIntake || activeIsDepartments;
  const isLearningOrAffiliation = (o) => ['learning', 'affiliation'].includes(String(o?.organization_type || '').toLowerCase());
  let filtered = needsAgencyOnly ? (list || []).filter(isAgencyOrg) : (list || []);
  if (activeIsChallengeManagement) filtered = (list || []).filter(isLearningOrAffiliation);
  return [...filtered].sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')));
});

const selectedItemRequiresAgency = computed(() => {
  if (!selectedCategory.value || !selectedItem.value) return false;
  const category = allCategories.find(c => c.id === selectedCategory.value);
  const item = category?.items?.find(i => i.id === selectedItem.value);
  return !!item?.requiresAgency;
});

const componentProps = computed(() => {
  if (!selectedCategory.value || !selectedItem.value) {
    return {};
  }
  
  const category = allCategories.find(c => c.id === selectedCategory.value);
  if (!category) return {};
  
  const item = category.items.find(i => i.id === selectedItem.value);
  if (!item) return {};
  
  const base = item.props || {};
  const scopedId = settingsScopedAgencyId.value;
  const withScoped = (obj) => {
    if (!obj || typeof obj !== 'object') return scopedId != null ? { scopedAgencyId: scopedId } : {};
    return scopedId != null ? { ...obj, scopedAgencyId: scopedId } : { ...obj };
  };
  const resolveItemIcon = (id) => getSettingsIconUrl(id);

  if (selectedCategory.value === 'workflow' && selectedItem.value === 'school-settings' && props.initialSchoolId) {
    return withScoped({ ...base, initialSchoolId: props.initialSchoolId });
  }
  if (selectedCategory.value === 'platform' && selectedItem.value === 'platform-ws-home') {
    return withScoped({
      ...base,
      secondaryBlocks: platformHubSecondaryBlocks.value,
      onOpenArea: openPlatformHubArea,
      resolveItemIcon,
      filterQuery: settingsSearchQuery.value
    });
  }
  if (selectedCategory.value === 'platform' && selectedItem.value === 'tenant-ws-home') {
    return withScoped({
      ...base,
      isSuperAdmin: isSuperAdmin.value,
      secondaryBlocks: tenantHubSecondaryBlocks.value,
      onOpenArea: openTenantHubArea,
      resolveItemIcon,
      filterQuery: settingsSearchQuery.value
    });
  }
  if (selectedCategory.value === 'platform' && selectedItem.value === 'tenant-ws-org-directory') {
    const tid = agencyStore.currentAgency?.id;
    return withScoped({
      ...base,
      embeddedOrgId: null,
      embeddedTab: 'general',
      organizationDirectoryTenantId: tid != null && tid !== '' ? tid : null
    });
  }
  if (selectedCategory.value === 'general' && selectedItem.value === 'business-details') {
    const agencyId =
      tenantSettingsCardHubActive.value && agencyStore.currentAgency?.id
        ? String(agencyStore.currentAgency.id)
        : route.query.agencyId || agencyStore.currentAgency?.id;
    const agencyTab = route.query.agencyTab || 'general';
    if (agencyId) {
      return withScoped({ ...base, embeddedOrgId: agencyId, embeddedTab: agencyTab, embeddedField: String(route.query.settingField || '') });
    }
  }
  return withScoped({ ...base });
});

const selectedItemAgencyOnly = computed(() => {
  if (!selectedCategory.value || !selectedItem.value) return false;
  const category = allCategories.find(c => c.id === selectedCategory.value);
  const item = category?.items?.find(i => i.id === selectedItem.value);
  return !!item?.agencyOnly;
});

const isChallengeManagement = computed(() => selectedCategory.value === 'workflow' && selectedItem.value === 'challenge-management');

const agencyContextLabel = computed(() => {
  if (isChallengeManagement.value) return 'Organization';
  return contextNounTitle.value;
});

const agencyContextPlaceholder = computed(() => {
  if (isChallengeManagement.value) return 'Select a Learning or Affiliation organization…';
  return isSuperAdmin.value ? 'Select a tenant…' : 'Select an organization…';
});

const agencyContextEmptyMessage = computed(() => {
  if (isChallengeManagement.value) return 'Select a Learning or Affiliation organization to manage seasons and weekly challenges.';
  if (isSuperAdmin.value && !agencyStore.currentAgency && agencyStore.platformMode) {
    return 'Select a tenant from the logo bar above to use this screen.';
  }
  return isSuperAdmin.value ? 'Select a tenant to continue.' : 'Select an organization to continue.';
});

const selectedAgencyIsAgencyOrg = computed(() => {
  const cur = agencyStore.currentAgency;
  return isAgencyOrg(cur);
});

const topLevelTenantsForPicker = computed(() => {
  const list = isSuperAdmin.value
    ? (agencyStore.agencies || [])
    : (agencyStore.userAgencies || agencyStore.agencies || []);
  const filtered = (list || []).filter(isAgencyOrg);
  const byId = new Map();
  for (const a of filtered) {
    if (a?.id != null) byId.set(Number(a.id), a);
  }
  return [...byId.values()].sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || '')));
});

const isMultiTenantAdmin = computed(
  () => String(authStore.user?.role || '').toLowerCase() === 'admin' && topLevelTenantsForPicker.value.length > 1
);

const filteredTopLevelTenants = computed(() => {
  const q = String(tenantPickerSearch.value || '').trim().toLowerCase();
  const list = topLevelTenantsForPicker.value;
  if (!q) return list;
  return list.filter((a) => {
    const hay = `${String(a?.name || '').toLowerCase()} ${String(a?.slug || '').toLowerCase()} ${String(
      a?.official_name || a?.officialName || ''
    ).toLowerCase()}`;
    return hay.includes(q);
  });
});

const showTenantPickerShell = computed(() => {
  if (!showTenantContextUi.value) return false;
  if (isSuperAdmin.value) return true;
  return isMultiTenantAdmin.value;
});

const showTenantEntryGate = computed(() => {
  if (!showTenantContextUi.value) return false;
  if (!isSuperAdmin.value) return false;
  if (agencyStore.currentAgency) return false;
  if (agencyStore.platformMode) return false;
  if (route.query.agencyId) return false;
  return true;
});

const resolveTenantAssetUrl = (raw) => {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^(https?:\/\/|\/assets\/|\/branding\/|\/logos\/)/.test(s)) return s;
  return toUploadsUrl(s);
};

const tenantLogoUrl = (a) => {
  if (!a) return null;

  const fromLogoUrl = resolveTenantAssetUrl(a.logo_url ?? a.logoUrl);
  if (fromLogoUrl) return fromLogoUrl;

  const fromLogoPath = resolveTenantAssetUrl(a.logo_path ?? a.logoPath);
  if (fromLogoPath) return fromLogoPath;

  const fromOrgLogoUrl = resolveTenantAssetUrl(a.organization_logo_url ?? a.organizationLogoUrl);
  if (fromOrgLogoUrl) return fromOrgLogoUrl;

  const fromOrgLogoPath = resolveTenantAssetUrl(a.organization_logo_path ?? a.organizationLogoPath);
  if (fromOrgLogoPath) return fromOrgLogoPath;

  const orgLogoIconId = a.organization_logo_icon_id ?? a.organizationLogoIconId;
  if (orgLogoIconId) {
    const u = brandingStore.iconUrlById(orgLogoIconId);
    if (u) return u;
  }

  const fromIconFile = resolveTenantAssetUrl(a.icon_file_path ?? a.iconFilePath);
  if (fromIconFile) return fromIconFile;

  const iconId = a.icon_id ?? a.iconId;
  if (iconId) {
    const u = brandingStore.iconUrlById(iconId);
    if (u) return u;
  }
  return null;
};

/** Stable hue for tenant avatars / accents (0–359). */
const tenantHueFromId = (rawId) => {
  const id = Number(rawId);
  const n = Number.isFinite(id) ? id : String(rawId || '').split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  return Math.abs((n * 7919 + n * 104729) % 360);
};

const tenantAvatarWrapStyle = (a) => {
  if (!a) return {};
  const h = tenantHueFromId(a.id);
  const h2 = (h + 42) % 360;
  return {
    background: `linear-gradient(135deg, hsl(${h} 52% 42%) 0%, hsl(${h2} 48% 34%) 100%)`,
    borderColor: `hsla(${h}, 40%, 20%, 0.4)`
  };
};

const tenantInitials = (a) => {
  const raw = String(a?.name || 'T').trim();
  const tokens = raw.split(/\s+/).filter(Boolean);
  const firstLetter = (word) => {
    const m = String(word || '').match(/[A-Za-z\u00C0-\u024F]/);
    return m ? m[0] : '';
  };
  if (tokens.length >= 2) {
    const a0 = firstLetter(tokens[0]);
    const a1 = firstLetter(tokens[1]);
    if (a0 && a1) return `${a0}${a1}`.toUpperCase().slice(0, 2);
  }
  const w0 = tokens[0] || raw;
  let letters = '';
  for (let i = 0; i < w0.length && letters.length < 2; i += 1) {
    const ch = w0[i];
    if (/[A-Za-z\u00C0-\u024F]/.test(ch)) letters += ch;
  }
  if (letters.length >= 2) return letters.toUpperCase().slice(0, 2);
  if (letters.length === 1) return `${letters}${letters}`.toUpperCase().slice(0, 2);
  const alnum = raw.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return (alnum.slice(0, 2) || 'T').slice(0, 2);
};

const isPickerTenantActive = (a) => Number(agencyStore.currentAgency?.id) === Number(a?.id);

const findSelectableAgencyBySettingsSlug = (slug) => {
  const target = normalizeSettingsSlug(slug);
  if (!target) return null;
  const sources = [
    selectableAgencies?.value,
    agencyStore.agencies,
    agencyStore.userAgencies
  ];
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    const match = list.find((org) => pickOrgSettingsSlug(org) === target);
    if (match) return match;
  }
  return null;
};

const buildSettingsLocation = ({ org = null, category = 'platform', item = null } = {}) => {
  const slug = pickOrgSettingsSlug(org);
  const path = slug ? `/${slug}/admin/settings` : '/admin/settings';
  const params = new URLSearchParams();
  if (!org?.id) params.set('scope', 'platform');
  if (category) params.set('category', String(category));
  if (item) params.set('item', String(item));
  if (org?.id) params.set('agencyId', String(org.id));
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

const navigateToSettingsLocation = ({ org = null, category = 'platform', item = null } = {}) => {
  if (isSuperAdmin.value) {
    const options = { path: '/admin/settings', query: { category, ...(item ? { item } : {}), ...(org?.id ? { agencyId: String(org.id) } : {}) } };
    return org ? openTenantWorkspace(org, router, options) : openPlatformWorkspace(router, options);
  }
  const target = buildSettingsLocation({ org, category, item });
  if (typeof window !== 'undefined' && window.location?.assign) {
    window.location.assign(target);
    return;
  }
  router.push(target);
};

const syncAgencyIdToRoute = () => {
  if (props.disableRouteSync || !showTenantContextUi.value) return;
  const q = { ...route.query };
  const raw = String(selectedAgencyId.value || '').trim();
  if (raw) { q.agencyId = raw; delete q.scope; }
  else delete q.agencyId;
  router.replace({ query: q });
};

const TENANT_SETTINGS_ROUTE_ITEMS = new Set([
  'tenant-ws-home',
  'tenant-ws-org-directory',
  'tenant-ws-global-platform',
  'tenant-overview',
  'agency-platform'
]);

const syncAgencyContextFromRouteSlug = async () => {
  const routeSlug = currentRouteSettingsSlug.value;
  if (!routeSlug) {
    const agencyIdParam = route.query?.agencyId;
    if (agencyIdParam) {
      await applySelectedAgencyFromIdString(agencyIdParam);
      selectedAgencyId.value = String(agencyStore.currentAgency?.id || agencyIdParam);
      if (agencyStore.currentAgency?.id) {
        brandingStore.syncDocumentThemeFromSelectedAgency({ skipRouteSlugGuard: true });
      }
      return;
    }
    const routeItem = String(route.query?.item || '');
    if (agencyStore.currentAgency?.id && route.query?.scope !== 'platform' && !PLATFORM_SOLO_ROUTE_ITEMS.has(routeItem)) {
      selectedAgencyId.value = String(agencyStore.currentAgency.id);
      brandingStore.syncDocumentThemeFromSelectedAgency({ skipRouteSlugGuard: true });
      return;
    }
    if (isSuperAdmin.value && showTenantContextUi.value && !route.query?.agencyId) {
      agencyStore.setPlatformMode();
      void brandingStore.syncDocumentThemeFromPlatformBranding();
    }
    return;
  }

  let target = findSelectableAgencyBySettingsSlug(routeSlug);
  if (!target) {
    target = await organizationStore.fetchBySlug(routeSlug);
  }
  if (!target?.id) return;

  const currentId = Number(agencyStore.currentAgency?.id || 0);
  const currentSlug = pickOrgSettingsSlug(agencyStore.currentAgency);
  if (currentId !== Number(target.id) || currentSlug !== routeSlug) {
    agencyStore.setCurrentAgency(target);
  }
  selectedAgencyId.value = String(target.id);
  brandingStore.syncDocumentThemeFromSelectedAgency({ skipRouteSlugGuard: true });
};

/** After picking a tenant, leave global Platform Settings and open the card hub (superadmin + admin). */
const navigateToTenantWorkspaceAfterPick = () => {
  if (agencyStore.platformMode || !agencyStore.currentAgency) return;
  if (!showTenantContextUi.value) return;
  const r = String(authStore.user?.role || '').toLowerCase();
  if (r !== 'super_admin' && r !== 'admin') return;
  if (selectedCategory.value === 'platform' && selectedItem.value === 'platform-settings') {
    nextTick(() => selectItem('platform', 'tenant-ws-home'));
  }
};

const selectTenantFromPicker = async (a) => {
  if (!a?.id) return;
  if (!(await prepareSettingsNavigation())) return;
  tenantPickerExpanded.value = false;
  tenantPickerSearch.value = '';
  if (isSuperAdmin.value && !props.disableRouteSync) {
    return navigateToSettingsLocation({ org: a, category: 'platform', item: 'tenant-ws-home' });
  }
  const pickId = Number(a.id);
  let org = a;
  if (isSuperAdmin.value) {
    const hydrated = await agencyStore.hydrateAgencyById(a.id);
    if (hydrated) org = hydrated;
  }
  /** True when re-selecting the tenant that was already active before this handler runs. */
  const wasAlreadyThisTenant = Number(agencyStore.currentAgency?.id) === pickId;
  const routeSlug = currentRouteSettingsSlug.value;
  const targetSlug = pickOrgSettingsSlug(org);
  const shouldHardNavigate =
    showTenantContextUi.value &&
    !props.disableRouteSync &&
    ['super_admin', 'admin'].includes(String(authStore.user?.role || '').toLowerCase());

  if (shouldHardNavigate) {
    if (wasAlreadyThisTenant && routeSlug === targetSlug) {
      const refsOnTenantHub =
        selectedCategory.value === 'platform' && selectedItem.value === 'tenant-ws-home';
      if (refsOnTenantHub) return;
    }
    agencyStore.setCurrentAgency(org);
    selectedAgencyId.value = String(org.id);
    brandingStore.syncDocumentThemeFromSelectedAgency({ skipRouteSlugGuard: true });
    navigateToSettingsLocation({ org, category: 'platform', item: 'tenant-ws-home' });
    return;
  }

  agencyStore.setCurrentAgency(org);
  selectedAgencyId.value = String(org.id);
  const r = String(authStore.user?.role || '').toLowerCase();
  if (showTenantContextUi.value && (r === 'super_admin' || r === 'admin')) {
    const nextQuery = {
      ...route.query,
      agencyId: String(org.id),
      category: 'platform',
      item: 'tenant-ws-home'
    };
    if (!props.disableRouteSync) {
      router.replace({ query: nextQuery });
    }

    const refsOnTenantHub =
      selectedCategory.value === 'platform' && selectedItem.value === 'tenant-ws-home';

    // Second click same chip: don’t call selectItem again — its two-phase null reset races with this path
    // and can leave category/item null → empty pane + broken branding until refresh.
    if (wasAlreadyThisTenant && refsOnTenantHub) {
      return;
    }

    // Same tenant again but pane is empty (refs cleared mid-flight or desynced from route).
    if (wasAlreadyThisTenant && (!selectedCategory.value || !selectedItem.value)) {
      selectedCategory.value = 'platform';
      selectedItem.value = 'tenant-ws-home';
      expandedCategoryIds.value = new Set(['platform']);
      return;
    }

    nextTick(() => selectItem('platform', 'tenant-ws-home'));
    return;
  }
  syncAgencyIdToRoute();
  navigateToTenantWorkspaceAfterPick();
};

const enterPlatformToolsOnly = async ({ item = 'platform-ws-home' } = {}) => {
  if (!(await prepareSettingsNavigation())) return;
  const shouldHardNavigate =
    showTenantContextUi.value &&
    !props.disableRouteSync &&
    isSuperAdmin.value;
  if (shouldHardNavigate) {
    return navigateToSettingsLocation({ org: null, category: 'platform', item });
  }

  agencyStore.setPlatformMode();
  selectedAgencyId.value = '';
  const q = buildSettingsReplaceQuery('platform', item);
  if (!props.disableRouteSync && showTenantContextUi.value) {
    router.replace({ query: q });
  } else {
    syncAgencyIdToRoute();
  }
  // Avoid selectItem’s second replace racing with a stale route.query that still had agencyId.
  selectedCategory.value = null;
  selectedItem.value = null;
  nextTick(() => {
    selectedCategory.value = 'platform';
    selectedItem.value = item;
    expandedCategoryIds.value = new Set(['platform']);
  });
};

const applySelectedAgencyFromIdString = async (raw) => {
  const id = raw ? parseInt(String(raw), 10) : NaN;
  if (!Number.isFinite(id) || id < 1) {
    if (isSuperAdmin.value) agencyStore.setPlatformMode();
    return;
  }
  let agency =
    selectableAgencies.value.find((a) => a.id === id) ||
    (agencyStore.agencies || []).find((a) => a.id === id) ||
    (agencyStore.userAgencies || []).find((a) => a.id === id);
  if (agency) {
    agencyStore.setCurrentAgency(agency);
    return;
  }
  if (isSuperAdmin.value) {
    const hydrated = await agencyStore.hydrateAgencyById(id);
    if (hydrated) agencyStore.setCurrentAgency(hydrated);
  }
};

const handleAgencySelection = async () => {
  if (!(await prepareSettingsNavigation())) { selectedAgencyId.value = String(agencyStore.currentAgency?.id || ''); return; }
  await applySelectedAgencyFromIdString(selectedAgencyId.value);
  if (!props.disableRouteSync && showTenantContextUi.value && (isSuperAdmin.value || showTenantPickerShell.value)) {
    syncAgencyIdToRoute();
  }
};

/** Platform settings screens that are never scoped to a tenant — URL must not carry agencyId or the route watch will restore the tenant and break platform mode + branding. */
const PLATFORM_SOLO_ROUTE_ITEMS = new Set(['platform-ws-home', 'platform-settings', 'platform-billing', 'platform-feature-catalog', 'platform-feature-audit', 'platform-all-agencies', 'narriva-generators']);

const buildSettingsReplaceQuery = (categoryId, itemId, { agencyTab = null, settingField = null } = {}) => {
  const q = { ...route.query, category: categoryId, item: itemId };
  if (agencyStore.currentAgency?.id) delete q.scope;
  if (categoryId === 'platform' && PLATFORM_SOLO_ROUTE_ITEMS.has(itemId)) {
    delete q.agencyId;
    q.scope = 'platform';
  }
  // After choosing Platform chip, route.query can still contain agencyId for a tick — always strip while platform-only.
  if (isSuperAdmin.value && agencyStore.platformMode && !agencyStore.currentAgency?.id) {
    delete q.agencyId;
  }
  if (agencyTab) q.agencyTab = agencyTab;
  else delete q.agencyTab;
  if (settingField) q.settingField = settingField;
  else delete q.settingField;
  return q;
};

let selectionSequence=0;
const selectItem = async (categoryId, itemId, { agencyTab = null, settingField = null } = {}) => {
  const sequence=++selectionSequence;
  if (!(await prepareSettingsNavigation())) return;
  if(sequence!==selectionSequence)return;
  // Two-phase update: clear first, then set new selection on next tick.
  // Avoids Vue patch race (emitsOptions / __vnode errors when switching dynamic components).
  const prevCategory = selectedCategory.value;
  const prevItem = selectedItem.value;
  const prevTab = route.query.agencyTab || null;
  const nextTab = agencyTab || null;
  const sameSurface = prevCategory === categoryId && prevItem === itemId;
  if (sameSurface && itemId === 'business-details') {
    // Keep unsaved edits when search moves between fields in the same company.
    if (!props.disableRouteSync && showTenantContextUi.value) {
      await router.replace({ query: buildSettingsReplaceQuery(categoryId, itemId, { agencyTab: nextTab, settingField }) });
    }
    if (settingField) await settingsContentRef.value?.focusSetting?.(settingField);
    return;
  }
  if (sameSurface && String(prevTab || '') === String(nextTab || '')) return;

  selectedCategory.value = null;
  selectedItem.value = null;

  nextTick(() => {
    if(sequence!==selectionSequence)return;
    selectedCategory.value = categoryId;
    selectedItem.value = itemId;
    expandedCategoryIds.value = new Set([String(categoryId)]);
    if (!props.disableRouteSync && showTenantContextUi.value) {
      router.replace({
        query: buildSettingsReplaceQuery(categoryId, itemId, { agencyTab: nextTab, settingField })
      });
    }
  });
};
provide('selectBillingSettings',item=>selectItem('general',item));

const findCategoryIdForItem = (itemId) => {
  if (!itemId) return null;
  return allCategories.find((c) => c.items?.some((i) => i.id === itemId))?.id || null;
};

const trySetSelection = (categoryId, itemId, { deepLink = false } = {}) => {
  if (!categoryId || !itemId) return false;
  const cat = allCategories.find((c) => c.id === categoryId);
  const itemMeta = cat?.items?.find((i) => i.id === itemId);
  if (!itemMeta) return false;
  const hubIds = ['tenant-ws-home', 'tenant-ws-org-directory', 'tenant-ws-global-platform'];
  const hubOk =
    tenantSettingsCardHubActive.value && categoryId === 'platform' && hubIds.includes(itemId);
  const platformHubOk =
    platformSettingsCardHubActive.value &&
    categoryId === 'platform' &&
    (itemId === 'platform-ws-home' ||
      itemId === 'platform-billing' ||
      itemId === 'platform-feature-catalog' ||
      itemId === 'platform-feature-audit' ||
      itemId === 'platform-all-agencies' ||
      itemId === 'platform-settings' ||
      itemId === 'tenant-ws-global-platform');
  const navOk = roleFilteredCategories.value.some(
    (c) => c.id === categoryId && c.items.some((i) => i.id === itemId)
  );
  const deepLinkOk = deepLink && !!itemMeta;
  if (!hubOk && !navOk && !platformHubOk && !deepLinkOk) return false;
  selectionSequence++;
  selectedCategory.value = categoryId;
  selectedItem.value = itemId;
  expandedCategoryIds.value = new Set([String(categoryId)]);
  return true;
};

const resolveSelection = (categoryId, itemId, { deepLink = false } = {}) => {
  if (!itemId) return false;
  const destination = normalizeSettingsDestination({ category: categoryId, item: itemId, agencyTab: route.query.agencyTab });
  categoryId = destination.category;
  itemId = destination.item;
  const resolvedCategory = categoryId || findCategoryIdForItem(itemId);
  if (resolvedCategory && trySetSelection(resolvedCategory, itemId, { deepLink })) return true;
  return false;
};

const applyDefaultSelection = () => {
  if (selectedCategory.value && selectedItem.value) return;
  if (platformSettingsCardHubActive.value) {
    selectedCategory.value = 'platform';
    selectedItem.value = 'platform-ws-home';
    expandedCategoryIds.value = new Set(['platform']);
  } else if (tenantSettingsCardHubActive.value) {
    selectedCategory.value = 'platform';
    selectedItem.value = 'tenant-ws-home';
    expandedCategoryIds.value = new Set(['platform']);
  } else if (visibleCategories.value.length > 0) {
    const firstCategory = visibleCategories.value[0];
    if (firstCategory.items.length > 0) {
      selectedCategory.value = firstCategory.id;
      selectedItem.value = firstCategory.items[0].id;
      expandedCategoryIds.value = new Set([String(firstCategory.id)]);
    }
  }
};

const openTenantHubArea = async ({ category, item, agencyTab, settingField }) => {
  if (!(await prepareSettingsNavigation())) return;
  const id = agencyStore.currentAgency?.id;
  if (!id) return;
  const q = { ...route.query, category, item, agencyId: String(id) };
  if (agencyTab) q.agencyTab = agencyTab;
  else delete q.agencyTab;
  if (settingField) q.settingField = settingField;
  else delete q.settingField;
  if (!props.disableRouteSync && showTenantContextUi.value) {
    router.replace({ query: q });
  }
  selectItem(category, item, { agencyTab: agencyTab || null, settingField });
};

/** Platform hub navigation: no tenant in context — clear agencyId from the URL when jumping between areas. */
const openPlatformHubArea = async ({ category, item, agencyTab, settingField }) => {
  if (!(await prepareSettingsNavigation())) return;
  const q = { ...route.query, category, item };
  delete q.agencyId;
  if (agencyTab) q.agencyTab = agencyTab;
  else delete q.agencyTab;
  if (settingField) q.settingField = settingField;
  else delete q.settingField;
  if (!props.disableRouteSync && showTenantContextUi.value) {
    router.replace({ query: q });
  }
  selectItem(category, item, { agencyTab: agencyTab || null, settingField });
};

const closeModal = async () => {
  if (!(await prepareSettingsNavigation())) return;
  router.push('/admin');
};

const lockedAgencyLabel = computed(() => {
  const cur = agencyStore.currentAgency;
  if (cur?.name) return cur.name;
  return 'Locked';
});

const applyInitialAgencySelection = async () => {
  const raw = props.initialAgencyId;
  const id = raw !== null && raw !== undefined && raw !== '' ? parseInt(String(raw), 10) : NaN;
  if (Number.isNaN(id)) return;

  const inList = selectableAgencies.value.find((a) => Number(a?.id) === Number(id));
  if (inList) {
    agencyStore.setCurrentAgency(inList);
    return;
  }

  // Super admins can hydrate agencies by id even if not in-memory yet.
  if (isSuperAdmin.value) {
    const hydrated = await agencyStore.hydrateAgencyById(id);
    if (hydrated) agencyStore.setCurrentAgency(hydrated);
  }
};

// Best-effort deep link before async agency hydration — avoids landing on tenant hub first.
if (props.initialItemId) {
  resolveSelection(props.initialCategoryId, props.initialItemId, { deepLink: true });
} else if (!props.disableRouteSync && showTenantContextUi.value && route.query.item) {
  resolveSelection(route.query.category, route.query.item, { deepLink: true });
}

// Initialize from URL query parameters
onMounted(async () => {
  const userRole = authStore.user?.role;
  
  // Redirect CPAs and supervisors away from settings
  if (userRole === 'clinical_practice_assistant' || userRole === 'supervisor') {
    router.push('/admin');
    return;
  }

  document.addEventListener('click', onSettingsSearchDocClick);
  
  // Fetch platform branding to get settings icons
  await brandingStore.fetchPlatformBranding();

  // Load agency options for agency-scoped settings
  // - super_admin: all agencies
  // - admin: assigned agencies (auto-select if 1)
  if (isSuperAdmin.value) {
    await agencyStore.fetchAgencies();
  } else {
    await agencyStore.fetchUserAgencies();
    const list = selectableAgencies.value || [];
    if (!agencyStore.currentAgency && list.length === 1) {
      agencyStore.setCurrentAgency(list[0]);
    } else if (!agencyStore.currentAgency && list.length > 0) {
      agencyStore.setCurrentAgency(list[0]);
    }
  }

  await syncAgencyContextFromRouteSlug();

  // Optional deep-link agency selection (used by other pages/modals)
  if (!props.disableRouteSync && showTenantContextUi.value && !currentRouteSettingsSlug.value) {
    const agencyIdParam = route.query.agencyId;
    if (agencyIdParam) {
      const id = parseInt(String(agencyIdParam), 10);
      if (!Number.isNaN(id)) {
        const target =
          selectableAgencies.value.find((a) => Number(a?.id) === Number(id)) ||
          (agencyStore.agencies || []).find((a) => Number(a?.id) === Number(id)) ||
          (agencyStore.userAgencies || []).find((a) => Number(a?.id) === Number(id));
        if (target) {
          agencyStore.setCurrentAgency(target);
        } else if (isSuperAdmin.value) {
          const hydrated = await agencyStore.hydrateAgencyById(id);
          if (hydrated) agencyStore.setCurrentAgency(hydrated);
        }
      }
    }
  }

  // Optional initial agency selection (for embedded/portal contexts)
  await applyInitialAgencySelection();

  selectedAgencyId.value = agencyStore.currentAgency?.id ? String(agencyStore.currentAgency.id) : '';

  if (resolveSelection(props.initialCategoryId, props.initialItemId, { deepLink: true })) {
    // selection set
  } else if (!props.disableRouteSync && showTenantContextUi.value) {
    if (resolveSelection(route.query.category, route.query.item, { deepLink: true })) {
      // selection set
    }
  }

  applyDefaultSelection();

  if (
    isSuperAdmin.value &&
    agencyStore.currentAgency?.id &&
    selectedCategory.value === 'platform' &&
    selectedItem.value === 'platform-settings'
  ) {
    nextTick(() => selectItem('platform', 'tenant-ws-home'));
  }

  // Ensure icon IDs referenced by agency/platform can be resolved and preloaded.
  await trackPromise(prefetchSettingsSidebarIcons(), 'Loading…');
});

onUnmounted(() => {
  document.removeEventListener('click', onSettingsSearchDocClick);
});

watch(() => agencyStore.currentAgency, (a) => {
  selectedAgencyId.value = a?.id ? String(a.id) : '';
  // Prefetch in background only: awaiting + trackPromise here ran the global loader and image preloads
  // on every chip click, so rapid tenant switches felt stuck until the last slow prefetch finished.
  void prefetchSettingsSidebarIcons();
  const r = String(authStore.user?.role || '').toLowerCase();
  if (
    (r === 'super_admin' || r === 'admin') &&
    a?.id &&
    selectedCategory.value === 'platform' &&
    selectedItem.value === 'platform-settings'
  ) {
    nextTick(() => selectItem('platform', 'tenant-ws-home'));
  }
});

// Watch for route changes (for browser back/forward)
watch(() => route.query, (newQuery) => {
  if (props.disableRouteSync || !showTenantContextUi.value) return;

  // Stale agencyId + platform-only item would re-hydrate a tenant, clear platformMode, and break theme + branding.
  if (
    isSuperAdmin.value &&
    newQuery.category === 'platform' &&
    PLATFORM_SOLO_ROUTE_ITEMS.has(String(newQuery.item || '')) &&
    newQuery.agencyId
  ) {
    agencyStore.setPlatformMode();
    const q = { ...newQuery };
    delete q.agencyId;
    router.replace({ query: q });
    return;
  }

  if (
    tenantSettingsCardHubActive.value &&
    newQuery.category === 'platform' &&
    newQuery.item === 'platform-settings' &&
    newQuery.agencyId
  ) {
    router.replace({
      query: { ...newQuery, category: 'platform', item: 'tenant-ws-home' }
    });
    return;
  }
  if (newQuery.item) {
  if (
    platformSettingsCardHubActive.value &&
    newQuery.category === 'platform' &&
    TENANT_SETTINGS_ROUTE_ITEMS.has(String(newQuery.item || '')) &&
    !newQuery.agencyId &&
    !agencyStore.currentAgency?.id
  ) {
    const q = { ...newQuery, category: 'platform', item: 'platform-ws-home' };
    delete q.agencyId;
    router.replace({ query: q });
    return;
  }
    resolveSelection(newQuery.category, newQuery.item, { deepLink: true });
  }

  // Support deep-linking to an agency context
  if (newQuery.agencyId) {
    const id = parseInt(String(newQuery.agencyId), 10);
    if (!Number.isNaN(id) && Number(agencyStore.currentAgency?.id) !== id) {
      const target =
        selectableAgencies.value.find((a) => Number(a?.id) === Number(id)) ||
        (agencyStore.agencies || []).find((a) => Number(a?.id) === Number(id)) ||
        (agencyStore.userAgencies || []).find((a) => Number(a?.id) === Number(id));
      if (target) {
        agencyStore.setCurrentAgency(target);
      } else if (isSuperAdmin.value) {
        agencyStore.hydrateAgencyById(id).then((h) => {
          if (h) agencyStore.setCurrentAgency(h);
        });
      }
    }
  }
});

watch(
  () => [selectedCategory.value, selectedItem.value],
  ([cat, item]) => {
    if (cat !== 'platform' || item !== 'tenant-ws-global-platform') return;
    if (!isSuperAdmin.value) return;
    enterPlatformToolsOnly({ item: 'platform-settings' });
    nextTick(() => selectItem('platform', 'platform-settings'));
  }
);

watch(
  () => currentRouteSettingsSlug.value,
  () => {
    void syncAgencyContextFromRouteSlug();
  }
);

// Map settings item IDs to platform branding icon field names
const settingsIconMap = {
  'business-details': { idField: 'company_profile_icon_id', pathField: 'company_profile_icon_path' },
  'team-roles': { idField: 'team_roles_icon_id', pathField: 'team_roles_icon_path' },
  'billing': { idField: 'billing_icon_id', pathField: 'billing_icon_path' },
  'packages': { idField: 'packages_icon_id', pathField: 'packages_icon_path' },
  'checklist-items': { idField: 'checklist_items_icon_id', pathField: 'checklist_items_icon_path' },
  'checklist-items-agency': { idField: 'checklist_items_icon_id', pathField: 'checklist_items_icon_path' },
  'field-definitions': { idField: 'field_definitions_icon_id', pathField: 'field_definitions_icon_path' },
  'field-definitions-agency': { idField: 'field_definitions_icon_id', pathField: 'field_definitions_icon_path' },
  'branding-templates': { idField: 'branding_templates_icon_id', pathField: 'branding_templates_icon_path' },
  'assets': { idField: 'assets_icon_id', pathField: 'assets_icon_path' },
  'communications': { idField: 'communications_icon_id', pathField: 'communications_icon_path' },
  'integrations': { idField: 'integrations_icon_id', pathField: 'integrations_icon_path' },
  'platform-settings': { idField: 'platform_settings_icon_id', pathField: 'platform_settings_icon_path' },
  'platform-billing': { idField: 'billing_icon_id', pathField: 'billing_icon_path' },
  'archive': { idField: 'archive_icon_id', pathField: 'archive_icon_path' }
};

// Get icon URL for a settings item
const getSettingsIconUrl = (itemId) => {
  const meta = settingsIconMap[itemId];
  if (!meta) return null;

  // 1) Agency override (if present)
  const agency = agencyStore.currentAgency;
  const agencyIconId = agency && meta.idField ? agency[meta.idField] : null;
  if (agencyIconId) {
    const url = brandingStore.iconUrlById(agencyIconId);
    if (url) return url;
  }

  // 2) Platform default
  const platformBranding = brandingStore.platformBranding;
  if (!platformBranding) return null;

  const platformPath = meta.pathField ? platformBranding[meta.pathField] : null;
  if (platformPath) return toUploadsUrl(String(platformPath));

  const platformIconId = meta.idField ? platformBranding[meta.idField] : null;
  if (platformIconId) {
    const url = brandingStore.iconUrlById(platformIconId);
    if (url) return url;
  }

  return null;
};

/** Bumped on each prefetch start; stale async work exits early so rapid tenant switches don’t queue. */
let settingsSidebarPrefetchGeneration = 0;

const prefetchSettingsSidebarIcons = async () => {
  const gen = ++settingsSidebarPrefetchGeneration;
  const pb = brandingStore.platformBranding || null;
  const a = agencyStore.currentAgency || null;
  const ids = [];
  for (const meta of Object.values(settingsIconMap)) {
    if (!meta?.idField) continue;
    if (a?.[meta.idField]) ids.push(a[meta.idField]);
    if (pb?.[meta.idField]) ids.push(pb[meta.idField]);
  }
  await brandingStore.prefetchIconIds(ids);
  if (gen !== settingsSidebarPrefetchGeneration) return;

  // Preload the images for the visible sidebar entries so the page feels "done" when the loader disappears.
  const urls = [];
  const preloadCats =
    platformSettingsCardHubActive.value || tenantSettingsCardHubActive.value
      ? roleFilteredCategories.value
      : visibleCategories.value;
  for (const cat of preloadCats || []) {
    for (const item of cat.items || []) {
      const u = getSettingsIconUrl(item.id);
      if (u) urls.push(u);
    }
  }
  await preloadImages(urls, { concurrency: 6, timeoutMs: 8000 });
};
</script>

<style scoped>
.settings-modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  animation: fadeIn 0.2s ease;
}

.settings-embedded {
  position: relative;
  background: transparent;
  padding: 0;
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

.settings-modal {
  background: var(--bg-card);
  border-radius: 12px;
  width: 95%;
  max-width: 1400px;
  height: 90vh;
  max-height: 900px;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  animation: slideUp 0.3s ease;
}

.settings-modal-embedded {
  width: 100%;
  max-width: none;
  height: auto;
  max-height: none;
  border-radius: 0;
  box-shadow: none;
  animation: none;
}

.settings-modal-embedded .modal-body {
  height: auto;
  max-height: none;
}

@media (max-width: 1200px) {
  .settings-modal.settings-modal-embedded {
    width: 100%;
    max-width: none;
  }
}

@media (max-width: 992px) {
  .settings-modal.settings-modal-embedded {
    width: 100%;
    max-width: none;
    height: auto;
    max-height: none;
  }
}

@keyframes slideUp {
  from {
    transform: translateY(20px);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 24px 32px;
  border-bottom: 2px solid var(--border);
}

.modal-header h1 {
  margin: 0;
  color: var(--text-primary);
  font-size: 28px;
  font-weight: 700;
}

.btn-close {
  background: none;
  border: none;
  font-size: 32px;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 0;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  transition: all 0.2s;
}

.btn-close:hover {
  background: var(--bg-alt);
  color: var(--text-primary);
}

.modal-body {
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
}

.modal-body-with-tenant-shell {
  flex-direction: column;
}

.settings-search-bar {
  position: relative;
  flex-shrink: 0;
  padding: 12px 16px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--bg, #fff);
  z-index: 5;
}

.settings-search-input {
  width: 100%;
  max-width: 480px;
  box-sizing: border-box;
  padding: 9px 12px;
  border: 1px solid var(--border, #d1d5db);
  border-radius: 8px;
  font-size: 14px;
  background: var(--bg-primary, #fff);
  color: var(--text-primary, #111827);
}

.settings-search-input:focus {
  outline: none;
  border-color: var(--primary, #0f766e);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary, #0f766e) 18%, transparent);
}

.settings-search-dropdown {
  position: absolute;
  z-index: 40;
  top: calc(100% - 2px);
  left: 16px;
  right: 16px;
  max-width: 560px;
  max-height: min(420px, 55vh);
  overflow-y: auto;
  background: var(--bg-primary, #fff);
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 8px;
  box-shadow: 0 10px 28px rgba(15, 23, 42, 0.12);
}

.settings-search-option {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border: none;
  border-bottom: 1px solid var(--border, #f3f4f6);
  background: var(--bg-primary, #fff);
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.settings-search-option:last-child {
  border-bottom: none;
}

.settings-search-option:hover,
.settings-search-option.on {
  background: color-mix(in srgb, var(--primary, #0f766e) 8%, var(--bg-primary, #fff));
}

.settings-search-option-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.settings-search-option-label {
  font-weight: 600;
  font-size: 14px;
  color: var(--text-primary, #111827);
}

.settings-search-option-desc {
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.settings-search-option-cat {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--text-secondary, #6b7280);
  flex-shrink: 0;
  margin-top: 2px;
}

.settings-search-empty {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--text-secondary, #9ca3af);
}

.settings-sidebar-empty {
  margin: 12px 14px;
  font-size: 13px;
  color: var(--text-secondary, #9ca3af);
}

.settings-main-row {
  display: flex;
  flex: 1;
  overflow: hidden;
  min-height: 0;
}

.settings-main-row--solo-hub .settings-content {
  background: var(--bg-alt);
}

.settings-main-row--no-sidebar .settings-content {
  width: 100%;
  max-width: none;
}

.settings-tenant-entry-gate {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 28px 32px 40px;
  background: var(--bg-alt);
}

.tenant-entry-gate-header {
  max-width: 720px;
  margin-bottom: 24px;
}

.tenant-entry-title {
  margin: 0 0 8px 0;
  font-size: 24px;
  font-weight: 700;
  color: var(--text-primary);
}

.tenant-entry-subtitle {
  margin: 0 0 16px 0;
  font-size: 15px;
  line-height: 1.5;
  color: var(--text-secondary);
}

.tenant-logo-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 16px;
  max-width: 1100px;
}

.tenant-logo-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  padding: 16px 12px;
  border: 2px solid var(--tenant-chip-tint, var(--border));
  border-radius: 14px;
  background: var(--bg-card);
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s, transform 0.12s;
  font: inherit;
  color: inherit;
}

.tenant-logo-card:hover {
  border-color: var(--text-secondary);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.06);
}

.tenant-logo-card-active {
  border-color: var(--text-primary);
  box-shadow: 0 0 0 2px rgba(0, 0, 0, 0.06);
}

.tenant-logo-card-platform {
  background: linear-gradient(180deg, #fff 0%, var(--bg-alt) 100%);
}

.tenant-logo-wrap {
  width: 72px;
  height: 72px;
  border-radius: 14px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-alt);
  border: 1px solid var(--border);
  font-size: 28px;
}

.tenant-logo-wrap-sm {
  width: 48px;
  height: 48px;
  border-radius: 10px;
  font-size: 18px;
}

.tenant-logo-fallback {
  background: rgba(0, 0, 0, 0.06);
}

.tenant-logo-img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center;
  padding: 4px;
  box-sizing: border-box;
}

.tenant-logo-img-sm {
  width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: center;
  padding: 3px;
  box-sizing: border-box;
}

.tenant-logo-initials {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-secondary);
}

.tenant-logo-initials-sm {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-secondary);
}

.tenant-logo-initials-on-avatar {
  color: #fff;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
}

.tenant-logo-name {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.25;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.tenant-logo-slug {
  font-size: 11px;
  line-height: 1.2;
}

.settings-tenant-picker-shell {
  flex-shrink: 0;
  border-bottom: 2px solid var(--border);
  background: var(--bg-alt);
  padding: 14px 20px 16px;
}

.tenant-picker-shell-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  margin-bottom: 12px;
}

.tenant-picker-shell-title {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-secondary);
}

.tenant-picker-search {
  min-width: 160px;
  flex: 1 1 220px;
  max-width: 320px;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  font-size: 14px;
}

.tenant-picker-search-wide {
  max-width: none;
  width: 100%;
}

.tenant-picker-active-pill {
  font: inherit;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
  max-width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-card);
}

.tenant-picker-active-pill:hover { border-color: var(--link-color); }
.tenant-picker-active-pill:focus-visible { outline: 3px solid var(--link-color); outline-offset: 3px; }
.tenant-picker-action { margin-left: 10px; font-size: 12px; color: var(--text-secondary); }
.tenant-picker-chevron { flex-shrink: 0; transition: transform .15s ease; }
.tenant-picker-chevron.is-expanded { transform: rotate(180deg); }
.tenant-picker-choices { margin-top: 14px; }
.tenant-picker-search-label { display: block; font-size: 12px; font-weight: 600; margin-bottom: 6px; color: var(--text-secondary); }
.tenant-picker-choices .tenant-picker-search { width: min(100%, 360px); max-width: 360px; margin-bottom: 12px; background: var(--bg-card); color: var(--text-primary); }
@media (max-width: 600px) { .tenant-picker-active-pill { flex: 1 1 100%; } .tenant-picker-active-text { flex: 1; } .tenant-picker-action { margin-left: auto; } }
@media (prefers-reduced-motion: reduce) { .tenant-picker-chevron { transition: none; } }

.tenant-picker-active-logo {
  width: 36px;
  height: 36px;
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-alt);
  flex-shrink: 0;
}

.tenant-picker-active-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.tenant-picker-active-name {
  font-weight: 600;
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tenant-picker-active-meta {
  font-size: 12px;
}

.tenant-picker-hint {
  flex: 1 1 100%;
  margin: 0;
  font-size: 13px;
  line-height: 1.4;
}

.tenant-picker-hint.muted {
  color: var(--text-secondary);
}

.tenant-mode-toggle-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 10px 0 6px 0;
}

.tenant-mode-toggle-btn {
  flex: 1 1 160px;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--border);
  background: var(--bg-alt);
  font: inherit;
  font-weight: 600;
  font-size: 13px;
  cursor: pointer;
  text-align: center;
  color: var(--text-primary);
}

.tenant-mode-toggle-btn:hover:not(:disabled) {
  border-color: var(--accent, var(--primary));
}

.tenant-mode-toggle-btn--active {
  border-color: var(--primary);
  box-shadow: 0 0 0 1px var(--primary);
  background: var(--bg-card);
}

.tenant-mode-toggle-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.tenant-workspace-quick-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 10px;
  margin: 6px 0 12px 0;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border);
}

.tenant-quick-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 40px;
  padding: 8px 14px !important;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-card);
  color: var(--text-primary) !important;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.2;
  text-decoration: none !important;
}

.tenant-quick-link:hover,
.tenant-quick-link:focus-visible {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 12%, var(--bg-card) 88%);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary) 20%, var(--bg-card) 80%);
}

.tenant-chip-platform-icon,
.tenant-entry-platform-icon {
  width: 22px;
  height: 22px;
  object-fit: contain;
  display: block;
}

.tenant-logo-scroller {
  display: flex;
  flex-wrap: nowrap;
  gap: 12px;
  overflow-x: auto;
  padding-bottom: 4px;
  scroll-snap-type: x proximity;
  -webkit-overflow-scrolling: touch;
}

.tenant-logo-chip {
  flex: 0 0 auto;
  scroll-snap-align: start;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 88px;
  padding: 8px 6px;
  border: 2px solid var(--tenant-chip-tint, var(--border));
  border-radius: 12px;
  background: var(--bg-card);
  cursor: pointer;
  font: inherit;
  color: inherit;
  transition: border-color 0.15s, background 0.15s;
}

.tenant-logo-chip:hover {
  border-color: var(--text-secondary);
}

.tenant-logo-chip-active {
  border-color: var(--text-primary);
  background: var(--bg-card);
}

.tenant-chip-label {
  font-size: 11px;
  font-weight: 600;
  line-height: 1.2;
  text-align: center;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  max-width: 100%;
}

.muted {
  color: var(--text-secondary);
}

.settings-sidebar {
  width: 280px;
  border-right: 2px solid var(--border);
  overflow-y: auto;
  background: var(--bg-alt);
  padding: 24px 0;
}

.category-header {
  width: calc(100% - 48px);
  margin: 0 24px 12px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--bg-card);
  cursor: pointer;
  transition: background 0.15s, transform 0.15s;
  text-align: left;
}

.category-header:hover {
  background: var(--bg-card);
}

.category-header.open {
  background: var(--bg-card);
}

.category-header .category-label {
  padding: 0;
  margin: 0;
}

.category-caret {
  color: var(--text-secondary);
  font-size: 12px;
}

.category-section {
  margin-bottom: 32px;
}

.category-section:last-child {
  margin-bottom: 0;
}

.category-label {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--text-secondary);
  padding: 0 24px;
  margin: 0 0 12px 0;
}

/* Category labels are now rendered inside `.category-header` */
.category-section > .category-label {
  display: none;
}

.category-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.category-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 24px;
  background: none;
  border: none;
  text-align: left;
  cursor: pointer;
  transition: all 0.2s;
  color: var(--text-primary);
  font-size: 15px;
  font-weight: 500;
  width: 100%;
}

.category-item:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.05);
}

.category-item.active {
  background: var(--bg-card);
  color: var(--primary);
  font-weight: 600;
  border-right: 3px solid var(--primary);
}

.category-item:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.item-icon {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  flex-shrink: 0;
}

.item-icon .icon-image {
  width: 24px;
  height: 24px;
  max-width: 24px;
  max-height: 24px;
  object-fit: contain;
  display: block;
}

.item-icon .icon-emoji {
  font-size: 22px;
  line-height: 1;
}

.item-label {
  flex: 1;
}

.settings-content {
  flex: 1;
  overflow-y: auto;
  padding: 32px;
  background: var(--bg-card);
}

.settings-content--solo-hub {
  padding: 28px 32px 36px;
}

.tenant-hub-back-row {
  margin: -8px 0 16px 0;
}

.tenant-hub-back-btn {
  padding: 0;
  font-weight: 600;
}

.agency-context-bar {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 12px 14px;
  margin-bottom: 14px;
}

.agency-context-left {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-width: 520px;
}

.agency-context-label {
  font-weight: 700;
  color: var(--text-primary);
  font-size: 13px;
}

.agency-context-select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-card);
  font-size: 14px;
}

.agency-context-single {
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg-alt);
  font-weight: 700;
}

.agency-context-help {
  color: var(--text-secondary);
  font-size: 12px;
}

.component-wrapper {
  width: 100%;
}

.empty-state {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-secondary);
  font-size: 16px;
}

/* Responsive design for smaller windows */
@media (max-width: 1200px) {
  .settings-modal {
    width: 98%;
    max-width: 98%;
  }
  
  .settings-sidebar {
    width: 240px;
  }
  
  .settings-content {
    padding: 24px;
  }
}

@media (max-width: 992px) {
  .settings-modal {
    width: 95%;
    height: 85vh;
    max-height: 85vh;
  }
  
  .settings-sidebar {
    width: 200px;
  }
  
  .modal-header {
    padding: 20px 24px;
  }
  
  .modal-header h1 {
    font-size: 24px;
  }
  
  .settings-content {
    padding: 20px;
  }
  
  .category-item {
    padding: 10px 20px;
    font-size: 14px;
  }
  
  .item-icon {
    width: 26px;
    height: 26px;
  }
  
  .item-icon .icon-image {
    width: 22px;
    height: 22px;
  }
}

@media (max-width: 768px) {
  .settings-modal {
    width: 100%;
    height: 100vh;
    max-height: 100vh;
    border-radius: 0;
  }
  
  .settings-sidebar {
    width: 100%;
    border-right: none;
    border-bottom: 2px solid var(--border);
    max-height: 200px;
    overflow-y: auto;
    padding: 16px 0;
  }
  
  .modal-body {
    flex-direction: column;
  }
  
  .modal-header {
    padding: 16px 20px;
  }
  
  .modal-header h1 {
    font-size: 20px;
  }
  
  .category-label {
    padding: 0 16px;
    font-size: 10px;
  }
  
  .category-items {
    flex-direction: row;
    overflow-x: auto;
    padding: 0 12px;
    gap: 8px;
  }
  
  .category-item {
    min-width: 140px;
    white-space: nowrap;
    padding: 10px 16px;
    border-radius: 8px;
  }
  
  .category-item.active {
    border-right: none;
    border-bottom: 3px solid var(--primary);
  }
  
  .settings-content {
    padding: 16px;
    overflow-y: auto;
  }
  
  .item-icon {
    width: 24px;
    height: 24px;
  }
  
  .item-icon .icon-image {
    width: 20px;
    height: 20px;
  }
  
  .item-icon .icon-emoji {
    font-size: 20px;
  }
}

@media (max-width: 480px) {
  .category-item {
    min-width: 120px;
    padding: 8px 12px;
    font-size: 13px;
  }
  
  .item-label {
    font-size: 13px;
  }
}

/* Ensure modal is scrollable on small screens */
@media (max-height: 700px) {
  .settings-modal {
    height: 95vh;
    max-height: 95vh;
  }
  
  .settings-content {
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
}

/* Better scrolling for sidebar on medium screens */
@media (max-width: 992px) and (min-width: 769px) {
  .settings-sidebar {
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }
}
</style>
