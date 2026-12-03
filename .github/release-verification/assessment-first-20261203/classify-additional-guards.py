from pathlib import Path
from urllib.parse import urlparse
import datetime,hashlib,json,re,subprocess
out=Path(__file__).parent;read=lambda n:json.loads((out/n).read_text());sha=read('continuation-input.json')['applicationCommit']
revision=read('live-cloud-verification.json')['services']['onboarding-backend']['revision']['metadata']['name']
def logs(query,fields):
 p=subprocess.run(['gcloud','logging','read','resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)+' AND '+query,'--project=ptonboard-dev','--limit=100','--format=json('+fields+')'],capture_output=True,text=True);assert p.returncode==0,'Guard HTTP telemetry unavailable'
 rows=json.loads(p.stdout);assert len(rows)<100;return rows
proof=[];rules=read('monitor-guard-review.json')
for guard in read('additional-guard-input.json'):
 path=guard['path'];blob=subprocess.check_output(['git','rev-parse',sha+':'+path],text=True).strip()
 assert blob==subprocess.check_output(['git','rev-parse','0903abd311628cd7ad2bfd7165b55d4bbc943bdf:'+path],text=True).strip()
 src=subprocess.check_output(['git','show',sha+':'+path],text=True);assert guard['statusSource']in src and guard['message']in src
 evidence=[]
 for event in guard['observedEvents']:
  stamp=event['timestamp'];at=datetime.datetime.fromisoformat(stamp.replace('Z','+00:00'))
  events=logs('timestamp='+json.dumps(stamp)+' AND severity>=ERROR','timestamp,textPayload,trace');assert len(events)==1
  payload=events[0].get('textPayload','');assert hashlib.sha256(payload.encode()).hexdigest()==event['payloadSha256'] and all(m in payload for m in guard['requiredLogMarkers'])
  window='timestamp>='+json.dumps((at-datetime.timedelta(seconds=120)).isoformat())+' AND timestamp<='+json.dumps((at+datetime.timedelta(seconds=3)).isoformat())
  rows=logs(window+' AND httpRequest.status='+str(guard['status'])+' AND httpRequest.requestUrl:'+json.dumps(guard['routePattern']),'timestamp,httpRequest.status,httpRequest.requestMethod,httpRequest.requestUrl,trace')
  matches=[]
  for row in rows:
   http=row['httpRequest'];route=urlparse(http.get('requestUrl','')).path.rstrip('/')
   if not re.fullmatch(guard['routePattern'],route)or http.get('requestMethod')!=guard['method']:continue
   if events[0].get('trace')and row.get('trace')and events[0]['trace']!=row['trace']:continue
   matches.append({'timestamp':row['timestamp'],'status':http['status'],'method':http['requestMethod'],'routePattern':guard['routePattern'],'traceCorrelated':bool(events[0].get('trace')and events[0].get('trace')==row.get('trace'))})
  assert matches,'Expected source-matched HTTP response missing'
  evidence.append({**event,'httpEvidence':matches})
 proof.append({'name':guard['name'],'unchangedSourceBlob':blob,'actualHttpStatus':guard['status'],'events':evidence})
 rules['retainedUnchangedSourceGuards']=[r for r in rules['retainedUnchangedSourceGuards']if r['name']!=guard['name']]
 rules['retainedUnchangedSourceGuards'].append({k:guard[k]for k in ['name','path','message','status','statusSource','requiredLogMarkers']}|{'unchangedSourceBlob':blob,'priorReleaseSourceBlob':blob,'currentGuardMessageAndStatusVerified':True,'classificationEvidence':'additional-guards-http-classification.json'})
(out/'additional-guards-http-classification.json').write_text(json.dumps({'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'guards':proof,'noHttp5xxExemption':True,'clientRecordsReadOrWritten':0,'rawPayloadsOrUrlsExported':False},indent=2)+'\n')
(out/'monitor-guard-review.json').write_text(json.dumps(rules,indent=2)+'\n');print(json.dumps({'additionalGuardsVerified':len(proof),'actualHttpResponsesVerified':sum(len(p['events'])for p in proof),'noHttp5xxExemption':True}))
