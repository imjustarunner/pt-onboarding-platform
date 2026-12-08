import { encryptChatText, decryptChatText } from './chatEncryption.service.js';
import { isStaffAccount } from '../utils/staffEligibility.js';

const failure = (status, code, message) => Object.assign(new Error(message), { status, code });
const denied = () => failure(403, 'DRAFT_ACCESS_DENIED', 'This draft is not available to your account.');
const conflict = () => failure(409, 'DRAFT_REVISION_CONFLICT', 'The saved draft changed in another session. Your local writing has not been overwritten.');
const positive = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const same = (a, b) => positive(a) && positive(b) && Number(a) === Number(b);
const maxBodyBytes = 65535;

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
      return decode(row, ids);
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
