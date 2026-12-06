// Legacy `sent` means carrier acceptance, not proof of handset delivery.
// Unknown status must never appear as Sent.
export function smsDeliveryLabel(raw) {
  const status = String(raw || '').trim().toLowerCase();
  if (status === 'delivered') return 'Delivery confirmed';
  if (['sent','accepted','submitted','queued'].includes(status)) return 'Carrier accepted';
  if (['failed','rejected','undelivered','expired','bounced'].includes(status)) return 'Delivery failed — verify before resending';
  return 'Delivery unconfirmed — review before resending';
}
