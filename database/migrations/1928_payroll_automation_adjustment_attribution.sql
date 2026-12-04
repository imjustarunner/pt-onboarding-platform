-- Allow a scoped automation action to leave the human updater NULL.
-- Existing human attribution and every monetary value remain unchanged.
ALTER TABLE payroll_adjustments
  MODIFY COLUMN updated_by_user_id INT NULL,
  ALGORITHM=INPLACE, LOCK=NONE;
