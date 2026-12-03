"""Record overload metadata and verify a separate fixed recovery interval."""
from pathlib import Path
from urllib.parse import urlparse
from collections import Counter
import datetime,json,re,subprocess
out=Path(__file__).parent
read=lambda n:json.loads((out/n).read_text())
inputs=read('continuation-input.json');sha=inputs['applicationCommit']
parse=lambda t:datetime.datetime.fromisoformat(t.replace('Z','+00:00'))
baseline=read('baseline-cloud-configuration.json');live=read('live-cloud-verification.json')
paths=['backend/src/services/messagesHub.service.js','backend/src/services/communicationReadQuery.js','backend/src/services/unifiedInbox.service.js','backend/src/models/CommunicationConversation.model.js','backend/src/config/database.js']
source=[]
for path in paths:
    before=subprocess.check_output(['git','rev-parse','0903abd311628cd7ad2bfd7165b55d4bbc943bdf:'+path],text=True).strip()
    current=subprocess.check_output(['git','rev-parse',sha+':'+path],text=True).strip()
    assert before==current,'Inbox source changed; do not assume an existing implementation'
    source.append({'path':path,'unchangedSourceBlob':current})
revision=live['services']['onboarding-backend']['revision']['metadata']['name']
old=baseline['services']['onboarding-backend']['revision']['metadata']['name']
def logs(revision,expression,fields,limit=1000):
    q='resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)+' AND '+expression
    p=subprocess.run(['gcloud','logging','read',q,'--project=ptonboard-dev','--limit='+str(limit),'--format=json('+fields+')'],capture_output=True,text=True)
    assert p.returncode==0,'Incident telemetry unavailable'
    rows=json.loads(p.stdout);assert len(rows)<limit,'Incomplete incident telemetry'
    return rows
def category(url):
    path=urlparse(url).path
    for prefix in ['/api/messages-hub','/api/unified-inbox','/api/communications','/api/messages','/api/me/communications']:
        if path.startswith(prefix):return prefix
    return 'other-api-route'
def duration(value):
    if isinstance(value,dict):return float(value.get('seconds',0))+float(value.get('nanos',0))/1e9
    m=re.fullmatch(r'([0-9.]+)s',str(value));return float(m.group(1))if m else 0
def summarize(rows):
    return [{'startedAt':row['timestamp'],'completedAt':(parse(row['timestamp'])+datetime.timedelta(seconds=duration(row.get('httpRequest',{}).get('latency')))).isoformat(),'status':row['httpRequest']['status'],'method':row['httpRequest'].get('requestMethod'),'routeCategory':category(row['httpRequest'].get('requestUrl',''))}for row in rows]
fields='timestamp,httpRequest.status,httpRequest.requestMethod,httpRequest.requestUrl,httpRequest.latency'
current=summarize(logs(revision,'timestamp>='+json.dumps(inputs['expectedObservationStart'])+' AND httpRequest.status>=500',fields))
before=summarize(logs(old,'timestamp>="2026-12-03T14:00:00Z" AND timestamp<="2026-12-03T15:01:57Z" AND httpRequest.status>=500',fields))
boundary=parse(inputs['recoveryStart'])
after=[row for row in current if parse(row['completedAt'])>=boundary]
schedule=subprocess.check_output(['git','show',sha+':backend/src/services/communicationReadQuery.js'],text=True)
model=subprocess.check_output(['git','show',sha+':backend/src/models/CommunicationConversation.model.js'],text=True)
assert 'maxActive = 2'in schedule and 'MAX_EXECUTION_TIME(12000)'in model
concurrency=live['services']['onboarding-backend']['revision']['spec']['containerConcurrency']
assert concurrency==baseline['services']['onboarding-backend']['revision']['spec']['containerConcurrency'],'Live Cloud Run concurrency differs from baseline'
proof={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':sha,'originalObservationStart':inputs['expectedObservationStart'],'initialObservationFailed':True,'originalFailedRun':inputs['originalRun'],'sourceUnchangedFromPreviousRelease':source,'previousRevisionServerErrors':before,'currentRevisionServerErrors':current,'currentStatusCounts':dict(Counter(str(r['status'])for r in current)),'serverErrorsCompletingAfterFixedRecoveryStart':after,'fixedRecoveryStart':inputs['recoveryStart'],'basis':'One minute after the last documented inbox application error in the preserved failed observation; this cutoff is not moved in response to new events','sqlDeadlineMs':12000,'heavyReadAdmissionLimit':2,'cloudRunConcurrency':concurrency,'limitsChanged':False,'rawUrlsOrPayloadsExported':False,'clientRecordsReadOrWritten':0}
(out/'inbox-incident-and-recovery-review.json').write_text(json.dumps(proof,indent=2)+'\n')
assert current and all(row['routeCategory']!='other-api-route'for row in current),'Unrelated server failure requires separate investigation'
assert not after,'Server failures continued after the fixed recovery boundary; recovery is not verified'
start={'releaseCommit':sha,'startedAt':inputs['recoveryStart'],'basis':proof['basis'],'initialObservationStartPreserved':inputs['expectedObservationStart'],'initialObservationStillFailed':True}
target=out/'production-recovery-start.json'
if target.exists():assert read(target.name)==start,'Do not reset the recovery interval'
else:target.write_text(json.dumps(start,indent=2)+'\n')
print(json.dumps({'initialObservationRemainsFailed':True,'inboxImplementationUnchanged':True,'initialServerErrors':len(current),'priorRevisionServerErrors':len(before),'serverErrorsAfterFixedRecoveryBoundary':len(after),'fixedRecoveryStart':inputs['recoveryStart'],'allLimitsPreserved':True}))
