-- Proposed number; reconcile with the live migration register before applying.
-- Additive, no data correction or dispatch. Preserve 1949 CAS/tombstones.
ALTER TABLE conversa_native_thread_drafts ADD COLUMN dispatch_revision INT UNSIGNED NULL DEFAULT NULL;
