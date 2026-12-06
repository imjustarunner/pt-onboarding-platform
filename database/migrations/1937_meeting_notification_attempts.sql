-- One durable receipt for each explicitly configured notification channel.
-- No historical mail or texts are queued by this migration.
CREATE TABLE IF NOT EXISTS meeting_notification_attempts (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 meeting_type VARCHAR(24) NOT NULL,
 meeting_id INT NOT NULL,
 agency_id INT NOT NULL,
 user_id INT NOT NULL,
 notification_key VARCHAR(80) NOT NULL,
 start_at DATETIME NOT NULL,
 channel VARCHAR(16) NOT NULL,
 delivery_status VARCHAR(24) NOT NULL DEFAULT 'sending',
 recipient_address VARCHAR(320) NULL,
 requested_rsvp BOOLEAN NOT NULL DEFAULT FALSE,
 communication_id INT NULL,
 sms_log_id INT NULL,
 notification_id INT NULL,
 error_code VARCHAR(100) NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 sent_at DATETIME NULL,
 UNIQUE KEY uq_meeting_notification_channel (meeting_type,meeting_id,user_id,notification_key,start_at,channel),
 KEY ix_meeting_notification_history (agency_id,created_at),
 KEY ix_meeting_notification_message (communication_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Older change receipts did not retain the meeting or saved-email link. Keep
-- those rows intact; capture both fields for new changes without replaying mail.
ALTER TABLE meeting_change_deliveries
 ADD COLUMN event_id INT NULL,
 ADD COLUMN communication_id INT NULL,
 ADD COLUMN delivery_status VARCHAR(24) NOT NULL DEFAULT 'sent',
 ADD KEY ix_meeting_change_history (event_id,created_at);

ALTER TABLE meeting_reminder_deliveries ADD COLUMN sms_log_id INT NULL;
