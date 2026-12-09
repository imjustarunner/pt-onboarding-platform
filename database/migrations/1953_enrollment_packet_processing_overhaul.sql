-- Migration 1953: Enrollment packet processing sessions, ownership locks, exceptions, accountability audit trail
-- Tracks administrative paper-packet processing state, queue status, record_version optimistic locking,
-- structured exceptions/follow-ups, machine-vs-human field provenance summary (no raw PHI/OCR),
-- insurance verification handoff linkage, and supervisor-auditable processing events.

CREATE TABLE IF NOT EXISTS enrollment_packet_processing_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  client_id INT NOT NULL,
  agency_id INT NOT NULL,
  school_organization_id INT NULL DEFAULT NULL,
  phi_document_id INT NOT NULL,
  referral_draft_id INT NULL DEFAULT NULL,
  queue_status ENUM(
    'ready_to_process',
    'in_progress',
    'needs_followup',
    'awaiting_insurance',
    'processed'
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ready_to_process',
  record_version INT UNSIGNED NOT NULL DEFAULT 1,
  assigned_user_id INT NULL DEFAULT NULL,
  locked_by_user_id INT NULL DEFAULT NULL,
  locked_at DATETIME NULL DEFAULT NULL,
  lock_expires_at DATETIME NULL DEFAULT NULL,
  started_by_user_id INT NULL DEFAULT NULL,
  started_at DATETIME NULL DEFAULT NULL,
  last_activity_at DATETIME NULL DEFAULT NULL,
  last_activity_by_user_id INT NULL DEFAULT NULL,
  completed_by_user_id INT NULL DEFAULT NULL,
  completed_at DATETIME NULL DEFAULT NULL,
  template_id VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
  template_version VARCHAR(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
  packet_locale VARCHAR(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
  packet_receipt_date DATE NULL DEFAULT NULL,
  insurance_task_id INT NULL DEFAULT NULL,
  insurance_handoff_status ENUM(
    'not_started',
    'created',
    'updated',
    'not_required',
    'failed'
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'not_started',
  clinical_review_required TINYINT(1) NOT NULL DEFAULT 0,
  clinical_review_routed_at DATETIME NULL DEFAULT NULL,
  step_timestamps_json JSON NULL DEFAULT NULL,
  exceptions_json JSON NULL DEFAULT NULL,
  provenance_summary_json JSON NULL DEFAULT NULL,
  override_audit_json JSON NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrollment_packet_session_client_doc (client_id, phi_document_id),
  KEY idx_enrollment_packet_agency_queue (agency_id, queue_status, last_activity_at),
  KEY idx_enrollment_packet_assigned (agency_id, assigned_user_id, queue_status),
  KEY idx_enrollment_packet_locked (locked_by_user_id, lock_expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS enrollment_packet_processing_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  client_id INT NOT NULL,
  agency_id INT NOT NULL,
  phi_document_id INT NOT NULL,
  actor_user_id INT NULL DEFAULT NULL,
  event_type VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  step_key VARCHAR(40) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL DEFAULT NULL,
  details_json JSON NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_enrollment_packet_events_session (session_id, created_at),
  KEY idx_enrollment_packet_events_client (agency_id, client_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
