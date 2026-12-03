import {afterEach,expect,it,vi} from 'vitest';
import {privateReferralFailureLog,PRIVATE_REFERRAL_EMAIL_BODY} from '../secureReferralEmailPrivacy.js';
import {maybeDecryptNotePayload} from '../clinicalNoteCrypto.service.js';
afterEach(()=>vi.unstubAllEnvs());
it('encrypts an invitation capability even when delivery is paused, opted out or alias-blocked before normal logging',()=>{
 vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,49).toString('base64'));
 const text='Open https://auricwell.com/referrals/review#'+'a'.repeat(64),id='00000000-0000-4000-8000-000000000001';
 for(const reason of ['paused','recipient_opted_out','alias_blocked']){
  const logged=privateReferralFailureLog({text,html:'<p>'+text+'</p>',metadata:{reason}},{id,text,html:'<p>'+text+'</p>'});
  expect(logged.text).toBe(PRIVATE_REFERRAL_EMAIL_BODY);expect(logged.html).toBeNull();expect(JSON.stringify(logged)).not.toContain('a'.repeat(64));
  expect(JSON.parse(maybeDecryptNotePayload(logged.metadata.privateDocumentEnvelope)).text).toBe(text);expect(logged.metadata.privateReferralRequestId).toBe(id);
 }
});
it('rejects an invalid private-delivery reference rather than leaving a credential in a normal email log',()=>{
 expect(()=>privateReferralFailureLog({},{id:'invalid',text:'private'})).toThrow('Invalid private');
});
