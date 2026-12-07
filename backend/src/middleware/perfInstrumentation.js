/**
 * Non-PII Performance Instrumentation Middleware & Telemetry Collector.
 * Active ONLY when PERF_INSTRUMENTATION === '1' AND PERF_ISOLATION_MODE === '1'.
 */
import diagnosticsChannel from 'node:diagnostics_channel';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { getPerfIsolationStats, isPerfIsolationEnabled } from '../utils/perfIsolation.js';

export function isPerfInstrumentationEnabled(env = process.env) {
  return isPerfIsolationEnabled(env) && String(env.PERF_INSTRUMENTATION || '').trim() === '1';
}

const MAX_SAMPLES_PER_BUCKET = 2000;

function pushSample(arr, value) {
  if (!Number.isFinite(value) || value < 0) return;
  if (arr.length >= MAX_SAMPLES_PER_BUCKET) arr.shift();
  arr.push(value);
}

function summarize(samples) {
  if (!samples || !samples.length) return { count: 0, p50: 0, p95: 0, p99: 0, max: 0, avg: 0 };
  const sorted = [...samples].sort((a, b) => a - b);
  const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    p50: +pct(0.5).toFixed(2),
    p95: +pct(0.95).toFixed(2),
    p99: +pct(0.99).toFixed(2),
    max: +sorted[sorted.length - 1].toFixed(2),
    avg: +(sum / sorted.length).toFixed(2)
  };
}

class PerfCollector {
  constructor() {
    this.startedAt = Date.now();
    this.loopHistogram = null;
    this.routes = new Map();
    this.phases = {
      securityEvidenceReceivedMs: [],
      securityEvidenceAuthMs: [],
      securityEvidenceCompletedMs: [],
      authMiddlewareMs: [],
      commReadQueueMs: [],
      commReadSqlMs: [],
      commReadTotalMs: []
    };
    this.commErrors = { queue_busy: 0, sql_timeout: 0, lock: 0, connection: 0, other: 0 };
    this.commQueuePeak = 0;
    this.activeRequests = 0;
    this.peakActiveRequests = 0;
    this.statusCounts = { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 };
    this.poolSamplePeak = { mainActive: 0, mainQueued: 0, clinActive: 0, clinQueued: 0 };
    this.subscribed = false;
  }

  init() {
    if (this.subscribed) return;
    this.subscribed = true;
    try {
      this.loopHistogram = monitorEventLoopDelay({ resolution: 10 });
      this.loopHistogram.enable();
    } catch {
      this.loopHistogram = null;
    }

    try {
      diagnosticsChannel.channel('communications.read').subscribe((msg) => {
        if (!msg) return;
        pushSample(this.phases.commReadQueueMs, msg.queueMs);
        pushSample(this.phases.commReadSqlMs, msg.sqlMs);
        pushSample(this.phases.commReadTotalMs, msg.totalMs);
        if (Number(msg.queued) > this.commQueuePeak) this.commQueuePeak = Number(msg.queued);
        if (msg.outcome === 'error' && msg.errorCategory) {
          this.commErrors[msg.errorCategory] = (this.commErrors[msg.errorCategory] || 0) + 1;
        }
      });
    } catch { /* ignore */ }
  }

  reset() {
    this.startedAt = Date.now();
    this.routes.clear();
    for (const key of Object.keys(this.phases)) this.phases[key] = [];
    this.commErrors = { queue_busy: 0, sql_timeout: 0, lock: 0, connection: 0, other: 0 };
    this.commQueuePeak = 0;
    this.peakActiveRequests = this.activeRequests;
    this.statusCounts = { s2xx: 0, s3xx: 0, s4xx: 0, s5xx: 0 };
    this.poolSamplePeak = { mainActive: 0, mainQueued: 0, clinActive: 0, clinQueued: 0 };
    this.loopHistogram?.reset?.();
  }

  recordPhase(phaseName, ms) {
    if (this.phases[phaseName]) pushSample(this.phases[phaseName], ms);
  }

  recordRoute(method, pathPattern, status, totalMs) {
    const bucketKey = `${method} ${pathPattern}`;
    let entry = this.routes.get(bucketKey);
    if (!entry) {
      entry = { samples: [], statusCounts: { s2xx: 0, s4xx: 0, s5xx: 0 } };
      this.routes.set(bucketKey, entry);
    }
    pushSample(entry.samples, totalMs);
    if (status >= 500) {
      entry.statusCounts.s5xx += 1;
      this.statusCounts.s5xx += 1;
    } else if (status >= 400) {
      entry.statusCounts.s4xx += 1;
      this.statusCounts.s4xx += 1;
    } else if (status >= 300) {
      this.statusCounts.s3xx += 1;
    } else {
      entry.statusCounts.s2xx += 1;
      this.statusCounts.s2xx += 1;
    }
  }

  samplePools(pool, clinicalPool) {
    const len = (q) => (q && typeof q.length === 'number' ? q.length : 0);
    const inspect = (p) => {
      const core = p?.pool;
      if (!core) return { all: 0, free: 0, active: 0, queued: 0 };
      const all = len(core._allConnections);
      const free = len(core._freeConnections);
      const queued = len(core._connectionQueue);
      return { all, free, active: Math.max(0, all - free), queued };
    };
    const main = inspect(pool);
    const clin = inspect(clinicalPool);
    if (main.active > this.poolSamplePeak.mainActive) this.poolSamplePeak.mainActive = main.active;
    if (main.queued > this.poolSamplePeak.mainQueued) this.poolSamplePeak.mainQueued = main.queued;
    if (clin.active > this.poolSamplePeak.clinActive) this.poolSamplePeak.clinActive = clin.active;
    if (clin.queued > this.poolSamplePeak.clinQueued) this.poolSamplePeak.clinQueued = clin.queued;
    return { main, clinical: clin };
  }

  snapshot(pool, clinicalPool) {
    const mem = process.memoryUsage();
    const pools = this.samplePools(pool, clinicalPool);
    const routesOut = {};
    for (const [k, v] of this.routes.entries()) {
      routesOut[k] = { ...summarize(v.samples), ...v.statusCounts };
    }
    const loopDelay = this.loopHistogram
      ? {
          p50Ms: +(this.loopHistogram.percentile(50) / 1e6).toFixed(2),
          p95Ms: +(this.loopHistogram.percentile(95) / 1e6).toFixed(2),
          p99Ms: +(this.loopHistogram.percentile(99) / 1e6).toFixed(2),
          maxMs: +(this.loopHistogram.max / 1e6).toFixed(2)
        }
      : null;
    return {
      uptimeSec: +((Date.now() - this.startedAt) / 1000).toFixed(2),
      activeRequests: this.activeRequests,
      peakActiveRequests: this.peakActiveRequests,
      statusCounts: this.statusCounts,
      eventLoopDelay: loopDelay,
      memoryMb: {
        rss: +(mem.rss / 1048576).toFixed(1),
        heapUsed: +(mem.heapUsed / 1048576).toFixed(1),
        heapTotal: +(mem.heapTotal / 1048576).toFixed(1)
      },
      pools,
      poolSamplePeak: this.poolSamplePeak,
      phases: Object.fromEntries(Object.entries(this.phases).map(([k, v]) => [k, summarize(v)])),
      commReadQueuePeak: this.commQueuePeak,
      commReadErrors: this.commErrors,
      isolation: getPerfIsolationStats(),
      routes: routesOut
    };
  }
}

export const perfCollector = new PerfCollector();

function sanitizeRouteLabel(req) {
  const fromRoute = req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : '';
  const orig = String(req.originalUrl || req.path || '/').split('?')[0];
  const raw = fromRoute && (!req.baseUrl && orig.startsWith('/api/') && !orig.startsWith(fromRoute))
    ? orig
    : (fromRoute || orig);
  return raw.replace(/\/\d{1,12}(?=\/|$)/g, '/:id').slice(0, 120);
}

export function createPerfInstrumentationMiddleware({ pool, clinicalPool } = {}) {
  if (!isPerfInstrumentationEnabled()) {
    return (_req, _res, next) => next();
  }
  perfCollector.init();

  return function perfInstrumentation(req, res, next) {
    const start = performance.now();
    perfCollector.activeRequests += 1;
    if (perfCollector.activeRequests > perfCollector.peakActiveRequests) {
      perfCollector.peakActiveRequests = perfCollector.activeRequests;
    }
    perfCollector.samplePools(pool, clinicalPool);

    req.__perfTiming = {
      start,
      secEvReceivedMs: 0,
      secEvAuthMs: 0,
      authMs: 0
    };

    const originalEnd = res.end;
    res.end = function perfWrappedEnd(...args) {
      if (!res.headersSent) {
        const total = performance.now() - start;
        const t = req.__perfTiming;
        const parts = [`total;dur=${total.toFixed(1)}`];
        if (t.secEvReceivedMs > 0) parts.push(`secev_in;dur=${t.secEvReceivedMs.toFixed(1)}`);
        if (t.authMs > 0) parts.push(`auth;dur=${t.authMs.toFixed(1)}`);
        if (t.secEvAuthMs > 0) parts.push(`secev_auth;dur=${t.secEvAuthMs.toFixed(1)}`);
        try { res.setHeader('Server-Timing', parts.join(', ')); } catch {}
      }
      return originalEnd.apply(this, args);
    };

    res.once('finish', () => {
      perfCollector.samplePools(pool, clinicalPool);
      perfCollector.activeRequests = Math.max(0, perfCollector.activeRequests - 1);
      const total = performance.now() - start;
      perfCollector.recordRoute(req.method, sanitizeRouteLabel(req), res.statusCode, total);
    });

    next();
  };
}
