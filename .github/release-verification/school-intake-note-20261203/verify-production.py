import sys
sys.excepthook=lambda kind,error,trace: print('Verification pending: '+str(error),file=sys.stderr)
import concurrent.futures,json,subprocess,time,ssl
from urllib.request import Request,urlopen
from pathlib import Path
from datetime import datetime,timezone
out=Path(__file__).parent
sha=(out/'release-sha.txt').read_text().strip()
baseline='--baseline' in sys.argv
if baseline:sha=json.loads((out/'release-receipt.json').read_text())['baselineProductionCommit']
def read(item):
 name,url=item
 raw=subprocess.check_output(['curl','--fail','--silent','--show-error','--connect-timeout','8','--max-time','25','-H','Cache-Control: no-cache',url+'?release='+sha+'&check='+str(int(time.time()))],text=True)
 data=json.loads(raw)
 return name,{k:data[k] for k in ['buildId','requiredBackendBuildId','ready','revision','phase','status','clinicalPlanFrequencySchema','clinicalTreatmentObjectiveDateSchema','schedulingDraftStorage'] if k in data}
urls=[('innerstrength-frontend','https://app.theinnerstrengthinstitute.com/version.json'),('innerstrength-backend','https://app.theinnerstrengthinstitute.com/api/app-version'),('kimi-frontend','https://kimicain.com/version.json'),('kimi-backend','https://kimicain.com/api/app-version'),('frontend','https://app.itsco.health/version.json'),('plotline','https://plotlinepo.com/version.json'),('nlu-frontend','https://app.nextleveluplcc.com/version.json'),('nlu-backend','https://app.nextleveluplcc.com/api/app-version'),('auricwell-frontend','https://auricwell.com/version.json'),('auricwell-backend','https://auricwell.com/api/app-version'),('backend','https://app.itsco.health/api/app-version'),('readiness','https://onboarding-backend-65v3jdyqba-wm.a.run.app/readyz')]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool: results=dict(pool.map(read,urls))
schema=results['backend'].get('clinicalPlanFrequencySchema') or {}
clinicalMigrationVerified=schema.get('migration')=='039_preserve_imported_treatment_frequency' and schema.get('dataType') in ['mediumtext','longtext']
objective=results['backend'].get('clinicalTreatmentObjectiveDateSchema') or {}
objectiveDateVerified=objective.get('migration')=='035_treatment_objective_target_dates' and objective.get('dataType')=='date' and isinstance(objective.get('applied'),bool)
verified=results['nlu-frontend'].get('buildId')==sha and results['nlu-frontend'].get('requiredBackendBuildId')==sha and results['nlu-backend'].get('buildId')==sha and results['nlu-backend'].get('ready') is True and objectiveDateVerified and clinicalMigrationVerified and results['frontend'].get('buildId')==sha and results['frontend'].get('requiredBackendBuildId')==sha and results['plotline'].get('buildId')==sha and results['plotline'].get('requiredBackendBuildId')==sha and results['backend'].get('buildId')==sha and results['backend'].get('ready') is True and results['readiness'].get('phase')=='app' and results['readiness'].get('status')=='ok'
verified=verified and results['auricwell-frontend'].get('buildId')==sha and results['auricwell-frontend'].get('requiredBackendBuildId')==sha and results['auricwell-backend'].get('buildId')==sha and results['auricwell-backend'].get('ready') is True
verified=verified and results['kimi-frontend'].get('buildId')==sha and results['kimi-frontend'].get('requiredBackendBuildId')==sha and results['kimi-backend'].get('buildId')==sha and results['kimi-backend'].get('ready') is True
verified=verified and results['innerstrength-frontend'].get('buildId')==sha and results['innerstrength-frontend'].get('requiredBackendBuildId')==sha and results['innerstrength-backend'].get('buildId')==sha and results['innerstrength-backend'].get('ready') is True
draftsVerified=all(v.get('schedulingDraftStorage',{}).get('migration')=='1903_scheduling_work_drafts'and all(v['schedulingDraftStorage'].get(k)is True for k in ['tableReady','encryptionReady','ready'])for k,v in results.items()if k.endswith('backend'))
if not baseline:verified=verified and draftsVerified
result={'schedulingDraftStorageVerified':draftsVerified,'checkedAt':datetime.now(timezone.utc).isoformat(),'expectedCommit':sha,'publicVersionsAndReadinessVerified':verified,'clinicalMigration039Verified':clinicalMigrationVerified,'clinicalMigration035Verified':objectiveDateVerified,'results':results}
(out/('baseline-public-verification.json' if baseline else 'production-verification.json')).write_text(json.dumps(result,indent=2)+'\n')
print(json.dumps(result))
assert verified,'Public paired release is not yet ready'
