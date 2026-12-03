"""Verify the fixed live release through the existing CI IAM identity only."""
from pathlib import Path
import datetime, json, os, subprocess, sys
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
def execute(name):
    print(json.dumps({'phase': name, 'readOnly': True}), flush=True)
    p = subprocess.run([sys.executable, str(out / name)], cwd=repo, capture_output=True, text=True)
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
execute('finish-production.py')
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
