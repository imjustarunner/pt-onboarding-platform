import { describe, expect, it, vi } from 'vitest';
import {
  beginAuthPerfPhase,
  createRequestPerfMiddleware,
  getRequestPerfStore,
  runWithRequestPerf,
  wrapPoolForRequestPerf
} from '../requestPerf.js';

describe('requestPerf instrumentation', () => {
  it('tracks main, clinical, and auth SQL counts per request via AsyncLocalStorage', async () => {
    const mainPool = { execute: vi.fn(async () => [[], []]), query: vi.fn(async () => [[], []]) };
    const clinicalPool = { execute: vi.fn(async () => [[], []]), query: vi.fn(async () => [[], []]) };
    wrapPoolForRequestPerf(mainPool, { clinical: false });
    wrapPoolForRequestPerf(clinicalPool, { clinical: true });

    // Queries outside request context do not throw and are not tracked.
    await mainPool.execute('SELECT 1');
    expect(getRequestPerfStore()).toBeNull();

    let captured;
    await runWithRequestPerf({}, async () => {
      const endAuth = beginAuthPerfPhase();
      await mainPool.execute('SELECT * FROM users WHERE id = ?', [1]);
      await mainPool.query('SELECT * FROM agencies WHERE id = ?', [2]);
      endAuth();
      await mainPool.execute('SELECT * FROM clients WHERE agency_id = ?', [2]);
      await clinicalPool.execute('SELECT * FROM clinical_notes WHERE id = ?', [3]);
      captured = { ...getRequestPerfStore() };
    });

    expect(captured.sqlCount).toBe(3);
    expect(captured.authSqlCount).toBe(2);
    expect(captured.clinicalSqlCount).toBe(1);
    expect(captured.authMs).toBeGreaterThanOrEqual(0);
    expect(captured.sqlMs).toBeGreaterThanOrEqual(0);
    expect(captured.clinicalSqlMs).toBeGreaterThanOrEqual(0);
  });

  it('emits Server-Timing and SQL count headers when PERF_TIMING_HEADERS=1', async () => {
    const middleware = createRequestPerfMiddleware({ PERF_TIMING_HEADERS: '1', SLOW_REQUEST_LOG_MS: '0' });
    const headers = {};
    const req = { method: 'GET', originalUrl: '/api/clients/42?foo=bar' };
    const res = {
      headersSent: false,
      statusCode: 200,
      setHeader(k, v) { headers[k] = v; },
      writeHead(code) { this.statusCode = code; return this; },
      on() {}
    };

    const mainPool = { execute: vi.fn(async () => [[], []]) };
    wrapPoolForRequestPerf(mainPool, { clinical: false });

    await new Promise((resolve) => {
      middleware(req, res, async () => {
        const endAuth = beginAuthPerfPhase();
        await mainPool.execute('SELECT 1');
        endAuth();
        await mainPool.execute('SELECT 2');
        res.writeHead(200);
        resolve();
      });
    });

    expect(headers['X-Perf-Sql-Count']).toBe('2');
    expect(headers['X-Perf-Auth-Sql-Count']).toBe('1');
    expect(headers['Server-Timing']).toContain('auth;dur=');
    expect(headers['Server-Timing']).toContain('sql;dur=');
    expect(headers['Server-Timing']).toContain('total;dur=');
  });
});
