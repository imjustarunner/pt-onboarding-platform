-- Conversa Package 04. Additive provenance only; no historical owner inference.
-- Apply before the family reply router and email assignment commands are enabled.
CREATE TABLE IF NOT EXISTS communication_routing_assignments (
  conversation_id INT NOT NULL,
  agency_id INT NOT NULL,
  client_id INT NULL,
  source ENUM('automatic_clinical','explicit_support','legacy_unknown') NOT NULL,
  owner_user_id INT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  review_reason VARCHAR(80) NULL,
  source_communication_id INT NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (conversation_id),
  KEY idx_communication_routing_review (agency_id,needs_review,conversation_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Append-only application journal. No FK cascade may remove routing evidence.
CREATE TABLE IF NOT EXISTS communication_routing_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  conversation_id INT NOT NULL,
  agency_id INT NOT NULL,
  client_id INT NULL,
  action VARCHAR(40) NOT NULL,
  old_owner_user_id INT NULL,
  new_owner_user_id INT NULL,
  actor_user_id INT NULL,
  actor_kind ENUM('user','family_reply_router') NOT NULL,
  reason VARCHAR(80) NULL,
  source_communication_id INT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_communication_routing_events (agency_id,conversation_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS communication_sender_review_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  agency_id INT NOT NULL,
  conversation_id INT NOT NULL,
  actor_user_id INT NOT NULL,
  action VARCHAR(40) NOT NULL,
  sender_email_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  previous_unknown BOOLEAN NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_communication_sender_review (agency_id,conversation_id,id),
  KEY idx_communication_sender_trust (agency_id,sender_email_hash,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
