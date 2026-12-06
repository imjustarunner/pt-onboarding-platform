-- Durable classification for legacy chat objects shared with the workout
-- storage namespace. Never delete these classifications when a message is
-- unsent: chat_message_attachments has an ON DELETE CASCADE foreign key.
-- No message, attachment reference, object, or permission is rewritten here.
--
-- RELEASE GATE: quiesce legacy chat attachment inserts/updates AND message or
-- attachment deletion until this entire migration and capture verification
-- finish. An equivalent demonstrably race-free bootstrap is acceptable. DDL is
-- not transactional; table creation alone is not readiness. The trigger definer
-- must retain the privileges needed to insert into the registry at runtime.
-- Previously orphaned objects whose references were already deleted cannot be
-- classified by this backfill and require a separate authorized inventory.
-- Check the complete filename/hash against the release migration ledger; 1939
-- is the next number only in the reviewed e3f66e4 snapshot. Do not rewrite an
-- already applied index-only migration under this same name.

CREATE TABLE communication_private_chat_objects (
  object_key VARBINARY(2048) NOT NULL,
  first_attachment_id INT NULL,
  first_seen_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (object_key)
) ENGINE=InnoDB;

CREATE INDEX idx_chat_attachment_storage_path
  ON chat_message_attachments (file_path(191));

-- Single-statement triggers work with the shared migration statement parser;
-- no DELIMITER directive or DELETE trigger is required. The binary object key
-- preserves case and trailing bytes independently of the source text collation.
-- The pattern matches normalizedChatStoragePath: either no upload prefix, or
-- one or more lowercase uploads/ prefixes optionally preceded by one slash.
CREATE TRIGGER conversa_private_chat_object_insert AFTER INSERT ON chat_message_attachments
FOR EACH ROW INSERT IGNORE INTO communication_private_chat_objects (object_key, first_attachment_id)
SELECT CAST(SUBSTRING_INDEX(NEW.file_path,'/',-2) AS BINARY), NEW.id
WHERE REGEXP_LIKE(NEW.file_path,'^(/?(uploads/)+)?challenge_workouts/[^/]+$','c')
  AND INSTR(NEW.file_path,CHAR(92))=0 AND INSTR(NEW.file_path,CHAR(0))=0
  AND CAST(SUBSTRING_INDEX(NEW.file_path,'/',-1) AS BINARY) NOT IN (CAST('.' AS BINARY),CAST('..' AS BINARY));

CREATE TRIGGER conversa_private_chat_object_update AFTER UPDATE ON chat_message_attachments
FOR EACH ROW INSERT IGNORE INTO communication_private_chat_objects (object_key, first_attachment_id)
SELECT CAST(SUBSTRING_INDEX(NEW.file_path,'/',-2) AS BINARY), NEW.id
WHERE REGEXP_LIKE(NEW.file_path,'^(/?(uploads/)+)?challenge_workouts/[^/]+$','c')
  AND INSTR(NEW.file_path,CHAR(92))=0 AND INSTR(NEW.file_path,CHAR(0))=0
  AND CAST(SUBSTRING_INDEX(NEW.file_path,'/',-1) AS BINARY) NOT IN (CAST('.' AS BINARY),CAST('..' AS BINARY));

INSERT IGNORE INTO communication_private_chat_objects (object_key, first_attachment_id)
SELECT CAST(SUBSTRING_INDEX(file_path,'/',-2) AS BINARY), id
FROM chat_message_attachments
WHERE REGEXP_LIKE(file_path,'^(/?(uploads/)+)?challenge_workouts/[^/]+$','c')
  AND INSTR(file_path,CHAR(92))=0 AND INSTR(file_path,CHAR(0))=0
  AND CAST(SUBSTRING_INDEX(file_path,'/',-1) AS BINARY) NOT IN (CAST('.' AS BINARY),CAST('..' AS BINARY));
