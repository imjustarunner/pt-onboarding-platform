import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import api from '../services/messagingApi';
import { createConversaReadLane } from '../utils/conversaReadLane';
import { useAuthStore } from '../store/auth';
import { useSessionLockStore } from '../store/sessionLock';

// Only counts and draft IDs; message content never enters browser storage.
export function useEmailWorkspace(agencyId, enabled = () => true) {
  const auth = useAuthStore(), lock = useSessionLockStore();
  const summary = ref(null);
  const available = computed(() => enabled() && agencyId.value && auth.user?.id && !lock.isLocked && !lock.warningActive);
  const summaryRead = createConversaReadLane();
  let timer, debounce;
  function refresh({ passive = false } = {}) {
    if (!available.value) return;
    const params = { agencyId: agencyId.value };
    return summaryRead.run(`${auth.user.id}:${params.agencyId}`, async signal => {
      try {
        const { data } = await api.get('/communications/drafts/summary', { params, signal });
        if (!signal.aborted) summary.value = data;
        return !signal.aborted;
      } catch { return false; }
    }, { recentMs: passive ? 15000 : 0 });
  }
  function changed(event) {
    if (event.type === 'message' && (event.origin !== window.location.origin || event.data?.type !== 'email-drafts-changed')) return;
    clearTimeout(debounce); debounce = setTimeout(() => refresh(), 750);
  }
  function visibleRefresh() { if (!document.hidden) void refresh({ passive: true }); }
  watch([agencyId, () => auth.user?.id, available], () => {
    summaryRead.cancel(); summary.value = null; void refresh();
  });
  onMounted(() => {
    void refresh(); timer = setInterval(visibleRefresh, 30000);
    window.addEventListener('email-workspace-changed', changed);
    window.addEventListener('message', changed);
    window.addEventListener('focus', visibleRefresh);
    window.addEventListener('online', visibleRefresh);
  });
  onUnmounted(() => {
    summaryRead.cancel(); clearInterval(timer); clearTimeout(debounce);
    window.removeEventListener('email-workspace-changed', changed);
    window.removeEventListener('message', changed);
    window.removeEventListener('focus', visibleRefresh);
    window.removeEventListener('online', visibleRefresh);
  });
  const draftByConversation = computed(() => {
    const drafts = {};
    for (const d of summary.value?.conversationDrafts || []) if (!drafts[d.conversation_id]) drafts[d.conversation_id] = d.id;
    return drafts;
  });
  return { summary, refresh, draftByConversation };
}
