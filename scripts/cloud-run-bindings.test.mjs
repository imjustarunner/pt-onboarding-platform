import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateBindings, needsSecretReference } from './cloud-run-bindings.mjs';
import { preserveSecretReferences } from './preserve-deploy-secrets.mjs';

const ref = key => ({ name: 'DB_PASSWORD', valueFrom: { secretKeyRef: { name: 'database-credential', key } } });
test('binding inventory requires a pinned version and an unambiguous source', () => {
  assert.deepEqual(validateBindings([ref('2'), { name: 'RECAPTCHA_SITE_KEY' }], ['DB_PASSWORD']), ['DB_PASSWORD']);
  for (const rows of [[], [ref('latest')], [ref('2'), ref('3')], [{ ...ref('2'), value: 'synthetic' }],
    [{ name: 'DB_HOST' }], [{ name: 'DB_PASSWORD' }]]) assert.throws(() => validateBindings(rows, ['DB_PASSWORD']));
});
test('opaque credentials and future key rings cannot be copied as plaintext', () => {
  for (const name of ['GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64','BILLING_LOOKUP_HMAC_KEY_BASE64',
    'CLIENT_CHAT_ENCRYPTION_KEYS_JSON','FAMILY_BILLING_PREVIOUS_KEYS_JSON','VONAGE_PRIVATE_KEY',
    'CLAIM_MD_ACCOUNT_KEY','JWT_SECRET','TWILIO_AUTH_TOKEN','STRIPE_SECRET_KEY','NEW_PROVIDER_API_KEY']) {
    assert.throws(() => validateBindings([{ name }]), new RegExp(name));
    assert.throws(() => preserveSecretReferences('^|^' + name + '=synthetic-private-material', []),
      error => !error.message.includes('synthetic-private-material'));
  }
});
test('backend deployment reads projected fields and never imports runtime credential bytes from GitHub', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy-backend.yml', import.meta.url),'utf8');
  const deploy = workflow.split('      - name: Deploy to Cloud Run\n')[1].split('      - name: Candidate health gate')[0];
  for (const [, name] of deploy.matchAll(/\$\{\{ secrets\.([A-Z0-9_]+)/g)) assert.equal(needsSecretReference(name), false, name);
  assert.match(deploy,/SECRET_NAMES=\$\(node scripts\/cloud-run-bindings.mjs\)/);
  assert.doesNotMatch(workflow,/--format=json(?:\s|$)|--format=export|table\([^)]*textPayload/);
});

test('deployment and job allowlists reject unfamiliar credential bundle names without echoing values', async () => {
  const { allowedBackendUpdates, validateJobBindings } = await import('./cloud-run-bindings.mjs');
  assert.throws(() => preserveSecretReferences('^|^DB_DSN=synthetic', [], allowedBackendUpdates), /Unreviewed/);
  assert.throws(() => validateJobBindings([ref('1'), { ...ref('2'), name:'CLINICAL_DB_PASSWORD' },
    {name:'DB_DSN',value:'synthetic'}]), /Secret Manager migration required for DB_DSN/);
  assert.throws(() => validateJobBindings([ref('1'), { ...ref('2'), name:'CLINICAL_DB_PASSWORD' },
    {name:'DB_CONNECTION_BUNDLE',value:'synthetic'}]), /Unreviewed/);
  assert.equal(preserveSecretReferences('^|^NODE_ENV=production|APP_BUILD_ID=test', [], allowedBackendUpdates),
    '^|^NODE_ENV=production|APP_BUILD_ID=test');
});

test('job configuration reader projects values for reviewed public names only', async () => {
  const { jobSourceEnvironment } = await import('./cloud-run-bindings.mjs');
  const proj = env => ({spec:{containers:{env}}});
  const calls = [];
  const call = (args,format) => {
    calls.push({args,format});
    return args[2] === 'describe'
      ? [proj({name:'DB_HOST'}),proj({name:'DB_PASSWORD'}),proj({name:'DB_NEW_BUNDLE'}),proj({name:'JWT_SECRET'})]
      : [proj({name:'DB_HOST',value:'synthetic-host'})];
  };
  const env = jobSourceEnvironment(call,'onboarding-backend-test','us-west3',/^DB_/);
  assert.deepEqual(env,[{name:'DB_HOST',value:'synthetic-host'},{name:'DB_PASSWORD'},{name:'DB_NEW_BUNDLE'}]);
  assert.equal(calls[0].format,'json(spec.containers.env.name,spec.containers.env.valueFrom.secretKeyRef)');
  assert.match(calls[1].args.at(-1),/env.name=DB_HOST\)$/);
  assert.doesNotMatch(calls[1].args.join(' '),/PASSWORD|BUNDLE|JWT_SECRET/);
});

test('revision build diagnostic checks the resource and field and suppresses raw errors', async () => {
  const { revisionBuild } = await import('./read-revision-build.mjs');
  const revision = 'onboarding-backend-synthetic';
  const row = (name,value) => [{metadata:{name:revision},spec:{containers:{env:{name,value}}}}];
  const sha = 'a'.repeat(40);
  assert.equal(revisionBuild(revision, () => JSON.stringify(row('APP_BUILD_ID',sha))),sha);
  for (const read of [() => JSON.stringify(row('DB_PASSWORD',sha)), () => JSON.stringify(row('APP_BUILD_ID','synthetic-private')),
    () => { throw Error('synthetic-private'); }]) {
    assert.throws(() => revisionBuild(revision,read), /^Error: Unable to verify the revision build ID$/);
  }
});

test('transition provisioning replaces the bundle with individual pins without accessing payloads', async () => {
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(join(tmpdir(),'pt-transition-fixture-'));
  try {
    const client = join(dir,'gcloud');
    fs.writeFileSync(client, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.TEST_CALLS,JSON.stringify(args)+'\\n');
const mode = args.slice(0,3).join(' ');
const secretNames = ['DB_PASSWORD','CLIENT_CHAT_ENCRYPTION_KEY_BASE64','GOOGLE_WORKSPACE_SERVICE_ACCOUNT_JSON_BASE64'];
const publicValues = {DB_HOST:'/cloudsql/ptonboard-dev:us-west3:fixture',DB_NAME:'fixture',DB_USER:'fixture'};
const envRow = env => ({spec:{containers:{env}}});
let data={};
if(mode==='run services describe') data={status:{traffic:[{percent:100,revisionName:'onboarding-backend-fixture'}]}};
if(mode==='run revisions describe' && !args.some(a=>a.startsWith('--flatten'))) data={status:{imageDigest:'fixture@sha256:'+'a'.repeat(64)}};
if(mode==='run revisions describe' && args.some(a=>a.startsWith('--flatten'))) data=[...Object.keys(publicValues).map(name=>envRow({name})),
 ...secretNames.map(name=>envRow(process.env.TEST_DIRECT ? {name} : {name,valueFrom:{secretKeyRef:{name,key:'2'}}}))];
if(mode==='run revisions list') data=Object.entries(publicValues).map(([name,value])=>envRow({name,value}));
process.stdout.write(JSON.stringify(data));`,{mode:0o700});
    const calls = join(dir,'calls.jsonl');
    const script = new URL('../backend/src/scripts/configureTransitionRuntime.mjs',import.meta.url).pathname;
    const run = (flags, direct) => {
      fs.writeFileSync(calls,'');
      const result=spawnSync(process.execPath,[script,...flags],{encoding:'utf8',
        env:{PATH:dir,TEST_CALLS:calls,TEST_DIRECT:direct?'yes':''}});
      return { result, calls:fs.readFileSync(calls,'utf8').trim().split('\n').map(JSON.parse) };
    };
    const preview=run(['--dry-run'],true);
    assert.equal(preview.result.status,0);
    assert.equal(JSON.parse(preview.result.stdout).outstandingReferenceMigrations.length,3);
    const blocked=run([],true);
    assert.equal(blocked.result.status,1);
    for (const attempt of [preview,blocked]) assert.ok(attempt.calls.every(c=>['describe','list'].includes(c[2])));
    const applied=run([],false);
    assert.equal(applied.result.status,0);
    assert.ok(applied.calls.every(c=>c[0]!=='secrets'));
    const deploy=applied.calls.find(c=>c.slice(0,3).join(' ')==='run jobs deploy');
    assert.ok(deploy.includes('--remove-secrets=TRANSITION_RUNTIME_CONFIG'));
    assert.match(deploy.find(a=>a.startsWith('--update-secrets=')),/DB_PASSWORD=DB_PASSWORD:2/);
    assert.equal(deploy.filter(a=>a.startsWith('--update-env-vars=')).length,1);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
