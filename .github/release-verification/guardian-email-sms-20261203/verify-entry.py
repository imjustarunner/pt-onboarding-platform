from pathlib import Path
import datetime,json,subprocess,urllib.request
out=Path(__file__).parent;w=json.loads((out/'capacity-window.json').read_text());proof={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'applicationCommit':w['source'],'fixedRecoveryStart':w['start'],'recoveryRun':w['recoveryRun'],'readOnly':True,'noBuildsDeploymentsMigrationsOrDataWrites':True,'checks':[],'passed':False}
assert subprocess.check_output(['git','ls-remote','origin','refs/heads/main'],text=True).split()[0]==w['source']
for kind in ['backend','frontend']:
 revision=w[kind+'Revision'];q='resource.type="cloud_run_revision" AND resource.labels.revision_name='+json.dumps(revision)+' AND timestamp>='+json.dumps(w['start'])+' AND (httpRequest.status=429 OR httpRequest.status>=500)'
 p=subprocess.run(['gcloud','logging','read',q,'--project=ptonboard-dev','--limit=1000','--format=json(timestamp,httpRequest.status,httpRequest.latency,httpRequest.requestMethod)'],capture_output=True,text=True);assert p.returncode==0;rows=json.loads(p.stdout);assert len(rows)<1000;proof['checks'].append({'service':kind,'revision':revision,'rateLimitOrServerFailures':rows,'rawUrlsOrTokensRetrieved':False})
with urllib.request.urlopen(urllib.request.Request('https://app.itsco.health/api/app-version',headers={'Cache-Control':'no-cache'}),timeout=20)as response:version=json.load(response)
assert version['buildId']==w['source']and version['revision']==w['backendRevision']and version['ready']is True
proof['passed']=all(not c['rateLimitOrServerFailures']for c in proof['checks']);(out/'capacity-postcheck.json').write_text(json.dumps(proof,indent=2)+'\n');print(json.dumps({'capacityPostcheckPassed':proof['passed'],'http429Or5xx':sum(len(c['rateLimitOrServerFailures'])for c in proof['checks']),'sourceUnchanged':True}));assert proof['passed'],'Capacity postcheck needs review'
