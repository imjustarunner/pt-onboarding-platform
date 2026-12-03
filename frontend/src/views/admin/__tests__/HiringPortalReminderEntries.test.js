import { afterEach,it,expect,vi } from 'vitest';
import { reactive } from 'vue';
import { shallowMount,flushPromises } from '@vue/test-utils';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn(),replace:vi.fn(),route:null}));
vi.mock('../../../services/api',()=>({default:m}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:{id:9,role:'staff'}})}));
vi.mock('../../../store/agency',()=>({useAgencyStore:()=>({currentAgency:{id:2},userAgencies:[{id:2,name:'QA Company',organization_type:'agency',slug:'itsco'},{id:6,name:'Next Level Up',organization_type:'agency',slug:'nlu'}]})}));
vi.mock('../../../store/branding',()=>({useBrandingStore:()=>({})}));
vi.mock('vue-router',()=>({useRoute:()=>m.route,useRouter:()=>({push:vi.fn(),replace:m.replace})}));
import PreHire from '../PreHireView.vue';
import Onboarding from '../OnboardingAdminView.vue';
let wrapper;afterEach(()=>wrapper?.unmount());
it.each([[PreHire,'PREHIRE_OPEN'],[Onboarding,'ONBOARDING']])('opens a reminder preview from the company list without dispatching an invitation',async(View,status)=>{
  m.route = reactive({ params: { organizationSlug: 'itsco' }, query: {} });
  vi.clearAllMocks();m.get.mockResolvedValue({data:[{id:715,first_name:'Casey',status,progress_pct:50,task_total:6,task_completed:3}]});
  wrapper=shallowMount(View,{global:{stubs:{RouterLink:true}}});await flushPromises();
  await wrapper.findAll('button').find(b=>b.text()==='Send portal reminder').trigger('click');
  const dialog=wrapper.findComponent({name:'PortalReminderDialog'});expect(dialog.exists()).toBe(true);expect(dialog.props()).toMatchObject({candidate:{id:715},agencyId:'2'});
  expect(m.post).not.toHaveBeenCalled();
});

it.each([[PreHire,'/hiring/prehire-candidates'],[Onboarding,'/hiring/onboarding-candidates']])(
  'uses the People Operations company filter without changing the workspace prefix', async (View, endpoint) => {
    m.route = reactive({ params: {}, query: { agencyId: '6' } });
    m.get.mockResolvedValue({ data: [] });
    wrapper = shallowMount(View, { global: { stubs: { RouterLink: true } } });
    await flushPromises();
    expect(m.get).toHaveBeenCalledWith(endpoint, { params: { agencyId: '6' } });
    expect(wrapper.findComponent({ name: 'HiringHubSwitcher' }).props()).toMatchObject({ agencyId: '6', orgPrefix: '' });
    m.route.query.agencyId = '2';
    await flushPromises();
    expect(m.get).toHaveBeenLastCalledWith(endpoint, { params: { agencyId: '2' } });
  }
);
