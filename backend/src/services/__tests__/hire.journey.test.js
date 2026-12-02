import { describe, it, expect, vi, beforeEach } from 'vitest';
const mocks = vi.hoisted(() => ({ execute: vi.fn(), getConnection: vi.fn(), assertGuides: vi.fn(), assertSupervision: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: mocks, onTableWrite: vi.fn() }));
vi.mock('../companyDocumentLearning.service.js', () => ({ assertOnboardingGuideTraining: mocks.assertGuides }));
vi.mock('../supervisionAgreement.service.js',()=>({assertOnboardingSupervisionAgreements:mocks.assertSupervision}));
vi.mock('../portalTraining.service.js', () => ({ portalModuleForms: vi.fn(async () => ({ fields: [] })) }));
import { taskPhase, taskProgress, creditedActivitySeconds, recordOnboardingActivity, completeOnboarding, requireOnboardingSubmitted } from '../hireJourney.service.js';

const db = { execute: mocks.execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
beforeEach(() => { vi.clearAllMocks(); mocks.assertGuides.mockReset().mockResolvedValue(undefined); mocks.assertSupervision.mockReset().mockResolvedValue(undefined); mocks.getConnection.mockResolvedValue(db); });
describe('process separation', () => {
  it('keeps the legacy employee profile module out of pre-hire', () => expect(taskPhase({ task_type: 'training', title: 'Complete New Employee Onboarding & Profile Setup', metadata: { portalPhase: 'pre_hire' } }, 'PREHIRE_OPEN')).toBe('onboarding'));
  it('keeps contracts in prehire after promotion', () => expect(taskPhase({ metadata: '{"contractGeneration":true}' }, 'ONBOARDING')).toBe('pre_hire'));
  it('uses explicit package provenance before user status', () => expect(taskPhase({ metadata: { portalPhase: 'onboarding' } }, 'PREHIRE_REVIEW')).toBe('onboarding'));
  it('does not require optional tasks to close the process', () => expect(taskProgress([{ isRequired: true, status: 'completed' }, { isRequired: false, status: 'pending' }]).allDone).toBe(true));
  it('blocks missing required work', () => expect(taskProgress([{ isRequired: true, status: 'pending' }]).allDone).toBe(false));
  it('blocks activation before onboarding submission', async () => {
    mocks.execute.mockResolvedValue([[]]);
    await expect(requireOnboardingSubmitted(1)).rejects.toThrow('submit their completed onboarding');
  });
});
describe('server activity', () => {
  const base = { lastSeen: '2026-09-11T00:00:00Z', now: '2026-09-11T00:00:15Z', sameSession: true, previousActive: true, active: true };
  it('credits only observed active intervals', () => expect(creditedActivitySeconds(base)).toBe(15));
  it.each([{ active: false }, { previousActive: false }, { sameSession: false }, { now: '2026-09-11T00:03:00Z' }])('ignores idle, tab changes, and long gaps: %j', (change) => expect(creditedActivitySeconds({ ...base, ...change })).toBe(0));
  it('caps one heartbeat interval', () => expect(creditedActivitySeconds({ ...base, now: '2026-09-11T00:00:40Z' })).toBe(30));
  it('rejects forged client duration fields and invalid heartbeats', async () => {
    await expect(recordOnboardingActivity(1, { durationSeconds: 3600 })).rejects.toThrow('Invalid activity');
    expect(mocks.getConnection).not.toHaveBeenCalled();
  });
  it('never credits prehire', async () => {
    mocks.execute.mockResolvedValue([[{ status: 'PREHIRE_OPEN' }]]);
    expect(await recordOnboardingActivity(1, { sessionId: 'abcdefghijklmnop', sequence: 1, active: true })).toEqual({ tracking: false });
    expect(db.commit).not.toHaveBeenCalled();
  });
  it('ignores retried heartbeat sequences', async () => {
    mocks.execute.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT status')) return [[{ status: 'ONBOARDING' }]];
      if (sql.includes('server_now')) return [[{ activity_session: 'abcdefghijklmnop', activity_sequence: 5 }]];
      return [{}];
    });
    expect(await recordOnboardingActivity(1, { sessionId: 'abcdefghijklmnop', sequence: 5, active: true })).toEqual({ tracking: true, creditedSeconds: 0 });
    expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO hire_onboarding_time'))).toBe(false);
  });
});
describe('payroll submission', () => {
  function completionDb({ completed = false, failClaim = false, pending = false, guideRequired = false, intern = false } = {}) {
    if (guideRequired) mocks.assertGuides.mockRejectedValue(new Error('Complete required guide reading and quizzes'));
    mocks.execute.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT status')) return [[{ status: 'ONBOARDING', role: 'provider', title: intern ? 'Intern' : 'Provider', credential: intern ? 'BA' : 'LPC' }]];
      if (sql.startsWith('SELECT * FROM users')) return [[{ id: 1, status: 'ONBOARDING', role: 'provider' }]];
      if (sql.startsWith('SELECT id, name, slug FROM agencies')) return [[{ id: 8, slug: guideRequired ? 'itsco' : 'unrelated-company' }]];
      if (sql.startsWith('SELECT u.*')) return [[{ id: 1, role: 'provider', status: 'ONBOARDING' }]];
      if (sql.startsWith('SELECT expected_school_work')) return [[{ expected_school_work: false }]];
      if (sql.startsWith('SELECT id, document_key, status FROM company_document_learning')) return [[]];
      if (sql.includes('SELECT * FROM hire_journeys')) return [[{ agency_id: 8, onboarding_completed_at: completed ? new Date() : null }]];
      if (sql.includes('FROM tasks WHERE')) return [[{ id: 2, task_type: 'document', metadata: { portalPhase: 'onboarding' }, is_required: 1, status: pending ? 'pending' : 'completed' }]];
      if (sql.startsWith('SELECT * FROM hire_onboarding_time')) return [[{ seconds: 1800, work_date: '2026-09-11', payroll_claim_id: null }]];
      if (sql.startsWith('SELECT work_date')) return [[]];
      if (sql.includes('INSERT INTO payroll_time_claims')) { if (failClaim) throw new Error('payroll unavailable'); return [{ insertId: 42 }]; }
      return [{}];
    });
  }
  it('creates a payroll claim with the existing totalMinutes contract', async () => {
    completionDb(); await completeOnboarding(1);
    const call = mocks.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO payroll_time_claims'));
    expect(JSON.parse(call[1][4])).toMatchObject({ totalMinutes: 30, actualSeconds: 1800, source: 'onboarding_portal' });
    expect(db.commit).toHaveBeenCalledTimes(1);
  });
  it('retains intern onboarding time without creating paid claims', async () => {
    completionDb({ intern: true }); await completeOnboarding(1);
    expect(db.commit).toHaveBeenCalledTimes(1);
    expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO payroll_time_claims'))).toBe(false);
    expect(mocks.execute.mock.calls.some(([sql]) => /^(DELETE FROM|UPDATE) hire_onboarding_time/.test(sql))).toBe(false);
  });
  it('blocks final onboarding submission before required guide quizzes are complete', async () => {
    completionDb({ guideRequired: true }); await expect(completeOnboarding(1)).rejects.toThrow('required guide reading and quizzes');
    expect(db.rollback).toHaveBeenCalled(); expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO payroll_time_claims'))).toBe(false);
  });
  it('does not create duplicate claims after submission', async () => {
    completionDb({ completed: true }); await completeOnboarding(1);
    expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO payroll_time_claims'))).toBe(false);
  });
  it('rolls back completion when payroll persistence fails', async () => {
    completionDb({ failClaim: true }); await expect(completeOnboarding(1)).rejects.toThrow('payroll unavailable');
    expect(db.rollback).toHaveBeenCalled(); expect(db.commit).not.toHaveBeenCalled();
    expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('SET onboarding_completed_at'))).toBe(false);
  });
  it('does not submit incomplete required documents', async () => {
    completionDb({ pending: true }); await expect(completeOnboarding(1)).rejects.toThrow('required onboarding');
    expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO payroll_time_claims'))).toBe(false);
  });
});

// Employee submission is not final staff activation.
it('submits employee work using the own-signature gate rather than waiting for the supervisor',async()=>{
 mocks.execute.mockImplementation(async sql=>sql.startsWith('SELECT status')?[[{status:'ONBOARDING',role:'intern'}]]:
  sql.includes('SELECT * FROM hire_journeys')?[[{agency_id:2}]]:
  sql.includes('FROM tasks WHERE')?[[{id:1,task_type:'document',is_required:1,status:'completed',metadata:{portalPhase:'onboarding'}}]]:
  sql.startsWith('SELECT * FROM users')?[[{id:8,status:'ONBOARDING'}]]:[[]]);
 await completeOnboarding(8);
 expect(mocks.assertSupervision).toHaveBeenCalledWith(8,2,db,{employeeSubmission:true});
 expect(mocks.execute.mock.calls.some(([sql])=>sql.includes('SET onboarding_completed_at'))).toBe(true);
});
it('never submits when the employee has not signed their required agreement',async()=>{
 mocks.execute.mockImplementation(async sql=>sql.startsWith('SELECT status')?[[{status:'ONBOARDING'}]]:sql.includes('SELECT * FROM hire_journeys')?[[{agency_id:2}]]:[[]]);
 mocks.assertSupervision.mockRejectedValueOnce(Object.assign(new Error('Sign your current supervision agreement'),{status:409}));
 await expect(completeOnboarding(8)).rejects.toMatchObject({status:409});expect(db.rollback).toHaveBeenCalled();
 expect(mocks.execute.mock.calls.some(([sql])=>sql.includes('SET onboarding_completed_at'))).toBe(false);
});
it('rechecks both current signatures at activation even after employee submission',async()=>{
 mocks.execute.mockImplementation(async sql=>sql.includes('SELECT * FROM hire_journeys')?[[{agency_id:2,onboarding_completed_at:'2026-12-01'}]]:[[]]);
 mocks.assertSupervision.mockRejectedValueOnce(Object.assign(new Error('Awaiting the required supervision signatures'),{status:409}));
 await expect(requireOnboardingSubmitted(8)).rejects.toMatchObject({status:409});
 expect(mocks.assertSupervision).toHaveBeenCalledWith(8,2);
 mocks.assertSupervision.mockResolvedValueOnce();await expect(requireOnboardingSubmitted(8)).resolves.toMatchObject({ agencyId: 2 });
});
