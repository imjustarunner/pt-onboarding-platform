import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import Panel from '../UnifiedContextPanel.vue';
import api from '../../../services/api';

vi.mock('vue-router', () => ({ useRoute: () => ({ params: {} }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../../services/api', () => ({ default: { post: vi.fn(), get: vi.fn() } }));
let wrapper;
const detail = (channel, extra = {}, ticket = null) => ({
  conversation: { id: 11, channel, status: 'needs_reply', priority: 'normal', ...extra },
  context: { linkedTo: { school: { id: 7, name: 'Synthetic School' }, ticket } }
});
const button = text => wrapper.findAll('button').find(b => b.text() === text);
beforeEach(() => { vi.clearAllMocks(); api.post.mockResolvedValue({ data: { ticket: { id: 20 }, created: true } }); });
afterEach(() => wrapper?.unmount());

it('uses the email thread itself without offering a separate ticket creation step', () => {
  wrapper = mount(Panel, { props: { detail: detail('email'), agencyId: 2 } });
  expect(wrapper.text()).not.toMatch(/Create (Support |Follow-up )?Ticket/i);
  expect(api.post).not.toHaveBeenCalled();
});

it('preserves the existing nonemail action but removes its stale form when switching to email', async () => {
  wrapper = mount(Panel, { props: { detail: detail('sms'), agencyId: 2 } });
  await button('Create Support Ticket').trigger('click');
  expect(button('Create ticket')).toBeTruthy();
  await wrapper.setProps({ detail: detail('email', { id: 12 }) });
  expect(button('Create ticket')).toBeUndefined();
  expect(button('Create Support Ticket')).toBeUndefined();
  expect(api.post).not.toHaveBeenCalled();
});

it('still creates an intentional nonemail support ticket through the existing authorized endpoint', async () => {
  wrapper = mount(Panel, { props: { detail: detail('sms'), agencyId: 2 } });
  await button('Create Support Ticket').trigger('click');
  await wrapper.find('textarea').setValue('Synthetic support request');
  await button('Create ticket').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/communications/conversations/11/actions/create-ticket', {
    question: 'Synthetic support request', schoolOrganizationId: 7
  });
  expect(wrapper.text()).toContain('Ticket #20 created');
});

it('keeps genuine email ticket controls in the existing ticket while allowing legacy related email status changes', async () => {
  wrapper = mount(Panel, { props: { detail: detail('email', { support_ticket_id: 20, ticket_relationship: 'email_workflow' },
    { id: 20, status: 'open', relationship: 'email_workflow' }), agencyId: 2 } });
  expect(wrapper.findAll('select').every(select => select.element.disabled)).toBe(true);
  expect(button('Open Ticket')).toBeTruthy();
  await wrapper.setProps({ detail: detail('email', { support_ticket_id: 21, ticket_relationship: 'related_followup' },
    { id: 21, status: 'open', relationship: 'related_followup' }) });
  expect(wrapper.findAll('select').every(select => !select.element.disabled)).toBe(true);
  await wrapper.find('select').setValue('resolved');
  expect(wrapper.emitted('patch').at(-1)).toEqual([{ status: 'resolved' }]);
  expect(wrapper.text()).toContain('Related ticket');
  expect(button('Create Support Ticket')).toBeUndefined();
});
