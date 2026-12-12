import { determineLicenseStatus, isBachelorsCredentialText } from '../utils/credentialNormalization.js';
import { isInitialClaimForBatch, isUnsentClaimForBatch } from './claimBatchPolicy.js';
import { decryptFamilyBilling } from './familyBillingEncryption.service.js';
import { utcDateToZonedYmd, utcMysqlToIso } from '../utils/zonedWallTime.util.js';
import { syntheticBillingRow, includesDemoBilling, parseTransactionFilters } from './billingTransactionFilters.js';
import { attachClaimReferences } from './clinicalClaimReferences.service.js';
import { collapseClaimAttempts } from './claimFamily.service.js';
import { attachClinicalWorkArchives, filterClinicalWorkArchiveStatus } from './clinicalWorkArchiveRead.service.js';
import { clinicalBillingStage, clinicalApprovalFields, clinicalApprovalJoins } from './billingClinicalApproval.service.js';

const object = value => { try { return typeof value === 'string' ? JSON.parse(value) : value || {}; } catch { return {}; } };
const id = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const date = value => value instanceof Date ? value.toISOString().slice(0, 10) : /^\d{4}-\d{2}-\d{2}/.test(String(value || '')) ? String(value).slice(0, 10) : null;
const encounterDate = row => utcDateToZonedYmd(utcMysqlToIso(row.scheduled_start_at), row.source_timezone || 'America/Denver');
const missing = error => ['ER_NO_SUCH_TABLE', 'ER_BAD_FIELD_ERROR'].includes(error?.code);
const labels = { note_needed: 'Note Needed', draft: 'Draft', pending_review: 'Pending Review', revisions_needed: 'Revisions Needed', ready_to_submit: 'Final checks required', submitted: 'Submitted', processing: 'Processing', paid: 'Paid', denied: 'Denied', rejected:'Rejected', on_hold: 'On hold', closed: 'Closed' };
const marks = values => values.map(() => '?').join(',');
const stageAliases = { ready: 'ready_to_submit', in_progress: 'processing' };
export const billingWorkSubmissionType = row => !row.claimId ? 'Not submitted' : ['replacement','corrected'].includes(row.resubmission_type) ? 'Replacement / corrected' : row.resubmission_type==='void' ? 'Void / cancellation' : ['resubmit','original_retry'].includes(row.resubmission_type) ? 'Resubmission after rejection' : Number(row.payer_sequence || 1)===2 ? 'Secondary claim' : 'Original claim';
export const claimQueueFilters=['pending_submission','pending_initial_submission','pending_resubmission','open','information_required','needs_review','needs_help','submitted_or_processing','awaiting_signatures'];
export function billingDashboardBucket(row) {
  if (!Number(row.claimId) || ['paid','void','voided','closed','adjusted'].includes(row.claim_lifecycle)) return null;
  const stage=row.stage || billingWorkStage(row);
  if (['paid','closed'].includes(stage)) return null;
  if (Number(row.service_change_pending)) return 'needsHelp';
  if (stage==='submitted' || (stage==='processing'&&!row.billing_issue_open)) return 'submitted';
  if (row.billing_issue_open || Number(row.service_change_pending) || ['rejected','denied','on_hold','revisions_needed'].includes(stage)) return 'needsHelp';
  if (['draft','note_needed'].includes(stage) || (Object.hasOwn(row,'provider_signed_at')&&!row.provider_signed_at)) return 'awaitingSignatures';
  return 'review';
}
export async function attachBillingClaimIssues(items,agencyIds,main) {
  if(!agencyIds.length||!items.some(row=>Number(row.claimId)))return;
  const [tasks]=await main.execute(`SELECT assigned_to_agency_id AS agency_id,source_ref_id AS claim_id FROM tasks
    WHERE assigned_to_agency_id IN (${marks(agencyIds)}) AND source_ref_type='billing_claim_followup'
    AND status NOT IN ('completed','overridden','cancelled','canceled')`,agencyIds);
  const pending=new Set(tasks.map(task=>`${task.agency_id}:${task.claim_id}`));
  for(const item of items)item.billing_issue_open=pending.has(`${item.agency_id}:${item.claimId}`);
}
export function matchesClaimQueue(row,status) {
  if(status==='needs_review')return billingDashboardBucket(row)==='review';
  if(status==='awaiting_signatures')return billingDashboardBucket(row)==='awaitingSignatures';
  if(status==='needs_help')return billingDashboardBucket(row)==='needsHelp';
  if(status==='submitted_or_processing')return billingDashboardBucket(row)==='submitted';
  const pendingInitial=!!row.claimId && row.stage==='ready_to_submit' && !row.resubmission && !(Number(row.attempt_count)>1);
  const pendingRetry=row.stage==='rejected' || (!!row.resubmission && ['ready_to_submit','on_hold'].includes(row.stage));
  if(status==='pending_initial_submission')return pendingInitial;
  if(status==='pending_resubmission')return pendingRetry;
  if(status==='pending_submission')return pendingInitial||pendingRetry;
  if(status==='open')return !['closed','paid'].includes(row.stage);
  if(status==='information_required')return ['rejected','on_hold','revisions_needed'].includes(row.stage);
  return status==='all' || (status==='attention'?['rejected','on_hold','denied','revisions_needed','note_needed'].includes(row.stage):row.stage===status);
}

export function billingWorkStage(row) {
  const lifecycle = String(row.claim_lifecycle || '').toLowerCase();
  if (['void', 'voided', 'closed'].includes(lifecycle)) return 'closed';
  if (lifecycle === 'paid') return 'paid';
  if (lifecycle === 'denied') return 'denied';
  if (lifecycle === 'rejected') return 'rejected';
  if (['submitted', 'accepted'].includes(lifecycle)) return 'submitted';
  if (['queued', 'processing', 'pending_payer', 'adjusted'].includes(lifecycle)) return 'processing';
  if (['rejected', 'on_hold', 'held', 'reconciliation_required'].includes(lifecycle) || Number(row.service_change_pending)) return 'on_hold';
  const clinicalStage = clinicalBillingStage(row);
  if (clinicalStage) return clinicalStage;
  if (row.claimId && lifecycle === 'ready') return 'ready_to_submit';
  return 'note_needed';
}

export function normalizeBillingWorkItem(row) {
  const context = object(row.encounter_context_json), metadata = object(row.claim_metadata_json);
  const codes = object(row.diagnosis_codes_json);
  const lines = object(row.claim_lines_json);
  if (Array.isArray(lines)) lines.sort((a,b) => Number(a.lineNumber || 0)-Number(b.lineNumber || 0));
  const primaryLine = Array.isArray(lines) ? lines[0] : null;
  const modifierLines = (Array.isArray(lines) ? lines : []).map(line => {
    const modifiers = typeof line.modifiers === 'string' ? object(line.modifiers) : line.modifiers;
    return Array.isArray(modifiers) && modifiers.length ? `${line.procedureCode || 'Line '+line.lineNumber}: ${modifiers.join(', ')}` : null;
  }).filter(Boolean);
  const item = { ...row, modifiers:modifierLines.join(' · ') || null, claimId: id(row.claimId), id: id(row.claimId), agency_id: id(row.agency_id), client_id: id(row.client_id),
    clinical_note_id: id(row.clinical_note_id), clinical_session_id: id(row.clinical_session_id), draft_id: id(row.draft_id),
    date_of_service: date(row.date_of_service || context.dateOfService || row.service_date) || encounterDate(row),
    service_code: primaryLine?.procedureCode || context.serviceCode || row.service_code || null,
    units: primaryLine?.units ?? context.billingPrimaryUnits ?? row.units ?? null,
    recorded_minutes: context.durationMinutes ?? row.duration_minutes ?? null,
    service_location_id: id(row.service_location_id || context.serviceLocationId),
    claimmd_submitted_at: row.claimmd_submitted_at instanceof Date ? row.claimmd_submitted_at.toISOString() : row.claimmd_submitted_at || null,
    closure: metadata.claimClosure || null,
    closed_by_user_id: id(metadata.claimClosure?.actorUserId),
    place_of_service: row.place_of_service || context.placeOfService || null,
    duration_minutes: context.durationMinutes ?? row.duration_minutes ?? null,
    clinical_place_of_service: context.placeOfService || null,
    diagnosis_codes: Array.isArray(codes) ? codes.map(code => typeof code === 'string' ? code : code.code || code.icd10_code || code.icd10Code || code.diagnosisCode).filter(Boolean) : [], service_lines: Array.isArray(lines) ? lines : [],
    provider_user_id: id(row.provider_user_id),
    billing_provider_user_id: id(metadata.billingUserId || row.billing_provider_user_id),
    rendering_provider_user_id: id(metadata.renderingUserId || (!row.claimId && (row.rendering_provider_user_id || row.provider_user_id))),
    supervisor_user_id: id(row.supervisor_user_id),
    amount_cents: row.amount_cents == null ? null : Number(row.amount_cents), currency_code: row.currency_code || 'USD' };
  item.hiddenFromQueue = metadata.hiddenFromQueue === true;
  item.encounter_date_of_service = date(context.dateOfService || object(row.session_metadata_json).serviceDate) || encounterDate(row);
  item.encounter_timezone = row.source_timezone || 'America/Denver';
  item.service_date_mismatch = !!item.claimId && !!item.encounter_date_of_service && !!item.date_of_service && item.date_of_service !== item.encounter_date_of_service;
  item.stage = billingWorkStage(item); item.stageLabel = labels[item.stage];
  item.key = row.key || (item.claimId ? `claim:${item.claimId}` : item.clinical_note_id ? `note:${item.clinical_note_id}` : item.draft_id ? `draft:${item.draft_id}` : `session:${item.clinical_session_id}`);
  item.source = item.claimId ? 'claim' : item.clinical_note_id ? 'note' : item.draft_id ? 'draft' : row.source || 'clinical_session';
  item.readOnly = ['note_needed', 'draft', 'pending_review', 'revisions_needed'].includes(item.stage);
  item.canReviewClaim = !!item.claimId && !item.readOnly;
  item.canPrepareClaim = !item.claimId && item.stage === 'ready_to_submit' && !!item.clinical_note_id && !!item.clinical_session_id;
  item.canSubmit = false; // A fresh server review, not a list-row action, authorizes transmission.
  item.resubmission = metadata.resubmission || null;
  item.resubmission_type = metadata.resubmission?.kind || row.resubmission_type || (row.claim_frequency_code === '7' ? 'replacement' : row.claim_frequency_code === '8' ? 'void' : 'original');
  item.batchEditable = item.stage==='ready_to_submit' && !!item.claimId && isUnsentClaimForBatch({...row,hiddenFromQueue:item.hiddenFromQueue});
  item.batchInitial = item.batchEditable && isInitialClaimForBatch({...row,resubmission:item.resubmission,resubmission_type:item.resubmission_type});
  for (const key of ['claimmd_claim_id', 'claimmd_connection_id', 'encounter_context_json', 'session_metadata_json', 'claim_metadata_json', 'review_requests_json', 'claim_lines_json', 'diagnosis_codes_json', 'is_billable', 'requires_supervisor_cosign', 'has_original_signature']) delete item[key];
  return item;
}

const noteFields = `${clinicalApprovalFields},
  (SELECT COUNT(*) FROM clinical_note_addenda a WHERE a.clinical_note_id=n.id AND a.agency_id=n.agency_id) AS note_addendum_count,
  COALESCE(r.responsible_supervisor_user_id,n.supervisor_cosigned_by_user_id,JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.supervisionPolicyAtSignature.supervisorUserId'))) AS supervisor_user_id,
  JSON_EXTRACT(r.snapshot_json,'$.encounterContext') AS encounter_context_json`;
const versionJoins = clinicalApprovalJoins;

// Claims, authored drafts and documented services share one work queue. A read
// never manufactures a clinical encounter, signature, claim or amount owed.
export async function loadBillingWorkItems(agencyIds, deps) {
  if (!agencyIds.length) return { items: [], draftsAvailable: true, appointmentsAvailable: true };
  const scope = marks(agencyIds);
  const [claims] = await deps.clinical.execute(`SELECT c.id AS claimId,c.agency_id,c.client_id,c.clinical_session_id,c.parent_claim_id,c.payer_sequence,
    c.claim_number,c.billing_revision,c.claim_lifecycle,c.claim_status,c.claimmd_last_status,c.claimmd_submitted_at,c.claimmd_claim_id,c.claimmd_connection_id,c.amount_cents,c.currency_code,c.date_of_service,c.updated_at,c.payer_name,c.place_of_service,c.billing_npi,c.rendering_npi,
    c.diagnosis_codes_json,c.metadata_json AS claim_metadata_json,s.provider_user_id,s.service_code,s.duration_minutes,s.service_location_id,s.scheduled_start_at,s.source_timezone,s.metadata_json AS session_metadata_json,${noteFields},
    (SELECT JSON_ARRAYAGG(JSON_OBJECT('procedureCode',l.procedure_code,'units',l.units,'chargeCents',l.charge_cents,'lineNumber',l.line_number,'modifiers',l.modifiers_json,'serviceDate',l.service_date,'diagnosisPointers',l.diagnosis_pointers)) FROM clinical_claim_lines l WHERE l.clinical_claim_id=c.id) AS claim_lines_json,
    EXISTS(SELECT 1 FROM clinical_claim_change_requests ch WHERE ch.agency_id=c.agency_id AND ch.clinical_session_id=c.clinical_session_id AND ch.status IN ('pending','reconciliation_required')) AS service_change_pending
    FROM clinical_claims c LEFT JOIN clinical_sessions s ON s.id=c.clinical_session_id AND s.agency_id=c.agency_id
    LEFT JOIN clinical_notes n ON n.id=c.clinical_note_id AND n.agency_id=c.agency_id ${versionJoins}
    WHERE c.agency_id IN (${scope}) AND c.is_deleted=0 AND c.client_id IS NOT NULL`, agencyIds);
  const [sessions] = await deps.clinical.execute(`SELECT s.id AS clinical_session_id,s.agency_id,s.client_id,s.appointment_id,s.office_event_id,s.provider_user_id,s.rendering_provider_user_id,s.service_code,s.place_of_service,s.duration_minutes,s.service_location_id,s.updated_at,s.scheduled_start_at,s.source_timezone,
    COALESCE(JSON_UNQUOTE(JSON_EXTRACT(r.snapshot_json,'$.encounterContext.dateOfService')),JSON_UNQUOTE(JSON_EXTRACT(n.metadata_json,'$.dateOfService')),JSON_UNQUOTE(JSON_EXTRACT(s.metadata_json,'$.serviceDate'))) AS date_of_service,
    COALESCE(JSON_EXTRACT(r.snapshot_json,'$.metadataJson.diagnosisCodes'),
      JSON_EXTRACT(r.snapshot_json,'$.encounterContext.diagnosisCodes'),
      JSON_EXTRACT(r.snapshot_json,'$.metadataJson.structuredChart.diagnoses'),
      IF(r.id IS NULL AND n.provider_signed_at IS NOT NULL,COALESCE(JSON_EXTRACT(n.metadata_json,'$.diagnosisCodes'),
        JSON_EXTRACT(n.metadata_json,'$.structuredChart.diagnoses')),NULL)) AS diagnosis_codes_json,${noteFields}
    FROM clinical_sessions s LEFT JOIN clinical_notes n ON n.id=(SELECT n2.id FROM clinical_notes n2 WHERE n2.clinical_session_id=s.id AND n2.agency_id=s.agency_id AND n2.is_deleted=0 ORDER BY n2.id DESC LIMIT 1)
    ${versionJoins}
    WHERE s.agency_id IN (${scope}) AND s.service_code IS NOT NULL AND s.client_id IS NOT NULL
    AND LOWER(COALESCE(s.encounter_status,'')) NOT IN ('cancelled','canceled','no_show','void','voided','rescheduled')
    AND (n.id IS NOT NULL OR COALESCE(s.scheduled_end_at,s.scheduled_start_at)<UTC_TIMESTAMP())
    AND (n.id IS NULL OR COALESCE(n.note_type,'') NOT IN ('treatment_plan','discharge_summary','treatment_summary'))
    AND NOT EXISTS(SELECT 1 FROM clinical_claims c WHERE c.agency_id=s.agency_id AND c.clinical_session_id=s.id AND c.is_deleted=0)
    AND NOT EXISTS(SELECT 1 FROM clinical_claim_sessions cs WHERE cs.agency_id=s.agency_id AND cs.clinical_session_id=s.id)`, agencyIds);
  let drafts = [], appointments = [], draftsAvailable = true, appointmentsAvailable = true;
  try { [drafts] = await deps.main.execute(`SELECT d.id AS draft_id,d.agency_id,d.client_id,d.user_id AS provider_user_id,d.clinical_session_id,d.office_event_id,d.service_code,d.date_of_service,d.updated_at
    FROM clinical_note_drafts d JOIN clients c ON c.id=d.client_id AND c.agency_id=d.agency_id
    WHERE d.agency_id IN (${scope}) AND d.archived_at IS NULL AND d.client_id IS NOT NULL AND (d.clinical_session_id IS NOT NULL OR d.office_event_id IS NOT NULL)`, agencyIds); }
  catch (error) { if (!missing(error)) throw error; draftsAvailable = false; }
  try { [appointments] = await deps.main.execute(`SELECT a.id AS appointment_id,a.agency_id,ap.client_id,a.clinical_session_id,a.office_event_id,a.provider_user_id,a.service_code,a.start_at AS scheduled_start_at,a.source_timezone,a.updated_at
    FROM appointments a JOIN appointment_participants ap ON ap.appointment_id=a.id AND ap.role='client' JOIN clients c ON c.id=ap.client_id AND c.agency_id=a.agency_id
    WHERE a.agency_id IN (${scope}) AND a.service_code IS NOT NULL AND COALESCE(a.end_at,a.start_at)<UTC_TIMESTAMP()
    AND LOWER(COALESCE(a.status,'')) NOT IN ('cancelled','canceled','no_show','void','voided','rescheduled')`, agencyIds); }
  catch (error) { if (!missing(error)) throw error; appointmentsAvailable = false; }
  const sameEncounter = (a, b) => Number(a.agency_id) === Number(b.agency_id) && Number(a.client_id) === Number(b.client_id) &&
    ((id(a.clinical_session_id) && Number(a.clinical_session_id) === Number(b.clinical_session_id)) || (id(a.office_event_id) && Number(a.office_event_id) === Number(b.office_event_id)) || (id(a.appointment_id) && Number(a.appointment_id) === Number(b.appointment_id)));
  const rows = [...claims, ...sessions];
  for (const draft of drafts) {
    const existing = rows.find(row => sameEncounter(row, draft));
    if (existing) { if (!existing.provider_signed_at && !existing.claimId) existing.draft_id = draft.draft_id; continue; }
    rows.push(draft);
  }
  for (const appointment of appointments) {
    if (rows.some(row => sameEncounter(row, appointment))) continue;
    rows.push({ ...appointment, key: `appointment:${appointment.appointment_id}:${appointment.client_id}`, source: 'appointment' });
  }
  const items = await attachClinicalWorkArchives(rows.map(normalizeBillingWorkItem).filter(item => !item.hiddenFromQueue), { db: deps.main });
  for (const item of items) if (item.administrativeArchive) {
    item.canPrepareClaim = false; item.canReviewClaim = false; item.canSubmit = false; item.readOnly = true;
  }
  await attachAssignedClinicalSupervisors(items, agencyIds, deps.main);
  await enrichBillingWorkNames(items, agencyIds, deps);
  await attachClaimReferences(items, deps.clinical);
  return { items:collapseClaimAttempts(items.filter(item => item.client_id && item.client_link_verified)), draftsAvailable, appointmentsAvailable };
}

// The live care-team assignment and the supervisor recorded on a signed note are separate facts.
export async function attachAssignedClinicalSupervisors(items, agencyIds, db) {
  if (!agencyIds.length) return;
  const ids = [...new Set(items.map(row => id(row.provider_user_id)).filter(Boolean))];
  const names = new Map();
  for (let start = 0; start < ids.length; start += 500) {
    const batch = ids.slice(start, start + 500);
    const [rows] = await db.execute(`SELECT sa.agency_id, sa.supervisee_id, sa.supervisor_id,
      CONCAT_WS(' ', u.first_name, u.last_name) AS name
      FROM supervisor_assignments sa JOIN users u ON u.id=sa.supervisor_id
      WHERE sa.agency_id IN (${marks(agencyIds)}) AND sa.supervisee_id IN (${marks(batch)})
        AND COALESCE(sa.supervisor_type,'clinical')='clinical' AND sa.supervisor_id<>sa.supervisee_id
        AND COALESCE(u.is_active,1)=1 AND COALESCE(u.is_archived,0)=0
        AND UPPER(COALESCE(u.status,'ACTIVE_EMPLOYEE')) NOT IN
        ('ARCHIVED','PROSPECTIVE','INACTIVE_EMPLOYEE','TERMINATED_PENDING','PREHIRE_OPEN','PREHIRE_CLOSED','DENIED','WITHDRAWN')
      ORDER BY sa.is_primary DESC, u.last_name, u.first_name, sa.id`, [...agencyIds, ...batch]);
    for (const assignment of rows) {
      const key = assignment.agency_id + ':' + assignment.supervisee_id;
      if (!names.has(key)) names.set(key, new Map());
      names.get(key).set(Number(assignment.supervisor_id), assignment.name || 'Assigned supervisor');
    }
  }
  for (const item of items) {
    const assigned = names.get(item.agency_id + ':' + item.provider_user_id);
    item.assigned_supervisor_names = assigned ? [...assigned.values()].join(', ') : null;
  }
}

export async function enrichBillingWorkNames(items, agencyIds, deps) {
  const clientIds = [...new Set(items.map(row => row.client_id).filter(Boolean))];
  const userIds = [...new Set(items.flatMap(row => [row.provider_user_id, row.billing_provider_user_id, row.rendering_provider_user_id, row.supervisor_user_id, row.posted_by_user_id,row.closed_by_user_id]).filter(Boolean))];
  const clients = new Map(), users = new Map(), modes = new Map(), locations = new Map();
  const locationIds = [...new Set(items.map(row => row.service_location_id).filter(Boolean))];
  for (let start = 0; start < locationIds.length; start += 500) {
    const batch = locationIds.slice(start, start + 500);
    const [rows] = await deps.main.execute(`SELECT id,agency_id,name FROM agency_service_locations WHERE agency_id IN (${marks(agencyIds)}) AND id IN (${marks(batch)})`, [...agencyIds, ...batch]);
    for (const location of rows) locations.set(`${location.agency_id}:${location.id}`, location.name);
  }
  for (let start = 0; start < clientIds.length; start += 500) {
    const batch = clientIds.slice(start, start + 500);
    const [rows] = await deps.main.execute(`SELECT id,agency_id,full_name,initials,is_demo,billing_insurance_payload FROM clients WHERE agency_id IN (${marks(agencyIds)}) AND id IN (${marks(batch)})`, [...agencyIds, ...batch]);
    for (const client of rows) clients.set(`${client.agency_id}:${client.id}`, client);
  }
  for (let start = 0; start < userIds.length; start += 500) {
    const batch = userIds.slice(start, start + 500);
    const [rows] = await deps.main.execute(`SELECT id,CONCAT_WS(' ',first_name,last_name) AS name,credential,role,title FROM users WHERE id IN (${marks(batch)})`, batch);
    for (const user of rows) users.set(Number(user.id), user);
    const [memberships] = await deps.main.execute(`SELECT agency_id,user_id,claim_billing_mode FROM user_agencies WHERE agency_id IN (${marks(agencyIds)}) AND user_id IN (${marks(batch)})`,[...agencyIds,...batch]);
    for (const membership of memberships) modes.set(`${membership.agency_id}:${membership.user_id}`,membership.claim_billing_mode);
  }
  for (const row of items) {
    const client = clients.get(`${row.agency_id}:${row.client_id}`);
    row.client_link_verified = !!client;
    const initials = String(client?.initials || '').trim();
    row.client_initials = initials && initials.toLowerCase() !== String(client?.full_name || '').trim().toLowerCase() ? initials : null;
    row.client_name = client?.full_name || client?.initials || (row.client_id ? `Client #${row.client_id}` : 'Client not linked');
    row.is_demo_client = Number(client?.is_demo) === 1;
    row.service_location_name = locations.get(`${row.agency_id}:${row.service_location_id}`) || null;
    for (const type of ['provider', 'billing_provider', 'rendering_provider', 'supervisor', 'posted_by','closed_by']) row[`${type}_name`] = users.get(row[`${type}_user_id`])?.name || null;
    if (!row.rendering_provider_name && row.claimId && row.rendering_npi) row.rendering_provider_name = 'NPI ' + row.rendering_npi;
    const provider = users.get(row.provider_user_id);
    row.provider_credential = provider?.credential || null;
    const license = determineLicenseStatus(provider || {}).status;
    row.license_status = ({licensed:'Licensed',prelicensed:'Pre-licensed',unlicensed:'Unlicensed'})[license] || 'Unrecorded';
    row.bachelors = isBachelorsCredentialText(row.provider_credential);
    const mode = modes.get(`${row.agency_id}:${row.provider_user_id}`);
    row.provider_billing_mode = mode === 'self' ? 'Self billing' : mode === 'billing_supervisor' ? 'Billing supervisor' : null;
    if (!row.payer_name && client?.billing_insurance_payload) {
      try { row.payer_name = decryptFamilyBilling(client.billing_insurance_payload, `client-insurance:${row.agency_id}:${row.client_id}`)?.primary?.insurerName || null; }
      catch { row.insuranceUnavailable = true; }
    }
  }
}

export function worklistClientLabel(row, display = 'name') {
  const chart = row.client_id ? `Chart #${row.client_id}` : '';
  if (display === 'hidden') return '';
  if (display === 'chart') return chart;
  if (display === 'initials') return row.client_initials || chart;
  if (display !== 'name') throw Object.assign(new Error('Choose a valid client display.'), {status:400});
  return row.client_name || chart;
}

const queueColumns = ['organization','date_of_service','claimmd_submitted_at','client_name','service_code','provider_name','billing_provider_name','supervisor_name','assigned_supervisor_names','payer_name','amount_cents','place_of_service','diagnosis_codes','units','stage','submission_type','claim_reference','modifiers','rendering_provider_name','provider_credential','license_status','provider_billing_mode','service_location_name','recorded_minutes'];
const providerGroups = {
  bachelors: row => row.bachelors,
  unlicensed: row => row.license_status === 'Unlicensed',
  prelicensed: row => row.license_status === 'Pre-licensed',
  licensed: row => row.license_status === 'Licensed',
  supervised: row => !!row.assigned_supervisor_names,
  self: row => row.provider_billing_mode === 'Self billing',
  billing_supervisor: row => row.provider_billing_mode === 'Billing supervisor'
};

export function filterBillingWorkItems(items, query = {}, organizations = []) {
  items = filterClinicalWorkArchiveStatus(items, query.archiveStatus || 'active');
  const status = stageAliases[query.status] || query.status || 'all';
  if (status !== 'all' && status !== 'attention' && !labels[status] && !claimQueueFilters.includes(status)) throw Object.assign(new Error('Invalid claim queue filter.'), { status: 400 });
  if (query.clientId != null && query.clientId !== '' && !id(query.clientId)) throw Object.assign(new Error('Invalid client filter.'), { status: 400 });
  const recordKind=query.recordKind || 'all';
  if(!['all','claim','service'].includes(recordKind)) throw Object.assign(new Error('Choose a valid work item type.'),{status:400});
  const {clinicianId,serviceFrom,serviceTo}=parseTransactionFilters({clinicianId:query.providerId,serviceFrom:query.serviceFrom,serviceTo:query.serviceTo});
  const group = query.providerGroup || 'all';
  if (group !== 'all' && !Object.hasOwn(providerGroups,group)) throw Object.assign(new Error('Invalid provider group.'),{status:400});
  const org = new Map(organizations.map(a => [Number(a.id), a.name]));
  const search = String(query.search || '').trim().slice(0, 100).toLowerCase();
  function columnValue(row, key) {
    switch (key) {
      case 'client_name': return worklistClientLabel(row,query.clientDisplay);
      case 'organization': return org.get(row.agency_id);
      case 'submission_type': return billingWorkSubmissionType(row);
      case 'claim_reference': return row.claim_reference || row.claim_number || (row.claimId ? 'Claim #'+row.claimId : '');
      default: return row[key];
    }
  }
  let rows = items.filter(row => (group === 'all' || providerGroups[group](row)) && id(row.client_id) && row.client_link_verified !== false && (includesDemoBilling(query) || !syntheticBillingRow(row)) && (!query.clientId || Number(row.client_id) === Number(query.clientId)) &&
    (recordKind==='all' || (recordKind==='claim' ? Boolean(id(row.claimId)) : !id(row.claimId))) &&
    (!clinicianId || Number(row.provider_user_id)===clinicianId) &&
    (!serviceFrom || (row.date_of_service && row.date_of_service>=serviceFrom)) &&
    (!serviceTo || (row.date_of_service && row.date_of_service<=serviceTo)) &&
    matchesClaimQueue(row,status) &&
    (!search || [...queueColumns.map(key=>columnValue(row,key)),row.stageLabel,
      row.amount_cents == null ? null : (row.amount_cents/100).toFixed(2),row.key,row.claim_number,row.claimId,row.client_id,
      row.clinical_note_id,row.draft_id,row.clinical_session_id,row.appointment_id,...(row.claim_aliases||[]),
      ...(row.service_lines||[]).map(line=>line.procedureCode)].some(value => String(value ?? '').toLowerCase().includes(search))));

  const sort = query.sortBy || 'date_of_service', direction = query.direction === 'asc' ? 1 : -1;
  if (!queueColumns.includes(sort)) throw Object.assign(new Error('Invalid claim sort column.'), { status: 400 });
  rows.sort((a,b) => {
    const av = columnValue(a,sort), bv = columnValue(b,sort);
    if (av == null && bv != null) return 1; if (bv == null && av != null) return -1;
    const comparison = ['amount_cents','units','recorded_minutes'].includes(sort) ? Number(av || 0)-Number(bv || 0) : String(av || '').localeCompare(String(bv || ''), undefined, { numeric: true, sensitivity: 'base' });
    return comparison * direction || a.key.localeCompare(b.key);
  });
  return rows;
}
