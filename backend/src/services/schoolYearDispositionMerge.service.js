const springFields = [
  'spring_outcome', 'summer_plan_json', 'fall_plan_json',
  'spring_completed_at', 'spring_completed_by_user_id'
];
const fallFields = [
  'fall_outcome', 'fall_comment', 'fall_support_follow_up', 'fall_remove_from_assignment',
  'fall_completed_at', 'fall_completed_by_user_id',
  'agency_cleared_at', 'agency_cleared_by_user_id', 'agency_clearance_json'
];
const fields = [...springFields, ...fallFields];

export function planSchoolYearDispositions(rows, { care, keep }) {
  const years = new Map();
  for (const row of rows) {
    const year = years.get(row.school_year) || [];
    year.push(row);
    years.set(row.school_year, year);
  }
  return [...years.entries()].map(([schoolYear, originals]) => {
    const preferred = originals.find(row => Number(row.client_id) === Number(care.id)) || originals[0];
    const other = originals.find(row => row !== preferred);
    const spring = preferred.spring_outcome || preferred.spring_completed_at || !other ? preferred
      : other.spring_outcome || other.spring_completed_at ? other : preferred;
    // Clearance applies to the fall decision it reviewed. Carry them together.
    const fall = preferred.fall_outcome || preferred.fall_completed_at || preferred.agency_cleared_at
      || preferred.fall_support_follow_up || preferred.fall_remove_from_assignment || !other ? preferred : other;
    const current = originals.find(row => Number(row.client_id) === Number(keep.id));
    const values = Object.fromEntries([...springFields.map(key => [key, spring[key]]),
      ...fallFields.map(key => [key, fall[key]])]);
    return { schoolYear, originals, current, spring, fall, values };
  });
}

export async function reconcileSchoolYearDispositions(db, plan, rows, { actorUserId, encryptEvidence }) {
  for (const year of planSchoolYearDispositions(rows, plan)) {
    if (year.current === year.spring && year.current === year.fall) continue;
    const evidence = year.current ? JSON.stringify(encryptEvidence({
      agencyId: Number(plan.keep.agency_id),
      clientId: Number(plan.keep.id),
      schoolYear: year.schoolYear,
      dispositionBeforeMerge: year.current
    })) : null;
    const params = fields.map(key => {
      const value = year.values[key];
      return key.endsWith('_json') && value && typeof value !== 'string' ? JSON.stringify(value) : value ?? null;
    });
    if (year.current) {
      await db.execute(`UPDATE client_year_dispositions SET ${fields.map(key => `${key}=?`).join(',')}
        WHERE id=? AND agency_id=?`, [...params, year.current.id, plan.keep.agency_id]);
    } else {
      await db.execute(`INSERT INTO client_year_dispositions (client_id,agency_id,school_year,${fields.join(',')})
        VALUES (?,?,?,${fields.map(() => '?').join(',')})`,
      [plan.keep.id, plan.keep.agency_id, year.schoolYear, ...params]);
    }
    await db.execute(`INSERT INTO client_status_history (client_id,changed_by_user_id,field_changed,from_value,to_value,note)
      VALUES (?,?,'school_merge_year_disposition',?,?,?)`, [plan.keep.id, actorUserId, evidence,
      JSON.stringify({ schoolYear: year.schoolYear, springSource: year.spring.id, fallSource: year.fall.id }),
      'Reviewed school merge. Source year dispositions retained. Any replaced disposition is retained as encrypted evidence.']);
  }
}
