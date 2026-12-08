-- Proposed 1951: reserve against current migration register before integration.
-- Evidence of a native message commit, NOT delivery/read confirmation.
-- No historical backfill. Message IDs remain evidence after unsend/deletion.
CREATE TABLE IF NOT EXISTS conversa_native_draft_receipts (
  user_id INT NOT NULL,
  thread_id INT NOT NULL,
  agency_id INT NOT NULL,
  revision INT UNSIGNED NOT NULL,
  message_id BIGINT UNSIGNED NOT NULL,
  recorded_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (user_id,thread_id,agency_id,revision),
  CONSTRAINT fk_conversa_draft_receipt_owner FOREIGN KEY (user_id,thread_id)
    REFERENCES conversa_native_thread_drafts(user_id,thread_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
