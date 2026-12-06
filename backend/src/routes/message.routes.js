import express from 'express';
import { readSubmissionStatus } from '../controllers/conversaSubmissionStatus.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { 
  deleteMessageLog, 
  deleteThread, 
  forwardToSupport, 
  getMyNumbers, 
  getRecentMessages, 
  getThread, 
  getThreads, 
  sendMessage, 
  uploadSmsMedia,
  getSmartReplies,
  getRtcToken,
  getCareThread,
  updateCareThread
} from '../controllers/message.controller.js';
import { getMessagesDashboardSummary } from '../controllers/messagesDashboard.controller.js';
import {
  searchMessagesHubPeople,
  getMessagesHubPerson,
  getMessagesHubTimeline,
  getMessagesHubPersonFiles,
  getMessagesHubPersonActivity,
  postMessagesHubSend,
  postMessagesHubPreviewSchedule,
  postMessagesHubEnsureThread,
  getMessagesHubAliases,
  getMessagesHubSendAgencies,
  getMessagesHubSignaturePreview,
  postMessagesHubReact,
  getMessagesHubStartDirectory,
  getMessagesHubContacts,
  getMessagesHubExternalLookup,
  postMessagesHubExternalContact,
  postMessagesHubPortalInvite,
  getMessagesHubSmartReply,
  getMessagesHubQueued,
  getMessagesHubUnread,
  getMessagesHubInbox,
  postMessagesHubMarkUnread,
  postMessagesHubQueuedUndo
} from '../controllers/messagesHub.controller.js';

const router = express.Router();

router.use(authenticate);
router.post('/submission-status', readSubmissionStatus);

// Employee Messages Dashboard summary (personal unread / priority)
router.get('/dashboard-summary', getMessagesDashboardSummary);

// People-first Messaging Hub
router.get('/hub/people', searchMessagesHubPeople);
router.get('/hub/start-directory', getMessagesHubStartDirectory);
router.get('/hub/sms-lines', async (req, res, next) => {
  try {
    const { listClinicalSmsLines } = await import('../services/clinicalSmsDirectory.service.js');
    res.set('Cache-Control', 'private, no-store');
    res.json({ lines: await listClinicalSmsLines(req.user.id) });
  } catch (error) { next(error); }
});
router.get('/hub/sms-recipients', async (req, res, next) => {
  try {
    const { findConfirmedSmsRecipients, browseConfirmedSmsRecipients } = await import('../services/clinicalSmsDirectory.service.js');
    res.set('Cache-Control', 'private, no-store');
    if (req.query.browse === '1') {
      return res.json(await browseConfirmedSmsRecipients({
        userId: req.user.id, agencyId: Number(req.query.agencyId), numberId: Number(req.query.numberId),
        query: req.query.q, cursor: req.query.cursor
      }));
    }
    res.json({ recipients: await findConfirmedSmsRecipients({
      userId: req.user.id, agencyId: Number(req.query.agencyId), numberId: Number(req.query.numberId), query: req.query.q
    }) });
  } catch (error) { next(error); }
});
router.get('/hub/contacts', getMessagesHubContacts);
router.get('/hub/external-lookup', getMessagesHubExternalLookup);
router.post('/hub/external-contact', postMessagesHubExternalContact);
router.post('/hub/portal-invite', postMessagesHubPortalInvite);
router.get('/hub/smart-reply', getMessagesHubSmartReply);
router.get('/hub/queued', getMessagesHubQueued);
router.get('/hub/unread', getMessagesHubUnread);
router.get('/hub/inbox', getMessagesHubInbox);
router.post('/hub/people/:personKey/unread', postMessagesHubMarkUnread);
router.post('/hub/queued/:id/undo', postMessagesHubQueuedUndo);
router.get('/hub/people/:personKey/timeline', getMessagesHubTimeline);
router.get('/hub/people/:personKey/files', getMessagesHubPersonFiles);
router.get('/hub/people/:personKey/activity', getMessagesHubPersonActivity);
router.get('/hub/people/:personKey', getMessagesHubPerson);
router.get('/hub/aliases', getMessagesHubAliases);
router.get('/hub/send-agencies', getMessagesHubSendAgencies);
router.get('/hub/signature-preview', getMessagesHubSignaturePreview);
router.post('/hub/preview-schedule', postMessagesHubPreviewSchedule);
router.post('/hub/send', postMessagesHubSend);
router.post('/hub/ensure-thread', postMessagesHubEnsureThread);
router.post('/hub/react', postMessagesHubReact);

// Grouped conversation threads (one row per client, last message + unread count)
router.get('/threads', getThreads);

// Clinical SMS care ownership / support observe|claim
router.get('/care-thread', getCareThread);
router.patch('/care-thread', updateCareThread);

// Numbers assigned to the authenticated user (for compose picker)
router.get('/my-numbers', getMyNumbers);

// Recent texts (scoped to authenticated user)
router.get('/recent', getRecentMessages);

// Thread for a specific (user, client)
router.get('/thread/:userId/:clientId', getThread);

// Upload MMS media (returns a signed storage URL)
router.post('/upload-media', uploadSmsMedia);

// Send outbound message (masked) via Vonage
router.post('/send', sendMessage);

// Manual forward thread to support
router.post('/forward-to-support', forwardToSupport);

// AI smart replies
router.get('/smart-replies', getSmartReplies);

// RTC token for typing indicators / real-time chat
router.get('/rtc-token', getRtcToken);

// Permanently delete an entire thread (all logs for this user+client)
router.delete('/thread/:clientId', deleteThread);

// Permanently delete a single message log (owned by user)
router.delete('/log/:id', deleteMessageLog);

export default router;

