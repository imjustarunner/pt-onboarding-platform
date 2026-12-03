"""Confirm the unchanged workspace-booking denial without accessing a chart."""
from pathlib import Path
from urllib.parse import urlparse
import datetime,hashlib,json,re,subprocess
out=Path(__file__).parent;read=lambda n:json.loads((out/n).read_text())
inputs=read('continuation-input.json');sha=inputs['applicationCommit'];path='backend/src/services/guardianSessionBooking.service.js'
blob=subprocess.check_output(['git','rev-parse',sha+':'+path],text=True).strip()
assert blob==subprocess.check_output(['git','rev-parse','0903abd311628cd7ad2bfd7165b55d4bbc943bdf:'+path],text=True).strip()
src=subprocess.check_output(['git','show',sha+':'+path],text=True)
assert "throw fail('Online session booking is not enabled for this workspace.', 409)"in src
revision=read('live-cloud-verification.json')['services']['onboarding-backend']['revision']['metadata']['name']
base='resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)
def logs(query,fields):
    p=subprocess.run(['gcloud','logging','read',base+' AND '+query,'--project=ptonboard-dev','--limit=100','--format=json('+fields+')'],capture_output=True,text=True);assert p.returncode==0
    return json.loads(p.stdout)
stamp=inputs['bookingEventTimestamp'];at=datetime.datetime.fromisoformat(stamp.replace('Z','+00:00'))
events=logs('timestamp='+json.dumps(stamp)+' AND severity>=ERROR','timestamp,textPayload,trace');assert len(events)==1
payload=events[0].get('textPayload','');assert hashlib.sha256(payload.encode()).hexdigest()==inputs['bookingPayloadSha256']
markers=['Online session booking is not enabled for this workspace.','src/services/guardianSessionBooking.service.js:31:112','src/controllers/guardianSessionBooking.controller.js:5:12'];assert all(x in payload for x in markers)
window='timestamp>='+json.dumps((at-datetime.timedelta(seconds=120)).isoformat())+' AND timestamp<='+json.dumps((at+datetime.timedelta(seconds=3)).isoformat())
rows=logs(window+' AND httpRequest.status=409 AND httpRequest.requestUrl:"/session-booking"','timestamp,httpRequest.status,httpRequest.requestMethod,httpRequest.requestUrl,httpRequest.latency,trace');matches=[]
for row in rows:
    http=row.get('httpRequest',{});route=urlparse(http.get('requestUrl','')).path.rstrip('/')
    if not re.fullmatch(r'/api/guardian-portal/clients/[0-9]+/session-booking(?:/slots)?',route):continue
    if events[0].get('trace')and row.get('trace')and events[0]['trace']!=row['trace']:continue
    matches.append({'timestamp':row['timestamp'],'status':409,'method':http.get('requestMethod'),'routePattern':'/api/guardian-portal/clients/:id/session-booking','latency':http.get('latency'),'traceCorrelated':bool(events[0].get('trace')and events[0].get('trace')==row.get('trace'))})
assert matches,'Policy HTTP409 evidence missing'
proof={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sourceBlob':blob,'sourceUnchangedFromBaseline':True,'actualHttpStatus':409,'eventTimestamp':stamp,'payloadSha256':inputs['bookingPayloadSha256'],'httpEvidence':matches,'rawUrlsOrPayloadsExported':False,'clientRecordsReadOrWritten':0,'noHttp5xxExemption':True}
(out/'booking-policy-http-classification.json').write_text(json.dumps(proof,indent=2)+'\n')
g=read('monitor-guard-review.json');g['retainedUnchangedSourceGuards'].append({'name':'existing-disabled-booking-workspace','path':path,'message':markers[0],'status':409,'statusSource':"throw fail('Online session booking is not enabled for this workspace.', 409)",'unchangedSourceBlob':blob,'priorReleaseSourceBlob':blob,'requiredLogMarkers':markers,'currentGuardMessageAndStatusVerified':True,'classificationEvidence':'booking-policy-http-classification.json'})
(out/'monitor-guard-review.json').write_text(json.dumps(g,indent=2)+'\n');print(json.dumps({'bookingPolicyVerified':True,'actualHttpStatus':409,'httpEvidenceCount':len(matches),'noHttp5xxExemption':True}))
