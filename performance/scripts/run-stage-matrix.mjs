#!/usr/bin/env node
/**
 * Progressive Stage Matrix Runner (1 -> 3 -> 5 -> 10 -> 25 -> 50 VUs).
 * - Resets backend perf metrics before each stage
 * - Runs k6 with JSON summary export
 * - Captures /api/perf/metrics telemetry after each stage
 * - Optionally invokes gcp-cost-guard.mjs when target is remote Cloud Run
 * - Stops progression cleanly if error rate or latency safety threshold trips
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PERF_ROOT = path.resolve(__dirname, '..');

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = {
    scenario: 'progressive-mixed.js',
    targetUrl: process.env.PERF_TARGET_URL || 'http://127.0.0.1:38080',
    stages: [1, 3, 5, 10, 25, 50],
    duration: '25s',
    label: 'baseline',
    gcpCostGuard: false
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--scenario' && args[i + 1]) opts.scenario = args[++i];
    else if (a === '--target' && args[i + 1]) opts.targetUrl = args[++i];
    else if (a === '--stages' && args[i + 1]) opts.stages = args[++i].split(',').map((n) => Number(n.trim())).filter(Boolean);
    else if (a === '--duration' && args[i + 1]) opts.duration = args[++i];
    else if (a === '--label' && args[i + 1]) opts.label = args[++i];
    else if (a === '--gcp-cost-guard') opts.gcpCostGuard = true;
  }
  return opts;
}

async function fetchJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return body;
}

function fmtMs(v) {
  return Number.isFinite(v) ? `${v.toFixed(1)}ms` : 'n/a';
}

async function keepSessionsActive(targetUrl, sessionsFile) {
  let raw;
  try {
    raw = JSON.parse(await fs.readFile(sessionsFile, 'utf8'));
  } catch { return; }
  const sessions = raw.sessions || [];
  for (let i = 0; i < sessions.length; i += 10) {
    const batch = sessions.slice(i, i + 10);
    await Promise.allSettled(batch.map((s) =>
      fetch(`${targetUrl}/api/auth/session-activity`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${s.token}`
        },
        body: JSON.stringify({ action: 'activity' })
      })
    ));
  }
}

async function main() {
  const opts = parseArgs();
  const budgets = JSON.parse(await fs.readFile(path.join(PERF_ROOT, 'config/budgets.json'), 'utf8'));
  const maxErrPct = budgets.loadStages?.abortConditions?.maxErrorRatePct ?? 5.0;
  const maxP95Ms = budgets.loadStages?.abortConditions?.maxP95Ms ?? 10000;

  const targetUrl = opts.targetUrl.replace(/\/$/, '');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outDir = path.join(PERF_ROOT, 'results', `${opts.label}-${stamp}`);
  await fs.mkdir(outDir, { recursive: true });

  const scriptPath = path.join(PERF_ROOT, 'k6', opts.scenario);
  const sessionsFile = process.env.PERF_SESSIONS_FILE || '/tmp/perf-bench-sessions.json';

  console.log(`[stage-matrix] label=${opts.label} scenario=${opts.scenario} target=${targetUrl} stages=${opts.stages.join(',')} duration=${opts.duration}`);

  const stageResults = [];
  let abortedReason = null;

  for (const vus of opts.stages) {
    if (opts.gcpCostGuard) {
      try {
        await execFileAsync('node', [path.join(PERF_ROOT, 'scripts/gcp-cost-guard.mjs'), 'check-live']);
      } catch (err) {
        abortedReason = `GCP cost/TTL guard triggered before ${vus} VUs: ${err.stdout || err.message}`;
        console.error(`[stage-matrix] STOP: ${abortedReason}`);
        break;
      }
    }

    await keepSessionsActive(targetUrl, sessionsFile);
    await fetchJson(`${targetUrl}/api/perf/reset`, { method: 'POST' });
    const k6SummaryPath = path.join(outDir, `k6-vu${vus}.json`);

    let k6ExitCode = 0;
    try {
      await execFileAsync(
        'k6',
        ['run', '--quiet', '--summary-export', k6SummaryPath, scriptPath],
        {
          env: {
            ...process.env,
            PERF_TARGET_URL: targetUrl,
            PERF_SESSIONS_FILE: sessionsFile,
            PERF_VUS: String(vus),
            PERF_DURATION: opts.duration
          },
          maxBuffer: 10 * 1024 * 1024
        }
      );
    } catch (err) {
      k6ExitCode = err.code || 1;
    }

    const k6Raw = JSON.parse(await fs.readFile(k6SummaryPath, 'utf8'));
    const serverMetrics = await fetchJson(`${targetUrl}/api/perf/metrics`);

    const dur = k6Raw.metrics?.http_req_duration || {};
    const reqs = k6Raw.metrics?.http_reqs || {};
    const failed = k6Raw.metrics?.http_req_failed || {};
    const errRatePct = +(Number(failed.value || 0) * 100).toFixed(2);
    const p50Ms = +(Number(dur.med || 0)).toFixed(2);
    const p95Ms = +(Number(dur['p(95)'] || 0)).toFixed(2);
    const p99Ms = +(Number(dur['p(99)'] || dur.max || 0)).toFixed(2);
    const rps = +(Number(reqs.rate || 0)).toFixed(2);

    const record = {
      vus,
      k6ExitCode,
      totalRequests: Number(reqs.count || 0),
      rps,
      errorRatePct: errRatePct,
      latencyMs: { p50: p50Ms, p95: p95Ms, p99: p99Ms, max: +(Number(dur.max || 0)).toFixed(2) },
      serverMetrics
    };
    stageResults.push(record);

    console.log(
      `[stage ${vus} VUs] reqs=${record.totalRequests} rps=${rps} err=${errRatePct}% p50=${fmtMs(p50Ms)} p95=${fmtMs(p95Ms)} ` +
      `secEvInP95=${fmtMs(serverMetrics.phases?.securityEvidenceReceivedMs?.p95)} ` +
      `authP95=${fmtMs(serverMetrics.phases?.authMiddlewareMs?.p95)} ` +
      `commSqlP95=${fmtMs(serverMetrics.phases?.commReadSqlMs?.p95)} ` +
      `poolPeakMain=${serverMetrics.poolSamplePeak?.mainActive}/${serverMetrics.poolSamplePeak?.mainQueued}`
    );

    if (errRatePct > maxErrPct || p95Ms > maxP95Ms) {
      abortedReason = `Safety threshold exceeded at ${vus} VUs (err=${errRatePct}%, p95=${p95Ms}ms)`;
      console.warn(`[stage-matrix] STOP: ${abortedReason}`);
      break;
    }
  }

  const report = {
    label: opts.label,
    scenario: opts.scenario,
    targetUrl,
    durationPerStage: opts.duration,
    abortedReason,
    completedStages: stageResults.map((s) => s.vus),
    stages: stageResults
  };

  await fs.writeFile(path.join(outDir, 'stage-matrix.json'), JSON.stringify(report, null, 2));

  const mdLines = [
    `# Stage Matrix: ${opts.label} (${opts.scenario})`,
    ``,
    `- Target: \`${targetUrl}\``,
    `- Stage Duration: \`${opts.duration}\``,
    `- Aborted Early: ${abortedReason || 'No (all stages passed)'}`,
    ``,
    `| VUs | Requests | RPS | Err % | p50 (ms) | p95 (ms) | max (ms) | Auth p95 | SecEv In p95 | Comm SQL p95 | Pool Peak (act/q) |`,
    `|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|`
  ];
  for (const s of stageResults) {
    const ph = s.serverMetrics.phases || {};
    const pk = s.serverMetrics.poolSamplePeak || {};
    mdLines.push(
      `| ${s.vus} | ${s.totalRequests} | ${s.rps} | ${s.errorRatePct}% | ${s.latencyMs.p50} | ${s.latencyMs.p95} | ${s.latencyMs.max} | ` +
      `${ph.authMiddlewareMs?.p95 ?? 0} | ${ph.securityEvidenceReceivedMs?.p95 ?? 0} | ${ph.commReadSqlMs?.p95 ?? 0} | ${pk.mainActive ?? 0}/${pk.mainQueued ?? 0} |`
    );
  }
  await fs.writeFile(path.join(outDir, 'stage-matrix.md'), mdLines.join('\n') + '\n');
  console.log(`[stage-matrix] Saved results to ${outDir}`);
}

main().catch((err) => {
  console.error('[stage-matrix] FATAL:', err);
  process.exit(1);
});
