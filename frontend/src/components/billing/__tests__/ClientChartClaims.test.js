import {mount,flushPromises} from '@vue/test-utils';
import {it,vi,expect} from 'vitest';
import ClientChartClaims from '../ClientChartClaims.vue';
import api from '../../../services/api.js';
vi.mock('../../../services/api.js',()=>({default:{get:vi.fn()}}));
it('shows the canonical claim and a distinct actionable claim-free visit, scoped to the current chart',async()=>{
  api.get.mockResolvedValueOnce({data:{claims:[{id:3,number:'014-2026-12-003',status:'draft'}],visitsWithoutClaim:[{sessionId:8,serviceCode:'90837',dateOfService:'2026-12-04'}]}})
    .mockResolvedValueOnce({data:{readiness:{ready:false,blockers:['Signed note required']}}})
    .mockResolvedValueOnce({data:{claims:[],visitsWithoutClaim:[]}});
  const w=mount(ClientChartClaims,{props:{agencyId:14,clientId:1}});await flushPromises();
  expect(w.text()).toContain('014-2026-12-003');expect(w.text()).not.toContain('Claim #3');
  expect(w.text()).toContain('2026-12-04 · 90837 · Visit #8');
  await w.get('button').trigger('click');await flushPromises();
  expect(api.get).toHaveBeenCalledWith('/medical-billing/sessions/8/claim-readiness',expect.objectContaining({params:{agencyId:14,clientId:1}}));
  expect(w.text()).toContain('Signed note required');
  await w.setProps({clientId:2});await flushPromises();
  expect(w.text()).toContain('No unmatched completed visits.');expect(w.text()).not.toContain('Visit #8');
  w.unmount();
});
