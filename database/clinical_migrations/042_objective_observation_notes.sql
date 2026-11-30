-- Objective observations are encrypted JSON envelopes. VARCHAR(500) truncated
-- longer/Unicode observations, making the saved ciphertext unreadable.
-- Expand storage without changing historical values or plan measurements.
ALTER TABLE clinical_treatment_objective_ratings
  MODIFY COLUMN notes TEXT NULL,
  MODIFY COLUMN disposition VARCHAR(32) NOT NULL DEFAULT 'rated'
    COMMENT 'rated|measured|deferred|on_hold|not_addressed';
