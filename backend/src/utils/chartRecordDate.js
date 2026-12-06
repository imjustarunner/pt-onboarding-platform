/** A record's event date is separate from its immutable creation/signing time. */
export function chartRecordDate(value) {
  if (value == null || value === '') return null;
  const date = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    throw Object.assign(new Error('Choose a valid record date.'), { status: 400 });
  }
  return date;
}
