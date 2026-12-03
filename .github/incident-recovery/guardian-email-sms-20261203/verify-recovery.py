from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import datetime,json,os,re,subprocess,sys,time
out=Path(__file__).parent.resolve();repo=Path(os.environ['GITHUB_WORKSPACE']);sys.path.insert(0,str(out.parent/'onboarding-family-payroll-release-20261201'));import github_api as api
read=lambda n:json.loads((out/n).read_text());receipt=read('release-receipt.json');sha=receipt['candidateCommit'];m=read('mitigation-result.json');assert m['passed']and m['applicationCommit']==sha and m['targetHttpConcurrency']==16 and m['temporaryMaximumInstances']==1
assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],text=True).split()[0]==sha
receipt['checkout']=str(repo);(out/'release-receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
mitigation=api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/47159909275');assert mitigation['head_sha']=='a73548266db6363ad4c15c33951c6ff488a9c1e3'and mitigation['conclusion']=='success'and mitigation['run_attempt']==1
ci=read('main-ci-final-verification.json');assert ci['passed']and ci['releaseCommit']==sha
ids=[r['id']for r in ci['runs']if r['path']not in ['.github/workflows/deploy-backend.yml','.github/workflows/deploy-frontend.yml']]
def check(rid):
 r=api.read_json('https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(rid));assert r['head_sha']==sha and r['head_branch']=='main'and r['event']=='push'and r['conclusion']=='success'and r['run_attempt']==1;return {'id':rid,'conclusion':r['conclusion']}
with ThreadPoolExecutor(max_workers=4)as pool:rows=list(pool.map(check,ids))
(out/'fresh-main-run-confirmation.json').write_text(json.dumps({'passed':True,'runs':rows},indent=2)+'\n')
def execute(name):
 print(json.dumps({'phase':name,'readOnly':True}),flush=True);p=subprocess.run([sys.executable,str(out/name)],cwd=repo,capture_output=True,text=True);summaries=[]
 for line in p.stdout.splitlines():
  try:value=json.loads(line)
  except ValueError:continue
  summaries.append(value);print(json.dumps(value),flush=True)
 (out/(name.removesuffix('.py')+'-summary.json')).write_text(json.dumps({'exitCode':p.returncode,'summaries':summaries,'failureFrames':[{'file':Path(f).name,'line':int(n)}for f,n in re.findall(r'File "([^"]+)", line ([0-9]+)',p.stderr)]},indent=2)+'\n')
 if p.returncode:
  (out/'recovery-verification-failure.json').write_text(json.dumps({'phase':name,'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'exitCode':p.returncode,'originalFailedObservationPreserved':True},indent=2)+'\n');raise SystemExit(p.returncode)
execute('verify-production.py');execute('capture-live.py');execute('classify-guards.py')
cloud=read('live-cloud-verification.json');backend=cloud['services']['onboarding-backend'];assert backend['revision']['metadata']['name']==m['targetRevision']and backend['revision']['spec']['containerConcurrency']==16 and backend['service']['metadata']['annotations']['run.googleapis.com/maxScale']=='1'
node=r"""import fs from 'node:fs';const out=process.argv[1],repo=process.argv[2];const read=n=>JSON.parse(fs.readFileSync(out+'/'+n));const {scopedWorkerProblems}=await import(repo+'/scripts/check-scoped-termination-release.mjs');const r=read('release-receipt.json');const run=read('deployment-'+read('deployment-targets.json').backendRun+'.json').run;const version=read('production-verification.json').results.backend;const problems=scopedWorkerProblems({candidate:r.candidateCommit,service:read('worker-service.json'),version,revisions:read('worker-revisions.json'),backendRun:run});if(problems.length)process.exit(2);fs.writeFileSync(out+'/independent-worker-verification.json',JSON.stringify({verifiedAt:new Date().toISOString(),passed:true,allOldReadyWorkersRetired:true,minimumRetiredSeconds:60,backendRevision:version.revision,backendWorkflow:run.id,existingImageConfigurationMitigation:true},null,2));"""
for n in range(40):
 p=subprocess.run(['node','--input-type=module','-e',node,str(out),repo.as_uri()],capture_output=True,text=True)
 if p.returncode==0:break
 time.sleep(5);execute('capture-live.py')
assert p.returncode==0,'Old worker retirement not independently verified'
parse=lambda t:datetime.datetime.fromisoformat(t.replace('Z','+00:00'))
retired=[]
for r in read('worker-revisions.json'):
 if r['metadata']['name']==m['targetRevision']:continue
 conditions=r.get('status',{}).get('conditions',[])
 if any(c['type']=='Ready'and c['status']=='True'for c in conditions):
  active=next(c for c in conditions if c['type']=='Active');assert active['status']=='False'and active['reason']=='Retired';retired.append(parse(active['lastTransitionTime'])+datetime.timedelta(seconds=60))
started=max([parse(m['promotedAt']),*retired]).isoformat();start={'releaseCommit':sha,'startedAt':started,'basis':'Confirmed same-image pressure mitigation and every old ready backend explicitly retired for60seconds; fixed from Cloud transition metadata','initialFailedObservationStart':'2026-12-03T16:50:56Z','initialObservationRemainsFailed':True,'mitigationRun':47159909275}
path=out/'production-recovery-start.json'
if path.exists():assert read(path.name)==start,'Never slide recovery boundary'
else:path.write_text(json.dumps(start,indent=2)+'\n')
for n in range(22):
 execute('monitor-recovery.py');health=read('production-recovery-monitoring.json')
 assert not any(c['http5xx']or c['memoryEvents']or c['unclassifiedErrors']for c in health['checks']),'Recovery still has server/memory/unclassified failures; do not reset it'
 if health['passed']:break
 time.sleep(45)
assert health['passed'],'Fixed recovery observation or database CPU headroom remains incomplete'
execute('verify-scanner.py');assert read('private-worker-production-verification.json')['passed']
summary={'completedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'passed':True,'recoveryPassed':True,'applicationCommit':sha,'executionIdentity':'github-deployer@ptonboard-dev.iam.gserviceaccount.com','readOnly':True,'originalFailedObservationPreserved':True,'mitigationRun':47159909275,'httpConcurrency':16,'temporaryMaxInstances':1,'existingImmutableImageReused':True,'cloudSqlCpuHeadroomVerified':True,'newBuildsMigrationsApplicationWritesOrMessages':0,'messagesSent':0,'notifyreApprovalRecorded':False,'noHttp5xxExemption':True}
(out/'verification-summary.json').write_text(json.dumps(summary,indent=2)+'\n');print(json.dumps(summary),flush=True)
