import { parseUtcDate } from './officeEventDateTime.util.js';

export function isOwnEmptyReservation(event, providerId, { forClientAppointment = false } = {}) {
  let context = event.session_context_json || {};
  if (typeof context === 'string') context = JSON.parse(context);
  return (forClientAppointment || !Number(event.office_gap_blocked)) && !context.officeSessionLeadEventId
    && !(forClientAppointment ? ['staff','borrowed','vacant'] : ['occupied','staff','borrowed']).includes(context.roomOccupancy) && event.slot_state !== 'COMPANY_HOLD'
    && !event.note_context_id && !event.status_outcome && !event.client_id && !event.clinical_session_id && !event.billing_context_id && !Number(event.has_appointment)
    && !['CANCELLED', 'CANCELED'].includes(String(event.status).toUpperCase())
    && Number(event.booked_provider_id || event.assigned_provider_id) === Number(providerId);
}

export function ownReservationsCover(events, providerId, startAt, endAt) {
  return reservationWindowsCover(events.filter(event => isOwnEmptyReservation(event, providerId)), startAt, endAt);
}

export function reservationWindowsCover(events, startAt, endAt) {
  let through = +parseUtcDate(startAt);
  for (const event of [...events].sort((a, b) => +parseUtcDate(a.start_at) - +parseUtcDate(b.start_at))) {
    const start = +parseUtcDate(event.start_at), end = +parseUtcDate(event.end_at);
    if (start > through) break;
    if (end > through) through = end;
    if (through >= +parseUtcDate(endAt)) return true;
  }
  return false;
}
