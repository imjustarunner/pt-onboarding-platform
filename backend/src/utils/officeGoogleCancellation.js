// Save the exact linked copy in the same update that cancels the office occurrence.
export const markOfficeCopyForRemoval = `google_sync_status=IF(google_provider_event_id IS NOT NULL,'PENDING',google_sync_status),
  session_context_json=IF(google_provider_event_id IS NULL,session_context_json,
    JSON_SET(COALESCE(session_context_json,JSON_OBJECT()),'$.cancelledAppointmentGoogleCopy',google_provider_event_id))`;
