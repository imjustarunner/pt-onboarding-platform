"""Resume read-only verification after the existing, automatic paired deployment."""
from pathlib import Path
import datetime, json, subprocess, sys, time

out = Path(__file__).parent
sys.path.insert(0, str(out.parent / 'onboarding-family-payroll-release-20261201'))
import github_api as api

read = lambda name: json.loads((out / name).read_text())
receipt = read('release-receipt.json')
sha = receipt['candidateCommit']
targets = read('deployment-targets.json')
assert targets['releaseCommit'] == sha

def write(name, data):
    (out / name).write_text(json.dumps(data, indent=2) + '\n')

def run_helper(name, *args):
    process = subprocess.run([sys.executable, str(out / name), *args], cwd=receipt['checkout'], capture_output=True, text=True)
    if process.returncode != 0:
        raw = process.stderr + process.stdout
        categories = [c for c in ['PERMISSION_DENIED','Permission denied','403','Reauthentication','Cloud log metadata unavailable','Memory metrics unavailable'] if c.lower() in raw.lower()]
        write('helper-failure.json', {'helper': name, 'returncode': process.returncode, 'categories': categories, 'rawOutputExported': False})
    assert process.returncode == 0, name + ' failed; inspect saved proof before proceeding'

print(json.dumps({'waitingForExactMainGates': True}), flush=True)
for _ in range(100):
    failure = out / 'main-ci-failure.json'
    assert not failure.exists(), 'Exact-main validation failure requires investigation'
    proof = out / 'main-ci-final-verification.json'
    if proof.exists():
        ci = read(proof.name)
        assert ci['passed'] and ci['releaseCommit'] == sha and ci['freshDirectFinalRunVerification']
        break
    time.sleep(30)
else:
    raise RuntimeError('Exact-main verification remains incomplete')

last = None
for _ in range(60):
    runs = {}
    for kind in ['backend', 'frontend']:
        run = api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/' + str(targets[kind + 'Run']))
        assert run['head_sha'] == sha and run['head_branch'] == 'main' and run['event'] == 'push'
        if run['status'] == 'completed':
            assert run['conclusion'] == 'success', kind + ' deployment did not succeed; preserve original failure'
        runs[kind] = run
    status = {kind: {'status': r['status'], 'conclusion': r['conclusion']} for kind, r in runs.items()}
    if status != last:
        print(json.dumps({'pairedDeployment': status}), flush=True)
        last = status
    if all(r['conclusion'] == 'success' for r in runs.values()):
        for kind, run in runs.items():
            jobs = api.read_json(run['jobs_url'] + '?per_page=100')['jobs']
            write('deployment-' + str(run['id']) + '.json', {'run': run, 'jobs': jobs})
        break
    time.sleep(30)
else:
    raise RuntimeError('Paired automatic deployment remains incomplete')

run_helper('verify-production.py')
run_helper('capture-live.py')
node = r"""import fs from 'node:fs';const out=process.argv[1],repo=process.argv[2];const read=n=>JSON.parse(fs.readFileSync(out+'/'+n));const r=read('release-receipt.json');const {scopedWorkerProblems}=await import(repo+'/scripts/check-scoped-termination-release.mjs');const run=read('deployment-'+read('deployment-targets.json').backendRun+'.json').run;const version=read('production-verification.json').results.backend;const problems=scopedWorkerProblems({candidate:r.candidateCommit,service:read('worker-service.json'),version,revisions:read('worker-revisions.json'),backendRun:run});if(problems.length)throw Error(problems.join('; '));fs.writeFileSync(out+'/independent-worker-verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),releaseCommit:r.candidateCommit,passed:true,backendRevision:version.revision,backendWorkflow:run.id,backendWorkflowSucceeded:true,allOldReadyWorkersRetired:true,minimumRetiredSeconds:60,applicationRecordsRead:false},null,2)+'\n');"""
subprocess.run(['node', '--input-type=module', '-e', node, str(out), Path(receipt['checkout']).as_uri()], check=True, capture_output=True, text=True)

frontend = read('deployment-' + str(targets['frontendRun']) + '.json')
backend = read('deployment-' + str(targets['backendRun']) + '.json')
steps = lambda d: [s for job in d['jobs'] for s in job['steps']]
promoted = [s for s in steps(frontend) if s['name'] == 'Deploy to Cloud Run']
assert len(promoted) == 1 and promoted[0]['conclusion'] == 'success'
health = [s for s in steps(backend) if 'candidate health' in s['name'].lower()]
start = {'releaseCommit': sha, 'startedAt': promoted[0]['completed_at'],
         'backendTrafficPromotionCheckpoint': health[0]['completed_at'] if len(health) == 1 else None,
         'basis': 'Successful automatic paired deployments, independent public/cloud/worker checks; fixed frontend promotion completion time. Earlier observations remain preserved.'}
existing = out / 'production-observation-start.json'
if existing.exists():
    assert read(existing.name) == start, 'Observation start is immutable'
else:
    write(existing.name, start)
print(json.dumps({'publicCloudAndWorkersVerified': True, 'observationStartedAt': start['startedAt']}), flush=True)

for _ in range(22):
    process = subprocess.run([sys.executable, str(out / 'monitor-live.py')], cwd=receipt['checkout'], capture_output=True, text=True)
    assert process.returncode == 0, 'Monitoring unavailable; inspect verification before retry'
    proof = read('production-monitoring.json')
    print(process.stdout.strip(), flush=True)
    assert not any(c['http5xx'] or c['memoryEvents'] or c['unclassifiedErrors'] for c in proof['checks']), 'Production events require source/status review; no automatic exemption or reset'
    if proof['passed']:
        print(json.dumps({'clinicalProductionVerificationComplete': True, 'releaseCommit': sha}), flush=True)
        break
    time.sleep(45)
else:
    raise RuntimeError('Production observation remains incomplete')
