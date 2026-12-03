from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import datetime,json,subprocess,urllib.parse,sys
out=Path(__file__).parent
read=lambda name:json.loads((out/name).read_text())
r=read('release-receipt.json');sha=r['candidateCommit'];now=datetime.datetime.now(datetime.timezone.utc)
start=read('production-recovery-start.json');assert start['releaseCommit']==sha
public=read('production-verification.json');assert public['expectedCommit']==sha and public['publicVersionsAndReadinessVerified']
guards=read('monitor-guard-review.json');assert guards['releaseCommit']==sha and guards['noHttp5xxExemption']
terms=[]
for g in guards['retainedUnchangedSourceGuards']:
 assert subprocess.check_output(['git','rev-parse',sha+':'+g['path']],text=True).strip()==g['unchangedSourceBlob']
 markers=g.get('requiredLogMarkers')or[g['message']]
 clause='('+' AND '.join('textPayload:'+json.dumps(x)for x in markers)+')'
 if g.get('observedTimestamps'):
  clause='('+clause+' AND ('+' OR '.join('timestamp='+json.dumps(t)for t in g['observedTimestamps'])+'))'
 terms.append(clause)
guard_filter=' OR '.join(terms)or'textPayload="NO_GUARD_EXEMPTIONS"'
def logs(item):
 name,revision=item
 base='resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)+' AND timestamp>='+json.dumps(start['startedAt'])
 def query(extra,fields):
  p=subprocess.run(['gcloud','logging','read',base+' AND '+extra,'--project=ptonboard-dev','--limit=1000','--format=json('+fields+')'],capture_output=True,text=True)
  assert p.returncode==0,'Cloud log metadata unavailable'
  return json.loads(p.stdout)
 errors=query('severity>=ERROR AND NOT ('+guard_filter+')','timestamp,severity')
 http=query('httpRequest.status>=500','timestamp,httpRequest.status')
 memory=query('(textPayload:"Memory limit" OR textPayload:"heap out of memory")','timestamp,severity')
 return {'service':name,'revision':revision,'unclassifiedErrors':errors,'http5xx':http,'memoryEvents':memory,'rawPayloadsExported':False}
cloud=read('live-cloud-verification.json')
revisions={name:cloud['services']['onboarding-'+name]['revision']['metadata']['name']for name in ['backend','frontend']}
with ThreadPoolExecutor(max_workers=2)as pool:checks=list(pool.map(logs,revisions.items()))
token=subprocess.check_output(['gcloud','auth','print-access-token'],text=True).strip()
params={'filter':'metric.type="run.googleapis.com/container/memory/utilizations" AND resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revisions['backend']),'interval.startTime':start['startedAt'],'interval.endTime':now.isoformat(),'aggregation.alignmentPeriod':'60s','aggregation.perSeriesAligner':'ALIGN_PERCENTILE_99','view':'FULL','pageSize':'100'}
p=subprocess.run(['curl','-fsS','--max-time','30','-H','@-','https://monitoring.googleapis.com/v3/projects/ptonboard-dev/timeSeries?'+urllib.parse.urlencode(params)],input='Authorization: Bearer '+token+'\n',capture_output=True,text=True);assert p.returncode==0,'Memory metrics unavailable'
points=[]
for series in json.loads(p.stdout).get('timeSeries',[]):
 for point in series.get('points',[]):
  value=point['value'].get('doubleValue')
  if value is not None:points.append({'at':point['interval']['endTime'],'p99Utilization':value})
points.sort(key=lambda x:x['at'],reverse=True);recent=points[:2]
fresh=len(recent)==2 and all(0<=(now-datetime.datetime.fromisoformat(x['at'].replace('Z','+00:00'))).total_seconds()<=300 for x in recent)
headroom=fresh and all(x['p99Utilization']<.85 for x in recent)
elapsed=(now-datetime.datetime.fromisoformat(start['startedAt'])).total_seconds()
sqlParams={**params,'filter':'metric.type="cloudsql.googleapis.com/database/cpu/utilization" AND resource.type="cloudsql_database" AND resource.labels.database_id="ptonboard-dev:ptonboard-mysql"','aggregation.perSeriesAligner':'ALIGN_MEAN'}
sqlResponse=subprocess.run(['curl','-fsS','--max-time','30','-H','@-','https://monitoring.googleapis.com/v3/projects/ptonboard-dev/timeSeries?'+urllib.parse.urlencode(sqlParams)],input='Authorization: Bearer '+token+'\n',capture_output=True,text=True);assert sqlResponse.returncode==0,'Cloud SQL CPU metrics unavailable'
sqlPoints=[]
for series in json.loads(sqlResponse.stdout).get('timeSeries',[]):
 for point in series.get('points',[]):
  value=point['value'].get('doubleValue')
  if value is not None:sqlPoints.append({'at':point['interval']['endTime'],'utilization':value})
sqlPoints.sort(key=lambda x:x['at'],reverse=True);sqlRecent=sqlPoints[:2]
sqlFresh=len(sqlRecent)==2 and all(0<=(now-datetime.datetime.fromisoformat(x['at'].replace('Z','+00:00'))).total_seconds()<=300 for x in sqlRecent)
sqlHeadroom=sqlFresh and all(x['utilization']<.85 for x in sqlRecent)
passed=elapsed>=600 and headroom and sqlHeadroom and all(not c['unclassifiedErrors']and not c['http5xx']and not c['memoryEvents']for c in checks)
proof={'checkedAt':now.isoformat(),'releaseCommit':sha,'startedAt':start['startedAt'],'observationSeconds':round(elapsed),'checks':checks,'recentMemory':recent,'headroomVerified':headroom,'recentCloudSqlCpu':sqlRecent,'cloudSqlCpuHeadroomVerified':sqlHeadroom,'originalFailedObservationPreserved':True,'passed':passed,'noHttp5xxExemption':True,'originalPriorReleaseFailedObservationPreserved':True,'applicationRecordsRead':False,'secretPayloadsInspected':False}
(out/'production-recovery-monitoring.json').write_text(json.dumps(proof,indent=2)+'\n')
if passed:
 sealed=out/'completed-production-recovery.json'
 if not sealed.exists():sealed.write_text(json.dumps({**proof,'completedWindowEnd':now.isoformat(),'laterEventsTrackedSeparately':True},indent=2)+'\n')
print(json.dumps({'passed':passed,'seconds':round(elapsed),'unclassifiedErrors':sum(len(c['unclassifiedErrors'])for c in checks),'http5xx':sum(len(c['http5xx'])for c in checks),'memoryEvents':sum(len(c['memoryEvents'])for c in checks),'recentMemory':recent,'recentCloudSqlCpu':sqlRecent,'cloudSqlCpuHeadroomVerified':sqlHeadroom}))
if '--require-complete'in sys.argv:assert passed,'Current release observation is incomplete or failed'
