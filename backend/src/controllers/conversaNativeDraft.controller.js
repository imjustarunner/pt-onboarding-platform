import pool from '../config/database.js';
import { isChatEncryptionConfigured } from '../services/chatEncryption.service.js';
import { requireMobileThreadMembership } from '../services/mobile/conversa.service.js';
import { readAgencyAccess } from '../services/agencyAccessProfiles.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';
import { requireCurrentChatThreadAccess } from '../services/chatResourceAccess.service.js';
import { assertManagedChatPost } from '../services/managedWorkspaceGroupAccess.service.js';
import { createConversaNativeDraftService } from '../services/conversaNativeDraft.service.js';

async function withWriteTransaction(action) {
  const connection = await pool.getConnection();
  try {
    await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await connection.beginTransaction();
    const result = await action(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

// The initial access check uses the native message policy. Verify the same
// ordinary-thread grant at the disclosure/commit boundary; never acquire a
// second pool connection while holding a draft transaction.
async function confirmAccess([uid, tid, aid], db) {
  const [[actor]] = await db.execute(`SELECT u.role,u.is_assistant_account FROM chat_threads t
    JOIN chat_thread_participants p ON p.thread_id=t.id AND p.user_id=?
    JOIN users u ON u.id=p.user_id WHERE t.id=? AND t.agency_id=? AND t.message_channel='internal'
    AND t.thread_type IN ('direct','group','channel') AND t.client_id IS NULL AND t.company_event_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM chat_thread_participants f JOIN users g ON g.id=f.user_id
      WHERE f.thread_id=t.id AND LOWER(g.role) IN ('client','client_guardian')) FOR SHARE`, [uid,tid,aid]);
  if (!isStaffAccount(actor)) throw Object.assign(new Error('This draft is not available to your account.'), {status:403,code:'DRAFT_ACCESS_DENIED'});
  await requireMobileThreadMembership(uid,tid,db,readAgencyAccess);
  await assertManagedChatPost(tid,uid,db);
}
const drafts = createConversaNativeDraftService({ db: pool, authorizeThread: requireCurrentChatThreadAccess,
  authorizePost: assertManagedChatPost, confirmAccess, withWriteTransaction });
function input(req) {
  if(process.env.CONVERSA_NATIVE_DRAFTS_ENABLED !== 'true' || !isChatEncryptionConfigured())throw Object.assign(new Error('Native draft service is disabled'),{status:503,code:'DRAFT_UNAVAILABLE'});
  if(req.quickView || req.guardianPreviewMode)throw Object.assign(new Error('Draft editing is not available in preview'),{status:403});
  return { actor: req.user, expectedActorId: req.query.expectedActorId, agencyId: req.query.agencyId, threadId: req.params.threadId };
}
function respondError(res, next, error) {
  if (['DRAFT_ACCESS_DENIED','DRAFT_REVISION_CONFLICT','DRAFT_INVALID','DRAFT_UNAVAILABLE','DRAFT_NOT_SUPPORTED','DRAFT_ALREADY_RECORDED'].includes(error?.code)) {
    return res.status(error.status).json({ error:{ code:error.code, message:error.message } });
  }
  // Keep DB errors operational but never leak SQL parameters, ciphertext, or text.
  if (Number(error?.status)>=400 && Number(error?.status)<500) return res.status(error.status).json({error:{code:'DRAFT_ACCESS_DENIED',message:'This draft is not available to your account.'}});
  return next(Object.assign(new Error('Native draft operation failed'),{status:503}));
}
// Separate, default-off rollout for Hub persistence and single-use dispatch.
// Do not advertise it until the additive dispatch column has been verified.
export function nativeDraftDispatchEnabled() {
  return process.env.CONVERSA_NATIVE_DRAFTS_ENABLED === 'true' && process.env.CONVERSA_NATIVE_DRAFTS_V2_ENABLED === 'true';
}
// Keep receipt reads and protection available if V2 dispatch is paused.
// Default off; activate only after migration 1951 and staged acceptance.
export function nativeDraftReceiptsEnabled() {
  return process.env.CONVERSA_NATIVE_DRAFTS_ENABLED === 'true' && process.env.CONVERSA_NATIVE_DRAFT_RECEIPTS_ENABLED === 'true';
}
export async function claimNativeDraftDispatch(req, { threadId, agencyId, body, isRoot = true, persistMessage = null }) {
  const ticket = req.body?.nativeDraftDispatch;
  if (ticket == null) return false; // older clients / unsupported contexts
  if (!nativeDraftDispatchEnabled() || !isChatEncryptionConfigured()) throw Object.assign(new Error('Draft dispatch is temporarily unavailable. Review the saved draft before sending.'),{status:503,code:'DRAFT_UNAVAILABLE'});
  if (!isRoot || req.quickView || req.guardianPreviewMode || !ticket || typeof ticket !== 'object' || Number(ticket.threadId) !== Number(threadId) || Number(ticket.agencyId) !== Number(agencyId)) throw Object.assign(new Error('The saved draft does not match this conversation.'),{status:409,code:'DRAFT_REVISION_CONFLICT'});
  try {
    if (persistMessage && !nativeDraftReceiptsEnabled()) throw Object.assign(new Error('Native draft receipts are unavailable'),{status:503,code:'DRAFT_UNAVAILABLE'});
    const result = await drafts.claimDispatch({ actor:req.user, expectedActorId:ticket.expectedActorId, agencyId, threadId, revision:ticket.revision, body }, persistMessage);
    return persistMessage ? result : true;
  } catch (e) {
    if (['DRAFT_ACCESS_DENIED','DRAFT_REVISION_CONFLICT','DRAFT_INVALID','DRAFT_UNAVAILABLE','DRAFT_NOT_SUPPORTED'].includes(e?.code)) throw e;
    if (Number(e?.status)>=400&&Number(e?.status)<500)throw Object.assign(new Error('This draft is not available to your account.'),{status:403,code:'DRAFT_ACCESS_DENIED'});
    // SQL/crypto details can include sensitive parameters; keep them out of logs.
    throw Object.assign(new Error('Draft dispatch could not be confirmed. Review the saved draft before sending.'),{status:503,code:'DRAFT_UNAVAILABLE'});
  }
}
export async function readNativeDraft(req,res,next) {
  res.set('Cache-Control','private, no-store');
  try {
    const receiptCheck = nativeDraftReceiptsEnabled();
    const data = await drafts.read({...input(req),reviewEvidence:receiptCheck && req.query?.reviewEvidence === '1'});
    res.json({...data,...(nativeDraftDispatchEnabled()?{dispatchFence:true}:{}),...(receiptCheck?{receiptCheck:true}:{})});
  } catch(e) { respondError(res,next,e); }
}
export async function writeNativeDraft(req,res,next) {
  res.set('Cache-Control','private, no-store');
  try { res.json(await drafts.write({...input(req),body:req.body?.body,revision:req.body?.revision,reviewRequired:req.body?.reviewRequired,resolveReview:req.body?.resolveReview,protectReceipts:nativeDraftReceiptsEnabled()})); } catch(e) { respondError(res,next,e); }
}
