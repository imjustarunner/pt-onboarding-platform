-- Diagnosis chronology must not advance when medications or other chart fields change.
ALTER TABLE clinical_client_context ADD COLUMN diagnoses_recorded_at TIMESTAMP(6) NULL;
-- Preserve existing explicit clears. Existing active diagnoses retain their own clinical dates,
-- a generic context update (which could be a medication edit) is not diagnostic approval.
UPDATE clinical_client_context c SET diagnoses_recorded_at=updated_at,updated_at=updated_at
  WHERE diagnoses_explicitly_set=1 AND diagnoses_recorded_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM clinical_diagnoses d WHERE d.agency_id=c.agency_id AND d.client_id=c.client_id AND d.is_active=1);
