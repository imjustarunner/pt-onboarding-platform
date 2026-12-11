-- Main database. Historical human decisions retain their recorded reviewer.
ALTER TABLE payroll_session_reviews
  MODIFY reviewed_by_user_id INT NULL,
  ADD decision_origin ENUM('reviewer','policy') NOT NULL DEFAULT 'reviewer',
  ADD CONSTRAINT payroll_review_actor_origin CHECK (
    (decision_origin='reviewer' AND reviewed_by_user_id IS NOT NULL) OR
    (decision_origin='policy' AND reviewed_by_user_id IS NULL)
  );
