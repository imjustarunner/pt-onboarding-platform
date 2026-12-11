// Canceled intake reservations retain their service code. Scheduling documentation is not an assessment.
export const intakeAttendancePredicate = `COALESCE(NULLIF(n.note_type,''), JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.noteType')), '') NOT IN
  ('APPOINTMENT_CHANGE','APPOINTMENT_WAIVER','MISSED_APPOINTMENT','NO_SHOW')
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.source')), '') <> 'appointment_change'`;
