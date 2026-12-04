ALTER TABLE company_document_learning
  ADD COLUMN unassigned_at DATETIME(3) NULL,
  ADD COLUMN unassigned_by_user_id INT NULL,
  ADD COLUMN assignment_email_status ENUM('queued','sending','sent','pending','failed','cancelled') NULL,
  ADD INDEX document_learning_assignment_email (assignment_email_status, id);
