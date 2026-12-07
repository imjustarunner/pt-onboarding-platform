import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { reactive } from 'vue';
const f = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() }, auth: null }));
vi.mock('../../../services/api', () => ({ default: f.api }));
vi.mock('../../../store/auth', () => ({ useAuthStore: () => f.auth }));
import Thread from '../MessageThread.vue';
import SchoolMessages from '../../school/redesign/SchoolPortalMessagesPanel.vue';

let wrapper;
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const body = (id = 10, epoch = '4', channel = 'internal') => ({ data: [{ id, sender_user_id: 2, body: `Visible ${id}`, message_channel: channel }], headers: { 'x-conversa-read-epoch': epoch } });
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear();
  f.auth = reactive({ user: { id: 1, role: 'school_staff' } });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  f.api.get.mockResolvedValue(body());
  f.api.post.mockResolvedValue({ data: { readAcknowledged: true } });
});
afterEach(() => { wrapper?.unmount(); document.body.innerHTML = ''; vi.restoreAllMocks(); vi.useRealTimers(); });


describe('embedded Team chat composer isolation',()=>{
 const mount=async()=>{wrapper=shallowMount(Thread,{props:{threadId:11,meId:1}});await flushPromises();return wrapper.vm.$.setupState;};
 it('clears text and staged files when the selected thread changes',async()=>{const state=await mount();state.composerText='only thread 11';state.stagedAttachments=[{filePath:'owned11'}];await wrapper.setProps({threadId:22});expect(state.composerText).toBe('');expect(state.stagedAttachments).toEqual([]);});
 it('clears text and staged files when the signed-in account changes',async()=>{const state=await mount();state.composerText='only actor 1';state.stagedAttachments=[{filePath:'owned1'}];await wrapper.setProps({meId:3});expect(state.composerText).toBe('');expect(state.stagedAttachments).toEqual([]);});
 it('does not attach a delayed upload to the newly selected thread',async()=>{const state=await mount(),pending=deferred();f.api.post.mockImplementation(url=>url==='/chat/threads/11/attachments'?pending.promise:Promise.resolve({data:{}}));const upload=state.onFileChange({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();await wrapper.setProps({threadId:22});pending.resolve({data:{filePath:'owned11'}});await upload;expect(state.stagedAttachments).toEqual([]);});
});

describe('embedded composer delayed result and refresh boundaries',()=>{
 const mount=async()=>{wrapper=shallowMount(Thread,{props:{threadId:11,meId:1}});await flushPromises();return wrapper.vm.$.setupState;};
 it('keeps a new account draft when an old send completes with the same thread id',async()=>{
  const state=await mount();state.sharedAudience={prepareSend:vi.fn(async()=>true)};state.composerText='actor 1 send';const pending=deferred();f.api.post.mockImplementation(url=>url==='/chat/threads/11/messages'?pending.promise:Promise.resolve({data:{}}));const send=state.send();await flushPromises();await wrapper.setProps({meId:3});state.composerText='actor 3 private draft';pending.resolve({data:{id:101}});await send;expect(state.composerText).toBe('actor 3 private draft');
 });
 it('discards a late upload across a rapid A/B/A selection instead of binding it to a fresh draft',async()=>{
  const state=await mount(),pending=deferred();f.api.post.mockImplementation(url=>url==='/chat/threads/11/attachments'?pending.promise:Promise.resolve({data:{}}));const upload=state.onFileChange({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();await wrapper.setProps({threadId:22});await wrapper.setProps({threadId:11});state.composerText='fresh A draft';pending.resolve({data:{filePath:'owned11'}});await upload;expect(state.composerText).toBe('fresh A draft');expect(state.stagedAttachments).toEqual([]);
 });
 it('never appends a pending upload after its composer has unmounted for refresh',async()=>{
  const state=await mount(),pending=deferred();f.api.post.mockImplementation(url=>url==='/chat/threads/11/attachments'?pending.promise:Promise.resolve({data:{}}));const upload=state.onFileChange({target:{files:[new File(['synthetic'],'synthetic.txt')],value:'x'}});await flushPromises();wrapper.unmount();pending.resolve({data:{filePath:'owned11'}});await upload;expect(state.stagedAttachments).toEqual([]);expect(f.api.delete).not.toHaveBeenCalled();
 });
});
