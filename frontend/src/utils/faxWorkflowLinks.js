export function faxClientLocation(source) {
  if (source.clientId) return `/admin/clients/${Number(source.clientId)}`;
  const query = new URLSearchParams({ new: '1', faxId: source.faxId, faxPracticeId: source.practiceId, faxAgencyId: String(source.agencyId) });
  return `/admin/clients?${query}`;
}
export const faxTicketLocation = (ticketId, agencyId) => `/tickets?${new URLSearchParams({ ticketId: String(ticketId), agencyId: String(agencyId) })}`;
