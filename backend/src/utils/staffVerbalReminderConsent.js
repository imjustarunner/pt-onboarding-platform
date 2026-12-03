import { notifyreCampaignForAgency } from './smsCarrierPolicy.js';
import { validateSmsRegistration } from './smsCompliancePolicy.js';

export const VERBAL_REMINDER_CONSENT_VERSION = '2026-11-01.1';
export const VERBAL_PROVIDER_CONSENT_VERSION = '2026-11-28.1';
export const VERBAL_CLIENT_TEXT_CONSENT_VERSION = '2026-11-28.2';
export const VERBAL_TEXT_PROGRAMS = {
  reminders: { label: 'appointment reminders', version: VERBAL_REMINDER_CONSENT_VERSION, approval: 'verbalReminderConsent' },
  care: { label: 'provider texting', version: VERBAL_PROVIDER_CONSENT_VERSION, approval: 'verbalProviderConsent' }
};

export function verbalReminderProgramReady(registration, purpose = 'reminders', version = null) {
  const program = VERBAL_TEXT_PROGRAMS[purpose];
  if (!program || registration?.provider !== 'notifyre' || !registration.purposes?.includes(purpose)) return false;
  const separateApproved = registration[program.approval + 'Approved'] === true
    && registration[program.approval + 'Version'] === program.version;
  const combinedApproved = registration.verbalClientTextConsentApproved === true
    && registration.verbalClientTextConsentVersion === VERBAL_CLIENT_TEXT_CONSENT_VERSION;
  if (version === null) return separateApproved || combinedApproved;
  if (version === program.version) return separateApproved;
  return version === VERBAL_CLIENT_TEXT_CONSENT_VERSION && combinedApproved;
}

// The owner confirmed these practices' verbal methods on their Notifyre client
// campaigns. Use the linked lines and the same campaign binding as delivery.
const agencyVerbalConsentSlugs = Object.freeze({ 2: 'itsco', 6: 'nlu', 377: 'tisi' });

export function usesAgencyVerbalConsent(sender, purpose) {
  const registration = sender?.registration;
  if (!Object.hasOwn(VERBAL_TEXT_PROGRAMS, purpose)) return false;
  const agencySlug = agencyVerbalConsentSlugs[Number(sender?.agency_id)];
  if (!agencySlug || sender.agency_slug !== agencySlug || Number(sender.is_active) !== 1 || sender.status === 'released'
      || registration?.provider !== 'notifyre' || registration.interviewOnly || validateSmsRegistration(registration).length
      || !registration.purposes.includes(purpose)) return false;
  let flags = sender.agency_feature_flags;
  if (typeof flags === 'string') {
    try { flags = JSON.parse(flags); } catch { return false; }
  }
  const reminderId = Number(flags?.smsReminderNumberId);
  const providerId = Number(flags?.smsSharedCareNumberId);
  if (![reminderId, providerId].every(id => Number.isSafeInteger(id) && id > 0) || reminderId === providerId
      || Number(sender.id) !== (purpose === 'care' ? providerId : reminderId)) return false;
  if (purpose === 'care' && (sender.status !== 'active' || sender.number_purpose !== 'clinical_care')) return false;
  try {
    const campaign = notifyreCampaignForAgency(sender.agency_id);
    return !!campaign && sender.campaign_id === campaign.campaignId
      && registration.campaignId === campaign.campaignId && registration.brandId === campaign.brandId;
  } catch (error) {
    if (error.code === 'notifyre_campaign_configuration_invalid') return false;
    throw error;
  }
}

export function staffVerbalProgramReadyForSender(sender, purpose, version = null) {
  if (verbalReminderProgramReady(sender?.registration, purpose, version)) return true;
  const program = VERBAL_TEXT_PROGRAMS[purpose];
  return !!program && (version === null || version === program.version || version === VERBAL_CLIENT_TEXT_CONSENT_VERSION)
    && usesAgencyVerbalConsent(sender, purpose);
}

export function verbalClientTextDisclosure(agency, registration = {}) {
  const registeredBrand = registration.brandName || agency.official_name || agency.name;
  const brand = /^tisi$/i.test(registeredBrand) ? 'The Inner Strength Institute (TISI)' : registeredBrand;
  return `${brand} offers optional texts from two numbers. One sends scheduled appointment reminders, confirmations, schedule changes, cancellations and session-access links. The other lets you text your provider or care team directly about non-urgent care and scheduling. Message frequency varies. Message and data rates may apply. Reply NOREMIND to stop appointment texts, NOPROVIDER to stop provider texts, STOP to stop all texts, or HELP for help. Declining does not affect care. Texts can appear on a lock screen and are not end-to-end encrypted. Use the secure portal for private clinical information. Texting is not monitored for emergencies. This consent does not cover marketing, billing or other phone numbers. Terms: ${registration.termsUrl || 'Ask the agency for its SMS terms'}. Privacy: ${registration.privacyUrl || 'Ask the agency for its SMS privacy policy'}. Do you control the phone shown and agree to receive both types of text from ${brand}?`;
}
export function verbalReminderDisclosure(agency, registration = {}) {
  const brand = registration.brandName || agency.official_name || agency.name;
  return `${brand} offers optional appointment reminders, schedule changes, cancellations and session-access links by text to the phone number shown. Message frequency varies. Message and data rates may apply. Reply STOP to stop texts or HELP for help. Declining does not affect care. Standard texts may appear on a lock screen and are not end-to-end encrypted; private clinical information stays in the portal. Texting is not monitored for emergencies. This does not include marketing, billing, or other people's numbers. Terms: ${registration.termsUrl || 'Ask the agency for its SMS terms'}. Privacy: ${registration.privacyUrl || 'Ask the agency for its privacy policy'}. Do you control this phone and agree to receive these appointment texts?`;
}

export function verbalProviderDisclosure(agency, registration = {}) {
  const brand = registration.brandName || agency.official_name || agency.name;
  return `${brand} offers optional texts with your provider or care team for care coordination, scheduling questions, and other service-related messages, using the phone number shown. Message frequency varies. Message and data rates may apply. Reply NOPROVIDER to stop provider texts, STOP to stop all texts, or HELP for help. Declining does not affect care. Standard texts may appear on a lock screen and are not end-to-end encrypted. Use the secure portal for private clinical information. Texting is not monitored for emergencies. This consent does not include marketing, billing, or anyone else’s phone number. Terms: ${registration.termsUrl || 'Ask the agency for its SMS terms'}. Privacy: ${registration.privacyUrl || 'Ask the agency for its privacy policy'}. Do you control this phone and agree to receive provider texts?`;
}

export function verbalTextConfirmation(purpose, brand, locale = 'en') {
  if (locale === 'es') return purpose === 'care'
    ? `${brand}: Gracias por aceptar mensajes de su proveedor. Use este número para comunicarse con su proveedor sobre asuntos no urgentes. Use el portal seguro para información privada. La frecuencia varía. Pueden aplicarse tarifas de mensajes y datos. Responda NOPROVIDER para detener mensajes del proveedor, HELP para ayuda o STOP para detener todos los mensajes.`
    : `${brand}: Gracias por aceptar recordatorios de citas. Sus recordatorios, confirmaciones y cambios de citas llegan desde este número. La frecuencia varía. Pueden aplicarse tarifas de mensajes y datos. Responda NOREMIND para detener recordatorios, HELP para ayuda o STOP para detener todos los mensajes.`;
  if (purpose === 'care') {
    return `${brand}: Thanks for opting into provider texting. Text your provider directly at this number for non-urgent matters. Use your secure portal for private information. Frequency varies. Msg & data rates may apply. Reply NOPROVIDER to stop provider texts or HELP for help. Reply STOP to stop all texts.`;
  }
  return `${brand}: Thanks for opting into appointment texts. Your scheduled appointment reminders come from this number, along with confirmations and changes. Frequency varies. Msg & data rates may apply. Reply NOREMIND to stop reminders or HELP for help. Reply STOP to stop all texts.`;
}
