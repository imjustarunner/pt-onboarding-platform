export const VERBAL_REMINDER_CONSENT_VERSION = '2026-11-01.1';
export const VERBAL_PROVIDER_CONSENT_VERSION = '2026-11-28.1';
export const VERBAL_TEXT_PROGRAMS = {
  reminders: { label: 'appointment reminders', version: VERBAL_REMINDER_CONSENT_VERSION, approval: 'verbalReminderConsent' },
  care: { label: 'provider texting', version: VERBAL_PROVIDER_CONSENT_VERSION, approval: 'verbalProviderConsent' }
};

export function verbalReminderProgramReady(registration, purpose = 'reminders') {
  const program = VERBAL_TEXT_PROGRAMS[purpose];
  return !!program && registration?.provider === 'notifyre'
    && registration.purposes?.includes(purpose)
    && registration[program.approval + 'Approved'] === true
    && registration[program.approval + 'Version'] === program.version;
}
export function verbalReminderDisclosure(agency, registration = {}) {
  const brand = registration.brandName || agency.official_name || agency.name;
  return `${brand} offers optional appointment reminders, schedule changes, cancellations and session-access links by text to the phone number shown. Message frequency varies. Message and data rates may apply. Reply STOP to stop texts or HELP for help. Declining does not affect care. Standard texts may appear on a lock screen and are not end-to-end encrypted; private clinical information stays in the portal. Texting is not monitored for emergencies. This does not include marketing, billing, or other people's numbers. Terms: ${registration.termsUrl || 'Ask the agency for its SMS terms'}. Privacy: ${registration.privacyUrl || 'Ask the agency for its privacy policy'}. Do you control this phone and agree to receive these appointment texts?`;
}

export function verbalProviderDisclosure(agency, registration = {}) {
  const brand = registration.brandName || agency.official_name || agency.name;
  return `${brand} offers optional texts with your provider or care team for care coordination, scheduling questions, and other service-related messages, using the phone number shown. Message frequency varies. Message and data rates may apply. Reply NOPROVIDER to stop provider texts, STOP to stop all texts, or HELP for help. Declining does not affect care. Standard texts may appear on a lock screen and are not end-to-end encrypted. Use the secure portal for private clinical information. Texting is not monitored for emergencies. This consent does not include marketing, billing, or anyone else’s phone number. Terms: ${registration.termsUrl || 'Ask the agency for its SMS terms'}. Privacy: ${registration.privacyUrl || 'Ask the agency for its privacy policy'}. Do you control this phone and agree to receive provider texts?`;
}

export function verbalTextConfirmation(purpose, brand) {
  if (purpose === 'care') {
    return `${brand}: Thanks for opting into provider texting. Text your provider directly at this number for non-urgent matters. Use your secure portal for private information. Frequency varies. Msg & data rates may apply. Reply NOPROVIDER to stop provider texts or HELP for help. Reply STOP to stop all texts.`;
  }
  return `${brand}: Thanks for opting into appointment texts. Your scheduled appointment reminders come from this number, along with confirmations and changes. Frequency varies. Msg & data rates may apply. Reply NOREMIND to stop reminders or HELP for help. Reply STOP to stop all texts.`;
}
