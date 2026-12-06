-- Read-only evidence for the coordinator. Run on the intended schema with
-- writers and destructive operations quiesced. See the package 01 runbook.
SELECT DATABASE() AS verified_schema, VERSION() AS mysql_version;
SELECT table_name, engine FROM information_schema.tables
 WHERE table_schema=DATABASE() AND table_name='communication_private_chat_objects';
SELECT column_name,column_type,is_nullable,column_default
 FROM information_schema.columns WHERE table_schema=DATABASE()
 AND table_name='communication_private_chat_objects' ORDER BY ordinal_position;
SELECT table_name,index_name,column_name,seq_in_index,sub_part,non_unique
 FROM information_schema.statistics WHERE table_schema=DATABASE()
 AND ((table_name='communication_private_chat_objects' AND index_name='PRIMARY')
   OR (table_name='chat_message_attachments' AND index_name='idx_chat_attachment_storage_path'));
SELECT trigger_name,event_manipulation,action_timing,event_object_table,definer,action_statement
 FROM information_schema.triggers WHERE trigger_schema=DATABASE()
 AND trigger_name IN ('conversa_private_chat_object_insert','conversa_private_chat_object_update')
 ORDER BY trigger_name;

-- The optional announcement column is reported as schema metadata only.
-- The universal inventory below never references it, so both supported schema
-- variants work. Other nonlegacy internal paths include announcement candidates
-- and require an authorized source review; a nonzero count alone is not proof
-- of exposure. This script neither grants nor changes any attachment access.
SELECT COUNT(*) > 0 AS announcement_column_present
 FROM information_schema.columns WHERE table_schema=DATABASE()
 AND table_name='chat_messages' AND column_name='announcement_id';

WITH attachment_keys AS (
 SELECT a.id, a.file_path,
   CAST(SUBSTRING_INDEX(a.file_path,'/',-2) AS BINARY) AS object_key,
   REGEXP_LIKE(a.file_path,'^(/?(uploads/)+)?challenge_workouts/[^/]+$','c')
     AND INSTR(a.file_path,CHAR(92))=0 AND INSTR(a.file_path,CHAR(0))=0
     AND CAST(SUBSTRING_INDEX(a.file_path,'/',-1) AS BINARY) NOT IN
       (CAST('.' AS BINARY),CAST('..' AS BINARY)) AS legacy,
   t.message_channel
 FROM chat_message_attachments a LEFT JOIN chat_messages m ON m.id=a.message_id
 LEFT JOIN chat_threads t ON t.id=m.thread_id
)
SELECT COUNT(*) AS attachment_rows,
 COUNT(DISTINCT IF(legacy,object_key,NULL)) AS supported_legacy_keys,
 COUNT(DISTINCT IF(legacy AND r.object_key IS NULL,a.object_key,NULL)) AS missing_registry_keys,
 COUNT(CASE WHEN NOT legacy AND message_channel='internal' AND
   NOT REGEXP_LIKE(file_path,'^secure-messages/internal/[1-9][0-9]*/[1-9][0-9]*/[a-f0-9]{48}[.]bin$','c') THEN 1 END)
 AS other_internal_paths_including_announcement_candidates_to_review,
 COUNT(CASE WHEN message_channel IS NULL OR file_path IS NULL THEN 1 END) AS incomplete_references
 FROM attachment_keys a LEFT JOIN communication_private_chat_objects r USING(object_key);
-- Count outstanding rows, including ambiguous or previously attempted sends.
-- Filter by the channel first. Secure queue payloads have their own format.
SELECT q.status,COUNT(DISTINCT q.id) AS internal_items_with_attachment_entries,
 COUNT(*) AS attachment_entries,
 SUM(CASE WHEN REGEXP_LIKE(COALESCE(j.camel_path,j.snake_path,''),'^secure-messages/internal/[1-9][0-9]*/[1-9][0-9]*/[a-f0-9]{48}[.]bin$','c')
          THEN 0 ELSE 1 END) AS legacy_or_unrecognized_entries
 FROM hub_message_queue q JOIN JSON_TABLE(q.payload_json,'$.attachments[*]' COLUMNS
 (camel_path VARCHAR(512) PATH '$.filePath' NULL ON ERROR,
  snake_path VARCHAR(512) PATH '$.file_path' NULL ON ERROR)) j ON TRUE
 WHERE q.channel='internal'
 GROUP BY q.status ORDER BY q.status;
