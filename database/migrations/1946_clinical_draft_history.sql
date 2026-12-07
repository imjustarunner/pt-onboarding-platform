-- PROVISIONAL number: release coordinator must reconcile latest main before applying.
-- Main database. Additive; activate CLINICAL_DRAFT_HISTORY_ENABLED only after readiness.
-- No foreign keys/cascading deletes: deletion of a draft preserves encrypted evidence.
-- No automatic purge is introduced. Original snapshots remain immutable.
-- Existing API accepts up to 1.5M narrative characters; TEXT cannot hold its
-- encrypted representation. Widen only this existing nullable column. The
-- coordinator's runner checks the exact prior type/null contract before applying.
-- Review table-lock/DDL timing through the normal release process; no values change.
ALTER TABLE clinical_note_drafts MODIFY COLUMN input_text LONGTEXT NULL;

CREATE TABLE IF NOT EXISTS clinical_note_draft_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  draft_id INT NOT NULL,
  owner_user_id INT NOT NULL,
  agency_id INT NULL,
  client_id INT NULL,
  clinical_session_id INT NULL,
  office_event_id INT NULL,
  capture_revision CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  parent_history_id BIGINT UNSIGNED NULL,
  payload_schema_version SMALLINT UNSIGNED NOT NULL,
  payload_encrypted LONGTEXT NOT NULL,
  payload_ciphertext_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_type VARCHAR(32) NOT NULL,
  operation_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  actor_kind ENUM('user','system') NOT NULL,
  actor_user_id INT NULL,
  automation_principal VARCHAR(120) NULL,
  restored_from_history_id BIGINT UNSIGNED NULL,
  captured_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  UNIQUE KEY draft_history_state (draft_id,capture_revision,event_type),
  KEY draft_history_scope (draft_id,owner_user_id,agency_id,client_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clinical_note_draft_history_reads (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  history_id BIGINT UNSIGNED NOT NULL,
  draft_id INT NOT NULL,
  actor_user_id INT NOT NULL,
  agency_id INT NULL,
  client_id INT NULL,
  read_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY draft_history_read_entry (history_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Single-statement triggers work with the established migration statement runner.
DROP TRIGGER IF EXISTS clinical_note_draft_history_no_update;
CREATE TRIGGER clinical_note_draft_history_no_update BEFORE UPDATE ON clinical_note_draft_history
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Saved draft history is immutable';
DROP TRIGGER IF EXISTS clinical_note_draft_history_no_delete;
CREATE TRIGGER clinical_note_draft_history_no_delete BEFORE DELETE ON clinical_note_draft_history
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Saved draft history is retained';
DROP TRIGGER IF EXISTS clinical_note_draft_history_reads_no_update;
CREATE TRIGGER clinical_note_draft_history_reads_no_update BEFORE UPDATE ON clinical_note_draft_history_reads
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Draft history access evidence is immutable';
DROP TRIGGER IF EXISTS clinical_note_draft_history_reads_no_delete;
CREATE TRIGGER clinical_note_draft_history_reads_no_delete BEFORE DELETE ON clinical_note_draft_history_reads
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Draft history access evidence is retained';
