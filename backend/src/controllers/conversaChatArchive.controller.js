import { assertThreadAccess } from './chat.controller.js';
import { listPersonalChatArchive, setPersonalChatArchive } from '../services/conversaChatArchive.service.js';
import { readMessageId } from '../services/conversaReadState.service.js';

export async function getPersonalChatArchive(req, res, next) {
  try {
    // QuickView/mobile use their own scoped routes. A preview cannot broaden
    // into a full multi-organization archive through this standalone surface.
    if (req.quickView || req.auricwellPreview || req.user?.demoMode === true || req.user?.isDemoPreview || req.user?.isOfficePreview || req.user?.mobileDevice)
      return res.status(403).json({ error: { message: 'Open your normal Messages workspace to browse the archive.' } });
    const input = req.method === 'POST' ? req.body || {} : req.query || {};
    const result = await listPersonalChatArchive({ userId: req.user.id, beforeId: input.beforeId, query: input.query });
    res.set('Cache-Control', 'no-store').json(result);
  } catch (e) { next(e); }
}
export async function postPersonalChatArchive(req, res, next) {
  try {
    if (req.quickView || req.auricwellPreview || req.user?.demoMode === true || req.user?.isDemoPreview || req.user?.isOfficePreview || req.user?.mobileDevice)
      return res.status(403).json({ error: { message: 'Open your normal Messages workspace to change the archive.' } });
    const threadId = readMessageId(req.params.threadId);
    await assertThreadAccess(req.user.id, threadId, { requireActiveAgency: true });
    const result = await setPersonalChatArchive({ userId: req.user.id, threadId,
      archived: req.body?.archived !== false, messageId: req.body?.messageId });
    res.set('Cache-Control', 'no-store').json(result);
  } catch (e) { next(e); }
}
