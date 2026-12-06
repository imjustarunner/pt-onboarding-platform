-- Explicit personal copies only; no historical invitations are queued by this migration.
CREATE TABLE IF NOT EXISTS meeting_personal_invitation_copies (
  invitation_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  delivery_status VARCHAR(16) NOT NULL DEFAULT 'pending',
  recipient_email VARCHAR(320) NULL,
  communication_id INT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sent_at DATETIME NULL,
  KEY ix_personal_meeting_invitation_due (delivery_status),
  CONSTRAINT fk_personal_meeting_invitation FOREIGN KEY (invitation_id) REFERENCES meeting_email_invitations(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Preserve the original schedule when the host attests to corrected in-person time.
CREATE TABLE IF NOT EXISTS scheduled_meeting_finalizations (
  event_id INT NOT NULL PRIMARY KEY,
  log_id INT NOT NULL,
  actor_user_id INT NOT NULL,
  scheduled_start_at DATETIME NOT NULL,
  scheduled_end_at DATETIME NOT NULL,
  actual_start_at DATETIME NOT NULL,
  actual_end_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_scheduled_meeting_finalization_event FOREIGN KEY (event_id) REFERENCES provider_schedule_events(id),
  CONSTRAINT fk_scheduled_meeting_finalization_log FOREIGN KEY (log_id) REFERENCES manual_meeting_logs(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
