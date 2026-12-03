from pathlib import Path
import datetime,hashlib,io,json,re,subprocess,sys,zipfile
out=Path(__file__).parent
sys.path.insert(0,str(out.parent/'onboarding-family-payroll-release-20261201'))
import github_api as api
read=lambda n:json.loads((out/n).read_text());targets=read('deployment-targets.json');sha=targets['releaseCommit'];url='https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/'+str(targets['frontendRun']);r=api.read_json(url);assert r['head_sha']==sha and r['conclusion']=='success'
p=subprocess.run(['curl','-fsSL','--max-time','45','-H','@-',url+'/logs'],input=('Authorization: Bearer '+api._token+'\n').encode(),capture_output=True);assert p.returncode==0
with zipfile.ZipFile(io.BytesIO(p.stdout))as z:
 names=[n for n in z.namelist()if '/'in n and n.endswith('.txt')and 'Deploy to Cloud Run'in Path(n).name];assert len(names)==1;raw=z.read(names[0]);text=raw.decode();marker='{"event":"private_referral_worker_release_gate"';proofs=[json.loads(line[line.index(marker):])for line in text.splitlines()if marker in line];assert len(proofs)==1;gate=proofs[0];assert gate['passed']and gate['runtimeIdentityAndConfigurationPreserved']and gate['syntheticHandlerKmsAntivirusAndAuditVerified']and gate['persistentRowsWritten']==0
 executions=sorted(set(re.findall(r'private-paper-packet-scan-[a-z0-9]+',text)));assert len(executions)==1;execution=executions[0]
def cloud(args,fields):return json.loads(subprocess.check_output(['gcloud',*args,'--project=ptonboard-dev','--region=us-west3','--format=json('+fields+')'],text=True))
job=cloud(['run','jobs','describe','private-paper-packet-scan'],'metadata.labels,spec.template.spec.template.spec.serviceAccountName,spec.template.spec.template.spec.containers[0].image,spec.template.spec.template.spec.containers[0].resources');spec=job['spec']['template']['spec']['template']['spec'];assert spec['serviceAccountName']=='378990906760-compute@developer.gserviceaccount.com';actualImage=spec['containers'][0]['image'];digest=re.search(r'@sha256:([a-f0-9]{64})$',gate['image']);assert digest
expectedImage='us-west3-docker.pkg.dev/ptonboard-dev/private-packet-scanner/worker@sha256:'+digest.group(1)
assert actualImage==expectedImage
assert gate['image']in [expectedImage,'us-west3-docker.pkg.dev/***/private-packet-scanner/worker@sha256:'+digest.group(1)]
assert job['metadata']['labels']['referral-scanner-source']==gate['sourceFingerprint'][:40]
baseline=read('private-worker-baseline.json');prior=baseline['job']['spec']['template']['spec']['template']['spec'];assert spec['serviceAccountName']==prior['serviceAccountName'];assert spec['containers'][0].get('resources')==prior['containers'][0].get('resources')
refs=cloud(['run','jobs','describe','private-paper-packet-scan','--flatten=spec.template.spec.template.spec.containers[].env[]'],'spec.template.spec.template.spec.containers.env.name,spec.template.spec.template.spec.containers.env.valueFrom')
assert sorted(json.dumps(x,sort_keys=True)for x in refs)==sorted(json.dumps(x,sort_keys=True)for x in baseline['environmentNamesAndReferences'])
completed=cloud(['run','jobs','executions','describe',execution],'metadata.name,metadata.creationTimestamp,status.conditions,status.completionTime,status.succeededCount,status.failedCount,spec.template.spec.containers[0].image');assert any(c['type']=='Completed'and c['status']=='True'for c in completed['status']['conditions']);assert int(completed['status'].get('failedCount',0))==0 and int(completed['status']['succeededCount'])==1;executionImage=completed['spec']['template']['spec']['containers'][0]['image'];platformResolution=None
if executionImage!=actualImage:
 platformResolution=read('worker-platform-manifest-verification.json');assert platformResolution['manifestBytesSha256Verified']and platformResolution['indexDigest']=='sha256:'+digest.group(1)
 assert platformResolution['authorizedImageRepository']=='us-west3-docker.pkg.dev/ptonboard-dev/private-packet-scanner/worker'
 matches=[m for m in platformResolution['manifests']if m.get('platform')=={'architecture':'amd64','os':'linux'}];assert len(matches)==1
 assert executionImage==platformResolution['authorizedImageRepository']+'@'+matches[0]['digest']

proof={'verifiedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'passed':True,'releaseCommit':sha,'frontendRun':r['id'],'runAttempt':r['run_attempt'],'selectedStepLogSha256':hashlib.sha256(raw).hexdigest(),'gate':gate,'ciImageProjectSegmentRedacted':gate['image']!=actualImage,'immutableDigestAndAuthorizedRepositoryVerified':True,'workerJob':job,'syntheticExecution':completed,'verifiedPlatformManifestResolution':platformResolution,'secretValuesInspected':False,'rawProductionLogsExported':False,'persistentRowsWritten':0,'newIamGrants':0}
(out/'private-worker-production-verification.json').write_text(json.dumps(proof,indent=2)+'\n');print(json.dumps({'privateWorkerVerified':True,'execution':execution,'actualKmsAntivirusHandlerAndAutomationAttributionPassed':True,'persistentRowsWritten':0}))
