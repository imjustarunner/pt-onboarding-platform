-- Anonymous website referrals are private intake requests, never signed care
-- consent or automatically-created patient records. No PHI is stored plaintext.
CREATE TABLE IF NOT EXISTS public_care_referrals (
  id CHAR(36) NOT NULL PRIMARY KEY,
  agency_id INT NOT NULL,
  website_slug VARCHAR(64) NOT NULL,
  idempotency_digest BINARY(32) NOT NULL,
  payload_encrypted LONGBLOB NOT NULL,
  encryption_metadata JSON NOT NULL,
  ticket_id INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_public_care_retry (agency_id,website_slug,idempotency_digest),
  KEY idx_public_care_agency_created (agency_id,created_at),
  CONSTRAINT fk_public_care_agency FOREIGN KEY (agency_id) REFERENCES agencies(id),
  CONSTRAINT fk_public_care_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS public_care_referral_access (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  referral_id CHAR(36) NOT NULL,
  agency_id INT NOT NULL,
  user_id INT NOT NULL,
  accessed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_public_care_access (referral_id,accessed_at),
  CONSTRAINT fk_public_care_access_referral FOREIGN KEY (referral_id) REFERENCES public_care_referrals(id),
  CONSTRAINT fk_public_care_access_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
