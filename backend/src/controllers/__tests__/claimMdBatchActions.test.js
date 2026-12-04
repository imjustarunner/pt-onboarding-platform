import { beforeEach, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ execute: vi.fn(), access: vi.fn(), prepare: vi.fn(), submit: vi.fn(), connection: vi.fn() }));
vi.mock('../../config/clinicalDatabase.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../services/clinicalEligibility.service.js', () => ({ default: { ensureAgencyAccess: m.access } }));
vi.mock('../claimMdWorkflow.controller.js', () => ({ prepareClaimReview: m.prepare }));
vi.mock('../medicalBilling.controller.js', () => ({ submitClaimToClaimMd: m.submit }));
vi.mock('../../services/claimMdConnection.service.js', () => ({ claimMdConnectionMeta: m.connection }));

import { submitReadyClaimSet } from '../bulkClaimSubmit.controller.js';
import { createBulkClaimModifiers, appendClaimModifier } from '../bulkClaimModifiers.controller.js';

const initial = { id: 1, agency_id: 7, claim_lifecycle: 'ready', claim_status: 'PENDING', billing_revision: 4 };
const submitted = { ...initial, id: 2, claimmd_claim_id: 'fixture-transmission' };
const retry = { ...initial, id: 3, metadata_json: { resubmission: { kind: 'original_retry' } } };
const response = () => {
  const res = { status: vi.fn(() => res), json: vi.fn() };
  return res;
};
const req = body => ({ user: { id: 800009 }, body: { agencyId: 7, ...body } });
beforeEach(() => {
  vi.resetAllMocks();
  m.connection.mockResolvedValue({ configured:true,mode:'test' });
  m.prepare.mockImplementation(async (_, id) => ({ claim: { ...initial, id }, readiness: { ready: true }, reviewHash: 'hash' }));
  m.submit.mockImplementation(async (_, res) => res.json({ accepted: true }));
});

it('requires a nonempty exact selection and never falls back to the tenant queue', async () => {
  const res = response(), next = vi.fn();
  await submitReadyClaimSet(req({ approved: true, accountMode: 'test', claimIds: [] }), res, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ status: 400 }));
  expect(m.execute).not.toHaveBeenCalled();
  expect(m.submit).not.toHaveBeenCalled();
});

it('processes only selected current originals and retains reasons for held and foreign claims', async () => {
  const res = response(), next = vi.fn();
  m.execute.mockResolvedValue([[initial, submitted, retry]]);
  await submitReadyClaimSet(req({ approved: true, accountMode: 'test', claimIds: [1, 2, 3, 99] }), res, next);
  expect(m.execute.mock.calls[0][1]).toEqual([7, 1, 2, 3, 99]);
  expect(m.submit).toHaveBeenCalledOnce();
  expect(m.submit.mock.calls[0][0]).toMatchObject({ params: { claimId: '1' }, body: { accountMode: 'test', approved: true } });
  expect(res.json).toHaveBeenCalledWith({
    submitted: [{ claimId: 1, practice: false, accepted: true }],
    held: [2, 3, 99].map(claimId => ({ claimId, message: expect.any(String) }))
  });
  expect(next).not.toHaveBeenCalled();
});

it('includes an unsent draft if the signed-note and final billing checks pass', async () => {
  const draft = { ...initial, claim_lifecycle:'draft' };
  m.execute.mockResolvedValue([[draft]]);
  m.prepare.mockResolvedValue({ claim:draft, readiness:{ready:true}, reviewHash:'hash' });
  const res=response();
  await submitReadyClaimSet(req({approved:true,accountMode:'test',claimIds:[1]}),res,vi.fn());
  expect(m.submit).toHaveBeenCalledOnce();
  expect(res.json).toHaveBeenCalledWith({submitted:[{claimId:1,practice:false,accepted:true}],held:[]});
});

it('reports a clearinghouse rejection as held and proceeds to an independent valid claim', async () => {
  const rows = [initial,{ ...initial,id:5 }];
  m.execute.mockResolvedValue([rows]);
  m.submit.mockImplementationOnce(async (_, res) => res.json({ accepted: false, message: 'Clearinghouse returned a validation error.' }));
  const res = response();
  await submitReadyClaimSet(req({ approved: true, accountMode: 'test', claimIds: [1, 5] }), res, vi.fn());
  expect(res.json).toHaveBeenCalledWith({ submitted: [{ claimId: 5, practice: false, accepted: true }],
    held: [{ claimId: 1, message: 'Clearinghouse returned a validation error.' }] });
});

function modifierFixture(claim = initial) {
  const db = { execute: vi.fn().mockImplementation(async sql => {
    if (sql.includes('FROM clinical_claims WHERE')) return [[claim]];
    if (sql.includes('FROM clinical_claim_lines')) return [[
      { id: 10, line_number: 1, procedure_code: '90837', charge_cents: 15000, modifiers_json: '["95"]' },
      { id: 11, line_number: 2, procedure_code: '99051', charge_cents: 1000, modifiers_json: [] }
    ]];
    return [{ affectedRows: 1 }];
  }), beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
  const record = vi.fn(), getOverrides=vi.fn().mockResolvedValue([]);
  const handler = createBulkClaimModifiers({ pool: { getConnection: async () => db }, authorize:m.access,
    assertUnsent:vi.fn(), family:async () => ({ current: { id: 1 } }), getOverrides, record, prepare:m.prepare });
  return { handler, db, record, getOverrides };
}

const modifierRequest = (changes = {}) => req({ mode: 'manual', modifier: 'gt', attested: true, reason: 'Reviewed plan billing rules.',
  claims: [{ claimId: 1, revision: 4, lineNumbers: [1] }], ...changes });

it('appends a manual modifier to only the selected line and records original and updated values', async () => {
  const { handler, db, record } = modifierFixture();
  const res = response();
  await handler(modifierRequest(), res, vi.fn());
  const updates = db.execute.mock.calls.filter(([sql]) => sql.startsWith('UPDATE clinical_claim_lines'));
  expect(updates).toEqual([[expect.any(String), ['["95","GT"]', 10, 1]]]);
  expect(record.mock.calls[0][0]).toMatchObject({ claimId: 1, agencyId: 7, actorUserId: 800009, eventType: 'correction',
    payload: { before: { lines: [expect.objectContaining({ id: 10, modifiers_json: '["95"]' })] },
      after: { lines: [expect.objectContaining({ id: 10, modifiers: ['95','GT'] })] } } });
  expect(db.commit).toHaveBeenCalledOnce();
  expect(res.json).toHaveBeenCalledWith({ updated: [{ claimId:1,changedLines:1 }], held: [] });
  expect(m.submit).not.toHaveBeenCalled();
});

it('requires both dated Colorado Medicaid oversight and an eligible recorded clinician for the U9 preset', async () => {
  const { handler, db } = modifierFixture();
  const res=response();
  m.prepare.mockResolvedValueOnce({ contentReviewPolicy: { coloradoMedicaidOversightU9: true }, supervision: { serviceProvider: { profileLicenseStatus:'licensed' } } });
  await handler(modifierRequest({mode:'colorado_medicaid_u9'}), res, vi.fn());
  expect(res.json.mock.calls[0][0].held[0].message).toContain('Colorado Medicaid');
  expect(db.rollback).toHaveBeenCalledOnce();
  m.prepare.mockResolvedValueOnce({ contentReviewPolicy: { coloradoMedicaidOversightU9: true }, supervision: { serviceProvider: { profileLicenseStatus:'prelicensed' } } });
  await handler(modifierRequest({mode:'colorado_medicaid_u9'}), res, vi.fn());
  expect(db.execute.mock.calls).toContainEqual([expect.stringContaining('UPDATE clinical_claim_lines'), ['["95","U9"]', 10, 1]]);
});

it('blocks stale revisions and configured overrides, and preserves other modifier slots', async () => {
  const { handler, db, getOverrides } = modifierFixture();
  const res=response();
  await handler(modifierRequest({ claims: [{ claimId: 1, revision: 3, lineNumbers: [1] }] }), res, vi.fn());
  getOverrides.mockResolvedValueOnce([{ field: 'modifiers', serviceCode:'90837' }]);
  await handler(modifierRequest(), res, vi.fn());
  expect(db.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
  expect(db.rollback).toHaveBeenCalledTimes(2);
  expect(appendClaimModifier({modifiers_json:['u9','95']},'U9')).toEqual(['u9','95']);
  expect(()=>appendClaimModifier({modifiers_json:['95','GT','59','25']},'U9')).toThrow('four modifiers');
});
