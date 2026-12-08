import clinicalPool from '../config/clinicalDatabase.js';
import ClientIntakeNoteDraft from '../models/ClientIntakeNoteDraft.model.js';
import { intakeDraftChartSummary, intakeDraftContext, intakeDiagnoses } from './intakeDraftReview.service.js';
import { withIntakeDraftMutationLock } from './intakeDraftMutationLock.service.js';
import {
  readIntakeAmendments,
  signIntakeSectionAmendment,
  approveIntakeSectionAmendment,
} from './intakeSectionAmendment.service.js';
import { readClientClinicalContext, touchClinicalContext } from './clientClinicalContext.service.js';
import { requireNarrivaAgency, requireNarrivaClient } from './narrivaAccess.service.js';
import { readStaffCareEligibility } from './staffCareEligibility.service.js';
import { isFullyLicensedCredentialText } from '../utils/credentialNormalization.js';
import { resolveNoteDocumentationPolicy } from './supervisedBillingPolicy.service.js';
import { validateDiagnosisWrite } from './clinicalDiagnosisPolicy.service.js';
import { maybeEncryptNotePayload, maybeDecryptNotePayload } from './clinicalNoteCrypto.service.js';
import { diagnosisReviewCohort, fingerprint, reviewError } from './diagnosisReviewCohort.service.js';
import { reviewEntries, reviewedEntries, amendedReviewDiagnoses } from './diagnosisReviewEntries.service.js';
import { qaAutomationActorFor } from '../utils/qaAutomationAttribution.js';

const where = 'agency_id=? AND client_id=? AND source_kind=? AND source_id=?';
const keys = (s) => [s.agencyId, s.clientId, s.kind, s.sourceId];
const encode = (v) => maybeEncryptNotePayload(JSON.stringify(v));
const decode = (v) => (v ? JSON.parse(maybeDecryptNotePayload(v)) : null);
const same = (a, b) => fingerprint(a) === fingerprint(b);
const asDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

async function readSource(scope, db) {
  const { agencyId, clientId, sourceId, kind } = scope;
  if (kind === 'chart_current') {
    const context = await readClientClinicalContext(scope, db);
    return {
      raw: context.diagnoses,
      date: asDate(context.diagnosesRecordedAt),
      type: 'Current chart',
      signed: false,
      hash: fingerprint([context.revision, context.diagnoses]),
      pending: null,
    };
  }
  const intake = await ClientIntakeNoteDraft.findForClient({ agencyId, clientId, draftId: sourceId });
  if (!intake || intakeDraftContext(intake).removedImport)
    throw reviewError(409, 'A reconciled intake is unavailable. Recheck the cohort.');
  const signed = intake.status === 'final';
  const ledger = signed
    ? await readIntakeAmendments({ agencyId, clientId, intakeDraftId: sourceId, source: intake }, db)
    : null;
  const replacement = ledger?.amendments
    .filter((a) => a.approved_at)
    .flatMap((a) => a.changes)
    .filter((c) => c.key === '__diagnoses')
    .at(-1);
  // The confirmed cohort never inherits the separate suggestions field.
  const raw = intakeDiagnoses(replacement ? replacement.after : intake.confirmed_dx_json);
  const pending = ledger?.amendments.find((a) => !a.approved_at);
  return {
    raw,
    date: intakeDraftChartSummary(intake).date_of_service,
    type: signed ? 'Historical intake' : 'Unsigned intake',
    signed,
    hash: fingerprint([intake.status, raw, ledger?.sourceHash, pending?.id]),
    ledgerHash: ledger?.sourceHash,
    approvals: ledger?.amendments.filter((a) => a.approved_at).map((a) => Number(a.id)) || [],
    pending: pending && {
      id: pending.id,
      supervisorId: pending.supervisor_user_id,
      authorId: pending.author_user_id,
      contentHash: pending.content_hash,
    },
  };
}

async function record(db, scope, reviewer, lock = false) {
  const args = keys(scope);
  if (lock)
    await db.execute(
      'INSERT IGNORE INTO clinical_diagnosis_review_lists (agency_id,client_id,source_kind,source_id) VALUES (?,?,?,?)',
      args,
    );
  const [[head]] = await db.execute(
    `SELECT * FROM clinical_diagnosis_review_lists WHERE ${where}${lock ? ' FOR UPDATE' : ''}`,
    args,
  );
  const [[draft]] = await db.execute(
    `SELECT version,draft_enc FROM clinical_diagnosis_review_drafts WHERE ${where} AND reviewer_id=?`,
    [...args, reviewer],
  );
  const source = await readSource(scope, db);
  const state = decode(head?.state_enc);
  const canonical = reviewEntries(source.raw, scope.kind);
  const approved = state?.amendmentId && source.approvals?.includes(state.amendmentId);
  // When another application edits the source, display it afresh and keep the
  // prior proposal available for comparison. A supervisor approval is expected.
  const agrees = state?.sourceHash === source.hash || (approved && same(canonical, state.after));
  const entries = agrees && state ? state.after : canonical;
  const sources = agrees && state ? state.sources : canonical;
  const status = !state ? 'open' : !agrees ? 'follow' : approved && state.complete ? 'done' : head.status;
  return {
    source,
    canonical,
    state,
    entries,
    sources,
    status,
    revision: head?.revision || 0,
    draft: decode(draft?.draft_enc),
    draftVersion: draft?.version || 0,
  };
}

function summary(scope, r) {
  return {
    key: scope.key,
    clientId: scope.clientId,
    sourceId: scope.sourceId,
    kind: scope.kind,
    type: r.source.type,
    date: r.source.date,
    entries: r.entries,
    status: r.status,
    revision: r.revision,
    sourceHash: r.source.hash,
  };
}
async function capabilities(user, scope, source) {
  const care = await readStaffCareEligibility(user.id, scope.agencyId);
  const policy = source?.signed
    ? await resolveNoteDocumentationPolicy({
        agency_id: scope.agencyId,
        client_id: scope.clientId,
        created_by_user_id: user.id,
      })
    : null;
  const independent =
    isFullyLicensedCredentialText(care.credential) && !['intern', 'intern_plus'].includes(care.agencyRole);
  const personal = !qaAutomationActorFor(user.id);
  const pendingPolicy =
    personal && source?.pending && Number(source.pending.supervisorId) === Number(user.id)
      ? await resolveNoteDocumentationPolicy({
          agency_id: scope.agencyId,
          client_id: scope.clientId,
          created_by_user_id: source.pending.authorId,
        })
      : null;
  return {
    saveDraft: true,
    flagFollowup: true,
    commitChart: care.canProvideCare,
    confirmCopy: care.canProvideCare && personal,
    proposeAmendment: !!(
      personal &&
      source?.signed &&
      !source.pending &&
      care.canProvideCare &&
      (independent || policy?.supervisorUserId)
    ),
    approveAmendment: !!(
      personal &&
      source?.pending &&
      care.canProvideCare &&
      Number(pendingPolicy?.supervisorUserId) === Number(user.id)
    ),
  };
}
export async function listReviews(user, agencyId) {
  await requireNarrivaAgency(user, agencyId);
  const cohort = await diagnosisReviewCohort(agencyId),
    allowed = new Map(),
    items = [];
  for (const s of cohort) {
    if (!allowed.has(s.clientId)) {
      try {
        await requireNarrivaClient(user, agencyId, s.clientId);
        allowed.set(s.clientId, true);
      } catch (e) {
        if (![403, 404].includes(e.status)) throw e;
        allowed.set(s.clientId, false);
      }
    }
    if (allowed.get(s.clientId)) items.push(summary(s, await record(clinicalPool, s, user.id)));
  }
  const [[saved]] = await clinicalPool.execute(
    'SELECT position_enc FROM clinical_diagnosis_review_positions WHERE agency_id=? AND reviewer_id=?',
    [agencyId, user.id],
  );
  return {
    items,
    position: decode(saved?.position_enc),
    listCount: items.length,
    chartCount: new Set(items.map((r) => r.clientId)).size,
  };
}

async function selected(user, agencyId, key) {
  const scope = (await diagnosisReviewCohort(agencyId)).find((s) => s.key === key);
  if (!scope) throw reviewError(404, 'List unavailable in this practice.');
  await requireNarrivaClient(user, agencyId, scope.clientId);
  return scope;
}
export async function openReview(user, agencyId, key) {
  const scope = await selected(user, agencyId, key),
    r = await record(clinicalPool, scope, user.id);
  return {
    ...summary(scope, r),
    sources: r.sources,
    canonical: r.canonical,
    proposal: r.state?.after,
    draft: r.draft,
    draftVersion: r.draftVersion,
    capabilities: await capabilities(user, scope, r.source),
    pending:
      r.source.pending && Number(r.source.pending.id) === r.state?.amendmentId
        ? { id: r.source.pending.id, contentHash: r.source.pending.contentHash }
        : null,
  };
}

export async function saveReviewPosition(user, agencyId, { key, filter, search }) {
  await requireNarrivaAgency(user, agencyId);
  if (!['all', 'open', 'follow', 'done'].includes(filter) || typeof search !== 'string' || search.length > 80)
    throw reviewError(400, 'Invalid review position.');
  if (key) await selected(user, agencyId, key);
  await clinicalPool.execute(
    'INSERT INTO clinical_diagnosis_review_positions (agency_id,reviewer_id,position_enc) VALUES (?,?,?) ON DUPLICATE KEY UPDATE position_enc=VALUES(position_enc)',
    [agencyId, user.id, encode({ key, filter, search })],
  );
}

async function applyChart(scope, source, entries, user, db) {
  const { agencyId, clientId } = scope;
  for (const row of entries)
    await validateDiagnosisWrite({
      agencyId,
      clientId,
      createdByUserId: user.id,
      icd10Code: row.code,
      justification: row.justification,
      concernKind: source.raw.find((r) => 'chart-' + r.id === row.id)?.concern_kind,
    });
  const byId = new Map(entries.map((row, i) => [row.id, { ...row, primary: i === 0 }]));
  for (const raw of source.raw) {
    const row = byId.get('chart-' + raw.id);
    if (row && !!raw.is_primary === row.primary && (raw.justification || '') === row.justification) continue;
    if (row) {
      // Preserve the old text and primary flag in the clinical history.
      await db.execute(
        `INSERT INTO clinical_diagnoses (agency_id,client_id,icd10_code,description,concern_kind,justification,onset_date,is_primary,is_active,created_by_user_id,created_at,documentation_date)
        SELECT agency_id,client_id,icd10_code,description,concern_kind,justification,onset_date,is_primary,0,created_by_user_id,created_at,documentation_date FROM clinical_diagnoses WHERE id=? AND agency_id=? AND client_id=?`,
        [raw.id, agencyId, clientId],
      );
    }
    await db.execute(
      'UPDATE clinical_diagnoses SET is_active=?,is_primary=?,justification=? WHERE id=? AND agency_id=? AND client_id=?',
      [
        row ? 1 : 0,
        row?.primary ? 1 : 0,
        row?.justification ?? raw.justification,
        raw.id,
        agencyId,
        clientId,
      ],
    );
  }
  await touchClinicalContext({ agencyId, clientId, actorUserId: user.id }, db);
  await db.execute(
    'UPDATE clinical_client_context SET diagnoses_explicitly_set=1, diagnoses_recorded_at=NOW(6) WHERE agency_id=? AND client_id=?',
    [agencyId, clientId],
  );
}

async function persistDraft(db, args, reviewer, version, draft) {
  await db.execute(
    'INSERT INTO clinical_diagnosis_review_drafts (agency_id,client_id,source_kind,source_id,reviewer_id,version,draft_enc) VALUES (?,?,?,?,?,1,?) ON DUPLICATE KEY UPDATE version=version+1,draft_enc=VALUES(draft_enc)',
    [...args, reviewer, encode(draft)],
  );
  await db.commit();
  return { draftVersion: version + 1 };
}

async function mutateReview(user, scope, input) {
  const args = keys(scope),
    db = await clinicalPool.getConnection();
  try {
    await db.beginTransaction();
    // Acquire canonical chart locks before reading its revision or membership.
    if (scope.kind === 'chart_current' && input.action === 'save') {
      await db.execute(
        'INSERT IGNORE INTO clinical_client_context (agency_id,client_id,revision,updated_by_user_id) VALUES (?,?,0,?)',
        [scope.agencyId, scope.clientId, user.id],
      );
      await db.execute(
        'SELECT revision FROM clinical_client_context WHERE agency_id=? AND client_id=? FOR UPDATE',
        [scope.agencyId, scope.clientId],
      );
      await db.execute(
        'SELECT id FROM clinical_diagnoses WHERE agency_id=? AND client_id=? AND is_active=1 FOR UPDATE',
        [scope.agencyId, scope.clientId],
      );
    }
    const r = await record(db, scope, user.id, true),
      caps = await capabilities(user, scope, r.source);
    const stale = input.revision !== r.revision || input.sourceHash !== r.source.hash;
    if (input.action === 'restart') {
      if (
        input.draftVersion !== r.draftVersion ||
        input.sourceHash !== r.source.hash ||
        input.revision !== r.revision
      )
        throw reviewError(409, 'The committed list or draft changed again.');
      // Replacing in place keeps the version increasing. An earlier tab must
      // never match a recycled version after the reviewer starts over.
      return await persistDraft(db, args, user.id, r.draftVersion, {
        before: r.entries,
        sources: r.sources,
        after: r.entries,
        revision: r.revision,
        sourceHash: r.source.hash,
      });
    }
    if (input.draftVersion !== r.draftVersion)
      throw reviewError(409, 'This reviewer’s draft changed in another session.');
    if (
      stale &&
      !(
        input.action === 'draft' &&
        r.draft?.sourceHash === input.sourceHash &&
        r.draft?.revision === input.revision
      )
    )
      throw reviewError(
        409,
        'This list changed. Your draft is preserved. Compare the current committed list.',
      );
    const base =
      r.draft && r.draft.sourceHash === input.sourceHash && r.draft.revision === input.revision
        ? r.draft
        : { before: r.entries, sources: r.sources };
    const after = reviewedEntries(input.entries, base.before, base.sources, caps.confirmCopy);
    const draft = {
      before: base.before,
      sources: base.sources,
      after,
      revision: input.revision,
      sourceHash: input.sourceHash,
    };
    if (input.action === 'draft') return await persistDraft(db, args, user.id, r.draftVersion, draft);
    if (!['save', 'follow'].includes(input.action)) throw reviewError(400, 'Choose a review action.');
    if (r.source.pending)
      throw reviewError(
        409,
        'An intake amendment is pending. Complete its clinical approval before saving another review.',
      );
    let complete =
      input.action === 'save' &&
      after.length > 0 &&
      after.every((row) => row.justification.trim() && (!row.copiedFrom || row.confirmed));
    let amendmentId = null,
      amendment = null,
      status = 'follow',
      sourceHash = r.source.hash;
    const differs =
      after.length !== r.canonical.length ||
      after.some(
        (row, i) => row.id !== r.canonical[i].id || row.justification !== r.canonical[i].justification,
      );
    if (complete && !differs && !r.source.pending) status = 'done';
    else if (complete && differs && scope.kind === 'chart_current' && caps.commitChart) {
      await applyChart(scope, r.source, after, user, db);
      sourceHash = (await readSource(scope, db)).hash;
      status = 'done';
    } else if (complete && differs && r.source.signed && caps.proposeAmendment && input.attested === true) {
      const diagnoses = amendedReviewDiagnoses(r.source.raw, after, scope.kind);
      const signed = await signIntakeSectionAmendment(
        user,
        { agencyId: scope.agencyId, clientId: scope.clientId, intakeDraftId: scope.sourceId },
        { sections: [], diagnoses, sourceHash: r.source.ledgerHash, reason: input.reason, attested: true },
        { transaction: db, historicalReview: { diagnoses } },
      );
      amendment = signed;
      amendmentId = Number(signed.amendmentId);
      status = signed.awaitingSupervisor ? 'follow' : 'done';
      sourceHash = (await readSource(scope, db)).hash;
    } else complete = false;
    const state = { before: r.canonical, after, sources: base.sources, sourceHash, complete, amendmentId };
    const history = {
      ...state,
      baseHash: r.source.hash,
      actor: user.id,
      priorStatus: r.status,
      status,
      action: input.action,
    };
    await db.execute(
      `UPDATE clinical_diagnosis_review_lists SET status=?,state_enc=?,revision=revision+1 WHERE ${where}`,
      [status, encode(state), ...args],
    );
    await db.execute(
      'INSERT INTO clinical_diagnosis_review_history (agency_id,client_id,source_kind,source_id,revision,actor_user_id,event_enc) VALUES (?,?,?,?,?,?,?)',
      [...args, r.revision + 1, user.id, encode(history)],
    );
    await db.execute(`DELETE FROM clinical_diagnosis_review_drafts WHERE ${where} AND reviewer_id=?`, [
      ...args,
      user.id,
    ]);
    await db.commit();
    return { status, revision: r.revision + 1, amendmentId, amendment };
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    db.release();
  }
}

export async function writeReview(user, agencyId, key, input) {
  const scope = await selected(user, agencyId, key);
  return scope.kind === 'intake_confirmed'
    ? withIntakeDraftMutationLock(scope.sourceId, () => mutateReview(user, scope, input))
    : mutateReview(user, scope, input);
}

export async function approveReview(user, agencyId, key, input) {
  const s = await selected(user, agencyId, key),
    r = await record(clinicalPool, s, user.id);
  if (
    !r.source.pending ||
    Number(r.source.pending.id) !== r.state?.amendmentId ||
    !(await capabilities(user, s, r.source)).approveAmendment
  )
    throw reviewError(403, 'The assigned supervisor must approve the pending review amendment.');
  return approveIntakeSectionAmendment(
    user,
    { agencyId, clientId: s.clientId, intakeDraftId: s.sourceId },
    { amendmentId: r.source.pending.id, attested: input.attested, contentHash: input.contentHash },
  );
}
