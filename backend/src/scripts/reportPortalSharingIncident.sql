-- Authorized reporting connection only. Bind @practice, @chart and @recipient in the session.
-- Bind @start_utc and @end_utc in UTC. The intended recipient must have a self link on this chart.
-- Outputs omit addresses, responses, assessment scores, packet keys and credentials.
START TRANSACTION READ ONLY;
WITH target AS (
  SELECT c.id,c.agency_id,cg.guardian_user_id FROM clients c JOIN client_guardians cg ON cg.client_id=c.id
  WHERE c.agency_id=@practice AND c.id=@chart AND cg.guardian_user_id=@recipient AND cg.relationship_type='self'
)
SELECT CASE WHEN i.reference_key LIKE 'smart_disclosure:%' THEN 'Provider disclosure'
    WHEN i.reference_key='insurance' THEN 'Insurance card' ELSE 'Assessment' END AS item,
  i.item_type,i.status AS item_state,r.status AS request_state,COUNT(*) AS items
FROM target t JOIN client_update_requests r ON r.agency_id=t.agency_id AND r.client_id=t.id AND r.guardian_user_id=t.guardian_user_id
JOIN client_update_items i ON i.request_id=r.id
WHERE i.reference_key LIKE 'smart_disclosure:%' OR i.reference_key='insurance' OR i.item_type='assessment'
GROUP BY item,i.item_type,i.status,r.status;
-- Confirm the two measure names in the authorized chart. Clinical documents can be encrypted.
-- Record/version IDs are for in-system matching only. A revoked signer cannot complete a current form.
SELECT s.plan_id,s.version,s.signer_kind,s.portal_shared_at,s.signed_at,s.revoked_at
FROM clients c JOIN client_guardians cg ON cg.client_id=c.id AND cg.relationship_type='self'
JOIN clinical_form_records r ON r.client_id=c.id AND r.agency_id=c.agency_id
JOIN clinical_form_signers s ON s.plan_id=r.id AND s.recipient_user_id=cg.guardian_user_id
WHERE c.agency_id=@practice AND c.id=@chart AND cg.guardian_user_id=@recipient
AND s.portal_shared_at>=@start_utc AND s.portal_shared_at<@end_utc ORDER BY s.portal_shared_at,s.plan_id;
-- This query measures only the standard update email. The clinical bundle has a separate grouped notification worker.
SELECT uc.template_type,uc.delivery_status,COUNT(*) AS attempts,MIN(uc.generated_at) AS first_recorded_utc
FROM user_communications uc JOIN clients c ON c.id=uc.client_id AND c.agency_id=uc.agency_id
JOIN client_guardians cg ON cg.client_id=c.id AND cg.guardian_user_id=uc.user_id AND cg.relationship_type='self'
WHERE uc.agency_id=@practice AND uc.client_id=@chart AND uc.user_id=@recipient AND uc.channel='email'
AND uc.template_type='client_update' AND uc.generated_at>=@start_utc AND uc.generated_at<@end_utc
GROUP BY uc.template_type,uc.delivery_status;
ROLLBACK;
