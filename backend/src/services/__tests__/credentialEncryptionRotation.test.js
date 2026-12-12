import { test, beforeEach, afterEach } from 'vitest';
import assert from 'node:assert/strict';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { encryptBillingSecret, decryptBillingSecret } from '../billingEncryption.service.js';
import { encryptContactComms, decryptContactComms } from '../contactCommsEncryption.service.js';
import { encryptGuardianIntake, decryptGuardianIntake } from '../guardianIntakeEncryption.service.js';
import { encryptChatContent, decryptChatContent } from '../chatEncryption.service.js';
import { encryptIntakePayload, decryptIntakePayload } from '../intakeResponsesEncryption.service.js';
import { encryptFamilyBilling, decryptFamilyBilling } from '../familyBillingEncryption.service.js';
import { encryptDemographicsPayload, decryptDemographicsPayload } from '../demographicsImport.service.js';
import { openMfaSecret, sealMfaSecret } from '../../utils/accountSecurity.js';
import { billingLookupKey } from '../billingLookupKey.js';

const old = randomBytes(32).toString('base64');
const next = randomBytes(32).toString('base64');
const domains = ['BILLING','CONTACT_COMMS','GUARDIAN_INTAKE','CLIENT_CHAT','INTAKE_RESPONSES','CLIENT_PHI','FAMILY_BILLING','MFA'];
const variables = domains.flatMap(domain => ['KEY_BASE64','KEY_ID','KEYS_JSON'].map(suffix => domain + '_ENCRYPTION_' + suffix));
variables.push('FAMILY_BILLING_PREVIOUS_KEYS_JSON','BILLING_LOOKUP_HMAC_KEY_BASE64');
const prior = new Map();
beforeEach(() => {
  for (const name of variables) {
    prior.set(name, process.env[name]);
    delete process.env[name];
  }
});
afterEach(() => {
  for (const [name, value] of prior) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  prior.clear();
});
function configure(domain, id, key, ring) {
  process.env[domain + '_ENCRYPTION_KEY_ID'] = id;
  process.env[domain + '_ENCRYPTION_KEY_BASE64'] = key;
  const history = domain === 'FAMILY_BILLING' ? 'FAMILY_BILLING_PREVIOUS_KEYS_JSON' : domain + '_ENCRYPTION_KEYS_JSON';
  if (ring) process.env[history] = JSON.stringify(ring);
  else delete process.env[history];
}
function legacy(value, aad) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(old,'base64'), iv);
  if (aad) cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
  return { ciphertextB64: ct.toString('base64'), ivB64: iv.toString('base64'), authTagB64: cipher.getAuthTag().toString('base64') };
}
const sample = { marker: 'synthetic record' };
for (const [domain, seal, open] of [
  ['BILLING',encryptBillingSecret,decryptBillingSecret],
  ['CONTACT_COMMS',encryptContactComms,decryptContactComms],
  ['GUARDIAN_INTAKE',encryptGuardianIntake,decryptGuardianIntake]
]) {
  test(domain + ' reads legacy ID-less bytes across activation and reads new writes after writer rollback', () => {
    const historic = legacy('before');
    configure(domain, 'new', next, { old });
    assert.equal(open(historic), 'before');
    const fresh = seal('after');
    assert.equal(fresh.keyId, 'new');
    configure(domain, 'old', old, { new: next });
    assert.equal(open(fresh), 'after');
    configure(domain,'old',old);
    assert.throws(() => open(fresh));
    assert.throws(() => open({ ...historic, authTagB64: Buffer.alloc(4).toString('base64') }));
    configure(domain,'new',next,{new:old});
    assert.throws(() => seal('blocked'), /Conflicting/);
  });
}
test('chat and intake retain historical mislabelled reads and reject missing material', () => {
  configure('CLIENT_CHAT','next',next,{old});
  assert.equal(decryptChatContent({...legacy('before'),keyId:'legacy-alias'}).body,'before');
  const chat = encryptChatContent({ body:'after', subject:'synthetic' });
  configure('CLIENT_CHAT','old',old,{next});
  assert.deepEqual(decryptChatContent(chat),{body:'after',subject:'synthetic'});
  const ct = legacy(JSON.stringify(sample));
  const intake = { ...ct, ciphertext:Buffer.from(ct.ciphertextB64,'base64'),keyId:'legacy-alias' };
  configure('INTAKE_RESPONSES','next',next,{old});
  assert.deepEqual(decryptIntakePayload(intake),sample);
  const fresh = encryptIntakePayload(sample);
  assert.equal(fresh.keyId,'next');
  configure('INTAKE_RESPONSES','old',old,{next});
  assert.deepEqual(decryptIntakePayload(fresh),sample);
  configure('INTAKE_RESPONSES','next',next);
  assert.throws(() => decryptIntakePayload(intake));
});
test('family billing uses the recorded ID and preserves context authentication', () => {
  configure('FAMILY_BILLING','old',old);
  const orig = encryptFamilyBilling(sample,'synthetic-context');
  configure('FAMILY_BILLING','next',next,{old});
  assert.deepEqual(decryptFamilyBilling(orig,'synthetic-context'),sample);
  assert.throws(() => decryptFamilyBilling(orig,'different-context'));
  assert.throws(() => decryptFamilyBilling({...JSON.parse(orig),keyId:'unknown'},'synthetic-context'));
  const fresh = encryptFamilyBilling(sample,'synthetic-context');
  configure('FAMILY_BILLING','old',old,{next});
  assert.deepEqual(decryptFamilyBilling(fresh,'synthetic-context'),sample);
});
test('MFA reads a legacy unlabelled envelope and preserves principal binding after activation', () => {
  const ct = legacy('synthetic-seed','account-mfa:100');
  const orig = JSON.stringify({v:1,iv:ct.ivB64,tag:ct.authTagB64,data:ct.ciphertextB64});
  configure('MFA','next',next,{old});
  assert.equal(openMfaSecret(orig,100),'synthetic-seed');
  assert.throws(() => openMfaSecret(orig,101));
  const fresh = sealMfaSecret('next synthetic seed',100);
  configure('MFA','old',old,{next});
  assert.equal(openMfaSecret(fresh,100),'next synthetic seed');
});
test('guardian and demographics read rows written with fallback material after adopting dedicated keys', () => {
  configure('CLIENT_CHAT','old',old);
  const guardian = encryptGuardianIntake('synthetic guardian');
  const demographics = encryptDemographicsPayload(sample);
  configure('GUARDIAN_INTAKE','next',next,{old});
  assert.equal(decryptGuardianIntake(guardian),'synthetic guardian');
  configure('CLIENT_PHI','next',next,{old});
  assert.deepEqual(decryptDemographicsPayload(demographics),sample);
  const fresh = encryptDemographicsPayload(sample);
  configure('CLIENT_PHI','old',old,{next});
  assert.deepEqual(decryptDemographicsPayload(fresh),sample);
});
test('malformed history is rejected without echoing its contents or writing with ambiguous IDs', () => {
  configure('BILLING','old',old);
  process.env.BILLING_ENCRYPTION_KEYS_JSON = '{"synthetic-private-fragment"';
  assert.throws(() => encryptBillingSecret('example'), e => e.message === 'Invalid encryption key ring');
  configure('BILLING', 'old', old, { historic: next + '!' });
  assert.throws(() => encryptBillingSecret('example'), /Invalid encryption key ring entry/);
});
test('pinned lookup material preserves pre-rotation billing hashes while AES changes', () => {
  const hash = k => createHmac('sha256',k).update('synthetic identity').digest('hex');
  configure('CLIENT_CHAT','old',old);
  const before = hash(billingLookupKey());
  process.env.BILLING_LOOKUP_HMAC_KEY_BASE64=old;
  configure('BILLING','next',next,{old});
  assert.equal(hash(billingLookupKey()),before);
  assert.equal(encryptBillingSecret('example').keyId,'next');
  delete process.env.BILLING_LOOKUP_HMAC_KEY_BASE64;
  assert.throws(() => billingLookupKey(), /Pin the billing lookup key/);
});
