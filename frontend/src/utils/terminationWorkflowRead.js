import api from '../services/api';

/** Retry only transient reads; never repeat a transition, signature or denied request. */
export async function readTerminationWorkflow({ clientId, agencyId, isCurrent = () => true }) {
  const config = { headers: { 'X-Agency-Id': String(agencyId) }, skipGlobalLoading: true };
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!isCurrent()) return null;
    try {
      const { data } = await api.get(`/clients/${clientId}/termination-workflow`, config);
      return isCurrent() ? data : null;
    } catch (error) {
      if (!isCurrent()) return null;
      const transient = [500, 502, 503, 504].includes(error.response?.status)
        || ['ECONNABORTED', 'ECONNRESET', 'ERR_NETWORK'].includes(error.code);
      if (attempt || !transient) throw error;
      await new Promise(resolve => setTimeout(resolve, 200));
    }
  }
}
