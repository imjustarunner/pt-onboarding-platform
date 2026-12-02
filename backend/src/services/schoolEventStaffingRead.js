// Call only with event IDs already selected under the request's agency access.
// Keep previews bounded to eight people per event without one SQL round trip
// per event. Optional staffing tables retain the legacy empty-state behavior.
export async function loadSchoolEventStaffing(db, eventIds) {
  const ids = [...new Set(eventIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  const result = new Map(ids.map(id => [id, { assigned: 0, assignedProviders: [], pending: 0 }]));
  if (!ids.length) return result;
  const placeholders = ids.map(() => '?').join(',');
  const [providers, pending] = await Promise.allSettled([
    db.execute(`WITH event_providers AS (
      SELECT DISTINCT csd.company_event_id,u.id,u.first_name,u.last_name
      FROM company_event_session_providers csp
      JOIN company_event_session_dates csd ON csd.id=csp.session_date_id
      JOIN users u ON u.id=csp.provider_user_id
      WHERE csd.company_event_id IN (${placeholders})
    ), ranked_providers AS (
      SELECT event_providers.*,ROW_NUMBER() OVER (
        PARTITION BY company_event_id ORDER BY last_name,first_name,id
      ) AS provider_rank FROM event_providers
    ) SELECT company_event_id,id,first_name,last_name FROM ranked_providers
      WHERE provider_rank<=8 ORDER BY company_event_id,last_name,first_name,id`, ids),
    db.execute(`SELECT csd.company_event_id,COUNT(*) AS cnt
      FROM company_event_session_provider_requests req
      JOIN company_event_session_dates csd ON csd.id=req.session_date_id
      WHERE csd.company_event_id IN (${placeholders}) AND UPPER(req.status)='PENDING'
      GROUP BY csd.company_event_id`, ids)
  ]);
  if (providers.status === 'fulfilled') {
    for (const row of providers.value[0]) {
      const entry = result.get(Number(row.company_event_id));
      if (!entry) continue;
      entry.assignedProviders.push({ id: Number(row.id), firstName: row.first_name || '',
        lastName: row.last_name || '', name: `${row.first_name || ''} ${row.last_name || ''}`.trim() || `Provider ${row.id}` });
      entry.assigned = entry.assignedProviders.length;
    }
    const truncated = ids.filter(id => result.get(id).assigned >= 8);
    if (truncated.length) {
      try {
        const [counts] = await db.execute(`SELECT csd.company_event_id,COUNT(DISTINCT csp.provider_user_id) AS cnt
          FROM company_event_session_providers csp
          JOIN company_event_session_dates csd ON csd.id=csp.session_date_id
          WHERE csd.company_event_id IN (${truncated.map(() => '?').join(',')})
          GROUP BY csd.company_event_id`, truncated);
        for (const row of counts) {
          const entry = result.get(Number(row.company_event_id));
          if (entry) entry.assigned = Number(row.cnt || entry.assigned);
        }
      } catch {
        // The original per-event read clears the preview when its true count fails.
        for (const id of truncated) Object.assign(result.get(id), { assigned: 0, assignedProviders: [] });
      }
    }
  }
  if (pending.status === 'fulfilled') {
    for (const row of pending.value[0]) {
      const entry = result.get(Number(row.company_event_id));
      if (entry) entry.pending = Number(row.cnt || 0);
    }
  }
  return result;
}

// Coverage warnings historically count assignments across sessions, rather than
// distinct providers. Preserve that difference while batching their two reads.
export async function loadSchoolEventWarningCounts(db, eventIds) {
  const ids = [...new Set(eventIds.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  const result = new Map(ids.map(id => [id, { assigned: 0, pending: 0 }]));
  if (!ids.length) return result;
  const placeholders = ids.map(() => '?').join(',');
  const optional = promise => promise.catch(error => {
    const message = String(error?.message || '');
    if (['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error?.code)
      || message.includes("doesn't exist") || message.includes('Unknown column')) return [[]];
    throw error;
  });
  const [assigned, pending] = await Promise.all([
    optional(db.execute(`SELECT csd.company_event_id,COUNT(*) AS cnt
      FROM company_event_session_providers csp
      JOIN company_event_session_dates csd ON csd.id=csp.session_date_id
      WHERE csd.company_event_id IN (${placeholders}) GROUP BY csd.company_event_id`, ids)),
    optional(db.execute(`SELECT csd.company_event_id,COUNT(*) AS cnt
      FROM company_event_session_provider_requests req
      JOIN company_event_session_dates csd ON csd.id=req.session_date_id
      WHERE csd.company_event_id IN (${placeholders}) AND UPPER(req.status)='PENDING'
      GROUP BY csd.company_event_id`, ids))
  ]);
  for (const [key, rows] of [['assigned', assigned[0]], ['pending', pending[0]]]) {
    for (const row of rows) {
      const entry = result.get(Number(row.company_event_id));
      if (entry) entry[key] = Number(row.cnt || 0);
    }
  }
  return result;
}
