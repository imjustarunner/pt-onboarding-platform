// Only the original signing transaction sets covering_rendered_by_user_id.
// Existing records retain the previously observed signer/author attribution.
export const noteWriterId = note => note?.covering_rendered_by_user_id
  ? note.created_by_user_id : note?.provider_signed_by_user_id || note?.created_by_user_id;
export const noteServiceProviderId = note => note?.covering_rendered_by_user_id || note?.provider_signed_by_user_id || note?.created_by_user_id;
