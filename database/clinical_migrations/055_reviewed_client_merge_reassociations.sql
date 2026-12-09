-- Requires immutable revisions (027) and covering attribution (052).
-- This migration queues no merges and changes no existing chart or signature.
-- A reviewed merge records its exact source/target and preserved original hash
-- in the same clinical XA branch before changing a chart association.
CREATE TABLE IF NOT EXISTS clinical_client_merge_reassociations (
 merge_operation_id CHAR(36) NOT NULL,
 record_type ENUM('note','addendum') NOT NULL,
 record_id BIGINT NOT NULL,
 agency_id INT NOT NULL,
 clinical_note_id BIGINT NOT NULL,
 source_client_id INT NOT NULL,
 target_client_id INT NOT NULL,
 original_revision_id BIGINT UNSIGNED NOT NULL,
 original_content_hash CHAR(64) NOT NULL,
 actor_user_id INT NOT NULL,
 created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 PRIMARY KEY(merge_operation_id,record_type,record_id),
 KEY ix_client_merge_exact_record(record_type,record_id,agency_id,source_client_id,target_client_id),
 CONSTRAINT fk_client_merge_original_revision FOREIGN KEY(original_revision_id) REFERENCES clinical_note_revisions(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TRIGGER clinical_client_merge_reassociations_no_update BEFORE UPDATE ON clinical_client_merge_reassociations FOR EACH ROW
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Clinical client merge reassociations are append-only';
CREATE TRIGGER clinical_client_merge_reassociations_no_delete BEFORE DELETE ON clinical_client_merge_reassociations FOR EACH ROW
 SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Clinical client merge reassociations cannot be deleted';

DROP TRIGGER IF EXISTS clinical_notes_signed_content_guard;
CREATE TRIGGER clinical_notes_signed_content_guard BEFORE UPDATE ON clinical_notes FOR EACH ROW
BEGIN
  IF OLD.provider_signed_at IS NOT NULL AND (
    NOT(OLD.title <=> NEW.title) OR NOT(OLD.note_payload <=> NEW.note_payload) OR NOT(OLD.note_type <=> NEW.note_type)
    OR NOT(OLD.is_billable <=> NEW.is_billable) OR NOT(OLD.clinical_session_id <=> NEW.clinical_session_id)
    OR NOT(OLD.agency_id <=> NEW.agency_id) OR (NOT(OLD.client_id <=> NEW.client_id) AND NOT EXISTS(SELECT 1 FROM clinical_client_merge_reassociations m
      JOIN clinical_note_revision_heads h ON h.clinical_note_id=m.clinical_note_id AND h.agency_id=m.agency_id
      JOIN clinical_note_revisions r ON r.id=h.original_revision_id AND r.clinical_note_id=h.clinical_note_id AND r.agency_id=h.agency_id
      WHERE m.record_type='note' AND m.record_id=OLD.id AND m.clinical_note_id=OLD.id
        AND m.agency_id=OLD.agency_id AND m.source_client_id=OLD.client_id AND m.target_client_id=NEW.client_id
        AND m.original_revision_id=r.id AND m.original_content_hash=r.content_hash)) OR NOT(OLD.created_by_user_id <=> NEW.created_by_user_id)
    OR NOT(OLD.provider_signed_at <=> NEW.provider_signed_at) OR NOT(OLD.provider_signed_by_user_id <=> NEW.provider_signed_by_user_id)
    OR NOT(OLD.covering_rendered_by_user_id <=> NEW.covering_rendered_by_user_id) OR NOT(OLD.content_hash <=> NEW.content_hash) OR (NEW.is_deleted=1 AND OLD.is_deleted=0)
    OR NOT(OLD.primary_diagnosis_id <=> NEW.primary_diagnosis_id) OR NOT(OLD.diagnostic_justification <=> NEW.diagnostic_justification)
    OR (OLD.supervisor_cosigned_at IS NOT NULL AND (NOT(OLD.supervisor_cosigned_at <=> NEW.supervisor_cosigned_at) OR NOT(OLD.supervisor_cosigned_by_user_id <=> NEW.supervisor_cosigned_by_user_id)))
    OR NOT(JSON_REMOVE(COALESCE(OLD.metadata_json,JSON_OBJECT()),'$.supervisorQueue','$.supervisorCosign','$.supervisorCosignHistory','$.reviewRequests','$.serviceDetailAmendments','$.billingAmendments','$.printUpload','$.digitalShare')
      <=> JSON_REMOVE(COALESCE(NEW.metadata_json,JSON_OBJECT()),'$.supervisorQueue','$.supervisorCosign','$.supervisorCosignHistory','$.reviewRequests','$.serviceDetailAmendments','$.billingAmendments','$.printUpload','$.digitalShare'))
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Signed clinical content is immutable; use a linked revision';
  END IF;
END;

-- Signed addition content and signing evidence remain immutable. Only the
-- audited client association may change; the immutable original snapshot stays.
DROP TRIGGER IF EXISTS clinical_note_signed_addenda_no_update;
CREATE TRIGGER clinical_note_signed_addenda_no_update BEFORE UPDATE ON clinical_note_addenda FOR EACH ROW
BEGIN
 IF OLD.author_signed_at IS NOT NULL AND (
   (OLD.client_id <=> NEW.client_id)
   OR NOT(OLD.id <=> NEW.id) OR NOT(OLD.clinical_note_id <=> NEW.clinical_note_id)
   OR NOT(OLD.agency_id <=> NEW.agency_id) OR NOT(OLD.body <=> NEW.body)
   OR NOT(OLD.created_by_user_id <=> NEW.created_by_user_id) OR NOT(OLD.created_at <=> NEW.created_at)
   OR NOT(OLD.entry_kind <=> NEW.entry_kind) OR NOT(OLD.entry_reason <=> NEW.entry_reason)
   OR NOT(OLD.author_signed_at <=> NEW.author_signed_at)
   OR (NOT(OLD.client_id <=> NEW.client_id) AND NOT EXISTS(SELECT 1 FROM clinical_client_merge_reassociations m
      JOIN clinical_note_revision_heads h ON h.clinical_note_id=m.clinical_note_id AND h.agency_id=m.agency_id
      JOIN clinical_note_revisions r ON r.id=h.original_revision_id AND r.clinical_note_id=h.clinical_note_id AND r.agency_id=h.agency_id
      WHERE m.record_type='addendum' AND m.record_id=OLD.id AND m.clinical_note_id=OLD.clinical_note_id
        AND m.agency_id=OLD.agency_id AND m.source_client_id=OLD.client_id AND m.target_client_id=NEW.client_id
        AND m.original_revision_id=r.id AND m.original_content_hash=r.content_hash))
 ) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Signed clinical additions are immutable';END IF;
END;
