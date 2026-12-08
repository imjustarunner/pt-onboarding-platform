import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { notifyreDeliveryOutcome } from '../utils/notifyreDeliveryOutcome.js';

const hash = value => createHash('sha256').update(value).digest();
const terminal = new Set(['delivered', 'failed', 'undeliverable', 'undelivered', 'rejected', 'expired']);
const progress = new Map([['pending', 0], ['unknown', 0], ['accepted', 1], ['queued', 1], ['submitted', 2], ['sent', 3]]);

async function transaction(database, work) {
  const connection = await database.getConnection();
  try {
    // Pending lookups must not gap-lock the sender's next native insertion.
    await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function updateNativeDelivery(connection, receipt) {
  const sid = receipt.provider_sid.toString();
  const scope = [receipt.agency_id, receipt.sender_number, receipt.number_id];
  // The canonical column has an existing index. Legacy metadata is eligible
  // only for a row with no canonical ID and with the same registered sender.
  const scopeSql = `agency_id = ? AND direction = 'OUTBOUND' AND from_number = ?
    AND (number_id IS NULL OR number_id = ?)
    AND COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.provider')), 'null'), 'notifyre') = 'notifyre'
    AND (JSON_EXTRACT(metadata,'$.clinicalSmsAttempt') IS NULL OR
         JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.clinicalSmsAttempt.outcome')) = 'accepted')
    AND (? IS NULL OR UNHEX(SHA2(to_number,256)) = ?)`;
  const params = [...scope, receipt.recipient_hash, receipt.recipient_hash];
  const [canonical] = await connection.execute(`SELECT id, delivery_status FROM message_logs
    WHERE twilio_message_sid = ? AND BINARY twilio_message_sid = ? AND ${scopeSql} LIMIT 2 FOR UPDATE`,
    [sid, sid, ...params]);
  const [legacy] = await connection.execute(`SELECT id, delivery_status FROM message_logs
    WHERE twilio_message_sid IS NULL AND BINARY JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.sid')) = ?
      AND ${scopeSql} LIMIT 2 FOR UPDATE`, [sid, ...params]);
  const matches = [...canonical, ...legacy];
  if (!matches.length) return { disposition: 'pending' };
  const next = terminal.has(receipt.provider_status) ? receipt.provider_status
    : notifyreDeliveryOutcome(receipt.provider_status)?.status || receipt.provider_status;
  const row = matches.length === 1 ? matches[0] : null;
  let disposition = 'review';
  if (row && (terminal.has(next) || progress.has(next))) {
    const previous = row.delivery_status;
    if (previous === next || terminal.has(previous) || (progress.has(previous) && progress.get(previous) >= progress.get(next))) {
      disposition = 'retained';
    } else if (previous == null || progress.has(previous)) {
      await connection.execute('UPDATE message_logs SET delivery_status=? WHERE id=?', [next, row.id]);
      disposition = 'applied';
    }
  }
  return { disposition, messageLogId: row?.id ?? null, previous: row?.delivery_status };
}

// A provider lookup can update the same outbound message without creating a
// webhook receipt. Keep signed-event history and lookup provenance distinct.
export async function applyNotifyreLookup(row, status, database = pool) {
  return transaction(database, connection => updateNativeDelivery(connection, {
    agency_id: row.agency_id, sender_number: row.sender_number, number_id: row.number_id,
    recipient_hash: row.phone_hash, provider_sid: row.provider_sid, provider_status: status
  }));
}

async function reconcileLocked(connection, receipt) {
  const { disposition, messageLogId } = await updateNativeDelivery(connection, receipt);
  if (disposition === 'pending') {
    await connection.execute(`UPDATE notifyre_delivery_events SET attempts=attempts+1,
      next_attempt_at=TIMESTAMPADD(SECOND, LEAST(3600, 10 * POW(2, LEAST(attempts,9))), UTC_TIMESTAMP(6))
      WHERE event_key=?`, [receipt.event_key]);
    return 'pending';
  }
  await connection.execute(`UPDATE notifyre_delivery_events SET attempts=attempts+1,
    disposition=?, message_log_id=?, next_attempt_at=NULL WHERE event_key=?`, [disposition, messageLogId, receipt.event_key]);
  return disposition;
}

export async function acceptNotifyreDelivery(event, sender, database = pool) {
  const from = normalizeSmsPhone(event.from);
  const to = event.to == null ? null : normalizeSmsPhone(event.to);
  if (!from || (event.to != null && !to) || !Number.isSafeInteger(Number(sender.id)) || Number(sender.id) <= 0 ||
      !Number.isSafeInteger(Number(sender.agency_id)) || Number(sender.agency_id) <= 0 ||
      !/^notifyre:.+$/u.test(event.id) || Buffer.byteLength(event.id) > 255 ||
      !/^[a-z0-9 _-]{1,64}$/.test(event.status)) {
    throw Object.assign(new Error('Invalid Notifyre delivery identity.'), { status: 400 });
  }
  const key = hash(JSON.stringify([Number(sender.agency_id), Number(sender.id), from, to, event.id, event.status]));
  const legacyKey = hash(`sms_sent:${event.id}:${event.status}`).toString('hex');
  return transaction(database, async connection => {
    const [[historical]] = await connection.execute('SELECT completed_at FROM notifyre_webhook_receipts WHERE event_key=?', [legacyKey]);
    if (historical?.completed_at) return { duplicate: true };
    await connection.execute(`INSERT INTO notifyre_delivery_events
      (event_key, agency_id, number_id, sender_number, recipient_hash, provider_sid, provider_status)
      VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE event_key=notifyre_delivery_events.event_key`,
      [key, sender.agency_id, sender.id, from, to ? hash(to) : null, event.id, event.status]);
    const [[receipt]] = await connection.execute('SELECT * FROM notifyre_delivery_events WHERE event_key=? FOR UPDATE', [key]);
    if (receipt.disposition !== 'pending') return { duplicate: true };
    const disposition = await reconcileLocked(connection, receipt);
    return { ok: true, disposition, ...(receipt.attempts ? { duplicate: true } : {}) };
  });
}

// Each short transaction owns one due row. No provider client, queue dispatch,
// or delivery inference is involved. Other replicas skip work already locked.
export async function reconcilePendingNotifyreDeliveries({ limit = 20, database = pool } = {}) {
  let processed = 0;
  for (; processed < limit; processed++) {
    const found = await transaction(database, async connection => {
      const [[receipt]] = await connection.execute(`SELECT * FROM notifyre_delivery_events
        WHERE disposition='pending' AND next_attempt_at <= UTC_TIMESTAMP(6)
        ORDER BY next_attempt_at, event_key LIMIT 1 FOR UPDATE SKIP LOCKED`);
      if (!receipt) return false;
      await reconcileLocked(connection, receipt);
      return true;
    });
    if (!found) break;
  }
  return processed;
}
