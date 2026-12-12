// Provision the scoped transition job without retrieving or rebundling credential bytes.
import { spawnSync } from 'node:child_process';
import { jobSourceEnvironment } from '../utils/cloudRunJobEnvironment.js';
const project = 'ptonboard-dev', region = 'us-west3', job = 'auricwell-transition-sequence';
const account = `auricwell-transition-sequence@${project}.iam.gserviceaccount.com`;
function cloud(args) {
  const result = spawnSync('gcloud', [...args, '--project=' + project, '--quiet'], {
    env: { ...process.env, CLOUDSDK_CORE_DISABLE_FILE_LOGGING: 'true', CLOUDSDK_CORE_LOG_HTTP: 'false' },
    encoding: 'utf8', maxBuffer: 8 * 1024 * 1024
  });
  if (result.status !== 0) throw new Error('Cloud operation failed');
  return result.stdout.trim();
}
const read = (args, format) => JSON.parse(cloud([...args, '--format=' + format]));
try {
  const service = read(['run','services','describe','onboarding-backend','--region=' + region], 'json(status.traffic)');
  const serving = service.status.traffic.find(row => row.percent === 100)?.revisionName;
  if (!serving) throw new Error('Missing serving revision');
  const revision = read(['run','revisions','describe',serving,'--region=' + region], 'json(status.imageDigest)');
  const image = revision.status.imageDigest;
  if (!/@sha256:[a-f0-9]{64}$/.test(image)) throw new Error('Missing pinned image');
  const entries = jobSourceEnvironment(read, serving, region,
    /^(DB_HOST|DB_PORT|DB_NAME|DB_USER|DB_PASSWORD|CLIENT_CHAT_ENCRYPTION_KEY_BASE64|CLIENT_CHAT_ENCRYPTION_KEY_ID|CLIENT_CHAT_ENCRYPTION_KEYS_JSON|GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64|WORKSPACE_EMAIL_RELAY_URL)$/);
  const config = new Map(entries.map(entry => [entry.name, entry]));
  const required = ['DB_HOST','DB_NAME','DB_USER','DB_PASSWORD','CLIENT_CHAT_ENCRYPTION_KEY_BASE64','GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64'];
  if (required.some(name => !config.has(name))) throw new Error('Incomplete job configuration');
  const unresolved = entries.filter(entry => !entry.valueFrom && entry.value === undefined);
  if (process.argv.includes('--dry-run')) {
    console.log(JSON.stringify({ dryRun: true, job, serviceAccount: account, image, configurationNames: [...config.keys()],
      outstandingReferenceMigrations: unresolved.map(entry => entry.name) }));
    process.exit(0);
  }
  if (unresolved.length) throw new Error('Migrate source credentials first');
  const connection = config.get('DB_HOST').value?.match(/^\/cloudsql\/(ptonboard-dev:us-west3:([a-z0-9-]+))$/);
  if (!connection) throw new Error('Unexpected SQL socket');
  const instance = connection[2];
  const refs = [], plain = [];
  for (const entry of entries) {
    const ref = entry.valueFrom?.secretKeyRef;
    if (ref) {
      if (!/^[a-zA-Z0-9_-]+$/.test(ref.name) || !/^[1-9][0-9]*$/.test(ref.key)) throw new Error('Unpinned reference');
      refs.push(`${entry.name}=${ref.name}:${ref.key}`);
    } else {
      if (/[|\r\n]/.test(entry.value)) throw new Error('Invalid public setting');
      plain.push(entry.name + '=' + entry.value);
    }
  }
  plain.push('NODE_ENV=production', 'SKIP_DB_CONNECT=1', 'WORKSPACE_EMAIL_RELAY_MODE=domains', 'WORKSPACE_EMAIL_RELAY_DOMAINS=auricwell.com', 'WORKSPACE_EMAIL_RELAY_ADMIN_CONFIRMED=true');
  // The owner provisions secret-level access on the explicitly approved individual references.
 cloud(['projects','add-iam-policy-binding',project,`--member=serviceAccount:${account}`,'--role=roles/cloudsql.client',`--condition=expression=resource.name == 'projects/${project}/instances/${instance}' && resource.service == 'sqladmin.googleapis.com',title=transition-single-instance`,'--format=value(version)']);
 cloud(['run','services','add-iam-policy-binding','workspace-mail-relay',`--region=${region}`,`--member=serviceAccount:${account}`,'--role=roles/run.invoker','--format=value(version)']);
 cloud(['run','jobs','deploy',job,`--region=${region}`,`--image=${image}`,`--service-account=${account}`,`--set-cloudsql-instances=${connection[1]}`,'--command=node','--args=src/scripts/runTransitionMeetingSequence.mjs,status','--remove-secrets=TRANSITION_RUNTIME_CONFIG', '--update-secrets=' + refs.join(','), '--update-env-vars=^|^' + plain.join('|'),'--tasks=1','--parallelism=1','--max-retries=0','--task-timeout=300s','--memory=512Mi','--cpu=1','--format=value(metadata.name)']);
  console.log(JSON.stringify({provisioned:true, job, serviceAccount:account, mode:'status'}));
} catch {
  console.error('Transition job provisioning failed. Verify pinned bindings, scoped IAM and public configuration.');
  process.exitCode = 1;
}
