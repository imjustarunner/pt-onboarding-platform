-- Release-only clinical042 wrapper. Original widening ALTER is embedded unchanged.
-- No existing observation, numeric score, chart, plan, signature or actor row is updated.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_clinical042;
DELIMITER $$
CREATE PROCEDURE pt_release_clinical042()
BEGIN
 DECLARE held INT DEFAULT 0;
 DECLARE started DATETIME(6);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
  ROLLBACK;
  IF held=1 THEN DO RELEASE_LOCK('pt_release_clinical042'); END IF;
  RESIGNAL;
 END;
 IF DATABASE() IS NULL OR DATABASE()<>'onboarding_stage_clinical' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_WRONG_DATABASE'; END IF;
 IF VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_MYSQL8_REQUIRED'; END IF;
 SELECT GET_LOCK('pt_release_clinical042',0) INTO held;
 IF COALESCE(held,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LOCK_REQUIRED'; END IF;
 SET started=NOW(6);
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND engine='InnoDB')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_CANONICAL_LEDGER_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND column_name='migration_name' AND data_type='varchar')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND column_name='success' AND data_type='tinyint')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND column_name='executed_at' AND data_type='timestamp')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND column_name='execution_time_ms' AND data_type='int')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LEDGER_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND column_name='error_message' AND data_type='text')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LEDGER_INVALID'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' AND column_name='migration_name' AND seq_in_index=1 AND non_unique=0 AND sub_part IS NULL AND index_name IN(SELECT index_name FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='clinical_migrations_log' GROUP BY index_name HAVING COUNT(*)=1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_LEDGER_UNIQUE_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM clinical_migrations_log WHERE migration_name='040_single_active_treatment_plan' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_PREVIOUS_RECEIPT_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM clinical_migrations_log WHERE migration_name='041_treatment_plan_template_selection' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_PREVIOUS_RECEIPT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM clinical_migrations_log WHERE LEFT(migration_name,4)='042_' AND (migration_name<>'042_objective_observation_notes' OR COALESCE(success,0)<>1)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_HISTORY_CONFLICT'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='onboarding_stage' AND table_name IN('school_schedule_transitions','school_schedule_appointment_links','soft_schedule_slots','client_chart_identity_members') AND engine='InnoDB')<>4 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_SCHOOL_CHART_DEPENDENCIES_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema='onboarding_stage' AND trigger_name='school_schedule_slot_identity_detach' AND event_object_table='soft_schedule_slots' AND event_manipulation='UPDATE' AND REGEXP_REPLACE(REPLACE(LOWER(action_statement),'`',''),'[[:space:]]','')='updateschool_schedule_appointment_linkssetslot_id=nullwhereslot_id=old.idand(not(old.client_id<=>new.client_id)orold.school_organization_id<>new.school_organization_idorold.provider_user_id<>new.provider_user_idorold.weekday<>new.weekday)')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_SCHOOL_IDENTITY_TRIGGER_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='onboarding_stage' AND table_name='client_chart_identity_members' AND column_name='client_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_CHART_IDENTITY_SCHEMA_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='onboarding_stage' AND table_name='client_chart_identity_members' AND column_name='identity_id' AND data_type='char' AND character_maximum_length=36 AND character_set_name='ascii' AND is_nullable='NO')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_CHART_IDENTITY_SCHEMA_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema='onboarding_stage' AND table_name='client_chart_identity_members' AND index_name='PRIMARY')<>1 OR NOT EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema='onboarding_stage' AND table_name='client_chart_identity_members' AND index_name='PRIMARY' AND column_name='client_id' AND non_unique=0 AND sub_part IS NULL) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_CHART_IDENTITY_KEY_INVALID'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND engine='InnoDB' AND table_collation='utf8mb4_unicode_ci')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_RATINGS_ENGINE_COLLATION_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes' AND is_nullable='YES' AND column_default IS NULL AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci' AND ((data_type='varchar' AND character_maximum_length=500) OR data_type='text'))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_NOTES_COLUMN_CONFLICT'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='disposition' AND data_type='varchar' AND character_maximum_length=32 AND is_nullable='NO' AND column_default='rated' AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_DISPOSITION_COLUMN_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM clinical_migrations_log WHERE migration_name='042_objective_observation_notes' AND success=1) AND NOT((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes' AND data_type='text' AND is_nullable='YES' AND column_default IS NULL AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci')=1 AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='disposition' AND data_type='varchar' AND character_maximum_length=32 AND is_nullable='NO' AND column_default='rated' AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci' AND column_comment='rated|measured|deferred|on_hold|not_addressed')=1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_RECEIPT_SCHEMA_MISMATCH'; END IF;
 IF NOT((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes' AND data_type='text' AND is_nullable='YES' AND column_default IS NULL AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci')=1 AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='disposition' AND data_type='varchar' AND character_maximum_length=32 AND is_nullable='NO' AND column_default='rated' AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci' AND column_comment='rated|measured|deferred|on_hold|not_addressed')=1) THEN
-- Objective observations are encrypted JSON envelopes. VARCHAR(500) truncated
-- longer/Unicode observations, making the saved ciphertext unreadable.
-- Expand storage without changing historical values or plan measurements.
ALTER TABLE clinical_treatment_objective_ratings
  MODIFY COLUMN notes TEXT NULL,
  MODIFY COLUMN disposition VARCHAR(32) NOT NULL DEFAULT 'rated'
    COMMENT 'rated|measured|deferred|on_hold|not_addressed';
 END IF;
 IF NOT((SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='notes' AND data_type='text' AND is_nullable='YES' AND column_default IS NULL AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci')=1 AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_objective_ratings' AND column_name='disposition' AND data_type='varchar' AND character_maximum_length=32 AND is_nullable='NO' AND column_default='rated' AND character_set_name='utf8mb4' AND collation_name='utf8mb4_unicode_ci' AND column_comment='rated|measured|deferred|on_hold|not_addressed')=1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_POSTCHECK_FAILED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM clinical_migrations_log WHERE migration_name='042_objective_observation_notes' AND success=1) THEN
  START TRANSACTION;
  INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message)
   VALUES('042_objective_observation_notes',TIMESTAMPDIFF(MICROSECOND,started,NOW(6)) DIV 1000,1,NULL);
  COMMIT;
 END IF;
 IF (SELECT COUNT(*) FROM clinical_migrations_log WHERE migration_name='042_objective_observation_notes' AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='CLINICAL042_CANONICAL_RECEIPT_FAILED'; END IF;
 DO RELEASE_LOCK('pt_release_clinical042');
END$$
DELIMITER ;
CALL pt_release_clinical042();
DROP PROCEDURE pt_release_clinical042;
