import { createHash } from 'node:crypto';
import pool from '../config/database.js';
import clinicalPool from '../config/clinicalDatabase.js';
import { visibleClinicalWork } from './clinicalWorkArchiveRead.service.js';
import { utcDateToZonedYmd } from '../utils/zonedWallTime.util.js';
import { nluAgencySlugs } from '../data/nluLearningMeasures.js';

import { decryptBillingSecret } from './billingEncryption.service.js';
import { hasBlockingSupervisorChanges } from './billingClinicalApproval.service.js';

export const payrollCutover = '2026-11-30';
const day = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);
const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const code = (value) =>
  String(value || '')
    .trim()
    .toUpperCase();
const fail = (message) => {
  throw Object.assign(new Error(message), { status: 409, code: 'AURICWELL_PAYROLL_REVIEW' });
};
const locked = (p) =>
  ['posted', 'finalized'].includes(p.status) ||
  !!(p.posted_at || p.finalized_at || p.posted_by_user_id || p.finalized_by_user_id);
const eligibleImport = (r) =>
  r.note_status === 'FINALIZED' || (r.note_status === 'DRAFT' && Number(r.draft_payable) === 1);
const positiveUnits = (u) =>
  Number.isFinite(u) && u > 0 && u < 100000 && Math.abs(Math.round(u * 100) - u * 100) < 0.000001;
const singleVisitCodes = new Set(['90791', '90832', '90834', '90837', '90839', '90846', '90847']);
const minuteService = (value) => ['H0031', 'H0032'].includes(code(value));
const importSource = (value) => /import|therapy.?notes|legacy|backfill/i.test(value || '');
const excludedKind = (value) =>
  /^(?:APPOINTMENT_CHANGE|MISSED_APPOINTMENT|NO_SHOW|CONTACT_LOG|TERMINATION|DISCHARGE_SUMMARY|TREATMENT_SUMMARY|ADDENDUM|AMENDMENT)$/i.test(
    value || '',
  );
const skippedVisit = (value) =>
  /^(?:cancelled|canceled|no.show|missed|void|voided|rescheduled|released)$/i.test(value || '');

export function serviceNoteStatus(session, signed) {
  if (!signed) return 'Draft';
  if (
    session.pending_revision_id ||
    hasBlockingSupervisorChanges(
      typeof session.review_requests === 'string'
        ? JSON.parse(session.review_requests)
        : session.review_requests,
    )
  )
    return 'Signed – revision pending';
  if (session.supervisor_cosigned_at || session.approved_at) return 'Finalized';
  const rule = session.cosign_required;
  if ([false, 0, '0', 'false'].includes(rule)) return 'Finalized';
  if ([true, 1, '1', 'true'].includes(rule)) return 'Signed – cosign pending';
  return 'Signed – cosign unverified';
}

export function nativeSessionRows({ sessions, drafts, end }) {
  const rows = new Map(),
    exceptions = [],
    noNote = [];
  const byEvent = new Map(),
    byId = new Map();
  for (const s of sessions) {
    byId.set(Number(s.id), s);
    if (s.office_event_id) byEvent.set([s.office_event_id, s.client_id].join('/'), s);
  }
  const draftsBySession = new Map();
  for (const d of drafts) {
    const session = d.clinical_session_id
      ? byId.get(Number(d.clinical_session_id))
      : byEvent.get([d.office_event_id, d.client_id].join('/'));
    if (!session || Number(session.client_id) !== Number(d.client_id)) {
      if (d.archived_at) continue;
      if (day(d.date_of_service) >= payrollCutover && day(d.date_of_service) <= end)
        exceptions.push({
          draftId: Number(d.id),
          userId: Number(d.user_id),
          serviceDate: day(d.date_of_service),
          reason: 'Verify the session link',
        });
      continue;
    }
    const id = Number(session.id);
    draftsBySession.set(id, [...(draftsBySession.get(id) || []), d]);
  }
  for (const s of sessions) {
    if (
      skippedVisit(s.encounter_status) ||
      skippedVisit(s.appointment_status) ||
      skippedVisit(s.office_status)
    )
      continue;
    const ds = draftsBySession.get(Number(s.id)) || [];
    const note = s.clinical_note_id && !importSource(s.note_source) && !excludedKind(s.note_type);
    const missingNote = !note && !ds.length;
    if (
      missingNote &&
      (importSource(s.session_source) || s.excluded_note || s.not_started || !s.service_code)
    )
      continue;
    if (
      note &&
      importSource(s.session_source) &&
      !s.note_source &&
      !ds.length &&
      !s.provider_signed_by_user_id
    )
      continue;
    const signed = Boolean(note && s.provider_signed_at);
    const date =
      day(
        (note && s.note_date) ||
          ds.find((d) => !d.archived_at)?.date_of_service ||
          ds[0]?.date_of_service ||
          s.session_date,
      ) ||
      (s.scheduled_start_at &&
        utcDateToZonedYmd(s.scheduled_start_at, s.source_timezone || 'America/Denver'));
    if (!date || date < payrollCutover || date > end) continue;
    const userId = Number(
      (note && (s.covering_rendered_by_user_id || s.provider_signed_by_user_id)) ||
        s.provider_user_id ||
        ds[0]?.user_id ||
        s.author_id,
    );
    const serviceCode = code(
      (note && s.note_code) || s.effective_service_code || s.service_code || ds[0]?.service_code,
    );
    const problems = [];
    if (!userId || !serviceCode) problems.push('Verify the provider and service code');
    if (ds.some((d) => !d.archived_at && day(d.date_of_service) && day(d.date_of_service) !== date))
      problems.push('Verify conflicting dates of service');
    if (!signed && ds.some((d) => !d.archived_at && Number(d.user_id) !== userId))
      problems.push('Verify the rendering provider');
    if (s.not_started) problems.push('Verify the service has occurred');
    const notes = s.serviceNotes;
    let noteReview;
    if (notes?.length > 1) {
      const canVerifyOneVisit =
        singleVisitCodes.has(serviceCode) &&
        (!Number(s.billed_units) || Number(s.billed_units) === 1) &&
        notes.every(n =>
          n.status === 'Finalized' && !n.nonBillable && n.userId === userId &&
          n.serviceCode === serviceCode && n.serviceDate === date &&
          (n.documentedUnits === null || n.documentedUnits === 1)
        );
      noteReview = { notes, canVerifyOneVisit };
      if (!canVerifyOneVisit) {
        problems.push('The notes do not establish one finalized visit with the same provider, date, code and quantity. Hold the service for payroll review.');
      }
    }
    const item = {
      sessionId: Number(s.id),
      clientId: Number(s.client_id),
      userId,
      serviceDate: date,
      serviceCode,
      clinicalStatus: missingNote ? 'No note' : serviceNoteStatus(s, signed),
      ...(noteReview ? { noteReview } : {}),
      archivedDraftOnly: !note && ds.length > 0 && ds.every((d) => d.archived_at),
      documentedUnits: Number(s.billed_units) > 0 ? Number(s.billed_units) : null,
      minuteBased: minuteService(serviceCode),
      documentedMinutes: positiveUnits(Number(s.documented_minutes)) ? Number(s.documented_minutes) : null,
      problems,
    };
    if (missingNote) noNote.push(item);
    else rows.set(item.sessionId, item);
  }
  return { services: [...rows.values()], exceptions, noNote };
}

async function loadNative(agencyId, end, db, clinical) {
  const [drafts] = await db.execute(
    `SELECT d.id,d.archived_at,d.user_id,d.client_id,d.clinical_session_id,d.office_event_id,d.service_code,
    DATE_FORMAT(d.date_of_service,'%Y-%m-%d') date_of_service
    FROM clinical_note_drafts d WHERE d.agency_id=? AND d.client_id IS NOT NULL
    AND (NULLIF(TRIM(d.input_text),'') IS NOT NULL OR NULLIF(TRIM(d.output_json),'') IS NOT NULL)
    AND (d.date_of_service BETWEEN ? AND ? OR (d.date_of_service IS NULL AND (d.clinical_session_id IS NOT NULL OR d.office_event_id IS NOT NULL)))
    ORDER BY d.id DESC`,
    [agencyId, payrollCutover, end],
  );
  const ds = await visibleClinicalWork(drafts, { db, kind: 'draft' });
  // Read operational fields only. A saved note's service date can differ from its appointment.
  const [sessions] = await clinical.execute(
    `SELECT s.id,s.client_id,s.appointment_id,s.office_event_id,s.billing_encounter_id,s.encounter_status,
    s.provider_user_id,s.scheduled_start_at,(s.scheduled_start_at>UTC_TIMESTAMP()) not_started,s.source_timezone,s.effective_service_code,s.service_code,s.billed_units,
    s.metadata_json->>'$.serviceDate' session_date,s.metadata_json->>'$.source' session_source,
    n.metadata_json->'$.reviewRequests' review_requests,n.id clinical_note_id,n.provider_signed_at,n.supervisor_cosigned_at,nh.pending_revision_id,ap.approved_at,
    COALESCE(rev.requires_supervisor_cosign,n.metadata_json->>'$.supervisionPolicyAtSignature.requiresSupervisorCosign',n.metadata_json->>'$.requiresSupervisorCosign') cosign_required,
    n.provider_signed_by_user_id,n.covering_rendered_by_user_id,n.created_by_user_id author_id,
    n.note_type,n.metadata_json->>'$.source' note_source,nh.effective_revision_id,
    COALESCE(NULLIF(rev.snapshot_json->>'$.encounterContext.billingPrimaryUnits','null'),NULLIF(rev.snapshot_json->>'$.metadataJson.billingPrimaryUnits','null'),
      NULLIF(rev.snapshot_json->>'$.encounterContext.billedUnits','null'),NULLIF(n.metadata_json->>'$.billingPrimaryUnits','null')) note_units,
    COALESCE(rev.snapshot_json->>'$.isBillable',n.is_billable) note_billable,
    COALESCE(rev.snapshot_json->>'$.metadataJson.nonBillable',n.metadata_json->>'$.nonBillable') note_nonbillable,
    COALESCE(rev.snapshot_json->>'$.metadataJson.serviceCode',n.metadata_json->>'$.serviceCode',n.metadata_json->>'$.selectedServiceCode') note_code,
    COALESCE(rev.snapshot_json->>'$.metadataJson.structuredChart.durationMinutes',rev.snapshot_json->>'$.metadataJson.durationMinutes',
      n.metadata_json->>'$.structuredChart.durationMinutes',n.metadata_json->>'$.durationMinutes') documented_minutes,
    COALESCE(rev.snapshot_json->>'$.encounterContext.dateOfService',n.metadata_json->>'$.dateOfService',n.metadata_json->>'$.date_of_service') note_date
    FROM clinical_sessions s LEFT JOIN clinical_notes n ON n.clinical_session_id=s.id AND n.agency_id=s.agency_id
    AND n.client_id=s.client_id AND n.is_deleted=0 AND (n.provider_signed_at IS NOT NULL OR n.note_payload IS NOT NULL)
    LEFT JOIN clinical_note_revision_heads nh ON nh.clinical_note_id=n.id AND nh.agency_id=n.agency_id
    LEFT JOIN clinical_note_revisions rev ON rev.id=nh.effective_revision_id AND rev.agency_id=nh.agency_id
    LEFT JOIN clinical_note_revision_approvals ap ON ap.revision_id=rev.id AND ap.agency_id=rev.agency_id
    WHERE s.agency_id=? AND (s.scheduled_start_at BETWEEN DATE_SUB(?,INTERVAL 1 DAY) AND DATE_ADD(?,INTERVAL 2 DAY)
      OR s.metadata_json->>'$.serviceDate' BETWEEN ? AND ?
      OR EXISTS (SELECT 1 FROM clinical_notes dn
        LEFT JOIN clinical_note_revision_heads dh ON dh.clinical_note_id=dn.id AND dh.agency_id=dn.agency_id
        LEFT JOIN clinical_note_revisions dr ON dr.id=dh.effective_revision_id AND dr.agency_id=dn.agency_id
        WHERE dn.agency_id=s.agency_id AND dn.clinical_session_id=s.id AND dn.client_id=s.client_id
        AND dn.is_deleted=0 AND (dn.provider_signed_at IS NOT NULL OR dn.note_payload IS NOT NULL)
        AND COALESCE(dr.snapshot_json->>'$.encounterContext.dateOfService',dn.metadata_json->>'$.dateOfService',dn.metadata_json->>'$.date_of_service') BETWEEN ? AND ?)
      ${ds.length ? "OR s.id IN (SELECT jt.id FROM JSON_TABLE(?,'$[*]' COLUMNS (id BIGINT PATH '$')) jt) OR s.office_event_id IN (SELECT jt.id FROM JSON_TABLE(?,'$[*]' COLUMNS (id BIGINT PATH '$')) jt)" : ''})
    ORDER BY s.id,(COALESCE(rev.snapshot_json->>'$.encounterContext.dateOfService',n.metadata_json->>'$.dateOfService',n.metadata_json->>'$.date_of_service',
      s.metadata_json->>'$.serviceDate', DATE(s.scheduled_start_at)) BETWEEN ? AND ?) DESC,n.provider_signed_at IS NOT NULL DESC,n.id DESC`,
    [
      agencyId,
      payrollCutover,
      end,
      payrollCutover,
      end,
      payrollCutover,
      end,
      ...(ds.length
        ? [
            JSON.stringify(ds.map((d) => d.clinical_session_id).filter(Boolean)),
            JSON.stringify(ds.map((d) => d.office_event_id).filter(Boolean)),
          ]
        : []),
      payrollCutover,
      end,
    ],
  );
  const active = await visibleClinicalWork(sessions, { db, kind: 'clinical_session' });
  const selected = new Map();
  const noteGroups = new Map();
  for (const s of active) {
    if (excludedKind(s.note_type) || importSource(s.note_source)) {
      if (!selected.has(s.id)) selected.set(s.id, { ...s, clinical_note_id: null, excluded_note: true });
      continue;
    }
    const old = selected.get(s.id);
    if (!old?.clinical_note_id) selected.set(s.id, s);
    if (s.clinical_note_id) {
      const group = noteGroups.get(s.id) || new Map();
      group.set(Number(s.clinical_note_id), {
        id: Number(s.clinical_note_id),
        revisionId: Number(s.effective_revision_id) || null,
        type: s.note_type,
        status: serviceNoteStatus(s, Boolean(s.provider_signed_at)),
        userId: Number(s.covering_rendered_by_user_id || s.provider_signed_by_user_id) || null,
        serviceDate: day(s.note_date),
        serviceCode: code(s.note_code),
        documentedUnits: s.note_units == null ? null : Number(s.note_units),
        nonBillable: ['false', '0'].includes(String(s.note_billable)) ||
          ['true', '1'].includes(String(s.note_nonbillable)) || s.note_type === 'APPOINTMENT_WAIVER',
      });
      noteGroups.set(s.id, group);
    }
  }
  for (const [id, notes] of noteGroups) {
    if (notes.size > 1) selected.get(id).serviceNotes = [...notes.values()].sort((a, b) => a.id - b.id);
  }
  const appIds = [...new Set(active.map((s) => s.appointment_id).filter(Boolean))];
  if (appIds.length) {
    const [appointments] = await db.execute(
      `SELECT id,status FROM appointments WHERE agency_id=? AND id IN
      (SELECT jt.id FROM JSON_TABLE(?,'$[*]' COLUMNS (id BIGINT PATH '$')) jt)`,
      [agencyId, JSON.stringify(appIds)],
    );
    const status = new Map(appointments.map((a) => [Number(a.id), a.status]));
    for (const s of selected.values()) s.appointment_status = status.get(Number(s.appointment_id));
  }
  const eventIds = [...new Set(active.map((s) => s.office_event_id).filter(Boolean))];
  if (eventIds.length) {
    const [events] = await db.execute(
      `SELECT e.id,e.status FROM office_events e JOIN clients c ON c.id=e.client_id
      WHERE c.agency_id=? AND e.id IN (SELECT jt.id FROM JSON_TABLE(?,'$[*]' COLUMNS(id BIGINT PATH '$')) jt)`,
      [agencyId, JSON.stringify(eventIds)],
    );
    const statuses = new Map(events.map((e) => [Number(e.id), e.status]));
    for (const s of selected.values()) s.office_status = statuses.get(Number(s.office_event_id));
  }
  const [charts] = await db.execute('SELECT id FROM clients WHERE agency_id=? AND COALESCE(is_demo,0)=0', [
    agencyId,
  ]);
  const chartIds = new Set(charts.map((c) => Number(c.id)));
  return nativeSessionRows({
    sessions: [...selected.values()].filter((s) => chartIds.has(Number(s.client_id))),
    drafts: ds.filter((d) => chartIds.has(Number(d.client_id))),
    end,
  });
}

export function reconcileNative({
  services,
  noNote = [],
  imports,
  reviews,
  allocations,
  period,
  importId,
  overlaps = [],
  priorHolds = [],
  includeAllocated = false,
}) {
  const result = [];
  const importsByDate = Map.groupBy(imports, (r) => day(r.service_date));
  const peers = Map.groupBy([...services, ...noNote], (s) =>
    [s.userId, s.serviceDate, s.clientId, s.serviceCode].join('/'),
  );
  const present = new Set(services.map((s) => s.sessionId));
  const allocatedImports = new Set(allocations.map((a) => Number(a.import_row_id)).filter(Boolean));
  const previous = new Map(allocations.map((a) => [Number(a.clinical_session_id), a]));
  const decisions = new Map(reviews.map((d) => [Number(d.clinical_session_id), d]));
  const activePeriod = Number(period.id),
    start = day(period.period_start);
  // Include previously held services after signature and check later imports against paid sessions.
  for (const row of [
    ...services,
    ...allocations
      .filter((a) => !present.has(Number(a.clinical_session_id)))
      .map((a) => ({
        sessionId: Number(a.clinical_session_id),
        clientId: null,
        userId: Number(a.user_id),
        serviceCode: a.service_code,
        serviceDate: day(a.service_date),
        clinicalStatus: 'Previously allocated',
        problems: [],
      })),
  ]) {
    const source = { ...row };
    const paid = previous.get(source.sessionId);
    if (paid)
      Object.assign(source, {
        userId: Number(paid.user_id),
        clientId: Number(paid.client_id) || source.clientId,
        serviceCode: paid.service_code,
        serviceDate: day(paid.service_date),
      });
    const priorReviewHold = !paid && priorHolds.find(r =>
      Number(r.clinical_session_id) === source.sessionId && Number(r.payroll_review_hold) === 1
    );
    if (priorReviewHold) source.heldForReviewSincePeriod = Number(priorReviewHold.payroll_period_id);
    const inPeriod = source.serviceDate >= start;
    const datedRows = importsByDate.get(source.serviceDate) || [];
    const undatedRows = (importsByDate.get('') || []).filter(
      (r) => eligibleImport(r) && code(r.service_code) === source.serviceCode,
    );
    const legacyCandidates = [...datedRows, ...undatedRows]
      .filter(
        (r) =>
          (!source.clientId || !r.client_id || Number(r.client_id) === source.clientId) &&
          (!r.user_id ||
            Number(r.user_id) === Number(paid?.user_id || source.userId) ||
            (source.clientId && Number(r.client_id) === source.clientId)) &&
          (!paid || Number(r.payroll_period_id) === activePeriod),
      )
      .map((r) => ({
        id: Number(r.id),
        periodId: Number(r.payroll_period_id),
        serviceDate: day(r.service_date),
        code: code(r.service_code),
        units: Number(r.unit_count),
        payable: eligibleImport(r),
        clientId: Number(r.client_id) || null,
        userId: Number(r.user_id) || null,
        status: r.note_status,
        periodStatus: Number(r.payroll_period_id) === activePeriod ? 'current' : r.period_status,
        verifiedSummaryUnits:
          Number(r.payroll_period_id) === activePeriod ||
          !r.posted_import_id ||
          r.payroll_import_id !== r.posted_import_id ||
          r.summary_units == null
            ? null
            : Number(r.summary_units),
      }));
    const candidates = legacyCandidates.filter((r) => r.payable && r.code === source.serviceCode);
    // A different payable code on the same verified chart could be a coding discrepancy.
    const codingConflicts = legacyCandidates.filter(
      (r) =>
        r.payable &&
        r.code !== source.serviceCode &&
        source.clientId &&
        r.clientId === source.clientId &&
        r.userId === source.userId &&
        r.serviceDate === source.serviceDate,
    );
    const otherPay = overlaps.filter(
      (o) =>
        Number(o.user_id) === source.userId &&
        (!o.service_code || code(o.service_code) === source.serviceCode),
    );
    if (
      paid &&
      !(includeAllocated && inPeriod) &&
      Number(paid.payroll_period_id) !== activePeriod &&
      !candidates.length &&
      !codingConflicts.length &&
      !otherPay.some((o) => o.kind === 'carryover')
    )
      continue;
    if (
      !paid &&
      !inPeriod &&
      !priorReviewHold &&
      source.clinicalStatus !== 'Finalized' &&
      priorHolds.some((r) => Number(r.clinical_session_id) === source.sessionId) &&
      !candidates.some((r) => r.periodId === activePeriod)
    )
      continue;
    if (
      !paid &&
      !inPeriod &&
      !period.priorClosedDates?.some(
        (p) => source.serviceDate >= day(p.period_start) && source.serviceDate <= day(p.period_end),
      )
    )
      continue;
    const siblings = (
      peers.get([source.userId, source.serviceDate, source.clientId, source.serviceCode].join('/')) || []
    )
      .filter((s) => s.sessionId !== source.sessionId)
      .map((s) => s.sessionId)
      .sort((a, b) => a - b);
    const legacyEvidence = digest([
      source,
      importId,
      legacyCandidates,
      otherPay,
      siblings,
      paid?.review_id || null,
    ]);
    const evidence = digest([
      source,
      importId,
      candidates,
      codingConflicts,
      otherPay,
      siblings,
      paid?.review_id || null,
    ]);
    const last = decisions.get(source.sessionId);
    const decision = last && [evidence, legacyEvidence].includes(last.evidence_hash) ? last : null;
    const match = candidates.length === 1 ? candidates[0] : null;
    const automatic =
      !source.noteReview &&
      !priorReviewHold &&
      !paid &&
      !last &&
      !codingConflicts.length &&
      !source.problems.length &&
      match?.status === 'FINALIZED' &&
      match.serviceDate === source.serviceDate &&
      match.periodStatus === 'current' &&
      match.userId === source.userId &&
      source.clientId &&
      match.clientId === source.clientId &&
      match.code === source.serviceCode &&
      positiveUnits(match.units) &&
      (!source.documentedUnits || source.minuteBased || source.documentedUnits === match.units) &&
      (!singleVisitCodes.has(source.serviceCode) || match.units === 1) &&
      !allocatedImports.has(match.id) &&
      !siblings.length &&
      !otherPay.length &&
      (!source.minuteBased || (source.documentedMinutes === match.units && match.units <= 1440));
    const uncontested =
      !source.noteReview &&
      !priorReviewHold &&
      !paid &&
      !last &&
      !candidates.length &&
      !codingConflicts.length &&
      !otherPay.length &&
      !siblings.length &&
      !source.problems.length &&
      !source.archivedDraftOnly;
    // These assessment and psychotherapy codes pay per encounter. Other codes retain their
    // existing verification workflow unless documented actual minutes determine the quantity.
    const policyUnits =
      source.minuteBased && positiveUnits(source.documentedMinutes) && source.documentedMinutes <= 1440
        ? source.documentedMinutes
        : singleVisitCodes.has(source.serviceCode) &&
            (!source.documentedUnits || source.documentedUnits === 1)
          ? 1
          : null;
    const policyPay =
      uncontested && importId && source.clinicalStatus === 'Finalized' && policyUnits !== null;
    const policyHold = uncontested && source.clinicalStatus !== 'Finalized';
    result.push({
      ...source,
      codingConflicts,
      canHoldForReview: !paid && Boolean(source.noteReview || priorReviewHold ||
        (source.clinicalStatus === 'Finalized' && otherPay.length)),
      policyDecision: Boolean(policyPay || policyHold),
      // An earlier election retains its quantity, but an unresolved payable overlap must be
      // checked against the narrowed comparison before another payroll can include it.
      verifyPriorElection: Boolean(
        decision?.disposition === 'pay' &&
          decision.evidence_hash === legacyEvidence &&
          (candidates.length ||
            codingConflicts.length ||
            otherPay.length ||
            siblings.length ||
            source.archivedDraftOnly),
      ),
      candidates,
      otherPay,
      siblings,
      previouslyPaid: Boolean(paid),
      paidPeriodId: paid?.payroll_period_id || null,
      evidence,
      automaticMatch: Boolean(automatic),
      decision:
        decision?.disposition || (automatic ? 'import' : policyPay ? 'pay' : policyHold ? 'defer' : null),
      units:
        decision?.payroll_units != null
          ? Number(decision.payroll_units)
          : automatic
            ? match.units
            : policyPay
              ? policyUnits
              : null,
      lastRevision: last ? Number(last.id) : 0,
      actualMinutes:
        decision?.actual_minutes != null
          ? Number(decision.actual_minutes)
          : policyPay && source.minuteBased
            ? policyUnits
            : null,
      serviceContext:
        typeof decision?.service_context === 'string'
          ? JSON.parse(decision.service_context)
          : decision?.service_context || null,
      reviewId: decision ? Number(decision.id) : null,
      importRowId: decision?.import_row_id ? Number(decision.import_row_id) : automatic ? match.id : null,
    });
  }
  return result;
}

export async function usesAuricwellSessionPayroll(period, db = pool) {
  if (day(period.period_end) < payrollCutover) return false;
  const [[agency]] = await db.execute('SELECT slug FROM agencies WHERE id=?', [period.agency_id]);
  return ['itsco', ...nluAgencySlugs].includes(agency?.slug);
}

async function loadImportRows(aid, start, end, db, selectedImport) {
  const [imports] = await db.execute(
    `SELECT p.id,p.source_row_number,p.payroll_period_id,p.user_id,p.patient_first_name,p.patient_first_name_ciphertext_b64,p.patient_first_name_iv_b64,p.patient_first_name_auth_tag_b64,DATE_FORMAT(p.service_date,'%Y-%m-%d') service_date,
    p.service_code,p.unit_count,p.note_status,p.draft_payable,pp.status period_status,p.payroll_import_id,
    (SELECT h.payroll_import_id FROM payroll_period_runs h WHERE h.payroll_period_id=pp.id AND h.agency_id=pp.agency_id
      AND h.ran_at<=COALESCE(pp.posted_at,pp.finalized_at) ORDER BY h.ran_at DESC,h.id DESC LIMIT 1) posted_import_id,
    ps.finalized_units summary_units,
    (SELECT IF(COUNT(DISTINCT b.client_id)=1,MIN(b.client_id),NULL) FROM billing_client_profile_observations b
     WHERE b.agency_id=p.agency_id AND b.payroll_import_id=p.payroll_import_id AND b.source_row_number=p.source_row_number AND b.match_status='matched') client_id,
    EXISTS(SELECT 1 FROM billing_client_profile_observations b WHERE b.agency_id=p.agency_id AND b.payroll_import_id=p.payroll_import_id AND b.source_row_number=p.source_row_number AND b.match_status IN ('conflict','ambiguous','invalid')) identity_conflict
    FROM payroll_import_rows p JOIN payroll_periods pp ON pp.id=p.payroll_period_id AND pp.agency_id=p.agency_id
    LEFT JOIN payroll_summaries ps ON ps.payroll_period_id=p.payroll_period_id AND ps.agency_id=p.agency_id AND ps.user_id=p.user_id
    WHERE p.agency_id=? AND (p.service_date BETWEEN ? AND ? OR (p.service_date IS NULL AND p.payroll_import_id=?))
    AND (p.payroll_import_id=(SELECT i.id FROM payroll_imports i WHERE i.agency_id=p.agency_id AND i.payroll_period_id=p.payroll_period_id ORDER BY i.created_at DESC,i.id DESC LIMIT 1)
      OR p.payroll_import_id=(SELECT h.payroll_import_id FROM payroll_period_runs h WHERE h.payroll_period_id=pp.id AND h.agency_id=pp.agency_id
        AND h.ran_at<=COALESCE(pp.posted_at,pp.finalized_at) ORDER BY h.ran_at DESC,h.id DESC LIMIT 1))
    ORDER BY p.id`,
    [aid, start, end, selectedImport || null],
  );
  // Compare the coded identifier to an existing, unique chart alias within the employer.
  // Plain given names, ambiguous identities and missing identifiers remain manual review.
  const [aliases] = await db.execute(
    "SELECT id,initials FROM clients WHERE agency_id=? AND NULLIF(TRIM(initials),'') IS NOT NULL",
    [aid],
  );
  const aliasMap = Map.groupBy(aliases, (c) => code(c.initials));
  return imports.map((row) => {
    const {
      patient_first_name,
      patient_first_name_ciphertext_b64: ciphertextB64,
      patient_first_name_iv_b64: ivB64,
      patient_first_name_auth_tag_b64: authTagB64,
      ...r
    } = row;
    if (r.identity_conflict) r.client_id = null;
    if (!r.client_id && !r.identity_conflict) {
      let value = patient_first_name?.trim();
      if (!value && ciphertextB64 && ivB64 && authTagB64)
        value = decryptBillingSecret({ ciphertextB64, ivB64, authTagB64 })?.trim();
      if (/^(?:[A-Z][a-z]{1,2}){2}$/.test(value || '')) {
        const matches = aliasMap.get(code(value));
        if (matches?.length === 1) r.client_id = matches[0].id;
      }
    }
    return r;
  });
}

export async function payrollSourceReview(
  period,
  { db = pool, clinical = clinicalPool, comparison = false } = {},
) {
  const empty = { enabled: false, items: [], exceptions: [], hasImport: false, locked: locked(period) };
  const end = day(period.period_end),
    aid = Number(period.agency_id),
    pid = Number(period.id);
  if (!(await usesAuricwellSessionPayroll(period, db))) return empty;
  if (locked(period) && !comparison) {
    const [allocations] = await db.execute(
      'SELECT clinical_session_id sessionId,user_id userId,service_code serviceCode,service_date serviceDate,payroll_units units,disposition decision,(match_evidence IS NOT NULL) automaticMatch FROM payroll_session_allocations WHERE agency_id=? AND payroll_period_id=? ORDER BY service_date,clinical_session_id',
      [aid, pid],
    );
    return { ...empty, enabled: true, items: allocations, locked: true };
  }
  const native = await loadNative(aid, end, db, clinical);
  const [[imp]] = locked(period)
    ? await db.execute(
        'SELECT payroll_import_id id FROM payroll_period_runs WHERE agency_id=? AND payroll_period_id=? AND ran_at<=COALESCE(?,?) ORDER BY ran_at DESC,id DESC LIMIT 1',
        [aid, pid, period.posted_at || null, period.finalized_at || null],
      )
    : await db.execute(
        'SELECT id FROM payroll_imports WHERE agency_id=? AND payroll_period_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
        [aid, pid],
      );
  const imports = (await loadImportRows(aid, payrollCutover, end, db, imp?.id)).filter(
    (r) => Number(r.payroll_period_id) !== pid || Number(r.payroll_import_id) === Number(imp?.id),
  );
  const [reviews] = await db.execute(
    "SELECT * FROM payroll_session_reviews WHERE agency_id=? AND payroll_period_id=? AND decision_origin='reviewer' ORDER BY id",
    [aid, pid],
  );
  const [allocations] = await db.execute(
    'SELECT * FROM payroll_session_allocations WHERE agency_id=? AND service_date<=? ORDER BY clinical_session_id',
    [aid, end],
  );
  const [priorClosedDates] = await db.execute(
    "SELECT period_start,period_end FROM payroll_periods WHERE agency_id=? AND period_end>=? AND period_end<? AND status IN ('posted','finalized')",
    [aid, payrollCutover, day(period.period_start)],
  );
  const [overlaps] = await db.execute(
    `SELECT 'carryover' kind,user_id,service_code,carryover_finalized_units quantity,computed_at stamp FROM payroll_stage_carryovers WHERE agency_id=? AND payroll_period_id=? AND carryover_finalized_units>0
    UNION ALL SELECT 'manual',user_id,NULL,amount,created_at FROM payroll_manual_pay_lines WHERE agency_id=? AND payroll_period_id=? AND amount<>0
    UNION ALL SELECT 'staging adjustment',user_id,service_code,finalized_units,updated_at FROM payroll_staging_overrides WHERE agency_id=? AND payroll_period_id=?
    ORDER BY user_id,kind,service_code,quantity,stamp`,
    [aid, pid, aid, pid, aid, pid],
  );
  const [priorHolds] = await db.execute(
    `SELECT r.clinical_session_id,r.payroll_period_id,
      COALESCE(r.service_context->>'$.payrollHoldReason','')='service_review' payroll_review_hold
      FROM payroll_session_reviews r JOIN payroll_periods p ON p.id=r.payroll_period_id AND p.agency_id=r.agency_id
    WHERE r.agency_id=? AND p.status IN ('posted','finalized') AND p.period_end>=? AND p.period_end<? AND r.disposition='defer'
    AND r.id=(SELECT MAX(x.id) FROM payroll_session_reviews x WHERE x.agency_id=r.agency_id AND x.payroll_period_id=r.payroll_period_id AND x.clinical_session_id=r.clinical_session_id) ORDER BY p.period_end DESC,r.id DESC`,
    [aid, payrollCutover, day(period.period_start)],
  );
  const items = reconcileNative({
    ...native,
    period: { ...period, priorClosedDates },
    reviews,
    imports,
    allocations,
    importId: imp?.id || null,
    overlaps,
    priorHolds,
    includeAllocated: comparison,
  });
  const [providers] = await db.execute(
    `SELECT u.id,u.first_name,u.last_name FROM users u JOIN user_agencies ua ON ua.user_id=u.id
    WHERE ua.agency_id=?`,
    [aid],
  );
  const names = new Map(
    providers.map((u) => [Number(u.id), [u.first_name, u.last_name].filter(Boolean).join(' ')]),
  );
  for (const s of items) {
    s.providerName = names.get(s.userId) || null;
    if (!s.providerName) {
      s.problems.push('Verify agency payroll provider');
      if (s.automaticMatch || s.policyDecision)
        Object.assign(s, {
          policyDecision: false,
          automaticMatch: false,
          decision: null,
          units: null,
          importRowId: null,
        });
    }
  }
  const [charts] = await db.execute('SELECT id,initials FROM clients WHERE agency_id=?', [aid]);
  const initials = new Map(
    charts
      .filter((c) => /^(?:[A-Z][a-z]{1,2}){2}$|^[A-Z]{2,4}$/.test(c.initials || ''))
      .map((c) => [Number(c.id), c.initials]),
  );
  const allocatedSessions = new Set(allocations.map((a) => Number(a.clinical_session_id)));
  const noNoteServices = native.noNote
    .filter(
      (s) =>
        s.serviceDate >= day(period.period_start) &&
        !allocatedSessions.has(s.sessionId) &&
        names.has(s.userId),
    )
    .map((s) => ({
      ...s,
      providerName: names.get(s.userId),
      decision: 'unpaid',
      evidence: digest([s, 'unpaid']),
      units: 0,
    }));
  const unpaidByVisit = Map.groupBy(
    imports.filter(
      (r) =>
        Number(r.payroll_import_id) === Number(imp?.id) &&
        (r.note_status === 'NO_NOTE' ||
          (r.note_status === 'DRAFT' && Number(r.draft_payable) === 0 && r.draft_payable != null)) &&
        r.client_id &&
        r.user_id &&
        r.service_date,
    ),
    (r) => [r.client_id, r.user_id, day(r.service_date), code(r.service_code)].join('/'),
  );
  const sourceRows = new Map(imports.map((r) => [Number(r.id), r.source_row_number]));
  const linkedImports = new Set(items.filter((s) => s.decision === 'import').map((s) => s.importRowId));
  for (const s of [...items, ...noNoteServices]) {
    if (!s.previouslyPaid && ['unpaid', 'defer', 'pay'].includes(s.decision)) {
      const match = unpaidByVisit.get([s.clientId, s.userId, s.serviceDate, s.serviceCode].join('/'))?.pop();
      s.importedUnpaidStatus = match?.note_status || null;
    }
    s.clientReference =
      initials.get(s.clientId) || (s.clientId ? 'Chart ' + s.clientId : 'Client unconfirmed');
    for (const r of [...(s.candidates || []), ...(s.codingConflicts || [])]) {
      r.sourceRow = sourceRows.get(r.id) || null;
      r.providerName = names.get(r.userId) || 'Provider unconfirmed';
      r.clientReference =
        initials.get(r.clientId) || (r.clientId ? 'Chart ' + r.clientId : 'Client unconfirmed');
    }
    s.needsBillingLink = (s.candidates || []).some(r => exactPayableVisit(s, r) && !linkedImports.has(r.id));
    s.needsAttention = s.decision !== 'unpaid' && Boolean(
      s.verifyPriorElection || !s.decision || (s.problems.length && s.decision !== 'defer') || s.needsBillingLink
    );
  }
  return {
    enabled: true,
    noNoteServices,
    periodId: pid,
    hasImport: Boolean(imp?.id),
    baselineImportId: imp?.id || null,
    items,
    exceptions: native.exceptions,
    locked: false,
  };
}

// Read-only workpaper for a separate payroll. Its quantities never enter regular staging.
export async function supplementalServiceReport(period, deps = {}) {
  const review = await payrollSourceReview(period, { ...deps, comparison: true });
  if (!review.enabled) return { enabled: false, rows: [] };
  const rows = [...review.items, ...review.noNoteServices]
    .filter((s) => s.serviceDate >= day(period.period_start) && s.serviceDate <= day(period.period_end))
    .map((s) => {
      let outcome;
      if (s.previouslyPaid) outcome = 'Already allocated in payroll';
      else if (s.decision === 'unpaid') outcome = 'No note · unpaid';
      else if (!review.hasImport) outcome = 'Review · billing import missing';
      else if (s.needsAttention) outcome = 'Review · unresolved service or payment evidence';
      else if (s.decision === 'import') outcome = 'Covered by billing import';
      else if (s.decision === 'defer') outcome = 'Held unpaid';
      else if (s.decision === 'pay') outcome = 'Include in supplemental preview';
      else outcome = 'Review · unresolved service or payment evidence';
      return {
        sessionId: s.sessionId,
        clientReference: s.clientReference,
        provider: s.providerName,
        serviceDate: s.serviceDate,
        serviceCode: s.serviceCode,
        clinicalStatus: s.clinicalStatus,
        outcome,
        quantity: outcome === 'Include in supplemental preview' ? s.units : null,
        measure: s.minuteBased ? 'minutes' : 'units',
      };
    });
  return {
    enabled: true,
    hasImport: review.hasImport,
    baselineImportId: review.baselineImportId,
    start: [day(period.period_start), payrollCutover].sort().at(-1),
    end: day(period.period_end),
    rows,
    unlinkedDrafts: review.exceptions.filter((e) => e.serviceDate >= day(period.period_start)).length,
  };
}

export async function serviceClaimLinks(agency, services, db, clinical, includePayer = false) {
  const payerFields = includePayer ? 'c.claim_number,c.payer_name,c.destination_payer_id,c.payer_sequence,c.claim_lifecycle,' : '';
  const ids = JSON.stringify(services.map((s) => s.sessionId));
  const requested = "WITH requested AS (SELECT id FROM JSON_TABLE(?,'$[*]' COLUMNS (id BIGINT PATH '$')) j)";
  const [links] = await clinical.execute(
    requested +
      ` SELECT c.id,${payerFields}c.client_id,c.clinical_session_id FROM requested r
    JOIN clinical_claims c ON c.clinical_session_id=r.id WHERE c.agency_id=? AND c.is_deleted=0`,
    [ids, agency],
  );
  let groupLinksAvailable = true;
  try {
    const [grouped] = await clinical.execute(
      requested +
        ` SELECT c.id,${payerFields}c.client_id,cs.clinical_session_id FROM requested r
      JOIN clinical_claim_sessions cs ON cs.clinical_session_id=r.id JOIN clinical_claims c ON c.id=cs.clinical_claim_id AND c.agency_id=cs.agency_id
      WHERE c.agency_id=? AND c.is_deleted=0`,
      [ids, agency],
    );
    links.push(...grouped);
  } catch (error) {
    if (error.code !== 'ER_NO_SUCH_TABLE' || !String(error.message).includes('clinical_claim_sessions'))
      throw error;
    groupLinksAvailable = false;
  }
  const activeLinks = await visibleClinicalWork(links, { db, kind: 'claim' });
  return { activeLinks, groupLinksAvailable };
}

// The unit of this report is a clinical service. Multiple claim attempts or payer sequences
// can refer to one service. They never create additional compensation.
export async function payrollServiceReport(period, { db = pool, clinical = clinicalPool } = {}) {
  if (!(await usesAuricwellSessionPayroll(period, db))) return { enabled: false };
  const agency = Number(period.agency_id),
    start = [day(period.period_start), payrollCutover].sort().at(-1),
    end = day(period.period_end);
  const native = await loadNative(agency, end, db, clinical);
  const services = [...native.services, ...native.noNote].filter(
    (s) => s.serviceDate >= start && s.serviceDate <= end,
  );
  const [[latest]] = await db.execute(
    'SELECT id FROM payroll_imports WHERE agency_id=? AND payroll_period_id=? ORDER BY created_at DESC,id DESC LIMIT 1',
    [agency, period.id],
  );
  const [[posted]] = locked(period)
    ? await db.execute(
        'SELECT payroll_import_id id FROM payroll_period_runs WHERE agency_id=? AND payroll_period_id=? AND ran_at<=COALESCE(?,?) ORDER BY ran_at DESC,id DESC LIMIT 1',
        [agency, period.id, period.posted_at || null, period.finalized_at || null],
      )
    : [[null]];
  const reportImportId = locked(period) ? posted?.id : latest?.id;
  const imports = await loadImportRows(agency, start, end, db, reportImportId);
  const reportRows = imports.filter(
    (r) =>
      reportImportId &&
      Number(r.payroll_import_id) === Number(reportImportId) &&
      Number(r.payroll_period_id) === Number(period.id),
  );
  const [users] = await db.execute(
    'SELECT u.id,u.first_name,u.last_name FROM users u JOIN user_agencies ua ON ua.user_id=u.id WHERE ua.agency_id=?',
    [agency],
  );
  const names = new Map(
    users.map((u) => [Number(u.id), [u.first_name, u.last_name].filter(Boolean).join(' ')]),
  );
  const {activeLinks, groupLinksAvailable} = await serviceClaimLinks(agency, services, db, clinical);
  const linked = new Set(activeLinks.map((l) => [l.clinical_session_id, l.client_id].join('/')));
  const details = services
    .map((s) => ({
      sessionId: s.sessionId,
      clientId: s.clientId,
      userId: s.userId,
      provider: names.get(s.userId) || null,
      serviceDate: s.serviceDate,
      serviceCode: s.serviceCode,
      noteStatus: s.clinicalStatus,
      hasClaim: linked.has([s.sessionId, s.clientId].join('/')) ? true : groupLinksAvailable ? false : null,
    }))
    .sort((a, b) => a.serviceDate.localeCompare(b.serviceDate) || a.sessionId - b.sessionId);
  const byVisit = Map.groupBy(details, (s) => [s.clientId, s.userId, s.serviceDate, s.serviceCode].join('/'));
  const importKey = (r) => [r.client_id, r.user_id, day(r.service_date), code(r.service_code)].join('/');
  const importGroups = Map.groupBy(reportRows, importKey);
  const billingRows = reportRows.map((r) => {
    const visits =
      r.client_id && r.user_id
        ? byVisit.get([r.client_id, r.user_id, day(r.service_date), code(r.service_code)].join('/')) || []
        : [];
    return {
      rowId: Number(r.id),
      sourceRow: r.source_row_number,
      clientId: Number(r.client_id) || null,
      provider: names.get(Number(r.user_id)) || null,
      serviceDate: day(r.service_date),
      serviceCode: code(r.service_code),
      noteStatus: r.note_status,
      payable: eligibleImport(r),
      sessionIds: visits.map((v) => v.sessionId),
      verifyExternalClaim:
        r.note_status === 'FINALIZED' &&
        importGroups.get(importKey(r)).length === 1 &&
        visits.length === 1 &&
        visits[0].hasClaim &&
        visits[0].noteStatus === 'Draft',
      comparison:
        !eligibleImport(r) && visits.length === 1
          ? 'Same visit · unpaid in billing import'
          : !day(r.service_date)
            ? 'Missing service date'
            : !r.client_id || !r.user_id
              ? 'Identity needs review'
              : importGroups.get(importKey(r)).length > 1
                ? 'Multiple billing rows for this visit'
                : visits.length === 0
                  ? 'Import only'
                  : visits.length === 1
                    ? 'Matching AuricWell service'
                    : 'Multiple possible visits',
    };
  });
  return {
    enabled: true,
    start,
    end,
    hasImport: Boolean(reportImportId),
    groupLinksAvailable,
    details,
    billingRows,
    exceptions: native.exceptions.filter((e) => e.serviceDate >= start),
  };
}

export function validateDecision(item, input) {
  if (
    !item ||
    item.evidence !== input.evidence ||
    Number(item.lastRevision || 0) !== Number(input.lastRevision || 0)
  )
    fail('The session or its payroll evidence changed. Reload the review.');
  if (item.automaticMatch && input.disposition !== 'import')
    fail(
      'AuricWell payroll skips this draft or finalized service because a finalized billing row matches the same chart, provider, date and code.',
    );
  const action = input.disposition;
  if (item.candidates.some((r) => r.payable && !r.serviceDate) && (action !== 'defer' || item.previouslyPaid))
    fail(
      'A possible payable billing row has no service date. Verify its date in Raw Import before assigning a payment source.',
    );
  if (item.previouslyPaid) {
    if (action !== 'distinct' || input.confirmDistinct !== true)
      fail(
        'This session was already allocated. Verify the new rows are separate services or correct the duplicate in payroll.',
      );
    return { action, units: null, rowId: null };
  }
  if (action === 'defer' && item.canHoldForReview) {
    if (input.confirmDistinct !== true) fail('Confirm this service will be held unpaid for payroll review.');
    return { action, units: null, rowId: null, context: { payrollHoldReason: 'service_review' } };
  }
  if (
    action === 'defer' &&
    item.clinicalStatus !== 'Finalized' &&
    (!item.candidates.some((r) => r.payable) || input.confirmDistinct === true)
  )
    return { action, units: null, rowId: null };
  if (item.problems.length) fail(item.problems.join('. '));
  let noteConfirmation;
  if (item.noteReview) {
    if (!item.noteReview.canVerifyOneVisit || input.confirmOneVisit !== true)
      fail('Verify that all listed notes document the same single visit before assigning payment.');
    noteConfirmation = { verifiedNoteIds: item.noteReview.notes.map(n => n.id) };
    if (action === 'pay' && Number(input.units) !== 1) fail('This verified encounter counts as one payroll unit.');
  }
  let minutes = null;
  if (item.minuteBased && ['pay', 'import'].includes(action)) {
    minutes = Number(input.actualMinutes);
    if (!positiveUnits(minutes) || minutes > 1440)
      fail('Enter the verified actual work minutes for ' + item.serviceCode + '.');
    if (item.documentedMinutes !== null && minutes !== item.documentedMinutes)
      fail('The entered minutes differ from the documented service duration. Review the source time.');
  }
  if (action === 'import') {
    const r = item.candidates.find((r) => r.id === Number(input.importRowId));
    if (
      r &&
      r.periodStatus !== 'current' &&
      (!['posted', 'finalized'].includes(r.periodStatus) || !(r.verifiedSummaryUnits >= r.units))
    )
      fail('Verify the already-paid service against its posted payroll summary.');
    if (
      !r?.payable ||
      r.userId !== item.userId ||
      r.code !== item.serviceCode ||
      (r.clientId && r.clientId !== item.clientId)
    )
      fail(
        'Choose the payable billing row for this provider, client and service. Correct mismatched import details first.',
      );
    if (minutes !== null && r.units !== minutes)
      fail(
        'The billing row and the actual service minutes differ. Correct its minutes in Raw Import and refresh this review.',
      );
    if (input.confirmDistinct !== true)
      fail('Verify the import row and any other possible payments before linking it.');
    if (noteConfirmation && r.units !== 1) fail('The matching billing row must represent one verified visit.');
    return { action, units: r.units, rowId: r.id, actualMinutes: minutes, ...(noteConfirmation && { context: noteConfirmation }) };
  }
  if (action !== 'pay')
    fail('Choose a valid payroll disposition. A payable import must be reconciled before deferring a draft.');
  if (minutes === null && !positiveUnits(Number(input.units)))
    fail('Enter verified payroll units with up to two decimal places.');
  if (input.confirmDistinct !== true)
    fail('Verify the payroll units and that this service has no other payment.');
  const actualMinutes =
    input.actualMinutes == null || input.actualMinutes === '' ? null : Number(input.actualMinutes);
  if (actualMinutes !== null && (!positiveUnits(actualMinutes) || actualMinutes > 1440))
    fail('Enter valid actual work minutes.');
  const context = {};
  if (input.jurisdiction) context.wageFloorJurisdiction = String(input.jurisdiction).trim().slice(0, 80);
  for (const [field, key] of [
    ['floor', 'minimumHourlyRate'],
    ['children', 'children'],
    ['caregivers', 'caregivers'],
  ]) {
    if (input[field] == null || input[field] === '') continue;
    const n = Number(input[field]);
    if (!Number.isFinite(n) || n < 0 || (field !== 'floor' && !Number.isInteger(n)))
      fail('Verify the work-location and attendance inputs.');
    context[key] = n;
  }
  if (['in_person', 'virtual'].includes(input.format)) context.format = input.format;
  return {
    action,
    units: minutes ?? Number(input.units),
    rowId: null,
    actualMinutes,
    context: actualMinutes !== null || noteConfirmation ? { ...context, ...noteConfirmation } : null,
  };
}

function exactPayableVisit(service, row) {
  return row.payable && row.serviceDate === service.serviceDate &&
    (row.periodStatus === 'current' || row.verifiedSummaryUnits !== null) &&
    service.clientId && row.clientId === service.clientId &&
    row.userId === service.userId && row.code === service.serviceCode;
}

// A checkbox cannot clear a payable row for the same chart, provider, day and code.
// Link it to its actual session, or correct the source report before allocating further pay.
export function assertSingleSource(items) {
  const assignments = new Map();
  for (const s of items.filter((s) => s.decision === 'import')) {
    if (assignments.has(s.importRowId)) fail('One billing row is linked to multiple AuricWell sessions.');
    assignments.set(s.importRowId, s.sessionId);
  }
  for (const s of items.filter((s) => ['pay', 'distinct', 'defer', 'import'].includes(s.decision))) {
    const exact = s.candidates.filter(r => exactPayableVisit(s, r));
    if (exact.some((r) => !assignments.has(r.id)))
      fail(
        'A payable billing row matches the same chart, provider, service and date. Link the matching session or correct duplicate billing rows before closing payroll.',
      );
  }
}

export async function saveSourceDecision(
  period,
  input,
  actorId,
  { db = pool, clinical = clinicalPool } = {},
) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT id FROM agencies WHERE id=? FOR UPDATE', [period.agency_id]);
    const [[current]] = await conn.execute(
      'SELECT * FROM payroll_periods WHERE id=? AND agency_id=? FOR UPDATE',
      [period.id, period.agency_id],
    );
    if (!current || locked(current)) fail('This period is closed.');
    const review = await payrollSourceReview(current, { db: conn, clinical });
    const item = review.items.find((s) => s.sessionId === Number(input.sessionId));
    const { action, units, rowId, actualMinutes, context } = validateDecision(item, input);
    if (action !== 'import') {
      const linked = review.items.filter((s) => s.sessionId !== item.sessionId && s.decision === 'import');
      assertSingleSource([...linked, { ...item, decision: action, importRowId: rowId }]);
    }
    if (rowId) {
      if (review.items.some((s) => s.sessionId !== item.sessionId && s.importRowId === rowId))
        fail('This import row is already linked to another session.');
      const [[posted]] = await conn.execute(
        'SELECT clinical_session_id FROM payroll_session_allocations WHERE agency_id=? AND import_row_id=?',
        [period.agency_id, rowId],
      );
      if (posted) fail('This import row was already allocated.');
    }
    await conn.execute(
      `INSERT INTO payroll_session_reviews (agency_id,payroll_period_id,clinical_session_id,evidence_hash,disposition,payroll_units,import_row_id,reviewed_by_user_id,actual_minutes,service_context)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,
      [
        current.agency_id,
        current.id,
        item.sessionId,
        item.evidence,
        action,
        units,
        rowId,
        actorId,
        actualMinutes ?? null,
        context ? JSON.stringify(context) : null,
      ],
    );
    await conn.execute(
      "UPDATE payroll_periods SET status='staged',ran_at=NULL,ran_by_user_id=NULL WHERE id=? AND status='ran'",
      [period.id],
    );
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

export function assertReviewed(review, { posting = false } = {}) {
  if (!review.enabled) return;
  assertSingleSource(review.items);
  if (review.exceptions.length)
    fail('Review unlinked clinical drafts in AuricWell session review before closing payroll.');
  if (
    review.items.some(
      (r) => r.verifyPriorElection || !r.decision || (r.problems.length && r.decision !== 'defer'),
    )
  )
    fail('Complete the AuricWell session review for this period.');
  if (posting && review.items.length && !review.hasImport)
    fail('Upload this employer’s billing report and compare it with the AuricWell sessions before posting.');
}

// Keep an opaque receipt per provider in the exact summary used for posting.
// Stored quantities are payroll quantities confirmed by staff, never inferred claim units.
export function sourceStubLines(items, periodId, breakdown) {
  const sources = items.filter(
    (s) =>
      s.decision === 'pay' ||
      (s.decision === 'import' &&
        s.candidates.some((r) => r.id === s.importRowId && r.periodId === Number(periodId))),
  );
  for (const [serviceCode, rows] of Map.groupBy(sources, (s) => s.serviceCode)) {
    const staged = Object.entries(breakdown).filter(
      ([k, v]) => !k.startsWith('__') && code(v?.displayServiceCode || k) === serviceCode,
    );
    const units = staged.reduce((sum, [, v]) => sum + Number(v.finalizedUnits || 0), 0);
    if (units + 0.00001 < rows.reduce((sum, s) => sum + s.units, 0))
      fail(
        'The staged units for ' +
          serviceCode +
          ' do not cover the verified AuricWell services. Review payroll overrides.',
      );
    if (!staged.some(([, v]) => Number(v.amount) > 0) && !breakdown.__adjustments?.basePayIsSalaryOverride)
      fail(
        'The verified ' + serviceCode + ' units produced no compensation. Review the provider’s pay setup.',
      );
  }
  const unpaid = items.filter((s) => ['unpaid', 'defer'].includes(s.decision) && !s.previouslyPaid);
  return [...sources, ...unpaid].map((s) => ({
    serviceDate: s.serviceDate,
    serviceCode: s.serviceCode,
    units: s.units || 0,
    unpaid: ['unpaid', 'defer'].includes(s.decision),
    throughImport: s.decision === 'import',
    clinicalStatus: s.clinicalStatus,
    automaticMatch: Boolean(s.automaticMatch),
  }));
}

export function sourceReceipts(review) {
  const groups = new Map();
  for (const item of [...review.items, ...(review.noNoteServices || [])]) {
    if (!groups.has(item.userId)) groups.set(item.userId, []);
    const receipt = [item.sessionId, item.evidence, item.reviewId, item.decision, item.units];
    if (item.importedUnpaidStatus) receipt.push(item.importedUnpaidStatus);
    groups.get(item.userId).push(receipt);
  }
  return new Map([...groups].map(([uid, values]) => [uid, digest(values.sort((a, b) => a[0] - b[0]))]));
}

export function appendNativeUnits(rows, review, dated) {
  const index = new Map(rows.map((row) => [[row.userId, code(row.serviceCode)].join(':'), row]));
  for (const item of [...review.items, ...(review.noNoteServices || [])]) {
    if (!['pay', 'import', 'defer', 'unpaid'].includes(item.decision) || item.previouslyPaid) continue;
    const key = [item.userId, item.serviceCode].join(':');
    let row = index.get(key);
    if (!row) {
      row = {
        userId: item.userId,
        providerName: item.providerName,
        serviceCode: item.serviceCode,
        noNoteUnits: 0,
        draftUnits: 0,
        finalizedUnits: 0,
        oldDoneNotesUnits: 0,
        oldDoneNotesNotes: 0,
        clientPaidAmount: 0,
      };
      rows.push(row);
      index.set(key, row);
    }
    if (item.decision === 'pay') {
      row.finalizedUnits = Number(row.finalizedUnits) + item.units;
      row.auricwellPaidUnits = (row.auricwellPaidUnits || 0) + item.units;
      const entries = [
        ...(dated.get(key) || []),
        {
          serviceDate: item.serviceDate,
          units: item.units,
          actualMinutes: item.actualMinutes,
          serviceContext: item.serviceContext,
        },
      ];
      dated.set(key, entries);
      if (row.datedUnits) row.datedUnits = [...row.datedUnits, entries.at(-1)];
    } else if (item.decision === 'import') {
      // Only identify an actual current-period import on the stub. Prior paid rows contribute zero.
      const linked = item.candidates.find((r) => r.id === item.importRowId);
      if (linked?.periodId === review.periodId)
        row.auricwellImportedUnits = (row.auricwellImportedUnits || 0) + item.units;
    } else if (item.decision === 'unpaid') {
      row.auricwellNoNoteCount = (row.auricwellNoNoteCount || 0) + 1;
    } else if (item.decision === 'defer') {
      row.auricwellDeferredCount = (row.auricwellDeferredCount || 0) + 1;
    }
    if (item.importedUnpaidStatus === 'DRAFT') row.matchedImportDrafts = (row.matchedImportDrafts || 0) + 1;
    if (item.importedUnpaidStatus === 'NO_NOTE')
      row.matchedImportNoNotes = (row.matchedImportNoNotes || 0) + 1;
  }
}

async function verifySummaryReceipts(review, period, db, lock = false) {
  const expected = sourceReceipts(review);
  const [summaries] = await db.execute(
    'SELECT user_id,breakdown FROM payroll_summaries WHERE agency_id=? AND payroll_period_id=?' +
      (lock ? ' FOR UPDATE' : ''),
    [period.agency_id, period.id],
  );
  for (const s of summaries) {
    const v = typeof s.breakdown === 'string' ? JSON.parse(s.breakdown) : s.breakdown;
    if ((v?.__auricwellReview || null) !== (expected.get(Number(s.user_id)) || null))
      fail('The source review changed after payroll was calculated. Run payroll again.');
    expected.delete(Number(s.user_id));
  }
  if (expected.size) fail('Payroll totals are missing a reviewed provider. Run payroll again.');
}

export async function assertSourceExportReady(period) {
  if (locked(period)) return;
  const review = await payrollSourceReview(period);
  if (
    !review.enabled ||
    (!review.items.length &&
      !review.noNoteServices?.length &&
      !review.exceptions.length &&
      period.status !== 'ran')
  )
    return;
  if (period.status !== 'ran') fail('Run payroll before exporting AuricWell services.');
  assertReviewed(review, { posting: true });
  await verifySummaryReceipts(review, period, pool);
}

export async function postWithSourceReview(period, actorId, { db = pool, clinical = clinicalPool } = {}) {
  if (!(await usesAuricwellSessionPayroll(period, db))) {
    const [result] = await db.execute(
      `UPDATE payroll_periods
       SET status = 'posted', posted_at = CURRENT_TIMESTAMP, posted_by_user_id = ?
       WHERE id = ? AND status = 'ran'`,
      [actorId, period.id],
    );
    return result;
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute('SELECT id FROM agencies WHERE id=? FOR UPDATE', [period.agency_id]);
    const [[current]] = await conn.execute(
      'SELECT * FROM payroll_periods WHERE id=? AND agency_id=? FOR UPDATE',
      [period.id, period.agency_id],
    );
    if (!current || locked(current)) {
      await conn.rollback();
      return { affectedRows: 0 };
    }
    if (current.status !== 'ran') fail('Run payroll again after saving changes.');
    const review = await payrollSourceReview(current, { db: conn, clinical });
    if (review.enabled) {
      assertReviewed(review, { posting: true });
      await verifySummaryReceipts(review, period, conn, true);
      for (const s of review.items.filter((r) => !r.previouslyPaid)) {
        let reviewId = s.reviewId;
        if (s.policyDecision) {
          const [receipt] = await conn.execute(
            `INSERT INTO payroll_session_reviews (agency_id,payroll_period_id,clinical_session_id,evidence_hash,
             disposition,payroll_units,actual_minutes,decision_origin) VALUES(?,?,?,?,?,?,?,'policy')`,
            [period.agency_id, period.id, s.sessionId, s.evidence, s.decision, s.units, s.actualMinutes],
          );
          reviewId = receipt.insertId;
        }
        if (!['import', 'pay'].includes(s.decision)) continue;
        await conn.execute(
          `INSERT INTO payroll_session_allocations
          (agency_id,clinical_session_id,payroll_period_id,review_id,service_date,user_id,client_id,service_code,payroll_units,disposition,import_row_id,match_evidence)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            period.agency_id,
            s.sessionId,
            period.id,
            reviewId,
            s.serviceDate,
            s.userId,
            s.clientId,
            s.serviceCode,
            s.units,
            s.decision,
            s.importRowId,
            s.automaticMatch ? s.evidence : null,
          ],
        );
      }
    }
    const [result] = await conn.execute(
      "UPDATE payroll_periods SET status='posted',posted_at=CURRENT_TIMESTAMP,posted_by_user_id=? WHERE id=? AND status='ran'",
      [actorId, period.id],
    );
    if (!result.affectedRows) fail('The payroll period changed before posting.');
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}
