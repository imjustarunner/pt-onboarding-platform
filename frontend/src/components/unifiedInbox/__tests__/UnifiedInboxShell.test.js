import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useSessionLockStore } from '../../../store/sessionLock';
import { clearUnifiedInboxCache } from '../../../utils/unifiedInboxCache';
import Shell from '../UnifiedInboxShell.vue';
import api from '../../../services/api';
vi.mock('../../../services/api', () => ({ default: { post: vi.fn(), get: vi.fn(), patch: vi.fn() } }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => ({ currentAgency: { id: 2 } }) }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => ({ user: { id: 5 } }) }));
const navigation=vi.hoisted(()=>({params:{},query:{}}));
vi.mock('vue-router', () => ({ useRoute: () => navigation, useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
let wrapper;
beforeEach(() => {
  setActivePinia(createPinia());
  vi.clearAllMocks();
  clearUnifiedInboxCache();
  navigation.query={};
  api.get.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: {} });
  api.patch.mockResolvedValue({ data: {} });
});
afterEach(() => { wrapper?.unmount(); vi.useRealTimers(); vi.restoreAllMocks(); });
const render = async () => { wrapper = shallowMount(Shell, { props: { agencyId: 2 } }); await flushPromises(); };
describe('conversation switching', () => {
  it('reopens the requested conversation when its agency becomes current', async () => {
    navigation.query = { conversationId: '42', agencyId: '3' };
    api.get.mockImplementation(async url => ({ data: url.endsWith('/42')
      ? { conversation: { id: 42, channel: 'email' }, messages: [] } : {} }));
    await render();
    expect(api.get.mock.calls.some(([url]) => url.endsWith('/42'))).toBe(false);
    await wrapper.setProps({ agencyId: 3 });
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/communications/conversations/42',
      expect.objectContaining({ params: { agencyId: 3, markRead: 0 } }));
    expect(wrapper.findComponent({ name: 'UnifiedConversationThread' }).props('detail').conversation.id).toBe(42);
  });
  it('requests a deep-linked body before auxiliary controls and keeps the list usable while detail is pending', async () => {
    navigation.query = { conversationId: '42', agencyId: '2' };
    let releaseDetail;
    const order = [];
    api.get.mockImplementation(url => {
      order.push(url);
      if (url === '/communications/conversations/42') return new Promise(resolve => { releaseDetail = resolve; });
      return Promise.resolve({ data: url === '/communications/conversations' ? { conversations: [{id: 42}] } : {} });
    });
    await render();
    expect(order[0]).toBe('/communications/conversations/42');
    expect(order.filter(url => url === '/communications/conversations/42')).toHaveLength(1);
    expect(order).not.toContain('/communications/conversations');
    await vi.waitFor(() => expect(wrapper.findComponent({ name: 'UnifiedConversationList' }).props('conversations')).toHaveLength(1));
    releaseDetail({ data: { conversation: { id: 42, channel: 'email' }, messages: [] } });
    await flushPromises();
    expect(order).toContain('/communications/attention-summary');
    expect(order).toContain('/communications/prefs');
  });
  it('loads existing conversations while mailbox provisioning is still pending', async () => {
    api.post.mockImplementation(() => new Promise(() => {}));
    api.get.mockImplementation(async url => ({ data: url === '/communications/conversations' ? { conversations: [{ id: 9 }] } : {} }));
    await render();
    expect(wrapper.findComponent({ name: 'UnifiedConversationList' }).props('conversations')).toEqual([{ id: 9 }]);
    expect(wrapper.findComponent({ name: 'UnifiedConversationList' }).props('loading')).toBe(false);
  });
  it('retries the inbox after a verified unlock without resending a message', async () => {
    await render(); const lock = useSessionLockStore();
    lock.lock(); await flushPromises(); api.get.mockClear(); api.post.mockClear();
    window.dispatchEvent(new Event('focus')); await flushPromises(); expect(api.get).not.toHaveBeenCalled();
    lock.unlock(); await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/communications/conversations', expect.any(Object));
    expect(api.post.mock.calls.every(([url]) => url === '/communications/inboxes/personal/ensure')).toBe(true);
  });
  it('ignores sidebar and attention responses from the previous agency', async () => {
    let oldInboxes, oldAttention;
    api.get.mockImplementation((url, config) => {
      const aid = config?.params?.agencyId;
      if (url === '/communications/inboxes' && aid === 2) return new Promise(resolve => { oldInboxes = resolve; });
      if (url === '/communications/attention-summary' && aid === 2) return new Promise(resolve => { oldAttention = resolve; });
      return Promise.resolve({ data: url === '/communications/inboxes' ? { inboxes: [{ id: 300, display_name: 'Agency three' }] }
        : url === '/communications/attention-summary' ? { summary: { needsAttention: 3 } } : {} });
    });
    await render();
    await wrapper.setProps({ agencyId: 3 }); await flushPromises();
    oldInboxes({ data: { inboxes: [{ id: 200, display_name: 'Agency two' }] } });
    oldAttention({ data: { summary: { needsAttention: 2 } } }); await flushPromises();
    const sidebar = wrapper.findComponent({ name: 'UnifiedInboxSidebar' });
    expect(sidebar.props('inboxes')[0].id).toBe(300);
    expect(sidebar.props('attention').needsAttention).toBe(3);
  });
  it('acknowledges the rendered body without claiming and refreshes the same work after assignment', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const conversation = { id: 9, channel: 'email', is_ticketed_group: true, support_ticket_id: 7, is_unread: true, ticket_claimed_by_user_id: null };
    api.get.mockImplementation(async (url) => ({ data: url === '/communications/conversations'
      ? { conversations: [{ ...conversation }] }
      : url === '/communications/conversations/9' ? { conversation: { ...conversation }, messages: [{ id: 80, support_ticket_message_id: 25, body_text: 'Rendered body' }], readEpoch: '7' } : {} }));
    api.patch.mockImplementation(async () => { conversation.is_unread = false; return { data: { readAcknowledged: true, readEpoch: '7' } }; });
    await render();
    wrapper.findComponent({ name: 'UnifiedConversationList' }).vm.$emit('select', 9);
    await flushPromises();
    expect(api.get).toHaveBeenCalledWith('/communications/conversations/9', expect.objectContaining({ params: { agencyId: 2, markRead: 0 } }));
    expect(api.patch).toHaveBeenCalledExactlyOnceWith('/communications/conversations/9',
      { markRead: true, observedReadEpoch: '7', messageId: 80, ticketMessageId: 25 }, { skipGlobalLoading: true });
    expect(wrapper.findComponent({ name: 'UnifiedConversationList' }).props('conversations')[0].is_unread).toBe(false);
    expect(api.post.mock.calls.some(([url]) => url.endsWith('/claim') || url.endsWith('/work'))).toBe(false);
    conversation.ticket_claimed_by_user_id = 5;
    wrapper.findComponent({ name: 'UnifiedConversationThread' }).vm.$emit('refresh');
    await flushPromises();
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(wrapper.findComponent({ name: 'UnifiedConversationThread' }).props('detail').conversation.ticket_claimed_by_user_id).toBe(5);
    expect(api.get.mock.calls.filter(([url]) => url === '/communications/conversations').length).toBeGreaterThan(1);
  });
  it('keeps the clicked conversation open if an earlier request completes later', async () => {
    await render();
    const pending = new Map();
    api.get.mockImplementation((url) => new Promise((resolve) => pending.set(url, resolve)));
    const list = wrapper.findComponent({ name: 'UnifiedConversationList' });
    list.vm.$emit('select', 1);
    list.vm.$emit('select', 2);
    pending.get('/communications/conversations/2')({ data: { conversation: { id: 2 }, messages: [] } });
    await flushPromises();
    pending.get('/communications/conversations/1')({ data: { conversation: { id: 1 }, messages: [] } });
    await flushPromises();
    expect(wrapper.findComponent({ name: 'UnifiedConversationThread' }).props('detail').conversation.id).toBe(2);
  });
  it('keeps a displayed body usable while its stale personal read acknowledgment preserves unread', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    let acknowledge;
    api.get.mockImplementation(async url => ({ data: url === '/communications/conversations'
      ? { conversations: [{ id: 9, channel: 'email', is_unread: true }] }
      : url === '/communications/conversations/9'
        ? { conversation: { id: 9, channel: 'email' }, messages: [{ id: 80, body_text: 'Visible before acknowledgment' }], readEpoch: '7' } : {} }));
    api.patch.mockImplementation(() => new Promise(resolve => { acknowledge = resolve; }));
    await render();
    wrapper.findComponent({ name: 'UnifiedConversationList' }).vm.$emit('select', 9);
    await flushPromises();
    const thread = wrapper.findComponent({ name: 'UnifiedConversationThread' });
    expect(thread.props('detail').messages[0].body_text).toBe('Visible before acknowledgment');
    expect(thread.props('loading')).toBe(false);
    expect(wrapper.findComponent({ name: 'UnifiedConversationList' }).props('conversations')[0].is_unread).toBe(true);
    acknowledge({ data: { readAcknowledged: false, readEpoch: '8' } });
    await flushPromises();
    expect(wrapper.findComponent({ name: 'UnifiedConversationList' }).props('conversations')[0].is_unread).toBe(true);
    expect(api.patch.mock.calls[0][1]).toEqual({ markRead: true, observedReadEpoch: '7', messageId: 80, ticketMessageId: 0 });
  });
  it('never sends an unbounded read when the response lacks an epoch or the reader lacks focus', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    let includeEpoch = false;
    api.get.mockImplementation(async url => ({ data: url === '/communications/conversations'
      ? { conversations: [{ id: 9, is_unread: true }] }
      : url === '/communications/conversations/9'
        ? { conversation: { id: 9, channel: 'email' }, messages: [{ id: 80 }], ...(includeEpoch ? { readEpoch: '7' } : {}) } : {} }));
    await render();
    const list = wrapper.findComponent({ name: 'UnifiedConversationList' });
    list.vm.$emit('select', 9); await flushPromises();
    expect(api.patch).not.toHaveBeenCalled();
    includeEpoch = true; focus.mockReturnValue(false);
    list.vm.$emit('select', 9); await flushPromises();
    expect(api.patch).not.toHaveBeenCalled();
    expect(list.props('conversations')[0].is_unread).toBe(true);
  });
  it('saves a delayed draft to the thread it came from after selection changes', async () => {
    await render();
    vi.useFakeTimers();
    const thread = wrapper.findComponent({ name: 'UnifiedConversationThread' });
    thread.vm.$emit('draft', 'For conversation one', 1);
    wrapper.findComponent({ name: 'UnifiedConversationList' }).vm.$emit('select', 2);
    await vi.advanceTimersByTimeAsync(801);
    expect(api.patch).toHaveBeenCalledWith('/communications/conversations/1', { draftBody: 'For conversation one' }, expect.any(Object));
  });
});

it('opens the received group email from a notification link without creating a ticket',async()=>{
 navigation.query={conversationId:'42',agencyId:'2'};
 api.get.mockImplementation(async url=>({data:url==='/communications/conversations/42'?{conversation:{id:42,channel:'email',is_group_email:true,is_ticketed_group:false},messages:[]}:{}}));
 await render();
 expect(api.get.mock.calls.some(([url])=>url==='/communications/conversations/42')).toBe(true);
 expect(wrapper.findComponent({name:'UnifiedConversationThread'}).props('detail').conversation.id).toBe(42);
 expect(api.post.mock.calls.some(([url])=>url.includes('/claim'))).toBe(false);
});

it('keeps messages visible during background refresh and coalesces focus while a request is running', async () => {
  api.get.mockImplementation(async url => ({data: url === '/communications/conversations' ? {conversations:[{id:9,subject:'Kept'}]} : {}}));
  await render();
  let finish;
  api.get.mockImplementation(url => url === '/communications/conversations' ? new Promise(resolve => {finish=resolve;}) : Promise.resolve({data:{}}));
  api.get.mockClear();
  window.dispatchEvent(new Event('focus')); await flushPromises();
  window.dispatchEvent(new Event('focus')); await flushPromises();
  const list=wrapper.findComponent({name:'UnifiedConversationList'});
  expect(list.props('conversations')).toEqual([{id:9,subject:'Kept'}]);
  expect(api.get.mock.calls.filter(([url])=>url==='/communications/conversations')).toHaveLength(1);
  finish({data:{conversations:[{id:9,subject:'Updated'}]}});await flushPromises();
  expect(list.props('conversations')[0].subject).toBe('Updated');
});
it('restores the last folder and messages immediately when returning to the workspace', async () => {
  api.get.mockImplementation(async url=>({data:url==='/communications/conversations'?{conversations:[{id:9}]}:{}}));
  await render();
  wrapper.findComponent({name:'UnifiedInboxSidebar'}).vm.$emit('update:selectedInboxId',12);await flushPromises();
  wrapper.unmount();
  api.get.mockImplementation(()=>new Promise(()=>{}));
  await render();
  expect(wrapper.findComponent({name:'UnifiedInboxSidebar'}).props('selectedInboxId')).toBe(12);
  expect(wrapper.findComponent({name:'UnifiedConversationList'}).props('conversations')).toEqual([{id:9}]);
});
it('shows open tickets within the same conversation list', async()=>{
  await render();api.get.mockClear();
  wrapper.findComponent({name:'UnifiedInboxSidebar'}).vm.$emit('open-tickets');await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/communications/conversations',expect.objectContaining({params:expect.objectContaining({filter:'tickets'})}));
});
it('does not let a delayed folder response replace the newly selected folder', async()=>{
  await render();const pending=[];
  api.get.mockImplementation((url,config)=>url==='/communications/conversations'?new Promise(resolve=>pending.push({resolve,config})):Promise.resolve({data:{}}));
  const side=wrapper.findComponent({name:'UnifiedInboxSidebar'});
  side.vm.$emit('update:selectedInboxId',12);await flushPromises();
  side.vm.$emit('update:selectedInboxId',4);await flushPromises();
  expect(pending[0].config.signal.aborted).toBe(true);
  pending[1].resolve({data:{conversations:[{id:40}]}});await flushPromises();
  pending[0].resolve({data:{conversations:[{id:12}]}});await flushPromises();
  expect(wrapper.findComponent({name:'UnifiedConversationList'}).props('conversations')).toEqual([{id:40}]);
});

it('does not poll the shared inbox when its tab is hidden',async()=>{
 await render();await wrapper.setProps({active:false});api.get.mockClear();
 window.dispatchEvent(new Event('focus'));await flushPromises();expect(api.get).not.toHaveBeenCalled();
 await wrapper.setProps({active:true});await flushPromises();
 expect(api.get).toHaveBeenCalledWith('/communications/conversations',expect.any(Object));
});

it('closes and archives from the open thread, then restores it through Undo', async () => {
  api.get.mockImplementation(async url => ({ data: url.endsWith('/conversations/9')
    ? { conversation: { id: 9, support_ticket_id: 53 } } : {} }));
  api.post.mockImplementation(async (url, payload) => ({ data: !url.endsWith('/close-and-archive')
    ? {} : payload.undoId ? { undone: true } : { ticketId: 53, conversationId: 9, undoId: 'archive-53', undoSeconds: 20 } }));
  await render();
  const thread = wrapper.findComponent({ name: 'UnifiedConversationThread' });
  wrapper.findComponent({ name: 'UnifiedConversationList' }).vm.$emit('select', 9);
  await flushPromises();
  thread.vm.$emit('close-and-archive');
  await flushPromises();
  expect(thread.props('detail')).toBe(null);
  const receipt = wrapper.get('.uc-archive-receipt');
  expect(receipt.text()).toContain('Ticket #53 closed and archived.');
  await receipt.get('button').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/communications/conversations/9/close-and-archive', { undoId: 'archive-53' }, expect.any(Object));
  expect(wrapper.find('.uc-archive-receipt').exists()).toBe(false);
  expect(thread.props('detail').conversation.id).toBe(9);
});

it('loads registration packet notices from the top of Shared inbox and clears the filter on folder change', async () => {
  await render();
  const filter = wrapper.findAll('.uc-notice-filters button').find(button => button.text().includes('registration packets'));
  await filter.trigger('click');
  await flushPromises();
  expect(filter.attributes('aria-pressed')).toBe('true');
  expect(api.get).toHaveBeenLastCalledWith('/communications/conversations', expect.objectContaining({
    params: expect.objectContaining({ channel: 'email', category: 'enrollment_packets', filter: 'all' })
  }));
  wrapper.findComponent({ name: 'UnifiedInboxSidebar' }).vm.$emit('update:selectedInboxId', 12);
  await flushPromises();
  expect(filter.attributes('aria-pressed')).toBe('false');
  expect(api.get).toHaveBeenLastCalledWith('/communications/conversations', expect.objectContaining({
    params: expect.objectContaining({ inboxId: 12, category: undefined })
  }));
});
