from pathlib import Path
import subprocess,json,datetime
out=Path(__file__).parent
read=lambda name:json.loads((out/name).read_text())
r=read('release-receipt.json');sha=r['candidateCommit'];public=read('production-verification.json')
assert public['publicVersionsAndReadinessVerified']and public['expectedCommit']==sha
targets=read('deployment-targets.json')
jobs={kind:read('deployment-'+str(targets[kind+'Run'])+'.json')for kind in ['backend','frontend']}
assert all(x['run']['conclusion']=='success'for x in jobs.values())
baseline=read('baseline-cloud-configuration.json')
def cloud(args,fields):return json.loads(subprocess.check_output(['gcloud',*args,'--project=ptonboard-dev','--region=us-west3','--format=json('+fields+')'],text=True))
state={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'releaseCommit':sha,'services':{},'secretPayloadsInspected':False}
for kind in ['backend','frontend']:
 name='onboarding-'+kind
 s=cloud(['run','services','describe',name],'metadata.annotations,spec.template.metadata.annotations,status.traffic,status.latestReadyRevisionName,status.url')
 live=[x for x in s['status']['traffic']if x.get('percent',0)>0];assert len(live)==1 and live[0]['percent']==100
 expected='onboarding-'+kind+'-g'+str(jobs[kind]['run']['id'])+'a'+str(jobs[kind]['run']['run_attempt'])
 if kind=='backend':expected=read('mitigation-result.json')['targetRevision']
 assert live[0]['revisionName']==expected
 if kind=='backend':assert public['results']['backend']['revision']==expected
 # The static frontend version identifies its build, not its Cloud Run revision.
 assert public['results'][kind]['buildId']==sha
 rev=cloud(['run','revisions','describe',expected],'metadata.name,metadata.annotations,spec.containers[0].image,spec.containers[0].resources,spec.containerConcurrency,spec.serviceAccountName,status.conditions')
 refs=cloud(['run','revisions','describe',expected,'--flatten=spec.containers[].env[]'],'spec.containers.env.name,spec.containers.env.valueFrom')
 refs={x['spec']['containers']['env']['name']:x['spec']['containers']['env'].get('valueFrom')for x in refs}
 assert refs==baseline['services'][name]['environmentNamesAndReferences']
 assert rev['spec']['serviceAccountName']==baseline['services'][name]['revision']['spec']['serviceAccountName']
 assert rev['spec']['containers'][0]['resources']==baseline['services'][name]['revision']['spec']['containers'][0]['resources']
 assert rev['metadata']['annotations']['serving.knative.dev/creator']=='github-deployer@ptonboard-dev.iam.gserviceaccount.com'
 assert not any(x.get('tag')=='release-'+sha[:12]for x in s['status']['traffic'])
 state['services'][name]={'service':s,'revision':rev,'environmentNamesAndReferences':refs}
 if kind=='backend':
  (out/'worker-service.json').write_text(json.dumps(s,indent=2)+'\n')
  revs=cloud(['run','revisions','list','--service=onboarding-backend'],'metadata.name,metadata.annotations,status.conditions')
  (out/'worker-revisions.json').write_text(json.dumps(revs,indent=2)+'\n')
  allowed=['APP_BUILD_ID','PORTAL_TRANSITION_CAMPAIGN_ENABLED','PORTAL_TRANSITION_CAMPAIGN_APPROVAL_REFERENCE','SCHEDULING_WORKER_AUTHORITY_URL','EMAIL_SENDING_MODE','EMAIL_NOTIFICATIONS_ENABLED']
  values=cloud(['run','revisions','list','--service=onboarding-backend','--flatten=spec.containers[].env[]','--filter=metadata.name='+expected+' AND spec.containers.env.name=('+' '.join(allowed)+')'],'spec.containers.env.name,spec.containers.env.value')
  values={x['spec']['containers']['env']['name']:x['spec']['containers']['env'].get('value')for x in values}
  assert values['APP_BUILD_ID']==sha and values['PORTAL_TRANSITION_CAMPAIGN_ENABLED']=='true'
  assert values['PORTAL_TRANSITION_CAMPAIGN_APPROVAL_REFERENCE']=='owner-chat-20261201-transition-50-total-0900-1500-MT'
  state['selectedNonSecretBackendValues']=values
state['namesSecretReferencesResourcesAndRuntimeIdentitiesPreserved']=True
(out/'live-cloud-verification.json').write_text(json.dumps(state,indent=2)+'\n')
print(json.dumps({'publicPairVerified':True,'campaignEnabled':True,'runtimeResourcesAndSecretReferencesPreserved':True}))
