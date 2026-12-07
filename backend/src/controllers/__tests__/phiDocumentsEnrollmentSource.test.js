import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  execute: vi.fn(), client: vi.fn(), document: vi.fn(), link: vi.fn(),
  read: vi.fn(), decryptDocument: vi.fn(), decryptSubmission: vi.fn(), audit: vi.fn(), summary: vi.fn()
}));

vi.mock('../../config/database.js', () => ({ default: { execute: h.execute }, onTableWrite: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: vi.fn() } }));
vi.mock('../../models/Client.model.js', () => ({ default: { findById: h.client } }));
vi.mock('../../models/ClientPhiDocument.model.js', () => ({ default: { findById: h.document } }));
vi.mock('../../models/IntakeLink.model.js', () => ({ default: { findById: h.link } }));
vi.mock('../../models/User.model.js', () => ({ default: { getAgencies: vi.fn(), findById: vi.fn() } }));
vi.mock('../../models/PhiDocumentAuditLog.model.js', () => ({ default: { create: h.audit } }));
vi.mock('../../services/storage.service.js', () => ({ default: { readObject: h.read, sanitizeFilename: name => name } }));
vi.mock('../../services/documentEncryption.service.js', () => ({ default: { decryptPhiDocumentBuffer: h.decryptDocument } }));
vi.mock('../../services/intakeResponsesEncryption.service.js', () => ({ decryptIntakeSubmissionRows: h.decryptSubmission }));
vi.mock('../../services/clientRecordAccess.service.js', () => ({
  providerHasDirectClientAssignment: vi.fn(), userHasClientScopeMembership: vi.fn()
}));
vi.mock('../../services/clientCareReadAccess.service.js', () => ({ canReadClientCareContext: vi.fn() }));
vi.mock('../../utils/supervisorSchoolAccess.js', () => ({ supervisorCanAccessClient: vi.fn() }));
vi.mock('../../services/schoolChartAttachment.service.js', () => ({ handleSchoolChartAttachment: vi.fn() }));
vi.mock('../../services/h0002DocumentAccess.service.js', () => ({ hasScreeningDocumentRead: vi.fn() }));
vi.mock('../../services/medicalArchiveUpload.service.js', () => ({ withMedicalArchiveUpload: vi.fn() }));
vi.mock('../../services/safetyPlans/access.js', () => ({ clientAccess: vi.fn() }));
vi.mock('../../middleware/clientDocumentUpload.middleware.js', () => ({ receiveClientDocument: vi.fn() }));
vi.mock('../../services/clientChartArtifacts.service.js', () => ({
  assembleClientChartArtifacts: vi.fn(), renderChartArtifactView: vi.fn()
}));
// Exercise the real controller and source selector. The renderer boundary uses
// that real selector with the controller-supplied context; separate public
// summary consumer tests cover actual presentation and screening interpretation.
vi.mock('../publicIntake.controller.js', () => ({ buildClinicalSummaryText: h.summary }));

import { listClientIntakeResponses, viewPhiDocument } from '../phiDocuments.controller.js';
import { enrollmentClinicalSource } from '../../utils/enrollmentClinicalSource.js';

const CLIENT_A = 101, CLIENT_B = 102;
const A_TEXT = 'Synthetic sibling A concern only.';
const B_TEXT = 'Synthetic selected child B concern only.';
const CACHED_TEXT = 'STALE SIBLING SUMMARY SENTINEL: cached answers belong to A.';
const copy = value => JSON.parse(JSON.stringify(value));
const fields = [{
  key: 'main_reason_and_concerns', label: 'Current concerns', scope: 'client', category: 'clinical', type: 'text'
}];
const link = {
  id: 5, scope_type: 'school', form_type: 'intake',
  intake_fields: fields, intake_steps: [{ type: 'questions', fields }]
};
const request = (clientId = CLIENT_B) => ({
  params: { clientId: String(clientId), docId: '41' }, query: {}, headers: {},
  user: { id: 7, role: 'super_admin' }, ip: '192.0.2.7'
});
const response = () => ({ status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn(), send: vi.fn() });

let submission, linkedIds, docs;
beforeEach(() => {
  vi.resetAllMocks();
  linkedIds = [CLIENT_A, CLIENT_B];
  submission = {
    id: 10, client_id: CLIENT_A, intake_link_id: 5, status: 'submitted',
    intake_data: {
      clients: [{ initials: 'SA' }, { initials: 'SB' }],
      responses: { clients: [
        { main_reason_and_concerns: A_TEXT },
        { main_reason_and_concerns: B_TEXT }
      ] }
    }
  };
  docs = [];
  h.client.mockImplementation(async id => ({ id: Number(id), agency_id: 1 }));
  h.link.mockResolvedValue(copy(link));
  h.document.mockResolvedValue({
    id: 41, client_id: CLIENT_B, intake_submission_id: 10,
    document_type: 'clinical_summary', document_title: 'Clinical Intake Summary',
    mime_type: 'text/plain; charset=utf-8', is_encrypted: 1,
    storage_path: 'synthetic/encrypted-stale-summary', original_name: 'synthetic-summary.txt'
  });
  h.read.mockResolvedValue(Buffer.from('Synthetic encrypted bytes'));
  h.decryptDocument.mockResolvedValue(Buffer.from(CACHED_TEXT));
  h.decryptSubmission.mockImplementation(rows => rows);
  h.audit.mockResolvedValue(1);
  h.summary.mockImplementation(({ intakeData, sourceContext, clientIndex, link: form }) => {
    const source = enrollmentClinicalSource(intakeData, { clientIndex, ...sourceContext }, form.intake_fields);
    return source.sourceReviewRequired ? source.sourceNotice : `Clinical Enrollment Summary\n${JSON.stringify(source.mergedBag)}`;
  });
  h.execute.mockImplementation(async sql => {
    if (sql.includes('INSERT INTO phi_access_logs')) return [{ insertId: 1 }];
    if (sql.includes('FROM intake_submissions')) return [[copy(submission)]];
    if (sql.includes('SELECT client_id FROM intake_submission_clients')) return [linkedIds.map(client_id => ({ client_id }))];
    if (sql.includes('FROM client_phi_documents')) return [copy(docs)];
    throw new Error(`Unexpected query in enrollment document test: ${sql}`);
  });
});

describe('real PHI document enrollment summary consumers', () => {
  it('rebuilds an encrypted text/plain cached summary for the selected child before returning it', async () => {
    const res = response(), next = vi.fn();
    await viewPhiDocument(request(), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(h.read).toHaveBeenCalledWith('synthetic/encrypted-stale-summary');
    expect(h.decryptDocument).toHaveBeenCalledOnce();
    expect(h.decryptSubmission).toHaveBeenCalledOnce();
    expect(h.link).toHaveBeenCalledWith(5);
    expect(h.summary).toHaveBeenCalledOnce();
    expect(h.summary.mock.calls[0][0].sourceContext).toEqual({
      targetClientId: CLIENT_B, primaryClientId: CLIENT_A, clientIdsForSubmission: [CLIENT_A, CLIENT_B]
    });
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/html; charset=utf-8');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(res.send).toHaveBeenCalledOnce();
    const rendered = res.send.mock.calls[0][0];
    expect(typeof rendered).toBe('string');
    expect(rendered).toContain('Clinical Enrollment Summary');
    expect(rendered).toContain(B_TEXT);
    expect(rendered).not.toContain(A_TEXT);
    expect(rendered).not.toContain(CACHED_TEXT);
  });

  it('keeps a verified single-client primary-only submission usable when there are no join rows', async () => {
    linkedIds = [];
    submission.intake_data.clients = [submission.intake_data.clients[0]];
    submission.intake_data.responses.clients = [submission.intake_data.responses.clients[0]];
    const res = response(), next = vi.fn();
    await listClientIntakeResponses(request(CLIENT_A), res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledOnce();
    const { submissions } = res.json.mock.calls[0][0];
    expect(submissions).toHaveLength(1);
    expect(submissions[0].submissionId).toBe(10);
    const summary = submissions[0].derivedDocuments.clinicalSummaryText;
    expect(summary).toContain(A_TEXT);
    expect(summary).not.toContain(B_TEXT);
    expect(summary).not.toContain('Review the original enrollment');
    expect(summary).not.toContain('unavailable');
    expect(h.summary).toHaveBeenCalledOnce();
    expect(h.summary.mock.calls[0][0].sourceContext).toEqual({
      targetClientId: CLIENT_A, primaryClientId: CLIENT_A, clientIdsForSubmission: []
    });
    const submissionQueries = h.execute.mock.calls.filter(([sql]) => sql.includes('FROM intake_submissions'));
    expect(submissionQueries).toHaveLength(1);
    expect(submissionQueries[0][0]).toMatch(/SELECT\s+s\.id,\s+s\.client_id,/);
    expect(submissionQueries[0][1]).toEqual([CLIENT_A, CLIENT_A]);
    expect(h.execute.mock.calls.find(([sql]) => sql.includes('SELECT client_id FROM intake_submission_clients'))[1]).toEqual([10]);
    expect(h.read).not.toHaveBeenCalled();
    expect(h.decryptDocument).not.toHaveBeenCalled();
  });
});
