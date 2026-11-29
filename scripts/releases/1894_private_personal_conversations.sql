USE `onboarding_stage`;
DROP PROCEDURE IF EXISTS apply_private_conversations_1894_release_20261129;
DELIMITER $$
CREATE PROCEDURE apply_private_conversations_1894_release_20261129()
SQL SECURITY INVOKER
BEGIN
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name LIKE '1894%' AND migration_name<>'1894_private_personal_conversations') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='FAMILY_1894_MIGRATION_NUMBER_COLLISION'; END IF;
-- Immutable client/provider audiences; existing shared and historical threads stay intact.
CREATE TABLE IF NOT EXISTS dependent_private_conversations (
 thread_id INT NOT NULL PRIMARY KEY,
 user_id INT NOT NULL,
 client_id INT NOT NULL,
 agency_id INT NOT NULL,
 service_id INT NOT NULL,
 provider_user_id INT NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY personal_provider_conversation(user_id,agency_id,service_id,provider_user_id)
);

 IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations')<>7
 OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations' AND column_name IN ('thread_id','user_id','client_id','agency_id','service_id','provider_user_id') AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO' AND column_default IS NULL AND extra='')<>6
 OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations' AND column_name='created_at' AND data_type='datetime' AND datetime_precision=0 AND is_nullable='NO' AND LOWER(column_default) IN ('current_timestamp','current_timestamp()'))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='FAMILY_1894_COLUMN_SCHEMA_MISMATCH'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations')<>5
 OR (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations' AND index_name='PRIMARY' AND column_name='thread_id' AND non_unique=0 AND seq_in_index=1)<>1
 OR COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations' AND index_name='personal_provider_conversation' AND non_unique=0),'')<>'user_id,agency_id,service_id,provider_user_id'
 OR NOT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='dependent_private_conversations' AND engine='InnoDB') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='FAMILY_1894_INDEX_SCHEMA_MISMATCH'; END IF;
 IF EXISTS(SELECT 1 FROM information_schema.triggers WHERE trigger_schema=DATABASE() AND event_object_table='dependent_private_conversations') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='FAMILY_1894_UNEXPECTED_TRIGGER'; END IF;
 INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message) SELECT '1894_private_personal_conversations',0,1,NULL WHERE NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1894_private_personal_conversations' AND success=1);
END$$
DELIMITER ;
CALL apply_private_conversations_1894_release_20261129();
DROP PROCEDURE apply_private_conversations_1894_release_20261129;
