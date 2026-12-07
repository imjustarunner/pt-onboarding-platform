import { beforeEach, describe, expect, it, vi } from 'vitest';
import { enrollmentClinicalSource } from '../../utils/enrollmentClinicalSource.js';
import { buildPsc17Fields } from '../../data/validatedClinicalScreens.en.js';
const mocks = vi.hoisted(() => ({ create: vi.fn(), call: vi.fn() }));
vi.mock('../../models/ClientNotes.model.js', () => ({ default: { create: mocks.create } }));
vi.mock('../sessionAiPrivacy.service.js', () => ({ callPrivateSessionText: mocks.call }));
import { persistIntakeClinicianSummaries } from '../intakeClinicianSummary.service.js';
const fields = [...buildPsc17Fields(), { key: 'main_reason_and_concerns', label: 'Current concerns', type: 'text', scope: 'client', category: 'clinical' }];
const answers = (value, concern) => ({ ...Object.fromEntries(buildPsc17Fields().map(field => [field.key, value])), main_reason_and_concerns: concern });
const link = { scope_type: 'school', form_type: 'intake', intake_fields: fields, intake_steps: [{ type: 'questions', fields }] };
const data = () => ({ clients: [{ clientId: 101, firstName: 'Synthetic A' }, { clientId: 102, firstName: 'Synthetic B' }],
  responses: { clients: [answers('0', 'Concern only for client A.'), answers('2', 'Concern only for client B.')], submission: { serviceSubject: 'dependent' } } });
const context = (id = 101) => ({ targetClientId: id, primaryClientId: 101, clientIdsForSubmission: [101, 102] });
beforeEach(() => { vi.clearAllMocks(); mocks.create.mockResolvedValue({ id: 1 }); mocks.call.mockImplementation(async ({ prompt }) => ({ text: prompt.includes('Concern only for client A.') ? 'BRIEFING_A' : 'BRIEFING_B' })); });

describe('shared enrollment clinical source ownership', () => {
  it('keeps explicit child B distinct from A and preserves recorded zero values', () => {
    const source = enrollmentClinicalSource(data(), context(102), fields);
    expect(source.mergedBag.main_reason_and_concerns).toBe('Concern only for client B.');
    expect(JSON.stringify(source.scopedData)).not.toContain('Concern only for client A.');
    expect(source.sourceReviewRequired).toBe(false);
    expect(enrollmentClinicalSource(data(), context(), fields).mergedBag.psc_1).toBe('0');
  });
  it('retains explicitly target-bound shared answers in a multi-client enrollment', () => {
    const input = data(); input.responses.clients[0] = {};
    input.responses.submission = { clientId: 101, clinicalResponses: answers('0', 'EXPLICIT_A_ONLY') };
    const a = enrollmentClinicalSource(input, context(), fields), b = enrollmentClinicalSource(input, context(102), fields);
    expect(a.sourceReviewRequired).toBe(false); expect(a.mergedBag.main_reason_and_concerns).toBe('EXPLICIT_A_ONLY');
    expect(JSON.stringify(b.scopedData)).not.toContain('EXPLICIT_A_ONLY');
  });
  it('does not attribute unscoped family answers to either child', () => {
    const input = data(); input.responses.submission = { medical_history: 'FAMILY_UNATTRIBUTED', ...answers('2', 'UNKNOWN_OWNER') };
    for (const id of [101, 102]) {
      const source = enrollmentClinicalSource(input, context(id), fields);
      expect(source.sourceReviewRequired).toBe(true);
      expect(JSON.stringify(source.scopedData)).not.toContain('FAMILY_UNATTRIBUTED');
      expect(JSON.stringify(source.scopedData)).not.toContain('UNKNOWN_OWNER');
    }
  });
  it('does not confuse shared insurance and consent with attributable clinical history', () => {
    const input = data(); input.responses.submission = { primary_health_insurance: 'Shared policy', hipaa_safety_ack: true };
    expect(enrollmentClinicalSource(input, context(), fields).sourceReviewRequired).toBe(false);
  });
  it('withholds a default first-child view when a multi-client association is missing', () => {
    const input = data(); input.clients = [{}, {}];
    const source = enrollmentClinicalSource(input, { targetClientId: 102, primaryClientId: 101, clientIndex: 0 }, fields);
    expect(source.attribution.identityReady).toBe(false); expect(source.sourceReviewRequired).toBe(true);
    expect(JSON.stringify(source.scopedData)).not.toMatch(/Concern only for client A.|Concern only for client B./);
  });
  it('preserves the validated finalization index without treating arbitrary stored-reader index0 as authority', () => {
    const input = data(); input.clients = [{}, {}];
    const source = enrollmentClinicalSource(input, { targetClientId: 102, clientIndex: 1, trustedClientIndex: true }, fields);
    expect(source.mergedBag.main_reason_and_concerns).toBe('Concern only for client B.');
    expect(source.sourceReviewRequired).toBe(false);
  });
  it('keeps a genuine single-client legacy shared enrollment usable', () => {
    const source = enrollmentClinicalSource({ submission: answers('0', 'SINGLE_ONLY') }, { targetClientId: 101, primaryClientId: 101 }, fields);
    expect(source.sourceReviewRequired).toBe(false); expect(source.mergedBag.main_reason_and_concerns).toBe('SINGLE_ONLY');
  });
});

describe('real clinician briefing consumer', () => {
  it('builds and writes separate child-specific briefings with mocked model calls', async () => {
    const results = await persistIntakeClinicianSummaries({ link, submission: { id: 10, client_id: 101, intake_data: data() }, clientIds: [101, 102], clientIdsOrdered: [101, 102] });
    expect(mocks.call).toHaveBeenCalledTimes(2);
    const [a, b] = mocks.call.mock.calls.map(([input]) => input.prompt);
    expect(a).toContain('Concern only for client A.'); expect(a).not.toContain('Concern only for client B.');
    expect(b).toContain('Concern only for client B.'); expect(b).not.toContain('Concern only for client A.');
    expect(mocks.create.mock.calls.map(([row]) => [row.client_id, row.message])).toEqual([
      [101, expect.stringContaining('BRIEFING_A')], [102, expect.stringContaining('BRIEFING_B')]
    ]);
    expect(results.map(row => row.status)).toEqual(['generated', 'generated']);
  });
  it('preserves correctly identified children even when the provided association order differs', async () => {
    const input = data(); input.responses.clients.reverse(); input.clients.reverse();
    await persistIntakeClinicianSummaries({ link, submission: { id: 10, client_id: 101, intake_data: input }, clientIds: [101, 102], clientIdsOrdered: [101, 102] });
    expect(mocks.call.mock.calls[0][0].prompt).toContain('Concern only for client A.');
    expect(mocks.call.mock.calls[0][0].prompt).not.toContain('Concern only for client B.');
  });
  it('does not make model calls or copy clinical findings when family evidence is ambiguous', async () => {
    const input = data(); input.responses.submission = { clinicalResponses: { medical_history: 'UNKNOWN_OWNER_SENTINEL' } };
    const result = await persistIntakeClinicianSummaries({ link, submission: { id: 10, client_id: 101, intake_data: input }, clientIds: [101, 102], clientIdsOrdered: [101, 102] });
    expect(mocks.call).not.toHaveBeenCalled(); expect(result.every(row => row.status === 'needs_review')).toBe(true);
    expect(JSON.stringify(mocks.create.mock.calls)).not.toMatch(/UNKNOWN_OWNER_SENTINEL|Concern only for client A.|Concern only for client B./);
  });
  it('does not assume the unordered list of note destinations is an enrollment roster', async () => {
    const input = data(); input.clients = [{ firstName: 'A' }, { firstName: 'B' }];
    await persistIntakeClinicianSummaries({ link, submission: { id: 10, client_id: 101, intake_data: input }, clientIds: [102, 101] });
    expect(mocks.call).not.toHaveBeenCalled();
  });
  it('preserves original single-client briefing generation', async () => {
    await persistIntakeClinicianSummaries({ link, submission: { id: 10, client_id: 101, intake_data: { submission: answers('0', 'Concern only for client A.') } }, clientIds: [101] });
    expect(mocks.call).toHaveBeenCalledTimes(1); expect(mocks.create.mock.calls[0][0].client_id).toBe(101);
  });
});
