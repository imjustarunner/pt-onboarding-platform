import {ensureTenantFormsMailbox} from './tenantMessageMailboxes.service.js';
import {sendEmailFromIdentity} from './unifiedEmail/unifiedEmailSender.service.js';
import {notificationTransportReceipt} from '../utils/notificationTransportReceipt.js';
export async function sendSecureReferralInvitation({row,answers,token}){
 const {forms}=await ensureTenantFormsMailbox(row.agency_id);
 const url=new URL('/referrals/review','https://auricwell.com');url.hash=token;
 const result=await sendEmailFromIdentity({agencyId:row.agency_id,senderIdentityId:forms.id,to:answers.contactEmail,
  subject:'A secure request is ready in AuricWell',text:`Someone has requested your permission to send a referral. Open the secure request to review, sign or decline.\n\n${url}\n\nIf you did not expect this request, you may decline it. Do not reply with health information.`,
  templateType:'secure_referral_permission',privateReferralRequestId:row.id,source:'auto',generatedByUserId:null});
 if(result?.pendingApproval||result?.queued)return {state:'queued',reference:result.communicationId?String(result.communicationId):result.messageId||null};
 const receipt=notificationTransportReceipt(result,row.agency_id);
 return {state:receipt.accepted?'sent':'failed',reference:receipt.accepted?receipt.externalId:result?.communicationId?String(result.communicationId):receipt.externalId};
}
