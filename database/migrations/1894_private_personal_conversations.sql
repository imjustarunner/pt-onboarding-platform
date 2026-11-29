-- Immutable client/provider audiences; existing shared and historical threads stay intact.
CREATE TABLE IF NOT EXISTS dependent_private_conversations (
 thread_id INT NOT NULL PRIMARY KEY,
 user_id INT NOT NULL,
 client_id INT NOT NULL,
 agency_id INT NOT NULL,
 service_id INT NOT NULL,
 provider_user_id INT NOT NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY personal_provider_conversation(user_id,agency_id,service_id,provider_user_id)
);
