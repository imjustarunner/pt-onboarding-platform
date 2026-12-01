"""Read only exact incident log entries; emit allowlisted code metadata only."""
import json,re,subprocess
from pathlib import Path
root=Path('/Users/mendez/PTOnboardingApp/artifacts/room-hiring-release-20261201')
inv=json.loads((root/'production-incident-review-inventory.json').read_text())
timestamps=[r['timestamp'] for key in ['unmatchedErrorMetadata','sourceOnlyReadErrorsCauseUnverified'] for r in inv[key]]
query='resource.type="cloud_run_revision" AND resource.labels.revision_name="onboarding-backend-g46725873615a1" AND ('+' OR '.join('timestamp="'+t+'"' for t in timestamps)+')'
p=subprocess.run(['gcloud','logging','read',query,'--project=ptonboard-dev','--limit=20','--format=json(timestamp,textPayload,jsonPayload.message)'],capture_output=True,text=True)
if p.returncode: raise SystemExit('Cloud log read unavailable; '+p.stderr[-500:])
rows=json.loads(p.stdout)
result=[]
for r in rows:
 text=r.get('textPayload','')+' '+str(r.get('jsonPayload',{}).get('message',''))
 frames=re.findall(r'(?:/app/)?(src/[A-Za-z0-9_./-]+\.js:\d+:\d+)',text)
 codes=sorted(set(re.findall(r'\b(?:ER_[A-Z_]+|EAI_AGAIN|ECONNRESET|ETIMEDOUT|ECONNREFUSED|RESOURCE_EXHAUSTED)\b',text)))
 phrases=[s for s in ['maximum statement execution time exceeded','Illegal mix of collations','Unknown column','Table','doesn\'t exist','Too many connections','Access denied','Could not load your conversations. Please try Refresh.','Could not load your messages. Please try Refresh.','fetch failed','Queue limit reached.','Deadlock found when trying to get lock; try restarting transaction','No connections available.','Pool is closed.','Connection lost: The server closed the connection.','Client identity review is not available','This care invitation has already been completed. Use your confirmation email to set up or open your guardian portal.','invalid_grant','invalid_client','Request failed with status code 403','Request failed with status code 401','Request failed with status code 429','Request failed with status code 500'] if s in text]
 tags=sorted(set(re.findall(r'\[([A-Za-z][A-Za-z ._-]{1,65})\]',text)))
 # Only source-defined logger tags can leave memory.
 source='\n'.join(f.read_text() for f in Path('/private/tmp/pt-communications-read-recovery-20261201/backend/src').rglob('*.js'))
 tags=[t for t in tags if '['+t+']' in source]
 literalMatches=sorted(set(m for m in re.findall(r"(?:Error\(|fail\(\d+, )['\"]([^'\"\n]{8,220})['\"]",source) if m in text))
 result.append({'timestamp':r['timestamp'],'codes':codes,'sourceFrames':frames[:6],'knownPhrases':phrases,'sourceLoggerTags':tags,'payloadCharacters':len(text),'sourceErrorLiterals':literalMatches})
out={'cloudIdentity':subprocess.check_output(['gcloud','auth','list','--filter=status:ACTIVE','--format=value(account)'],text=True).strip(),'scope':'8 exact retained incident timestamps; Cloud Logging read only; no application identity or records','entries':result,'missingTimestamps':sorted(set(timestamps)-{r['timestamp'] for r in rows})}
Path(__file__).with_name('production-classification.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps(out,indent=2))
