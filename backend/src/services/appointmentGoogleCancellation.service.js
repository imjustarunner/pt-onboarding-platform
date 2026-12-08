import pool from '../config/database.js';
import OfficeEvent from '../models/OfficeEvent.model.js';
import Google from './googleCalendar.service.js';

const pendingCopy = `e.status='CANCELLED' AND e.google_sync_status='PENDING'
  AND e.google_provider_event_id=JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.cancelledAppointmentGoogleCopy'))`;

// A cancellation names its specific remote copy. Keep that identity through a failed or disabled sync.
export async function removeCancelledAppointmentOfficeCopies({ db = pool, google = Google,
  lock = (row, work) => OfficeEvent.withRoomSlotLock({ roomId: row.room_id }, work) } = {}) {
  const [rows] = await db.execute(`SELECT e.id,e.room_id FROM office_events e WHERE ${pendingCopy}
    AND COALESCE(CAST(JSON_UNQUOTE(JSON_EXTRACT(e.session_context_json,'$.cancelledAppointmentGoogleRetryAfter')) AS UNSIGNED),0)<=UNIX_TIMESTAMP()
    ORDER BY e.updated_at,e.id LIMIT 50`);
  let removed = 0;
  for (const row of rows) {
    try {
      removed += await lock(row, async conn => {
        const [[current]] = await conn.execute(`SELECT e.google_provider_event_id,e.google_provider_calendar_id
          FROM office_events e WHERE e.id=? AND e.room_id=? AND ${pendingCopy}
            AND NOT EXISTS (SELECT 1 FROM office_events active WHERE active.status='BOOKED'
              AND active.google_provider_calendar_id=e.google_provider_calendar_id AND active.google_provider_event_id=e.google_provider_event_id)
          FOR UPDATE`, [row.id, row.room_id]);
        const result = current && await google.deleteEvent({ subjectEmail: current.google_provider_calendar_id,
          eventId: current.google_provider_event_id, sendUpdates: 'none' });
        if (!result?.ok) {
          // Defer unavailable or still-shared copies so later batches can make progress.
          await conn.execute(`UPDATE office_events e SET session_context_json=JSON_SET(session_context_json,
            '$.cancelledAppointmentGoogleRetryAfter',UNIX_TIMESTAMP()+600) WHERE e.id=? AND ${pendingCopy}`, [row.id]);
          return 0;
        }
        const [saved] = await conn.execute(`UPDATE office_events SET google_provider_event_id=NULL,google_sync_status='SYNCED',
          google_sync_error=NULL,google_synced_at=NOW(),session_context_json=JSON_REMOVE(session_context_json,'$.cancelledAppointmentGoogleCopy','$.cancelledAppointmentGoogleRetryAfter')
          WHERE id=? AND status='CANCELLED' AND google_provider_calendar_id=? AND google_provider_event_id=?`,
        [row.id, current.google_provider_calendar_id, current.google_provider_event_id]);
        return saved.affectedRows;
      });
    } catch (error) {
      console.warn('[office calendar] Removal pending', row.id, error.code || 'retry');
    }
  }
  return removed;
}
