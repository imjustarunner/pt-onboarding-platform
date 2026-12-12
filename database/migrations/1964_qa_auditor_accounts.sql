-- Migration 1964: Dedicated read-only QA Auditor accounts restricted exclusively to AuricWell QA Demo (Agency ID 450)
-- Preserve deployed users.role ENUM values and utf8mb4_unicode_ci collation.

SET @qa_auditor_current_roles = (
  SELECT COLUMN_TYPE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'
);
SET @qa_auditor_role_default = (
  SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'
);
SET @qa_auditor_role_nullable = (
  SELECT IS_NULLABLE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'
);
SET @qa_auditor_role_charset = COALESCE(
  (SELECT CHARACTER_SET_NAME FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'),
  'utf8mb4'
);
SET @qa_auditor_role_collation = COALESCE(
  (SELECT COLLATION_NAME FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'),
  'utf8mb4_unicode_ci'
);
SET @qa_auditor_role_sql = IF(
  LOCATE('''qa_auditor''', @qa_auditor_current_roles) > 0,
  'SELECT 1',
  CONCAT(
    'ALTER TABLE users MODIFY COLUMN role ',
    LEFT(@qa_auditor_current_roles, LENGTH(@qa_auditor_current_roles) - 1),
    ',''qa_auditor'') CHARACTER SET ', @qa_auditor_role_charset,
    ' COLLATE ', @qa_auditor_role_collation, ' ',
    IF(@qa_auditor_role_nullable = 'YES', 'NULL', 'NOT NULL'),
    IF(@qa_auditor_role_default IS NULL, '', CONCAT(' DEFAULT ', QUOTE(@qa_auditor_role_default)))
  )
);
PREPARE qa_auditor_role_stmt FROM @qa_auditor_role_sql;
EXECUTE qa_auditor_role_stmt;
DEALLOCATE PREPARE qa_auditor_role_stmt;

SET @qa_auditor_marker_sql = IF(
  EXISTS(
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'is_qa_auditor'
  ),
  'SELECT 1',
  'ALTER TABLE users ADD COLUMN is_qa_auditor TINYINT(1) NOT NULL DEFAULT 0 COMMENT ''Dedicated read-only QA Auditor account locked to Agency 450'''
);
PREPARE qa_auditor_marker_stmt FROM @qa_auditor_marker_sql;
EXECUTE qa_auditor_marker_stmt;
DEALLOCATE PREPARE qa_auditor_marker_stmt;

CREATE TABLE IF NOT EXISTS qa_auditor_accounts (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  agency_id INT NOT NULL DEFAULT 450,
  status ENUM('active','revoked','expired') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  allowed_scopes_json JSON NOT NULL,
  granted_by_user_id INT NULL,
  granted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at DATETIME(3) NULL,
  revoked_by_user_id INT NULL,
  revoked_at DATETIME(3) NULL,
  revoke_reason VARCHAR(500) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
  last_login_at DATETIME(3) NULL,
  last_used_at DATETIME(3) NULL,
  notes VARCHAR(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_qa_auditor_user (user_id),
  KEY idx_qa_auditor_agency_status (agency_id, status),
  KEY idx_qa_auditor_expires (expires_at),
  CONSTRAINT fk_qa_auditor_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_qa_auditor_agency FOREIGN KEY (agency_id) REFERENCES agencies(id),
  CONSTRAINT fk_qa_auditor_granted_by FOREIGN KEY (granted_by_user_id) REFERENCES users(id),
  CONSTRAINT fk_qa_auditor_revoked_by FOREIGN KEY (revoked_by_user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Database-level guardrails: a QA Auditor can never be bound to any agency other than 450.
DROP TRIGGER IF EXISTS qa_auditor_account_agency_insert;
CREATE TRIGGER qa_auditor_account_agency_insert
BEFORE INSERT ON qa_auditor_accounts
FOR EACH ROW
BEGIN
  IF NEW.agency_id <> 450 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QA Auditor accounts are restricted exclusively to Agency ID 450.';
  END IF;
END;

DROP TRIGGER IF EXISTS qa_auditor_account_agency_update;
CREATE TRIGGER qa_auditor_account_agency_update
BEFORE UPDATE ON qa_auditor_accounts
FOR EACH ROW
BEGIN
  IF NEW.agency_id <> 450 OR NEW.user_id <> OLD.user_id THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QA Auditor accounts cannot be reassigned or moved outside Agency ID 450.';
  END IF;
END;

DROP TRIGGER IF EXISTS qa_auditor_membership_insert;
CREATE TRIGGER qa_auditor_membership_insert
BEFORE INSERT ON user_agencies
FOR EACH ROW
BEGIN
  IF EXISTS(
    SELECT 1 FROM qa_auditor_accounts qa WHERE qa.user_id = NEW.user_id
  ) AND NEW.agency_id <> 450 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QA Auditor accounts cannot hold memberships outside Agency ID 450.';
  END IF;
END;

DROP TRIGGER IF EXISTS qa_auditor_membership_update;
CREATE TRIGGER qa_auditor_membership_update
BEFORE UPDATE ON user_agencies
FOR EACH ROW
BEGIN
  IF EXISTS(
    SELECT 1 FROM qa_auditor_accounts qa WHERE qa.user_id = NEW.user_id
  ) AND (NEW.agency_id <> 450 OR NEW.user_id <> OLD.user_id) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QA Auditor memberships cannot be changed outside Agency ID 450.';
  END IF;
END;

DROP TRIGGER IF EXISTS qa_auditor_access_profile_insert;
CREATE TRIGGER qa_auditor_access_profile_insert
BEFORE INSERT ON user_agency_access_profiles
FOR EACH ROW
BEGIN
  IF EXISTS(
    SELECT 1 FROM qa_auditor_accounts qa WHERE qa.user_id = NEW.user_id
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QA Auditor permissions are non-overridable through agency access profiles.';
  END IF;
END;

DROP TRIGGER IF EXISTS qa_auditor_access_profile_update;
CREATE TRIGGER qa_auditor_access_profile_update
BEFORE UPDATE ON user_agency_access_profiles
FOR EACH ROW
BEGIN
  IF EXISTS(
    SELECT 1 FROM qa_auditor_accounts qa WHERE qa.user_id = NEW.user_id
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'QA Auditor permissions are non-overridable through agency access profiles.';
  END IF;
END;
