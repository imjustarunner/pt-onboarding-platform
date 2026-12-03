from pathlib import Path
import datetime,hashlib,json,subprocess
out=Path(__file__).parent;read=lambda n:json.loads((out/n).read_text());i=read('continuation-input.json');sha=read('release-receipt.json')['candidateCommit'];path='backend/src/services/meetingInvitationResponse.service.js'
blob=subprocess.check_output(['git','rev-parse',sha+':'+path],text=True).strip();assert blob==subprocess.check_output(['git','rev-parse','9eb8c891f74e2808f0dbe5c78d46f72c1a424658:'+path],text=True).strip()
src=subprocess.check_output(['git','show',sha+':'+path],text=True);statement="throw Object.assign(new Error('This meeting has ended, was canceled, or you are no longer invited.'), { status: 410 })";assert statement in src
revision=read('live-cloud-verification.json')['services']['onboarding-backend']['revision']['metadata']['name'];base='resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)
def logs(q,fields):
 p=subprocess.run(['gcloud','logging','read',base+' AND '+q,'--project=ptonboard-dev','--limit=100','--format=json('+fields+')'],capture_output=True,text=True);assert p.returncode==0;rows=json.loads(p.stdout);assert len(rows)<100;return rows
stamp=i['eventTimestamp'];at=datetime.datetime.fromisoformat(stamp.replace('Z','+00:00'));rows=logs('timestamp='+json.dumps(stamp)+' AND severity>=ERROR','timestamp,textPayload,trace');assert len(rows)==1;payload=rows[0].get('textPayload','');assert hashlib.sha256(payload.encode()).hexdigest()==i['eventPayloadSha256']
markers=['This meeting has ended, was canceled, or you are no longer invited.','src/services/meetingInvitationResponse.service.js:18:25','src/routes/meetingInvitations.routes.js:100:39'];assert all(m in payload for m in markers)
window='timestamp>='+json.dumps((at-datetime.timedelta(seconds=120)).isoformat())+' AND timestamp<='+json.dumps((at+datetime.timedelta(seconds=3)).isoformat())
# Match the route on the logging server; do not retrieve invitation URLs or tokens.
requests=logs(window+' AND httpRequest.status=410 AND httpRequest.requestMethod="GET" AND httpRequest.requestUrl:"/api/meeting-invitations/" AND httpRequest.requestUrl:"details"','timestamp,httpRequest.status,httpRequest.requestMethod,httpRequest.latency,trace')
evidence=[]
for row in requests:
 if rows[0].get('trace')and row.get('trace')and rows[0]['trace']!=row['trace']:continue
 evidence.append({'timestamp':row['timestamp'],'status':row['httpRequest']['status'],'method':row['httpRequest']['requestMethod'],'latency':row['httpRequest'].get('latency'),'routePattern':'/api/meeting-invitations/:token?details=...','traceCorrelated':bool(rows[0].get('trace')and rows[0].get('trace')==row.get('trace'))})
assert evidence,'Actual ended-meeting HTTP410 evidence missing'
proof={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'actualHttpStatus':410,'sourceBlob':blob,'sourceUnchangedFromVerifiedBaseline':True,'eventTimestamp':stamp,'payloadSha256':i['eventPayloadSha256'],'httpEvidence':evidence,'invitationUrlsOrTokensRetrieved':False,'rawPayloadsExported':False,'applicationRecordsReadOrWritten':0,'noHttp5xxExemption':True}
(out/'ended-meeting-http-classification.json').write_text(json.dumps(proof,indent=2)+'\n');g=read('monitor-guard-review.json');g['retainedUnchangedSourceGuards'].append({'name':'existing-ended-meeting-invitation','path':path,'message':markers[0],'status':410,'statusSource':statement,'unchangedSourceBlob':blob,'priorReleaseSourceBlob':blob,'requiredLogMarkers':markers,'currentGuardMessageAndStatusVerified':True,'classificationEvidence':'ended-meeting-http-classification.json'});(out/'monitor-guard-review.json').write_text(json.dumps(g,indent=2)+'\n');print(json.dumps({'actualHttp410Verified':True,'evidenceCount':len(evidence),'noHttp5xxExemption':True,'invitationTokensRetrieved':False}))
