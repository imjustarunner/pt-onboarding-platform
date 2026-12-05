-- H0004 uses a one-hour scheduling default. Its billing/payroll unit remains unchanged.
-- Correct the prior 15-minute catalog default without altering appointments or
-- other custom durations. Re-running this migration is safe.
UPDATE tenant_services
SET default_duration_minutes = 60
WHERE UPPER(TRIM(service_code)) = 'H0004'
  AND business_type = 'mental_health'
  AND default_duration_minutes = 15;
