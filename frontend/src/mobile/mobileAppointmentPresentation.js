export function mobileAppointmentStatus(appointment) {
  if (appointment.canceled) {
    const { by, via, actor } = appointment.cancellation || {};
    return ['Canceled', (actor || by) && `by ${actor || by}`, via && `via ${via.toLowerCase()}`].filter(Boolean).join(' ');
  }
  const labels = {
    confirmed: 'Confirmed',
    client_confirmed: 'Confirmed',
    unanswered: 'Unconfirmed',
    unconfirmed: 'Unconfirmed',
    pending: 'Unconfirmed',
    checked_in: 'Checked in',
    completed: 'Completed',
    no_show: 'No-show',
    reschedule_requested: 'Reschedule requested',
    cancellation_requested: 'Cancellation requested'
  };
  return labels[appointment.status] || (appointment.rsvpRequired === false ? 'Scheduled' : labels[appointment.rsvpStatus]) || 'Scheduled';
}

export function mobileAppointmentLocation(appointment) {
  if (['TELEHEALTH', 'VIRTUAL', 'VIDEO', 'ONLINE'].includes(String(appointment.modality || '').toUpperCase())) return 'Virtual';
  return [appointment.officeName, appointment.room].filter(Boolean).join(' · ')
    || appointment.location || appointment.locationLabel || '';
}
