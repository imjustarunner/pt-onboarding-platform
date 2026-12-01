import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ execute: vi.fn(), person: {}, defaults: [], overrides: [], assignments: [], enrollments: [] }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: vi.fn(async () => m.person) } }));
vi.mock('../../models/AgencyBusinessType.model.js', () => ({ default: {
  listForAgency: async () => [{ businessType: 'mental_health', isEnabled: true }, { businessType: 'tutoring', isEnabled: true }],
  normalizeType: value => value
} }));
vi.mock('../../models/AgencyPracticeCategoryDefault.model.js', async importOriginal => ({
  ...await importOriginal(), default: { listForAgency: async () => m.defaults }
}));
vi.mock('../../models/UserAgencyPracticeCategory.model.js', async importOriginal => ({
  ...await importOriginal(), default: { listForUserAgency: async () => m.overrides }
}));
vi.mock('../../models/StaffServiceAssignment.model.js', () => ({ default: { listServiceIdsForUser: async () => m.assignments } }));
vi.mock('../../models/TenantService.model.js', () => ({ default: { listForAgency: async () => [
  { id: 11, businessType: 'mental_health', serviceCode: '90837', isStaffBookable: true, isActive: true },
  { id: 12, businessType: 'tutoring', serviceCode: 'TUTORING', isStaffBookable: true, isActive: true }
] } }));
vi.mock('../../models/BookingPackage.model.js', () => ({ default: { listEntitlementsForClient: async () => [] } }));
vi.mock('../billingPolicy.service.js', () => ({ resolvePolicyRuleForServiceCode: async () => null, isServiceCodeEnabledForAgency: async () => true }));
vi.mock('../agencySchedulingCatalog.service.js', () => ({ resolveAgencySchedulingCatalog: async input => input }));

import { resolveBookingOptions } from '../appointment.service.js';
import { getSchedulingBookingMetadata, validateSchedulingSelection } from '../schedulingTaxonomy.service.js';
import { getPracticeCategoriesForUserAgency } from '../practiceCategories.service.js';
import { readStaffCareEligibility } from '../staffCareEligibility.service.js';
import { deriveCredentialTierForProvider, deriveCredentialTierFromText, isClinicalIntern, classifyPayAndHcbsCategories, determineLicenseStatus, isClinicalOrBillingSupervisorCredentialText } from '../../utils/credentialNormalization.js';
import { isStudentIntern } from '../../utils/studentIntern.js';
import { clientPayerServiceEligibility } from '../clientPayerServiceEligibility.service.js';
import { listBillingRuleProviders } from '../billingRules.service.js';

const internIdentities = [
  { role: 'intern' }, { role: 'intern_plus' },
  { role: 'intern', agency_role: 'provider' }, { role: 'provider', agency_role: 'intern' },
  { role: 'provider', credential: 'BA, Intern' },
  { role: 'provider', title: 'Clinical Intern' },
  { role: 'provider', employment_type: 'intern' },
  { role: 'provider', employment_type: 'internship' },
  { role: 'provider', employment_type: 'practicum' }
];

beforeEach(() => {
  vi.clearAllMocks();
  m.person = { id: 8, role: 'intern', credential: 'BA', status: 'ACTIVE_EMPLOYEE',
    is_active: 1, is_archived: 0, sees_clients: 1, membership_active: 1 };
  m.defaults = [{ category: 'mental_health', audienceKey: 'providers', isEnabled: true }];
  m.overrides = []; m.assignments = []; m.enrollments = [];
  m.execute.mockImplementation(async sql => {
    if (sql.includes('FROM users u')) return [[m.person]];
    if (sql.includes('FROM provider_public_service_enrollments')) return [m.enrollments];
    if (sql.includes('FROM agency_public_service_types')) return [[{ service_type: 'counseling' }, { service_type: 'tutoring' }]];
    if (sql.includes('FROM clients c WHERE')) return [[{ id: 3, agency_id: 2, client_type: 'school' }]];
    if (sql.includes('FROM client_service_enrollments')) return [[{ id: 9, service_kind: 'counseling', provider_user_id: 8, is_active: 1, service_status: 'active' }]];
    if (sql.includes('FROM appointment_types')) return [[{ code: 'SESSION' }]];
    if (sql.includes('FROM credential_service_code_eligibility') || sql.includes('FROM scheduling_service_codes')) return [[{ code: '90837', label: 'Psychotherapy' }, { code: 'H0004', label: 'Counseling' }]];
    if (/FROM appointment_subtypes|FROM billing_credential_code_rules|FROM provider_service_code_grants/.test(sql)) return [[]];
    throw new Error(`Unexpected synthetic query: ${sql}`);
  });
});

describe('intern qualifications flow through actual scheduling services', () => {
  it.each(internIdentities)('offers the same clinical category and codes as an unlicensed master: %j', async identity => {
    Object.assign(m.person, identity);
    const internOptions = await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true });
    const internCodes = await getSchedulingBookingMetadata({ agencyId: 2, providerId: 8 });
    expect(internOptions.services.map(row => row.serviceCode)).toEqual(['90837']);
    expect(internOptions.clientBookingIssue).toBeNull();
    expect(internCodes.credentialTier).toBe('intern_plus');
    expect(internCodes.eligibleServiceCodes.map(row => row.code)).toContain('90837');
    const choices = await clientPayerServiceEligibility({ agencyId: 2, clientId: 3, providerUserId: 8,
      codes: ['90791', '90834', '90837', 'H0004', 'H2014'] }, {
      insurance: async () => null, rules: async () => ({}), credentialRules: async () => new Map(),
      grants: async () => [], serviceScope: async () => null
    });
    expect(choices.serviceCodes).toEqual(['90791', '90834', '90837', 'H0004', 'H2014']);
    expect((await listBillingRuleProviders(2))[0].tier).toBe('intern_plus');
    await expect(validateSchedulingSelection({ agencyId: 2, providerId: 8, clientIds: [3], appointmentTypeCode: 'SESSION', serviceCode: '90837' }))
      .resolves.toMatchObject({ serviceCode: '90837' });
    m.person = { ...m.person, ...{ role: 'provider', agency_role: 'provider', credential: 'MA, Unlicensed Masters', title: '', employment_type: '' } };
    expect((await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true })).services).toEqual(internOptions.services);
    expect((await getSchedulingBookingMetadata({ agencyId: 2, providerId: 8 })).eligibleServiceCodes).toEqual(internCodes.eligibleServiceCodes);
  });

  it.each(['provider', 'providers', 'all_clinical'])('includes interns in the %s audience without manual grants', async audienceKey => {
    m.defaults[0].audienceKey = audienceKey;
    expect(await getPracticeCategoriesForUserAgency(2, 8)).toMatchObject({ categories: ['mental_health'], sources: { mental_health: 'default' } });
  });
  it('does not give interns provider+ or supervisor defaults', async () => {
    m.defaults[0].audienceKey = 'provider_plus';
    expect((await getPracticeCategoriesForUserAgency(2, 8)).categories).toEqual([]);
    m.defaults[0].audienceKey = 'supervisors';
    expect((await getPracticeCategoriesForUserAgency(2, 8)).categories).toEqual([]);
  });
  it('honors explicit category revocations', async () => {
    m.overrides = [{ category: 'mental_health', effect: 'revoke' }];
    expect((await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true })).services).toEqual([]);
  });
  it('fetches intern evidence in both the individual and assignment-list eligibility reads', async () => {
    await readStaffCareEligibility(8, 2);
    await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true });
    const queries = m.execute.mock.calls.map(([sql]) => sql);
    const individual = queries.find(sql => sql.startsWith('SELECT u.role,u.credential'));
    const roster = queries.find(sql => sql.startsWith('SELECT u.id,u.role,u.status'));
    for (const query of [individual, roster]) {
      expect(query).toContain('u.title');
      expect(query).toContain('u.employment_type');
      expect(query).toContain('ua.agency_role');
    }
  });
  it('honors service opt-outs and inactive enrollment', async () => {
    m.person.public_details_json = { serviceOfferingsByAgency: { 2: [] } };
    expect((await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true })).services).toEqual([]);
    delete m.person.public_details_json;
    m.enrollments = [{ user_id: 8, service_type: 'counseling', is_active: 0 }];
    expect((await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true })).services).toEqual([]);
  });
  it.each([{ agency_role: 'support' }, { sees_clients: 0 }, { membership_active: 0 }, { is_archived: 1 }])('keeps care access checks for an intern: %j', async change => {
    Object.assign(m.person, change);
    expect((await resolveBookingOptions({ agencyId: 2, providerId: 8, clientId: 3, sessionOnly: true })).services).toEqual([]);
    await expect(validateSchedulingSelection({ agencyId: 2, providerId: 8, appointmentTypeCode: 'SESSION', serviceCode: '90837' })).rejects.toHaveProperty('status', 403);
  });
  it('keeps bachelor facilitators restricted from psychotherapy', async () => {
    Object.assign(m.person, { role: 'facilitator', title: 'Facilitator' });
    expect((await readStaffCareEligibility(8, 2)).credentialTier).toBe('bachelors');
    expect((await getSchedulingBookingMetadata({ agencyId: 2, providerId: 8 })).eligibleServiceCodes.map(row => row.code)).not.toContain('90837');
    await expect(validateSchedulingSelection({ agencyId: 2, providerId: 8, appointmentTypeCode: 'SESSION', serviceCode: '90837' })).rejects.toHaveProperty('status', 403);
  });
});

describe('shared intern identity', () => {
  it.each(internIdentities)('keeps degree and compensation separate from clinical intern eligibility: %j', identity => {
    const person = { credential: 'BA', ...identity };
    expect(isClinicalIntern(person)).toBe(true);
    expect(isStudentIntern(person)).toBe(true);
    expect(deriveCredentialTierForProvider(person)).toBe('intern_plus');
    expect(classifyPayAndHcbsCategories(person)).toMatchObject({ payCategory: 1, hcbsCategory: 2 });
    expect(determineLicenseStatus(person).status).toBe('prelicensed');
    expect(isClinicalOrBillingSupervisorCredentialText(person.credential)).toBe(false);
  });
  it.each(['Intern supervisor', 'Internship coordinator', 'Practicum director', 'Intern mentor', 'Facilitator'])('does not infer intern status from %s', title => {
    expect(isClinicalIntern({ role: 'provider', credential: 'BA', title })).toBe(false);
    expect(deriveCredentialTierForProvider({ role: 'provider', credential: 'BA', title })).toBe('bachelors');
    expect(determineLicenseStatus({ role: 'provider', credential: 'BA', title }).status).toBe('unlicensed');
  });
  it('recognizes the legacy intern_plus role before a bachelor degree', () => {
    expect(deriveCredentialTierFromText({ userRole: 'intern_plus', providerCredentialText: 'BA' })).toBe('intern_plus');
  });
});
