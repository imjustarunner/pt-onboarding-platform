import { describe, expect, it } from 'vitest';
import { notificationDestination, notificationDismissPayload } from '../notificationActions';

describe('notificationActions', () => {
  it('opens the original inbound text in Conversa through the recipient notification', () => {
    expect(notificationDestination({id:48,type:'inbound_client_message',related_entity_type:'message_log',related_entity_id:37,agency_id:2},
      {organizationSlug:'practice',role:'provider'})).toEqual({path:'/practice/messages',query:{smsNotificationId:'48',agencyId:'2'}});
  });
  it('opens the coaching agency’s request list even when another agency is selected',()=>{
    expect(notificationDestination({type:'new_prospective_inquiry',related_entity_type:'coaching_inquiry',agency_id:432,audience_json:'{"practiceSlug":"kimi"}'},{organizationSlug:'nlu'})).toBe('/kimi/admin/business-account#consultation-requests');
  });
  it('opens the completed reference with candidate and company scope', () => {
    expect(notificationDestination({type:'hiring_reference_received',related_entity_type:'hiring_candidate',related_entity_id:1849,agency_id:463,audience_json:{referenceIndex:1,referenceRequestId:47}},{organizationSlug:'juniper-qa'})).toEqual({path:'/juniper-qa/admin/hiring/applicants',query:{agencyId:'463',candidateId:'1849',tab:'references',referenceIndex:'1',referenceRequestId:'47'}});
  });
  it('opens a live invitation directly and supports older plural event entity types', () => {
    expect(notificationDestination({type:'team_meeting_scheduled',related_entity_type:'provider_schedule_event',related_entity_id:20,audience_json:'{"live":true}'},{organizationSlug:'itsco'})).toBe('/itsco/join/team-meeting/20');
    expect(notificationDestination({type:'team_meeting_scheduled',related_entity_type:'provider_schedule_events',related_entity_id:20})).toBe('/my-schedule?eventId=20&eventKind=TEAM_MEETING');
  });
  it('opens a tagged meeting offer and the reserved meeting from their notifications', () => {
    expect(notificationDestination({type:'team_meeting_scheduled',related_entity_type:'meeting_reservation_invitation',related_entity_id:30,agency_id:2},{organizationSlug:'itsco',role:'provider'}))
      .toBe('/itsco/meeting-times?invitation=30&agencyId=2');
    expect(notificationDestination({type:'team_meeting_scheduled',related_entity_type:'provider_schedule_event',related_entity_id:20},{organizationSlug:'itsco',role:'provider'}))
      .toBe('/itsco/my-schedule?eventId=20&eventKind=TEAM_MEETING');
  });
  it('routes packets to the client documents tab with organization context', () => {
    expect(notificationDestination({
      type: 'new_packet_uploaded', related_entity_type: 'client', related_entity_id: 42
    }, { organizationSlug: 'itsco', role: 'admin' })).toEqual({
      path: '/itsco/admin/clients/42', query: { tab: 'phi', packet: 'latest' }
    });
  });

  it('routes office and ticket workflows to their operational destinations', () => {
    expect(notificationDestination({ type: 'office_availability_request_pending', agency_id: 8 }, { organizationSlug: 'org', role: 'admin' }))
      .toBe('/org/admin/office-approvals?agencyId=8&tab=requests');
    expect(notificationDestination({ type: 'support_ticket_created', related_entity_id: 3 }, { organizationSlug: 'org', role: 'admin' }))
      .toBe('/org/tickets?status=open&ticketId=3');
    expect(notificationDestination({
      type: 'escalation_mention',
      related_entity_type: 'escalation',
      related_entity_id: 19
    }, { organizationSlug: 'org', role: 'admin' }))
      .toBe('/org/admin/escalations?id=19');
    expect(notificationDestination({ type: 'school_portal_onboarding_completed', agency_id: 12 }, { organizationSlug: 'org', role: 'admin' }))
      .toBe('/org/admin/school-onboarding?agencyId=12');
    expect(notificationDestination({ type: 'provider_year_update_completed', agency_id: 9 }, { organizationSlug: 'org', role: 'admin' }))
      .toBe('/org/admin/provider-year-update?agencyId=9');
    expect(notificationDestination({
      type: 'school_collaborative_year_update_completed',
      agency_id: 4,
      related_entity_type: 'school',
      related_entity_id: 88
    }, { organizationSlug: 'org', role: 'admin' }))
      .toBe('/org/admin/school-reinit/88?agencyId=4');
  });

  it('does not expose admin profile navigation to ordinary providers', () => {
    expect(notificationDestination({ type: 'status_expired', user_id: 7, related_entity_type: 'user' }, { role: 'provider' })).toBeNull();
  });

  it('opens the scoped waitlist instead of a client chart from weekly reminders', () => {
    const reminder = {type:'provider_waitlist_reminder',agency_id:2,related_entity_type:'client',related_entity_id:42};
    expect(notificationDestination(reminder,{organizationSlug:'itsco',role:'provider'})).toBe('/itsco/my-schedule?waitlist=1&agencyId=2');
    expect(notificationDestination(reminder,{organizationSlug:'itsco',role:'support'})).toBe('/itsco/admin/office-clients?waitlist=1&agencyId=2');
  });

  it('opens staff event links from notifications without requiring an administrator role', () => {
    const event = { type: 'company_event_message', related_entity_type: 'company_event', related_entity_id: 8 };
    expect(notificationDestination({ ...event, audience_json: JSON.stringify({ navigationUrl: '/company-events/8/staff/shared-token' }) }, { role: 'provider' })).toBe('/company-events/8/staff/shared-token');
    expect(notificationDestination({ ...event, audienceJson: { navigationUrl: `${window.location.origin}/company-events/8/staff/shared-token` } })).toBe('/company-events/8/staff/shared-token');
    expect(notificationDestination({ ...event, audience_json: { navigationUrl: 'https://untrusted.example/company-events/8/staff/shared-token' } })).toBeNull();
    expect(notificationDestination({ ...event, audience_json: { navigationUrl: '/company-events/9/staff/shared-token' } })).toBeNull();
    expect(notificationDestination({ ...event, audience_json: '{invalid' })).toBeNull();
  });

  it('clears follow-up atomically when dismissing a protected notification', () => {
    expect(notificationDismissPayload({ _requires_follow_up_for_viewer: true }))
      .toEqual({ followUp: false, dismissed: true });
    expect(notificationDismissPayload({ _requires_follow_up_for_viewer: false }))
      .toEqual({ dismissed: true });
  });
});

it('opens an exchange match in its own agency, even from another tenant', () => {
  expect(notificationDestination({ type: 'client_exchange_match', related_entity_type: 'client_exchange_listing', related_entity_id: 44, agency_id: 2, audience_json: JSON.stringify({ agencySlug: 'itsco' }) }, { organizationSlug: 'other', role: 'provider' }))
    .toBe('/itsco/client-exchange?listingId=44&agencyId=2');
});

it('opens urgent SMS support requests in the ticket queue', () => {
 expect(notificationDestination({type:'support_safety_net_alert',related_entity_type:'support_ticket',related_entity_id:60}, {organizationSlug:'itsco',role:'support'})).toBe('/itsco/tickets?status=open&ticketId=60');
});

it('opens eligible year awards in the notification agency', () => {
  expect(notificationDestination({type:'employee_award_eligible',agency_id:2},{organizationSlug:'itsco',role:'admin'})).toBe('/itsco/admin/employee-relations?agencyId=2&status=owed');
});

it('opens the school weekday updater from an individual notification', () => {
  expect(notificationDestination({type:'school_weekday_availability_requested',agency_id:2},{organizationSlug:'itsco',role:'provider'})).toBe('/itsco/my-schedule?schoolAvailability=1&agencyId=2');
});

it('opens a school-upload Support task rather than the old chart shortcut', () => {
  const notice = { type: 'new_packet_uploaded', related_entity_type: 'paper_packet_task', related_entity_id: 90, agency_id: 450 };
  expect(notificationDestination(notice, { organizationSlug: 'qa', role: 'support' })).toBe('/qa/tasks?taskId=90');
  expect(notificationDestination(notice, { organizationSlug: 'qa', role: 'school_staff' })).toBeNull();
});
it('opens the correct client session for an in-app guardian reminder',()=>{
 expect(notificationDestination({type:'program_reminder',related_entity_type:'appointment',related_entity_id:12,audience_json:{clientId:9}},{organizationSlug:'example',role:'client_guardian'})).toEqual({path:'/example/guardian',query:{panel:'appointments',appointmentId:'12',clientId:'9'}});
});


it('opens Plotline support notifications in the operator platform queue, outside the selected hiring company',()=>{
 expect(notificationDestination({type:'support_ticket_created',actor_source:'Plotline support form',related_entity_type:'support_ticket',related_entity_id:501,agency_id:1},{organizationSlug:'juniper-qa',role:'support'})).toBe('/tickets?targetScope=platform&status=open&ticketId=501');
});

it('opens the exact supervision agreement from its private pending-signature notice',()=>{expect(notificationDestination({type:'supervision_agreement_signature_required',related_entity_type:'supervision_agreement',related_entity_id:503,agency_id:2},{organizationSlug:'itsco'})).toEqual({path:'/itsco/supervision/agreements',query:{agencyId:'2',agreementId:'503'}});});

it('opens in-app reminder RSVP links using a local invitation path',()=>{
 const notification={type:'meeting_reminder',audience_json:{navigationUrl:'https://example.test/join/invitation/private-test-token?rsvp=1&eventId=7'}};expect(notificationDestination(notification)).toBe('/join/invitation/private-test-token?rsvp=1&eventId=7');expect(notificationDestination({...notification,audience_json:{navigationUrl:'https://example.test/other/path'}})).toBeNull();
});

it('routes chat notices to their exact thread rather than the recipient profile', () => {
  expect(notificationDestination({type:'chat_message',related_entity_type:'chat_thread',related_entity_id:73,agency_id:2,user_id:9},{organizationSlug:'practice',role:'support'}))
    .toEqual({path:'/practice/messages',query:{threadId:'73',agencyId:'2'}});
});
it('preserves an exact notified message when the saved audience includes it', () => {
  expect(notificationDestination({type:'chat_message',related_entity_type:'chat_thread',related_entity_id:73,agency_id:2,audience_json:'{"messageId":103,"navigationUrl":"https://untrusted.example"}'},{role:'provider'}))
    .toEqual({path:'/messages',query:{threadId:'73',agencyId:'2',messageId:'103'}});
});
it('does not fall back to a person when a messaging destination is invalid', () => {
  for(const id of [0,-2,'garbage',Number.MAX_SAFE_INTEGER+1]) expect(notificationDestination({type:'chat_message',related_entity_type:'chat_thread',related_entity_id:id,user_id:9},{role:'support'})).toBeNull();
  expect(notificationDestination({type:'chat_message',related_entity_type:'user',related_entity_id:9,user_id:9},{role:'admin'})).toBeNull();
});

it('takes a provider directly to the specific check-in feedback, including an existing notification', () => {
  const notice={type:'kiosk_feedback_ready',related_entity_type:'office_checkin_submission',related_entity_id:42};
  expect(notificationDestination(notice,{organizationSlug:'nlu'})).toBe('/nlu/office-checkin-responses/42');
  expect(notificationDestination(notice)).toBe('/office-checkin-responses/42');
  expect(notificationDestination({...notice,related_entity_id:'bad'})).toBeNull();
});

it('opens a provider reply on the exact agency appointment', () => {
  const notice = {type:'client_appointment_reply', related_entity_type:'appointment', related_entity_id:12, agency_id:6};
  expect(notificationDestination(notice,{organizationSlug:'example'})).toEqual({path:'/example/my-schedule',query:{
    scheduleAction:'appointment',scheduleAppointmentId:'12',scheduleAgencyId:'6',scheduleMode:'self'
  }});
  expect(notificationDestination({...notice,related_entity_id:0})).toBeNull();
});
