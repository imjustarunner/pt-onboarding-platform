import { encryptChatText, decryptChatText } from './chatEncryption.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';

const failure = (status, code, message) => Object.assign(new Error(message), { status, code });
const denied = () => failure(403, 'DRAFT_ACCESS_DENIED', 'This draft is not available to your account.');
const conflict = () => failure(409, 'DRAFT_REVISION_CONFLICT', 'The saved draft changed in another session. Your local writing has not been overwritten.');
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const same = (a, b) => positive(a) && positive(b) && Number(a) === Number(b);
const maxBodyBytes = 65535;

// A Hub person timeline can contain several agencies' authorized history.
// Only an exact, unique organization-null direct thread is a draft target.
// This read-only resolver never creates a chat or changes unread state.
export async function resolveHubNativeDraftTarget({ db, authorizeThread, actor, person, agencyId }) {
  if (!isStaffAccount(actor) || !positive(actor?.id) || !positive(person?.userId) || !same(person?.agencyId,agencyId) || same(actor.id,person.userId) || person.clientId || person.kinds?.some(kind=>['client','guardian','school_staff'].includes(kind))) return null;
  const [rows] = await db.execute(`SELECT t.id,t.client_id,t.company_event_id FROM chat_threads t
    JOIN chat_thread_participants me ON me.thread_id=t.id AND me.user_id=?
    JOIN chat_thread_participants other ON other.thread_id=t.id AND other.user_id=?
    WHERE t.agency_id=? AND t.organization_id IS NULL AND t.thread_type='direct' AND t.message_channel='internal'
      AND (SELECT COUNT(*) FROM chat_thread_participants p WHERE p.thread_id=t.id)=2 LIMIT 2`, [Number(actor.id),Number(person.userId),Number(agencyId)]);
  if (rows.length!==1 || !positive(rows[0].id) || rows[0].client_id || rows[0].company_event_id) return null;
  await authorizeThread(Number(actor.id),Number(rows[0].id));
  return {actorId:Number(actor.id),agencyId:Number(agencyId),threadId:Number(rows[0].id),personKey:person.personKey,recipientId:Number(person.userId)};
}

// The expected actor is a mismatch fence only, never authentication. No draft
// row is read until the existing current-thread access policy authorizes it.
export function createConversaNativeDraftService({ db, authorizeThread, authorizePost, confirmAccess, withWriteTransaction = action => action(db) }) {
  async function scope({ actor, expectedActorId, agencyId, threadId }) {
    if (!isStaffAccount(actor) || !same(actor?.id, expectedActorId) || !positive(agencyId) || !positive(threadId)) throw denied();
    const uid = Number(actor.id), tid = Number(threadId), aid = Number(agencyId);
    const [[thread]] = await db.execute(`SELECT id, agency_id, message_channel, thread_type, client_id, company_event_id
      FROM chat_threads WHERE id=? LIMIT 1`, [tid]);
    if (!thread || !same(thread.agency_id, aid)) throw denied();
    await authorizeThread(uid, tid);
    const unsupported = () => failure(422, 'DRAFT_NOT_SUPPORTED', 'Private saved drafts are not supported for this conversation.');
    if (thread.message_channel !== 'internal' || thread.client_id || thread.company_event_id || !['direct', 'group', 'channel'].includes(thread.thread_type)) throw unsupported();
    const [[family]] = await db.execute("SELECT 1 FROM chat_thread_participants p JOIN users u ON u.id=p.user_id WHERE p.thread_id=? AND LOWER(u.role) IN ('client','client_guardian') LIMIT 1",[tid]);
    if(family)throw unsupported();
    // A read-only managed group is not a compose surface. No widening of the
    // existing thread permissions or historical family/event exceptions.
    await authorizePost(tid, uid);
    return [uid, tid, aid];
  }
  const decode = (row, ids) => {
    if (!row) return { revision: 0, body: '', reviewRequired:false };
    const revision = Number(row.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) throw failure(503, 'DRAFT_UNAVAILABLE', 'Saved draft is temporarily unavailable.');
    if (row.ciphertext == null) return { revision, body: '', reviewRequired:!!Number(row.review_required) };
    try {
      const contents = JSON.parse(decryptChatText({ ciphertextB64: row.ciphertext, ivB64: row.iv, authTagB64: row.auth_tag, keyId: row.key_id }));
      if (contents.v !== 1 || JSON.stringify(contents.scope) !== JSON.stringify(ids) || contents.revision !== revision || contents.reviewRequired !== !!Number(row.review_required) || typeof contents.body !== 'string') throw Error('Invalid envelope');
      return { revision, body: contents.body, reviewRequired:!!Number(row.review_required) };
    } catch { throw failure(503, 'DRAFT_UNAVAILABLE', 'Saved draft is temporarily unavailable.'); }
  };
  return {
    async read(input) {
      const ids = await scope(input);
      const [[row]] = await db.execute(`SELECT revision,review_required,ciphertext,iv,auth_tag,key_id FROM conversa_native_thread_drafts
        WHERE user_id=? AND thread_id=? AND agency_id=?`, ids);
      if (row && confirmAccess) await confirmAccess(ids, db);
      const saved = decode(row, ids);
      // Only an explicit review reads the indexed receipt table. No extra
      // lookup on ordinary draft loads, conversation lists or bootstrap.
      if (input.reviewEvidence === true && saved.reviewRequired) {
        const [[receipt]] = await db.execute(`SELECT message_id FROM conversa_native_draft_receipts
          WHERE user_id=? AND thread_id=? AND agency_id=? AND revision=?`, [...ids,saved.revision]);
        saved.sendEvidence = receipt && positive(receipt.message_id)
          ? {kind:'recorded',revision:saved.revision,messageId:Number(receipt.message_id)}
          : {kind:'unknown',revision:saved.revision};
      }
      if (saved.sendEvidence && confirmAccess) await confirmAccess(ids, db);
      return saved;
    },
    // A reservation is single-use for a specific persisted review revision.
    // Losing its acknowledgement is never permission to dispatch again.
    // It does not certify delivery; the native message/queue receipt remains
    // authoritative. The review latch survives a crash or uncertain outcome.
    // The optional persistence callback is server-owned, never request input.
    // For native sends it must use this same connection for the message and
    // attachments. A transaction abort rolls back reservation AND message.
    async claimDispatch(input, persistMessage = null) {
      const ids = await scope(input);
      const { revision, body } = input;
      if (!Number.isSafeInteger(revision) || revision < 1 || typeof body !== 'string') throw failure(400, 'DRAFT_INVALID', 'A valid saved draft revision is required.');
      return withWriteTransaction(async connection => {
        const [[row]] = await connection.execute(`SELECT revision,review_required,ciphertext,iv,auth_tag,key_id,dispatch_revision FROM conversa_native_thread_drafts
          WHERE user_id=? AND thread_id=? AND agency_id=? FOR UPDATE`, ids);
        const saved = decode(row, ids);
        if (saved.revision !== revision || !saved.reviewRequired || saved.body.trim() !== body.trim() || Number(row?.dispatch_revision) === revision) throw conflict();
        if (confirmAccess) await confirmAccess(ids, connection);
        const [result] = await connection.execute(`UPDATE conversa_native_thread_drafts SET dispatch_revision=?
          WHERE user_id=? AND thread_id=? AND agency_id=? AND revision=? AND review_required=1
          AND (dispatch_revision IS NULL OR dispatch_revision<>?)`, [revision,...ids,revision,revision]);
        if (Number(result?.affectedRows) !== 1) throw conflict();
        if (persistMessage) {
          const messageId = await persistMessage(connection);
          if (!positive(messageId)) throw failure(503,'DRAFT_UNAVAILABLE','Native message receipt could not be recorded.');
          await connection.execute(`INSERT INTO conversa_native_draft_receipts(user_id,thread_id,agency_id,revision,message_id)
            VALUES(?,?,?,?,?)`, [...ids,revision,Number(messageId)]);
          return { revision, messageId:Number(messageId) };
        }
        return { revision };
      });
    },
    async write(input) {
      const ids = await scope(input);
      const { body, revision, reviewRequired, resolveReview = false } = input;
      if (typeof reviewRequired !== 'boolean' || typeof resolveReview !== 'boolean' || (resolveReview && reviewRequired) || typeof body !== 'string' || Buffer.byteLength(body, 'utf8') > maxBodyBytes || !Number.isSafeInteger(revision) || revision < 0 || revision >= 4294967295) throw failure(400, 'DRAFT_INVALID', 'Invalid draft revision or text size.');
      const next = revision + 1;
      // Encrypt even internal staff messages. Never fall back to plaintext.
      // Empty writes retain a tombstone revision so stale tabs cannot recreate
      // a sent/discarded draft using an obsolete create/update revision.
      let values;
      try {
        const enc = body === '' ? null : encryptChatText(JSON.stringify({v:1, scope:ids, revision:next, reviewRequired, body}));
        values = enc ? [enc.ciphertextB64, enc.ivB64, enc.authTagB64, enc.keyId] : [null,null,null,null];
      } catch { throw failure(503, 'DRAFT_UNAVAILABLE', 'Draft encryption is temporarily unavailable. Your writing has not been saved.'); }
      return withWriteTransaction(async connection => {
        if (revision === 0) {
          try { await connection.execute(`INSERT INTO conversa_native_thread_drafts(user_id,thread_id,agency_id,revision,review_required,ciphertext,iv,auth_tag,key_id)
            VALUES(?,?,?,?,?,?,?,?,?)`, [...ids,next,reviewRequired?1:0,...values]); }
          catch (e) { if(e?.code === 'ER_DUP_ENTRY') throw conflict(); throw e; }
        } else {
          // Lock the exact draft first, in the same order as claimDispatch.
          // A concurrent native commit cannot race a manual "not sent"
          // resolution. Known accepted writing may only be discarded.
          if (input.protectReceipts === true && resolveReview && body !== '') {
            const [[locked]] = await connection.execute(`SELECT revision,review_required,ciphertext,iv,auth_tag,key_id FROM conversa_native_thread_drafts
              WHERE user_id=? AND thread_id=? AND agency_id=? FOR UPDATE`, ids);
            if (Number(locked?.revision) !== revision) throw conflict();
            const [[receipt]] = await connection.execute(`SELECT message_id FROM conversa_native_draft_receipts
              WHERE user_id=? AND thread_id=? AND agency_id=? AND revision=?`, [...ids,revision]);
            if (receipt) throw failure(409,'DRAFT_ALREADY_RECORDED','The original message was recorded. Discard the reviewed draft rather than sending it again.');
          }
          const [result] = await connection.execute(`UPDATE conversa_native_thread_drafts SET revision=?,review_required=?,ciphertext=?,iv=?,auth_tag=?,key_id=?
            WHERE user_id=? AND thread_id=? AND agency_id=? AND revision=? AND (review_required=0 OR ?=1)`, [next,reviewRequired?1:0,...values,...ids,revision,resolveReview?1:0]);
          if (Number(result?.affectedRows) !== 1) throw conflict();
        }
        // A CAS may wait for another transaction. Recheck current membership,
        // posting rights and scope on this same connection before commit.
        if (confirmAccess) await confirmAccess(ids, connection);
        return { revision: next, reviewRequired };
      });
    }
  };
}
