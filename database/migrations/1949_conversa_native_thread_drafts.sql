-- Proposed number 1949: coordinator must reconcile with current main and pending migrations.
-- Additive only. Native internal root-message drafts; no backfill, no messages sent.
CREATE TABLE IF NOT EXISTS conversa_native_thread_drafts (
  user_id INT NOT NULL,
  thread_id INT NOT NULL,
  agency_id INT NOT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  review_required TINYINT(1) NOT NULL DEFAULT 0,
  ciphertext MEDIUMTEXT NULL,
  iv VARCHAR(64) NULL,
  auth_tag VARCHAR(64) NULL,
  key_id VARCHAR(255) NULL,
  updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id, thread_id),
  CONSTRAINT fk_conversa_draft_actor FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_conversa_draft_thread FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE,
  INDEX idx_conversa_draft_agency (agency_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
