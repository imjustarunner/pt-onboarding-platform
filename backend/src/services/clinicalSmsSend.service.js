import { resolveRelayFamily, resolveGuardianTextRecipient } from './providerSmsRelayIdentity.service.js';
import { assertClinicalSmsRecipient, staffSmsIdentity } from './clinicalSmsAccess.service.js';
import { parseSmsThreadKey, normalizeSmsPhone, smsThreadKey } from '../utils/smsThreadIdentity.js';
import pool from '../config/database.js';
import User from '../models/User.model.js';
import Client from '../models/Client.model.js';
import MessageLog from '../models/MessageLog.model.js';
import UserCallSettings from '../models/UserCallSettings.model.js';
import SmsThreadEscalation from '../models/SmsThreadEscalation.model.js';
import AgencyContact from '../models/AgencyContact.model.js';
import ContactCommunicationLog from '../models/ContactCommunicationLog.model.js';
import NotificationGatekeeperService from './notificationGatekeeper.service.js';
import VonageService from './vonage.service.js';
import { resolveClinicalSmsLine } from './clinicalSmsLine.service.js';
import { dispatchClinicalSmsAttempt } from './clinicalSmsAttempt.service.js';
import { makeConversaSendIntent, withConversaSendIntent, assertConversaIntentScope } from './conversaSendIntent.service.js';

function parseIntOrNull(v) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

async function getAgencyIdsForUser(userId) {
  const agencies = await User.getAgencies(userId);
  return (agencies || [])
    .map((a) => Number(a?.id))
    .filter((id) => Number.isFinite(id) && id > 0);
}

async function assertClientAgencyAccess(userId, client) {
  const clientAgencyId = client?.agency_id ? Number(client.agency_id) : null;
  if (!clientAgencyId) return true;
  const agencyIds = await getAgencyIdsForUser(userId);
  if (!agencyIds.includes(clientAgencyId)) {
    const err = new Error('Access denied to this client');
    err.status = 403;
    throw err;
  }
  return true;
}

/**
 * Send a clinical 1:1 SMS (shared by Messages hub and Unified Inbox SMS threads).
 */
export async function sendClinicalSms({
  userId,
  clientId = null,
  contactId = null,
  body,
  numberId = null,
  mediaUrls = null,
  guardianUserId = null, auditUserId = null, threadKey = null, relayRecipient = null, preview = false, startsParentContactConversation = false, supportInbox = false, conversaIntentId = null, submissionIntent = null, queueDispatchId = null, queueDispatchAgencyId = null, intentContext = null,
  appointmentAgencyId = null, expectedTextDestination = null
} = {}) {
  const uid = parseIntOrNull(userId);
  const cid = parseIntOrNull(clientId);
  const aid = parseIntOrNull(contactId);
  const hasMedia = Array.isArray(mediaUrls) && mediaUrls.length > 0;
  const text = String(body || '').trim();

  if (guardianUserId != null && (!cid || aid || !Number.isSafeInteger(Number(guardianUserId)) || Number(guardianUserId) < 1)) throw Object.assign(new Error('Select a linked guardian for this client.'), {status:400});
  if ((!cid && !aid) || (!text && !hasMedia)) {
    throw Object.assign(new Error('(clientId or contactId) and (body or mediaUrls) are required'), { status: 400 });
  }

  const user = await User.findById(uid);
  if (!user) throw Object.assign(new Error('User not found'), { status: 404 });

  let client = null;
  let contact = null;
  let targetPhone = null;
  let targetAgencyId = null;
  let recipient = null;
  const phoneThread = threadKey ? parseSmsThreadKey(threadKey) : null;
  if (threadKey && (!phoneThread || phoneThread.clientId !== cid || phoneThread.contactId !== aid)) {
    throw Object.assign(new Error('SMS conversation does not match recipient'), { status: 400 });
  }

  if (cid) {
    client = await Client.findById(cid, { includeSensitive: true });
    if (!client) throw Object.assign(new Error('Client not found'), { status: 404 });
    if (appointmentAgencyId != null) {
      const { clientAgencyMembership } = await import('./clientServiceEnrollment.service.js');
      if (!await clientAgencyMembership(cid, appointmentAgencyId)) {
        throw Object.assign(new Error('Client no longer belongs to the appointment agency.'), { status: 403 });
      }
      client = { ...client, agency_id: Number(appointmentAgencyId) };
    }
    await assertClientAgencyAccess(uid, client);
    if (guardianUserId != null) recipient = await resolveGuardianTextRecipient(client, guardianUserId);
    else if (phoneThread) {
      recipient = await resolveRelayFamily(client, phoneThread.toNumber);
      if (!recipient) throw Object.assign(new Error('Replies are blocked because this number could not be verified for this client. Ask the care team to check the family contact and texting permissions in the client chart.'), { status: 409 });
    }
    if (!recipient && client.contact_phone) {
      recipient = await resolveRelayFamily(client, client.contact_phone);
      if (!recipient) throw Object.assign(new Error('Choose a verified client or guardian number before texting.'), { status: 409 });
    }
    targetPhone = recipient?.phone || client.contact_phone;
    targetAgencyId = client.agency_id;
  } else if (aid) {
    contact = await AgencyContact.findById(aid);
    if (!contact) throw Object.assign(new Error('Contact not found'), { status: 404 });
    const agencyIds = await getAgencyIdsForUser(uid);
    if (!agencyIds.includes(Number(contact.agency_id))) throw Object.assign(new Error('Access denied to this contact'), { status: 403 });
    targetPhone = contact.phone;
    targetAgencyId = contact.agency_id;
  }

  // Internal relay-only option. Controllers never accept this from request bodies.
  if (relayRecipient) {
    const family = await resolveRelayFamily(client, relayRecipient.phone);
    if (!family || family.guardianUserId !== Number(relayRecipient.guardianUserId))
      throw Object.assign(new Error('The family recipient is no longer authorized'), { status: 403 });
    targetPhone = family.phone;
    recipient = family;
  }

  await assertClinicalSmsRecipient({ user, client, contact, appointmentScoped: appointmentAgencyId != null });
  const authored = staffSmsIdentity(user, body);

  if (!targetPhone) {
    throw Object.assign(new Error('Recipient does not have a contact phone assigned'), { status: 400 });
  }

  if (process.env.AURICWELL_ENABLED === 'true' && targetAgencyId) {
    const { platformIntegrations } = await import('./auricwell/platformIntegrations.js');
    const { settings } = await platformIntegrations();
    const [practices] = await pool.execute("SELECT id FROM auricwell_practices WHERE agency_id=? AND status='active'", [targetAgencyId]);
    if (settings.clientMessaging.routes.some(r => practices.some(p => p.id === r.practiceId))) {
      throw Object.assign(new Error('Use the Agency client text inbox in Communications. This agency uses its configured clinical messaging workflow.'), { status: 409 });
    }
  }

  if (phoneThread) {
    if (normalizeSmsPhone(targetPhone) !== phoneThread.toNumber) throw Object.assign(new Error('This contact’s number has changed. Start a new conversation to use their current number.'), { status: 409 });
    const [numbers] = await pool.execute('SELECT id FROM twilio_numbers WHERE agency_id = ? AND phone_number = ? LIMIT 1', [targetAgencyId, phoneThread.fromNumber]);
    if (!numbers.length) throw Object.assign(new Error('The sending number for this conversation is unavailable'), { status: 409 });
    if (numberId && Number(numberId) !== Number(numbers[0].id)) {
      throw Object.assign(new Error('A reply must use the sending line for this conversation. Start a new text to change lines.'), { status: 409 });
    }
    numberId = numbers[0].id;
  }
  const resolved = await resolveClinicalSmsLine({
    user, agencyId: targetAgencyId, clientId: cid, numberId, threadKey, supportInbox
  });
  if (resolved?.error === 'split_lines_required') {
    throw Object.assign(new Error('This organization needs a registered provider line and a separate reminders and Support line before personal texting is available.'), { status: 409 });
  }
  if (resolved?.error === 'reminder_line_support_only') {
    throw Object.assign(new Error('The reminder line is available for Support replies only. Start a new text from the provider line.'), { status: 403 });
  }
  if (resolved?.error === 'number_unavailable') {
    throw Object.assign(new Error('Selected number is unavailable'), { status: 404 });
  }
  if (resolved?.error === 'number_not_assigned') {
    throw Object.assign(new Error('Selected number is not assigned to you'), { status: 403 });
  }
  if (resolved?.error === 'number_not_accessible') {
    throw Object.assign(new Error('Selected number is not accessible for this agency'), { status: 403 });
  }
  if (!resolved?.number) {
    throw Object.assign(
      new Error(
        'You need a texting number assigned to you to send messages. Contact your administrator to get a number assigned.'
      ),
      { status: 400 }
    );
  }

  const callSettings = await UserCallSettings.getByUserId(uid);
  const smsOutboundEnabled = callSettings?.sms_outbound_enabled !== false && callSettings?.sms_outbound_enabled !== 0;
  if (!smsOutboundEnabled) {
    throw Object.assign(new Error('Outbound texting is disabled in your communication settings.'), { status: 403 });
  }

  if (cid) {
    const activeEscalation = await SmsThreadEscalation.findActive({ userId: uid, clientId: cid }).catch(() => null);
    if (activeEscalation && activeEscalation.thread_mode === 'read_only') {
      throw Object.assign(
        new Error('This thread is currently escalated to support in read-only mode for the provider.'),
        { status: 403 }
      );
    }
  }

  const fromNumber = resolved.number.phone_number;
  if (expectedTextDestination && (normalizeSmsPhone(targetPhone) !== expectedTextDestination.to
      || Number(recipient?.guardianUserId || 0) !== Number(expectedTextDestination.recipientId)
      || (expectedTextDestination.from && normalizeSmsPhone(fromNumber) !== expectedTextDestination.from))) {
    throw Object.assign(new Error('The texting number changed. Reload the appointment and review the recipient.'), { status: 409 });
  }
  const { resolveRegisteredSmsSender } = await import('./smsCompliance.service.js');
  const reminder = await resolveRegisteredSmsSender({ agencyId: targetAgencyId, purpose: 'reminders' });
  if (!reminder || (reminder === fromNumber && !supportInbox)) {
    throw Object.assign(new Error('This organization’s reminders and provider lines must be registered separately.'), { status: 409 });
  }
  if (phoneThread && normalizeSmsPhone(fromNumber) !== phoneThread.fromNumber) throw Object.assign(new Error('The sending number for this conversation has changed'), { status: 409 });
  const resolvedNumberId = resolved?.number?.id || null;
  const ownerType = resolved?.ownerType || (resolved?.number ? 'agency' : 'staff');
  const assignedUserId = resolved?.assignment?.user_id || uid;

  const requireConfirmedCare = !threadKey && !relayRecipient;
  if (preview) {
    const { prepareSmsDelivery } = await import('./smsCompliance.service.js');
    const prepared = await prepareSmsDelivery({ purpose: 'care', requireConfirmedCare, agencyId: targetAgencyId, clientId: cid, recipientUserId: recipient?.guardianUserId ?? null,
      to: targetPhone, from: fromNumber, body: authored.body, senderFirstName: authored.senderFirstName });
    if (appointmentAgencyId != null) {
      const { smsTransport } = await import('./notifyre.service.js');
      smsTransport(prepared);
    }
    return { eligible: true, from: prepared.from, to: prepared.to, numberId: resolvedNumberId };
  }

  // Phone- and campaign-scoped consent is enforced by VonageService for every send.

  const decision = await NotificationGatekeeperService.decideChannels({
    userId: uid,
    context: { severity: 'info' }
  });

  const outboundMetadata = {
    provider: 'unknown', gatekeeper: decision, numberId: resolvedNumberId,
    clinicalSmsAttempt: { version: 1, outcome: 'awaiting_provider' },
    guardianUserId: recipient?.guardianUserId || null,
    startsParentContactConversation
  };
  if (hasMedia) outboundMetadata.media_urls = mediaUrls;

  const intent = submissionIntent || ((conversaIntentId != null || queueDispatchId != null) ? makeConversaSendIntent({ key: conversaIntentId, queueId: queueDispatchId,
    actorId: uid, agencyId: targetAgencyId, operation: queueDispatchId != null ? 'sms_queue_dispatch' : 'clinical_sms',
    payload: { clientId: cid, contactId: aid, guardianUserId: recipient?.guardianUserId || null,
      fromNumber, targetPhone, numberId: resolvedNumberId, text, mediaUrls: hasMedia ? mediaUrls : null,
      startsParentContactConversation, threadKey, supportInbox } }) : null);
  if (intent || intentContext) assertConversaIntentScope(intent || intentContext, uid, targetAgencyId);
  if (queueDispatchId != null && Number(queueDispatchAgencyId) !== Number(targetAgencyId)) {
    throw Object.assign(new Error('The queued text no longer belongs to its reviewed organization. Review before sending.'), { status: 409, code: 'CONVERSA_INTENT_CONFLICT' });
  }
  const dispatch = async (context) => {
    const outboundLog = await MessageLog.createOutbound({
      agencyId: targetAgencyId || null,
      userId: uid,
      assignedUserId,
      numberId: resolvedNumberId,
      ownerType,
      clientId: cid,
      agencyContactId: aid,
      body: authored.body,
      fromNumber,
      toNumber: targetPhone,
      // This durable row is recorded before transport I/O. A process crash at
      // any later point leaves a conservative review state, not a retryable failure.
      deliveryStatus: 'unknown',
      providerMessageSid: null,
      metadata: context ? { ...outboundMetadata, conversaSendIntentId: context.intentId } : outboundMetadata
    });
    if (context) await context.linkReference({ messageLogId: outboundLog?.id });

    const { messageLog: updated } = await dispatchClinicalSmsAttempt({
      attemptId: outboundLog?.id,
      send: () => VonageService.sendSms({ purpose: 'care', requireConfirmedCare, agencyId: targetAgencyId, clientId: cid || contact?.client_id || null, recipientUserId: recipient?.guardianUserId ?? null,
        to: MessageLog.normalizePhone(targetPhone) || targetPhone,
        from: MessageLog.normalizePhone(fromNumber) || fromNumber,
        body: authored.body, senderFirstName: authored.senderFirstName,
        mediaUrl: hasMedia ? mediaUrls : null
      }),
      persist: outcome => MessageLog.recordClinicalSmsOutcome(outboundLog.id, {
        agencyId: targetAgencyId || null, userId: uid, ...outcome
      })
    });

    return { outboundLog, updated };
  };
  const { outboundLog, updated } = intent ? await withConversaSendIntent(intent, dispatch,
    { database: pool, summarize: result => ({ messageLogId: result.updated?.id || result.outboundLog?.id }) }) : await dispatch(intentContext);

  // From here on, acceptance is authoritative. Projection/audit failures are
  // repairable local work, not reasons to mark an accepted text rejected.
  try {
    try {
      const matchedContact =
        aid ? await AgencyContact.findById(aid) : await AgencyContact.findByPhone(targetPhone, targetAgencyId);
      if (matchedContact) {
        const existing = await ContactCommunicationLog.findByExternalRefId(String(outboundLog.id));
        if (!existing) {
          await ContactCommunicationLog.create({
            contactId: matchedContact.id,
            channel: 'sms',
            direction: 'outbound',
            body: authored.body,
            externalRefId: String(outboundLog.id),
            metadata: { fromNumber, toNumber: targetPhone, messageLogId: outboundLog.id }
          });
        }
      }
    } catch {
      /* best-effort */
    }

    try {
      const { recordSmsProfileAudit } = await import('./smsProfileAudit.service.js');
      await recordSmsProfileAudit({
        agencyId: targetAgencyId || null,
        direction: 'OUTBOUND',
        fromNumber,
        toNumber: targetPhone,
        numberId: resolvedNumberId,
        numberPurpose: resolved?.number?.number_purpose || null,
        body: authored.body,
        messageLogId: updated?.id || outboundLog?.id || null,
        clientId: cid || null,
        userId: recipient?.guardianUserId || null
      });
    } catch {
      /* best-effort */
    }

    if (cid) {
      await SmsThreadEscalation.resolveActive({ userId: uid, clientId: cid }).catch(() => {});
    }

    const key = updated?.sms_thread_key || smsThreadKey({
      clientId: cid, contactId: aid, fromNumber, toNumber: targetPhone, direction: 'outbound'
    });
    if (key) {
      const { syncSmsThreads } = await import('./channelInboxAdapter.service.js');
      await syncSmsThreads({ agencyId: targetAgencyId, threadKey: key, limit: 1 });
    }

    return {
      messageLog: updated,
      clientId: cid,
      contactId: aid,
      auditUserId: auditUserId || uid
    };
  } catch {
    console.warn('[clinical SMS] accepted message needs projection review:', outboundLog.id);
    return { messageLog: updated, clientId: cid, contactId: aid, auditUserId: auditUserId || uid, projectionPending: true };
  }
}

export function parseSmsConversationTarget(conversation) {
  const ext = String(conversation?.external_thread_id || '');
  const keyed = parseSmsThreadKey(ext);
  if (keyed) return keyed;
  let clientId = null;
  let contactId = null;
  const clientMatch = ext.match(/^sms:client:(\d+)$/);
  const contactMatch = ext.match(/^sms:contact:(\d+)$/);
  if (clientMatch) clientId = Number(clientMatch[1]);
  else if (contactMatch) contactId = Number(contactMatch[1]);
  return { clientId, contactId };
}
