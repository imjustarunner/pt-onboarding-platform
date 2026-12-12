import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import QaAuditorBanner from '../QaAuditorBanner.vue';
import { isQaAuditorAllowedRequest, isQaAuditorUser } from '../../../utils/qaAuditor.js';

describe('QaAuditorBanner & QA Auditor frontend helpers', () => {
  it('displays the persistent QA Auditor · Read Only indicator and Agency 450 label for QA Auditor users', () => {
    const wrapper = mount(QaAuditorBanner, {
      props: {
        user: {
          id: 9001,
          role: 'qa_auditor',
          isQaAuditor: true,
          qaAuditorReadOnly: true,
          qaAuditor: {
            agencyId: 450,
            agencyName: 'AuricWell QA Demo',
            expiresAt: '2027-03-12T00:00:00.000Z'
          }
        }
      }
    });

    expect(wrapper.find('[data-testid="qa-auditor-banner"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('QA Auditor · Read Only');
    expect(wrapper.text()).toContain('AuricWell QA Demo (Agency #450)');
    wrapper.unmount();
  });

  it('does not render for ordinary users', () => {
    const wrapper = mount(QaAuditorBanner, {
      props: { user: { id: 10, role: 'provider' } }
    });
    expect(wrapper.find('[data-testid="qa-auditor-banner"]').exists()).toBe(false);
    wrapper.unmount();
  });

  it('client-side request guard permits GET/HEAD and session POSTs while blocking mutations', () => {
    expect(isQaAuditorUser({ role: 'qa_auditor' })).toBe(true);
    expect(isQaAuditorUser({ role: 'provider' })).toBe(false);
    expect(isQaAuditorAllowedRequest('GET', '/clients')).toBe(true);
    expect(isQaAuditorAllowedRequest('POST', '/auth/logout')).toBe(true);
    expect(isQaAuditorAllowedRequest('POST', '/auth/session-activity')).toBe(true);
    expect(isQaAuditorAllowedRequest('POST', '/clients')).toBe(false);
    expect(isQaAuditorAllowedRequest('PUT', '/medical-billing/claims/55')).toBe(false);
    expect(isQaAuditorAllowedRequest('DELETE', '/appointments/12')).toBe(false);
  });
});
