// A blank date can be acknowledged only for the reviewed diagnoses on this intake.
export function unknownIntakeEventCodes(diagnoses) {
  return [...new Set((diagnoses || []).filter(row =>
    !String(row.stressorEventMonth ?? row.stressor_event_month ?? row.review?.stressor_event_month ?? '').trim()
  ).map(row => String(row.icd10_code || row.icd10Code || row.code || '').toUpperCase())
    .filter(code => /^F43\.2/.test(code)))].sort();
}

export function matchesUnknownCodes(acknowledged, missing) {
  return Array.isArray(acknowledged) && acknowledged.length === missing.length &&
    missing.every(code => acknowledged.includes(code));
}
