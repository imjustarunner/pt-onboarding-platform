-- Additive personal state only. No historical read positions or archives are inferred.
-- Apply before the paired Package05 code. Use the migration ledger; do not rerun blindly.
-- The migration runner skips duplicate-column statements during recovery.
-- Keep each addition independent so one existing position cannot hide a missing one.
ALTER TABLE communication_conversation_reads
  ADD COLUMN last_read_message_id BIGINT UNSIGNED NULL;
ALTER TABLE communication_conversation_reads
  ADD COLUMN last_read_sms_message_id BIGINT UNSIGNED NULL;
ALTER TABLE support_ticket_reads
  ADD COLUMN last_read_message_id BIGINT UNSIGNED NULL;
ALTER TABLE mobile_message_archives
  ADD COLUMN last_message_id BIGINT UNSIGNED NULL;
ALTER TABLE chat_thread_reads
  ADD COLUMN forced_unread BOOLEAN NOT NULL DEFAULT FALSE;

-- One ordering boundary per reader, independent from tenant selection. Only a
-- deliberate Mark unread advances this epoch. Passive read acknowledgments
-- captured before that command cannot silently clear its result afterward.
CREATE TABLE IF NOT EXISTS conversa_user_read_epochs (
  user_id INT NOT NULL,
  epoch BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY(user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
