import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  execute: vi.fn(), agency: vi.fn(), tasks: vi.fn(), extras: vi.fn(), workflow: vi.fn(), background: vi.fn()
}));
vi.mock('../../config/database.js', () => ({ default: { execute: fake.execute } }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: fake.agency } }));
vi.mock('../hireJourney.service.js', () => ({ parseMetadata: value => value || {}, journeyTasks: fake.tasks }));
vi.mock('../hirePortalExtras.service.js', () => ({ loadPortalPrehireExtras: fake.extras }));
vi.mock('../hirePortalWorkflow.service.js', () => ({ buildPortalWorkflow: fake.workflow }));
vi.mock('../backgroundCheckAuthorization.service.js', () => ({ getBackgroundCheckAuthorizationSummary: fake.background }));

import { getCandidateHireStage, prehireSetupAvailable } from '../hiringCandidateStage.service.js';

const prehireProgress = { completed: 6, total: 7, percent: 86 };
const onboardingProgress = { completed: 3, total: 5, percent: 60 };
const invitations = { prehire: { status: 'sent', sentAt: '2026-12-01T16:00:00Z' }, onboarding: { status: null } };

beforeEach(() => {
  vi.clearAllMocks();
  fake.agency.mockResolvedValue({ id: 8 });
  fake.tasks.mockResolvedValue([{ id: 1, phase: 'pre_hire' }, { id: 2, phase: 'onboarding' }]);
  fake.extras.mockResolvedValue({});
  fake.background.mockResolvedValue({ signed: true });
  fake.workflow.mockResolvedValue({ progress: { pre_hire: prehireProgress, onboarding: onboardingProgress } });
  fake.execute.mockImplementation(async sql => {
    if (sql.includes('contract_generations')) return [[{ status: 'completed', token_values_json: { START_DATE: '2026-12-07', MIN_HOURS: '20', MIN_DAYS: '4', ASSIGNED_OFFICE_NAME: 'North Office' } }]];
    if (sql.includes('supervisor_assignments')) return [[{ first_name: 'QA', last_name: 'Supervisor' }]];
    if (sql.includes('hire_journeys')) return [[{ prehireCompletedAt: '2026-12-02T16:00:00Z' }]];
    return [[]];
  });
});

it('shows an invitation-backed pre-hire stage even if the application record still says hired', async () => {
  const stage = await getCandidateHireStage({ id: 7, status: 'PENDING_SETUP' }, 8, { stage: 'hired' }, invitations);
  expect(stage).toMatchObject({ label: 'Pre-hire invitation sent', phase: 'pre_hire', progress: prehireProgress, canPrepareOffer: false });
  expect(stage.offer).toMatchObject({ startDate: '2026-12-07', hoursPerWeek: '20', daysPerWeek: '4', office: 'North Office', supervisor: 'QA Supervisor', agreementStatus: 'completed' });
  expect(stage.offer).not.toHaveProperty('token_values_json');
});

it('uses candidate-facing onboarding requirements and retains the pre-hire milestone', async () => {
  const stage = await getCandidateHireStage({ id: 7, status: 'ONBOARDING' }, 8, { stage: 'hired' }, invitations);
  expect(stage).toMatchObject({ label: 'Onboarding in progress', phase: 'onboarding', progress: onboardingProgress, prehireCompletedAt: '2026-12-02T16:00:00Z' });
  expect(fake.workflow).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 8, progressOnly: true, prehireTasks: [{ id: 1, phase: 'pre_hire' }] }));
});

it('allows initial offer preparation and blocks a second offer when a link is already sent, in review or open', () => {
  const unsent = { prehire: { status: 'failed', sentAt: null } };
  expect(prehireSetupAvailable('PROSPECTIVE', unsent)).toBe(true);
  expect(prehireSetupAvailable('PENDING_SETUP', unsent)).toBe(true);
  expect(prehireSetupAvailable('PENDING_SETUP', { prehire: { status: 'flagged' } })).toBe(false);
  expect(prehireSetupAvailable('PENDING_SETUP', invitations)).toBe(false);
  expect(prehireSetupAvailable('PREHIRE_OPEN', unsent)).toBe(false);
  expect(prehireSetupAvailable('PREHIRE_REVIEW', unsent)).toBe(false);
});
