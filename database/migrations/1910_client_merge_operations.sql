-- Durable two-phase merge journal. Prepared branches remain recoverable if a
-- process stops between data-plane commits. No client rows are changed here.
CREATE TABLE IF NOT EXISTS client_merge_operations (
 id CHAR(36) PRIMARY KEY,
 keep_client_id INT NOT NULL,
 source_client_ids_json JSON NOT NULL,
 actor_user_id INT NOT NULL,
 state VARCHAR(32) NOT NULL,
 main_xid VARCHAR(80) NOT NULL,
 clinical_xid VARCHAR(80) NOT NULL,
 manifest_json JSON NOT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 INDEX ix_client_merge_pending (keep_client_id,state)
) ENGINE=InnoDB;
