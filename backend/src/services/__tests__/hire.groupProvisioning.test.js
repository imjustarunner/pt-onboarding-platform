import { randomBytes } from 'node:crypto';
import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ execute: vi.fn(), setWork: vi.fn(), findEmail: vi.fn(), available: vi.fn(), create: vi.fn(), group: vi.fn(), member: vi.fn(), settings: vi.fn(), delivery: vi.fn(), inbox: vi.fn(), sender: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute, getConnection: async () => ({ execute: m.execute, beginTransaction: vi.fn(), commit: vi.fn(), rollback: vi.fn(), release: vi.fn() }) } }));
vi.mock('../../models/User.model.js', () => ({ default: { findByEmail: m.findEmail, setWorkEmail: m.setWork } }));
vi.mock('../googleWorkspaceDirectory.service.js', () => ({ default: { isConfigured: () => true, isDirectoryEmailAvailable: m.available, createGroup: m.create, getGroup: m.group, addGroupMember: m.member, applyGroupAccessSettings: m.settings, setGroupMemberDeliverySettings: m.delivery } }));
vi.mock('../personalMailbox.service.js', () => ({ ensurePersonalMailboxForAddress: m.inbox }));
vi.mock('../hireGroupEmail.service.js', () => ({ ensureHireGroupSender: m.sender }));
import { checkHireWorkEmailAvailability, provisionHireGroupUsername, suggestHireWorkEmails } from '../hireGroupAccount.service.js';
const user = { id: 9, status: 'PREHIRE_OPEN', email: 'personal@example.test', personal_email: 'personal@example.test', first_name: 'New', last_name: 'Hire' };
const agency = { id: 2, feature_flags: { hireAccountMode: 'group_password', workspaceEmailDomain: 'tenant.test' } };
const email = 'newh@tenant.test';
let stored, directoryGroup;
async function execute(sql, params) {
  if (sql.startsWith('INSERT INTO hire_portal_submissions')) stored ||= { encrypted_value: params[2], completed_at: null };
  if (sql.startsWith('SELECT encrypted_value')) return [stored ? [stored] : []];
  if (sql.startsWith('UPDATE hire_portal_submissions')) stored.completed_at ||= new Date();
  if (sql.startsWith('SELECT GET_LOCK')) return [[{ acquired: 1 }]];
  if (sql.startsWith('SELECT id FROM users WHERE id=? AND LOWER(TRIM(work_email))')) return [[{ id: user.id }]];
  if (sql.startsWith('SELECT user_id FROM user_login_emails WHERE email=? FOR UPDATE')) return [[{ user_id: user.id }]];
  if (sql.startsWith('UPDATE users SET personal_email')) return [{ affectedRows: 1 }];
  return [[]];
}
const identityWrites = () => m.execute.mock.calls.filter(([sql]) => sql.startsWith('UPDATE users SET personal_email'));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('GUARDIAN_INTAKE_ENCRYPTION_KEY_BASE64', randomBytes(32).toString('base64'));
  stored = null;
  directoryGroup = null;
  m.execute.mockImplementation(execute);
  m.available.mockResolvedValue(true);
  m.create.mockImplementation(async input => (directoryGroup = { id: 'group-1', ...input }));
  m.group.mockImplementation(async () => directoryGroup);
  m.inbox.mockResolvedValue({ id: 25 });
  m.sender.mockResolvedValue({ emailSendingReady: true, senderVerification: 'accepted' });
});
it('uses only app collision checks for explicitly configured synthetic app identities',async()=>{
 const qa={id:453,slug:'nlu-qa-demo',is_active:1,feature_flags:{hireAccountMode:'app_only',workspaceEmailDomain:'example.com',qaSandbox:{syntheticOnly:true,program:'tutoring',sourceAgencyId:6}}};
 expect(await checkHireWorkEmailAvailability({email:'qa.nlu.casey.work@example.com',userId:user.id,agency:qa})).toMatchObject({available:true,domain:'example.com'});
 expect(await suggestHireWorkEmails({user,agency:qa,limit:1})).toMatchObject({appIdentityOnly:true,hireAccountMode:'app_only'});
 for(const external of [m.available,m.create,m.group,m.inbox,m.sender,m.member,m.settings])expect(external).not.toHaveBeenCalled();
});
it('creates the group, app inbox and verified sender before reporting success', async () => {
 const result = await provisionHireGroupUsername({ user, agency, workEmail: email });
 expect(result).toMatchObject({ workEmail: email, personalInboxId: 25, emailSendingReady: true });
 expect(m.sender).toHaveBeenCalledWith({ email, displayName: 'New Hire' });
 expect(m.sender.mock.invocationCallOrder[0]).toBeGreaterThan(m.inbox.mock.invocationCallOrder[0]);
});
it('resumes Gmail setup after an outage without creating another group or resetting a prepared password', async () => {
 m.sender.mockRejectedValueOnce(Object.assign(new Error('Gmail unavailable'), { code: 'HIRE_GROUP_SENDER_NOT_READY' }));
 await expect(provisionHireGroupUsername({ user, agency, workEmail: email })).rejects.toHaveProperty('code', 'HIRE_GROUP_SENDER_NOT_READY');
 expect(identityWrites()).toHaveLength(1); expect(stored.completed_at).toBeNull(); m.execute.mockClear();
 const result = await provisionHireGroupUsername({ user: { ...user, work_email: email, login_is_group_email: 1, sso_password_override: 1 }, agency, workEmail: email });
 expect(result).toMatchObject({ emailSendingReady: true, passwordSet: true, ssoPasswordOverride: true }); expect(m.create).toHaveBeenCalledOnce(); expect(identityWrites()).toHaveLength(0); expect(stored.completed_at).toBeTruthy();
});
it('does not report successful setup if the app inbox fails', async () => {
 m.inbox.mockRejectedValue(new Error('storage unavailable')); await expect(provisionHireGroupUsername({ user, agency, workEmail: email })).rejects.toThrow('storage unavailable'); expect(m.sender).not.toHaveBeenCalled();
});
it('does not allow retry to replace an existing username or reuse a non-group account', async () => {
 for (const candidate of [{ ...user, work_email: 'other@tenant.test', login_is_group_email: 1 }, { ...user, work_email: email, login_is_group_email: 0 }]) {
  await expect(provisionHireGroupUsername({ user: candidate, agency, workEmail: email })).rejects.toHaveProperty('code', 'USERNAME_ALREADY_SET');
 }
 expect(m.create).not.toHaveBeenCalled(); expect(m.sender).not.toHaveBeenCalled();
});

it('allows a custom agency username after checking current availability', async () => {
 const result = await checkHireWorkEmailAvailability({ email: 'Custom.Address@tenant.test', userId: user.id, agency });
 expect(result).toMatchObject({ available: true, email: 'custom.address@tenant.test' });
 expect(m.available).toHaveBeenCalledWith('custom.address@tenant.test');
});
it.each(['two@@tenant.test', 'has space@tenant.test', 'name..last@tenant.test', '.name@tenant.test', 'name.@tenant.test'])('rejects malformed custom email %s before checking the directory', async invalid => {
 expect(await checkHireWorkEmailAvailability({ email: invalid, userId: user.id, agency })).toMatchObject({ available: false, reason: 'invalid_email' });
 expect(m.available).not.toHaveBeenCalled();
});
it('rejects a custom address outside the agency domain', async () => {
 expect(await checkHireWorkEmailAvailability({ email: 'custom@other.test', userId: user.id, agency })).toMatchObject({ available: false, reason: 'wrong_domain', expectedDomain: 'tenant.test' });
 expect(m.available).not.toHaveBeenCalled();
});
it('does not provision a custom address belonging to someone else', async () => {
 m.findEmail.mockResolvedValue({ id: 25 });
 await expect(provisionHireGroupUsername({ user, agency, workEmail: 'custom@tenant.test' })).rejects.toHaveProperty('code', 'EMAIL_UNAVAILABLE');
 expect(m.create).not.toHaveBeenCalled();
});

it('allows an authorized staff repair of an available reserved address after pre-hire, without changing the agency default',async()=>{
 const mixed={id:2,feature_flags:{googleSsoEnabled:true,workspaceEmailDomain:'tenant.test'}};
 m.execute.mockImplementation(async (sql,params)=>sql.includes('SELECT u.role')?[[{role:'super_admin',candidate_in_agency:1}]]:execute(sql,params));
 const result=await provisionHireGroupUsername({user:{...user,status:'ONBOARDING',is_active:1,work_email:email,login_is_group_email:0},agency:mixed,workEmail:email,staffGroupReservation:{actorUserId:501}});
 expect(result).toMatchObject({workEmail:email,emailSendingReady:true});expect(mixed.feature_flags.hireAccountMode).toBeUndefined();
});
it.each(['another tenant','existing Workspace address','pre-hire still open'])('does not claim a reserved Group when blocked by %s',async reason=>{
 m.execute.mockImplementation(async (sql,params)=>sql.includes('SELECT u.role')?[[{role:'admin',membership_active:reason==='another tenant'?0:1,candidate_in_agency:1}]]:execute(sql,params));
 if(reason==='existing Workspace address')m.available.mockResolvedValue(false);
 await expect(provisionHireGroupUsername({user:{...user,status:reason==='pre-hire still open'?'PREHIRE_OPEN':'ONBOARDING',is_active:1,work_email:email,login_is_group_email:0},agency,workEmail:email,staffGroupReservation:{actorUserId:3}})).rejects.toThrow();
 expect(m.create).not.toHaveBeenCalled();
});

it('resumes its own Directory group after insertion succeeds but the response is lost', async () => {
  m.create.mockImplementationOnce(async input => {
    directoryGroup = { id: 'issued-group', ...input };
    throw new Error('Connection interrupted');
  });
  const provision = () => provisionHireGroupUsername({ user, agency, workEmail: email });
  await expect(provision()).rejects.toThrow('interrupted');
  expect(stored.completed_at).toBeNull();
  expect(identityWrites()).toHaveLength(0);
  await expect(provision()).resolves.toMatchObject({ groupId: 'issued-group', workEmail: email, emailSendingReady: true });
  expect(m.create).toHaveBeenCalledOnce();
  expect(stored.completed_at).toBeTruthy();
});

it('leaves a manually created group untouched if it appears between availability and insertion', async () => {
  m.create.mockImplementationOnce(async () => {
    directoryGroup = { id: 'manual-group', description: 'Existing staff group', email };
    throw Object.assign(new Error('Address exists'), { code: 409 });
  });
  await expect(provisionHireGroupUsername({ user, agency, workEmail: email })).rejects.toHaveProperty('code', 'HIRE_GROUP_REVIEW_REQUIRED');
  expect(m.settings).not.toHaveBeenCalled();
  expect(m.member).not.toHaveBeenCalled();
  expect(m.sender).not.toHaveBeenCalled();
  expect(identityWrites()).toHaveLength(0);
  expect(stored.completed_at).toBeNull();
});

it('keeps the same selected address when retrying after ownership setup failed', async () => {
  m.member.mockRejectedValueOnce(new Error('Membership verification failed'));
  await expect(provisionHireGroupUsername({ user, agency, workEmail: email })).rejects.toThrow('verification failed');
  await expect(provisionHireGroupUsername({ user, agency, workEmail: 'other@tenant.test' })).rejects.toThrow();
  expect(m.create).toHaveBeenCalledOnce();
  expect(stored.completed_at).toBeNull();
  expect(identityWrites()).toHaveLength(0);
});
