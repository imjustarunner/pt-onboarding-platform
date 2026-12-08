import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadSource,plain} from './source-fixture.mjs';
import * as attempt from '../../src/services/clinicalSmsAttempt.service.js';
import * as perfIsolation from '../../src/utils/perfIsolation.js';
import * as identity from '../../src/utils/smsThreadIdentity.js';
import * as intents from '../../src/services/conversaSendIntent.service.js';
import {DatabaseSync} from 'node:sqlite';

async function fixture({writeFailures=0,createFailure=false,projectionFailure=false,providerError=null,denied=false,intentDatabase=null}={}) {
  const events=[]; let writes=0;
  const {sendClinicalSms}=await loadSource('services/clinicalSmsSend.service.js',{
    './clinicalSmsAttempt.service.js':attempt,
    './conversaSendIntent.service.js':intents,
    '../config/database.js':{default:intentDatabase},
    './providerSmsRelayIdentity.service.js':{resolveRelayFamily:async (_,phone)=>({phone,guardianUserId:90})},
    './clinicalSmsAccess.service.js':{assertClinicalSmsRecipient:async()=>{if(denied)throw Object.assign(Error('Denied'),{status:403});},staffSmsIdentity:(_,body)=>({body,senderFirstName:'Fixture'})},
    '../utils/smsThreadIdentity.js':identity,
    '../models/User.model.js':{default:{findById:async()=>({id:7}),getAgencies:async()=>[{id:2}]}},
    '../models/Client.model.js':{default:{findById:async()=>({id:4,agency_id:2,contact_phone:'+12025550100'})}},
    '../models/MessageLog.model.js':{default:{createOutbound:async row=>{events.push(['create',row]);if(createFailure)throw Error('Synthetic DB loss');return {id:42};},normalizePhone:x=>x,recordClinicalSmsOutcome:async(id,outcome)=>{events.push(['record',outcome]);if(++writes<=writeFailures)throw Error('Synthetic write loss');return {id,delivery_status:outcome.outcome==='accepted'?'sent':'unknown'};}}},
    '../models/UserCallSettings.model.js':{default:{getByUserId:async()=>({})}},
    '../models/SmsThreadEscalation.model.js':{default:{findActive:async()=>null,resolveActive:async()=>{}}},
    '../models/AgencyContact.model.js':{default:{findByPhone:async()=>null}},
    './notificationGatekeeper.service.js':{default:{decideChannels:async()=>({})}},
    './vonage.service.js':{default:{sendSms:async()=>{events.push(['carrier']);if(providerError)throw providerError;return {sid:'fixture-42',status:'sent'};}}},
    './clinicalSmsLine.service.js':{resolveClinicalSmsLine:async()=>({number:{id:1,phone_number:'+12025550101'},ownerType:'agency'})},
    './smsCompliance.service.js':{resolveRegisteredSmsSender:async()=>'+12025550102',prepareSmsDelivery:async({from,to})=>({from,to})},
    './smsProfileAudit.service.js':{recordSmsProfileAudit:async()=>{}},
    './channelInboxAdapter.service.js':{syncSmsThreads:async()=>{events.push(['projection']);if(projectionFailure)throw Error('Synthetic projection loss');}}
  });
  return {events,run:opts=>sendClinicalSms({userId:7,clientId:4,body:'Synthetic text',...opts})};
}
test('clinical send persists unknown attempt before one carrier call and retries only the local write',async()=>{const f=await fixture({writeFailures:1});const r=await f.run();assert.equal(r.messageLog.id,42);assert.deepEqual(f.events.map(e=>e[0]),['create','carrier','record','record','projection']);assert.equal(f.events[0][1].deliveryStatus,'unknown');assert.equal(f.events[0][1].metadata.clinicalSmsAttempt.outcome,'awaiting_provider');assert.deepEqual(plain(f.events[2]),plain(f.events[3]));});
test('accepted clinical SMS remains accepted when exact-thread projection fails',async()=>{const f=await fixture({projectionFailure:true});const r=await f.run();assert.equal(r.messageLog.delivery_status,'sent');assert.equal(r.projectionPending,true);assert.deepEqual(f.events.map(e=>e[0]),['create','carrier','record','projection']);});
test('clinical SMS with exhausted local write retries stops before projection with a no-resend result',async()=>{const f=await fixture({writeFailures:2});await assert.rejects(f.run(),{code:'SMS_ACCEPTANCE_RECORDING_PENDING'});assert.deepEqual(f.events.map(e=>e[0]),['create','carrier','record','record']);});
test('unknown transport error cannot be reported as rejection or dispatch again',async()=>{const f=await fixture({providerError:Error('Synthetic timeout')});await assert.rejects(f.run(),{code:'SMS_DELIVERY_REVIEW_REQUIRED'});assert.deepEqual(f.events.map(e=>e[0]),['create','carrier','record']);assert.equal(f.events[2][1].outcome,'uncertain');});
test('attempt creation failure prevents network submission',async()=>{const f=await fixture({createFailure:true});await assert.rejects(f.run());assert.deepEqual(f.events.map(e=>e[0]),['create']);});
test('denied access and recipient preview never create an attempt or submit a text',async()=>{const d=await fixture({denied:true});await assert.rejects(d.run(),{status:403});assert.equal(d.events.length,0);const f=await fixture();assert.equal((await f.run({preview:true})).eligible,true);assert.equal(f.events.length,0);});

async function carrierFixture({response,networkError,preflightError}={}){let calls=0;const {default:Vonage}=await loadSource('services/vonage.service.js',{
  './clinicalSmsAttempt.service.js':attempt,
  '../utils/perfIsolation.js':perfIsolation,
  './notifyre.service.js':{smsTransport:()=> 'vonage'},
  './smsCompliance.service.js':{prepareSmsDelivery:async()=>{if(preflightError)throw preflightError;return {to:'+12025550100',from:'+12025550101',body:'Synthetic text'};}},
  './vonage10dlc.service.js':{verifyCarrierSmsDelivery:async()=>{}},
  './staffSmsDisclosure.service.js':{recordStaffSmsDisclosure:async()=>{}}
});Vonage.getClient=()=>({sms:{send:async()=>{calls++;if(networkError)throw networkError;return response;}}});return {run:()=>Vonage.sendSms({purpose:'care'}),calls:()=>calls};}
test('actual Vonage wrapper tags preflight denial and does not contact carrier',async()=>{const f=await carrierFixture({preflightError:Error('Consent denied')});await assert.rejects(f.run(),{smsSubmissionOutcome:'not_submitted'});assert.equal(f.calls(),0);});
test('actual Vonage wrapper treats network interruption as unknown',async()=>{const f=await carrierFixture({networkError:Error('Synthetic timeout')});await assert.rejects(f.run(),{smsSubmissionOutcome:'uncertain'});assert.equal(f.calls(),1);});
test('actual Vonage wrapper distinguishes refusal from mixed acceptance',async()=>{const refused=await carrierFixture({response:{messages:[{status:'2'}]}});await assert.rejects(refused.run(),{smsSubmissionOutcome:'rejected'});assert.equal(refused.calls(),1);const partial=await carrierFixture({response:{messages:[{status:'0','message-id':'fixture-first'},{status:'2'}]}});assert.equal((await partial.run()).smsSubmissionOutcome,'uncertain');assert.equal(partial.calls(),1);});

function intentSqlite(){const db=new DatabaseSync(':memory:');db.exec(`CREATE TABLE conversa_send_intents(id INTEGER PRIMARY KEY AUTOINCREMENT,actor_user_id INTEGER,agency_id INTEGER,request_key TEXT,operation TEXT,request_fingerprint TEXT,state TEXT,message_log_id INTEGER,queue_id INTEGER,conversation_id INTEGER,message_id INTEGER,UNIQUE(actor_user_id,request_key))`);return {execute:async(sql,p)=>{try{const st=db.prepare(sql);if(sql.startsWith('SELECT'))return [st.all(...p)];const r=st.run(...p);return [{insertId:Number(r.lastInsertRowid),affectedRows:Number(r.changes)}];}catch(e){if(e.message.includes('UNIQUE constraint failed'))throw Object.assign(Error('duplicate'),{code:'ER_DUP_ENTRY'});throw e;}}};}
const keyed='00000000-0000-4000-8000-000000000004';
test('actual keyed clinical SMS does not call carrier twice after successful original',async()=>{const f=await fixture({intentDatabase:intentSqlite()});await f.run({conversaIntentId:keyed});await assert.rejects(f.run({conversaIntentId:keyed}),{code:'CONVERSA_SEND_ALREADY_RECORDED'});assert.equal(f.events.filter(e=>e[0]==='carrier').length,1);assert.equal(f.events[0][1].metadata.conversaSendIntentId,1);});
test('actual keyed clinical SMS remains fenced after uncertain transport',async()=>{const f=await fixture({intentDatabase:intentSqlite(),providerError:Error('Synthetic network loss')});await assert.rejects(f.run({conversaIntentId:keyed}),{code:'SMS_DELIVERY_REVIEW_REQUIRED'});await assert.rejects(f.run({conversaIntentId:keyed}),{code:'CONVERSA_SEND_REVIEW_REQUIRED'});assert.equal(f.events.filter(e=>e[0]==='carrier').length,1);});
test('actual queue retry uses server-only identity and original tenant',async()=>{const f=await fixture({intentDatabase:intentSqlite()});await assert.rejects(f.run({queueDispatchId:10,queueDispatchAgencyId:3}),{code:'CONVERSA_INTENT_CONFLICT'});assert.equal(f.events.length,0);await f.run({queueDispatchId:10,queueDispatchAgencyId:2});await assert.rejects(f.run({queueDispatchId:10,queueDispatchAgencyId:2}),{code:'CONVERSA_SEND_ALREADY_RECORDED'});assert.equal(f.events.filter(e=>e[0]==='carrier').length,1);});
