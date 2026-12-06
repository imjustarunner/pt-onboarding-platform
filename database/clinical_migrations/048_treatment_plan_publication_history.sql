-- Preserve evidence that a plan was on file when its lifecycle becomes superseded.
-- Superseded working drafts must never become family-facing plan history.
ALTER TABLE clinical_treatment_plans
  ADD COLUMN was_active BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE clinical_treatment_plans SET was_active=TRUE WHERE status IN ('active','final','finalized');
