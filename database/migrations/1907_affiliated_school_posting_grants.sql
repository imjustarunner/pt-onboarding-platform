CREATE TABLE IF NOT EXISTS affiliated_school_posting_grants (
  agency_id INT NOT NULL,
  user_id INT NOT NULL,
  school_id INT NOT NULL,
  group_email VARCHAR(254) CHARACTER SET ascii NOT NULL,
  work_group_email VARCHAR(254) CHARACTER SET ascii NOT NULL,
  directory_member_id VARCHAR(255) CHARACTER SET ascii NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  revoked_at DATETIME(3) NULL,
  PRIMARY KEY (agency_id, user_id, school_id, work_group_email),
  KEY idx_school_posting_active (revoked_at, created_at)
);
