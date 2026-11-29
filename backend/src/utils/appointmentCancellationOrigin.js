// Keep chart and dashboard attendance attribution aligned.
export const appointmentCancellationOriginSql = `CASE
  WHEN a.status NOT IN ('canceled','cancelled','canceled_by_provider','canceled_by_client','canceled_by_guardian','canceled_by_organization','canceled_by_agency','late_canceled') THEN NULL
  WHEN JSON_OVERLAPS(COALESCE(JSON_EXTRACT(a.cancellation_recommendation_json,'$.facts.reasons'),JSON_ARRAY()),
    JSON_ARRAY('weather','holiday','facility_school_issue','school_closure','facility_closure')) OR
    JSON_UNQUOTE(JSON_EXTRACT(a.cancellation_recommendation_json,'$.facts.initiator')) IN ('facility_school','agency')
    OR a.status IN ('canceled_by_organization','canceled_by_agency') THEN 'neutral'
  WHEN a.status IN ('canceled_by_client','canceled_by_guardian') OR
    JSON_UNQUOTE(JSON_EXTRACT(a.cancellation_recommendation_json,'$.facts.initiator')) IN ('client','parent_guardian','caregiver') THEN 'family'
  WHEN a.status='canceled_by_provider' OR
    JSON_UNQUOTE(JSON_EXTRACT(a.cancellation_recommendation_json,'$.facts.initiator')) IN ('provider','clinician','coach') THEN 'provider'
  ELSE 'unknown' END`;
