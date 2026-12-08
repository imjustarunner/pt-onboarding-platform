-- A separate original signature action identifies the clinician who personally
-- attests to a service rendered by another clinician. Existing rows stay intact.
ALTER TABLE clinical_note_revision_signatures MODIFY COLUMN signature_action
 ENUM('initial_author_sign','initial_supervisor_sign','author_sign','supervisor_sign','author_acknowledge','addendum_sign','initial_covering_sign') NOT NULL;
ALTER TABLE clinical_notes ADD COLUMN covering_rendered_by_user_id INT NULL;
