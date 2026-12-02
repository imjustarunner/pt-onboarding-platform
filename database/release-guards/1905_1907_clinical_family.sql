-- Apply only through the release runner after its approved-database and exact-SHA checks.
-- Original migrations are embedded unchanged once. No client or consent rows are rewritten.
DELIMITER $$
CREATE PROCEDURE pt_release_clinical_family_1905_1907()
BEGIN
  DECLARE release_lock VARCHAR(64);
  DECLARE acquired INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN
    IF acquired=1 THEN DO RELEASE_LOCK(release_lock); END IF;
    RESIGNAL;
  END;
  SET release_lock=CONCAT('pt_release_1905_1907:',LEFT(SHA2(DATABASE(),256),32));
  SELECT GET_LOCK(release_lock,0) INTO acquired;
  IF COALESCE(acquired,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 release lock is busy'; END IF;
  IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('appointment_virtual_rooms','migrations_log') AND engine='InnoDB')<>2
    OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='organizer_email')
    THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 migration dependencies missing'; END IF;
  IF EXISTS (SELECT 1 FROM migrations_log WHERE migration_name IN ('1905_guardian_scheduling_email_preferences','1906_verified_guest_meeting_rooms','1907_affiliated_school_posting_grants') AND COALESCE(success,0)<>1) OR EXISTS (SELECT migration_name FROM migrations_log WHERE migration_name IN ('1905_guardian_scheduling_email_preferences','1906_verified_guest_meeting_rooms','1907_affiliated_school_posting_grants') GROUP BY migration_name HAVING COUNT(*)>1) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 migration history retained for review'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences') AND (
    NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences' AND engine='InnoDB')
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences')<>5
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences' AND ((column_name='agency_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='guardian_user_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='recipient_hash' AND data_type='char' AND character_maximum_length=64 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='enabled' AND data_type='tinyint' AND is_nullable='NO') OR (column_name='updated_at' AND data_type='datetime' AND datetime_precision=6 AND is_nullable='NO')))<>5
    OR COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences' AND index_name='PRIMARY'),'')<>'agency_id,guardian_user_id'
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 existing table shape mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants') AND (
    NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND engine='InnoDB')
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants')<>8
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND ((column_name='agency_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='user_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='school_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='group_email' AND data_type='varchar' AND character_maximum_length=254 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='work_group_email' AND data_type='varchar' AND character_maximum_length=254 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='directory_member_id' AND data_type='varchar' AND character_maximum_length=255 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='created_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='NO') OR (column_name='revoked_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='YES')))<>8
    OR COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND index_name='PRIMARY'),'')<>'agency_id,user_id,school_id,work_group_email'
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 existing table shape mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants') AND COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND index_name='idx_school_posting_active'),'')<>'revoked_at,created_at' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 retirement index shape mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='guest_verified_at') AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='guest_verified_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 guest verification column shape mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM migrations_log WHERE migration_name='1905_guardian_scheduling_email_preferences' AND success=1) AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 successful receipt has inconsistent schema'; END IF;
  IF EXISTS (SELECT 1 FROM migrations_log WHERE migration_name='1906_verified_guest_meeting_rooms' AND success=1) AND (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='guest_verified_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 successful receipt has inconsistent schema'; END IF;
  IF EXISTS (SELECT 1 FROM migrations_log WHERE migration_name='1907_affiliated_school_posting_grants' AND success=1) AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 successful receipt has inconsistent schema'; END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences') THEN
CREATE TABLE IF NOT EXISTS guardian_scheduling_email_preferences (
  agency_id INT NOT NULL,
  guardian_user_id INT NOT NULL,
  recipient_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  enabled TINYINT(1) NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (agency_id, guardian_user_id)
);
  END IF;
  IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='guest_verified_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='YES')=0 THEN
ALTER TABLE appointment_virtual_rooms
  ADD COLUMN guest_verified_at DATETIME(3) NULL AFTER organizer_email;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants') THEN
CREATE TABLE IF NOT EXISTS affiliated_school_posting_grants (
  agency_id INT NOT NULL,
  user_id INT NOT NULL,
  school_id INT NOT NULL,
  group_email VARCHAR(254) CHARACTER SET ascii NOT NULL,
  work_group_email VARCHAR(254) CHARACTER SET ascii NOT NULL,
  directory_member_id VARCHAR(255) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (agency_id, user_id, school_id, work_group_email),
  KEY idx_school_posting_active (revoked_at, created_at)
);
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences') AND (
    NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences' AND engine='InnoDB')
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences')<>5
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences' AND ((column_name='agency_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='guardian_user_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='recipient_hash' AND data_type='char' AND character_maximum_length=64 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='enabled' AND data_type='tinyint' AND is_nullable='NO') OR (column_name='updated_at' AND data_type='datetime' AND datetime_precision=6 AND is_nullable='NO')))<>5
    OR COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='guardian_scheduling_email_preferences' AND index_name='PRIMARY'),'')<>'agency_id,guardian_user_id'
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 existing table shape mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants') AND (
    NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND engine='InnoDB')
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants')<>8
    OR (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND ((column_name='agency_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='user_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='school_id' AND data_type='int' AND column_type NOT LIKE '%unsigned%' AND is_nullable='NO') OR (column_name='group_email' AND data_type='varchar' AND character_maximum_length=254 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='work_group_email' AND data_type='varchar' AND character_maximum_length=254 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='directory_member_id' AND data_type='varchar' AND character_maximum_length=255 AND character_set_name='ascii' AND is_nullable='NO') OR (column_name='created_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='NO') OR (column_name='revoked_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='YES')))<>8
    OR COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND index_name='PRIMARY'),'')<>'agency_id,user_id,school_id,work_group_email'
  ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 existing table shape mismatch'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants') AND COALESCE((SELECT GROUP_CONCAT(column_name ORDER BY seq_in_index) FROM information_schema.statistics WHERE table_schema=DATABASE() AND table_name='affiliated_school_posting_grants' AND index_name='idx_school_posting_active'),'')<>'revoked_at,created_at' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 retirement index shape mismatch'; END IF;
  IF (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='appointment_virtual_rooms' AND column_name='guest_verified_at' AND data_type='datetime' AND datetime_precision=3 AND is_nullable='YES')<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='1905-1907 postcondition failed'; END IF;
  INSERT INTO migrations_log (migration_name,execution_time_ms,success,error_message) SELECT '1905_guardian_scheduling_email_preferences',0,1,NULL WHERE NOT EXISTS (SELECT 1 FROM migrations_log WHERE migration_name='1905_guardian_scheduling_email_preferences');
  INSERT INTO migrations_log (migration_name,execution_time_ms,success,error_message) SELECT '1906_verified_guest_meeting_rooms',0,1,NULL WHERE NOT EXISTS (SELECT 1 FROM migrations_log WHERE migration_name='1906_verified_guest_meeting_rooms');
  INSERT INTO migrations_log (migration_name,execution_time_ms,success,error_message) SELECT '1907_affiliated_school_posting_grants',0,1,NULL WHERE NOT EXISTS (SELECT 1 FROM migrations_log WHERE migration_name='1907_affiliated_school_posting_grants');
  DO RELEASE_LOCK(release_lock);
  SET acquired=0;
END$$
DELIMITER ;
CALL pt_release_clinical_family_1905_1907();
DROP PROCEDURE pt_release_clinical_family_1905_1907;
