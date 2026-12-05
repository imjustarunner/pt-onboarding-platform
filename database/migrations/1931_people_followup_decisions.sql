-- Per-company outreach cases. No existing applications, signatures or completions are removed.
CREATE TABLE IF NOT EXISTS hiring_followup_cases (
  agency_id INT NOT NULL,
  candidate_user_id INT NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'open',
  employment_state VARCHAR(20) NOT NULL DEFAULT 'unknown',
  response_due_at DATETIME(3) NULL,
  last_response_at DATETIME(3) NULL,
  review_task_id INT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (agency_id,candidate_user_id),
  INDEX followup_deadline (status,response_due_at)
);
CREATE TABLE IF NOT EXISTS hiring_followup_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  candidate_user_id INT NOT NULL,
  actor_user_id INT NOT NULL,
  event_type VARCHAR(40) NOT NULL,
  detail_json JSON NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX followup_history (agency_id,candidate_user_id,id)
);
CREATE TABLE IF NOT EXISTS hiring_followup_drafts (
  id CHAR(36) PRIMARY KEY,
  agency_id INT NOT NULL,
  candidate_user_id INT NOT NULL,
  created_by_user_id INT NOT NULL,
  selection_json JSON NOT NULL,
  facts_hash CHAR(64) NOT NULL,
  subject VARCHAR(240) NOT NULL,
  body TEXT NOT NULL,
  required_parts_json JSON NOT NULL,
  generator VARCHAR(30) NOT NULL,
  delivery_status VARCHAR(30) NOT NULL DEFAULT 'draft',
  communication_id INT NULL,
  action_applied_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX followup_saved_drafts (agency_id,candidate_user_id,created_at)
);
