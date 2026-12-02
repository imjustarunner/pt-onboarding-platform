import { afterEach,it,expect,vi } from 'vitest';
import { shallowMount,flushPromises } from '@vue/test-utils';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:m}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:9,role:'staff'}})}));
vi.mock('../../../store/agency',()=>({useAgencyStore:()=>({currentAgency:{id:2},userAgencies:[{id:2,name:'QA Company',organization_type:'agency',slug:'itsco'}]})}));
vi.mock('../../../store/branding',()=>({useBrandingStore:()=>({})}));
vi.mock('vue-router',()=>({useRoute:()=>({params:{organizationSlug:'itsco'}}),useRouter:()=>({push:vi.fn()})}));
import PreHire from '../PreHireView.vue';
import Onboarding from '../OnboardingAdminView.vue';
let wrapper;afterEach(()=>wrapper?.unmount());
it.each([[PreHire,'PREHIRE_OPEN'],[Onboarding,'ONBOARDING']])('opens a reminder preview from the company list without dispatching an invitation',async(View,status)=>{
  vi.clearAllMocks();m.get.mockResolvedValue({data:[{id:715,first_name:'Casey',status,progress_pct:50,task_total:6,task_completed:3}]});
  wrapper=shallowMount(View,{global:{stubs:{RouterLink:true}}});await flushPromises();
  await wrapper.findAll('button').find(b=>b.text()==='Send portal reminder').trigger('click');
  const dialog=wrapper.findComponent({name:'PortalReminderDialog'});expect(dialog.exists()).toBe(true);expect(dialog.props()).toMatchObject({candidate:{id:715},agencyId:'2'});
  expect(m.post).not.toHaveBeenCalled();
});
