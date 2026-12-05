-- Publish only editions with an existing active clinical master.
-- A tutoring link cannot turn into a clinical packet through a query parameter.
INSERT INTO intake_links (public_key, title, scope_type, organization_id, form_type, language_code,
  is_active, create_client, create_guardian, requires_assignment, inherits_office_master, master_channel)
SELECT CONCAT('office-intake-bridge-', a.id, '-', languages.code),
  IF(languages.code = 'es', 'Inscripción en terapia y tutoría', 'Therapy + Tutoring Enrollment'),
  'agency', a.id, 'intake', languages.code, published.id IS NOT NULL, TRUE, TRUE, TRUE, TRUE, 'bridge'
FROM agencies a CROSS JOIN (SELECT 'en' AS code UNION ALL SELECT 'es') languages
LEFT JOIN agency_office_intake_masters master
  ON master.agency_id=a.id AND master.language_code=languages.code
LEFT JOIN intake_links published ON published.id=master.published_intake_link_id
  AND published.organization_id=a.id AND published.is_active=TRUE
WHERE LOWER(a.slug) IN ('nlu', 'nextlevelup', 'nextleveluplcc') AND a.is_active = TRUE AND a.is_archived = FALSE
ON DUPLICATE KEY UPDATE public_key = intake_links.public_key;
