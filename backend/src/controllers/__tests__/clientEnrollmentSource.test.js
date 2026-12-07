import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  execute: vi.fn(), clinicalExecute: vi.fn(), client: vi.fn(), link: vi.fn(), guardians: vi.fn(),
  decrypt: vi.fn(), readObject: vi.fn(), summary: vi.fn(), answers: vi.fn(),
  gemini: vi.fn(), createDraft: vi.fn(), audit: vi.fn(), care: vi.fn()
}));

vi.mock('../../config/database.js', () => ({ default: { execute: h.execute }, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: h.clinicalExecute } }));
vi.mock('../../models/Client.model.js', () => ({ default: { findById: h.client } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: vi.fn() } }));
vi.mock('../../models/ClientGuardian.model.js', () => ({ default: { listForClient: h.guardians } }));
vi.mock('../../models/IntakeLink.model.js', () => ({ default: { findById: h.link } }));
vi.mock('../../models/ClientIntakeNoteDraft.model.js', () => ({ default: { create: h.createDraft } }));
vi.mock('../../models/ClientDiagnosisConfirmation.model.js', () => ({ default: {} }));
vi.mock('../../models/clinical/ClinicalTreatmentPlan.model.js', () => ({ default: {} }));
vi.mock('../../models/AdminAuditLog.model.js', () => ({ default: { logAction: h.audit } }));
vi.mock('../../services/storage.service.js', () => ({ default: { readObject: h.readObject } }));
vi.mock('../../services/geminiText.service.js', () => ({ callGeminiText: h.gemini }));
vi.mock('../../services/staffCareEligibility.service.js', () => ({ readStaffCareEligibility: h.care }));
vi.mock('../../services/intakeResponsesEncryption.service.js', () => ({ decryptIntakeSubmissionRows: h.decrypt }));
vi.mock('../../services/clinicalNoteCrypto.service.js', () => ({
  maybeEncryptNotePayload: value => value, maybeDecryptNotePayload: value => value
}));
vi.mock('../../services/phiScrubber.service.js', () => ({ scrubIntakeTextForNoteWriter: value => value }));
vi.mock('../../services/clientPhiNames.service.js', () => ({ collectClientPhiNames: vi.fn(async () => []) }));
vi.mock('../../services/clientRecordAccess.service.js', () => ({ providerHasDirectClientAssignment: vi.fn(async () => true) }));
vi.mock('../../services/noteAidChartAudit.service.js', () => ({ logNoteAidChartEvent: vi.fn() }));
vi.mock('../../services/clinicalDiagnosisPolicy.service.js', () => ({
  assertClientDiagnosisPolicy: vi.fn(), saveDiagnosisReview: vi.fn()
}));
vi.mock('../../services/clinicalDiagnosisAttach.service.js', () => ({
  mayPublishChartDiagnoses: vi.fn(), upsertClinicalDiagnosis: vi.fn(), attachDiagnosisToTreatmentPlan: vi.fn()
}));
vi.mock('../../services/intakeSectionAmendment.service.js', () => ({ readIntakeAmendments: vi.fn() }));
vi.mock('../../services/intakeDraftMutationLock.service.js', () => ({ withIntakeDraftMutationLock: vi.fn() }));
vi.mock('../../services/ehrHistoricalImport.service.js', () => ({ historicalImportDetails: vi.fn(), historicalSourceNarrative: vi.fn() }));
vi.mock('../../services/ehrHistoricalImportLock.service.js', () => ({ withHistoricalImportLock: vi.fn() }));
vi.mock('../../config/noteAidTools.js', () => ({ getNoteAidToolById: id => ({
  id, systemPrompt: 'Synthetic test-only documentation instructions.', outputInstructions: 'Return a narrative.', temperature: 0
}) }));

// Execute the real controller and enrollmentClinicalSource/screeningSourceFields.
// Renderers are boundary spies: separate consumer tests exercise their actual
// output. These spies expose exactly which client's data the controller supplies.
vi.mock('../publicIntake.controller.js', () => ({ buildClinicalSummaryText: h.summary, buildIntakeAnswersText: h.answers }));

import { generateClientIntakeNote, getClientRecordsCopyBlocks, resolveIntakeSummaryText } from '../clientIntakeNote.controller.js';

const CLIENT_A = 101;
const CLIENT_B = 102;
const A_TEXT = 'Synthetic child A only: concern alpha.';
const B_TEXT = 'Synthetic child B only: concern beta.';
const CACHED_TEXT = 'STALE COMBINED DOCUMENT: sibling alpha and unrelated historical answers.';
const freshSummary = bag => `Fresh client-scoped summary: ${JSON.stringify(bag)}`;
const copy = value => value == null ? value : JSON.parse(JSON.stringify(value));

let submission, linkedIds, link, docs, associationFailure;
const request = (clientId = CLIENT_B, body = {}) => ({
  params: { id: String(clientId) }, query: {}, body, user: { id: 7, role: 'super_admin' }
});
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn() });
async function run(handler, req = request()) {
  const res = response(), next = vi.fn();
  await handler(req, res, next);
  return { res, next, body: res.json.mock.calls.at(-1)?.[0] };
}

beforeEach(() => {
  vi.resetAllMocks();
  linkedIds = [CLIENT_A, CLIENT_B];
  associationFailure = false;
  link = {
    id: 5, scope_type: 'school', form_type: 'intake', intake_steps: '[]',
    intake_fields: JSON.stringify([
      { key: 'presenting_problem', label: 'Presenting problem', category: 'clinical' },
      { key: 'medication_history', label: 'Medication history', category: 'clinical' }
    ])
  };
  submission = {
    id: 10, client_id: CLIENT_A, intake_link_id: 5, status: 'submitted',
    submitted_at: '2026-12-01T00:00:00Z', summary_text: CACHED_TEXT,
    intake_data: {
      clients: [{ initials: 'SA' }, { initials: 'SB' }],
      responses: {
        clients: [
          { clinicalResponses: { presenting_problem: A_TEXT, medication_history: 'Synthetic A medication source.' } },
          { clinicalResponses: { presenting_problem: B_TEXT, medication_history: 'Synthetic B medication source.' } }
        ],
        submission: { consent_acknowledged: true }
      }
    }
  };
  docs = [
    { id: 41, intake_submission_id: 10, document_title: 'Clinical Intake Summary', document_type: 'clinical_summary', storage_path: 'synthetic/cached-summary.txt', mime_type: 'text/plain' },
    { id: 42, intake_submission_id: 10, document_title: 'Intake Responses', document_type: 'intake_responses', storage_path: 'synthetic/cached-responses.txt', mime_type: 'text/plain' }
  ];
  h.client.mockImplementation(async id => ({ id: Number(id), agency_id: 1, full_name: `Synthetic Client ${id}`, provider_id: 501 }));
  h.link.mockImplementation(async () => copy(link));
  h.guardians.mockResolvedValue([]);
  h.decrypt.mockImplementation(rows => rows);
  h.readObject.mockResolvedValue(Buffer.from(CACHED_TEXT));
  h.clinicalExecute.mockRejectedValue(new Error('Unexpected clinical database access in source-attribution test'));
  h.execute.mockImplementation(async sql => {
    if (sql.includes('FROM client_provider_assignments')) return [[{ provider_user_id: 501 }]];
    if (sql.includes('FROM intake_submissions')) return [submission ? [copy(submission)] : []];
    if (sql.includes('SELECT client_id FROM intake_submission_clients')) {
      if (associationFailure) throw Object.assign(new Error('Association table unavailable'), { code: 'ER_NO_SUCH_TABLE' });
      return [linkedIds.map(client_id => ({ client_id }))];
    }
    if (sql.includes('FROM client_phi_documents')) return [copy(docs)];
    throw new Error(`Unexpected query in source-attribution test: ${sql}`);
  });
  h.summary.mockImplementation(({ clinicalSource }) => clinicalSource.sourceReviewRequired
    ? clinicalSource.sourceNotice : freshSummary(clinicalSource.mergedBag));
  h.answers.mockImplementation(({ intakeData, clientIndex }) =>
    `Fresh client answers: ${JSON.stringify(intakeData.responses.clients[clientIndex] || intakeData.responses.submission)}`);
  h.care.mockResolvedValue({ credentialTier: 'intern_plus', agencyRole: 'provider', canProvideCare: true });
  h.gemini.mockResolvedValue({ text: 'Narrative\nSynthetic test-only clinical note.', modelName: 'mock-model', latencyMs: 0 });
  h.createDraft.mockImplementation(async value => ({
    id: 900, agency_id: value.agencyId, client_id: value.clientId, provider_user_id: value.providerUserId,
    service_code: value.serviceCode, tool_id: value.toolId, status: value.status,
    scrubbed_input_enc: value.scrubbedInputEnc, note_body_enc: value.noteBodyEnc,
    note_sections_json_enc: value.noteSectionsJsonEnc, suggested_dx_json: value.suggestedDxJson,
    intake_submission_id: value.intakeSubmissionId, finalized_at: null
  }));
  h.audit.mockResolvedValue(undefined);
});

describe('real clinical intake controller enrollment source attribution', () => {
  it('rebuilds child B at original family index 1 using only B in the scoped one-client answer view', async () => {
    const original = copy(submission.intake_data);
    const { res, next, body } = await run(getClientRecordsCopyBlocks);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(body.clinicalDeidentified).toContain(B_TEXT);
    expect(body.intakeNarrative).toContain(B_TEXT);
    expect(JSON.stringify(body)).not.toContain(A_TEXT);
    expect(JSON.stringify(body)).not.toContain(CACHED_TEXT);
    expect(body.sourceReviewRequired).not.toBe(true);
    expect(h.summary).toHaveBeenCalledOnce();
    expect(h.summary.mock.calls[0][0].clinicalSource.attribution).toMatchObject({
      clientId: CLIENT_B, clientIndex: 1, identityReady: true, multiClient: true, sourceReviewRequired: false
    });
    expect(h.answers).toHaveBeenCalledOnce();
    const answerSource = h.answers.mock.calls[0][0];
    expect(answerSource.clientIndex).toBe(0);
    expect(answerSource.intakeData.responses.clients).toHaveLength(1);
    expect(answerSource.intakeData.responses.clients[0].presenting_problem).toBe(B_TEXT);
    expect(JSON.stringify(answerSource.intakeData)).not.toContain(A_TEXT);
    expect(h.readObject).not.toHaveBeenCalled();
    expect(h.execute.mock.calls.some(([sql]) => sql.includes('FROM client_phi_documents'))).toBe(false);
    expect(h.execute.mock.calls.find(([sql]) => sql.includes('SELECT DISTINCT s.id'))[1]).toEqual([CLIENT_B, CLIENT_B]);
    expect(submission.intake_data).toEqual(original);
    expect(h.gemini).not.toHaveBeenCalled();
  });

  it('preserves fresh single-client enrollment answers even when a cached summary exists', async () => {
    linkedIds = [CLIENT_A];
    submission.intake_data.clients = [submission.intake_data.clients[0]];
    submission.intake_data.responses.clients = [submission.intake_data.responses.clients[0]];
    const { next, body } = await run(getClientRecordsCopyBlocks, request(CLIENT_A));
    expect(next).not.toHaveBeenCalled();
    expect(body.clinicalDeidentified).toContain(A_TEXT);
    expect(body.intakeNarrative).toContain(A_TEXT);
    expect(JSON.stringify(body)).not.toContain(B_TEXT);
    expect(JSON.stringify(body)).not.toContain(CACHED_TEXT);
    expect(h.summary.mock.calls[0][0].clinicalSource.attribution).toMatchObject({ clientId: CLIENT_A, clientIndex: 0, identityReady: true, multiClient: false });
    expect(h.readObject).not.toHaveBeenCalled();
  });

  it('allows automatic generation from a verified single-client fresh summary', async () => {
    linkedIds = [CLIENT_A];
    submission.intake_data.clients = [submission.intake_data.clients[0]];
    submission.intake_data.responses.clients = [submission.intake_data.responses.clients[0]];
    const { res, next, body } = await run(generateClientIntakeNote, request(CLIENT_A));
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(body.draft).toMatchObject({ id: 900, serviceCode: '90791', status: 'diagnosis_pending' });
    expect(h.gemini).toHaveBeenCalledOnce();
    expect(h.gemini.mock.calls[0][0].prompt).toContain(A_TEXT);
    expect(h.gemini.mock.calls[0][0].prompt).not.toContain(CACHED_TEXT);
    expect(h.createDraft).toHaveBeenCalledWith(expect.objectContaining({ clientId: CLIENT_A, intakeSubmissionId: 10, status: 'diagnosis_pending' }));
    expect(h.createDraft.mock.calls[0][0].scrubbedInputEnc).toContain(A_TEXT);
    expect(h.readObject).not.toHaveBeenCalled();
  });

  it.each([
    ['missing original payload', () => { submission.intake_data = null; }],
    ['malformed original payload', () => { submission.intake_data = '{not valid JSON'; }],
    ['missing original form link', () => { link = null; }],
    ['unavailable client associations', () => { associationFailure = true; }],
    ['ambiguous client association order', () => { linkedIds = [CLIENT_B, CLIENT_B]; }],
    ['unattributed shared family clinical answers', () => { submission.intake_data.responses.submission.presenting_problem = 'Unattributed family clinical concern.'; }]
  ])('marks %s for review and blocks automatic generation before cached/model/draft use', async (_label, arrange) => {
    arrange();
    const copied = await run(getClientRecordsCopyBlocks);
    expect(copied.next).not.toHaveBeenCalled();
    expect(copied.body).toMatchObject({ sourceReviewRequired: true, clinicalDeidentified: '' });
    expect(copied.body.sourceNotice).toBeTruthy();
    expect(copied.body.intakeNarrative).toBe(copied.body.sourceNotice);
    expect(JSON.stringify(copied.body)).not.toContain(CACHED_TEXT);
    expect(JSON.stringify(copied.body)).not.toContain(A_TEXT);
    expect(JSON.stringify(copied.body)).not.toContain(B_TEXT);
    expect(h.answers).not.toHaveBeenCalled();

    const generated = await run(generateClientIntakeNote);
    expect(generated.next).not.toHaveBeenCalled();
    expect(generated.res.status).toHaveBeenCalledWith(409);
    expect(generated.body.error).toMatchObject({ code: 'ENROLLMENT_SOURCE_REVIEW_REQUIRED' });
    expect(h.readObject).not.toHaveBeenCalled();
    expect(h.gemini).not.toHaveBeenCalled();
    expect(h.createDraft).not.toHaveBeenCalled();
  });

  it('does not trust an enrollment-linked cached document when the original submission is missing', async () => {
    submission = null;
    const resolved = await resolveIntakeSummaryText({ clientId: CLIENT_B });
    expect(resolved).toMatchObject({ intakeData: null, sourceReviewRequired: true, sourceAttribution: { identityReady: false } });
    expect(resolved.summaryText).toBe(resolved.sourceNotice);
    expect(resolved.summaryText).not.toContain(CACHED_TEXT);
    const copied = await run(getClientRecordsCopyBlocks);
    expect(copied.next).not.toHaveBeenCalled();
    expect(copied.body).toMatchObject({ sourceReviewRequired: true, clinicalDeidentified: '' });
    const generated = await run(generateClientIntakeNote);
    expect(generated.next).not.toHaveBeenCalled();
    expect(generated.res.status).toHaveBeenCalledWith(409);
    expect(generated.body.error.code).toBe('ENROLLMENT_SOURCE_REVIEW_REQUIRED');
    expect(h.summary).not.toHaveBeenCalled();
    expect(h.answers).not.toHaveBeenCalled();
    expect(h.readObject).not.toHaveBeenCalled();
    expect(h.gemini).not.toHaveBeenCalled();
    expect(h.createDraft).not.toHaveBeenCalled();
  });

  it('fails closed with the existing crypto-unavailable 503 contract instead of using cached text', async () => {
    const unavailable = Object.assign(new Error('Encrypted intake data is temporarily unavailable'), { status: 503 });
    h.decrypt.mockImplementation(() => { throw unavailable; });
    for (const handler of [getClientRecordsCopyBlocks, generateClientIntakeNote]) {
      const result = await run(handler);
      expect(result.next).toHaveBeenCalledWith(unavailable);
      expect(result.res.json).not.toHaveBeenCalled();
    }
    expect(h.summary).not.toHaveBeenCalled();
    expect(h.answers).not.toHaveBeenCalled();
    expect(h.readObject).not.toHaveBeenCalled();
    expect(h.gemini).not.toHaveBeenCalled();
    expect(h.createDraft).not.toHaveBeenCalled();
  });

  it('preserves explicit clinician-supplied source without silently substituting unavailable enrollment data', async () => {
    submission.intake_data = null;
    link = null;
    const supplied = 'Synthetic clinician-entered appointment evidence, supplied explicitly for review.';
    const { res, next } = await run(generateClientIntakeNote, request(CLIENT_B, { summaryText: supplied }));
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(201);
    expect(h.gemini).toHaveBeenCalledOnce();
    expect(h.gemini.mock.calls[0][0].prompt).toContain(supplied);
    expect(h.gemini.mock.calls[0][0].prompt).not.toContain(CACHED_TEXT);
    expect(h.createDraft).toHaveBeenCalledWith(expect.objectContaining({ clientId: CLIENT_B, scrubbedInputEnc: supplied, intakeSubmissionId: null }));
    expect(h.execute.mock.calls.some(([sql]) => sql.includes('FROM intake_submissions') || sql.includes('FROM client_phi_documents'))).toBe(false);
    expect(h.summary).not.toHaveBeenCalled();
    expect(h.answers).not.toHaveBeenCalled();
    expect(h.readObject).not.toHaveBeenCalled();
  });
});
