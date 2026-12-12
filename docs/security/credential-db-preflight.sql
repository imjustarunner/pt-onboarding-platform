-- Read-only DBA checks. The target is the main Cloud SQL instance.
-- Return metadata only. Keep the full grant receipt with the release owner.
SELECT VERSION() AS installed_version, CURRENT_USER() AS database_operator, CURRENT_ROLE() AS active_roles;

SELECT User, Host, plugin, account_locked,
       COALESCE(JSON_CONTAINS_PATH(User_attributes, 'one', '$.additional_password'), 0) AS has_secondary
FROM mysql.user
WHERE (User = 'onboarding_user' OR User = 'clinical_app_user')
ORDER BY User, Host;

SHOW GRANTS FOR CURRENT_USER();
SHOW GRANTS FOR 'onboarding_user'@'%';
SHOW GRANTS FOR 'clinical_app_user'@'%';
