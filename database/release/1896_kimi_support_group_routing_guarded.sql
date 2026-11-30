-- Guarded exact-source support routing, with canonical main migration receipt.
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP PROCEDURE IF EXISTS pt_release_kimi_support_1896;
DELIMITER $$
CREATE PROCEDURE pt_release_kimi_support_1896()
BEGIN
 DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;
 IF DATABASE()<>'onboarding_stage' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_WRONG_DATABASE'; END IF;
 IF (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('agencies','user_agencies','email_sender_identities','email_inbound_routes','communication_inboxes','agency_email_settings','migrations_log') AND engine='InnoDB')<>7
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_INNODB_PREREQUISITES_REQUIRED'; END IF;
 IF (SELECT COUNT(*) FROM migrations_log WHERE migration_name='1895_kimi_agency_client_categories' AND success=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_1895_RECEIPT_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM migrations_log WHERE migration_name LIKE '1896_%' AND (migration_name<>'1896_kimi_support_group_routing' OR success<>1))
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_MIGRATION_HISTORY_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM email_sender_identities WHERE LOWER(from_email)='support@kimicain.com' AND is_active<>1)
 OR EXISTS(SELECT 1 FROM email_inbound_routes WHERE LOWER(email_address)='support@kimicain.com' AND is_active<>1)
 OR EXISTS(SELECT 1 FROM communication_inboxes WHERE LOWER(from_email)='support@kimicain.com' AND is_active<>1)
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_DISABLED_SENDER_OR_ROUTE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM migrations_log WHERE migration_name='1896_kimi_support_group_routing' AND success=1) THEN
  SET @release_started=NOW(6);
-- Source 1896 begins. Commit is extended only by atomic postchecks and canonical log insertion.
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

 IF (SELECT COUNT(*) FROM email_sender_identities WHERE agency_id=432 AND identity_key='support_group' AND LOWER(from_email)='support@kimicain.com' AND LOWER(reply_to)='support@kimicain.com' AND is_active=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_SENDER_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM email_inbound_routes r JOIN email_sender_identities e ON e.id=r.sender_identity_id WHERE LOWER(r.email_address)='support@kimicain.com' AND r.is_active=1 AND r.target_scope='platform' AND e.agency_id=432 AND e.identity_key='support_group')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_ROUTE_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM communication_inboxes WHERE agency_id=432 AND identity_key='support_group' AND kind='shared' AND owner_user_id IS NULL AND LOWER(from_email)='support@kimicain.com' AND is_active=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_INBOX_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM agency_email_settings s JOIN email_sender_identities e ON e.id=s.default_sender_identity_id WHERE s.agency_id=432 AND e.agency_id=432 AND e.identity_key='support_group' AND LOWER(e.from_email)='support@kimicain.com' AND s.updated_by_user_id IS NULL)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_SETTINGS_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM agencies WHERE id=432 AND support_team_email='support@kimicain.com')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_CONTACT_POSTCHECK_FAILED'; END IF;

 INSERT INTO migrations_log(migration_name,execution_time_ms,success,error_message)
 VALUES('1896_kimi_support_group_routing',TIMESTAMPDIFF(MICROSECOND,@release_started,NOW(6)) DIV 1000,1,NULL);
 COMMIT;

DROP TEMPORARY TABLE kimi_support_setup_guard;

-- Source 1896 ends.
 ELSE

 IF (SELECT COUNT(*) FROM email_sender_identities WHERE agency_id=432 AND identity_key='support_group' AND LOWER(from_email)='support@kimicain.com' AND LOWER(reply_to)='support@kimicain.com' AND is_active=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_SENDER_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM email_inbound_routes r JOIN email_sender_identities e ON e.id=r.sender_identity_id WHERE LOWER(r.email_address)='support@kimicain.com' AND r.is_active=1 AND r.target_scope='platform' AND e.agency_id=432 AND e.identity_key='support_group')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_ROUTE_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM communication_inboxes WHERE agency_id=432 AND identity_key='support_group' AND kind='shared' AND owner_user_id IS NULL AND LOWER(from_email)='support@kimicain.com' AND is_active=1)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_INBOX_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM agency_email_settings s JOIN email_sender_identities e ON e.id=s.default_sender_identity_id WHERE s.agency_id=432 AND e.agency_id=432 AND e.identity_key='support_group' AND LOWER(e.from_email)='support@kimicain.com' AND s.updated_by_user_id IS NULL)<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_SETTINGS_POSTCHECK_FAILED'; END IF;
 IF (SELECT COUNT(*) FROM agencies WHERE id=432 AND support_team_email='support@kimicain.com')<>1
 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='PM_KIMI_CONTACT_POSTCHECK_FAILED'; END IF;

 END IF;
END$$
DELIMITER ;
CALL pt_release_kimi_support_1896();
DROP PROCEDURE pt_release_kimi_support_1896;
