-- Candidate number only: reconcile ledger and full filename before application.
-- Transactional dirty generations for ticket-backed email. No message or file
-- is changed by this migration, and no email is sent by the worker.
-- Install every trigger before bootstrap; verify definer privileges and
-- deadlock/rollback behavior under native MySQL before enabling the worker.
-- Keep existing read fallback; a completed generation is not a proof that
-- every historical mirror/attachment is complete or still authorized.
CREATE TABLE IF NOT EXISTS conversa_ticket_projection_work (
  ticket_id INT NOT NULL,
  revision BIGINT UNSIGNED NOT NULL DEFAULT 1,
  projected_revision BIGINT UNSIGNED NOT NULL DEFAULT 0,
  next_attempt_at DATETIME(6) NULL DEFAULT CURRENT_TIMESTAMP(6),
  last_success_at DATETIME(6) NULL,
  failures INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (ticket_id),
  KEY idx_conversa_projection_due (next_attempt_at,ticket_id)
) ENGINE=InnoDB;

CREATE TRIGGER IF NOT EXISTS conversa_projection_ticket_ins AFTER INSERT ON support_tickets
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (NEW.id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_ticket_upd AFTER UPDATE ON support_tickets
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
SELECT DISTINCT changes.ticket_id,1,UTC_TIMESTAMP(6) FROM
  (SELECT OLD.id AS ticket_id UNION ALL SELECT NEW.id) changes ORDER BY changes.ticket_id
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_ticket_del AFTER DELETE ON support_tickets
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (OLD.id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_msg_ins AFTER INSERT ON support_ticket_messages
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (NEW.ticket_id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_msg_upd AFTER UPDATE ON support_ticket_messages
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
SELECT DISTINCT changes.ticket_id,1,UTC_TIMESTAMP(6) FROM
  (SELECT OLD.ticket_id AS ticket_id UNION ALL SELECT NEW.ticket_id) changes ORDER BY changes.ticket_id
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_msg_del AFTER DELETE ON support_ticket_messages
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (OLD.ticket_id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_receipt_ins AFTER INSERT ON support_ticket_email_messages
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (NEW.ticket_id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_receipt_upd AFTER UPDATE ON support_ticket_email_messages
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
SELECT DISTINCT changes.ticket_id,1,UTC_TIMESTAMP(6) FROM
  (SELECT OLD.ticket_id AS ticket_id UNION ALL SELECT NEW.ticket_id) changes ORDER BY changes.ticket_id
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_receipt_del AFTER DELETE ON support_ticket_email_messages
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (OLD.ticket_id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_file_ins AFTER INSERT ON support_ticket_attachments
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (NEW.ticket_id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_file_upd AFTER UPDATE ON support_ticket_attachments
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
SELECT DISTINCT changes.ticket_id,1,UTC_TIMESTAMP(6) FROM
  (SELECT OLD.ticket_id AS ticket_id UNION ALL SELECT NEW.ticket_id) changes ORDER BY changes.ticket_id
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

CREATE TRIGGER IF NOT EXISTS conversa_projection_file_del AFTER DELETE ON support_ticket_attachments
FOR EACH ROW INSERT INTO conversa_ticket_projection_work (ticket_id,revision,next_attempt_at)
VALUES (OLD.ticket_id,1,UTC_TIMESTAMP(6))
ON DUPLICATE KEY UPDATE revision=revision+1,next_attempt_at=UTC_TIMESTAMP(6),failures=0;

-- Bootstrap after capture triggers are installed. INSERT IGNORE does not
-- overwrite a newer generation inserted by a concurrent canonical change.
-- DDL autocommits: verify all statements, trigger definitions, and coverage;
-- do not treat partial application as readiness. Use bounded batches if the
-- coordinator's production size/lock budget requires an equivalent procedure.
INSERT IGNORE INTO conversa_ticket_projection_work (ticket_id,revision)
SELECT id,1 FROM support_tickets
WHERE agency_id IS NOT NULL AND (source_channel='email' OR
 (source_channel='public_web' AND source_email_from IS NOT NULL AND COALESCE(created_by_source_key,'')<>'office_kiosk_support'));
