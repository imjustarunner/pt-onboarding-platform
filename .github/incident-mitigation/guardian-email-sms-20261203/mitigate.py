from pathlib import Path
import datetime,json,re,subprocess,time,urllib.request
out=Path(__file__).parent;sha='94c663a257327e5a80744f6475598ca7f32e3459';old='onboarding-backend-g47149583661a1';suffix='g47149583661a1c16';new='onboarding-backend-'+suffix;identity='github-deployer@ptonboard-dev.iam.gserviceaccount.com'
now=lambda:datetime.datetime.now(datetime.timezone.utc).isoformat()
proof={'startedAt':now(),'authorization':'Owner standing release authorization: targeted mitigation of production inbox CPU saturation','executionIdentity':identity,'applicationCommit':sha,'oldRevision':old,'targetRevision':new,'oldHttpConcurrency':40,'targetHttpConcurrency':16,'oldMaximumInstances':2,'temporaryMaximumInstances':1,'sqlDeadlineMs':12000,'heavyReadsPerInstance':2,'globalHeavyReadMaximumAfterRetirement':2,'newBuildsMigrationsMessagesOrApplicationWrites':0,'passed':False,'phase':'preflight'}
def save():(out/'mitigation-result.json').write_text(json.dumps(proof,indent=2)+'\n')
def cloud(args,fields):
 p=subprocess.run(['gcloud',*args,'--project=ptonboard-dev','--region=us-west3','--format=json('+fields+')'],capture_output=True,text=True,timeout=180);assert p.returncode==0,'Cloud metadata unavailable';return json.loads(p.stdout)
def version():
 with urllib.request.urlopen(urllib.request.Request('https://app.itsco.health/api/app-version',headers={'Cache-Control':'no-cache'}),timeout=15)as r:return json.load(r)
def refs(rev):
 rows=cloud(['run','revisions','describe',rev,'--flatten=spec.containers[].env[]'],'spec.containers.env.name,spec.containers.env.valueFrom');return {r['spec']['containers']['env']['name']:r['spec']['containers']['env'].get('valueFrom')for r in rows}
save()
try:
 account=subprocess.check_output(['gcloud','auth','list','--filter=status:ACTIVE','--format=value(account)'],text=True).strip();assert account==identity
 assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],text=True).split()[0]==sha
 public=version();assert public['buildId']==sha and public['ready']is True and public['revision']==old
 service=cloud(['run','services','describe','onboarding-backend'],'metadata.annotations,status.traffic,status.latestReadyRevisionName,status.url');live=[r for r in service['status']['traffic']if r.get('percent',0)>0];assert len(live)==1 and live[0]['revisionName']==old and live[0]['percent']==100
 before=cloud(['run','revisions','describe',old],'metadata.name,status.imageDigest,spec.containerConcurrency,spec.serviceAccountName,spec.containers[0].resources');assert before['spec']['containerConcurrency']==40
 image=before['status']['imageDigest'];assert re.fullmatch(r'us-west3-docker.pkg.dev/ptonboard-dev/onboarding-backend/onboarding-backend@sha256:[a-f0-9]{64}',image)
 originalRefs=refs(old);proof.update(phase='updating-cloud-only',pinnedExistingImage=image,beforeRevision=before,beforeService=service,secretReferencesBefore=originalRefs);save()
 p=subprocess.run(['gcloud','run','services','update','onboarding-backend','--project=ptonboard-dev','--region=us-west3','--image='+image,'--concurrency=16','--max=1','--max-instances=1','--revision-suffix='+suffix,'--quiet','--format=value(status.latestReadyRevisionName)'],capture_output=True,text=True,timeout=360)
 proof['updateExitCode']=p.returncode;proof['updateReturnedAt']=now();save()
 # Re-read authoritative state; never blindly repeat a mutation after an uncertain response.
 after=cloud(['run','revisions','describe',new],'metadata.name,metadata.annotations,spec.containerConcurrency,spec.serviceAccountName,spec.containers[0].resources,status.imageDigest,status.conditions');assert after['spec']['containerConcurrency']==16 and after['status']['imageDigest']==image
 assert after['spec']['serviceAccountName']==before['spec']['serviceAccountName']and after['spec']['containers'][0]['resources']==before['spec']['containers'][0]['resources']and refs(new)==originalRefs
 assert any(c['type']=='Ready'and c['status']=='True'for c in after['status']['conditions'])
 service=cloud(['run','services','describe','onboarding-backend'],'metadata.annotations,status.traffic,status.latestReadyRevisionName,status.url');traffic=[r for r in service['status']['traffic']if r.get('percent',0)>0]
 if not(len(traffic)==1 and traffic[0]['revisionName']==new and traffic[0]['percent']==100):
  assert len(traffic)==1 and traffic[0]['revisionName']==old and traffic[0]['percent']==100
  p=subprocess.run(['gcloud','run','services','update-traffic','onboarding-backend','--to-revisions='+new+'=100','--project=ptonboard-dev','--region=us-west3','--quiet','--format=value(metadata.name)'],capture_output=True,text=True,timeout=120);proof['trafficUpdateExitCode']=p.returncode;save()
 for n in range(24):
  public=version()
  if public.get('revision')==new and public.get('buildId')==sha and public.get('ready')is True:break
  time.sleep(5)
 assert public.get('revision')==new and public.get('buildId')==sha and public.get('ready')is True
 service=cloud(['run','services','describe','onboarding-backend'],'metadata.annotations,status.traffic,status.latestReadyRevisionName,status.url');live=[r for r in service['status']['traffic']if r.get('percent',0)>0];assert len(live)==1 and live[0]['revisionName']==new and live[0]['percent']==100
 assert service['metadata']['annotations']['run.googleapis.com/maxScale']=='1'and after['metadata']['annotations']['autoscaling.knative.dev/maxScale']=='1'
 proof.update(passed=True,phase='promoted-same-source-with-temporary-pressure-cap',promotedAt=now(),afterRevision=after,afterService=service,resourceIdentityAndSecretReferencesPreserved=True,priorHealthObservationRemainsFailed=True);save();print(json.dumps({'mitigationApplied':True,'revision':new,'sourceUnchanged':True,'existingImageReused':True,'httpConcurrency':16,'temporaryMaxInstances':1,'globalHeavyReads':2,'promotedAt':proof['promotedAt']}))
except BaseException as error:
 proof.update(phaseFailed=proof['phase'],completedAt=now(),errorType=type(error).__name__,automaticMutationRetries=0);save();raise
