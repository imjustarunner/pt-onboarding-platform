CREATE TABLE IF NOT EXISTS tutoring_board_devices (
  id CHAR(36) PRIMARY KEY,
  appointment_id BIGINT NOT NULL,
  session_id BIGINT NOT NULL,
  agency_id INT NOT NULL,
  provider_id INT NOT NULL,
  client_id INT NOT NULL,
  board_id BIGINT NOT NULL,
  scheduled_end DATETIME NOT NULL,
  invite_hash BINARY(32) UNIQUE,
  device_hash BINARY(32) UNIQUE,
  exchange_until DATETIME NOT NULL,
  expires_at DATETIME NOT NULL,
  revoked_at DATETIME NULL,
  INDEX board_device_appointment (appointment_id, revoked_at)
);
