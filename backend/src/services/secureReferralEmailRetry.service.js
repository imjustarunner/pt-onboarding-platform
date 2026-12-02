import crypto from 'node:crypto';
import pool from '../config/database.js';
import {maybeDecryptNotePayload} from './clinicalNoteCrypto.service.js';
import {sendEmailFromIdentity} from './unifiedEmail/unifiedEmailSender.service.js';
import {notificationTransportReceipt} from '../utils/notificationTransportReceipt.js';
const fail=()=>Object.assign(new Error('This referral invitation cannot be retried. Review its private referral and delivery receipt.'),{status:409});
export async function retrySecureReferralEmail(comm,meta,actorUserId,{db=pool,service=null,send=sendEmailFromIdentity}={}){
 if(comm.template_type!=='secure_referral_permission')throw fail();
 service||=(await import('./secureReferral.service.js')).secureReferralService;
 const [[row]]=await db.execute('SELECT * FROM secure_referral_requests WHERE id=? AND agency_id=?',[meta.privateReferralRequestId,comm.agency_id]);
 if(!row||row.status!=='awaiting_signature'||+new Date(row.expires_at)<=Date.now()||!['queued','failed','pending'].includes(row.delivery_state)
   ||row.delivery_state==='queued'&&String(row.delivery_reference)!==String(comm.id))throw fail();
 const value=await service.decode(row);
 if(String(value.answers.contactEmail).trim().toLowerCase()!==String(comm.recipient_address).trim().toLowerCase())throw fail();
 const [[sender]]=await db.execute("SELECT id FROM email_sender_identities WHERE id=? AND agency_id=? AND identity_key='forms' AND is_active=1",[meta.senderIdentityId,comm.agency_id]);
 if(!sender||Number(sender.id)!==Number(meta.senderIdentityId))throw fail();
 let body;
 try{const envelope=JSON.parse(meta.privateDocumentEnvelope);if(envelope._enc!==true)throw fail();body=JSON.parse(maybeDecryptNotePayload(meta.privateDocumentEnvelope));}catch{throw fail();}
 const token=String(body.text||'').match(/https:\/\/auricwell\.com\/referrals\/review#([a-f0-9]{64})(?:\s|$)/)?.[1];
 const hash=token?crypto.createHash('sha256').update(token).digest():null;
 if(!hash||!Buffer.isBuffer(row.token_digest)||row.token_digest.length!==hash.length||!crypto.timingSafeEqual(hash,row.token_digest))throw fail();
 const result=await send({agencyId:comm.agency_id,senderIdentityId:meta.senderIdentityId,to:comm.recipient_address,
  subject:comm.subject,text:body.text,html:body.html,templateType:comm.template_type,source:'manual',generatedByUserId:actorUserId,
  existingCommunicationId:comm.id,privateReferralRequestId:row.id,replyToOverride:meta.replyTo,fromDisplayNameOverride:meta.fromDisplayName});
 const receipt=notificationTransportReceipt(result,comm.agency_id);
 if(receipt.accepted){await db.execute("UPDATE secure_referral_requests SET delivery_state='sent',delivery_reference=? WHERE id=? AND agency_id=?",[receipt.externalId,row.id,comm.agency_id]);await service.event(db,row,'invitation_approved',actorUserId);}
 return result;
}
