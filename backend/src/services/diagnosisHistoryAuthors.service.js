import pool from '../config/database.js';

export async function diagnosisHistoryAuthors(agencyId, sets, db = pool) {
  const ids = new Set();
  for (const set of sets) {
    if (set.actorUserId) ids.add(Number(set.actorUserId));
    for (const row of Object.values(set.changes?.lineage || {})) {
      for (const event of [row.added, row.changed]) if (event?.actorUserId) ids.add(Number(event.actorUserId));
    }
  }
  if (!ids.size) return {};
  const [staff] = await db.execute(
    `SELECT DISTINCT u.id,u.first_name,u.last_name FROM users u
     JOIN user_agencies ua ON ua.user_id=u.id AND ua.agency_id=?
     WHERE u.id IN (${Array.from(ids, () => '?').join(',')})`, [agencyId, ...ids]);
  return Object.fromEntries(staff.map(row => [row.id, [row.first_name,row.last_name].filter(Boolean).join(' ')]));
}
