const sorts = new Set(['newest', 'activity', 'oldest', 'school_asc', 'school_desc', 'priority']);
export const normalizeTicketQueueSort = value => sorts.has(value) ? value : 'priority';
export const ticketActivitySql = `GREATEST(t.created_at, COALESCE(t.updated_at,t.created_at),
  COALESCE((SELECT MAX(sm.created_at) FROM support_ticket_messages sm WHERE sm.ticket_id=t.id),t.created_at))`;
export function ticketQueueOrderSql(sort, hasPriority) {
  switch (normalizeTicketQueueSort(sort)) {
    case 'newest': return 't.created_at DESC, t.id DESC';
    case 'oldest': return 't.created_at ASC, t.id ASC';
    case 'activity': return 'last_activity_at DESC, t.id DESC';
    case 'school_asc': return "COALESCE(s.name,'') ASC, t.created_at DESC, t.id DESC";
    case 'school_desc': return "COALESCE(s.name,'') DESC, t.created_at DESC, t.id DESC";
    default: return `CASE WHEN LOWER(t.status) = 'open' THEN 0 ELSE 1 END,
      ${hasPriority ? "CASE WHEN t.priority = 'high' THEN 0 WHEN t.priority = 'medium' THEN 1 ELSE 2 END," : ''}
      t.created_at DESC, t.id DESC`;
  }
}
