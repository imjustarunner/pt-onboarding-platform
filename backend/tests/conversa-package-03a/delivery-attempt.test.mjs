import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dispatchClinicalSmsAttempt, classifyVonageSubmission, tagSmsSubmissionError, isClinicalSmsReviewError } from '../../src/services/clinicalSmsAttempt.service.js';
import { smsDeliveryLabel } from '../../../frontend/src/utils/smsDeliveryPresentation.js';

const receipt = { sid: 'fixture-receipt-42', status: 'sent' };
function fixture({ sendError, response = receipt, writeFailures = 0, missingRecord = false } = {}) {
  let sends = 0, writes = 0;
  const recorded = [];
  const run = () => dispatchClinicalSmsAttempt({ attemptId: 42,
    send: async () => { sends++; if (sendError) throw sendError; return response; },
    persist: async outcome => {
      writes++; recorded.push(outcome);
      if (writes <= writeFailures) throw new Error('Synthetic database interruption');
      return missingRecord ? null : { id: 42, delivery_status: outcome.outcome === 'accepted' ? 'sent' : outcome.outcome === 'uncertain' ? 'unknown' : 'failed' };
    }
  });
  return { run, recorded, counts: () => [sends,writes] };
}

test('an accepted carrier result is recorded once', async () => {
  const f = fixture(); const result = await f.run();
  assert.deepEqual(f.counts(),[1,1]); assert.equal(result.messageLog.id,42);
  assert.deepEqual(f.recorded,[{outcome:'accepted',provider:'vonage',sid:receipt.sid,providerStatus:'sent',reason:null}]);
});
test('acceptance followed by a local write failure retries only that write', async () => {
  const f = fixture({writeFailures:1}); await f.run();
  assert.deepEqual(f.counts(),[1,2]); assert.deepEqual(f.recorded[0],f.recorded[1]);
});
test('complete loss of the result journal returns acceptance review, never rejection', async () => {
  const f = fixture({writeFailures:2});
  await assert.rejects(f.run(),e=>e.code==='SMS_ACCEPTANCE_RECORDING_PENDING' && e.details.messageLogId===42 && e.details.deliveryOutcome==='accepted' && /Do not resend/.test(e.message));
  assert.deepEqual(f.counts(),[1,2]); assert.ok(f.recorded.every(r=>r.outcome==='accepted'));
});
test('a missing readback is never treated as a successful recorded attempt', async () => {
  const f=fixture({missingRecord:true}); await assert.rejects(f.run(),{code:'SMS_ACCEPTANCE_RECORDING_PENDING'}); assert.deepEqual(f.counts(),[1,2]);
});
test('an untagged connection failure is uncertain, not rejection', async () => {
  const f=fixture({sendError:new Error('connection lost')}); await assert.rejects(f.run(),e=>isClinicalSmsReviewError(e)&&e.details.deliveryOutcome==='uncertain');
  assert.equal(f.recorded[0].outcome,'uncertain'); assert.deepEqual(f.counts(),[1,1]);
});
test('a 403 transport exception does not by itself establish non-submission', async () => {
  const f=fixture({sendError:Object.assign(new Error('Unclear provider result'),{status:403})}); await assert.rejects(f.run(),{code:'SMS_DELIVERY_REVIEW_REQUIRED'}); assert.equal(f.recorded[0].outcome,'uncertain');
});
test('explicit pre-dispatch policy denial is preserved, with non-submission recorded', async () => {
  const error=tagSmsSubmissionError(Object.assign(new Error('Consent is required'),{status:403,code:'sms_consent_required'}),'not_submitted');
  const f=fixture({sendError:error}); await assert.rejects(f.run(),{status:403,code:'sms_consent_required'}); assert.equal(f.recorded[0].outcome,'not_submitted');
});
test('explicit carrier refusal is recorded as rejection', async () => {
  const f=fixture({sendError:tagSmsSubmissionError(new Error('Rejected'),'rejected','vonage')});
  await assert.rejects(f.run(),{code:'SMS_PROVIDER_REJECTED',status:422}); assert.equal(f.recorded[0].outcome,'rejected');
});
test('a definite rejection whose recording failed remains reviewable', async () => {
  const f=fixture({sendError:tagSmsSubmissionError(new Error('Rejected'),'rejected'),writeFailures:2});
  await assert.rejects(f.run(),{code:'SMS_DELIVERY_REVIEW_REQUIRED'}); assert.deepEqual(f.counts(),[1,2]);
});
for (const response of [{}, {sid:null,status:'sent'}, {sid:'id-without-status'}, {...receipt,smsSubmissionOutcome:'uncertain'}, {sid:'id',status:'rejected'}, {sid:'x'.repeat(65),status:'sent'}]) {
  test(`incomplete or mixed result ${JSON.stringify(response)} requires review`,async()=>{
    const f=fixture({response}); await assert.rejects(f.run(),{code:'SMS_DELIVERY_REVIEW_REQUIRED'});
    assert.equal(f.recorded[0].outcome,'uncertain'); assert.deepEqual(f.counts(),[1,1]);
  });
}
test('Notifyre queued acceptance retains its actual provider and receipt state',async()=>{
  const f=fixture({response:{sid:'notifyre:fixture-id',status:'queued',provider:'notifyre'}}); await f.run(); assert.deepEqual(f.recorded[0],{outcome:'accepted',provider:'notifyre',sid:'notifyre:fixture-id',providerStatus:'queued',reason:null});
});
test('no dispatch is allowed without a persisted attempt id',async()=>{
  await assert.rejects(dispatchClinicalSmsAttempt({attemptId:null,send:()=>assert.fail('must not dispatch'),persist:()=>assert.fail('must not write')}));
});
test('provider result classification is conservative for missing and partial responses',()=>{
  assert.equal(classifyVonageSubmission([{status:0},{status:'0'}]),'accepted'); assert.equal(classifyVonageSubmission([{status:'1'},{status:'2'}]),'rejected');
  for(const result of [null,[],[{}],[{status:0},{status:1}],[{status:1},{}]]) assert.equal(classifyVonageSubmission(result),'uncertain');
});
test('UI distinguishes acceptance, delivery, failure and an unknown or missing result',()=>{
  assert.equal(smsDeliveryLabel('sent'),'Carrier accepted'); assert.equal(smsDeliveryLabel('queued'),'Carrier accepted'); assert.equal(smsDeliveryLabel('delivered'),'Delivery confirmed');
  assert.match(smsDeliveryLabel('failed'),/verify before resending/); for(const status of [null,'unknown','pending','sending','unrecognized']) assert.match(smsDeliveryLabel(status),/unconfirmed/);
});
