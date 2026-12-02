// Bound expensive inbox reads before they acquire a database connection. These
// scans otherwise compete with each other until individually correct reads hit
// their SQL deadline. This does not cache results or authorization across requests.
export function createCommunicationReadScheduler({ maxActive = 2, maxQueued = 32, queueTimeoutMs = 30000 } = {}) {
  let active = 0;
  const queue = [];
  const busy = () => Object.assign(new Error('The inbox is busy. Please try again shortly.'), {
    code: 'COMMUNICATIONS_READ_BUSY', status: 503, statusCode: 503
  });
  async function acquire() {
    if (active < maxActive) { active++; return; }
    if (queue.length >= maxQueued) throw busy();
    await new Promise((resolve, reject) => {
      const entry = { resolve, reject };
      entry.timer = setTimeout(() => {
        const index = queue.indexOf(entry);
        if (index >= 0) queue.splice(index, 1);
        reject(busy());
      }, queueTimeoutMs);
      entry.timer.unref?.();
      queue.push(entry);
    });
  }
  return async task => {
    // Await the slot inside the caller's async context. Running a queued callback
    // inside the previous request would give SQL tracing the wrong audit context.
    await acquire();
    try { return await task(); }
    finally {
      const next = queue.shift();
      if (next) { clearTimeout(next.timer); next.resolve(); }
      else active--;
    }
  };
}
const scheduleRead = createCommunicationReadScheduler();

// MySQL 8.0.44 can lose materialized classification evidence on repeated prepared
// execution. Keep the parameterized text protocol and its original SQL deadline.
export function communicationReadQuery(db, sql, params = []) {
  if ((sql.match(/\?/g) || []).length !== params.length) {
    throw new Error('Communications read placeholder mismatch');
  }
  const values = [...params];
  const execute = () => typeof db.query === 'function' ? db.query(sql, values) : db.execute(sql, values);
  return /\bMAX_EXECUTION_TIME\s*\(/i.test(sql) ? scheduleRead(execute) : execute();
}
