-- Durable progress for canonical appointments (virtual and non-office in-person).
CREATE TABLE IF NOT EXISTS appointment_booking_jobs (
 id CHAR(36) PRIMARY KEY,
 request_id CHAR(36) NOT NULL,
 agency_id INT NOT NULL,
 provider_user_id INT NOT NULL,
 created_by_user_id INT NOT NULL,
 status ENUM('queued','processing','completed','failed') NOT NULL DEFAULT 'queued',
 phase VARCHAR(32) NOT NULL DEFAULT 'preparing',
 total_count INT NOT NULL,
 completed_count INT NOT NULL DEFAULT 0,
 input_encrypted LONGTEXT NOT NULL,
 result_json JSON NULL,
 error_message VARCHAR(500) NULL,
 lease_token CHAR(36) NULL,
 lease_until DATETIME NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY request_once (created_by_user_id,request_id),
 KEY pending_jobs (status,created_at)
);
