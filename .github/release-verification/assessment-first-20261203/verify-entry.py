"""Preserve the failed initial observation and verify a separate fixed recovery interval."""
from pathlib import Path
import datetime,hashlib,io,json,os,re,subprocess,sys,zipfile
from concurrent.futures import ThreadPoolExecutor
out=Path(__file__).parent.resolve();repo=Path(os.environ['GITHUB_WORKSPACE']).resolve()
sys.path.insert(0,str(out.parent/'onboarding-family-payroll-release-20261201'))
import github_api as api
read=lambda name:json.loads((out/name).read_text())
inputs=read('continuation-input.json');receipt=read('release-receipt.json');sha=receipt['candidateCommit']
assert sha==inputs['applicationCommit']=='9eb8c891f74e2808f0dbe5c78d46f72c1a424658'
assert os.environ['GITHUB_REPOSITORY']=='imjustarunner/pt-onboarding-platform'
paths=subprocess.check_output(['git','diff','--name-only',sha,'HEAD'],cwd=repo,text=True).splitlines()
assert paths and all(p.startswith('.github/release-verification/')or p=='.github/workflows/assessment-first-verification.yml'for p in paths)
assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],cwd=repo,text=True).split()[0]==sha
base='https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(inputs['originalRun'])
original=api.read_json(base)
assert original['head_sha']==inputs['originalHeadCommit'] and original['conclusion']=='failure'
artifact=next(x for x in api.read_json(base+'/artifacts?per_page=100')['artifacts']if x['id']==inputs['artifactId'])
response=subprocess.run(['curl','-fsSL','--max-time','60','-H','@-',artifact['archive_download_url']],input=('Authorization: Bearer '+api._token+'\n').encode(),capture_output=True)
assert response.returncode==0 and hashlib.sha256(response.stdout).hexdigest()==inputs['artifactSha256']
restore={'main-ci-final-verification.json','production-observation-start.json','deployment-47129823258.json','deployment-47129823468.json','live-cloud-verification.json','independent-worker-verification.json','monitor-guard-review.json','chart-not-found-http-classification.json','settings-and-schema-verification.json','booking-policy-http-classification.json','production-recovery-start.json'}
with zipfile.ZipFile(io.BytesIO(response.stdout))as z:
    index={Path(n).name:n for n in z.namelist()if n.endswith('.json')}
    for name in restore:
        data=z.read(index[name]);json.loads(data);(out/name).write_bytes(data)
    for name in ['production-monitoring.json','verification-failure.json','observation-error-triage.json']:
        source=name if name in index else 'original-'+name
        data=z.read(index[source]);json.loads(data);(out/('original-'+name)).write_bytes(data)
assert read('production-observation-start.json')['startedAt']==inputs['expectedObservationStart']
prior=read('main-ci-final-verification.json');assert prior['passed']and prior['releaseCommit']==sha
ids=[r['id']for r in prior['runs']if r['path']not in ['.github/workflows/deploy-backend.yml','.github/workflows/deploy-frontend.yml']]
def current(rid):
    r=api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(rid))
    assert r['head_sha']==sha and r['head_branch']=='main'and r['event']=='push'and r['conclusion']=='success'and r['run_attempt']==1
    return {'id':r['id'],'name':r['name'],'conclusion':r['conclusion'],'headCommit':r['head_sha']}
with ThreadPoolExecutor(max_workers=4)as pool:fresh=list(pool.map(current,ids))
(out/'fresh-main-run-confirmation.json').write_text(json.dumps({'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'passed':True,'runs':fresh},indent=2)+'\n')
receipt['checkout']=str(repo);(out/'release-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
def execute(name):
    print(json.dumps({'phase':name,'readOnly':True}),flush=True)
    p=subprocess.run([sys.executable,str(out/name)],cwd=repo,capture_output=True,text=True)
    summaries=[]
    for line in p.stdout.splitlines():
        try:value=json.loads(line)
        except ValueError:continue
        summaries.append(value);print(json.dumps(value),flush=True)
    (out/(name.removesuffix('.py')+'-summary.json')).write_text(json.dumps({'exitCode':p.returncode,'summaries':summaries,'failureFrames':[{'file':Path(f).name,'line':int(n)}for f,n in re.findall(r'File "([^"]+)", line ([0-9]+)',p.stderr)]},indent=2)+'\n')
    if p.returncode:
        (out/'verification-failure.json').write_text(json.dumps({'phase':name,'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'exitCode':p.returncode,'originalWindowPreserved':True},indent=2)+'\n')
        subprocess.run([sys.executable,str(out/'triage-live-errors.py')],cwd=repo,capture_output=True,text=True)
        raise SystemExit(p.returncode)
execute('verify-production.py')
execute('capture-live.py')
node = r"""import fs from 'node:fs';const out=process.argv[1],repo=process.argv[2];const read=n=>JSON.parse(fs.readFileSync(out+'/'+n));const r=read('release-receipt.json');const {scopedWorkerProblems}=await import(repo+'/scripts/check-scoped-termination-release.mjs');const run=read('deployment-'+read('deployment-targets.json').backendRun+'.json').run;const version=read('production-verification.json').results.backend;const problems=scopedWorkerProblems({candidate:r.candidateCommit,service:read('worker-service.json'),version,revisions:read('worker-revisions.json'),backendRun:run});if(problems.length)throw Error(problems.join('; '));fs.writeFileSync(out+'/independent-worker-verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),releaseCommit:r.candidateCommit,passed:true,backendRevision:version.revision,backendWorkflow:run.id,backendWorkflowSucceeded:true,allOldReadyWorkersRetired:true,minimumRetiredSeconds:60,applicationRecordsRead:false},null,2)+'\n');"""
subprocess.run(['node', '--input-type=module', '-e', node, str(out), Path(receipt['checkout']).as_uri()], check=True, capture_output=True, text=True)

execute('review-inbox-incident.py')
execute('classify-additional-guards.py')
execute('monitor-recovery.py')
assert read('completed-production-recovery.json')['passed']
execute('refresh-worker-platform-proof.py')
execute('verify-private-worker-receipt.py')
assert read('private-worker-production-verification.json')['passed']
assert read('production-observation-start.json')['startedAt']==inputs['expectedObservationStart']
assert read('original-production-monitoring.json')['passed'] is False
settings=read('settings-and-schema-verification.json')
assert settings['passed'] and settings['applicationCommit']==sha and settings['databaseConnectionsRetired']
assert settings['recordsWritten']==0 and settings['migration']['ready']
summary={'completedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'passed':True,'executionIdentity':'github-deployer@ptonboard-dev.iam.gserviceaccount.com','readOnly':True,'originalFailedRunPreserved':inputs['originalRun'],'originalArtifactSha256':inputs['artifactSha256'],'originalObservationWindowPreserved':True,'initialObservationFailed':True,'recoveryObservationStart':inputs['recoveryStart'],'recoveryPassed':True,'newBuildsDeploymentsMigrationsOrWorkerExecutions':0,'newIamGrants':0,'noHttp5xxExemption':True}
(out/'verification-summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary),flush=True)
