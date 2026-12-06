/** A read-only attendance outcome still has a full in-app session/meeting record. */
export function hasFullScheduleRecord(item) {
  if(!item || item.canView===false)return false;
  return ['SESSION','TEAM_MEETING','HUDDLE'].includes(String(item.eventKind || '').toUpperCase())
    && (Number(item.eventId)>0 || Number(item.appointmentId)>0);
}
