import { mount, flushPromises } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import AgencyFaxInbox from '../AgencyFaxInbox.vue';
const received = { id: 'fax-one', data: { direction: 'received', supportTicketId: 31, status: 'received' } };
it('opens the support ticket and reviewed intake for the same received fax, then the saved client', async () => {
  const state = { number: '+17195550101', canReceive: true, canSend: false, practiceId: 'practice-one', agencyId: 7, records: [received] };
  const request = vi.fn().mockResolvedValue(state);
  const wrapper = mount(AgencyFaxInbox, { props: { base: '/inbox', request, workflowLinks: true } });
  await flushPromises();
  expect(wrapper.get('a').attributes('href')).toBe('/tickets?ticketId=31&agencyId=7');
  expect(wrapper.findAll('a')[1].attributes('href')).toContain('faxId=fax-one');
  expect(wrapper.text()).toContain('Confirm a received test fax');
  request.mockResolvedValue({ ...state, records: [{ ...received, data: { ...received.data, clientId: 42 } }] });
  await wrapper.findAll('button').find(b => b.text() === 'Refresh').trigger('click'); await flushPromises();
  expect(wrapper.findAll('a')[1].attributes('href')).toBe('/admin/clients/42');
  wrapper.unmount();
});
it('does not expose staff-app intake links in the standalone practice workspace', async () => {
  const request = vi.fn().mockResolvedValue({ number: '', records: [received] });
  const wrapper = mount(AgencyFaxInbox, { props: { base: '/inbox', request } }); await flushPromises();
  expect(wrapper.findAll('a')).toHaveLength(0); expect(wrapper.text()).toContain('Support ticket #31'); wrapper.unmount();
});
