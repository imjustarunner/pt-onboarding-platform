import {afterEach, expect, it, vi} from 'vitest';
import {mount, flushPromises} from '@vue/test-utils';
import {reactive} from 'vue';
import View from '../PlotlineCompanyView.vue';

const fixture = vi.hoisted(() => ({get:vi.fn(), agencies:null, route:null}));
vi.mock('../../services/api',()=>({default:{get:fixture.get}}));
vi.mock('../../store/auth',()=>({useAuthStore:()=>({user:{id:903},loginVisitId:'fixture'})}));
vi.mock('../../store/agency',()=>({useAgencyStore:()=>fixture.agencies}));
vi.mock('vue-router',()=>({useRoute:()=>fixture.route}));
let view;
afterEach(()=>view?.unmount());
it('applies only the current authorized company when the prior membership lookup arrives late',async()=>{
  const companies = [463,464].map(id=>({id,slug:'company-'+id,theme_settings:{accent:'test'}}));
  fixture.route = reactive({params:{agencyId:'463'}});
  fixture.agencies = {setNavigationSlug:vi.fn(),applyLoginAgencies:vi.fn(),setCurrentAgency:vi.fn()};
  let release, pending = true;
  fixture.get.mockImplementation(async (url,opts)=>{
    if(url==='/users/me/agencies'){
      if(pending){pending=false;return new Promise(done=>{release=()=>done({data:companies});});}
      return {data:companies};
    }
    const agencyId=Number(url.split('/').at(-1));
    expect(Number(opts.headers['X-Agency-Id'])).toBe(agencyId);
    return {data:{agencyId, name:'Company '+agencyId, brand:{}, timezone:'UTC', trial:{trialEndsAt:'2027-01-01'}}};
  });
  view=mount(View,{global:{stubs:{RouterLink:true}}});
  await flushPromises();
  fixture.route.params.agencyId='464';
  await flushPromises();
  release();await flushPromises();
  expect(view.get('h1').text()).toContain('464');
  expect(fixture.agencies.setCurrentAgency.mock.calls.map(([org])=>org.id)).toEqual([464]);
  expect(fixture.agencies.setCurrentAgency.mock.calls[0][0].theme_settings.accent).toBe('test');
});
