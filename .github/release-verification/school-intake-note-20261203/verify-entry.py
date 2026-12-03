"""Continue only read-only verification; reuse the sealed successful health window."""
from pathlib import Path
import datetime,hashlib,io,json,os,subprocess,sys,zipfile
out=Path(__file__).parent.resolve()
repo=Path(os.environ['GITHUB_WORKSPACE']).resolve()
sys.path.insert(0,str(out.parent/'onboarding-family-payroll-release-20261201'))
import github_api as api
read=lambda name:json.loads((out/name).read_text())
receipt=read('release-receipt.json');sha=receipt['candidateCommit']
assert sha=='0903abd311628cd7ad2bfd7165b55d4bbc943bdf'
assert os.environ['GITHUB_REPOSITORY']=='imjustarunner/pt-onboarding-platform'
changed=subprocess.check_output(['git','diff','--name-only',sha,'HEAD'],cwd=repo,text=True).splitlines()
assert changed and all(p.startswith('.github/release-verification/') or p=='.github/workflows/school-intake-release-verification.yml' for p in changed)
assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],cwd=repo,text=True).split()[0]==sha
old_run=47064058563
base='https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(old_run)
prior=api.read_json(base)
assert prior['head_sha']=='2b4d72acf032458c342dccd5902eaa375a8f06c9' and prior['conclusion']=='failure'
artifact=next(x for x in api.read_json(base+'/artifacts?per_page=100')['artifacts'] if x['id']==15700007722)
response=subprocess.run(['curl','-fsSL','--max-time','60','-H','@-',artifact['archive_download_url']],input=('Authorization: Bearer '+api._token+'\n').encode(),capture_output=True)
assert response.returncode==0
digest=hashlib.sha256(response.stdout).hexdigest()
assert digest=='b77beb87cfa8f1acba408da4ff226d4836d1f15cac69911553ff8e973ad87d8c'
names={'completed-production-observation.json','production-observation-start.json','production-monitoring.json','independent-worker-verification.json','private-worker-production-verification.json','worker-platform-manifest-verification.json','main-ci-final-verification.json','deployment-47063819245.json','deployment-47063819412.json'}
with zipfile.ZipFile(io.BytesIO(response.stdout)) as z:
    index={Path(n).name:n for n in z.namelist() if n.endswith('.json')}
    prior_core=json.loads(z.read(index['verification-summary.json']))
    assert prior_core['passed'] and prior_core['releaseCommit']==sha
    (out/'reused-core-verification-summary.json').write_text(json.dumps(prior_core,indent=2)+'\n')
    for name in names:
        raw=z.read(index[name]);json.loads(raw);(out/name).write_bytes(raw)
sealed=read('completed-production-observation.json')
assert sealed['passed'] and sealed['releaseCommit']==sha and sealed['observationSeconds']>=600
assert sealed['startedAt']=='2026-12-03T08:30:02Z'
assert all(not row['http5xx'] and not row['memoryEvents'] and not row['unclassifiedErrors'] for row in sealed['checks'])
receipt['checkout']=str(repo)
(out/'release-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
for helper in ['verify-production.py','capture-live.py','refresh-worker-platform-proof.py','verify-private-worker-receipt.py']:
    process=subprocess.run([sys.executable,str(out/helper)],cwd=repo,capture_output=True,text=True)
    assert process.returncode==0,helper+' requires investigation; original proof retained'
assert read('private-worker-production-verification.json')['passed']
summary={'completedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'releaseCommit':sha,'passed':True,'identity':'github-deployer@ptonboard-dev.iam.gserviceaccount.com','readOnly':True,'continuedOriginalFailedRun':old_run,'originalFailedRunStillFailed':True,'reusedArtifactId':artifact['id'],'reusedArtifactSha256':digest,'originalCompletedObservationReused':True,'observationSeconds':sealed['observationSeconds'],'newObservationWindowStarted':False,'newBuildsDeploymentsMigrationsOrJobExecutions':0,'newIamGrants':0,'remainingStep':'Scoped read-only database verification using MySQL text protocol'}
(out/'verification-summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary),flush=True)
