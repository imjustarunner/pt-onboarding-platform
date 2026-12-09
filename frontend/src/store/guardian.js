import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

const STORAGE_KEY = 'guardian_selected_child_id';

export const useGuardianStore = defineStore('guardian', () => {
  const raw = localStorage.getItem(STORAGE_KEY);
  const selectedChildId = ref(raw ? Number(raw) : null);

  function setSelectedChild(clientId) {
    const id = clientId ? Number(clientId) : null;
    selectedChildId.value = id;
    if (id) {
      localStorage.setItem(STORAGE_KEY, String(id));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }

  function clearSelectedChild() {
    setSelectedChild(null);
  }

  // Sync to storage whenever it changes (covers any direct assignments)
  watch(selectedChildId, (id) => {
    if (id) localStorage.setItem(STORAGE_KEY, String(id));
    else localStorage.removeItem(STORAGE_KEY);
  });

  let _loginOverviewCache = null;

  function seedLoginOverview(data, userId, sessionId) {
    if (!data || !userId) {
      _loginOverviewCache = null;
      return;
    }
    _loginOverviewCache = {
      userId: Number(userId),
      sessionId: sessionId ? String(sessionId) : null,
      fetchedAt: Date.now(),
      data
    };
  }

  function consumeLoginOverview(userId, sessionId, maxAgeMs = 15000) {
    const entry = _loginOverviewCache;
    _loginOverviewCache = null;
    if (!entry) return null;
    if (Number(entry.userId) !== Number(userId)) return null;
    if ((entry.sessionId || null) !== (sessionId ? String(sessionId) : null)) return null;
    if ((Date.now() - entry.fetchedAt) > maxAgeMs) return null;
    return entry.data;
  }

  function clearLoginOverview() {
    _loginOverviewCache = null;
  }

  return {
    selectedChildId,
    setSelectedChild,
    clearSelectedChild,
    seedLoginOverview,
    consumeLoginOverview,
    clearLoginOverview
  };
});
