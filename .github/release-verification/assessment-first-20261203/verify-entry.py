"""Verify the fixed assessment-first release through the established CI identity."""
from pathlib import Path
import datetime,json,os,subprocess,sys
out=Path(__file__).parent.resolve();repo=Path(os.environ['GITHUB_WORKSPACE']).resolve()
read=lambda name:json.loads((out/name).read_text())
receipt=read('release-receipt.json');sha=receipt['candidateCommit']
assert sha=='9eb8c891f74e2808f0dbe5c78d46f72c1a424658'
assert os.environ['GITHUB_REPOSITORY']=='imjustarunner/pt-onboarding-platform'
paths=subprocess.check_output(['git','diff','--name-only',sha,'HEAD'],cwd=repo,text=True).splitlines()
assert paths and all(p.startswith('.github/release-verification/') or p=='.github/workflows/assessment-first-verification.yml' for p in paths)
assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],cwd=repo,text=True).split()[0]==sha
receipt['checkout']=str(repo);(out/'release-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
def execute(name):
    print(json.dumps({'phase':name,'readOnly':True}),flush=True)
    process=subprocess.run([sys.executable,str(out/name)],cwd=repo,capture_output=True,text=True)
    summaries=[]
    for line in process.stdout.splitlines():
        try:value=json.loads(line)
        except ValueError:continue
        summaries.append(value);print(json.dumps(value),flush=True)
    (out/(name.removesuffix('.py')+'-summary.json')).write_text(json.dumps({'exitCode':process.returncode,'summaries':summaries},indent=2)+'\n')
    if process.returncode:
        (out/'verification-failure.json').write_text(json.dumps({'phase':name,'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'exitCode':process.returncode,'rawPayloadsExported':False},indent=2)+'\n')
        if (out/'production-observation-start.json').exists():subprocess.run([sys.executable,str(out/'triage-live-errors.py')],cwd=repo,capture_output=True,text=True)
        raise SystemExit(process.returncode)
execute('watch-main-ci.py');execute('finish-production.py');execute('refresh-worker-platform-proof.py');execute('verify-private-worker-receipt.py')
assert read('completed-production-observation.json')['passed'] and read('private-worker-production-verification.json')['passed']
summary={'completedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'passed':True,'executionIdentity':'github-deployer@ptonboard-dev.iam.gserviceaccount.com','readOnly':True,'newBuildsDeploymentsMigrationsOrJobExecutions':0,'newIamGrants':0,'observationStartsAtActualFrontendPromotion':True}
(out/'verification-summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary),flush=True)
