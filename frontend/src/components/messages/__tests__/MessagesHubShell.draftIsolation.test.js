import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';
import { useSessionLockStore } from '../../../store/sessionLock';
vi.mock('../../../store/sessionLock', () => ({ useSessionLockStore: vi.fn() }));
import Hub from '../MessagesHubShell.vue';
import api from '../../../services/api';
import { openEmailComposer } from '../../../utils/emailComposerWindow';
vi.mock('../../../utils/emailComposerWindow',()=>({openEmailComposer:vi.fn()}));
vi.mock('../../../services/api', () => ({ default: { post: vi.fn(), get: vi.fn(), patch: vi.fn() } }));
const workspaceFixture = vi.hoisted(() => ({ ids:[2],role:'provider',auth:null,agency:null }));
vi.mock('../../../store/agency', () => ({
  useAgencyStore: () => workspaceFixture.agency
}));
vi.mock('../../../store/auth', () => ({
  useAuthStore: () => workspaceFixture.auth
}));
const routing = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('vue-router', () => ({ useRoute: () => ({ path: '/messages', params: {}, query: {} }), useRouter: () => routing }));
const globalCounts = vi.hoisted(() => ({ value: null }));
vi.mock('../../../store/communicationsCounts', () => ({ useCommunicationsCountsStore: () => globalCounts.value }));
function setGlobalUnread(count, status = 'complete') {
  Object.assign(globalCounts.value, { unreadMessagesCount: count, unreadCountStatus: status,
    unreadBadge: { text: status === 'complete' ? String(count || '') : '?', title: `${count} unread conversations across your authorized organizations.` } });
}
const person = { personKey: 'email:alice@example.org@2', email: 'alice@example.org', displayName: 'Alice', agencyId: 2, kinds: ['external'], methods: [{ id: 'email', available: true }], preferredMethod: 'email' };
const msg = (cid, subject = 'Same subject') => ({ id: `email-msg-${cid}`, bodyPreview: 'Hello', channel: 'email', direction: 'inbound', from: { email: 'alice@example.org' }, createdAt: '2026-09-01', meta: { conversationId: cid, messageId: cid, subject, inboxEmail: 'messages@itsco.health' } });
let wrapper;
let state;
let lock;
beforeEach(async () => {
  workspaceFixture.ids = [2];
  workspaceFixture.role = 'provider';
  workspaceFixture.auth=reactive({user:{id:5,role:'provider',authProvider:'google'}});workspaceFixture.agency=reactive({currentAgency:{id:2},userAgencies:[{id:2,organization_type:'agency'},{id:3,organization_type:'agency'}]});
  localStorage.removeItem('messaging-view:5:2');
  vi.clearAllMocks();
  globalCounts.value = reactive({ unreadMessagesCount: 0, unreadCountStatus: 'complete', unreadBadge: { text: '', title: '' }, fetchUnread: vi.fn() });
  lock = reactive({isLocked:false,warningActive:false});
  useSessionLockStore.mockReturnValue(lock);
  routing.push.mockResolvedValue(undefined);
  api.get.mockImplementation(async url => ({data: url === '/communications/attention-summary' ? {summary:{unread:0}} : {}}));
  api.patch.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { threadRef: { conversationId: 20 } } });
  wrapper = shallowMount(Hub, { global: { stubs: { RouterLink: true, Teleport: false } } });
  state = wrapper.vm.$.setupState;
  await flushPromises();
  state.selected = person;
  state.sendMethod = 'email';
  state.timeline = [msg(10), msg(20)];
  await nextTick();
});
afterEach(() => {
  wrapper?.unmount();
  vi.useRealTimers();
});

const direct=id=>({personKey:`user:${id}@2`,userId:id,agencyId:2,displayName:`Synthetic ${id}`,kinds:['staff'],preferredMethod:'internal',methods:[{id:'internal',available:true},{id:'secure',available:true}]});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve};};
const attach={filePath:'secure-messages/internal/2/11/owned.bin',originalFilename:'synthetic.txt',kind:'file',mimeType:'text/plain',byteSize:10};
async function select(id){await state.pickPerson(direct(id),{method:'internal'});await flushPromises();}
async function writeDraft(body){state.composeBody=body;await nextTick();}
describe('recipient-bound private composer drafts (Hub and My Messages)',()=>{
 it('keeps the old recipient text and file out of the new recipient, and restores only its owner',async()=>{
  await select(11);await writeDraft('private draft for 11');state.chatStagedAttachments=[attach];await nextTick();
  await select(12);expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);
  await select(11);expect(state.composeBody).toBe('private draft for 11');expect(state.chatStagedAttachments).toEqual([attach]);
 });
 it('clears composer text and files immediately when the signed-in account changes',async()=>{
  await select(11);await writeDraft('user 5 private draft');state.chatStagedAttachments=[attach];await nextTick();
  workspaceFixture.auth.user={id:6,role:'provider'};await nextTick();expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);
 });
 it('clears composer text and files when the selected organization changes',async()=>{
  await select(11);await writeDraft('agency 2 private draft');state.chatStagedAttachments=[attach];await nextTick();
  workspaceFixture.agency.currentAgency={id:3};await nextTick();expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);
 });
 it('does not append a delayed attachment into another recipient composer',async()=>{
  await select(11);state.chatThreadId=101;const upload=deferred();api.post.mockImplementation(url=>url==='/chat/threads/101/attachments'?upload.promise:Promise.resolve({data:{}}));
  const pending=state.onChatAttachFiles({target:{files:[new File(['synthetic'],'synthetic.txt',{type:'text/plain'})],value:'x'}});await flushPromises();
  await select(12);upload.resolve({data:attach});await pending;await nextTick();expect(state.chatStagedAttachments).toEqual([]);
  await select(11);expect(state.chatStagedAttachments).toEqual([attach]);
 });
 it('does not start an upload after a delayed thread lookup belongs to a departed recipient',async()=>{
  await select(11);state.chatThreadId=null;const lookup=deferred();api.post.mockImplementation(url=>url==='/messages/hub/ensure-thread'?lookup.promise:Promise.resolve({data:attach}));
  const pending=state.onChatAttachFiles({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();
  await select(12);lookup.resolve({data:{threadId:101}});await pending;expect(api.post.mock.calls.filter(([url])=>url==='/chat/threads/101/attachments')).toHaveLength(0);expect(state.chatThreadId).not.toBe(101);
 });
 it('does not append a delayed upload after account replacement',async()=>{
  await select(11);state.chatThreadId=101;const upload=deferred();api.post.mockImplementation(()=>upload.promise);
  const pending=state.onChatAttachFiles({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();
  workspaceFixture.auth.user={id:6,role:'provider'};await nextTick();upload.resolve({data:attach});await pending;expect(state.chatStagedAttachments).toEqual([]);
 });
});

describe('private draft races and lifetime boundaries',()=>{
 it('keeps a new A draft when an older A response finishes after A/B/A switching',async()=>{
  const old=deferred();let aReads=0;api.get.mockImplementation(url=>url.includes('/user%3A11%402/timeline')&&++aReads===1?old.promise:Promise.resolve({data:{items:[]}}));
  const first=state.pickPerson(direct(11),{method:'internal'});await nextTick();await writeDraft('draft A');await select(12);await writeDraft('draft B');await select(11);await writeDraft('fresh draft A');old.resolve({data:{items:[]}});await first;await flushPromises();expect(state.composeBody).toBe('fresh draft A');
 });
 it('isolates separate secure subject drafts and files for the same recipient',async()=>{
  await select(11);state.sendMethod='secure';await nextTick();state.activeEmailThreadKey='topic:101';await nextTick();await writeDraft('only secure subject 101');state.chatStagedAttachments=[attach];await nextTick();
  state.activeEmailThreadKey='topic:102';await nextTick();expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);await writeDraft('only secure subject 102');state.activeEmailThreadKey='topic:101';await nextTick();expect(state.composeBody).toBe('only secure subject 101');expect(state.chatStagedAttachments).toEqual([attach]);
 });
 it('clears a prior role scope instead of making its draft current under new permissions',async()=>{
  await select(11);await writeDraft('provider-only draft context');state.chatStagedAttachments=[attach];workspaceFixture.auth.user={id:5,role:'intern',scopedAgencyId:2};await nextTick();expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);
 });
 it('does not restore another account draft after switching back and selecting a different recipient',async()=>{
  await select(11);await writeDraft('actor 5 recipient 11');workspaceFixture.auth.user={id:6,role:'provider'};await nextTick();await select(12);expect(state.composeBody).toBe('');await writeDraft('actor 6 recipient 12');workspaceFixture.auth.user={id:5,role:'provider'};await nextTick();await select(12);expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);
 });
 it('does not transfer a composer draft into a newly mounted My Messages instance after refresh',async()=>{
  await select(11);await writeDraft('unsent Hub draft');wrapper.unmount();wrapper=shallowMount(Hub,{props:{active:true},global:{stubs:{RouterLink:true,Teleport:false}}});state=wrapper.vm.$.setupState;await flushPromises();await select(12);expect(state.composeBody).toBe('');expect(state.chatStagedAttachments).toEqual([]);
 });
});

it('restores the last secure subject only from a fresh authorized person timeline',async()=>{
  const subject={id:'secure-101',channel:'secure',createdAt:'2026-12-01T12:00:00Z',meta:{threadId:40,topicId:101,subject:'Synthetic subject'}};
  let allowed=true;
  api.get.mockImplementation(async url=>({data:url.endsWith('/timeline')?{items:allowed?[subject]:[]}:{}}));
  const pick=async()=>{await state.pickPerson(direct(11),{method:'secure'});await flushPromises();};
  await pick();expect(state.secureSubjectThreads).toHaveLength(1);
  await state.openEmailSubjectThread(state.secureSubjectThreads[0]);await writeDraft('only original secure audience');
  await select(12);await pick();expect(state.activeEmailThreadKey).toBe('topic:101');expect(state.composeBody).toBe('only original secure audience');
  await select(12);allowed=false;await pick();expect(state.composeBody).toBe('');expect(state.activeEmailThreadKey).not.toBe('topic:101');
});
