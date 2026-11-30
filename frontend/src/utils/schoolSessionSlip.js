const escape = value => String(value || '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
// Allowlist the pickup details. Do not serialize the appointment object, private
// session pins, diagnoses, service codes, account numbers, or guardian details.
export function schoolSessionSlip(appointment, { schoolName = '', providerName = '', timeZone = 'America/Denver' } = {}) {
  const date = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(appointment.startAt));
  const clock = value => new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(new Date(value));
  const minutes = Math.max(0, Math.round((new Date(appointment.endAt) - new Date(appointment.startAt)) / 60000));
  return `<!doctype html><html><head><meta charset="utf-8"><title>School session slip</title><style>body{font:18px system-ui,sans-serif;color:#173a50;padding:32px}article{border:2px solid #cedbe8;border-radius:12px;padding:24px}h1{font-size:24px}dt{font-weight:700;margin-top:14px}dd{margin:4px 0}footer{margin-top:24px;font-size:14px}</style></head><body><article><h1>School session slip</h1><dl><dt>Student</dt><dd>${escape(appointment.clientLabel)}</dd><dt>Date</dt><dd>${escape(date)}</dd><dt>Time</dt><dd>${escape(clock(appointment.startAt))}–${escape(clock(appointment.endAt))} · ${minutes} minutes</dd>${schoolName ? `<dt>School</dt><dd>${escape(schoolName)}</dd>` : ''}${providerName ? `<dt>Provider</dt><dd>${escape(providerName)}</dd>` : ''}</dl><footer>Please return the student to class after the session.</footer></article></body></html>`;
}
