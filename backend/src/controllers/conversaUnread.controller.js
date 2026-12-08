import { conversaAgencyMemberships } from '../services/conversaAgencyReads.service.js';
import { withCurrentCommunicationAgency } from '../services/communicationCollectionAccess.service.js';
import { resolveCommunicationResourcePrincipalsBatch } from '../services/communicationResourcePrincipal.service.js';
import { getAttentionSummary, getAttentionSummaryBatch } from '../services/unifiedInbox.service.js';
import { countHubChatUnreadThreads } from '../services/messagesHub.service.js';
import { isPersonalMailboxEligibleRole } from '../services/personalMailbox.service.js';
import { createConversaUnreadSnapshot } from '../services/conversaUnreadSnapshot.js';

const denied = () => Object.assign(new Error('Communications inbox access required.'), { status: 403 });
const readSnapshot = createConversaUnreadSnapshot({
  listOrganizations: async (user, previewAgencyId) => [...await conversaAgencyMemberships(user.id, previewAgencyId)],
  readEmail: (user, agencyId, includeGlobal, previewAgencyId) => withCurrentCommunicationAgency(user, agencyId, async principal => {
    if (!isPersonalMailboxEligibleRole(principal.role)) throw denied();
    const summary = await getAttentionSummary({
      agencyId, userId: principal.id, viewer: principal, scopeToUserId: principal.id,
      unreadOnly: true, includeResponseTime: false, hideSupportReminderSms: true, includeGlobal
    });
    return summary.unreadByChannel;
  }, { previewAgencyId }),
  readEmailBatch: async (user, agencyIds, includeGlobal, previewAgencyId) => {
    const uid = Number(user?.id);
    if (!Number.isSafeInteger(uid) || uid < 1) throw denied();
    const scopedIds = (agencyIds || [])
      .map(Number)
      .filter(aid => Number.isSafeInteger(aid) && aid > 0 && (previewAgencyId == null || Number(previewAgencyId) === aid));
    if (!scopedIds.length) return {};
    const { resolved, rawAccessByAgency } = await resolveCommunicationResourcePrincipalsBatch(user, scopedIds);
    const authorizedIds = [];
    const viewerByAgency = new Map();
    for (const aid of scopedIds) {
      const entry = resolved.get(aid);
      if (!entry) continue;
      if (Number(entry.principal?.id) !== uid || Number(entry.principal?.scopedAgencyId) !== aid) continue;
      if (!isPersonalMailboxEligibleRole(entry.principal.role)) continue;
      authorizedIds.push(aid);
      viewerByAgency.set(aid, entry.principal);
    }
    if (!authorizedIds.length) return {};
    const summary = await getAttentionSummaryBatch({
      agencyIds: authorizedIds,
      userId: uid,
      viewerByAgency,
      accessByAgency: rawAccessByAgency,
      scopeToUserId: uid,
      hideSupportReminderSms: true,
      includeGlobal: previewAgencyId == null && includeGlobal
    });
    return summary.unreadByChannel;
  },
  readChat: (user, previewAgencyId) => countHubChatUnreadThreads({
    userId: user.id, byChannel: true,
    ...(previewAgencyId == null ? {} : { agencyId: previewAgencyId, strictAgencyId: previewAgencyId, includeGlobal: false })
  })
});

export async function getConversaUnreadSummary(req, res, next) {
  try {
    if (!isPersonalMailboxEligibleRole(req.user?.role)) throw denied();
    // Current resource authorization is reapplied by each reader. Query strings
    // cannot widen a preview session or choose another actor's badge.
    const demoAgencyId = req.user?.demoMode === true ? Number(req.user.agencyId) : null;
    if (req.user?.demoMode === true && (!Number.isSafeInteger(demoAgencyId) || demoAgencyId < 1)) throw denied();
    const snapshot = await readSnapshot({ user: req.user,
      previewAgencyId: req.auricwellPreview?.agencyId ?? demoAgencyId });
    if (!res.destroyed) res.set('Cache-Control', 'private, no-store').json(snapshot);
  } catch (error) { next(error); }
}
