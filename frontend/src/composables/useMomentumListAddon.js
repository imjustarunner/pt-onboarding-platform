/**
 * Composable for Momentum List add-on feature gating.
 * Fetches agency billing addons and returns whether Momentum List is enabled.
 */
import { ref, watch, nextTick } from 'vue';
import api from '../services/api';

const cache = new Map();

export function useMomentumListAddon(agencyIdRef) {
  const momentumListEnabled = ref(false);
  const loading = ref(false);

  let generation = 0;
  const fetchAddons = async () => {
    const run = ++generation;
    loading.value = false;
    const id = typeof agencyIdRef === 'function' ? agencyIdRef() : (agencyIdRef?.value ?? agencyIdRef);
    const agencyId = Number(id);
    if (!agencyId || !Number.isInteger(agencyId)) {
      momentumListEnabled.value = false;
      return;
    }
    if (cache.has(agencyId)) {
      momentumListEnabled.value = cache.get(agencyId);
      return;
    }
    momentumListEnabled.value = false;
    loading.value = true;
    try {
      const res = await api.get(`/billing/${agencyId}/addons`, { skipGlobalLoading: true });
      if (run !== generation) return;
      const enabled = Boolean(res.data?.momentumList);
      cache.set(agencyId, enabled);
      momentumListEnabled.value = enabled;
    } catch {
      if (run === generation) momentumListEnabled.value = false;
    } finally {
      if (run === generation) loading.value = false;
    }
  };

  if (agencyIdRef != null) {
    // Use flush: 'post' to avoid "Cannot access before initialization" when switching
    // agencies: the immediate callback runs after the component is fully set up.
    watch(agencyIdRef, fetchAddons, { immediate: true, flush: 'post' });
  } else {
    nextTick(() => fetchAddons());
  }

  return { momentumListEnabled, loading, refetch: fetchAddons };
}
