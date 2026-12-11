import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  execute: vi.fn(),
  access: vi.fn(),
  requireBillingStaff: vi.fn(),
  readClientInsurance: vi.fn(),
  readObject: vi.fn()
}));

vi.mock('../../config/database.js', () => ({ default: { execute: mocks.execute }, onTableWrite: vi.fn() }));
vi.mock('../../services/clientRecordAccess.service.js', () => ({
  resolveClientRecordAccess: mocks.access,
  providerHasAssignedClientAccess: vi.fn(),
  providerHasDirectClientAssignment: vi.fn(async () => true)
}));
vi.mock('../../services/familyLedger/policy.js', () => ({ requireBillingStaff: mocks.requireBillingStaff }));
vi.mock('../../services/clientInsurance.service.js', () => ({
  readClientInsurance: mocks.readClientInsurance,
  upsertClientInsurance: vi.fn()
}));
vi.mock('../../services/storage.service.js', () => ({
  default: { readObject: mocks.readObject, getGCSBucket: vi.fn(async () => null) }
}));
vi.mock('../../services/intakeResponsesEncryption.service.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    decryptIntakeSubmissionRows: vi.fn(),
    isIntakeResponsesEncryptionConfigured: () => true
  };
});
vi.mock('../../services/clinicalResponsesTemplate.service.js', () => ({
  canEditClinicalResponsesRole: () => true,
  isClinicalLikeClientType: () => false,
  loadAgencyClinicalFieldDefs: vi.fn(async () => []),
  mergeClinicalSectionsWithTemplate: ({ sections }) => sections
}));

import { getClientClinicalResponses, getClientInsuranceCard } from '../client.controller.js';

const mockRes = () => ({
  status: vi.fn().mockReturnThis(),
  json: vi.fn(),
  setHeader: vi.fn(),
  send: vi.fn()
});

const SAMPLE_INTAKE_DATA = JSON.stringify({
  responses: {
    submission: {
      clinicalResponses: {
        presenting_problem: 'Anxiety and school transition support.'
      },
      insuranceInfo: {
        noPrimaryCardAvailable: false,
        primary: {
          insurerName: 'Acme Health',
          subscriberName: 'Jordan Example',
          memberId: 'MEM-998877',
          groupNumber: 'GRP-4422'
        },
        primary_front_url: 'gs://bucket/cards/front.jpg',
        primary_back_url: 'gs://bucket/cards/back.jpg'
      }
    }
  }
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.access.mockResolvedValue({
    ok: true,
    client: { id: 2304, agency_id: 450, client_type: 'clinical' }
  });
  mocks.requireBillingStaff.mockResolvedValue(true);
  mocks.readClientInsurance.mockResolvedValue({
    profileId: 12,
    primary_front_url: 'gs://bucket/cards/front.jpg'
  });
  mocks.readObject.mockResolvedValue({
    buffer: Buffer.from('fake-jpeg'),
    contentType: 'image/jpeg'
  });
  mocks.execute.mockImplementation(async (sql, params) => {
    if (sql.includes('SELECT first_name,last_name FROM users WHERE id=?')) {
      const uid = Number(params?.[0]);
      if (uid === 501) return [[{ first_name: 'Michael', last_name: 'Mendez' }]];
      return [[{ first_name: 'Alex', last_name: 'Clinician' }]];
    }
    if (sql.includes('SELECT DISTINCT s.id')) {
      return [[{ id: 10, intake_link_id: null, intake_data: SAMPLE_INTAKE_DATA, submitted_at: '2026-12-10T10:00:00Z', status: 'submitted' }]];
    }
    if (sql.includes('SELECT agency_id FROM clients WHERE id = ?')) {
      return [[{ agency_id: 450 }]];
    }
    return [[]];
  });
});

describe('clinical responses vs insurance-card reviewer boundary', () => {
  it('allows an assigned clinician to read clinical answers while keeping private insurance fields and card URLs restricted', async () => {
    const res = mockRes();
    const next = vi.fn();
    await getClientClinicalResponses(
      { params: { id: '2304' }, query: {}, user: { id: 701, role: 'provider' } },
      res,
      next
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledTimes(1);
    const body = res.json.mock.calls[0][0];
    const allFields = body.sections.flatMap((s) => s.fields || []);
    expect(allFields.find((f) => f.key === 'presenting_problem')?.value).toBe('Anxiety and school transition support.');
    expect(body.sections.find((s) => s.title === 'Insurance Information')).toBeUndefined();
    expect(allFields.some((f) => String(f.key).startsWith('insurance__'))).toBe(false);
  });

  it('keeps GET /api/clients/:id/insurance-card restricted to 403 for an assigned clinician who is not a designated reviewer', async () => {
    const res = mockRes();
    const next = vi.fn();
    await getClientInsuranceCard(
      { params: { id: '2304' }, query: { slot: 'primary_front' }, user: { id: 701, role: 'provider' } },
      res,
      next
    );

    expect(res.status).toHaveBeenCalledWith(403);
    expect(mocks.readObject).not.toHaveBeenCalled();
  });

  it('omits private insurance details when a designated reviewer lacks billing access for that practice', async () => {
    mocks.requireBillingStaff.mockRejectedValueOnce(Object.assign(new Error('Billing access required'), { status: 403 }));
    const res = mockRes();
    const next = vi.fn();
    await getClientClinicalResponses(
      { params: { id: '2304' }, query: {}, user: { id: 501, role: 'admin' } },
      res,
      next
    );
    expect(next).not.toHaveBeenCalled();
    const body = res.json.mock.calls[0][0];
    const allFields = body.sections.flatMap((s) => s.fields || []);
    expect(allFields.find((f) => f.key === 'presenting_problem')?.value).toBe('Anxiety and school transition support.');
    expect(body.sections.find((s) => s.title === 'Insurance Information')).toBeUndefined();
  });

  it('allows a designated insurance-card reviewer with practice billing access to view insurance details and open the card', async () => {
    const resResponses = mockRes();
    await getClientClinicalResponses(
      { params: { id: '2304' }, query: {}, user: { id: 501, role: 'admin' } },
      resResponses,
      vi.fn()
    );
    const body = resResponses.json.mock.calls[0][0];
    const insuranceSection = body.sections.find((s) => s.title === 'Insurance Information');
    expect(insuranceSection).toBeDefined();
    expect(insuranceSection.fields.find((f) => f.key === 'insurance__primary_memberId')?.value).toBe('MEM-998877');
    expect(mocks.requireBillingStaff).toHaveBeenCalledWith({ id: 501, role: 'admin' }, 450);

    const resCard = mockRes();
    const nextCard = vi.fn();
    await getClientInsuranceCard(
      { params: { id: '2304' }, query: { slot: 'primary_front' }, user: { id: 501, role: 'admin' } },
      resCard,
      nextCard
    );
    expect(nextCard).not.toHaveBeenCalled();
    expect(resCard.status).not.toHaveBeenCalledWith(403);
    expect(mocks.requireBillingStaff).toHaveBeenCalledWith({ id: 501, role: 'admin' }, 450);
  });

  it('keeps unassigned clinicians denied on clinical responses', async () => {
    mocks.access.mockResolvedValueOnce({ ok: false, status: 403, message: 'Access denied' });
    const res = mockRes();
    await getClientClinicalResponses(
      { params: { id: '2304' }, query: {}, user: { id: 701, role: 'provider' } },
      res,
      vi.fn()
    );
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
