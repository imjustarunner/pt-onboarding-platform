import crypto from 'node:crypto';
import { smsPolicyError, validateSmsRegistration } from '../utils/smsCompliancePolicy.js';
import { assertSmsCarrierPurpose, assertNotifyreAgencyCampaign } from '../utils/smsCarrierPolicy.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { tagSmsSubmissionError } from './clinicalSmsAttempt.service.js';
import { isPerfIsolationEnabled, perfSyntheticBlockedResult } from '../utils/perfIsolation.js';
import { beginGuardianSmsTracking, finishGuardianSmsTracking } from './guardianSmsFailureTracking.service.js';

export { CLIENT_SMS_PURPOSES } from '../utils/smsCarrierPolicy.js';
export function smsTransport(delivery, env = process.env) {
  const registration = delivery.registration || {};
  const carrier = assertSmsCarrierPurpose(delivery);
  if (carrier === 'vonage') return carrier;
  assertNotifyreAgencyCampaign(registration, delivery.agencyId, env);
  if (validateSmsRegistration(registration).length) {
    throw smsPolicyError('notifyre_client_scope_required', 'Notifyre is limited to the approved client notification campaign.');
  }
  if (env.NOTIFYRE_ENABLED !== 'true' || !env.NOTIFYRE_API_TOKEN || !env.NOTIFYRE_WEBHOOK_SECRET || !env.NOTIFYRE_BAA_REFERENCE) {
    throw smsPolicyError('notifyre_not_ready', 'Notifyre client messaging is awaiting activation.');
  }
  return 'notifyre';
}

export async function sendNotifyreSms(delivery, { fetchImpl = fetch, env = process.env } = {}) {
  if (isPerfIsolationEnabled(env)) {
    const res = perfSyntheticBlockedResult('notifyre_sms', delivery?.to);
    return { sid: `notifyre:${res.id}`, status: 'isolated_no_external_send', to: delivery?.to || null, provider: 'notifyre', perfIsolationBlocked: true };
  }
  try {
    if (smsTransport(delivery, env) !== 'notifyre') throw new Error('A Notifyre registration is required.');
  } catch (error) { throw tagSmsSubmissionError(error, 'not_submitted', 'notifyre'); }
  // Failure to record a notification must never convert a carrier acceptance into a retry.
  const trackingWarning = () => console.warn('[guardian-sms] Failure notice tracking needs review.');
  const notice = delivery.guardianFailureTarget
    ? await Promise.resolve().then(() => beginGuardianSmsTracking(delivery)).catch(trackingWarning)
    : null;
  const finishNotice = (state, sid) => (notice ? finishGuardianSmsTracking(notice, state, sid).catch(trackingWarning) : Promise.resolve());
  let response, data;
  try {
    response = await fetchImpl('https://api.notifyre.com/sms/send', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'x-api-token': env.NOTIFYRE_API_TOKEN, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ Body: delivery.body, From: delivery.from,
        Recipients: [{ type: 'mobile_number', value: delivery.to }], AddUnsubscribeLink: false,
        CampaignName: 'client-notifications' })
    });
    data = await response.json();
  } catch {
    await finishNotice('review');
    // An uncertain network result must never trigger a second carrier send.
    throw tagSmsSubmissionError(smsPolicyError('notifyre_delivery_uncertain', 'Notifyre did not confirm acceptance. Check message activity before retrying.'), 'uncertain', 'notifyre');
  }
  const payload = data?.payload || data?.Payload;
  const id = payload?.smsMessageID || payload?.SmsMessageID;
  const invalid = payload?.invalidToNumbers || payload?.InvalidToNumbers || [];
  if (!response.ok || (data?.success ?? data?.Success) !== true || typeof id !== 'string' || !id.trim() ||
      !Array.isArray(invalid) || invalid.length) {
    // Contradictory or incomplete responses are not evidence of non-delivery.
    const explicitRejection = (data?.success ?? data?.Success) === false && !id && response.ok;
    if (explicitRejection) {
      await finishNotice('failed');
      throw tagSmsSubmissionError(smsPolicyError('notifyre_send_rejected', 'Notifyre did not accept this message. Check the campaign, sender and recipient in Notifyre.'), 'rejected', 'notifyre');
    }
    await finishNotice('review');
    throw tagSmsSubmissionError(smsPolicyError('notifyre_delivery_uncertain', 'Notifyre did not confirm acceptance. Check message activity before retrying.'), 'uncertain', 'notifyre');
  }
  await finishNotice('waiting', `notifyre:${id}`);
  return { sid: `notifyre:${id}`, status: 'queued', to: delivery.to, provider: 'notifyre' };
}

export function verifyNotifyreSignature(rawBody, header, secret, now = Date.now()) {
  if (!Buffer.isBuffer(rawBody) || !secret || typeof header !== 'string') return false;
  const values = header.split(',').map(part => part.trim().split('='));
  if (values.filter(([key]) => key === 't').length !== 1 || values.filter(([key]) => key === 'v').length !== 1) return false;
  const timestamp = values.find(([key]) => key === 't')?.[1];
  const signature = values.find(([key]) => key === 'v')?.[1];
  if (!/^\d+$/.test(timestamp || '') || !/^[a-f0-9]{64}$/i.test(signature || '') || Math.abs(now - Number(timestamp) * 1000) > 300000) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export function normalizeNotifyreEvent(event) {
  const payload = event?.Payload || event?.payload;
  const type = event?.Event || event?.event;
  if (!payload) return null;
  if (type === 'sms_received' || type === 'mms_received') {
    const id = payload.ReplyID || payload.replyID;
    const from = normalizeSmsPhone(payload.SenderNumber || payload.senderNumber);
    const to = normalizeSmsPhone(payload.RecipientNumber || payload.recipientNumber);
    const at = Number(payload.ReceivedDateUtc || payload.receivedDateUtc || event.Timestamp) * 1000;
    const text = payload.Message ?? payload.message ?? '';
    if (!id || !from || !to || typeof text !== 'string' || text.length > 10000 || !Number.isFinite(at) || at <= 0 || at > Date.now() + 300000)
      throw Object.assign(new Error('Incomplete Notifyre received event.'), {status:400});
    return { type, id: `notifyre:${id}`, from, to, text, at };
  }
  if (type === 'sms_sent') {
    const recipient = payload.Recipient || payload.recipient || {};
    const id = payload.ID || payload.id;
    const status = String(recipient.DeliveryStatus || recipient.deliveryStatus || recipient.Status || recipient.status || '').toLowerCase();
    // Notifyre also supplies the sending number inside the recipient result.
    // Resolve the saved owner from either shape, but never choose between two
    // conflicting numbers in an authenticated callback.
    const payloadFrom = payload.FromNumber || payload.fromNumber;
    const recipientFrom = recipient.FromNumber || recipient.fromNumber;
    const from = normalizeSmsPhone(payloadFrom || recipientFrom);
    if (!id || !status || !from ||
        (payloadFrom && recipientFrom && normalizeSmsPhone(payloadFrom) !== normalizeSmsPhone(recipientFrom))) {
      throw Object.assign(new Error('Incomplete or conflicting Notifyre delivery event.'), { status: 400 });
    }
    return { type, id: `notifyre:${id}`, from, to: recipient.ToNumber || recipient.toNumber,
      status: status === 'successful' ? 'delivered' : status === 'accepted' ? 'queued' : status };
  }
  return null;
}
