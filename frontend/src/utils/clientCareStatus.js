import { hasSchoolRosterContext } from './clientRosterContext.js';

const schoolOnly = new Set(['being_seen','needs_day_assignment','spring_update_pending','returning','not_returning',
  'continuation_unknown','confirmation_pending','confirmed_returning']);

export function clientStatusApplies(status, client) {
  const key = String(status.status_key || '').toLowerCase();
  return hasSchoolRosterContext(client) ? key !== 'current' : !schoolOnly.has(key);
}

export function clientStatusHelp(status, client) {
  const school = hasSchoolRosterContext(client);
  return ({
    received:'The agency received the enrollment. Review the request and assign a provider.',
    in_process:'The provider is assigned and intake preparation is in progress.',
    ready_to_schedule:school?'Intake preparation and the school day assignment are complete. Book the session.':'A provider is assigned. Book the intake or first appointment.',
    scheduled:'An appointment is booked. Completed care advances this client to the active care stage.',
    current:'This client is receiving ongoing care or has completed their active-client records import.',
    being_seen:'Services have started or been confirmed for the current school year.',
    needs_day_assignment:'A provider is assigned and the client needs a school weekday before scheduling.'
  })[String(status?.status_key || '')] || status?.description || '';
}
