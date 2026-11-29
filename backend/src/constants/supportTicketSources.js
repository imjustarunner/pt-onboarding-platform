export const SUPPORT_TICKET_SOURCE_KEYS = Object.freeze({
  AURICWELL_RECORDS_REQUEST: 'auricwell_records_request',
  FORGOT_USERNAME: 'forgot_username',
  PASSWORD_RECOVERY: 'password_recovery',
  INFO_REQUEST: 'info_request',
  MAILING_LIST: 'mailing_list',
  EXTERNAL_REQUEST: 'external_request',
  PUBLIC_SCHOOL_REFERRAL: 'public_school_referral',
  PUBLIC_SCHOOL_INTAKE_SPLASH: 'public_school_intake_splash',
  GUARDIAN_TEMP_PASSWORD: 'guardian_temp_password',
  GUARDIAN_ACCESS_TOKEN: 'guardian_access_token',
  OFFICE_KIOSK_SUPPORT: 'office_kiosk_support',
  PUBLIC_AGENCY_SUPPORT: 'public_agency_support',
  PUBLIC_CARE_REFERRAL: 'public_care_referral',
  PLOTLINE_PLATFORM_SUPPORT: 'plotline_platform_support',
  PREHIRE_PORTAL_CHAT: 'prehire_portal_chat',
  CLIENT_RENEWAL: 'client_renewal',
  MISDIRECTED_EMAIL: 'misdirected_email',
  INBOUND_EMAIL: 'inbound_email',
  PROVIDER_UPDATE: 'provider_update',
  GUARDIAN_PORTAL: 'guardian_portal',
  PHONE_FOLLOWUP: 'phone_followup',
  INBOUND_FAX: 'inbound_fax'
});

export function normalizeSupportTicketSourceKey(value) {
  const key = String(value || '').trim().toLowerCase();
  if (!key) return SUPPORT_TICKET_SOURCE_KEYS.EXTERNAL_REQUEST;
  return key;
}

export function supportTicketSourceLabel(value) {
  const key = normalizeSupportTicketSourceKey(value);
  const labels = {
    auricwell_records_request: 'AuricWell records follow-up',
    office_kiosk_support: 'Office kiosk',
    provider_update: 'Provider Update',
    guardian_portal: 'AuricWell family portal',
    phone_followup: 'Phone follow-up',
    inbound_fax: 'Incoming fax',
    [SUPPORT_TICKET_SOURCE_KEYS.FORGOT_USERNAME]: 'Forgot Username',
    [SUPPORT_TICKET_SOURCE_KEYS.PASSWORD_RECOVERY]: 'Password recovery',
    [SUPPORT_TICKET_SOURCE_KEYS.INFO_REQUEST]: 'Info Request',
    [SUPPORT_TICKET_SOURCE_KEYS.MAILING_LIST]: 'Mailing List',
    [SUPPORT_TICKET_SOURCE_KEYS.EXTERNAL_REQUEST]: 'External Request',
    [SUPPORT_TICKET_SOURCE_KEYS.PUBLIC_SCHOOL_REFERRAL]: 'Public School Referral Finder',
    [SUPPORT_TICKET_SOURCE_KEYS.PUBLIC_SCHOOL_INTAKE_SPLASH]: 'Public School Intake Splash',
    [SUPPORT_TICKET_SOURCE_KEYS.GUARDIAN_TEMP_PASSWORD]: 'Guardian temporary password',
    [SUPPORT_TICKET_SOURCE_KEYS.GUARDIAN_ACCESS_TOKEN]: 'Guardian access token',
    [SUPPORT_TICKET_SOURCE_KEYS.PUBLIC_AGENCY_SUPPORT]: 'Public agency support',
    [SUPPORT_TICKET_SOURCE_KEYS.PUBLIC_CARE_REFERRAL]: 'Website care referral',
    [SUPPORT_TICKET_SOURCE_KEYS.PLOTLINE_PLATFORM_SUPPORT]: 'Plotline · PlotTwistCo platform support',
    [SUPPORT_TICKET_SOURCE_KEYS.PREHIRE_PORTAL_CHAT]: 'Pre-hire portal chat',
    [SUPPORT_TICKET_SOURCE_KEYS.CLIENT_RENEWAL]: 'Client renewal hub',
    [SUPPORT_TICKET_SOURCE_KEYS.MISDIRECTED_EMAIL]: 'Misdirected email report',
    [SUPPORT_TICKET_SOURCE_KEYS.INBOUND_EMAIL]: 'Inbound school email'
  };
  return labels[key] || key;
}
