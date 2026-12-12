-- Run on the clinical reporting connection. Includes non-demo charts outside synthetic agency 450.
-- All output is aggregate. No chart identifiers or note text are returned.
-- Counts describe potential display exposure, not an incorrect submitted claim.
WITH signed AS (
  SELECT n.id,n.client_id,n.clinical_session_id,n.agency_id,
    NULLIF(TRIM(s.place_of_service),'') session_pos,
    CASE WHEN r.id IS NOT NULL THEN JSON_EXTRACT(r.snapshot_json,'$.metadataJson.structuredChart')
      ELSE JSON_EXTRACT(n.metadata_json,'$.structuredChart') END chart,
    CASE WHEN r.id IS NOT NULL THEN JSON_EXTRACT(r.snapshot_json,'$.encounterContext')
      ELSE JSON_EXTRACT(n.metadata_json,'$.sessionContext') END context_data,
    r.id revision_id
  FROM clinical_notes n
  JOIN onboarding_stage.clients p ON p.id=n.client_id AND p.agency_id=n.agency_id AND COALESCE(p.is_demo,0)=0
  LEFT JOIN clinical_sessions s ON s.id=n.clinical_session_id AND s.agency_id=n.agency_id AND s.client_id=n.client_id
  LEFT JOIN clinical_note_revision_heads h ON h.clinical_note_id=n.id AND h.agency_id=n.agency_id
  LEFT JOIN clinical_note_revisions orig ON orig.id=h.original_revision_id AND orig.clinical_note_id=n.id AND orig.agency_id=n.agency_id AND orig.revision_number=1
  LEFT JOIN clinical_note_revisions r ON r.id=h.effective_revision_id AND r.clinical_note_id=n.id AND r.agency_id=n.agency_id AND orig.id IS NOT NULL
  WHERE n.agency_id<>450 AND n.is_deleted=0 AND n.provider_signed_at IS NOT NULL AND UPPER(n.note_type)='INTAKE'
), values_by_note AS (
  SELECT signed.*,
    COALESCE(NULLIF(NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(context_data,'$.placeOfService'))),'null'),''),
      NULLIF(NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(chart,'$.placeOfService'))),'null'),'')) documented_pos,
    COALESCE(NULLIF(NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(context_data,'$.locationLabel'))),'null'),''),
      NULLIF(NULLIF(TRIM(JSON_UNQUOTE(JSON_EXTRACT(chart,'$.locationLabel'))),'null'),'')) documented_setting,
    GREATEST(COALESCE(JSON_LENGTH(chart,'$.diagnoses'),0),COALESCE(JSON_LENGTH(chart,'$.intakeDiagnoses'),0)) diagnosis_candidates
  FROM signed
)
SELECT COUNT(*) signed_intakes,
  COUNT(CASE WHEN revision_id IS NULL THEN 1 END) without_usable_revision,
  COUNT(CASE WHEN session_pos IS NULL AND documented_pos IS NOT NULL THEN 1 END) session_pos_blank_documented_pos_available,
  COUNT(CASE WHEN session_pos IS NULL AND documented_setting IS NOT NULL THEN 1 END) session_pos_blank_documented_setting_available,
  COUNT(CASE WHEN session_pos IS NOT NULL AND documented_pos IS NOT NULL AND session_pos<>documented_pos THEN 1 END) session_pos_differs_from_documented_pos,
  COUNT(CASE WHEN diagnosis_candidates>0 THEN 1 END) with_stored_diagnosis_candidates,
  COUNT(CASE WHEN EXISTS(SELECT 1 FROM onboarding_stage.clinical_note_drafts d WHERE d.agency_id=v.agency_id AND d.client_id=v.client_id AND d.clinical_session_id=v.clinical_session_id AND d.archived_at IS NULL) THEN 1 END) with_active_draft_on_same_encounter,
  COUNT(CASE WHEN EXISTS(SELECT 1 FROM clinical_claims c WHERE c.agency_id=v.agency_id AND c.client_id=v.client_id AND c.is_deleted=0 AND (c.clinical_note_id=v.id OR (c.clinical_note_id IS NULL AND c.clinical_session_id=v.clinical_session_id)) AND v.documented_pos IS NOT NULL AND NULLIF(TRIM(c.place_of_service),'') IS NOT NULL AND v.documented_pos<>c.place_of_service) THEN 1 END) with_direct_claim_pos_difference,
  COUNT(CASE WHEN EXISTS(SELECT 1 FROM clinical_claims c WHERE c.agency_id=v.agency_id AND c.client_id=v.client_id AND c.is_deleted=0 AND (c.clinical_note_id=v.id OR (c.clinical_note_id IS NULL AND c.clinical_session_id=v.clinical_session_id)) AND (NULLIF(TRIM(c.rendering_npi),'') IS NULL OR NULLIF(TRIM(c.billing_npi),'') IS NULL)) THEN 1 END) with_direct_claim_missing_npi,
  COUNT(CASE WHEN EXISTS(SELECT 1 FROM clinical_claims c WHERE c.agency_id=v.agency_id AND c.client_id=v.client_id AND c.clinical_session_id=v.clinical_session_id AND c.clinical_note_id IS NULL AND c.is_deleted=0) THEN 1 END) with_encounter_only_direct_claim
FROM values_by_note v;
