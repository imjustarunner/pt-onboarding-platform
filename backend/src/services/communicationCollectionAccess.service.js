import { resolveCommunicationResourcePrincipal } from './communicationResourcePrincipal.service.js';
import { runWithAgencyAccess } from '../utils/agencyAccessContext.js';
import { createCurrentCommunicationReader } from './communicationCollectionAccessPolicy.js';

export const withCurrentCommunicationAgency = createCurrentCommunicationReader({
  resolvePrincipal: resolveCommunicationResourcePrincipal, runWithAccess: runWithAgencyAccess
});
