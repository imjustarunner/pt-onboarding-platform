-- Exact additive source1903 applied twice. MySQL8 DDL auto-commits;
-- no table/data is dropped on failure, retry or application rollback.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_drafts1903;
DELIMITER $$
CREATE PROCEDURE pt_release_drafts1903()
BEGIN
 DECLARE held INT DEFAULT 0;
 DECLARE already_present INT DEFAULT 0;
 DECLARE prior_rows BIGINT DEFAULT 0;
 DECLARE after_rows BIGINT DEFAULT 0;
 DECLARE receipt_count INT DEFAULT 0;
 DECLARE started DATETIME(6);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN IF held=1 THEN DO RELEASE_LOCK('pt_release_drafts1903');END IF;RESIGNAL;END;
 IF DATABASE()IS NULL OR DATABASE()<>'onboarding_stage'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_WRONG_DATABASE';END IF;
 IF VERSION()NOT LIKE '8.0.%'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_MYSQL8_REQUIRED';END IF;
 SELECT GET_LOCK('pt_release_drafts1903',0)INTO held;
 IF COALESCE(held,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_LOCK_REQUIRED';END IF;
 IF(SELECT COUNT(*)FROM migrations_log WHERE migration_name='1902_melissa_nlu_clinical_and_learning'AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_PRIOR1902_RECEIPT_REQUIRED';END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1903_'AND(migration_name<>'1903_scheduling_work_drafts'OR COALESCE(success,0)<>1))THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_LEDGER_CONFLICT';END IF;
 SELECT COUNT(*)INTO receipt_count FROM migrations_log WHERE migration_name='1903_scheduling_work_drafts'AND success=1;
 SELECT COUNT(*)INTO already_present FROM information_schema.tables WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts';
 IF receipt_count=1 AND already_present<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_RECEIPT_TABLE_MISMATCH';END IF;
 SET started=NOW(6);
 IF already_present=1 THEN
 IF(SELECT COUNT(*)FROM information_schema.tables WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND engine='InnoDB')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_INNODB_REQUIRED';END IF;
 IF(SELECT COUNT(*)FROM information_schema.columns WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts')<>7 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_COLUMN_COUNT_INVALID';END IF;
 IF(SELECT COUNT(*)FROM information_schema.columns WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND(
  (column_name IN('actor_user_id','agency_id','provider_user_id')AND data_type='int'AND is_nullable='NO')OR
  (column_name='tool'AND data_type='varchar'AND character_maximum_length=16 AND is_nullable='NO')OR
  (column_name='revision'AND data_type='int'AND column_type LIKE '%unsigned%'AND is_nullable='NO'AND column_default='0')OR
  (column_name='payload_json'AND data_type='json'AND is_nullable='YES')OR
  (column_name='updated_at'AND data_type='timestamp'AND is_nullable='NO'AND LOWER(column_default)LIKE 'current_timestamp%'AND LOWER(extra)LIKE '%on update current_timestamp%')
 ))<>7 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_COLUMN_DEFINITION_INVALID';END IF;
 IF COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',')FROM information_schema.statistics WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND index_name='PRIMARY'),'')<>'actor_user_id,agency_id,provider_user_id,tool'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_SCOPE_PRIMARY_KEY_INVALID';END IF;
 IF EXISTS(SELECT 1 FROM scheduling_work_drafts WHERE payload_json IS NOT NULL AND(
  JSON_TYPE(payload_json)<>'OBJECT'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.ciphertextB64')),'')<>'STRING'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.ivB64')),'')<>'STRING'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.authTagB64')),'')<>'STRING'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.keyId')),'')<>'STRING'
 ))THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_ENCRYPTED_ENVELOPES_REQUIRED';END IF;
  SELECT COUNT(*)INTO prior_rows FROM scheduling_work_drafts;
 END IF;
-- BEGIN EXACT SOURCE FIRST
CREATE TABLE IF NOT EXISTS scheduling_work_drafts (
  actor_user_id INT NOT NULL,
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  tool VARCHAR(16) NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  payload_json JSON NULL COMMENT 'Encrypted context-bound draft, never plaintext PHI',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY(actor_user_id,agency_id,provider_user_id,tool)
) ENGINE=InnoDB;
-- END EXACT SOURCE FIRST
 IF(SELECT COUNT(*)FROM information_schema.tables WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND engine='InnoDB')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_INNODB_REQUIRED';END IF;
 IF(SELECT COUNT(*)FROM information_schema.columns WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts')<>7 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_COLUMN_COUNT_INVALID';END IF;
 IF(SELECT COUNT(*)FROM information_schema.columns WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND(
  (column_name IN('actor_user_id','agency_id','provider_user_id')AND data_type='int'AND is_nullable='NO')OR
  (column_name='tool'AND data_type='varchar'AND character_maximum_length=16 AND is_nullable='NO')OR
  (column_name='revision'AND data_type='int'AND column_type LIKE '%unsigned%'AND is_nullable='NO'AND column_default='0')OR
  (column_name='payload_json'AND data_type='json'AND is_nullable='YES')OR
  (column_name='updated_at'AND data_type='timestamp'AND is_nullable='NO'AND LOWER(column_default)LIKE 'current_timestamp%'AND LOWER(extra)LIKE '%on update current_timestamp%')
 ))<>7 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_COLUMN_DEFINITION_INVALID';END IF;
 IF COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index SEPARATOR ',')FROM information_schema.statistics WHERE table_schema=DATABASE()AND table_name='scheduling_work_drafts'AND index_name='PRIMARY'),'')<>'actor_user_id,agency_id,provider_user_id,tool'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_SCOPE_PRIMARY_KEY_INVALID';END IF;
 IF EXISTS(SELECT 1 FROM scheduling_work_drafts WHERE payload_json IS NOT NULL AND(
  JSON_TYPE(payload_json)<>'OBJECT'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.ciphertextB64')),'')<>'STRING'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.ivB64')),'')<>'STRING'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.authTagB64')),'')<>'STRING'OR COALESCE(JSON_TYPE(JSON_EXTRACT(payload_json,'$.keyId')),'')<>'STRING'
 ))THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_ENCRYPTED_ENVELOPES_REQUIRED';END IF;
 SELECT COUNT(*)INTO after_rows FROM scheduling_work_drafts;
 IF(already_present=1 AND after_rows<>prior_rows)OR(already_present=0 AND after_rows<>0)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_EXISTING_ROWS_CHANGED';END IF;
-- BEGIN EXACT SOURCE REPEAT
CREATE TABLE IF NOT EXISTS scheduling_work_drafts (
  actor_user_id INT NOT NULL,
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  tool VARCHAR(16) NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  payload_json JSON NULL COMMENT 'Encrypted context-bound draft, never plaintext PHI',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY(actor_user_id,agency_id,provider_user_id,tool)
) ENGINE=InnoDB;
-- END EXACT SOURCE REPEAT
 IF(SELECT COUNT(*)FROM scheduling_work_drafts)<>after_rows THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_REPEAT_CHANGED_ROWS';END IF;
 IF receipt_count=0 THEN INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)VALUES('1903_scheduling_work_drafts',TIMESTAMPDIFF(MICROSECOND,started,NOW(6))DIV 1000,1,NULL);END IF;
 IF(SELECT COUNT(*)FROM migrations_log WHERE migration_name='1903_scheduling_work_drafts'AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='DRAFT1903_CANONICAL_RECEIPT_REQUIRED';END IF;
 DO RELEASE_LOCK('pt_release_drafts1903');
END$$
DELIMITER ;
CALL pt_release_drafts1903();
DROP PROCEDURE pt_release_drafts1903;
