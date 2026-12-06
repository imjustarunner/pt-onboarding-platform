import {clearPublicLearningCatalogCache} from '../../../services/publicLearningCatalog';
import {beforeEach,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Overview from '../NluTutoringOverview.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
beforeEach(clearPublicLearningCatalogCache);
const render=()=>mount(Overview,{global:{stubs:{RouterLink:{props:['to'],template:'<a :href="to"><slot/></a>'}}}});
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:{catalog:{tiers:[],rates:[]}}});});
it('shows published tutoring fee ranges and explains the start process before enrollment',async()=>{
 api.get.mockResolvedValueOnce({data:{catalog:{tiers:[{fees:{virtual:4000},pay:{virtual:999999}},{fees:{virtual:6500,'in-person':7500}}],rates:[{service:'counseling',format:'virtual',hourlyRateCents:20000}]}}});
 const w=render();await flushPromises();
 expect(w.text()).toContain('$40–$65');expect(w.text()).toContain('$75');expect(w.text()).not.toContain('$200');expect(w.text()).not.toContain('9999');
 expect(w.findAll('ol li')).toHaveLength(3);expect(w.get('a[href="/join/nlu/learning?program=tutoring"]').exists()).toBe(true);
 expect(api.get).toHaveBeenCalledExactlyOnceWith('/public/agency-services/nlu/learning-catalog',expect.objectContaining({skipAuthRedirect:true,skipGlobalLoading:true}));w.unmount();
});
it('keeps legacy published hourly rates visible without inventing a default price',async()=>{
 api.get.mockResolvedValueOnce({data:{catalog:{rates:[{service:'tutoring',format:'virtual',hourlyRateCents:5700}]}}});
 const w=render();await flushPromises();expect(w.text()).toContain('$57');w.unmount();
 clearPublicLearningCatalogCache();const empty=render();await flushPromises();expect(empty.text()).toContain('Ask our team for the current tutoring rate');expect(empty.find('dl').exists()).toBe(false);empty.unmount();
});
it('offers a retry on catalog failure while keeping the start and availability links usable',async()=>{
 api.get.mockRejectedValueOnce(new Error('offline'));const w=render();await flushPromises();
 expect(w.text()).not.toContain('Checking the published');expect(w.get('button').text()).toBe('Retry fee schedule');expect(w.findAll('a')).toHaveLength(2);
 await w.get('button').trigger('click');await flushPromises();expect(w.find('button').exists()).toBe(false);w.unmount();
});
