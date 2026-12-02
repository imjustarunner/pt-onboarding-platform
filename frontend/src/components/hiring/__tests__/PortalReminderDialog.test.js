import { beforeEach,afterEach,it,expect,vi } from 'vitest';
import { mount,flushPromises } from '@vue/test-utils';
const api=vi.hoisted(()=>({post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:api}));
import Dialog from '../PortalReminderDialog.vue';
let wrapper;
const draft={previewHash:'a'.repeat(64),recipientEmail:'casey@example.com',peopleOperationsEmail:'po@itsco.health',subject:'ITSCO: reminder',html:'<p>Plotline preview</p>'};
const button=text=>wrapper.findAll('button').find(b=>b.text()===text);
beforeEach(()=>{vi.clearAllMocks();api.post.mockImplementation(async url=>({data:url.endsWith('/preview')?draft:{status:'sent',communicationId:91}}));});
afterEach(()=>wrapper?.unmount());
const open=async()=>{wrapper=mount(Dialog,{props:{candidate:{id:715,first_name:'Casey'},agencyId:2},global:{stubs:{teleport:true}}});await flushPromises();};
it('shows recipient, agency reply route and sandboxed preview before sending',async()=>{
  await open();expect(api.post).toHaveBeenCalledOnce();expect(wrapper.text()).toContain('casey@example.com');expect(wrapper.text()).toContain('po@itsco.health');
  expect(wrapper.get('iframe').attributes('sandbox')).toBe('');expect(wrapper.get('iframe').attributes('srcdoc')).toBe(draft.html);
  await button('Send reminder').trigger('click');await flushPromises();
  expect(api.post.mock.calls[1]).toEqual(['/hiring/candidates/715/portal-reminder',{note:'',previewHash:draft.previewHash,requestKey:expect.any(String)},{params:{agencyId:2}}]);
  expect(wrapper.text()).toContain('Inbox receipt is not yet confirmed');expect(wrapper.text()).toContain('#91');expect(button('Send reminder')).toBeUndefined();
});
it('invalidates the preview when the note changes and never sends on preview',async()=>{
  await open();await wrapper.get('textarea').setValue('Please reach out with any questions.');expect(button('Send reminder')).toBeUndefined();
  await button('Review email').trigger('click');await flushPromises();expect(api.post.mock.calls.at(-1)[1]).toEqual({note:'Please reach out with any questions.'});
  expect(api.post.mock.calls.every(([url])=>url.endsWith('/preview'))).toBe(true);
});
it('keeps the same request key when a response is lost and the sender explicitly retries',async()=>{
  await open();api.post.mockRejectedValueOnce(Error('connection lost'));await button('Send reminder').trigger('click');await flushPromises();
  const first=api.post.mock.calls.at(-1)[1].requestKey;expect(wrapper.text()).toContain('Delivery may have started');
  await button('Send reminder').trigger('click');await flushPromises();expect(api.post.mock.calls.at(-1)[1].requestKey).toBe(first);
});
it('shows held delivery accurately and prevents another send',async()=>{
  await open();api.post.mockResolvedValueOnce({data:{status:'pending',communicationId:92}});await button('Send reminder').trigger('click');await flushPromises();
  expect(wrapper.text()).toContain('queued for email review');expect(button('Send reminder')).toBeUndefined();
});
it('disables sending when a recent or uncertain reminder already exists',async()=>{
  api.post.mockResolvedValue({data:{...draft,blockedReason:'The previous reminder needs delivery review.',lastReminder:{status:'review',communicationId:93,requestedAt:'2026-12-02T20:00:00Z'}}});
  await open();expect(button('Send reminder').element.disabled).toBe(true);expect(wrapper.text()).toContain('Email record #93');
});
it('blocks closing and repeat clicks while sending',async()=>{
  await open();let finish;api.post.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  await button('Send reminder').trigger('click');expect(button('Sending…').element.disabled).toBe(true);await button('Cancel').trigger('click');expect(wrapper.emitted('close')).toBeUndefined();
  finish({data:{status:'sent'}});await flushPromises();
});
