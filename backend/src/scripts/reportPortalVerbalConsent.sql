-- Run with an authorized read-only reporting principal. Set @practice to one practice ID.
-- Counts describe the most recent recorded staff activation attempt per chart, recipient and purpose.
-- Review current STOP, sender registration and channel permissions in the chart before taking action.
START TRANSACTION READ ONLY;
WITH attempts AS (
  SELECT JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.purpose')) AS purpose,
    JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.activated')) AS activated,
    JSON_UNQUOTE(JSON_EXTRACT(metadata,'$.pendingReason')) AS reason,
    ROW_NUMBER() OVER (PARTITION BY agency_id,JSON_EXTRACT(metadata,'$.clientId'),
      JSON_EXTRACT(metadata,'$.targetUserId'),JSON_EXTRACT(metadata,'$.purpose') ORDER BY id DESC) AS sequence_no
  FROM user_activity_log WHERE agency_id=@practice AND action_type='staff_record_verbal_reminder_consent'
), classified AS (
  SELECT purpose,CASE WHEN activated='true' THEN 'Activation recorded'
    WHEN reason LIKE '%carrier approved%' THEN 'Carrier disclosure approval needed'
    WHEN reason LIKE '%number%' THEN 'Sender number configuration needed'
    WHEN reason LIKE '%activation%' THEN 'Practice sender activation needed'
    ELSE 'Review original consent and current eligibility' END AS outcome
  FROM attempts WHERE sequence_no=1 AND purpose IN ('reminders','care')
)
SELECT purpose,outcome,COUNT(*) AS recipients_on_charts FROM classified GROUP BY purpose,outcome ORDER BY purpose,outcome;
-- The combined script creates one immutable event per purpose, linked by the request key.
-- A missing second event is a review case. It never supplies consent for that purpose.
WITH combined AS (
  SELECT e.provider_message_id, e.purpose,
    MAX(JSON_UNQUOTE(JSON_EXTRACT(a.metadata,'$.activated'))='true') AS activation_recorded
  FROM user_activity_log a JOIN sms_permission_events e ON e.id=CAST(JSON_UNQUOTE(JSON_EXTRACT(a.metadata,'$.consentEventId')) AS UNSIGNED)
  WHERE a.agency_id=@practice AND a.action_type='staff_record_verbal_reminder_consent'
    AND e.purpose IN ('reminders','care') AND e.provider_message_id LIKE 'verbal:%'
    AND JSON_UNQUOTE(JSON_EXTRACT(e.evidence_json,'$.version'))='2026-11-28.2'
  GROUP BY e.provider_message_id,e.purpose
), decisions AS (
  SELECT provider_message_id,CASE WHEN COUNT(*)<2 THEN 'One purpose lacks evidence, review or collect fresh agreement'
    WHEN SUM(activation_recorded)=0 THEN 'Both purposes recorded, neither activation recorded'
    WHEN SUM(activation_recorded)=1 THEN 'Both purposes recorded, one activation recorded'
    ELSE 'Both activations recorded' END AS finding
  FROM combined GROUP BY provider_message_id
)
SELECT finding,COUNT(*) AS agreements FROM decisions GROUP BY finding ORDER BY finding;
ROLLBACK;
