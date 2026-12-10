import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.mock('../companyDocumentLearning.service.js',()=>({onboardingGuideSteps:vi.fn(async()=>[])}));
const mocks = vi.hoisted(() => ({ execute: vi.fn(), getConnection: vi.fn(), findUser: vi.fn(), journeyTasks: vi.fn(), getJourney: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: mocks, onTableWrite:vi.fn() }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: mocks.findUser } }));
vi.mock('../hireJourney.service.js', async importOriginal => ({ ...await importOriginal(), journeyTasks: mocks.journeyTasks, getJourney: mocks.getJourney }));
import { composeWorkflow, sanitizeWorkflow, validatePreemployment, summarizeSteps, onboardingPasswordReady } from '../../utils/hirePortalWorkflow.js';
import { onboardingContactForAgency, uniquePortalTasks, portalPacket, buildPortalWorkflow, savePortalStep, requiredSubmissionKeys, assertPortalStepCompletion, assertOnboardingPasswordReady } from '../hirePortalWorkflow.service.js';
vi.mock('../../config/database.js', () => ({ default: mocks, onTableWrite:vi.fn() }));
vi.mock('../hiringCommunication.service.js',()=>({hiringCommunicationContext:vi.fn(async()=>({channel:'email',available:false}))}));
vi.mock('../hireUserSetup.service.js',()=>({getHireUserSetup:vi.fn(async(user)=>({clinical:['provider','intern'].includes(user.role),values:{},focusGroups:[]})),persistHireUserSetup:vi.fn()}));
vi.mock('../staffCommunicationChoices.service.js',()=>({getStaffCommunicationChoices:vi.fn(async()=>({needsReview:true})),saveStaffCommunicationChoices:vi.fn()}));
import { encryptGuardianIntake } from '../guardianIntakeEncryption.service.js';
process.env.GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64 = Buffer.alloc(32, 7).toString('base64');
const db = { execute: mocks.execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() };
beforeEach(() => { vi.clearAllMocks(); mocks.getConnection.mockResolvedValue(db); });
describe('packet composition and validation', () => {
  it('inherits agency defaults, overrides by job and person, and honors exclusions', () => {
    const result = composeWorkflow({ supervisorClause: 'Approved duties', resources: [{ id: 'video', title: 'Agency video', url: 'https://example.org/video' }, { id: 'extra', title: 'Extra' }] },
      { resources: [{ id: 'video', title: 'Job video', url: 'https://example.org/job' }] }, { supervisorName: 'Sam', excludedResourceIds: ['extra'] });
    expect(result.resources).toHaveLength(1); expect(result.resources[0].title).toBe('Job video');
    expect(result.supervisorClause).toBe('Approved duties'); expect(result.supervisorName).toBe('Sam');
  });
  it('rejects active URL schemes and keeps unconfigured items incomplete', () => expect(sanitizeWorkflow({ resources: [{ id: 'x', title: 'Bad URL', url: 'javascript:alert(1)' }] }).resources[0].url).toBe(''));
  it('cannot replace core profile or signing steps with a configured resource', () => {
    const clean = sanitizeWorkflow({ resources: [{ id: 'profile', title: 'Extra form' }, { id: 'task-17', title: 'Extra task' }, { id: 'guide-training-provider-guide', title: 'Override attempt' }] });
    expect(clean.resources.map(r => r.id)).toEqual(['resource-profile', 'resource-task-17', 'resource-guide-training-provider-guide']);
    expect(sanitizeWorkflow(clean)).toEqual(clean);
  });
  it('separates assigning a supervisor from making the employee a supervisor', () => {
    expect(sanitizeWorkflow({ supervisorUserId: 14 }).supervisorRole).toBe(false);
    expect(sanitizeWorkflow({ supervisorRole: true }).supervisorUserId).toBe(null);
  });
  it('allows drafts but validates completed profile information', () => {
    expect(validatePreemployment({ full_legal_name: 'Taylor' }).full_legal_name).toBe('Taylor');
    expect(() => validatePreemployment({ full_legal_name: 'Taylor' }, true)).toThrow('Personal email is required');
    expect(() => validatePreemployment({ date_of_birth: '2026-02-31' })).toThrow('valid date of birth');
    expect(() => validatePreemployment({ personal_email: 'invalid' })).toThrow('valid personal email');
  });
  it('does not accept client-supplied profile keys such as permissions or SSN', () => {
    const values = validatePreemployment({ full_legal_name: 'Taylor', has_supervisor_privileges: true, ssn: '123456789' });
    expect(values).not.toHaveProperty('ssn'); expect(values).not.toHaveProperty('has_supervisor_privileges');
  });
  it('keeps a single personal email, ignores duplicate background fields, and retains the declared signature name', () => {
    const input = { full_legal_name: 'Elena Example', date_of_birth: '2000-03-01', personal_email: 'elena@example.test',
      permanent_personal_email: 'old@example.test', mailing_address: 'Do not repeat', previous_addresses: 'Do not repeat',
      prior_names: 'Do not repeat', preferred_signature_name: 'Elena E.', provider_credential: 'Legacy title' };
    const values = validatePreemployment(input, true, 'Legacy title');
    expect(values).toMatchObject({ personal_email: 'elena@example.test', preferred_signature_name: 'Elena E.', provider_credential: 'Legacy title' });
    for (const omitted of ['permanent_personal_email', 'mailing_address', 'previous_addresses', 'prior_names']) expect(values).not.toHaveProperty(omitted);
    expect(validatePreemployment({ ...input, provider_credential: 'LPC, MS' }, true, 'Legacy title').provider_credential).toBe('LPC, MS');
  });
  it('never lets the final review or optional work substitute for required steps', () => {
    expect(summarizeSteps([{ kind: 'profile', complete: false }, { kind: 'review', complete: true }, { required: false, complete: true }])).toMatchObject({ total: 1, completed: 0, allDone: false });
  });
});
describe('phase manifest', () => {
  it.each([false, true])('requires a versioned internal acknowledgment during active onboarding (versioned: %s)', async versioned => {
    const value = versioned ? { handbookVersionId: 7 } : { url: 'https://example.org/old-handbook', acknowledged: true };
    mocks.execute.mockImplementation(async sql => sql.includes('FROM hire_portal_submissions') ? [[{ phase: 'onboarding', step_key: 'handbook', encrypted_value: encryptGuardianIntake(JSON.stringify(value)), completed_at: '2026-09-26' }]] : [[]]);
    const input = { user: { id: 1, status: 'ONBOARDING', work_email: 'hire@example.test' }, agencyId: 2, tasks: [], prehireTasks: [], extras: {}, backgroundCheck: {}, journey: { prehireCompletedAt: '2026-09-01' } };
    const manifest = await buildPortalWorkflow(input);
    expect(manifest.steps.onboarding.find(s => s.kind === 'handbook').complete).toBe(versioned);
    expect(manifest.steps.pre_hire.some(s => s.kind === 'handbook')).toBe(false);
    const progress = await buildPortalWorkflow({ ...input, progressOnly: true });
    expect(progress.progress.onboarding.completed).toBe(manifest.progress.onboarding.completed);
    const closed = await buildPortalWorkflow({ ...input, journey: { ...input.journey, onboardingCompletedAt: '2026-10-01' } });
    expect(closed.steps.onboarding.find(s => s.kind === 'handbook').complete).toBe(true);
  });
  it('ignores legacy external handbook URLs in settings and retained packets', async () => {
    mocks.execute.mockImplementation(async sql => sql.includes('config_json FROM') ? [[{ config_json: { workflow: { resources: [] } } }]]
      : sql.includes('prehire_settings FROM') ? [[{ prehire_settings: { handbook_full_url: 'https://docs.google.com/document/d/handbook/edit' } }]] : [[]]);
    expect(await portalPacket(1, 2)).not.toHaveProperty('handbookUrl');
    mocks.execute.mockImplementation(async sql => sql.includes('config_json FROM') ? [[{ config_json: { handbookUrl: 'https://example.org/retained-handbook', workflow: { resources: [] } } }]]
      : sql.includes('prehire_settings FROM') ? [[{ prehire_settings: { handbook_full_url: 'https://example.org/new-handbook' } }]] : [[]]);
    expect(await portalPacket(1, 2)).not.toHaveProperty('handbookUrl');
  });
  it('includes username, personal information and headshot in prehire, while password setup stays in onboarding', async () => {
    mocks.execute.mockImplementation(async (sql) => sql.includes('config_json FROM') ? [[{ config_json: { workflow: { resources: [] }, handbookUrl: 'https://drive.google.com/file/d/book/view' } }]] : [[]]);
    const manifest = await buildPortalWorkflow({ user: { id: 1, status: 'PREHIRE_OPEN', first_name: 'Taylor', sso_password_override: '0' }, agencyId: 2, tasks: [], prehireTasks: [], extras: {}, backgroundCheck: {}, hireAccountMode: 'group_password', journey: {} });
    expect(manifest.steps.pre_hire.slice(0, 3).map(step => step.kind)).toEqual(['background', 'profile', 'job-description']);
    expect(manifest.steps.pre_hire.find(step => step.kind === 'job-description')).toMatchObject({ required: true, complete: false });
    expect(manifest.steps.pre_hire.some(step => step.kind === 'hiring-notifications')).toBe(false);
    expect(manifest.steps.onboarding.some(step => step.kind === 'hiring-notifications')).toBe(false);
    expect(manifest.steps.pre_hire.map(s => s.kind)).toEqual(expect.arrayContaining(['profile', 'headshot']));
    expect(manifest.steps.onboarding.map(s => s.kind)).not.toContain('profile');
    expect(manifest.steps.pre_hire.map(s => s.kind)).toContain('work-email');
    expect(manifest.steps.onboarding.map(s => s.kind)).not.toContain('work-email');
    expect(manifest.steps.pre_hire.map(s => s.kind)).not.toContain('handbook');
    expect(manifest.steps.onboarding.find(s => s.kind === 'handbook')).toMatchObject({ required: true });
    expect(manifest.steps.onboarding.at(-2)).toMatchObject({ kind: 'account', complete: false });
    expect(manifest.steps.onboarding.at(-1).kind).toBe('review');
    expect(manifest.progress.pre_hire.allDone).toBe(false);
  });
  it('does not reopen a legacy completed prehire to collect new profile requirements', async () => {
    mocks.execute.mockImplementation(async (sql) => sql.includes('config_json FROM') ? [[{ config_json: { workflow: { resources: [] } } }]] : [[]]);
    const manifest = await buildPortalWorkflow({ user: { id: 1, status: 'ONBOARDING' }, agencyId: 2, tasks: [], prehireTasks: [], extras: {}, backgroundCheck: { signed: true }, journey: { prehireCompletedAt: '2026-09-01' } });
    expect(manifest.steps.pre_hire.map(s => s.kind)).not.toContain('profile');
    expect(manifest.steps.pre_hire.map(s => s.kind)).not.toContain('headshot');
    expect(manifest.steps.pre_hire.map(s => s.kind)).not.toContain('handbook');
    expect(manifest.steps.onboarding.find(s => s.kind === 'handbook')).toMatchObject({ required: true, complete: false });
  });
});
describe('persistent step writes', () => {
  function usernameState({status='PREHIRE_REVIEW',work_email=null,closed=true,onboardingClosed=false,duplicate=false,failInsert=false,lock=true}={}) {
    mocks.execute.mockImplementation(async sql=>{
      if(sql.includes('GET_LOCK'))return [[{acquired:Number(lock)}]];
      if(sql.startsWith('SELECT status'))return [[{status,work_email}]];
      if(sql.includes('FROM hire_journeys'))return [[{prehire_completed_at:closed?'2026-09-01':null,onboarding_completed_at:onboardingClosed?'2026-10-01':null}]];
      if(sql.startsWith('SELECT id FROM users'))return [duplicate?[{id:2}]:[]];
      if(failInsert && sql.startsWith('INSERT INTO hire_portal_submissions'))throw new Error('submission failed');
      return [[]];
    });
  }
  const reserve=()=>savePortalStep({userId:1,agencyId:2,phase:'pre_hire',key:'work-email',value:{email:'newhire@agency.test',preferenceOnly:true}});
  it('reserves a missing SSO username on a legacy closed pre-hire without provisioning or changing sign-in',async()=>{
    usernameState();await reserve();
    const updates=mocks.execute.mock.calls.filter(([sql])=>sql.startsWith('UPDATE users'));
    expect(updates).toEqual([['UPDATE users SET work_email=? WHERE id=?',['newhire@agency.test',1]]]);
    const write=mocks.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO hire_portal_submissions'));
    expect(write[1][3]).not.toContain('newhire@agency.test');expect(db.commit).toHaveBeenCalled();
    expect(mocks.execute.mock.calls[0][0]).toContain('GET_LOCK');expect(mocks.execute.mock.calls.at(-1)[0]).toContain('RELEASE_LOCK');
  });
  it.each([{work_email:'existing@agency.test',closed:false,status:'PREHIRE_OPEN'},{duplicate:true},{onboardingClosed:true},{status:'ACTIVE_EMPLOYEE'}])('does not overwrite or reserve an unavailable or closed username: %j',async settings=>{
    usernameState(settings);await expect(reserve()).rejects.toMatchObject({status:409});
    expect(mocks.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE users'))).toBe(false);expect(db.commit).not.toHaveBeenCalled();
  });
  it('rolls username reservation back if the encrypted step cannot be saved',async()=>{
    usernameState({failInsert:true});await expect(reserve()).rejects.toThrow('submission failed');
    expect(db.rollback).toHaveBeenCalled();expect(db.commit).not.toHaveBeenCalled();expect(db.release).toHaveBeenCalled();
    expect(mocks.execute.mock.calls.at(-1)[0]).toContain('RELEASE_LOCK');
  });
  it('rejects a concurrent address claim before starting the transaction',async()=>{
    usernameState({lock:false});await expect(reserve()).rejects.toMatchObject({status:409});expect(db.commit).not.toHaveBeenCalled();
    expect(mocks.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE users'))).toBe(false);expect(db.release).toHaveBeenCalled();
  });
  it('rechecks saved completion inside the closing transaction', async () => {
    mocks.execute.mockResolvedValue([[{ step_key: 'profile' }]]);
    await expect(assertPortalStepCompletion(1, 'pre_hire', ['profile', 'headshot'], db)).rejects.toThrow('required steps');
    await expect(assertPortalStepCompletion(1, 'pre_hire', ['profile'], db)).resolves.toBeUndefined();
  });
  it('accepts a provisioned work email without a separate preference submission', () => {
    expect(requiredSubmissionKeys([{ key: 'work-email', kind: 'work-email' }, { key: 'handbook', kind: 'handbook' }, { key: 'task-1', kind: 'task' }], true)).toEqual(['handbook']);
  });
  it.each(['PREHIRE_REVIEW', 'ONBOARDING', 'ACTIVE_EMPLOYEE'])('rejects prehire edits after transition to %s', async (status) => {
    mocks.execute.mockImplementation(async (sql) => sql.startsWith('SELECT status') ? [[{ status }]] : [[]]);
    await expect(savePortalStep({ userId: 1, agencyId: 2, phase: 'pre_hire', key: 'profile', value: {} })).rejects.toThrow('package is closed');
    expect(db.commit).not.toHaveBeenCalled(); expect(db.rollback).toHaveBeenCalled();
  });
  it('encrypts submitted data and locks the user before saving', async () => {
    mocks.execute.mockImplementation(async (sql) => sql.startsWith('SELECT status') ? [[{ status: 'PREHIRE_OPEN' }]] : [[]]);
    await savePortalStep({ userId: 1, agencyId: 2, phase: 'pre_hire', key: 'profile', value: { full_legal_name: 'Private Name' } });
    const write = mocks.execute.mock.calls.find(([sql]) => sql.startsWith('INSERT INTO hire_portal_submissions'));
    expect(write[1][3]).not.toContain('Private Name'); expect(JSON.parse(write[1][3])).toHaveProperty('authTagB64');
    expect(mocks.execute.mock.calls[0][0]).toContain('FOR UPDATE'); expect(db.commit).toHaveBeenCalled();
  });
  it('keeps the retained headshot separate from the editable profile photo', async () => {
    mocks.execute.mockImplementation(async (sql) => sql.startsWith('SELECT status') ? [[{ status: 'PREHIRE_OPEN' }]] : [[]]);
    await savePortalStep({ userId: 1, agencyId: 2, phase: 'pre_hire', key: 'headshot', value: { path: 'private/retained.jpg' }, file: { title: 'Headshot', path: 'private/retained.jpg', profilePath: 'profile-photos/editable.jpg', name: 'headshot.jpg', mime: 'image/jpeg' } });
    const retained = mocks.execute.mock.calls.find(([sql]) => sql.includes('INSERT INTO user_admin_docs'));
    const profile = mocks.execute.mock.calls.find(([sql]) => sql.startsWith('UPDATE users SET profile_photo_path'));
    expect(retained[1]).toContain('private/retained.jpg'); expect(profile[1][0]).toBe('profile-photos/editable.jpg');
    expect(db.commit).toHaveBeenCalled();
  });
  it('uses the submitted personal email and updates the account only when the profile is confirmed', async () => {
    mocks.execute.mockImplementation(async sql => {
      if (sql.startsWith('SELECT status')) return [[{ status: 'PREHIRE_OPEN' }]];
      if (sql.includes('SELECT id FROM user_info_field_definitions')) return [[{ id: 9 }]];
      return [[]];
    });
    const args = { userId: 1, agencyId: 2, phase: 'pre_hire', key: 'profile', profile: true,
      value: { personal_email: 'new@example.test', permanent_personal_email: 'old@example.test', preferred_name: 'Elena', cell_number: '555-0100' } };
    await savePortalStep({ ...args, complete: false });
    expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('UPDATE users SET personal_email'))).toBe(false);
    await savePortalStep(args);
    const [, update] = mocks.execute.mock.calls.find(([sql]) => sql.includes('UPDATE users SET personal_email'));
    expect(update).toEqual(['new@example.test', 'Elena', '555-0100', 1]);
  });
  it('rolls back profile data when the linked account cannot be updated', async () => {
    mocks.execute.mockImplementation(async (sql) => {
      if (sql.startsWith('SELECT status')) return [[{ status: 'PREHIRE_OPEN' }]];
      if (sql.includes('SELECT id FROM user_info_field_definitions')) return [[{ id: 9 }]];
      if (sql.startsWith('UPDATE users SET personal_email')) throw new Error('database unavailable');
      return [[]];
    });
    await expect(savePortalStep({ userId: 1, agencyId: 2, phase: 'pre_hire', key: 'profile', value: {}, profile: true })).rejects.toThrow('database unavailable');
    expect(db.rollback).toHaveBeenCalled(); expect(db.commit).not.toHaveBeenCalled();
  });
});

describe('final onboarding password step', () => {
  const user = { status: 'ONBOARDING' };
  const steps = [
    { kind: 'task', required: true, complete: true },
    { kind: 'clinical-profile', complete: true },
    { kind: 'handbook', complete: true },
    { kind: 'account', complete: false },
    { kind: 'review', complete: false }
  ];
  it('requires all non-account steps, including configured resources and clinical profile', () => {
    expect(onboardingPasswordReady(user, { steps: { onboarding: steps } })).toBe(true);
    for (const kind of ['task', 'clinical-profile', 'handbook']) {
      expect(onboardingPasswordReady(user, { steps: { onboarding: steps.map(s => s.kind === kind ? { ...s, complete: false } : s) } })).toBe(false);
    }
    expect(onboardingPasswordReady(user, { steps: { onboarding: [...steps, { kind: 'video', complete: false }] } })).toBe(false);
    expect(onboardingPasswordReady(user, { steps: { onboarding: [...steps, { kind: 'video', required: false, complete: false }] } })).toBe(true);
  });
  it('never opens password setup for an empty, closed, or unstarted process', () => {
    expect(onboardingPasswordReady(user, { steps: { onboarding: [] } })).toBe(false);
    expect(onboardingPasswordReady(user, { steps: { onboarding: steps } }, { onboardingCompletedAt: '2026-09-26' })).toBe(false);
    expect(onboardingPasswordReady({ status: 'PREHIRE_OPEN' }, { steps: { onboarding: steps } })).toBe(false);
  });
});

it('checks saved onboarding tasks and acknowledgements before password preparation', async () => {
  const { getStaffCommunicationChoices } = await import('../staffCommunicationChoices.service.js');
  getStaffCommunicationChoices.mockResolvedValueOnce({needsReview:false}).mockResolvedValueOnce({needsReview:false});
  const groupHire = { id: 1, status: 'ONBOARDING', role: 'staff', work_email: 'taylor@example.org', login_is_group_email: 1 };
  mocks.findUser.mockResolvedValue(groupHire);
  mocks.getJourney.mockResolvedValue({ prehireCompletedAt: '2026-09-01' });
  mocks.journeyTasks.mockResolvedValue([{ id: 9, phase: 'onboarding', isRequired: true, status: 'pending' }]);
  mocks.execute.mockImplementation(async sql => sql.includes('FROM hire_portal_submissions')
    ? [['handbook','user-setup','staff-communications'].map(step_key => ({ phase: 'onboarding', step_key, encrypted_value: encryptGuardianIntake(JSON.stringify(step_key === 'handbook' ? { handbookVersionId: 7 } : {})), completed_at: '2026-09-26' }))] : [[]]);
  await expect(assertOnboardingPasswordReady(1, 2)).rejects.toMatchObject({ code: 'ONBOARDING_INCOMPLETE' });
  mocks.journeyTasks.mockResolvedValue([{ id: 9, phase: 'onboarding', isRequired: true, status: 'completed' }]);
  await expect(assertOnboardingPasswordReady(1, 2)).resolves.toBeUndefined();
  mocks.findUser.mockResolvedValue({ ...groupHire, login_is_group_email: 0 });
  await expect(assertOnboardingPasswordReady(1, 2)).rejects.toMatchObject({ code: 'ONBOARDING_INCOMPLETE' });
  mocks.findUser.mockResolvedValue(groupHire);
  mocks.execute.mockResolvedValue([[]]);
  await expect(assertOnboardingPasswordReady(1, 2)).rejects.toMatchObject({ code: 'ONBOARDING_INCOMPLETE' });
});

it('consolidates duplicate documents and retains the signed copy while removing redundant background templates', () => {
  const tasks = [
    { id: 1, referenceId: 10, taskType: 'document', title: 'Agreement', status: 'pending', isRequired: true },
    { id: 2, referenceId: 10, taskType: 'document', title: 'Agreement', status: 'completed', isRequired: false },
    { id: 3, referenceId: 20, taskType: 'document', title: 'Hiring: Authorization for Background Check' }
  ];
  expect(uniquePortalTasks(tasks)).toEqual([{ ...tasks[1], isRequired: true }]);
  expect(tasks[1].isRequired).toBe(false);
});

describe('onboarding contact staff profile', () => {
  it('uses Aunya’s staff identity and saved photo within ITSCO', async () => {
    mocks.execute.mockResolvedValue([[{ id: 12, first_name: 'Aunya', last_name: 'Albinana', profile_photo_path: 'profiles/aunya.jpg' }]]);
    expect(await onboardingContactForAgency(2)).toMatchObject({ id: 12, name: 'Aunya Albinana', photoPath: 'profiles/aunya.jpg', email: 'Aunya@ITSCO.health' });
    expect(mocks.execute).toHaveBeenCalledWith(expect.stringContaining('ua.agency_id = ?'), [2, 'Aunya@ITSCO.health', 'Aunya@ITSCO.health']);
  });
  it('does not expose the ITSCO contact to another agency', async () => {
    expect(await onboardingContactForAgency(9)).toBe(null);
    expect(mocks.execute).not.toHaveBeenCalled();
  });
  it('retains contact instructions without fabricating a missing photo', async () => {
    mocks.execute.mockResolvedValue([[]]);
    expect(await onboardingContactForAgency(2)).toMatchObject({ name: 'Aunya Albinana', photoPath: null });
  });
});

 it('requires retained school availability during final submission', async () => {
   expect(requiredSubmissionKeys([{key:'school-availability',kind:'school-availability'}])).toEqual(['school-availability']);
   mocks.execute.mockResolvedValue([[]]);
   await expect(assertPortalStepCompletion(1,'onboarding',['school-availability'],db)).rejects.toThrow('Complete all required steps');
 });
 it('includes school availability in live and progress-only onboarding', async () => {
   mocks.execute.mockResolvedValue([[]]);
   const input={user:{id:1,role:'provider',status:'ONBOARDING',service_focus:'School-Based Counseling'},agencyId:9,tasks:[],prehireTasks:[],extras:{},backgroundCheck:{},journey:{}};
   const full=await buildPortalWorkflow(input);
   expect(full.steps.onboarding.find(s=>s.kind==='school-availability')).toMatchObject({required:true,complete:false,values:{available:null,blocks:[]}});
   const progress=await buildPortalWorkflow({...input,progressOnly:true});
   expect(progress.progress.onboarding).toEqual(full.progress.onboarding);
 });
 it('saves school hours and encrypted onboarding completion in one transaction', async () => {
   mocks.execute.mockImplementation(async sql => sql.startsWith('SELECT status') ? [[{status:'ONBOARDING'}]] : sql.includes('SELECT id FROM user_info_field_definitions') ? [[{id:12}]] : [[]]);
   await savePortalStep({userId:1,agencyId:2,phase:'onboarding',key:'school-availability',value:{available:true,notes:'',blocks:[{dayOfWeek:'Tuesday',startTime:'09:00',endTime:'14:00'}]}});
   expect(mocks.execute.mock.calls.some(([sql,args])=>sql.startsWith('INSERT INTO user_info_values') && args[2]==='Tuesday: 9:00 a.m.–2:00 p.m.')).toBe(true);
   expect(mocks.execute.mock.calls.find(([sql])=>sql.startsWith('INSERT INTO hire_portal_submissions'))[1][4]).toBeInstanceOf(Date);
   expect(db.commit).toHaveBeenCalled();
 });
 it('rolls back invalid school hours without completing the step', async () => {
   mocks.execute.mockImplementation(async sql => sql.startsWith('SELECT status') ? [[{status:'ONBOARDING'}]] : [[]]);
   await expect(savePortalStep({userId:1,agencyId:2,phase:'onboarding',key:'school-availability',value:{available:true,notes:'',blocks:[]}})).rejects.toThrow('at least one');
   expect(db.rollback).toHaveBeenCalled(); expect(db.commit).not.toHaveBeenCalled();
   expect(mocks.execute.mock.calls.some(([sql])=>sql.startsWith('INSERT INTO'))).toBe(false);
 });

it('reuses the ITSCO lesson in the pre-hire preview, sanitizes its HTML, and keeps the step required', async () => {
  mocks.execute.mockImplementation(async sql => sql.includes('JOIN agency_public_modules') ? [[{
    module_id: 4,
    content_data: { content: '<h3>Book an appointment</h3><script>unsafe()</script><a href="javascript:alert(1)">Unsafe</a><a href="https://abi.cabiond.com/login" onclick="unsafe()">Open Cabiond</a>' }
  }]] : [[]]);
  const key = 'denver-school-fingerprinting';
  const input = { user: { id: 7, status: 'PREHIRE_OPEN' }, agencyId: 2, tasks: [], prehireTasks: [], extras: {}, backgroundCheck: {}, journey: {} };
  const manifest = await buildPortalWorkflow({ ...input, previewPacket: { workflow: {
    resources: [{ id: key, title: 'Denver fingerprinting', kind: 'fingerprinting', phase: 'pre_hire', required: true }]
  } } });
  const step = manifest.steps.pre_hire.find(item => item.key === key);
  expect(step).toMatchObject({ required: true, complete: false, guide: { revision: expect.stringMatching(/^[a-f0-9]{64}$/) } });
  expect(step.guide.html).toContain('<h3>Book an appointment</h3>');
  expect(step.guide.html).toContain('href="https://abi.cabiond.com/login" target="_blank" rel="noopener noreferrer"');
  expect(step.guide.html).not.toMatch(/javascript:|script>|onclick=/);
  expect(requiredSubmissionKeys(manifest.steps.pre_hire)).toContain(key);
  expect(manifest.steps.onboarding.some(item => item.key === key)).toBe(false);
});

it('keeps the acknowledged fingerprinting edition when the course is later edited or unpublished', async () => {
  const key = 'denver-school-fingerprinting';
  const html = '<p>Edition reviewed by the candidate</p>';
  mocks.execute.mockImplementation(async sql => {
    if (sql.includes('config_json FROM')) return [[{ config_json: { workflow: { resources: [
      { id: key, kind: 'fingerprinting', title: 'Denver fingerprinting', phase: 'pre_hire' }
    ] } } }]];
    if (sql.includes('FROM hire_portal_submissions')) return [[{
      phase: 'pre_hire', step_key: key, completed_at: '2026-11-25',
      encrypted_value: encryptGuardianIntake(JSON.stringify({ guideHtml: html, guideRevision: 'reviewed' }))
    }]];
    return [[]];
  });
  const manifest = await buildPortalWorkflow({ user: { id: 7, status: 'PREHIRE_REVIEW' }, agencyId: 2, tasks: [], prehireTasks: [], extras: {}, backgroundCheck: {}, journey: { prehireCompletedAt: '2026-11-25' } });
  expect(manifest.steps.pre_hire.find(item => item.key === key)).toMatchObject({
    complete: true, guide: { html, revision: 'reviewed' }
  });
  expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('JOIN agency_public_modules'))).toBe(false);
});

it.each([false, true])('checks the assigned fingerprinting step while holding the user lock', async alreadyCompleted => {
  const key = 'denver-school-fingerprinting';
  mocks.execute.mockImplementation(async sql => {
    if (sql.includes('SELECT status,work_email')) return [[{ status: 'PREHIRE_OPEN' }]];
    if (sql.includes('config_json FROM')) return [[{ config_json: { workflow: { resources: alreadyCompleted
      ? [{ id: key, kind: 'fingerprinting', phase: 'pre_hire', title: 'Denver fingerprinting' }] : []
    } } }]];
    if (sql.startsWith('SELECT completed_at')) return [[{ completed_at: '2026-11-25' }]];
    return [[]];
  });
  const request = savePortalStep({ userId: 7, agencyId: 2, phase: 'pre_hire', key, value: { guideHtml: '<p>Instructions</p>', acknowledged: true } });
  if (alreadyCompleted) {
    await request;
    expect(db.commit).toHaveBeenCalled();
  } else {
    await expect(request).rejects.toMatchObject({ status: 409, message: expect.stringContaining('removed') });
    expect(db.rollback).toHaveBeenCalled();
  }
  expect(mocks.execute.mock.calls.some(([sql]) => sql.includes('INSERT INTO hire_portal_submissions'))).toBe(false);
});

describe('employee submission while supervisor countersigns',()=>{
 const agreement={kind:'supervision-agreement',complete:false,submissionComplete:true};
 it('counts only the employee’s saved signature for their progress, while retaining the supervisor wait',()=>{
  expect(summarizeSteps([agreement,{kind:'handbook',complete:true}])).toMatchObject({total:2,completed:2,allDone:true,awaitingSupervisor:1});
  expect(summarizeSteps([{...agreement,submissionComplete:false}])).toMatchObject({completed:0,allDone:false,awaitingSupervisor:0});
  expect(summarizeSteps([{kind:'task',complete:false,submissionComplete:true}])).toMatchObject({completed:0,allDone:false});
 });
 it('opens password setup while only a supervisor signature remains, but never before the employee signs',()=>{
  const user={status:'ONBOARDING'},steps=[agreement,{kind:'handbook',complete:true},{kind:'account',complete:false}];
  expect(onboardingPasswordReady(user,{steps:{onboarding:steps}})).toBe(true);
  expect(onboardingPasswordReady(user,{steps:{onboarding:[{...agreement,submissionComplete:false}]}})).toBe(false);
  expect(onboardingPasswordReady(user,{steps:{onboarding:[agreement,{kind:'handbook',complete:false}]}})).toBe(false);
 });
});
