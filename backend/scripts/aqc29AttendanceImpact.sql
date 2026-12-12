-- Run on the main reporting database. Count stored self-pay no-show records
-- with a fee pending and a linked booking policy. A difference identifies a
-- review candidate. An unpaid fee, invoice or settled payment needs separate evidence.
SELECT COUNT(*) AS self_pay_counseling_no_show_fee_pending,
       COUNT(p.id) AS with_linked_policy,
       COUNT(CASE WHEN p.id IS NOT NULL AND b.amount_cents <> p.no_show_fee_cents THEN 1 END) AS differs_from_linked_policy_now,
       COUNT(DISTINCT CASE WHEN p.id IS NOT NULL AND b.amount_cents <> p.no_show_fee_cents THEN a.agency_id END) AS agencies_with_difference
FROM appointments a
JOIN appointment_billing b ON b.appointment_id=a.id
JOIN clients c ON c.id=b.responsible_client_id AND c.agency_id=a.agency_id AND COALESCE(c.is_demo,0)=0
LEFT JOIN booking_cancellation_policies p ON p.id=a.cancellation_policy_id AND (p.agency_id IS NULL OR p.agency_id=a.agency_id OR p.agency_id=a.parent_agency_id)
WHERE a.agency_id<>450 AND a.status='no_show' AND a.product_origin <> 'auricwell_ehr'
 AND (a.business_type='mental_health' OR a.service_code IN ('90832','90834','90837'))
 AND b.payment_status='fee_pending' AND b.settlement_mode IN ('self_pay','self_pay_only')
 AND a.package_entitlement_id IS NULL AND b.package_entitlement_id IS NULL;
