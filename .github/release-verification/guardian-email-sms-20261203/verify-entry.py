from pathlib import Path
import datetime,hashlib,io,json,os,re,subprocess,sys,time,zipfile
from concurrent.futures import ThreadPoolExecutor
out=Path(__file__).parent.resolve();repo=Path(os.environ['GITHUB_WORKSPACE']).resolve()
sys.path.insert(0,str(out.parent/'onboarding-family-payroll-release-20261201'))
import github_api as api
read=lambda n:json.loads((out/n).read_text());receipt=read('release-receipt.json');sha=receipt['candidateCommit']
assert os.environ['GITHUB_REPOSITORY']=='imjustarunner/pt-onboarding-platform'
assert (out/'release-sha.txt').read_text().strip()==sha
paths=subprocess.check_output(['git','diff','--name-only',sha,'HEAD'],cwd=repo,text=True).splitlines()
assert paths and all(p.startswith('.github/release-verification/')or p=='.github/workflows/guardian-email-sms-verification.yml'for p in paths)
assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],cwd=repo,text=True).split()[0]==sha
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
  (out/'verification-failure.json').write_text(json.dumps({'phase':name,'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'releaseCommit':sha,'exitCode':p.returncode,'noHttp5xxExemption':True},indent=2)+'\n')
  if(out/'production-observation-start.json').exists():subprocess.run([sys.executable,str(out/'triage-live-errors.py')],cwd=repo,capture_output=True,text=True)
  raise SystemExit(p.returncode)
inputs=read('continuation-input.json')
base='https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(inputs['originalRun'])
original=api.read_json(base);assert original['head_sha']==inputs['headCommit']and original['conclusion']=='failure'
artifact=next(a for a in api.read_json(base+'/artifacts?per_page=100')['artifacts']if a['id']==inputs['artifactId'])
p=subprocess.run(['curl','-fsSL','--max-time','60','-H','@-',artifact['archive_download_url']],input=('Authorization: Bearer '+api._token+'\n').encode(),capture_output=True);assert p.returncode==0 and hashlib.sha256(p.stdout).hexdigest()==inputs['artifactSha256']
with zipfile.ZipFile(io.BytesIO(p.stdout))as z:
 index={Path(n).name:n for n in z.namelist()if n.endswith('.json')}
 for name in ['main-ci-final-verification.json','production-observation-start.json','deployment-47149582072.json','deployment-47149583661.json','live-cloud-verification.json','independent-worker-verification.json','monitor-guard-review.json']:
  data=z.read(index[name]);json.loads(data);(out/name).write_bytes(data)
 for name in ['production-monitoring.json','verification-failure.json','observation-error-triage.json']:(out/('original-'+name)).write_bytes(z.read(index[name]))
assert read('production-observation-start.json')['startedAt']==inputs['observationStart']
ci=read('main-ci-final-verification.json');assert ci['passed']and ci['releaseCommit']==sha
ids=[r['id']for r in ci['runs']if r['path']not in ['.github/workflows/deploy-backend.yml','.github/workflows/deploy-frontend.yml']]
def fresh(rid):
 r=api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(rid));assert r['head_sha']==sha and r['head_branch']=='main'and r['event']=='push'and r['conclusion']=='success'and r['run_attempt']==1;return {'id':r['id'],'conclusion':r['conclusion']}
with ThreadPoolExecutor(max_workers=4)as pool:confirmed=list(pool.map(fresh,ids))
(out/'fresh-main-run-confirmation.json').write_text(json.dumps({'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'passed':True,'runs':confirmed},indent=2)+'\n')
execute('classify-ended-meeting.py')
targets={'releaseCommit':sha}
for kind in ['backend','frontend']:
 for attempt in range(30):
  rows=api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/workflows/deploy-'+kind+'.yml/runs?per_page=10')['workflow_runs']
  matches=[r for r in rows if r['head_sha']==sha and r['head_branch']=='main'and r['event']=='push']
  if matches:break
  time.sleep(10)
 assert len(matches)==1 and matches[0]['run_attempt']==1,'Expected one original exact-main paired deployment'
 targets[kind+'Run']=matches[0]['id']
(out/'deployment-targets.json').write_text(json.dumps(targets,indent=2)+'\n')
execute('finish-production.py')
execute('refresh-worker-platform-proof.py')
execute('verify-private-worker-receipt.py')
health=read('completed-production-observation.json');assert health['passed'] and health['observationSeconds']>=600
assert read('independent-worker-verification.json')['passed']and read('private-worker-production-verification.json')['passed']
summary={'completedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'passed':True,'executionIdentity':'github-deployer@ptonboard-dev.iam.gserviceaccount.com','readOnly':True,'newBuildsDeploymentsMigrationsOrWorkerExecutions':0,'newIamGrants':0,'applicationRecordsReadOrWritten':0,'messagesSent':0,'notifyreApprovalRecorded':False,'noHttp5xxExemption':True,'originalFailedVerificationRunPreserved':inputs['originalRun'],'originalObservationStartUnchanged':inputs['observationStart'],'endedMeetingActualHttp410Verified':True}
(out/'verification-summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary),flush=True)
