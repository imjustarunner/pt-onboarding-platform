#!/usr/bin/env node
/**
 * Cost estimator, preflight guardrail, and live spend tracker for temporary
 * Option A GCP performance testing (hard limit: $50.00 total campaign spend).
 *
 * Commands:
 *   node performance/scripts/gcp-cost-guard.mjs estimate --hours 8 --disk-gb 147 --backend-instances 1 --build-mins 25
 *   node performance/scripts/gcp-cost-guard.mjs check-live --state-file /tmp/perf-gcp-state.json
 *   node performance/scripts/gcp-cost-guard.mjs record-start --state-file /tmp/perf-gcp-state.json
 *   node performance/scripts/gcp-cost-guard.mjs record-stop --state-file /tmp/perf-gcp-state.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUDGET_PATH = path.resolve(__dirname, '../config/budgets.json');
const budgets = JSON.parse(fs.readFileSync(BUDGET_PATH, 'utf8'));

function arg(name, fallback = null) {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] !== undefined) return process.argv[idx + 1];
  return fallback;
}

function calculateCost({
  hours = 8,
  diskGb = 147,
  backendInstances = 1,
  backendVcpu = 1,
  backendGib = 4,
  frontendInstances = 0.2,
  buildMins = 25,
  requestsMillions = 0.5,
  imageGb = 3,
  loggingGb = 2
} = {}) {
  const r = budgets.rates;
  const sqlCompute = hours * r.cloudSql_db_custom_2_8192_perHour;
  const sqlDisk = hours * diskGb * r.cloudSql_pd_ssd_perGbHour;
  const sqlIp = hours * r.cloudSql_publicIp_perHour;
  const runBackend = hours * backendInstances * (backendVcpu * r.cloudRun_vcpu_perHour + backendGib * r.cloudRun_gib_perHour);
  const runFrontend = hours * frontendInstances * (1 * r.cloudRun_vcpu_perHour + 0.25 * r.cloudRun_gib_perHour);
  const runReqs = requestsMillions * r.cloudRun_requests_perMillion;
  const build = Math.max(0, buildMins) * r.cloudBuild_perMinOverFreeTier;
  const registry = (imageGb * r.artifactRegistry_perGbMonth) * (hours / 730);
  const logging = loggingGb * r.cloudLogging_perGbOver50;
  const total = sqlCompute + sqlDisk + sqlIp + runBackend + runFrontend + runReqs + build + registry + logging;
  return {
    hours,
    diskGb,
    breakdownUsd: {
      sqlCompute: +sqlCompute.toFixed(4),
      sqlDisk: +sqlDisk.toFixed(4),
      sqlIp: +sqlIp.toFixed(4),
      runBackend: +runBackend.toFixed(4),
      runFrontend: +runFrontend.toFixed(4),
      runRequests: +runReqs.toFixed(4),
      cloudBuildWorstCase: +build.toFixed(4),
      artifactRegistry: +registry.toFixed(4),
      cloudLoggingWorstCase: +logging.toFixed(4)
    },
    totalUsd: +total.toFixed(4),
    hardLimitUsd: budgets.hardLimitUsd,
    autoStopThresholdUsd: budgets.autoStopThresholdUsd,
    withinBudget: total <= budgets.autoStopThresholdUsd
  };
}

function queryLivePerfResources(project = 'ptonboard-dev', region = 'us-west3') {
  const env = { ...process.env, CLOUDSDK_CORE_DISABLE_PROMPTS: '1' };
  const sqlRaw = execFileSync(
    'gcloud',
    ['sql', 'instances', 'list', `--project=${project}`, '--filter=name~^perf-', '--format=json'],
    { env, encoding: 'utf8' }
  );
  const runRaw = execFileSync(
    'gcloud',
    ['run', 'services', 'list', `--project=${project}`, `--region=${region}`, '--filter=metadata.name~^perf-', '--format=json'],
    { env, encoding: 'utf8' }
  );
  const sql = JSON.parse(sqlRaw || '[]');
  const run = JSON.parse(runRaw || '[]');
  return { sql, run };
}

const cmd = process.argv[2] || 'estimate';
const stateFile = arg('state-file', '/tmp/perf-gcp-campaign-state.json');

if (cmd === 'estimate') {
  const est = calculateCost({
    hours: Number(arg('hours', '8')),
    diskGb: Number(arg('disk-gb', '147')),
    backendInstances: Number(arg('backend-instances', '1.5')),
    backendVcpu: Number(arg('backend-vcpu', '1')),
    backendGib: Number(arg('backend-gib', '4')),
    buildMins: Number(arg('build-mins', '30'))
  });
  console.log(JSON.stringify(est, null, 2));
  if (!est.withinBudget) {
    console.error(`ABORT: Projected spend $${est.totalUsd} exceeds auto-stop threshold $${est.autoStopThresholdUsd}`);
    process.exit(2);
  }
} else if (cmd === 'record-start') {
  const now = new Date().toISOString();
  const state = {
    startedAt: now,
    hardLimitUsd: budgets.hardLimitUsd,
    autoStopThresholdUsd: budgets.autoStopThresholdUsd,
    maxCampaignHours: Number(arg('max-hours', String(budgets.maxCampaignHours))),
    events: [{ at: now, type: 'campaign_started' }]
  };
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
  console.log(JSON.stringify(state, null, 2));
} else if (cmd === 'check-live') {
  const project = arg('project', 'ptonboard-dev');
  const region = arg('region', 'us-west3');
  const state = fs.existsSync(stateFile)
    ? JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    : { startedAt: new Date().toISOString(), maxCampaignHours: budgets.maxCampaignHours };
  const elapsedHours = Math.max(0.05, (Date.now() - Date.parse(state.startedAt)) / 3600000);
  const live = queryLivePerfResources(project, region);
  const sqlRunningCount = live.sql.filter((i) => i.state === 'RUNNABLE').length;
  const est = calculateCost({
    hours: elapsedHours,
    diskGb: live.sql.reduce((s, i) => s + Number(i.settings?.dataDiskSizeGb || 0), 0) || 0,
    backendInstances: live.run.length ? 2 : 0,
    buildMins: 30
  });
  const ttlExceeded = elapsedHours > Number(state.maxCampaignHours || budgets.maxCampaignHours);
  const overThreshold = est.totalUsd >= budgets.autoStopThresholdUsd || ttlExceeded;
  const out = {
    checkedAt: new Date().toISOString(),
    elapsedHours: +elapsedHours.toFixed(3),
    ttlExceeded,
    liveCounts: { sqlTotal: live.sql.length, sqlRunnable: sqlRunningCount, cloudRunServices: live.run.length },
    estimatedAccruedWorstCaseUsd: est.totalUsd,
    hardLimitUsd: budgets.hardLimitUsd,
    autoStopThresholdUsd: budgets.autoStopThresholdUsd,
    action: overThreshold ? 'ABORT_AND_TEARDOWN' : 'OK'
  };
  console.log(JSON.stringify(out, null, 2));
  if (overThreshold) process.exit(3);
} else if (cmd === 'record-stop') {
  const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
  const stoppedAt = new Date().toISOString();
  const elapsedHours = state.startedAt ? Math.max(0.01, (Date.now() - Date.parse(state.startedAt)) / 3600000) : 0;
  const est = calculateCost({ hours: elapsedHours, diskGb: Number(arg('disk-gb', '147')), buildMins: Number(arg('build-mins', '20')) });
  const finalState = { ...state, stoppedAt, elapsedHours: +elapsedHours.toFixed(3), finalEstimatedCost: est };
  fs.writeFileSync(stateFile, JSON.stringify(finalState, null, 2));
  console.log(JSON.stringify(finalState, null, 2));
} else {
  console.error(`Unknown command: ${cmd}`);
  process.exit(1);
}
