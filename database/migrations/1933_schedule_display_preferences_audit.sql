-- Extend the existing audit enum without removing actions from other releases.
SET @schedule_display_audit_type = (SELECT COLUMN_TYPE FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='admin_audit_log' AND COLUMN_NAME='action_type');
SET @schedule_display_audit_sql = IF(@schedule_display_audit_type LIKE 'enum(%'
  AND LOCATE('schedule_display_preferences_updated',@schedule_display_audit_type)=0,
  CONCAT('ALTER TABLE admin_audit_log MODIFY COLUMN action_type ',
    LEFT(@schedule_display_audit_type,LENGTH(@schedule_display_audit_type)-1),
    ",'schedule_display_preferences_updated') NOT NULL"), 'SELECT 1');
PREPARE schedule_display_audit_stmt FROM @schedule_display_audit_sql;
EXECUTE schedule_display_audit_stmt;
DEALLOCATE PREPARE schedule_display_audit_stmt;
