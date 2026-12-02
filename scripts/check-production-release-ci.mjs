import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const suites = JSON.parse(readFileSync(new URL('../.github/ci/validation-suites.json', import.meta.url)));
const allSuites = Object.keys(suites);
const validationWorkflow = 'repository-validation.yml';
const requiredGate = 'Required validation';

const sharedPaths = [
  'database/**', 'shared/**', '.github/**', '**/package.json', '**/package-lock.json',
  '.dockerignore', 'Dockerfile', 'backend/Dockerfile', 'frontend/Dockerfile',
  'backend/src/config/**', 'backend/src/middleware/**', 'backend/src/utils/**',
  'backend/src/server.js', 'backend/src/**/auth*', 'backend/src/**/authorization*',
  'backend/src/models/User.model.js', 'backend/src/models/OrganizationAffiliation.model.js',
  'frontend/src/{router,stores,utils,layouts,services,composables}/**',
  'frontend/src/components/{common,shared,ui}/**', 'frontend/src/{App.vue,main.js}',
  'frontend/{vite.config.*,vitest.config.*}', 'scripts/*', 'services/**'
];

const isolatedHiring = [
  'backend/src/{controllers,models,routes,services}/**/*[Hh]ir*',
  'backend/src/{services,routes}/**/hire.*', 'backend/src/**/jobInterview*',
  'frontend/src/components/hiring/**', 'frontend/src/views/admin/{CareersView,InterviewHubView}.vue'
];

const matches = (file, patterns) => patterns.some(pattern => posix.matchesGlob(file, pattern));

export function selectSuites(files, full = false) {
  if (full || files.some(file => matches(file, sharedPaths))) return allSuites;
  const selected = new Set();
  for (const file of files) {
    for (const [suite, paths] of Object.entries(suites)) {
      if (matches(file, paths)) selected.add(suite);
    }
    if (/^(backend|frontend)\//.test(file) && !matches(file, isolatedHiring)) {
      // Keep cross-feature coverage on application files outside reviewed boundaries.
      if (!matches(file, [...suites['communications-read-regressions'], ...suites['scheduling-regressions']])) {
        selected.add('scheduling-regressions');
        selected.add('communications-read-regressions');
      }
    }
  }
  if (selected.has('clinical-work-archives')) selected.add('release-recovery-regressions');
  return allSuites.filter(suite => selected.has(suite));
}

export function failedDependencies(results, selected) {
  if (results.plan?.result !== 'success') return ['plan'];
  return selected.filter(suite => results[suite]?.result !== 'success');
}

export function isReleaseEvidence(run, sha, repository) {
  return run.head_sha === sha
    && run.head_repository?.full_name === repository
    && run.head_branch !== 'main'
    && ['push', 'workflow_dispatch'].includes(run.event)
    && run.display_title === `Full release validation ${sha}`
    && run.status === 'completed'
    && run.conclusion === 'success';
}

export async function requireReleaseEvidence(github, context, core) {
  const { owner, repo } = context.repo;
  const sha = context.sha;
  const { data: { workflow_runs: runs } } = await github.rest.actions.listWorkflowRuns({
    owner, repo, workflow_id: validationWorkflow, head_sha: sha, status: 'success', per_page: 100
  });
  for (const run of runs.filter(candidate => isReleaseEvidence(candidate, sha, `${owner}/${repo}`))) {
    const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
      owner, repo, run_id: run.id, filter: 'latest', per_page: 100
    });
    const gate = jobs.find(job => job.name === requiredGate && job.conclusion === 'success' && job.head_sha === sha);
    if (!gate) continue;
    core.info(`Required validation passed for ${sha}: ${gate.html_url}`);
    return;
  }
  throw new Error(`Full release validation must pass on the exact candidate ${sha}. Run Repository validation on its candidate branch before promotion.`);
}

function failureCategory(job, step) {
  if (job.conclusion === 'cancelled') return ['canceled', 'Use a completed run for the active commit.'];
  if (job.conclusion === 'timed_out') return ['timed out', 'Check the timed-out step and its dependency health.'];
  if (!step || /checkout|set up|install|initializ|download/i.test(step.name)) {
    return ['setup or provisioning', 'Fix provisioning or retry a confirmed transient failure.'];
  }
  return ['assertion, fixture, or runtime failure', 'Investigate the failing check and repair the cause before revalidating.'];
}

export async function reportValidation(github, context, core, resultsJson, selectedJson, mainBase) {
  const selected = JSON.parse(selectedJson || '[]');
  const failed = failedDependencies(JSON.parse(resultsJson), selected);
  if (mainBase && !failed.length) {
    const { data: { commit } } = await github.rest.repos.getBranch({ ...context.repo, branch: 'main' });
    if (commit.sha !== mainBase) {
      core.setFailed(`Main advanced from ${mainBase} to ${commit.sha}. Validate a new combined candidate.`);
    }
  }
  core.summary.addHeading(`Validation for ${context.sha}`, 2)
    .addRaw(`Suites selected: ${selected.length ? selected.join(', ') : 'none'}`, true);
  if (mainBase) core.summary.addRaw(`Main at candidate validation: ${mainBase}`, true);
  if (failed.length) {
    core.setFailed(`Required checks failed: ${failed.join(', ')}`);
    try {
      const jobs = await github.paginate(github.rest.actions.listJobsForWorkflowRunAttempt, {
        ...context.repo, run_id: context.runId, attempt_number: Number(process.env.GITHUB_RUN_ATTEMPT), per_page: 100
      });
      for (const job of jobs.filter(job => ['failure', 'cancelled', 'timed_out'].includes(job.conclusion))) {
        const step = job.steps?.find(step => step.conclusion === 'failure');
        const [category, next] = failureCategory(job, step);
        core.summary.addLink(`${job.name} — ${step?.name || job.conclusion}`, job.html_url)
          .addRaw(` (${category}). ${next}`, true);
        if (job.conclusion === 'failure') {
          try {
            const { data: annotations } = await github.rest.checks.listAnnotations({
              ...context.repo, check_run_id: job.id, per_page: 15
            });
            for (const annotation of annotations.filter(item => item.annotation_level === 'failure').slice(0, 3)) {
              const detail = annotation.message.split('\n')[0].slice(0, 400);
              core.summary.addRaw(`<pre>${detail.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}</pre>`, true);
            }
          } catch (error) {
            core.info(`Annotations unavailable for job ${job.id} (HTTP ${error.status || 'unknown'}).`);
          }
        }
      }
    } catch (error) {
      core.warning(`Job details unavailable (HTTP ${error.status || 'unknown'}). See the run's failed jobs.`);
    }
  }
  await core.summary.write();
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
}

function plan() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const { GITHUB_EVENT_NAME: eventName, GITHUB_REF: ref, GITHUB_SHA: sha } = process.env;
  const mainPush = eventName === 'push' && ref === 'refs/heads/main';
  const full = eventName === 'workflow_dispatch' || eventName === 'merge_group' || (eventName === 'push' && !mainPush);
  if (git('rev-parse', 'HEAD') !== sha) throw new Error('Unexpected validation checkout');
  let mainBase = '';
  if (full) {
    git('fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
    mainBase = git('rev-parse', 'refs/remotes/origin/main');
    git('merge-base', '--is-ancestor', mainBase, sha);
    if (mainBase === sha) throw new Error('Validate a combined candidate branch before promoting it to main.');
  }
  const before = event.pull_request?.base.sha || event.before;
  const forceAll = !before || /^0+$/.test(before);
  const files = full || forceAll ? [] : git('diff', '--name-only', '--no-renames', '-z', before, sha).split('\0').filter(Boolean);
  const selected = selectSuites(files, full || forceAll);
  const release = selected.length > 0;
  appendFileSync(process.env.GITHUB_OUTPUT, `suites=${JSON.stringify(mainPush ? [] : selected)}\nfull=${full}\nmain_base=${mainBase}\nrelease=${release}\n`);
  console.log(JSON.stringify({ sha, full, release, files: files.length, suites: selected }));
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === 'plan') plan();
