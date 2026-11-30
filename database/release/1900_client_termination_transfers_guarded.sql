-- Release-only, additive migration1900. Original CREATE/ALTER statements are unchanged.
-- No chart, appointment, note, message, audit or existing cleanup-job row is updated.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_termination1900;
DELIMITER $$
CREATE PROCEDURE pt_release_termination1900()
BEGIN
 DECLARE held INT DEFAULT 0;
 DECLARE scopes INT DEFAULT 0;
 DECLARE started DATETIME(6);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
  ROLLBACK;
  IF held=1 THEN DO RELEASE_LOCK('pt_release_termination1900'); END IF;
  RESIGNAL;
 END;
 IF DATABASE() IS NULL OR DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_WRONG_DATABASE'; END IF;
 IF VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_MYSQL8_REQUIRED'; END IF;
 SELECT GET_LOCK('pt_release_termination1900',0) INTO held;
 IF COALESCE(held,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LOCK_REQUIRED'; END IF;
 SET started=NOW(6);
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='migrations_log' AND engine='InnoDB')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='migration_name' AND data_type='varchar')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='success' AND data_type='tinyint')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='executed_at' AND data_type='timestamp')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='execution_time_ms' AND data_type='int')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='error_message' AND data_type='text')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='migrations_log' AND column_name='migration_name' AND non_unique=0 AND sub_part IS NULL AND seq_in_index=1 AND index_name IN (SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='migrations_log' GROUP BY index_name HAVING COUNT(*)=1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_LEDGER_UNIQUE_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1898_appointment_virtual_rooms' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_PREVIOUS_RECEIPT_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1899_appointment_booking_jobs' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_PREVIOUS_RECEIPT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1900_' AND (migration_name<>'1900_client_termination_transfers' OR COALESCE(success,0)<>1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_HISTORY_CONFLICT'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND engine='InnoDB')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_EXISTING_JOBS_REQUIRED'; END IF;
 SELECT COUNT(*) INTO scopes FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name IN ('scope_agency_id','scope_provider_user_id');
 IF scopes NOT IN (0,2) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_PARTIAL_SCOPE_COLUMNS'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs')<>8+scopes THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_JOBS_COLUMNS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='id' AND data_type='bigint' AND is_nullable='NO' AND column_type LIKE '%unsigned%' AND extra LIKE '%auto_increment%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='client_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_CLIENT_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='actor_user_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_ACTOR_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='cutoff_at' AND data_type='datetime' AND is_nullable='NO' AND LOWER(column_default) IN ('current_timestamp','current_timestamp()'))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_CUTOFF_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='completed_at' AND data_type='datetime' AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_COMPLETED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='attempts' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%' AND column_default='0')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_ATTEMPTS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='last_error_code' AND data_type='varchar' AND is_nullable='YES' AND character_maximum_length=100)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_LAST_ERROR_CODE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='closure_reason' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=80 AND column_default='Client terminated')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_CLOSURE_REASON_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND index_name='PRIMARY')<>1 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND index_name='PRIMARY' AND non_unique=0 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='id')))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_PRIMARY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND index_name='pending_termination')<>2 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND index_name='pending_termination' AND non_unique=1 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='completed_at') OR (seq_in_index=2 AND column_name='id')))<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_PENDING_TERMINATION_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND index_name='client_pending_termination')<>2 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND index_name='client_pending_termination' AND non_unique=1 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='client_id') OR (seq_in_index=2 AND column_name='completed_at')))<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_CLIENT_PENDING_TERMINATION_INVALID'; END IF;
 IF scopes=2 THEN
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='scope_agency_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_SCOPE_AGENCY_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='scope_provider_user_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_SCOPE_PROVIDER_USER_ID_INVALID'; END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1900_client_termination_transfers' AND success=1) AND (scopes<>2 OR (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='client_termination_workflows')<>1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_RECEIPT_SCHEMA_MISMATCH'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='client_termination_workflows') THEN
CREATE TABLE client_termination_workflows (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_key VARCHAR(36) NOT NULL,
  client_id INT NOT NULL,
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  initiated_by_user_id INT NOT NULL,
  destination VARCHAR(24) NOT NULL,
  reason_enc LONGTEXT NOT NULL,
  transfer_note_enc LONGTEXT NULL,
  schedule_snapshot_json JSON NOT NULL,
  exchange_preferences_json LONGTEXT NULL,
  target_provider_user_id INT NULL,
  exchange_listing_id BIGINT UNSIGNED NULL,
  referral_pending TINYINT(1) NOT NULL DEFAULT 0,
  note_required TINYINT(1) NOT NULL DEFAULT 1,
  note_exemption_enc LONGTEXT NULL,
  work_queue_key VARCHAR(96) NULL,
  clinical_note_id BIGINT UNSIGNED NULL,
  schedule_job_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  UNIQUE KEY termination_request (agency_id,request_key),
  KEY client_transition (client_id,agency_id,id),
  KEY provider_transition (provider_user_id,completed_at)
) ENGINE=InnoDB;
 END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND engine='InnoDB')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_WORKFLOW_ENGINE_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows')<>21 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_WORKFLOW_COLUMNS_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='id' AND data_type='bigint' AND is_nullable='NO' AND column_type LIKE '%unsigned%' AND extra LIKE '%auto_increment%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='request_key' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=36)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_REQUEST_KEY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='client_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_CLIENT_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='agency_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_AGENCY_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='provider_user_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_PROVIDER_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='initiated_by_user_id' AND data_type='int' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_INITIATED_BY_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='destination' AND data_type='varchar' AND is_nullable='NO' AND character_maximum_length=24)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_DESTINATION_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='reason_enc' AND data_type='longtext' AND is_nullable='NO')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_REASON_ENC_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='transfer_note_enc' AND data_type='longtext' AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_TRANSFER_NOTE_ENC_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='schedule_snapshot_json' AND data_type='json' AND is_nullable='NO')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_SCHEDULE_SNAPSHOT_JSON_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='exchange_preferences_json' AND data_type='longtext' AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_EXCHANGE_PREFERENCES_JSON_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='target_provider_user_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_TARGET_PROVIDER_USER_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='exchange_listing_id' AND data_type='bigint' AND is_nullable='YES' AND column_type LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_EXCHANGE_LISTING_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='referral_pending' AND data_type='tinyint' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%' AND column_default='0')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_REFERRAL_PENDING_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='note_required' AND data_type='tinyint' AND is_nullable='NO' AND column_type NOT LIKE '%unsigned%' AND column_default='1')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_NOTE_REQUIRED_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='note_exemption_enc' AND data_type='longtext' AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_NOTE_EXEMPTION_ENC_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='work_queue_key' AND data_type='varchar' AND is_nullable='YES' AND character_maximum_length=96)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_WORK_QUEUE_KEY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='clinical_note_id' AND data_type='bigint' AND is_nullable='YES' AND column_type LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_CLINICAL_NOTE_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='schedule_job_id' AND data_type='bigint' AND is_nullable='YES' AND column_type LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_SCHEDULE_JOB_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='created_at' AND data_type='datetime' AND is_nullable='NO' AND LOWER(column_default) IN ('current_timestamp','current_timestamp()'))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_CREATED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND column_name='completed_at' AND data_type='datetime' AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_COMPLETED_AT_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='PRIMARY')<>1 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='PRIMARY' AND non_unique=0 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='id')))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_PRIMARY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='termination_request')<>2 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='termination_request' AND non_unique=0 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='agency_id') OR (seq_in_index=2 AND column_name='request_key')))<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_TERMINATION_REQUEST_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='client_transition')<>3 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='client_transition' AND non_unique=1 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='client_id') OR (seq_in_index=2 AND column_name='agency_id') OR (seq_in_index=3 AND column_name='id')))<>3 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_CLIENT_TRANSITION_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='provider_transition')<>2 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='client_termination_workflows' AND index_name='provider_transition' AND non_unique=1 AND sub_part IS NULL AND ((seq_in_index=1 AND column_name='provider_user_id') OR (seq_in_index=2 AND column_name='completed_at')))<>2 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_INDEX_PROVIDER_TRANSITION_INVALID'; END IF;
 IF scopes=0 THEN
ALTER TABLE client_schedule_termination_jobs
  ADD COLUMN scope_agency_id INT NULL,
  ADD COLUMN scope_provider_user_id INT NULL;
 END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='scope_agency_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_SCOPE_AGENCY_ID_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='client_schedule_termination_jobs' AND column_name='scope_provider_user_id' AND data_type='int' AND is_nullable='YES' AND column_type NOT LIKE '%unsigned%')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_COLUMN_SCOPE_PROVIDER_USER_ID_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1900_client_termination_transfers' AND success=1) THEN
  START TRANSACTION;
  INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)
   VALUES('1900_client_termination_transfers',TIMESTAMPDIFF(MICROSECOND,started,NOW(6)) DIV 1000,1,NULL);
  COMMIT;
 END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1900_client_termination_transfers' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='TERMINATION1900_CANONICAL_RECEIPT_FAILED'; END IF;
 DO RELEASE_LOCK('pt_release_termination1900');
END$$
DELIMITER ;
CALL pt_release_termination1900();
DROP PROCEDURE pt_release_termination1900;
