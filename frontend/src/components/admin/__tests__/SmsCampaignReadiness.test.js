import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
import api from '../../../services/api';
import SmsCampaignReadiness from '../SmsCampaignReadiness.vue';
import SmsCombinedVerbalApproval from '../SmsCombinedVerbalApproval.vue';
beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockImplementation(async (url) => ({ data: url.endsWith('/registrations')
    ? [{ numberId: 3, phoneNumber: '+13035550100', registration: { purposes: ['care', 'reminders'] } }]
    : [{ id: 4, phone_last_four: '0101', signer_role: 'guardian', signed_at: '2026-01-01', expires_at: '2026-12-31' }] }));
  api.post.mockResolvedValue({ data: {} });
});
describe('signed consent administration', () => {
  it('requires explicit evidence review before activation', async () => {
    const wrapper = mount(SmsCampaignReadiness, { props: { agencyId: 2 } });
    await flushPromises(); await wrapper.get('select').setValue(3);
    const activate = wrapper.findAll('button').find(button => button.text() === 'Approve choices and activate');
    expect(activate.attributes('disabled')).toBeDefined();
    await wrapper.get('tbody input[type=checkbox]').setValue(true);
    await activate.trigger('click'); await flushPromises();
    expect(api.post).toHaveBeenCalledWith('/sms-numbers/agency/2/consent-requests/4/review', { signerVerified: true });
  });
  it('can refresh signatures without creating or sending anything', async () => {
    const wrapper = mount(SmsCampaignReadiness, { props: { agencyId: 2 } });
    await flushPromises(); await wrapper.get('select').setValue(3);
    await wrapper.findAll('button').find(button => button.text() === 'Refresh consent status').trigger('click');
    await flushPromises();
    expect(api.get.mock.calls.filter(([url]) => url.endsWith('/consent-requests'))).toHaveLength(2);
    expect(api.post).not.toHaveBeenCalled();
  });
});

it('records the approved disclosure for both lines only after explicit review', async () => {
  const review = {
    campaignId: 'synthetic', version: '2026-11-28.2', revision: 'current-review', approved: false,
    disclosure: 'Synthetic consent for both lines.',
    numbers: [{ numberId: 3, purpose: 'reminders', phoneNumber: '+13035550100' },
      { numberId: 5, purpose: 'care', phoneNumber: '+13035550101' }]
  };
  api.get.mockResolvedValue({ data: review });
  api.put.mockResolvedValue({ data: { ...review, approved: true } });
  const wrapper = mount(SmsCombinedVerbalApproval, { props: { agencyId: 2 } });
  wrapper.get('details').element.open = true;
  await wrapper.get('details').trigger('toggle');
  await flushPromises();
  expect(wrapper.get('blockquote').text()).toBe(review.disclosure);
  expect(wrapper.text()).toContain('Appointment reminders · +13035550100');
  expect(wrapper.text()).toContain('Provider texting · +13035550101');
  expect(wrapper.get('button[type=submit]').element.disabled).toBe(true);
  await wrapper.get('input').setValue(true);
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(api.put).toHaveBeenCalledOnce();
  expect(api.put).toHaveBeenCalledWith('/sms-numbers/agency/2/combined-verbal-approval', { verified: true, revision: review.revision });
  expect(wrapper.text()).toContain('Approval is recorded for both numbers');
  wrapper.unmount();
});
