import { isAvailableOfficeRelease } from './officeClientCancellation.js';
import { toMysqlUtcDateTime } from './officeEventDateTime.util.js';

export function canUseOfficeSessionEvent(event, providerId, recurrence, resumedEvents) {
  const context = typeof event.session_context_json === 'string' ? JSON.parse(event.session_context_json) : event.session_context_json;
  if (resumedEvents?.has(Number(context?.officeSessionLeadEventId))
    && Number(event.booked_provider_id) === Number(providerId)) return true;
  if (context?.officeSessionLeadEventId || event.client_id || event.clinical_session_id || event.billing_context_id || event.note_context_id
      || event.has_appointment || event.status_outcome || event.slot_state === 'COMPANY_HOLD'
      || Number(event.office_gap_blocked) || (event.status === 'BOOKED' && !event.booked_provider_id)) return false;
  if (recurrence === 'ONCE' && isAvailableOfficeRelease(event)) return true;
  const owner = Number(event.booked_provider_id || event.assigned_provider_id);
  return !owner || owner === Number(providerId);
}

export function officeSessionEventsFit(events, hours) {
  const requested = new Map(hours.map(hour => [hour.startAt, hour.endAt]));
  const starts = new Set(events.map(event => toMysqlUtcDateTime(event.start_at)));
  return starts.size === events.length
    && events.every(event => requested.get(toMysqlUtcDateTime(event.start_at)) === toMysqlUtcDateTime(event.end_at));
}
