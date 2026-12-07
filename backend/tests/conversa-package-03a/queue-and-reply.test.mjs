import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadSource,plain} from './source-fixture.mjs';
import * as attempt from '../../src/services/clinicalSmsAttempt.service.js';
test('revoked access after dispatch returns only the receipt and never reads or marks restricted history',async()=>{
  let reads=0;let response;
  const {postUnifiedReply}=await loadSource('controllers/unifiedInbox.controller.js',{
    '../services/communicationAccess.service.js':{requireConversationAccess:async()=>{throw Object.assign(Error('Membership ended'),{status:404});}},
    '../services/unifiedInbox.service.js':{
      replyToConversation:async()=>({sent:true,channel:'sms',deliveryOutcome:'accepted',messageLogId:42,contactId:9}),
      getConversationDetail:async()=>{reads++;return {messages:[]};}
    }
  });
  await postUnifiedReply({user:{id:7,role:'support'},params:{id:'1'},body:{}},{json:x=>{response=x;}},e=>assert.fail(e.message));
  assert.deepEqual(plain(response),{sent:true,channel:'sms',deliveryOutcome:'accepted',messageLogId:42,refreshRequired:true,projectionPending:true});
  assert.equal(reads,0);
});
test('accepted and scheduled email recheck current access before returning history with either email request protocol', async () => {
  for (const completion of [{ sent: true }, { scheduled: true }]) {
    let detailReads = 0, checks = 0, reply;
    const { postUnifiedReply } = await loadSource('controllers/unifiedInbox.controller.js', {
      '../services/communicationAccess.service.js': {
        requireConversationAccess: async () => { checks++; throw Object.assign(new Error('Membership ended'), { status: 404 }); }
      },
      '../services/unifiedInbox.service.js': {
        replyToConversation: async () => ({ ...completion, messageId: 42, fromName: 'Fixture mailbox' }),
        getConversationDetail: async () => { detailReads++; return { messages: [] }; }
      }
    });
    await postUnifiedReply({
      user: { id: 7, role: 'support' }, params: { id: '1' }, communicationConversation: { id: 1, channel: 'email' },
      body: { clientRequestId: 'synthetic-ticket-request' }
    }, { json: value => { reply = plain(value); } }, error => assert.fail(error.message));
    assert.equal(checks, 1);
    assert.equal(detailReads, 0);
    assert.deepEqual(reply, { ...completion, channel: 'email', messageId: 42, refreshRequired: true, projectionPending: true });
  }
});

async function queueFixture({writeFailures=0,errorResponse=false}={}){let dispatches=0,writes=0;const failed=[];const {processHubMessageQueue}=await loadSource('controllers/messagesHub.controller.js',{
  '../services/clinicalSmsAttempt.service.js':attempt,
  '../services/hubMessageQueue.service.js':{listDueHubQueue:async()=>[{id:1,user_id:7,agency_id:2,channel:'sms',body:'Synthetic text',person_key:'client:4'}],claimHubQueueRow:async()=>true,markHubQueueSent:async()=>{if(++writes<=writeFailures)throw Error('Synthetic write failure');},markHubQueueFailed:async(...args)=>failed.push(args)},
  '../services/secureQueuePayload.service.js':{openQueuedMessage:row=>row},
  '../services/messagesHub.service.js':{prepareHubSend:async()=>({clientId:4})},
  '../models/User.model.js':{default:{findById:async()=>({id:7})}},
  './message.controller.js':{sendMessage:async(req,res)=>{dispatches++;if(errorResponse)return res.status(409).json({error:{code:'SMS_ACCEPTANCE_RECORDING_PENDING',message:'Do not resend'}});return res.status(201).json({id:42});}}
});return {run:processHubMessageQueue,counts:()=>[dispatches,writes],failed};}
test('queue worker never dispatches again after a local completion failure',async()=>{const f=await queueFixture({writeFailures:1});assert.deepEqual(plain(await f.run()),{sent:1,failed:0,skipped:0,needsReview:0,checked:1});assert.deepEqual(f.counts(),[1,2]);assert.equal(f.failed.length,0);});
test('queue completion failure requires review and cannot trigger a second dispatch',async()=>{const f=await queueFixture({writeFailures:2});const result=await f.run();assert.equal(result.needsReview,1);assert.equal(result.failed,0);assert.deepEqual(f.counts(),[1,2]);assert.match(f.failed[0][1],/Do not resend/);});
test('queue wrapper preserves typed uncertain/accepted review errors',async()=>{const f=await queueFixture({errorResponse:true});const result=await f.run();assert.equal(result.needsReview,1);assert.equal(result.failed,0);assert.deepEqual(f.counts(),[1,0]);assert.match(f.failed[0][1],/Do not resend/);});
test('accepted SMS survives reader refresh denial without returning conversation detail',async()=>{let calls=0;const {postUnifiedReply}=await loadSource('controllers/unifiedInbox.controller.js',{'../services/communicationAccess.service.js':{requireConversationAccess:async()=>{}},'../services/unifiedInbox.service.js':{replyToConversation:async()=>{calls++;return {sent:true,channel:'sms',deliveryOutcome:'accepted',messageLogId:42};},getConversationDetail:async()=>{throw Object.assign(Error('Access denied'),{status:403});}}});let response;await postUnifiedReply({user:{role:'support',id:7},params:{id:'1'},body:{text:'Synthetic text'}},{json:data=>{response=data;}},e=>assert.fail(e.message));assert.equal(calls,1);assert.deepEqual(plain(response),{sent:true,channel:'sms',deliveryOutcome:'accepted',messageLogId:42,refreshRequired:true,projectionPending:true});});
