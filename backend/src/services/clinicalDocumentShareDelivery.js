import {clinicalTaskAssignerName,clinicalTaskNotice} from './clinicalTaskNotice.service.js';
import {documentEmailPolicy,qaDocumentFormsMailbox} from './clinicalDocumentShareQa.js';
import {notificationTransportReceipt} from '../utils/notificationTransportReceipt.js';
import {QA_EMAIL_INBOX} from '../utils/qaEmailPolicy.js';
import { clientEmailContext } from './clientPortalEmail.service.js';
import { clientPortalInviteUrl } from './clientPortalContext.service.js';
import { documentTextDelivery } from './clinicalDocumentShareRecipients.js';
import { sendNotifyreSms } from './notifyre.service.js';
import { ensureTenantFormsMailbox } from './tenantMessageMailboxes.service.js';
import { clinicalEmailPortalLink } from './clinicalPortalSetupEmail.service.js';
import { renderPortalEmail } from './portalEmailBranding.service.js';
import { sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';

// The credential is placed in a fragment to keep it out of HTTP access logs.
export const documentRequestUrl = token => {
  const url = new URL('/sign/documents', 'https://app.itsco.health');
  url.hash = token;
  return url.toString();
};

export async function sendDocumentDelivery({agencyId,clientId,recipient,channel,token,actorId,deliveryId}) {
  const context = await clientEmailContext({agencyId,clientId});
  const direct = channel !== 'portal';
  const locale=recipient.locale||'en';
  const spanish=locale==='es';
  if (channel === 'sms') {
    const introduction=spanish?'AuricWell: Abra una solicitud segura de su equipo de atención. ':'AuricWell: Open a secure request from your care team. ';
    const body=introduction+documentRequestUrl(token);
    const delivery = await documentTextDelivery({agencyId,clientId,recipient,body});
    if (!delivery) return {state:'failed'};
    const result = await sendNotifyreSms(delivery);
    return {state:'queued',reference:result.sid};
  }
  if (!recipient.email) return {state:direct?'failed':'sent'};
  const policy=await documentEmailPolicy({agencyId,clientId,recipient});
  if(!policy.allowed)return {state:'failed'};
  const login = clientPortalInviteUrl({portal:context.portal,existingAccount:true,taskClientId:clientId});
  const access = await clinicalEmailPortalLink({context,to:recipient.email,panel:'documents'});
  if(channel==='portal'&&recipient.portal==='setup'&&!access)return {state:'failed'};
  const {subject,text,html}=clinicalTaskNotice({agencyName:context.brand.name,locale,
    assignerName:await clinicalTaskAssignerName(actorId),portalUrl:access?.url||login,
    setupRequired:access?.setupRequired===true,directUrl:direct?documentRequestUrl(token):null});
  const {forms,domain} = await (policy.testInbox?qaDocumentFormsMailbox(agencyId):ensureTenantFormsMailbox(agencyId));
  const brand = {...context.brand,clinical:true,displayName:'AuricWell Forms',replyTo:policy.testInbox?QA_EMAIL_INBOX:'support@'+domain};
  const result = await sendEmailFromIdentity({agencyId,clientId,to:recipient.email,userId:recipient.userId,
    senderIdentityId:forms.id,fromDisplayNameOverride:'AuricWell Forms',replyToOverride:brand.replyTo,
    subject,text,html:renderPortalEmail({brand,html,locale}),privateDocumentDeliveryId:deliveryId,qaDocumentRedirect:policy.testInbox,templateType:'clinical_portal_documents',
    generatedByUserId:actorId,source:'auto',usedFallbackSender:false});
  if (result?.pendingApproval || result?.queued) return {state:'queued',reference:result.messageId};
  const receipt=notificationTransportReceipt(result,agencyId);
  if(receipt.accepted&&(!policy.testInbox||receipt.redirectedTo===QA_EMAIL_INBOX))return {state:'sent',reference:receipt.externalId};
  return {state:'failed'};
}
