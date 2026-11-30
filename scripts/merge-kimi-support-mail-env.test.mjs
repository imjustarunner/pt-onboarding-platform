import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeKimiSupportMailEnvironment as merge} from './merge-kimi-support-mail-env.mjs';

test('preserves every existing domain, tenant and exact sender grant while adding only the approved Kimi address', () => {
  const grants={itsco:['support@itsco.health'],custom:['prior@custom.test'],kimi:['existing@kimicain.com']};
  const result=merge('itsco.health,newly-authorized.test',JSON.stringify(grants));
  assert.equal(result.WORKSPACE_EMAIL_RELAY_DOMAINS,'itsco.health,newly-authorized.test,kimicain.com');
  assert.deepEqual(JSON.parse(result.CODEX_ASSISTANT_MAIL_ALIASES),{...grants,kimi:['existing@kimicain.com','support@kimicain.com']});
  assert.deepEqual(merge(result.WORKSPACE_EMAIL_RELAY_DOMAINS,result.CODEX_ASSISTANT_MAIL_ALIASES),result);
});
test('rejects malformed sender grants or domains instead of replacing them', () => {
  for(const value of ['[]','null','{"kimi":"*"}','{"other":[123]}','{']) assert.throws(()=>merge('itsco.health',value));
  assert.throws(()=>merge('itsco.health|UNRELATED_SETTING=changed','{}'));
});
test('initial configuration includes existing managed domains without broadening the Kimi grant', () => {
  const result=merge('', '');
  assert.equal(result.WORKSPACE_EMAIL_RELAY_DOMAINS.split(',').length,8);
  assert.deepEqual(JSON.parse(result.CODEX_ASSISTANT_MAIL_ALIASES),{kimi:['support@kimicain.com']});
});
