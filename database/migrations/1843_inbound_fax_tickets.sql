-- One durable support ticket and at most one reviewed client per received fax.
-- Fax content remains in the encrypted AuricWell records and intake drafts.
CREATE TABLE IF NOT EXISTS inbound_fax_tickets (
  fax_record_id CHAR(36) NOT NULL PRIMARY KEY,
  practice_id CHAR(36) NOT NULL,
  agency_id INT NOT NULL,
  ticket_id INT NOT NULL,
  client_id INT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_inbound_fax_ticket (ticket_id),
  INDEX idx_inbound_fax_agency (agency_id, created_at),
  FOREIGN KEY (fax_record_id) REFERENCES auricwell_records(id),
  FOREIGN KEY (practice_id) REFERENCES auricwell_practices(id),
  FOREIGN KEY (agency_id) REFERENCES agencies(id),
  FOREIGN KEY (ticket_id) REFERENCES support_tickets(id),
  FOREIGN KEY (client_id) REFERENCES clients(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
