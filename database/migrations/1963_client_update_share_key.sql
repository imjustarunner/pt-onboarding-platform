ALTER TABLE client_update_requests
  ADD COLUMN share_request_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY uq_client_update_share (agency_id, client_id, created_by_user_id, share_request_key);
