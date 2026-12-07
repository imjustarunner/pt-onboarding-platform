import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ query: vi.fn(), user: vi.fn(), agencies: vi.fn(), access: vi.fn(), ready: vi.fn(),
  groupKey: vi.fn(), groupAccess: vi.fn(), reminderNumber: vi.fn(), number: vi.fn() }));
vi.mock('../../config/database.js', () => ({ default: { execute: m.query } }));
vi.mock('../../models/User.model.js', () => ({ default: { findById: m.user, getAgencies: m.agencies } }));
vi.mock('../agencyAccessProfiles.service.js', () => ({ readAgencyAccess: m.access, accessProfileSchemaReady: m.ready }));
vi.mock('../departmentalGroupAccess.service.js', () => ({ groupKeyForIdentity: m.groupKey, canAccessDepartmentalGroup: m.groupAccess }));
vi.mock('../sharedCareNumber.service.js', () => ({ configuredReminderNumberId: m.reminderNumber }));
vi.mock('../../models/PhoneNumber.model.js', () => ({ default: { findById: m.number } }));
import { requireConversationAccess, conversationAccessMiddleware } from '../communicationAccess.service.js';
import { currentAccessAgencyId, runWithAgencyAccess, userInCurrentAgency } from '../../utils/agencyAccessContext.js';

let conversation, authored, groupMember, assigned;
beforeEach(() => {
  vi.resetAllMocks();
  conversation = { id: 9001, agency_id: 202, channel: 'email', inbox_kind: 'shared', inbox_owner_user_id: null,
    inbox_identity_key: 'synthetic_shared', inbox_from_email: 'team@example.com', owner_user_id: 99 };
  authored = false; groupMember = false; assigned = false;
  m.user.mockImplementation(async id => ({ id, role: 'support', is_active: 1 }));
  m.agencies.mockResolvedValue([{ id: 101 }, { id: 202 }]);
  m.ready.mockResolvedValue(true);
  m.access.mockImplementation(async (_id, agencyId) => ({ role: agencyId === 101 ? 'support' : 'provider', permissions: {} }));
  m.groupKey.mockReturnValue(null); m.groupAccess.mockResolvedValue(false);
  m.reminderNumber.mockResolvedValue(null);
  m.query.mockImplementation(async sql => {
    if (sql.includes('SELECT c.*, CASE WHEN')) return [[conversation]];
    if (sql.includes('FROM managed_workspace_groups')) return [groupMember ? [{ allowed: 1 }] : []];
    if (sql.includes('author_user_id')) return [authored ? [{ id: 7001 }] : []];
    if (sql.startsWith('SELECT c.id FROM communication_conversations')) return [assigned ? [{ id: 9001 }] : []];
    return [[]];
  });
});

describe('conversation access uses current resource authority', () => {
  it.each(['is_unknown_sender','routing_review_required'])('holds %s mail even for an old owner, author or group member',async flag=>{
    conversation[flag]=1;conversation.owner_user_id=51;authored=true;groupMember=true;
    m.groupKey.mockReturnValue('billing');m.groupAccess.mockResolvedValue(true);
    await expect(requireConversationAccess({id:51,role:'support',scopedAgencyId:101},9001)).rejects.toMatchObject({status:404});
    expect(m.groupAccess).not.toHaveBeenCalled();
    m.access.mockResolvedValue({role:'support',permissions:{}});
    await expect(requireConversationAccess({id:51,role:'provider',scopedAgencyId:101},9001)).resolves.toBe(conversation);
  });
  it('denies role A privileges on an unassigned shared resource in B', async () => {
    await expect(requireConversationAccess({ id: 51, role: 'support', scopedAgencyId: 101 }, 9001)).rejects.toMatchObject({ status: 404 });
    expect(m.access).toHaveBeenCalledWith(51, 202);
  });
  it('allows actual B support independent of a provider role selected in A', async () => {
    m.access.mockResolvedValue({ role: 'support', permissions: {} });
    await expect(requireConversationAccess({ id: 51, role: 'provider', scopedAgencyId: 101 }, 9001)).resolves.toBe(conversation);
  });
  it('keeps personal mail private from support and verified global administrators', async () => {
    conversation.inbox_kind = 'personal'; conversation.inbox_owner_user_id = 99;
    for (const role of ['support', 'admin', 'super_admin']) {
      m.user.mockResolvedValue({ id: 51, role, is_active: 1 });
      await expect(requireConversationAccess({ id: 51, role }, 9001)).rejects.toMatchObject({ status: 404 });
    }
    expect(m.user).not.toHaveBeenCalled();
  });
  it('preserves the personal mailbox owner with active resource access', async () => {
    conversation.inbox_kind = 'personal'; conversation.inbox_owner_user_id = 51;
    await expect(requireConversationAccess({ id: 51, role: 'support', scopedAgencyId: 101 }, 9001)).resolves.toBe(conversation);
  });
  it('denies former ownership after resource-company access is revoked', async () => {
    conversation.owner_user_id = 51; m.access.mockResolvedValue(null);
    await expect(requireConversationAccess({ id: 51, role: 'support' }, 9001)).rejects.toMatchObject({ status: 404 });
  });
  it('preserves departmental policy without substituting a broad support role', async () => {
    m.groupKey.mockReturnValue('billing'); m.access.mockResolvedValue({ role: 'support', permissions: {} });
    await expect(requireConversationAccess({ id: 51, role: 'support' }, 9001)).rejects.toMatchObject({ status: 404 });
    m.groupAccess.mockResolvedValue(true);
    await expect(requireConversationAccess({ id: 51, role: 'support' }, 9001)).resolves.toBe(conversation);
    expect(m.groupAccess).toHaveBeenCalledWith({ agencyId: 202, userId: 51, groupKey: 'billing' });
  });
  it('preserves an explicit managed-group participant grant', async () => {
    groupMember = true;
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001)).resolves.toBe(conversation);
  });
  it('preserves existing own-work and authored-message access within current tenant rights', async () => {
    conversation.owner_user_id = 51;
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001)).resolves.toBe(conversation);
    conversation.owner_user_id = 99; authored = true;
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001)).resolves.toBe(conversation);
  });
  it('keeps Quick View personal even for an actual company administrator', async () => {
    m.access.mockResolvedValue({ role: 'admin', permissions: {} });
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001, { restrictBroadMailboxRole: true })).rejects.toMatchObject({ status: 404 });
    conversation.owner_user_id = 51;
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001, { restrictBroadMailboxRole: true })).resolves.toBe(conversation);
  });
  it('preserves Quick View actual departmental grants while limiting its broad mailbox role', async () => {
    m.access.mockResolvedValue({ role: 'admin', permissions: { has_billing_access: true } });
    m.groupKey.mockReturnValue('billing'); m.groupAccess.mockResolvedValue(true);
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001,
      { restrictBroadMailboxRole: true })).resolves.toBe(conversation);
    m.groupAccess.mockResolvedValue(false);
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001,
      { restrictBroadMailboxRole: true })).rejects.toMatchObject({ status: 404 });
  });
  it('intersects a demo department ceiling with real current department rights', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    m.access.mockResolvedValue({ role: 'admin', permissions: { has_billing_access: true } });
    m.groupKey.mockReturnValue('billing'); m.groupAccess.mockResolvedValue(true);
    await expect(requireConversationAccess({ id: 51, role: 'provider', demoMode: true }, 9001))
      .rejects.toMatchObject({ status: 404 });
    expect(m.groupAccess).not.toHaveBeenCalled();
    await expect(requireConversationAccess({ id: 51, role: 'provider', demoMode: true, has_billing_access: true }, 9001))
      .resolves.toBe(conversation);
    m.groupAccess.mockResolvedValue(false);
    await expect(requireConversationAccess({ id: 51, role: 'provider', demoMode: true, has_billing_access: true }, 9001))
      .rejects.toMatchObject({ status: 404 });
  });
  it('retains assigned SMS access without adding a broad mailbox role', async () => {
    conversation.channel = 'sms'; conversation.inbox_kind = null; assigned = true;
    await expect(requireConversationAccess({ id: 51, role: 'provider' }, 9001, { restrictBroadMailboxRole: true })).resolves.toBe(conversation);
  });
  it('keeps the pre-existing agency-set boundary for nondepartmental shared resources', async () => {
    m.access.mockResolvedValue({ role: 'support', permissions: {} });
    m.agencies.mockResolvedValue([{ id: 101 }]);
    await expect(requireConversationAccess({ id: 51, role: 'support' }, 9001)).rejects.toMatchObject({ status: 404 });
  });
  it('binds downstream commands and nested user reads to B without mutating an outer A context', async () => {
    conversation.owner_user_id = 51;
    const req = { user: { id: 51, role: 'support', scopedAgencyId: 101 }, params: { id: '9001' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await runWithAgencyAccess(101, async () => {
      await conversationAccessMiddleware(req, res, async error => {
        expect(error).toBeUndefined();
        expect(currentAccessAgencyId()).toBe(202);
        expect(req.user).toMatchObject({ role: 'provider', scopedAgencyId: 202 });
        expect((await userInCurrentAgency({ id: 51, role: 'support' })).role).toBe('provider');
      });
      expect(currentAccessAgencyId()).toBe(101);
    });
    expect(req.communicationConversation).toBe(conversation);
    expect(res.status).not.toHaveBeenCalled();
  });
  it('returns a denial without calling a downstream action when current access is gone', async () => {
    m.access.mockResolvedValue(null);
    const req = { user: { id: 51, role: 'support' }, params: { id: '9001' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() }, next = vi.fn();
    await conversationAccessMiddleware(req, res, next);
    expect(res.status).toHaveBeenCalledWith(404); expect(next).not.toHaveBeenCalled();
  });
  it('does not regain underlying global-admin authority in a nested read by a narrowed demo', async () => {
    conversation.owner_user_id = 51;
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    m.access.mockResolvedValue({ role: 'admin', permissions: { has_billing_access: true } });
    const req = { user: { id: 51, role: 'provider', demoMode: true }, params: { id: '9001' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await conversationAccessMiddleware(req, res, async error => {
      expect(error).toBeUndefined();
      expect(req.user).toMatchObject({ role: 'provider', has_billing_access: false });
      expect(await userInCurrentAgency({ id: 51, role: 'super_admin', has_billing_access: true }))
        .toMatchObject({ role: 'provider', effectiveRole: 'provider', has_billing_access: false });
    });
    expect(res.status).not.toHaveBeenCalled();
  });
  it('does not recover raw hiring/outreach flags in a demo when profile rollout is disabled', async () => {
    conversation.owner_user_id = 51; m.ready.mockResolvedValue(false);
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1, has_hiring_access: 1, has_outreach_access: 1 });
    m.query.mockResolvedValueOnce([[conversation]]).mockResolvedValueOnce([[{ agency_role: 'admin', has_billing_access: 1 }]]);
    const req = { user: { id: 51, role: 'provider', demoMode: true, has_hiring_access: false }, params: { id: '9001' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await conversationAccessMiddleware(req, res, async error => {
      expect(error).toBeUndefined();
      expect(await userInCurrentAgency({ id: 51, role: 'super_admin', has_hiring_access: 1, has_outreach_access: 1 }))
        .toMatchObject({ role: 'provider', has_hiring_access: false, has_outreach_access: false, has_billing_access: false });
    });
    expect(res.status).not.toHaveBeenCalled();
  });
  it('preserves deliberate global-admin handling through the resource middleware', async () => {
    m.user.mockResolvedValue({ id: 51, role: 'super_admin', is_active: 1 });
    const req = { user: { id: 51, role: 'super_admin' }, params: { id: '9001' } };
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await conversationAccessMiddleware(req, res, async error => {
      expect(error).toBeUndefined();
      expect(req.user.role).toBe('super_admin');
      expect((await userInCurrentAgency({ id: 51, role: 'super_admin' })).role).toBe('super_admin');
    });
    expect(res.status).not.toHaveBeenCalled();
  });
});
