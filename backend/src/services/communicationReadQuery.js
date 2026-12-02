// Bound expensive inbox reads before they acquire a database connection. These
// scans otherwise compete with each other until individually correct reads hit
// their SQL deadline. This does not cache results or authorization across requests.
export function createCommunicationReadScheduler({ maxActive = 2, maxQueued = 32, queueTimeoutMs = 30000 } = {}) {
  let active = 0;
  const queue = [];
  const busy = () => Object.assign(new Error('The inbox is busy. Please try again shortly.'), {
    code: 'COMMUNICATIONS_READ_BUSY', status: 503, statusCode: 503
  });
  function start(task) {
    active++;
    return Promise.resolve().then(task).finally(() => {
      active--;
      const next = queue.shift();
      if (next) {
        clearTimeout(next.timer);
        start(next.task).then(next.resolve, next.reject);
      }
    });
  }
  return task => {
    if (active < maxActive) return start(task);
    if (queue.length >= maxQueued) return Promise.reject(busy());
    return new Promise((resolve, reject) => {
      const entry = { task, resolve, reject };
      entry.timer = setTimeout(() => {
        const index = queue.indexOf(entry);
        if (index >= 0) queue.splice(index, 1);
        reject(busy());
      }, queueTimeoutMs);
      entry.timer.unref?.();
      queue.push(entry);
    });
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
