import { createHash } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { performance } from 'node:perf_hooks';
import { evidenceRequestContext } from '../utils/evidenceRequestContext.js';

const readMetrics = channel('communications.read');
function errorCategory(error) {
  if (!error) return null;
  if (error.code === 'COMMUNICATIONS_READ_BUSY') return 'queue_busy';
  if (['ER_QUERY_TIMEOUT','ER_QUERY_INTERRUPTED'].includes(error.code)) return 'sql_timeout';
  if (['ER_LOCK_DEADLOCK','ER_LOCK_WAIT_TIMEOUT'].includes(error.code)) return 'lock';
  if (['ER_BAD_FIELD_ERROR','ER_NO_SUCH_TABLE','ER_KEY_DOES_NOT_EXITS'].includes(error.code)) return 'schema';
  if (['ECONNRESET','ECONNREFUSED','ETIMEDOUT','PROTOCOL_CONNECTION_LOST','ER_CON_COUNT_ERROR'].includes(error.code)) return 'connection';
  return 'other';
}
// Bound expensive inbox reads before they acquire a database connection. These
// scans otherwise compete with each other until individually correct reads hit
// their SQL deadline. This does not cache results or authorization across requests.
export function createCommunicationReadScheduler({
  maxActive = Number(process.env.COMM_READ_MAX_ACTIVE || 2),
  maxQueued = Number(process.env.COMM_READ_MAX_QUEUED || 64),
  queueTimeoutMs = 30000
} = {}) {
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
  return async (task, observe = () => {}) => {
    const started = performance.now(), queued = queue.length;
    let acquired = false, sqlStarted, error;
    // Await the slot inside the caller's async context. Running a queued callback
    // inside the previous request would give SQL tracing the wrong audit context.
    try {
      await acquire();
      acquired = true;
      sqlStarted = performance.now();
      return await task();
    } catch (failure) { error = failure; throw failure; }
    finally {
      const ended = performance.now();
      if (acquired) {
        const next = queue.shift();
        if (next) { clearTimeout(next.timer); next.resolve(); }
        else active--;
      }
      // Observability must not alter a result/error or inherit the previous
      // slot owner's request context. Never include SQL, values or error text.
      try { observe({ queueMs: (sqlStarted ?? ended) - started,
        sqlMs: acquired ? ended - sqlStarted : 0, totalMs: ended - started,
        queued, outcome: error ? 'error' : 'success', errorCategory: errorCategory(error) }); } catch {}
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
  return /\bMAX_EXECUTION_TIME\s*\(/i.test(sql) ? scheduleRead(execute, timing => {
    const shape = sql.replace(/'([^']|'')*'/g, '?').replace(/\b\d+\b/g, '?').replace(/\s+/g, ' ');
    const fingerprint = createHash('sha256').update(shape).digest('hex').slice(0, 16);
    const metric = { event: 'communications_read', fingerprint, ...timing,
      requestId: evidenceRequestContext.getStore()?.evidenceContext?.requestId || null };
    readMetrics.publish(metric);
    if (metric.totalMs >= 1000 || metric.outcome === 'error') console.info(JSON.stringify(metric));
  }) : execute();
}
