-- Persist the staff-selected end date independently of the last occurrence.
-- This migration creates no appointments and changes no existing schedules.
CREATE TABLE IF NOT EXISTS appointment_series_end_dates (
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  series_key VARCHAR(128) NOT NULL,
  until_date DATE NOT NULL,
  revision INT NOT NULL DEFAULT 1,
  cancellation_operation_id CHAR(36) NULL,
  cancellation_appointment_id INT NULL,
  updated_by_user_id INT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (agency_id, provider_user_id, series_key)
);
