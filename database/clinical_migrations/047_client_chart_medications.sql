ALTER TABLE clinical_client_context ADD COLUMN medications_json LONGTEXT NULL,
  ADD COLUMN diagnoses_explicitly_set TINYINT(1) NOT NULL DEFAULT 0;
