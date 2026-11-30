-- Exact source1902 body, with only its outer transaction statements removed.
-- Both applications run inside this checked transaction; no person IDs exported.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_nlu1902;
DELIMITER $$
CREATE PROCEDURE pt_release_nlu1902()
BEGIN
 DECLARE held INT DEFAULT 0;
 DECLARE matched INT DEFAULT 0;
 DECLARE receipt_count INT DEFAULT 0;
 DECLARE marked INT DEFAULT 0;
 DECLARE who BIGINT;
 DECLARE prior_role VARCHAR(64);
 DECLARE flags_before LONGTEXT;
 DECLARE flags_after LONGTEXT;
 DECLARE profile_before LONGTEXT;
 DECLARE profile_after LONGTEXT;
 DECLARE user_before CHAR(64);
 DECLARE membership_before CHAR(64);
 DECLARE annotation LONGTEXT;
 DECLARE started DATETIME(6);
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK;IF held=1 THEN DO RELEASE_LOCK('pt_release_nlu1902');END IF;RESIGNAL;END;
 IF DATABASE() IS NULL OR DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_WRONG_DATABASE';END IF;
 IF VERSION() NOT LIKE '8.0.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_MYSQL8_REQUIRED';END IF;
 SELECT GET_LOCK('pt_release_nlu1902',0) INTO held;
 IF COALESCE(held,0)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_LOCK_REQUIRED';END IF;
 IF(SELECT COUNT(*)FROM information_schema.tables WHERE table_schema=DATABASE()AND table_name IN('users','agencies','user_agencies','provider_public_profiles','migrations_log')AND engine='InnoDB')<>5 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_TRANSACTIONAL_TABLES_REQUIRED';END IF;
 IF(SELECT COUNT(*)FROM migrations_log WHERE migration_name='1901_itsco_open_session_booking'AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_PRIOR1901_RECEIPT_REQUIRED';END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE LEFT(migration_name,5)='1902_'AND(migration_name<>'1902_melissa_nlu_clinical_and_learning'OR COALESCE(success,0)<>1))THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_LEDGER_CONFLICT';END IF;
 SELECT COUNT(*)INTO receipt_count FROM migrations_log WHERE migration_name='1902_melissa_nlu_clinical_and_learning'AND success=1;
 SET started=NOW(6);
 START TRANSACTION;
 IF(SELECT COUNT(*)FROM agencies WHERE id=6 AND LOWER(slug)IN('nlu','nextlevelup','next-level-up','nextleveluplcc'))<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_EXACT_NLU_REQUIRED';END IF;
 SELECT COALESCE(feature_flags,JSON_OBJECT())INTO flags_before FROM agencies WHERE id=6 FOR UPDATE;
 IF COALESCE(JSON_VALID(flags_before),0)<>1 OR JSON_TYPE(flags_before)<>'OBJECT'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_FLAGS_OBJECT_REQUIRED';END IF;
 IF JSON_EXTRACT(flags_before,'$.providerCareCorrections')IS NOT NULL AND JSON_TYPE(JSON_EXTRACT(flags_before,'$.providerCareCorrections'))<>'OBJECT'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_HISTORY_OBJECT_REQUIRED';END IF;
 SELECT COUNT(*)INTO matched FROM users u JOIN user_agencies ua ON ua.user_id=u.id WHERE ua.agency_id=6 AND ua.is_active=1 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_demo,0)=0 AND UPPER(COALESCE(u.status,''))IN('ACTIVE','ACTIVE_EMPLOYEE','ONBOARDING')AND LOWER(TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))))='melissa mendez'AND LOWER(u.role)NOT IN('client','client_guardian','guardian','parent','family_member','school_staff','school','kiosk','prehire','candidate');
 IF matched<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_EXACT_ONE_ACTIVE_MEMBERSHIP_REQUIRED';END IF;
 SELECT u.id,SHA2(CAST(JSON_OBJECT('role',u.role,'credential',u.credential,'status',u.status,'is_active',u.is_active,'is_archived',u.is_archived,'is_demo',u.is_demo)AS CHAR),256),ua.agency_role,SHA2(CAST(JSON_OBJECT('is_active',ua.is_active,'agency_position',ua.agency_position,'include_on_disclosure',ua.include_on_disclosure)AS CHAR),256)
 INTO who,user_before,prior_role,membership_before FROM users u JOIN user_agencies ua ON ua.user_id=u.id WHERE ua.agency_id=6 AND ua.is_active=1 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0 AND COALESCE(u.is_demo,0)=0 AND UPPER(COALESCE(u.status,''))IN('ACTIVE','ACTIVE_EMPLOYEE','ONBOARDING')AND LOWER(TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))))='melissa mendez'AND LOWER(u.role)NOT IN('client','client_guardian','guardian','parent','family_member','school_staff','school','kiosk','prehire','candidate')FOR UPDATE;
 SET profile_before=JSON_OBJECT();
 SELECT COALESCE(public_details_json,JSON_OBJECT())INTO profile_before FROM provider_public_profiles WHERE user_id=who FOR UPDATE;
 IF COALESCE(JSON_VALID(profile_before),0)<>1 OR JSON_TYPE(profile_before)<>'OBJECT'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_PROFILE_OBJECT_REQUIRED';END IF;
 IF EXISTS(SELECT 1 FROM JSON_TABLE(JSON_ARRAY('serviceOfferingsByAgency','availabilityByAgency'),'$[*]'COLUMNS(k VARCHAR(64)PATH '$'))t WHERE JSON_EXTRACT(profile_before,CONCAT('$.',k))IS NOT NULL AND JSON_TYPE(JSON_EXTRACT(profile_before,CONCAT('$.',k)))<>'OBJECT')THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_AGENCY_PROFILE_MAP_REQUIRED';END IF;
 IF JSON_EXTRACT(profile_before,'$.availabilityByAgency."6"')IS NOT NULL AND JSON_TYPE(JSON_EXTRACT(profile_before,'$.availabilityByAgency."6"'))<>'OBJECT'THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_AVAILABILITY_OBJECT_REQUIRED';END IF;
 SET marked=JSON_CONTAINS_PATH(flags_before,'one','$.providerCareCorrections.melissa20261130');
 IF marked<>(receipt_count=1)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_RECEIPT_ANNOTATION_MISMATCH';END IF;
 IF marked=1 THEN
  SET annotation=JSON_EXTRACT(flags_before,'$.providerCareCorrections.melissa20261130');
  IF JSON_TYPE(annotation)<>'OBJECT'OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.operation')),'')<>'1902_melissa_nlu_clinical_and_learning'OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.actorType')),'')<>'schema_migration'OR COALESCE(JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.userId')),'')<>CAST(who AS CHAR)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_ORIGINAL_ATTRIBUTION_REQUIRED';END IF;
 END IF;
-- BEGIN EXACT SOURCE BODY FIRST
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
-- END EXACT SOURCE BODY FIRST
 IF @melissa_nlu_count<>1 OR @melissa_nlu_id<>who THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_SOURCE_IDENTITY_CHANGED';END IF;
 SELECT feature_flags INTO flags_after FROM agencies WHERE id=6;
 SELECT public_details_json INTO profile_after FROM provider_public_profiles WHERE user_id=who;
 IF marked=0 THEN
  IF(SELECT COUNT(*)FROM user_agencies WHERE user_id=who AND agency_id=6 AND agency_role='provider')<>1 OR JSON_TYPE(JSON_EXTRACT(profile_after,'$.availabilityByAgency."6".seesClients'))<>'BOOLEAN'OR JSON_UNQUOTE(JSON_EXTRACT(profile_after,'$.availabilityByAgency."6".seesClients'))<>'true'OR CAST(JSON_EXTRACT(profile_after,'$.serviceOfferingsByAgency."6"')AS CHAR)<>CAST(JSON_ARRAY('counseling','tutoring')AS CHAR)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_DUAL_SERVICE_CORRECTION_REQUIRED';END IF;
  SET annotation=JSON_EXTRACT(flags_after,'$.providerCareCorrections.melissa20261130');
  IF JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.operation'))<>'1902_melissa_nlu_clinical_and_learning'OR JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.actorType'))<>'schema_migration'OR JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.approvedBy'))<>'owner_request_2026-11-30'OR JSON_UNQUOTE(JSON_EXTRACT(annotation,'$.userId'))<>CAST(who AS CHAR)OR JSON_EXTRACT(annotation,'$.updatedByUserId')IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_AUTOMATION_ATTRIBUTION_REQUIRED';END IF;
  IF NOT(COALESCE(CAST(JSON_EXTRACT(annotation,'$.previousAgencyRole')AS CHAR),'null')<=>CAST(JSON_EXTRACT(JSON_OBJECT('r',prior_role),'$.r')AS CHAR))OR NOT(COALESCE(CAST(JSON_EXTRACT(annotation,'$.previousServiceOfferings')AS CHAR),'null')<=>COALESCE(CAST(JSON_EXTRACT(profile_before,'$.serviceOfferingsByAgency."6"')AS CHAR),'null'))OR NOT(COALESCE(CAST(JSON_EXTRACT(annotation,'$.previousSeesClients')AS CHAR),'null')<=>COALESCE(CAST(JSON_EXTRACT(profile_before,'$.availabilityByAgency."6".seesClients')AS CHAR),'null'))THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_SCOPED_BEFORE_IMAGE_REQUIRED';END IF;
 ELSE
  IF SHA2(CAST(flags_after AS CHAR),256)<>SHA2(CAST(flags_before AS CHAR),256)OR SHA2(CAST(profile_after AS CHAR),256)<>SHA2(CAST(profile_before AS CHAR),256)OR NOT((SELECT agency_role FROM user_agencies WHERE user_id=who AND agency_id=6)<=>prior_role)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_LATER_EDITS_CHANGED';END IF;
 END IF;
 IF SHA2(CAST(JSON_REMOVE(flags_before,'$.providerCareCorrections')AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(flags_after,'$.providerCareCorrections')AS CHAR),256)OR SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(flags_before,'$.providerCareCorrections'),JSON_OBJECT()),'$.melissa20261130')AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(flags_after,'$.providerCareCorrections'),JSON_OBJECT()),'$.melissa20261130')AS CHAR),256)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_UNRELATED_AGENCY_FLAGS_CHANGED';END IF;
 IF SHA2(CAST(JSON_REMOVE(profile_before,'$.serviceOfferingsByAgency','$.availabilityByAgency')AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(profile_after,'$.serviceOfferingsByAgency','$.availabilityByAgency')AS CHAR),256)OR SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(profile_before,'$.serviceOfferingsByAgency'),JSON_OBJECT()),'$."6"')AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(profile_after,'$.serviceOfferingsByAgency'),JSON_OBJECT()),'$."6"')AS CHAR),256)OR SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(profile_before,'$.availabilityByAgency'),JSON_OBJECT()),'$."6"')AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(profile_after,'$.availabilityByAgency'),JSON_OBJECT()),'$."6"')AS CHAR),256)OR SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(profile_before,'$.availabilityByAgency."6"'),JSON_OBJECT()),'$.seesClients')AS CHAR),256)<>SHA2(CAST(JSON_REMOVE(COALESCE(JSON_EXTRACT(profile_after,'$.availabilityByAgency."6"'),JSON_OBJECT()),'$.seesClients')AS CHAR),256)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_UNRELATED_PROFILE_SETTINGS_CHANGED';END IF;
 IF(SELECT SHA2(CAST(JSON_OBJECT('role',role,'credential',credential,'status',status,'is_active',is_active,'is_archived',is_archived,'is_demo',is_demo)AS CHAR),256)FROM users WHERE id=who)<>user_before OR(SELECT SHA2(CAST(JSON_OBJECT('is_active',is_active,'agency_position',agency_position,'include_on_disclosure',include_on_disclosure)AS CHAR),256)FROM user_agencies WHERE user_id=who AND agency_id=6)<>membership_before THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_USER_OR_OTHER_MEMBERSHIP_FIELDS_CHANGED';END IF;
-- BEGIN EXACT SOURCE BODY REPEAT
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
-- END EXACT SOURCE BODY REPEAT
 IF @melissa_nlu_apply<>0 OR SHA2(CAST((SELECT feature_flags FROM agencies WHERE id=6)AS CHAR),256)<>SHA2(CAST(flags_after AS CHAR),256)OR SHA2(CAST((SELECT public_details_json FROM provider_public_profiles WHERE user_id=who)AS CHAR),256)<>SHA2(CAST(profile_after AS CHAR),256)THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_REPEAT_CHANGED_SETTINGS';END IF;
 IF receipt_count=0 THEN INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)VALUES('1902_melissa_nlu_clinical_and_learning',TIMESTAMPDIFF(MICROSECOND,started,NOW(6))DIV 1000,1,NULL);END IF;
 IF(SELECT COUNT(*)FROM migrations_log WHERE migration_name='1902_melissa_nlu_clinical_and_learning'AND success=1)<>1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='NLU1902_CANONICAL_RECEIPT_REQUIRED';END IF;
 COMMIT;
 DO RELEASE_LOCK('pt_release_nlu1902');
END$$
DELIMITER ;
CALL pt_release_nlu1902();
DROP PROCEDURE pt_release_nlu1902;
