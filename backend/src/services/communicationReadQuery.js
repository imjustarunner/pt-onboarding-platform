// MySQL 8.0.44 can lose materialized classification evidence on repeated prepared
// execution and misclassify historical notices. Use mysql2's
// parameterized text protocol for these reads. Repeated-read MySQL fixtures
// exercise the same statement before and after new evidence arrives.
export function communicationReadQuery(db, sql, params = []) {
  // Text protocol placeholders also match question marks inside SQL literals.
  // The policy regexes use {0,1}; reject a mismatch before formatting values.
  if ((sql.match(/\?/g) || []).length !== params.length) {
    throw new Error('Communications read placeholder mismatch');
  }
  // Some scoped executors expose execute only. The application pool exposes query.
  return typeof db.query === 'function' ? db.query(sql, params) : db.execute(sql, params);
}
