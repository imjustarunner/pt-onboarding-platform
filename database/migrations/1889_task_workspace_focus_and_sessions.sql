-- Add references to existing work; no task records or existing preferences are replaced.
CREATE TABLE IF NOT EXISTS task_focus_items (
  user_id INT NOT NULL,
  task_id INT NOT NULL,
  agency_id INT NOT NULL,
  focus_day DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, agency_id, focus_day, task_id),
  INDEX idx_task_focus_task (task_id)
);

CREATE TABLE IF NOT EXISTS task_project_sessions (
  project_id INT NOT NULL PRIMARY KEY,
  session_key CHAR(36) NOT NULL,
  host_user_id INT NOT NULL,
  mode ENUM('in_person', 'video') NOT NULL,
  room_sid VARCHAR(512) NULL,
  current_tab VARCHAR(32) NOT NULL DEFAULT 'overview',
  revision INT NOT NULL DEFAULT 1,
  started_at DATETIME NOT NULL,
  ended_at DATETIME NULL,
  expires_at DATETIME NOT NULL
);
