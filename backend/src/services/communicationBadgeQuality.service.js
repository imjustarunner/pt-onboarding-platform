import pool, { onTableWrite } from '../config/database.js';
import { countAgencyCommunicationQualityIssues } from './outboundEmailQuality.service.js';
import { createCommunicationQualityCountCache } from './communicationQualityCountCache.js';

const counts = createCommunicationQualityCountCache(agencyId => countAgencyCommunicationQualityIssues(agencyId, { pool }));
onTableWrite('user_communications', () => counts.clear());

// Only called after the controller has resolved the viewer's current agencies.
export async function countBadgeCommunicationQualityIssues(agencyIds) {
  let total = 0;
  for (const id of new Set(agencyIds.map(Number))) total += await counts.read(id);
  return total;
}
