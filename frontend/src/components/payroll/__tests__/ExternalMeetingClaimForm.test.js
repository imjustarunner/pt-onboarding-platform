import { beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
vi.mock('../../../services/api', () => ({ default: { post: vi.fn() } }));
import api from '../../../services/api';
import ExternalMeetingClaimForm from '../ExternalMeetingClaimForm.vue';
beforeEach(() => vi.resetAllMocks());
async function fill(wrapper) {
  const selects = wrapper.findAll('select'), times = wrapper.findAll('input[type="time"]');
  await selects[0].setValue('7'); await wrapper.find('input[type="date"]').setValue('2026-12-03');
  await times[0].setValue('19:17'); await times[1].setValue('19:57');
  await wrapper.find('textarea').setValue('App updates and room reservation/scheduling');
}
const render = () => mount(ExternalMeetingClaimForm, { props: { agencyId: 2, users: [{ id: 7, first_name: 'Aunya', last_name: 'Example' }] } });
it('submits a manual meeting using the employee’s assigned pay category and shows the exact receipt', async () => {
  api.post.mockResolvedValue({ data: { claimId: 44, totalMinutes: 40, hourlyRate: 30, estimatedAmount: 20 } });
  const wrapper = render(); await fill(wrapper); await wrapper.find('form').trigger('submit'); await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/payroll/users/7/external-meetings', expect.objectContaining({ agencyId: 2, rateType: 'admin_time', startTime: '19:17', endTime: '19:57' }));
  expect(wrapper.text()).toContain('40 minutes'); expect(wrapper.text()).toContain('Claim #44');
  expect(wrapper.emitted('created')).toHaveLength(1);
});
it('retries an uncertain response with the same request and locks edits to avoid duplicate claims', async () => {
  api.post.mockRejectedValueOnce(new Error('Synthetic connection lost')).mockResolvedValueOnce({ data: { claimId: 44, totalMinutes: 40, hourlyRate: 30, estimatedAmount: 20 } });
  const wrapper = render(); await fill(wrapper); await wrapper.find('form').trigger('submit'); await flushPromises();
  expect(wrapper.find('textarea').attributes('disabled')).toBeDefined();
  await wrapper.find('form').trigger('submit'); await flushPromises();
  expect(api.post.mock.calls[0]).toEqual(api.post.mock.calls[1]);
  expect(wrapper.text()).toContain('Claim #44');
});
it('clears the old company’s receipt and request when the company changes', async () => {
  let resolve;
  api.post.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const wrapper = render(); await fill(wrapper); await wrapper.find('form').trigger('submit');
  await wrapper.setProps({ agencyId: 6 });
  resolve({ data: { claimId: 44, totalMinutes: 40, hourlyRate: 30, estimatedAmount: 20 } }); await flushPromises();
  expect(wrapper.text()).not.toContain('Claim #44'); expect(wrapper.emitted('created')).toBeUndefined();
});
