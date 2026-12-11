// Enrollment paperwork and H0031/90791 clinical intake records have separate
// provenance. These helpers consume already-authorized API responses; they do
// not establish access, a completed encounter, a signature, or billing readiness.
const INTAKE_CODES = new Set(['H0031', '90791']);
const OPEN_STATUSES = new Set(['draft', 'ready', 'diagnosis_pending']);
const RECORD_STATUSES = new Set(['signed', 'imported_available', 'draft', 'none']);
const text = value => typeof value === 'string' ? value.trim() : '';
const status = row => text(row?.status).toLowerCase();
const supportedIntake = row => INTAKE_CODES.has(text(row?.serviceCode || row?.service_code).toUpperCase());
const currentRecord = row => supportedIntake(row)
  && (status(row) === 'final' || OPEN_STATUSES.has(status(row)));

/**
 * GET /clients/:id/records-copy-blocks contains scrubbed enrollment answers and
 * their summary. Its legacy `intakeNarrative` key is not a clinical intake note.
 * Only the two documented scrubbed fields are accepted; demographics and unknown
 * legacy text/blocks are not implicitly passed into a clinical writer preview.
 */
export function enrollmentSummaryFromCopyBlocks(data) {
  return [
    text(data?.clinicalDeidentified) && `Enrollment responses (de-identified)\n${text(data.clinicalDeidentified)}`,
    text(data?.intakeNarrative) && `Enrollment summary\n${text(data.intakeNarrative)}`
  ].filter(Boolean).join('\n\n').slice(0, 6000);
}

/** A draft can seed the note editor only from its named clinical section. */
export function intakePresentingProblem(draft, serviceCode) {
  if (!supportedIntake(draft) || !currentRecord(draft) ||
      text(draft.serviceCode || draft.service_code).toUpperCase() !== text(serviceCode).toUpperCase()) return '';
  const section = Array.isArray(draft.sections) && draft.sections.find(row =>
    ['presenting problem', 'presenting concern', 'chief complaint'].includes(text(row?.label).toLowerCase().replace(/:$/, '')));
  return text(section?.body);
}

/** Clinical note sections come only from the dedicated clinical intake API. */
export function clinicalIntakeSummaryFromDraft(draft) {
  if (!supportedIntake(draft) || !['final', ...OPEN_STATUSES].includes(status(draft))) return '';
  return (Array.isArray(draft.sections) ? draft.sections : [])
    .map(section => [text(section?.label), text(section?.body)].filter(Boolean).join('\n'))
    .filter(Boolean).join('\n\n').slice(0, 6000);
}

/**
 * Match the existing server treatmentPlanIntakeStatus contract. Imported
 * clinical records can already be available for care before local finalization;
 * preserve that distinction instead of labeling them signed or completed.
 * `chartStatus` must be the current authorized chart's treatmentPlanIntakeStatus.
 * Do not pass generic document titles, enrollment summaries, or optimistic flags.
 * An explicit server status, including none/draft, takes precedence over rows.
 * Fallback rows must already be known to belong to the current client/agency;
 * the dedicated draft response itself does not include those scope fields.
 */
export function clinicalIntakeRecordStatus({ chartStatus = '', draft = null, intakeNotes = [] } = {}) {
  if (RECORD_STATUSES.has(chartStatus)) return chartStatus;
  const summaries = (Array.isArray(intakeNotes) ? intakeNotes : []).filter(currentRecord);
  const rows = [draft, ...(Array.isArray(intakeNotes) ? intakeNotes : [])].filter(currentRecord);
  if (rows.some(row => status(row) === 'final' && row.available_for_care !== false)) return 'signed';
  // Detailed /intake-note responses expose recordsImport rather than
  // available_for_care. Its allowed open statuses have the same server contract.
  const importedDraft = currentRecord(draft) && draft.recordsImport === true
    && OPEN_STATUSES.has(status(draft)) && draft.available_for_care !== false;
  const importedSummary = summaries.some(row => row.records_import === true
    && row.available_for_care === true && OPEN_STATUSES.has(status(row)));
  if (importedDraft || importedSummary) return 'imported_available';
  if (rows.some(row => OPEN_STATUSES.has(status(row)))) return 'draft';
  return 'none';
}

export function clinicalIntakeOnFile(sources) {
  return ['signed', 'imported_available'].includes(clinicalIntakeRecordStatus(sources));
}

export function clinicalIntakeStatusText(value) {
  return {
    signed: 'Finalized on file',
    imported_available: 'Imported record on file',
    draft: 'Draft only',
    none: 'None on file',
    loading: 'Checking clinical intake…',
    unavailable: 'Status unavailable'
  }[value] || 'Status unavailable';
}
