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
ROLLBACK;
