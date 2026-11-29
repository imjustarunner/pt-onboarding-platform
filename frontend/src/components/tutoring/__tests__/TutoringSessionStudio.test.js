import {mount,flushPromises} from '@vue/test-utils';
import {it,expect,vi,afterEach} from 'vitest';
vi.mock('vue-router',()=>({useRoute:()=>({params:{organizationSlug:'nlu-qa-demo'}})}));
vi.mock('../../meetings/SharedTeachingBoard.vue',()=>({default:{template:'<div>Board</div>'}}));
vi.mock('../TutoringWorksheet.vue',()=>({default:{template:'<div>Worksheet</div>'}}));
import Studio from '../TutoringSessionStudio.vue';
let wrapper;
afterEach(()=>wrapper?.unmount());
async function render(extra={}){let id=10;const workspaceRequest=vi.fn(async(path,options)=>options?.method==='POST'?{artifact:{id:++id,actor:'guest:qa',role:'client',...options.body}}:{actor:'guest:qa',artifacts:[],nextCursor:0});wrapper=mount(Studio,{props:{request:vi.fn(async()=>({materials:[],resources:[]})),workspaceRequest,...extra},global:{stubs:{RouterLink:true}}});await flushPromises();return workspaceRequest;}
const click=async text=>{await wrapper.findAll('button').find(b=>b.text()===text).trigger('click');await flushPromises();};
it('keeps failed ink for retry while allowing an independent student chat to send',async()=>{const request=await render();request.mockImplementationOnce(async()=>{throw {response:{data:{error:{message:'Synthetic ink failure'}}}};});await expect(wrapper.vm.save('drawing',{shareId:1,color:'#123456',points:[[1,1],[2,2]]},'00000000-0000-4000-8000-000000000001')).rejects.toBeDefined();await click('Chat');await wrapper.get('input[maxlength="4000"]').setValue('Student message');await wrapper.get('form').trigger('submit');await flushPromises();expect(wrapper.text()).toContain('Student message');expect(wrapper.text()).toContain('Retry saved change');await click('Retry saved change');const ink=request.mock.calls.filter(([,o])=>o?.body?.type==='drawing');expect(ink).toHaveLength(2);expect(ink[0][1].body.requestId).toBe(ink[1][1].body.requestId);expect(wrapper.text()).not.toContain('Retry saved change');});
it('does not poll protected lesson content while the account is locked',async()=>{const request=await render({pollAllowed:()=>false});expect(request).not.toHaveBeenCalled();await wrapper.vm.refresh();expect(request).not.toHaveBeenCalled();});
it('applies current server focus and signals successful writes for immediate peer refresh',async()=>{const request=await render();request.mockResolvedValueOnce({actor:'guest:qa',artifacts:[{id:1,type:'session_focus',payload:{text:'Compare fractions'}}],nextCursor:1});await wrapper.vm.refresh();expect(wrapper.emitted('session-focus')[0]).toEqual(['Compare fractions']);await wrapper.vm.save('chat',{text:'hello'});expect(wrapper.emitted('changed')).toHaveLength(1);});

it('opens the authoritative page without queuing a permanently rejected edit', async () => {
  const request = await render({ teachingTools: true });
  const oldPage = { id: 1, type: 'share', payload: { mode: 'whiteboard' } };
  const newPage = { id: 2, type: 'share', payload: { mode: 'whiteboard' } };
  request.mockResolvedValueOnce({ artifacts: [oldPage], nextCursor: 1 });
  await wrapper.vm.refresh();
  request.mockRejectedValueOnce({ response: { status: 409 } });
  request.mockResolvedValueOnce({ artifacts: [newPage], nextCursor: 2 });
  await expect(wrapper.vm.save('drawing', { shareId: 1 })).rejects.toBeDefined();
  expect(wrapper.vm.events.at(-1)).toEqual(newPage);
  expect(wrapper.text()).toContain('current page is now open');
  expect(wrapper.text()).not.toContain('Retry saved change');
});
