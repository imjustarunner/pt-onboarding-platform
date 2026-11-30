-- Owner request 2026-11-30: Melissa Mendez provides Clinical and Learning at NLU.
-- No credential, global/admin role, compensation, other agency or public booking
-- enrollment is changed. Existing qualification checks continue to apply.
START TRANSACTION;
SET @melissa_nlu_count = (
  SELECT COUNT(*) FROM users u JOIN user_agencies ua ON ua.user_id=u.id
  JOIN agencies a ON a.id=ua.agency_id
  WHERE a.id=6 AND LOWER(a.slug) IN ('nlu','nextlevelup','next-level-up','nextleveluplcc')
    AND ua.is_active=1 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_demo,0)=0
    AND UPPER(COALESCE(u.status,'')) IN ('ACTIVE','ACTIVE_EMPLOYEE','ONBOARDING')
    AND LOWER(TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))))='melissa mendez'
    AND LOWER(u.role) NOT IN ('client','client_guardian','guardian','parent','family_member','school_staff','school','kiosk','prehire','candidate')
);
SET @melissa_nlu_id = IF(@melissa_nlu_count=1, (
  SELECT u.id FROM users u JOIN user_agencies ua ON ua.user_id=u.id
  WHERE ua.agency_id=6 AND ua.is_active=1 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_demo,0)=0
    AND UPPER(COALESCE(u.status,'')) IN ('ACTIVE','ACTIVE_EMPLOYEE','ONBOARDING')
    AND LOWER(TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))))='melissa mendez'
    AND LOWER(u.role) NOT IN ('client','client_guardian','guardian','parent','family_member','school_staff','school','kiosk','prehire','candidate') LIMIT 1
), NULL);
SET @melissa_nlu_apply = @melissa_nlu_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM agencies WHERE id=6 AND JSON_CONTAINS_PATH(COALESCE(feature_flags,JSON_OBJECT()),'one','$.providerCareCorrections.melissa20261130')=1
);

-- Append the explicit migration attribution and scoped before-image for rollback.
UPDATE agencies a JOIN user_agencies ua ON ua.agency_id=a.id AND ua.user_id=@melissa_nlu_id
LEFT JOIN provider_public_profiles p ON p.user_id=ua.user_id
SET a.feature_flags=JSON_MERGE_PATCH(COALESCE(a.feature_flags,JSON_OBJECT()),JSON_OBJECT('providerCareCorrections',JSON_OBJECT('melissa20261130',
  JSON_OBJECT('operation','1902_melissa_nlu_clinical_and_learning','actorType','schema_migration','approvedBy','owner_request_2026-11-30',
    'userId',ua.user_id,'recordedAt',DATE_FORMAT(UTC_TIMESTAMP(),'%Y-%m-%dT%H:%i:%sZ'),
    'previousAgencyRole',ua.agency_role,'previousServiceOfferings',JSON_EXTRACT(p.public_details_json,'$.serviceOfferingsByAgency."6"'),
    'previousSeesClients',JSON_EXTRACT(p.public_details_json,'$.availabilityByAgency."6".seesClients')))))
WHERE a.id=6 AND @melissa_nlu_apply=1;

UPDATE user_agencies SET agency_role='provider' WHERE agency_id=6 AND user_id=@melissa_nlu_id AND @melissa_nlu_apply=1;
INSERT INTO provider_public_profiles(user_id,public_details_json)
SELECT @melissa_nlu_id,JSON_OBJECT('serviceOfferingsByAgency',JSON_OBJECT('6',JSON_ARRAY('counseling','tutoring')),
  'availabilityByAgency',JSON_OBJECT('6',JSON_OBJECT('seesClients',JSON_EXTRACT('true','$'))))
WHERE @melissa_nlu_apply=1
ON DUPLICATE KEY UPDATE public_details_json=JSON_MERGE_PATCH(COALESCE(public_details_json,JSON_OBJECT()),VALUES(public_details_json));
COMMIT;
