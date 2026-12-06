import {clinicalFamilyPortalContent} from '../utils/familyPortalLinks.js';
import Agency from '../models/Agency.model.js';
import Client from '../models/Client.model.js';
import EmailSenderIdentity from '../models/EmailSenderIdentity.model.js';
import { inferAgencyMailDomain, ensureTenantNotificationsMailbox } from './tenantMessageMailboxes.service.js';
import { ensurePortalGroupSender } from './portalGroupSender.service.js';
import { enrollmentMailBrand, renderPortalEmail } from './portalEmailBranding.service.js';
import { resolveClientPortalContext, clientPortalAppUrl } from './clientPortalContext.service.js';
import { sendEmailFromIdentity } from './unifiedEmail/unifiedEmailSender.service.js';
import { familyNotificationReplyTo } from './familyNotificationReplyPolicy.js';

export async function clientEmailContext({ agencyId, clientId, client = null, learning, clinical } = {}) {
  client ||= clientId ? await Client.findById(clientId) : null;
  if (client && Number(client.agency_id) !== Number(agencyId)) throw new Error('Email client does not belong to this agency.');
  const context = client ? await resolveClientPortalContext(client,{agencyId:Number(agencyId)}) : { tenant:await Agency.findById(agencyId), learning:learning === true, clinical:clinical === true };
  if (!context.tenant) throw new Error('Email agency unavailable.');
  const domain = await inferAgencyMailDomain(agencyId);
  if (!domain) throw new Error('Configure the agency support email domain.');
  // Explicit context is used for product-native EHR records and reviewed previews.
  const isLearning = client && context.clinical ? false : learning ?? context.learning;
  const isClinical = !!(client && context.clinical) || (!isLearning && (clinical ?? (client ? context.clinical : enrollmentMailBrand({agency:context.tenant,domain}).clinical)));
  const portal = context.portal || {...context.tenant, clinical_portal:isClinical};
  const brand = enrollmentMailBrand({agency:context.tenant,domain,school:client?.client_type === 'school',channel:isLearning?'tutoring':null,clinicalOverride:isClinical});
  return {...context,client,portal:{...portal,clinical_portal:isClinical},learning:!!isLearning,clinical:!!isClinical,brand,domain,
    url:path=>clientPortalAppUrl({...portal,clinical_portal:isClinical},path)};
}

export async function clientPortalSender(context, { billing = false, appointments = false } = {}) {
  const agencyId = context.tenant.id;
  if (billing) {
    const {requireReadySender} = await import('./familyLedger/senders.js');
    return requireReadySender(agencyId,'billing');
  }
  if (!context.clinical) return (await ensureTenantNotificationsMailbox(agencyId)).notifications;
  if (appointments) {
    const { clinicalReminderSender, CLINICAL_REMINDER_ADDRESS } = await import('./clinicalReminderEmail.service.js');
    return clinicalReminderSender(agencyId,{...context.brand,displayName:'AuricWell Notifications',fromEmail:CLINICAL_REMINDER_ADDRESS});
  }
  const key = 'clinical_enrollment_portal';
  let identity = await EmailSenderIdentity.findByAgencyAndIdentityKey(agencyId,key);
  await ensurePortalGroupSender({address:'portal@auricwell.com',displayName:'AuricWell Portal'});
  if (!identity) identity = await EmailSenderIdentity.create({agencyId,identityKey:key,displayName:'AuricWell Portal',fromEmail:'portal@auricwell.com',replyTo:context.brand.replyTo,isActive:true,inboundAddresses:[]});
  if (!identity.is_active || identity.from_email !== 'portal@auricwell.com') throw new Error('Configure the active AuricWell portal sender.');
  return identity;
}

/** Shared standard delivery for clinical and learning family correspondence. */
export async function sendClientPortalEmail({ agencyId, clientId = null, context = null, billing = false, appointments = false, ...message }) {
  context ||= await clientEmailContext({agencyId,clientId});
  clientId ||= context.client?.id || null;
  message = clinicalFamilyPortalContent(message,context);
  const identity = await clientPortalSender(context,{billing,appointments});
  const brand = {...context.brand,replyTo:billing ? identity.from_email : identity.qaSenderSource ? identity.reply_to || identity.from_email : familyNotificationReplyTo(context),
    displayName:billing ? context.clinical ? 'AuricWell Billing' : `${context.tenant.name} Billing` : context.clinical ? appointments ? 'AuricWell Notifications' : 'AuricWell Portal' : `${context.tenant.name} Notifications`};
  const result = await sendEmailFromIdentity({...message,clientId,agencyId,senderIdentityId:identity.id,
    ...(!billing && clientId ? {familyNotificationContext: message.familyNotificationContext || {clientId}} : {}),
    replyToOverride:brand.replyTo,fromDisplayNameOverride:billing?`${context.tenant.name} Billing`:brand.displayName,portalEmailBrand:brand,
    html:renderPortalEmail({brand,...message}),usedFallbackSender:false});
  return identity.qaSenderSource ? {...result,qaSenderSource:identity.qaSenderSource} : result;
}
