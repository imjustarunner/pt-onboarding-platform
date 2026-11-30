CREATE TABLE IF NOT EXISTS scheduling_work_drafts (
  actor_user_id INT NOT NULL,
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  tool VARCHAR(16) NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  payload_json JSON NULL COMMENT 'Encrypted context-bound draft, never plaintext PHI',
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY(actor_user_id,agency_id,provider_user_id,tool)
) ENGINE=InnoDB;
