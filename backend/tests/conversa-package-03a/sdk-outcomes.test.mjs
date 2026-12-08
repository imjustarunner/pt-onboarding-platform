import {test} from 'node:test';
import assert from 'node:assert/strict';
import { SMS } from '@vonage/sms';
import {loadSource} from './source-fixture.mjs';
import * as attempt from '../../src/services/clinicalSmsAttempt.service.js';
import * as perfIsolation from '../../src/utils/perfIsolation.js';

async function carrier(messages, count = messages.length) {
  const sdk = Object.create(SMS.prototype);
  sdk.config = { restHost: 'fixture.invalid' };
  sdk.sendPostRequest = async () => ({ data: { 'message-count': count, messages } });
  const {default: transport} = await loadSource('services/vonage.service.js', {
    './clinicalSmsAttempt.service.js': attempt,
    '../utils/perfIsolation.js': perfIsolation,
    './notifyre.service.js': {smsTransport: () => 'vonage'},
    './smsCompliance.service.js': {prepareSmsDelivery: async () => ({})},
    './vonage10dlc.service.js': {verifyCarrierSmsDelivery: async () => {}},
    './staffSmsDisclosure.service.js': {recordStaffSmsDisclosure: async () => {}}
  });
  transport.getClient = () => ({sms:sdk});
  return transport.sendSms({});
}
test('installed Vonage SDK distinguishes refused, partial and incomplete multipart responses', async () => {
  await assert.rejects(carrier([{status:'2'}]), {smsSubmissionOutcome:'rejected'});
  await assert.rejects(carrier([{status:'2'}, {status:'0','message-id':'part2'}]),
    {smsSubmissionOutcome:'uncertain', smsPartialReceiptId:'part2'});
  await assert.rejects(carrier([{status:'2'}],2),{smsSubmissionOutcome:'uncertain'});
  assert.equal((await carrier([{status:'0','message-id':'complete'}])).sid,'complete');
});
test('Notifyre malformed IDs and inconsistent invalid recipient lists are review outcomes',async()=>{
  const {sendNotifyreSms}=await loadSource('services/notifyre.service.js',{
    './clinicalSmsAttempt.service.js':attempt,
    '../utils/perfIsolation.js':perfIsolation,
    '../utils/smsCarrierPolicy.js':{CLIENT_SMS_PURPOSES:[],assertSmsCarrierPurpose:()=> 'notifyre',assertNotifyreAgencyCampaign(){}},
    '../utils/smsCompliancePolicy.js':{validateSmsRegistration:()=>[],smsPolicyError:(code,message)=>Object.assign(new Error(message),{code})}
  });
  const delivery={registration:{provider:'notifyre'}},env={NOTIFYRE_ENABLED:'true',NOTIFYRE_API_TOKEN:'fixture',NOTIFYRE_WEBHOOK_SECRET:'fixture',NOTIFYRE_BAA_REFERENCE:'fixture'};
  for(const payload of [{smsMessageID:{}},{smsMessageID:'  '},{smsMessageID:'synthetic',invalidToNumbers:{}}]){
    await assert.rejects(sendNotifyreSms(delivery,{env,fetchImpl:async()=>({ok:true,json:async()=>({success:true,payload})})}),{smsSubmissionOutcome:'uncertain'});
  }
});
test('Notifyre sync or async tracking failure never prevents or turns accepted carrier delivery into a retry',async()=>{
  const {sendNotifyreSms}=await loadSource('services/notifyre.service.js',{
    './clinicalSmsAttempt.service.js':attempt,
    '../utils/perfIsolation.js':perfIsolation,
    '../utils/smsCarrierPolicy.js':{CLIENT_SMS_PURPOSES:[],assertSmsCarrierPurpose:()=> 'notifyre',assertNotifyreAgencyCampaign(){}},
    '../utils/smsCompliancePolicy.js':{validateSmsRegistration:()=>[],smsPolicyError:(code,message)=>Object.assign(new Error(message),{code})},
    './guardianSmsFailureTracking.service.js':{beginGuardianSmsTracking(){throw new Error('sync tracking error');},finishGuardianSmsTracking:async()=>{}}
  });
  const delivery={registration:{provider:'notifyre'},guardianFailureTarget:{clientId:1,guardianId:2,numberId:3}},env={NOTIFYRE_ENABLED:'true',NOTIFYRE_API_TOKEN:'fixture',NOTIFYRE_WEBHOOK_SECRET:'fixture',NOTIFYRE_BAA_REFERENCE:'fixture'};
  const result=await sendNotifyreSms(delivery,{env,fetchImpl:async()=>({ok:true,json:async()=>({success:true,payload:{smsMessageID:'ok-123'}})})});
  assert.equal(result.sid,'notifyre:ok-123');
  assert.equal(result.status,'queued');
});
