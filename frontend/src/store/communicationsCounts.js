import {canPollWorkspace} from '../composables/useSessionPolling';
import { canAccessTicketDesk } from '../utils/ticketAccess.js';
import { defineStore } from 'pinia';
import { ref, computed, watch, onScopeDispose } from 'vue';
import api from '../services/api';
import { getStartupData, startupRequestScope } from '../services/startupRequests';
import { useAuthStore } from './auth';
import { useAgencyStore } from './agency';
import { completeUnreadSnapshot, unreadBadgePresentation } from '../utils/conversaUnreadSnapshot.js';
import { CONVERSA_READ_STATE_EVENT, conversaUnreadIdentity } from '../utils/conversaUnreadEvents.js';

/**
 * Store for Communications tab badge counts: unread messages, support attention, pending deliveries.
 * Used in top nav to show how many items need attention.
 */
export const useCommunicationsCountsStore = defineStore('communicationsCounts', () => {
  const pendingDeliveryCount = ref(0);
  const openTicketsCount = ref(0);
  const unreadCount = ref(0);
  // Read-only outside this store: a folder, tenant or open Hub cannot replace
  // the global total with its own list count.
  const unreadMessagesCount = computed(() => unreadCount.value);
  const unreadByChannel = ref({});
  const unreadCountStatus = ref('loading');
  const unreadCountKnown = ref(false);
  const unreadObservedAt = ref(null);
  const unreadBadge = computed(() => unreadBadgePresentation({ count: unreadCount.value,
    status: unreadCountStatus.value, known: unreadCountKnown.value }));
  const supportAttentionCount = ref(0);
  const qualityIssuesCount = ref(0);

  const totalAttentionCount = computed(
    () =>
      Number(unreadMessagesCount.value || 0) +
      Number(supportAttentionCount.value || 0) +
      Number(qualityIssuesCount.value || 0) +
      Number(pendingDeliveryCount.value || 0)
  );

  const pendingCounts = new Map();
  let activeContext = null;
  let unreadContext = null;
  let unreadGeneration = 0;
  let pendingUnread = null;
  const unreadContextKey = () => {
    const user = useAuthStore().user;
    // Organization selection affects auxiliary work counters, not the global
    // personal unread identity. Session/demo credentials remain part of it.
    return JSON.stringify({ actorId: user?.id ?? null, role: user?.role ?? null,
      scopedAgencyId: user?.scopedAgencyId ?? null,
      demo: user?.demoMode === true, requestIdentity: conversaUnreadIdentity() });
  };
  const resetUnread = (status = 'loading') => {
    unreadGeneration++;
    unreadCount.value = 0;
    unreadByChannel.value = {};
    unreadCountKnown.value = false;
    unreadCountStatus.value = status;
    unreadObservedAt.value = null;
  };
  const fetchUnread = ({ fresh = false } = {}) => {
    if (!canPollWorkspace()) return Promise.resolve(false);
    const key = unreadContextKey();
    if (key !== unreadContext) { resetUnread(); unreadContext = key; }
    const user = useAuthStore().user;
    if (!user?.id || ['client_guardian', 'client', 'school_staff'].includes(String(user.role || '').toLowerCase())) {
      resetUnread('unavailable');
      return Promise.resolve(false);
    }
    if (pendingUnread?.key === key && !fresh) return pendingUnread.promise;
    const generation = ++unreadGeneration;
    const current = () => generation === unreadGeneration && key === unreadContextKey();
    const entry = { key, promise: null };
    entry.promise = api.get('/communications/unread-summary', {
      timeout: 30000, skipGlobalLoading: true, skipAuthRedirect: true
    }).then(({ data }) => {
      if (!current()) return false;
      const snapshot = completeUnreadSnapshot(data);
      if (!snapshot) {
        unreadCountStatus.value = unreadCountKnown.value ? 'stale' : 'unavailable';
        return false;
      }
      unreadCount.value = snapshot.unread;
      unreadByChannel.value = snapshot.unreadByChannel;
      unreadObservedAt.value = snapshot.observedAt;
      unreadCountKnown.value = true;
      unreadCountStatus.value = 'complete';
      return true;
    }).catch(error => {
      if (!current()) return false;
      if ([401, 403].includes(Number(error?.response?.status))) resetUnread('unavailable');
      else unreadCountStatus.value = unreadCountKnown.value ? 'stale' : 'unavailable';
      return false;
    }).finally(() => { if (pendingUnread === entry) pendingUnread = null; });
    pendingUnread = entry;
    return entry.promise;
  };
  // Read receipts from the Hub, Workspace, ticket desk and embedded readers
  // all refresh this authority. A short debounce collapses visible-message
  // batches, and a fresh generation cannot be overwritten by a pre-read scan.
  let readRefreshTimer = null;
  const refreshAfterRead = () => {
    if (readRefreshTimer != null) return;
    readRefreshTimer = setTimeout(() => {
      readRefreshTimer = null;
      void fetchUnread({ fresh: true });
    }, 200);
  };
  if (typeof window !== 'undefined') window.addEventListener(CONVERSA_READ_STATE_EVENT, refreshAfterRead);
  watch(unreadContextKey, key => {
    if (key === unreadContext) return;
    resetUnread(useAuthStore().user?.id ? 'loading' : 'unavailable');
    unreadContext = key;
    if (useAuthStore().user?.id) refreshAfterRead();
  }, { flush: 'sync' });
  onScopeDispose(() => {
    if (typeof window !== 'undefined') window.removeEventListener(CONVERSA_READ_STATE_EVENT, refreshAfterRead);
    if (readRefreshTimer != null) clearTimeout(readRefreshTimer);
    unreadGeneration++;
  });
  const contextKey = () => {
    const user = useAuthStore().user;
    return JSON.stringify([user?.id, user?.role, useAgencyStore().currentAgency?.id, startupRequestScope()]);
  };
  const clearCounts = () => {
    pendingDeliveryCount.value = 0;
    openTicketsCount.value = 0;
    supportAttentionCount.value = 0;
    qualityIssuesCount.value = 0;
  };

  const loadCounts = async (requestContext) => {
    try {
      const authStore = useAuthStore();
      const agencyStore = useAgencyStore();
      const role = String(authStore.user?.role || '').toLowerCase();
      // Match the summary endpoint's narrower role check; staff ticket access
      // alone does not authorize an organization-wide communications summary.
      const canFetchCenterSummary = ['admin', 'support', 'super_admin'].includes(role);
      // Match GET /support-tickets/count authorization (avoid 403 noise for providers, etc.).
      const canFetchOpenTicketCount = role === 'school_staff' || canAccessTicketDesk(authStore.user, agencyStore.currentAgency?.id);
      
      const agencyId = agencyStore.currentAgency?.id;
      const params = agencyId ? { agencyId, navigation: '1' } : { navigation: '1' };
      // Backend pending-count is admin/support/staff/super_admin only — skip for providers etc.
      const canFetchPendingDelivery =
        role === 'admin' ||
        role === 'super_admin' ||
        role === 'support' ||
        role === 'staff';

      if (!canFetchOpenTicketCount) {
        openTicketsCount.value = 0;
        supportAttentionCount.value = 0;
      }
      if (!canFetchPendingDelivery) {
        pendingDeliveryCount.value = 0;
        qualityIssuesCount.value = 0;
      }

      let [pendingRes, centerRes, , ticketsRes] = await Promise.allSettled([
        canFetchPendingDelivery && !canFetchCenterSummary
          ? api.get('/communications/pending-count', { timeout: 30000, skipGlobalLoading: true, skipAuthRedirect: true })
          : Promise.resolve({ data: { count: 0 } }),
        canFetchCenterSummary
          ? getStartupData('/communications/center-summary', { params, skipGlobalLoading: true, skipAuthRedirect: true })
          : Promise.resolve({ data: {} }),
        fetchUnread(),
        canFetchOpenTicketCount
          ? api.get('/support-tickets/count', { params: { status: 'open' }, timeout: 30000, skipGlobalLoading: true, skipAuthRedirect: true })
          : Promise.resolve({ data: {} })
      ]);

      // The center summary already includes delivery and quality counts. Only
      // run the separate scan as a fallback when that shared request fails.
      if (contextKey() !== requestContext) return;
      if (canFetchPendingDelivery && centerRes.status === 'rejected') {
        [pendingRes] = await Promise.allSettled([
          api.get('/communications/pending-count', { timeout: 30000, skipGlobalLoading: true, skipAuthRedirect: true })
        ]);
      }
      if (contextKey() !== requestContext) return;

      if (pendingRes.status === 'fulfilled' && pendingRes.value?.data) {
        pendingDeliveryCount.value = Number(pendingRes.value.data.count || 0);
        if (pendingRes.value.data.qualityIssuesCount != null) {
          qualityIssuesCount.value = Number(pendingRes.value.data.qualityIssuesCount || 0);
        }
      }

      if (centerRes.status === 'fulfilled' && centerRes.value?.data) {
        const data = centerRes.value.data;
        const openTotal = Number(data.tickets?.open || 0) + Number(data.tickets?.in_progress || 0);
        // Match Communications Center Support Hub + Automation attention
        supportAttentionCount.value = openTotal;
        if (data.engagement?.qualityIssuesCount != null) {
          qualityIssuesCount.value = Number(data.engagement.qualityIssuesCount || 0);
        }
        if (data.engagement?.pendingCount != null) {
          pendingDeliveryCount.value = Number(data.engagement.pendingCount || 0);
        }
      }

      if (
        canFetchOpenTicketCount &&
        ticketsRes.status === 'fulfilled' &&
        ticketsRes.value?.data?.count != null
      ) {
        // We keep the original standalone count for those who just use the Tickets tab
        openTicketsCount.value = Number(ticketsRes.value.data.count);
      }

    } catch (e) {
      // Silently ignore - counts are best-effort for badge display
    }
  };

  const fetchCounts = () => {
  if (!canPollWorkspace()) return;
    const key = contextKey();
    if (key !== activeContext) {
      clearCounts();
      activeContext = key;
    }
    if (!useAuthStore().user?.id) { resetUnread('unavailable'); return Promise.resolve(); }
    if (pendingCounts.has(key)) return pendingCounts.get(key);
    const request = loadCounts(key).finally(() => {
      if (pendingCounts.get(key) === request) pendingCounts.delete(key);
    });
    pendingCounts.set(key, request);
    return request;
  };

  return {
    pendingDeliveryCount,
    openTicketsCount,
    unreadMessagesCount,
    unreadByChannel,
    unreadCountStatus,
    unreadCountKnown,
    unreadObservedAt,
    unreadBadge,
    fetchUnread,
    supportAttentionCount,
    qualityIssuesCount,
    totalAttentionCount,
    fetchCounts
  };
});
