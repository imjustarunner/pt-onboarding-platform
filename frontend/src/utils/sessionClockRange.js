// Wall-clock arithmetic only. The booking layer still applies its selected timezone
// and validates nonexistent DST times; never parse these values in the browser zone.
export function endMinutesForClock(startMinutes, clockMinutes, overnight = false) {
  if (!Number.isInteger(startMinutes) || startMinutes < 0 || startMinutes >= 1440 ||
      !Number.isInteger(clockMinutes) || clockMinutes < 0 || clockMinutes >= 1440) throw new Error('Invalid session clock time.');
  if (overnight && clockMinutes < startMinutes) return clockMinutes + 1440;
  return clockMinutes === 0 && !overnight ? 1440 : clockMinutes;
}
export function sessionEndWall(dateYmd, hour, minute = 0) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd) || !Number.isInteger(hour) || hour < 0 || hour >= 48 || !Number.isInteger(minute) || minute < 0 || minute > 59) throw new Error('Invalid session end time.');
  const date = new Date(dateYmd + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + Math.floor(hour / 24));
  return `${date.toISOString().slice(0,10)}T${String(hour%24).padStart(2,'0')}:${String(minute).padStart(2,'0')}:00`;
}
