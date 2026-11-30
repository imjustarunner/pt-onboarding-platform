-- Release-only wrapper: unchanged sources 1898 then 1899 with metadata checks and canonical receipts.
-- No production records are exported; existing appointments and schedules are never written.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_rooms_jobs_1898_1899;
DELIMITER $$
CREATE PROCEDURE pt_release_rooms_jobs_1898_1899()
BEGIN
 DECLARE lock_acquired INT DEFAULT 0;
 DECLARE started DATETIME(6);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
  ROLLBACK;
  IF lock_acquired=1 THEN DO RELEASE_LOCK('pt_release_rooms_jobs_1898_1899'); END IF;
  RESIGNAL;
 END;
 IF DATABASE() IS NULL OR DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_WRONG_DATABASE'; END IF;
 IF VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_MYSQL8_REQUIRED'; END IF;
 SELECT GET_LOCK('pt_release_rooms_jobs_1898_1899',0) INTO lock_acquired;
 IF COALESCE(lock_acquired,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_RELEASE_LOCK_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='migrations_log' AND engine='InnoDB')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_CANONICAL_LEDGER_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1897_appointment_series_end_dates' AND success=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_PREVIOUS_RECEIPT_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('appointments','appointment_participants','provider_schedule_events','office_events','guardian_service_cancellations','school_schedule_appointment_links'))<>6
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_EXISTING_TABLES_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND trigger_name='school_schedule_slot_identity_detach' AND event_object_table='soft_schedule_slots' AND event_manipulation='UPDATE')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_SCHOOL1786_TRIGGER_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1898_' AND (migration_name<>'1898_appointment_virtual_rooms' OR COALESCE(success,0)<>1))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_HISTORY_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1898_appointment_virtual_rooms' AND success=1) AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_RECEIPT_SCHEMA_MISMATCH'; END IF;
 SET started=NOW(6);
-- Append-only room history. A room belongs to one agency/provider/client series.
-- Does not generate links, send messages, or alter existing appointments.
CREATE TABLE IF NOT EXISTS appointment_virtual_rooms (
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  client_id INT NOT NULL,
  series_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision INT NOT NULL,
  effective_from DATETIME(3) NOT NULL,
  room_type ENUM('google_meet','doxy') NOT NULL,
  room_url VARCHAR(2048) NOT NULL,
  space_name VARCHAR(255) NULL,
  organizer_email VARCHAR(255) NULL,
  created_by_user_id INT NULL,
  actor_kind ENUM('authenticated_staff','scheduling_service') NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (agency_id,provider_user_id,client_id,series_key,revision)
);

 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND engine='InnoDB')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_TABLE_ENGINE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms')<>13
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMNS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='agency_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_AGENCY_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='provider_user_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_PROVIDER_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='client_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_CLIENT_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='series_key' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=128 AND character_set_name='ascii' AND collation_name='ascii_bin')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_SERIES_KEY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='revision' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_REVISION_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='effective_from' AND data_type='datetime' AND is_nullable='NO' AND datetime_precision=3)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_EFFECTIVE_FROM_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='room_type' AND data_type='enum' AND is_nullable='NO' AND column_type='enum(''google_meet'',''doxy'')')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_ROOM_TYPE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='room_url' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=2048)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_ROOM_URL_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='space_name' AND data_type='varchar' AND is_nullable='YES' AND character_maximum_length=255)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_SPACE_NAME_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='organizer_email' AND data_type='varchar' AND is_nullable='YES' AND character_maximum_length=255)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_ORGANIZER_EMAIL_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='created_by_user_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_CREATED_BY_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='actor_kind' AND data_type='enum' AND is_nullable='NO' AND column_type='enum(''authenticated_staff'',''scheduling_service'')')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_ACTOR_KIND_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='created_at' AND data_type='timestamp' AND is_nullable='NO' AND datetime_precision=3)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_COLUMN_CREATED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND index_name='PRIMARY')<>5 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND index_name='PRIMARY' AND non_unique=0 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='agency_id') OR (seq_in_index=2 AND column_name='provider_user_id') OR (seq_in_index=3 AND column_name='client_id') OR (seq_in_index=4 AND column_name='series_key') OR (seq_in_index=5 AND column_name='revision')))<>5
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_INDEX_PRIMARY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='created_at' AND LOWER(column_default)='current_timestamp(3)')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_DEFAULT_CREATED_AT_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1898_appointment_virtual_rooms' AND success=1) THEN
  START TRANSACTION;
  INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)
  VALUES('1898_appointment_virtual_rooms',TIMESTAMPDIFF(MICROSECOND,started,NOW(6)) DIV 1000,1,NULL);
  COMMIT;
 END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1898_appointment_virtual_rooms' AND success=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1898_CANONICAL_RECEIPT_FAILED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1899_' AND (migration_name<>'1899_appointment_booking_jobs' OR COALESCE(success,0)<>1))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_HISTORY_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1899_appointment_booking_jobs' AND success=1) AND (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_RECEIPT_SCHEMA_MISMATCH'; END IF;
 SET started=NOW(6);
-- Durable progress for canonical appointments (virtual and non-office in-person).
CREATE TABLE IF NOT EXISTS appointment_booking_jobs (
 id CHAR(36) PRIMARY KEY,
 request_id CHAR(36) NOT NULL,
 agency_id INT NOT NULL,
 provider_user_id INT NOT NULL,
 created_by_user_id INT NOT NULL,
 status ENUM('queued','processing','completed','failed') NOT NULL DEFAULT 'queued',
 phase VARCHAR(32) NOT NULL DEFAULT 'preparing',
 total_count INT NOT NULL,
 completed_count INT NOT NULL DEFAULT 0,
 input_encrypted LONGTEXT NOT NULL,
 result_json JSON NULL,
 error_message VARCHAR(500) NULL,
 lease_token CHAR(36) NULL,
 lease_until DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY request_once (created_by_user_id,request_id),
 KEY pending_jobs (status,created_at)
);

 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND engine='InnoDB')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_TABLE_ENGINE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs')<>16
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMNS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='id' AND data_type='char' AND is_nullable='NO' AND character_maximum_length=36)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='request_id' AND data_type='char' AND is_nullable='NO' AND character_maximum_length=36)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_REQUEST_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='agency_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_AGENCY_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='provider_user_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_PROVIDER_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='created_by_user_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_CREATED_BY_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='status' AND data_type='enum' AND is_nullable='NO' AND column_type='enum(''queued'',''processing'',''completed'',''failed'')')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_STATUS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='phase' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=32)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_PHASE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='total_count' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_TOTAL_COUNT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='completed_count' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_COMPLETED_COUNT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='input_encrypted' AND data_type='longtext' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_INPUT_ENCRYPTED_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='result_json' AND data_type='json' AND is_nullable='YES')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_RESULT_JSON_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='error_message' AND data_type='varchar' AND is_nullable='YES' AND character_maximum_length=500)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_ERROR_MESSAGE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='lease_token' AND data_type='char' AND is_nullable='YES' AND character_maximum_length=36)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_LEASE_TOKEN_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='lease_until' AND data_type='datetime' AND is_nullable='YES')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_LEASE_UNTIL_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='created_at' AND data_type='timestamp' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_CREATED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='updated_at' AND data_type='timestamp' AND is_nullable='NO')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_COLUMN_UPDATED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND index_name='PRIMARY')<>1 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND index_name='PRIMARY' AND non_unique=0 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='id')))<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_INDEX_PRIMARY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND index_name='request_once')<>2 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND index_name='request_once' AND non_unique=0 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='created_by_user_id') OR (seq_in_index=2 AND column_name='request_id')))<>2
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_INDEX_REQUEST_ONCE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND index_name='pending_jobs')<>2 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND index_name='pending_jobs' AND non_unique=1 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='status') OR (seq_in_index=2 AND column_name='created_at')))<>2
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_INDEX_PENDING_JOBS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='status' AND column_default='queued')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_DEFAULT_STATUS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='phase' AND column_default='preparing')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_DEFAULT_PHASE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='completed_count' AND column_default='0')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_DEFAULT_COMPLETED_COUNT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='created_at' AND LOWER(column_default) IN ('current_timestamp','current_timestamp()'))<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_DEFAULT_CREATED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_booking_jobs' AND column_name='updated_at' AND LOWER(column_default) IN ('current_timestamp','current_timestamp()') AND LOWER(extra) LIKE '%on update current_timestamp%')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_DEFAULT_UPDATED_AT_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1899_appointment_booking_jobs' AND success=1) THEN
  START TRANSACTION;
  INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)
  VALUES('1899_appointment_booking_jobs',TIMESTAMPDIFF(MICROSECOND,started,NOW(6)) DIV 1000,1,NULL);
  COMMIT;
 END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1899_appointment_booking_jobs' AND success=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='ROOMS_JOBS_1899_CANONICAL_RECEIPT_FAILED'; END IF;
 DO RELEASE_LOCK('pt_release_rooms_jobs_1898_1899');
END$$
DELIMITER ;
CALL pt_release_rooms_jobs_1898_1899();
DROP PROCEDURE pt_release_rooms_jobs_1898_1899;
