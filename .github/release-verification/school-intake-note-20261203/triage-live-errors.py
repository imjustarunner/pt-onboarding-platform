from pathlib import Path
import datetime,hashlib,json,re,subprocess,sys
out=Path(__file__).parent
sha=(out/'release-sha.txt').read_text().strip()
campaign=False
start=json.loads((out/'production-observation-start.json').read_text())['startedAt']
revision=json.loads((out/'live-cloud-verification.json').read_text())['services']['onboarding-backend']['revision']['metadata']['name']
paths=['backend/src/services/officeApprovalWorkflow.service.js','backend/src/services/googleOAuth.service.js','backend/src/middleware/agencyAccessProfiles.middleware.js','backend/src/services/appointmentConflict.service.js','backend/src/services/treatmentPlanEncounterEligibility.service.js','backend/src/services/clinicalSessionServiceChange.service.js','frontend/src/utils/treatmentPlanEncounterEligibility.js','backend/src/services/clinicalAppointmentAlerts.service.js','backend/src/services/clinicalDraftSessionContext.service.js','backend/src/services/communicationReadQuery.js','backend/src/config/database.js','backend/src/models/CommunicationConversation.model.js']
literals={}
for path in paths:
 src=subprocess.check_output(['git','show',sha+':'+path],text=True)
 for m in re.finditer(r"(['\"])([^'\"\n]{15,})\1",src):
  s=m.group(2)
  if ' ' in s and not any(c in s for c in ['SELECT ','FROM ','WHERE ',' AS ','${']):literals[s]=path
q='resource.type="cloud_run_revision" AND resource.labels.revision_name="'+revision+'" AND timestamp>="'+start+'" AND severity>=ERROR'
p=subprocess.run(['gcloud','logging','read',q,'--project=ptonboard-dev','--limit=1000','--format=json(timestamp,severity,textPayload,jsonPayload,httpRequest.status,trace)'],text=True,capture_output=True)
assert p.returncode==0,'Cloud logs unavailable'
rows=json.loads(p.stdout);safe=[]
for path in sorted({('backend/'+frame) for row in rows for frame in re.findall(r'(src/(?:services|controllers|middleware|models|config|utils)/[A-Za-z0-9_./-]+\.js)',row.get('textPayload',''))}):
 r=subprocess.run(['git','show',sha+':'+path],text=True,capture_output=True)
 if r.returncode:continue
 for m in re.finditer(r"(['\"])([^'\"\n]{15,})\1",r.stdout):
  value=m.group(2)
  if ' ' in value and not any(c in value for c in ['SELECT ','FROM ','WHERE ',' AS ','${']):literals[value]=path

for r in rows:
 payload=r.get('textPayload')or json.dumps(r.get('jsonPayload',{}),sort_keys=True)
 safe.append({'timestamp':r['timestamp'],'payloadSha256':hashlib.sha256(payload.encode()).hexdigest(),'staticSourceMatches':[{'message':s,'path':path}for s,path in literals.items()if s in payload],'sourceFrames':sorted(set(re.findall(r'(src/[A-Za-z0-9_./-]+\.js:\d+:\d+)',payload))),'numericStatuses':re.findall(r"(?:status|statusCode|status_code|code)[\s\"':=]+([1-5]\d{2})",payload),'httpStatus':r.get('httpRequest',{}).get('status'),'staticErrorCodes':re.findall(r'\b(?:ER_[A-Z_]+|[A-Z_]*TIMEOUT[A-Z_]*|PROTOCOL_[A-Z_]+|E[A-Z_]{4,}|invalid_grant|invalid_client|access_denied)\b',payload)})
proof={'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'releaseCommit':sha,'originalObservationStart':start,'count':len(rows),'limit':1000,'rawPayloadsStoredOrPrinted':False,'rows':safe}
(out/('campaign-observation-error-triage.json' if campaign else 'observation-error-triage.json')).write_text(json.dumps(proof,indent=2)+'\n')
groups={}
for row in safe:
 h=row['payloadSha256']
 if h not in groups:groups[h]={'count':0,**{k:v for k,v in row.items()if k!='timestamp'}}
 groups[h]['count']+=1
print(json.dumps({'count':len(rows),'groups':list(groups.values())},indent=2))
