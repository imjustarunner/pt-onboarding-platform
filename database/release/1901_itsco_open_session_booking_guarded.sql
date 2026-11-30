-- Exact source1901, guarded for one ITSCO policy row and canonical receipt.
-- Prior entries stay inside the source's append-only database history; no exports.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_bulk1901;
DELIMITER $$
CREATE PROCEDURE pt_release_bulk1901()
BEGIN
 DECLARE held INT DEFAULT 0;
 DECLARE receipt_count INT DEFAULT 0;
 DECLARE marker_present INT DEFAULT 0;
 DECLARE first_changed INT DEFAULT 0;
 DECLARE repeat_changed INT DEFAULT 0;
 DECLARE prior_revision BIGINT DEFAULT 0;
 DECLARE prior_history_length INT DEFAULT 0;
 DECLARE started DATETIME(6);
 DECLARE prior_flags LONGTEXT;
 DECLARE after_flags LONGTEXT;
 DECLARE prior_policy LONGTEXT;
 DECLARE prior_entries LONGTEXT;
 DECLARE prior_history LONGTEXT;
 DECLARE current_annotation LONGTEXT;
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
  ROLLBACK;
  IF held=1 THEN DO RELEASE_LOCK('pt_release_bulk1901'); END IF;
  RESIGNAL;
 END;
 IF DATABASE() IS NULL OR DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_WRONG_DATABASE'; END IF;
 IF VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_MYSQL8_REQUIRED'; END IF;
 SELECT GET_LOCK('pt_release_bulk1901',0) INTO held;
 IF COALESCE(held,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_LOCK_REQUIRED'; END IF;
 SET started=NOW(6);
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('agencies','migrations_log') AND engine='InnoDB')<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_TRANSACTIONAL_TABLES_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='migrations_log' AND ((column_name='migration_name' AND data_type='varchar') OR (column_name='success' AND data_type='tinyint') OR (column_name='executed_at' AND data_type='timestamp') OR (column_name='execution_time_ms' AND data_type='int') OR (column_name='error_message' AND data_type='text')))<>5 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_LEDGER_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='migration_name' AND non_unique=0 AND sub_part IS NULL AND seq_in_index=1 AND index_name IN (SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='migrations_log' GROUP BY index_name HAVING COUNT(*)=1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_LEDGER_UNIQUE_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1900_client_termination_transfers' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_PRIOR_RECEIPT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1901_' AND (migration_name<>'1901_itsco_open_session_booking' OR COALESCE(success,0)<>1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_HISTORY_CONFLICT'; END IF;
 SELECT COUNT(*) INTO receipt_count FROM migrations_log WHERE migration_name='1901_itsco_open_session_booking' AND success=1;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='agencies' AND column_name='feature_flags' AND data_type IN ('json','text','mediumtext','longtext'))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_FLAGS_STORAGE_INVALID'; END IF;
 START TRANSACTION;
 IF (SELECT COUNT(*) FROM agencies WHERE id=2 AND LOWER(slug)='itsco')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_EXACT_ITSCO_REQUIRED'; END IF;
 SELECT COALESCE(feature_flags,JSON_OBJECT()) INTO prior_flags FROM agencies WHERE id=2 AND LOWER(slug)='itsco' FOR UPDATE;
 IF COALESCE(JSON_VALID(prior_flags),0)<>1 OR JSON_TYPE(prior_flags)<>'OBJECT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_FLAGS_OBJECT_REQUIRED'; END IF;
 SET prior_policy=COALESCE(JSON_EXTRACT(prior_flags,'$.clientSessionBookingRollout'),JSON_OBJECT());
 IF JSON_TYPE(prior_policy)<>'OBJECT' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_POLICY_OBJECT_REQUIRED'; END IF;
 SET prior_entries=COALESCE(JSON_EXTRACT(prior_policy,'$.entries'),JSON_ARRAY());
 SET prior_history=COALESCE(JSON_EXTRACT(prior_policy,'$.history'),JSON_ARRAY());
 IF JSON_TYPE(prior_entries)<>'ARRAY' OR JSON_TYPE(prior_history)<>'ARRAY' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_HISTORY_ARRAY_REQUIRED'; END IF;
 IF JSON_EXTRACT(prior_policy,'$.revision') IS NOT NULL AND JSON_TYPE(JSON_EXTRACT(prior_policy,'$.revision'))<>'INTEGER' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_REVISION_INVALID'; END IF;
 SET prior_revision=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(prior_policy,'$.revision')),0);
 IF prior_revision<0 OR prior_revision>2147483646 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_REVISION_INVALID'; END IF;
 SET prior_history_length=JSON_LENGTH(prior_history);
 SET marker_present=COALESCE(JSON_UNQUOTE(JSON_EXTRACT(prior_policy,'$.bookingOpenRelease'))='2026-11-30-all-providers',0);
 IF marker_present<>(receipt_count=1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_RECEIPT_POLICY_MISMATCH'; END IF;
 IF marker_present=0 AND (SELECT COUNT(*) FROM JSON_TABLE(prior_history,'$[*]' COLUMNS(operation VARCHAR(128) PATH '$.operation' NULL ON EMPTY NULL ON ERROR)) AS h WHERE operation='1901_itsco_open_session_booking')<>0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_HISTORY_CONFLICT'; END IF;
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

 SET first_changed=ROW_COUNT();
 IF first_changed<>IF(marker_present=0,1,0) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_FIRST_ROW_COUNT_INVALID'; END IF;
 SELECT feature_flags INTO after_flags FROM agencies WHERE id=2;
 IF SHA2(CAST(JSON_REMOVE(after_flags,'$.clientSessionBookingRollout') AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(prior_flags,'$.clientSessionBookingRollout') AS CHAR),256) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_UNRELATED_SETTINGS_CHANGED'; END IF;
 IF SHA2(CAST(JSON_REMOVE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout'),'$.revision','$.enabledForAllProviders','$.providerActivationRequired','$.entries','$.history','$.bookingOpenRelease') AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(prior_policy,'$.revision','$.enabledForAllProviders','$.providerActivationRequired','$.entries','$.history','$.bookingOpenRelease') AS CHAR),256) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_UNRELATED_POLICY_CHANGED'; END IF;
 IF marker_present=0 THEN
  IF JSON_TYPE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.enabledForAllProviders'))<>'BOOLEAN' OR JSON_UNQUOTE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.enabledForAllProviders'))<>'true' OR JSON_TYPE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.providerActivationRequired'))<>'BOOLEAN' OR JSON_UNQUOTE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.providerActivationRequired'))<>'false' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_BOOLEAN_POLICY_INVALID'; END IF;
  IF JSON_UNQUOTE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.revision'))<>prior_revision+1 OR JSON_LENGTH(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.entries'))<>0 OR JSON_LENGTH(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.history'))<>prior_history_length+1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_REVISION_HISTORY_INVALID'; END IF;
  SET current_annotation=JSON_EXTRACT(after_flags,CONCAT('$.clientSessionBookingRollout.history[',prior_history_length,']'));
  IF JSON_UNQUOTE(JSON_EXTRACT(current_annotation,'$.operation'))<>'1901_itsco_open_session_booking' OR JSON_UNQUOTE(JSON_EXTRACT(current_annotation,'$.actorType'))<>'schema_migration' OR JSON_UNQUOTE(JSON_EXTRACT(current_annotation,'$.approvedBy'))<>'owner_request_2026-11-30' OR JSON_EXTRACT(current_annotation,'$.updatedByUserId') IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_ATTRIBUTION_INVALID'; END IF;
  IF SHA2(CAST(JSON_EXTRACT(current_annotation,'$.previousEntries') AS CHAR),256)<>SHA2(CAST(prior_entries AS CHAR),256) OR SHA2(CAST(JSON_REMOVE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.history'),CONCAT('$[',prior_history_length,']')) AS CHAR),256)<>SHA2(CAST(prior_history AS CHAR),256) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_PRIOR_HISTORY_CHANGED'; END IF;
 ELSE
  IF SHA2(CAST(after_flags AS CHAR),256)<>SHA2(CAST(prior_flags AS CHAR),256) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_LATER_POLICY_CHANGED'; END IF;
 END IF;
 IF (SELECT COUNT(*) FROM JSON_TABLE(JSON_EXTRACT(after_flags,'$.clientSessionBookingRollout.history'),'$[*]' COLUMNS(operation VARCHAR(128) PATH '$.operation' NULL ON EMPTY NULL ON ERROR)) AS h WHERE operation='1901_itsco_open_session_booking')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_SINGLE_ANNOTATION_REQUIRED'; END IF;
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

 SET repeat_changed=ROW_COUNT();
 IF repeat_changed<>0 OR (SELECT SHA2(CAST(feature_flags AS CHAR),256) FROM agencies WHERE id=2)<>SHA2(CAST(after_flags AS CHAR),256) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_REPEAT_CHANGED_POLICY'; END IF;
 IF receipt_count=0 THEN
  INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES('1901_itsco_open_session_booking',TIMESTAMPDIFF(MICROSECOND,started,NOW(6)) DIV 1000,1,NULL);
 END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1901_itsco_open_session_booking' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='BULK1901_CANONICAL_RECEIPT_FAILED'; END IF;
 COMMIT;
 DO RELEASE_LOCK('pt_release_bulk1901');
END$$
DELIMITER ;
CALL pt_release_bulk1901();
DROP PROCEDURE pt_release_bulk1901;
