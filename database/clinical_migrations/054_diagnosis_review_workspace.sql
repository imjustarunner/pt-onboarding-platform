CREATE TABLE IF NOT EXISTS clinical_diagnosis_review_lists (
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  source_kind VARCHAR(20) NOT NULL,
  source_id BIGINT NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 0,
  status VARCHAR(20) NOT NULL DEFAULT 'open',
  state_enc MEDIUMTEXT NULL,
  PRIMARY KEY (agency_id,client_id,source_kind,source_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinical_diagnosis_review_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  source_kind VARCHAR(20) NOT NULL,
  source_id BIGINT NOT NULL,
  revision INT UNSIGNED NOT NULL,
  actor_user_id INT NOT NULL,
  event_enc MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY uq_list_revision (agency_id,client_id,source_kind,source_id,revision)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinical_diagnosis_review_drafts (
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  source_kind VARCHAR(20) NOT NULL,
  source_id BIGINT NOT NULL,
  reviewer_id INT NOT NULL,
  version INT UNSIGNED NOT NULL DEFAULT 0,
  draft_enc MEDIUMTEXT NOT NULL,
  PRIMARY KEY (agency_id,client_id,source_kind,source_id,reviewer_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinical_diagnosis_review_positions (
  agency_id INT NOT NULL,
  reviewer_id INT NOT NULL,
  position_enc TEXT NOT NULL,
  PRIMARY KEY (agency_id,reviewer_id)
) ENGINE=InnoDB;

CREATE TRIGGER IF NOT EXISTS clinical_diagnosis_review_history_no_update
BEFORE UPDATE ON clinical_diagnosis_review_history FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Diagnosis review history is immutable';
CREATE TRIGGER IF NOT EXISTS clinical_diagnosis_review_history_no_delete
BEFORE DELETE ON clinical_diagnosis_review_history FOR EACH ROW
SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Diagnosis review history is immutable';
