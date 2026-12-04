import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ find: vi.fn(), byId: vi.fn(), agencies: vi.fn(), token: vi.fn(), send: vi.fn(), identities: vi.fn(), log: vi.fn(), template: vi.fn(), parent: vi.fn(), agency: vi.fn(), execute: vi.fn(), audit: vi.fn(), ticket: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.execute } }));
vi.mock('../../models/User.model.js', () => ({ default: { findByEmail: m.find, findById: m.byId, getAgencies: m.agencies, generatePasswordlessToken: m.token } }));
vi.mock('../../models/AgencySchool.model.js', () => ({ default: { getActiveAgencyIdForSchool: vi.fn() } }));
vi.mock('../../models/Agency.model.js', () => ({ default: { findById: m.agency, findBySlug: vi.fn(), findByPortalUrl: vi.fn() } }));
vi.mock('../../models/EmailSenderIdentity.model.js', () => ({ default: { list: m.identities } }));
vi.mock('../../models/OrganizationAffiliation.model.js', () => ({ default: { getActiveAgencyIdForOrganization: m.parent } }));
vi.mock('../emailTemplate.service.js', () => ({ default: { buildResetTokenLink: (agency, token) => `https://${agency.slug}.example/reset-password/${token}`, getTemplateForAgency: m.template, collectParameters: async () => ({}), renderTemplate: (t) => t } }));
vi.mock('../communicationLogging.service.js', () => ({ default: { logGeneratedCommunication: m.log, markAsSent: vi.fn().mockResolvedValue() } }));
vi.mock('../activityLog.service.js', () => ({ default: { logActivity: m.audit } }));
vi.mock('../unifiedEmail/unifiedEmailSender.service.js', () => ({ sendEmailFromIdentity: m.send }));
vi.mock('../../utils/hogwartsTestEmail.js', () => ({ looksLikeTestInboxRedirectAddress: () => false, shouldRedirectHogwartsOutboundEmail: async () => false }));
vi.mock('../familyPortalLocale.service.js',async importOriginal=>({...await importOriginal(),familyEnrollmentContext:async(userId,agencyId)=>({agencyId,locale:'en'})}));
vi.mock('../enrollmentPortalEmail.service.js',()=>({sendEnrollmentPortalEmail:m.send}));
vi.mock('../passwordRecoverySupport.service.js', () => ({ createPasswordRecoverySupportTicket: m.ticket }));
import { requestPasswordRecoveryEmail } from '../passwordRecovery.service.js';
import { passwordRecoverySsoState, passwordRecoveryRequiresSupport } from '../passwordRecoveryPolicy.service.js';
const tenant = { id: 9, slug: 'tenant', organization_type: 'agency', feature_flags: { googleSsoEnabled: true, googleSsoRequiredRoles: ['provider'] } };
let user;
beforeEach(() => {
  vi.clearAllMocks();
  user = { id: 42, email: 'eric@school.example', role: 'school_staff', status: 'PENDING_SETUP', password_hash: null };
  m.ticket.mockResolvedValue(81);
  m.find.mockImplementation(async () => user); m.byId.mockImplementation(async () => user);
  m.agencies.mockResolvedValue([tenant]); m.token.mockResolvedValue({ token: 'reset-token' });
  m.send.mockResolvedValue({ id: 'message-id' }); m.log.mockResolvedValue({ id: 7 }); m.execute.mockImplementation(async sql=>sql.includes('SELECT identity_product,status')?[[{identity_product:'full_suite',status:'ACTIVE_EMPLOYEE'}]]:[]);
  m.identities.mockResolvedValue([{ id: 12, agency_id: 9, from_email: 'app@tenant.example' }]); m.template.mockResolvedValue(null);
});
describe('password recovery delivery', () => {
  it.each([
    { status: 'ARCHIVED' }, { status: 'inactive' }, { status: 'INACTIVE_EMPLOYEE' },
    { status: 'TERMINATED' }, { status: 'TERMINATED_PENDING' }, { is_archived: '1' },
    { pending_access_locked: 1 }, { is_active: false }, { is_active: 0 }, { is_active: '0' }
  ])('routes restricted accounts to support without issuing credentials: %j', async (restriction) => {
    Object.assign(user, restriction);
    expect(await requestPasswordRecoveryEmail({ email: user.email })).toEqual({ ok: true, outcome: 'support_requested', ticketId: 81 });
    expect(m.ticket).toHaveBeenCalledWith({ user, agency: tenant, requestedEmail: user.email, generatedByUserId: null, replyEmail: user.email });
    expect(m.token).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
    expect(m.log).not.toHaveBeenCalled();
  });
  it('also files restricted SSO accounts for review', async () => {
    Object.assign(user, { role: 'provider', status: 'INACTIVE_EMPLOYEE' });
    expect((await requestPasswordRecoveryEmail({ email: user.email })).outcome).toBe('support_requested');
    expect(m.send).not.toHaveBeenCalled();
  });
  it('does not claim submission or fall back to email when ticket creation fails', async () => {
    user.status = 'ARCHIVED'; m.ticket.mockRejectedValue(new Error('ticket unavailable'));
    await expect(requestPasswordRecoveryEmail({ email: user.email })).rejects.toThrow('ticket unavailable');
    expect(m.token).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });
  it('routes archived school accounts to their parent tenant', async () => {
    user.status = 'ARCHIVED';
    m.agencies.mockResolvedValue([{ id: 20, organization_type: 'school' }]);
    m.parent.mockResolvedValue(9); m.agency.mockResolvedValue(tenant);
    await requestPasswordRecoveryEmail({ email: user.email, organizationSlug: 'unrelated-portal' });
    expect(m.ticket).toHaveBeenCalledWith(expect.objectContaining({ agency: tenant }));
  });

  it.each(['PENDING_SETUP', 'PREHIRE_OPEN', 'ACTIVE_EMPLOYEE'])('emails a school account at stage %s', async (status) => {
    user.status = status;
    expect((await requestPasswordRecoveryEmail({ email: user.email })).outcome).toBe('sent');
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ to: user.email, senderIdentityId: 12, replyToOverride: 'technology@tenant.example', templateType: 'password_reset', html: expect.stringContaining('https://tenant.example/reset-password/reset-token') }));
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 9 }));
  });
  it('uses a personal inbox for non-SSO employees and preserves the login email', async () => {
    Object.assign(user, { role: 'provider', sso_password_override: 1, personal_email: 'personal@example.net' });
    await requestPasswordRecoveryEmail({ email: user.email });
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ to: user.personal_email, text: expect.stringContaining(user.email) }));
  });
  it.each(['client_guardian', 'guardian', 'client'])('sends first-time password setup for a %s who has never signed in', async (role) => {
    Object.assign(user, { role, status: 'PENDING_SETUP', password_hash: null, temporary_password_hash: null, last_login: null });
    const result = await requestPasswordRecoveryEmail({ email: user.email });
    expect(result.outcome).toBe('sent');
    expect(m.token).toHaveBeenCalledWith(user.id, 48, 'reset');
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({
      to: user.email, subject: 'Set your password',
      text: expect.stringContaining('Use this link to set a password for your account so you can sign in.')
    }));
    expect(m.ticket).not.toHaveBeenCalled();
  });
  it('sends guardian setup after an unused temporary password expires', async () => {
    Object.assign(user, { role: 'client_guardian', status: 'PENDING_SETUP', password_hash: null,
      temporary_password_hash: 'expired-hash', temporary_password_expires_at: '2020-01-01T00:00:00Z' });
    expect((await requestPasswordRecoveryEmail({ email: user.email })).outcome).toBe('sent');
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Set your password' }));
    expect(m.ticket).not.toHaveBeenCalled();
  });
  it('blocks SSO before generating a token or sending mail', async () => {
    user.role = 'provider';
    expect((await requestPasswordRecoveryEmail({ email: user.email })).outcome).toBe('sso_required');
    expect(m.token).not.toHaveBeenCalled(); expect(m.send).not.toHaveBeenCalled();
  });
  it('does not bypass SSO when policy lookup fails', async () => {
    m.agencies.mockRejectedValue(new Error('unavailable'));
    await expect(requestPasswordRecoveryEmail({ email: user.email })).rejects.toThrow('unavailable');
    expect(m.token).not.toHaveBeenCalled();
  });
  it('uses the parent tenant for school branding and sender', async () => {
    m.agencies.mockResolvedValue([{ id: 20, slug: 'cedar-grove', name: 'Cedar Grove', organization_type: 'school' }]); m.parent.mockResolvedValue(9); m.agency.mockResolvedValue(tenant);
    await requestPasswordRecoveryEmail({ email: user.email });
    expect(m.identities).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 9, includePlatformDefaults: false }));
  });
  it('does not report a queued or blocked email as sent', async () => {
    m.send.mockResolvedValue({ queued: true, id: 'queue-id' });
    expect((await requestPasswordRecoveryEmail({ email: user.email })).outcome).toBe('failed');
  });
  it('does not fall back to another tenant sender', async () => {
    m.identities.mockResolvedValue([{ id: 12, agency_id: 2, from_email: 'app@other.example' }]);
    expect((await requestPasswordRecoveryEmail({ email: user.email })).outcome).toBe('failed');
    expect(m.send).not.toHaveBeenCalled();
  });
  it('always includes a working reset link even if a saved template omits it', async () => {
    m.template.mockResolvedValue({ body: 'Hello', subject: 'Account access' });
    await requestPasswordRecoveryEmail({ email: user.email });
    expect(m.send.mock.calls[0][0].text).toContain('https://tenant.example/reset-password/reset-token');
    expect(m.send.mock.calls[0][0].text).toContain('You can ignore this email');
    expect(m.send.mock.calls[0][0].html).toContain('open the link and save a new password');
  });
  it('uses the exact profile target and existing token for an admin email', async () => {
    await requestPasswordRecoveryEmail({ targetUser: user, existingTokenResult: { token: 'admin-token' }, generatedByUserId: 3 });
    expect(m.find).not.toHaveBeenCalled(); expect(m.token).not.toHaveBeenCalled();
    expect(m.send.mock.calls[0][0].html).toContain('/reset-password/admin-token');
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ generatedByUserId: 3 }));
  });
  it('records who requested the email, tenant, recipient, sender, and successful delivery', async () => {
    const req = { user: { id: 3, first_name: 'Pat', last_name: 'Admin', email: 'pat@tenant.example' }, originalUrl: '/api/school-portal/20/school-staff/42/issue-reset-link' };
    await requestPasswordRecoveryEmail({ targetUser: user, generatedByUserId: 3, req });
    expect(m.audit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      actionType: 'password_reset_link_sent', userId: 42, agencyId: 9,
      metadata: expect.objectContaining({ performedByUserId: 3, performedByName: 'Pat Admin', performedByEmail: 'pat@tenant.example', requestSource: 'school_portal', email: user.email, deliveryStatus: 'sent', fromEmail: 'app@tenant.example', replyTo: 'technology@tenant.example', communicationId: 7 })
    }), req);
    expect(JSON.stringify(m.audit.mock.calls)).not.toContain('reset-token');
  });
  it('audits a send failure without recording a successful send or exposing the token', async () => {
    m.send.mockRejectedValue(new Error('Send failed reset-token'));
    await requestPasswordRecoveryEmail({ email: user.email });
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect(m.audit.mock.calls[0][0]).toMatchObject({ actionType: 'password_reset_email_failed', agencyId: 9, metadata: { deliveryStatus: 'failed', requestSource: 'public_forgot_password', performedByUserId: null } });
    expect(JSON.stringify(m.audit.mock.calls)).not.toContain('reset-token');
  });
  it('keeps unknown addresses private and sends nothing', async () => {
    m.find.mockResolvedValue(null);
    expect((await requestPasswordRecoveryEmail({ email: 'unknown@example.net' })).outcome).toBe('unknown_user'); expect(m.send).not.toHaveBeenCalled();
  });
});

describe('SchoolCareBridge recovery', () => {
  const school = { id: 20, slug: 'cedar-grove', portal_url: 'cedar-grove-school', name: 'Cedar Grove', organization_type: 'school' };
  beforeEach(() => {
    m.agencies.mockResolvedValue([school]); m.parent.mockResolvedValue(9); m.agency.mockResolvedValue(tenant);
    m.template.mockResolvedValue({ subject: 'ITSCOLLC password reset', body: 'Reset: https://agency.example/old-reset\nPortal: https://agency.example/login' });
  });
  it.each([null, 'schoolcarebridge'])('uses one school reset destination and school branding from surface %s', async surface => {
    const result = await requestPasswordRecoveryEmail({ email: user.email, organizationSlug: school.portal_url, req: { body: { surface } } });
    expect(result.outcome).toBe('sent');
    expect(m.send).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'Cedar Grove: Set your password', fromDisplayNameOverride: 'SchoolCareBridge',
      senderIdentityId: 12, replyToOverride: 'technology@tenant.example', schoolOrganizationId: 20,
      portalEmailBrand: expect.objectContaining({ name: 'SchoolCareBridge', replyTo: 'technology@tenant.example' })
    }));
    const mail = m.send.mock.calls[0][0];
    expect(mail.html).toContain('href="https://schoolcarebridge.org/app/cedar-grove-school/reset-password/reset-token"');
    expect(mail.html).toContain('href="https://schoolcarebridge.org/app/cedar-grove-school"');
    expect(mail.html.match(/href="[^"]*reset-password/g)).toHaveLength(1);
    expect(mail.text).toContain('Your sign-in email: eric@school.example');
    expect(mail.text).not.toContain('agency.example'); expect(mail.html).not.toContain('ITSCOLLC');
    expect(m.template).not.toHaveBeenCalled();
    expect(m.log).toHaveBeenCalledWith(expect.objectContaining({ agencyId: 9, userId: 42 }));
  });
  it('ignores an unrelated requested school and keeps the account’s own school', async () => {
    await requestPasswordRecoveryEmail({ email: user.email, organizationSlug: 'unrelated-school', req: { body: { surface: 'schoolcarebridge' } } });
    const mail = m.send.mock.calls[0][0];
    expect(mail.html).toContain('/app/cedar-grove-school/reset-password/reset-token');
    expect(mail.html).not.toContain('unrelated-school');
  });
  it('uses reset wording for an existing lasting password', async () => {
    user.password_hash = 'existing-hash'; user.status = 'ACTIVE_EMPLOYEE';
    await requestPasswordRecoveryEmail({ email: user.email });
    expect(m.send.mock.calls[0][0].subject).toBe('Cedar Grove: Reset your password');
  });
  it('keeps guardian recovery on the family portal even if requested from a school page', async () => {
    user.role = 'client_guardian';
    await requestPasswordRecoveryEmail({ email: user.email, req: { body: { surface: 'schoolcarebridge' } }, enrollment: {agencyId:9, channel:'counseling'} });
    const mail = m.send.mock.calls[0][0];
    expect(mail.html).toContain('https://auricwell.com/tenant/reset-password/reset-token');
    expect(mail.portalEmailBrand).toBeUndefined();
  });
});
describe('recovery SSO and account restrictions', () => {
  it('recognizes aliased provider roles and explicit password exceptions', () => {
    const orgs = [{ feature_flags: JSON.stringify({ googleSsoEnabled: true, googleSsoRequiredRoles: ['provider_plus'] }) }];
    expect(passwordRecoverySsoState({ role: 'clinical_practice_assistant' }, orgs).ssoRequired).toBe(true);
    expect(passwordRecoverySsoState({ role: 'clinical_practice_assistant', sso_password_override: '1' }, orgs).ssoRequired).toBe(false);
  });
  it.each([{ login_is_group_email: 1 }, { login_is_group_email: '1' }, { is_demo: 1 }])('keeps password recovery available for group and demo accounts %j', user => {
    expect(passwordRecoverySsoState({ role: 'provider', ...user }, [tenant]).ssoRequired).toBe(false);
  });
  it.each([{ status: 'ARCHIVED' }, { status: 'inactive' }, { is_archived: '1' }, { pending_access_locked: 1 }])('preserves access restrictions for %j', (u) => {
    expect(passwordRecoveryRequiresSupport(u)).toBe(true);
  });
});

it('uses an AuricWell password link for clinical enrollment and the tenant link for tutoring',async()=>{
 user.role='client_guardian';m.send.mockResolvedValue({id:'message-id',sent:true});
 await requestPasswordRecoveryEmail({targetUser:user,enrollment:{agencyId:9,channel:'counseling'}});
 expect(m.send).toHaveBeenCalledWith(expect.objectContaining({enrollmentChannel:'counseling',html:expect.stringContaining('https://auricwell.com/tenant/reset-password/reset-token')}));
 m.send.mockClear();
 await requestPasswordRecoveryEmail({targetUser:user,enrollment:{agencyId:9,channel:'tutoring'}});
 expect(m.send).toHaveBeenCalledWith(expect.objectContaining({enrollmentChannel:'tutoring',html:expect.stringContaining('https://tenant.example/reset-password/reset-token')}));
});

it('sends clinical enrollment recovery for the QA family to AuricWell',async()=>{
 user.role='client_guardian';
 m.agencies.mockResolvedValue([{id:450,slug:'auricwell-qa-demo',organization_type:'agency',feature_flags:{qaSandbox:{syntheticOnly:true}}}]);
 await requestPasswordRecoveryEmail({targetUser:user,enrollment:{agencyId:450,channel:'counseling'}});
 expect(m.send).toHaveBeenCalledWith(expect.objectContaining({html:expect.stringContaining('https://auricwell.com/auricwell-qa-demo/reset-password/reset-token')}));
});

it('routes Group Forgot Password only to the recorded personal inbox and never issues a token without it',async()=>{
 Object.assign(user,{role:'provider',status:'ACTIVE_EMPLOYEE',is_active:1,work_email:'individual@tenant.example',email:'individual@tenant.example',login_is_group_email:1,sso_password_override:1,personal_email:'personal@example.net'});
 await requestPasswordRecoveryEmail({email:user.work_email});
 expect(m.send).toHaveBeenCalledWith(expect.objectContaining({to:'personal@example.net',text:expect.stringContaining('individual@tenant.example')}));
 m.send.mockClear();m.token.mockClear();user.personal_email=null;
 expect((await requestPasswordRecoveryEmail({email:user.work_email})).outcome).toBe('no_recipient');expect(m.send).not.toHaveBeenCalled();expect(m.token).not.toHaveBeenCalled();
 user.personal_email=user.work_email;
 expect((await requestPasswordRecoveryEmail({email:user.work_email})).outcome).toBe('no_recipient');expect(m.send).not.toHaveBeenCalled();
});

it('keeps an assigned task destination in the emailed password setup link',async()=>{
 Object.assign(user,{role:'client_guardian',status:'ACTIVE',is_active:1,password_hash:null});
 m.agencies.mockResolvedValue([tenant]);
 await requestPasswordRecoveryEmail({targetUser:user,email:user.email,organizationSlug:'tenant',enrollment:{agencyId:9,clinicalPortal:true,taskClientId:41,taskPanel:'documents'}});
 const message=m.send.mock.calls.at(-1)[0];
 const urls=message.text.match(/https:\/\/[^\s]+/g)||[];
 expect(urls.some(raw=>{const link=new URL(raw);return link.searchParams.get('redirect')==='/tenant/guardian?portal=tenant&panel=documents&clientId=41';})).toBe(true);
});
