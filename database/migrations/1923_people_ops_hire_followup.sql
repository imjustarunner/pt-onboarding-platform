CREATE TABLE IF NOT EXISTS hire_followup_settings (
  agency_id INT PRIMARY KEY,
  reviewer_user_id INT NOT NULL,
  orientation_user_id INT NOT NULL,
  orientation_checklist JSON NOT NULL,
  monitor_email VARCHAR(254) NULL,
  updated_by_user_id INT NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS hire_followup (
  user_id INT NOT NULL,
  agency_id INT NOT NULL,
  phase ENUM('internal_review','orientation') NOT NULL,
  assignee_user_id INT NOT NULL,
  task_id INT NULL,
  checklist JSON NOT NULL,
  completed_at DATETIME NULL,
  completed_by_user_id INT NULL,
  completion_details JSON NULL,
  notice_status ENUM('pending','sending','sent','held') NOT NULL DEFAULT 'pending',
  welcome_status ENUM('pending','sending','sent','held') NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, agency_id, phase),
  KEY hire_followup_queue (assignee_user_id, agency_id, phase, completed_at),
  KEY hire_followup_deliveries (notice_status, welcome_status),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS hire_monitor_notices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  user_id INT NOT NULL,
  event_key VARCHAR(180) NOT NULL,
  event_type VARCHAR(40) NOT NULL,
  monitor_email VARCHAR(254) NOT NULL,
  communication_id BIGINT UNSIGNED NULL,
  status ENUM('pending','sending','sent','held','skipped') NOT NULL DEFAULT 'pending',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY hire_monitor_event (agency_id,user_id,event_key),
  KEY hire_monitor_delivery (status,id),
  FOREIGN KEY (agency_id) REFERENCES agencies(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
