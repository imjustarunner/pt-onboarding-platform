-- Existing SMS opt-ins receive failure emails by default. An explicit change
-- advances the revision so toggling back on cannot release older notices.
CREATE TABLE IF NOT EXISTS guardian_sms_failure_email_preferences (
  agency_id INT NOT NULL,
  guardian_user_id INT NOT NULL,
  enabled BOOLEAN NOT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  locale VARCHAR(2) NOT NULL DEFAULT 'en',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (agency_id, guardian_user_id)
) ENGINE=InnoDB;

-- No SMS body, email address, recipient phone or historical backfill.
CREATE TABLE IF NOT EXISTS guardian_sms_failure_notices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  preference_revision BIGINT NOT NULL,
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  guardian_user_id INT NOT NULL,
  number_id INT NOT NULL,
  purpose VARCHAR(32) NOT NULL,
  sender_number VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  phone_hash BINARY(32) NOT NULL,
  email_hash BINARY(32) NULL,
  provider_sid VARBINARY(255) NULL,
  sms_status ENUM('unconfirmed','accepted','failed','delivered','review') NOT NULL DEFAULT 'unconfirmed',
  status_source ENUM('submission','webhook','provider_lookup') NOT NULL DEFAULT 'submission',
  failure_reason VARCHAR(40) NULL,
  state ENUM('submitting','waiting','failed','sending','accepted','suppressed','review','delivered') NOT NULL,
  next_check_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  checks INT UNSIGNED NOT NULL DEFAULT 0,
  communication_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  UNIQUE KEY guardian_failure_sms (agency_id, number_id, provider_sid),
  KEY guardian_failure_work (state, next_check_at, id),
  KEY guardian_sms_history (agency_id,client_id,guardian_user_id,number_id,id)
) ENGINE=InnoDB;
