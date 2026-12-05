// A precise client series is separate from the room's recurrence group.
export function officeAppointmentSeriesKey(context = {}) {
  return context.appointmentClientSeriesKey
    || (Number(context.preciseOfficeRequestId) > 0 && context.officeSessionSeriesId ? String(context.officeSessionSeriesId) : null);
}
