import {it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import Dashboard from '../FamilyDashboard.vue';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(async()=>({data:{appointments:[],threads:[],balances:[]}}))}}));
const profile={client_id:8,agency_id:2,full_name:'Synthetic Child',school_affiliations:[{name:'Synthetic School',status:'current',providers:[{id:12,name:'Taylor Provider',credential:'LPC',bio:'Published biography',photo_url:'/public-photo.png',profile_url:'/synthetic/provider/12',status:'current'}]}]};
it('shows assigned school providers even before a message conversation exists',async()=>{
 const w=mount(Dashboard,{props:{profiles:[profile]}});await flushPromises();expect(w.get('.school-care-team').text()).toContain('Taylor Provider, LPC');expect(w.get('.school-care-team').text()).toContain('Synthetic Child · Synthetic School');expect(w.get('.school-care-team a').attributes('href')).toBe('/synthetic/provider/12');expect(w.text()).not.toContain('Your teams will appear');w.unmount();
});
it('does not reveal school providers for restricted or former relationships',async()=>{
 const w=mount(Dashboard,{props:{profiles:[{...profile,no_view:true}]}});await flushPromises();expect(w.find('.school-care-team').exists()).toBe(false);await w.setProps({profiles:[{...profile,school_affiliations:[{...profile.school_affiliations[0],status:'former'}]}]});await flushPromises();expect(w.find('.school-care-team').exists()).toBe(false);w.unmount();
});
