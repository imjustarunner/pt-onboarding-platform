-- Release1904 schema-only wrapper. Cloud SQL --database binds the target.
-- No account, appointment, creator, approval or historical audit value is updated.
DELIMITER $$
CREATE PROCEDURE pt_release_office_1904_guarded()
SQL SECURITY INVOKER
release_guard: BEGIN
 DECLARE owned INT DEFAULT 0;
 DECLARE eligible INT DEFAULT 0;
 DECLARE nullable_columns INT DEFAULT 0;
 DECLARE receipts INT DEFAULT 0;
 DECLARE successful INT DEFAULT 0;
 DECLARE lock_name VARCHAR(128);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION
 BEGIN
  IF owned=1 THEN DO RELEASE_LOCK(lock_name); END IF;
  RESIGNAL;
 END;
 IF DATABASE() IS NULL OR VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1904 requires an explicit MySQL8 database'; END IF;
 SET lock_name=CONCAT('pt_release_1904:',DATABASE());
 SELECT GET_LOCK(lock_name,0) INTO owned;
 IF COALESCE(owned,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1904 release lock is busy'; END IF;
 SELECT COUNT(*) INTO eligible FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('office_events','office_standing_assignments','office_booking_plans','migrations_log') AND engine='InnoDB';
 IF eligible<>4 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1904 required InnoDB tables are not ready'; END IF;
 SELECT COUNT(*),SUM(is_nullable='YES') INTO eligible,nullable_columns FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name IN ('office_events','office_standing_assignments','office_booking_plans') AND column_name='created_by_user_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND extra='';
 IF eligible<>3 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1904 existing creator column type is unexpected'; END IF;
 SELECT COUNT(*),COALESCE(SUM(success=1),0) INTO receipts,successful FROM migrations_log WHERE migration_name='1904_office_automatic_approval_attribution';
 IF receipts>0 THEN
  IF receipts<>1 OR successful<>1 OR nullable_columns<>3 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1904 prior receipt or schema is inconsistent; history retained'; END IF;
 ELSE
  IF nullable_columns<>3 THEN
-- Automatic room approval is a system decision, never a human approver.
-- Existing actor values and audit history are retained. New system-created
-- reservations use NULL user IDs with the named automation in admin_audit_logs.
ALTER TABLE office_events MODIFY created_by_user_id INT NULL;
ALTER TABLE office_standing_assignments MODIFY created_by_user_id INT NULL;
ALTER TABLE office_booking_plans MODIFY created_by_user_id INT NULL;
  END IF;
  SELECT COUNT(*) INTO eligible FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name IN ('office_events','office_standing_assignments','office_booking_plans') AND column_name='created_by_user_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='YES';
  IF eligible<>3 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1904 postconditions failed'; END IF;
  INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) VALUES('1904_office_automatic_approval_attribution',0,1,'Schema-only release1904; Codex Automation under standing owner release approval; existing actor values retained by ALTER-only source.');
 END IF;
 DO RELEASE_LOCK(lock_name);
 SET owned=0;
END$$
DELIMITER ;
CALL pt_release_office_1904_guarded();
DROP PROCEDURE pt_release_office_1904_guarded;
