ALTER TABLE appointment_virtual_rooms
  ADD COLUMN guest_verified_at DATETIME(3) NULL AFTER organizer_email;
