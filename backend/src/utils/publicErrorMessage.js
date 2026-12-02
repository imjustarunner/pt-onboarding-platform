const technical = /unknown column|sqlstate|ER_[A-Z_]+|sql syntax|\bSELECT\b.+\bFROM\b|\bINSERT INTO\b|\bat \S+\.(?:js|ts):\d+|field list|foreign key constraint/i;

/** Keep database and stack details in server logs, never in user-facing errors. */
export function publicErrorMessage(error, fallback = 'We could not complete this request. Please try again. If it continues, contact support.') {
  const message = String(error?.message || '');
  if (!message || technical.test(message) || error?.sqlMessage || /^ER_/.test(String(error?.code || ''))) return fallback;
  return message;
}

const expectedRejections = new Map([
  ['SCHOOL_EMAIL_SCHOOL_ACCESS_REQUIRED', 403],
  ['SCHOOL_EMAIL_GROUP_MEMBERSHIP_REQUIRED', 403],
  ['SCHOOL_EMAIL_GROUP_NOT_CONFIGURED', 409],
  ['SCHOOL_EMAIL_ADDRESS_NOT_CONFIGURED', 409]
]);

export function expectedRequestRejection(error) {
  const status = expectedRejections.get(error?.code);
  if (!status || status !== error.status || error.sqlMessage || error.sqlState || error.errno) return null;
  return { code: error.code, status };
}
