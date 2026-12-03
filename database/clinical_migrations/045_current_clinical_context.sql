CREATE TABLE IF NOT EXISTS clinical_client_context (
  agency_id INT NOT NULL,
  client_id INT NOT NULL,
  presenting_problem TEXT NULL,
  revision INT NOT NULL DEFAULT 1,
  updated_by_user_id INT NOT NULL,
  updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (agency_id, client_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
