-- Preserve the selected existing writing template separately from plan provenance.
-- Historical plans keep their content, approval status, and source_tool_id.
ALTER TABLE clinical_treatment_plans ADD COLUMN plan_aid_id VARCHAR(48) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL;
