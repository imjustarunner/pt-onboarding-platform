-- Candidate number only: reconcile full filename and ledger before applying.
-- A durable reservation is never automatically recycled or expired into a new send.
-- Contains scoped IDs and a request digest, not message bodies/recipients.
CREATE TABLE IF NOT EXISTS conversa_send_intents (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_user_id INT NOT NULL,
  agency_id INT NOT NULL,
  request_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  operation VARCHAR(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_fingerprint CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  state ENUM('reserved','recorded','review','not_submitted') NOT NULL DEFAULT 'reserved',
  message_log_id BIGINT NULL,
  queue_id BIGINT NULL,
  conversation_id BIGINT NULL,
  message_id BIGINT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_conversa_send_actor_key (actor_user_id,request_key),
  KEY idx_conversa_send_review (agency_id,state,updated_at,id)
) ENGINE=InnoDB;
