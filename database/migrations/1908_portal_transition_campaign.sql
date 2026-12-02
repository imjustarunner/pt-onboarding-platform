-- Disabled until the release coordinator enables the approved campaign.
-- This migration creates empty ledgers; it never enrolls or emails a recipient.
CREATE TABLE IF NOT EXISTS portal_transition_campaign_queue (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 guardian_user_id INT NOT NULL,
 recipient_hash CHAR(64) NOT NULL,
 agency_id INT NOT NULL,
 client_id INT NOT NULL,
 state VARCHAR(24) NOT NULL DEFAULT 'queued',
 reason VARCHAR(120) NULL,
 last_window VARCHAR(16) NULL,
 communication_id BIGINT NULL,
 external_message_id VARCHAR(255) NULL,
 approval_reference VARCHAR(200) NOT NULL,
 automation_actor VARCHAR(80) NOT NULL DEFAULT 'auricwell_transition_campaign',
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 attempted_at DATETIME(6) NULL,
 sent_at DATETIME(6) NULL,
 updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
 UNIQUE KEY transition_account_once (guardian_user_id),
 UNIQUE KEY transition_address_once (recipient_hash),
 KEY transition_queue (state,attempted_at,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS portal_transition_campaign_windows (
 window_key VARCHAR(16) NOT NULL PRIMARY KEY,
 cutoff_id BIGINT UNSIGNED NOT NULL,
 attempts SMALLINT UNSIGNED NOT NULL DEFAULT 0,
 approval_reference VARCHAR(200) NOT NULL,
 started_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 completed_at DATETIME(6) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS portal_transition_text_links (
 token_hash CHAR(64) NOT NULL PRIMARY KEY,
 queue_id BIGINT UNSIGNED NOT NULL,
 agency_id INT NOT NULL,
 client_id INT NOT NULL,
 guardian_user_id INT NOT NULL,
 recipient_hash CHAR(64) NOT NULL,
 phone_hash CHAR(64) NULL,
 expires_at DATETIME NOT NULL,
 consent_at DATETIME(6) NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 KEY transition_text_queue (queue_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
