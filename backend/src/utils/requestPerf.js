import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';

const requestPerfStorage = new AsyncLocalStorage();

// Never log request paths or parameter values. Route families and exact hot
// endpoints are static labels, not raw URLs, router mount paths or IDs.
const measuredRoutes = new Set([
  '/api/users/me', '/api/auth/session-activity', '/api/auth/session-lock-config',
  '/api/auth/platform-session/heartbeat', '/api/auth/google/callback',
  '/api/communications/center-summary', '/api/communications/unread-summary',
  '/api/office-schedule/booking-metadata', '/api/availability/me/opening-reminders',
  '/api/chat/threads', '/api/family-billing/insurance-cards/review-queue',
  '/api/clients/caseload-session-dates', '/api/me/notes-to-sign',
  '/api/company-events/announcements/mine', '/api/clinical-notes/recovery/key'
]);
const measuredFamilies = [
  'auth', 'users', 'communications', 'messages', 'chat', 'clients',
  'clinical-notes', 'office-schedule', 'tenant-booking', 'availability',
  'family-billing', 'company-events', 'icons', 'me', 'agencies',
  'support-tickets', 'claim-md', 'guardian', 'client-portal'
];
const methodLabels = new Set(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']);

function sanitizeRoutePath(req) {
  const path = String(req.originalUrl || req.path || '').split('?')[0];
  if (measuredRoutes.has(path)) return path;
  if (/^\/api\/tenant-booking\/agencies\/\d+\/booking-options$/.test(path)) {
    return '/api/tenant-booking/agencies/:id/booking-options';
  }
  for (const family of measuredFamilies) {
    const prefix = `/api/${family}`;
    if (path === prefix || path.startsWith(`${prefix}/`)) return `${prefix}/:route`;
  }
  return '/api/:unclassified';
}

export function getRequestPerfStore() {
  return requestPerfStorage.getStore() || null;
}

export function runWithRequestPerf(initial, fn) {
  const store = {
    startedAt: performance.now(),
    sqlCount: 0,
    sqlMs: 0,
    clinicalSqlCount: 0,
    clinicalSqlMs: 0,
    authMs: 0,
    authSqlCount: 0,
    inAuth: false,
    ...initial
  };
  return requestPerfStorage.run(store, fn);
}

export function recordSqlMetric({ clinical = false, durationMs = 0 } = {}) {
  const store = requestPerfStorage.getStore();
  if (!store) return;
  const ms = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  if (clinical) {
    store.clinicalSqlCount += 1;
    store.clinicalSqlMs += ms;
  } else {
    store.sqlCount += 1;
    store.sqlMs += ms;
  }
  if (store.inAuth) {
    store.authSqlCount += 1;
  }
}

export function beginAuthPerfPhase() {
  const store = requestPerfStorage.getStore();
  if (!store) return () => {};
  const t0 = performance.now();
  const prevInAuth = store.inAuth;
  store.inAuth = true;
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    store.inAuth = prevInAuth;
    store.authMs += Math.max(0, performance.now() - t0);
  };
}

export function wrapPoolForRequestPerf(pool, { clinical = false } = {}) {
  if (!pool || pool.__requestPerfWrapped) return pool;
  pool.__requestPerfWrapped = true;
  for (const method of ['execute', 'query']) {
    if (typeof pool[method] !== 'function') continue;
    const orig = pool[method].bind(pool);
    pool[method] = function requestPerfPoolProxy(sql, params, ...rest) {
      const store = requestPerfStorage.getStore();
      if (!store || typeof params === 'function') {
        return orig(sql, params, ...rest);
      }
      const t0 = performance.now();
      const result = orig(sql, params, ...rest);
      if (result && typeof result.then === 'function') {
        return result.then(
          (val) => {
            recordSqlMetric({ clinical, durationMs: performance.now() - t0 });
            return val;
          },
          (err) => {
            recordSqlMetric({ clinical, durationMs: performance.now() - t0 });
            throw err;
          }
        );
      }
      recordSqlMetric({ clinical, durationMs: performance.now() - t0 });
      return result;
    };
  }
  return pool;
}

export function createRequestPerfMiddleware(env = process.env) {
  const emitHeaders = String(env.PERF_TIMING_HEADERS || '').trim() === '1';
  const slowMsRaw = env.SLOW_REQUEST_LOG_MS;
  const slowMs = slowMsRaw === undefined ? 1500 : Number(slowMsRaw);
  const logSlow = Number.isFinite(slowMs) && slowMs > 0;

  return function requestPerfMiddleware(req, res, next) {
    const path = String(req.originalUrl || req.path || '').split('?')[0];
    if (!path.startsWith('/api/') || path.startsWith('/api/health-check')) {
      return next();
    }

    return runWithRequestPerf({}, () => {
      const store = requestPerfStorage.getStore();
      req.__requestPerf = store;

      if (emitHeaders) {
        const origWriteHead = res.writeHead.bind(res);
        res.writeHead = function writeHeadWithPerf(...args) {
          if (!res.headersSent) {
            const totalMs = Math.max(0, performance.now() - store.startedAt);
            const totalSqlCount = store.sqlCount + store.clinicalSqlCount;
            const totalSqlMs = store.sqlMs + store.clinicalSqlMs;
            const timing = [
              `auth;dur=${store.authMs.toFixed(1)}`,
              `sql;dur=${totalSqlMs.toFixed(1)}`,
              `total;dur=${totalMs.toFixed(1)}`
            ].join(', ');
            try {
              res.setHeader('Server-Timing', timing);
              res.setHeader('X-Perf-Sql-Count', String(totalSqlCount));
              res.setHeader('X-Perf-Auth-Sql-Count', String(store.authSqlCount));
            } catch { /* headers already finalized */ }
          }
          return origWriteHead(...args);
        };
      }

      if (logSlow) {
        res.on('finish', () => {
          const totalMs = Math.max(0, performance.now() - store.startedAt);
          if (totalMs >= slowMs) {
            console.warn(JSON.stringify({
              event: 'slow_request',
              method: methodLabels.has(req.method) ? req.method : 'OTHER',
              route: sanitizeRoutePath(req),
              status: res.statusCode,
              totalMs: +totalMs.toFixed(1),
              authMs: +store.authMs.toFixed(1),
              authSqlCount: store.authSqlCount,
              sqlCount: store.sqlCount,
              sqlMs: +store.sqlMs.toFixed(1),
              clinicalSqlCount: store.clinicalSqlCount,
              clinicalSqlMs: +store.clinicalSqlMs.toFixed(1)
            }));
          }
        });
      }

      return next();
    });
  };
}
