/**
 * Normalize a service-date calendar label, not an appointment instant.
 *
 * Both application pools use timezone +00:00. mysql2 may therefore return a
 * DATE column as a Date at UTC midnight; using String(date) would compare a
 * locale label such as "Sun Oct 18" with "2026-10-19". Keep its UTC calendar
 * date. Scheduled appointment instants must still be converted separately in
 * their source timezone before comparing them with this value.
 */
export function normalizeClinicalServiceDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return null;
    return validCalendarDate(value.toISOString().slice(0, 10));
  }
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  // Preserve compatible DATE/serialized DATE inputs, while refusing arbitrary
  // suffixes that previously passed because only the first ten characters were
  // inspected. A timestamp supplied here still represents its calendar label.
  const match = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?)?$/i);
  if (!match || !validCalendarDate(match[1])) return null;
  if (match[2] !== undefined) {
    if (Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] || 0) > 59) return null;
    const instant = new Date(raw.replace(' ', 'T') + (match[5] ? '' : 'Z'));
    if (!Number.isFinite(instant.getTime())) return null;
  }
  return match[1];
}

function validCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
}
