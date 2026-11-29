-- A family self-identifies who is participating; invitation ownership is unchanged.
ALTER TABLE tutoring_session_visits ADD COLUMN participant_kind ENUM('unspecified','student','guardian','student_and_guardian') NOT NULL DEFAULT 'unspecified';
