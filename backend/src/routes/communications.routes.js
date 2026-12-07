import { getUnifiedEmailWork, postUnifiedEmailWork, postUnifiedEmailReview } from '../controllers/unifiedInbox.controller.js';
import { changeSharedInboxTicketArchive } from '../services/sharedInboxTicketArchive.service.js';
import { getConversaUnreadSummary } from '../controllers/conversaUnread.controller.js';
import {guardianContactContext,emailFilingOptions} from '../services/guardianContactContext.service.js';
import { guardianCommunications } from '../services/guardianCommunications.service.js';
import clinicalMessagingBridge from './clinicalMessagingBridge.routes.js';
import { getEmailDeliveryReceipt } from '../services/emailDeliveryReceipt.service.js';
import {getCallBilling,listCallBilling,putCallBilling} from '../controllers/callBillingReview.controller.js';
import {conversationFilingChoices,fileExistingConversation} from '../services/clientConversationRecord.service.js';
import { reactToHubMessage } from '../services/hubMessageReactions.service.js';
import emailDraftRoutes from './emailDraft.routes.js';
import { conversationAccessMiddleware, resolveInboundSmsNotification } from '../services/communicationAccess.service.js';
import { downloadCommunicationAttachment } from '../services/communicationAttachments.service.js';
import express from 'express';
import * as qaRecipientEmail from '../controllers/qaRecipientEmail.controller.js';
import CommunicationConversation from '../models/CommunicationConversation.model.js';
import { authenticate } from '../middleware/auth.middleware.js';
import {
  getCallsAnalytics,
  getCallsFeed,
  getCommunicationsFeed,
  getSystemTestEmailPreflight,
  sendSystemTestEmail
} from '../controllers/communications.controller.js';
import { getCommunicationsCenterSummary } from '../controllers/messagesDashboard.controller.js';
import {
  getUnifiedInboxes,
  postReviewInboxNotices,
  getUnifiedAttentionSummary,
  getUnifiedConversations,
  getUnifiedConversation,
  patchUnifiedConversation,
  postUnifiedReply,
  postClaimGroupEmail,
  postUnifiedCompose,
  postEnsurePersonalInbox,
  getUnifiedPrefs,
  patchUnifiedPrefs,
  getUnifiedDirectory,
  postSendPreflight,
  postConversationLink,
  deleteConversationLink,
  getLinkSearch,
  postCreateTaskAction,
  postCreateTicketAction,
  postCreateReferralAction,
  postSchoolNoteAction,
  postUndoMessage,
  postMarkSpam,
  postBlockAddress,
  getConversationExport,
  postAiDraft,
  postAiInsight,
  getMyCommunicationContacts,
  postMyCommunicationContact,
  postBlockCommunicationContact,
  deleteMyCommunicationContact,
  postMarkSenderKnown,
  postResolveUnknownSender,
  postSecureNotify
} from '../controllers/unifiedInbox.controller.js';
import {
  getCallSettings,
  getTransferTargets,
  holdCall,
  holdCallResume,
  listVoicemails,
  startConferenceCall,
  startOutboundCall,
  streamCallRecording,
  streamVoicemailAudio,
  transferCall,
  updateCallSettings
} from '../controllers/calls.controller.js';

const router = express.Router();
router.use('/client-texts', clinicalMessagingBridge);
router.use(authenticate);
router.get('/qa-email-inbox', qaRecipientEmail.list);
router.get('/qa-email-inbox/:emailId', qaRecipientEmail.detail);
router.use('/drafts', emailDraftRoutes);

router.get('/feed', getCommunicationsFeed);
router.get('/center-summary', getCommunicationsCenterSummary);

// Unified Communications Inbox (Phase 1–4)
router.get('/guardian-contacts/:guardianId/context', async (req,res,next) => {
  try { res.set('Cache-Control','private, no-store'); res.json(await guardianContactContext({userId:req.user.id,guardianId:Number(req.params.guardianId),includePast:true})); }
  catch (error) { if(error.status)return res.status(error.status).json({error:{message:error.message}}); next(error); }
});
router.get('/guardian-contacts/:guardianId/conversations', async (req,res,next) => {
  try { res.set('Cache-Control','private, no-store'); res.json(await guardianCommunications.list({user:req.user,guardianId:Number(req.params.guardianId),query:req.query})); }
  catch (error) { if(error.status)return res.status(error.status).json({error:{message:error.message}}); next(error); }
});
router.get('/guardian-contacts/:guardianId/conversations/:conversationId/sms', async (req,res,next) => {
  try { res.set('Cache-Control','private, no-store'); res.json(await guardianCommunications.smsDetail({user:req.user,guardianId:Number(req.params.guardianId),conversationId:Number(req.params.conversationId),beforeId:req.query.beforeId})); }
  catch (error) { if(error.status)return res.status(error.status).json({error:{message:error.message}}); next(error); }
});
router.post('/guardian-contacts/:guardianId/sms-eligibility', async (req,res,next) => {
  try {
    res.set('Cache-Control','private, no-store');
    res.json(await guardianCommunications.smsEligibility({user:req.user,guardianId:Number(req.params.guardianId),
      clientId:req.body.clientId,numberId:req.body.numberId,threadKey:req.body.threadKey}));
  } catch(error) { if(error.status)return res.status(error.status).json({error:{message:error.message}}); next(error); }
});
router.get('/guardian-contacts/:guardianId/voicemails',async(req,res,next)=>{try{const {guardianVoicemailConversations}=await import('../services/guardianContactContext.service.js');res.set('Cache-Control','private, no-store');res.json(await guardianVoicemailConversations({user:req.user,guardianId:Number(req.params.guardianId)}));}catch(e){if(e.status)return res.status(e.status).json({error:{message:e.message}});next(e);}});
router.get('/guardian-contacts/:guardianId',async(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(await guardianContactContext({userId:req.user.id,guardianId:req.params.guardianId}));}catch(e){if(e.status)return res.status(e.status).json({error:{message:e.message}});next(e);}});
router.get('/client-filing-options',async(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json(await emailFilingOptions({...req.query,userId:req.user.id}));}catch(e){if(e.status)return res.status(e.status).json({error:{message:e.message}});next(e);}});
router.get('/inboxes', getUnifiedInboxes);
router.post('/inboxes/personal/ensure', postEnsurePersonalInbox);
router.get('/attention-summary', getUnifiedAttentionSummary);
router.get('/unread-summary', getConversaUnreadSummary);
router.post('/review-notices', postReviewInboxNotices);
router.get('/prefs', getUnifiedPrefs);
router.patch('/prefs', patchUnifiedPrefs);
router.get('/affiliated-school-email', async (req,res,next) => {
  try {
    const agencyId = Number(req.query.agencyId);
    if (!Number.isSafeInteger(agencyId) || agencyId < 1) return res.sendStatus(400);
    const { affiliatedSchoolEmailRecipients } = await import('../services/affiliatedSchoolEmail.service.js');
    res.set('Cache-Control','private, no-store').json({ schools:await affiliatedSchoolEmailRecipients({agencyId,userId:req.user.id}) });
  } catch (error) { next(error); }
});
router.get('/directory', getUnifiedDirectory);
router.get('/link-search', getLinkSearch);
router.post('/send-preflight', postSendPreflight);
router.post('/secure-notify', postSecureNotify);
router.post('/block', postBlockAddress);
router.get('/contacts', getMyCommunicationContacts);
router.post('/contacts', postMyCommunicationContact);
router.post('/contacts/block', postBlockCommunicationContact);
router.delete('/contacts/:id', deleteMyCommunicationContact);
router.get('/sms-notifications/:id/conversation', async (req, res, next) => {
  try {
    const conversation = await resolveInboundSmsNotification(req.user, req.params.id);
    res.set('Cache-Control', 'private, no-store').json({ conversationId: conversation.id });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
});
router.get('/conversations', getUnifiedConversations);
router.post('/conversations', postUnifiedCompose);
router.use('/conversations/:id', conversationAccessMiddleware);
router.get('/conversations/:id/sms-reply-eligibility', async (req, res, next) => {
  try {
    const conv = req.communicationConversation;
    if (conv.channel !== 'sms') return res.status(404).json({ error: { message: 'SMS conversation not found' } });
    const { sendClinicalSms, parseSmsConversationTarget } = await import('../services/clinicalSmsSend.service.js');
    const { clientId, contactId, threadKey } = parseSmsConversationTarget(conv);
    if (!threadKey) return res.json({ eligible: false, message: 'Start a new text to choose a confirmed recipient.' });
    res.set('Cache-Control', 'private, no-store');
    const result = await sendClinicalSms({
      userId: req.user.id, clientId, contactId, threadKey, body: 'Text reply eligibility check', preview: true
    });
    res.json({ eligible: true, numberId: result.numberId });
  } catch (error) {
    if (error.status >= 400 && error.status < 500) return res.json({ eligible: false, message: error.message });
    next(error);
  }
});
router.post('/conversations/:id/messages/:messageId/reaction', async (req,res,next) => {
  try { res.json(await reactToHubMessage({agencyId:req.communicationConversation.agency_id,userId:req.user.id,conversationId:req.params.id,messageId:req.params.messageId,active:req.body.active !== false,notifyEmail:false})); } catch(e){next(e);}
});
router.get('/conversations/:id/attachments/:attachmentId', downloadCommunicationAttachment);
router.get('/conversations/:id/messages', async (req, res, next) => {
  try {
    const beforeId = Number(req.query.beforeId);
    if (!Number.isSafeInteger(beforeId) || beforeId <= 0) return res.status(400).json({ error: { message: 'Invalid message cursor' } });
    const messages = await CommunicationConversation.listMessages(req.params.id, { beforeId, limit: 200 });
    res.json({ messages, nextBeforeId: messages.length === 200 ? Math.min(...messages.map((m) => Number(m.id))) : null });
  } catch (e) { next(e); }
});
router.get('/conversations/:id/messages/:messageId/delivery', async(req,res,next)=>{try{res.set('Cache-Control','private, no-store');res.json({message:await getEmailDeliveryReceipt(req.user,req.params.id,req.params.messageId)});}catch(e){next(e);}});
router.get('/conversations/:id/work', getUnifiedEmailWork);
router.post('/conversations/:id/work', postUnifiedEmailWork);
router.post('/conversations/:id/work/review', postUnifiedEmailReview);
router.get('/conversations/:id', getUnifiedConversation);
router.patch('/conversations/:id', patchUnifiedConversation);
router.post('/conversations/:id/reply', postUnifiedReply);
router.post('/conversations/:id/claim', postClaimGroupEmail);
router.post('/conversations/:id/close-and-archive', async (req, res, next) => {
  try {
    const undoId = req.body?.undoId;
    if (undoId != null && (typeof undoId !== 'string' || !/^[a-f0-9-]{36}$/i.test(undoId))) {
      return res.status(400).json({ error: { message: 'Invalid undo receipt.' } });
    }
    res.set('Cache-Control', 'private, no-store');
    res.json(await changeSharedInboxTicketArchive({ conversationId: Number(req.params.id), user: req.user, undoId, expectedLastMessageId: req.body?.expectedLastMessageId }));
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: { message: error.message } });
    next(error);
  }
});
router.post('/conversations/:id/mark-known', postMarkSenderKnown);
router.post('/conversations/:id/resolve-unknown', postResolveUnknownSender);
router.get('/conversations/:id/export', getConversationExport);
router.get('/conversations/:id/client-filing',async(req,res,next)=>{try{res.json(await conversationFilingChoices(Number(req.params.id),req.user.id));}catch(e){next(e);}});
router.post('/conversations/:id/client-filing',async(req,res,next)=>{try{res.json(await fileExistingConversation(Number(req.params.id),req.user.id,req.body.clientIds));}catch(e){if(e.status)return res.status(e.status).json({error:{message:e.message}});next(e);}});
router.post('/conversations/:id/ai/draft', postAiDraft);
router.post('/conversations/:id/ai/insight', postAiInsight);
router.post('/conversations/:id/links', postConversationLink);
router.delete('/conversations/:id/links/:entityType/:entityId', deleteConversationLink);
router.post('/conversations/:id/actions/create-task', postCreateTaskAction);
router.post('/conversations/:id/actions/create-ticket', postCreateTicketAction);
router.post('/conversations/:id/actions/create-referral', postCreateReferralAction);
router.post('/conversations/:id/actions/school-note', postSchoolNoteAction);
router.post('/conversations/:id/messages/:messageId/undo', postUndoMessage);
router.post('/conversations/:id/spam', postMarkSpam);
router.post('/test-email', sendSystemTestEmail);
router.post('/test-email/preflight', getSystemTestEmailPreflight);
router.get('/calls', getCallsFeed);
router.get('/call-billing', listCallBilling);
router.get('/calls/:callLogId/billing-review', getCallBilling);
router.put('/calls/:callLogId/billing-review', putCallBilling);
router.get('/calls/analytics', getCallsAnalytics);
router.get('/calls/settings', getCallSettings);
router.put('/calls/settings', updateCallSettings);
router.post('/calls/start', startOutboundCall);
router.post('/calls/start-conference', startConferenceCall);
router.get('/calls/transfer-targets', getTransferTargets);
router.post('/calls/transfer/:callSid', transferCall);
router.post('/calls/hold/:callSid', holdCall);
router.post('/calls/hold/:callSid/resume', holdCallResume);
router.get('/calls/voicemails', listVoicemails);
router.get('/calls/voicemails/:voicemailId/audio', streamVoicemailAudio);
router.get('/calls/:callLogId/recording', streamCallRecording);

export default router;
