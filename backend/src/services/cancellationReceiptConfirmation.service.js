/**
 * Record the first deliberate acknowledgment and its journal provenance together.
 * Both the public recipient button and authenticated direct email replies use this
 * boundary. The receipt row is the serialization point; a later channel/replay
 * cannot replace the first channel or timestamp. No provider operation runs here.
 */
export async function recordCancellationReceiptConfirmation({ database, tokenHash = null,
  receiptId = null, agencyId = null, clientId = null, communicationId = null,
  method, requireUnexpired = false } = {}) {
  if (!['recipient_button', 'authenticated_email_reply'].includes(method)) {
    throw new TypeError('A supported cancellation receipt method is required.');
  }
  let where, values;
  if (tokenHash != null) {
    if (!/^[a-f0-9]{64}$/.test(String(tokenHash)) || method !== 'recipient_button') {
      throw new TypeError('A valid recipient receipt token hash is required.');
    }
    where = 'r.token_hash=?';
    values = [tokenHash];
  } else {
    if (method !== 'authenticated_email_reply' || ![receiptId, agencyId, clientId, communicationId]
      .every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) {
      throw new TypeError('An exact tenant, client, notice and receipt are required.');
    }
    where = 'r.id=? AND r.agency_id=? AND r.client_id=? AND r.communication_id=?';
    values = [receiptId, agencyId, clientId, communicationId];
  }

  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    const expiry = requireUnexpired ? '(r.expires_at>UTC_TIMESTAMP())' : '1';
    const [[receipt]] = await db.execute(`SELECT r.id,r.agency_id,r.client_id,r.communication_id,
      r.delivery_status,r.confirmed_at,${expiry} AS unexpired
      FROM cancellation_email_receipts r WHERE ${where} FOR UPDATE`, values);
    if (!receipt || receipt.delivery_status !== 'sent') {
      await db.commit();
      return { confirmed: false };
    }
    if (receipt.confirmed_at) {
      // Do not invent a method for a historical confirmation whose metadata is
      // missing. That requires an attributed historical reconciliation.
      await db.commit();
      return { confirmed: true, alreadyConfirmed: true };
    }
    if (requireUnexpired && !Number(receipt.unexpired)) {
      await db.commit();
      return { confirmed: false, expired: true };
    }
    let journal = null;
    if (receipt.communication_id) {
      [[journal]] = await db.execute(`SELECT id,
        JSON_CONTAINS_PATH(COALESCE(metadata,JSON_OBJECT()),'one',
          '$.cancellationReceiptConfirmedAt','$.cancellationReceiptMethod') AS has_confirmation_provenance
        FROM user_communications WHERE id=? AND agency_id=? AND client_id=? FOR UPDATE`,
      [receipt.communication_id, receipt.agency_id, receipt.client_id]);
      if (!journal) throw new Error('The scoped cancellation notice is unavailable. Receipt was not confirmed.');
    }
    const [saved] = await db.execute(`UPDATE cancellation_email_receipts
      SET confirmed_at=UTC_TIMESTAMP() WHERE id=? AND confirmed_at IS NULL`, [receipt.id]);
    if (Number(saved.affectedRows) !== 1) throw new Error('Cancellation receipt confirmation was not saved.');
    if (journal && !Number(journal.has_confirmation_provenance)) {
      const [recorded] = await db.execute(`UPDATE user_communications uc JOIN cancellation_email_receipts r
        ON r.communication_id=uc.id AND r.agency_id=uc.agency_id AND r.client_id=uc.client_id
        SET uc.metadata=JSON_SET(COALESCE(uc.metadata,JSON_OBJECT()),
          '$.cancellationReceiptConfirmedAt',DATE_FORMAT(r.confirmed_at,'%Y-%m-%dT%H:%i:%sZ'),
          '$.cancellationReceiptMethod',?)
        WHERE r.id=? AND uc.id=? AND uc.agency_id=? AND uc.client_id=?
          AND NOT JSON_CONTAINS_PATH(COALESCE(uc.metadata,JSON_OBJECT()),'one',
            '$.cancellationReceiptConfirmedAt','$.cancellationReceiptMethod')`,
      [method, receipt.id, receipt.communication_id, receipt.agency_id, receipt.client_id]);
      if (Number(recorded.affectedRows) !== 1) throw new Error('Cancellation receipt provenance was not saved.');
    }
    await db.commit();
    return { confirmed: true, alreadyConfirmed: false };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

/** A late delivery callback must not move a receipt or replace its first proof. */
export async function recordCancellationReceiptDelivery({ database, receiptId, status, communicationId = null } = {}) {
  if (!Number.isSafeInteger(Number(receiptId)) || Number(receiptId) < 1
    || (communicationId != null && (!Number.isSafeInteger(Number(communicationId)) || Number(communicationId) < 1))) {
    throw new TypeError('A valid cancellation receipt and notice are required.');
  }
  const db = await database.getConnection();
  try {
    await db.beginTransaction();
    const [[receipt]] = await db.execute(`SELECT r.id,r.agency_id,r.client_id,r.communication_id,
      r.delivery_status,r.confirmed_at FROM cancellation_email_receipts r WHERE r.id=? FOR UPDATE`, [receiptId]);
    if (!receipt) throw new Error('The cancellation receipt is unavailable.');
    if (receipt.communication_id && communicationId != null && Number(receipt.communication_id) !== Number(communicationId)) {
      throw Object.assign(new Error('The receipt already belongs to a different notice. Its history was preserved for review.'), { status: 409 });
    }
    if (receipt.confirmed_at) {
      // A historical confirmation without a journal link is not evidence that
      // this later callback established it. Do not silently repair that history.
      await db.commit();
      return { recorded: false, alreadyConfirmed: true };
    }
    const noticeId = receipt.communication_id || communicationId;
    let journal, metadata;
    if (noticeId) {
      [[journal]] = await db.execute('SELECT id,metadata FROM user_communications WHERE id=? AND agency_id=? AND client_id=? FOR UPDATE',
        [noticeId, receipt.agency_id, receipt.client_id]);
      if (!journal) throw new Error('The scoped cancellation notice is unavailable. Delivery was not linked.');
      metadata = typeof journal.metadata === 'string' ? JSON.parse(journal.metadata) : journal.metadata || {};
      if (metadata.cancellationReceiptId != null && Number(metadata.cancellationReceiptId) !== Number(receipt.id)) {
        throw Object.assign(new Error('This notice already references another receipt. Its history was preserved for review.'), { status: 409 });
      }
    }
    // Provider acceptance is a durable fact; a later callback failure cannot
    // turn an already sent receipt into a held/review delivery.
    await db.execute(`UPDATE cancellation_email_receipts SET delivery_status=?,communication_id=?
      WHERE id=? AND confirmed_at IS NULL`, [receipt.delivery_status === 'sent' ? 'sent' : status, noticeId || null, receipt.id]);
    if (journal && metadata.cancellationReceiptId == null) {
      await db.execute(`UPDATE user_communications SET metadata=JSON_SET(COALESCE(metadata,JSON_OBJECT()),'$.cancellationReceiptId',?)
        WHERE id=? AND agency_id=? AND client_id=?`, [receipt.id, noticeId, receipt.agency_id, receipt.client_id]);
    }
    await db.commit();
    return { recorded: true, communicationId: noticeId || null };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}
