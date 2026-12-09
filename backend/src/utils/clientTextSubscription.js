import { utcMysqlToIso } from './zonedWallTime.util.js';

// Welcome texts follow the campaign subscription on the recipient's phone.
// Recording another profile's consent does not start another subscription.
export function hasActiveClientTextSubscription(permission, now = Date.now()) {
  if (permission?.status !== 'opted_in') return false;
  const evidence = typeof permission.evidence_json === 'string'
    ? JSON.parse(permission.evidence_json) : permission.evidence_json;
  // An inbound inquiry permits a conversation reply without subscribing the phone.
  if (evidence?.source === 'inbound_conversation') return false;
  return !permission.expires_at || Date.parse(utcMysqlToIso(permission.expires_at) || permission.expires_at) > now;
}
