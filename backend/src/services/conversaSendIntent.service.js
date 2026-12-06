/** Durable reservation for selected human send submissions. Not a transport retry
 * mechanism. Existing native message/queue records remain authoritative. */
import { createHash } from 'node:crypto';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const error = (code, message, status = 409, details = undefined) => Object.assign(new Error(message), { code, status, quiet: true, details });
const stable = value => {
  if (Array.isArray(value)) return value.map(v => v === undefined ? null : stable(v));
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, stable(value[k])]));
  return value;
};

/** Use only after resolving the actor and resource scope. The client supplies
 * only the UUID; all scope and request data are supplied by server code. */
export function makeConversaSendIntent({ key, actorId, agencyId, operation, payload, queueId = null }) {
  if (key == null && queueId == null) return null; // legacy callers unchanged
  if (!positive(actorId) || !positive(agencyId) || typeof operation !== 'string' || !/^[a-z_]{1,40}$/.test(operation)) {
    throw error('CONVERSA_INTENT_INVALID', 'A valid sending organization and account are required.', 400);
  }
  if (queueId != null ? !positive(queueId) || key != null : typeof key !== 'string' || !uuid.test(key)) {
    throw error('CONVERSA_INTENT_INVALID', 'Invalid send request identity. Reopen the composer.', 400);
  }
  const requestKey = queueId != null ? `queue:${Number(queueId)}` : `user:${key.toLowerCase()}`;
  const clean = { ...payload };
  delete clean.conversaIntentId;
  // Do not persist the request, recipients, text, file names or attachments.
  // The digest is sensitive metadata; do not expose it or include it in logs.
  const fingerprint = createHash('sha256').update(JSON.stringify(stable([requestKey, Number(actorId), Number(agencyId), operation, clean]))).digest('hex');
  return Object.freeze({ actorId: Number(actorId), agencyId: Number(agencyId), operation, requestKey, fingerprint });
}

const definitePreflight = new Set(['RECIPIENT_AVAILABILITY_CHOICE_REQUIRED', 'SUPPORT_EMAIL_STALE_THREAD', 'SMS_NOT_SUBMITTED', 'SMS_PROVIDER_REJECTED']);
const alreadyReview = new Set(['SMS_DELIVERY_REVIEW_REQUIRED', 'SMS_ACCEPTANCE_RECORDING_PENDING', 'CONVERSA_SEND_REVIEW_REQUIRED', 'CONVERSA_SEND_ALREADY_RECORDED']);
const review = id => error('CONVERSA_SEND_REVIEW_REQUIRED', 'This submission needs delivery review. Do not resend until its history has been checked.', 409, { intentId: Number(id) || null });
const ref = value => positive(value) ? Number(value) : null;

/** The unique INSERT is the only permission to execute work. No timeout,
 * readback of a reservation, retry after a lost insert acknowledgement, or
 * expired lease is permission to dispatch. All post-reservation errors other
 * than explicitly established preflight/non-acceptance cases require review. */
export async function withConversaSendIntent(intent, work, { database, summarize = () => ({}) } = {}) {
  if (!intent) return work(null);
  const db = database || (await import('../config/database.js')).default;
  let id;
  try {
    const [result] = await db.execute(`INSERT INTO conversa_send_intents
      (actor_user_id,agency_id,request_key,operation,request_fingerprint,state)
      VALUES (?,?,?,?,?,'reserved')`, [intent.actorId,intent.agencyId,intent.requestKey,intent.operation,intent.fingerprint]);
    if (!positive(result?.insertId)) throw review(null);
    id = Number(result.insertId);
  } catch (e) {
    if (e?.code !== 'ER_DUP_ENTRY') throw review(null);
    let row;
    try {
      [[row]] = await db.execute(`SELECT id,agency_id,operation,request_fingerprint,state
        FROM conversa_send_intents WHERE actor_user_id=? AND request_key=? LIMIT 1`, [intent.actorId,intent.requestKey]);
    } catch { throw review(null); }
    if (!row || Number(row.agency_id) !== intent.agencyId || row.operation !== intent.operation || row.request_fingerprint !== intent.fingerprint) {
      throw error('CONVERSA_INTENT_CONFLICT', 'This send identity belongs to a different submission. Review the original before sending again.');
    }
    // Never replay a stored body or old permissions. Callers reauthorize each
    // request; the actor receives only a receipt status and operational ID.
    if (row.state === 'recorded') throw error('CONVERSA_SEND_ALREADY_RECORDED', 'This submission was already recorded. It was not sent again. Check the conversation or scheduled messages before discarding the recovered draft.', 409, { intentId: Number(row.id) });
    if (row.state === 'not_submitted') throw error('CONVERSA_SEND_NOT_SUBMITTED', 'The previous submission was not accepted. Review its error before creating a new send.', 409, { intentId: Number(row.id) });
    throw review(row.id);
  }
  const finish = async (state, refs = {}) => {
    try {
      const [result] = await db.execute(`UPDATE conversa_send_intents SET state=?,message_log_id=COALESCE(message_log_id,?),queue_id=COALESCE(queue_id,?),conversation_id=COALESCE(conversation_id,?),message_id=COALESCE(message_id,?)
        WHERE id=? AND actor_user_id=? AND agency_id=? AND state='reserved'`,
      [state,ref(refs.messageLogId),ref(refs.queueId),ref(refs.conversationId),ref(refs.messageId),id,intent.actorId,intent.agencyId]);
      // A lost/failed finish must not mask successful original work. The
      // retained reservation remains conservative on subsequent requests.
      return Number(result?.affectedRows) === 1;
    } catch { return false; }
  };
  const context = Object.freeze({ intentId: id, actorId: intent.actorId, agencyId: intent.agencyId,
    async linkReference(refs) {
      // Link the authoritative preparing record before irreversible dispatch.
      // If the write is uncertain, stop; a reservation is never permission to
      // resume an earlier execution. Never overwrite a prior distinct reference.
      const values = [ref(refs.messageLogId),ref(refs.queueId),ref(refs.conversationId),ref(refs.messageId)];
      if (!values.some(value=>value!==null)) throw review(id);
      const [result] = await db.execute(`UPDATE conversa_send_intents SET
        message_log_id=COALESCE(?,message_log_id),queue_id=COALESCE(?,queue_id),
        conversation_id=COALESCE(?,conversation_id),message_id=COALESCE(?,message_id)
        WHERE id=? AND actor_user_id=? AND agency_id=? AND state='reserved'
        AND (? IS NULL OR message_log_id IS NULL OR message_log_id=?)
        AND (? IS NULL OR queue_id IS NULL OR queue_id=?)
        AND (? IS NULL OR conversation_id IS NULL OR conversation_id=?)
        AND (? IS NULL OR message_id IS NULL OR message_id=?)`, [...values,id,intent.actorId,intent.agencyId,...values.flatMap(value=>[value,value])]);
      if (Number(result?.affectedRows) !== 1) throw review(id);
    } });
  let result;
  try { result = await work(context); }
  catch (e) {
    const notSubmitted = definitePreflight.has(e?.code) || e?.smsSubmissionOutcome === 'not_submitted';
    const saved = await finish(notSubmitted ? 'not_submitted' : 'review', { messageLogId: e?.details?.messageLogId });
    if (notSubmitted && saved) throw e;
    if (alreadyReview.has(e?.code)) throw e;
    throw review(id);
  }
  // A returned operation means submission/queue/local record, not delivery.
  // Do not invoke the work again if this reference calculation or write fails.
  try { await finish('recorded', summarize(result)); } catch { /* reservation survives */ }
  return result;
}

export function assertConversaIntentScope(intent, actorId, agencyId) {
  if (intent && (intent.actorId !== Number(actorId) || intent.agencyId !== Number(agencyId))) {
    throw error('CONVERSA_INTENT_CONFLICT', 'The resolved sending organization changed. Review the intended recipient before sending.');
  }
}

export const isConversaIntentError = e => String(e?.code || '').startsWith('CONVERSA_') && ['CONVERSA_INTENT_INVALID','CONVERSA_INTENT_CONFLICT','CONVERSA_SEND_REVIEW_REQUIRED','CONVERSA_SEND_ALREADY_RECORDED','CONVERSA_SEND_NOT_SUBMITTED'].includes(e.code);
