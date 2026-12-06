import { APPOINTMENT_REPLY_TEXTS, appointmentReplyTextPreferences } from './appointmentReplyTextPreferences.service.js';
import { isDemoExchangeListing } from './clientExchangeDemo.service.js';
import { resolveRegisteredSmsSender } from './smsCompliance.service.js';
import { exchangeSmsOptedOut } from './exchangeSmsPreference.service.js';
import Notification from '../models/Notification.model.js';
import User from '../models/User.model.js';
import UserPreferences from '../models/UserPreferences.model.js';
import * as PushService from './pushNotification.service.js';
import NotificationGatekeeperService from './notificationGatekeeper.service.js';
import VonageService from './vonage.service.js';
import pool from '../config/database.js';
import {wallMysqlToUtcMysql} from '../utils/zonedWallTime.util.js';
import {replyMatchesPreference,safeAppointmentAlert} from '../utils/staffAppointmentAlerts.js';
import NotificationSmsLog from '../models/NotificationSmsLog.model.js';
import AgencyNotificationPreferences from '../models/AgencyNotificationPreferences.model.js';
import Agency from '../models/Agency.model.js';
import { buildPublicPortalBaseUrl, buildPublicAppUrl, buildProviderAvailabilitySettingsUrl } from '../utils/publicPortalUrl.js';
import { staffCommunicationKey, staffNotificationKind, staffNotificationBody } from '../utils/staffCommunicationChoices.js';
import { isNotificationChannelEnabled } from './notificationPreferences.service.js';

const SMS_CATEGORY_BY_TYPE = {
  school_closure_notice: 'school_closures',
  client_exchange_match: 'client_exchange_matches',
  inbound_client_message: 'messaging_new_inbound_client_text',
  support_safety_net_alert: 'messaging_support_safety_net_alerts',
  client_note: 'messaging_client_notes',
  kiosk_checkin: 'surveys_client_checked_in',
  client_appointment_reply: 'scheduling_schedule_changes',
  survey_completed: 'surveys_survey_completed',
  credential_expiring: 'compliance_credential_expiration_reminders',
  credential_expired_blocking: 'compliance_access_restriction_warnings',
  background_check_renewal_due: 'compliance_credential_expiration_reminders',
  background_check_expired: 'compliance_access_restriction_warnings',
  program_reminder: 'program_reminders',
  client_assigned: 'client_assignments',
  shift_calloff_need_coverage: 'scheduling_shift_calloff',
  // School portal: admin pushed slot verification to a provider — high-signal request
  school_provider_slot_verification_requested: 'school_portal_provider_slots'
};

function parseJsonMaybe(v) {
  if (!v) return null;
  if (typeof v === 'object') return v;
  if (typeof v !== 'string') return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

async function resolveNotificationCategories({ userId, agencyId }) {
  const prefs = await UserPreferences.findByUserId(userId);
  let categories = parseJsonMaybe(prefs?.notification_categories) || {};
  try {
    const fallbackDefaults = {
      messaging_new_inbound_client_text: false,
      messaging_support_safety_net_alerts: false,
      messaging_replies_to_my_messages: false,
      messaging_client_notes: false,
      client_assignments: true,
      school_portal_client_updates: false,
      school_portal_client_update_org_swaps: false,
      school_portal_client_comments: false,
      school_portal_client_messages: false,
      scheduling_room_booking_approved_denied: false,
      scheduling_schedule_changes: false,
      scheduling_room_release_requests: false,
      scheduling_shift_calloff: true,
      compliance_credential_expiration_reminders: false,
      compliance_access_restriction_warnings: false,
      compliance_payroll_document_availability: false,
      surveys_client_checked_in: false,
      surveys_survey_completed: false,
      system_emergency_broadcasts: true,
      system_org_announcements: false,
      program_reminders: false,
      // Default ON: a pushed slot verification is an admin-initiated, action-required prompt.
      school_portal_provider_slots: true
    };
    const agencyPrefs = agencyId ? await AgencyNotificationPreferences.getByAgencyId(agencyId) : null;
    const defaults = agencyPrefs?.defaults || fallbackDefaults;
    const enforce = agencyPrefs ? agencyPrefs.enforceDefaults === true : true;
    const hasAnyCategories = Object.keys(categories || {}).length > 0;
    if (defaults && (enforce || !hasAnyCategories)) {
      categories = { ...defaults };
    }
  } catch {
    // best effort
  }
  return categories;
}

function pickUserSmsNumber(user) {
  return user?.personal_phone || user?.work_phone || user?.phone_number || null;
}

function buildSmsBody({ title, message }) {
  const t = String(title || '').trim();
  const m = String(message || '').trim();
  const combined = t && m ? `${t}: ${m}` : (t || m);
  // Keep reasonably short to avoid multi-segment surprises.
  return combined.length > 480 ? combined.slice(0, 477) + '...' : combined;
}

class NotificationDispatcherService {
  /**
   * Create an in-app notification and (optionally) dispatch SMS based on preferences/gatekeeper.
   */
  static async createNotificationAndDispatch(notificationData, { context = {} } = {}) {
    if (notificationData.type === 'new_packet_uploaded') {
      return { ...notificationData, id: null, suppressed: true, reason: 'message_review_queue' };
    }
    const created = await Notification.create(notificationData);
    const sms = context.inAppOnly===true ? {dispatched:false,reason:'in_app_only'} : await this.dispatchForNotification(created, { context }).catch(() => ({ dispatched: false, reason: 'dispatch_error' }));
    if (created.type === 'client_appointment_reply') {
      console.info('[appointment reply SMS]', JSON.stringify({
        appointmentId: created.related_entity_id,
        agencyId: created.agency_id,
        notificationId: created.id,
        intent: context.appointmentReply?.intent,
        status: sms?.dispatched ? 'accepted' : sms?.reason || 'unknown',
        policyCode: sms?.policyCode || null
      }));
    }
    await this.dispatchPushForNotification(created).catch(() => {});
    if (created.type === 'client_appointment_reply') {
      const { sendAppointmentReplyEmail } = await import('./appointmentReplyEmail.service.js');
      await sendAppointmentReplyEmail(created, context).catch(error => console.warn('[appointment reply email] Delivery failed', created.id, error.code || 'send_failed'));
    }
    return created;
  }

  /**
   * Dispatch channels for an existing notification record.
   * Currently: SMS only (in-app is already created).
   */
  static async dispatchForNotification(notification, { context = {} } = {}) {
    if (!notification) return { dispatched: false, reason: 'missing_notification' };
    if(notification.related_entity_type==='client_exchange_listing' && await isDemoExchangeListing({listingId:notification.related_entity_id,agencyId:notification.agency_id}))return {dispatched:false,reason:'demo_exchange_provider_notifications_suppressed'};

    // Map notification type -> preference category (allowlist)
    const categoryKey = SMS_CATEGORY_BY_TYPE[notification.type] || null;
    if (!categoryKey) return { dispatched: false, reason: 'type_not_allowlisted' };

    // Emergency broadcasts are handled elsewhere (broadcast system); do not duplicate.
    if (notification.type === 'emergency_broadcast') {
      return { dispatched: false, reason: 'handled_elsewhere' };
    }

    const userId = notification.user_id;
    const agencyId = notification.agency_id;
    if (!userId || !agencyId) return { dispatched: false, reason: 'missing_user_or_agency' };

    const user = await User.findById(userId);
    if (!user) return { dispatched: false, reason: 'user_not_found' };

    // Never send SMS to non-employee records (defensive; users table includes all portal users).
    // We treat only staff-like roles as eligible for SMS notifications.
    const eligibleRoles = new Set([
      'admin',
      'assistant_admin',
      'provider_plus',
      'intern_plus',
      'schedule_manager',
      'super_admin',
      'support',
      'supervisor',
      'clinical_practice_assistant',
      'staff',
      'provider',
      'school_staff',
      // 'clinician', // legacy (removed)
      'facilitator',
      'intern'
    ]);
    if (!eligibleRoles.has(user.role)) return { dispatched: false, reason: 'role_not_eligible' };

    // Category toggle check (defaults to ON if missing).
    const categories = await resolveNotificationCategories({ userId, agencyId });
    const categoryEnabled = categories[categoryKey];
    const personalPrefs=await UserPreferences.findByUserId(userId);
    const staffChoices=(parseJsonMaybe(personalPrefs?.notification_categories)||{})[staffCommunicationKey(agencyId)];
    if(notification.type==='client_exchange_match' && staffChoices?.choices?.exchangeMatches!==true)return {dispatched:false,reason:'exchange_sms_not_consented'};
    if (staffChoices && staffChoices.choices?.[staffNotificationKind(notification.type)] !== true) return {dispatched:false,reason:'staff_choice_off'};
    if (!staffChoices && categoryEnabled === false) return { dispatched: false, reason: 'category_disabled' };
    if(notification.type==='client_appointment_reply'&&!replyMatchesPreference(staffChoices?.appointmentReplyMode,context.appointmentReply?.intent))return {dispatched:false,reason:'reply_filter'};
    const typeSmsEnabled = await isNotificationChannelEnabled({
      userId,
      userRole: user.role,
      agencyId,
      type: notification.type,
      channel: 'sms'
    });
    if (!typeSmsEnabled) return { dispatched: false, reason: 'type_sms_disabled' };

    const toRaw = pickUserSmsNumber(user);
    const to = User.normalizePhone(toRaw);
    if (!to) {
      await NotificationSmsLog.create({
        userId,
        agencyId,
        notificationId: notification.id,
        toNumber: String(toRaw || ''),
        fromNumber: '',
        body: buildSmsBody({ title: notification.title, message: notification.message }),
        status: 'failed',
        errorMessage: 'Missing/invalid user phone number'
      });
      return { dispatched: false, reason: 'missing_phone' };
    }

    if (notification.type === 'client_exchange_match' && await exchangeSmsOptedOut({ agencyId, phone: to })) {
      return { dispatched: false, reason: 'exchange_sms_opted_out' };
    }
    const agency = await Agency.findById(agencyId);
    const agencyFlags = parseJsonMaybe(agency?.feature_flags) || {};
    // Use the configured staff sender. Arrival alerts require workforce approval,
    // rather than polling enrollment. Never fall back to a client-care sender.
    const from = await resolveRegisteredSmsSender({ agencyId, purpose: 'workforce',
      numberId: agencyFlags.companyEventsSenderNumberId ?? null, requiredPurpose: notification.type==='kiosk_checkin' ? null : 'polling' });
    if (!from) {
      await NotificationSmsLog.create({
        userId,
        agencyId,
        notificationId: notification.id,
        toNumber: to,
        fromNumber: '',
        body: buildSmsBody({ title: notification.title, message: notification.message }),
        status: 'failed',
        errorMessage: 'No approved workforce SMS sender is configured for this agency'
      });
      return { dispatched: false, reason: 'missing_from_number' };
    }

    const decisionContext = {
      severity: notification.severity || context.severity,
      isEmergencyBroadcast: context.isEmergencyBroadcast === true,
      isBlockingCompliance: context.isBlockingCompliance === true || notification.type === 'credential_expired_blocking',
      isUrgent: context.isUrgent === true || notification.severity === 'urgent'
    };

    const decision = await NotificationGatekeeperService.decideChannels({ userId, context: decisionContext });
    if (!decision?.sms) return { dispatched: false, reason: 'gatekeeper_sms_false', decision };

    // Never put client identities, message bodies or reusable sign-in tokens in SMS alerts.
    const urgentSupport = notification.type === 'support_safety_net_alert' && notification.severity === 'urgent'
      && notification.related_entity_type === 'support_ticket';
    const exchangeLink=`${buildPublicAppUrl(agency,'client-exchange')}?agencyId=${Number(agencyId)}`;
    let safeDetails=context.appointmentReply;
    if(notification.type==='kiosk_checkin'){
      const [[arrival]]=await pool.execute(`SELECT COALESCE(ci.slot_start_at,e.start_at) AS start_at,l.timezone FROM notifications n JOIN office_event_checkins ci ON ci.id=n.related_entity_id AND n.related_entity_type='office_event_checkin' LEFT JOIN office_events e ON e.id=ci.event_id JOIN office_locations l ON l.id=ci.office_location_id WHERE n.id=? AND n.user_id=? AND n.agency_id=?`,[notification.id,userId,agencyId]);
      if(arrival)safeDetails={startAt:arrival.start_at instanceof Date?arrival.start_at.toISOString():String(arrival.start_at).replace(' ','T').replace(/Z?$/,'Z'),timeZone:arrival.timezone};
      else {
        const [[legacy]]=await pool.execute(`SELECT DATE_FORMAT(ci.checkin_date,'%Y-%m-%d') AS date,ci.checkin_time,l.timezone FROM notifications n JOIN kiosk_checkins ci ON ci.id=n.related_entity_id AND n.related_entity_type='kiosk_checkin' AND ci.provider_id=n.user_id JOIN office_locations l ON l.id=ci.location_id WHERE n.id=? AND n.user_id=? AND n.agency_id=?`,[notification.id,userId,agencyId]);
        if(legacy)safeDetails={startAt:wallMysqlToUtcMysql(`${legacy.date} ${legacy.checkin_time}`,legacy.timezone||'America/Denver').replace(' ','T')+'Z',timeZone:legacy.timezone};
      }
    }
    const appointmentAlert=['client_appointment_reply','kiosk_checkin'].includes(notification.type)?safeAppointmentAlert(notification.type,safeDetails):null;
    const body = notification.type === 'school_closure_notice'
      ? `${notification.title}. Review your affected schools in My Schedule: ${buildPublicPortalBaseUrl(agency)}/my-schedule`
      : urgentSupport
      ? `Urgent: a support request needs your attention. Sign in to claim it and reply securely: ${buildPublicPortalBaseUrl(agency)}`
      : appointmentAlert || staffNotificationBody(notification.type,notification.type==='client_exchange_match'?exchangeLink:buildPublicPortalBaseUrl(agency), { availabilityUrl: buildProviderAvailabilitySettingsUrl(agency) });

    const appointmentReplyIntent = notification.type === 'client_appointment_reply' ? context.appointmentReply?.intent : null;
    if (Object.hasOwn(APPOINTMENT_REPLY_TEXTS, appointmentReplyIntent)
      && (await appointmentReplyTextPreferences(agencyId, to))?.[appointmentReplyIntent] === false) {
      return { dispatched: false, reason: 'sms_appointment_reply_opted_out', decision };
    }

    const log = await NotificationSmsLog.create({
      userId,
      agencyId,
      notificationId: notification.id,
      toNumber: to,
      fromNumber: User.normalizePhone(from) || from,
      body,
      status: 'pending'
    });

    try {
      const fromNorm = User.normalizePhone(from) || from;
      const msg = await VonageService.sendSms({ purpose: 'workforce', agencyId, staffNotificationKind: staffNotificationKind(notification.type),
        appointmentReplyIntent,
        to,
        from: fromNorm,
        body
      });
      await NotificationSmsLog.updateStatus(log.id, { status: 'sent', providerRef: msg.sid, errorMessage: null });
      try {
        const { recordSmsProfileAudit } = await import('./smsProfileAudit.service.js');
        const relatedClientId =
          notification.related_entity_type === 'client' && notification.related_entity_id
            ? notification.related_entity_id
            : null;
        await recordSmsProfileAudit({
          agencyId,
          direction: 'OUTBOUND',
          fromNumber: fromNorm,
          toNumber: to,
          numberPurpose: 'notification',
          body,
          notificationSmsLogId: log.id,
          clientId: relatedClientId,
          userId: relatedClientId ? null : userId
        });
      } catch (auditErr) {
        console.warn('[NotificationDispatcher] sms profile audit failed:', auditErr?.message || auditErr);
      }
      return { dispatched: true, channel: 'sms', providerRef: msg.sid, decision };
    } catch (e) {
      await NotificationSmsLog.updateStatus(log.id, { status: 'failed', errorMessage: e.message });
      return { dispatched: false, reason: 'send_failed', policyCode: e.code || null, error: e.message, decision };
    }
  }

  /**
   * Send browser push notification if user has opted in.
   */
  static async dispatchPushForNotification(notification) {
    if (!notification?.user_id) return { dispatched: false };
    if (['new_packet_uploaded','school_group_email_received'].includes(notification.type)) return { dispatched: false, reason: 'review_in_messages' };
    if(notification.related_entity_type==='client_exchange_listing' && await isDemoExchangeListing({listingId:notification.related_entity_id,agencyId:notification.agency_id}))return {dispatched:false,reason:'demo_exchange_provider_notifications_suppressed'};
    const prefs = await UserPreferences.findByUserId(notification.user_id);
    if (!prefs?.push_notifications_enabled) return { dispatched: false };
    const user = await User.findById(notification.user_id);
    const typePushEnabled = await isNotificationChannelEnabled({
      userId: notification.user_id,
      userRole: user?.role,
      agencyId: notification.agency_id,
      type: notification.type,
      channel: 'push'
    });
    if (!typePushEnabled) return { dispatched: false, reason: 'type_push_disabled' };
    let notificationUrl = '/notifications';
    if (notification.type === 'school_weekday_availability_requested') notificationUrl = `/my-schedule?schoolAvailability=1&agencyId=${Number(notification.agency_id)}`;
    if (['custom_task_assigned','custom_task_unlocked'].includes(notification.type) && notification.related_entity_type === 'task' && Number(notification.related_entity_id) > 0) {
      const agency=notification.agency_id ? await Agency.findById(notification.agency_id) : null;
      notificationUrl = buildPublicAppUrl(agency,`tasks?taskId=${Number(notification.related_entity_id)}`);
    }
    if (notification.type === 'team_meeting_scheduled' && ['provider_schedule_event', 'provider_schedule_events'].includes(notification.related_entity_type)) {
      const eventId = Number(notification.related_entity_id);
      const audience = parseJsonMaybe(notification.audience_json) || {};
      if (eventId > 0 && audience.live === true) notificationUrl = `/join/team-meeting/${eventId}`;
    }
    if (notification.type === 'company_event_message') {
      const audience = parseJsonMaybe(notification.audience_json) || {};
      try {
        const path = new URL(String(audience.navigationUrl || ''), 'https://event.invalid').pathname;
        if (/^\/company-events\/\d+\/staff\/[a-f0-9]{32,128}$/.test(path)) notificationUrl = path;
      } catch { /* Missing navigation retains the notifications inbox. */ }
    }
    const result = await PushService.sendPushToUser(notification.user_id, {
      title: notification.title || 'Notification',
      body: notification.type === 'school_closure_notice' ? 'Open the app to review your school closure reminder.' : notification.message || '',
      url: notificationUrl,
      tag: `n-${notification.id}`
    });
    return { dispatched: result.sent > 0, ...result };
  }
}

export const createNotificationAndDispatch = NotificationDispatcherService.createNotificationAndDispatch.bind(
  NotificationDispatcherService
);

export const isCategoryEnabledForUser = async ({ userId, agencyId, categoryKey }) => {
  const key = String(categoryKey || '').trim();
  if (!userId || !key) return true;
  const categories = await resolveNotificationCategories({ userId, agencyId });
  return categories[key] !== false;
};

export default NotificationDispatcherService;
