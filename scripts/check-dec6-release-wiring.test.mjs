import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../.github/workflows/'+name,import.meta.url),'utf8');
test('service container expressions remain in an allowed step environment',()=>{
 const source=read('provider-referrals-release.yml').split('  dec6-backend:')[1].split('  dec6-frontend:')[0];
 const jobEnvironment=source.split('    env:')[1].split('    steps:')[0];assert(!jobEnvironment.includes('job.services'));
 const bridge=source.split('      - name: Bridge the owned MySQL service')[1].split('      - name:')[0];
 assert(bridge.includes('${{ job.services.mysql.id }}'));assert(bridge.includes('${{ job.services.mysql.ports[3306] }}'));assert(bridge.includes('GITHUB_ENV'));
});
test('a release gate change triggers both paired deployments',()=>{
 for(const file of ['deploy-backend.yml','deploy-frontend.yml']){const triggers=read(file).split('  workflow_dispatch:')[0];for(const path of ['.github/workflows/provider-referrals-release.yml','scripts/execute-dec6-release-schema.mjs','scripts/check-dec6-release-*.mjs','scripts/release/dec6-migration-manifest.json'])assert(triggers.includes("'"+path+"'"));}
});
test('schema gate runs after exact-main validation and before worker deployment',()=>{
 const source=read('deploy-backend.yml');const validators=source.indexOf('      - name: Require all main validations');const schema=source.indexOf('      - name: Require Dec 6 schema readiness');const deploy=source.indexOf('      - name: Deploy to Cloud Run');assert(validators>=0&&validators<schema&&schema<deploy);
 const receipts=source.split('      - name: Preserve Dec 6 schema execution receipts')[1].split('      - name:')[0];assert(receipts.includes('if: always()'));assert(receipts.includes('actions/upload-artifact@v4'));
});
test('new acceptance work runs in separate parallel jobs',()=>{
 const source=read('provider-referrals-release.yml');assert(source.includes('\n  dec6-backend:\n'));assert(source.includes('\n  dec6-frontend:\n'));const added=source.split('  dec6-backend:')[1];assert(!added.includes('    needs:'));
});

test('database readiness waits for the last fixture socket when it starts late', async () => {
 const {mkdtemp,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {createServer}=await import('node:net');const {spawn}=await import('node:child_process');
 const dir=await mkdtemp(join(tmpdir(),'pt-ci-socket-wait-'));const servers=[];
 const keys=['MEETING_COMMUNICATIONS_TEST_SOCKET','MEETING_RESERVATIONS_TEST_SOCKET','SCHOOL_FAMILY_TEST_SOCKET','NOTE_CONTEXT_TEST_SOCKET','CONVERSA_TEST_MYSQL_SOCKET'];const env={...process.env};for(const [i,key]of keys.entries())env[key]=join(dir,String(i)+'.sock');
 const listen=async key=>{const server=createServer(socket=>socket.end());servers.push(server);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(env[key],resolve);});};
 try {
  for(const key of keys.slice(0,4))await listen(key);
  const source=fs.readFileSync(new URL('../.github/workflows/provider-referrals-release.yml',import.meta.url),'utf8');const from=source.indexOf('          for count in {1..40}; do',source.indexOf('  dec6-backend:'));const to=source.indexOf('          google-chrome --version',from);assert(from>0&&to>from);const script=source.slice(from,to);
  const child=spawn('bash',['-e','-c',script],{env,stdio:'pipe'});const exited=new Promise(resolve=>child.once('exit',resolve));
  let finished=false;exited.then(()=>{finished=true;});await new Promise(resolve=>setTimeout(resolve,120));assert.equal(finished,false,'Readiness must wait for the fifth socket');
  await listen(keys[4]);assert.equal(await exited,0);
 }finally{await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))));await rm(dir,{recursive:true});}
});
