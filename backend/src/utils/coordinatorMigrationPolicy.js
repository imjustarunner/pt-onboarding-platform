// Projection capture needs its own target privilege, bootstrap and contention
// review. Keep the original SQL available, but never apply or baseline it as
// part of ordinary startup/default migration processing.
export function isCoordinatorGatedMigration(filename) {
  return ['1941_conversa_ticket_projection_work.sql', '1946_clinical_draft_history.sql'].includes(filename);
}
