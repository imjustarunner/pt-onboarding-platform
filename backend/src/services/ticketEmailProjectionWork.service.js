/** Durable exact-ticket projection journal. Source triggers advance revision
 * in the source transaction. A worker never sends email. A generation is
 * complete only if that exact generation was reconciled successfully. */
const positive = v => Number.isSafeInteger(Number(v)) && Number(v) > 0;
const generation = v => /^\d+$/.test(String(v)) && String(v) !== '0';

export async function readTicketProjectionWork(database, ticketId, agencyId) {
  if (!positive(ticketId) || !positive(agencyId)) return null;
  const [[row]] = await database.execute(`SELECT w.ticket_id, CAST(w.revision AS CHAR) AS revision,
      CAST(w.projected_revision AS CHAR) AS projected_revision, w.last_success_at, w.failures
    FROM conversa_ticket_projection_work w JOIN support_tickets t ON t.id=w.ticket_id
    WHERE w.ticket_id=? AND t.agency_id=? AND (t.source_channel='email' OR
      (t.source_channel='public_web' AND t.source_email_from IS NOT NULL AND COALESCE(t.created_by_source_key,'')<>'office_kiosk_support'))`, [ticketId,agencyId]);
  return row || null;
}

export async function finishTicketProjection(database, { ticketId, agencyId, revision, completed }) {
  if (!positive(ticketId) || !positive(agencyId) || !generation(revision)) throw new Error('Invalid projection generation');
  // A newer canonical write or another successful worker wins. Older attempts
  // can neither certify the newer generation nor delay its processing.
  const sql = completed
    ? `UPDATE conversa_ticket_projection_work w JOIN support_tickets t ON t.id=w.ticket_id
      SET w.projected_revision=w.revision,w.last_success_at=UTC_TIMESTAMP(6),w.failures=0,w.next_attempt_at=NULL
      WHERE w.ticket_id=? AND t.agency_id=? AND w.revision=? AND w.projected_revision<w.revision`
    : `UPDATE conversa_ticket_projection_work w JOIN support_tickets t ON t.id=w.ticket_id
      SET w.failures=LEAST(w.failures+1,1000000),w.next_attempt_at=DATE_ADD(UTC_TIMESTAMP(6),INTERVAL 60 SECOND)
      WHERE w.ticket_id=? AND t.agency_id=? AND w.revision=? AND w.projected_revision<w.revision`;
  const [result] = await database.execute(sql,[ticketId,agencyId,String(revision)]);
  return Number(result?.affectedRows) === 1;
}

/** Bounded, replayable, exact-resource reconciliation. The existing adapter's
 * per-ticket MySQL lock is the execution fence; a skipped lock is not success.
 * Multiple workers may see the same row. CAS prevents a stale completion. */
export async function drainTicketProjectionWork({ limit = 10 } = {}, { database, syncTicket } = {}) {
  const db = database || (await import('../config/database.js')).default;
  const sync = syncTicket || (await import('./ticketEmailInboxAdapter.service.js')).syncEmailTicketsToInbox;
  const take = Math.max(1, Math.min(25, Math.trunc(Number(limit) || 10)));
  const [rows] = await db.execute(`SELECT w.ticket_id, t.agency_id, CAST(w.revision AS CHAR) AS revision
    FROM conversa_ticket_projection_work w JOIN support_tickets t ON t.id=w.ticket_id
    WHERE w.projected_revision<w.revision AND w.next_attempt_at<=UTC_TIMESTAMP(6)
      AND t.agency_id IS NOT NULL AND (t.source_channel='email' OR
        (t.source_channel='public_web' AND t.source_email_from IS NOT NULL AND COALESCE(t.created_by_source_key,'')<>'office_kiosk_support'))
    ORDER BY w.next_attempt_at,w.ticket_id LIMIT ${take}`);
  const summary = { checked: rows.length, completed: 0, deferred: 0, superseded: 0, recordingFailed: 0 };
  for (const row of rows) {
    let completed = false;
    try {
      const result = await sync({ agencyId: Number(row.agency_id), ticketId: Number(row.ticket_id), limit: 1, lockWaitSeconds: 0, verifyHistory: true });
      completed = Array.isArray(result?.completedTicketIds) && result.completedTicketIds.some(id => Number(id) === Number(row.ticket_id));
    } catch { /* dirty generation stays recoverable; no transport work */ }
    try {
      const current = await finishTicketProjection(db, { ticketId: row.ticket_id, agencyId: row.agency_id, revision: row.revision, completed });
      if (!current) summary.superseded++;
      else if (completed) summary.completed++;
      else summary.deferred++;
    } catch { summary.recordingFailed++; }
  }
  return summary;
}
