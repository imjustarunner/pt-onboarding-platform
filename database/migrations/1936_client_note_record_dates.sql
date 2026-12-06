-- Event dates may be historical. Preserve original creation/update/audit times.
ALTER TABLE client_notes ADD COLUMN record_date DATE NULL AFTER category;
