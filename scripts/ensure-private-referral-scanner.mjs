import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url)),sha=process.argv[2];assert.match(sha||'',/^[a-f0-9]{40}$/);
const project='ptonboard-dev',region='us-west3',job='private-paper-packet-scan';
const cloud=(args,fields)=>JSON.parse(execFileSync('gcloud',[...args,'--project='+project,'--region='+region,'--format=json('+fields+')'],{encoding:'utf8',maxBuffer:2*1024*1024}));
const files=new Set(),pending=['backend/src/scripts/scanPrivatePaperPacket.js','backend/package-lock.json','backend/Dockerfile.packet-scanner','backend/clamd.conf'];
while(pending.length){const relative=pending.pop();if(files.has(relative))continue;assert.ok(!relative.startsWith('..')&&!path.isAbsolute(relative));files.add(relative);const source=fs.readFileSync(path.join(root,relative));if(!/\.m?js$/.test(relative))continue;
 for(const m of source.toString().matchAll(/(?:from\s*|import\s*(?:\(\s*)?|new URL\(\s*)['"]([^'"]+)['"]/g))if(m[1].startsWith('.')){const dependency=path.normalize(path.join(path.dirname(relative),m[1]));if(fs.existsSync(path.join(root,dependency))&&fs.statSync(path.join(root,dependency)).isFile())pending.push(dependency);}
}
const hash=createHash('sha256');for(const file of [...files].sort())hash.update(file).update('\0').update(fs.readFileSync(path.join(root,file))).update('\0');const fingerprint=hash.digest('hex');
const fields='metadata.labels,spec.template.spec.template.spec.serviceAccountName,spec.template.spec.template.spec.containers[0].image';
const before=cloud(['run','jobs','describe',job],fields);const spec=x=>x.spec.template.spec.template.spec;
const identity=spec(before).serviceAccountName;assert.ok(identity);
const readRefs=()=>cloud(['run','jobs','describe',job,'--flatten=spec.template.spec.template.spec.containers[].env[]'],'spec.template.spec.template.spec.containers.env.name,spec.template.spec.template.spec.containers.env.valueFrom').map(x=>spec(x).containers.env).sort((a,b)=>a.name.localeCompare(b.name));
const refs=readRefs();assert.ok(refs.some(e=>['REFERRAL_KMS_KEY','DOCUMENTS_KMS_KEY'].includes(e.name)),'Existing private worker encryption key reference is required');
const labels=before.metadata.labels||{};let image=spec(before).containers[0].image,reused=labels['referral-scanner-source']===fingerprint.slice(0,40);
if(!reused){
 const service=cloud(['run','services','describe','onboarding-backend'],'status.traffic,status.url');const traffic=service.status.traffic.filter(t=>t.percent>0);assert.equal(traffic.length,1);assert.equal(traffic[0].percent,100);
 const publicVersion=await fetch(service.status.url+'/api/app-version',{cache:'no-store'}).then(r=>{assert.ok(r.ok);return r.json();});assert.ok(publicVersion.ready&&publicVersion.buildId===sha);
 const revision=cloud(['run','revisions','describe',traffic[0].revisionName],'status.imageDigest');const base=revision.status.imageDigest;assert.match(base,/@sha256:[a-f0-9]{64}$/);
 const context=fs.mkdtempSync(path.join(os.tmpdir(),'referral-scanner-image-'));const tag=region+'-docker.pkg.dev/'+project+'/private-packet-scanner/worker:referral-'+fingerprint.slice(0,40);
 try{fs.mkdirSync(path.join(context,'backend'));fs.copyFileSync(path.join(root,'backend/Dockerfile.packet-scanner'),path.join(context,'Dockerfile'));fs.copyFileSync(path.join(root,'backend/clamd.conf'),path.join(context,'backend/clamd.conf'));
  for(const args of [['build','--build-arg','APP_IMAGE='+base,'-t',tag,context],['push',tag]]){const p=spawnSync('docker',args,{stdio:'inherit'});assert.equal(p.status,0,'Private scanner image operation failed');}
  image=execFileSync('docker',['inspect','--format={{index .RepoDigests 0}}',tag],{encoding:'utf8'}).trim();assert.match(image,/@sha256:[a-f0-9]{64}$/);
  execFileSync('gcloud',['run','jobs','update',job,'--project='+project,'--region='+region,'--image='+image,'--quiet','--format=value(metadata.name)'],{stdio:'inherit'});
 }finally{fs.rmSync(context,{recursive:true});}
}
const after=cloud(['run','jobs','describe',job],fields);assert.equal(spec(after).serviceAccountName,identity);assert.deepEqual(readRefs(),refs);assert.equal(spec(after).containers[0].image,image);
// Execution overrides are scoped to this synthetic execution, not saved job config.
execFileSync('gcloud',['run','jobs','execute',job,'--project='+project,'--region='+region,'--update-env-vars=PACKET_SCAN_SELF_TEST=1,REFERRAL_SCAN_READINESS=1','--wait','--quiet','--format=value(metadata.name)'],{stdio:'inherit',timeout:600000});
if(!reused)execFileSync('gcloud',['run','jobs','update',job,'--project='+project,'--region='+region,'--update-labels=referral-scanner-source='+fingerprint.slice(0,40),'--quiet','--format=value(metadata.name)'],{stdio:'inherit'});
console.log(JSON.stringify({event:'private_referral_worker_release_gate',passed:true,sourceFingerprint:fingerprint,image,reusedExistingImage:reused,runtimeIdentityAndConfigurationPreserved:true,syntheticHandlerKmsAntivirusAndAuditVerified:true,persistentRowsWritten:0}));
