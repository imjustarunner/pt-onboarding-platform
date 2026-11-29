import pool from '../config/database.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';

export const APPOINTMENT_REPLY_TEXTS = Object.freeze({
  confirm: { purpose: 'appointment_confirmations', keyword: 'NOCONFIRM', label: 'appointment confirmation texts' },
  cancel: { purpose: 'appointment_cancellations', keyword: 'NOCANCEL', label: 'appointment cancellation texts' }
});

function target(agencyId, phone) {
  const recipient = normalizeSmsPhone(phone);
  return Number(agencyId) > 0 && recipient ? [`agency:${Number(agencyId)}`, recipient] : null;
}

export async function appointmentReplyTextPreferences(agencyId, phone, db = pool) {
  const recipient = target(agencyId, phone);
  if (!recipient) return null;
  const [rows] = await db.execute(`SELECT purpose, status FROM sms_recipient_permissions
    WHERE scope_key=? AND phone=? AND purpose IN (?,?)`,
  [...recipient, APPOINTMENT_REPLY_TEXTS.confirm.purpose, APPOINTMENT_REPLY_TEXTS.cancel.purpose]);
  return Object.fromEntries(Object.entries(APPOINTMENT_REPLY_TEXTS).map(([key, type]) => [
    key, !rows.some(row => row.purpose === type.purpose && row.status === 'opted_out')
  ]));
}

// These are category preferences. They never create carrier or program consent.
export async function saveAppointmentReplyTextPreferences({ agencyId, phone, choices, evidence }, database = null) {
  const recipient = target(agencyId, phone);
  const entries = Object.entries(choices || {});
  if (!recipient || !evidence?.source || !entries.length ||
      entries.some(([key, enabled]) => !Object.hasOwn(APPOINTMENT_REPLY_TEXTS, key) || typeof enabled !== 'boolean')) {
    throw Object.assign(new Error('Choose valid appointment text preferences for your saved phone.'), { status: 400 });
  }

  const db = database || await pool.getConnection();
  try {
    if (!database) await db.beginTransaction();
    let written = false;
    for (const [key, enabled] of entries) {
      const values = [...recipient, APPOINTMENT_REPLY_TEXTS[key].purpose, enabled ? 'opted_in' : 'opted_out', JSON.stringify(evidence)];
      // A replayed carrier event must not overwrite a more recent saved choice.
      const [event] = await db.execute(`INSERT IGNORE INTO sms_permission_events
        (scope_key, phone, purpose, status, evidence_json, provider_message_id) VALUES (?,?,?,?,?,?)`,
      [...values, evidence.messageId || null]);
      if (!event.affectedRows) continue;
      await db.execute(`INSERT INTO sms_recipient_permissions (scope_key, phone, purpose, status, evidence_json, expires_at)
        VALUES (?,?,?,?,?,NULL) ON DUPLICATE KEY UPDATE status=VALUES(status),
        evidence_json=VALUES(evidence_json), expires_at=NULL, updated_at=CURRENT_TIMESTAMP`, values);
      written = true;
    }
    if (!database) await db.commit();
    return written;
  } catch (error) {
    if (!database) await db.rollback();
    throw error;
  } finally {
    if (!database) db.release();
  }
}
