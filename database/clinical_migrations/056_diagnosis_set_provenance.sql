-- Provenance added after migration. Existing records retain unknown historical dates.
ALTER TABLE clinical_diagnosis_sets
  ADD COLUMN change_details_enc LONGTEXT NULL,
  ADD COLUMN effective_date DATE NULL,
  ADD INDEX diagnosis_set_effective (agency_id, client_id, effective_date, id);

CREATE TABLE clinical_diagnosis_set_uses (
  agency_id BIGINT NOT NULL,
  client_id BIGINT NOT NULL,
  source_ref VARCHAR(128) NOT NULL,
  diagnosis_set_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (agency_id, client_id, source_ref)
) ENGINE=InnoDB;

ALTER TABLE clinical_diagnosis_reviews ADD COLUMN diagnosis_set_id BIGINT UNSIGNED NULL;
