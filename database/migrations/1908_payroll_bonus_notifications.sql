-- Each applied discretionary bonus change and its delivery receipt are retained.
CREATE TABLE IF NOT EXISTS payroll_bonus_notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  payroll_period_id INT NOT NULL,
  user_id INT NOT NULL,
  actor_user_id INT NOT NULL,
  previous_amount DECIMAL(12,2) NOT NULL,
  total_amount DECIMAL(12,2) NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  reason TEXT NOT NULL,
  awarded_by VARCHAR(200) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  attempts INT NOT NULL DEFAULT 0,
  communication_id BIGINT UNSIGNED NULL,
  internet_message_id VARCHAR(255) NULL,
  error_code VARCHAR(100) NULL,
  next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  sent_at DATETIME NULL,
  KEY idx_bonus_delivery (status,next_attempt_at),
  KEY idx_bonus_provider (agency_id,user_id,payroll_period_id,id)
);
