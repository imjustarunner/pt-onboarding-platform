import { registrationAudience } from '../services/registrationServiceAudience.service.js';
import { splashHistory } from '../services/companyEventSplashes.service.js';
import { isCompanyGathering, normalizeCompanyEventRsvp, personalCompanyEventMetadata, loadCompanyEventRsvpMap, companyGatheringSql, listCurrentCompanyGatherings } from '../services/companyEventPersonalAgenda.service.js';
import { syncCompanyEventConversation, canManageEventConversation } from '../services/companyEventConversation.service.js';
import { ensureCompanyEventPage } from '../services/companyEventPages.service.js';
import { companyEventPageUrl } from '../utils/companyEventPage.js';
import { linkedCompanyEventId, linkedCompanyEventPollAudience, validateLinkedCompanyEventPoll } from '../services/companyEventLinkedPolls.service.js';
import { sendCompanyEventInvitationsForUsers, sendCompanyEventRemindersForUsers } from '../services/companyEventInvitations.service.js';
import { normalizeCompanyEventReminderConfig } from '../utils/companyEventReminders.js';
import { processCompanyEventInvitationReminders } from '../services/companyEventInvitationReminders.service.js';
import { saveStaffPotluckContribution } from '../services/staffEventPotluck.service.js';
import { duePollFollowup, withPollFollowupLock } from '../services/staffPollFollowups.service.js';
import { pollDeliveryHistory } from '../utils/staffPollDeliveryHistory.js';
import { listCompanyEventStaff, listEventManagedAgencies, assertEventAgencyScope, resolveCompanyEventAudienceUserIds, validateCompanyEventAudience, companyEventAgencyIds } from '../services/companyEventAudience.service.js';
import { resolveEventVenueAddress } from '../services/companyEventVenue.service.js';
import Notification from '../models/Notification.model.js';
import { listActiveTeamMembers, teamMemberPhone, teamSmsEligibility } from '../services/conversaTeamRecipients.service.js';
import { pollDeliveryMode, pollUsesInternal, pollUsesSms } from '../utils/teamPollDelivery.js';
import { staffPollWorkEmail, pollEmailFallbackRecipient, sendStaffPollEmail } from '../services/staffPollEmail.service.js';
import { notificationTransportReceipt } from '../utils/notificationTransportReceipt.js';
import { canManageConversaTeam, isConversaTeamCommunication, assertConversaTeamManager } from '../services/conversaTeamAccess.service.js';
import { getCompanyEventSmsConsentDetails, enrollCompanyEventGuestSms, revokeCompanyEventGuestSms } from '../services/companyEventSms.service.js';
import { registerPublicEventGuest } from '../services/companyEventPublicRegistration.service.js';
import { mapEventOperations, readEventOperations, assertEventRegistrationOpen } from '../utils/companyEventOperations.js';
import { isEventCoordinator, validateEventOperations, saveEventOperations } from '../services/companyEventOperations.service.js';
import {reviewedPollResponses,reviewedPollSummary,reviewPollResponse} from '../services/staffPollReview.service.js';
import {validatePollOptions,unmatchedPollReply,matchStaffPollReply} from '../utils/staffPollResponses.js';
import { getPollResultPreference, setPollResultPreference, deliverPollResults } from '../services/companyEventPollResults.service.js';
import { getSmsSender } from '../services/smsCompliance.service.js';
import { validateSmsRegistration } from '../utils/smsCompliancePolicy.js';
import { selectCompanyEventVote } from '../utils/companyEventSmsVote.js';
import { shortPollReplyCode } from '../utils/companyEventSms.js';
import { sendCompanyEventSms, previewCompanyEventSmsDelivery, resolveCompanyEventSmsSender, getCompanyEventSmsReport, getCompanyEventSmsTopic, isCompanyEventSmsMuted, companyEventParticipantSmsAudience, listCompanyEventSmsAttendees, recordCompanyEventPollSmsResponse } from '../services/companyEventSms.service.js';
import { listOutstandingOutreachCommitments } from '../services/eventOutreachCommitment.service.js';
import pool from '../config/database.js';
import { pollClosedAt, pollDeadline, participantPollResponse, sharedPollResultsAvailable } from '../utils/staffPollPresentation.js';
import { summarizePollResponses } from '../utils/staffPollResponses.js';
import { saveStaffPollVote, scheduleStaffPollClosing, closeStaffPoll } from '../services/staffPollLifecycle.service.js';
import User from '../models/User.model.js';
import Agency from '../models/Agency.model.js';
import MessageLog from '../models/MessageLog.model.js';
import UserCommunication from '../models/UserCommunication.model.js';
import { createNotificationAndDispatch } from '../services/notificationDispatcher.service.js';
import {
  parseJsonMaybe,
  normalizeRecurrence,
  makeGoogleCalendarUrl,
  buildEventIcs,
  computeNextOccurrence
} from '../services/companyEvents.service.js';
import { backfillSkillsGroupCompanyEvents } from '../services/skillBuildersGroupEventBackfill.service.js';
import { syncIntegratedSkillsGroupAfterCompanyEventSave } from '../services/skillBuildersEventSessions.service.js';
import { materializeSessionsForEvent } from '../services/companyEventSessionDates.service.js';
import KioskModel from '../models/Kiosk.model.js';
import { geocodeAddressWithGoogle } from '../services/googleGeocode.service.js';
import { ProviderAvailabilityService } from '../services/providerAvailability.service.js';
import crypto from 'crypto';
import EmailTemplateService from '../services/emailTemplate.service.js';
import { sendNotificationEmail } from '../services/unifiedEmail/unifiedEmailSender.service.js';
import { fetchRegistrationCatalogItems } from '../services/registrationCatalog.service.js';
import {
  loadCompanyEventDirectoryCounts,
  loadCompanyEventDirectoryStaff
} from '../services/companyEventDirectoryCounts.service.js';
import {
  loadCompanyEventDirectoryRosterExport,
  generateCompanyEventDirectoryRosterPdf
} from '../services/companyEventDirectoryRoster.service.js';
import { canUserManageClub } from '../utils/sscClubAccess.js';
import {
  BOOK_CLUB_EVENT_AUDIENCE_KEYS,
  getAgencySummaryById,
  getTenantForBookClub,
  listBookClubAudienceUserIds,
  listTenantEligibleBookClubUsers
} from '../utils/bookClub.js';
import { isValidTimeZone, clientScheduleInstantToUtcMysql, utcMysqlToIso } from '../utils/zonedWallTime.util.js';

/**
 * Parse an API instant. ISO with Z/offset → UTC Date.
 * Naive wall (`YYYY-MM-DDTHH:mm`) → convert with the event IANA zone.
 */
function parseInstantWithTimezone(raw, timezone) {
  return new Date(utcMysqlToIso(clientScheduleInstantToUtcMysql(raw, timezone)) || NaN);
}
import { resolveScopedAgencyIdsForMyDashboard } from '../utils/meDashboardTenantScope.js';
import {
  isSchoolPortalEventType,
  CALENDAR_ONLY_SCHOOL_EVENT_CATEGORIES,
  eventTypeToCategory
} from '../services/schoolPortalEvents.service.js';
import { assertSkillBuildersSchoolProgramForRequest } from '../utils/skillBuildersSchoolProgramFeature.js';
import { userHasAgencyOrAffiliatedOrgAccessForRequest } from '../utils/userAgencyAffiliationAccess.js';

const DEFAULT_RSVP_OPTIONS = [
  { key: '1', label: 'Yes' },
  { key: '2', label: 'No' },
  { key: '3', label: 'Maybe' }
];

function isSchoolBoundaryDashboardEvent(row) {
  const eventType = String(row?.event_type || row?.eventType || '').trim().toLowerCase();
  if (['school_first_day', 'school_last_day'].includes(eventType)) return true;
  const title = String(row?.title || '').trim().toLowerCase();
  if (/\b(?:first|last)\s*day\s*of\s*school\b/.test(title)) return true;
  if (/\bjump\s*start\b/.test(title) && /\bfirst\s*day\b/.test(title)) return true;
  return false;
}
const OPEN_REQUEST_MARKER = '[OPEN_REQUEST_SLOT]';

const ROLE_AUDIENCE_CODES = {
  provider: 1,
  supervisor: 2,
  admin: 3,
  support: 4,
  staff: 5,
  school_staff: 6,
  clinical_practice_assistant: 7,
  intern: 8,
  current_book_enrolled: -201,
  all_book_club_members: -202
};

const ROLE_AUDIENCE_LABELS = {
  provider: 'Provider',
  supervisor: 'Supervisor',
  admin: 'Admin',
  support: 'Support',
  staff: 'Staff',
  school_staff: 'School Staff',
  clinical_practice_assistant: 'Clinical Practice Assistant',
  intern: 'Intern',
  current_book_enrolled: 'Current book enrollees',
  all_book_club_members: 'All interested book club members'
};

const SERVICE_PROGRAM_EVENT_TYPES = new Set([
  'guardian_program_class',
  'program_workshop',
  'program_orientation',
  'program_open_house',
  'program_event'
]);

function isServiceProgramEventType(eventTypeRaw) {
  const t = String(eventTypeRaw || '').trim().toLowerCase();
  if (!t) return false;
  if (SERVICE_PROGRAM_EVENT_TYPES.has(t)) return true;
  return t.startsWith('program_');
}

const parsePositiveInt = (raw) => {
  const value = Number.parseInt(String(raw || ''), 10);
  return Number.isFinite(value) && value > 0 ? value : null;
};

const normalizeIds = (list) => [...new Set((Array.isArray(list) ? list : [])
  .map((value) => Number.parseInt(String(value), 10))
  .filter((value) => Number.isFinite(value) && value > 0))];

const userHasAgencyAccess = async (req, agencyId) => {
  if (!agencyId) return false;
  if (String(req.user?.role || '').toLowerCase() === 'super_admin') return true;
  return userHasAgencyOrAffiliatedOrgAccessForRequest(req, agencyId);
};

async function getSkillBuilderCoordinatorAccess(userId) {
  try {
    const [rows] = await pool.execute(
      `SELECT has_skill_builder_coordinator_access FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    const v = rows?.[0]?.has_skill_builder_coordinator_access;
    return v === true || v === 1 || v === '1';
  } catch (e) {
    if (e?.code === 'ER_BAD_FIELD_ERROR' || e?.code === 'ER_NO_SUCH_TABLE') return false;
    throw e;
  }
}

/** Admin/staff OR Skill Builders program coordinator (tenant-gated) for company event mutations. */
async function canManageAgencyCompanyEvent(req, agencyId) {
  if (await userCanManageCompanyEventsAsync(req, agencyId)) return true;
  const aid = parsePositiveInt(agencyId);
  if (!aid) return false;
  if (!(await getSkillBuilderCoordinatorAccess(req.user?.id))) return false;
  const sbGate = await assertSkillBuildersSchoolProgramForRequest(req, aid);
  return sbGate.ok;
}

/** Affiliated child org suitable for program-scoped events (excludes schools). */
async function validateAffiliatedOrganizationForEvent(agencyId, organizationId) {
  if (!organizationId) return { ok: true, organizationId: null };
  const [rows] = await pool.execute(
    `SELECT child.id, child.organization_type
     FROM organization_affiliations oa
     JOIN agencies child ON child.id = oa.organization_id
     WHERE oa.agency_id = ?
       AND oa.organization_id = ?
       AND oa.is_active = TRUE
       AND (child.is_archived = FALSE OR child.is_archived IS NULL)
       AND (child.is_active = TRUE OR child.is_active IS NULL)
     LIMIT 1`,
    [agencyId, organizationId]
  );
  const row = rows?.[0];
  if (!row) return { error: 'Selected organization is not affiliated with this agency' };
  if (String(row.organization_type || '').toLowerCase() === 'school') {
    return { error: 'School organizations cannot be used for program-scoped company events' };
  }
  return { ok: true, organizationId: Number(row.id) };
}

// Returns true if the user's home agency (or a parent agency) is an SSC/SSTC affiliation.
// Used to gate provider_plus access, which is an SSC/SSTC-specific assistant-manager role.
async function _isUserOnSscSstcAgency(req) {
  try {
    const agencyId = req.user?.agencyId;
    if (!agencyId) return false;
    const [rows] = await pool.execute(
      `SELECT a.slug, a.organization_type, parent.slug AS parent_slug
       FROM agencies a
       LEFT JOIN agencies parent ON parent.id = a.parent_id
       WHERE a.id = ? LIMIT 1`,
      [Number(agencyId)]
    );
    const row = rows?.[0];
    if (!row) return false;
    const ownSlug = String(row.slug || '').toLowerCase();
    const parentSlug = String(row.parent_slug || '').toLowerCase();
    return ownSlug === 'ssc' || ownSlug === 'sstc' || parentSlug === 'ssc' || parentSlug === 'sstc';
  } catch {
    return false;
  }
}

const resolveRequestedAgencyId = (req, preferred = null) => parsePositiveInt(
  preferred
  ?? req.params?.id
  ?? req.body?.agencyId
  ?? req.query?.agencyId
  ?? req.user?.agencyId
);

const userCanManageCompanyEvents = (req) => {
  const role = String(req.user?.role || '').toLowerCase();
  // provider_plus is an SSC/SSTC assistant-manager role; the async variant below enforces
  // the tenant check. This sync check intentionally excludes it so existing non-SSC call sites
  // are unaffected; SSC-specific access is granted via userCanManageCompanyEventsAsync.
  return role === 'super_admin' || role === 'admin' || role === 'support' || role === 'staff';
};

// Async version: same as above but also allows SSC club managers / assistant managers on the target club.
async function userCanManageCompanyEventsAsync(req, agencyId = null) {
  if (userCanManageCompanyEvents(req)) return true;
  const scopedEventId = parsePositiveInt(req.params?.eventId);
  if (scopedEventId && await isEventCoordinator({ userId: req.user?.id, agencyId: resolveRequestedAgencyId(req, agencyId), eventId: scopedEventId })) return true;
  const role = String(req.user?.role || '').toLowerCase();
  const targetAgencyId = resolveRequestedAgencyId(req, agencyId);
  if (targetAgencyId) {
    try {
      const targetAgency = await Agency.findById(targetAgencyId);
      if (String(targetAgency?.organization_type || '').toLowerCase() === 'affiliation') {
        return canUserManageClub({ user: req.user, clubId: targetAgencyId });
      }
    } catch {
      // Ignore and fall through to legacy provider_plus tenant checks.
    }
  }
  if (role === 'provider_plus') {
    return _isUserOnSscSstcAgency(req);
  }
  return false;
}

const userCanSeeInternalRegistrationPromos = (req) => {
  const role = String(req.user?.role || '').toLowerCase();
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'support' ||
    role === 'staff' ||
    role === 'provider' ||
    role === 'provider_plus' ||
    role === 'school_staff'
  );
};

async function loadAgencyFeatureFlags(agencyId) {
  const aid = parsePositiveInt(agencyId);
  if (!aid) return {};
  try {
    const [rows] = await pool.execute(`SELECT feature_flags FROM agencies WHERE id = ? LIMIT 1`, [aid]);
    const raw = rows?.[0]?.feature_flags;
    const parsed = parseJsonMaybe(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeVotingOptions(raw) {
  const base = Array.isArray(raw) ? raw : DEFAULT_RSVP_OPTIONS;
  const out = [];
  for (const option of base) {
    const key = String(option?.key || '').trim().toUpperCase();
    const label = String(option?.label || '').trim();
    if (!key || !label) continue;
    out.push({ key, label });
  }
  return out.length ? out : DEFAULT_RSVP_OPTIONS;
}

function parseVotingConfig(raw) {
  const value = raw && typeof raw === 'object' ? raw : {};
  const enabled = !!value.enabled;
  const deliveryMode = pollDeliveryMode(value);
  const viaSms = pollUsesSms(value);
  const question = String(value.question || '').trim();
  const options = normalizeVotingOptions(value.options);
  return { enabled, viaSms, deliveryMode, loginSplashEnabled: value.loginSplashEnabled !== false, emailEnabled: value.emailEnabled === true, question, options, allowOther:value.allowOther===true, shareResults:value.shareResults!==false,
    resultsVisibility: value.resultsVisibility === 'live' ? 'live' : 'after_close', linkedEventId: parsePositiveInt(value.linkedEventId) || null,
    closesAt: value.closesAt && Number.isFinite(new Date(value.closesAt).getTime()) ? new Date(value.closesAt).toISOString() : null };
}

function parseReminderConfig(raw) { return normalizeCompanyEventReminderConfig(raw); }

function normalizeRoleAudience(list = []) {
  return [...new Set((Array.isArray(list) ? list : [])
    .map((value) => String(value || '').trim().toLowerCase())
    .filter((value) => Object.prototype.hasOwnProperty.call(ROLE_AUDIENCE_CODES, value))
  )];
}

function formatOccurrenceKey(dateLike) {
  const date = new Date(dateLike || 0);
  if (!Number.isFinite(date.getTime())) return null;
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${y}${m}${d}T${hh}${mm}Z`;
}

function applyTemplateVariables(template, context = {}) {
  const event = context.event || {};
  const user = context.user || {};
  const agency = context.agency || {};
  const replacements = {
    firstName: String(user.first_name || '').trim(),
    lastName: String(user.last_name || '').trim(),
    fullName: `${String(user.first_name || '').trim()} ${String(user.last_name || '').trim()}`.trim(),
    eventTitle: String(event.title || '').trim(),
    agencyName: String(agency.name || '').trim()
  };
  return String(template || '').replace(/\{(firstName|lastName|fullName|eventTitle|agencyName)\}/g, (_, key) => replacements[key] || '');
}

function parseResponseInput(body, options = []) {
  return matchStaffPollReply(body, normalizeVotingOptions(options));
}

function resolveRsvpOption(event, response) {
  const normalized = String(response || '').trim().toLowerCase();
  const votingConfig = parseVotingConfig(event?.votingConfig || {});
  const options = normalizeVotingOptions(votingConfig.options || []);
  const byLabel = options.find((o) => String(o.label || '').trim().toLowerCase() === normalized);
  if (byLabel) return byLabel;
  const byKey = options.find((o) => String(o.key || '').trim().toLowerCase() === normalized);
  if (byKey) return byKey;
  if (normalized === 'yes') return options[0] || { key: 'yes', label: 'Yes' };
  if (normalized === 'no') return options[1] || { key: 'no', label: 'No' };
  if (normalized === 'maybe') return options[2] || { key: 'maybe', label: 'Maybe' };
  return null;
}

function parseRegistrationPayload(raw) {
  if (!raw) return {};
  try {
    const p = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return p && typeof p === 'object' ? p : {};
  } catch {
    return {};
  }
}

function mapEventRow(row, req, opts = {}) {
  const recurrence = parseJsonMaybe(row.recurrence_json) || { frequency: 'none' };
  const votingConfig = parseVotingConfig(parseJsonMaybe(row.voting_config_json));
  const reminderConfig = parseReminderConfig(parseJsonMaybe(row.reminder_config_json));
  const startsAt = utcMysqlToIso(row.starts_at);
  const endsAt = utcMysqlToIso(row.ends_at);
  const id = Number(row.id);
  const agencyId = Number(row.agency_id);
  const base = {
    ...mapEventOperations(row),
    id,
    agencyId,
    organizationId: row.organization_id != null && row.organization_id !== undefined
      ? Number(row.organization_id)
      : null,
    title: row.title,
    description: row.description || '',
    eventType: row.event_type || 'company_event',
    schoolEventStatus: row.school_event_status || null,
    splashContent: row.splash_content || '',
    startsAt,
    endsAt,
    timezone: row.timezone || 'UTC',
    recurrence,
    isActive: !!row.is_active,
    rsvpMode: row.rsvp_mode || 'none',
    smsCode: row.sms_code || null,
    votingConfig,
    reminderConfig,
    votingClosedAt: row.voting_closed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    skillBuilderDirectHours:
      row.skill_builder_direct_hours != null && row.skill_builder_direct_hours !== ''
        ? Number(row.skill_builder_direct_hours)
        : null,
    registrationAudience: registrationAudience(row),
    registrationEligible: !!(row.registration_eligible === 1 || row.registration_eligible === true),
    medicaidEligible: !!(row.medicaid_eligible === 1 || row.medicaid_eligible === true),
    cashEligible: !!(row.cash_eligible === 1 || row.cash_eligible === true),
    programCostBillingMode: String(row.program_cost_billing_mode || 'total').trim(),
    programCostDollars: row.program_cost_dollars != null ? Number(row.program_cost_dollars) : null,
    perSessionCostDollars: row.per_session_cost_dollars != null ? Number(row.per_session_cost_dollars) : null,
    clientCheckInDisplayTime: row.client_check_in_display_time != null ? String(row.client_check_in_display_time).slice(0, 8) : null,
    clientCheckOutDisplayTime: row.client_check_out_display_time != null ? String(row.client_check_out_display_time).slice(0, 8) : null,
    employeeReportTime: row.employee_report_time != null ? String(row.employee_report_time).slice(0, 8) : null,
    employeeDepartureTime: row.employee_departure_time != null ? String(row.employee_departure_time).slice(0, 8) : null,
    virtualSessionsEnabled:
      row.virtual_sessions_enabled === undefined || row.virtual_sessions_enabled === null
        ? true
        : !!(row.virtual_sessions_enabled === 1 || row.virtual_sessions_enabled === true),
    kioskEventPinSet: !!(row.kiosk_event_pin_hash && String(row.kiosk_event_pin_hash).trim()),
    kioskEventPinCode: row.kiosk_event_pin_code ? String(row.kiosk_event_pin_code).trim() : '',
    publicHeroImageUrl: row.public_hero_image_url ? String(row.public_hero_image_url).trim() : '',
    publicHeroFocalPoint: row.public_hero_focal_point ? String(row.public_hero_focal_point).trim() : '',
    publicListingDetails: row.public_listing_details ? String(row.public_listing_details) : '',
    inPersonPublic: !!(row.in_person_public === 1 || row.in_person_public === true),
    publicLocationAddress: row.public_location_address ? String(row.public_location_address) : '',
    publicLocationLat: (() => {
      const n = Number(row.public_location_lat);
      return Number.isFinite(n) ? n : null;
    })(),
    publicLocationLng: (() => {
      const n = Number(row.public_location_lng);
      return Number.isFinite(n) ? n : null;
    })(),
    publicAgeMin: (() => {
      const n = Number(row.public_age_min);
      return Number.isFinite(n) && n >= 0 ? n : null;
    })(),
    publicAgeMax: (() => {
      const n = Number(row.public_age_max);
      return Number.isFinite(n) && n >= 0 ? n : null;
    })(),
    publicSessionLabel: row.public_session_label ? String(row.public_session_label).trim() : '',
    publicSessionDateRange: row.public_session_date_range ? String(row.public_session_date_range).trim() : '',
    publicSessionTime: row.public_session_time ? String(row.public_session_time).trim() : '',
    snacksAvailable: row.snacks_available === undefined ? true : !!(row.snacks_available === 1 || row.snacks_available === true),
    snackOptions: (() => { const p = parseJsonMaybe(row.snack_options_json); return Array.isArray(p) ? p : []; })(),
    mealsAvailable: !!(row.meals_available === 1 || row.meals_available === true),
    mealOptions: (() => { const p = parseJsonMaybe(row.meal_options_json); return Array.isArray(p) ? p : []; })(),
    guestPolicy: String(row.guest_policy || 'staff_only'),
    potluckEnabled: !!(row.potluck_enabled === 1 || row.potluck_enabled === true),
    organizerProviding: (() => { const p = parseJsonMaybe(row.organizer_providing_json); return Array.isArray(p) ? p : []; })(),
    eventImageUrl: row.event_image_url ? String(row.event_image_url).trim() : '',
    eventImageUrls: (() => { const p = parseJsonMaybe(row.event_image_urls_json); return Array.isArray(p) ? p : []; })(),
    rsvpDeadline: row.rsvp_deadline || null,
    eventLocationName: row.event_location_name ? String(row.event_location_name).trim() : '',
    eventLocationAddress: row.event_location_address ? String(row.event_location_address).trim() : '',
    eventLocationPhone: row.event_location_phone ? String(row.event_location_phone).trim() : '',
    familyProvisionNote: row.family_provision_note ? String(row.family_provision_note) : '',
    registrationFormUrl: row.registration_form_url ? String(row.registration_form_url).trim() : '',
    smsDraft: parseJsonMaybe(row.sms_draft_json),
    staffingConfig: parseJsonMaybe(row.staffing_config_json),
    outreachTableInvited: !!(row.outreach_table_invited === 1 || row.outreach_table_invited === true),
    flierFileUrl: row.flier_file_url ? String(row.flier_file_url).trim() : '',
    publicRegistrationStatus: String(row.public_registration_status || 'open').trim().toLowerCase(),
    publicRegistrationStatusLabel: row.public_registration_status_label
      ? String(row.public_registration_status_label).trim()
      : '',
    // Affiliated org (school/program) + best-effort "where" for dashboard / calendars
    organizationName: row.organization_name
      ? String(row.organization_name).trim()
      : row.school_name
        ? String(row.school_name).trim()
        : null,
    organizationType: row.organization_type ? String(row.organization_type).trim().toLowerCase() : null,
    schoolName: (() => {
      if (row.school_name) return String(row.school_name).trim();
      const orgType = String(row.organization_type || '').trim().toLowerCase();
      const orgName = row.organization_name ? String(row.organization_name).trim() : '';
      if (orgName && (orgType === 'school' || orgType === 'program' || orgType === 'learning')) {
        return orgName;
      }
      // School portal event types imply organization_id is the school
      const et = String(row.event_type || '').trim().toLowerCase();
      if (orgName && et.startsWith('school_')) return orgName;
      return null;
    })(),
    schoolLogoUrl: (() => {
      const raw = row.school_logo_url || row.organization_logo_url;
      return raw ? String(raw).trim() : '';
    })(),
    location:
      (row.event_location_name && String(row.event_location_name).trim()) ||
      (row.event_location_address && String(row.event_location_address).trim()) ||
      (row.public_location_address && String(row.public_location_address).trim()) ||
      ''
  };
  const nextOccurrence = computeNextOccurrence(base);
  const calendarSource = nextOccurrence || { startsAt, endsAt };
  return {
    ...base,
    nextOccurrenceStart: nextOccurrence?.startsAt || null,
    nextOccurrenceEnd: nextOccurrence?.endsAt || null,
    googleCalendarUrl: makeGoogleCalendarUrl({
      ...base,
      startsAt: calendarSource.startsAt,
      endsAt: calendarSource.endsAt
    }),
    icsUrl: opts.myEndpoint
      ? `/api/me/company-events/${id}/ics`
      : `/api/agencies/${agencyId}/company-events/${id}/ics`
  };
}

async function fetchAudienceMap(eventIds = []) {
  if (!eventIds.length) return new Map();
  const placeholders = eventIds.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT company_event_id, audience_type, target_id
     FROM company_event_audiences
     WHERE company_event_id IN (${placeholders})`,
    eventIds
  );
  const map = new Map();
  for (const row of rows || []) {
    const eventId = Number(row.company_event_id);
    if (!map.has(eventId)) {
      map.set(eventId, { all: false, userIds: [], groupIds: [], roleKeys: [] });
    }
    const entry = map.get(eventId);
    if (row.audience_type === 'user') entry.userIds.push(Number(row.target_id));
    if (row.audience_type === 'group') entry.groupIds.push(Number(row.target_id));
    if (row.audience_type === 'role') {
      const roleKey = Object.keys(ROLE_AUDIENCE_CODES).find((key) => ROLE_AUDIENCE_CODES[key] === Number(row.target_id));
      if (roleKey) entry.roleKeys.push(roleKey);
    }
  }
  return map;
}

async function fetchResponseMap(eventIds = [], userId = null) {
  if (!eventIds.length) return new Map();
  const placeholders = eventIds.map(() => '?').join(', ');
  const params = [...eventIds];
  let whereUser = '';
  if (userId) {
    whereUser = ' AND user_id = ?';
    params.push(userId);
  }
  const [rows] = await pool.execute(
    `SELECT company_event_id, user_id, response_key, response_label, source, received_at
     FROM company_event_responses
     WHERE company_event_id IN (${placeholders})${whereUser}`,
    params
  );
  const map = new Map();
  for (const row of rows || []) {
    const key = `${Number(row.company_event_id)}:${Number(row.user_id)}`;
    map.set(key, {
      responseKey: row.response_key,
      responseLabel: row.response_label,
      source: row.source,
      receivedAt: row.received_at
    });
  }
  return map;
}

async function setEventAudience(eventId, { userIds, groupIds, roleKeys }) {
  await pool.execute('DELETE FROM company_event_audiences WHERE company_event_id = ?', [eventId]);
  const users = normalizeIds(userIds);
  const groups = normalizeIds(groupIds);
  const roles = normalizeRoleAudience(roleKeys);
  const inserts = [];
  for (const userId of users) inserts.push([eventId, 'user', userId]);
  for (const groupId of groups) inserts.push([eventId, 'group', groupId]);
  for (const roleKey of roles) inserts.push([eventId, 'role', ROLE_AUDIENCE_CODES[roleKey]]);
  if (!inserts.length) return;
  const valuesSql = inserts.map(() => '(?, ?, ?)').join(', ');
  const params = inserts.flat();
  await pool.execute(
    `INSERT INTO company_event_audiences (company_event_id, audience_type, target_id)
     VALUES ${valuesSql}`,
    params
  );
}

export function parseEventPayload(body = {}) {
  const title = String(body.title || '').trim();
  const description = String(body.description || '').trim();
  const splashContent = String(body.splashContent || body.splash_content || '').trim();
  const eventType = String(body.eventType || body.event_type || 'company_event').trim().toLowerCase();
  const timezone = String(body.timezone || 'UTC').trim() || 'UTC';
  const startsAtRaw = body.startsAt || body.starts_at;
  const endsAtRaw = body.endsAt || body.ends_at;
  const dateToBeDecided = [true, 1, '1', 'true'].includes(body.dateToBeDecided);
  const startsAt = dateToBeDecided ? null : parseInstantWithTimezone(startsAtRaw, timezone);
  const endsAt = dateToBeDecided ? null : parseInstantWithTimezone(endsAtRaw, timezone);
  const recurrence = normalizeRecurrence(body.recurrence || body.recurrence_json || null);
  const audience = body.audience && typeof body.audience === 'object' ? body.audience : {};
  const isActive = body.isActive === undefined ? true : !!body.isActive;

  const rsvpMode = String(body.rsvpMode || body.rsvp_mode || 'none').trim().toLowerCase();
  const rawVotingConfig = body.votingConfig || body.voting_config_json || {};
  if (rawVotingConfig.closesAt != null && (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(String(rawVotingConfig.closesAt)) || !Number.isFinite(new Date(rawVotingConfig.closesAt).getTime()))) return { error: 'Choose a valid closing date and time with a timezone.' };
  if (rawVotingConfig.linkedEventId != null && rawVotingConfig.linkedEventId !== '' && (!Number.isSafeInteger(Number(rawVotingConfig.linkedEventId)) || Number(rawVotingConfig.linkedEventId) <= 0)) return { error: 'Choose a valid internal event to link.' };
  if (rawVotingConfig.resultsVisibility !== undefined && !['live', 'after_close'].includes(rawVotingConfig.resultsVisibility)) return { error: 'Choose live results or results after closing.' };
  if (rawVotingConfig.deliveryMode !== undefined && !['internal', 'sms', 'both'].includes(rawVotingConfig.deliveryMode)) return { error: 'Choose Internal, SMS, or Both for poll delivery.' };
  const votingConfig = parseVotingConfig(rawVotingConfig);
  if(votingConfig.enabled)validatePollOptions(votingConfig.options);
  const reminderConfig = parseReminderConfig(body.reminderConfig || body.reminder_config_json || {});
  const votingClosedAtRaw = body.votingClosedAt || body.voting_closed_at || null;
  const votingClosedAt = votingClosedAtRaw ? new Date(votingClosedAtRaw) : null;
  // New polls use the durable event topic number for voting and event-only mute.
  // Preserve explicitly supplied legacy codes so replies to older texts still work.
  const smsCodeRaw = String(body.smsCode || body.sms_code || '').trim();
  const smsCode = smsCodeRaw ? smsCodeRaw.replace(/[^a-zA-Z0-9_-]/g, '').toUpperCase().slice(0, 32) : null;

  const rawSbHours = body.skillBuilderDirectHours ?? body.skill_builder_direct_hours;
  let skillBuilderDirectHours = null;
  if (rawSbHours !== undefined && rawSbHours !== null && String(rawSbHours).trim() !== '') {
    const n = Number(rawSbHours);
    if (Number.isFinite(n) && n >= 0 && n <= 999) skillBuilderDirectHours = n;
  }

  const triBool = (raw, fallback = false) => {
    if (raw === undefined) return fallback;
    return raw === true || raw === 1 || raw === '1' || String(raw).toLowerCase() === 'true';
  };
  const registrationEligible = triBool(body.registrationEligible ?? body.registration_eligible, false);
  const medicaidEligible = triBool(body.medicaidEligible ?? body.medicaid_eligible, false);
  const cashEligible = triBool(body.cashEligible ?? body.cash_eligible, false);

  const validBillingModes = ['total', 'per_session'];
  const rawBillingMode = String(body.programCostBillingMode ?? body.program_cost_billing_mode ?? 'total').trim().toLowerCase();
  const programCostBillingMode = validBillingModes.includes(rawBillingMode) ? rawBillingMode : 'total';

  const parseCostField = (raw) => {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = parseFloat(String(raw).trim());
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.round(n * 100) / 100;
  };
  const programCostDollars = parseCostField(body.programCostDollars ?? body.program_cost_dollars);
  const perSessionCostDollars = parseCostField(body.perSessionCostDollars ?? body.per_session_cost_dollars);

  const publicHeroImageUrl = String(body.publicHeroImageUrl ?? body.public_hero_image_url ?? '')
    .trim()
    .slice(0, 2048);
  const publicHeroFocalPoint = String(body.publicHeroFocalPoint ?? body.public_hero_focal_point ?? '')
    .trim()
    .slice(0, 40) || null;
  const publicListingDetails = String(body.publicListingDetails ?? body.public_listing_details ?? '')
    .trim()
    .slice(0, 20000);
  const inPersonPublic = triBool(body.inPersonPublic ?? body.in_person_public, false);
  let publicLocationAddress = String(body.publicLocationAddress ?? body.public_location_address ?? '')
    .trim()
    .slice(0, 2000);
  if (!inPersonPublic) publicLocationAddress = '';

  const parseOptionalAge = (raw) => {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = parseInt(String(raw).trim(), 10);
    if (!Number.isFinite(n) || n < 0 || n > 120) return null;
    return n;
  };
  const publicAgeMin = parseOptionalAge(body.publicAgeMin ?? body.public_age_min);
  const publicAgeMax = parseOptionalAge(body.publicAgeMax ?? body.public_age_max);
  if (publicAgeMin != null && publicAgeMax != null && publicAgeMin > publicAgeMax) {
    return { error: 'Minimum age cannot be greater than maximum age' };
  }

  const publicSessionLabel = String(body.publicSessionLabel ?? body.public_session_label ?? '')
    .trim()
    .slice(0, 128);
  const publicSessionDateRange = String(body.publicSessionDateRange ?? body.public_session_date_range ?? '')
    .trim()
    .slice(0, 255);
  const publicSessionTime = String(body.publicSessionTime ?? body.public_session_time ?? '')
    .trim()
    .slice(0, 128);
  const parseWallTime = (raw) => {
    if (raw === undefined || raw === null || raw === '') return null;
    const s = String(raw).trim();
    if (!s) return null;
    const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const hh = String(Math.min(23, Math.max(0, parseInt(m[1], 10)))).padStart(2, '0');
    const mm = String(Math.min(59, Math.max(0, parseInt(m[2], 10)))).padStart(2, '0');
    const ss = m[3] ? String(Math.min(59, Math.max(0, parseInt(m[3], 10)))).padStart(2, '0') : '00';
    return `${hh}:${mm}:${ss}`;
  };
  const clientCheckInDisplayTime = parseWallTime(body.clientCheckInDisplayTime ?? body.client_check_in_display_time);
  const clientCheckOutDisplayTime = parseWallTime(body.clientCheckOutDisplayTime ?? body.client_check_out_display_time);
  const employeeReportTime = parseWallTime(body.employeeReportTime ?? body.employee_report_time);
  const employeeDepartureTime = parseWallTime(body.employeeDepartureTime ?? body.employee_departure_time);
  const virtualSessionsEnabled = triBool(
    body.virtualSessionsEnabled ?? body.virtual_sessions_enabled,
    true
  );

  const snacksAvailable = triBool(body.snacksAvailable ?? body.snacks_available, true);
  const parseJsonArrayField = (raw) => {
    if (raw === undefined || raw === null) return null;
    if (Array.isArray(raw)) return raw.map((s) => String(s || '').trim()).filter(Boolean);
    try { const p = JSON.parse(raw); return Array.isArray(p) ? p.map((s) => String(s || '').trim()).filter(Boolean) : null; } catch { return null; }
  };
  const snackOptions = parseJsonArrayField(body.snackOptions ?? body.snack_options_json);
  const mealsAvailable = triBool(body.mealsAvailable ?? body.meals_available, false);
  const mealOptions = parseJsonArrayField(body.mealOptions ?? body.meal_options_json);

  const guestPolicyRaw = String(body.guestPolicy ?? body.guest_policy ?? 'staff_only').trim().toLowerCase();
  const guestPolicyAllowed = new Set(['staff_only', 'family_invited', 'plus_one']);
  let guestPolicy = guestPolicyAllowed.has(guestPolicyRaw) ? guestPolicyRaw : 'staff_only';
  if (isServiceProgramEventType(eventType)) {
    guestPolicy = 'staff_only';
  }
  const potluckEnabled = triBool(body.potluckEnabled ?? body.potluck_enabled, false);
  const organizerProviding = parseJsonArrayField(body.organizerProviding ?? body.organizer_providing_json) || [];
  const eventImageUrlRaw = String(body.eventImageUrl ?? body.event_image_url ?? '').trim();
  const eventImageUrl = eventImageUrlRaw ? eventImageUrlRaw.slice(0, 500) : null;
  const eventImageUrls = parseJsonArrayField(body.eventImageUrls ?? body.event_image_urls_json) || [];
  const familyProvisionNoteRaw = String(body.familyProvisionNote ?? body.family_provision_note ?? '').trim();
  const familyProvisionNote = familyProvisionNoteRaw ? familyProvisionNoteRaw.slice(0, 20000) : null;
  const eventLocationNameRaw = String(body.eventLocationName ?? body.event_location_name ?? '').trim();
  const eventLocationName = eventLocationNameRaw ? eventLocationNameRaw.slice(0, 255) : null;
  const eventLocationAddressRaw = String(body.eventLocationAddress ?? body.event_location_address ?? '').trim();
  const eventLocationAddress = eventLocationAddressRaw ? eventLocationAddressRaw.slice(0, 500) : null;
  const eventLocationPhoneRaw = String(body.eventLocationPhone ?? body.event_location_phone ?? '').trim();
  const eventLocationPhone = eventLocationPhoneRaw ? eventLocationPhoneRaw.slice(0, 64) : null;
  const registrationFormUrlRaw = String(body.registrationFormUrl ?? body.registration_form_url ?? '').trim();
  const registrationFormUrl = registrationFormUrlRaw ? registrationFormUrlRaw.slice(0, 2048) : null;
  const rsvpDeadlineRaw = body.rsvpDeadline ?? body.rsvp_deadline ?? null;
  const rsvpDeadline = rsvpDeadlineRaw ? new Date(rsvpDeadlineRaw) : null;
  if (rsvpDeadlineRaw && !Number.isFinite(rsvpDeadline?.getTime())) {
    return { error: 'rsvpDeadline must be a valid datetime' };
  }
  const rawSmsDraft = body.smsDraft ?? body.sms_draft_json;
  let smsDraft = null;
  if (rawSmsDraft !== undefined && rawSmsDraft !== null && rawSmsDraft !== '') {
    const parsedDraft =
      typeof rawSmsDraft === 'string'
        ? (() => { try { return JSON.parse(rawSmsDraft); } catch { return null; } })()
        : rawSmsDraft;
    if (!parsedDraft || typeof parsedDraft !== 'object' || Array.isArray(parsedDraft)) {
      return { error: 'smsDraft must be an object' };
    }
    const target = String(parsedDraft.target || '').trim().toLowerCase();
    const allowedTargets = new Set(['all_invitees', 'non_responders', 'attending', 'all']);
    smsDraft = {
      target: allowedTargets.has(target) ? target : 'all_invitees',
      message: String(parsedDraft.message || '').trim().slice(0, 1000),
      scheduledFor: parsedDraft.scheduledFor || null
    };
  }

  const rawStaffingConfig = body.staffingConfig ?? body.staffing_config_json;
  let staffingConfig = null;
  if (rawStaffingConfig !== undefined && rawStaffingConfig !== null && rawStaffingConfig !== '') {
    const parsedCfg =
      typeof rawStaffingConfig === 'string'
        ? (() => { try { return JSON.parse(rawStaffingConfig); } catch { return null; } })()
        : rawStaffingConfig;
    if (!parsedCfg || typeof parsedCfg !== 'object' || Array.isArray(parsedCfg)) {
      return { error: 'staffingConfig must be an object' };
    }
    const triBoolCfg = (raw, fallback = false) => {
      if (raw === undefined) return fallback;
      return raw === true || raw === 1 || raw === '1' || String(raw).toLowerCase() === 'true';
    };
    const parseIntBounded = (raw, { min = 0, max = 999 } = {}) => {
      if (raw === undefined || raw === null || raw === '') return null;
      const n = parseInt(String(raw).trim(), 10);
      if (!Number.isFinite(n) || n < min || n > max) return null;
      return n;
    };

    const enabled = triBoolCfg(parsedCfg.enabled, false);
    const minProvidersPerSession = parseIntBounded(parsedCfg.minProvidersPerSession, { min: 0, max: 99 }) ?? 0;

    const rawClientRule = parsedCfg.clientRule && typeof parsedCfg.clientRule === 'object' ? parsedCfg.clientRule : {};
    const clientRuleEnabled = enabled && triBoolCfg(rawClientRule.enabled, true);
    const confirmedStepSize = parseIntBounded(rawClientRule.confirmedStepSize, { min: 1, max: 999 }) ?? 1;
    const additionalProvidersPerStep = parseIntBounded(rawClientRule.additionalProvidersPerStep, { min: 0, max: 99 }) ?? 0;
    const threshold = parseIntBounded(rawClientRule.threshold, { min: 0, max: 999 });

    const rawGroupRule = parsedCfg.groupRule && typeof parsedCfg.groupRule === 'object' ? parsedCfg.groupRule : {};
    const groupRuleEnabled = enabled && triBoolCfg(rawGroupRule.enabled, true);
    const baseProvidersForOneGroup = parseIntBounded(rawGroupRule.baseProvidersForOneGroup, { min: 0, max: 99 }) ?? 0;
    const additionalProvidersPerGroup = parseIntBounded(rawGroupRule.additionalProvidersPerGroup, { min: 0, max: 99 }) ?? 0;

    const rawOnCall = parsedCfg.onCall && typeof parsedCfg.onCall === 'object' ? parsedCfg.onCall : {};
    const onCall = {
      enabled: enabled && triBoolCfg(rawOnCall.enabled, false),
      leadHours: parseIntBounded(rawOnCall.leadHours, { min: 0, max: 168 }) ?? 0
    };
    const waitlist = { enabled: enabled && triBoolCfg(parsedCfg.waitlist?.enabled, false) };
    const providerSignup = { enabled: enabled && triBoolCfg(parsedCfg.providerSignup?.enabled, false) };

    staffingConfig = {
      enabled,
      minProvidersPerSession,
      clientRule: {
        enabled: clientRuleEnabled,
        confirmedStepSize,
        additionalProvidersPerStep,
        threshold
      },
      groupRule: {
        enabled: groupRuleEnabled,
        baseProvidersForOneGroup,
        additionalProvidersPerGroup
      },
      onCall,
      waitlist,
      providerSignup
    };
  }

  let kioskPinOutcome = { mode: 'unchanged' };
  const pinRaw = body.kioskEventPin ?? body.kiosk_event_pin;
  const clearRaw = body.kioskEventPinClear ?? body.kiosk_event_pin_clear;
  const wantsClear =
    clearRaw === true ||
    clearRaw === 1 ||
    String(clearRaw || '').toLowerCase() === 'true';
  const hasPinField = Object.prototype.hasOwnProperty.call(body, 'kioskEventPin')
    || Object.prototype.hasOwnProperty.call(body, 'kiosk_event_pin');
  if (hasPinField) {
    const s = pinRaw === undefined || pinRaw === null ? '' : String(pinRaw).trim();
    if (s === '') {
      kioskPinOutcome = { mode: 'clear' };
    } else if (!/^\d{6}$/.test(s)) {
      return { error: 'Kiosk station PIN must be exactly 6 digits' };
    } else {
      kioskPinOutcome = { mode: 'set', hash: KioskModel.hashPin(s), code: s };
    }
  } else if (wantsClear) {
    kioskPinOutcome = { mode: 'clear' };
  }

  if (!title) return { error: 'title is required' };
  if (dateToBeDecided && (eventType === 'skills_group' || isServiceProgramEventType(eventType) || isSchoolPortalEventType(eventType) || recurrence.frequency !== 'none' || registrationEligible)) return { error: 'A program, school, recurring or registration event needs a confirmed date and time' };
  if (!dateToBeDecided && (!Number.isFinite(startsAt?.getTime()) || !Number.isFinite(endsAt?.getTime()))) {
    return { error: 'startsAt and endsAt are required and must be valid dates' };
  }
  if (!dateToBeDecided && endsAt <= startsAt) return { error: 'endsAt must be after startsAt' };
  if (rsvpDeadline && endsAt && rsvpDeadline > endsAt) return { error: 'rsvpDeadline cannot be after event end' };
  if (votingClosedAtRaw && !Number.isFinite(votingClosedAt?.getTime())) return { error: 'Invalid votingClosedAt value' };

  const rawOrg = body.organizationId ?? body.organization_id;
  let organizationId = null;
  if (rawOrg !== undefined && rawOrg !== null && rawOrg !== '') {
    const n = parsePositiveInt(rawOrg);
    if (!n) return { error: 'organizationId must be a positive integer when provided' };
    organizationId = n;
  }

  const prsRaw = String(body.publicRegistrationStatus ?? body.public_registration_status ?? 'open')
    .trim()
    .toLowerCase();
  const allowedPrs = new Set(['open', 'limited', 'waitlist', 'closed']);
  const publicRegistrationStatus = allowedPrs.has(prsRaw) ? prsRaw : 'open';
  const publicRegistrationStatusLabel = String(
    body.publicRegistrationStatusLabel ?? body.public_registration_status_label ?? ''
  )
    .trim()
    .slice(0, 120) || null;

  return {
    title,
    description,
    splashContent,
    eventType,
    startsAt,
    endsAt,
    dateToBeDecided,
    timezone,
    recurrence,
    isActive,
    rsvpMode,
    votingConfig,
    reminderConfig,
    votingClosedAt,
    smsCode,
    organizationId,
    audience: {
      userIds: normalizeIds(audience.userIds),
      groupIds: normalizeIds(audience.groupIds),
      roleKeys: normalizeRoleAudience(audience.roleKeys)
    },
    skillBuilderDirectHours,
    registrationEligible,
    registrationAudience: registrationAudience(body),
    medicaidEligible,
    cashEligible,
    programCostBillingMode,
    programCostDollars,
    perSessionCostDollars,
    publicHeroImageUrl: publicHeroImageUrl || null,
    publicHeroFocalPoint: publicHeroFocalPoint || null,
    publicListingDetails: publicListingDetails || null,
    inPersonPublic,
    publicLocationAddress: publicLocationAddress || null,
    publicAgeMin,
    publicAgeMax,
    publicSessionLabel: publicSessionLabel || null,
    publicSessionDateRange: publicSessionDateRange || null,
    publicSessionTime: publicSessionTime || null,
    clientCheckInDisplayTime,
    clientCheckOutDisplayTime,
    employeeReportTime,
    employeeDepartureTime,
    virtualSessionsEnabled,
    kioskPinOutcome,
    snacksAvailable,
    snackOptions,
    mealsAvailable,
    mealOptions,
    guestPolicy,
    potluckEnabled,
    organizerProviding,
    eventImageUrl,
    eventImageUrls,
    rsvpDeadline,
    eventLocationName,
    eventLocationAddress,
    eventLocationPhone,
    familyProvisionNote,
    registrationFormUrl,
    smsDraft,
    staffingConfig,
    publicRegistrationStatus,
    publicRegistrationStatusLabel
  };
}

async function resolvePublicListingGeocode({
  inPersonPublic,
  publicLocationAddress,
  prevAddress = null,
  prevLat = null,
  prevLng = null
}) {
  if (!inPersonPublic || !String(publicLocationAddress || '').trim()) {
    return { lat: null, lng: null };
  }
  const addr = String(publicLocationAddress).trim();
  const prev = String(prevAddress || '').trim();
  const lat0 = Number(prevLat);
  const lng0 = Number(prevLng);
  if (addr === prev && Number.isFinite(lat0) && Number.isFinite(lng0)) {
    return { lat: lat0, lng: lng0 };
  }
  try {
    const g = await geocodeAddressWithGoogle({ addressText: addr, countryCode: 'US' });
    return { lat: g.latitude, lng: g.longitude };
  } catch {
    return { lat: null, lng: null };
  }
}

/**
 * Station PIN must be unique among kiosk-enabled events for this agency so public
 * unlock (scoped by agency portal slug) always resolves to a single event.
 */
async function assertKioskEventPinUnique(conn, { agencyId, eventId, pinHash }) {
  const aid = parsePositiveInt(agencyId);
  const eid = parsePositiveInt(eventId);
  const h = String(pinHash || '').trim();
  if (!aid || !h) return { ok: true };

  const excludeId = eid > 0 ? eid : 0;
  const [hit] = await conn.execute(
    `SELECT id FROM company_events
     WHERE agency_id = ? AND id != ? AND kiosk_event_pin_hash = ?
     LIMIT 1`,
    [aid, excludeId, h]
  );
  if (hit?.[0]?.id) {
    return {
      error:
        'This station PIN is already used by another Skill Builders event for your agency. Choose a different PIN.'
    };
  }
  return { ok: true };
}

async function getAudienceForEvent(eventId) {
  const map = await fetchAudienceMap([eventId]);
  return map.get(eventId) || { all: true, userIds: [], groupIds: [], roleKeys: [] };
}

async function getUserGroupIds(userId) {
  const [rows] = await pool.execute(
    `SELECT DISTINCT sgp.skills_group_id AS group_id
     FROM skills_group_providers sgp
     WHERE sgp.provider_user_id = ?`,
    [userId]
  );
  return new Set((rows || []).map((row) => Number(row.group_id)));
}

async function userIsInAudience({ userId, audience }) {
  if (!audience || (audience.userIds.length === 0 && audience.groupIds.length === 0 && (audience.roleKeys || []).length === 0)) return true;
  if (audience.userIds.includes(userId)) return true;
  if ((audience.roleKeys || []).length) {
    const [rows] = await pool.execute(
      'SELECT role FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    const role = String(rows?.[0]?.role || '').toLowerCase();
    if (role && audience.roleKeys.includes(role)) return true;
  }
  const userGroupIds = await getUserGroupIds(userId);
  return (audience.groupIds || []).some((groupId) => userGroupIds.has(Number(groupId)));
}

async function listEventsVisibleToUser(userId, agencyIds = [], options = {}) {
  const excludeSkillsGroupLinkedEvents = options.excludeSkillsGroupLinkedEvents === true;
  if (!userId) return [];
  const placeholders = agencyIds.map(() => '?').join(', ');
  const skillsGroupExclusion = excludeSkillsGroupLinkedEvents
    ? `AND NOT EXISTS (
         SELECT 1 FROM skills_groups sg
         WHERE sg.company_event_id = ce.id
           AND sg.agency_id = ce.agency_id
       )`
    : '';
  const [legacyRows] = agencyIds.length ? await pool.execute(
    `SELECT ce.*, host.organization_type AS host_organization_type, host.club_kind AS host_club_kind,
            EXISTS(SELECT 1 FROM company_event_responses mine WHERE mine.company_event_id=ce.id AND mine.user_id=?) AS participated,
            org.name AS organization_name,
            org.organization_type AS organization_type,
            org.logo_url AS organization_logo_url
     FROM company_events ce JOIN agencies host ON host.id=ce.agency_id
     LEFT JOIN agencies org ON org.id = ce.organization_id
     WHERE (ce.agency_id IN (${placeholders}) OR EXISTS (SELECT 1 FROM user_agencies invited_membership
       WHERE invited_membership.user_id = ? AND COALESCE(invited_membership.is_active, 1) = 1
         AND (JSON_CONTAINS(COALESCE(JSON_EXTRACT(ce.operations_json, '$.invitedAgencyIds'), JSON_ARRAY()), CAST(invited_membership.agency_id AS JSON))
           OR (${companyGatheringSql('ce')} AND ce.agency_id=invited_membership.agency_id)
           OR EXISTS (SELECT 1 FROM company_events linked_parent WHERE linked_parent.id = CAST(JSON_UNQUOTE(JSON_EXTRACT(ce.voting_config_json, '$.linkedEventId')) AS UNSIGNED)
             AND linked_parent.agency_id = ce.agency_id AND linked_parent.is_active = 1
             AND (linked_parent.agency_id = invited_membership.agency_id OR JSON_CONTAINS(COALESCE(JSON_EXTRACT(linked_parent.operations_json, '$.invitedAgencyIds'), JSON_ARRAY()), CAST(invited_membership.agency_id AS JSON)))))))
       AND ce.is_active = 1 AND NOT ${companyGatheringSql('ce')}
       ${skillsGroupExclusion}
       AND (
         (ce.starts_at IS NULL AND ce.ends_at IS NULL AND JSON_EXTRACT(ce.operations_json, '$.dateToBeDecided') = TRUE)
         OR ce.ends_at >= DATE_SUB(NOW(), INTERVAL ${options.includePollHistory === true ? 90 : 1} DAY)
         OR (JSON_EXTRACT(ce.voting_config_json, '$.enabled') = TRUE AND NULLIF(JSON_UNQUOTE(JSON_EXTRACT(ce.voting_config_json, '$.closesAt')), 'null') >= ?)
         ${options.includePollHistory === true ? 'OR EXISTS(SELECT 1 FROM company_event_responses mine WHERE mine.company_event_id=ce.id AND mine.user_id=?)' : ''}
         OR JSON_EXTRACT(ce.recurrence_json, '$.frequency') IN ('weekly', 'monthly')
       )
     ORDER BY CASE WHEN ${companyGatheringSql('ce')} THEN 0 ELSE 1 END, ce.starts_at ASC
     LIMIT 400`,
    [userId,...agencyIds,userId,new Date().toISOString(),...(options.includePollHistory===true?[userId]:[])]
  ) : [[]];
  const personalRows = await listCurrentCompanyGatherings({ userId });
  const rows = [...new Map([...legacyRows, ...personalRows].map(row => [Number(row.id), row])).values()];
  if (!rows.length) return [];
  const eventIds = rows.map((row) => Number(row.id));
  const audienceMap = await fetchAudienceMap(eventIds);
  const userGroupIds = await getUserGroupIds(userId);
  const [userRows] = await pool.execute('SELECT role FROM users WHERE id = ? LIMIT 1', [userId]);
  const userRole = String(userRows?.[0]?.role || '').toLowerCase();

  const activeTeamAgencies = new Set();
  for (const agencyId of agencyIds) {
    if ((await listActiveTeamMembers(agencyId, pool, userId)).some(user => Number(user.id) === userId)) activeTeamAgencies.add(Number(agencyId));
  }
  const crossAgencyInvitees = new Set();
  const ordinaryInvitees = new Set();
  const linkedPollInvitees = new Set();
  for (const row of rows) {
    if (isCompanyGathering(row)) {
      if ((await resolveCompanyEventAudienceUserIds({ event: row, audience: audienceMap.get(Number(row.id)) })).includes(Number(userId))) ordinaryInvitees.add(Number(row.id));
      continue;
    }
    if (linkedCompanyEventId(row)) {
      if ((await linkedCompanyEventPollAudience({ poll: row, audience: audienceMap.get(Number(row.id)) })).userIds.includes(Number(userId))) linkedPollInvitees.add(Number(row.id));
      continue;
    }
    if (!['team_poll','direct_notice'].includes(row.event_type) && !agencyIds.includes(Number(row.agency_id)) && (await resolveCompanyEventAudienceUserIds({ event: row })).includes(Number(userId))) crossAgencyInvitees.add(Number(row.id));
  }
  return rows.filter((row) => {
    if (isCompanyGathering(row)) return ordinaryInvitees.has(Number(row.id));
    if (linkedCompanyEventId(row)) return linkedPollInvitees.has(Number(row.id));
    if (!agencyIds.includes(Number(row.agency_id))) return crossAgencyInvitees.has(Number(row.id));
    const vote = parseVotingConfig(parseJsonMaybe(row.voting_config_json));
    if ((vote.enabled || ['team_poll', 'direct_notice'].includes(row.event_type)) && !activeTeamAgencies.has(Number(row.agency_id))) return false;
    if (options.includeOwnedPolls && vote.enabled && Number(row.created_by_user_id) === userId) return true;
    if(options.includePollHistory===true&&row.participated)return true;
    const audience = audienceMap.get(Number(row.id));
    if (!audience) return true;
    if (audience.userIds.includes(userId)) return true;
    if ((audience.roleKeys || []).length && userRole && audience.roleKeys.includes(userRole)) return true;
    return audience.groupIds.some((groupId) => userGroupIds.has(Number(groupId)));
  }).map((row) => ({
    row,
    audience: audienceMap.get(Number(row.id)) || { all: true, userIds: [], groupIds: [], roleKeys: [] }
  }));
}

async function listEventResponseSummary(eventId) {
  const [[row]]=await pool.execute('SELECT event_type,organization_id,rsvp_mode,voting_config_json FROM company_events WHERE id=?',[eventId]);
  const config=parseVotingConfig(parseJsonMaybe(row?.voting_config_json));
  if (row && isCompanyGathering(row) && row.rsvp_mode !== 'custom_vote') {
    const [responses] = await pool.execute('SELECT user_id,response_key,response_label FROM company_event_responses WHERE company_event_id=?', [eventId]);
    const summary = ['yes','no','maybe'].map(key => ({ key, label: {yes:'Yes',no:'No',maybe:'Maybe'}[key], total: 0 }));
    for (const response of responses) {
      const key = normalizeCompanyEventRsvp(response);
      const bucket = summary.find(item => item.key === key);
      if (bucket) bucket.total++;
    }
    return summary;
  }
  return reviewedPollSummary(eventId,config.options);
}

async function loadEventByIdForAgency(eventId, agencyId) {
  const [rows] = await pool.execute(
    'SELECT * FROM company_events WHERE id = ? AND agency_id = ? LIMIT 1',
    [eventId, agencyId]
  );
  return rows?.[0] || null;
}

function makeInvitationToken() {
  return crypto.randomBytes(24).toString('hex');
}

function getFrontendBaseUrl() {
  return String(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');
}

function formatDateForTemplate(value, timeZone = 'UTC') {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {timeZone});
}

function formatTimeForTemplate(value, timeZone = 'UTC') {
  if (!value) return '';
  const d = new Date(value);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone });
}

async function resolveInvitationByToken(token) {
  const t = String(token || '').trim();
  if (!t) return null;
  const [rows] = await pool.execute(
    `SELECT i.*,
            ce.id AS event_id,
            ce.agency_id AS event_agency_id,
            ce.is_active AS event_is_active,
            ce.organization_id AS event_organization_id,
            ce.operations_json AS event_operations_json,
            ce.school_event_status AS event_school_status,
            ce.title AS event_title,
            ce.event_type AS event_type,
            ce.starts_at AS event_starts_at,
            ce.ends_at AS event_ends_at,
            ce.timezone AS event_timezone,
            ce.description AS event_description,
            ce.splash_content AS event_splash_content,
            ce.potluck_enabled AS event_potluck_enabled,
            ce.rsvp_deadline AS event_rsvp_deadline,
            ce.event_location_name AS event_location_name,
            ce.event_location_address AS event_location_address,
            ce.event_location_phone AS event_location_phone,
            ce.guest_policy AS event_guest_policy,
            ce.registration_form_url AS event_registration_form_url,
            ce.organizer_providing_json AS event_organizer_providing_json,
            ce.event_image_url AS event_image_url,
            ce.event_image_urls_json AS event_image_urls_json,
            ce.public_hero_image_url AS event_public_hero_image_url,
            ce.family_provision_note AS event_family_provision_note,
            u.first_name AS user_first_name,
            u.last_name AS user_last_name,
            u.email AS user_email,
            a.name AS agency_name,
            a.organization_type AS event_host_organization_type, a.club_kind AS event_host_club_kind,
            a.logo_url AS agency_logo_url,
            a.color_palette AS agency_color_palette,
            a.theme_settings AS agency_theme_settings,
            a.portal_url AS agency_portal_url
     FROM company_event_invitations i
     INNER JOIN company_events ce ON ce.id = i.company_event_id
     INNER JOIN users u ON u.id = i.user_id
     INNER JOIN agencies a ON a.id = i.agency_id
     WHERE i.token = ?
     LIMIT 1`,
    [t]
  );
  const invitation = rows?.[0] || null;
  if (invitation && isOrdinaryCompanyInvitation(invitation)) {
    const event = { id: Number(invitation.event_id), agency_id: Number(invitation.event_agency_id),
      event_type: invitation.event_type, organization_id: invitation.event_organization_id,
      operations_json: invitation.event_operations_json, is_active: invitation.event_is_active,
      school_event_status: invitation.event_school_status };
    if (!Number(event.is_active) || ['canceled','cancelled'].includes(event.school_event_status)
      || !(await resolveCompanyEventAudienceUserIds({ event })).includes(Number(invitation.user_id))) return null;
  }
  return invitation;
}

function isOrdinaryCompanyInvitation(invitation) {
  return isCompanyGathering({ event_type: invitation.event_type, organization_id: invitation.event_organization_id,
    host_organization_type: invitation.event_host_organization_type, host_club_kind: invitation.event_host_club_kind });
}

async function upsertInvitationResponse({ invitationId, response, registrationPayload = null }) {
  const normalized = String(response || '').trim().toLowerCase();
  if (!['yes', 'no', 'maybe'].includes(normalized)) return false;
  const payloadJson = registrationPayload ? JSON.stringify(registrationPayload) : null;
  await pool.execute(
    `UPDATE company_event_invitations
     SET response = ?, responded_at = NOW(),
         registration_payload_json = COALESCE(?, registration_payload_json),
         registration_submitted_at = CASE WHEN ? IS NULL THEN registration_submitted_at ELSE NOW() END
     WHERE id = ?`,
    [normalized, payloadJson, payloadJson, invitationId]
  );
  return true;
}

async function listNeedListItems(eventId, agencyId) {
  const [rows] = await pool.execute(
    `SELECT n.*,
            u.first_name AS claimed_first_name,
            u.last_name AS claimed_last_name
     FROM company_event_need_list_items n
     LEFT JOIN users u ON u.id = n.claimed_by_user_id
     WHERE n.company_event_id = ? AND n.agency_id = ?
     ORDER BY n.created_at ASC, n.id ASC`,
    [eventId, agencyId]
  );
  return (rows || []).map((row) => ({
    // Marker in item_notes indicates this was created as an "open request slot"
    // where attendees can type what they are bringing within a category.
    // Keep marker internal and strip it from any displayed notes.
    isOpenRequest:
      String(row.item_notes || '')
        .trim()
        .toUpperCase()
        .startsWith(OPEN_REQUEST_MARKER),
    id: Number(row.id),
    eventId: Number(row.company_event_id),
    agencyId: Number(row.agency_id),
    itemName: String(row.item_name || ''),
    itemCategory: String(row.item_category || '').trim().toLowerCase() || '',
    itemNotes: String(row.item_notes || '')
      .replace(new RegExp(`^${OPEN_REQUEST_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '')
      .trim(),
    claimedByUserId: row.claimed_by_user_id != null ? Number(row.claimed_by_user_id) : null,
    claimedByGuestName: row.claimed_by_guest_name ? String(row.claimed_by_guest_name).trim() : '',
    claimedByGuestEmail: row.claimed_by_guest_email ? String(row.claimed_by_guest_email).trim() : '',
    claimedByName:
      row.claimed_by_user_id != null
        ? `${String(row.claimed_first_name || '').trim()} ${String(row.claimed_last_name || '').trim()}`.trim()
        : (row.claimed_by_guest_name ? String(row.claimed_by_guest_name).trim() : null),
    claimedBySource: row.claimed_by_user_id != null ? 'user' : (row.claimed_by_guest_name ? 'guest' : null),
    claimedAt: row.claimed_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

async function assertEventCommunicationManager(req, ...events) {
  if (canManageConversaTeam(req.user)) return;
  const eventId = parsePositiveInt(req.params?.eventId);
  const agencyId = parsePositiveInt(req.params?.id);
  const existing = events.find(event => Number(event?.id) === eventId);
  if (eventId && agencyId && !['direct_notice', 'team_poll'].includes(String(existing?.event_type || '').toLowerCase())
      && await isEventCoordinator({ userId: req.user?.id, agencyId, eventId })) {
    const event = existing || await loadEventByIdForAgency(eventId, agencyId);
    if (event && !['direct_notice', 'team_poll'].includes(String(event.event_type || '').toLowerCase())) return;
  }
  assertConversaTeamManager(req.user, ...events);
}

async function listEligibleSmsUsersForAgency(agencyId) {
  return listActiveTeamMembers(agencyId);
}

async function resolveRecipientUserIds(agencyId, eventId, audience = null, { applyStaffScope = true } = {}) {
  const scopedEvent = await loadEventByIdForAgency(eventId, agencyId);
  if (scopedEvent && linkedCompanyEventId(scopedEvent)) return (await linkedCompanyEventPollAudience({ poll: scopedEvent, audience })).userIds;
  if (scopedEvent && !['team_poll', 'direct_notice'].includes(String(scopedEvent.event_type || ''))
      && !(audience?.roleKeys || []).some(key => BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key))) {
    const userIds = await resolveCompanyEventAudienceUserIds({ event: scopedEvent, audience });
    if (!applyStaffScope || readEventOperations(scopedEvent).staffAudienceScope !== 'outreach_due') return userIds;
    const mapped = mapEventRow(scopedEvent, null);
    return (await listOutstandingOutreachCommitments({ agencyId, eventDate: mapped.nextOccurrenceStart || mapped.startsAt,
      timezone: mapped.timezone, userIds })).map(item => Number(item.userId));
  }
  const finish = async (ids) => {
    const activeStaff = new Set((await listEligibleSmsUsersForAgency(agencyId)).map(user => Number(user.id)));
    const scopedIds = ids.filter(id => activeStaff.has(Number(id)));
    if (!applyStaffScope || !scopedIds.length) return scopedIds;
    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row || readEventOperations(row).staffAudienceScope !== 'outreach_due') return scopedIds;
    const event = mapEventRow(row, null);
    return (await listOutstandingOutreachCommitments({ agencyId, eventDate: event.nextOccurrenceStart || event.startsAt,
      timezone: event.timezone, userIds: scopedIds })).map(item => Number(item.userId));
  };
  const currentAudience = audience || await getAudienceForEvent(eventId);
  const roleKeys = normalizeRoleAudience(currentAudience.roleKeys);
  if (!currentAudience.userIds.length && !currentAudience.groupIds.length && !roleKeys.length) {
    const [rows] = await pool.execute(
      `SELECT DISTINCT ua.user_id
       FROM user_agencies ua
       INNER JOIN users u ON u.id = ua.user_id
       WHERE ua.agency_id = ? AND u.is_active = TRUE`,
      [agencyId]
    );
    return finish([...new Set((rows || []).map((row) => Number(row.user_id)).filter((id) => id > 0))]);
  }

  const result = new Set(currentAudience.userIds);
  if (currentAudience.groupIds.length) {
    const placeholders = currentAudience.groupIds.map(() => '?').join(', ');
    const [groupRows] = await pool.execute(
      `SELECT DISTINCT provider_user_id AS user_id
       FROM skills_group_providers
       WHERE skills_group_id IN (${placeholders})`,
      currentAudience.groupIds
    );
    for (const row of groupRows || []) {
      result.add(Number(row.user_id));
    }
  }
  if (roleKeys.length) {
    const presetKeys = roleKeys.filter((key) => BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key));
    const userRoleKeys = roleKeys.filter((key) => !BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key));
    for (const presetKey of presetKeys) {
      const ids = await listBookClubAudienceUserIds(agencyId, presetKey);
      for (const userId of ids) result.add(Number(userId));
    }
    if (userRoleKeys.length) {
      const placeholders = userRoleKeys.map(() => '?').join(', ');
      const [roleRows] = await pool.execute(
        `SELECT DISTINCT ua.user_id
         FROM user_agencies ua
         JOIN users u ON u.id = ua.user_id
         WHERE ua.agency_id = ?
           AND LOWER(u.role) IN (${placeholders})`,
        [agencyId, ...userRoleKeys]
      );
      for (const row of roleRows || []) {
        result.add(Number(row.user_id));
      }
    }
  }
  return finish([...result].filter((id) => id > 0));
}

async function resolveUsersFromOverride({ agencyId, userIds = [], groupIds = [], roleKeys = [] }) {
  const directUsers = normalizeIds(userIds);
  const targetGroupIds = normalizeIds(groupIds);
  const targetRoleKeys = normalizeRoleAudience(roleKeys);
  const result = new Set(directUsers);
  if (targetGroupIds.length) {
    const placeholders = targetGroupIds.map(() => '?').join(', ');
    const [groupRows] = await pool.execute(
      `SELECT DISTINCT provider_user_id AS user_id
       FROM skills_group_providers
       WHERE skills_group_id IN (${placeholders})`,
      targetGroupIds
    );
    for (const row of groupRows || []) {
      const userId = Number(row.user_id);
      if (userId > 0) result.add(userId);
    }
  }
  if (targetRoleKeys.length) {
    const presetKeys = targetRoleKeys.filter((key) => BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key));
    const userRoleKeys = targetRoleKeys.filter((key) => !BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key));
    for (const presetKey of presetKeys) {
      const ids = await listBookClubAudienceUserIds(agencyId, presetKey);
      for (const userId of ids) {
        if (userId > 0) result.add(Number(userId));
      }
    }
    if (userRoleKeys.length) {
      const placeholders = userRoleKeys.map(() => '?').join(', ');
      const [roleRows] = await pool.execute(
        `SELECT DISTINCT ua.user_id
         FROM user_agencies ua
         JOIN users u ON u.id = ua.user_id
         WHERE ua.agency_id = ?
           AND LOWER(u.role) IN (${placeholders})`,
        [agencyId, ...userRoleKeys]
      );
      for (const row of roleRows || []) {
        const userId = Number(row.user_id);
        if (userId > 0) result.add(userId);
      }
    }
  }
  if (!result.size) return [];
  const ids = [...result];
  const placeholders = ids.map(() => '?').join(', ');
  const [rows] = await pool.execute(
    `SELECT DISTINCT ua.user_id
     FROM user_agencies ua
     WHERE ua.agency_id = ?
       AND ua.user_id IN (${placeholders})`,
    [agencyId, ...ids]
  );
  return [...new Set((rows || []).map((row) => Number(row.user_id)).filter((id) => id > 0))];
}

async function companyEventSmsInstructions(event) {
  const config = parseVotingConfig(event?.votingConfig);
  const code = shortPollReplyCode(event.smsTopicCode || await getCompanyEventSmsTopic(event.id, event.agencyId));
  const options = config.options.map((option) => `${option.key}: ${option.label}`).join('\n');
  return `${options}\nReply ${code} ${config.options[0]?.key || '1'} (or another option).${config.allowOther ? ` Or reply ${code} followed by your own answer.` : ''}`;
}

async function findAgencyByCompanyEventShortCode(toNumber) {
  try {
    const sender = await getSmsSender(toNumber);
    const [agencies] = await pool.execute('SELECT id, feature_flags FROM agencies WHERE id = ? AND (is_active = TRUE OR is_active IS NULL)', [Number(sender.agency_id)]);
    if (!agencies.length) return null;
    // Outbound and inbound share the same agency, explicit-disable and current
    // dedicated campaign checks, including legacy campaigns without toggle keys.
    await resolveCompanyEventSmsSender({ agencyId: Number(sender.agency_id), audience: 'staff', purpose: 'polling', from: toNumber });
    return Number(sender.agency_id);
  } catch { return null; }
}

async function getCompanyEventSmsSettingsForAgency(agencyId, { purpose = 'workforce' } = {}) {
  try {
    const { sender, campaignNumber } = await resolveCompanyEventSmsSender({ agencyId, audience: 'staff', purpose });
    return { enabled: true, fromNumber: sender.phone_number, senderNumberId: sender.id, campaignNumber, reason: null };
  } catch (error) {
    return { enabled: false, fromNumber: null, senderNumberId: null, reason: error.code || 'sender_unavailable' };
  }
}

function pollSenderStatus(settings) {
  const labels = {
    event_sms_disabled: 'Enable agency SMS and company event messaging before sending texts.',
    event_sms_sender_missing: 'Configure an approved staff polling sender for this agency.',
    sms_campaign_not_ready: 'The staff polling sender needs an approved, linked registration.',
    event_sms_campaign_mismatch: 'Choose a dedicated staff polling and notifications sender.',
    sms_sender_agency_mismatch: 'The polling sender must belong to this agency.'
  };
  return { ready: !!settings.enabled && !!settings.fromNumber, fromNumber: settings.fromNumber || null,
    reason: settings.reason || null, label: settings.enabled && settings.fromNumber ? 'Staff polling SMS sender ready'
      : labels[settings.reason] || 'The staff polling SMS sender is unavailable. Review agency SMS settings.' };
}

async function findAgencyUserByPhone(agencyId, phoneNumber) {
  const normalized = MessageLog.normalizePhone(phoneNumber);
  if (!normalized) return null;
  const users = await listActiveTeamMembers(agencyId);
  const matches = users.filter((user) => (
    MessageLog.normalizePhone(user.phone_number) === normalized
      || MessageLog.normalizePhone(user.personal_phone) === normalized
      || MessageLog.normalizePhone(user.work_phone) === normalized
  ));
  return matches.length === 1 ? matches[0] : null;
}

async function getActiveSmsVotingEvents(agencyId) {
  const [rows] = await pool.execute(
    `SELECT *
     FROM company_events
     WHERE agency_id = ?
       AND is_active = 1
       AND voting_closed_at IS NULL
       AND COALESCE(NULLIF(JSON_UNQUOTE(JSON_EXTRACT(voting_config_json, '$.closesAt')), 'null'), DATE_FORMAT(ends_at, '%Y-%m-%dT%H:%i:%s.000Z')) >= ?
       AND JSON_EXTRACT(voting_config_json, '$.enabled') = TRUE
       AND JSON_EXTRACT(voting_config_json, '$.viaSms') = TRUE
     ORDER BY starts_at DESC`,
    [agencyId, new Date().toISOString()]
  );
  return rows || [];
}

async function writeDispatchLog({
  eventId,
  userId,
  channel,
  dispatchType,
  occurrenceKey = null,
  status = 'queued',
  statusReason = null,
  twilioSid = null,
  payload = null,
  sentAt = null
}) {
  await pool.execute(
    `INSERT INTO company_event_dispatch_logs
     (company_event_id, user_id, channel, dispatch_type, occurrence_key, status, status_reason, twilio_sid, payload_json, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      eventId,
      userId,
      channel,
      dispatchType,
      occurrenceKey,
      status,
      statusReason,
      twilioSid,
      payload ? JSON.stringify(payload) : null,
      sentAt
    ]
  );
}

async function getEventDeliverySummary(eventId) {
  const [rows] = await pool.execute(
    `SELECT channel, status, COUNT(*) AS total
     FROM company_event_dispatch_logs
     WHERE company_event_id = ?
     GROUP BY channel, status`,
    [eventId]
  );
  const summary = {
    inAppSent: 0,
    inAppFailed: 0,
    smsSent: 0,
    smsFailed: 0,
    smsSkipped: 0,
    emailSent: 0,
    emailFailed: 0,
    emailSkipped: 0
  };
  for (const row of rows || []) {
    const channel = String(row.channel || '');
    const status = String(row.status || '');
    const total = Number(row.total || 0);
    if (channel === 'in_app' && status === 'sent') summary.inAppSent += total;
    if (channel === 'in_app' && status === 'failed') summary.inAppFailed += total;
    if (channel === 'sms' && status === 'sent') summary.smsSent += total;
    if (channel === 'sms' && status === 'failed') summary.smsFailed += total;
    if (channel === 'sms' && status === 'skipped') summary.smsSkipped += total;
    if (channel === 'email' && status === 'sent') summary.emailSent += total;
    if (channel === 'email' && status === 'failed') summary.emailFailed += total;
    if (channel === 'email' && status === 'skipped') summary.emailSkipped += total;
  }
  return summary;
}

/**
 * POST body: { agencyId } — creates company_events from school skills_groups missing links (same data as CLI backfill).
 * Requires agency access and (program coordinator OR staff who can manage company events).
 */
export const postBackfillSkillsGroupCompanyEvents = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.body?.agencyId ?? req.query?.agencyId);
    if (!agencyId) {
      return res.status(400).json({ error: { message: 'agencyId is required' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await canManageAgencyCompanyEvent(req, agencyId))) {
      return res.status(403).json({
        error: { message: 'Program coordinator or admin/staff access required' }
      });
    }
    const sbGate = await assertSkillBuildersSchoolProgramForRequest(req, agencyId);
    if (!sbGate.ok) return res.status(sbGate.status).json({ error: { message: sbGate.message } });
    const conn = await pool.getConnection();
    try {
      const result = await backfillSkillsGroupCompanyEvents(conn, {
        agencyId,
        actorUserId: Number(req.user.id)
      });
      res.json({ ok: true, ...result });
    } finally {
      conn.release();
    }
  } catch (error) {
    next(error);
  }
};

export const listProgramCompanyEventsForCoordinator = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.query.agencyId);
    const organizationId = parsePositiveInt(req.query.organizationId);
    if (!agencyId || !organizationId) {
      return res.status(400).json({ error: { message: 'agencyId and organizationId are required' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    const staffLike = await userCanManageCompanyEventsAsync(req, agencyId);
    const coord = await getSkillBuilderCoordinatorAccess(req.user?.id);
    if (!staffLike && !coord) {
      return res.status(403).json({ error: { message: 'Program coordinator or agency staff access required' } });
    }
    // Admin/staff/support tooling should be able to view program events even if the
    // tenant-level Skill Builders flag is off (setup/troubleshooting use case).
    // Coordinators still require the feature to be enabled.
    if (!staffLike) {
      const sbGate = await assertSkillBuildersSchoolProgramForRequest(req, agencyId);
      if (!sbGate.ok) return res.status(sbGate.status).json({ error: { message: sbGate.message } });
    }
    const aff = await validateAffiliatedOrganizationForEvent(agencyId, organizationId);
    if (aff.error) return res.status(400).json({ error: { message: aff.error } });

    // Program hub "Events": rows scoped to this program org, plus any company_events
    // referenced by school skills_groups with this program (covers legacy / inconsistent organization_id).
    const [rows] = await pool.execute(
      `SELECT ce.*, sg.id AS skills_group_id, sg.start_date AS skills_group_start_date, sg.end_date AS skills_group_end_date
       FROM (
         SELECT merged.*
         FROM (
           SELECT ce.*
           FROM company_events ce
           WHERE ce.agency_id = ?
             AND ce.organization_id = ?
           UNION
           SELECT ce2.*
           FROM company_events ce2
           INNER JOIN skills_groups sg2
             ON sg2.company_event_id = ce2.id
             AND sg2.agency_id = ce2.agency_id
           WHERE ce2.agency_id = ?
             AND sg2.skill_builders_program_organization_id = ?
         ) AS merged
       ) AS ce
       LEFT JOIN (
         SELECT sg.*
         FROM skills_groups sg
         INNER JOIN (
           SELECT company_event_id, MIN(id) AS pick_id
           FROM skills_groups
           WHERE agency_id = ?
           GROUP BY company_event_id
         ) pick ON pick.pick_id = sg.id
       ) sg ON sg.company_event_id = ce.id AND sg.agency_id = ce.agency_id
       ORDER BY ce.starts_at DESC, ce.id DESC
       LIMIT 200`,
      [agencyId, organizationId, agencyId, organizationId, agencyId]
    );
    const sgIds = [...new Set((rows || []).map((r) => r.skills_group_id).filter((id) => id != null))];
    /** @type {Map<number, { weekday: string, startTime: string, endTime: string }[]>} */
    const meetingsBySkillsGroupId = new Map();
    if (sgIds.length) {
      const ph = sgIds.map(() => '?').join(',');
      const [mrows] = await pool.execute(
        `SELECT skills_group_id, weekday, start_time, end_time
         FROM skills_group_meetings
         WHERE skills_group_id IN (${ph})
         ORDER BY FIELD(weekday,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'), start_time`,
        sgIds
      );
      for (const m of mrows || []) {
        const sgid = Number(m.skills_group_id);
        if (!meetingsBySkillsGroupId.has(sgid)) meetingsBySkillsGroupId.set(sgid, []);
        meetingsBySkillsGroupId.get(sgid).push({
          weekday: m.weekday,
          startTime: String(m.start_time || '').slice(0, 8),
          endTime: String(m.end_time || '').slice(0, 8)
        });
      }
    }
    const eventIds = [...new Set((rows || []).map((r) => Number(r.id)).filter((id) => Number.isFinite(id) && id > 0))];
    const countsByEventId = new Map();
    if (eventIds.length) {
      try {
        const ph = eventIds.map(() => '?').join(',');
        const [crow] = await pool.execute(
          `SELECT company_event_id,
                  SUM(CASE WHEN (COALESCE(intake_outcome, '') <> 'denied')
                    AND (
                      NOT (
                        COALESCE(intake_outcome, '') = 'accepted'
                        OR (COALESCE(intake_complete, 0) = 1 AND COALESCE(intake_outcome, '') = '')
                      )
                      OR (
                        (
                          COALESCE(intake_outcome, '') = 'accepted'
                          OR (COALESCE(intake_complete, 0) = 1 AND COALESCE(intake_outcome, '') = '')
                        )
                        AND COALESCE(treatment_plan_complete, 0) = 0
                      )
                    ) THEN 1 ELSE 0 END) AS registrants_count,
                  SUM(CASE WHEN (
                      COALESCE(intake_outcome, '') = 'accepted'
                      OR (COALESCE(intake_complete, 0) = 1 AND COALESCE(intake_outcome, '') = '')
                    )
                    AND (COALESCE(intake_outcome, '') <> 'denied') THEN 1 ELSE 0 END) AS participants_count
           FROM company_event_clients
           WHERE agency_id = ? AND company_event_id IN (${ph})
           GROUP BY company_event_id`,
          [agencyId, ...eventIds]
        );
        for (const c of crow || []) {
          countsByEventId.set(Number(c.company_event_id), {
            registrants: Number(c.registrants_count || 0),
            participants: Number(c.participants_count || 0)
          });
        }
      } catch {
        // Older DBs without workflow columns can still render the portal cards without counts.
      }
    }
    const events = (rows || []).map((row) => {
      const base = mapEventRow(row, req);
      const sgid = row.skills_group_id != null ? Number(row.skills_group_id) : null;
      const counts = countsByEventId.get(Number(row.id)) || { registrants: 0, participants: 0 };
      return {
        ...base,
        skillsGroupStartDate: row.skills_group_start_date || null,
        skillsGroupEndDate: row.skills_group_end_date || null,
        meetings: sgid && meetingsBySkillsGroupId.has(sgid) ? meetingsBySkillsGroupId.get(sgid) : [],
        registrantsCount: counts.registrants,
        participantsCount: counts.participants
      };
    });
    res.json({ ok: true, events });
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventsForAgency = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    if (!agencyId) return res.status(400).json({ error: { message: 'Invalid agency id' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    const managesAgency = await userCanManageCompanyEventsAsync(req);
    const coordinatesEvents = !managesAgency && await isEventCoordinator({ userId: req.user?.id, agencyId });
    if (!managesAgency && !coordinatesEvents) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }
    const communicationsOnly = String(req.query?.communicationsOnly || '') === '1';
    const pollLinkOptions = String(req.query?.pollLinkOptions || '') === '1';
    if (communicationsOnly || pollLinkOptions) assertConversaTeamManager(req.user);
    const [rows] = await pool.execute(
      `SELECT *
       FROM company_events
       WHERE agency_id = ?
         ${managesAgency ? '' : 'AND id IN (SELECT company_event_id FROM company_event_coordinators WHERE user_id = ?)'}
         ${req.query?.paymentStatus === 'outstanding' ? "AND JSON_EXTRACT(operations_json, '$.requiresPayment') = TRUE AND COALESCE(JSON_EXTRACT(operations_json, '$.paymentPaid'), FALSE) = FALSE" : ''}
       ORDER BY starts_at DESC, id DESC`,
      managesAgency ? [agencyId] : [agencyId, req.user.id]
    );
    if (pollLinkOptions) return res.json((rows || []).filter(isStaffPollLinkedEvent).map(row => ({
      id: Number(row.id), title: row.title, startsAt: row.starts_at, isActive: !!row.is_active
    })));
    const events = (rows || [])
      .filter((row) => communicationsOnly ? isConversaTeamCommunication(row) : !['direct_notice', 'team_poll'].includes(String(row.event_type || '').toLowerCase()))
      .map((row) => ({ ...mapEventRow(row, req), canAssignCoordinators: userCanManageCompanyEvents(req) })).filter((event) => req.query?.paymentStatus !== 'outstanding' || event.paymentOutstanding);
    const orgIds = [...new Set(events.map((e) => e.organizationId).filter((id) => Number(id) > 0))];
    const slugByOrgId = new Map();
    if (orgIds.length) {
      const ph = orgIds.map(() => '?').join(',');
      const [orgRows] = await pool.execute(`SELECT id, slug FROM agencies WHERE id IN (${ph})`, orgIds);
      for (const r of orgRows || []) {
        const sid = Number(r.id);
        const slug = String(r.slug || '').trim().toLowerCase();
        if (sid && slug) slugByOrgId.set(sid, slug);
      }
    }
    const eventsWithProgramSlug = events.map((ev) => ({
      ...ev,
      programOrganizationSlug: ev.organizationId ? slugByOrgId.get(Number(ev.organizationId)) || null : null
    }));
    const eventIds = eventsWithProgramSlug.map((event) => event.id);
    const audienceMap = await fetchAudienceMap(eventIds);
    const summaries = new Map();
    const deliveries = new Map();
    for (const eventId of eventIds) {
      summaries.set(eventId, await listEventResponseSummary(eventId));
      deliveries.set(eventId, await getEventDeliverySummary(eventId));
    }
    const countsByEventId = await loadCompanyEventDirectoryCounts(agencyId, eventIds);
    const staffByEventId = await loadCompanyEventDirectoryStaff(agencyId, eventIds);
    const withAudience = eventsWithProgramSlug.map((event) => {
      const counts = countsByEventId.get(Number(event.id)) || {
        registrantsCount: 0,
        participantsCount: 0,
        staffAssignedCount: 0
      };
      const staffAssigned = staffByEventId.get(Number(event.id)) || [];
      return {
        ...event,
        audience: audienceMap.get(event.id) || { all: true, userIds: [], groupIds: [], roleKeys: [] },
        responseSummary: summaries.get(event.id) || [],
        deliverySummary: deliveries.get(event.id) || { inAppSent: 0, inAppFailed: 0, smsSent: 0, smsFailed: 0, smsSkipped: 0 },
        registrantsCount: counts.registrantsCount,
        participantsCount: counts.participantsCount,
        staffAssignedCount: counts.staffAssignedCount,
        staffAssigned
      };
    });
    res.json(withAudience);
  } catch (error) {
    next(error);
  }
};

/** GET /api/agencies/:id/company-events/directory/roster.pdf */
export const exportCompanyEventsDirectoryRosterPdf = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    if (!agencyId) return res.status(400).json({ error: { message: 'Invalid agency id' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }

    const agency = await Agency.findById(agencyId);
    const agencyName = String(agency?.name || agency?.official_name || 'Agency').trim();
    const events = await loadCompanyEventDirectoryRosterExport(agencyId);
    const pdfBytes = await generateCompanyEventDirectoryRosterPdf({ agencyName, events });
    const stamp = new Date().toISOString().slice(0, 10);
    const safeName = agencyName.replace(/[^\w.-]+/g, '_').slice(0, 48) || 'agency';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="programs-events-roster-${safeName}-${stamp}.pdf"`);
    res.send(Buffer.from(pdfBytes));
  } catch (error) {
    next(error);
  }
};

export const listInternalRegistrationPromosForAgency = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    if (!agencyId) return res.status(400).json({ error: { message: 'Invalid agency id' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!userCanSeeInternalRegistrationPromos(req)) {
      return res.status(403).json({ error: { message: 'Role not eligible for registration promos' } });
    }
    const featureFlags = await loadAgencyFeatureFlags(agencyId);
    if (featureFlags.platformSharedMarketingEnabled === false) {
      return res.json({ ok: true, items: [] });
    }
    if (featureFlags.platformPublicRegistrationEnabled === false) {
      return res.json({ ok: true, items: [] });
    }

    const items = await fetchRegistrationCatalogItems(agencyId);
    const nowMs = Date.now();
    const promos = (items || [])
      .filter((row) => String(row?.kind || '').toLowerCase() === 'company_event')
      .filter((row) => String(row?.linkedIntakePublicKey || '').trim().length > 0)
      .filter((row) => {
        const startsAtMs = row?.startsAt ? new Date(row.startsAt).getTime() : NaN;
        return !Number.isFinite(startsAtMs) || startsAtMs >= nowMs - 24 * 60 * 60 * 1000;
      })
      .slice(0, 20)
      .map((row) => ({
        kind: 'company_event',
        id: Number(row.id),
        title: String(row.title || '').trim() || `Event ${row.id}`,
        startsAt: row.startsAt || null,
        endsAt: row.endsAt || null,
        intakeTitle: row.linkedIntakeTitle ? String(row.linkedIntakeTitle).trim() || null : null,
        intakePublicKey: String(row.linkedIntakePublicKey || '').trim(),
        intakeFormType: row.linkedIntakeFormType ? String(row.linkedIntakeFormType).trim().toLowerCase() || null : null
      }));

    res.json({ ok: true, items: promos });
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventAudienceOptions = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    if (!agencyId) return res.status(400).json({ error: { message: 'Invalid agency id' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    const scopedCoordinator = parsePositiveInt(req.query?.eventId) && await isEventCoordinator({ userId: req.user?.id, agencyId, eventId: parsePositiveInt(req.query.eventId) });
    if (!(await userCanManageCompanyEventsAsync(req, agencyId)) && !scopedCoordinator) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }

    if (String(req.query?.communicationsOnly || '') === '1') {
      await assertEventCommunicationManager(req);
      const members = await listActiveTeamMembers(agencyId);
      const agency = await Agency.findById(agencyId);
      const settings = await getCompanyEventSmsSettingsForAgency(agencyId, { purpose: 'polling' });
      const users = [];
      for (let offset = 0; offset < members.length; offset += 6) {
        users.push(...await Promise.all(members.slice(offset, offset + 6).map(async member => {
          const pollingSms = await teamSmsEligibility(member, { agencyId, from: settings.enabled ? settings.fromNumber : null });
          const emailTo = pollEmailFallbackRecipient(member, agency, pollingSms);
          return {
          id: Number(member.id), name: `${member.first_name || ''} ${member.last_name || ''}`.trim() || member.email,
          role: member.role,
          pollingSms, pollingEmail: { eligible: !!emailTo, label: emailTo ? 'Work email voting invitation' : null }
        }; })));
      }
      return res.json({ users, groups: [], roles: [], smsSender: pollSenderStatus(settings) });
    }
    const agencyMeta = await getAgencySummaryById(agencyId);
    const requestedAgencyIds = String(req.query?.agencyIds || '').split(',').filter(Boolean).map(Number);
    if (requestedAgencyIds.some(id => !Number.isSafeInteger(id) || id <= 0)) return res.status(400).json({ error: { message: 'Choose valid invited agencies' } });
    const scope = await assertEventAgencyScope({ actor: req.user, agencyId, invitedAgencyIds: requestedAgencyIds });
    const agencies = await listEventManagedAgencies(req.user);
    let users = [];
    if (String(agencyMeta?.club_kind || '').toLowerCase() === 'book_club') {
      const tenant = await getTenantForBookClub(agencyId);
      users = await listTenantEligibleBookClubUsers(tenant?.id);
    } else users = await listCompanyEventStaff(scope);
    const [groups] = await pool.execute(
      `SELECT g.id, g.name, g.agency_id, a.name AS agency_name, g.end_date
       FROM skills_groups g JOIN agencies a ON a.id = g.agency_id
       WHERE g.agency_id IN (${scope.map(() => '?').join(',')}) AND COALESCE(g.is_active, 1) = 1
         AND (g.end_date IS NULL OR g.end_date >= CURRENT_DATE())
       ORDER BY g.name ASC`, scope
    );
    const membersByGroup = new Map();
    if (groups.length) {
      const eligibleUsers = new Set(users.map(user => Number(user.id)));
      const [members] = await pool.execute(`SELECT skills_group_id, provider_user_id FROM skills_group_providers
        WHERE skills_group_id IN (${groups.map(() => '?').join(',')})`, groups.map(group => Number(group.id)));
      for (const member of members) {
        if (!eligibleUsers.has(Number(member.provider_user_id))) continue;
        const id = Number(member.skills_group_id), selected = membersByGroup.get(id) || [];
        if (!selected.includes(Number(member.provider_user_id))) selected.push(Number(member.provider_user_id));
        membersByGroup.set(id, selected);
      }
    }
    const settings = await getCompanyEventSmsSettingsForAgency(agencyId);
    const senderStatus = pollSenderStatus(settings);
    const formatUser = user => ({
      id: Number(user.id), name: user.name || `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.email,
      firstName: user.firstName || user.first_name || '', lastName: user.lastName || user.last_name || '',
      email: user.email || null, role: user.role || null,
      agencyIds: user.agencyIds || [agencyId], agencyNames: user.agencyNames || [agencyMeta?.name || '']
    });

    res.json({
      users: users.map(formatUser),
      coordinatorUsers: users.filter(user => !user.agencyIds || user.agencyIds.includes(agencyId)).map(formatUser),
      agencies,
      smsReadiness: { ...senderStatus, message: senderStatus.ready ? `SMS ready · ${settings.fromNumber}` : senderStatus.label, campaignNumber: settings.campaignNumber || null },
      groups: (groups || []).map(group => ({ id: Number(group.id), name: String(group.name || '').trim(), agencyId: Number(group.agency_id), agencyName: group.agency_name || null,
        userIds: membersByGroup.get(Number(group.id)) || [], memberCount: (membersByGroup.get(Number(group.id)) || []).length })),
      roles: Object.keys(ROLE_AUDIENCE_CODES)
        .filter((key) => {
          if (!BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key)) return true;
          return String(agencyMeta?.club_kind || '').toLowerCase() === 'book_club';
        })
        .map((key) => ({
        key,
        label: ROLE_AUDIENCE_LABELS[key] || key
      }))
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Insert company_events + audience. `parsed` must be a successful parseEventPayload result (no .error).
 * @returns {Promise<{ error: string } | { event: object, eventId: number }>}
 */
async function validateTeamAudience(agencyId, parsed, linked = null) {
  if (!['team_poll', 'direct_notice'].includes(parsed.eventType)) return;
  if (linked) return;
  const { userIds = [], groupIds = [], roleKeys = [] } = parsed.audience;
  if (!userIds.length && !groupIds.length && !roleKeys.length) throw Object.assign(new Error('Select at least one active team member.'), { status: 400 });
  const eligible = new Set((await listActiveTeamMembers(agencyId)).map(user => Number(user.id)));
  if (userIds.some(id => !eligible.has(Number(id)))) throw Object.assign(new Error('The audience includes inactive, school, or non-team accounts. Refresh the team member list.'), { status: 400 });
}

function isStaffPollLinkedEvent(row) {
  return row && !['team_poll', 'direct_notice', 'skills_group'].includes(row.event_type)
    && !isSchoolPortalEventType(row.event_type) && !isServiceProgramEventType(row.event_type);
}

async function validatePollEventLink(agencyId, parsed, eventId = null, actor = null) {
  return validateLinkedCompanyEventPoll({ agencyId, parsed, eventId, actor });
}

function staffEventDetails(row) {
  return { id: Number(row.id), agencyId: Number(row.agency_id), title: row.title, description: row.description || '',
    startsAt: row.starts_at, endsAt: row.ends_at, timezone: row.timezone || 'UTC',
    staffPageUrl: row.staff_link_token ? mapEventOperations(row).staffPageUrl : null,
    locationName: row.event_location_name || '', locationAddress: row.event_location_address || row.public_location_address || '' };
}

async function visibleLinkedStaffEvent(row, userId) {
  if (!isStaffPollLinkedEvent(row) || !Number(row.is_active) || ['canceled', 'cancelled'].includes(row.school_event_status)) return null;
  if (!(await listCompanyEventStaff(companyEventAgencyIds(row))).some(user => Number(user.id) === Number(userId) && ['ACTIVE','ACTIVE_EMPLOYEE'].includes(String(user.status || '').toUpperCase()) && !['school_staff','client_guardian','client'].includes(user.role))) return null;
  if (!(await resolveCompanyEventAudienceUserIds({ event: row })).includes(Number(userId))) return null;
  return staffEventDetails(row);
}

async function createCompanyEventCore(req, agencyId, userId, parsed) {
  if(parsed.eventType==='childcare')return {error:'Create childcare in the Childcare scheduler so employee authorization, attendance and pay stay linked.',httpStatus:409};
  assertConversaTeamManager(req.user, parsed);
  const linked = await validatePollEventLink(agencyId, parsed, null, req.user);
  await validateTeamAudience(agencyId, parsed, linked);
  const operations = await validateEventOperations({ body: { ...(req.body || {}), ...(linked ? { invitedAgencyIds: [] } : {}) }, existing: { event_type: parsed.eventType, organization_id: parsed.organizationId }, actorUserId: userId, agencyId, canAssignCoordinators: userCanManageCompanyEvents(req) });
  if (linked) operations.invitedAgencyIds = linked.invitedAgencyIds;
  if (isStaffPollLinkedEvent({ event_type: parsed.eventType }) && !parsed.audience.roleKeys.some(key => BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key))) await validateCompanyEventAudience({ event: { agencyId, ...operations }, audience: parsed.audience, mandatoryUserIds: operations.mandatoryUserIds });
  let organizationIdForRow = null;
  if (parsed.organizationId) {
    const v = await validateAffiliatedOrganizationForEvent(agencyId, parsed.organizationId);
    if (v.error) return { error: v.error };
    organizationIdForRow = v.organizationId;
  }

  parsed.eventLocationAddress = await resolveEventVenueAddress({ ...parsed, organizationId: organizationIdForRow });

  let createKioskPinHash = null;
  if (parsed.kioskPinOutcome?.mode === 'set') {
    const uq = await assertKioskEventPinUnique(pool, {
      agencyId,
      eventId: 0,
      pinHash: parsed.kioskPinOutcome.hash
    });
    if (uq.error) return { error: uq.error, httpStatus: 409 };
    createKioskPinHash = parsed.kioskPinOutcome.hash;
  }

  const createGeo = await resolvePublicListingGeocode({
    inPersonPublic: parsed.inPersonPublic,
    publicLocationAddress: parsed.publicLocationAddress
  });

  const [insertResult] = await pool.execute(
    `INSERT INTO company_events
     (agency_id, organization_id, created_by_user_id, updated_by_user_id, title, description, event_type, splash_content, public_hero_image_url, public_hero_focal_point, public_listing_details, in_person_public, public_location_address, public_location_lat, public_location_lng, public_age_min, public_age_max, public_session_label, public_session_date_range, public_session_time, starts_at, ends_at, timezone, recurrence_json, is_active, rsvp_mode, voting_config_json, reminder_config_json, voting_closed_at, sms_code, skill_builder_direct_hours, registration_eligible, registration_audience, medicaid_eligible, cash_eligible, program_cost_billing_mode, program_cost_dollars, per_session_cost_dollars, client_check_in_display_time, client_check_out_display_time, employee_report_time, employee_departure_time, virtual_sessions_enabled, kiosk_event_pin_hash, snacks_available, snack_options_json, meals_available, meal_options_json, guest_policy, potluck_enabled, organizer_providing_json, event_image_url, event_image_urls_json, rsvp_deadline, event_location_name, event_location_address, event_location_phone, family_provision_note, registration_form_url, sms_draft_json, staffing_config_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      agencyId,
      organizationIdForRow,
      userId,
      userId,
      parsed.title,
      parsed.description || null,
      parsed.eventType || null,
      parsed.splashContent || null,
      parsed.publicHeroImageUrl,
      parsed.publicHeroFocalPoint || null,
      parsed.publicListingDetails,
      parsed.inPersonPublic ? 1 : 0,
      parsed.publicLocationAddress,
      createGeo.lat != null ? createGeo.lat : null,
      createGeo.lng != null ? createGeo.lng : null,
      parsed.publicAgeMin != null ? parsed.publicAgeMin : null,
      parsed.publicAgeMax != null ? parsed.publicAgeMax : null,
      parsed.publicSessionLabel,
      parsed.publicSessionDateRange,
      parsed.publicSessionTime,
      parsed.startsAt,
      parsed.endsAt,
      parsed.timezone,
      JSON.stringify(parsed.recurrence),
      parsed.isActive ? 1 : 0,
      parsed.rsvpMode || 'none',
      JSON.stringify(parsed.votingConfig),
      JSON.stringify(parsed.reminderConfig),
      parsed.votingClosedAt || null,
      parsed.smsCode,
      parsed.skillBuilderDirectHours,
      parsed.registrationEligible ? 1 : 0,
      parsed.registrationAudience,
      parsed.medicaidEligible ? 1 : 0,
      parsed.cashEligible ? 1 : 0,
      parsed.programCostBillingMode || 'total',
      parsed.programCostDollars,
      parsed.perSessionCostDollars,
      parsed.clientCheckInDisplayTime,
      parsed.clientCheckOutDisplayTime,
      parsed.employeeReportTime,
      parsed.employeeDepartureTime,
      parsed.virtualSessionsEnabled ? 1 : 0,
      createKioskPinHash,
      parsed.snacksAvailable ? 1 : 0,
      parsed.snackOptions?.length ? JSON.stringify(parsed.snackOptions) : null,
      parsed.mealsAvailable ? 1 : 0,
      parsed.mealOptions?.length ? JSON.stringify(parsed.mealOptions) : null,
      parsed.guestPolicy || 'staff_only',
      parsed.potluckEnabled ? 1 : 0,
      parsed.organizerProviding?.length ? JSON.stringify(parsed.organizerProviding) : null,
      parsed.eventImageUrl || null,
      parsed.eventImageUrls?.length ? JSON.stringify(parsed.eventImageUrls) : null,
      parsed.rsvpDeadline || null,
      parsed.eventLocationName || null,
      parsed.eventLocationAddress || null,
      parsed.eventLocationPhone || null,
      parsed.familyProvisionNote || null,
      parsed.registrationFormUrl || null,
      parsed.smsDraft ? JSON.stringify(parsed.smsDraft) : null,
      parsed.staffingConfig ? JSON.stringify(parsed.staffingConfig) : null
    ]
  );
  if (parsed.kioskPinOutcome?.mode === 'set' && parsed.kioskPinOutcome.code) {
    try {
      await pool.execute(
        'UPDATE company_events SET kiosk_event_pin_code = ? WHERE id = ? AND agency_id = ?',
        [parsed.kioskPinOutcome.code, insertResult.insertId, agencyId]
      );
    } catch (e) {
      if (!(e?.code === 'ER_BAD_FIELD_ERROR' && String(e?.sqlMessage || '').includes('kiosk_event_pin_code'))) throw e;
    }
  }
  const eventId = Number(insertResult.insertId);
  await saveEventOperations({ eventId, agencyId, actorUserId: userId, operations });
  await setEventAudience(eventId, parsed.audience);
  if (parsed.isActive) await syncCompanyEventConversation({ eventId });

  const row = await loadEventByIdForAgency(eventId, agencyId);
  if (row && isCompanyGathering(row)) await ensureCompanyEventPage(row, await Agency.findById(agencyId));
  const event = mapEventRow(row || {}, req);
  return { event, eventId };
}

export const createCompanyEvent = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const userId = parsePositiveInt(req.user?.id);
    if (!agencyId || !userId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await canManageAgencyCompanyEvent(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Admin, staff, or program coordinator access required' } });
    }
    const parsed = parseEventPayload(req.body || {});
    if (parsed.error) return res.status(400).json({ error: { message: parsed.error } });

    const result = await createCompanyEventCore(req, agencyId, userId, parsed);
    if (result.error) {
      return res.status(result.httpStatus || 400).json({ error: { message: result.error } });
    }
    const audience = await getAudienceForEvent(result.eventId);
    res.status(201).json({ ...result.event, audience, responseSummary: [] });
  } catch (error) {
    next(error);
  }
};

/**
 * Program hub: create a company event scoped to an affiliated program org (not from school skills_groups).
 * Program coordinators may use this; integrated Skill Builders school events stay on the school/backfill flow.
 */
export async function reviewProgramRetirement(req,res,next) {
  try {
    const agencyId=parsePositiveInt(req.query.agencyId);
    if (!agencyId || !['staff','admin','super_admin','support'].includes(req.user?.role) ||
        !(await userHasAgencyAccess(req,agencyId))) return res.sendStatus(403);
    const {retireLegacyPrograms}=await import('../services/programRetirement.service.js');
    const db=await pool.getConnection();
    try {
      const report=await retireLegacyPrograms(db,agencyId);
      res.set('Cache-Control','private, no-store').json({conflicts:report.conflicts});
    } finally { db.release(); }
  } catch (error) { next(error); }
}

export const postProgramCompanyEventForCoordinator = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.body?.agencyId ?? req.query?.agencyId);
    const organizationId = parsePositiveInt(req.body?.organizationId ?? req.query?.organizationId);
    if (!agencyId || !organizationId) {
      return res.status(400).json({ error: { message: 'agencyId and organizationId are required' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await canManageAgencyCompanyEvent(req, agencyId))) {
      return res.status(403).json({
        error: { message: 'Program coordinator or admin/staff access required' }
      });
    }
    // canManageAgencyCompanyEvent already enforces the Skill Builders feature gate
    // for coordinators. For staff-like roles, allow creating program-scoped events
    // even when SB is disabled (setup/troubleshooting).
    const staffLike = await userCanManageCompanyEventsAsync(req, agencyId);
    if (!staffLike) {
      const sbGate = await assertSkillBuildersSchoolProgramForRequest(req, agencyId);
      if (!sbGate.ok) return res.status(sbGate.status).json({ error: { message: sbGate.message } });
    }

    const aff = await validateAffiliatedOrganizationForEvent(agencyId, organizationId);
    if (aff.error) return res.status(400).json({ error: { message: aff.error } });

    let timezone = String(req.body?.timezone || '').trim();
    if (!timezone) {
      try {
        timezone = await ProviderAvailabilityService.resolveAgencyTimeZone({ agencyId });
      } catch {
        timezone = '';
      }
    }
    if (!timezone) timezone = 'America/New_York';

    const mergedBody = {
      title: req.body?.title,
      description: req.body?.description,
      startsAt: req.body?.startsAt ?? req.body?.starts_at,
      endsAt: req.body?.endsAt ?? req.body?.ends_at,
      timezone,
      organizationId: aff.organizationId,
      eventType: 'company_event',
      recurrence: { frequency: 'none' },
      rsvpMode: 'none',
      audience: {}
    };
    const parsed = parseEventPayload(mergedBody);
    if (parsed.error) return res.status(400).json({ error: { message: parsed.error } });
    if (String(parsed.eventType || '').toLowerCase() === 'skills_group') {
      return res.status(400).json({
        error: {
          message:
            'School-integrated Skill Builders events must be created from school groups or the “Create events from school groups” action on the Skill Builders program.'
        }
      });
    }

    const userId = parsePositiveInt(req.user?.id);
    const result = await createCompanyEventCore(req, agencyId, userId, parsed);
    if (result.error) {
      return res.status(result.httpStatus || 400).json({ error: { message: result.error } });
    }
    const audience = await getAudienceForEvent(result.eventId);
    res.status(201).json({ ...result.event, audience, responseSummary: [] });
  } catch (error) {
    next(error);
  }
};

export async function fetchCompanyEventDetailForEdit(req, agencyId, eventId) {
  const row = await loadEventByIdForAgency(eventId, agencyId);
  if (!row) return null;
  const event = mapEventRow(row, req);
  const audience = await getAudienceForEvent(eventId);
  const responseSummary = await listEventResponseSummary(eventId);
  return { ...event, audience, responseSummary };
}

/**
 * Persist company event update (shared by agency admin route and Skill Builders event portal).
 * Caller must enforce authorization.
 */
export async function persistCompanyEventUpdate(req, agencyId, eventId, body) {
  const userId = parsePositiveInt(req.user?.id);
  if (!agencyId || !eventId || !userId) {
    return { error: { status: 400, message: 'Invalid request' } };
  }

  const existing = await loadEventByIdForAgency(eventId, agencyId);
  if (!existing) return { error: { status: 404, message: 'Company event not found' } };
  if(existing.event_type==='childcare'||body?.eventType==='childcare')return {error:{status:409,message:'Edit this shift in Childcare to preserve its attendance, assignments and pay.'}};
  if (Number(readEventOperations(existing).outreachTripId)) return { error: { status: 409, message: 'Edit this linked Outreach Event from its trip in Outreach Hub so the route, calendar and assignments stay together.' } };

  await assertEventCommunicationManager(req, existing, body || {});
  const existingVote = parseJsonMaybe(existing.voting_config_json) || {};
  // Older editors do not expose these fields; retain the organizer's choices.
  if (body?.votingConfig) {
    body = { ...body, votingConfig: { ...body.votingConfig } };
    for (const key of ['resultsVisibility', 'linkedEventId', 'closesAt']) {
      if (body.votingConfig[key] === undefined && existingVote[key] !== undefined) body.votingConfig[key] = existingVote[key];
    }
  }
  const incomingVote = body?.votingConfig;
  if (existingVote.deliveryMode && incomingVote && incomingVote.deliveryMode === undefined && !!incomingVote.viaSms === pollUsesSms(existingVote)) {
    body = { ...body, votingConfig: { ...incomingVote, deliveryMode: existingVote.deliveryMode } };
  }
  // Older editors omit venue fields; retain the saved venue when those fields are absent.
  const venueBody = { ...body, registrationAudience:body?.registrationAudience ?? body?.registration_audience ?? existing.registration_audience, dateToBeDecided: body?.dateToBeDecided ?? readEventOperations(existing).dateToBeDecided };
  for (const [camel, snake] of [['eventLocationName', 'event_location_name'], ['eventLocationAddress', 'event_location_address']]) {
    if (venueBody[camel] === undefined && venueBody[snake] === undefined) venueBody[camel] = existing[snake] || (camel === 'eventLocationAddress' ? existing.public_location_address : null);
  }
  const parsed = parseEventPayload(venueBody);
  if (parsed.error) return { error: { status: 400, message: parsed.error } };
  // Keep replies to already-sent invitations valid when an editor omits the
  // old code. New invitations always display the short event topic number.
  if (!parsed.smsCode) parsed.smsCode = existing.sms_code || null;
  const linked = await validatePollEventLink(agencyId, parsed, eventId, req.user);
  await validateTeamAudience(agencyId, parsed, linked);
  const operations = await validateEventOperations({ body: { ...(body || {}), ...(linked ? { invitedAgencyIds: [] } : {}) }, existing, actorUserId: userId, agencyId, canAssignCoordinators: userCanManageCompanyEvents(req) });
  if (linked) operations.invitedAgencyIds = linked.invitedAgencyIds;
  if (isStaffPollLinkedEvent({ event_type: parsed.eventType }) && !parsed.audience.roleKeys.some(key => BOOK_CLUB_EVENT_AUDIENCE_KEYS.includes(key))) await validateCompanyEventAudience({ event: { agencyId, ...operations }, audience: parsed.audience, mandatoryUserIds: operations.mandatoryUserIds });
  const delegatedCoordinator = !userCanManageCompanyEvents(req) && await isEventCoordinator({ userId, agencyId, eventId });
  if (delegatedCoordinator && Number(parsed.skillBuilderDirectHours || 0) !== Number(existing.skill_builder_direct_hours || 0)) {
    return { error: { status: 403, message: 'Event coordinator access does not grant permission to change payroll hours' } };
  }
  if (isServiceProgramEventType(parsed.eventType)) {
    parsed.rsvpMode = 'none';
    parsed.registrationEligible = true;
  }

  let organizationIdForRow = null;
  if (String(existing.event_type || '').startsWith('school_')) {
    if (Number(parsed.organizationId || 0) !== Number(existing.organization_id || 0) || parsed.eventType !== existing.event_type) {
      return { error: { status: 400, message: 'Use the school event editor to change the school or event category' } };
    }
    organizationIdForRow = existing.organization_id;
  } else if (parsed.organizationId) {
    const v = await validateAffiliatedOrganizationForEvent(agencyId, parsed.organizationId);
    if (v.error) return { error: { status: 400, message: v.error } };
    organizationIdForRow = v.organizationId;
  }

  parsed.eventLocationAddress = await resolveEventVenueAddress({ ...parsed, organizationId: organizationIdForRow });

  let nextKioskPinHash = existing.kiosk_event_pin_hash != null ? String(existing.kiosk_event_pin_hash) : null;
  if (parsed.kioskPinOutcome?.mode === 'clear') {
    nextKioskPinHash = null;
  } else if (parsed.kioskPinOutcome?.mode === 'set') {
    const uq = await assertKioskEventPinUnique(pool, {
      agencyId,
      eventId,
      pinHash: parsed.kioskPinOutcome.hash
    });
    if (uq.error) return { error: { status: 409, message: uq.error } };
    nextKioskPinHash = parsed.kioskPinOutcome.hash;
  }

  const geo = await resolvePublicListingGeocode({
    inPersonPublic: parsed.inPersonPublic,
    publicLocationAddress: parsed.publicLocationAddress,
    prevAddress: existing.public_location_address,
    prevLat: existing.public_location_lat,
    prevLng: existing.public_location_lng
  });

  await pool.execute(
    `UPDATE company_events
     SET updated_by_user_id = ?, organization_id = ?, title = ?, description = ?, event_type = ?, splash_content = ?, public_hero_image_url = ?, public_hero_focal_point = ?, public_listing_details = ?, in_person_public = ?, public_location_address = ?, public_location_lat = ?, public_location_lng = ?, public_age_min = ?, public_age_max = ?, public_session_label = ?, public_session_date_range = ?, public_session_time = ?, starts_at = ?, ends_at = ?, timezone = ?, recurrence_json = ?, is_active = ?, rsvp_mode = ?, voting_config_json = ?, reminder_config_json = ?, voting_closed_at = ?, sms_code = ?, skill_builder_direct_hours = ?, registration_eligible = ?, registration_audience = ?, public_registration_status = ?, public_registration_status_label = ?, medicaid_eligible = ?, cash_eligible = ?, program_cost_billing_mode = ?, program_cost_dollars = ?, per_session_cost_dollars = ?, client_check_in_display_time = ?, client_check_out_display_time = ?, employee_report_time = ?, employee_departure_time = ?, virtual_sessions_enabled = ?, kiosk_event_pin_hash = ?, snacks_available = ?, snack_options_json = ?, meals_available = ?, meal_options_json = ?, guest_policy = ?, potluck_enabled = ?, organizer_providing_json = ?, event_image_url = ?, event_image_urls_json = ?, rsvp_deadline = ?, event_location_name = ?, event_location_address = ?, event_location_phone = ?, family_provision_note = ?, registration_form_url = ?, sms_draft_json = ?, staffing_config_json = ?
     WHERE id = ? AND agency_id = ?`,
    [
      userId,
      organizationIdForRow,
      parsed.title,
      parsed.description || null,
      parsed.eventType || null,
      parsed.splashContent || null,
      parsed.publicHeroImageUrl,
      parsed.publicHeroFocalPoint || null,
      parsed.publicListingDetails,
      parsed.inPersonPublic ? 1 : 0,
      parsed.publicLocationAddress,
      geo.lat != null ? geo.lat : null,
      geo.lng != null ? geo.lng : null,
      parsed.publicAgeMin != null ? parsed.publicAgeMin : null,
      parsed.publicAgeMax != null ? parsed.publicAgeMax : null,
      parsed.publicSessionLabel,
      parsed.publicSessionDateRange,
      parsed.publicSessionTime,
      parsed.startsAt,
      parsed.endsAt,
      parsed.timezone,
      JSON.stringify(parsed.recurrence),
      parsed.isActive ? 1 : 0,
      parsed.rsvpMode || 'none',
      JSON.stringify(parsed.votingConfig),
      JSON.stringify(parsed.reminderConfig),
      parsed.votingClosedAt || null,
      parsed.smsCode,
      parsed.skillBuilderDirectHours,
      parsed.registrationEligible ? 1 : 0,
      parsed.registrationAudience,
      parsed.publicRegistrationStatus || 'open',
      parsed.publicRegistrationStatusLabel || null,
      parsed.medicaidEligible ? 1 : 0,
      parsed.cashEligible ? 1 : 0,
      parsed.programCostBillingMode || 'total',
      parsed.programCostDollars,
      parsed.perSessionCostDollars,
      parsed.clientCheckInDisplayTime,
      parsed.clientCheckOutDisplayTime,
      parsed.employeeReportTime,
      parsed.employeeDepartureTime,
      parsed.virtualSessionsEnabled ? 1 : 0,
      nextKioskPinHash,
      parsed.snacksAvailable ? 1 : 0,
      parsed.snackOptions?.length ? JSON.stringify(parsed.snackOptions) : null,
      parsed.mealsAvailable ? 1 : 0,
      parsed.mealOptions?.length ? JSON.stringify(parsed.mealOptions) : null,
      parsed.guestPolicy || 'staff_only',
      parsed.potluckEnabled ? 1 : 0,
      parsed.organizerProviding?.length ? JSON.stringify(parsed.organizerProviding) : null,
      parsed.eventImageUrl || null,
      parsed.eventImageUrls?.length ? JSON.stringify(parsed.eventImageUrls) : null,
      parsed.rsvpDeadline || null,
      parsed.eventLocationName || null,
      parsed.eventLocationAddress || null,
      parsed.eventLocationPhone || null,
      parsed.familyProvisionNote || null,
      parsed.registrationFormUrl || null,
      parsed.smsDraft ? JSON.stringify(parsed.smsDraft) : null,
      parsed.staffingConfig ? JSON.stringify(parsed.staffingConfig) : null,
      eventId,
      agencyId
    ]
  );
  if (parsed.kioskPinOutcome?.mode === 'set' || parsed.kioskPinOutcome?.mode === 'clear') {
    try {
      await pool.execute(
        'UPDATE company_events SET kiosk_event_pin_code = ? WHERE id = ? AND agency_id = ?',
        [
          parsed.kioskPinOutcome?.mode === 'set' ? parsed.kioskPinOutcome.code : null,
          eventId,
          agencyId
        ]
      );
    } catch (e) {
      if (!(e?.code === 'ER_BAD_FIELD_ERROR' && String(e?.sqlMessage || '').includes('kiosk_event_pin_code'))) throw e;
    }
  }
  await saveEventOperations({ eventId, agencyId, actorUserId: userId, operations });
  await setEventAudience(eventId, parsed.audience);
  if (parsed.isActive) await syncCompanyEventConversation({ eventId });

  try {
    await syncIntegratedSkillsGroupAfterCompanyEventSave(pool, agencyId, eventId);
  } catch (syncErr) {
    console.error('[persistCompanyEventUpdate] Skill Builders session sync failed', {
      agencyId,
      eventId,
      message: syncErr?.message
    });
    return {
      error: {
        status: Number(syncErr?.statusCode) === 400 ? 400 : 500,
        message:
          syncErr?.message ||
          'Event was saved but Skill Builders sessions (materials / schedule) could not be rebuilt. Try saving again or contact support.'
      }
    };
  }
  try {
    if (!parsed.dateToBeDecided && String(parsed.eventType || '').toLowerCase() !== 'skills_group') {
      await materializeSessionsForEvent(pool, { companyEventId: eventId });
    }
  } catch (matErr) {
    if (matErr?.code !== 'ER_NO_SUCH_TABLE') {
      console.error('[persistCompanyEventUpdate] Program session materialization failed', {
        agencyId,
        eventId,
        message: matErr?.message
      });
    }
  }

  const row = await loadEventByIdForAgency(eventId, agencyId);
  const event = mapEventRow(row || {}, req);
  const audience = await getAudienceForEvent(eventId);
  const responseSummary = await listEventResponseSummary(eventId);
  return { ok: true, data: { ...event, audience, responseSummary } };
}

export const updateCompanyEvent = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const userId = parsePositiveInt(req.user?.id);
    if (!agencyId || !eventId || !userId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await canManageAgencyCompanyEvent(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Admin, staff, or program coordinator access required' } });
    }

    const result = await persistCompanyEventUpdate(req, agencyId, eventId, req.body);
    if (result.error) {
      return res.status(result.error.status).json({ error: { message: result.error.message } });
    }
    res.json(result.data);
  } catch (error) {
    next(error);
  }
};

export const deleteCompanyEvent = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });
    if(event.event_type==='childcare')return res.status(409).json({error:{message:'Cancel this shift in Childcare. Recorded work and payroll history are retained.'}});
    if (Number(readEventOperations(event).outreachTripId)) return res.status(409).json({ error: { message: 'Cancel this Outreach Event from its trip in Outreach Hub. School notes and trip history will be preserved.' } });
    await assertEventCommunicationManager(req, event);
    const [result] = await pool.execute(
      'DELETE FROM company_events WHERE id = ? AND agency_id = ?',
      [eventId, agencyId]
    );
    if (!result?.affectedRows) return res.status(404).json({ error: { message: 'Company event not found' } });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventResponses = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });
    await assertEventCommunicationManager(req, event);

    const [rows] = await pool.execute(
      `SELECT cer.*, u.first_name, u.last_name, u.email,
              i.registration_payload_json, i.registration_submitted_at,
              n.item_name AS claimed_item_name, n.item_category AS claimed_item_category
       FROM company_event_responses cer
       JOIN users u ON u.id = cer.user_id
       LEFT JOIN company_event_invitations i
              ON i.company_event_id = cer.company_event_id AND i.user_id = cer.user_id
       LEFT JOIN company_event_need_list_items n
              ON n.company_event_id = cer.company_event_id AND n.claimed_by_user_id = cer.user_id
       WHERE cer.company_event_id = ?
       ORDER BY cer.received_at DESC, cer.id DESC`,
      [eventId]
    );
    const reviewed=await reviewedPollResponses(eventId);
    const summary = await listEventResponseSummary(eventId);
    res.json({
      summary,
      responses: (rows || []).map((row) => ({
        ...(parseRegistrationPayload(row.registration_payload_json)),
        id:row.id, originalBody:row.response_body||'', ...Object.fromEntries(['bucketKey','excluded','reason'].map(k=>[k,reviewed.find(r=>r.id===row.id)?.[k]])),
        userId: Number(row.user_id),
        name: `${String(row.first_name || '').trim()} ${String(row.last_name || '').trim()}`.trim() || row.email,
        responseKey: row.response_key,
        responseLabel: row.response_label || row.response_key,
        source: row.source,
        receivedAt: row.received_at,
        registrationSubmittedAt: row.registration_submitted_at || null,
        claimedItemName: row.claimed_item_name ? String(row.claimed_item_name).trim() : '',
        claimedItemCategory: row.claimed_item_category ? String(row.claimed_item_category).trim().toLowerCase() : ''
      }))
    });
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventDeliveryLogs = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });
    await assertEventCommunicationManager(req, event);
    const [rows] = await pool.execute(
      `SELECT l.*, u.first_name, u.last_name, u.email
       FROM company_event_dispatch_logs l
       JOIN users u ON u.id = l.user_id
       WHERE l.company_event_id = ?
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT 2000`,
      [eventId]
    );
    const smsCampaign = await getCompanyEventSmsReport(eventId, agencyId);
    const logs = (rows || []).map(row => ({
      id: Number(row.id), userId: Number(row.user_id), name: [row.first_name,row.last_name].filter(Boolean).join(' ') || row.email,
      channel: row.channel, dispatchType: row.dispatch_type, occurrenceKey: row.occurrence_key,
      status: row.status, statusReason: row.status_reason || null, twilioSid: row.twilio_sid || null,
      sentAt: row.sent_at || null, createdAt: row.created_at, viewedAt: row.viewed_at || null,
      communicationId: parseJsonMaybe(row.payload_json)?.communicationId || null, externalId: parseJsonMaybe(row.payload_json)?.externalId || null
    }));
    const audience = await getAudienceForEvent(eventId);
    const selected = new Set(await resolveRecipientUserIds(agencyId, eventId, audience));
    const users = (await listCompanyEventStaff(companyEventAgencyIds(event))).filter(user => selected.has(Number(user.id)));
    const [responses] = await pool.execute('SELECT user_id, source, received_at FROM company_event_responses WHERE company_event_id = ?', [eventId]);
    const [views] = await pool.execute('SELECT user_id, first_viewed_at, last_viewed_at FROM company_event_poll_views WHERE company_event_id = ?', [eventId]);
    const [emailDeliveries] = await pool.execute(`SELECT id,user_id,external_message_id,delivery_status,sent_at,delivered_at,generated_at,error_message,template_type FROM user_communications
      WHERE agency_id = ? AND template_id = ? AND template_type IN ('staff_poll_invitation','staff_poll_followup','company_event_invitation','company_event_reminder') AND channel = 'email'`, [agencyId,eventId]);
    const [eventDeliveries] = await pool.execute(`SELECT id,user_id,channel,delivery_kind,schedule_key,status,status_reason,claimed_at AS created_at,completed_at FROM company_event_notification_deliveries WHERE company_event_id=? AND channel='inApp'`,[eventId]);
    for (const delivery of eventDeliveries) logs.push({ id:`event-${delivery.id}`,userId:Number(delivery.user_id),name:users.find(u=>Number(u.id)===Number(delivery.user_id))?.name || 'Invitee',channel:'in_app',dispatchType:delivery.delivery_kind,occurrenceKey:delivery.schedule_key,status:delivery.status,statusReason:delivery.status_reason,createdAt:delivery.created_at,sentAt:delivery.status==='sent'?delivery.completed_at:null });
    res.json({ summary: await getEventDeliverySummary(eventId), smsCampaign,
      ...pollDeliveryHistory({ logs, smsDeliveries: smsCampaign.deliveries || [], emailDeliveries, users, responses, views }), splashViews: await splashHistory(eventId) });
  } catch (error) {
    next(error);
  }
};

export const getCompanyEventAnalytics = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return res.status(404).json({ error: { message: 'Company event not found' } });
    await assertEventCommunicationManager(req, row);
    const event = mapEventRow(row, req);
    const audience = await getAudienceForEvent(eventId);
    const recipients = await resolveRecipientUserIds(agencyId, eventId, audience);
    const summary = await listEventResponseSummary(eventId);
    const totalResponses = summary.reduce((acc, item) => acc + Number(item.total || 0), 0);
    const noResponseCount = Math.max(0, recipients.length - totalResponses);
    const deliverySummary = await getEventDeliverySummary(eventId);
    res.json({
      eventId,
      audienceCount: recipients.length,
      totalResponses,
      noResponseCount,
      responseRate: recipients.length ? Number((totalResponses / recipients.length).toFixed(4)) : 0,
      responseSummary: summary,
      deliverySummary,
      votingClosedAt: event.votingClosedAt || null
    });
  } catch (error) {
    next(error);
  }
};

export const exportCompanyEventResponsesCsv = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });
    await assertEventCommunicationManager(req, event);
    const [rows] = await pool.execute(
      `SELECT cer.response_key, cer.response_label, cer.source, cer.received_at,
              u.first_name, u.last_name, u.email,
              i.registration_payload_json, i.registration_submitted_at,
              n.item_name AS claimed_item_name, n.item_category AS claimed_item_category
       FROM company_event_responses cer
       JOIN users u ON u.id = cer.user_id
       LEFT JOIN company_event_invitations i
              ON i.company_event_id = cer.company_event_id AND i.user_id = cer.user_id
       LEFT JOIN company_event_need_list_items n
              ON n.company_event_id = cer.company_event_id AND n.claimed_by_user_id = cer.user_id
       WHERE cer.company_event_id = ?
       ORDER BY cer.received_at DESC`,
      [eventId]
    );
    const [needRows] = await pool.execute(
      `SELECT n.id, n.item_name, n.item_category, n.item_notes, n.claimed_at,
              n.claimed_by_user_id, n.claimed_by_guest_name, n.claimed_by_guest_email,
              u.first_name, u.last_name, u.email
       FROM company_event_need_list_items n
       LEFT JOIN users u ON u.id = n.claimed_by_user_id
       WHERE n.company_event_id = ? AND n.agency_id = ?
       ORDER BY n.item_category ASC, n.created_at ASC, n.id ASC`,
      [eventId, agencyId]
    );
    const [guestRows] = await pool.execute(
      `SELECT first_name, last_name, email, response, guest_count, dietary_notes, notes, updated_at
       FROM company_event_guest_registrations
       WHERE company_event_id = ? AND agency_id = ?
       ORDER BY updated_at DESC, id DESC`,
      [eventId, agencyId]
    );

    const header = 'row_type,name,email,response_key,response_label,source,received_at,guest_count,dietary_notes,notes,registration_submitted_at,claimed_item,claimed_item_category,need_list_item_id,item_name,item_category,item_notes,item_status,claimed_by,claimed_by_email,claimed_at';
    const lines = [];

    // RSVP responses (matched account users).
    for (const row of rows || []) {
      const payload = parseRegistrationPayload(row.registration_payload_json);
      const name = `${String(row.first_name || '').trim()} ${String(row.last_name || '').trim()}`.trim();
      const values = [
        'response',
        name,
        row.email || '',
        row.response_key || '',
        row.response_label || '',
        row.source || '',
        row.received_at ? new Date(row.received_at).toISOString() : '',
        Number(payload.guestCount || 0) || '',
        payload.dietaryNotes || '',
        payload.notes || '',
        row.registration_submitted_at ? new Date(row.registration_submitted_at).toISOString() : '',
        row.claimed_item_name || '',
        row.claimed_item_category || '',
        Number(payload.needListItemId || 0) || ''
      , '', '', '', '', '', '', ''
      ];
      lines.push(values.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }

    // RSVP responses from unmatched guest registrations.
    for (const row of guestRows || []) {
      const name = `${String(row.first_name || '').trim()} ${String(row.last_name || '').trim()}`.trim();
      const values = [
        'guest_registration',
        name,
        row.email || '',
        String(row.response || '').toLowerCase(),
        String(row.response || '').toLowerCase(),
        'public_guest',
        row.updated_at ? new Date(row.updated_at).toISOString() : '',
        Number(row.guest_count || 0) || '',
        row.dietary_notes || '',
        row.notes || '',
        row.updated_at ? new Date(row.updated_at).toISOString() : '',
        '', '', '', '', '', '', '', '', '', ''
      ];
      lines.push(values.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }

    // Full potluck/need-list status for organizers (claimed + unclaimed).
    for (const row of needRows || []) {
      const claimedByUser = row.claimed_by_user_id
        ? `${String(row.first_name || '').trim()} ${String(row.last_name || '').trim()}`.trim()
        : '';
      const claimedByGuest = String(row.claimed_by_guest_name || '').trim();
      const claimedBy = claimedByUser || claimedByGuest || '';
      const claimedByEmail = String(row.email || row.claimed_by_guest_email || '').trim();
      const claimed = !!(row.claimed_by_user_id || claimedByGuest || claimedByEmail);
      const values = [
        'need_list_item',
        '', '', '', '', '', '', '', '', '', '', '', '', '',
        row.item_name || '',
        row.item_category || '',
        row.item_notes || '',
        claimed ? 'claimed' : 'unclaimed',
        claimedBy,
        claimedByEmail,
        row.claimed_at ? new Date(row.claimed_at).toISOString() : ''
      ];
      lines.push(values.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    }
    const csv = [header, ...lines].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="company-event-${eventId}-responses.csv"`);
    res.send(csv);
  } catch (error) {
    next(error);
  }
};

async function hasPollEmailInvitation(eventId, userId) {
  const [rows] = await pool.execute(`SELECT id FROM company_event_dispatch_logs
    WHERE company_event_id = ? AND user_id = ? AND channel = 'email'
      AND dispatch_type = 'vote_invite' AND status = 'sent'
    UNION SELECT id FROM user_communications WHERE template_type = 'staff_poll_invitation'
      AND template_id = ? AND user_id = ? AND channel = 'email' AND delivery_status IN ('sent', 'delivered')
    LIMIT 1`, [eventId, userId, eventId, userId]);
  return rows.length > 0;
}

export async function staffPollsForRequest(req, { pendingOnly = false } = {}) {
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
    const visible = await listEventsVisibleToUser(Number(req.user.id), agencyIds, { excludeSkillsGroupLinkedEvents: true, includePollHistory: true, includeOwnedPolls: true });
    const polls = [];
    for (const { row } of visible) {
      const event = mapEventRow(row, req, { myEndpoint: true });
      if (!event.votingConfig.enabled || isServiceProgramEventType(event.eventType)) continue;
      const linkedScope = linkedCompanyEventId(row) ? await linkedCompanyEventPollAudience({ poll: row }) : null;
      const canManage = linkedScope ? !!linkedScope.parent && await canManageEventConversation(linkedScope.parent, req.user)
        : canManageConversaTeam(req.user) || Number(row.created_by_user_id) === Number(req.user.id);
      if (!canManage && !event.votingConfig.loginSplashEnabled && !pollUsesInternal(event.votingConfig) && !row.participated && !await hasPollEmailInvitation(event.id, req.user.id)) continue;
      const closedAt = pollClosedAt(event);
      if (pendingOnly && (closedAt || row.participated || !event.votingConfig.loginSplashEnabled)) continue;
      const responses = pendingOnly ? (await pool.execute('SELECT user_id,response_key FROM company_event_responses WHERE company_event_id=? AND user_id=?',[event.id,req.user.id]))[0] : await reviewedPollResponses(event.id);
      if (pendingOnly && responses.length) continue;
      const linkedId = event.votingConfig.linkedEventId || (isStaffPollLinkedEvent(row) ? event.id : null);
      const linkedRow = linkedScope?.parent || (linkedId ? visible.find(({ row: candidate }) => Number(candidate.id) === linkedId && Number(candidate.agency_id) === event.agencyId)?.row : null);
      const linkedEvent = linkedId ? await visibleLinkedStaffEvent(linkedRow, Number(req.user.id)) : null;
      polls.push({ loginSplashEnabled:event.votingConfig.loginSplashEnabled, deliveryMode: event.votingConfig.deliveryMode, id: event.id, agencyId: event.agencyId, title: event.title, question: event.votingConfig.question || event.title,
        options: event.votingConfig.options, closedAt, closesAt: pollDeadline(event), scheduledClosing: !!event.votingConfig.closesAt, timezone: event.timezone,
        canManage, canVote: !closedAt && await userIsInAudience({ userId: Number(req.user.id), audience: await getAudienceForEvent(event.id) }) && (event.votingConfig.loginSplashEnabled || pollUsesInternal(event.votingConfig) || !!row.participated || await hasPollEmailInvitation(event.id, req.user.id)),
        shareResults:event.votingConfig.shareResults, resultsVisibility: event.votingConfig.resultsVisibility, allowOther:event.votingConfig.allowOther,
        linkedEventId: linkedId, linkedEvent: linkedEvent ? { ...linkedEvent, available: true } : linkedId ? { available: false } : null,
        myResponse: participantPollResponse(responses.find(r => Number(r.user_id) === Number(req.user.id)), event.votingConfig.options),
        results: !pendingOnly && (canManage || sharedPollResultsAvailable(event.votingConfig, closedAt)) ? summarizePollResponses(responses, event.votingConfig.options) : null,
        resultsText: pendingOnly ? false : await getPollResultPreference(event.id, req.user.id) });
    }
    return polls;
}

export const listMyStaffPolls = async (req,res,next) => {
  try { res.json(await staffPollsForRequest(req)); } catch(error) { next(error); }
};

// Called only when a poll card is actually visible, never by the polling list GET.
export const recordMyStaffPollView = async (req, res, next) => {
  try {
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req), userId = Number(req.user.id), eventId = parsePositiveInt(req.params.eventId);
    const visible = await listEventsVisibleToUser(userId, agencyIds, { excludeSkillsGroupLinkedEvents: true, includePollHistory: true, includeOwnedPolls: true });
    const target = visible.find(({ row }) => Number(row.id) === eventId);
    if (!target || !parseVotingConfig(parseJsonMaybe(target.row.voting_config_json)).enabled || isServiceProgramEventType(target.row.event_type)) return res.status(404).json({ error: { message: 'Poll not found' } });
    const viewedAt = new Date();
    await pool.execute(`INSERT INTO company_event_poll_views (company_event_id,user_id,first_viewed_at,last_viewed_at) VALUES (?,?,?,?)
      ON DUPLICATE KEY UPDATE last_viewed_at = VALUES(last_viewed_at)`, [eventId,userId,viewedAt,viewedAt]);
    await pool.execute(`UPDATE company_event_dispatch_logs SET viewed_at = ? WHERE company_event_id = ? AND user_id = ?
      AND channel = 'in_app' AND status = 'sent' AND viewed_at IS NULL AND sent_at <= ?`, [viewedAt,eventId,userId,viewedAt]);
    res.json({ ok: true });
  } catch (error) { next(error); }
};

export const getMyStaffEvent = async (req, res, next) => {
  try {
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
    const userId = Number(req.user.id), eventId = parsePositiveInt(req.params.eventId);
    const visible = await listEventsVisibleToUser(userId, agencyIds, { excludeSkillsGroupLinkedEvents: true, includePollHistory: true });
    const row = visible.find(item => Number(item.row.id) === eventId)?.row;
    const member = row && (await resolveCompanyEventAudienceUserIds({ event: row })).includes(userId);
    const event = member ? await visibleLinkedStaffEvent(row, userId) : null;
    if (!event) return res.status(404).json({ error: { message: 'Event details are not available for your account.' } });
    const [invitations] = await pool.execute('SELECT token FROM company_event_invitations WHERE company_event_id = ? AND user_id = ? LIMIT 1', [eventId,userId]);
    const rsvps = await loadCompanyEventRsvpMap({ eventIds: [eventId], userId });
    res.json({ ...event, ...personalCompanyEventMetadata(row, rsvps.get(eventId), userId), potluckEnabled: !!row.potluck_enabled,
      organizerProviding: parseJsonMaybe(row.organizer_providing_json) || [],
      needList: row.potluck_enabled ? participantNeedList(await listNeedListItems(eventId, Number(row.agency_id)), userId) : [],
      rsvpUrl: invitations[0]?.token ? `/event-rsvp/${encodeURIComponent(invitations[0].token)}` : null });
  } catch (error) { next(error); }
};

export const updateCompanyEventPollPresentation = async (req, res, next) => {
  try {
    assertConversaTeamManager(req.user);
    const agencyId = parsePositiveInt(req.params.id), eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid poll' } });
    if (!await userHasAgencyAccess(req, agencyId)) return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    const row = await loadEventByIdForAgency(eventId, agencyId);
    const original = parseJsonMaybe(row?.voting_config_json) || {};
    if (!row || !original.enabled || isServiceProgramEventType(row.event_type)) return res.status(404).json({ error: { message: 'Staff poll not found' } });
    const body = req.body || {};
    if ((body.shareResults !== undefined && typeof body.shareResults !== 'boolean')
      || (body.resultsVisibility !== undefined && !['live', 'after_close'].includes(body.resultsVisibility))
      || (body.linkedEventId != null && (!Number.isSafeInteger(Number(body.linkedEventId)) || Number(body.linkedEventId) <= 0))) {
      return res.status(400).json({ error: { message: 'Choose valid sharing settings and an optional internal event.' } });
    }
    const changes = Object.fromEntries(['shareResults', 'resultsVisibility', 'linkedEventId'].filter(key => body[key] !== undefined).map(key => [key, body[key]]));
    const votingConfig = parseVotingConfig({ ...original, ...changes });
    const linked = await validatePollEventLink(agencyId, { eventType: row.event_type, votingConfig }, eventId, req.user);
    await pool.execute(`UPDATE company_events SET voting_config_json = JSON_SET(COALESCE(voting_config_json, JSON_OBJECT()),
      '$.shareResults', CAST(? AS JSON), '$.resultsVisibility', ?, '$.linkedEventId', CAST(? AS JSON)),
      operations_json = CASE WHEN ? THEN JSON_SET(COALESCE(operations_json,JSON_OBJECT()),'$.invitedAgencyIds',CAST(? AS JSON)) ELSE operations_json END,
      updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND agency_id = ?`,
      [JSON.stringify(votingConfig.shareResults), votingConfig.resultsVisibility, JSON.stringify(votingConfig.linkedEventId), body.linkedEventId !== undefined ? 1 : 0,
        JSON.stringify(linked?.invitedAgencyIds || []), Number(req.user.id), eventId, agencyId]);
    res.json({ votingConfig });
  } catch (error) { next(error); }
};

async function dashboardManagedPoll(req) {
  const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
  const eventId = parsePositiveInt(req.params.eventId);
  const [rows] = await pool.execute('SELECT * FROM company_events WHERE id = ? LIMIT 1', [eventId]);
  const row = rows[0];
  if (!row || !agencyIds.map(Number).includes(Number(row.agency_id)) || !Number(row.is_active)
    || !parseVotingConfig(parseJsonMaybe(row.voting_config_json)).enabled || isServiceProgramEventType(row.event_type)) {
    throw Object.assign(new Error('Poll not found'), { status: 404 });
  }
  const active = (await listActiveTeamMembers(Number(row.agency_id), pool, Number(req.user.id))).some(user => Number(user.id) === Number(req.user.id));
  if (!active || (!canManageConversaTeam(req.user) && Number(row.created_by_user_id) !== Number(req.user.id))) {
    throw Object.assign(new Error('Only the poll owner or an agency administrator can manage closing.'), { status: 403 });
  }
  return row;
}

export const scheduleMyStaffPollClosing = async (req, res, next) => {
  try {
    const row = await dashboardManagedPoll(req);
    res.json(await scheduleStaffPollClosing({ eventId: Number(row.id), agencyId: Number(row.agency_id), actorUserId: Number(req.user.id), closesAt: req.body?.closesAt }));
  } catch (error) { next(error); }
};

export const closeMyStaffPoll = async (req, res, next) => {
  try {
    const row = await dashboardManagedPoll(req);
    const result = await closeStaffPoll({ eventId: Number(row.id), agencyId: Number(row.agency_id) });
    let resultTexts;
    try { resultTexts = await sendClosedPollResults(result.row, req); } catch { resultTexts = { reason: 'results_delivery_failed' }; }
    res.json({ ok: true, closedAt: result.row.voting_closed_at, resultTexts });
  } catch (error) { next(error); }
};

export async function processScheduledStaffPollClosures() {
  const [rows] = await pool.execute(`SELECT * FROM company_events WHERE is_active = 1 AND voting_closed_at IS NULL
    AND JSON_EXTRACT(voting_config_json, '$.enabled') = TRUE
    AND JSON_UNQUOTE(JSON_EXTRACT(voting_config_json, '$.closesAt')) <= ?
    ORDER BY JSON_UNQUOTE(JSON_EXTRACT(voting_config_json, '$.closesAt')) LIMIT 100`, [new Date().toISOString()]);
  for (const row of rows) {
    if (isServiceProgramEventType(row.event_type) || isSchoolPortalEventType(row.event_type)) continue;
    try {
      const result = await closeStaffPoll({ eventId: Number(row.id), agencyId: Number(row.agency_id), scheduledOnly: true });
      if (result.closed) await sendClosedPollResults(result.row, null);
    } catch (error) { console.warn('Scheduled staff poll closure:', row.id, error.code || 'close_failed'); }
  }
}

export const updateMyPollResultPreference = async (req, res, next) => {
  try {
    const eventId = parsePositiveInt(req.params.eventId);
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
    const visible = await listEventsVisibleToUser(Number(req.user.id), agencyIds, { excludeSkillsGroupLinkedEvents: true, includePollHistory: true });
    const target = visible.find(({ row }) => Number(row.id) === eventId);
    if (!target) return res.status(404).json({ error: { message: 'Poll not found' } });
    const event = mapEventRow(target.row, req);
    if (!event.votingConfig.enabled || isServiceProgramEventType(event.eventType)) return res.status(400).json({ error: { message: 'Not an internal poll' } });
    if (req.body.resultsText === true && !event.votingConfig.shareResults) return res.status(400).json({error:{message:'The organizer is not sharing results for this poll.'}});
    if (pollClosedAt(event) && req.body.resultsText === true) return res.status(409).json({ error: { message: 'Voting has closed. View final results in the app.' } });
    res.json({ resultsText: await setPollResultPreference(eventId, req.user.id, req.body.resultsText) });
  } catch (error) { next(error); }
};

async function sendClosedPollResults(row, req) {
  const event = mapEventRow(row, req);
  if (!event.votingConfig.enabled || !event.votingConfig.shareResults || isServiceProgramEventType(event.eventType)) return { sent: 0, skipped: 0, failed: 0 };
  const audience = await getAudienceForEvent(event.id);
  const ids = new Set(await resolveRecipientUserIds(Number(row.agency_id), event.id, audience));
  const users = await pollUsersForEvent(row);
  const recipients = users.filter(u => ids.has(Number(u.id))).map(u => ({ id: u.id, phone: teamMemberPhone(u) }));
  const settings = await getCompanyEventSmsSettingsForAgency(Number(row.agency_id), { purpose: 'polling' });
  if (!settings.fromNumber) return { sent: 0, skipped: recipients.length, failed: 0, reason: 'sender_not_configured' };
  const batchId = crypto.randomUUID();
  return deliverPollResults({ event, summary: await listEventResponseSummary(event.id), recipients,
    send: ({ userId, to, body }) => sendCompanyEventSms({ eventId: event.id, userId, purpose: 'polling', agencyId: Number(row.agency_id), from: settings.fromNumber, to, body, dispatchType: 'poll_results', batchId }) });
}

export const closeCompanyEventVoting = async (req, res, next) => {
  try {
    await assertEventCommunicationManager(req);
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }
    const [result] = await pool.execute(
      'UPDATE company_events SET voting_closed_at = COALESCE(voting_closed_at, NOW()), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND agency_id = ?',
      [eventId, agencyId]
    );
    if (!result?.affectedRows) return res.status(404).json({ error: { message: 'Company event not found' } });
    const closed = await loadEventByIdForAgency(eventId, agencyId);
    let resultTexts;
    try { resultTexts = await sendClosedPollResults(closed, req); }
    catch { resultTexts = { reason: 'results_delivery_failed' }; }
    res.json({ ok: true, resultTexts });
  } catch (error) {
    next(error);
  }
};

async function loadPollDelivery(req, res) {
    const reject = (status, message) => { res.status(status).json({ error: { message } }); return null; };
    await assertEventCommunicationManager(req);
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return reject(400, 'Invalid request');
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return reject(403, 'Not authorized for this agency');
    }
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return reject(403, 'Admin or staff access required');
    }

    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return reject(404, 'Company event not found');
    if (isServiceProgramEventType(row.event_type)) {
      return reject(400, 'SMS voting is disabled for program service events.');
    }
    const event = mapEventRow(row, req);
    const smsOnlyRoute = req.path?.endsWith('/send-sms-vote');
    if (!event.votingConfig.enabled || (smsOnlyRoute && !pollUsesSms(event.votingConfig))) {
      return reject(400, 'This delivery method is not enabled for this poll.');
    }
    if (pollClosedAt(event) || Number(row.is_active) === 0) {
      return reject(400, 'Voting is closed for this poll.');
    }
    const audience = await getAudienceForEvent(eventId);
    const recipientIds = new Set(await resolveRecipientUserIds(agencyId, eventId, audience));
    const users = (await pollUsersForEvent(row)).filter(user => recipientIds.has(Number(user.id)));
    if (!users.length) return reject(400, 'No active team recipients found.');
    return preparePollDelivery({ agencyId, eventId, event, users, smsOnlyRoute,
      unsentOnly: req.query?.unsentOnly === '1' || req.body?.unsentOnly === true,
      followup: req.query?.followup === '1' || req.body?.followup === true, occurrenceKey: req.body?.followup ? `manual:${req.body.requestId}` : null });
}

async function pollUsersForEvent(row) {
  const linked = linkedCompanyEventId(row) ? await linkedCompanyEventPollAudience({ poll: row }) : null;
  return linked ? linked.users : listActiveTeamMembers(Number(row.agency_id || row.agencyId));
}

async function preparePollDelivery({ agencyId, eventId, event, users, smsOnlyRoute = false, unsentOnly = false, followup = false, occurrenceKey = null, dueAt = null }) {
    const sendSms = pollUsesSms(event.votingConfig);
    const sendInternal = !smsOnlyRoute && pollUsesInternal(event.votingConfig);
    const agency = await Agency.findById(agencyId);
    const checkSms = sendSms || users.some(user => staffPollWorkEmail(user, agency));
    const settings = checkSms ? await getCompanyEventSmsSettingsForAgency(agencyId, { purpose: 'polling' }) : {};
    const from = settings.enabled ? settings.fromNumber : null;
    if (sendSms && from) {
      const sender = await getSmsSender(from);
      if (Number(sender.agency_id) !== agencyId || validateSmsRegistration(sender.registration).length || !sender.registration.purposes.includes('polling') || sender.registration.purposes.some(p => !['polling', 'workforce'].includes(p))) {
        throw Object.assign(new Error('Configure an approved staff polling number for this agency.'), { status: 409 });
      }
    }
    const notified = new Set();
    if (unsentOnly) {
      // Track each channel separately: a successful in-app invite must not hide
      // an SMS that was never sent. Include transport records if dispatch logging failed.
      const [deliveries] = await pool.execute(`SELECT user_id, channel FROM company_event_dispatch_logs
        WHERE company_event_id = ? AND dispatch_type = 'vote_invite' AND (status = 'sent' OR (channel = 'email' AND status = 'queued'))
        UNION SELECT user_id, 'sms' AS channel FROM company_event_sms_deliveries
        WHERE company_event_id = ? AND dispatch_type = 'vote_invite' AND status IN ('sent', 'delivered')
        UNION SELECT user_id, 'email' AS channel FROM user_communications
        WHERE template_type = 'staff_poll_invitation' AND template_id = ? AND agency_id = ?
          AND channel = 'email' AND delivery_status IN ('sent', 'delivered')`, [eventId, eventId, eventId, agencyId]);
      for (const delivery of deliveries) notified.add(`${Number(delivery.user_id)}:${delivery.channel}`);
    }
    let invited = null;
    if (followup) {
      const [prior] = await pool.execute(`SELECT user_id, MIN(sent_at) AS sent_at FROM company_event_dispatch_logs
        WHERE company_event_id = ? AND dispatch_type = 'vote_invite' AND status = 'sent' GROUP BY user_id
        UNION SELECT user_id, MIN(created_at) AS sent_at FROM company_event_sms_deliveries
        WHERE company_event_id = ? AND dispatch_type = 'vote_invite' AND status IN ('sent','delivered') GROUP BY user_id
        UNION SELECT user_id, MIN(sent_at) AS sent_at FROM user_communications WHERE agency_id = ? AND template_id = ?
          AND template_type = 'staff_poll_invitation' AND channel = 'email' AND delivery_status IN ('sent','delivered') GROUP BY user_id`, [eventId,eventId,agencyId,eventId]);
      invited = new Set(prior.filter(row => !dueAt || new Date(row.sent_at).getTime() <= dueAt).map(row => Number(row.user_id)));
      if (occurrenceKey) {
        const [already] = await pool.execute(`SELECT user_id, channel FROM company_event_dispatch_logs
          WHERE company_event_id = ? AND dispatch_type = 'poll_followup' AND occurrence_key = ? AND status IN ('sent','queued')
          UNION SELECT user_id, 'sms' AS channel FROM company_event_sms_deliveries
          WHERE company_event_id = ? AND batch_id = ? AND status IN ('sent','delivered')`, [eventId,occurrenceKey,eventId,occurrenceKey]);
        for (const sent of already) notified.add(`${Number(sent.user_id)}:${sent.channel}`);
      }
    }
    return { agencyId, agency, eventId, event, users, sendSms, sendInternal, settings, from, notified, invited, followup, occurrenceKey };
}

async function pollRecipientChannels(user, plan) {
  const { agencyId, agency, eventId, from, sendSms, sendInternal, notified, invited } = plan;
  if (invited && !invited.has(Number(user.id))) return { eligibility: null, emailTo: null, needsInternal: false, needsSms: false };
  const eligibility = sendSms || staffPollWorkEmail(user, agency)
    ? await teamSmsEligibility(user, { agencyId, from, eventId }) : null;
  const emailTo = (plan.event.votingConfig.emailEnabled || (plan.followup && plan.event.reminderConfig?.channels?.email))
    ? staffPollWorkEmail(user, agency, { selected: true }) : pollEmailFallbackRecipient(user, agency, eligibility);
  return { eligibility, emailTo: !notified.has(`${Number(user.id)}:email`) ? emailTo : null,
    needsInternal: sendInternal && !notified.has(`${Number(user.id)}:in_app`),
    needsSms: sendSms && !notified.has(`${Number(user.id)}:sms`) };
}

/** Read-only preflight. Reuse the saved audience and the actual transport policy;
 * nothing is queued, sent, enrolled or marked delivered by this endpoint. */
export const previewCompanyEventPollDelivery = async (req, res, next) => {
  try {
    const plan = await loadPollDelivery(req, res);
    if (!plan) return;
    const { agencyId, eventId, event, users, sendSms, sendInternal, settings, from, notified } = plan;
    const [responses] = await pool.execute('SELECT user_id FROM company_event_responses WHERE company_event_id = ?', [eventId]);
    const answered = new Set(responses.map(response => Number(response.user_id)));
    const reasons = new Map();
    let internalCount = 0, emailCount = 0, smsEligibleCount = 0, smsSkippedCount = 0, answeredCount = 0, alreadyNotifiedCount = 0, notInvitedCount = 0;
    for (const user of users) {
      if (answered.has(Number(user.id))) { answeredCount++; continue; }
      if (plan.invited && !plan.invited.has(Number(user.id))) { notInvitedCount++; continue; }
      const { needsInternal, needsSms, emailTo, eligibility } = await pollRecipientChannels(user, plan);
      if (!needsInternal && !needsSms && !emailTo) { alreadyNotifiedCount++; continue; }
      if (needsInternal) internalCount++;
      if (emailTo) emailCount++;
      if (!needsSms) continue;
      if (eligibility.eligible) smsEligibleCount++;
      else {
        smsSkippedCount++;
        const reason = reasons.get(eligibility.status) || { code: eligibility.status, label: eligibility.label, count: 0 };
        reason.count++; reasons.set(eligibility.status, reason);
      }
    }
    res.json({ deliveryMode: pollDeliveryMode(event.votingConfig), audienceCount: users.length, answeredCount, alreadyNotifiedCount, notInvitedCount, internalCount, emailCount,
      smsEligibleCount, smsSkippedCount, reasons: [...reasons.values()], smsSender: sendSms ? pollSenderStatus(settings) : null,
      canSend: (!sendSms || !!from) && (internalCount > 0 || smsEligibleCount > 0 || emailCount > 0) });
  } catch (error) { next(error); }
};

export const sendCompanyEventPollFollowup = async (req, res, next) => {
  req.body = { ...req.body, followup: true };
  return sendCompanyEventVotingSms(req, res, next);
};

export const sendCompanyEventVotingSms = async (req, res, next) => {
  try {
    if (req.body?.followup && !/^[a-f0-9-]{36}$/i.test(String(req.body.requestId || ''))) return res.status(400).json({ error: { message: 'Refresh and try sending the follow-up again.' } });
    const run = async () => {
      const plan = await loadPollDelivery(req, res);
      if (plan?.sendSms && !plan.from) { res.status(409).json({ error: { message: pollSenderStatus(plan.settings).label } }); return null; }
      return plan ? executePollDelivery(plan, req.user.id) : null;
    };
    const result = req.body?.followup ? await withPollFollowupLock(req.params.eventId, run) : await run();
    if (result) res.json(result);
  } catch (error) { next(error); }
};

async function executePollDelivery(plan, actorUserId) {
    const { agencyId, agency, eventId, event, users, sendSms, sendInternal, settings, from, notified, followup, occurrenceKey } = plan;
    const dispatchType = followup ? 'poll_followup' : 'vote_invite';
    if (sendSms && !from) throw Object.assign(new Error(pollSenderStatus(settings).label), { status: 409 });
    const prefix = followup ? 'Reminder: ' : '';
    const body = sendSms ? `${prefix}${event.votingConfig.question || event.title}\n${await companyEventSmsInstructions(event)}` : event.votingConfig.question || event.title;
    const batchId = occurrenceKey || crypto.randomUUID();
    let sentCount = 0, inAppCount = 0, emailCount = 0, emailQueuedCount = 0, emailSkippedCount = 0, skippedCount = 0, failedCount = 0;
    const skippedReasons = new Map();
    for (const user of users) {
      const userId = Number(user.id);
      if (plan.invited && !plan.invited.has(userId)) { skippedCount++; continue; }
      if (pollClosedAt(await loadEventByIdForAgency(eventId, agencyId))) break;
      // Re-read responses before each dispatch so completed polls are not re-invited.
      const [responses] = await pool.execute('SELECT id FROM company_event_responses WHERE company_event_id = ? AND user_id = ? LIMIT 1', [eventId, userId]);
      if (responses.length) { skippedCount++; continue; }
      const { needsInternal, needsSms, emailTo, eligibility } = await pollRecipientChannels(user, plan);
      if (needsInternal) {
        try {
          await (followup ? Notification.create : Notification.coalesceOrCreate).call(Notification, { type: 'company_event_message', title: `${prefix}${event.title}`,
            audienceJson: { navigationUrl: `/staff-polls/${eventId}?agencyId=${agencyId}` },
            message: `${event.votingConfig.question || event.title} — Answer in Team polls on your dashboard.`,
            userId, agencyId, relatedEntityType: 'company_event', relatedEntityId: eventId, actorSource: 'Conversa' });
          await writeDispatchLog({ eventId, userId, channel: 'in_app', dispatchType, occurrenceKey, status: 'sent', sentAt: new Date() });
          inAppCount++;
        } catch (error) {
          failedCount++;
          await writeDispatchLog({ eventId, userId, channel: 'in_app', dispatchType, occurrenceKey, status: 'failed', statusReason: String(error.message).slice(0,255) });
        }
      }
      if (emailTo) {
        try {
          const result = await sendStaffPollEmail({ event, agency, user, to: emailTo, actorUserId, followup });
          const receipt = notificationTransportReceipt(result, agencyId);
          const status = receipt.accepted ? 'sent' : result?.pendingApproval || result?.queued ? 'queued' : 'skipped';
          await writeDispatchLog({ eventId, userId, channel: 'email', dispatchType, occurrenceKey, status,
            statusReason: receipt.accepted ? null : String(result?.reason || (status === 'queued' ? 'Email awaiting delivery' : 'Email was not accepted for delivery')).slice(0, 255),
            payload: { externalId: receipt.externalId, communicationId: result?.communicationId || null }, sentAt: receipt.accepted ? new Date() : null });
          if (receipt.accepted) emailCount++;
          else if (status === 'queued') emailQueuedCount++;
          else { emailSkippedCount++; skippedCount++; }
        } catch (error) {
          failedCount++;
          await writeDispatchLog({ eventId, userId, channel: 'email', dispatchType, occurrenceKey, status: 'failed', statusReason: String(error.message).slice(0, 255) });
        }
      }
      if (!needsSms) continue;
      if (!eligibility.eligible) {
        skippedCount++;
        skippedReasons.set(eligibility.label, (skippedReasons.get(eligibility.label) || 0) + 1);
        await writeDispatchLog({ eventId, userId, channel: 'sms', dispatchType, occurrenceKey, status: 'skipped', statusReason: eligibility.label });
        continue;
      }
      let communication = null;
      try {
        communication = await UserCommunication.create({ userId, agencyId, templateType: 'company_event_vote', templateId: eventId, subject: null, body, generatedByUserId: actorUserId || null, channel: 'sms', recipientAddress: teamMemberPhone(user), deliveryStatus: 'pending' });
        const result = await sendCompanyEventSms({ eventId, userId, dispatchType, occurrenceKey, batchId, purpose: 'polling', agencyId, to: teamMemberPhone(user), from, body });
        await writeDispatchLog({ eventId, userId, channel: 'sms', dispatchType, occurrenceKey, status: 'sent', twilioSid: result?.sid, payload: { body }, sentAt: new Date() });
        sentCount++;
        if (communication?.id) await UserCommunication.updateDeliveryStatus(communication.id, 'sent', result?.sid || null);
      } catch (error) {
        if (communication?.id) await UserCommunication.updateDeliveryStatus(communication.id, 'failed', null, null, String(error.message).slice(0,500));
        failedCount++;
        await writeDispatchLog({ eventId, userId, channel: 'sms', dispatchType, occurrenceKey, status: 'failed', statusReason: String(error.message).slice(0,255) });
      }
    }
    return { ok: true, batchId, sentCount, inAppCount, emailCount, emailQueuedCount, emailSkippedCount, skippedCount, failedCount,
      smsSender: sendSms ? pollSenderStatus(settings) : null,
      skippedReasons: [...skippedReasons].map(([label, count]) => ({ label, count })) };
}

async function resolveEventMessageRecipients(agencyId, eventId, event, body = {}) {
  const recipientScope = String(body.recipientScope || event.staffAudienceScope || 'audience');
  if (!['audience', 'outreach_due'].includes(recipientScope)) throw Object.assign(new Error('Choose an event audience or staff with outreach time remaining'), { status: 400 });
  const userIds = normalizeIds(body.recipientUserIds);
  const groupIds = normalizeIds(body.recipientGroupIds);
  const roleKeys = normalizeRoleAudience(body.recipientRoleKeys);
  const hasOverride = userIds.length || groupIds.length || roleKeys.length;
  let ids = hasOverride
    ? await resolveUsersFromOverride({ agencyId, userIds, groupIds, roleKeys })
    : await resolveRecipientUserIds(agencyId, eventId, await getAudienceForEvent(eventId), { applyStaffScope: false });
  let audit = null;
  if (recipientScope === 'outreach_due') {
    const outstanding = await listOutstandingOutreachCommitments({ agencyId, eventDate: event.nextOccurrenceStart || event.startsAt, timezone: event.timezone, userIds: ids, includeAudit: true });
    audit = outstanding.audit;
    ids = outstanding.recipients.map(row => Number(row.userId));
  }
  const allowed = new Set(ids.map(Number));
  const users = (await listEligibleSmsUsersForAgency(agencyId)).filter(user => allowed.has(Number(user.id)));
  return { users, ids: users.map(user => Number(user.id)), audit };
}

export const previewCompanyEventSms = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id), eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) return res.status(403).json({ error: { message: 'Event coordinator access required' } });
    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return res.status(404).json({ error: { message: 'Event not found' } });
    const event = mapEventRow(row, req);
    const mode = req.body?.mode === 'recruitment' ? 'recruitment' : 'message';
    const attendeeScope = req.body?.recipientScope === 'attendees';
    if (attendeeScope && mode === 'recruitment') return res.status(400).json({ error: { message: 'Staff recruitment is only available for staff audiences' } });
    const audience = attendeeScope ? companyEventParticipantSmsAudience(row) : 'staff';
    const recipients = attendeeScope ? { users: await listCompanyEventSmsAttendees(eventId, agencyId), audit: null } : await resolveEventMessageRecipients(agencyId, eventId, event, req.body);
    const users = recipients.users;
    const message = String(req.body?.message || '').trim();
    const title = String(req.body?.title || event.title).trim();
    const preview = await previewCompanyEventSmsDelivery({ eventId, agencyId, mode, audience, purpose: audience === 'participant' ? 'reminders' : (mode === 'recruitment' ? 'polling' : 'workforce'),
      body: mode === 'recruitment' ? message : `${title}\n${message}`, event },
    users.map(user => ({ phone: user.phone || teamMemberPhone(user) })));
    res.json({ ...preview, outreachAudit: recipients.audit });
  } catch (error) { next(error); }
};

export const sendCompanyEventDirectMessage = async (req, res, next) => {
  try {
    await assertEventCommunicationManager(req);
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin or staff access required' } });
    }

    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return res.status(404).json({ error: { message: 'Company event not found' } });
    const event = mapEventRow(row, req);
    const batchId = crypto.randomUUID();
    if (req.body?.recipientScope === 'attendees') {
      if (req.body?.mode === 'recruitment') return res.status(400).json({ error: { message: 'Recruitment is for staff audiences' } });
      if (req.body?.sendSms === false) return res.status(400).json({ error: { message: 'Attendee messaging requires SMS delivery' } });
      const message = String(req.body?.message || '').trim();
      if (!message) return res.status(400).json({ error: { message: 'message is required' } });
      const audience = companyEventParticipantSmsAudience(row);
      const purpose = audience === 'participant' ? 'reminders' : 'workforce';
      const attendees = await listCompanyEventSmsAttendees(eventId, agencyId);
      await resolveCompanyEventSmsSender({ agencyId, audience, purpose });
      let smsCount = 0, smsFailedCount = 0, smsSkippedCount = 0;
      for (const attendee of attendees) {
        try {
          await sendCompanyEventSms({ eventId, agencyId, audience, purpose, to: attendee.phone,
            body: `${String(req.body?.title || event.title).trim()}\n${message}`, dispatchType: 'attendee_message', batchId });
          smsCount++;
        } catch (error) { if (Number(error.status) === 403) smsSkippedCount++; else smsFailedCount++; }
      }
      return res.json({ ok: true, inAppCount: 0, smsCount, smsFailedCount, smsSkippedCount, batchId });
    }

    if (event.eventType === 'team_poll' || event.eventType === 'direct_notice' && event.votingConfig.enabled) return res.status(400).json({ error: { message: 'Use poll delivery to respect polling consent and delivery choices.' } });
    const mode = req.body?.mode === 'recruitment' ? 'recruitment' : 'message';
    const purpose = mode === 'recruitment' ? 'polling' : 'workforce';
    const { ids: recipientIds, users: recipientUsers, audit: outreachAudit } = await resolveEventMessageRecipients(agencyId, eventId, event, req.body);
    if (!recipientIds.length) return res.status(400).json({ error: { message: 'No eligible staff found for this event audience' }, outreachAudit });

    let title = String(req.body?.title || event.title || 'Company message').trim().slice(0, 255);
    let message = String(req.body?.message ?? (mode === 'recruitment' ? '' : (event.splashContent || event.description || ''))).trim();
    const templateId = parsePositiveInt(req.body?.templateId);
    if (templateId) {
      const [tplRows] = await pool.execute(
        `SELECT title_template, message_template
         FROM company_event_message_templates
         WHERE id = ? AND agency_id = ? AND is_active = 1
         LIMIT 1`,
        [templateId, agencyId]
      );
      const template = tplRows?.[0];
      if (!template) return res.status(404).json({ error: { message: 'Template not found' } });
      title = String(template.title_template || '').trim().slice(0, 255) || title;
      message = String(template.message_template || '').trim() || message;
    }
    if (!message && mode !== 'recruitment') return res.status(400).json({ error: { message: 'message is required' } });
    const sendInApp = req.body?.sendInApp !== false;
    const sendSms = req.body?.sendSms !== false;
    // Validate the sender before causing in-app side effects. Each recipient is checked again at delivery.
    const smsSettings = sendSms ? await getCompanyEventSmsSettingsForAgency(agencyId, { purpose }) : null;
    if (sendSms && !smsSettings.fromNumber) return res.status(409).json({ error: { message: 'Configure an approved Campaign 2 staff event sender before texting', code: smsSettings.reason } });
    const occurrenceKey = formatOccurrenceKey(event.nextOccurrenceStart || event.startsAt);
    const [agencyRows] = await pool.execute('SELECT id, name FROM agencies WHERE id = ? LIMIT 1', [agencyId]);
    const agency = agencyRows?.[0] || { id: agencyId, name: '' };

    let inAppCount = 0;
    if (sendInApp) {
      for (const userId of recipientIds) {
        try {
          const [userRows] = await pool.execute(
            'SELECT first_name, last_name FROM users WHERE id = ? LIMIT 1',
            [userId]
          );
          const userRecord = userRows?.[0] || {};
          const resolvedTitle = applyTemplateVariables(title, { user: userRecord, event, agency });
          const resolvedMessage = applyTemplateVariables(message, { user: userRecord, event, agency });
          await createNotificationAndDispatch({
            type: 'company_event_message',
              audienceJson: event.staffPageUrl ? { navigationUrl: event.staffPageUrl } : null,
            title: resolvedTitle,
            message: resolvedMessage,
            userId,
            agencyId,
            relatedEntityType: 'company_event',
            relatedEntityId: eventId,
            actorSource: 'Conversa'
          });
          await writeDispatchLog({
            eventId,
            userId: Number(userId),
            channel: 'in_app',
            dispatchType: mode === 'recruitment' ? 'recruitment' : 'direct_message',
            occurrenceKey,
            status: 'sent',
            payload: { title: resolvedTitle, message: resolvedMessage },
            sentAt: new Date()
          });
          inAppCount += 1;
        } catch (error) {
          await writeDispatchLog({
            eventId,
            userId: Number(userId),
            channel: 'in_app',
            dispatchType: mode === 'recruitment' ? 'recruitment' : 'direct_message',
            occurrenceKey,
            status: 'failed',
            statusReason: String(error?.message || 'in_app_failed').slice(0, 255)
          });
        }
      }
    }

    let smsCount = 0, smsFailedCount = 0, smsSkippedCount = 0;
    if (sendSms) {
      const users = recipientUsers;
      const recipientMap = new Map(users.map((user) => [Number(user.id), user]));
      const fromNumber = smsSettings.fromNumber;
      if (!fromNumber) {
        return res.status(400).json({ error: { message: 'Company event sender number is not configured in agency SMS settings' } });
      }
      if (fromNumber) {
        for (const userId of recipientIds) {
          const recipient = recipientMap.get(Number(userId));
          if (!recipient) continue;
          const toRaw = teamMemberPhone(recipient);
          const to = MessageLog.normalizePhone(toRaw);
          if (!to) {
            smsSkippedCount++;
            await writeDispatchLog({
              eventId,
              userId: Number(userId),
              channel: 'sms',
              dispatchType: mode === 'recruitment' ? 'recruitment' : 'direct_message',
              occurrenceKey,
              status: 'skipped',
              statusReason: 'no_phone'
            });
            continue;
          }
          try {
            const [userRows] = await pool.execute(
              'SELECT first_name, last_name FROM users WHERE id = ? LIMIT 1',
              [userId]
            );
            const userRecord = userRows?.[0] || {};
            const resolvedTitle = applyTemplateVariables(title, { user: userRecord, event, agency });
            const resolvedMessage = applyTemplateVariables(message, { user: userRecord, event, agency });
            const smsBody = mode === 'recruitment' ? resolvedMessage : `${resolvedTitle}\n${resolvedMessage}`.slice(0, 480);
            const sendResult = await sendCompanyEventSms({ eventId, userId: Number(userId), purpose, agencyId, to, from: fromNumber, body: smsBody, mode, batchId, dispatchType: mode === 'recruitment' ? 'recruitment' : 'direct_message' });
            await writeDispatchLog({
              eventId,
              userId: Number(userId),
              channel: 'sms',
              dispatchType: mode === 'recruitment' ? 'recruitment' : 'direct_message',
              occurrenceKey,
              status: 'sent',
              twilioSid: sendResult?.sid || null,
              payload: { body: smsBody, to },
              sentAt: new Date()
            });
            smsCount += 1;
          } catch (error) {
            const skipped = Number(error.status) === 403;
            if (skipped) smsSkippedCount++; else smsFailedCount++;
            await writeDispatchLog({
              eventId,
              userId: Number(userId),
              channel: 'sms',
              dispatchType: mode === 'recruitment' ? 'recruitment' : 'direct_message',
              occurrenceKey,
              status: skipped ? 'skipped' : 'failed',
              statusReason: String(error?.message || 'send_failed').slice(0, 255),
              payload: { to }
            });
          }
        }
      }
    }

    res.json({ ok: true, inAppCount, smsCount, smsFailedCount, smsSkippedCount, outreachAudit, batchId });
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventNeedList = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });
    res.json(await listNeedListItems(eventId, agencyId));
  } catch (error) {
    next(error);
  }
};

export const createCompanyEventNeedListItem = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const userId = parsePositiveInt(req.user?.id);
    const itemName = String(req.body?.itemName || req.body?.item_name || '').trim();
    const itemNotes = String(req.body?.itemNotes || req.body?.item_notes || '').trim();
    const itemCategoryRaw = String(req.body?.itemCategory || req.body?.item_category || '').trim().toLowerCase();
    const openRequestRaw = req.body?.openRequestSlot ?? req.body?.open_request_slot;
    const openRequestSlot =
      openRequestRaw === true ||
      openRequestRaw === 1 ||
      String(openRequestRaw || '').toLowerCase() === 'true';
    const allowedCategories = new Set(['food', 'drinks', 'supplies', 'dessert', 'other']);
    const itemCategory = itemCategoryRaw && allowedCategories.has(itemCategoryRaw) ? itemCategoryRaw : 'other';
    if (!agencyId || !eventId || !userId || (!itemName && !openRequestSlot)) {
      return res.status(400).json({ error: { message: 'itemName is required unless openRequestSlot is true' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });
    const finalName = openRequestSlot
      ? `Open ${itemCategory} slot`
      : itemName.slice(0, 255);
    const finalNotes = openRequestSlot
      ? `${OPEN_REQUEST_MARKER}${itemNotes ? ` ${itemNotes}` : ''}`.trim()
      : (itemNotes || null);
    await pool.execute(
      `INSERT INTO company_event_need_list_items
       (company_event_id, agency_id, item_name, item_category, item_notes, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [eventId, agencyId, finalName, itemCategory, finalNotes, userId]
    );
    res.status(201).json(await listNeedListItems(eventId, agencyId));
  } catch (error) {
    next(error);
  }
};

export const patchCompanyEventNeedListItem = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const itemId = parsePositiveInt(req.params.itemId);
    const userId = parsePositiveInt(req.user?.id);
    if (!agencyId || !eventId || !itemId || !userId) {
      return res.status(400).json({ error: { message: 'Invalid request' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });

    const claimRaw = req.body?.claim;
    const claim = claimRaw === true || claimRaw === 1 || String(claimRaw || '').toLowerCase() === 'true';
    const unclaimRaw = req.body?.unclaim;
    const unclaim = unclaimRaw === true || unclaimRaw === 1 || String(unclaimRaw || '').toLowerCase() === 'true';
    if (!claim && !unclaim) {
      return res.status(400).json({ error: { message: 'Set claim=true or unclaim=true' } });
    }
    if (claim && !unclaim) {
      await pool.execute(
        `UPDATE company_event_need_list_items
         SET claimed_by_user_id = ?, claimed_by_guest_name = NULL, claimed_by_guest_email = NULL, claimed_at = NOW()
         WHERE id = ? AND company_event_id = ? AND agency_id = ?`,
        [userId, itemId, eventId, agencyId]
      );
    } else {
      await pool.execute(
        `UPDATE company_event_need_list_items
         SET claimed_by_user_id = NULL, claimed_by_guest_name = NULL, claimed_by_guest_email = NULL, claimed_at = NULL
         WHERE id = ? AND company_event_id = ? AND agency_id = ?`,
        [itemId, eventId, agencyId]
      );
    }
    res.json(await listNeedListItems(eventId, agencyId));
  } catch (error) {
    next(error);
  }
};

export const deleteCompanyEventNeedListItem = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const itemId = parsePositiveInt(req.params.itemId);
    if (!agencyId || !eventId || !itemId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    await pool.execute(
      `DELETE FROM company_event_need_list_items
       WHERE id = ? AND company_event_id = ? AND agency_id = ?`,
      [itemId, eventId, agencyId]
    );
    res.json(await listNeedListItems(eventId, agencyId));
  } catch (error) {
    next(error);
  }
};

export const saveCompanyEventSmsDraft = async (req, res, next) => {
  try {
    await assertEventCommunicationManager(req);
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const target = String(req.body?.target || '').trim().toLowerCase();
    const message = String(req.body?.message || '').trim();
    const scheduledFor = req.body?.scheduledFor || null;
    const allowedTargets = new Set(['all_invitees', 'non_responders', 'attending', 'all']);
    if (!agencyId || !eventId || !allowedTargets.has(target)) {
      return res.status(400).json({ error: { message: 'Invalid request' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const event = await loadEventByIdForAgency(eventId, agencyId);
    if (!event) return res.status(404).json({ error: { message: 'Company event not found' } });

    const draft = {
      target,
      message: message.slice(0, 1000),
      scheduledFor: scheduledFor || null,
      updatedAt: new Date().toISOString()
    };

    await pool.execute(
      `UPDATE company_events
       SET sms_draft_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND agency_id = ?`,
      [JSON.stringify(draft), eventId, agencyId]
    );

    const audience = await getAudienceForEvent(eventId);
    const recipientIds = await resolveRecipientUserIds(agencyId, eventId, audience);
    const [responseRows] = await pool.execute(
      `SELECT user_id, response_key
       FROM company_event_responses
       WHERE company_event_id = ?`,
      [eventId]
    );
    const byUserResponse = new Map((responseRows || []).map((r) => [Number(r.user_id), String(r.response_key || '').toLowerCase()]));
    let previewRecipientIds = recipientIds.slice();
    if (target === 'non_responders') {
      previewRecipientIds = previewRecipientIds.filter((uid) => !byUserResponse.has(Number(uid)));
    } else if (target === 'attending') {
      previewRecipientIds = previewRecipientIds.filter((uid) => {
        const value = String(byUserResponse.get(Number(uid)) || '').toLowerCase();
        return value === 'yes' || value === '1';
      });
    } else if (target === 'all_invitees') {
      const [invRows] = await pool.execute(
        `SELECT user_id FROM company_event_invitations WHERE company_event_id = ?`,
        [eventId]
      );
      const invitedSet = new Set((invRows || []).map((r) => Number(r.user_id)));
      previewRecipientIds = previewRecipientIds.filter((uid) => invitedSet.has(Number(uid)));
    }

    res.json({
      ok: true,
      draft,
      previewRecipientCount: previewRecipientIds.length
    });
  } catch (error) {
    next(error);
  }
};

export const sendCompanyEventInvitations = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const actorUserId = parsePositiveInt(req.user?.id);
    if (!agencyId || !eventId || !actorUserId) {
      return res.status(400).json({ error: { message: 'Invalid request' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return res.status(404).json({ error: { message: 'Company event not found' } });
    await assertEventCommunicationManager(req, row);
    if (row.event_type === 'team_poll') return res.status(400).json({ error: { message: 'Team polls use their selected internal/SMS delivery methods.' } });
    if (isServiceProgramEventType(row.event_type)) {
      return res.status(400).json({
        error: { message: 'Staff invitations are disabled for program service events.' }
      });
    }
    const event = mapEventRow(row, req);
    const audience = await getAudienceForEvent(eventId);
    const recipientIds = await resolveRecipientUserIds(agencyId, eventId, audience);
    if (!recipientIds.length) return res.status(400).json({ error: { message: 'No recipients found for this event audience' } });

    res.json(await sendCompanyEventInvitationsForUsers({ event: row, recipientIds, actorUserId, channels: req.body?.channels }));
  } catch (error) {
    next(error);
  }
};

/**
 * Send reminder emails for a company event.
 * audience: 'attending' | 'no_response' | 'all'
 */
export const sendCompanyEventReminders = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const actorUserId = parsePositiveInt(req.user?.id);
    const audience = String(req.body?.audience || 'attending').toLowerCase();
    if (!agencyId || !eventId || !actorUserId) {
      return res.status(400).json({ error: { message: 'Invalid request' } });
    }
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return res.status(404).json({ error: { message: 'Company event not found' } });
    await assertEventCommunicationManager(req, row);
    if (row.event_type === 'team_poll') return res.status(400).json({ error: { message: 'Team polls use their selected internal/SMS delivery methods.' } });
    if (isServiceProgramEventType(row.event_type)) {
      return res.status(400).json({
        error: { message: 'Staff RSVP reminders are disabled for program service events.' }
      });
    }
    const recipientIds = await resolveRecipientUserIds(agencyId, eventId);
    res.json(await sendCompanyEventRemindersForUsers({ event: row, recipientIds, actorUserId, audience, channels: req.body?.channels }));
  } catch (error) {
    next(error);
  }
};

/** List unmatched guest registrations for an event (admins only). */
export const listCompanyEventGuestRegistrations = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin access required' } });
    }
    const [rows] = await pool.execute(
      `SELECT id, first_name AS firstName, last_name AS lastName, email, phone,
              response, guest_count AS guestCount, dietary_notes AS dietaryNotes,
              notes, checked_in_at AS checkedInAt, checked_out_at AS checkedOutAt, matched_user_id AS matchedUserId, created_at AS createdAt
       FROM company_event_guest_registrations
       WHERE company_event_id = ? AND agency_id = ?
       ORDER BY created_at DESC`,
      [eventId, agencyId]
    );
    res.json(rows || []);
  } catch (error) {
    next(error);
  }
};

function participantNeedList(items, userId) {
  return items.map(item => ({ id: item.id, itemName: item.itemName, itemCategory: item.itemCategory, itemNotes: item.itemNotes,
    isOpenRequest: item.isOpenRequest, mine: item.claimedByUserId === Number(userId),
    claimed: !!(item.claimedByUserId || item.claimedByGuestEmail || item.claimedByGuestName) }));
}

export const getCompanyEventRsvpByToken = async (req, res, next) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: { message: 'Missing token' } });
    const invitation = await resolveInvitationByToken(token);
    if (!invitation) return res.status(404).json({ error: { message: 'Invitation not found' } });

    const pageUrl = companyEventPageUrl({id:invitation.event_id,event_type:invitation.event_type,organization_id:invitation.event_organization_id,operations_json:invitation.event_operations_json,
      host_organization_type:invitation.event_host_organization_type,host_club_kind:invitation.event_host_club_kind});
    const canonicalUrl = pageUrl ? `${pageUrl}?invitation=${encodeURIComponent(token)}` : null;
    const queryResponse = String(req.query?.r || '').trim().toLowerCase();
    if (['yes', 'no', 'maybe'].includes(queryResponse)) {
      // Email scanners follow links. Only the explicit confirmation POST records an RSVP.
      const frontendBase = getFrontendBaseUrl();
      res.redirect(canonicalUrl ? `${canonicalUrl}&r=${encodeURIComponent(queryResponse)}` : `${frontendBase}/event-rsvp/${encodeURIComponent(token)}?r=${encodeURIComponent(queryResponse)}`);
      return;
    }

    res.json({
      token, canonicalUrl,
      invitation: {
        id: Number(invitation.id),
        userId: Number(invitation.user_id),
        response: invitation.response || null,
        respondedAt: invitation.responded_at || null,
        emailSentAt: invitation.email_sent_at || null,
        registrationPayload: parseJsonMaybe(invitation.registration_payload_json)
      },
      invitee: {
        firstName: String(invitation.user_first_name || ''),
        lastName: String(invitation.user_last_name || ''),
        email: String(invitation.user_email || '')
      },
      event: {
        id: Number(invitation.event_id),
        agencyId: Number(invitation.event_agency_id),
        title: invitation.event_title || '',
        eventType: invitation.event_type || 'company_event',
        startsAt: invitation.event_starts_at || null,
        endsAt: invitation.event_ends_at || null,
        timezone: invitation.event_timezone || 'UTC',
        description: invitation.event_description || '',
        splashContent: invitation.event_splash_content || '',
        rsvpDeadline: invitation.event_rsvp_deadline || null,
        locationName: invitation.event_location_name || '',
        locationAddress: invitation.event_location_address || '',
        locationPhone: invitation.event_location_phone || '',
        guestPolicy: invitation.event_guest_policy || 'staff_only',
        registrationFormUrl: invitation.event_registration_form_url || '',
        potluckEnabled: !!invitation.event_potluck_enabled,
        needList: invitation.event_potluck_enabled ? participantNeedList(await listNeedListItems(Number(invitation.company_event_id), Number(invitation.event_agency_id)), Number(invitation.user_id)) : [],
        organizerProviding: (() => { const p = parseJsonMaybe(invitation.event_organizer_providing_json); return Array.isArray(p) ? p : []; })(),
        eventImageUrl: invitation.event_image_url || '',
        eventImageUrls: (() => { const p = parseJsonMaybe(invitation.event_image_urls_json); return Array.isArray(p) ? p : []; })(),
        publicHeroImageUrl: invitation.event_public_hero_image_url || '',
        familyProvisionNote: invitation.event_family_provision_note || '',
        agencyName: invitation.agency_name || ''
      },
      branding: {
        agencyName: invitation.agency_name || '',
        logoUrl: invitation.agency_logo_url || '',
        portalUrl: invitation.agency_portal_url || '',
        colorPalette: (() => { try { return invitation.agency_color_palette ? JSON.parse(invitation.agency_color_palette) : null; } catch { return null; } })(),
        themeSettings: (() => { try { return invitation.agency_theme_settings ? JSON.parse(invitation.agency_theme_settings) : null; } catch { return null; } })()
      }
    });
  } catch (error) {
    next(error);
  }
};

export const postCompanyEventRsvpByToken = async (req, res, next) => {
  try {
    const token = String(req.params.token || '').trim();
    const response = String(req.body?.response || req.body?.r || '').trim().toLowerCase();
    if (!token || !['yes', 'no', 'maybe'].includes(response)) {
      return res.status(400).json({ error: { message: 'Invalid request' } });
    }
    const invitation = await resolveInvitationByToken(token);
    if (!invitation) return res.status(404).json({ error: { message: 'Invitation not found' } });
    const ordinaryCompanyEvent = isOrdinaryCompanyInvitation(invitation);
    if (ordinaryCompanyEvent && ((invitation.event_rsvp_deadline && new Date(invitation.event_rsvp_deadline).getTime() <= Date.now())
      || (invitation.event_ends_at && new Date(invitation.event_ends_at).getTime() <= Date.now()))) {
      return res.status(409).json({ error: { message: 'RSVP for this event is closed. Contact the organizer to make a change.' } });
    }

    const existing = String(invitation.response || '').toLowerCase();
    if (!ordinaryCompanyEvent && (existing === 'yes' || existing === 'maybe') && response === 'no') {
      return res.status(409).json({ error: { message: 'Cannot change confirmed RSVP to no from this flow' } });
    }

    if (invitation.event_potluck_enabled && ((req.body?.registration && Object.hasOwn(req.body.registration, 'needListItemId'))
      || ordinaryCompanyEvent && response !== 'yes')) {
      await saveStaffPotluckContribution({ eventId: Number(invitation.company_event_id), agencyId: Number(invitation.event_agency_id), userId: Number(invitation.user_id),
        itemId: response === 'yes' ? req.body.registration.needListItemId : null, customItemName: response === 'yes' ? req.body.registration.needListCustomItemName : '' });
    }
    const option = resolveRsvpOption(
      { votingConfig: { options: DEFAULT_RSVP_OPTIONS } },
      response
    );
    const responseKey = ordinaryCompanyEvent ? response : option?.key || response;
    await upsertInvitationResponse({
      invitationId: invitation.id,
      response,
      registrationPayload: req.body?.registration || null
    });
    await pool.execute(
      `INSERT INTO company_event_responses
       (company_event_id, user_id, response_key, response_label, response_body, source, received_at)
       VALUES (?, ?, ?, ?, ?, 'in_app', NOW())
       ON DUPLICATE KEY UPDATE
         response_key = VALUES(response_key),
         response_label = VALUES(response_label),
         response_body = VALUES(response_body),
         source = VALUES(source),
         received_at = VALUES(received_at)`,
      [Number(invitation.company_event_id), Number(invitation.user_id), responseKey, option?.label || response, response]
    );
    res.json({ ok: true, response, responseKey, responseLabel: option?.label || response });
  } catch (error) {
    next(error);
  }
};

export const listMyCompanyEvents = async (req, res, next) => {
  try {
    const userId = parsePositiveInt(req.user?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Not authenticated' } });
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
    const visible = await listEventsVisibleToUser(userId, agencyIds, { excludeSkillsGroupLinkedEvents: true });
    const events = visible
      .filter(({ row }) => !isSchoolBoundaryDashboardEvent(row) || String(row.event_type || '').toLowerCase() === 'school_last_day' || /\blast\s*day\s*of\s*school\b/i.test(row.title || ''))
      .filter(({ row }) => !['team_poll', 'direct_notice'].includes(String(row.event_type || '').toLowerCase()))
      .map(({ row, audience }) => ({
      ...mapEventRow(row, req, { myEndpoint: true }),
      audience
    }));
    const responseMap = await fetchResponseMap(events.map((event) => event.id), userId);
    const rawById = new Map(visible.map(({ row }) => [Number(row.id), row]));
    const rsvps = await loadCompanyEventRsvpMap({ eventIds: events.filter(isCompanyGathering).map(event => event.id), userId });
    res.json(events.map((event) => {
      const metadata = personalCompanyEventMetadata(rawById.get(Number(event.id)), rsvps.get(Number(event.id)), userId);
      return { ...event, ...metadata,
        myResponse: responseMap.get(`${event.id}:${userId}`) || (metadata.myRsvp ? { responseKey: metadata.myRsvp, responseLabel: metadata.myRsvp } : null) };
    }));
  } catch (error) {
    next(error);
  }
};

export const listMyCompanyEventsCalendar = async (req, res, next) => {
  try {
    const userId = parsePositiveInt(req.user?.id);
    if (!userId) return res.status(401).json({ error: { message: 'Not authenticated' } });
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);


    const placeholders = agencyIds.map(() => '?').join(', ');
    const [legacyRows] = agencyIds.length ? await pool.execute(
      `SELECT ce.*, host.organization_type AS host_organization_type, host.club_kind AS host_club_kind,
              (EXISTS (
                SELECT 1 FROM provider_school_assignments psa
                WHERE psa.school_organization_id = ce.organization_id
                  AND psa.provider_user_id = ? AND psa.is_active = TRUE
              ) OR EXISTS (
                SELECT 1 FROM client_provider_assignments cpa
                WHERE cpa.organization_id = ce.organization_id
                  AND cpa.provider_user_id = ? AND cpa.is_active = TRUE
              )) AS is_provider_school,
              EXISTS (
                SELECT 1 FROM company_event_session_providers mine
                WHERE mine.company_event_id = ce.id AND mine.provider_user_id = ?
              ) AS is_assigned_provider,
              sch.name AS school_name, sch.city AS school_city, sch.street_address AS school_address,
              sch.portal_url AS school_portal_url,
              sch.slug AS school_slug,
              sch.logo_url AS school_logo_url
       FROM company_events ce JOIN agencies host ON host.id=ce.agency_id
       LEFT JOIN agencies sch ON sch.id = ce.organization_id
       WHERE (ce.agency_id IN (${placeholders}) OR EXISTS (SELECT 1 FROM user_agencies invited_membership
         WHERE invited_membership.user_id = ? AND COALESCE(invited_membership.is_active, 1) = 1
           AND (JSON_CONTAINS(COALESCE(JSON_EXTRACT(ce.operations_json, '$.invitedAgencyIds'), JSON_ARRAY()), CAST(invited_membership.agency_id AS JSON)) OR (${companyGatheringSql('ce')} AND ce.agency_id=invited_membership.agency_id))))
         AND ce.is_active = 1 AND NOT ${companyGatheringSql('ce')} AND ce.starts_at IS NOT NULL AND ce.ends_at IS NOT NULL
         AND ce.event_type NOT IN ('team_poll', 'direct_notice')
         AND COALESCE(ce.school_event_status, 'scheduled') NOT IN ('canceled', 'cancelled')
         AND NOT EXISTS (
           SELECT 1 FROM skills_groups sg
           WHERE sg.company_event_id = ce.id AND sg.agency_id = ce.agency_id
         )
         AND (
           ce.ends_at >= NOW()
           OR JSON_EXTRACT(ce.recurrence_json, '$.frequency') IN ('weekly', 'monthly')
           OR EXISTS (
             SELECT 1 FROM company_event_session_dates upcoming
             WHERE upcoming.company_event_id = ce.id AND upcoming.ends_at >= NOW()
           )
         )
       ORDER BY CASE WHEN ${companyGatheringSql('ce')} THEN 0 ELSE 1 END, ce.starts_at ASC
       LIMIT 400`,
      [userId, userId, userId, ...agencyIds, userId]
    ) : [[]];
    const personalRows = await listCurrentCompanyGatherings({ userId });
    const rows = [...new Map([...legacyRows, ...personalRows].map(row => [Number(row.id), row])).values()];
    if (!rows.length) return res.json([]);
    const audienceMap = await fetchAudienceMap(rows.map((row) => Number(row.id)));
    const userGroupIds = await getUserGroupIds(userId);
    const [userRows] = await pool.execute('SELECT role FROM users WHERE id = ? LIMIT 1', [userId]);
    const userRole = String(userRows?.[0]?.role || '').toLowerCase();
    const rsvps = await loadCompanyEventRsvpMap({ eventIds: rows.filter(isCompanyGathering).map(row => row.id), userId });
    const acceptedOrdinary = new Set();
    const crossAgencyIds = new Set();
    for (const row of rows) {
      if (isCompanyGathering(row)) {
        if (row.starts_at && row.ends_at && !readEventOperations(row).dateToBeDecided && ['yes','maybe'].includes(rsvps.get(Number(row.id)))
          && (await resolveCompanyEventAudienceUserIds({ event: row, audience: audienceMap.get(Number(row.id)) })).includes(Number(userId))) acceptedOrdinary.add(Number(row.id));
      } else if (!agencyIds.includes(Number(row.agency_id)) && (await resolveCompanyEventAudienceUserIds({ event: row })).includes(Number(userId))) crossAgencyIds.add(Number(row.id));
    }
    const filteredRows = rows.filter((row) => {
      if (isCompanyGathering(row)) return acceptedOrdinary.has(Number(row.id));
      if (!agencyIds.includes(Number(row.agency_id))) return crossAgencyIds.has(Number(row.id));
      if (['team_poll', 'direct_notice'].includes(String(row.event_type || '').toLowerCase())) return false;
      const audience = audienceMap.get(Number(row.id));
      const inAudience = !!Number(row.is_assigned_provider) || !audience || audience.userIds.includes(userId)
        || audience.roleKeys.includes(userRole)
        || audience.groupIds.some((id) => userGroupIds.has(id));
      if (!inAudience) return false;
      const calendarOnly = CALENDAR_ONLY_SCHOOL_EVENT_CATEGORIES.has(eventTypeToCategory(row.event_type))
        || isSchoolBoundaryDashboardEvent(row);
      const staffing = parseJsonMaybe(row.staffing_config_json);
      const staffable = (staffing?.enabled && staffing?.providerSignup?.enabled !== false)
        || Number(row.outreach_table_invited) === 1;
      // Unstaffed school dates belong only to providers who currently work at that school.
      if (isSchoolPortalEventType(row.event_type) && (calendarOnly || !staffable)) {
        return !!Number(row.is_provider_school) || !!Number(row.is_assigned_provider) || !!audience;
      }
      return true;
    });
    const eventIds = filteredRows.map((r) => Number(r.id)).filter(Boolean);
    if (!eventIds.length) return res.json([]);

    const idPlaceholders = eventIds.map(() => '?').join(', ');
    const [sessionRows] = await pool.execute(
      `SELECT cesd.id AS session_date_id, cesd.company_event_id, cesd.session_date,
              cesd.starts_at, cesd.ends_at
       FROM company_event_session_dates cesd
       WHERE cesd.company_event_id IN (${idPlaceholders}) AND cesd.ends_at >= NOW()
       ORDER BY cesd.starts_at ASC`,
      eventIds
    );
    const [providerRows] = await pool.execute(
      `SELECT session_date_id, company_event_id, COUNT(*) AS approved_count
       FROM company_event_session_providers
       WHERE company_event_id IN (${idPlaceholders})
       GROUP BY session_date_id, company_event_id`,
      eventIds
    );
    const [requestRows] = await pool.execute(
      `SELECT id, company_event_id, session_date_id, status, request_type
       FROM company_event_session_provider_requests
       WHERE company_event_id IN (${idPlaceholders}) AND provider_user_id = ?`,
      [...eventIds, userId]
    );
    const [assignmentRows] = await pool.execute(
      `SELECT session_date_id, company_event_id, assignment_status
       FROM company_event_session_providers
       WHERE company_event_id IN (${idPlaceholders}) AND provider_user_id = ?`,
      [...eventIds, userId]
    );

    const approvedBySession = new Map();
    for (const r of providerRows || []) {
      approvedBySession.set(`${r.company_event_id}:${r.session_date_id}`, Number(r.approved_count || 0));
    }
    const myRequestBySession = new Map();
    for (const r of requestRows || []) {
      myRequestBySession.set(`${r.company_event_id}:${r.session_date_id}`, {
        id: Number(r.id),
        status: String(r.status || 'pending'),
        requestType: String(r.request_type || 'regular')
      });
    }
    const myAssignmentBySession = new Map();
    for (const r of assignmentRows || []) {
      myAssignmentBySession.set(`${r.company_event_id}:${r.session_date_id}`, {
        assignmentStatus: String(r.assignment_status || 'draft')
      });
    }

    const sessionsByEvent = new Map();
    for (const s of sessionRows || []) {
      const eid = Number(s.company_event_id);
      const sid = Number(s.session_date_id);
      const key = `${eid}:${sid}`;
      const list = sessionsByEvent.get(eid) || [];
      list.push({
        sessionDateId: sid,
        sessionDate: s.session_date,
        startsAt: s.starts_at,
        endsAt: s.ends_at,
        approvedProvidersCount: approvedBySession.get(key) || 0,
        myRequest: myRequestBySession.get(key) || null,
        myAssignment: myAssignmentBySession.get(key) || null
      });
      sessionsByEvent.set(eid, list);
    }

    const events = filteredRows.map((row) => {
      const base = mapEventRow(row, req, { myEndpoint: true });
      const eid = Number(row.id);
      const eventType = String(row.event_type || '').toLowerCase();
      const isSchoolEvent = isSchoolPortalEventType(eventType);
      const calendarOnly = CALENDAR_ONLY_SCHOOL_EVENT_CATEGORIES.has(eventTypeToCategory(eventType))
        || isSchoolBoundaryDashboardEvent(row);
      const staffingRequestable =
        !calendarOnly && eventType !== 'skills_group' &&
        !!(base.staffingConfig?.enabled && base.staffingConfig?.providerSignup?.enabled !== false);
      const sessions = (sessionsByEvent.get(eid) || []).map((sess) => {
        const minProviders = Number.isFinite(Number(base.staffingConfig?.minProvidersPerSession))
          ? Math.max(0, Number(base.staffingConfig.minProvidersPerSession))
          : staffingRequestable || isSchoolEvent
            ? 1
            : 0;
        return {
          ...sess,
          requiredProviders: minProviders
        };
      });
      return {
        ...base,
        ...personalCompanyEventMetadata(row, rsvps.get(eid), userId),
        ...(isCompanyGathering(row) ? { myResponse: { responseKey: rsvps.get(eid), responseLabel: rsvps.get(eid) }, calendarStatus: rsvps.get(eid) === 'maybe' ? 'tentative' : 'confirmed' } : {}),
        isSchoolPortalEvent: isSchoolEvent,
        calendarOnly,
        schoolName: row.school_name ? String(row.school_name).trim() : null,
        schoolCity: row.school_city || null, schoolAddress: row.school_address || null,
        schoolSlug: String(row.school_portal_url || row.school_slug || '').trim() || null,
        schoolLogoUrl: row.school_logo_url ? String(row.school_logo_url).trim() : null,
        districtName: row.district_name ? String(row.district_name).trim() : null,
        isDistrictOutreach:
          eventType === 'school_outreach' &&
          (row.organization_id == null || row.organization_id === '') &&
          !!String(row.district_name || '').trim(),
        isGeneralOutreach:
          eventType === 'school_outreach' &&
          (row.organization_id == null || row.organization_id === '') &&
          !String(row.district_name || '').trim(),
        sessions,
        canRequestOutreachShift:
          !calendarOnly && ((isSchoolEvent &&
            (!!(row.outreach_table_invited === 1 || row.outreach_table_invited === true) ||
              !!(base.staffingConfig?.enabled && base.staffingConfig?.providerSignup?.enabled !== false))) ||
          staffingRequestable)
      };
    });

    res.json(events);
  } catch (error) {
    next(error);
  }
};

async function dismissPollNotification(eventId, userId) {
  try {
    await pool.execute(`UPDATE notifications SET is_read = TRUE, read_at = NOW(), is_resolved = TRUE,
      dismissed_at = NOW(), requires_follow_up = FALSE
      WHERE user_id = ? AND related_entity_type = 'company_event' AND related_entity_id = ? AND type = 'company_event_message'`, [userId, eventId]);
  } catch (error) { console.warn('Poll reply saved; notification dismissal failed:', error.code); }
}

export const respondToMyCompanyEvent = async (req, res, next) => {
  try {
    const userId = parsePositiveInt(req.user?.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!userId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
    const visible = await listEventsVisibleToUser(userId, agencyIds, { excludeSkillsGroupLinkedEvents: true });
    const target = visible.find(({ row }) => Number(row.id) === eventId);
    if (!target) return res.status(404).json({ error: { message: 'Company event not found' } });

    const event = mapEventRow(target.row, req, { myEndpoint: true });
    if (isCompanyGathering(target.row) && (target.row.rsvp_mode !== 'custom_vote' || req.body?.response !== undefined)) {
      const response = normalizeCompanyEventRsvp(req.body?.response ?? req.body?.responseKey);
      if (!response) return res.status(400).json({ error: { message: 'Choose Yes, No, or Maybe' } });
      if (!personalCompanyEventMetadata(target.row, response, userId).canRsvp) return res.status(409).json({ error: { message: 'RSVP for this event is closed. Contact the organizer to make a change.' } });
      if (target.row.potluck_enabled && response !== 'yes') await saveStaffPotluckContribution({ eventId, agencyId: event.agencyId, userId, itemId: null, customItemName: '' });
      const responseLabel = { yes: 'Yes', no: 'No', maybe: 'Maybe' }[response];
      await pool.execute(`INSERT INTO company_event_responses
        (company_event_id,user_id,response_key,response_label,response_body,source,received_at)
        VALUES (?,?,?,?,?,'in_app',NOW()) ON DUPLICATE KEY UPDATE response_key=VALUES(response_key),
        response_label=VALUES(response_label),response_body=VALUES(response_body),source='in_app',received_at=NOW()`,
      [eventId,userId,response,responseLabel,String(req.body?.notes || response).slice(0,2000)]);
      await pool.execute('UPDATE company_event_invitations SET response=?,responded_at=NOW() WHERE company_event_id=? AND user_id=?', [response,eventId,userId]);
      await dismissPollNotification(eventId,userId);
      return res.json({ ok: true, response, myRsvp: response, responseKey: response, responseLabel });
    }
    if (!event.votingConfig.enabled) {
      return res.status(400).json({ error: { message: 'RSVP/Voting is not enabled for this event' } });
    }
    if (pollClosedAt(event)) {
      return res.status(400).json({ error: { message: 'Voting is closed for this event' } });
    }
    if (!event.votingConfig.loginSplashEnabled && !pollUsesInternal(event.votingConfig) && !target.row.participated && !await hasPollEmailInvitation(eventId, userId)) return res.status(400).json({ error: { message: 'Online voting is not available for this poll.' } });
    const reply=req.body?.responseKey||req.body?.response||'';
    const parsed = parseResponseInput(reply, event.votingConfig.options)||unmatchedPollReply(reply,event.votingConfig.allowOther);
    if (!parsed) {
      return res.status(400).json({ error: { message: 'Invalid response option' } });
    }

    await saveStaffPollVote({ eventId, agencyId: event.agencyId, userId, response: parsed, source: 'in_app' });
    await dismissPollNotification(eventId, userId);
    res.json({ ok: true, responseKey: parsed.key, responseLabel: parsed.label });
  } catch (error) {
    next(error);
  }
};

async function resolveIcsEventForUser({ eventId, userId, req }) {
  const agencyIds = await resolveScopedAgencyIdsForMyDashboard(req);
  const visible = await listEventsVisibleToUser(userId, agencyIds, { excludeSkillsGroupLinkedEvents: true });
  const target = visible.find(({ row }) => Number(row.id) === Number(eventId));
  return target?.row || null;
}

export const downloadCompanyEventIcsForMe = async (req, res, next) => {
  try {
    const userId = parsePositiveInt(req.user?.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!userId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    const row = await resolveIcsEventForUser({ eventId, userId, req });
    if (!row) return res.status(404).json({ error: { message: 'Company event not found' } });
    const event = mapEventRow(row, req, { myEndpoint: true });
    const ics = buildEventIcs(event);
    if (!ics) return res.status(409).json({ error: { message: 'Choose the event date and time before adding it to a calendar' } });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="company-event-${event.id}.ics"`);
    res.send(ics);
  } catch (error) {
    next(error);
  }
};

export const downloadCompanyEventIcsForAgency = async (req, res, next) => {
  try {
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId))) {
      return res.status(403).json({ error: { message: 'Not authorized for this agency' } });
    }
    const row = await loadEventByIdForAgency(eventId, agencyId);
    if (!row) return res.status(404).json({ error: { message: 'Company event not found' } });
    const event = mapEventRow(row, req);
    const ics = buildEventIcs(event);
    if (!ics) return res.status(409).json({ error: { message: 'Choose the event date and time before adding it to a calendar' } });
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="company-event-${event.id}.ics"`);
    res.send(ics);
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventTemplates = async (req, res, next) => {
  try {
    await assertEventCommunicationManager(req);
    const agencyId = parsePositiveInt(req.params.id);
    if (!agencyId) return res.status(400).json({ error: { message: 'Invalid agency id' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const [rows] = await pool.execute(
      `SELECT id, name, title_template, message_template, is_active, updated_at
       FROM company_event_message_templates
       WHERE agency_id = ?
       ORDER BY is_active DESC, name ASC`,
      [agencyId]
    );
    res.json((rows || []).map((row) => ({
      id: Number(row.id),
      name: row.name,
      titleTemplate: row.title_template,
      messageTemplate: row.message_template,
      isActive: !!row.is_active,
      updatedAt: row.updated_at
    })));
  } catch (error) {
    next(error);
  }
};

export const createCompanyEventTemplate = async (req, res, next) => {
  try {
    assertConversaTeamManager(req.user);
    const agencyId = parsePositiveInt(req.params.id);
    const userId = parsePositiveInt(req.user?.id);
    if (!agencyId || !userId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const titleTemplate = String(req.body?.titleTemplate || '').trim().slice(0, 255);
    const messageTemplate = String(req.body?.messageTemplate || '').trim();
    const isActive = req.body?.isActive !== false;
    if (!name || !titleTemplate || !messageTemplate) {
      return res.status(400).json({ error: { message: 'name, titleTemplate and messageTemplate are required' } });
    }
    const [result] = await pool.execute(
      `INSERT INTO company_event_message_templates
       (agency_id, name, title_template, message_template, is_active, created_by_user_id, updated_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [agencyId, name, titleTemplate, messageTemplate, isActive ? 1 : 0, userId, userId]
    );
    res.status(201).json({ id: Number(result.insertId), ok: true });
  } catch (error) {
    next(error);
  }
};

export const updateCompanyEventTemplate = async (req, res, next) => {
  try {
    assertConversaTeamManager(req.user);
    const agencyId = parsePositiveInt(req.params.id);
    const templateId = parsePositiveInt(req.params.templateId);
    const userId = parsePositiveInt(req.user?.id);
    if (!agencyId || !templateId || !userId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const name = String(req.body?.name || '').trim().slice(0, 120);
    const titleTemplate = String(req.body?.titleTemplate || '').trim().slice(0, 255);
    const messageTemplate = String(req.body?.messageTemplate || '').trim();
    const isActive = req.body?.isActive !== false;
    if (!name || !titleTemplate || !messageTemplate) {
      return res.status(400).json({ error: { message: 'name, titleTemplate and messageTemplate are required' } });
    }
    const [result] = await pool.execute(
      `UPDATE company_event_message_templates
       SET name = ?, title_template = ?, message_template = ?, is_active = ?, updated_by_user_id = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND agency_id = ?`,
      [name, titleTemplate, messageTemplate, isActive ? 1 : 0, userId, templateId, agencyId]
    );
    if (!result?.affectedRows) return res.status(404).json({ error: { message: 'Template not found' } });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
};

export const deleteCompanyEventTemplate = async (req, res, next) => {
  try {
    assertConversaTeamManager(req.user);
    const agencyId = parsePositiveInt(req.params.id);
    const templateId = parsePositiveInt(req.params.templateId);
    if (!agencyId || !templateId) return res.status(400).json({ error: { message: 'Invalid request' } });
    if (!(await userHasAgencyAccess(req, agencyId)) || !(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Admin/staff access required' } });
    }
    const [result] = await pool.execute(
      'DELETE FROM company_event_message_templates WHERE id = ? AND agency_id = ?',
      [templateId, agencyId]
    );
    if (!result?.affectedRows) return res.status(404).json({ error: { message: 'Template not found' } });
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
};

export const processCompanyEventResponseReminders = async () => {
  await processCompanyEventInvitationReminders({ resolveRecipientIds: event => resolveRecipientUserIds(event.agency_id, event.id) });
  const [rows] = await pool.execute(`SELECT * FROM company_events WHERE is_active = 1 AND voting_closed_at IS NULL
    AND JSON_EXTRACT(voting_config_json, '$.enabled') = TRUE AND JSON_EXTRACT(reminder_config_json, '$.enabled') = TRUE ORDER BY starts_at ASC LIMIT 300`);
  for (const row of rows || []) {
    if (isServiceProgramEventType(row.event_type) || isSchoolPortalEventType(row.event_type)) continue;
    const event = mapEventRow(row, null), due = duePollFollowup(event);
    if (!due) continue;
    const manager = await User.findById(row.updated_by_user_id || row.created_by_user_id);
    if (!canManageConversaTeam(manager) && !await isEventCoordinator({ userId: manager?.id, agencyId: row.agency_id, eventId: row.id })) continue;
    try {
      await withPollFollowupLock(event.id, async () => {
        const fresh = await loadEventByIdForAgency(event.id, event.agencyId);
        if (!fresh || pollClosedAt(fresh) || !parseReminderConfig(parseJsonMaybe(fresh.reminder_config_json)).enabled) return;
        const current = mapEventRow(fresh, null), stillDue = duePollFollowup(current);
        if (stillDue?.key !== due.key) return;
        const audience = await getAudienceForEvent(event.id), requested = new Set(await resolveRecipientUserIds(event.agencyId, event.id, audience));
        const users = (await pollUsersForEvent(fresh)).filter(user => requested.has(Number(user.id)));
        const plan = await preparePollDelivery({ agencyId: event.agencyId, eventId: event.id, event: current, users, followup: true, occurrenceKey: due.key, dueAt: due.at });
        plan.sendSms = plan.sendSms && current.reminderConfig.channels.sms;
        plan.sendInternal = plan.sendInternal && current.reminderConfig.channels.inApp;
        await executePollDelivery(plan, Number(manager.id));
      });
    } catch (error) { console.warn('Staff poll follow-up:', event.id, error.code || error.status || 'send_failed'); }
  }
};

export const handleCompanyEventInbound = async ({ from, to, body, smsTopicEventId = null, topicResponse = null }) => {
  const agencyId = await findAgencyByCompanyEventShortCode(to);
  if (!agencyId) return null;

  let sender;
  try { sender = await getSmsSender(to); } catch { return null; }
  if (Number(sender.agency_id) !== agencyId || validateSmsRegistration(sender.registration).length
      || !sender.registration.purposes.includes('polling') || sender.registration.purposes.some(p => !['polling', 'workforce'].includes(p))) return null;
  const activeEvents = await getActiveSmsVotingEvents(agencyId);
  let user = await findAgencyUserByPhone(agencyId, from);
  const matches = new Map(user ? [[Number(user.id),user]] : []);
  for (const row of activeEvents) {
    if (!linkedCompanyEventId(row) || smsTopicEventId && Number(row.id) !== Number(smsTopicEventId)) continue;
    for (const candidate of (await linkedCompanyEventPollAudience({ poll: row })).users) {
      if (teamMemberPhone(candidate) === MessageLog.normalizePhone(from)) matches.set(Number(candidate.id), candidate);
    }
  }
  if (matches.size > 1) return {handled:true,agencyId,responseMessage:'This phone is shared by more than one invited account. Please sign in to cast your vote.'};
  if (matches.size === 1) user = [...matches.values()][0];
  if (!user || teamMemberPhone(user) !== MessageLog.normalizePhone(from)) return null;
  if (!(await teamSmsEligibility(user, { agencyId, from: to })).eligible) return null;
  const eligibleEvents = [];
  for (const row of activeEvents) {
    if (smsTopicEventId && Number(row.id) !== Number(smsTopicEventId)) continue;
    if (await isCompanyEventSmsMuted(row.id, from)) continue;
    const audience = await getAudienceForEvent(row.id);
    const allowed = linkedCompanyEventId(row) ? (await linkedCompanyEventPollAudience({ poll: row, audience })).userIds.includes(Number(user.id))
      : await userIsInAudience({ userId: Number(user.id), audience });
    if (allowed) {
      const event = mapEventRow(row, null);
      if (pollClosedAt(event)) continue;
      event.smsTopicCode = shortPollReplyCode(await getCompanyEventSmsTopic(event.id, agencyId));
      eligibleEvents.push(event);
    }
  }
  const selected = selectCompanyEventVote(eligibleEvents, topicResponse || body);
  if (!selected) return null;
  if (selected.ambiguous) return { handled: true, agencyId, responseMessage: `Reply with "<code> <option>". Active codes: ${selected.codes.join(', ')}` };
  const targetEvent = selected.event;
  const responseToken = selected.response;

  const audience = await getAudienceForEvent(targetEvent.id);
  const allowed = linkedCompanyEventId(targetEvent) ? (await linkedCompanyEventPollAudience({ poll: targetEvent, audience })).userIds.includes(Number(user.id))
    : await userIsInAudience({ userId: Number(user.id), audience });
  if (!allowed) return null;

  const parsed = parseResponseInput(responseToken, targetEvent.votingConfig.options)||unmatchedPollReply(responseToken,targetEvent.votingConfig.allowOther);
  const eventMuteInstruction = `Reply ${targetEvent.smsTopicCode} to turn off texts about this event.`;
  if (!parsed) {
    return { handled: true, agencyId, eventId: targetEvent.id, responseMessage: `${await companyEventSmsInstructions(targetEvent)}\n${eventMuteInstruction}` };
  }

  try {
    await saveStaffPollVote({ eventId: targetEvent.id, agencyId, userId: Number(user.id), response: parsed, source: 'sms', fromNumber: MessageLog.normalizePhone(from) || from });
  } catch (error) {
    if (error.code !== 'poll_closed') throw error;
    return { handled: true, agencyId, eventId: targetEvent.id, responseMessage: 'Voting has closed. Your previous response is unchanged.' };
  }
  await dismissPollNotification(targetEvent.id, Number(user.id));
  await recordCompanyEventPollSmsResponse({ eventId: targetEvent.id, userId: user.id, responseKey: parsed.key });
  const acknowledgment = parsed.key === '__UNCLASSIFIED__' ? 'Thanks! Your reply was saved for the organizer to review.' : `Thanks! Recorded: ${parsed.label}.`;
  return { handled: true, agencyId, eventId: targetEvent.id, responseMessage: `${acknowledgment} ${eventMuteInstruction}` };
};

/**
 * Public endpoint: POST /company-events/public/:id/register
 * Self-registration for a company event (no invitation token required).
 * Looks up the user by email, upserts an invitation record, and saves registration details.
 */
export const registerForCompanyEventPublic = async (req, res, next) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isSafeInteger(eventId) || eventId <= 0) return res.status(400).json({ error: { message: 'Invalid event id' } });
    const [rows] = await pool.execute('SELECT * FROM company_events WHERE id = ? LIMIT 1', [eventId]);
    assertEventRegistrationOpen(rows[0]);
    const smsConsentDisclosure = await getCompanyEventSmsConsentDetails(rows[0]);
    const result = await registerPublicEventGuest({ eventId, body: req.body || {}, consentDetails: smsConsentDisclosure });
    let smsConsentStatus = null;
    let smsConsentPath = null;
    if (req.body?.smsConsent === false) {
      await revokeCompanyEventGuestSms({ eventId, guestRegistrationId: result.guestRegistrationId });
      smsConsentStatus = 'suppressed';
    }
    if (result.input.smsConsent) {
      try {
        const enrolled = await enrollCompanyEventGuestSms({ eventId, agencyId: result.event.agency_id,
          phone: result.input.phone, guestRegistrationId: result.guestRegistrationId,
          evidence: { consented: true, source: 'event_registration', reference: `event:${eventId}:guest:${result.guestRegistrationId}`,
            disclosure: smsConsentDisclosure?.disclosure, consentText: smsConsentDisclosure?.disclosure,
            capturedAt: new Date().toISOString() } });
        smsConsentStatus = enrolled.status;
        smsConsentPath = enrolled.consentPath || null;
      } catch (error) {
        smsConsentStatus = 'error';
        console.warn('[event-registration] SMS enrollment unavailable', { eventId, code: error.code });
      }
    }
    res.json({ ok: true, matched: false, response: result.response, managementToken: result.managementToken, smsConsentStatus, smsConsentPath, checkedInAt: result.checkedInAt, checkedOutAt: result.checkedOutAt });
  } catch (error) {
    if (error.status || error.statusCode) return res.status(error.status || error.statusCode).json({ error: { message: error.message } });
    next(error);
  }
};

/**
 * Public (no-auth) endpoint: GET /company-events/public/:id
 * Returns enough event detail + branding to render a public event landing page.
 * Intentionally omits any PII or internal-only fields.
 */
export const getCompanyEventPublic = async (req, res, next) => {
  try {
    const eventId = Number(req.params.id);
    if (!Number.isFinite(eventId) || eventId <= 0) {
      return res.status(400).json({ error: { message: 'Invalid event id' } });
    }

    const [rows] = await pool.execute(
      `SELECT
         ce.id, ce.agency_id, ce.operations_json, ce.is_active, ce.school_event_status, ce.public_registration_status, ce.title, ce.event_type, ce.description, ce.splash_content,
         ce.starts_at, ce.ends_at, ce.timezone, ce.rsvp_deadline, ce.employee_report_time,
         ce.rsvp_mode,
         ce.event_location_name, ce.event_location_address, ce.event_location_phone,
         ce.public_age_min, ce.public_age_max, ce.public_session_label, ce.public_session_date_range, ce.public_session_time,
         ce.medicaid_eligible, ce.cash_eligible,
         ce.program_cost_billing_mode, ce.program_cost_dollars, ce.per_session_cost_dollars,
         ce.guest_policy, ce.family_provision_note, ce.organizer_providing_json,
         ce.event_image_url, ce.event_image_urls_json, ce.public_hero_image_url, ce.public_hero_focal_point,
         ce.registration_form_url, ce.potluck_enabled,
         ce.organization_id,
         a.name AS agency_name,
         a.slug AS billing_agency_slug,
         a.logo_path AS agency_logo_path,
         a.color_palette AS agency_color_palette,
         a.theme_settings AS agency_theme_settings,
         a.portal_url AS agency_portal_url,
         prog_ce.slug AS program_org_slug_from_ce,
         prog_sg.slug AS program_org_slug_from_sg
       FROM company_events ce
       JOIN agencies a ON a.id = ce.agency_id
       LEFT JOIN agencies prog_ce ON prog_ce.id = ce.organization_id
       LEFT JOIN skills_groups sg ON sg.company_event_id = ce.id AND sg.agency_id = ce.agency_id
       LEFT JOIN agencies prog_sg ON prog_sg.id = sg.skill_builders_program_organization_id
       WHERE ce.id = ? AND ce.is_active = 1
       LIMIT 1`,
      [eventId]
    );

    if (!rows.length || rows[0].school_event_status === 'canceled' ||
        (!req.companyEventStaffLink && !readEventOperations(rows[0]).publicRegistrationEnabled)) {
      return res.status(404).json({ error: { message: 'Event page is not available' } });
    }
    const smsConsentDisclosure = req.companyEventStaffLink ? null : await getCompanyEventSmsConsentDetails(rows[0]);

    // Also look up any active digital registration form locked to this event.
    const [formRows] = await pool.execute(
      `SELECT public_key, title FROM intake_links
       WHERE company_event_id = ? AND is_active = 1
       ORDER BY updated_at DESC LIMIT 1`,
      [eventId]
    );

    const [needRows] = await pool.execute(
      `SELECT id, item_name, item_category, item_notes, claimed_by_user_id, claimed_by_guest_email
       FROM company_event_need_list_items
       WHERE company_event_id = ?
       ORDER BY created_at ASC, id ASC`,
      [eventId]
    );

    if (!rows.length) {
      return res.status(404).json({ error: { message: 'Event not found or not active' } });
    }

    const row = rows[0];
    const logoRaw = String(row.agency_logo_path || '').trim();
    const uploadsBase = String(process.env.UPLOADS_BASE_URL || '').replace(/\/$/, '');
    const logoUrl = logoRaw
      ? (logoRaw.startsWith('http') ? logoRaw : `${uploadsBase}/${logoRaw.replace(/^\//, '')}`)
      : '';

    const eventTypeNorm = String(row.event_type || 'company_event').trim().toLowerCase();
    const slugFromCe = String(row.program_org_slug_from_ce || '').trim().toLowerCase();
    const slugFromSg = String(row.program_org_slug_from_sg || '').trim().toLowerCase();
    const programPortalSlug = slugFromCe || slugFromSg || '';
    const agencyPortalSlug = String(row.billing_agency_slug || '').trim().toLowerCase();
    const isProgramStylePublicLandingEventType = (t) => {
      if (t === 'skills_group') return true;
      if (t === 'guardian_program_class') return true;
      if (t.startsWith('program_')) return true;
      return false;
    };
    const hasProgramLanding = !!(
      agencyPortalSlug &&
      programPortalSlug &&
      isProgramStylePublicLandingEventType(eventTypeNorm)
    );

    res.json({
      staff: req.companyEventStaffLink ? { requiresSignIn: true } : undefined,
      canonicalUrl: companyEventPageUrl(row) ? `${companyEventPageUrl(row)}?register=1` : null,
      smsConsentDisclosure,
      publicRouting: {
        agencyPortalSlug: agencyPortalSlug || null,
        programPortalSlug: programPortalSlug || null,
        hasProgramLanding,
        programEventsPath: hasProgramLanding
          ? `/${agencyPortalSlug}/programs/${programPortalSlug}/events`
          : null
      },
      event: {
        id: Number(row.id),
        publicRegistrationEnabled: readEventOperations(row).publicRegistrationEnabled,
        attendeeSmsEnabled: readEventOperations(row).attendeeSmsEnabled,
        attendeeCheckInEnabled: readEventOperations(row).attendeeCheckInEnabled,
        publicRegistrationStatus: row.public_registration_status || 'open',
        title: row.title || '',
        eventType: row.event_type || 'company_event',
        description: row.description || '',
        splashContent: row.splash_content || '',
        startsAt: row.starts_at || null,
        endsAt: row.ends_at || null,
        timezone: row.timezone || 'UTC',
        outreachTripId: req.companyEventStaffLink ? Number(readEventOperations(row).outreachTripId) || null : undefined,
        employeeReportTime: req.companyEventStaffLink && row.employee_report_time ? String(row.employee_report_time).slice(0, 5) : undefined,
        rsvpDeadline: row.rsvp_deadline || null,
        rsvpMode: String(row.rsvp_mode || 'none').trim().toLowerCase(),
        locationName: row.event_location_name || '',
        locationAddress: row.event_location_address || '',
        locationPhone: row.event_location_phone || '',
        publicAgeMin: row.public_age_min != null ? Number(row.public_age_min) : null,
        publicAgeMax: row.public_age_max != null ? Number(row.public_age_max) : null,
        publicSessionLabel: row.public_session_label ? String(row.public_session_label).trim() : '',
        publicSessionDateRange: row.public_session_date_range ? String(row.public_session_date_range).trim() : '',
        publicSessionTime: row.public_session_time ? String(row.public_session_time).trim() : '',
        medicaidEligible: !!(row.medicaid_eligible === 1 || row.medicaid_eligible === true),
        cashEligible: !!(row.cash_eligible === 1 || row.cash_eligible === true),
        programCostBillingMode: String(row.program_cost_billing_mode || 'total').trim(),
        programCostDollars: row.program_cost_dollars != null ? Number(row.program_cost_dollars) : null,
        perSessionCostDollars: row.per_session_cost_dollars != null ? Number(row.per_session_cost_dollars) : null,
        guestPolicy: row.guest_policy || 'staff_only',
        familyProvisionNote: row.family_provision_note || '',
        organizerProviding: (() => { const p = parseJsonMaybe(row.organizer_providing_json); return Array.isArray(p) ? p : []; })(),
        eventImageUrl: row.event_image_url || '',
        eventImageUrls: (() => { const p = parseJsonMaybe(row.event_image_urls_json); return Array.isArray(p) ? p : []; })(),
        publicHeroImageUrl: row.public_hero_image_url || '',
        publicHeroFocalPoint: row.public_hero_focal_point ? String(row.public_hero_focal_point).trim() : '',
        registrationFormUrl: row.registration_form_url || '',
        potluckEnabled: !!(row.potluck_enabled === 1 || row.potluck_enabled === true),
        needListItems: (needRows || []).map((n) => ({
          isOpenRequest: String(n.item_notes || '').trim().toUpperCase().startsWith(OPEN_REQUEST_MARKER),
          id: Number(n.id),
          itemName: String(n.item_name || ''),
          itemCategory: String(n.item_category || '').trim().toLowerCase() || '',
          itemNotes: String(n.item_notes || '')
            .replace(new RegExp(`^${OPEN_REQUEST_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '')
            .trim(),
          claimed: n.claimed_by_user_id != null || !!String(n.claimed_by_guest_email || '').trim()
        })),
        availableNeedListItems: (needRows || [])
          .filter((n) => n.claimed_by_user_id == null && !String(n.claimed_by_guest_email || '').trim())
          .map((n) => ({
            isOpenRequest: String(n.item_notes || '').trim().toUpperCase().startsWith(OPEN_REQUEST_MARKER),
            id: Number(n.id),
            itemName: String(n.item_name || ''),
            itemCategory: String(n.item_category || '').trim().toLowerCase() || '',
            itemNotes: String(n.item_notes || '')
              .replace(new RegExp(`^${OPEN_REQUEST_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`, 'i'), '')
              .trim()
          })),
        agencyName: row.agency_name || '',
        registrationFormPublicKey: formRows.length ? String(formRows[0].public_key || '') : '',
        registrationFormTitle: formRows.length ? String(formRows[0].title || '') : ''
      },
      branding: {
        agencyName: row.agency_name || '',
        logoUrl,
        portalUrl: row.agency_portal_url || '',
        colorPalette: (() => {
          try { return row.agency_color_palette ? JSON.parse(row.agency_color_palette) : null; } catch { return null; }
        })(),
        themeSettings: (() => {
          try { return row.agency_theme_settings ? JSON.parse(row.agency_theme_settings) : null; } catch { return null; }
        })()
      }
    });
  } catch (error) {
    next(error);
  }
};

export const listCompanyEventSessionSurveys = async (req, res, next) => {
  try {
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Insufficient role to manage company events' } });
    }
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    if (!agencyId || !eventId) return res.status(400).json({ error: { message: 'Invalid agency/event id' } });
    const hasAccess = await userHasAgencyAccess(req, agencyId);
    if (!hasAccess) return res.status(403).json({ error: { message: 'Access denied for this agency' } });
    const existing = await loadEventByIdForAgency(eventId, agencyId);
    if (!existing) return res.status(404).json({ error: { message: 'Event not found' } });

    const [sessionRows] = await pool.execute(
      `SELECT id, session_date, starts_at, ends_at, timezone
       FROM company_event_session_dates
       WHERE company_event_id = ?
       ORDER BY session_date ASC, starts_at ASC, id ASC`,
      [eventId]
    );
    const [attachmentRows] = await pool.execute(
      `SELECT
         ces.id,
         ces.company_event_id,
         ces.session_date_id,
         ces.survey_id,
         ces.created_at,
         s.title AS survey_title,
         s.is_active AS survey_is_active,
         s.is_anonymous AS survey_is_anonymous,
         s.is_scored AS survey_is_scored,
         s.questions_json AS survey_questions_json,
         sd.session_date,
         sd.starts_at,
         sd.ends_at
       FROM company_event_session_surveys ces
       JOIN surveys s ON s.id = ces.survey_id
       LEFT JOIN company_event_session_dates sd ON sd.id = ces.session_date_id
       WHERE ces.company_event_id = ?
         AND s.agency_id = ?
       ORDER BY COALESCE(sd.session_date, '9999-12-31') ASC, ces.id ASC`,
      [eventId, agencyId]
    );

    res.json({
      sessionDates: (sessionRows || []).map((r) => ({
        id: Number(r.id),
        sessionDate: r.session_date,
        startsAt: r.starts_at,
        endsAt: r.ends_at,
        timezone: r.timezone || 'UTC'
      })),
      attachments: (attachmentRows || []).map((r) => ({
        id: Number(r.id),
        companyEventId: Number(r.company_event_id),
        sessionDateId: r.session_date_id != null ? Number(r.session_date_id) : null,
        surveyId: Number(r.survey_id),
        surveyTitle: String(r.survey_title || ''),
        surveyIsActive: !!Number(r.survey_is_active),
        surveyIsAnonymous: !!Number(r.survey_is_anonymous),
        surveyIsScored: !!Number(r.survey_is_scored),
        surveyQuestions: Array.isArray(parseJsonMaybe(r.survey_questions_json))
          ? parseJsonMaybe(r.survey_questions_json)
          : [],
        sessionDate: r.session_date || null,
        startsAt: r.starts_at || null,
        endsAt: r.ends_at || null,
        createdAt: r.created_at || null
      }))
    });
  } catch (error) {
    next(error);
  }
};

export const attachCompanyEventSessionSurvey = async (req, res, next) => {
  try {
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Insufficient role to manage company events' } });
    }
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const surveyId = parsePositiveInt(req.body?.surveyId);
    const sessionDateId = req.body?.sessionDateId == null || req.body?.sessionDateId === ''
      ? null
      : parsePositiveInt(req.body?.sessionDateId);
    if (!agencyId || !eventId || !surveyId) {
      return res.status(400).json({ error: { message: 'agencyId, eventId, and surveyId are required' } });
    }
    if (req.body?.sessionDateId != null && req.body?.sessionDateId !== '' && !sessionDateId) {
      return res.status(400).json({ error: { message: 'Invalid sessionDateId' } });
    }
    const hasAccess = await userHasAgencyAccess(req, agencyId);
    if (!hasAccess) return res.status(403).json({ error: { message: 'Access denied for this agency' } });
    const existingEvent = await loadEventByIdForAgency(eventId, agencyId);
    if (!existingEvent) return res.status(404).json({ error: { message: 'Event not found' } });
    const [surveyRows] = await pool.execute(
      'SELECT id FROM surveys WHERE id = ? AND agency_id = ? LIMIT 1',
      [surveyId, agencyId]
    );
    if (!surveyRows?.length) return res.status(404).json({ error: { message: 'Survey not found for this agency' } });
    if (sessionDateId) {
      const [sessionRows] = await pool.execute(
        'SELECT id FROM company_event_session_dates WHERE id = ? AND company_event_id = ? LIMIT 1',
        [sessionDateId, eventId]
      );
      if (!sessionRows?.length) return res.status(404).json({ error: { message: 'Session date not found for this event' } });
    }
    const [dupeRows] = await pool.execute(
      `SELECT id
       FROM company_event_session_surveys
       WHERE company_event_id = ?
         AND survey_id = ?
         AND ((session_date_id IS NULL AND ? IS NULL) OR session_date_id = ?)
       LIMIT 1`,
      [eventId, surveyId, sessionDateId, sessionDateId]
    );
    if (dupeRows?.length) return res.json({ ok: true, id: Number(dupeRows[0].id), duplicate: true });

    const [result] = await pool.execute(
      `INSERT INTO company_event_session_surveys (company_event_id, session_date_id, survey_id)
       VALUES (?, ?, ?)`,
      [eventId, sessionDateId, surveyId]
    );
    res.status(201).json({ ok: true, id: Number(result.insertId), duplicate: false });
  } catch (error) {
    next(error);
  }
};

export const detachCompanyEventSessionSurvey = async (req, res, next) => {
  try {
    if (!(await userCanManageCompanyEventsAsync(req))) {
      return res.status(403).json({ error: { message: 'Insufficient role to manage company events' } });
    }
    const agencyId = parsePositiveInt(req.params.id);
    const eventId = parsePositiveInt(req.params.eventId);
    const attachmentId = parsePositiveInt(req.params.attachmentId);
    if (!agencyId || !eventId || !attachmentId) {
      return res.status(400).json({ error: { message: 'Invalid agency/event/attachment id' } });
    }
    const hasAccess = await userHasAgencyAccess(req, agencyId);
    if (!hasAccess) return res.status(403).json({ error: { message: 'Access denied for this agency' } });
    const existingEvent = await loadEventByIdForAgency(eventId, agencyId);
    if (!existingEvent) return res.status(404).json({ error: { message: 'Event not found' } });

    const [result] = await pool.execute(
      `DELETE ces
       FROM company_event_session_surveys ces
       JOIN surveys s ON s.id = ces.survey_id
       WHERE ces.id = ?
         AND ces.company_event_id = ?
         AND s.agency_id = ?`,
      [attachmentId, eventId, agencyId]
    );
    if (!Number(result?.affectedRows || 0)) {
      return res.status(404).json({ error: { message: 'Attachment not found' } });
    }
    res.json({ ok: true });
  } catch (error) {
    next(error);
  }
};

// Super-admin utility: duplicate a company event into another agency (and optionally another
// affiliated program organization). Creates an INACTIVE copy so it will not surface on the
// target agency's live calendars until a manager turns it on. Audiences are not copied because
// user/group ids are agency-scoped and would not resolve on the target tenant.
export const copyCompanyEventToTarget = async (req, res, next) => {
  try {
    if (String(req.user?.role || '').toLowerCase() !== 'super_admin') {
      return res.status(403).json({ error: { message: 'Super admin only' } });
    }
    const sourceAgencyId = parsePositiveInt(req.params.id);
    const sourceEventId = parsePositiveInt(req.params.eventId);
    const targetAgencyId = parsePositiveInt(req.body?.targetAgencyId);
    const rawTargetOrgId = req.body?.targetOrganizationId;
    const targetOrganizationId = rawTargetOrgId === null || rawTargetOrgId === '' || rawTargetOrgId === undefined
      ? null
      : parsePositiveInt(rawTargetOrgId);
    const userId = parsePositiveInt(req.user?.id);
    const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';

    if (!sourceAgencyId || !sourceEventId || !targetAgencyId || !userId) {
      return res.status(400).json({ error: { message: 'sourceAgencyId, eventId, targetAgencyId and user are required' } });
    }
    if (rawTargetOrgId !== null && rawTargetOrgId !== '' && rawTargetOrgId !== undefined && !targetOrganizationId) {
      return res.status(400).json({ error: { message: 'Invalid target organization id' } });
    }

    const sourceRow = await loadEventByIdForAgency(sourceEventId, sourceAgencyId);
    if (!sourceRow) return res.status(404).json({ error: { message: 'Source event not found' } });
    if(sourceRow.event_type==='childcare')return res.status(409).json({error:{message:'Create a new authorized childcare shift in its organization; recorded childcare staffing and pay are not copied.'}});

    const [[targetAgency]] = await pool.execute(
      `SELECT id FROM agencies WHERE id = ? AND (is_archived IS NULL OR is_archived = FALSE) LIMIT 1`,
      [targetAgencyId]
    );
    if (!targetAgency) return res.status(404).json({ error: { message: 'Target agency not found' } });

    if (targetOrganizationId) {
      const aff = await validateAffiliatedOrganizationForEvent(targetAgencyId, targetOrganizationId);
      if (aff.error) return res.status(400).json({ error: { message: `Target program: ${aff.error}` } });
    }

    const newTitle = customTitle || `${String(sourceRow.title || 'Untitled event')} (Copy)`;

    // INSERT ... SELECT copies all non-identifying columns, overriding the few that must change
    // for the target tenant or that would create unique-constraint conflicts.
    const [insertResult] = await pool.execute(
      `INSERT INTO company_events (
         agency_id, organization_id, created_by_user_id, updated_by_user_id,
         title, description, event_type, splash_content, public_hero_image_url,
         public_hero_focal_point, public_listing_details, in_person_public,
         public_location_address, public_location_lat, public_location_lng,
         public_age_min, public_age_max, public_session_label, public_session_date_range, public_session_time,
         starts_at, ends_at, timezone, recurrence_json, is_active,
         guardian_waiver_required_sections_json, rsvp_mode, voting_config_json,
         reminder_config_json, voting_closed_at, sms_code, skill_builder_direct_hours,
         learning_program_class_id, registration_eligible, registration_audience, public_registration_status,
         public_registration_status_label, medicaid_eligible, cash_eligible,
         client_check_in_display_time, client_check_out_display_time,
         employee_report_time, employee_departure_time, virtual_sessions_enabled,
         kiosk_event_pin_hash, program_cost_billing_mode, program_cost_dollars,
         per_session_cost_dollars, snacks_available, snack_options_json,
         meals_available, meal_options_json, guest_policy, potluck_enabled,
         organizer_providing_json, event_image_url, event_image_urls_json,
         rsvp_deadline, event_location_name, event_location_address,
         event_location_phone, family_provision_note, registration_form_url,
         sms_draft_json
       )
       SELECT
         ?, ?, ?, ?,
         ?, description, event_type, splash_content, public_hero_image_url,
         public_hero_focal_point, public_listing_details, in_person_public,
         public_location_address, public_location_lat, public_location_lng,
         public_age_min, public_age_max, public_session_label, public_session_date_range, public_session_time,
         starts_at, ends_at, timezone, recurrence_json, 0,
         guardian_waiver_required_sections_json, rsvp_mode, voting_config_json,
         reminder_config_json, voting_closed_at, NULL, skill_builder_direct_hours,
         NULL, registration_eligible, registration_audience, public_registration_status,
         public_registration_status_label, medicaid_eligible, cash_eligible,
         client_check_in_display_time, client_check_out_display_time,
         employee_report_time, employee_departure_time, virtual_sessions_enabled,
         NULL, program_cost_billing_mode, program_cost_dollars,
         per_session_cost_dollars, snacks_available, snack_options_json,
         meals_available, meal_options_json, guest_policy, potluck_enabled,
         organizer_providing_json, event_image_url, event_image_urls_json,
         rsvp_deadline, event_location_name, event_location_address,
         event_location_phone, family_provision_note, registration_form_url,
         sms_draft_json
       FROM company_events
       WHERE id = ? AND agency_id = ?
       LIMIT 1`,
      [
        targetAgencyId,
        targetOrganizationId || null,
        userId,
        userId,
        newTitle,
        sourceEventId,
        sourceAgencyId
      ]
    );

    const newEventId = Number(insertResult?.insertId || 0);
    if (!newEventId) {
      return res.status(500).json({ error: { message: 'Failed to create event copy' } });
    }

    // A copy receives its own staff link and no cross-tenant coordinator or payment history.
    await saveEventOperations({ eventId: newEventId, agencyId: targetAgencyId, actorUserId: userId,
      operations: { ...readEventOperations(sourceRow), coordinatorUserIds: [], paymentPaid: false,
        paymentPaidAt: null, paymentPaidByUserId: null, paymentNotes: '', publicRegistrationEnabled: false } });

    // Regenerate scheduled sessions for the new event (non-fatal if it throws).
    try {
      await materializeSessionsForEvent(pool, { companyEventId: newEventId });
    } catch (e) {
      // Intentionally swallow: session materialization is idempotent and will be retried on next
      // edit. A failure here must not block the copy itself.
      console.warn('[copyCompanyEventToTarget] session materialize failed:', e?.message || e);
    }

    const row = await loadEventByIdForAgency(newEventId, targetAgencyId);
    if (row && isCompanyGathering(row)) await ensureCompanyEventPage(row, await Agency.findById(targetAgencyId));
    const event = row ? mapEventRow(row, req) : null;
    res.status(201).json({
      ok: true,
      eventId: newEventId,
      targetAgencyId,
      targetOrganizationId: targetOrganizationId || null,
      event
    });
  } catch (error) {
    next(error);
  }
};

export const classifyCompanyEventResponse=async(req,res,next)=>{
 try{await assertEventCommunicationManager(req);const agencyId=parsePositiveInt(req.params.id),eventId=parsePositiveInt(req.params.eventId);
 if(!await userHasAgencyAccess(req,agencyId)||!await userCanManageCompanyEventsAsync(req))return res.status(403).json({error:{message:'Not authorized to review this agency’s polls.'}});
 const event=await loadEventByIdForAgency(eventId,agencyId);if(!event)return res.status(404).json({error:{message:'Poll not found.'}});
 const config=parseVotingConfig(parseJsonMaybe(event.voting_config_json));
 await reviewPollResponse({eventId,responseId:Number(req.params.responseId),actorUserId:req.user.id,options:config.options,...Object.fromEntries(['bucketKey','excluded','reason','originalBody','receivedAt'].map(k=>[k,req.body[k]]))});
 res.json({ok:true,summary:await listEventResponseSummary(eventId)});
 }catch(e){next(e);}
};
