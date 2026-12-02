import {maybeEncryptNotePayload} from './clinicalNoteCrypto.service.js';
import {referralUuid} from './secureReferralPolicy.js';
export const PRIVATE_REFERRAL_EMAIL_BODY='Secure AuricWell referral permission request. See Secure referrals for delivery status.';
export function privateReferralFailureLog(payload,{id,text,html}){
 if(!referralUuid(id))throw Error('Invalid private referral delivery reference.');
 return {...payload,text:PRIVATE_REFERRAL_EMAIL_BODY,html:null,metadata:{...payload.metadata,privateReferralRequestId:id,
  privateDocumentEnvelope:maybeEncryptNotePayload(JSON.stringify({text,html}))}};
}
