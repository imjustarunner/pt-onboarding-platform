const time = value => Date.parse(value || '') || 0;
export function sortTicketQueue(tickets, sort) {
  const activity = ticket => Math.max(time(ticket.last_activity_at), time(ticket.updated_at), time(ticket.created_at));
  return [...tickets].sort((a, b) => {
    const recent = time(b.created_at) - time(a.created_at) || Number(b.id) - Number(a.id);
    if (sort === 'newest') return recent;
    if (sort === 'oldest') return -recent;
    if (sort === 'activity') return activity(b) - activity(a) || Number(b.id) - Number(a.id);
    if (sort === 'school_asc' || sort === 'school_desc') {
      const school = String(a.school_name || '').localeCompare(String(b.school_name || ''), undefined, { sensitivity: 'base' });
      return (sort === 'school_desc' ? -school : school) || recent;
    }
    return 0; // Keep server priority and audience ordering.
  });
}
