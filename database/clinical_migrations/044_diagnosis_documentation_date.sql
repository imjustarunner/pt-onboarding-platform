-- Preserve the date of the signed document that published the current chart diagnosis.
ALTER TABLE clinical_diagnoses ADD COLUMN documentation_date DATE NULL;
