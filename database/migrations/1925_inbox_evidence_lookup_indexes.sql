-- Indexed candidates for historical inbox classification. These virtual columns
-- retain full Unicode/PAD SPACE equality; CRC32 only selects candidates. Readers
-- MUST still compare the original IDs, tenant and subject after each lookup.
-- Online DDL: no table copy and concurrent DML allowed. Metadata lock acquisition
-- is bounded; retry during a quiet window if an existing transaction blocks it.
SET @inbox_evidence_previous_lock_wait=@@SESSION.lock_wait_timeout;
SET SESSION lock_wait_timeout=10;

SET @inbox_evidence_exists=(SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND COLUMN_NAME='inbox_thread_key');
SET @inbox_evidence_sql=IF(@inbox_evidence_exists>0,'SELECT 1','ALTER TABLE user_communications ADD COLUMN inbox_thread_key INT UNSIGNED GENERATED ALWAYS AS (CRC32(TRIM(TRAILING WEIGHT_STRING(_utf8mb4'' '' COLLATE utf8mb4_unicode_ci) FROM WEIGHT_STRING(CONVERT(JSON_UNQUOTE(JSON_EXTRACT(metadata,''$.threadId'')) USING utf8mb4) COLLATE utf8mb4_unicode_ci)))) VIRTUAL, ALGORITHM=INPLACE, LOCK=NONE');
PREPARE inbox_evidence_stmt FROM @inbox_evidence_sql;
EXECUTE inbox_evidence_stmt;
DEALLOCATE PREPARE inbox_evidence_stmt;

SET @inbox_evidence_exists=(SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND INDEX_NAME='idx_communications_inbox_thread');
SET @inbox_evidence_sql=IF(@inbox_evidence_exists>0,'SELECT 1','ALTER TABLE user_communications ADD INDEX idx_communications_inbox_thread (agency_id,inbox_thread_key), ALGORITHM=INPLACE, LOCK=NONE');
PREPARE inbox_evidence_stmt FROM @inbox_evidence_sql;
EXECUTE inbox_evidence_stmt;
DEALLOCATE PREPARE inbox_evidence_stmt;

SET @inbox_evidence_exists=(SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND COLUMN_NAME='inbox_message_key');
SET @inbox_evidence_sql=IF(@inbox_evidence_exists>0,'SELECT 1','ALTER TABLE user_communications ADD COLUMN inbox_message_key INT UNSIGNED GENERATED ALWAYS AS (CRC32(TRIM(TRAILING WEIGHT_STRING(_utf8mb4'' '' COLLATE utf8mb4_unicode_ci) FROM WEIGHT_STRING(CONVERT(JSON_UNQUOTE(JSON_EXTRACT(metadata,''$.internetMessageId'')) USING utf8mb4) COLLATE utf8mb4_unicode_ci)))) VIRTUAL, ALGORITHM=INPLACE, LOCK=NONE');
PREPARE inbox_evidence_stmt FROM @inbox_evidence_sql;
EXECUTE inbox_evidence_stmt;
DEALLOCATE PREPARE inbox_evidence_stmt;

SET @inbox_evidence_exists=(SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='user_communications' AND INDEX_NAME='idx_communications_inbox_message');
SET @inbox_evidence_sql=IF(@inbox_evidence_exists>0,'SELECT 1','ALTER TABLE user_communications ADD INDEX idx_communications_inbox_message (agency_id,inbox_message_key), ALGORITHM=INPLACE, LOCK=NONE');
PREPARE inbox_evidence_stmt FROM @inbox_evidence_sql;
EXECUTE inbox_evidence_stmt;
DEALLOCATE PREPARE inbox_evidence_stmt;

SET SESSION lock_wait_timeout=@inbox_evidence_previous_lock_wait;
