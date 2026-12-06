CREATE TABLE IF NOT EXISTS school_session_attendance_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  appointment_id INT NOT NULL,
  school_year VARCHAR(9) NOT NULL,
  event_kind ENUM('late_cancel','no_show') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_school_attendance_visit (appointment_id,client_id),
  KEY ix_school_attendance_year (agency_id,client_id,school_year)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS school_session_provider_notices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  appointment_id INT NOT NULL,
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  provider_id INT NOT NULL,
  event_key VARCHAR(120) NOT NULL,
  payload LONGTEXT NOT NULL,
  status ENUM('pending','sending','sent','review','skipped') NOT NULL DEFAULT 'pending',
  communication_id INT DEFAULT NULL,
  claimed_at DATETIME DEFAULT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_school_provider_notice (appointment_id,event_key),
  KEY ix_school_provider_notice_pending (status,id)
) ENGINE=InnoDB;
