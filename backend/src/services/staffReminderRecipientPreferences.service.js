import Affiliations from '../models/ClientContactAffiliation.model.js';
import { normalizeSmsPhone } from '../utils/smsThreadIdentity.js';
import { affiliatedRecipientAllowsChannel, getClientPreferences, loadClientConsent } from './sessionNotification.service.js';
import { familyNotificationDeliveryGate } from './familyNotificationChoices.service.js';
import { notifyrePurposeOptedOut } from './notifyreRecipientState.service.js';
import { isSmsSuppressed } from './smsCompliance.service.js';

export async function reminderRecipientPreferences(client, person, {smsReady=true} = {}) {
  if (person.reminderEligible === false) return { email: false, sms: false, optionalReminders: false };
  const consent = await loadClientConsent(client.id, client.agency_id, person.id || null);
  const prefs = await getClientPreferences(client.agency_id, client.id, person.id || null, consent);
  const email = !!consent.emailAddress && consent.email && (prefs.isDefault || prefs.channels?.email !== false);
  const sms = smsReady && !!consent.phoneNumber && consent.sms && (prefs.isDefault || prefs.channels?.sms !== false);
  const destinations = { email: consent.emailAddress, sms: consent.phoneNumber };
  const notificationCategory = client.client_type === 'school' ? 'school_sessions' : 'appointments';
  const allowed = async channel => (await familyNotificationDeliveryGate({ agencyId:client.agency_id,
    clientId:client.id, channel, to:destinations[channel], notificationCategory })).allowed;
  return {
    email: email && await allowed('email'),
    sms: sms && await allowed('sms'),
    optionalReminders: prefs.optionalRemindersEnabled !== false,
    confirmationRequests: prefs.confirmationRequestsEnabled !== false,
    scheduleChanges: prefs.schedulingChangesEnabled !== false,
    providerScheduleUpdates: prefs.providerPushedUpdatesEnabled !== false
  };
}

export async function additionalReminderRecipients(client, sender) {
  const contacts = await Affiliations.listReminderRecipientsForClient(client.id);
  const recipients = [];
  const notificationCategory = client.client_type === 'school' ? 'school_sessions' : 'appointments';
  for (const contact of contacts) {
    if (Number(contact.agency_id) !== Number(client.agency_id)) continue;
    const email = contact.contact_email || null;
    const phone = normalizeSmsPhone(contact.contact_phone);
    const allowed = async (channel, to) => {
      if (!to || !await affiliatedRecipientAllowsChannel({agencyId:client.agency_id}, client.id, contact, channel)) return false;
      return (await familyNotificationDeliveryGate({agencyId:client.agency_id,clientId:client.id,channel,to,notificationCategory})).allowed;
    };
    recipients.push({ id: Number(contact.affiliation_id), name: contact.contact_full_name || 'Additional contact',
      email, phone, emailEnabled: Boolean(contact.email_reminders_enabled && await allowed('email',email)),
      smsStatus: contact.sms_consent_status || null,
      smsEnabled: Boolean(contact.sms_reminders_enabled && sender && await allowed('sms',phone)
        && !await isSmsSuppressed(sender,phone) && !await notifyrePurposeOptedOut(sender.scope,phone,'reminders')) });
  }
  return recipients;
}
