import { syntheticBillingRow } from './billingTransactionFilters.js';
import { csvCell } from '../utils/securityEvidence.js';
import { billingWorkSubmissionType, worklistClientLabel } from './billingWorkItems.service.js';
import { clinicalBillingStage } from './billingClinicalApproval.service.js';

const fields = {
  organization: 'Organization',
  date_of_service: 'Date of service',
  claimmd_submitted_at: 'Submitted date',
  client_name: 'Client',
  service_code: 'Service',
  provider_name: 'Provider',
  rendering_provider_name: 'Rendering provider',
  modifiers: 'Modifiers by service line',
  claim_reference: 'Claim reference',
  provider_credential: 'Provider credential',
  license_status: 'License status',
  provider_billing_mode: 'Provider billing setting',
  service_location_name: 'Service location',
  recorded_minutes: 'Recorded minutes',
  billing_provider_name: 'Billed as provider',
  supervisor_name: 'Supervisor on record',
  assigned_supervisor_names: 'Assigned clinical supervisor',
  amount_cents: 'Charge',
  place_of_service: 'Place of service',
  diagnosis_codes: 'Diagnoses',
  units: 'Units',
  stage: 'Billing stage',
  payer_name: 'Payer',
  submission_type: 'Submission type',
};
const defaults = [
  'organization',
  'date_of_service',
  'client_name',
  'service_code',
  'provider_name',
  'assigned_supervisor_names',
  'billing_provider_name',
  'amount_cents',
  'stage',
];

function noteStatus(row) {
  const stage = clinicalBillingStage(row);
  if (stage === 'ready_to_submit') return 'Finalized';
  if (stage === 'revisions_needed') return 'Revisions needed';
  if (stage === 'pending_review') return 'Pending clinical review';
  if (stage === 'draft') return 'Draft';
  return row.claimId ? 'No note linked to claim' : 'No note';
}

export function worklistCsv(rows, organizations, query) {
  // Downloads always use a coded client field, including when names are visible on screen.
  const mode = query.clientDisplay || 'chart';
  const display = mode === 'name' ? 'chart' : mode;
  worklistClientLabel({}, display);
  const selected =
    query.columns == null ? defaults : query.columns === '' ? [] : String(query.columns).split(',');
  if (selected.some((key) => !Object.hasOwn(fields, key)))
    throw Object.assign(new Error('Choose valid worklist columns.'), { status: 400 });
  const columns = [...new Set(selected)].filter((key) => key !== 'client_name' || display !== 'hidden');
  const names = new Map(organizations.map((o) => [Number(o.id), o.name]));
  function value(row, key) {
    switch (key) {
      case 'claim_reference':
        return row.claim_reference || row.claim_number || (row.claimId ? 'Claim #'+row.claimId : '');
      case 'client_name':
        return worklistClientLabel(row, display);
      case 'organization':
        return names.get(Number(row.agency_id));
      case 'stage':
        return row.stageLabel || row.stage;
      case 'amount_cents':
        return row.amount_cents == null ? '' : (Number(row.amount_cents) / 100).toFixed(2);
      case 'diagnosis_codes':
        return (row.diagnosis_codes || []).join(', ');
      case 'submission_type':
        return billingWorkSubmissionType(row);
      default:
        return row[key];
    }
  }
  const header = columns.map((k) =>
    k === 'client_name' ? (display === 'initials' ? 'Client initials' : 'Coded chart reference') : fields[k],
  );
  const includeTest = query.includeDemo === true || query.includeDemo === 'true' || query.includeDemo === '1';
  const includeArchived = ['all', 'archived'].includes(query.archiveStatus);
  const body = [
    [
      'Work item type',
      'Work item reference',
      'Note status',
      ...(includeTest ? ['Test record'] : []),
      ...(includeArchived ? ['Archived'] : []),
      ...header,
      ...(columns.includes('amount_cents') ? ['Currency'] : []),
    ],
    ...rows.map((row) => [
      row.claimId ? 'Claim' : row.source || 'Service',
      row.key,
      noteStatus(row),
      ...(includeTest ? [syntheticBillingRow(row) ? 'Yes' : 'No'] : []),
      ...(includeArchived ? [row.administrativeArchive ? 'Yes' : 'No'] : []),
      ...columns.map((k) => value(row, k)),
      ...(columns.includes('amount_cents')
        ? [row.amount_cents == null ? '' : row.currency_code || 'USD']
        : []),
    ]),
  ];
  return '\uFEFF' + body.map((line) => line.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
