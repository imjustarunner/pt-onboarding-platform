-- Release-only wrapper. Execute only on the established Cloud SQL target.
-- Ownership recipients are not audit actors. Cloud IAM attribution is retained.
USE `onboarding_stage`;
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS apply_kimi_categories_1895_release;
DELIMITER $$
CREATE PROCEDURE apply_kimi_categories_1895_release()
SQL SECURITY INVOKER
BEGIN
 DECLARE v_root INT;
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
 IF DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_WRONG_DATABASE'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN
   ('agencies','agency_business_types','user_agency_practice_categories','organization_affiliations','migrations_log') AND engine='InnoDB')<>5
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_TRANSACTIONAL_SCHEMA_REQUIRED'; END IF;
 START TRANSACTION;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name LIKE '1895%' AND migration_name<>'1895_kimi_agency_client_categories')
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_MIGRATION_NUMBER_COLLISION'; END IF;
 IF (SELECT COUNT(DISTINCT LEFT(migration_name,4)) FROM migrations_log WHERE success=1 AND LEFT(migration_name,4) IN ('1443','1444','1445','1446','1447'))<>5
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_EXISTING_SEEDS_NOT_VERIFIED'; END IF;
 IF (SELECT COUNT(*) FROM agencies WHERE slug='kimi' AND organization_type='life_coach' AND account_owner_user_id=532 AND is_active=1 AND COALESCE(is_archived,0)=0)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_TARGET_MISSING_OR_OWNER_CHANGED'; END IF;
 SELECT id INTO v_root FROM agencies WHERE slug='kimi' AND organization_type='life_coach' AND account_owner_user_id=532 AND is_active=1 AND COALESCE(is_archived,0)=0 FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM users u JOIN user_agencies ua ON ua.user_id=u.id WHERE u.id=532 AND u.is_active=1 AND COALESCE(u.is_archived,0)=0
   AND UPPER(COALESCE(u.status,'')) NOT IN ('ARCHIVED','INACTIVE_EMPLOYEE','TERMINATED','INACTIVE') AND ua.agency_id=v_root AND ua.is_active=1)
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_ACTIVE_OWNER_MEMBERSHIP_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM user_agency_access_rollout WHERE id=1 AND enabled=1)
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_ACCESS_ROLLOUT_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='user_agency_access_profiles')
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_ACCESS_SCHEMA_REQUIRED'; END IF;
 IF NOT EXISTS(SELECT 1 FROM intake_links l WHERE l.organization_id=v_root AND l.scope_type='agency' AND l.form_type='intake' AND l.create_client=1 AND l.is_active=1
   AND JSON_UNQUOTE(JSON_EXTRACT(l.custom_messages,'$.serviceScope'))='coaching'
   AND JSON_LENGTH(l.allowed_document_template_ids)=3
   AND (SELECT COUNT(DISTINCT d.id) FROM document_templates d WHERE d.agency_id=v_root AND d.is_active=1
     AND JSON_CONTAINS(l.allowed_document_template_ids,CAST(d.id AS JSON),'$'))=3)
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_THREE_OWNED_ACTIVE_AGREEMENTS_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM agencies WHERE (slug='kimi-clinical' AND organization_type<>'clinical') OR (slug='kimi-learning' AND organization_type<>'learning')
   OR (slug IN ('kimi-clinical','kimi-learning') AND (is_active<>1 OR COALESCE(is_archived,0)<>0)))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_CHILD_WORKSPACE_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM organization_affiliations oa JOIN agencies a ON a.id=oa.organization_id WHERE a.slug IN ('kimi-clinical','kimi-learning') AND (oa.agency_id<>v_root OR oa.is_active<>1))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_CHILD_AFFILIATION_CONFLICT'; END IF;
-- Exact owner-supplied migration begins.
-- Kimi's independent practice is a root agency with three service lanes.
-- Preserve the life_coach root type: it selects coaching enrollment/portals.
-- Existing NLU employment, clients, pay, permissions, and records stay intact.
-- Deployment migration only; no human audit actor is fabricated.
SET @kimi_agency = (SELECT id FROM agencies WHERE slug='kimi'
  AND organization_type='life_coach' AND account_owner_user_id=532
  AND is_active=1 AND COALESCE(is_archived,0)=0);

INSERT INTO agency_business_types (agency_id,business_type,is_enabled,sort_order)
SELECT @kimi_agency,types.business_type,1,types.sort_order FROM (
  SELECT 'mental_health' AS business_type,0 AS sort_order
  UNION ALL SELECT 'learning',1
  UNION ALL SELECT 'coaching',2
) types WHERE @kimi_agency IS NOT NULL
ON DUPLICATE KEY UPDATE is_enabled=1;

INSERT INTO user_agency_practice_categories (agency_id,user_id,category,is_active,effect)
SELECT @kimi_agency,532,categories.category,1,'grant' FROM (
  SELECT 'mental_health' AS category UNION ALL SELECT 'tutoring' UNION ALL SELECT 'coaching'
) categories WHERE @kimi_agency IS NOT NULL
ON DUPLICATE KEY UPDATE is_active=1,effect='grant';

-- Distinct child organizations keep clinical and learning charts out of the
-- coaching root. These workspaces do not publish independent clinical services,
-- rates, availability, credentials, or transfer any existing clients.
INSERT INTO agencies (name,slug,organization_type,is_active,portal_url,timezone,logo_url,color_palette,use_default_password)
SELECT 'Kimi Cain — Clinical','kimi-clinical','clinical',1,'kimi-clinical','America/Denver',
  '/assets/kimi/logo.svg',JSON_OBJECT('primary','#4e624b','secondary','#c98d80','accent','#e2e6d9'),0
WHERE @kimi_agency IS NOT NULL AND NOT EXISTS(SELECT 1 FROM agencies WHERE slug='kimi-clinical');
INSERT INTO agencies (name,slug,organization_type,is_active,portal_url,timezone,logo_url,color_palette,use_default_password)
SELECT 'Kimi Cain — Learning','kimi-learning','learning',1,'kimi-learning','America/Denver',
  '/assets/kimi/logo.svg',JSON_OBJECT('primary','#4e624b','secondary','#c98d80','accent','#e2e6d9'),0
WHERE @kimi_agency IS NOT NULL AND NOT EXISTS(SELECT 1 FROM agencies WHERE slug='kimi-learning');

INSERT INTO organization_affiliations (agency_id,organization_id,is_active)
SELECT @kimi_agency,a.id,1 FROM agencies a
WHERE @kimi_agency IS NOT NULL AND ((a.slug='kimi-clinical' AND a.organization_type='clinical')
  OR (a.slug='kimi-learning' AND a.organization_type='learning'))
  AND NOT EXISTS(SELECT 1 FROM organization_affiliations oa WHERE oa.organization_id=a.id);

-- Exact owner-supplied migration ends.
 IF @kimi_agency<>v_root OR @kimi_agency IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_TARGET_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM agency_business_types WHERE agency_id=v_root AND business_type IN ('mental_health','learning','coaching') AND is_enabled=1)<>3
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_BUSINESS_CATEGORY_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM user_agency_practice_categories WHERE agency_id=v_root AND user_id=532 AND category IN ('mental_health','tutoring','coaching') AND is_active=1 AND effect='grant')<>3
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_OWNER_CATEGORY_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM agencies WHERE (slug='kimi-clinical' AND organization_type='clinical') OR (slug='kimi-learning' AND organization_type='learning'))<>2
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_CHILD_WORKSPACE_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM organization_affiliations oa JOIN agencies a ON a.id=oa.organization_id WHERE oa.agency_id=v_root AND oa.is_active=1 AND a.slug IN ('kimi-clinical','kimi-learning'))<>2
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='KIMI_1895_CHILD_AFFILIATION_POSTCHECK_FAILED'; END IF;
 INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)
 SELECT '1895_kimi_agency_client_categories',0,1,NULL
 WHERE NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1895_kimi_agency_client_categories' AND success=1);
 COMMIT;
END$$
DELIMITER ;
CALL apply_kimi_categories_1895_release();
DROP PROCEDURE apply_kimi_categories_1895_release;
