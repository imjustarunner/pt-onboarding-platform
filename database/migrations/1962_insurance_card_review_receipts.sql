CREATE TABLE IF NOT EXISTS insurance_card_review_receipts (
  agency_id INT NOT NULL,
  profile_id BIGINT NOT NULL,
  cycle_hash CHAR(64) NOT NULL,
  received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  ticket_id BIGINT NOT NULL,
  PRIMARY KEY (agency_id,profile_id,cycle_hash),
  UNIQUE KEY uq_card_review_ticket(ticket_id)
);
ALTER TABLE claimmd_eligibility_usage ADD COLUMN inquiry_hash CHAR(64) NULL,
  ADD INDEX idx_eligibility_inquiry(agency_id,client_id,inquiry_hash,created_at);
