-- Scoped automation attribution is separate from the human who requested work.
ALTER TABLE payroll_time_claims
  ADD COLUMN payroll_notice_json JSON NULL,
  ADD COLUMN payroll_notice_requested TINYINT GENERATED ALWAYS AS (payroll_notice_json IS NOT NULL) STORED,
  ADD KEY idx_time_claim_notice_requested (payroll_notice_requested, id);

ALTER TABLE payroll_bonus_notifications
  MODIFY actor_user_id INT NULL,
  ADD COLUMN automation_subject VARCHAR(100) NULL,
  ADD COLUMN approved_by_name VARCHAR(200) NULL,
  ADD COLUMN approval_reference VARCHAR(200) NULL;

CREATE TABLE IF NOT EXISTS payroll_requested_actions (
  request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  agency_id INT NOT NULL,
  user_id INT NOT NULL,
  operation VARCHAR(30) NOT NULL,
  payload_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  actor_type VARCHAR(20) NOT NULL,
  actor_user_id INT NULL,
  automation_subject VARCHAR(100) NULL,
  approved_by_name VARCHAR(200) NOT NULL,
  approval_reference VARCHAR(200) NULL,
  result_json JSON NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_payroll_requested_agency (agency_id, created_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS payroll_time_claim_notifications LIKE payroll_bonus_notifications;
ALTER TABLE payroll_time_claim_notifications
  MODIFY payroll_period_id INT NULL,
  MODIFY awarded_by VARCHAR(300) NOT NULL,
  ADD COLUMN claim_id INT NOT NULL,
  ADD COLUMN snapshot_json JSON NOT NULL,
  ADD UNIQUE KEY uq_time_claim_notice (claim_id);
