-- Publish a distinct link that inherits the agency's clinical master.
-- A tutoring link cannot turn into a clinical packet through a query parameter.
INSERT INTO intake_links (public_key, title, scope_type, organization_id, form_type, language_code,
  is_active, create_client, create_guardian, requires_assignment, inherits_office_master, master_channel)
SELECT CONCAT('office-intake-bridge-', a.id, '-', languages.code),
  IF(languages.code = 'es', 'Inscripción en terapia y tutoría', 'Therapy + Tutoring Enrollment'),
  'agency', a.id, 'intake', languages.code, TRUE, TRUE, TRUE, TRUE, TRUE, 'bridge'
FROM agencies a CROSS JOIN (SELECT 'en' AS code UNION ALL SELECT 'es') languages
WHERE LOWER(a.slug) IN ('nlu', 'nextlevelup', 'nextleveluplcc') AND a.is_active = TRUE AND a.is_archived = FALSE
ON DUPLICATE KEY UPDATE public_key = intake_links.public_key;
