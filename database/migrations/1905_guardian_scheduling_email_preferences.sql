CREATE TABLE IF NOT EXISTS guardian_scheduling_email_preferences (
  agency_id INT NOT NULL,
  guardian_user_id INT NOT NULL,
  recipient_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  enabled TINYINT(1) NOT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (agency_id, guardian_user_id)
);
