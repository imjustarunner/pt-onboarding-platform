import mobileHiringRoutes from './mobileHiring.routes.js';
import {mobileLearningWorkspace} from '../services/mobile/learningWorkspace.service.js';
import {mobileChildcareWorkspace} from '../services/mobile/childcareWorkspace.service.js';
import mobileStaffToolsRoutes from './mobileStaffTools.routes.js';
import mobileExchangeRoutes from './mobileExchange.routes.js';
import {getMobileTools} from '../services/mobile/toolAccess.service.js';
import {getMobileDirectoryPerson} from '../controllers/mobileDirectory.controller.js';
import mobileSchedulingRoutes from './mobileScheduling.routes.js';
import {getMobileClients,getMobileDirectoryClientSummary} from '../controllers/mobileClients.controller.js';
import {getMobileWorkspaceCounts,postMobileSpam,postMobileKnownSender,getMobileInbox,getMobilePreferences,patchMobilePreferences,patchMobileArchive,getMobileChatContext,getMobileFile,patchMobileMessageState,postMobileViewed,getMobileMyWork,getMobileClientRecipients,postMobileClientContact,getMobileChannels,getMobileSmsLines,getMobileSmsRecipients,getMobileSubmissionStatus,postMobileSms} from '../controllers/mobileConversa.controller.js';
import { getQuickPresence, postQuickAway, postQuickPresenceClear } from '../controllers/quickViewPresence.controller.js';
import emailDraftRoutes from './emailDraft.routes.js';
import mobileClinicalRoutes from './mobileClinical.routes.js';
import {getMobileNoteReviewInsights} from '../controllers/clinicalNoteReviewInsights.controller.js';
import { getQuickDeliveryReceipt, getQuickConversation, patchQuickConversation, postQuickReply, postQuickCompose, getQuickAttachment, postQuickReaction, postQuickUndo } from '../controllers/quickViewMessaging.controller.js';
import express from 'express';
import quickViewSessionCommentsRoutes from './quickViewSessionComments.routes.js';
import quickViewFamilyNoticeRoutes from './quickViewFamilyNotice.routes.js';
import multer from 'multer';
import { getQuickMeetingLink } from '../controllers/quickViewMeeting.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { apiLimiter } from '../middleware/rateLimiter.middleware.js';
import {
  getMyQuickViewStatus,
  postRegenerateToken,
  postResetPasscode,
  postRevealToken,
  getTokenInfo,
  getDeliveryTokenInfo,
  postUnlock,
  postDeliveryUnlock,
  getTenantQuickViewInfo,
  postTenantUnlock,
  postHeartbeat,
  postExtendSession,
  postLogout,
  requireQuickViewSession,
  getQuickHome,
  getQuickTasks,
  getQuickDayCalendar,
  getQuickOfficeAvailability,
  getQuickContacts,
  postQuickContact,
  postQuickTask,
  postQuickTaskStatus,
  getQuickViewPwaManifest
} from '../controllers/quickView.controller.js';
import {
  qvListChatThreads,
  qvListChatChannels,
  qvOpenChannel,
  qvListThreadsInbox,
  qvListMentions,
  qvListFiles,
  qvListChatMessages,
  qvSendChatMessage,
  qvMarkChatRead,
  qvUploadChatAttachment, qvAddChatReaction, qvRemoveChatReaction,
  qvCreateDirectThread,qvCreateGroupThread,
  qvFocusMusicCatalog,
  qvFocusMusicStream,
  getQuickTaskCounts, getQuickTaskDetail,
  patchQuickTask,
  postQuickTaskComment,
  getQuickTaskLists,
  getQuickTaskProjects,
  getQuickProjectDetail,
  getQuickListTasks,
  getQuickDirectory,
  qvListNoteAidTools,
  qvExecuteNoteAid
} from '../controllers/quickViewSurfaces.controller.js';

const router = express.Router();
const chatUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: (_req, file, cb) => {
  const allowed = ['image/gif','image/png','image/jpeg','image/jpg','image/webp','video/mp4','video/webm','video/quicktime'];
  cb(allowed.includes(String(file.mimetype || '').toLowerCase()) ? null : Object.assign(new Error('Choose a supported photo or video'), { status: 400 }), allowed.includes(String(file.mimetype || '').toLowerCase()));
} });

// Authenticated: Account Info → Privacy credential management
router.get('/me/status', authenticate, getMyQuickViewStatus);
router.post('/me/regenerate-token', authenticate, postRegenerateToken);
router.post('/me/reset-passcode', authenticate, postResetPasscode);
router.post('/me/reveal-token', authenticate, postRevealToken);

// Public PWA manifest (absolute start_url for iOS Add to Home Screen)
router.get('/pwa-manifest', getQuickViewPwaManifest);

// Tenant home: PIN-only (no setup-link bind required)
router.get('/tenant', getTenantQuickViewInfo);
router.post('/tenant/unlock', postTenantUnlock);

// Public token landing + unlock
router.get('/t/:token', getTokenInfo);
router.post('/t/:token/unlock', postUnlock);
router.get('/d/:token', getDeliveryTokenInfo);
router.post('/d/:token/unlock', postDeliveryUnlock);

// Session
router.post('/session/heartbeat', postHeartbeat);
router.post('/session/extend', postExtendSession);
router.post('/session/logout', postLogout);

// Scoped Quick View data
router.use('/secure-session-comments', requireQuickViewSession, quickViewSessionCommentsRoutes);
router.use('/secure-family-sharing-notice', requireQuickViewSession, quickViewFamilyNoticeRoutes);
router.get('/presence', requireQuickViewSession, getQuickPresence);
router.post('/presence/away', requireQuickViewSession, postQuickAway);
router.post('/presence/clear', requireQuickViewSession, postQuickPresenceClear);
router.get('/home', requireQuickViewSession, getQuickHome);
router.use('/drafts', requireQuickViewSession, emailDraftRoutes);
router.get('/tasks', requireQuickViewSession, getQuickTasks);
router.post('/tasks', requireQuickViewSession, postQuickTask);
router.get('/task-counts', requireQuickViewSession, getQuickTaskCounts);
router.get('/tasks/:id', requireQuickViewSession, getQuickTaskDetail);
router.patch('/tasks/:id', requireQuickViewSession, patchQuickTask);
router.post('/tasks/:id/comments', requireQuickViewSession, postQuickTaskComment);
router.patch('/tasks/:id/status', requireQuickViewSession, postQuickTaskStatus);
router.get('/task-lists', requireQuickViewSession, getQuickTaskLists);
router.get('/task-lists/:id/tasks', requireQuickViewSession, getQuickListTasks);
router.get('/task-projects', requireQuickViewSession, getQuickTaskProjects);
router.get('/task-projects/:id', requireQuickViewSession, getQuickProjectDetail);
router.get('/calendar/day', requireQuickViewSession, getQuickDayCalendar);
router.get('/meetings/:type/:ref/link', requireQuickViewSession, getQuickMeetingLink);
router.get('/office', requireQuickViewSession, getQuickOfficeAvailability);
router.patch('/conversations/:id', requireQuickViewSession, patchQuickConversation);
router.get('/conversations/:id/messages/:messageId/delivery', requireQuickViewSession, getQuickDeliveryReceipt);
router.get('/conversations/:id', requireQuickViewSession, getQuickConversation);
router.post('/conversations/:id/reply', requireQuickViewSession, postQuickReply);
router.get('/conversations/:id/attachments/:attachmentId', requireQuickViewSession, getQuickAttachment);
router.post('/conversations/:id/messages/:messageId/reaction', requireQuickViewSession, postQuickReaction);
router.post('/conversations/:id/messages/:messageId/undo', requireQuickViewSession, postQuickUndo);
router.post('/compose', requireQuickViewSession, postQuickCompose);
router.get('/contacts', requireQuickViewSession, getQuickContacts);
router.post('/contacts', requireQuickViewSession, postQuickContact);
router.get('/directory', requireQuickViewSession, getQuickDirectory);

// Mobile-only surfaces require a primary device sign-in in addition to this scoped session.
router.get('/workspace-counts', requireQuickViewSession, getMobileWorkspaceCounts);
const learningOperation=operation=>(req,res,next)=>{req.mobileLearningOperation=operation;return mobileLearningWorkspace(req,res,next);};
router.get('/tutoring-workspace/context',requireQuickViewSession,learningOperation('context'));
router.get('/tutoring-workspace/profile',requireQuickViewSession,learningOperation('profile'));
router.put('/tutoring-workspace/profile',requireQuickViewSession,learningOperation('save'));
router.get('/tutoring-workspace/students',requireQuickViewSession,learningOperation('students'));
router.get('/tutoring-learning-os/clients/:clientId/overview',requireQuickViewSession,learningOperation('overview'));
const childcareOperation=operation=>(req,res,next)=>{req.mobileChildcareOperation=operation;return mobileChildcareWorkspace(req,res,next);};
router.get('/childcare/context',requireQuickViewSession,childcareOperation('context'));
router.get('/childcare/staff',requireQuickViewSession,childcareOperation('staff'));
router.get('/childcare/staff/:userId/rates',requireQuickViewSession,childcareOperation('rates'));
router.get('/childcare/shifts',requireQuickViewSession,childcareOperation('list'));
router.post('/childcare/shifts',requireQuickViewSession,childcareOperation('create'));
router.get('/childcare/shifts/:shiftId',requireQuickViewSession,childcareOperation('detail'));
router.patch('/childcare/shifts/:shiftId',requireQuickViewSession,childcareOperation('update'));
router.get('/childcare/shifts/:shiftId/pay-preview',requireQuickViewSession,childcareOperation('pay'));
for(const action of ['clock-in','clock-out','attendance'])router.post(`/childcare/shifts/:shiftId/${action}`,requireQuickViewSession,childcareOperation(action));
router.get('/my-work', requireQuickViewSession, getMobileMyWork);
router.get('/my-work/notes/:noteId/review-insights', requireQuickViewSession, apiLimiter, getMobileNoteReviewInsights);
router.use('/clinical',requireQuickViewSession,mobileClinicalRoutes);
router.get('/messages/channels',requireQuickViewSession,getMobileChannels);
router.get('/messages/hub/sms-lines',requireQuickViewSession,apiLimiter,getMobileSmsLines);
router.get('/messages/hub/sms-recipients',requireQuickViewSession,apiLimiter,getMobileSmsRecipients);
router.post('/messages/submission-status',requireQuickViewSession,apiLimiter,getMobileSubmissionStatus);
router.post('/messages/send',requireQuickViewSession,apiLimiter,postMobileSms);
router.get('/messages/clients',requireQuickViewSession,apiLimiter,getMobileClientRecipients);
router.post('/messages/clients/:clientId/contact/:action?',requireQuickViewSession,apiLimiter,postMobileClientContact);
router.post('/messages/email/:id/known-sender',requireQuickViewSession,apiLimiter,postMobileKnownSender);
router.get('/tools',requireQuickViewSession,apiLimiter,getMobileTools);
router.get('/directory/:personId',requireQuickViewSession,apiLimiter,getMobileDirectoryPerson);
router.use('/applicants',requireQuickViewSession,apiLimiter,mobileHiringRoutes);
router.use('/exchange',requireQuickViewSession,apiLimiter,mobileExchangeRoutes);
router.use('/staff-tools',requireQuickViewSession,apiLimiter,mobileStaffToolsRoutes);
router.post('/messages/email/:id/spam',requireQuickViewSession,apiLimiter,postMobileSpam);
router.use('/schedule',requireQuickViewSession,apiLimiter,mobileSchedulingRoutes);
router.get('/clients',requireQuickViewSession,apiLimiter,getMobileClients);
router.get('/clients/:clientId/summary',requireQuickViewSession,apiLimiter,getMobileDirectoryClientSummary);
router.get('/messages/inbox', requireQuickViewSession, getMobileInbox);
router.get('/messages/preferences', requireQuickViewSession, getMobilePreferences);
router.patch('/messages/preferences', requireQuickViewSession, patchMobilePreferences);
router.patch('/messages/:kind/:id/archive', requireQuickViewSession, patchMobileArchive);
router.patch('/messages/:kind/:id/state', requireQuickViewSession, patchMobileMessageState);
router.post('/messages/chat/:threadId/viewed', requireQuickViewSession, postMobileViewed);
router.get('/messages/chat/:threadId', requireQuickViewSession, getMobileChatContext);
router.get('/messages/files/:attachmentId', requireQuickViewSession, getMobileFile);

// Team chat surfaces (DMs, channels, threads, mentions, files)
router.get('/chat/threads', requireQuickViewSession, qvListChatThreads);
router.get('/chat/channels', requireQuickViewSession, qvListChatChannels);
router.post('/chat/channels/:threadId/open', requireQuickViewSession, qvOpenChannel);
router.post('/chat/group',requireQuickViewSession,qvCreateGroupThread);
router.post('/chat/direct', requireQuickViewSession, qvCreateDirectThread);
router.get('/chat/inbox/threads', requireQuickViewSession, qvListThreadsInbox);
router.get('/chat/inbox/mentions', requireQuickViewSession, qvListMentions);
router.get('/chat/inbox/files', requireQuickViewSession, qvListFiles);
router.get('/chat/threads/:threadId/messages', requireQuickViewSession, qvListChatMessages);
router.post('/chat/threads/:threadId/messages', requireQuickViewSession, qvSendChatMessage);
router.post('/chat/threads/:threadId/attachments', requireQuickViewSession, chatUpload.single('file'), qvUploadChatAttachment);
router.post('/chat/messages/:messageId/reactions', requireQuickViewSession, qvAddChatReaction);
router.delete('/chat/messages/:messageId/reactions/:code', requireQuickViewSession, qvRemoveChatReaction);
router.post('/chat/threads/:threadId/read', requireQuickViewSession, qvMarkChatRead);

// Focus music (session cookie works for <audio src>)
router.get('/focus-music/catalog', requireQuickViewSession, qvFocusMusicCatalog);
router.get('/focus-music/stream/:slug', requireQuickViewSession, qvFocusMusicStream);

// Documentation Hub (initials / free text only — no client attach)
router.get('/note-aid/tools', requireQuickViewSession, qvListNoteAidTools);
router.post('/note-aid/execute', requireQuickViewSession, qvExecuteNoteAid);

export default router;
