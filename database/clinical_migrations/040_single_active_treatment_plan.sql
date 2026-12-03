-- One current approved treatment plan per author, client and agency.
-- Pending drafts and every signed document/signature remain intact.
-- Keep each provider's most recently created approved version. This correction
-- affects installations where 040 has not run; never rerun a recorded migration
-- or reactivate historical records without clinician review.
UPDATE clinical_treatment_plans AS plan
JOIN (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY agency_id, client_id, created_by_user_id ORDER BY created_at DESC, id DESC
  ) AS position_in_chart
  FROM clinical_treatment_plans
  WHERE status IN ('active', 'final', 'finalized')
) AS ranked ON ranked.id = plan.id
SET plan.status = 'superseded', plan.updated_at = CURRENT_TIMESTAMP
WHERE ranked.position_in_chart > 1;
