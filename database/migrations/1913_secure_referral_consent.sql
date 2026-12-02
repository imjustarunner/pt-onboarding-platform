-- Referrer contact entries are private unless staff explicitly publish them.
ALTER TABLE referral_directory_entries ADD COLUMN is_public_listing BOOLEAN NOT NULL DEFAULT TRUE;
CREATE TABLE IF NOT EXISTS secure_referral_requests (
 id CHAR(36) PRIMARY KEY,
 agency_id INT NOT NULL,
 website_slug VARCHAR(32) NOT NULL,
 status VARCHAR(32) NOT NULL,
 payload_encrypted LONGBLOB NOT NULL,
 encryption_metadata JSON NOT NULL,
 idempotency_digest BINARY(32) NOT NULL,
 token_digest BINARY(32) NULL,
 expires_at DATETIME NOT NULL,
 delivery_state VARCHAR(20) NOT NULL DEFAULT 'pending',
 delivery_reference VARCHAR(255) NULL,
 ticket_id INT NULL,
 client_id INT NULL,
 entry_id INT NULL,
 reviewed_by_user_id INT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_secure_referral_retry(agency_id,idempotency_digest),
 UNIQUE KEY uq_secure_referral_token(token_digest),
 KEY idx_secure_referral_queue(agency_id,status,created_at),
 FOREIGN KEY(agency_id) REFERENCES agencies(id),
 FOREIGN KEY(ticket_id) REFERENCES support_tickets(id),
 FOREIGN KEY(client_id) REFERENCES clients(id),
 FOREIGN KEY(entry_id) REFERENCES referral_directory_entries(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS secure_referral_events (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 referral_id CHAR(36) NOT NULL,
 agency_id INT NOT NULL,
 actor_kind VARCHAR(32) NOT NULL,
 actor_user_id INT NULL,
 event_type VARCHAR(40) NOT NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 KEY idx_secure_referral_events(referral_id,id),
 FOREIGN KEY(referral_id) REFERENCES secure_referral_requests(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
