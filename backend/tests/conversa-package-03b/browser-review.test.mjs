import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareConversaSubmission } from '../../../frontend/src/utils/conversaSubmissionReview.js';

test('partial multi-recipient recovery keeps the recorded target fenced until the whole draft clears', async () => {
  const requests = ['first','second'].map(personKey => ({actorId:42,scope:'hub/send',payload:{personKey,body:'Synthetic'}}));
  const statusReads = [];
  const api = {post:async (path,body) => {
    assert.equal(path,'/messages/submission-status');
    statusReads.push(body.conversaIntentId);
    return {data:{state:'recorded',historyState:'sent'}};
  }};
  const first = await prepareConversaSubmission(requests[0],api);
  // The first recipient completed, then the second failed before dispatch.
  assert.ok(first.payload.conversaIntentId);
  const keep = {multiple:true,review:async()=>'keep'};
  await assert.rejects(prepareConversaSubmission(requests[0],api,keep),/Draft retained/);
  const acknowledge = {multiple:true,review:async(receipt,multiple)=>{
    assert.equal(multiple,true);
    assert.equal(receipt.state,'recorded');
    return 'close';
  }};
  const reviewed = await prepareConversaSubmission(requests[0],api,acknowledge);
  assert.equal(reviewed.closeWithoutSending,true);
  const second = await prepareConversaSubmission(requests[1],api);
  assert.notEqual(second.payload.conversaIntentId,first.payload.conversaIntentId);
  assert.deepEqual(statusReads,[first.payload.conversaIntentId,first.payload.conversaIntentId]);
  reviewed.complete();
  second.complete();
  const newDraft = await prepareConversaSubmission(requests[0],api);
  assert.notEqual(newDraft.payload.conversaIntentId,first.payload.conversaIntentId);
  newDraft.complete();
});

test('an unavailable receipt only permits a manually confirmed submission using the existing key',async()=>{
  const request={actorId:42,scope:'hub/direct',payload:{text:'Synthetic reference'}};
  const api={post:async()=>({data:{state:'unavailable'}})};
  const original=await prepareConversaSubmission(request,api);
  const verified=await prepareConversaSubmission(request,api,{review:async()=>'submit'});
  assert.equal(verified.payload.conversaIntentId,original.payload.conversaIntentId);
  verified.complete();
});
