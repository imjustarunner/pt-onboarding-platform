// Transport acceptance and explicit terminal outcomes stop polling. An attempt
// alone does not establish that the confirmation was sent.
export function isEnrollmentConfirmationPending(delivery) {
  if (delivery?.sent === true) return false;
  const status = String(delivery?.status || delivery?.deliveryStatus || '').toLowerCase();
  if (['sent', 'delivered', 'failed', 'bounced', 'undelivered', 'blocked', 'skipped', 'cancelled', 'canceled'].includes(status)) return false;
  if (['queued', 'pending', 'processing', 'sending', 'deferred'].includes(status)) return true;
  const reason = String(delivery?.reason || delivery?.error || '');
  return !['enrollment_automatic_email_off', 'email_not_configured', 'prep_failed'].some(code => reason.includes(code));
}
