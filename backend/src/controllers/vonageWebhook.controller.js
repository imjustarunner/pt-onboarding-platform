import { handleProviderSmsReply, forwardClientSmsToProviders } from '../services/providerSmsRelay.service.js';
import { handleStaffSmsAssistant } from '../services/staffSmsAssistant.service.js';
import { sendConversationStartNotice } from '../services/smsCommunicationNotice.service.js';
import { offerOutOfOfficeSupport, handleOutOfOfficeSupportReply } from '../services/smsOutOfOffice.service.js';
import { inspectInboundReception, enqueueCommunicationReview } from '../services/communicationReview.service.js';
import { staffNotificationBody } from '../utils/staffCommunicationChoices.js';
import { buildPublicPortalBaseUrl } from '../utils/publicPortalUrl.js';
import { deliverCompanyEventVoteReply } from '../services/companyEventSmsReply.service.js';
import { handleCompanyEventCheckinInbound } from '../services/companyEventCheckinSms.service.js';
import { handleCompanyEventTopicInbound, recordCompanyEventSmsDeliveryStatus } from '../services/companyEventSms.service.js';
/**
 * Vonage inbound SMS webhook controller.
 *
 * Vonage webhook payload (JSON, POST):
 *   msisdn   - sender phone number
 *   to       - your Vonage virtual number
 *   text     - message body
 *   messageId (or message-id) - Vonage message ID
 *   type     - "text" | "binary" | "unicode"
 *   media    - array of media objects for MMS (Messages API)
 *
 * Vonage expects HTTP 200 in response (no TwiML XML needed).
 */

import pool from '../config/database.js';
import User from '../models/User.model.js';
import Client from '../models/Client.model.js';
import UserPreferences from '../models/UserPreferences.model.js';
import UserCallSettings from '../models/UserCallSettings.model.js';
import { createNotificationAndDispatch } from '../services/notificationDispatcher.service.js';
import MessageLog from '../models/MessageLog.model.js';
import MessageAutoReplyThrottle from '../models/MessageAutoReplyThrottle.model.js';
import NotificationGatekeeperService from '../services/notificationGatekeeper.service.js';
import VonageService from '../services/vonage.service.js';
import PhoneNumberRule from '../models/PhoneNumberRule.model.js';
import SmsOptInState from '../models/SmsOptInState.model.js';
import { getSmsSender, resolveRegisteredSmsSender, prepareSmsDelivery, processSmsKeyword, recordInboundConversation } from '../services/smsCompliance.service.js';
import { sendNotifyreSms } from '../services/notifyre.service.js';
import { parseSmsKeyword as parseInboundKeyword } from '../utils/smsCompliancePolicy.js';
import SmsThreadEscalation from '../models/SmsThreadEscalation.model.js';
import Agency from '../models/Agency.model.js';
import { resolveInboundRoute } from '../services/communicationRouting.service.js';
import { handleAgencyCampaignInbound } from './agencyCampaigns.controller.js';
import { handleCompanyEventInbound } from './companyEvents.controller.js';
import { logAuditEvent } from '../services/auditEvent.service.js';
import AgencyContact from '../models/AgencyContact.model.js';
import ContactCommunicationLog from '../models/ContactCommunicationLog.model.js';
import SmsAutoReplyRuleService from '../services/smsAutoReplyRule.service.js';
import VacationScheduleSyncService from '../services/vacationScheduleSync.service.js';

async function getAgencyIdForUser(userId) {
  const agencies = await User.getAgencies(userId);
  return agencies?.[0]?.id || null;
}

function parseFeatureFlags(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw || {};
  try { return JSON.parse(raw) || {}; } catch { return {}; }
}

async function forwardEmergency({ numberId, agencyId, body, fromNumber, sendingNumber }) {
  if (!numberId) return;
  const rule = await PhoneNumberRule.getActiveRule(numberId, 'emergency_forward');
  if (!rule || rule.enabled === 0) return;
  const msg = String(body || '').toLowerCase();
  const isEmergency = msg.includes('emergency') || msg.includes('urgent');
  if (!isEmergency) return;
  if (rule.forward_to_user_id) {
    await createNotificationAndDispatch(
      {
        type: 'inbound_client_message',
        severity: 'urgent',
        title: 'Emergency SMS forwarded',
        message: `Emergency text from ${fromNumber || 'client'}.`,
        userId: rule.forward_to_user_id,
        agencyId,
        relatedEntityType: 'message_log',
        relatedEntityId: null,
        actorSource: 'Vonage'
      },
      { context: {isUrgent:true} }
    );
  }
  // Raw client content must stay in the app; personal-phone relay is not launched.

}

function buildForwardBody(template, { body, from }) {
  const fallback = `Inbound text from ${from || 'client'}: ${body || ''}`.trim();
  if (!template) return fallback;
  return String(template)
    .replace(/{{\s*from\s*}}/gi, from || '')
    .replace(/{{\s*body\s*}}/gi, body || '')
    .trim() || fallback;
}

async function forwardInboundToUser() {
  // No raw clinical SMS forwarding until the isolated, consented relay is implemented.
}
async function forwardInboundToPhone() {
  // Direct rules cannot bypass recipient consent or the unavailable relay.
}

async function listSupportStaffIdsForAgency(agencyId) {
  const [rows] = await pool.execute(
    `SELECT DISTINCT u.id
     FROM users u
     JOIN user_agencies ua ON u.id = ua.user_id
     WHERE ua.agency_id = ?
     AND u.role IN ('support','clinical_practice_assistant')
     AND ua.is_active=TRUE AND u.is_active=TRUE AND u.terminated_at IS NULL
     AND u.status NOT IN ('TERMINATED_PENDING','ARCHIVED','INACTIVE_EMPLOYEE')
     AND (u.is_archived = FALSE OR u.is_archived IS NULL)`,
    [agencyId]
  );
  return rows.map((r) => r.id);
}

async function sendAppointmentReplyText(reply, options) {
  try {
    await VonageService.sendSms({
      purpose: options.purpose,
      ...options, appointmentReplyIntent: reply.clientReply, body: String(reply.ackMessage).slice(0, 480)
    });
  } catch (error) {
    if (error.code !== 'sms_appointment_reply_opted_out') throw error;
  }
}

export const inboundSmsWebhook = async (req, res, next) => {
  try {
    // Vonage sends JSON on POST; on GET (dashboard "Webhook format: GET") params are in query.
    const body_payload = { ...(req.query || {}), ...(req.body || {}) };
    const from = body_payload.msisdn || body_payload.from || null;
    const to = body_payload.to || null;
    const body = body_payload.text || body_payload.body || '';
    const messageId = body_payload.messageId || body_payload['message-id'] || null;

    // Vonage expects 200 immediately; respond first if routing fails.
    if (!from || !to) {
      return res.status(200).json({ ok: true });
    }

    // Normalize to E.164 format for consistency with existing routing logic.
    const fromNorm = from.startsWith('+') ? from : `+${from}`;
    const toNorm = to.startsWith('+') ? to : `+${to}`;

    const incomingCarrier = req.smsProvider === 'notifyre' ? 'notifyre' : 'vonage';
    const sender = await getSmsSender(toNorm);
    if ((sender.registration?.provider || 'vonage') !== incomingCarrier) {
      return res.status(403).json({ error: 'The webhook carrier does not match this sending number' });
    }

    // Extract MMS media URLs (Vonage Messages API sends media array).
    const mediaUrls = [];
    if (Array.isArray(body_payload.media)) {
      for (const m of body_payload.media) {
        if (m?.url) mediaUrls.push(m.url);
      }
    }

    // Control keywords must win over events, appointments, care routing and forwarding.
    // This also handles staff, contacts and unknown clients on notification numbers.
    if (await processSmsKeyword({ from: fromNorm, to: toNorm, body, messageId, receivedAt: req.smsProvider === 'notifyre' ? body_payload.receivedAt : undefined,
      sendReply: (options) => VonageService.sendSms(options) })) {
      return res.status(200).json({ ok: true });
    }

    const reception = await inspectInboundReception({ from:fromNorm, to:toNorm, body });
    const holdForReview = async () => {
      await enqueueCommunicationReview({agencyId:reception.number.agency_id,numberId:reception.number.id,
        externalId:messageId,reason:reception.reason,from:fromNorm,to:toNorm,
        body:req.notifyreMediaReceipt ? `${body}${body ? '\n' : ''}[MMS attachment awaiting retrieval in Notifyre Receive Activity; receipt ${req.notifyreMediaReceipt}]`
          : body || (mediaUrls.length ? '[Multimedia message: review with support]' : '')});
      if (reception.profile?.clientId && reception.profile.clients?.length === 1) {
        const {recordSmsProfileAudit}=await import('../services/smsProfileAudit.service.js');
        await recordSmsProfileAudit({agencyId:reception.number.agency_id,numberId:reception.number.id,
          numberPurpose:reception.number.number_purpose,direction:'INBOUND',fromNumber:fromNorm,toNumber:toNorm,
          body,clientId:reception.profile.clientId,userId:reception.profile.userId || null});
      }
      return res.status(200).json({ok:true,heldForReview:true});
    };
    if (['blocked_sender','suspected_advertising'].includes(reception.reason)) return await holdForReview();
    // Notifyre delivers a media receipt, not a public attachment URL. Retain it
    // in the exact agency's encrypted review queue until media retrieval exists;
    // do not silently drop a picture-only message or forward unscanned media.
    if (incomingCarrier === 'notifyre' && req.notifyreMediaReceipt) {
      reception.reason = 'mms_attachment_pending';
      return await holdForReview();
    }
    if (incomingCarrier === 'notifyre' && await handleProviderSmsReply({sender,from:fromNorm,to:toNorm,body,messageId}))
      return res.status(200).json({ok:true,providerRelay:true});

    // SUPPORT is scoped to a sent offer; appointment and poll Y/N replies remain independent.
    if (incomingCarrier === 'notifyre' && !reception.reason && reception.number?.agency_id && reception.profile?.clientId && await handleOutOfOfficeSupportReply({
      agencyId: reception.number.agency_id, numberId: reception.number.id, clientId: reception.profile.clientId,
      from: fromNorm, to: toNorm, body, messageId
    })) return res.status(200).json({ ok: true, supportChoice: true });



    if (incomingCarrier === 'vonage') {
      if (await handleStaffSmsAssistant({from:fromNorm,to:toNorm,body,messageId})) return res.status(200).json({ok:true,staffAssistant:true});

      const eventCheckinHandled = await handleCompanyEventCheckinInbound({ from: fromNorm, to: toNorm, body, messageId });
      if (eventCheckinHandled?.handled) {
        try {
          await deliverCompanyEventVoteReply({ result: eventCheckinHandled, from: fromNorm, to: toNorm, send: options => VonageService.sendSms(options) });
        } catch (error) { console.warn('Event check-in confirmation not sent:', error?.code || 'delivery_failed'); }
        return res.status(200).json({ ok: true });
      }
      const eventTopicHandled = await handleCompanyEventTopicInbound({ from: fromNorm, to: toNorm, body, messageId,
        sendReply: (options) => VonageService.sendSms(options) });
      const companyEventHandled = eventTopicHandled?.handled ? eventTopicHandled : await handleCompanyEventInbound({ from: fromNorm, to: toNorm, body,
        smsTopicEventId: eventTopicHandled?.eventId, topicResponse: eventTopicHandled?.response });
      if (companyEventHandled?.handled) {
        try {
          await deliverCompanyEventVoteReply({ result: companyEventHandled, from: fromNorm, to: toNorm,
            send: (options) => VonageService.sendSms(options) });
        } catch (error) {
          // The vote is recorded even if a confirmation is suppressed or delivery fails.
          console.warn('Vote SMS confirmation not sent:', error?.code || 'delivery_failed');
        }
        return res.status(200).json({ ok: true });
      }

      const campaignHandled = await handleAgencyCampaignInbound({ from: fromNorm, to: toNorm, body });
      if (campaignHandled?.handled) {
        return res.status(200).json({ ok: true, message: campaignHandled.responseMessage || 'Thanks!' });
      }

      // Preserve unexpected replies for support, but never run patient Y/N/R
      // automation or provider/client forwarding on a staff notification carrier.
      if (reception.number?.agency_id) {
        reception.reason = reception.profile?.clientId ? 'client_sms_requires_notifyre' : 'staff_line_review';
        return await holdForReview();
      }
      return res.status(200).json({ ok: true });
    }

    if (reception.reason) return await holdForReview();
    await recordInboundConversation({ from: fromNorm, to: toNorm, messageId });

    const route = await resolveInboundRoute({ toNumber: toNorm, fromNumber: fromNorm });
    const { recordSmsProfileAudit } = await import('../services/smsProfileAudit.service.js');

    if (route.skipClinicalInbox) {
      // Notification / contact / provider numbers: no clinical inbox, but still
      // run appointment Y/N handling when applicable and always write profile audit.
      const agencyIdSkip = route.agencyId || null;
      const clientIdSkip = route.clientId || null;
      if (agencyIdSkip && clientIdSkip) {
        try {
          const { handleInboundSmsAppointmentReply } = await import('../services/appointmentReply.service.js');
          const apptReply = await handleInboundSmsAppointmentReply({
            agencyId: agencyIdSkip,
            clientId: clientIdSkip,
            fromNumber: fromNorm,
            rawBody: body,
            channel: 'sms'
          });
          if (apptReply?.ackMessage) {
            try {
              await sendAppointmentReplyText(apptReply, { purpose: 'care', agencyId: agencyIdSkip, clientId: clientIdSkip, to: fromNorm, from: toNorm });
            } catch (e) {
              console.warn('[VonageWebhook] non-clinical appt ACK failed:', e?.message || e);
            }
          }
        } catch (e) {
          console.warn('[VonageWebhook] non-clinical appointment reply failed:', e?.message || e);
        }
      }
      await recordSmsProfileAudit({
        agencyId: agencyIdSkip,
        direction: 'INBOUND',
        fromNumber: fromNorm,
        toNumber: toNorm,
        numberId: route.number?.id || null,
        numberPurpose: route.numberPurpose || null,
        body: body || (mediaUrls.length > 0 ? '[MMS]' : ''),
        clientId: clientIdSkip,
        userId: route.matchedUserId || null
      });
      return res.status(200).json({ ok: true, skipped: 'non_clinical_number' });
    }
    const ownerUser = route.ownerUser;
    const number = route.number;
    const numberId = number?.id || null;
    const ownerType = route.ownerType || null;
    const assignedUserId = route.careOwnerUserId || route.assignment?.user_id || ownerUser?.id || null;
    const eligibleUserIds = route.eligibleUserIds || (ownerUser ? [ownerUser.id] : []);

    if (!ownerUser && !number) {
      return res.status(200).json({ ok: true });
    }

    const client = route.client || null;
    const agencyId = route.agencyId || (ownerUser ? await getAgencyIdForUser(ownerUser.id) : null);
    const clientId = client?.id || null;
    if (route.reminderLine && !clientId) {
      reception.reason = 'reminder_sender_needs_review';
      return await holdForReview();
    }

    const directProviderCare = ownerType === 'staff' && !!assignedUserId && !!clientId;
    const disableAwayNotices = directProviderCare && body.trim().toUpperCase() === 'NOOO';
    const reminderSender = directProviderCare && /^(Y|YES|N|NO|R|RESCHEDULE)$/i.test(body.trim())
      ? await resolveRegisteredSmsSender({ agencyId, purpose: 'reminders' }) : null;
    const { configuredReminderNumberId } = await import('../services/sharedCareNumber.service.js');
    const configuredReminderId = agencyId && await configuredReminderNumberId(agencyId);
    const isReminderReply = configuredReminderId
      ? Number(numberId) === configuredReminderId
      : !directProviderCare || (MessageLog.normalizePhone(reminderSender) || reminderSender) === toNorm;
    const explicitAppointmentReply = /^(Y|YES|N|NO|R|RESCHEDULE)$/i.test(body.trim());
    if (route.allCaregiversAway && agencyId && clientId && !disableAwayNotices && !(explicitAppointmentReply && isReminderReply)) {
      await offerOutOfOfficeSupport({ route, from: fromNorm, to: toNorm, body, messageId, mediaUrls });
      return res.status(200).json({ ok: true, awaitingProviderReturn: true });
    }

    // Appointment reminder replies:
    // - Y/N/R → apply to booking, ACK, done
    // - other text with upcoming appointment → soft ACK + fall through to inbox so support can text back
    let appointmentReplyContext = null;
    if (agencyId && clientId && isReminderReply && !disableAwayNotices) {
      try {
        const { handleInboundSmsAppointmentReply } = await import('../services/appointmentReply.service.js');
        const apptReply = await handleInboundSmsAppointmentReply({
          agencyId,
          clientId,
          fromNumber: fromNorm,
          rawBody: body,
          channel: 'sms'
        });
        if (apptReply && !apptReply.fallThroughToInbox && apptReply.ackMessage) {
          await sendAppointmentReplyText(apptReply, { purpose: route.reminderLine ? 'reminders' : 'care', agencyId, clientId, to: fromNorm, from: toNorm });
          return res.status(200).json({
            ok: true,
            appointmentReply: {
              intent: apptReply.intent,
              appointmentId: apptReply.appointmentId,
              status: apptReply.status
            }
          });
        }
        if (apptReply?.fallThroughToInbox) {
          appointmentReplyContext = apptReply;
          if (apptReply.ackMessage) {
            try {
              await sendAppointmentReplyText(apptReply, { purpose: route.reminderLine ? 'reminders' : 'care', agencyId, clientId, to: fromNorm, from: toNorm });
            } catch (e) {
              console.warn('[VonageWebhook] appointment unknown-reply ACK failed:', e?.message || e);
            }
          }
        }
      } catch (e) {
        console.warn('[VonageWebhook] appointment reply handling failed:', e?.message || e);
      }
    }

    if (route.allCaregiversAway && agencyId && clientId && !disableAwayNotices) {
      await offerOutOfOfficeSupport({ route, from: fromNorm, to: toNorm, body, messageId, mediaUrls });
      return res.status(200).json({ ok: true, awaitingProviderReturn: true });
    }

    if (!directProviderCare && !route.reminderLine && body.trim().toUpperCase() === 'YES' && agencyId && clientId) {
      const handled = await SmsAutoReplyRuleService.handleYesReply({
        fromNumber: fromNorm,
        toNumber: toNorm,
        agencyId,
        clientId,
        userId: ownerUser?.id || assignedUserId,
        numberId
      });
      if (handled) {
        await VonageService.sendSms({ purpose: 'care',
          to: fromNorm,
          from: toNorm,
          body: "Your request has been received. A support representative will be in touch shortly."
        });
        return res.status(200).json({ ok: true });
      }
    }

    const keyword = parseInboundKeyword(body);
    // An ordinary inbound message is not recurring or marketing consent and must
    // never overwrite STOP. Recipient permissions are managed by the shared gate.

    const metadata = { provider: req.smsProvider || 'vonage', numberId, directProviderCare, reminderLine: !!route.reminderLine,
      ...(disableAwayNotices ? { outOfOfficeNoticesDisabled: true } : {}) };
    if (mediaUrls.length > 0) metadata.media_urls = mediaUrls;
    if (appointmentReplyContext?.needsSupport) {
      metadata.appointment_reply = {
        intent: 'unknown',
        needsSupport: true,
        appointmentId: appointmentReplyContext.appointmentId || null,
        reviewId: appointmentReplyContext.reviewId || null,
        reason: 'non_ynr_reply'
      };
    }

    const inboundLog = await MessageLog.createInbound({
      agencyId,
      userId: ownerUser?.id || assignedUserId,
      assignedUserId,
      numberId,
      ownerType,
      clientId,
      body: body || (mediaUrls.length > 0 ? '[MMS]' : ''),
      fromNumber: fromNorm,
      toNumber: toNorm,
      providerMessageSid: messageId,
      metadata
    });

    await recordSmsProfileAudit({
      agencyId,
      direction: 'INBOUND',
      fromNumber: fromNorm,
      toNumber: toNorm,
      numberId,
      numberPurpose: route.numberPurpose || number?.number_purpose || null,
      body: body || (mediaUrls.length > 0 ? '[MMS]' : ''),
      messageLogId: inboundLog?.id || null,
      clientId: clientId || null,
      userId: route.matchedUserId || null
    });

    if (!keyword && !appointmentReplyContext) {
      if (!route.reminderLine) await forwardClientSmsToProviders({route,from:fromNorm,to:toNorm,body,messageId,inboundLogId:inboundLog?.id,mediaUrls});
    }

    if (!disableAwayNotices && !keyword && !appointmentReplyContext?.ackMessage) {
      try {
        await sendConversationStartNotice({agencyId,numberId,clientId,userId:assignedUserId,
          from:toNorm,to:fromNorm,inboundLogId:inboundLog?.id});
      } catch(error) { console.warn('[VonageWebhook] Communication notice unavailable:',error.code||'notice_failed'); }
    }

    if (agencyId && clientId && inboundLog?.id) {
      try {
        const SmsCareThread = (await import('../models/SmsCareThread.model.js')).default;
        await SmsCareThread.upsert({
          agencyId,
          clientId,
          numberId,
          ownerUserId: route.careOwnerUserId || ownerUser?.id || assignedUserId || null,
          careState: route.careState || 'under_care',
          supportAccess: route.supportAccess || 'observe',
          lastInboundAt: new Date()
        });
      } catch (e) {
        console.warn('[VonageWebhook] sms_care_threads upsert failed:', e?.message || e);
      }
    }

    if (agencyId && fromNorm && inboundLog?.id) {
      try {
        const contact = await AgencyContact.findByPhone(fromNorm, agencyId);
        if (contact) {
          await ContactCommunicationLog.create({
            contactId: contact.id,
            channel: 'sms',
            direction: 'inbound',
            body: body || '',
            externalRefId: String(inboundLog.id),
            metadata: { from_number: fromNorm, to_number: toNorm, message_log_id: inboundLog.id }
          });
        }
      } catch (e) {
        console.warn('[VonageWebhook] Contact comm log (inbound) failed:', e.message);
      }
    }

    await logAuditEvent(req, {
      actionType: 'sms_inbound_received',
      agencyId,
      userId: ownerUser?.id || assignedUserId || null,
      metadata: { clientId, messageLogId: inboundLog?.id || null, numberId, ownerType, hasKeyword: !!keyword }
    });

    if (disableAwayNotices) return res.status(200).json({ ok: true, outOfOfficeNoticesDisabled: true });

    const prefs = ownerUser ? await UserPreferences.findByUserId(ownerUser.id) : null;

    if (agencyId && ownerUser?.id) {
      const isOnVacation = await VacationScheduleSyncService.isUserOnVacation(ownerUser.id, agencyId);
      const settings = await UserCallSettings.getByUserId(ownerUser.id);
      
      if (!directProviderCare && !route.careOwnerUserId && isOnVacation && settings?.voicemail_vacation_message) {
        // Send immediate vacation auto-reply if they have a message set
        try {
          const from = MessageLog.normalizePhone(toNorm) || toNorm;
          const to = MessageLog.normalizePhone(fromNorm) || fromNorm;
          const body = settings.voicemail_vacation_message;

          const outboundLog = await MessageLog.createOutbound({
            agencyId,
            userId: ownerUser.id,
            clientId,
            body,
            fromNumber: from,
            toNumber: to,
            metadata: { vacationReply: true, provider: req.smsProvider || 'vonage', triggerInboundId: inboundLog?.id }
          });

          const msg = await VonageService.sendSms({ purpose: 'care', to, from, body });
          await MessageLog.markSent(outboundLog.id, msg.sid, { vacationReply: true, provider: req.smsProvider || 'vonage', status: msg.status });
        } catch (e) {
          console.warn('[VonageWebhook] Vacation SMS reply failed:', e.message);
        }
      }

      const agency = await Agency.findById(agencyId);
      const flags = parseFeatureFlags(agency?.feature_flags);
      const mirrorEnabled = prefs?.sms_support_mirror_enabled === true || prefs?.sms_support_mirror_enabled === 1;
      const supportPhone = MessageLog.normalizePhone(flags.smsSupportFallbackPhone || agency?.phone_number) ||
        flags.smsSupportFallbackPhone || agency?.phone_number || null;
      if (mirrorEnabled && supportPhone && clientId && (number?.phone_number || ownerUser?.system_phone_number)) {
        try {
          const supportBody = staffNotificationBody('inbound_client_message',buildPublicPortalBaseUrl(agency));
          const staffFrom = await resolveRegisteredSmsSender({agencyId, purpose:'workforce'});
          if (!staffFrom) throw new Error('No approved staff notification sender is configured');
          await VonageService.sendSms({ purpose: 'workforce', agencyId, staffNotificationKind:'messageAlerts',
            to: supportPhone,
            from: staffFrom,
            body: supportBody
          });
          await SmsThreadEscalation.createOrKeep({
            agencyId,
            userId: ownerUser.id,
            clientId,
            inboundLogId: inboundLog?.id || null,
            escalatedToPhone: supportPhone,
            escalationType: 'provider_mirror',
            threadMode: 'read_only',
            metadata: { mirrored: true }
          });
        } catch (e) {
          console.warn('[VonageWebhook] Support mirror SMS failed:', e.message);
        }
      }
    }

    if (numberId && !keyword) {
      const forwardRule = await PhoneNumberRule.getActiveRule(numberId, 'forward_inbound');
      if (forwardRule && (forwardRule.forward_to_user_id || forwardRule.forward_to_phone)) {
        const forwardBody = buildForwardBody(forwardRule.auto_reply_text, { body, from: fromNorm });
        try {
          if (forwardRule.forward_to_user_id) {
            await forwardInboundToUser({ number, body: forwardBody, from: fromNorm, userId: forwardRule.forward_to_user_id });
          }
          if (forwardRule.forward_to_phone) {
            await forwardInboundToPhone({ number, body: forwardBody, from: fromNorm, phone: forwardRule.forward_to_phone });
          }
        } catch (e) {
          console.warn('[VonageWebhook] Inbound forward failed:', e.message);
        }
      }
    }

    let notifyUserIds = eligibleUserIds;
    if (eligibleUserIds.length > 0) {
      const withSmsInbound = [];
      for (const uid of eligibleUserIds) {
        const settings = await UserCallSettings.getByUserId(uid);
        const enabled = settings?.sms_inbound_enabled !== false && settings?.sms_inbound_enabled !== 0;
        if (enabled) withSmsInbound.push(uid);
      }
      notifyUserIds = withSmsInbound;
    }

    if (agencyId && inboundLog?.sms_thread_key && !keyword) {
      try {
        const { syncSmsThreads } = await import('../services/channelInboxAdapter.service.js');
        await syncSmsThreads({ agencyId, threadKey: inboundLog.sms_thread_key, limit: 1 });
      } catch (error) {
        console.warn('[Inbound SMS] Conversa conversation preparation needs retry:', error.code || 'sync_failed');
      }
    }

    if (agencyId && notifyUserIds.length > 0) {
      const clinicianName = ownerUser ? `${ownerUser.first_name} ${ownerUser.last_name?.slice(0, 1) || ''}.` : 'assigned clinician';
      const apptCtx = appointmentReplyContext?.needsSupport
        ? ` Appointment #${appointmentReplyContext.appointmentId} — reply was not Y/N/R; engage in texting.`
        : '';
      const inboundTitle = appointmentReplyContext?.needsSupport
        ? 'Appointment text needs a reply'
        : 'New inbound client message';
      const inboundMessage = client?.initials
        ? `New message from client ${client.initials}.${apptCtx}`
        : `New inbound message received.${apptCtx}`;

      for (const userId of notifyUserIds) {
        await createNotificationAndDispatch(
          {
            type: 'inbound_client_message',
            severity: 'info',
            title: inboundTitle,
            message: inboundMessage,
            userId,
            agencyId,
            relatedEntityType: 'message_log',
            relatedEntityId: inboundLog.id,
            actorSource: 'Vonage'
          },
          { context: {} }
        );
      }

      const eligibleSet = new Set(notifyUserIds.map(Number));
      const supportIds = await listSupportStaffIdsForAgency(agencyId);
      // Always notify support for ambiguous appointment replies (even if also assigned)
      const supportNotified = new Set();
      for (const supportUserId of supportIds) {
        if (!appointmentReplyContext?.needsSupport && eligibleSet.has(Number(supportUserId))) continue;
        const supportSettings = await UserCallSettings.getByUserId(supportUserId);
        if (supportSettings?.sms_inbound_enabled === false || supportSettings?.sms_inbound_enabled === 0) continue;
        supportNotified.add(Number(supportUserId));
        await createNotificationAndDispatch(
          {
            type: 'support_safety_net_alert',
            severity: 'info',
            title: appointmentReplyContext?.needsSupport
              ? 'Support: appointment SMS needs engagement'
              : 'Safety Net: inbound client message',
            message: appointmentReplyContext?.needsSupport
              ? (client?.initials
                ? `${client.initials} replied about appointment #${appointmentReplyContext.appointmentId} with free text — open texting to respond. (${clinicianName})`
                : `Client free-text reply on appointment #${appointmentReplyContext.appointmentId} — open texting to respond. (${clinicianName})`)
              : (client?.initials
                ? `Inbound message from ${client.initials} (${clinicianName})`
                : `Inbound message (${clinicianName})`),
            userId: supportUserId,
            agencyId,
            relatedEntityType: 'message_log',
            relatedEntityId: inboundLog.id,
            actorSource: 'Vonage'
          },
          { context: {} }
        );
      }

      // If no assigned SMS recipients but appointment needs support, still hit support list
      if (appointmentReplyContext?.needsSupport && supportNotified.size === 0 && supportIds.length === 0) {
        console.warn('[VonageWebhook] Appointment free-text reply but no support staff to notify', {
          agencyId,
          appointmentId: appointmentReplyContext.appointmentId
        });
      }
    } else if (agencyId && appointmentReplyContext?.needsSupport) {
      // No assigned inbox users — still escalate to support so the thread is actionable
      const supportIds = await listSupportStaffIdsForAgency(agencyId);
      for (const supportUserId of supportIds) {
        const supportSettings = await UserCallSettings.getByUserId(supportUserId);
        if (supportSettings?.sms_inbound_enabled === false || supportSettings?.sms_inbound_enabled === 0) continue;
        await createNotificationAndDispatch(
          {
            type: 'support_safety_net_alert',
            severity: 'info',
            title: 'Support: appointment SMS needs engagement',
            message: client?.initials
              ? `${client.initials} sent free text about appointment #${appointmentReplyContext.appointmentId}. Open texting to respond.`
              : `Client free-text about appointment #${appointmentReplyContext.appointmentId}. Open texting to respond.`,
            userId: supportUserId,
            agencyId,
            relatedEntityType: 'message_log',
            relatedEntityId: inboundLog?.id || null,
            actorSource: 'Vonage'
          },
          { context: {} }
        );
      }
    }

    const autoReplyEnabled = prefs?.auto_reply_enabled === true || prefs?.auto_reply_enabled === 1;
    const smsEnabled = prefs?.sms_enabled === true || prefs?.sms_enabled === 1;
    const ruleAutoReply = numberId ? await PhoneNumberRule.getActiveRule(numberId, 'after_hours') : null;
    const autoReplyMessage = ruleAutoReply?.auto_reply_text || prefs?.auto_reply_message || null;

    if (!directProviderCare && (autoReplyEnabled || ruleAutoReply) && smsEnabled && autoReplyMessage) {
      const decision = await NotificationGatekeeperService.decideChannels({
        userId: ownerUser?.id || assignedUserId,
        context: { severity: 'info' }
      });

      const isOutsideQuietHours = decision.reasonCodes?.includes('quiet_hours_outside_window');
      if (isOutsideQuietHours) {
        const last = await MessageAutoReplyThrottle.getLastSentAt(ownerUser.id, fromNorm);
        const lastDate = last ? new Date(last) : null;
        const now = new Date();
        const hoursSince = lastDate ? (now.getTime() - lastDate.getTime()) / (1000 * 60 * 60) : Infinity;

        if (hoursSince >= 4) {
          try {
            if (ownerUser?.system_phone_number || number?.phone_number) {
              const outboundLog = await MessageLog.createOutbound({
                agencyId,
                userId: ownerUser?.id || assignedUserId,
                assignedUserId,
                numberId,
                ownerType,
                clientId,
                body: autoReplyMessage,
                fromNumber: number?.phone_number || ownerUser.system_phone_number,
                toNumber: fromNorm,
                deliveryStatus: 'pending',
                metadata: { autoReply: true, provider: req.smsProvider || 'vonage', numberId }
              });

              // Preserve registration, consent and STOP checks, then use only
              // Notifyre's transport for this patient-facing acknowledgment.
              const careFrom = await resolveRegisteredSmsSender({ agencyId, purpose: 'care', numberId });
              if (!careFrom) throw new Error('No approved Notifyre care sender is configured');
              const delivery = await prepareSmsDelivery({ purpose: 'care', agencyId,
                to: MessageLog.normalizePhone(fromNorm) || fromNorm,
                from: careFrom, body: autoReplyMessage });
              const msg = await sendNotifyreSms(delivery);

              await MessageLog.markSent(outboundLog.id, msg.sid, { autoReply: true, provider: req.smsProvider || 'vonage', status: msg.status });
              if (ownerUser?.id) {
                await MessageAutoReplyThrottle.upsertNow(ownerUser.id, fromNorm);
              }
            }
          } catch (sendErr) {
            console.warn('[VonageWebhook] Auto-reply send failed:', sendErr.message);
          }
        }
      }
    }

    if (agencyId) {
      const agency = await Agency.findById(agencyId);
      const flags = parseFeatureFlags(agency?.feature_flags);
      const complianceMode = String(flags.smsComplianceMode || 'opt_in_required');
      if (complianceMode === 'opt_in_required' && numberId && clientId) {
        const optState = await SmsOptInState.findByClientNumber({ clientId, numberId });
        if (optState?.status === 'opted_out') {
          return res.status(200).json({ ok: true });
        }
      }
    }

    await forwardEmergency({ numberId, agencyId, body, fromNumber: fromNorm, sendingNumber: toNorm });

    res.status(200).json({ ok: true });
  } catch (e) {
    next(e);
  }
};

/**
 * Vonage delivery status webhook.
 * Vonage calls this URL (set as `statusUrl` on your account or numbers) with delivery receipts.
 */
export const deliveryStatusWebhook = async (req, res) => {
  // Best-effort: log status updates to message_logs if we can match by messageId.
  try {
    const merged = { ...(req.query || {}), ...(req.body || {}) };
    const messageId = merged.messageId || merged['message-id'] || merged.message_id || merged.message_uuid;
    const status = merged.status;
    if (messageId && status) {
      // Map Vonage status to a normalized value.
      const normalizedStatus = String(status).toLowerCase();
      await (await import('../services/auricwell/clientMessaging.js')).acceptVonageClientDelivery(messageId, normalizedStatus);
      await recordCompanyEventSmsDeliveryStatus(messageId, normalizedStatus);
      await pool.execute(
        `UPDATE message_logs
         SET delivery_status = ?
         WHERE JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.sid')) = ?
            OR twilio_message_sid = ?`,
        [normalizedStatus, messageId, messageId]
      );
    }
  } catch (e) {
    console.warn('[VonageWebhook] deliveryStatusWebhook error:', e.message);
  }
  res.status(200).json({ ok: true });
};
