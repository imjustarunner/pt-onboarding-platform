-- Retain the original encryption identity when a reviewed same-agency school
-- reconciliation changes a private attachment's chart link. No file is rewritten.
SET @school_merge_aad_column = (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='client_phi_documents' AND COLUMN_NAME='encryption_source_client_id');
SET @school_merge_aad_ddl = IF(@school_merge_aad_column=0,
  'ALTER TABLE client_phi_documents ADD COLUMN encryption_source_client_id INT NULL COMMENT ''Original client identity for encrypted attachment AAD after reviewed merge''',
  'SELECT 1');
PREPARE school_merge_aad_statement FROM @school_merge_aad_ddl;
EXECUTE school_merge_aad_statement;
DEALLOCATE PREPARE school_merge_aad_statement;
