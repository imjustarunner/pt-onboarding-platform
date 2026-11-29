-- Reminder consent never implies permission for direct provider texting.
-- Historical imports remain reminder-only unless explicit provider evidence exists.
ALTER TABLE imported_guardian_notification_choices
  ADD COLUMN source_provider_consent VARCHAR(255) NULL AFTER source_reminders;
