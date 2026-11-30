-- Provider episode transitions retain the agency/school chart and clinical history.
-- Transfer comments are encrypted with the existing clinical-note encryption key.
CREATE TABLE client_termination_workflows (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  request_key VARCHAR(36) NOT NULL,
  client_id INT NOT NULL,
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  initiated_by_user_id INT NOT NULL,
  destination VARCHAR(24) NOT NULL,
  reason_enc LONGTEXT NOT NULL,
  transfer_note_enc LONGTEXT NULL,
  schedule_snapshot_json JSON NOT NULL,
  exchange_preferences_json LONGTEXT NULL,
  target_provider_user_id INT NULL,
  exchange_listing_id BIGINT UNSIGNED NULL,
  referral_pending TINYINT(1) NOT NULL DEFAULT 0,
  note_required TINYINT(1) NOT NULL DEFAULT 1,
  note_exemption_enc LONGTEXT NULL,
  work_queue_key VARCHAR(96) NULL,
  clinical_note_id BIGINT UNSIGNED NULL,
  schedule_job_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  UNIQUE KEY termination_request (agency_id,request_key),
  KEY client_transition (client_id,agency_id,id),
  KEY provider_transition (provider_user_id,completed_at)
) ENGINE=InnoDB;
ALTER TABLE client_schedule_termination_jobs
  ADD COLUMN scope_agency_id INT NULL,
  ADD COLUMN scope_provider_user_id INT NULL;
