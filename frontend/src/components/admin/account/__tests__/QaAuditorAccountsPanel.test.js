import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import QaAuditorAccountsPanel from '../QaAuditorAccountsPanel.vue';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();

vi.mock('../../../../services/api', () => ({
  default: {
    get: (...args) => mockGet(...args),
    post: (...args) => mockPost(...args),
    patch: (...args) => mockPatch(...args)
  }
}));

describe('QaAuditorAccountsPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGet.mockResolvedValue({
      data: {
        accounts: [
          {
            id: 7,
            userId: 9001,
            firstName: 'Jordan',
            lastName: 'QA',
            email: 'jordan.qa@example.com',
            agencyId: 450,
            agencyName: 'AuricWell QA Demo',
            status: 'active',
            effectiveActive: true,
            scopes: { clinical: true, billing: true, payroll: false, scheduling: true, communications: false },
            grantedAt: '2026-12-12T10:00:00Z',
            expiresAt: '2027-03-12T10:00:00Z',
            lastLoginAt: '2026-12-12T11:00:00Z',
            lastUsedAt: '2026-12-12T11:05:00Z',
            notes: 'Initial review'
          }
        ]
      }
    });
  });

  it('renders provisioned QA Auditors and supports inline Edit / Renew + Immediate Revoke', async () => {
    mockPatch.mockResolvedValueOnce({ data: { account: { id: 7 } } });
    mockPost.mockResolvedValueOnce({ data: { account: { id: 7, status: 'revoked' } } });

    const wrapper = mount(QaAuditorAccountsPanel);
    await flushPromises();

    expect(wrapper.text()).toContain('Jordan QA');
    expect(wrapper.text()).toContain('AuricWell QA Demo (#450)');

    // Open Edit / Renew
    const editBtn = wrapper.findAll('button').find((b) => b.text() === 'Edit / Renew');
    await editBtn.trigger('click');
    await wrapper.find('form.qa-edit-form').trigger('submit.prevent');
    await flushPromises();
    expect(mockPatch).toHaveBeenCalledWith('/qa-auditor-accounts/7', expect.objectContaining({
      expiresInDays: 90,
      scopes: expect.objectContaining({ clinical: true, billing: true })
    }));

    // Immediate Revoke
    const revokeBtn = wrapper.findAll('button').find((b) => b.text() === 'Revoke Immediately');
    await revokeBtn.trigger('click');
    await flushPromises();
    expect(mockPost).toHaveBeenCalledWith('/qa-auditor-accounts/7/revoke', { reason: 'Revoked by administrator' });
  });

  it('masks one-time setup link by default after provisioning and allows Dismiss & Clear', async () => {
    mockPost.mockResolvedValueOnce({
      data: {
        setupPath: '/initial-setup/secret-token-value-123456',
        setupTokenExpiresAt: '2026-12-15T10:00:00Z'
      }
    });

    const wrapper = mount(QaAuditorAccountsPanel);
    await flushPromises();

    const provisionBtn = wrapper.findAll('button').find((b) => b.text() === 'Provision QA Auditor');
    await provisionBtn.trigger('click');
    const inputs = wrapper.findAll('form.qa-create-form input');
    await inputs[0].setValue('Alex');
    await inputs[1].setValue('Auditor');
    await inputs[2].setValue('alex.auditor@example.com');
    await wrapper.find('form.qa-create-form').trigger('submit.prevent');
    await flushPromises();

    const notice = wrapper.find('[data-testid="qa-setup-notice"]');
    expect(notice.exists()).toBe(true);
    expect(notice.text()).toContain('/initial-setup/••••••••••••••••');
    expect(notice.text()).not.toContain('secret-token-value-123456');

    const dismissBtn = notice.findAll('button').find((b) => b.text().includes('Dismiss'));
    await dismissBtn.trigger('click');
    expect(wrapper.find('[data-testid="qa-setup-notice"]').exists()).toBe(false);
  });
});
