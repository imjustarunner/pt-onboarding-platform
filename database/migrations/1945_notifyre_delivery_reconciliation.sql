-- Authenticated, post-cutover outbound delivery evidence. Historical receipt
-- hashes alone cannot reconstruct a provider outcome. Do not backfill them.
CREATE TABLE IF NOT EXISTS notifyre_delivery_events (
  event_key BINARY(32) PRIMARY KEY,
  agency_id INT NOT NULL,
  number_id INT NOT NULL,
  sender_number VARCHAR(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  recipient_hash BINARY(32) NULL,
  provider_sid VARBINARY(255) NOT NULL,
  provider_status VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  disposition ENUM('pending','applied','retained','review') NOT NULL DEFAULT 'pending',
  message_log_id INT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME(6) NULL DEFAULT CURRENT_TIMESTAMP(6),
  received_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY idx_notifyre_pending (disposition, next_attempt_at, event_key),
  KEY idx_notifyre_identity (agency_id, number_id, provider_sid)
) ENGINE=InnoDB;
