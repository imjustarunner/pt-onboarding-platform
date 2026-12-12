import { jobSourceEnvironment, validateJobBindings } from './cloud-run-bindings.mjs';
// Review by default. --apply builds and enables the private, on-demand worker.
// Secrets stay in memory or a mode-0600 file that is removed before exit.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,copyFileSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const project=process.env.GCP_PROJECT_ID||'ptonboard-dev',region=process.env.GCP_REGION||'us-west3',name='private-paper-packet-scan';
const run=(args,format='json')=>{
 const result=spawnSync('gcloud',[...args,`--project=${project}`,'--quiet',`--format=${format}`],{env:{...process.env,CLOUDSDK_CORE_DISABLE_FILE_LOGGING:'true',CLOUDSDK_CORE_LOG_HTTP:'false'},encoding:'utf8',maxBuffer:15*1024*1024});
 if(result.status!==0){
  throw Error(`Cloud operation failed: ${args.slice(0,3).join(' ')}. No credential values were printed.`);
 }
 // builds submit streams build progress before its final formatted response.
 // Its successful exit is sufficient; the caller does not consume that result.
 if(args[0]==='builds'&&args[1]==='submit')return;
 return format.startsWith('json')?JSON.parse(result.stdout||'{}'):result.stdout.trim();
};
let dir;
try {
 const service=run(['run','services','describe','onboarding-backend',`--region=${region}`],'json(status.traffic)');
 const serving=service.status.traffic.find(row=>row.percent===100)?.revisionName;
 if(!serving)throw Error('One serving backend revision is required.');
 const revision=run(['run','revisions','describe',serving,`--region=${region}`],
  'json(spec.serviceAccountName,spec.containers[0].image,metadata.annotations,status.imageDigest)');
 const spec=revision.spec,container=spec.containers[0],sa=spec.serviceAccountName;
 const sourceEnv=jobSourceEnvironment(run,serving,region,/^(PRIVATE_PACKET_SCAN_JOB$|APP_BUILD_ID$|DB_|CLINICAL_DB_|GCS_PROJECT_ID$|PTONBOARDFILES$|REFERRAL_KMS_KEY$|DOCUMENTS_KMS_KEY$|GOOGLE_CLOUD_PROJECT$|CLIENT_CHAT_ENCRYPTION_)/);
 const selected=sourceEnv.filter(entry=>!['APP_BUILD_ID','PRIVATE_PACKET_SCAN_JOB'].includes(entry.name));
 for (let i=selected.length-1;i>=0;i--) if(['DB_CONNECTION_LIMIT','CLINICAL_DB_CONNECTION_LIMIT'].includes(selected[i].name))selected.splice(i,1);
 selected.push({name:'NODE_ENV',value:'production'},{name:'DB_CONNECTION_LIMIT',value:'2'},{name:'CLINICAL_DB_CONNECTION_LIMIT',value:'2'});
 if(!sa||!selected.some(e=>e.name==='DB_PASSWORD')||!selected.some(e=>e.name==='PTONBOARDFILES'))throw Error('Worker storage/database configuration is incomplete.');
 if (process.argv.includes('--apply')) validateJobBindings(selected);
 const annotations=Object.fromEntries(Object.entries(revision.metadata.annotations||{}).filter(([k])=>['run.googleapis.com/cloudsql-instances','run.googleapis.com/vpc-access-connector','run.googleapis.com/vpc-access-egress','run.googleapis.com/network-interfaces'].includes(k)));
 const preparedImage=process.argv.find(arg=>arg.startsWith('--image='))?.slice('--image='.length);
 if(preparedImage && !preparedImage.startsWith(`${region}-docker.pkg.dev/${project}/private-packet-scanner/worker@sha256:`))throw Error('Prepared image must be an immutable digest in the dedicated scanner repository.');
 const image=preparedImage||`${region}-docker.pkg.dev/${project}/private-packet-scanner/worker:${serving}`;
 const resource=`projects/${project}/locations/${region}/jobs/${name}`;
 const mainBackendConfigurationNeeded=sourceEnv.find(row=>row.name==='PRIVATE_PACKET_SCAN_JOB')?.value!==resource;
 if(!process.argv.includes('--apply')){
  console.log(JSON.stringify({job:name,sourceRevision:serving,cpu:1,memory:'4Gi',timeoutSeconds:300,retries:0,schedule:null,publicEndpoint:false,mainBackendChanged:false,mainBackendConfigurationNeeded,estimatedComputePerMinuteUSD:0.001872,apply:false}));
 } else {
  dir=mkdtempSync(join(tmpdir(),'private-packet-scanner-'));mkdirSync(join(dir,'backend'));
  copyFileSync(resolve('backend/Dockerfile.packet-scanner'),join(dir,'Dockerfile'));
  copyFileSync(resolve('backend/clamd.conf'),join(dir,'backend/clamd.conf'));
  const build={serviceAccount:`projects/${project}/serviceAccounts/packet-scanner-builder@${project}.iam.gserviceaccount.com`,logsBucket:`gs://${project}-private-packet-scanner-builds`,options:{logging:'GCS_ONLY'},steps:[{name:'gcr.io/cloud-builders/docker',args:['build','--build-arg',`APP_IMAGE=${revision.status.imageDigest||container.image}`,'-t',image,'.']}],images:[image],timeout:'1200s'};
  writeFileSync(join(dir,'build.json'),JSON.stringify(build),{mode:0o600});
  if(!preparedImage)run(['builds','submit',dir,`--config=${join(dir,'build.json')}`,`--gcs-source-staging-dir=gs://${project}-private-packet-scanner-builds/source`]);
  const job={apiVersion:'run.googleapis.com/v1',kind:'Job',metadata:{name},spec:{template:{metadata:{annotations},spec:{taskCount:1,parallelism:1,template:{spec:{serviceAccountName:sa,maxRetries:0,timeoutSeconds:'300',containers:[{name:'scanner',image,env:selected,resources:{limits:{cpu:'1',memory:'4Gi'}}}]}}}}}};
  writeFileSync(join(dir,'job.json'),JSON.stringify(job),{mode:0o600});
  run(['run','jobs','replace',join(dir,'job.json'),`--region=${region}`]);
  run(['run','jobs','add-iam-policy-binding',name,`--region=${region}`,`--member=serviceAccount:${sa}`,'--role=roles/run.jobsExecutorWithOverrides']);
  // Refreshing the worker image must not create/promote another backend
  // revision when the existing job reference is already correct.
  if(mainBackendConfigurationNeeded){
  const tag='packet-scan-config-check';
  run(['run','services','update','onboarding-backend',`--region=${region}`,'--no-traffic',`--tag=${tag}`,`--update-env-vars=PRIVATE_PACKET_SCAN_JOB=${resource}`],'json(status.traffic)');
  const updated=run(['run','services','describe','onboarding-backend',`--region=${region}`],'json(status.traffic)');
  const candidate=updated.status?.traffic?.find(row=>row.tag===tag);
  if(!candidate?.url||!candidate.revisionName)throw Error('Scanner configuration preview is unavailable; traffic was not changed.');
  const expectedBuild=sourceEnv.find(row=>row.name==='APP_BUILD_ID')?.value;
  let healthy=false;
  for(let attempt=0;attempt<16;attempt++){
   try{const response=await fetch(`${candidate.url}/api/app-version`,{signal:AbortSignal.timeout(15000)});const value=await response.json();healthy=response.ok&&value.ready===true&&(!expectedBuild||value.buildId===expectedBuild);}catch{}
   if(healthy)break;
   await new Promise(resolve=>setTimeout(resolve,5000));
  }
  if(!healthy)throw Error('Scanner configuration health check failed; traffic was not changed.');
  run(['run','services','update-traffic','onboarding-backend',`--region=${region}`,`--to-revisions=${candidate.revisionName}=100`,`--remove-tags=${tag}`],'json(status.traffic)');
  }
  console.log(JSON.stringify({job:name,enabled:true,cpu:1,memory:'4Gi',sourceRevision:serving,mainBackendConfigurationChanged:mainBackendConfigurationNeeded,mainBackendResourcesChanged:false,realPatientFilesRead:false}));
 }
} catch(e){console.error('Job provisioning failed. Verify pinned bindings, service configuration and IAM.');process.exitCode=1;}finally{if(dir)rmSync(dir,{recursive:true,force:true});}
