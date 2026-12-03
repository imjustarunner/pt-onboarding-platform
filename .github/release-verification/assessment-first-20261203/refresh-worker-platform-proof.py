"""Read the successful worker gate and actual immutable manifest; never run a job."""
from pathlib import Path
import datetime, hashlib, io, json, re, subprocess, sys, zipfile
out = Path(__file__).parent
sys.path.insert(0, str(out.parent / 'onboarding-family-payroll-release-20261201'))
import github_api as api
targets = json.loads((out / 'deployment-targets.json').read_text())
base = 'https://api.github.com/repos/imjustarunner/pt-onboarding-platform/actions/runs/' + str(targets['frontendRun'])
run = api.read_json(base)
assert run['head_sha'] == targets['releaseCommit'] and run['conclusion'] == 'success'
p = subprocess.run(['curl', '-fsSL', '--max-time', '45', '-H', '@-', base + '/logs'],
                   input=('Authorization: Bearer ' + api._token + '\n').encode(), capture_output=True)
assert p.returncode == 0
gates = []
with zipfile.ZipFile(io.BytesIO(p.stdout)) as logs:
    for name in logs.namelist():
        if '/' not in name or 'Deploy to Cloud Run' not in name:
            continue
        for line in logs.read(name).decode().splitlines():
            marker = '{"event":"private_referral_worker_release_gate"'
            if marker in line:
                gates.append(json.loads(line[line.index(marker):]))
assert len(gates) == 1 and gates[0]['passed']
gate = gates[0]
digest = re.search(r'@((?:sha256:)[a-f0-9]{64})$', gate['image'])
assert digest
digest = digest.group(1)
repository = 'us-west3-docker.pkg.dev/ptonboard-dev/private-packet-scanner/worker'
job = json.loads(subprocess.check_output(['gcloud', 'run', 'jobs', 'describe', 'private-paper-packet-scan',
    '--project=ptonboard-dev', '--region=us-west3',
    '--format=json(spec.template.spec.template.spec.containers[0].image,metadata.labels)'], text=True))
assert job['spec']['template']['spec']['template']['spec']['containers'][0]['image'] == repository + '@' + digest
assert job['metadata']['labels']['referral-scanner-source'] == gate['sourceFingerprint'][:40]
token = subprocess.check_output(['gcloud', 'auth', 'print-access-token'], text=True).strip()
url = 'https://us-west3-docker.pkg.dev/v2/ptonboard-dev/private-packet-scanner/worker/manifests/' + digest
p = subprocess.run(['curl', '-fsS', '--max-time', '35', '-H', '@-', '-H',
                    'Accept: application/vnd.oci.image.index.v1+json', url],
                   input=('Authorization: Bearer ' + token + '\n').encode(), capture_output=True)
assert p.returncode == 0 and 'sha256:' + hashlib.sha256(p.stdout).hexdigest() == digest
manifest = json.loads(p.stdout)
proof = {'at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
         'authorizedImageRepository': repository, 'indexDigest': digest, 'manifestBytesSha256Verified': True,
         'mediaType': manifest['mediaType'], 'manifests': [{k: m[k] for k in ['digest', 'mediaType', 'platform']}
                                                       for m in manifest.get('manifests', [])]}
(out / 'worker-platform-manifest-verification.json').write_text(json.dumps(proof, indent=2) + '\n')
print(json.dumps({'actualImmutableWorkerManifestVerified': True, 'sourceFingerprint': gate['sourceFingerprint'],
                  'reusedExistingImage': gate['reusedExistingImage'], 'noJobExecutionOrBuildRepeated': True}))
