import {expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Status from '../ClientTransferStatus.vue';
const h=vi.hoisted(()=>({get:vi.fn()}));vi.mock('../../../services/api',()=>({default:{get:h.get}}));
it('loads the restricted advisory comment on hover and opens the reviewed provider note on click',async()=>{
 h.get.mockImplementation(url=>Promise.resolve({data:url.endsWith('/note')?{authorName:'Former Provider',sections:{Recommendations:'Continue care'}}:{workflows:[{id:6,destination:'school',transferNote:'Advisory approach preference',noteId:91,schedule:{assignments:[{day:'Tuesday'}]}}]}}));
 const w=mount(Status,{props:{clientId:4,agencyId:2},global:{stubs:{Teleport:true}}});
 await w.find('button').trigger('mouseenter');await flushPromises();expect(w.find('button').attributes('title')).toContain('Advisory approach preference');expect(w.find('button').attributes('title')).toContain('Tuesday');
 await w.find('button').trigger('click');await flushPromises();expect(w.text()).toContain('Former Provider');expect(w.text()).toContain('Continue care');expect(h.get).toHaveBeenLastCalledWith('/clients/4/termination-workflow/6/note',expect.any(Object));w.unmount();
});
