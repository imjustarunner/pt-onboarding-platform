-- Prospective defaults. Policy resolution retains the policy on a booked visit
-- and gives agency-, payer-, package- and service-specific terms precedence.
INSERT INTO booking_cancellation_policies
  (agency_id, name, scope_level, business_type, service_code, notice_hours,
   late_fee_cents, no_show_fee_cents, late_package_action, is_active, sort_order)
SELECT NULL, defaults.label, 'platform', defaults.business_type, defaults.service_code,
       24, 8000, 10000, 'release', 1, 1000
FROM (
  SELECT 'Counseling attendance fees' AS label, 'mental_health' AS business_type, NULL AS service_code
  UNION ALL SELECT '90832 attendance fees', NULL, '90832'
  UNION ALL SELECT '90834 attendance fees', NULL, '90834'
  UNION ALL SELECT '90837 attendance fees', NULL, '90837'
) AS defaults
WHERE NOT EXISTS (
  SELECT 1 FROM booking_cancellation_policies p
  WHERE p.agency_id IS NULL AND p.scope_level='platform'
    AND p.business_type <=> defaults.business_type AND p.service_code <=> defaults.service_code
    AND p.payer_type IS NULL AND p.provider_category IS NULL AND p.provider_level IS NULL
    AND p.customer_tier_id IS NULL AND p.modality IS NULL
    AND (p.is_active=1 OR p.name=defaults.label)
);
