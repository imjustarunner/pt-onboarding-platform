-- Delivery receipts include the channel, recipient, and outcome in the audit action.
ALTER TABLE clinical_form_events MODIFY COLUMN action VARCHAR(96) NOT NULL;
