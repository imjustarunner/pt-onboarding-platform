import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, shallowMount } from '@vue/test-utils';
import Sidebar from '../UnifiedInboxSidebar.vue';
import List from '../UnifiedConversationList.vue';
import Thread from '../UnifiedConversationThread.vue';
import { isTicketedGroup } from '../../../utils/groupEmailPresentation';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { post: vi.fn(), get: vi.fn() } }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2 }, userAgencies: [] }) }));

const payroll = { id: 21, kind: 'shared', is_ticketed_group: true, group_key: 'payroll', display_name: 'Payroll', from_email: 'payroll@example.org' };
const personal = { id: 31, kind: 'personal', identity_key: 'personal_5', display_name: 'My inbox', from_email: 'sam@example.org' };
let wrapper;
beforeEach(() => vi.clearAllMocks());
afterEach(() => wrapper?.unmount());

describe('Group Email ownership workflow', () => {
  it('keeps a non-SSO personal group mailbox outside department navigation', async () => {
    wrapper = mount(Sidebar, { props: { inboxes: [{ id: null, display_name: 'All inboxes' }, { id: 'group_email', kind: 'virtual', is_ticketed_group: true }, payroll, personal] }, global: { stubs: { PersonalMessageDeliverySettings: true } } });
    const groupNav = wrapper.get('nav[aria-label="Department group email"]');
    expect(groupNav.text()).toContain('Payroll');
    expect(groupNav.get('em').text()).toBe('0');
    expect(wrapper.get('select').text()).toContain('My inbox');
    expect(wrapper.get('select').text()).toContain('Payroll');
    await groupNav.get('button').trigger('click');
    expect(wrapper.emitted('update:selectedInboxId')).toEqual([[21]]);
    expect(isTicketedGroup({ ...personal, is_ticketed_group: true })).toBe(false);
    expect(isTicketedGroup({ ...payroll, is_ticketed_group: '0' })).toBe(false);
    expect(wrapper.findAll('button').some(button => /^Tickets$|^My tickets$/i.test(button.text()))).toBe(false);
  });

  it('preserves separate department tickets for the same provider thread', () => {
    wrapper = shallowMount(List, { props: { conversations: [
      { ...payroll, id: 1, agency_id: 2, channel: 'email', external_thread_id: 'thread-1', support_ticket_id: 7, ticket_replied: true },
      { ...payroll, id: 2, group_key: 'billing', agency_id: 2, channel: 'email', external_thread_id: 'thread-1', support_ticket_id: 8, is_unread: true }
    ] } });
    expect(wrapper.findAll('.uc-list-items > li')).toHaveLength(2);
    expect(wrapper.text()).toContain('Ticket #7');
    expect(wrapper.text()).toContain('Replied');
    expect(wrapper.text()).toContain('Available to claim');
  });

  it('assigns the same email through shared work controls and opens its canonical reply composer', async () => {
    const conversation = { ...payroll, id: 41, agency_id: 2, channel: 'email', support_ticket_id: 7, can_claim_ticket: true, ticket_status: 'open', inbox_from_email: payroll.from_email };
    const work = { conversationId: 41, ticketId: 7, ownerUserId: null, status: 'needs_reply', activityId: '90', revision: 'a'.repeat(64),
      allowedStatuses: ['needs_reply','waiting_on_them','resolved'], canClaim: true, canAssign: true, canResolve: true, canReview: true,
      review: { isCurrent: false, reviewedAt: null } };
    api.get.mockResolvedValue({ data: { work, assignees: [{ id: 5, name: 'Synthetic reviewer' }] } });
    api.post.mockResolvedValue({ data: { work: { ...work, ownerUserId: 5, canClaim: false, revision: 'b'.repeat(64) },
      assignees: [{ id: 5, name: 'Synthetic reviewer' }] } });
    wrapper = mount(Thread, { props: { detail: { conversation, messages: [], context: {}, emailWorkActivityId: '90' }, agencyId: 2,
      viewerId: 5, organizationSlug: 'agency-two' } });
    await flushPromises();
    expect(wrapper.find('textarea').exists()).toBe(false);
    expect(wrapper.text()).toContain('Personal review is separate from read state, assignment, and response status.');
    expect(api.post).not.toHaveBeenCalled();
    expect(wrapper.findAll('button').some(button => ['Archive', 'Snooze'].includes(button.text()))).toBe(false);
    await wrapper.findAll('button').find(button => button.text() === 'Assign to me').trigger('click');
    await flushPromises();
    expect(api.post).toHaveBeenCalledExactlyOnceWith('/communications/conversations/41/work',
      { action: 'claim', expectedRevision: 'a'.repeat(64) }, { skipGlobalLoading: true });
    expect(wrapper.emitted('refresh')).toHaveLength(1);
    await wrapper.findAll('button').find(button => button.text() === 'Reply to email').trigger('click');
    expect(wrapper.emitted('open-ticket')).toEqual([[7]]);
    expect(wrapper.findAll('button').some(button => button.text() === 'Claim ticket')).toBe(false);
    expect(wrapper.text()).toContain('Assigned to you');
    expect(conversation.support_ticket_id).toBe(7);
    await wrapper.findAll('button').find(button => button.text() === 'Mark unread').trigger('click');
    expect(wrapper.emitted('patch')).toEqual([[{ markUnread: true }]]);
  });

  it('shows newest email first and ranks thread search by sender and body', async () => {
    wrapper = mount(Thread, { props: { detail: {
      conversation: { ...payroll, id: 41, agency_id: 2, channel: 'email', support_ticket_id: 7 },
      messages: [
        { id: 1, sent_at: '2026-11-20T20:00:00Z', from: { name: 'Taylor' }, body_text: 'Latest reply' },
        { id: 2, sent_at: '2026-11-20T19:00:00Z', body_text: 'Older reply about receipts' }
      ]
    } } });
    expect(wrapper.findAll('.uc-msg .conversation-email-text').map(message => message.text())).toEqual(['Latest reply', 'Older reply about receipts']);
    await wrapper.get('[aria-label="Search this email thread"]').trigger('click');
    const search = wrapper.get('input[type="search"]');
    await search.setValue('reply reciepts');
    expect(wrapper.findAll('.uc-msg .conversation-email-text').map(message => message.text())).toEqual(['Older reply about receipts']);
    await search.setValue('Taylor');
    expect(wrapper.findAll('.uc-msg .conversation-email-text').map(message => message.text())).toEqual(['Latest reply']);
  });
});

it('shows two distinct school destinations and per-folder unread counts',()=>{
 wrapper=mount(Sidebar,{props:{inboxes:[{id:12,kind:'shared',identity_key:'schools',group_key:'schools',is_group_email:true},{id:4,kind:'shared',identity_key:'schoolreply',group_key:'schools',is_group_email:true},{id:'school_groups',kind:'virtual',identity_key:'school_groups'}],attention:{unreadByInbox:{12:3},unreadViews:{school_groups:7}}},global:{stubs:{PersonalMessageDeliverySettings:true}}});
 const buttons=wrapper.get('nav[aria-label="Department group email"]').findAll('button');
 expect(buttons).toHaveLength(2);expect(buttons[0].text()).toContain('Schools@');expect(buttons[0].get('em').text()).toBe('3');
 expect(buttons[1].text()).toContain('School groups');expect(buttons[1].get('em').text()).toBe('7');
});
it('keeps the list rendered while updating',()=>{
 wrapper=shallowMount(List,{props:{conversations:[{id:1,subject:'Still readable'}],loading:true}});
 expect(wrapper.findAll('.uc-list-items > li')).toHaveLength(1);expect(wrapper.get('[role="status"]').text()).toBe('Updating…');
});
