-- A kiosk visit may belong directly to an appointment that has no office event.
ALTER TABLE office_client_checkin_submissions
  MODIFY event_id INT NULL,
  ADD COLUMN appointment_id INT UNSIGNED NULL,
  ADD KEY idx_office_checkin_appointment (appointment_id, scheduled_start_at),
  ADD CONSTRAINT fk_office_submission_appointment
    FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE SET NULL;
