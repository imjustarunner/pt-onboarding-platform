CREATE TABLE IF NOT EXISTS clinical_intake_amendment_heads (
  agency_id INT NOT NULL, intake_draft_id BIGINT NOT NULL,
  effective_id BIGINT NULL, pending_id BIGINT NULL,
  PRIMARY KEY (agency_id,intake_draft_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS clinical_intake_amendments (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL, client_id INT NOT NULL, intake_draft_id BIGINT NOT NULL,
  parent_id BIGINT NULL, author_user_id INT NOT NULL, supervisor_user_id INT NULL,
  reason TEXT NOT NULL, changes_enc MEDIUMTEXT NOT NULL, content_hash CHAR(64) NOT NULL,
  signed_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  INDEX idx_intake_amendment_source (agency_id,intake_draft_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS clinical_intake_amendment_approvals (
  amendment_id BIGINT PRIMARY KEY, actor_user_id INT NOT NULL,
  content_hash CHAR(64) NOT NULL,
  approved_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TRIGGER clinical_intake_amendments_no_update BEFORE UPDATE ON clinical_intake_amendments FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Intake amendments are immutable';

CREATE TRIGGER clinical_intake_amendments_no_delete BEFORE DELETE ON clinical_intake_amendments FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Intake amendments are immutable';

CREATE TRIGGER clinical_intake_amendment_approvals_no_update BEFORE UPDATE ON clinical_intake_amendment_approvals FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Intake amendment approvals are immutable';

CREATE TRIGGER clinical_intake_amendment_approvals_no_delete BEFORE DELETE ON clinical_intake_amendment_approvals FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Intake amendment approvals are immutable';
