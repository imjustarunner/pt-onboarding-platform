// Server-created, request-scoped authority. A role or request body cannot grant
// this capability, and automation never borrows a human application's identity.
const issued = new WeakSet();
export function officeAutomaticApprovalActor({ agencyIds, requestKey, providerId = null, preservePast = false, suppressNotices = false }) {
  const ids = [...new Set(agencyIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  if (!ids.length || !/^(booking|intake|legacy):[1-9]\d*$/.test(requestKey)) throw new Error('A scoped office request is required.');
  const actor = Object.freeze({ id: null, role: 'office_reservation_automation',
    automationIdentity: 'available-office-auto-approval', agencyIds: Object.freeze(ids), requestKey,
    providerId: Number(providerId) || null, preservePast, suppressNotices });
  issued.add(actor);
  return actor;
}
export const isOfficeAutomaticApproval = actor => !!actor && issued.has(actor);
export function officeAutomaticScope(actor) {
  if (!isOfficeAutomaticApproval(actor)) throw Object.assign(new Error('Invalid office automation authority.'), { status: 403 });
  return actor.agencyIds;
}
