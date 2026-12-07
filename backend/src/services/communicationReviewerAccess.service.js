import { resolveCommunicationResourcePrincipal } from './communicationResourcePrincipal.service.js';
import { isCommunicationReviewerRole } from '../utils/communicationReviewerPolicy.js';

export async function resolveCommunicationReviewer(user, agencyId, options = {}) {
  const aid = Number(agencyId);
  if (!Number.isSafeInteger(aid) || aid < 1) throw Object.assign(new Error('Invalid agency.'), { status: 400 });
  const resolved = await resolveCommunicationResourcePrincipal(user, aid, options);
  if (!isCommunicationReviewerRole(resolved.principal.role)) {
    throw Object.assign(new Error('Communication review requires support access in this agency.'), { status: 403 });
  }
  return resolved;
}
