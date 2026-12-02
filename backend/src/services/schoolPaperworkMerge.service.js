const conflict = message => Object.assign(new Error(message), {status: 409});

// Checklist entries describe workflow state, not signed documents. The reviewed
// update chart wins an overlap; categories only present on the other chart stay.
// Never infer receipt from a signature, another category, or a null receipt date.
export function schoolPaperworkPlan(plan, snapshot) {
  const rows = snapshot.paperworkItems || [];
  const statuses = new Map((snapshot.paperworkStatuses || []).map(row => [Number(row.id), row]));
  const items = new Map();
  for (const row of rows) {
    const status = statuses.get(Number(row.paperwork_status_id));
    if (!status || Number(status.agency_id) !== Number(plan.keep.agency_id)) {
      throw conflict('A paperwork category is outside this agency or is unavailable. Review the document checklist before merging.');
    }
    const key = Number(row.paperwork_status_id);
    const existing = items.get(key);
    const chosen = !existing || Number(row.client_id) === Number(plan.updates.id) ? row : existing.row;
    items.set(key, {row: chosen, label: status.label, statusKey: status.status_key,
      sourceClientId: Number(chosen.client_id), overlap: Boolean(existing)});
  }
  const combined = [...items.values()].sort((a, b) => Number(a.row.paperwork_status_id) - Number(b.row.paperwork_status_id));
  const neededCount = combined.filter(item => item.statusKey !== 'completed' && Number(item.row.is_needed) === 1).length;
  const receivedDates = combined.filter(item => item.statusKey !== 'completed' && Number(item.row.is_needed) === 0 && item.row.received_at)
    .map(item => item.row.received_at).sort((a, b) => +new Date(b) - +new Date(a));
  return {items: combined, neededCount, overlapCount: combined.filter(item => item.overlap).length,
    completedStatusId: Number([...statuses.values()].find(row => row.status_key === 'completed')?.id) || null,
    receivedAt: neededCount === 0 ? receivedDates[0] || null : null};
}

export function schoolPaperworkSummary(plan, snapshot) {
  const result = schoolPaperworkPlan(plan, snapshot);
  return {updateSourceId: Number(plan.updates.id), neededCount: result.neededCount, overlapCount: result.overlapCount,
    items: result.items.map(({row, label, sourceClientId, overlap}) => ({paperworkStatusId: Number(row.paperwork_status_id),
      label, sourceClientId, overlap, isNeeded: Number(row.is_needed) === 1, receivedAt: row.received_at}))};
}

// Called with the exact snapshot locked and verified inside the merge transaction.
// Copy checklist state onto the keeper, retaining every source row and historical
// event. Append both before-images and the chosen result before changing anything.
export async function reconcileSchoolPaperwork(db, plan, snapshot, {actorUserId} = {}) {
  const result = schoolPaperworkPlan(plan, snapshot);
  if (!result.items.length) return {items: 0, overlaps: 0};
  const keepId = Number(plan.keep.id);
  await db.execute(`INSERT INTO client_status_history
    (client_id,changed_by_user_id,field_changed,from_value,to_value,note)
    VALUES (?,?,'school_paperwork_reconciliation',?,?,?)`, [keepId, actorUserId,
    JSON.stringify({items: snapshot.paperworkItems, rollups: plan.records.map(row => ({clientId: Number(row.id),
      paperworkStatusId: row.paperwork_status_id, paperworkReceivedAt: row.paperwork_received_at}))}),
    JSON.stringify(schoolPaperworkSummary(plan, snapshot)),
    'Reviewed school merge: checklist overlaps use the selected update chart; unique categories retained. Original source checklist and paperwork history retained.']);
  for (const {row} of result.items) {
    // A null receipt/actor stays null; merging never creates a receipt or attributes
    // an original receipt to the person performing the merge.
    await db.execute(`INSERT INTO client_paperwork_items
      (client_id,paperwork_status_id,is_needed,received_at,received_by_user_id,created_at)
      VALUES (?,?,?,?,?,?) ON DUPLICATE KEY UPDATE
        is_needed=VALUES(is_needed),received_at=VALUES(received_at),received_by_user_id=VALUES(received_by_user_id)`,
    [keepId, row.paperwork_status_id, row.is_needed, row.received_at, row.received_by_user_id, row.created_at]);
  }
  const needed = result.items.filter(item => item.statusKey !== 'completed' && Number(item.row.is_needed) === 1);
  const statusId = needed.length === 0 ? result.completedStatusId : needed.length === 1 ? needed[0].row.paperwork_status_id : null;
  await db.execute('UPDATE clients SET paperwork_status_id=?,paperwork_received_at=? WHERE id=?', [statusId, result.receivedAt, keepId]);
  return {items: result.items.length, overlaps: result.overlapCount, updateSourceId: Number(plan.updates.id)};
}
