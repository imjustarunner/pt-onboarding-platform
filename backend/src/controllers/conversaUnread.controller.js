import { conversaAgencyMemberships } from '../services/conversaAgencyReads.service.js';
import { withCurrentCommunicationAgency } from '../services/communicationCollectionAccess.service.js';
import { getAttentionSummary } from '../services/unifiedInbox.service.js';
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
