-- Main database only. Append-only decisions and one posted disposition per native session.
CREATE TABLE payroll_session_reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  payroll_period_id INT NOT NULL,
  clinical_session_id BIGINT NOT NULL,
  evidence_hash CHAR(64) CHARACTER SET ascii NOT NULL,
  disposition ENUM('pay','defer','import','distinct') NOT NULL,
  payroll_units DECIMAL(10,2) NULL,
  import_row_id INT NULL,
  reviewed_by_user_id INT NOT NULL,
  actual_minutes DECIMAL(8,2) NULL,
  service_context JSON NULL,
  reviewed_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY review_session (agency_id,payroll_period_id,clinical_session_id,id)
) ENGINE=InnoDB;

CREATE TABLE payroll_session_allocations (
  agency_id INT NOT NULL,
  clinical_session_id BIGINT NOT NULL,
  payroll_period_id INT NOT NULL,
  review_id BIGINT UNSIGNED NULL,
  match_evidence CHAR(64) CHARACTER SET ascii NULL,
  service_date DATE NOT NULL,
  user_id INT NOT NULL,
  client_id INT NOT NULL,
  service_code VARCHAR(64) NOT NULL,
  payroll_units DECIMAL(10,2) NOT NULL,
  disposition ENUM('pay','import') NOT NULL,
  import_row_id INT NULL,
  CHECK ((review_id IS NOT NULL AND match_evidence IS NULL) OR (review_id IS NULL AND match_evidence IS NOT NULL AND disposition='import' AND import_row_id IS NOT NULL)),
  PRIMARY KEY (agency_id,clinical_session_id),
  UNIQUE KEY allocated_import (agency_id,import_row_id),
  KEY period_allocations (agency_id,payroll_period_id),
  CONSTRAINT payroll_session_allocations_review FOREIGN KEY (review_id) REFERENCES payroll_session_reviews(id)
) ENGINE=InnoDB;
