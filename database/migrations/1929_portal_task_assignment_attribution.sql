-- Keep the authenticated assigner on future assessment and report notices.
-- Historical events remain unchanged and have no inferred human attribution.
ALTER TABLE client_portal_share_events ADD COLUMN assigned_by_user_id INT NULL;
