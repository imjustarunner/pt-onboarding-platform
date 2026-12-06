// Scoped rollback containment. Keep message intake and unrelated delivery active.
export function conversaAttachmentHold() {
  return process.env.CONVERSA_ATTACHMENT_ROLLOUT_HOLD === 'true';
}

export function requireConversaAttachmentsAvailable() {
  if (conversaAttachmentHold()) throw Object.assign(
    new Error('Conversation attachments are temporarily paused. Keep your original file and try again after maintenance.'),
    { status: 503, code: 'CONVERSA_ATTACHMENT_MAINTENANCE' });
}

// Preserve old/invalid ordinary-attachment queue entries for owner recovery.
// Apply before LIMIT and at claim time; other delivery channels stay eligible.
export function heldHubAttachmentExclusion() {
  const privatePath = '^secure-messages/internal/[1-9][0-9]*/[1-9][0-9]*/[a-f0-9]{48}[.]bin$';
  const validity = conversaAttachmentHold() ? "JSON_LENGTH(JSON_EXTRACT(payload_json, '$.attachments')) = 0" : `NOT EXISTS (
    SELECT 1 FROM JSON_TABLE(payload_json, '$.attachments[*]' COLUMNS
      (camel_path VARCHAR(512) PATH '$.filePath' NULL ON ERROR,
       snake_path VARCHAR(512) PATH '$.file_path' NULL ON ERROR)) attachment_entry
    WHERE NOT REGEXP_LIKE(COALESCE(NULLIF(camel_path,''),snake_path,''), '${privatePath}', 'c')
      OR BINARY SUBSTRING_INDEX(COALESCE(NULLIF(camel_path,''),snake_path,''),'/',4)
        <> BINARY CONCAT('secure-messages/internal/',JSON_UNQUOTE(JSON_EXTRACT(payload_json,'$.threadId')),'/',user_id)
      OR JSON_EXTRACT(payload_json,'$.threadId') IS NULL)`;
  return `AND (channel <> 'internal' OR payload_json IS NULL OR
    (JSON_TYPE(payload_json) = 'OBJECT' AND
      (JSON_CONTAINS_PATH(payload_json, 'one', '$.attachments') = 0
       OR (JSON_TYPE(JSON_EXTRACT(payload_json, '$.attachments')) = 'ARRAY' AND ${validity}))))`;
}
