import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { failedDependencies, isReleaseEvidence, requireReleaseEvidence, selectSuites } from './check-production-release-ci.mjs';

test('matches focused hiring, scheduling and communications changes', () => {
  const hiring = selectSuites(['backend/src/controllers/hiring.controller.js']);
  assert.ok(hiring.includes('job-interview-questions'));
  assert.ok(!hiring.includes('communications-read-regressions'));
  assert.ok(!hiring.includes('scheduling-regressions'));
  const scheduling = selectSuites(['backend/src/services/schoolSoftScheduleCalendar.service.js']);
  assert.ok(scheduling.includes('calendar-performance'));
  assert.ok(scheduling.includes('scheduling-regressions'));
  assert.ok(!scheduling.includes('communications-read-regressions'));
  const communications = selectSuites(['backend/src/services/messageInboxPolicy.js']);
  assert.ok(communications.includes('communications-read-regressions'));
  assert.ok(!communications.includes('scheduling-regressions'));
});

test('retains broad coverage for shared authorization, common UI and migration changes', () => {
  const all = selectSuites([], true);
  for (const file of [
    'backend/src/middleware/auth.middleware.js', 'backend/src/config/database.js',
    'frontend/src/components/common/EmptyState.vue', 'database/migrations/1900_example.sql'
  ]) {
    assert.deepEqual(selectSuites([file]), all);
  }
  assert.deepEqual(selectSuites(['docs/README.md']), []);
});

test('runs shared recovered checks whenever the clinical archive calls for them', () => {
  const selected = selectSuites(['backend/src/models/CommunicationConversation.model.js']);
  for (const suite of ['calendar-performance', 'clinical-work-archives', 'communications-read-regressions', 'release-recovery-regressions']) {
    assert.ok(selected.includes(suite), suite);
  }
});

test('fails the required gate on failed, canceled, unexpectedly skipped or missing selected jobs', () => {
  const plan = { result: 'success' };
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    assert.deepEqual(failedDependencies({ plan, mysql: { result } }, ['mysql']), ['mysql']);
  }
  assert.deepEqual(failedDependencies({ plan, mysql: { result: 'success' }, other: { result: 'skipped' } }, ['mysql']), []);
  assert.deepEqual(failedDependencies({ plan: { result: 'failure' } }, []), ['plan']);
});

const sha = '1'.repeat(40);
const repository = 'owner/repo';
const evidence = {
  id: 12, head_sha: sha, head_repository: { full_name: repository }, head_branch: 'codex/release-candidate',
  event: 'push', display_title: `Full release validation ${sha}`, status: 'completed', conclusion: 'success'
};

test('only an exact, successful full candidate run qualifies as release evidence', () => {
  assert.equal(isReleaseEvidence(evidence, sha, repository), true);
  for (const override of [
    { head_sha: '2'.repeat(40) }, { head_branch: 'main' }, { event: 'pull_request' },
    { conclusion: 'cancelled' }, { conclusion: 'failure' }, { display_title: 'Repository validation' },
    { head_repository: { full_name: 'fork/repo' } }
  ]) {
    assert.equal(isReleaseEvidence({ ...evidence, ...override }, sha, repository), false);
  }
});

test('deployments fail closed when the exact candidate lacks a successful required gate', async () => {
  const gate = { name: 'Required validation', conclusion: 'success', head_sha: sha, html_url: 'https://example.com/gate' };
  const context = { sha, repo: { owner: 'owner', repo: 'repo' } };
  const core = { info() {} };
  const github = (jobs, requestedSha = sha) => ({
    rest: { actions: {
      listWorkflowRuns: async ({ head_sha, workflow_id }) => {
        assert.equal(head_sha, requestedSha);
        assert.equal(workflow_id, 'repository-validation.yml');
        return { data: { workflow_runs: [evidence] } };
      },
      listJobsForWorkflowRun() {}
    } },
    paginate: async () => jobs
  });
  await requireReleaseEvidence(github([gate]), context, core);
  for (const jobs of [[], [{ ...gate, conclusion: 'failure' }], [{ ...gate, head_sha: '2'.repeat(40) }]]) {
    await assert.rejects(requireReleaseEvidence(github(jobs), context, core), /exact candidate/);
  }
  await assert.rejects(requireReleaseEvidence(github([gate], '3'.repeat(40)), { ...context, sha: '3'.repeat(40) }, core), /exact candidate/);
});

test('both deployments depend on release evidence before cloud jobs', () => {
  for (const service of ['frontend', 'backend']) {
    const workflow = readFileSync(new URL(`../.github/workflows/deploy-${service}.yml`, import.meta.url), 'utf8');
    assert.match(workflow, /verify-release-evidence:\n    uses: \.\/\.github\/workflows\/verify-release-evidence\.yml/);
    assert.match(workflow, /deploy:\n    needs: verify-release-evidence/);
  }
});
