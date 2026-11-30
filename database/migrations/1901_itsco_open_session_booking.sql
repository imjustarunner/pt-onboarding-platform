-- Owner-authorized Nov 30 rollout: all active ITSCO care providers may book.
-- This changes scheduling policy only; credentials, roles, conversion and login
-- settings are untouched. Preserve prior entries and audit history verbatim.
UPDATE agencies
SET feature_flags = JSON_SET(COALESCE(feature_flags, JSON_OBJECT()),
  '$.clientSessionBookingRollout', JSON_MERGE_PATCH(
    COALESCE(JSON_EXTRACT(feature_flags, '$.clientSessionBookingRollout'), JSON_OBJECT()),
    JSON_OBJECT(
      'revision', COALESCE(JSON_EXTRACT(feature_flags, '$.clientSessionBookingRollout.revision'), 0) + 1,
      'enabledForAllProviders', JSON_EXTRACT('true', '$'),
      'providerActivationRequired', JSON_EXTRACT('false', '$'),
      'entries', JSON_ARRAY(),
      'history', JSON_ARRAY_APPEND(
        COALESCE(JSON_EXTRACT(feature_flags, '$.clientSessionBookingRollout.history'), JSON_ARRAY()), '$',
        JSON_OBJECT('operation', '1901_itsco_open_session_booking',
          'actorType', 'schema_migration', 'approvedBy', 'owner_request_2026-11-30',
          'recordedAt', DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m-%dT%H:%i:%sZ'),
          'previousEntries', COALESCE(JSON_EXTRACT(feature_flags, '$.clientSessionBookingRollout.entries'), JSON_ARRAY()),
          'note', 'Open booking for all active client-facing ITSCO providers; account conversion tracked separately.')),
      'bookingOpenRelease', '2026-11-30-all-providers')))
WHERE id = 2 AND LOWER(slug) = 'itsco'
  AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(feature_flags, '$.clientSessionBookingRollout.bookingOpenRelease')), '') <> '2026-11-30-all-providers';
