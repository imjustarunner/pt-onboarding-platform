// Review authority is checked against the current role in the resource tenant.
// This policy does not grant mailbox, group or clinical-record access.
export const isCommunicationReviewerRole = role =>
  ['super_admin', 'admin', 'support', 'clinical_practice_assistant'].includes(String(role || '').toLowerCase());
