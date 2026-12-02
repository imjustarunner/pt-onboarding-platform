import {afterEach,it,expect,vi} from 'vitest';
import {shallowMount,flushPromises} from '@vue/test-utils';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:m}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:9,role:'staff'}})}));
vi.mock('../../../store/agency',()=>({useAgencyStore:()=>({currentAgency:{id:2},userAgencies:[{id:2,name:'QA Company',organization_type:'agency',slug:'itsco'}]})}));
vi.mock('../../../store/branding',()=>({useBrandingStore:()=>({})}));
vi.mock('vue-router',()=>({useRoute:()=>({params:{organizationSlug:'itsco'}}),useRouter:()=>({push:vi.fn()})}));
import View from '../OnboardingAdminView.vue';let w;afterEach(()=>w?.unmount());
it('keeps supervisor-pending submissions visible at 100 percent and disables activation until refreshed',async()=>{
 m.get.mockResolvedValue({data:[{id:8,first_name:'QA',last_name:'Hire',status:'ONBOARDING',progress_pct:100,task_total:2,task_completed:2,onboarding_completed_at:'2026-12-01',awaiting_supervisor_count:1}]});
 w=shallowMount(View,{global:{stubs:{RouterLink:true}}});await flushPromises();expect(w.text()).toContain('Submitted · awaiting supervisor signature');
 expect(w.findAll('button').find(b=>b.text()==='Mark active').element.disabled).toBe(true);expect(m.post).not.toHaveBeenCalled();
 m.get.mockResolvedValue({data:[{id:8,first_name:'QA',last_name:'Hire',status:'ONBOARDING',progress_pct:100,task_total:2,task_completed:2,onboarding_completed_at:'2026-12-01',awaiting_supervisor_count:0}]});
 await w.findAll('button').find(b=>b.text().includes('Refresh')).trigger('click');await flushPromises();expect(w.text()).not.toContain('Submitted · awaiting supervisor signature');expect(w.findAll('button').find(b=>b.text()==='Mark active').element.disabled).toBe(false);
});
