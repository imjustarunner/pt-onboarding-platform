import { accessEnabled } from './agencyAccessPolicy.js';

// A saved access-only profile can remain after its last usable permission is
// disabled. Existence alone must not authorize communication resources.
export function hasUsableCommunicationAgencyGrant(access) {
  return !!access
    && !(access.financialAccessOnly && !accessEnabled(access.permissions?.has_billing_access))
    && !(access.legacyAccessOnly && !Object.values(access.permissions || {}).some(accessEnabled));
}
