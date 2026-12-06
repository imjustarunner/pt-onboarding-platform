import { normalizeMeetingNotificationRules } from './meetingNotificationPolicy.js';
export const MEETING_TYPES = {
  training: 'Scheduled training', general: 'General team meeting', huddle: 'Huddle', cpa: 'CPA Meeting', mentorship: 'Mentorship Meeting', admin: 'Admin Meeting', town_hall: 'Town Hall',
  interview: 'Interview', evaluation: 'Employee Evaluation',
  leadership_circle: 'Leadership Circle', supervisors_meeting: 'Supervisors meeting'
};
export const ADMIN_ONLY_MEETING_TYPES = new Set(['leadership_circle', 'supervisors_meeting']);
export function defaultMeetingSettings(type = 'general') {
  return { agenda: type !== 'interview', goals: type !== 'interview', actionItems: type !== 'interview',
    attendance: true, rsvpEnabled: true, transcription: type !== 'training', screenShare: true, dialIn: false,
    compensation: ['interview','training','huddle','cpa','mentorship','admin','town_hall','evaluation','leadership_circle','supervisors_meeting'].includes(type),
    reminders: type === 'training' ? [10080,1440,60] : type === 'interview' ? [10080,1440,60,5] : ['business_days_3', 1440, 5] };
}
export function parseMeetingSettings(raw) {
  if (typeof raw === 'string') { try { return JSON.parse(raw); } catch { return {}; } }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}
export function meetingRsvpEnabled(event = {}) {
  return parseMeetingSettings(event.meeting_settings_json).rsvpEnabled !== false;
}

export function normalizeMeetingSettings(raw, defaults = defaultMeetingSettings()) {
  const input = parseMeetingSettings(raw);
  const result = { ...defaults };
  for (const key of ['agenda','goals','actionItems','attendance','transcription','screenShare','compensation','dialIn','includeGoogleDialIn','rsvpEnabled']) {
    if (input[key] !== undefined) {
      if (typeof input[key] !== 'boolean') throw Object.assign(new Error(`Invalid meeting setting: ${key}`), { status: 400 });
      result[key] = input[key];
    }
  }
  if (input.modality !== undefined) {
    if (!['VIRTUAL', 'IN_PERSON'].includes(input.modality)) {
      throw Object.assign(new Error('Choose a valid meeting format.'), { status: 400 });
    }
    result.modality = input.modality;
  }
  if (input.locationText !== undefined || input.invitationMessage !== undefined) {
    for (const [key,max] of [['locationText',500],['invitationMessage',5000]]) {
      if (input[key] === undefined) continue;
      if (typeof input[key] !== 'string' || input[key].length > max) throw Object.assign(new Error(`Keep ${key==='locationText'?'the meeting location':'the invitation message'} within ${max} characters.`),{status:400});
      result[key]=input[key].trim();
    }
  }
  if (input.personalEmailInviteeIds !== undefined) {
    if (!Array.isArray(input.personalEmailInviteeIds) || input.personalEmailInviteeIds.length>500 || input.personalEmailInviteeIds.some(id=>!Number.isSafeInteger(id)||id<1)) throw Object.assign(new Error('Choose valid staff members for personal email copies.'),{status:400});
    result.personalEmailInviteeIds=[...new Set(input.personalEmailInviteeIds)];
  }
  if(input.invitationChannels!==undefined) {
    if(!Array.isArray(input.invitationChannels) || input.invitationChannels.some(channel=>!['email','sms','in_app'].includes(channel)))throw Object.assign(new Error('Choose valid meeting invitation channels.'),{status:400});
    result.invitationChannels=[...new Set(input.invitationChannels)];
  }
  if(input.notificationRules===null)delete result.notificationRules;
  else if(input.notificationRules!==undefined)result.notificationRules=normalizeMeetingNotificationRules(input.notificationRules);
  if (input.reminders !== undefined) {
    if (!Array.isArray(input.reminders) || input.reminders.length > 10 || input.reminders.some(v => v !== 'business_days_3' && (!Number.isInteger(v) || v < 1 || v > 10080))) {
      throw Object.assign(new Error('Choose up to 10 reminders, between one minute and seven days before.'), { status: 400 });
    }
    result.reminders = [...new Set(input.reminders)];
  }
  if (input.trainingReminderMode !== undefined) {
    if (!['standard', 'configured_only'].includes(input.trainingReminderMode)) {
      throw Object.assign(new Error('Choose a valid training reminder policy.'), { status: 400 });
    }
    result.trainingReminderMode = input.trainingReminderMode;
  }
  if (input.registrationClosesAt !== undefined) {
    const at = input.registrationClosesAt;
    if (at !== null && (typeof at !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(at) || !Number.isFinite(Date.parse(at)))) {
      throw Object.assign(new Error('Choose a valid registration deadline with a time zone.'), { status: 400 });
    }
    result.registrationClosesAt = at === null ? null : new Date(at).toISOString();
  }
  return result;
}

export function meetingTypeForEvent(event = {}) {
  const subtype = String(event.meeting_subtype || 'general').toLowerCase();
  return String(event.kind || '').toUpperCase() === 'HUDDLE' && !['cpa', 'mentorship'].includes(subtype)
    ? 'huddle' : subtype;
}

const agencyOpenMeetingTypes = ['general', 'town_hall'];

export function isAgencyOpenTeamMeeting(event) {
  return event.kind === 'TEAM_MEETING'
    && agencyOpenMeetingTypes.includes(event.meeting_subtype || 'general')
    && !Number(event.is_private) && Number(event.agency_id) > 0
    && parseMeetingSettings(event.meeting_settings_json).agencyOpen === true;
}

export function agencyOpenTeamMeetingSql(alias) {
  return `${alias}.kind='TEAM_MEETING'
    AND COALESCE(${alias}.meeting_subtype,'general') IN ('${agencyOpenMeetingTypes.join("','")}')
    AND COALESCE(${alias}.is_private,0)=0
    AND JSON_CONTAINS(${alias}.meeting_settings_json,'true','$.agencyOpen')`;
}

export function resolveAgencyOpenMeeting(requested, event) {
  if (requested !== undefined && typeof requested !== 'boolean') {
    throw Object.assign(new Error('Choose whether the meeting is open to agency staff.'), { status: 400 });
  }
  if (requested === undefined) return isAgencyOpenTeamMeeting(event);
  if (requested && !isAgencyOpenTeamMeeting({ ...event, meeting_settings_json: { agencyOpen: true } })) {
    throw Object.assign(new Error('Only non-private team meetings and town halls can be open to agency staff.'), { status: 400 });
  }
  return requested;
}
