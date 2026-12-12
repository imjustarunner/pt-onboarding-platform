-- Aggregate-only historical display exposure. Native session IDs and chart
-- links stay inside the query. Count each active visit once and keep actual
-- payments independent of the absence of an insurance claim.
WITH missing AS (
 SELECT s.id,s.agency_id,s.client_id,s.appointment_id,s.office_event_id,s.billing_encounter_id
 FROM clinical_sessions s
 WHERE s.encounter_status='completed' AND s.agency_id<>450
 AND NOT EXISTS (SELECT 1 FROM clinical_claims c WHERE c.agency_id=s.agency_id AND c.client_id=s.client_id AND c.clinical_session_id=s.id AND c.is_deleted=0)
 AND NOT EXISTS (SELECT 1 FROM clinical_claim_sessions g JOIN clinical_claims c ON c.id=g.clinical_claim_id AND c.agency_id=g.agency_id
    WHERE g.agency_id=s.agency_id AND g.clinical_session_id=s.id AND c.client_id=s.client_id AND c.is_deleted=0)
 AND NOT EXISTS (SELECT 1 FROM clinical_notes n JOIN clinical_claims c ON c.clinical_note_id=n.id AND c.agency_id=n.agency_id AND c.client_id=n.client_id
    WHERE n.agency_id=s.agency_id AND n.client_id=s.client_id AND n.clinical_session_id=s.id AND c.is_deleted=0)
 AND NOT EXISTS (SELECT 1 FROM onboarding_stage.billing_encounters b WHERE b.client_id=s.client_id AND b.agency_id=s.agency_id
    AND (b.id=s.billing_encounter_id OR b.clinical_session_id=s.id))
 AND NOT EXISTS (SELECT 1 FROM onboarding_stage.clinical_work_archive_resources r JOIN onboarding_stage.clinical_work_archives a ON a.id=r.archive_id
    WHERE a.agency_id=s.agency_id AND a.restored_at IS NULL AND ((r.resource_type='clinical_session' AND r.resource_id=s.id) OR (r.resource_type='appointment' AND r.resource_id=s.appointment_id) OR (r.resource_type='office_event' AND r.resource_id=s.office_event_id) OR (r.resource_type='billing_encounter' AND r.resource_id=s.billing_encounter_id)))
)
SELECT 'completed_without_link' AS measure,COUNT(*) AS record_count,COUNT(DISTINCT m.agency_id) AS agency_count FROM missing m JOIN onboarding_stage.clients p ON p.id=m.client_id AND p.agency_id=m.agency_id WHERE COALESCE(p.is_demo,0)=0
UNION ALL
SELECT 'original_claim_public_ref_differs',COUNT(*),COUNT(DISTINCT c.agency_id)
FROM clinical_claims c JOIN clinical_claim_references r ON r.clinical_claim_id=c.id AND r.agency_id=c.agency_id
JOIN onboarding_stage.clients p ON p.id=c.client_id AND p.agency_id=c.agency_id
WHERE c.is_deleted=0 AND c.agency_id<>450 AND COALESCE(p.is_demo,0)=0 AND JSON_EXTRACT(c.metadata_json,'$.resubmission.sourceClaimId') IS NULL
 AND NOT (CAST(c.claim_number AS BINARY) <=> CAST(r.public_reference AS BINARY));
