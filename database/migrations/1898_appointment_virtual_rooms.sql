-- Append-only room history. A room belongs to one agency/provider/client series.
-- Does not generate links, send messages, or alter existing appointments.
CREATE TABLE IF NOT EXISTS appointment_virtual_rooms (
  agency_id INT NOT NULL,
  provider_user_id INT NOT NULL,
  client_id INT NOT NULL,
  series_key VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision INT NOT NULL,
  effective_from DATETIME(3) NOT NULL,
  room_type ENUM('google_meet','doxy') NOT NULL,
  room_url VARCHAR(2048) NOT NULL,
  space_name VARCHAR(255) NULL,
  organizer_email VARCHAR(255) NULL,
  created_by_user_id INT NULL,
  actor_kind ENUM('authenticated_staff','scheduling_service') NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (agency_id,provider_user_id,client_id,series_key,revision)
);
