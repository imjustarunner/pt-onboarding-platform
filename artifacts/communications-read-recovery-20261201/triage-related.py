"""Read-only aggregate metadata. Never persist URLs, parameters, or actors."""
from pathlib import Path
import json,subprocess,datetime
base='resource.type="cloud_run_revision" AND resource.labels.revision_name="onboarding-backend-g46725873615a1"'
room=base+' AND timestamp>="2026-12-01T19:38:49.939989Z" AND timestamp<="2026-12-01T20:15:59.712287Z" AND textPayload:"[Appointment rooms] Preparation needs retry"'
near=base+' AND timestamp>="2026-12-01T20:15:00Z" AND timestamp<="2026-12-01T20:23:00Z" AND httpRequest.requestMethod="GET" AND httpRequest.requestUrl=~"/api/(communications/(attention-summary|conversations|inboxes)|messages/hub/(unread|inbox)|quick-view/messages/inbox)([?]|$)" AND httpRequest.status>=400'
def read(query,fields):
 p=subprocess.run(['gcloud','logging','read',query,'--project=ptonboard-dev','--limit=1000','--format=json('+fields+')'],capture_output=True,text=True)
 if p.returncode:raise SystemExit('Cloud metadata query failed')
 return json.loads(p.stdout)
r=read(room,'timestamp,severity');h=read(near,'timestamp,httpRequest.status');counts={}
for row in h:
 status=str(row['httpRequest']['status']);counts[status]=counts.get(status,0)+1
out={'queriedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'roomPreparation':{'windowEnd':'2026-12-01T20:15:59.712287Z','warnings':len(r),'queryLimit':1000,'truncated':len(r)>=1000,'causeAvailableInSourceLog':False,'source':'server.js logs only aggregate failed count; appointmentVirtualRoomMaintenance catches each preparation error without cause','classification':'separate room/provider preparation failure; SQL or Google cause unproven; no room retry or production mutation attempted'},'screenshotCorrelation':{'window':'2026-12-01T20:15:00Z/2026-12-01T20:23:00Z','allAccountsReadFailureStatusCounts':counts,'queryLimit':1000,'truncated':len(h)>=1000,'accountAttributionPossible':False,'screenshotTimeIsFileCaptureTimeOnly':True,'sourceEvidence':'The exact banner is assigned only for a 403 in loadConversations; its empty list card uses the same generic error text for all failures. The retained 500/503 incident does not explain this 403.'},'productionWrites':0,'applicationIdentityUsed':False}
Path(__file__).with_name('related-triage.json').write_text(json.dumps(out,indent=2)+'\n');print(json.dumps(out,indent=2))
