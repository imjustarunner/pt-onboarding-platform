-- Staff-initiated reminders only. No recipients are enrolled or emailed here.
CREATE TABLE IF NOT EXISTS hiring_portal_reminders (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 agency_id INT NOT NULL,
 candidate_user_id INT NOT NULL,
 requested_by_user_id INT NOT NULL,
 request_key CHAR(36) NOT NULL,
 preview_hash CHAR(64) NOT NULL,
 phase VARCHAR(20) NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'sending',
 communication_id BIGINT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 finished_at DATETIME(6) NULL,
 UNIQUE KEY hiring_reminder_request (agency_id,candidate_user_id,request_key),
 KEY hiring_reminder_recent (agency_id,candidate_user_id,created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
