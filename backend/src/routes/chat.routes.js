import { readNativeDraft, writeNativeDraft } from '../controllers/conversaNativeDraft.controller.js';
import { getPersonalChatArchive, postPersonalChatArchive } from '../controllers/conversaChatArchive.controller.js';
import { postSecureMessageRead } from '../controllers/conversaMessageRead.controller.js';
import { familyMessageVisibilitySql } from '../services/familySecureMessageAccess.service.js';
import { refreshClientSecureAccess } from '../services/clientSecureConversation.service.js';
import pool from '../config/database.js';
import express from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth.middleware.js';
import { getMessagePulse, recordMessageViews } from '../controllers/chatPulse.controller.js';
import {
  bulkDeleteForMe,
  createGroupThread,
  createOrGetDirectThread,
  deleteForMe,
  deleteThreadForMe,
  getThreadMeta,
  listMessages,
  listMyThreads,
  listThreadsInbox,
  listMentionsInbox,
  listFilesInbox,
  listBookmarksInbox,
  listPinsInbox,
  bookmarkMessage,
  unbookmarkMessage,
  pinMessage,
  unpinMessage,
  startMeetingFromThread,
  markRead,
  markUnread,
  sendMessage,
  unsendMessage
} from '../controllers/chat.controller.js';
import {
  listChannels,
  createChannel,
  joinChannel,
  openChannel,
  listChannelMembers,
  inviteChannelMembers,
  removeChannelMember,
  leaveChannel
} from '../controllers/chatChannels.controller.js';
import { downloadChatAttachment, uploadChatAttachment } from '../controllers/chatAttachments.controller.js';
import {
  addReaction,
  removeReaction,
  listReactions
} from '../controllers/chatReactions.controller.js';
import {
  listSmartGroups,
  openOfficeAvailable,
  openMySupervisees,
  messageAllSupervisees
} from '../controllers/chatSmartGroups.controller.js';

const router = express.Router();

const chatAttachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/gif', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp',
      'video/mp4', 'video/webm', 'video/quicktime'
    ];
    if (!allowed.includes(String(file.mimetype || '').toLowerCase())) {
      cb(new Error('Only image (gif/png/jpg/webp) or video (mp4/webm/mov) files are allowed'));
      return;
    }
    cb(null, true);
  }
});

router.use(authenticate);

router.get('/threads/:threadId/draft', readNativeDraft);
router.put('/threads/:threadId/draft', writeNativeDraft);

router.get('/smart-groups', listSmartGroups);
router.post('/smart-groups/office-available', openOfficeAvailable);
router.post('/smart-groups/my-supervisees', openMySupervisees);
router.post('/smart-groups/my-supervisees/message', messageAllSupervisees);

router.get('/channels', listChannels);
router.post('/channels', createChannel);
router.post('/channels/:threadId/join', joinChannel);
router.post('/channels/:threadId/open', openChannel);
router.get('/channels/:threadId/members', listChannelMembers);
router.post('/channels/:threadId/members', inviteChannelMembers);
router.delete('/channels/:threadId/members/:userId', removeChannelMember);
router.post('/channels/:threadId/leave', leaveChannel);

router.get('/inbox/threads', listThreadsInbox);
router.get('/inbox/mentions', listMentionsInbox);
router.get('/inbox/files', listFilesInbox);
router.get('/inbox/bookmarks', listBookmarksInbox);
router.get('/inbox/pins', listPinsInbox);

router.get('/threads/:threadId/locate/:messageId', async(req,res,next)=>{
  try {
    if(String(req.user.role)==='school_staff')return res.sendStatus(403);
    const {locateSecureSubject}=await import('../services/secureSubjectLocation.service.js');
    const result=await locateSecureSubject({userId:req.user.id,threadId:req.params.threadId,messageId:req.params.messageId});
    res.set('Cache-Control','no-store').json(result);
  }catch(e){next(e);}
});

router.get('/threads/:threadId/secure-events', async (req, res, next) => {
  try {
    const threadId = Number(req.params.threadId);
    await refreshClientSecureAccess(threadId, req.user.id);
    const [threads] = await pool.execute(
      `SELECT t.id FROM chat_threads t JOIN chat_thread_participants p ON p.thread_id = t.id AND p.user_id = ?
       WHERE t.id = ? AND t.message_channel = 'secure'`, [req.user.id, threadId]);
    if (!threads.length) return res.status(404).json({ error: { message: 'Secure conversation not found' } });
    if (['client_guardian', 'client'].includes(String(req.user.role))) {
      const { requireGuardianThreadDisclosure } = await import('../services/guardianClinicalAccess.service.js');
      await requireGuardianThreadDisclosure(req.user.id, threadId);
    }
    const [events] = await pool.execute(
      `SELECT e.id, e.event_type, e.message_id, e.created_at, CONCAT_WS(' ', u.first_name, u.last_name) AS actor_name
       FROM secure_message_events e LEFT JOIN users u ON u.id = e.actor_user_id
       WHERE e.thread_id = ? AND ((e.message_id IS NULL AND EXISTS(SELECT 1 FROM chat_thread_participants original_member WHERE original_member.thread_id=e.thread_id AND original_member.user_id=${Number(req.user.id)} AND original_member.created_at<=e.created_at)) OR EXISTS(SELECT 1 FROM chat_messages m WHERE m.id=e.message_id AND ${familyMessageVisibilitySql(req.user.id)})) ORDER BY e.id DESC LIMIT 100`, [threadId]);
    res.set('Cache-Control', 'no-store');
    res.json({ events });
  } catch (e) { next(e); }
});

router.get('/attachments/:attachmentId', downloadChatAttachment);
router.get('/archive', getPersonalChatArchive);
router.post('/archive/search', getPersonalChatArchive);
router.post('/threads/:threadId/archive', postPersonalChatArchive);
router.get('/threads', listMyThreads);
router.post('/threads/direct', createOrGetDirectThread);
router.post('/threads/group', createGroupThread);
router.get('/threads/:threadId/meta', getThreadMeta);
router.post('/threads/:threadId/delete-for-me', deleteThreadForMe);
router.get('/threads/:threadId/messages', listMessages);
router.get('/threads/:threadId/messages/:messageId/pulse', getMessagePulse);
router.post('/threads/:threadId/views', recordMessageViews);
router.post('/threads/:threadId/messages', sendMessage);
router.post('/threads/:threadId/messages/delete-for-me', bulkDeleteForMe);
router.delete('/threads/:threadId/messages/:messageId', unsendMessage);
router.post('/threads/:threadId/messages/:messageId/delete-for-me', deleteForMe);
router.post('/threads/:threadId/read', markRead);
router.post('/threads/:threadId/read-messages', postSecureMessageRead);
router.post('/threads/:threadId/unread', markUnread);
router.post('/threads/:threadId/start-meeting', startMeetingFromThread);

router.post(
  '/threads/:threadId/attachments',
  chatAttachmentUpload.single('file'),
  uploadChatAttachment
);

router.get('/messages/:messageId/reactions', listReactions);
router.post('/messages/:messageId/reactions', addReaction);
router.delete('/messages/:messageId/reactions/:code', removeReaction);

router.post('/messages/:messageId/bookmark', bookmarkMessage);
router.delete('/messages/:messageId/bookmark', unbookmarkMessage);
router.post('/messages/:messageId/pin', pinMessage);
router.delete('/messages/:messageId/pin', unpinMessage);

export default router;

