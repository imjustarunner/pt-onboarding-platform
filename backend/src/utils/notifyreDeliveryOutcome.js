// Only terminal recipient outcomes can trigger an email. A submitted or sent
// job can still be en route. Never copy arbitrary carrier text into family mail.
export function notifyreDeliveryOutcome(status) {
  const value = String(status || '').trim().toLowerCase();
  if (['delivered','successful','successful - delivered'].includes(value)) return {status:'delivered'};
  if (['failed','undeliverable','undelivered','rejected','expired','failed - undeliverable'].includes(value)) return {status:'failed'};
  if (value === 'failed - invalid number') return {status:'failed',reason:'invalid_number'};
  if (value === 'failed - unsubscribed contact') return {status:'failed',reason:'unsubscribed'};
  if (['cancelled','canceled','failed - message is cancelled'].includes(value)) return {status:'review'};
  return null;
}
