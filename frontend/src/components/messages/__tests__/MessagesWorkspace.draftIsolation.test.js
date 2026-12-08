import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shallowMount, flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';

const fixture = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn(), auth: null, agency: null }));
vi.mock('../../../services/api', () => ({ default: { get: fixture.get, put: fixture.put, post: fixture.post } }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => fixture.auth }));
vi.mock('../../../store/agency', () => ({ useAgencyStore: () => fixture.agency }));
vi.mock('../../../store/presenceSession', () => ({ usePresenceSessionStore: () => ({}) }));
vi.mock('../../../store/branding', () => ({ useBrandingStore: () => ({ getOrganizationChromeIconUrl: () => null }) }));
vi.mock('../../../composables/useMessageViews', () => ({ useMessageViews: () => {} }));
vi.mock('vue-router', () => ({
  useRoute: () => ({ path: '/synthetic/messages', params: { organizationSlug: 'synthetic' }, query: {} }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}));
import Workspace from '../MessagesWorkspace.vue';

let wrapper, state;
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const response = data => ({ data, headers: { 'x-conversa-read-epoch': '4' } });
const message = id => ({ id, body: `Fictional message ${id}`, sender_user_id: 2, message_channel: 'internal' });
beforeEach(async () => {
  vi.clearAllMocks();
  fixture.auth = reactive({ user: { id: 1, role: 'provider' }, isAuthenticated: true });
  fixture.agency = reactive({ currentAgency: { id: 10 }, userAgencies: [{ id: 10, organization_type: 'agency' }] });
  fixture.get.mockResolvedValue({ data: [] });
  fixture.post.mockResolvedValue({ data: { readAcknowledged: true, applied: true } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  wrapper = shallowMount(Workspace, { props: { layout: 'page' }, global: { stubs: { RouterLink: true } } });
  await flushPromises();
  state = wrapper.vm.$.setupState;
  fixture.get.mockClear(); fixture.post.mockClear();
});
afterEach(() => { wrapper?.unmount(); vi.restoreAllMocks(); });


const attachment={filePath:'secure-messages/internal/10/11/synthetic.bin',originalFilename:'synthetic.txt',kind:'file',mimeType:'text/plain',byteSize:10};
async function selectThread(id){state.activeThreadAgencyId=10;state.activeThreadId=id;await flushPromises();}
describe('Team chat composer isolation',()=>{
 it('clears the outgoing text and attachment when another conversation becomes selected',async()=>{
  await selectThread(11);state.draft='only thread 11';state.stagedAttachments=[attachment];await selectThread(22);expect(state.draft).toBe('');expect(state.stagedAttachments).toEqual([]);
 });
 it('does not append a delayed upload to a different thread',async()=>{
  await selectThread(11);const pending=deferred();fixture.post.mockImplementation(url=>url==='/chat/threads/11/attachments'?pending.promise:Promise.resolve({data:{}}));
  const upload=state.onAttachFiles({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();await selectThread(22);pending.resolve({data:attachment});await upload;expect(state.stagedAttachments).toEqual([]);
 });
 it('clears text and attachments on account replacement',async()=>{
  await selectThread(11);state.draft='only actor 1';state.stagedAttachments=[attachment];fixture.auth.user={id:3,role:'provider'};await flushPromises();expect(state.draft).toBe('');expect(state.stagedAttachments).toEqual([]);
 });
 it('does not clear a new account draft when the prior account send completes on the same thread id',async()=>{
  await selectThread(11);state.draft='actor 1 approved send';const pending=deferred();fixture.post.mockImplementation(url=>url==='/chat/threads/11/messages'?pending.promise:Promise.resolve({data:{}}));const send=state.send();await flushPromises();fixture.auth.user={id:3,role:'provider'};await flushPromises();state.draft='new actor private draft';pending.resolve({data:{id:100}});await send;expect(state.draft).toBe('new actor private draft');
 });
 it('separates a reply draft and attachment from the parent conversation composer',async()=>{
  await selectThread(11);state.replyRoot={id:101};await flushPromises();state.draft='reply to 101';state.stagedAttachments=[attachment];state.replyRoot=null;await flushPromises();expect(state.draft).toBe('');expect(state.stagedAttachments).toEqual([]);
 });
});

describe('recipient header and delayed native thread binding',()=>{
 const peer=id=>({id,first_name:`Synthetic ${id}`,shared_agency_ids:[10]});
 it('does not bind an old recipient thread underneath the newly selected recipient header',async()=>{
  const a=deferred();fixture.post.mockImplementation((url,payload)=>url==='/chat/threads/direct'?(payload.otherUserId===11?a.promise:Promise.resolve({data:{threadId:22,agencyId:10}})):Promise.resolve({data:{}}));
  const first=state.openChat(peer(11));await flushPromises();await state.openChat(peer(22));state.draft='only recipient 22';a.resolve({data:{threadId:11,agencyId:10}});await first;expect(state.activeChatUser.id).toBe(22);expect(state.activeThreadId).toBe(22);expect(state.draft).toBe('only recipient 22');
 });
 it('ignores an old account native-thread lookup instead of attaching it to the next account',async()=>{
  const a=deferred();fixture.post.mockImplementation(url=>url==='/chat/threads/direct'?a.promise:Promise.resolve({data:{}}));const first=state.openChat(peer(11));await flushPromises();fixture.auth.user={id:3,role:'provider'};await flushPromises();fixture.get.mockClear();a.resolve({data:{threadId:11,agencyId:10}});await first;expect(state.activeThreadId).not.toBe(11);expect(fixture.get.mock.calls.some(([url])=>url==='/chat/threads/11/messages')).toBe(false);
 });
});

describe('Team chat delayed files across organization and reply scopes',()=>{
 it('does not put a late root-reply attachment in another reply under the same chat',async()=>{
  await selectThread(11);state.replyRoot={id:101};await flushPromises();const pending=deferred();fixture.post.mockImplementation(url=>url==='/chat/threads/11/attachments'?pending.promise:Promise.resolve({data:{}}));const upload=state.onAttachFiles({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();state.replyRoot={id:102};await flushPromises();pending.resolve({data:attachment});await upload;expect(state.stagedAttachments).toEqual([]);
 });
 it('does not keep text or files when a thread organization context is replaced',async()=>{
  await selectThread(11);state.draft='only organization 10';state.stagedAttachments=[attachment];state.activeThreadAgencyId=20;await flushPromises();expect(state.draft).toBe('');expect(state.stagedAttachments).toEqual([]);
 });
 it('does not share text or attachments with a newly mounted account after refresh',async()=>{
  await selectThread(11);state.draft='actor 1 draft before refresh';state.stagedAttachments=[attachment];wrapper.unmount();fixture.auth.user={id:3,role:'provider'};wrapper=shallowMount(Workspace,{props:{layout:'page'},global:{stubs:{RouterLink:true}}});await flushPromises();state=wrapper.vm.$.setupState;await selectThread(22);expect(state.draft).toBe('');expect(state.stagedAttachments).toEqual([]);
 });
});

describe('authorized in-memory Team Chat drafts', () => {
  const open = id => state.openDirectThread({ thread_id: id, agency_id: 10, other_participant: { id: id + 100 } });
  it('restores A only after its authorized body read and keeps B independent', async () => {
    await open(11);
    state.draft = 'synthetic unsent A';
    await open(22);
    expect(state.draft).toBe('');
    state.draft = 'synthetic unsent B';
    const held = deferred();
    fixture.get.mockImplementation(url => url === '/chat/threads/11/messages' ? held.promise : Promise.resolve(response([])));
    const returning = open(11);
    await flushPromises();
    expect(state.draft).toBe('');
    held.resolve(response([]));
    await returning;
    expect(state.draft).toBe('synthetic unsent A');
    await open(22);
    expect(state.draft).toBe('synthetic unsent B');
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain('synthetic unsent');
  });
  it('evicts a denied thread and keeps the other authorized composer', async () => {
    await open(11); state.draft = 'A';
    await open(22); state.draft = 'B';
    fixture.get.mockImplementation(url => url === '/chat/threads/11/messages'
      ? Promise.reject({ response: { status: 403 } }) : Promise.resolve(response([])));
    await open(11); expect(state.draft).toBe('');
    await open(22); expect(state.draft).toBe('B');
    fixture.get.mockResolvedValue(response([]));
    await open(11); expect(state.draft).toBe('');
  });
  it('preserves a draft typed before initial thread messages settle and keeps it when switching away mid-return', async () => {
    const heldFirst = deferred();
    fixture.get.mockImplementation(url => url === '/chat/threads/11/messages' ? heldFirst.promise : Promise.resolve(response([])));
    const openingA = open(11);
    await flushPromises();
    state.draft = 'synthetic typed while loading A';
    await open(22);
    expect(state.draft).toBe('');
    heldFirst.resolve(response([]));
    await openingA;
    const heldReturn = deferred();
    fixture.get.mockImplementation(url => url === '/chat/threads/11/messages' ? heldReturn.promise : Promise.resolve(response([])));
    const returningA = open(11);
    await flushPromises();
    expect(state.draft).toBe('');
    await open(22);
    heldReturn.resolve(response([]));
    await returningA;
    await open(11);
    expect(state.draft).toBe('synthetic typed while loading A');
  });
});

describe('Package 09A composer-owned send recovery',()=>{
 it('does not dispatch an offline send, preserves text, and waits for explicit retry',async()=>{
  await selectThread(11);state.draft='synthetic offline draft';const online=vi.spyOn(navigator,'onLine','get').mockReturnValue(false);await state.send();expect(fixture.post.mock.calls.filter(([url])=>url.endsWith('/messages'))).toHaveLength(0);expect(state.draft).toBe('synthetic offline draft');expect(state.sendStatus.kind).toBe('not_sent');online.mockReturnValue(true);await flushPromises();expect(fixture.post.mock.calls.filter(([url])=>url.endsWith('/messages'))).toHaveLength(0);fixture.post.mockResolvedValue({data:{id:901}});await state.send();expect(fixture.post.mock.calls.filter(([url])=>url.endsWith('/messages'))).toHaveLength(1);expect(state.draft).toBe('');
 });
 it('does not re-dispatch an ambiguous POST failure',async()=>{
  await selectThread(11);state.draft='uncertain synthetic message';fixture.post.mockRejectedValueOnce(Error('response lost'));await state.send();expect(state.sendStatus.kind).toBe('review');expect(state.draft).toBe('uncertain synthetic message');await state.send();expect(fixture.post.mock.calls.filter(([url])=>url.endsWith('/messages'))).toHaveLength(1);
 });
});

describe('paired native draft capability', () => {
  const receipt = body => ({data:{body,revision:1,reviewRequired:false}});
  function requests(draftRead) {
    fixture.get.mockImplementation(async (url) => {
      if (url.endsWith('/draft')) return draftRead(url);
      if (url.endsWith('/messages')) return {data:[],headers:{'x-message-channel':'internal','x-conversa-native-drafts':'1'}};
      return {data:[]};
    });
  }
  async function open(id) {
    await selectThread(id);
    await state.loadMessages({markRead:false,scrollToBottom:false});
    await flushPromises();
  }
  it('reads a deep-linked native draft without relying on a loaded sidebar and rechecks on A/B/A', async () => {
    const delayed=deferred();let reads=0;
    requests(url=>url.includes('/11/') ? (++reads===1 ? delayed.promise : receipt('latest authorized text')) : receipt('other thread'));
    await open(11);await open(22);expect(state.draft).toBe('other thread');
    await open(11);expect(state.draft).toBe('latest authorized text');
    delayed.resolve(receipt('obsolete response'));await flushPromises();expect(state.draft).toBe('latest authorized text');
    requests(()=>Promise.reject({response:{status:403}}));await open(22);await open(11);
    expect(state.draft).toBe('');expect(state.nativeDraftState).toBe('error');
    expect(fixture.put).not.toHaveBeenCalled();
  });
  it('preserves typing during the first read and makes a differing server draft an explicit conflict',async()=>{
    const first=deferred(); requests(()=>first.promise);await open(11);state.draft='typed while loading';
    first.resolve(receipt('previous writing'));await flushPromises();expect(state.draft).toBe('typed while loading');expect(state.nativeDraftState).toBe('conflict');
    await state.send();expect(fixture.post.mock.calls.filter(([u])=>u.endsWith('/messages'))).toHaveLength(0);
  });
});

it('keeps an enabled but unavailable draft service from bypassing persisted review',async()=>{
  fixture.get.mockImplementation(async url=>{
    if(url.endsWith('/draft'))throw {response:{status:503,data:{error:{code:'DRAFT_UNAVAILABLE'}}}};
    return {data:[],headers:{'x-message-channel':'internal','x-conversa-native-drafts':'unavailable'}};
  });
  await selectThread(11);await state.loadMessages({markRead:false,scrollToBottom:false});await flushPromises();
  state.draft='unverified prior send';await state.send();expect(state.nativeDraftState).toBe('error');
  expect(fixture.post.mock.calls.filter(([url])=>url.endsWith('/messages'))).toHaveLength(0);
});

it('applies a delayed send receipt to the original thread after leaving and reopening',async()=>{
  const storage=new Map();
  const pending=deferred();
  fixture.get.mockImplementation(async url=>url.endsWith('/draft')
    ? {data:storage.get(url)||{body:'',revision:0,reviewRequired:false}}
    : {data:[],headers:{'x-message-channel':'internal','x-conversa-native-drafts':'1'}});
  fixture.put.mockImplementation(async (url,value)=>{
    const row={body:value.body,revision:value.revision+1,reviewRequired:value.reviewRequired};
    storage.set(url,row);return {data:row};
  });
  fixture.post.mockImplementation(async url=>url.endsWith('/messages')?pending.promise:{data:{}});
  const open=async id=>{await selectThread(id);await state.loadMessages({markRead:false,scrollToBottom:false});await flushPromises();};
  await open(11);state.draft='explicit A send';const sending=state.send();await flushPromises();
  expect(storage.get('/chat/threads/11/draft').reviewRequired).toBe(true);
  await open(22);state.draft='preserve thread B';await open(11);expect(state.nativeDraftState).toBe('review');
  await state.send();pending.resolve({data:{id:1201}});await sending;await flushPromises();
  expect(storage.get('/chat/threads/11/draft').body).toBe('');
  await open(22);expect(state.draft).toBe('preserve thread B');
  expect(fixture.post.mock.calls.filter(([url])=>url.endsWith('/messages'))).toHaveLength(1);
});


it('reads exact recorded-send evidence in Team Chat only on request and does not unlock the recorded draft',async()=>{
  fixture.get.mockImplementation(async (url,c)=>url.endsWith('/draft')
    ? {data:{body:'recorded synthetic text',revision:2,reviewRequired:true,dispatchFence:true,receiptCheck:true,
      ...(c?.params?.reviewEvidence==='1'?{sendEvidence:{kind:'recorded',revision:2,messageId:501}}:{})}}
    : {data:[],headers:{'x-message-channel':'internal','x-conversa-native-drafts':'1'}});
  await selectThread(11);await state.loadMessages({markRead:false,scrollToBottom:false});await flushPromises();
  expect(state.nativeDraftState).toBe('review');expect(state.nativeDraftReceipt.available).toBe(true);
  expect(fixture.get.mock.calls.filter(([url,c])=>url.endsWith('/draft')&&c?.params?.reviewEvidence==='1')).toHaveLength(0);
  expect(await state.nativeDraftSync.checkReviewEvidence()).toBe(true);expect(state.nativeDraftReceipt.evidence.kind).toBe('recorded');
  expect(await state.nativeDraftSync.resolveReview(false)).toBe(false);await state.send();expect(fixture.post.mock.calls.filter(([u])=>u.endsWith('/messages'))).toHaveLength(0);
  expect(state.draft).toBe('recorded synthetic text');expect(fixture.put).not.toHaveBeenCalled();
});
