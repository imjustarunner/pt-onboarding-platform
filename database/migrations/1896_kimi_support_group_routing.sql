-- Owner-requested support Group setup. Run through the separate release process.
-- Automation owns this change; never attribute it to a human application user.
-- Requires 1895 and the existing email/inbox migrations. Safe to run twice.
-- Keep existing support identities/inboxes and their history. This Group uses its own support_group key.
SET @route_scope_ddl = IF((SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema=DATABASE() AND table_name='email_inbound_routes' AND column_name='target_scope')=0,
  'ALTER TABLE email_inbound_routes ADD COLUMN target_scope VARCHAR(20) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT ''tenant''', 'SELECT 1');
PREPARE kimi_route_scope_stmt FROM @route_scope_ddl;
EXECUTE kimi_route_scope_stmt;
DEALLOCATE PREPARE kimi_route_scope_stmt;

SET @kimi_support_agency = (SELECT id FROM agencies WHERE id=432 AND slug='kimi'
  AND organization_type='life_coach' AND account_owner_user_id=532
  AND is_active=1 AND COALESCE(is_archived,0)=0);

-- Fail closed on missing ownership, a conflicting identity, or a route/inbox
-- belonging to someone else. Never steal mail from an existing tenant.
DROP TEMPORARY TABLE IF EXISTS kimi_support_setup_guard;
CREATE TEMPORARY TABLE kimi_support_setup_guard (ok TINYINT NOT NULL CHECK (ok=1));
INSERT INTO kimi_support_setup_guard (ok) SELECT IF(@kimi_support_agency IS NOT NULL
  AND EXISTS (SELECT 1 FROM user_agencies WHERE agency_id=@kimi_support_agency AND user_id=532 AND is_active=1)
  AND NOT EXISTS (SELECT 1 FROM email_sender_identities WHERE agency_id=@kimi_support_agency
    AND identity_key='support_group' AND LOWER(from_email)<>'support@kimicain.com')
  AND NOT EXISTS (SELECT 1 FROM email_sender_identities WHERE LOWER(from_email)='support@kimicain.com'
    AND NOT (agency_id <=> @kimi_support_agency AND identity_key='support_group'))
  AND NOT EXISTS (SELECT 1 FROM email_inbound_routes r JOIN email_sender_identities e ON e.id=r.sender_identity_id
    WHERE LOWER(r.email_address)='support@kimicain.com'
      AND NOT (e.agency_id <=> @kimi_support_agency AND e.identity_key='support_group'))
  AND NOT EXISTS (SELECT 1 FROM communication_inboxes WHERE agency_id=@kimi_support_agency AND identity_key='support_group'
    AND (kind<>'shared' OR owner_user_id IS NOT NULL OR LOWER(from_email)<>'support@kimicain.com'))
  AND NOT EXISTS (SELECT 1 FROM communication_inboxes WHERE LOWER(from_email)='support@kimicain.com'
    AND NOT (agency_id <=> @kimi_support_agency AND identity_key='support_group' AND kind='shared' AND owner_user_id IS NULL)), 1, 0);

START TRANSACTION;
INSERT INTO email_sender_identities (agency_id,identity_key,display_name,from_email,reply_to,inbound_addresses_json,is_active)
VALUES (@kimi_support_agency,'support_group','Kimi Cain Life Coaching Support','support@kimicain.com','support@kimicain.com',
  JSON_ARRAY('support@kimicain.com'),1)
ON DUPLICATE KEY UPDATE reply_to=VALUES(reply_to),inbound_addresses_json=VALUES(inbound_addresses_json),is_active=1;
SET @kimi_support_sender = (SELECT id FROM email_sender_identities WHERE agency_id=@kimi_support_agency AND identity_key='support_group');
INSERT INTO email_inbound_routes (sender_identity_id,email_address,is_active,target_scope)
VALUES (@kimi_support_sender,'support@kimicain.com',1,'platform')
ON DUPLICATE KEY UPDATE is_active=1,target_scope='platform';
INSERT INTO communication_inboxes (agency_id,sender_identity_id,kind,identity_key,display_name,from_email,is_active)
VALUES (@kimi_support_agency,@kimi_support_sender,'shared','support_group','Kimi Cain Life Coaching Support','support@kimicain.com',1)
ON DUPLICATE KEY UPDATE sender_identity_id=VALUES(sender_identity_id),is_active=1;
INSERT INTO agency_email_settings (agency_id,default_sender_identity_id,updated_by_user_id)
VALUES (@kimi_support_agency,@kimi_support_sender,NULL)
ON DUPLICATE KEY UPDATE default_sender_identity_id=VALUES(default_sender_identity_id),updated_by_user_id=NULL;
UPDATE agencies SET support_team_email='support@kimicain.com' WHERE id=@kimi_support_agency;
COMMIT;
DROP TEMPORARY TABLE kimi_support_setup_guard;
