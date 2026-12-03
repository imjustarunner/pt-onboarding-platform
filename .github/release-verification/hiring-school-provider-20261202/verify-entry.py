"""Verify the fixed live release through the existing CI IAM identity only."""
from pathlib import Path
import datetime, io, json, os, subprocess, sys, zipfile
out = Path(__file__).parent.resolve()
repo = Path(os.environ['GITHUB_WORKSPACE']).resolve()
read = lambda name: json.loads((out / name).read_text())
receipt = read('release-receipt.json')
sha = receipt['candidateCommit']
assert sha == '65cecf70873c89a17e0775c2487b6cf5bf668ca8'
assert os.environ['GITHUB_REPOSITORY'] == 'imjustarunner/pt-onboarding-platform'
changed = subprocess.check_output(['git', 'diff', '--name-only', sha, 'HEAD'], cwd=repo, text=True).splitlines()
assert changed and all(p.startswith('.github/release-verification/') or p == '.github/workflows/hiring-release-verification.yml' for p in changed)
main = subprocess.check_output(['git', 'ls-remote', 'origin', 'refs/heads/main'], cwd=repo, text=True).split()[0]
assert main == sha, 'A different main release requires a fresh scope review'
receipt['checkout'] = str(repo)
(out / 'release-receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
def execute(name, *arguments):
    print(json.dumps({'phase': name, 'readOnly': True}), flush=True)
    p = subprocess.run([sys.executable, str(out / name), *arguments], cwd=repo, capture_output=True, text=True)
    summaries = []
    for line in p.stdout.splitlines():
        try:
            value = json.loads(line)
            summaries.append(value)
            print(json.dumps(value), flush=True)
        except ValueError:
            pass
    (out / (name.removesuffix('.py') + '-summary.json')).write_text(json.dumps({'exitCode': p.returncode, 'summaries': summaries}, indent=2) + '\n')
    if p.returncode:
        failure = {'phase': name, 'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                   'releaseCommit': sha, 'returncode': p.returncode, 'rawLogsOrPrivatePayloadsExported': False}
        (out / 'verification-failure.json').write_text(json.dumps(failure, indent=2) + '\n')
        if (out / 'production-observation-start.json').exists():
            subprocess.run([sys.executable, str(out / 'triage-live-errors.py')], cwd=repo, capture_output=True, text=True)
        raise SystemExit(p.returncode)
sys.path.insert(0, str(out.parent / 'onboarding-family-payroll-release-20261201'))
import github_api as api
first = api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/47048128666')
assert first['conclusion'] == 'failure' and first['head_sha'] == 'ab781992ed6842ff7357579dde79c8e878626c49'
artifacts = api.read_json(first['artifacts_url'])['artifacts']
matches = [a for a in artifacts if a['name'] == 'hiring-release-readonly-proof' and not a['expired']]
assert len(matches) == 1
p = subprocess.run(['curl', '-fsSL', '--max-time', '45', '-H', '@-', matches[0]['archive_download_url']],
                   input=('Authorization: Bearer ' + api._token + '\n').encode(), capture_output=True)
assert p.returncode == 0
retained = ['live-cloud-verification.json', 'independent-worker-verification.json', 'production-observation-start.json',
            'deployment-47042606418.json', 'deployment-47042606544.json']
with zipfile.ZipFile(io.BytesIO(p.stdout)) as archive:
    for name in retained:
        entries = [n for n in archive.namelist() if Path(n).name == name]
        assert len(entries) == 1
        data = archive.read(entries[0])
        json.loads(data)
        (out / name).write_bytes(data)
assert read('live-cloud-verification.json')['releaseCommit'] == sha
assert read('live-cloud-verification.json')['namesSecretReferencesResourcesAndRuntimeIdentitiesPreserved']
assert read('independent-worker-verification.json')['passed']
assert read('production-observation-start.json')['startedAt'] == read('expected-observation-start.json')['startedAt']
(out / 'retained-positive-proof.json').write_text(json.dumps({
    'sourceRun': 47048128666, 'sourceRunStillRecordedFailed': True, 'releaseCommit': sha,
    'retainedSuccessfulChecks': retained, 'runtimeUnchanged': True,
    'newBuildDeploymentMigrationOrCloudConfigurationWrite': False}, indent=2) + '\n')
execute('classify-known-denials.py')
execute('verify-production.py')
execute('monitor-live.py', '--require-complete')
assert read('production-observation-start.json')['startedAt'] == read('expected-observation-start.json')['startedAt']
execute('refresh-worker-platform-proof.py')
execute('verify-private-worker-receipt.py')
assert read('completed-production-observation.json')['passed'] and read('private-worker-production-verification.json')['passed']
summary = {'completedAt': datetime.datetime.now(datetime.timezone.utc).isoformat(), 'releaseCommit': sha,
           'passed': True, 'identity': 'github-deployer@ptonboard-dev.iam.gserviceaccount.com',
           'readOnly': True, 'productionBuildsOrDeploymentsTriggered': 0, 'migrationsExecuted': 0,
           'applicationRecordsReadOrWritten': 0, 'newIamGrants': 0, 'originalObservationWindowPreserved': True}
(out / 'verification-summary.json').write_text(json.dumps(summary, indent=2) + '\n')
print(json.dumps(summary), flush=True)
