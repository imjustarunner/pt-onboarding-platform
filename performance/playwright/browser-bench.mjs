#!/usr/bin/env node
/**
 * Playwright Real-Browser Performance & Duplicate-Request Diagnostic Benchmark.
 * Uses isolated browser.newContext() per virtual user (zero shared cookies/storage).
 * Captures:
 *  - Login-to-dashboard latency
 *  - Dashboard cold-mount API fan-out, duplicate endpoint calls, 403/4xx/5xx errors
 *  - Messages Hub (/perf-practice-alpha/messages) cold & warm navigation latency,
 *    total API calls, duplicate calls, Plotline 403 calls, and JS/API transfer sizes.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('../../node_modules/playwright');

const FRONTEND_URL = (process.env.PERF_FRONTEND_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const SESSIONS_PATH = process.env.PERF_SESSIONS_FILE || '/tmp/perf-bench-sessions.json';
const PASSWORD = process.env.PERF_SYNTHETIC_PASSWORD || 'PerfBench!2026';
const CONCURRENCY = Math.max(1, Number(process.env.PERF_BROWSER_VUS || 3));
const ORG_SLUG = process.env.PERF_ORG_SLUG || 'perf-practice-alpha';
const OUT_PATH = process.env.PERF_BROWSER_OUT || '/tmp/perf-browser-bench.json';

function summarizeNumbers(arr) {
  if (!arr.length) return { count: 0, p50: 0, p95: 0, max: 0, avg: 0 };
  const s = [...arr].sort((a, b) => a - b);
  const pct = (q) => s[Math.min(s.length - 1, Math.floor(s.length * q))];
  return {
    count: s.length,
    p50: +pct(0.5).toFixed(1),
    p95: +pct(0.95).toFixed(1),
    max: +s[s.length - 1].toFixed(1),
    avg: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1)
  };
}

function analyzeApiTrace(events) {
  const byEndpoint = {};
  let totalApiRequests = 0;
  let totalErrors4xx = 0;
  let totalErrors5xx = 0;
  let plotline403Count = 0;
  let totalApiBytes = 0;

  for (const ev of events) {
    totalApiRequests += 1;
    totalApiBytes += Number(ev.bytes || 0);
    const key = `${ev.method} ${ev.pathname}`;
    byEndpoint[key] = (byEndpoint[key] || 0) + 1;
    if (ev.status >= 500) totalErrors5xx += 1;
    else if (ev.status >= 400) {
      totalErrors4xx += 1;
      if (ev.status === 403) plotline403Count += 1;
    }
  }
  const duplicates = Object.entries(byEndpoint)
    .filter(([, count]) => count > 1)
    .sort((a, b) => b[1] - a[1])
    .map(([endpoint, count]) => ({ endpoint, count }));

  return {
    totalApiRequests,
    uniqueEndpoints: Object.keys(byEndpoint).length,
    duplicateCallCount: duplicates.reduce((acc, d) => acc + (d.count - 1), 0),
    duplicates,
    totalErrors4xx,
    totalErrors5xx,
    forbidden403Count: plotline403Count,
    totalApiKb: +(totalApiBytes / 1024).toFixed(1),
    endpointCounts: byEndpoint
  };
}

async function runSingleBrowserUser(browser, user, idx) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const phaseEvents = [];
  let activePhase = 'login';

  page.on('response', async (res) => {
    try {
      const url = new URL(res.url());
      if (!url.pathname.startsWith('/api/')) return;
      const lenHeader = res.headers()['content-length'];
      let bytes = lenHeader ? Number(lenHeader) : 0;
      if (!bytes && res.status() !== 204) {
        try {
          const buf = await res.body();
          bytes = buf.length;
        } catch {}
      }
      phaseEvents.push({
        phase: activePhase,
        method: res.request().method(),
        pathname: url.pathname,
        search: url.search,
        status: res.status(),
        bytes,
        ts: Date.now()
      });
    } catch {}
  });

  try {
    // 1. Login -> Dashboard
    activePhase = 'login_dashboard';
    const tLogin0 = Date.now();
    await page.goto(`${FRONTEND_URL}/${ORG_SLUG}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('#username').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('#username').fill(user.email);
    await page.locator('#username').press('Enter');
    await page.locator('#password').waitFor({ state: 'visible', timeout: 20000 });
    await page.locator('#password').fill(PASSWORD);
    await page.locator('#password').press('Enter');

    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {});
    // Brief settle for post-mount async watchers
    await page.waitForTimeout(1200);
    const loginToDashboardMs = Date.now() - tLogin0;

    // 2. Navigate cold to Messages Hub (/messages)
    activePhase = 'messages_cold';
    const tMsgCold0 = Date.now();
    await page.goto(`${FRONTEND_URL}/${ORG_SLUG}/messages`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const messagesColdMs = Date.now() - tMsgCold0;

    // 3. Warm reload / re-entry of Messages Hub
    activePhase = 'messages_warm';
    const tMsgWarm0 = Date.now();
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const messagesWarmMs = Date.now() - tMsgWarm0;

    return {
      userIndex: idx,
      role: user.role,
      ok: true,
      loginToDashboardMs,
      messagesColdMs,
      messagesWarmMs,
      loginDashboardTrace: analyzeApiTrace(phaseEvents.filter((e) => e.phase === 'login_dashboard')),
      messagesColdTrace: analyzeApiTrace(phaseEvents.filter((e) => e.phase === 'messages_cold')),
      messagesWarmTrace: analyzeApiTrace(phaseEvents.filter((e) => e.phase === 'messages_warm'))
    };
  } catch (err) {
    return {
      userIndex: idx,
      role: user.role,
      ok: false,
      error: String(err?.message || err),
      eventsCaptured: phaseEvents.length
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const sessionsDoc = JSON.parse(await fs.readFile(SESSIONS_PATH, 'utf8'));
  const pool = (sessionsDoc.sessions || []).filter((s) => ['admin', 'supervisor', 'provider', 'super_admin'].includes(s.role));
  if (!pool.length) throw new Error('No eligible synthetic sessions found');

  const selectedUsers = [];
  for (let i = 0; i < CONCURRENCY; i++) {
    selectedUsers.push(pool[i % pool.length]);
  }

  const chromeExec = process.env.PERF_CHROME_PATH
    || ((await fs.stat('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome').then(() => true).catch(() => false))
      ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
      : undefined);
  const browser = await chromium.launch({
    headless: true,
    ...(chromeExec ? { executablePath: chromeExec } : {})
  });
  try {
    const started = Date.now();
    const results = await Promise.all(
      selectedUsers.map((user, idx) => runSingleBrowserUser(browser, user, idx))
    );
    const okRuns = results.filter((r) => r.ok);
    const summary = {
      ranAt: new Date().toISOString(),
      frontendUrl: FRONTEND_URL,
      orgSlug: ORG_SLUG,
      concurrency: CONCURRENCY,
      elapsedMs: Date.now() - started,
      passedUsers: okRuns.length,
      failedUsers: results.length - okRuns.length,
      loginToDashboardMs: summarizeNumbers(okRuns.map((r) => r.loginToDashboardMs)),
      messagesColdMs: summarizeNumbers(okRuns.map((r) => r.messagesColdMs)),
      messagesWarmMs: summarizeNumbers(okRuns.map((r) => r.messagesWarmMs)),
      avgLoginDashboardApiCalls: okRuns.length ? +(okRuns.reduce((a, r) => a + r.loginDashboardTrace.totalApiRequests, 0) / okRuns.length).toFixed(1) : 0,
      avgMessagesColdApiCalls: okRuns.length ? +(okRuns.reduce((a, r) => a + r.messagesColdTrace.totalApiRequests, 0) / okRuns.length).toFixed(1) : 0,
      avgMessagesWarmApiCalls: okRuns.length ? +(okRuns.reduce((a, r) => a + r.messagesWarmTrace.totalApiRequests, 0) / okRuns.length).toFixed(1) : 0,
      avgDuplicateCallsPerSession: okRuns.length
        ? +(okRuns.reduce((a, r) => a + r.loginDashboardTrace.duplicateCallCount + r.messagesColdTrace.duplicateCallCount, 0) / okRuns.length).toFixed(1)
        : 0,
      total403Count: okRuns.reduce((a, r) => a + r.loginDashboardTrace.forbidden403Count + r.messagesColdTrace.forbidden403Count + r.messagesWarmTrace.forbidden403Count, 0),
      sampleUserTrace: okRuns[0] || results[0]
    };

    await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });
    await fs.writeFile(OUT_PATH, JSON.stringify({ summary, results }, null, 2));
    console.log(JSON.stringify(summary, null, 2));
    if (!okRuns.length) process.exit(1);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('[browser-bench] FATAL:', err);
  process.exit(1);
});
