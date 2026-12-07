import { createHash } from 'node:crypto';

// Hash the persisted representation, before decryption. Timestamps alone are
// insufficient: this table can receive several writes in the same second.
export const CLINICAL_DRAFT_SNAPSHOT_COLUMNS = Object.freeze([
  'agency_id', 'client_id', 'office_event_id', 'clinical_session_id',
  'service_code', 'program_id', 'date_of_service', 'initials',
  'input_text', 'output_json', 'archived_at', 'created_at', 'updated_at'
]);

export const CLINICAL_DRAFT_BINARY_COLUMNS = new Set([
  'service_code', 'initials', 'input_text', 'output_json'
]);

export function clinicalDraftRevision(row) {
  if (!row) return null;
  const values = ['id', 'user_id', ...CLINICAL_DRAFT_SNAPSHOT_COLUMNS].map(key => {
    const value = row[key];
    return value == null ? null : value instanceof Date ? value.toISOString() : String(value);
  });
  return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

export function clinicalDraftConflict() {
  return Object.assign(new Error('This draft changed in another window or during this request. Your unsaved text is still in this window. Keep it open, review the latest saved draft separately, and reconcile your changes before saving.'), {
    status: 409, code: 'CLINICAL_DRAFT_CONFLICT'
  });
}

export function assertClinicalDraftRevision(row, expectedRevision) {
  if (row?.archived_at) {
    throw Object.assign(new Error('This draft has been archived. Reopen its current record before editing; your unsaved text has not been applied.'), {
      status: 409, code: 'CLINICAL_DRAFT_NOT_EDITABLE'
    });
  }
  if (expectedRevision == null || expectedRevision === '') {
    throw Object.assign(new Error('This window does not have the current draft version. Preserve your unsaved text, then reopen the draft in an updated window before saving.'), {
      status: 428, code: 'CLINICAL_DRAFT_REVISION_REQUIRED'
    });
  }
  if (typeof expectedRevision !== 'string' || expectedRevision !== clinicalDraftRevision(row)) throw clinicalDraftConflict();
}
