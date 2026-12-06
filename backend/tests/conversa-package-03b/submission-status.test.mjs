import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSource, plain } from '../conversa-package-03a/source-fixture.mjs';

const key = 'e145bda8-69d6-47c4-be8c-b719d82a849c';
async function receipt({ mobile = false, allowedLine = 24, deny = false, missing = false, operation = 'clinical_sms' } = {}) {
  const queries = [];
  let scopedRole;
  const { readSubmissionStatus } = await loadSource('controllers/conversaSubmissionStatus.controller.js', {
    '../config/database.js': { default: { async execute(sql, values) {
      queries.push(plain(values));
      if (sql.includes('conversa_send_intents')) return [missing ? [] : [{operation, agency_id:4, state:'recorded', message_log_id:88}]];
      assert.ok(sql.includes('user_id=? AND agency_id=?'));
      return [[{status:'sent',number_id:24,client_id:29}]];
    } } },
    '../services/communicationResourcePrincipal.service.js': { resolveCommunicationResourcePrincipal: async () => ({principal:{id:7,role:'provider'}}) },
    '../models/Client.model.js': {default:{findById:async id => ({id,agency_id:4})}},
    '../services/clinicalSmsAccess.service.js': { assertClinicalSmsRecipient:async ({user,client}) => {
      scopedRole=user.role;
      assert.equal(client.id,29);
      if (deny) throw Object.assign(new Error('Access revoked'),{status:403});
    } }
  });
  const req={user:{id:7},body:{conversaIntentId:key}};
  if(mobile){req.conversaMobileLineIds=new Set([allowedLine]);req.conversaMobileAgencyIds=new Set([4]);}
  let result;
  await readSubmissionStatus(req,{set(){},json(data){result=plain(data);}},error=>{throw error;});
  return {result,queries,scopedRole};
}

test('receipt lookup binds actor, current resource role and native resource without returning identifiers',async()=>{
  const {result,queries,scopedRole}=await receipt();
  assert.deepEqual(queries,[[7,'user:'+key],[88,7,4]]);
  assert.equal(scopedRole,'provider');
  assert.deepEqual(result,{state:'recorded',historyState:'sent'});
});
test('unknown reference and withdrawn clinical access both conceal the receipt',async()=>{
  for(const input of [{missing:true},{deny:true}]) assert.deepEqual((await receipt(input)).result,{state:'unavailable'});
});
test('mobile receipts require an eligible original line and a native clinical operation',async()=>{
  assert.equal((await receipt({mobile:true})).result.state,'recorded');
  for(const input of [{allowedLine:27},{operation:'unified_reply'}]) {
    assert.deepEqual((await receipt({mobile:true,...input})).result,{state:'unavailable'});
  }
});
