-- Release-only runner-equivalent wrapper. Canonical clinical migration names/log schema.
-- Caller must set @release_expected_superseded from the aggregate-only preflight receipt.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_clinical_040_041;
DELIMITER $$
CREATE PROCEDURE pt_release_clinical_040_041()
BEGIN
 DECLARE v_before BIGINT DEFAULT 0;
 DECLARE v_changed BIGINT DEFAULT 0;
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
 IF DATABASE()<>'onboarding_stage_clinical' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_WRONG_DATABASE'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='clinical_treatment_plans' AND engine='InnoDB')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_INNODB_REQUIRED'; END IF;
 IF @release_expected_superseded IS NULL OR @release_expected_superseded<0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_PREFLIGHT_COUNT_REQUIRED'; END IF;
 CREATE TABLE IF NOT EXISTS clinical_migrations_log (
  id INT AUTO_INCREMENT PRIMARY KEY,migration_name VARCHAR(255) NOT NULL UNIQUE,
  executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,execution_time_ms INT,success BOOLEAN DEFAULT TRUE,error_message TEXT,
  INDEX idx_clinical_migration_name(migration_name)
 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
 IF EXISTS(SELECT 1 FROM clinical_migrations_log WHERE ((migration_name LIKE '040_%' AND migration_name<>'040_single_active_treatment_plan') OR (migration_name LIKE '041_%' AND migration_name<>'041_treatment_plan_template_selection')) OR (migration_name IN ('040_single_active_treatment_plan','041_treatment_plan_template_selection') AND success<>1))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_MIGRATION_HISTORY_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_plans' AND column_name='plan_aid_id' AND (data_type<>'varchar' OR character_maximum_length<>48 OR is_nullable<>'YES' OR collation_name<>'utf8mb4_unicode_ci'))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_TEMPLATE_COLUMN_CONFLICT'; END IF;
 IF NOT EXISTS(SELECT 1 FROM clinical_migrations_log WHERE migration_name='040_single_active_treatment_plan' AND success=1) THEN
  START TRANSACTION;
  SELECT COALESCE(SUM(n-1),0) INTO v_before FROM (SELECT COUNT(*) n FROM clinical_treatment_plans WHERE status IN ('active','final','finalized') GROUP BY agency_id,client_id HAVING COUNT(*)>1) duplicate_plans;
  IF v_before<>@release_expected_superseded THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_PREFLIGHT_STATE_CHANGED'; END IF;
  SET @release_started=NOW(6);
-- Exact source 040 begins.
-- One current approved treatment plan per client and agency.
-- Pending drafts and every signed document/signature remain intact.
-- Keep the most recently created approved version for existing duplicates.
UPDATE clinical_treatment_plans AS plan
JOIN (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY agency_id, client_id ORDER BY created_at DESC, id DESC
  ) AS position_in_chart
  FROM clinical_treatment_plans
  WHERE status IN ('active', 'final', 'finalized')
) AS ranked ON ranked.id = plan.id
SET plan.status = 'superseded', plan.updated_at = CURRENT_TIMESTAMP
WHERE ranked.position_in_chart > 1;

-- Exact source 040 ends.
  SET v_changed=ROW_COUNT();
  IF v_changed<>v_before THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_CHANGED_COUNT_MISMATCH'; END IF;
  IF EXISTS(SELECT 1 FROM clinical_treatment_plans WHERE status IN ('active','final','finalized') GROUP BY agency_id,client_id HAVING COUNT(*)>1)
  THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_DUPLICATES_REMAIN'; END IF;
  INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message)
  VALUES('040_single_active_treatment_plan',TIMESTAMPDIFF(MICROSECOND,@release_started,NOW(6)) DIV 1000,1,NULL);
  COMMIT;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM clinical_migrations_log WHERE migration_name='041_treatment_plan_template_selection' AND success=1) THEN
  SET @release_started=NOW(6);
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_plans' AND column_name='plan_aid_id') THEN
-- Exact source 041 begins.
-- Preserve the selected existing writing template separately from plan provenance.
-- Historical plans keep their content, approval status, and source_tool_id.
ALTER TABLE clinical_treatment_plans ADD COLUMN plan_aid_id VARCHAR(48) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;

-- Exact source 041 ends.
  END IF;
  INSERT INTO clinical_migrations_log(migration_name,execution_time_ms,success,error_message)
  VALUES('041_treatment_plan_template_selection',TIMESTAMPDIFF(MICROSECOND,@release_started,NOW(6)) DIV 1000,1,NULL);
 END IF;
 IF (SELECT COUNT(*) FROM clinical_migrations_log WHERE migration_name IN ('040_single_active_treatment_plan','041_treatment_plan_template_selection') AND success=1)<>2
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_LOG_POSTCHECK_FAILED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='clinical_treatment_plans' AND column_name='plan_aid_id' AND is_nullable='YES' AND collation_name='utf8mb4_unicode_ci')
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_CLINICAL_COLUMN_POSTCHECK_FAILED'; END IF;
END$$
DELIMITER ;
CALL pt_release_clinical_040_041();
DROP PROCEDURE pt_release_clinical_040_041;
