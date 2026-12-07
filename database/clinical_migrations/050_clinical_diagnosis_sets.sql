-- A chart revision may contain multiple diagnoses, including an explicit clear.
CREATE TABLE clinical_diagnosis_sets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  agency_id BIGINT NOT NULL,
  client_id BIGINT NOT NULL,
  recorded_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  recorded_by_user_id BIGINT NULL,
  source_ref VARCHAR(128) NULL,
  diagnoses_enc LONGTEXT NOT NULL,
  INDEX diagnosis_set_history (agency_id, client_id, recorded_at, id)
) ENGINE=InnoDB;
ALTER TABLE clinical_client_context ADD COLUMN diagnoses_selected_at DATETIME(6) NULL;
