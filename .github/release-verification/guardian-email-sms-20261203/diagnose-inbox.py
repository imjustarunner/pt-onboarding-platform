from pathlib import Path
from collections import Counter
import datetime,hashlib,json,re,subprocess,urllib.parse
out=Path(__file__).parent;read=lambda n:json.loads((out/n).read_text());sha=read('release-receipt.json')['candidateCommit'];cloud=read('live-cloud-verification.json');revision=cloud['services']['onboarding-backend']['revision']['metadata']['name'];start=read('production-observation-start.json')['startedAt'];now=datetime.datetime.now(datetime.timezone.utc)
def logs(q,fields):
 p=subprocess.run(['gcloud','logging','read','resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)+' AND timestamp>='+json.dumps(start)+' AND '+q,'--project=ptonboard-dev','--limit=1000','--format=json('+fields+')'],capture_output=True,text=True);assert p.returncode==0;rows=json.loads(p.stdout);assert len(rows)<1000;return rows
patterns={'sql_deadline':['maximum statement execution time exceeded','query execution was interrupted','ER_QUERY_TIMEOUT','ER_QUERY_INTERRUPTED'],'prepared_statement_arguments':['Incorrect arguments to mysqld_stmt_execute','ER_WRONG_ARGUMENTS'],'connection_timeout':['ETIMEDOUT','connect timeout','Connection lost','Too many connections','PROTOCOL_CONNECTION_LOST'],'collation':['Illegal mix of collations'],'lock_wait':['Lock wait timeout exceeded','Deadlock found'],'missing_schema':['Unknown column','doesn\'t exist'],'inbox_busy':['The inbox is busy. Please try again shortly.','Could not load your conversations. Please try Refresh.']}
errors=[]
for row in logs('severity>=ERROR AND NOT httpRequest.status>=500','timestamp,textPayload,jsonPayload'):
 payload=row.get('textPayload')or json.dumps(row.get('jsonPayload',{}),sort_keys=True)
 if not any(x in payload for x in ['CommunicationConversation.model.js','messagesHub.service.js','communicationReadQuery.js']):continue
 errors.append({'timestamp':row['timestamp'],'payloadSha256':hashlib.sha256(payload.encode()).hexdigest(),'categories':[name for name,terms in patterns.items()if any(t.lower()in payload.lower()for t in terms)],'sourceFrames':sorted(set(re.findall(r'(src/[A-Za-z0-9_./-]+\.js:[0-9]+:[0-9]+)',payload)))})
all_http=logs('httpRequest.status>=500','timestamp,httpRequest.status,httpRequest.latency,httpRequest.requestMethod')
routes={}
for name,prefix in [('attention_summary','/api/communications/attention-summary'),('conversation_list','/api/communications/conversations'),('messages','/api/messages')]:
 routes[name]=logs('httpRequest.status>=500 AND httpRequest.requestUrl:'+json.dumps(prefix),'timestamp,httpRequest.status,httpRequest.latency,httpRequest.requestMethod')
source=[]
for path in ['backend/src/services/messagesHub.service.js','backend/src/services/communicationReadQuery.js','backend/src/services/unifiedInbox.service.js','backend/src/models/CommunicationConversation.model.js','backend/src/config/database.js']:
 before=subprocess.check_output(['git','rev-parse','9eb8c891f74e2808f0dbe5c78d46f72c1a424658:'+path],text=True).strip();current=subprocess.check_output(['git','rev-parse',sha+':'+path],text=True).strip();source.append({'path':path,'unchangedFromPrevious':before==current,'blob':current})
token=subprocess.check_output(['gcloud','auth','print-access-token'],text=True).strip();params={'filter':'metric.type="cloudsql.googleapis.com/database/cpu/utilization" AND resource.type="cloudsql_database" AND resource.labels.database_id="ptonboard-dev:ptonboard-mysql"','interval.startTime':'2026-12-03T16:40:00Z','interval.endTime':now.isoformat(),'aggregation.alignmentPeriod':'60s','aggregation.perSeriesAligner':'ALIGN_MEAN','view':'FULL','pageSize':'100'}
p=subprocess.run(['curl','-fsS','--max-time','30','-H','@-','https://monitoring.googleapis.com/v3/projects/ptonboard-dev/timeSeries?'+urllib.parse.urlencode(params)],input='Authorization: Bearer '+token+'\n',capture_output=True,text=True);cpu=[]
if p.returncode==0:
 for series in json.loads(p.stdout).get('timeSeries',[]):
  for point in series.get('points',[]):cpu.append({'at':point['interval']['endTime'],'utilization':point['value'].get('doubleValue')})
proof={'at':now.isoformat(),'applicationCommit':sha,'observationStart':start,'observationStillFailed':True,'serverErrors':all_http,'serverStatusCounts':dict(Counter(str(r['httpRequest']['status'])for r in all_http)),'routes':routes,'inboxErrorCategories':errors,'inboxSourceComparison':source,'cloudRunConcurrency':cloud['services']['onboarding-backend']['revision']['spec']['containerConcurrency'],'cloudSqlCpu':cpu,'rawUrlsPayloadsOrInvitationTokensExported':False,'applicationRowsReadOrWritten':0,'changesMade':False}
(out/'inbox-incident-diagnostics.json').write_text(json.dumps(proof,indent=2)+'\n');print(json.dumps({'serverErrors':len(all_http),'statusCounts':proof['serverStatusCounts'],'inboxErrorCategories':dict(Counter(c for e in errors for c in e['categories'])),'sourceUnchanged':all(r['unchangedFromPrevious']for r in source),'latestServerError':max((r['timestamp']for r in all_http),default=None),'cpuRecent':cpu[:5],'observationRemainsFailed':True}))
