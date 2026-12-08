import { clientAppointmentRoute } from './clientChartNavigation.js';
import { schoolCareBridgePath } from './schoolCareBridge.js';
export function notificationDestination(notification, { organizationSlug = null, role = null } = {}) {
  const n = notification || {};
  const base = organizationSlug ? `/${organizationSlug}` : '';
  if (n.type === 'client_appointment_reply' && n.related_entity_type === 'appointment') {
    const id = Number(n.related_entity_id);
    const agencyId = Number(n.agency_id);
    return Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(agencyId) && agencyId > 0
      ? clientAppointmentRoute({ id }, { agencyId, organizationSlug }) : null;
  }
  if (n.type === 'kiosk_feedback_ready' && n.related_entity_type === 'office_checkin_submission') {
    const id = Number(n.related_entity_id);
    return Number.isSafeInteger(id) && id > 0 ? `${base}/office-checkin-responses/${id}` : null;
  }
  // Message notifications identify a resource, never a person's profile.
  // Authorization is rechecked by the thread reader when the link is opened.
  if (n.type === 'chat_message' || n.related_entity_type === 'chat_thread') {
    const threadId = Number(n.related_entity_id);
    if (n.related_entity_type !== 'chat_thread' || !Number.isSafeInteger(threadId) || threadId < 1) return null;
    let audience = n.audience_json || n.audienceJson || {};
    if (typeof audience === 'string') { try { audience = JSON.parse(audience); } catch { audience = {}; } }
    const messageId = Number(audience?.messageId), agencyId = Number(n.agency_id);
    return { path: `${base}/messages`, query: { threadId: String(threadId),
      ...(Number.isSafeInteger(agencyId) && agencyId > 0 ? { agencyId: String(agencyId) } : {}),
      ...(Number.isSafeInteger(messageId) && messageId > 0 ? { messageId: String(messageId) } : {}) } };
  }
  if(n.type==='supervision_agreement_signature_required' && n.related_entity_type==='supervision_agreement' && Number(n.related_entity_id)>0)return {path:`${base}/supervision/agreements`,query:{agencyId:String(n.agency_id),agreementId:String(n.related_entity_id)}};
  if(n.type==='school_group_email_received' && n.related_entity_type==='communication_conversation' && Number(n.related_entity_id)>0)return {path:`${base}/admin/communications`,query:{mode:'home',conversationId:String(n.related_entity_id),agencyId:String(n.agency_id)}};
  if (n.type === 'new_job_application_submitted' && n.related_entity_type === 'hiring_candidate' && Number(n.related_entity_id) > 0 && Number(n.agency_id) > 0) {
    return { path: `${base}/admin/hiring/applicants`, query: { agencyId: String(n.agency_id), candidateId: String(n.related_entity_id) } };
  }
  if (n.type === 'hiring_reference_received' && n.related_entity_type === 'hiring_candidate' && Number(n.related_entity_id) > 0) {
    let audience = n.audience_json || n.audienceJson || {};
    if (typeof audience === 'string') { try { audience = JSON.parse(audience); } catch { audience = {}; } }
    return { path: `${base}/admin/hiring/applicants`, query: { agencyId: String(n.agency_id), candidateId: String(n.related_entity_id), tab: 'references',
      ...(Number.isInteger(Number(audience.referenceIndex)) && Number(audience.referenceIndex) >= 0 ? { referenceIndex: String(audience.referenceIndex) } : {}),
      ...(Number(audience.referenceRequestId) > 0 ? { referenceRequestId: String(audience.referenceRequestId) } : {}),
      ...(Number(audience.referenceContactId) > 0 ? { referenceContactId: String(audience.referenceContactId) } : {}) } };
  }
  if (n.type === 'employee_award_eligible') return `${base}/admin/employee-relations?agencyId=${Number(n.agency_id)}&status=owed`;
  const entityType = String(n.related_entity_type || '').toLowerCase();
  if (entityType === 'coaching_inquiry') {
    let audience = n.audience_json || {};
    if (typeof audience === 'string') { try { audience = JSON.parse(audience); } catch { audience = {}; } }
    const slug = /^[a-z0-9-]+$/.test(audience.practiceSlug || '') ? audience.practiceSlug : organizationSlug;
    return `${slug ? `/${slug}` : base}/admin/business-account#consultation-requests`;
  }
  if (['credentialing_reminder','credentialing_email'].includes(n.type)) {
    const kind = entityType.replace('credentialing_', '');
    return `${base}/admin/credentialing?agencyId=${Number(n.agency_id)}&kind=${encodeURIComponent(kind)}&recordId=${Number(n.related_entity_id)}`;
  }

  const entityId = Number(n.related_entity_id || 0);
  if(n.type==='program_reminder' && entityType==='appointment' && entityId && ['client_guardian','client','guardian'].includes(String(role||'').toLowerCase())) {
    let audience=n.audience_json||n.audienceJson||{};
    if(typeof audience==='string'){try{audience=JSON.parse(audience);}catch{audience={};}}
    return {path:`${base}/guardian`,query:{panel:'appointments',appointmentId:String(entityId),...(Number(audience.clientId)?{clientId:String(Number(audience.clientId))}:{})}};
  }
  if (['inbound_client_message', 'support_safety_net_alert'].includes(n.type) && entityId && Number(n.agency_id) > 0) {
    if (entityType === 'communication_conversation') return { path: `${base}/messages`, query: { conversationId: String(entityId), agencyId: String(n.agency_id) } };
    if (entityType === 'message_log' && Number(n.id) > 0) return { path: `${base}/messages`, query: { smsNotificationId: String(n.id), agencyId: String(n.agency_id) } };
  }
  if(n.type==='support_ticket_forwarded_to_provider'&&entityType==='communication_conversation'&&entityId)return {path:`${base}/messages`,query:{conversationId:String(entityId),agencyId:String(n.agency_id)}};
  if (['custom_task_assigned','custom_task_unlocked'].includes(n.type)) return `${base}/tasks${entityType === 'task' && entityId > 0 ? `?taskId=${entityId}` : ''}`;
  if (n.type === 'school_weekday_availability_requested') return `${base}/my-schedule?schoolAvailability=1&agencyId=${Number(n.agency_id)}`;
  if(n.type === 'payment_setup_required' && entityId) return {path:`${base}/guardian`,query:{panel:'payment_methods',clientId:String(entityId)}};
  if (entityType === 'meeting_reservation_invitation' && entityId) return `${base}/meeting-times?invitation=${entityId}&agencyId=${Number(n.agency_id)}`;
  if (n.type === 'meeting_reminder') {
    let audience=n.audience_json || n.audienceJson || {};
    if(typeof audience==='string'){try{audience=JSON.parse(audience);}catch{return null;}}
    try{const url=new URL(audience.navigationUrl);if(/^\/join\/invitation\/[A-Za-z0-9_-]{16,128}$/.test(url.pathname))return `${url.pathname}${url.search}`;}catch{}
    return null;
  }
  if (n.type === 'team_meeting_scheduled' && ['provider_schedule_event', 'provider_schedule_events'].includes(entityType) && entityId) {
    let audience = n.audience_json || n.audienceJson || {};
    if (typeof audience === 'string') { try { audience = JSON.parse(audience); } catch { audience = {}; } }
    return audience.live === true ? `${base}/join/team-meeting/${entityId}` : `${base}/my-schedule?eventId=${entityId}&eventKind=TEAM_MEETING`;
  }
  if (['guardian_plan_review', 'treatment_goal_progress'].includes(n.type) && ['client_guardian', 'client'].includes(String(role || '').toLowerCase())) {
    let audience = n.audience_json || {};
    if (typeof audience === 'string') { try { audience = JSON.parse(audience); } catch { audience = {}; } }
    return { path: `${base}/guardian`, query: { panel: 'plan', ...(Number(audience.clientId) ? { clientId: String(Number(audience.clientId)) } : {}), ...(Number(audience.serviceId) ? { serviceId: String(Number(audience.serviceId)) } : {}) } };
  }
  if (n.type === 'company_event_message') {
    let audience = n.audience_json || n.audienceJson || {};
    if (typeof audience === 'string') {
      try { audience = JSON.parse(audience); } catch { audience = {}; }
    }
    const rawUrl = String(audience?.navigationUrl || '');
    try {
      // The notification carries only an event link. Never navigate to an arbitrary origin.
      const origin = typeof window === 'undefined' ? 'https://app.invalid' : window.location.origin;
      const url = new URL(rawUrl, origin);
      if (url.origin !== origin) return null;
      const match = url.pathname.match(/^\/company-events\/(\d+)\/staff\/([A-Za-z0-9_-]+)$/);
      if (match && Number(match[1]) === entityId) return url.pathname;
    } catch { /* Old notifications may not include a valid staff link. */ }
    return null;
  }
  const adminLike = ['super_admin', 'admin', 'support', 'staff', 'clinical_practice_assistant', 'provider_plus'].includes(String(role || '').toLowerCase());
  if(entityType==='school_client_attachment'&&entityId&&adminLike)return {path:`${base}/admin/clients/${entityId}`,query:{tab:'phi'}};
  if (entityType === 'paper_packet_task' && entityId && adminLike) return `${base}/tasks?taskId=${entityId}`;

  if (n.type === 'provider_waitlist_reminder') {
    const query = new URLSearchParams({ waitlist: '1' });
    if (n.agency_id) query.set('agencyId', String(n.agency_id));
    return `${base}/${adminLike ? 'admin/office-clients' : 'my-schedule'}?${query}`;
  }

  if (entityType === 'office_kiosk_support' && entityId) return `/office-support/${entityId}`;
  if (['client_exchange_match', 'client_exchange_claim', 'client_exchange_assigned', 'client_exchange_shared'].includes(n.type)) {
    let audience = n.audience_json || {};
    if (typeof audience === 'string') { try { audience = JSON.parse(audience); } catch { audience = {}; } }
    const exchangeBase = audience.agencySlug ? `/${encodeURIComponent(audience.agencySlug)}` : base;
    return `${exchangeBase}/client-exchange?listingId=${entityId}&agencyId=${Number(n.agency_id)}`;
  }
  if (entityType === 'provider_availability' && n.user_id) return `${base}/admin/users/${Number(n.user_id)}?section=public-profile&agencyId=${Number(n.agency_id)}`;
  if (n.type === 'school_portal_onboarding_completed') {
    return `${base}/admin/school-onboarding${n.agency_id ? `?agencyId=${n.agency_id}` : ''}`;
  }
  if (n.type === 'provider_year_update_completed') {
    const qs = new URLSearchParams();
    if (n.agency_id) qs.set('agencyId', String(n.agency_id));
    if (n.related_entity_id) qs.set('cycleId', String(n.related_entity_id));
    const q = qs.toString();
    return `${base}/admin/provider-year-update${q ? `?${q}` : ''}`;
  }
  if (n.type === 'school_collaborative_year_update_completed' && entityType === 'school' && entityId) {
    return `${base}/admin/school-reinit/${entityId}${n.agency_id ? `?agencyId=${n.agency_id}` : ''}`;
  }
  if (n.type === 'escalation_mention' || (entityType === 'escalation' && entityId)) {
    return `${base}/admin/escalations${entityId ? `?id=${entityId}` : ''}`;
  }
  if (n.type === 'support_ticket_created' && n.actor_source === 'Plotline support form' && entityId) return `/tickets?targetScope=platform&status=open&ticketId=${entityId}`;
  if (n.type === 'support_ticket_created' || (n.type === 'support_safety_net_alert' && entityType === 'support_ticket')) return `${base}/tickets${entityId ? `?status=open&ticketId=${entityId}` : ''}`;
  if (n.type === 'support_ticket_forwarded_to_provider' && entityType === 'client' && entityId) {
    return { path: `${base}/dashboard`, query: { clientId: String(entityId) } };
  }
  if (n.type === 'new_packet_uploaded' && entityType === 'client' && entityId && role === 'school_staff' && organizationSlug) return { path: schoolCareBridgePath(organizationSlug), query: { clientId: String(entityId), pane: 'documents' } };
  if (n.type === 'new_packet_uploaded' && entityType === 'client' && entityId && adminLike) return { path: `${base}/admin/clients/${entityId}`, query: { tab: 'phi', packet: 'latest' } };
  if (entityType === 'client' && entityId && adminLike) {
    return { path: `${base}/admin/clients`, query: { clientId: String(entityId), ...(n.type === 'new_packet_uploaded' ? { tab: 'documents' } : {}) } };
  }
  if (n.type === 'company_event_registration_submitted' && entityId) return `${base}/skill-builders/event/${entityId}`;
  if (n.type === 'school_event_marketing_photo' || n.type === 'school_event_marketing_photo_missing') {
    // Prefer company_event id (new notifications). Legacy rows used school_event_staff_photo id.
    if (entityType === 'company_event' && entityId) {
      return `${base}/skill-builders/event/${entityId}?section=photos`;
    }
    if (entityType === 'school_event_staff_photo' && entityId) {
      return `${base}/admin/program-events?photoId=${entityId}`;
    }
  }
  if (n.type === 'office_availability_request_pending') {
    const source = {office_booking_request:'booking',office_room_request:'legacy',provider_office_availability_request:'intake'}[n.related_entity_type];
    const key = source && n.related_entity_id ? `&request=${encodeURIComponent(`${source}:${n.related_entity_id}`)}` : '';
    return `${base}/admin/office-approvals?agencyId=${n.agency_id}&tab=requests${key}`;
  }
  if (n.type === 'school_availability_request_pending') return `${base}/admin/availability-intake?agencyId=${n.agency_id}&tab=school`;
  if (['school_provider_availability_confirmed', 'school_provider_availability_updated', 'school_provider_slot_verification_completed'].includes(n.type)) {
    return `${base}/admin/availability-intake?agencyId=${n.agency_id}&tab=school`;
  }
  if (n.type.startsWith('office_schedule_') || n.type === 'office_availability_request_approved') return `${base}/buildings/schedule`;
  if (n.type === 'planned_out_admin_alert') {
    return `${base}/admin/planned-outs${n.agency_id ? `?agencyId=${n.agency_id}` : ''}${entityId ? `${n.agency_id ? '&' : '?'}id=${entityId}` : ''}`;
  }
  if (['planned_out_submitted', 'planned_out_acknowledged', 'planned_out_needs_clarification'].includes(n.type)
    || entityType === 'planned_out') {
    return `${base}/my-schedule?availability=1${entityId ? `&plannedOutId=${entityId}` : ''}`;
  }
  if (n.type === 'budget_expense_pending_approval' && entityId) return `${base}/admin/budget-management?tab=expenses&status=submitted&expenseId=${entityId}`;
  if (['unassigned_document_submitted', 'medical_records_release_submitted'].includes(n.type)) return `${base}/admin/unassigned-documents?agencyId=${n.agency_id}`;
  if (entityType === 'user' && n.user_id && adminLike) return `${base}/admin/users/${n.user_id}`;
  if (entityType === 'task' && n.user_id && adminLike) return `${base}/admin/users/${n.user_id}?tab=documents&taskId=${entityId || ''}`;
  if (n.user_id && adminLike) return `${base}/admin/users/${n.user_id}`;
  return null;
}

export function notificationPrimaryLabel(notification) {
  if (!notification) return null;
  if (notification.related_entity_type === 'chat_thread' && notificationDestination(notification)) return 'Open conversation';
  if(notification.type==='supervision_agreement_signature_required')return 'Review and sign agreement';
  if (notification.type === 'hiring_reference_received') return 'Open reference';
  if(notification.related_entity_type==='school_client_attachment')return 'Open school document';
  if (notification.related_entity_type === 'paper_packet_task') return 'Process paper packet enrollment';
  if (notification.type === 'school_weekday_availability_requested') return 'Update school availability';
  if (notification.related_entity_type === 'meeting_reservation_invitation') return 'Choose a meeting time';
  if (notification.type === 'guardian_plan_review') return 'Review and sign plan';
  if (notification.type === 'treatment_goal_progress') return 'View plan progress';
  if (notification.type === 'provider_waitlist_reminder') return 'Review waitlist';
  if(notification.related_entity_type==='provider_availability')return 'Review availability';
  if (notification.type === 'meeting_reminder') return 'View meeting';
  if (notification.type === 'company_event_message') return 'View event and RSVP';
  if (notification.type === 'new_packet_uploaded') return 'Open packet';
  if (notification.type === 'company_event_registration_submitted') return 'Event portal';
  if (notification.type === 'school_event_marketing_photo') return 'View photos';
  if (notification.type === 'school_event_marketing_photo_missing') return 'Open event';
  if (notification.type === 'escalation_mention') return 'Open escalation';
  if (notification.type === 'support_ticket_created' || (notification.type === 'support_safety_net_alert' && notification.related_entity_type === 'support_ticket')) return 'Open ticket';
  if (notification.type === 'office_availability_request_pending') return 'Review request';
  if (notificationDestination(notification)) return 'Open';
  return null;
}

export function notificationDismissPayload(notification) {
  return notification?._requires_follow_up_for_viewer
    ? { followUp: false, dismissed: true }
    : { dismissed: true };
}
