-- Optional personal oversight is independent of read receipts and shared work.
-- No historical review or assignment is inferred or backfilled.
CREATE TABLE IF NOT EXISTS communication_work_reviews (
  agency_id INT NOT NULL,
  conversation_id INT NOT NULL,
  user_id INT NOT NULL,
  activity_id BIGINT UNSIGNED NOT NULL,
  reviewed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (agency_id, conversation_id, user_id),
  KEY idx_work_reviews_viewer (agency_id, user_id, reviewed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS communication_work_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agency_id INT NOT NULL,
  conversation_id INT NOT NULL,
  ticket_id INT NULL,
  actor_user_id INT NOT NULL,
  action VARCHAR(24) NOT NULL,
  prior_status VARCHAR(32) NULL,
  next_status VARCHAR(32) NULL,
  prior_owner_user_id INT NULL,
  next_owner_user_id INT NULL,
  activity_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_work_events_conversation (agency_id, conversation_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Persist automation evidence on its exact canonical email. A projection or a
-- later human reply must not inherit the latest message's automation headers.
ALTER TABLE support_ticket_email_messages
  ADD COLUMN is_automated_notice TINYINT(1) NOT NULL DEFAULT 0;
