import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPsc17Fields } from '../../data/validatedClinicalScreens.en.js';
import { summarizePsc17 } from '../../../../frontend/src/utils/psc17Summary.js';

const h = vi.hoisted(() => ({ execute: vi.fn(), access: vi.fn(), templates: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: h.execute } }));
vi.mock('../../models/Client.model.js', () => ({ default: {} }));
vi.mock('../../models/User.model.js', () => ({ default: {} }));
vi.mock('../../services/clientRecordAccess.service.js', () => ({ resolveClientRecordAccess: h.access }));
vi.mock('../../services/intakeResponsesEncryption.service.js', () => ({
  isIntakeResponsesEncryptionConfigured: () => true, decryptIntakeSubmissionRows: rows => rows
}));
vi.mock('../../models/AgencyIntakeFieldTemplate.model.js', () => ({ default: { listByAgency: h.templates } }));
// Execute the real clinical-responses handler, source-definition hydration and
// client-scoped projection. Its unrelated write workflows remain inert.
for (const module of [
  '../../services/clientTerminationWorkflow.service.js', '../../utils/supervisorSchoolAccess.js',
  '../../services/clientCareReadAccess.service.js', '../../services/clientSchedulingGuard.service.js',
  '../../services/clientClosureReview.service.js', '../../services/clientChartIdentity.service.js',
  '../../services/clientServiceCatalog.service.js', '../../services/clientServiceContext.service.js',
  '../../services/parentContactCounts.service.js', '../../services/faxExtraction.service.js',
  '../../services/faxIntake.service.js', '../../services/clientInsurance.service.js',
  '../../services/clientAccountSupportAccess.service.js', '../../models/GuardianInsuranceProfile.model.js',
  '../../services/familyBillingPolicy.service.js', '../../models/ClientStatusHistory.model.js',
  '../../models/ClientNotes.model.js', '../../models/ClientGuardian.model.js',
  '../../models/ClientGuardianIntakeProfile.model.js', '../../models/ClientSchoolStaffRoiAccess.model.js',
  '../../models/Agency.model.js', '../../models/OrganizationAffiliation.model.js', '../../models/AgencySchool.model.js',
  '../../services/storage.service.js', '../../services/documentEncryption.service.js',
  '../../services/providerSlots.service.js', '../../services/d11Compliance.service.js',
  '../../services/clientNotifications.service.js', '../../services/clientOnboardingTask.service.js',
  '../../services/auditEvent.service.js', '../../services/clientAccessLog.service.js',
   '../../models/Notification.model.js',
  '../../services/notificationDispatcher.service.js', '../../services/clientAlerts.service.js',
  '../../utils/clientStatusCatalog.js', '../../services/clientRecordsStatus.service.js',
  '../../services/demographicsImport.service.js', '../../utils/intakeGrade.util.js',
   '../../services/companyEventRegistrationSwitch.service.js',
   '../../models/IntakeSubmission.model.js',
  '../../services/fallContinuation.service.js', '../../services/clientSchoolYear.service.js',
  '../../services/clientTerminationSchoolYear.service.js', '../../services/clientTerminationDetails.service.js',
  '../../services/enrollmentFollowup.service.js', '../../services/enrollmentFollowupReply.service.js',
  '../../services/clientNameDuplicate.service.js', '../../services/devFill.service.js',
  '../../services/clientRenewal.service.js', '../../services/noteAidClientLifecycle.service.js'
]) vi.doMock(module, () => ({ default: {} }));

const { getClientClinicalResponses } = await import('../client.controller.js');

const allAnswers = (value = '0') => Object.fromEntries(buildPsc17Fields().map(field => [field.key, value]));
let req, res, next, submission, linkedIds, link;
const payload = () => res.json.mock.calls.at(-1)?.[0];
const psc = () => payload()?.sections.find(section => section.title === 'PSC-17 Behavioral Assessment');
const run = async () => {
  await getClientClinicalResponses(req, res, next);
  expect(next).not.toHaveBeenCalled();
  return psc();
};

beforeEach(() => {
  vi.clearAllMocks();
  req = { params: { id: '101' }, query: {}, user: { id: 7, role: 'admin' } };
  res = { status: vi.fn().mockReturnThis(), json: vi.fn() }; next = vi.fn();
  h.access.mockImplementation(async ({ clientId }) => ({ ok: true, client: { id: clientId, agency_id: 1, client_type: 'clinical' } }));
  h.templates.mockResolvedValue([]);
  linkedIds = [101];
  submission = { id: 10, client_id: 101, intake_link_id: 5, submitted_at: '2026-12-01T00:00:00Z', status: 'submitted',
    intake_data: { responses: { clients: [allAnswers()] } } };
  link = { scope_type: 'school', form_type: 'intake', intake_fields: JSON.stringify(buildPsc17Fields()), intake_steps: '[]' };
  h.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT DISTINCT s.id') && sql.includes('FROM intake_submissions s')) return [[submission]];
    if (sql.includes('SELECT client_id FROM intake_submission_clients')) return [linkedIds.map(client_id => ({ client_id }))];
    if (sql.includes('FROM intake_links WHERE id = ?')) return [[link]];
    if (sql.includes('FROM intake_links') && sql.includes('organization_id = ?')) return [[]];
    throw new Error(`Unexpected clinical response query: ${sql}`);
  });
});

describe('PSC-17 source projection through the real clinical response handler', () => {
  it('preserves source labels and option meanings without exposing unrelated option metadata', async () => {
    link.intake_fields = JSON.stringify(buildPsc17Fields().map(field => ({ ...field,
      options: field.options.map(option => ({ ...option, internalMarker: 'not-for-client-chart' })) })));
    const section = await run();
    expect(section.fields).toHaveLength(17);
    expect(section.fields.map(field => field.key)).toEqual(buildPsc17Fields().map(field => field.key));
    expect(section.fields[0]).toMatchObject({ label: 'Fidgety, unable to sit still', value: '0',
      options: [{ value: '0', label: 'Never' }, { value: '1', label: 'Sometimes' }, { value: '2', label: 'Often' }] });
    expect(JSON.stringify(section)).not.toContain('internalMarker');
    expect(summarizePsc17(section)).toMatchObject({ complete: true, total: 0 });
  });

  it('retains explicit legacy 1/2/3 meaning even when an office form hydrates canonical defaults', async () => {
    const fields = buildPsc17Fields().map(field => ({ ...field, options: [
      { value: '1', label: 'Never' }, { value: '2', label: 'Sometimes' }, { value: '3', label: 'Often' }
    ] }));
    link = { scope_type: 'agency', form_type: 'intake', intake_fields: '[]', intake_steps: JSON.stringify([{ type: 'clinical_questions', fields }]) };
    submission.intake_data.responses.clients = [allAnswers('1')];
    expect(summarizePsc17(await run())).toMatchObject({ scoreable: true, total: 0 });
  });

  it('withholds bare numeric interpretation when the original source definitions are absent', async () => {
    link.intake_fields = '[]';
    const section = await run();
    expect(section.fields.every(field => !field.options)).toBe(true);
    expect(summarizePsc17(section)).toMatchObject({ scoreable: false, total: null, statusLabel: 'Needs review' });
  });

  it('never fills client A’s missing answers from client B’s complete instrument, preserving A’s valid zero', async () => {
    linkedIds = [101, 102];
    submission.intake_data = { responses: { clients: [{ psc_1: '0' }, allAnswers('2')] } };
    const section = await run();
    expect(section.fields).toHaveLength(1);
    expect(section.fields[0]).toMatchObject({ key: 'psc_1', value: '0' });
    expect(summarizePsc17(section)).toMatchObject({ total: null, scored: 1, statusLabel: 'Incomplete' });
  });

  it('reads client B from the complete legacy ordered association contract', async () => {
    linkedIds = [101, 102]; req.params.id = '102';
    submission.intake_data.responses.clients = [{ psc_1: '0' }, allAnswers('2')];
    const section = await run();
    expect(section.fields.every(field => field.value === '2')).toBe(true);
    expect(summarizePsc17(section)).toMatchObject({ total: 34, scored: 17 });
  });

  it('prefers explicit child identity over reversed association order', async () => {
    linkedIds = [101, 102];
    submission.intake_data.responses.clients = [{ clientId: 102, ...allAnswers('2') }, { clientId: 101, psc_1: '0' }];
    const section = await run();
    expect(section.fields).toHaveLength(1);
    expect(section.fields[0]).toMatchObject({ key: 'psc_1', value: '0' });
  });

  it('uses the explicitly identified enrollment roster when answer bags have no IDs', async () => {
    linkedIds = [101, 102];
    submission.intake_data = { clients: [{ clientId: 102 }, { clientId: 101 }],
      responses: { clients: [allAnswers('2'), { psc_1: '0' }] } };
    const section = await run();
    expect(section.fields).toHaveLength(1);
    expect(section.fields[0].value).toBe('0');
  });

  it.each(['missing mapping', 'duplicate association', 'conflicting explicit identity'])('withholds client answers when association is ambiguous: %s', async shape => {
    linkedIds = shape === 'missing mapping' ? [] : shape === 'duplicate association' ? [101, 101] : [101, 102];
    submission.intake_data.responses.clients = shape === 'conflicting explicit identity'
      ? [{ clientId: 101, client_id: 102, ...allAnswers('2') }, { psc_1: '0' }]
      : [allAnswers('2'), { psc_1: '0' }];
    const section = await run();
    expect(section).toMatchObject({ fields: [], sourceReviewRequired: true });
    expect(section.sourceNotice).toContain('original enrollment and client association');
    expect(summarizePsc17(section)).toMatchObject({ total: null, scored: 0, statusLabel: 'Needs review' });
  });

  it('withholds answers when an explicit enrollment roster is incomplete', async () => {
    linkedIds = [101, 102];
    submission.intake_data = { clients: [{ clientId: 101 }], responses: { clients: [allAnswers('2'), { psc_1: '0' }] } };
    expect(await run()).toMatchObject({ fields: [], sourceReviewRequired: true });
  });

  it('withholds multi-child shared answers from the PSC summary and generic clinical sections', async () => {
    linkedIds = [101, 102];
    link.intake_fields = JSON.stringify(buildPsc17Fields().map(field => ({ ...field, category: 'clinical', scope: 'clinical' })));
    submission.intake_data = { responses: { clients: [{ psc_1: '0' }, {}],
      submission: { ...allAnswers('2'), clinicalResponses: allAnswers('2') } } };
    const section = await run();
    expect(section.fields).toHaveLength(1);
    expect(section.sourceReviewRequired).toBe(true);
    expect(summarizePsc17(section)).toMatchObject({ total: null, scored: 1, statusLabel: 'Needs review' });
    const elsewhere = payload().sections.filter(item => item !== section).flatMap(item => item.fields).filter(field => /^psc/i.test(field.key));
    expect(elsewhere).toEqual([]);
  });

  it('keeps a complete child-specific instrument usable while disclosing that ambiguous shared answers were withheld', async () => {
    linkedIds = [101, 102];
    submission.intake_data = { responses: { clients: [allAnswers(), allAnswers('2')], submission: allAnswers('2') } };
    const section = await run();
    expect(section.sourceReviewRequired).toBe(false);
    expect(section.sourceNotice).toContain('could not be linked unambiguously');
    const summary = summarizePsc17(section);
    expect(summary).toMatchObject({ scoreable: true, total: 0 });
    expect(summary.interpretation).toContain('could not be linked unambiguously');
  });

  it.each(['single child', 'primary-only flat'])('uses a shared legacy bag only when the one-client association is unambiguous: %s', async shape => {
    if (shape === 'single child') submission.intake_data = { responses: { clients: [{}], submission: allAnswers() } };
    else { linkedIds = []; submission.intake_data = { ...allAnswers() }; }
    expect(summarizePsc17(await run())).toMatchObject({ total: 0, scoreable: true });
  });

  it('does not use single-child shared data when an explicit child identity contradicts the association', async () => {
    submission.intake_data = { responses: { clients: [{ clientId: 102 }], submission: allAnswers('2') } };
    expect(await run()).toMatchObject({ fields: [], sourceReviewRequired: true });
  });

  it('retains an explicit blank child response instead of resurrecting a legacy shared value', async () => {
    submission.intake_data = { responses: { clients: [{ psc_1: '' }], submission: allAnswers('2') } };
    const section = await run();
    expect(section.fields[0].value).toBe('');
    expect(summarizePsc17(section)).toMatchObject({ total: null, scored: 16, statusLabel: 'Incomplete' });
  });

  it.each(['direct/nested', 'child/shared', 'alias'])('requires review for conflicting same-item answers: %s', async shape => {
    const child = allAnswers();
    if (shape === 'direct/nested') child.clinicalResponses = { psc_1: '2' };
    if (shape === 'alias') child.PSC01 = '2';
    submission.intake_data = { responses: { clients: [child], submission: shape === 'child/shared' ? { psc_1: '2' } : {} } };
    const section = await run();
    expect(section).toMatchObject({ sourceReviewRequired: true, conflictingItems: [1] });
    expect(section.sourceNotice).toContain('Conflicting enrollment answers');
    expect(summarizePsc17(section)).toMatchObject({ total: null, scoreable: false, statusLabel: 'Needs review' });
  });

  it.each([[0], [], false, { value: '0' }])('does not score malformed stored values after JSON/display normalization: %j', async value => {
    submission.intake_data.responses.clients[0].psc_1 = value;
    const section = await run();
    expect(section.fields[0].responseMalformed).toBe(true);
    expect(summarizePsc17(section)).toMatchObject({ total: null, scored: 16, statusLabel: 'Needs review' });
  });

  it('keeps source definitions usable when a database driver returns JSON arrays directly', async () => {
    link.intake_fields = buildPsc17Fields();
    expect(summarizePsc17(await run())).toMatchObject({ total: 0, scoreable: true });
  });

  it('preserves the existing server authorization boundary before reading enrollment evidence', async () => {
    h.access.mockResolvedValue({ ok: false, status: 403, message: 'Access denied' });
    await getClientClinicalResponses(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(h.execute).not.toHaveBeenCalled();
  });
});
