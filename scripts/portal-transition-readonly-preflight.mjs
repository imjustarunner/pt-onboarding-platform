import {spawnSync} from 'node:child_process';
import fs from 'node:fs';import {pathToFileURL} from 'node:url';
const child="console.log('PREFLIGHT_PHASE=bootstrap');const block=()=>{throw Error('READ_ONLY_PREFLIGHT_NETWORK_BLOCKED')};globalThis.fetch=block;for(const name of ['node:http','node:https']){const transport=(await import(name)).default;transport.request=block;transport.get=block;}(await import('node:module')).syncBuiltinESMExports();const mysql=(await import('mysql2/promise')).default;const create=mysql.createPool;let enforced=0;\nmysql.createPool=function(...args){const p=create.apply(this,args),native=p.pool.getConnection.bind(p.pool);p.pool.getConnection=function(callback){native((error,c)=>{if(error)return callback(error);c.query('SET SESSION TRANSACTION READ ONLY',failure=>{if(failure){c.destroy();return callback(failure);}enforced++;if(enforced===1)console.log('READ_ONLY_CONNECTION_ESTABLISHED=1');callback(null,c);});});};return p;};\nprocess.once('exit',()=>console.log('READ_ONLY_CONNECTIONS='+enforced));\nconsole.log('PREFLIGHT_PHASE=load_database');const {default:db}=await import('./src/config/database.js');console.log('PREFLIGHT_PHASE=load_services');const {transitionSupportSender}=await import('./src/services/portalTransitionCampaign.service.js');\nconst {transitionPractice}=await import('./src/services/portalTransitionCampaignPolicy.js');const {clientTextPrograms}=await import('./src/services/clientTextConsent.service.js');\nconst {getEmailSendingMode,isEmailNotificationsEnabled,emailRequiresAdminApproval}=await import('./src/services/emailSettings.service.js');\nconsole.log('PREFLIGHT_PHASE=database_connect');const [agencies]=await db.execute(\"SELECT id,COALESCE(NULLIF(slug,''),portal_url) AS slug FROM agencies WHERE is_active=1 AND COALESCE(is_archived,0)=0 AND organization_type='agency' AND LOWER(COALESCE(NULLIF(slug,''),portal_url)) IN ('itsco','nlu','nextlevelup','nextleveluplcc','next-level-up')\");\nconst configuration={};for(const key of ['itsco','nlu']){const matches=agencies.filter(a=>transitionPractice(a.slug)?.key===key);let status={sharedSupportSenderReady:false,registeredTextServicesReady:false,automatedEmailAllowed:false};try{if(matches.length!==1)throw Error('ambiguous');const a=matches[0];await transitionSupportSender(a.id,a.slug,db);status.sharedSupportSenderReady=true;const programs=await clientTextPrograms(a.id);status.registeredTextServicesReady=!!programs.reminders&&!!programs.care&&programs.reminders.scope===programs.care.scope&&programs.reminders.registration?.campaignId===programs.care.registration?.campaignId&&programs.reminders.registration?.brandId===programs.care.registration?.brandId;status.automatedEmailAllowed=(await getEmailSendingMode())!=='manual_only'&&await isEmailNotificationsEnabled({agencyId:a.id,source:'auto'})&&!await emailRequiresAdminApproval({agencyId:a.id,templateType:'portal_transition_campaign'});}catch{}configuration[key]=status;}\nconsole.log('PREFLIGHT_PHASE=global_configuration');console.log('TRANSITION_CONFIG='+JSON.stringify(configuration));console.log('PREFLIGHT_PHASE=recipient_readiness');await import('./src/scripts/portalTransitionCampaignStatus.mjs');";
const bools=['sharedSupportSenderReady','registeredTextServicesReady','automatedEmailAllowed'];
const allowedConfig=new Set(['NOTIFYRE_ENABLED','NOTIFYRE_BAA_REFERENCE','NOTIFYRE_CLIENT_CAMPAIGNS_JSON','EMAIL_SENDING_MODE','EMAIL_NOTIFICATIONS_ENABLED']);
export function readonlyEnvironment(config,original={}){
 if(!config||!config.values||!config.secretReferences)throw Error('runtime_metadata_missing');
 const env={...original};for(const [name,value]of Object.entries(config.values)){if(!allowedConfig.has(name)||typeof value!=='string')throw Error('runtime_metadata_invalid');env[name]=value;}
 // These are non-credentials. They establish configured-reference presence only.
 // The child has no outbound HTTP and cannot send or validate carrier delivery.
 for(const name of ['NOTIFYRE_API_TOKEN','NOTIFYRE_WEBHOOK_SECRET']){
  if(config.secretReferences[name]===true)env[name]='CONFIGURED_REFERENCE_ONLY_NO_OUTBOUND_TRANSPORT';else delete env[name];
 }
 env.PORTAL_TRANSITION_CAMPAIGN_ENABLED='false';env.SKIP_DB_CONNECT='1';env.SKIP_CLINICAL_DB_CONNECT='1';return env;
}
export function sanitizePreflightResult(result){
 try{
  if(result.status!==0)throw Error('child_exit_failed');
  if(!/READ_ONLY_CONNECTIONS=[1-9][0-9]*/.test(result.stdout))throw Error('read_only_marker_missing');
  const start=result.stdout.indexOf('{\n  "readOnly": true'),end=result.stdout.lastIndexOf('\n}')+2;if(start<0||end<start)throw Error('aggregate_missing');
  const value=JSON.parse(result.stdout.slice(start,end));
  if(value.readOnly!==true||value.enabled!==false||value.schedule?.totalPerWindow!==50||value.schedule?.timeZone!=='America/Denver'||JSON.stringify(value.schedule.localTimes)!==JSON.stringify(['09:00','15:00']))throw Error('preflight_scope_mismatch');
  const safe={event:'portal_transition_release_preflight',readOnly:true,sessionReadOnlyEnforced:true,enabled:false,schedule:{timeZone:'America/Denver',localTimes:['09:00','15:00'],totalPerWindow:50},readiness:{},queue:[],windows:[]};
  for(const [practice,c]of Object.entries(value.readiness)){
   if(!['itsco','nlu'].includes(practice)||Object.keys(c).sort().join(',')!=='eligible,held,ready'||![c.eligible,c.ready,...Object.values(c.held)].every(x=>Number.isSafeInteger(x)&&x>=0)||!Object.keys(c.held).every(k=>/^[a-z_]{1,100}$/.test(k)))throw Error('aggregate_invalid');
   safe.readiness[practice]={eligible:c.eligible,ready:c.ready,held:{...c.held}};
  }
  for(const row of value.queue){if(!Number.isSafeInteger(Number(row.count))||!Number.isSafeInteger(row.agency_id)||!/^[a-z_]{1,30}$/.test(row.state))throw Error('queue_invalid');safe.queue.push({agencyId:row.agency_id,state:row.state,count:Number(row.count)});}
  for(const row of value.windows){if(!/^[0-9:-]{13}$/.test(row.window_key)||!Number.isSafeInteger(row.attempts))throw Error('window_invalid');safe.windows.push({window:row.window_key,attempts:row.attempts,completed:!!row.completed_at});}
  const match=result.stdout.match(/^TRANSITION_CONFIG=(.+)$/m);if(!match)throw Error('configuration_missing');const configuration=JSON.parse(match[1]);
  if(Object.keys(configuration).sort().join(',')!=='itsco,nlu'||!Object.values(configuration).every(c=>Object.keys(c).sort().join(',')===[...bools].sort().join(',')&&Object.values(c).every(v=>typeof v==='boolean')))throw Error('configuration_invalid');
  safe.configuration=configuration;safe.transportCredentialCheck='Configured Secret Manager reference presence only; no payload inspection or live provider request';return safe;
 }catch(error){
  const allowed=['child_exit_failed','read_only_marker_missing','aggregate_missing','preflight_scope_mismatch','aggregate_invalid','queue_invalid','window_invalid','configuration_missing','configuration_invalid'];
  const codes=['ER_ACCESS_DENIED_ERROR','ER_BAD_FIELD_ERROR','ER_NO_SUCH_TABLE','ER_CANT_EXECUTE_IN_READ_ONLY_TRANSACTION','ER_OPTION_PREVENTS_STATEMENT','ECONNREFUSED','ETIMEDOUT','ERR_MODULE_NOT_FOUND','READ_ONLY_PREFLIGHT_NETWORK_BLOCKED','ECONNRESET','ENOTFOUND','EHOSTUNREACH','PROTOCOL_CONNECTION_LOST','ER_HOST_NOT_PRIVILEGED','ER_HANDSHAKE_ERROR'];
  const phases=['bootstrap','load_database','load_services','database_connect','global_configuration','recipient_readiness'];
  const phase=[...(result.stdout||'').matchAll(/^PREFLIGHT_PHASE=([a-z_]+)$/gm)].map(x=>x[1]).filter(x=>phases.includes(x)).at(-1)||null;
  const configurationNames=['FAMILY_BILLING_ENCRYPTION_KEY_BASE64','FAMILY_BILLING_ENCRYPTION_KEY_ID','JWT_SECRET','DB_PASSWORD','NOTIFYRE_API_TOKEN','GOOGLE_APPLICATION_CREDENTIALS'];
  return{event:'portal_transition_release_preflight',readOnly:true,ready:false,reason:allowed.includes(error.message)?error.message:'aggregate_preflight_unavailable',knownFailureCode:codes.find(code=>((result.stderr||'')+(result.stdout||'')).includes(code)||result.error?.code===code)||null,diagnostic:{lastPhase:phase,readOnlyConnectionEstablished:/^READ_ONLY_CONNECTION_ESTABLISHED=1$/m.test(result.stdout||''),childExitStatus:Number.isSafeInteger(result.status)?result.status:null,terminationSignal:['SIGTERM','SIGKILL'].includes(result.signal)?result.signal:null,timedOut:result.error?.code==='ETIMEDOUT',configurationNameMentioned:configurationNames.find(name=>(result.stderr||'').includes(name))||null}};
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const env=readonlyEnvironment(JSON.parse(fs.readFileSync(process.env.TRANSITION_RUNTIME_METADATA_FILE,'utf8')),process.env);
  if(env.DB_HOST!=='127.0.0.1'||env.DB_PORT!=='15306'||env.DB_NAME!=='onboarding_stage')throw Error('approved_target_required');
  const result=spawnSync(process.execPath,['--input-type=module','-e',child],{encoding:'utf8',timeout:240000,maxBuffer:1048576,env});
  const safe=sanitizePreflightResult(result);fs.writeFileSync(process.env.TRANSITION_SAFE_RESULT_FILE,JSON.stringify(safe,null,2)+'\n');console.log(JSON.stringify(safe));if(!safe.sessionReadOnlyEnforced)process.exitCode=1;
 }catch{console.error('Read-only readiness setup unavailable; campaign remains disabled.');process.exitCode=1;}
}
