import { parseMeetingSettings } from './meetingSettingsPolicy.js';
import { parseUtcDate } from '../utils/officeEventDateTime.util.js';

export const INVITATION_SNOOZE_MS = 12 * 60 * 60 * 1000;

// Existing trainings close at their start time unless an earlier deadline is configured.
export function trainingRegistrationClosesAt(event) {
  const start = parseUtcDate(event.registration_start_at ?? event.start_at ?? event.startAt);
  const settings = parseMeetingSettings(event.meeting_settings_json);
  const limit = start && settings.trainingRsvpLeadMinutes === 30 ? new Date(+start - 30*60000) : start;
  const configured = parseUtcDate(settings.registrationClosesAt);
  const deadline = configured && (!limit || configured < limit) ? configured : limit;
  return deadline && Number.isFinite(deadline.getTime()) ? deadline.toISOString() : null;
}

// A date-specific override leaves registration through the series invitation intact.
export function sessionRegistrationClosesAt(event) {
  const settings = parseMeetingSettings(event.meeting_settings_json);
  return trainingRegistrationClosesAt({
    start_at: event.start_at,
    meeting_settings_json: { trainingRsvpLeadMinutes:settings.trainingRsvpLeadMinutes, registrationClosesAt: settings.sessionRegistrationClosesAt ?? settings.registrationClosesAt }
  });
}

export function invitationSnoozedUntil(prompt, now = new Date()) {
  const deadline = Date.parse(prompt.registrationClosesAt || prompt.signupClosesAt || prompt.startAt);
  const cutoff = deadline - INVITATION_SNOOZE_MS;
  if (!Number.isFinite(cutoff) || now.getTime() >= cutoff) return null;
  return new Date(Math.min(now.getTime() + INVITATION_SNOOZE_MS, cutoff));
}
