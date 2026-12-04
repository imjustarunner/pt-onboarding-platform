-- Migration 1927: training package releases, per-tenant registry and exact-slide checkpoints
-- Additive only. No existing learning, assignment, attempt or completion row is updated.
-- Renumbered from the review export's 1607 (already used by 1607_document_analytics.sql).
CREATE TABLE IF NOT EXISTS training_package_releases (
  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  agency_id INT NOT NULL,
  document_key VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  package_id VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  package_version VARCHAR(31) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  package_hash CHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  package_json JSON NOT NULL,
  baseline_hash CHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL,
  status ENUM('draft','published') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft',
  created_by_user_id INT NOT NULL,
  reviewed_by_user_id INT NULL,
  review_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  published_at DATETIME NULL,
  UNIQUE KEY training_package_edition (agency_id, document_key, package_version),
  KEY training_package_agency (agency_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS training_package_registry (
  agency_id INT NOT NULL,
  document_key VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  package_id VARCHAR(80) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  current_release_id INT NOT NULL,
  PRIMARY KEY (agency_id, document_key),
  UNIQUE KEY training_package_identity (agency_id, package_id),
  CONSTRAINT training_package_current_release FOREIGN KEY (current_release_id) REFERENCES training_package_releases(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CREATE TABLE IF NOT EXISTS company_document_learning_checkpoints (
  learning_id INT NOT NULL PRIMARY KEY,
  course_revision VARCHAR(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  slide_id VARCHAR(180) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT document_learning_checkpoint_parent FOREIGN KEY (learning_id) REFERENCES company_document_learning(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
