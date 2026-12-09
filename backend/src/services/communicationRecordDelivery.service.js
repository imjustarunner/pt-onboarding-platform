import { maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import EmailService from './email.service.js';
import UserCommunication from '../models/UserCommunication.model.js';
import {sendEmailFromIdentity} from './unifiedEmail/unifiedEmailSender.service.js';
import { storedHiringInviteMessage } from './hiringInviteStaffCopy.js';
import { HIRE_MONITOR_TEMPLATE, recordHireMonitorDelivered } from './hireMonitor.service.js';
import { hiringInviteReceiptTemplate, hiringInviteTemplateForReceipt } from './hiringInviteMailPolicy.js';

export async function communicationRecordAttachments(comm,meta,userId){
  if(comm.template_type==='payroll_posted_reconciliation'){
    const senderIdentityId=Number(meta.senderIdentityId||meta.sender_identity_id||0)||null;
    return (await import('./payrollReportEmail.service.js')).default.retryAttachments({communication:comm,actorUserId:userId,senderIdentityId});
  }
  if(comm.template_type!=='family_payment_receipt')return [];
  const senderIdentityId=Number(meta.senderIdentityId||meta.sender_identity_id||0)||null;
  return (await import('./familyLedger/receiptDeliveryRetry.js')).receiptRetryAttachments({communication:comm,actorUserId:userId,senderIdentityId});
}
export async function sendCommunicationRecord(comm,meta,userId,{attachments=null}={}){
  if(meta.isSiblingMirror)throw Object.assign(new Error('This is a history copy of the family email. Review or retry the original communication instead.'),{status:409});
  if(meta.privateReferralRequestId){
    const {retrySecureReferralEmail}=await import('./secureReferralEmailRetry.service.js');
    return retrySecureReferralEmail(comm,meta,userId);
  }
  if(meta.privateDocumentDeliveryId){
    const {assertDocumentEmailRetry,recordDocumentEmailRetry}=await import('./clinicalDocumentShares.service.js');
    const {testInbox}=await assertDocumentEmailRetry(meta.privateDocumentDeliveryId,comm.agency_id,comm.recipient_address);
    const body=JSON.parse(maybeDecryptNotePayload(meta.privateDocumentEnvelope));
    const result=await sendEmailFromIdentity({senderIdentityId:meta.senderIdentityId,to:comm.recipient_address,
      subject:comm.subject,text:body.text,html:body.html,clientId:comm.client_id,userId:comm.user_id,
      templateType:comm.template_type,generatedByUserId:userId,existingCommunicationId:comm.id,
      privateDocumentDeliveryId:meta.privateDocumentDeliveryId,qaDocumentRedirect:testInbox,replyToOverride:meta.replyTo,fromDisplayNameOverride:meta.fromDisplayName});
    if(result?.id&&(!result.redirected||testInbox))await recordDocumentEmailRetry(meta.privateDocumentDeliveryId,result.id);
    return result;
  }
  const subject=String(comm.subject||'').trim(),body=String(comm.body||'').trim(),looksLikeHtml=/<[a-z][\s\S]*>/i.test(body);
  const senderIdentityId=Number(meta.senderIdentityId||meta.sender_identity_id||0)||null,linkUrl=meta.linkUrl||meta.link_url||null;
  if (['payroll_bonus_applied','payroll_time_claim_added'].includes(comm.template_type) && (!senderIdentityId || !meta.cc || !meta.bcc)) {
    throw Object.assign(new Error('This payroll notification needs its Payroll sender, Payroll copy and Founders blind copy before delivery.'), { status: 409 });
  }
  attachments||=await communicationRecordAttachments(comm,meta,userId);
  const message={to:comm.recipient_address,cc:meta.cc||null,subject:subject||'Notification',text:looksLikeHtml?null:body,html:looksLikeHtml?body:null,
    ...(['payroll_bonus_applied', 'payroll_time_claim_added', HIRE_MONITOR_TEMPLATE].includes(comm.template_type) ? { bcc: meta.bcc } : {}),
    source:'manual',clientId:comm.client_id||null,userId:comm.user_id||null,templateType:comm.template_type||null,templateId:comm.template_id||null,
    generatedByUserId:userId||null,existingCommunicationId:comm.id,linkUrl,attachments,schoolSessionScopeKey:meta.schoolSessionScopeKey||null,
    reviewedCancellationToken:meta.reviewedCancellationToken||null,reviewedCancellationItemKey:meta.reviewedCancellationItemKey||null};
  if(!senderIdentityId && comm.delivery_status==='failed' && meta.intakeLinkId
      && ['intake_packet_completion','enrollment_submission_confirmation'].includes(comm.template_type)) {
    const {default:IntakeLink}=await import('../models/IntakeLink.model.js');
    const link=await IntakeLink.findById(Number(meta.intakeLinkId));
    if(link?.master_channel==='tutoring') {
      if(Number(link.organization_id)!==Number(comm.agency_id))throw Object.assign(new Error('The enrollment link belongs to another organization.'),{status:403});
      // Recover the original failed message with the workflow's current verified
      // sender/branding. Never create a new enrollment, setup link or receipt row.
      const {sendEnrollmentPortalEmail}=await import('./enrollmentPortalEmail.service.js');
      return sendEnrollmentPortalEmail({...message,agencyId:comm.agency_id,enrollmentChannel:'tutoring',locale:link.language_code||'en'});
    }
  }
  const inviteTemplate = hiringInviteTemplateForReceipt(comm.template_type);
  if (inviteTemplate) {
    const { sendHiringInviteReceipt } = await import('./hiringInviteDelivery.service.js');
    return sendHiringInviteReceipt({
      agencyId: comm.agency_id, userId: comm.user_id, templateType: inviteTemplate,
      generatedByUserId: userId, source: 'manual', message: storedHiringInviteMessage(comm), existingCommunicationId: comm.id
    });
  }
  if (hiringInviteReceiptTemplate(comm.template_type)) {
    const { hiringInviteRetryRouting } = await import('./hiringInviteDelivery.service.js');
    const routing = await hiringInviteRetryRouting(comm.agency_id, comm.user_id, comm.recipient_address);
    return sendEmailFromIdentity({
      ...message, cc: null, senderIdentityId: routing.senderIdentityId, replyToOverride: routing.peopleOperationsEmail
    });
  }
  if (comm.template_type === 'enrollment_unfinished_reminder_recovery' && !senderIdentityId) {
    throw Object.assign(new Error('The resume email was not prepared for delivery. Review its history before sending again.'), { status: 409 });
  }
  if(senderIdentityId)return sendEmailFromIdentity({...message,senderIdentityId,
    fromDisplayNameOverride:meta.fromDisplayName||meta.fromName||null,
    internetMessageIdOverride:meta.internetMessageIdOverride||null,replyToOverride:meta.replyTo||null});
  return EmailService.sendEmail({...message,agencyId:comm.agency_id,templateType:comm.template_type||'manual',
    fromAddress:meta.fromEmail||meta.from_email||null,fromName:meta.fromName||meta.fromDisplayName||null,
    replyTo:meta.replyTo||meta.reply_to||null,usedFallbackSender:meta.usedFallbackSender===false?false:null});
}
export async function recordCommunicationSent(comm,meta,result,actorUserId,{approved=false}={}){
  const providerMessageId=result?.id||result?.messageId||null;
  if(!providerMessageId||result.queued||result.pendingApproval||result.skipped||result.blocked)throw Object.assign(new Error('Delivery has not been confirmed. Review this communication before retrying.'),{status:409});
  const at=new Date().toISOString();
  const sentMeta={...meta,...(approved?{approvedByUserId:actorUserId,approvedAt:at}:{retriedByUserId:actorUserId,retriedAt:at}),...(result.threadId?{threadId:result.threadId}:{}),...(result.relay?{relay:result.relay,internetMessageId:result.internetMessageId||result.relay.messageId}:{})};
  for(const key of ['privateDocumentEnvelope','qualityFlags','qualityBlockedAt','failedListRemovedAt','failedListRemovedByUserId'])delete sentMeta[key];
  // The fourth model argument is a delivery timestamp, never Gmail's thread ID.
  const updated = await UserCommunication.updateDeliveryStatus(comm.id,'sent',providerMessageId,null,null,sentMeta);
  if (updated && !result.redirected && comm.template_type === HIRE_MONITOR_TEMPLATE) await recordHireMonitorDelivered(comm.id);
  if (updated && !result.redirected && hiringInviteReceiptTemplate(comm.template_type)) {
    const { copySuccessfulHiringInvite } = await import('./hiringInviteDelivery.service.js');
    const peopleOperationsCopy = await copySuccessfulHiringInvite({
      agencyId: comm.agency_id, userId: comm.user_id, templateType: comm.template_type,
      generatedByUserId: actorUserId, source: 'manual', message: storedHiringInviteMessage(comm), deliveryId: providerMessageId
    });
    return { ...updated, peopleOperationsCopy };
  }
  return updated;
}
