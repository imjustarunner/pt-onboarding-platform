-- Provider defaults are metadata; signed plan content and historical approvals stay intact.
CREATE TABLE IF NOT EXISTS clinical_provider_treatment_plan_assignments (
 id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
 agency_id INT NOT NULL,
 client_id INT NOT NULL,
 provider_user_id INT NOT NULL,
 treatment_plan_id BIGINT NULL,
 effective_from DATE NOT NULL,
 effective_to DATE NULL,
 assigned_by_user_id INT NOT NULL,
 assigned_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 KEY idx_provider_plan_scope (agency_id,client_id,provider_user_id,effective_from,effective_to),
 KEY idx_provider_plan_client (client_id),
 FOREIGN KEY (treatment_plan_id) REFERENCES clinical_treatment_plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
