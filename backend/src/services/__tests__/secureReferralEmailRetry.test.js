import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import crypto from 'node:crypto';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js',()=>({sendEmailFromIdentity:vi.fn()}));
import {retrySecureReferralEmail} from '../secureReferralEmailRetry.service.js';
import {maybeEncryptNotePayload} from '../clinicalNoteCrypto.service.js';
let row,db,service,send,meta;
const token='a'.repeat(64),id='00000000-0000-4000-8000-000000000001',comm={id:42,agency_id:1,recipient_address:'recipient@example.com',template_type:'secure_referral_permission',subject:'A secure request is ready'};
beforeEach(()=>{
 vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64',Buffer.alloc(32,48).toString('base64'));
 row={id,agency_id:1,status:'awaiting_signature',expires_at:'2030-01-01T00:00:00Z',delivery_state:'queued',delivery_reference:'42',token_digest:crypto.createHash('sha256').update(token).digest()};
 db={execute:vi.fn(async sql=>sql.includes('FROM email_sender_identities')?[[{id:5}]]:sql.startsWith('SELECT')?[[row]]:[[]])};service={decode:async()=>({answers:{contactEmail:'recipient@example.com'}}),event:vi.fn()};send=vi.fn(async()=>({id:'synthetic-accepted'}));
 meta={privateReferralRequestId:id,senderIdentityId:5,privateDocumentEnvelope:maybeEncryptNotePayload(JSON.stringify({text:'Open https://auricwell.com/referrals/review#'+token,html:null}))};
});
afterEach(()=>vi.unstubAllEnvs());
it('approves the original encrypted private link, retains the human approver and updates the actual delivery receipt',async()=>{
 await retrySecureReferralEmail(comm,meta,40,{db,service,send});expect(send.mock.calls[0][0]).toMatchObject({existingCommunicationId:42,privateReferralRequestId:id,generatedByUserId:40,source:'manual',to:'recipient@example.com'});expect(send.mock.calls[0][0].text).toContain('#'+token);expect(db.execute).toHaveBeenCalledWith(expect.stringContaining("delivery_state='sent'"),['synthetic-accepted',id,1]);expect(service.event).toHaveBeenCalledWith(db,row,'invitation_approved',40);
});
it.each(['signed','expired','unknown','wrong_recipient','different_receipt','different_token'])('blocks a stale or unsafe %s approval without sending',async kind=>{
 if(kind==='signed')row.status='permission_review';if(kind==='expired')row.expires_at='2020-01-01';if(kind==='unknown')row.delivery_state='unknown';if(kind==='different_receipt')row.delivery_reference='43';if(kind==='different_token')row.token_digest=Buffer.alloc(32,0);
 await expect(retrySecureReferralEmail({...comm,...(kind==='wrong_recipient'?{recipient_address:'other@example.com'}:{})},meta,40,{db,service,send})).rejects.toHaveProperty('status',409);expect(send).not.toHaveBeenCalled();
});
it('does not retry through a different message purpose or another agency’s sender',async()=>{
 await expect(retrySecureReferralEmail({...comm,template_type:'password_reset'},meta,40,{db,service,send})).rejects.toHaveProperty('status',409);
 const execute=db.execute.getMockImplementation();db.execute.mockImplementation(async(sql,args)=>sql.includes('FROM email_sender_identities')?[[]]:execute(sql,args));
 await expect(retrySecureReferralEmail(comm,meta,40,{db,service,send})).rejects.toHaveProperty('status',409);expect(send).not.toHaveBeenCalled();
});
