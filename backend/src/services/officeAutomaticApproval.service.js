import User from '../models/User.model.js';
import OfficeLocationAgency from '../models/OfficeLocationAgency.model.js';
import { officeAutomaticApprovalActor } from './officeAutomaticApprovalIdentity.js';
import { findOfficeApproval, officeApprovalContext } from './officeApprovalWorkflow.service.js';

const bookable = request => request.source === 'booking' && request.roomRequest && request.clientLinked;
export function createOfficeAutomaticApproval({ users = User, offices = OfficeLocationAgency,
  find = findOfficeApproval, review = officeApprovalContext,
  decide = async (req, res, next) => (await import('../controllers/officeApprovalWorkflow.controller.js')).decide(req, res, next)
} = {}) {
  return async function approve({ source, id, providerId, officeId = null, agencyId = null,
    preservePast = false, suppressNotices = false, dryRun = false, authorizedAgencyIds = null }) {
    let agencyIds = (await users.getAgencies(providerId)).map(row => Number(row.id));
    if (authorizedAgencyIds) agencyIds = agencyIds.filter(value => authorizedAgencyIds.map(Number).includes(value));
    if (agencyId) agencyIds = agencyIds.filter(value => value === Number(agencyId));
    if (officeId) {
      const shared = new Set((await offices.listAgenciesForOffice(officeId)).map(row => Number(row.id)));
      agencyIds = agencyIds.filter(value => shared.has(value));
    }
    const key = `${source}:${Number(id)}`;
    const actor = officeAutomaticApprovalActor({ agencyIds, requestKey: key, providerId, preservePast, suppressNotices });
    const request = await find(actor, key);
    if (!bookable(request)) return { approved: false, reason: 'Additional office-time requests use the existing approval process.' };
    const body = { action: 'approve', approverComment: 'Automatically approved: available office policy.' };
    if (request.roomRequest) {
      const context = await review(actor, key);
      const selected = context.rooms.find(room => room.available && Number(room.roomId) === Number(request.roomId))
        || context.rooms.find(room => room.available);
      if (!selected) return { approved: false, reason: context.rooms[0]?.reason || 'No room covers every requested date.' };
      // A calendar/client commitment is not a room conflict. Booking a room for
      // that same client visit must not require a second human approval.
      Object.assign(body, { roomId: selected.roomId, acknowledgeExistingReservations: true, acknowledgeAlternativeRoom: true });
    }
    if (dryRun) return { approved: false, eligible: true, roomId: body.roomId || request.roomId };
    let status = 200, result;
    await decide({ user: actor, params: { key }, body, query: {} }, {
      status(code) { status = code; return this; }, json(value) { result = value; return this; }
    }, error => { throw error; });
    if (status >= 400) return { approved: false, reason: result?.error?.message || 'Room approval could not finish.', status, result };
    return { approved: true, result };
  };
}
export const autoApproveOfficeRequest = createOfficeAutomaticApproval();

// Creation is already durable. Never report a retryable failed booking after it
// was saved; callers return the request ID and any conflict for safe recovery.
export async function settleOfficeRequest(input, pending) {
  const outcome = await autoApproveOfficeRequest(input).catch(error => ({ approved: false, reason: error.message }));
  if (outcome.approved) return { ...pending, status: 'APPROVED', autoApproved: true, approvalResult: outcome.result };
  return { ...pending, autoApproved: false, approvalConflict: outcome.reason, approvalResult: outcome.result || null };
}
