import { beforeEach, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import PrehireReferenceGate from '../PrehireReferenceGate.vue';
const api=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:api}));
beforeEach(()=>vi.resetAllMocks());
const props={userId:50,agencyId:2};
it('continues on completed history without prompting or sending duplicate invitations',async()=>{
  api.get.mockResolvedValue({data:{ready:true,completed:3,sendable:0,evidence:'completed_history'}});
  const wrapper=mount(PrehireReferenceGate,{props});await flushPromises();
  expect(wrapper.emitted('ready')).toHaveLength(1);expect(api.post).not.toHaveBeenCalled();
  expect(wrapper.text()).not.toContain('Send reference portal invitations');wrapper.unmount();
});
it('shows the current blocker and offers references without inventing authorization',async()=>{
  api.get.mockResolvedValue({data:{ready:false,sendable:0,message:'Applicant authorization is missing.'}});
  const wrapper=mount(PrehireReferenceGate,{props});await flushPromises();
  expect(wrapper.text()).toContain('Applicant authorization is missing.');expect(wrapper.emitted('ready')).toBeUndefined();
  await wrapper.findAll('button').find(b=>b.text()==='Open references').trigger('click');expect(wrapper.emitted('references')).toHaveLength(1);expect(api.post).not.toHaveBeenCalled();wrapper.unmount();
});
it('does not proceed after a failed readiness request',async()=>{
  api.get.mockRejectedValue(new Error('Unavailable'));const wrapper=mount(PrehireReferenceGate,{props});await flushPromises();
  expect(wrapper.find('[role="alert"]').exists()).toBe(true);expect(wrapper.emitted('ready')).toBeUndefined();wrapper.unmount();
});
it('ignores another applicant’s late ready response after navigation',async()=>{
  let release;api.get.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const wrapper=mount(PrehireReferenceGate,{props});await flushPromises();
  api.get.mockResolvedValue({data:{ready:false,sendable:0,message:'Current applicant needs references.'}});
  await wrapper.setProps({userId:51});await flushPromises();release({data:{ready:true,completed:3}});await flushPromises();
  expect(wrapper.emitted('ready')).toBeUndefined();expect(wrapper.text()).toContain('Current applicant needs references.');wrapper.unmount();
});

it('waits for confirmation and a successful readiness recheck before opening pre-hire', async () => {
  api.get.mockResolvedValueOnce({ data: { ready: false, sendable: 2, message: 'Send first.' } })
    .mockResolvedValueOnce({ data: { ready: true, sendable: 0 } });
  api.post.mockResolvedValueOnce({ data: { sent: [{ id: 85 }], errors: [] } });
  const wrapper = mount(PrehireReferenceGate, { props: { userId: 42, agencyId: 2, cancellable: true } });
  await flushPromises();
  expect(api.post).not.toHaveBeenCalled();
  expect(wrapper.emitted('ready')).toBeUndefined();
  await wrapper.get('.btn-primary').trigger('click');
  await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/hiring/candidates/42/reference-requests/send', { onlyIfNotSent: true },
    { params: { agencyId: 2 }, skipGlobalLoading: true });
  expect(wrapper.emitted('ready')).toHaveLength(1);
  wrapper.unmount();
});
