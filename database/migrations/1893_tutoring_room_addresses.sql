-- Private navigation references. Authorization is checked separately on every request.
CREATE TABLE IF NOT EXISTS tutoring_room_addresses (
  appointment_id INT UNSIGNED NOT NULL PRIMARY KEY,
  room_ref CHAR(48) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  CONSTRAINT fk_tutoring_room_address_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(id) ON DELETE CASCADE
);
