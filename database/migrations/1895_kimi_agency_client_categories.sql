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
