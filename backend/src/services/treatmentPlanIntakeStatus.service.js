import ClientIntakeNoteDraft from '../models/ClientIntakeNoteDraft.model.js';
import ClinicalNote from '../models/clinical/ClinicalNote.model.js';
import { intakeDraftChartSummary } from './intakeDraftReview.service.js';

export const assessmentFirstSource = 'note_aid_assessment_first';

export function planIntakeStatus({ signed = false, drafts = [] } = {}) {
  if (signed || drafts.some(row => row.status === 'final')) return 'signed';
  if (drafts.some(row => row.records_import && row.available_for_care)) return 'imported_available';
  if (drafts.some(row => ['draft', 'diagnosis_pending', 'ready'].includes(row.status))) return 'draft';
  return 'none';
}

export async function readPlanIntakeStatus(key) {
  const [signed, drafts] = await Promise.all([
    ClinicalNote.hasSignedIntakeForClient(key, { careVisible: true }),
    ClientIntakeNoteDraft.listForClient(key)
  ]);
  return planIntakeStatus({ signed, drafts: drafts.map(row => intakeDraftChartSummary(row)) });
}
