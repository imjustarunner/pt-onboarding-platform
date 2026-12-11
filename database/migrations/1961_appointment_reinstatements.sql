-- The original signed cancellation is retained when a new change workflow is opened.
-- Follow-up state is separate from the signed cancellation snapshot.
CREATE TABLE appointment_reinstatements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  operation_key CHAR(64) NOT NULL,
  cancellation_key CHAR(64) NOT NULL,
  appointment_id INT UNSIGNED NOT NULL,
  agency_id INT NOT NULL,
  actor_user_id INT NOT NULL,
  cancellation_operation_id CHAR(36) NULL,
  canceled_status VARCHAR(64) NOT NULL,
  original_start_at DATETIME NOT NULL,
  restored_start_at DATETIME NOT NULL,
  signed_cancellation LONGTEXT NOT NULL,
  reason_encrypted LONGTEXT NOT NULL,
  follow_up_json JSON NOT NULL,
  follow_up_state ENUM('pending','complete','superseded','review') NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY uq_reinstated_cancellation (appointment_id,cancellation_key),
  KEY ix_reinstatement_operation (operation_key),
  KEY ix_reinstatement_follow_up (follow_up_state,next_attempt_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
