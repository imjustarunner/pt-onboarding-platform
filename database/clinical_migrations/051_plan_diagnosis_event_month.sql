-- Store the month actually documented on this plan version.
ALTER TABLE clinical_treatment_plan_diagnoses ADD COLUMN stressor_event_month CHAR(7) NULL;
