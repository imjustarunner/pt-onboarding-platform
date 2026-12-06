import { parseMeetingSettings } from './meetingSettingsPolicy.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

export function inPersonMeeting(event) {
  const modality = String(event.modality || parseMeetingSettings(event.meeting_settings_json).modality || '').toUpperCase();
  return modality ? ['IN_PERSON','IN-PERSON'].includes(modality)
    : event.platform_video_link != null && Number(event.platform_video_link) === 0 && !event.google_meet_link;
}
export function staffMeetingNeedsFinalization(event, now = new Date()) {
  return event.kind === 'HUDDLE' && ['cpa','mentorship'].includes(event.meeting_subtype)
    && event.status === 'ACTIVE' && !event.meeting_completed_at && !Number(event.manual_meeting_logged || 0) && inPersonMeeting(event)
    && parseUtcDate(event.start_at) <= now;
}
export function meetingLocation(event) {
  return event.location_text || parseMeetingSettings(event.meeting_settings_json).locationText || '';
}

// Null-safe counterpart for bounded calendar/worker queries. Alias is internal.
export function inPersonMeetingSql(alias='e') {
  return `(UPPER(COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${alias}.meeting_settings_json,'$.modality')),'')) IN ('IN_PERSON','IN-PERSON')
    OR (JSON_EXTRACT(${alias}.meeting_settings_json,'$.modality') IS NULL AND COALESCE(${alias}.platform_video_link,1)=0 AND COALESCE(${alias}.google_meet_link,'')=''))`;
}
