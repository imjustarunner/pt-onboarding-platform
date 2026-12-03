"""Verify one unchanged not-found guard using source and bounded HTTP metadata."""
from pathlib import Path
from urllib.parse import urlparse
import datetime,hashlib,json,re,subprocess
out=Path(__file__).parent
read=lambda name:json.loads((out/name).read_text())
inputs=read('continuation-input.json');sha=inputs['applicationCommit']
source_path='backend/src/services/clientChartIdentity.service.js'
blob=subprocess.check_output(['git','rev-parse',sha+':'+source_path],text=True).strip()
assert blob==inputs['sourceBlob']
assert blob==subprocess.check_output(['git','rev-parse','0903abd311628cd7ad2bfd7165b55d4bbc943bdf:'+source_path],text=True).strip()
source=subprocess.check_output(['git','show',sha+':'+source_path],text=True)
assert "if (!source) throw fail(404, 'Client chart unavailable.');" in source
revision=read('live-cloud-verification.json')['services']['onboarding-backend']['revision']['metadata']['name']
stamp=inputs['eventTimestamp'];at=datetime.datetime.fromisoformat(stamp.replace('Z','+00:00'))
base='resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)
def logs(expression,fields):
    result=subprocess.run(['gcloud','logging','read',base+' AND '+expression,'--project=ptonboard-dev','--limit=100','--format=json('+fields+')'],capture_output=True,text=True)
    assert result.returncode==0,'Scoped log metadata read unavailable'
    return json.loads(result.stdout)
events=logs('timestamp='+json.dumps(stamp)+' AND severity>=ERROR','timestamp,textPayload,trace')
assert len(events)==1
payload=events[0].get('textPayload','')
assert hashlib.sha256(payload.encode()).hexdigest()==inputs['eventPayloadSha256']
markers=['Client chart unavailable.','src/services/clientChartIdentity.service.js:161:22','src/controllers/identityHygiene.controller.js:141:31']
assert all(marker in payload for marker in markers)
window='timestamp>='+json.dumps((at-datetime.timedelta(seconds=3)).isoformat())+' AND timestamp<='+json.dumps((at+datetime.timedelta(seconds=3)).isoformat())
requests=logs(window+' AND httpRequest.status=404 AND httpRequest.requestUrl:"/linked-charts"','timestamp,httpRequest.status,httpRequest.requestMethod,httpRequest.requestUrl,httpRequest.latency,trace')
matched=[]
for row in requests:
    http=row.get('httpRequest',{})
    route=urlparse(http.get('requestUrl','')).path.rstrip('/')
    if events[0].get('trace') and row.get('trace') and events[0]['trace']!=row['trace']:continue
    if http.get('requestMethod')!='GET' or not re.fullmatch(r'/api/clients/[0-9]+/linked-charts',route):continue
    matched.append({'timestamp':row['timestamp'],'status':http['status'],'method':'GET','routePattern':'/api/clients/:id/linked-charts','latency':http.get('latency'),'traceCorrelated':bool(events[0].get('trace') and events[0].get('trace')==row.get('trace')),'traceSha256':hashlib.sha256(row.get('trace','').encode()).hexdigest()})
assert matched,'No matching HTTP404 route evidence; do not classify this event'
proof={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'eventTimestamp':stamp,'eventPayloadSha256':inputs['eventPayloadSha256'],'sourcePath':source_path,'sourceBlob':blob,'sourceUnchangedFromBaseline':True,'explicitSourceStatus':404,'http404Evidence':matched,'rawPayloadsOrUrlsExported':False,'clientRecordsReadOrWritten':0,'noHttp5xxExemption':True}
(out/'chart-not-found-http-classification.json').write_text(json.dumps(proof,indent=2)+'\n')
guards=read('monitor-guard-review.json');assert guards['releaseCommit']==sha and guards['noHttp5xxExemption']
guards['retainedUnchangedSourceGuards'].append({'name':'existing-chart-not-found','path':source_path,'message':'Client chart unavailable.','status':404,'statusSource':"if (!source) throw fail(404, 'Client chart unavailable.');",'unchangedSourceBlob':blob,'priorReleaseSourceBlob':blob,'currentGuardMessageAndStatusVerified':True,'requiredLogMarkers':markers,'reviewedOccurrenceTimestamp':stamp,'classificationEvidence':'chart-not-found-http-classification.json','scope':'Exact unchanged not-found guard and stack only; all HTTP5xx remain independently blocking'})
guards['reviewedAt']=proof['at'];(out/'monitor-guard-review.json').write_text(json.dumps(guards,indent=2)+'\n')
print(json.dumps({'unchangedChartNotFoundGuardVerified':True,'actualHttpStatus':404,'httpEvidenceCount':len(matched),'noApplicationChangesOrHttp5xxExemption':True}))
