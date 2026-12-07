// Literal schema identifiers are supplied by the provisioning workflow; the procedure accepts no SQL or input.
export function importedDiagnosisReviewQuery(main, clinical) {
  if (![main,clinical].every(value=>/^[a-zA-Z0-9_]+$/.test(value))) throw Error('Invalid schema.');
  const m='`'+main+'`.', c='`'+clinical+'`.';
  return `WITH
  tagged AS (
    SELECT DISTINCT agency_id, CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.clientId')) AS UNSIGNED) client_id,
         CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.draftId')) AS UNSIGNED) draft_id
    FROM ${m}user_activity_log WHERE action_type='note_aid_intake_draft_created'
      AND JSON_VALID(metadata) AND JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.recordsImport'))='true'
  ), import_plans AS (
    SELECT agency_id,client_id,id FROM ${c}clinical_treatment_plans WHERE
      LEFT(source_tool_id,CHAR_LENGTH('ehr_transition_import:'))='ehr_transition_import:'
      OR LEFT(source_tool_id,CHAR_LENGTH('client_records_import:'))='client_records_import:'
  ), cohort AS (
    SELECT agency_id,id client_id FROM ${m}clients WHERE JSON_VALID(onboarding_docs_json)
      AND JSON_CONTAINS_PATH(onboarding_docs_json,'one','$.recordsImport')
    UNION SELECT agency_id,client_id FROM import_plans
    UNION SELECT agency_id,client_id FROM tagged WHERE client_id IS NOT NULL
  ), intakes AS (
    SELECT i.id,i.agency_id,i.client_id,i.service_code,i.status,i.confirmed_dx_json confirmed,i.suggested_dx_json suggested,
      EXISTS(SELECT 1 FROM tagged t WHERE t.agency_id=i.agency_id AND t.client_id=i.client_id AND t.draft_id=i.id) exact_import
    FROM cohort k JOIN ${m}client_intake_note_drafts i ON i.agency_id=k.agency_id AND i.client_id=k.client_id
  ), fields AS (
    SELECT i.*, 'intake_confirmed' kind, confirmed raw_dx FROM intakes i
    UNION ALL SELECT i.*, 'intake_suggested', suggested FROM intakes i
  ), unpacked AS (
    SELECT f.*,CASE WHEN NOT JSON_VALID(raw_dx) OR raw_dx IS NULL THEN JSON_ARRAY()
      WHEN JSON_TYPE(raw_dx)='ARRAY' THEN raw_dx
      WHEN JSON_TYPE(JSON_EXTRACT(raw_dx,'$.diagnoses'))='ARRAY' THEN JSON_EXTRACT(raw_dx,'$.diagnoses')
      ELSE JSON_ARRAY(COALESCE(JSON_EXTRACT(raw_dx,'$.primary'),CAST(raw_dx AS JSON))) END members
    FROM fields f
  ), encounter_dx AS (
    SELECT u.agency_id,u.client_id,u.kind source,u.id source_id,u.status,u.exact_import,
      u.service_code,COALESCE(j.code,j.snake_code,j.camel_code,'') dx,COALESCE(j.description,'') description,
      COALESCE(j.justification,'') rationale,j.pos=1 primary_position,
      NOT JSON_VALID(u.raw_dx) malformed
    FROM unpacked u LEFT JOIN JSON_TABLE(CAST(u.members AS JSON),'$[*]' COLUMNS(pos FOR ORDINALITY,
      code VARCHAR(64) PATH '$.code',snake_code VARCHAR(64) PATH '$.icd10_code',camel_code VARCHAR(64) PATH '$.icd10Code',
      description TEXT PATH '$.description',justification TEXT PATH '$.justification')) j ON TRUE
    WHERE u.raw_dx IS NOT NULL OR u.kind='intake_suggested'
  ), grouped_rows AS (
    SELECT * FROM encounter_dx
    UNION ALL
    SELECT p.agency_id,p.client_id,'imported_plan',p.id,NULL,1,NULL,COALESCE(d.icd10_code,''),COALESCE(d.description,''),
      COALESCE(pd.justification,''),COALESCE(pd.is_primary,0),0 FROM import_plans p
      LEFT JOIN ${c}clinical_treatment_plan_diagnoses pd ON pd.treatment_plan_id=p.id
      LEFT JOIN ${c}clinical_diagnoses d ON d.id=pd.diagnosis_id AND d.agency_id=p.agency_id AND d.client_id=p.client_id
    UNION ALL
    SELECT k.agency_id,k.client_id,IF(d.is_active=1,'active_chart_row','historical_chart_row'),d.id,NULL,0,NULL,d.icd10_code,
      COALESCE(d.description,''),COALESCE(d.justification,''),d.is_primary,0 FROM cohort k
      JOIN ${c}clinical_diagnoses d ON d.agency_id=k.agency_id AND d.client_id=k.client_id
    UNION ALL SELECT k.agency_id,k.client_id,'cohort',k.client_id,NULL,0,NULL,'','','',0,0 FROM cohort k
  )
  SELECT agency_id,client_id,source,source_id,status,exact_import,primary_position,
    CASE WHEN UPPER(TRIM(dx)) REGEXP '^([A-Z][0-9][A-Z0-9]([.][A-Z0-9]{1,4})?|H[0-9]{4}|[0-9]{5})$' THEN UPPER(TRIM(dx)) ELSE NULL END review_code,
    COALESCE(UPPER(TRIM(dx)) NOT REGEXP '^[FZ]' AND TRIM(dx)<>'',0) outside_f_z,
    (UPPER(TRIM(dx))='H00') h00,
    (UPPER(TRIM(dx))='H00' AND UPPER(service_code)='H0031') h00_on_h0031_intake,
    (UPPER(TRIM(dx)) IN ('H0031','H0002','90791') OR (TRIM(dx)<>'' AND UPPER(TRIM(dx))=UPPER(service_code))) service_as_diagnosis,
    (LOWER(CONCAT(description,' ',rationale,' ',dx)) REGEXP '(^|[[:space:]])(payer|insurer|insurance|member (id|number)|subscriber (id|number))[[:space:]]*[:#]') payer_text,
    COALESCE(malformed,0) malformed, (TRIM(dx)='') no_code
  FROM grouped_rows ORDER BY agency_id,client_id,source,source_id`;
}
