-- Release-only wrapper: exact source 1897, metadata postchecks and canonical receipt.
-- No production records are exported; existing appointments and schedules are never written.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_series_1897;
DELIMITER $$
CREATE PROCEDURE pt_release_series_1897()
BEGIN
 DECLARE lock_acquired INT DEFAULT 0;
 DECLARE started DATETIME(6);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
  ROLLBACK;
  IF lock_acquired=1 THEN DO RELEASE_LOCK('pt_release_series_1897'); END IF;
  RESIGNAL;
 END;
 IF DATABASE() IS NULL OR DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_WRONG_DATABASE'; END IF;
 IF VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_MYSQL8_REQUIRED'; END IF;
 SELECT GET_LOCK('pt_release_series_1897',0) INTO lock_acquired;
 IF COALESCE(lock_acquired,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_RELEASE_LOCK_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='migrations_log' AND engine='InnoDB')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_CANONICAL_LEDGER_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1896_kimi_support_group_routing' AND success=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_PREVIOUS_RECEIPT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1897_' AND (migration_name<>'1897_appointment_series_end_dates' OR success<>1))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_HISTORY_CONFLICT'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('appointments','appointment_participants','provider_schedule_events','office_events','guardian_service_cancellations','school_schedule_appointment_links'))<>6
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_EXISTING_TABLES_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND trigger_name='school_schedule_slot_identity_detach' AND event_object_table='soft_schedule_slots' AND event_manipulation='UPDATE')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_SCHOOL1786_TRIGGER_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1897_appointment_series_end_dates' AND success=1)
  AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_RECEIPT_SCHEMA_MISMATCH'; END IF;
 SET started=NOW(6);
-- Exact source 1897 begins.
-- Persist the staff-selected end date independently of the last occurrence.
-- This migration creates no appointments and changes no existing schedules.
CREATE TABLE IF NOT EXISTS appointment_series_end_dates (
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  series_key VARCHAR(128) NOT NULL,
  until_date DATE NOT NULL,
  revision INT NOT NULL DEFAULT 1,
  cancellation_operation_id CHAR(36) NULL,
  cancellation_appointment_id INT NULL,
  updated_by_user_id INT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (agency_id, provider_user_id, series_key)
);

-- Exact source 1897 ends.
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND engine='InnoDB')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_TABLE_ENGINE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates')<>9
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMNS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='agency_id' AND data_type='int' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_AGENCY_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='provider_user_id' AND data_type='int' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_PROVIDER_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='series_key' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=128)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_SERIES_KEY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='until_date' AND data_type='date' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_UNTIL_DATE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='revision' AND data_type='int' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_REVISION_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='cancellation_operation_id' AND data_type='char' AND is_nullable='YES' AND character_maximum_length=36)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_CANCELLATION_OPERATION_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='cancellation_appointment_id' AND data_type='int' AND is_nullable='YES')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_CANCELLATION_APPOINTMENT_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='updated_by_user_id' AND data_type='int' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_UPDATED_BY_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='updated_at' AND data_type='timestamp' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_COLUMN_UPDATED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND index_name='PRIMARY')<>3
 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND index_name='PRIMARY' AND sub_part IS NULL
   AND ((seq_in_index=1 AND column_name='agency_id')OR(seq_in_index=2 AND column_name='provider_user_id')OR(seq_in_index=3 AND column_name='series_key')))<>3
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_PRIMARY_KEY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='revision' AND column_default='1')<>1
 OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_series_end_dates' AND column_name='updated_at' AND LOWER(column_default) IN ('current_timestamp','current_timestamp()') AND LOWER(extra) LIKE '%on update current_timestamp%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_DEFAULTS_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1897_appointment_series_end_dates' AND success=1) THEN
  START TRANSACTION;
  INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)
  VALUES('1897_appointment_series_end_dates',TIMESTAMPDIFF(MICROSECOND,started,NOW(6)) DIV 1000,1,NULL);
  COMMIT;
 END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1897_appointment_series_end_dates' AND success=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='SERIES1897_CANONICAL_RECEIPT_FAILED'; END IF;
 DO RELEASE_LOCK('pt_release_series_1897');
END$$
DELIMITER ;
CALL pt_release_series_1897();
DROP PROCEDURE pt_release_series_1897;
