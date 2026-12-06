/** Changing an inline chart selection updates its URL without navigating the page. */
export function preservesClientChartScroll(to, from) {
  return to.path === from.path && /^\/(?:[^/]+\/)?admin\/clients\/\d+\/?$/.test(to.path || '');
}

export function clientAppointmentRoute(row, { agencyId, organizationSlug } = {}) {
  const query = { scheduleMode:'self', scheduleAction: 'appointment', scheduleAppointmentId: String(row.appointment_id || row.id), scheduleAgencyId: String(agencyId) };
  const providerId = row.provider_user_id || row.providerUserId;
  if (providerId) query.scheduleViewAs = String(providerId);
  return { path: organizationSlug ? `/${organizationSlug}/my-schedule` : '/my-schedule', query };
}
