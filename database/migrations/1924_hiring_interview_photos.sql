CREATE TABLE IF NOT EXISTS hiring_interview_photos (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  interview_id BIGINT NOT NULL,
  captured_by_user_id INT NOT NULL,
  storage_key VARCHAR(255) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_hiring_interview_photos_interview (interview_id, id),
  CONSTRAINT fk_hiring_interview_photos_interview FOREIGN KEY (interview_id) REFERENCES hiring_interviews (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
