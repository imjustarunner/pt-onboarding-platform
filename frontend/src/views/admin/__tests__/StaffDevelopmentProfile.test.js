import {flushPromises,shallowMount} from '@vue/test-utils';
import {createPinia,setActivePinia} from 'pinia';
import {expect,it,vi} from 'vitest';
import UserProfileView from '../UserProfileView.vue';
import api from '../../../services/api';
const data=vi.hoisted(()=>({route:{params:{userId:'77',organizationSlug:'sample'},query:{agencyId:'2',tab:'training'},path:'/sample/admin/users/77'},viewer:{id:88,role:'admin'}}));
vi.mock('vue-router',()=>({useRoute:()=>data.route,useRouter:()=>({replace:vi.fn(),push:vi.fn()}),RouterLink:{}}));
vi.mock('../../../store/auth',()=>({useAuthStore:()=>({user:data.viewer})}));
vi.mock('../../../components/evaluations/AdminUserEvaluationsPanel.vue',()=>({default:{name:'SyntheticEvaluations',template:'<div />'}}));
vi.mock('../../../components/admin/UserTrainingTab.vue',()=>({default:{name:'SyntheticTraining',template:'<div />'}}));
vi.mock('../../../services/api',()=>({default:{get:vi.fn()}}));
it('keeps employee facts in the header and groups hiring, training and evaluations with their original tab links',async()=>{
  const pinia=createPinia();setActivePinia(pinia);
  api.get.mockImplementation(async url=>({data:url==='/users/77'?{id:77,role:'provider',status:'ACTIVE_EMPLOYEE',is_active:1,first_name:'Test',last_name:'Employee',service_focus:'Counseling'}:
    url.endsWith('/agencies')?[{id:2,name:'Sample',organization_type:'agency'}]:[]}));
  const w=shallowMount(UserProfileView,{global:{plugins:[pinia],stubs:{RouterLink:true}}});
  try {
    await flushPromises();
    const nav=w.get('nav[aria-label="Staff development"]');
    expect(nav.findAll('button').map(b=>b.text())).toEqual(['Hiring','Training','Evaluations']);
    expect(nav.get('[aria-current="page"]').text()).toBe('Training');
    await nav.findAll('button')[0].trigger('click');
    expect(w.get('.hiring-profile-section').find('hiring-person-bar-stub').exists()).toBe(true);
    const header=w.get('[data-tour="user-profile-header"]');
    expect(header.find('hiring-person-bar-stub').exists()).toBe(false);
    expect(header.text()).toContain('Employee Status');
    expect(header.text()).toContain('Service Focus');
    expect(header.text()).toContain('Counseling');
    await nav.findAll('button')[2].trigger('click');
    expect(w.text()).toContain('Employee Evaluations');
  } finally { w.unmount(); }
});

it('offers training and evaluations without hiring controls for a viewer without hiring access',async()=>{
  data.viewer.role='support';
  const pinia=createPinia();setActivePinia(pinia);
  api.get.mockImplementation(async url=>({data:url==='/users/77'?{id:77,role:'provider',status:'ACTIVE_EMPLOYEE',is_active:1}:[]}));
  const w=shallowMount(UserProfileView,{global:{plugins:[pinia],stubs:{RouterLink:true}}});
  try {
    await flushPromises();
    expect(w.get('nav[aria-label="Staff development"]').findAll('button').map(b=>b.text())).toEqual(['Training','Evaluations']);
    expect(w.find('.hiring-profile-section').exists()).toBe(false);
  } finally {w.unmount();data.viewer.role='admin';}
});
