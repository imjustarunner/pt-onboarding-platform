-- Migration 1951: Round 2 performance composite indexes for communications & support tickets
-- Online DDL: no table copy and concurrent DML allowed. Metadata lock acquisition
-- is bounded; retry during a quiet window if an existing transaction blocks it.
SET @perf_r2_previous_lock_wait = @@SESSION.lock_wait_timeout;
SET SESSION lock_wait_timeout = 10;

SET @perf_r2_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'support_tickets' AND INDEX_NAME = 'idx_support_tickets_agency_status_updated');
SET @perf_r2_sql = IF(@perf_r2_exists > 0, 'SELECT 1',
  'ALTER TABLE support_tickets ADD INDEX idx_support_tickets_agency_status_updated (agency_id, status, updated_at), ALGORITHM=INPLACE, LOCK=NONE');
PREPARE perf_r2_stmt FROM @perf_r2_sql;
EXECUTE perf_r2_stmt;
DEALLOCATE PREPARE perf_r2_stmt;

SET @perf_r2_exists = (SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'user_communications' AND INDEX_NAME = 'idx_user_comms_agency_delivery_gen');
SET @perf_r2_sql = IF(@perf_r2_exists > 0, 'SELECT 1',
  'ALTER TABLE user_communications ADD INDEX idx_user_comms_agency_delivery_gen (agency_id, delivery_status, generated_at), ALGORITHM=INPLACE, LOCK=NONE');
PREPARE perf_r2_stmt FROM @perf_r2_sql;
EXECUTE perf_r2_stmt;
DEALLOCATE PREPARE perf_r2_stmt;

SET SESSION lock_wait_timeout = @perf_r2_previous_lock_wait;
