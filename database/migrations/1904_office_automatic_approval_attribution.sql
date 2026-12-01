-- Automatic room approval is a system decision, never a human approver.
-- Existing actor values and audit history are retained. New system-created
-- reservations use NULL user IDs with the named automation in admin_audit_logs.
ALTER TABLE office_events MODIFY created_by_user_id INT NULL;
ALTER TABLE office_standing_assignments MODIFY created_by_user_id INT NULL;
ALTER TABLE office_booking_plans MODIFY created_by_user_id INT NULL;
