import clinicalPool from '../config/clinicalDatabase.js';

// Apply signature locks to already-authorized calendar rows. Never infer a lock
// from the scheduled clock: an unsigned visit may need a time correction.
export async function applyAppointmentCalendarLocks(groups, db = clinicalPool) {
  const rows = Object.values(groups).flat().filter(row => Number(row.appointmentId) > 0);
  const ids = [...new Set(rows.map(row => Number(row.appointmentId)))];
  if (!ids.length) return groups;
  const signed = new Set();
  for (let offset = 0; offset < ids.length; offset += 250) {
    const batch = ids.slice(offset, offset + 250);
    const [notes] = await db.execute(`SELECT DISTINCT s.appointment_id,s.agency_id FROM clinical_sessions s
      JOIN clinical_notes n ON n.clinical_session_id=s.id
      WHERE s.appointment_id IN (${batch.map(() => '?').join(',')})
        AND n.is_deleted=0 AND n.provider_signed_at IS NOT NULL`, batch);
    for (const note of notes) signed.add(`${Number(note.agency_id)}:${Number(note.appointment_id)}`);
  }
  return Object.fromEntries(Object.entries(groups).map(([key, items]) => [key, items.map(row => {
    const agencyId = Number(row.appointmentAgencyId || row.agencyId || row.agency_id);
    if (!signed.has(`${agencyId}:${Number(row.appointmentId)}`)) return row;
    return {...row, hasSignedNote:true, canEdit:false, canReschedule:false, draggable:false};
  })]));
}
