import{afterEach,beforeEach,describe,expect,it,vi}from'vitest';
import{mount,flushPromises}from'@vue/test-utils';
import{createMemoryHistory,createRouter}from'vue-router';
import { publicDomainHistory } from '../../../utils/publicDomainRouting.js';
import Website from'../NluPublicWebsite.vue';
import api from'../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
let wrapper,branding,fail=false;
const provider={id:27,displayName:'Real Provider',title:'Counselor',specialties:['Learning','Learning'],profile:{publicBlurb:'The saved profile biography.'}};
async function render(section='',host=''){const router=createRouter({history:publicDomainHistory(createMemoryHistory(),host),routes:[{path:'/p/nlu/:section?',component:Website},{path:'/careers/:agencySlug',component:{template:'<div />'}},{path:'/:pathMatch(.*)*',component:{template:'<div />'}}]});await router.push('/p/nlu'+(section?'/'+section:''));wrapper=mount(Website,{global:{plugins:[router]}});await flushPromises();return router;}
beforeEach(()=>{branding={};fail=false;vi.clearAllMocks();api.get.mockImplementation(async url=>{if(url==='/public/marketing-pages/partners')return{data:{partners:[]}};if(url==='/public/marketing-pages/nlu'){if(fail)throw{response:{status:404}};return{data:{page:{slug:'nlu',branding}}};}return{data:{providers:[provider]}};});});
afterEach(()=>wrapper?.unmount());
describe('Next Level Up website',()=>{
 it('renders a Services overview with the existing service details and enrollment paths',async()=>{
  await render('services','nextleveluplcc.com');
  expect(wrapper.get('h1').text()).toBe('Explore our services');
  const services=wrapper.get('[data-analytics-id="service-paths"]');
  expect(services.findAll('article')).toHaveLength(3);
  for(const slug of ['tutoring','counseling','therapy-tutoring'])expect(services.find(`a[href="/${slug}"]`).exists()).toBe(true);
  expect(services.find('a[href="/join/nlu/counseling"]').exists()).toBe(true);
  expect(services.find('a[href="/join/nlu/learning?program=bridge"]').exists()).toBe(true);
  expect(wrapper.text()).not.toContain('Page not found');
  expect(api.post).not.toHaveBeenCalled();
 });
 it('links the top navigation and footer to /careers and retains NLU when opened',async()=>{
  const router=await render('', 'nextleveluplcc.com');
  const link=wrapper.get('nav[aria-label="Primary"] a[href="/careers"]');
  expect(link.text()).toBe('Careers');
  expect(wrapper.get('nav[aria-label="Footer"] a[href="/careers"]').text()).toBe('Careers');
  await link.trigger('click');await flushPromises();
  expect(router.currentRoute.value.params).toEqual({agencySlug:'nlu'});
 });
 it('offers evidence and its limits on both T+T routes without presenting a program trial',async()=>{const router=await render('therapy-tutoring');for(const section of ['therapy-tutoring','how-it-works','therapy-plus-tutoring']){await router.push('/p/nlu/'+section);await flushPromises();const evidence=wrapper.get('[data-analytics-id="learning-evidence"]');expect(evidence.findAll('article')).toHaveLength(3);expect(evidence.text()).toContain('did not evaluate NLU');expect(evidence.text()).toContain('two found no effect');expect(evidence.findAll('a').map(a=>new URL(a.attributes('href')).hostname)).toEqual(['srcd.onlinelibrary.wiley.com','jamanetwork.com','journals.sagepub.com']);expect(evidence.text()).toContain('Academic instruction still matters');}await router.push('/p/nlu/counseling');await flushPromises();expect(wrapper.find('[data-analytics-id="learning-evidence"]').exists()).toBe(false);});
 it('renders each requested page with one heading and its own content',async()=>{const router=await render();for(const page of ['','tutoring','counseling','therapy-tutoring','how-it-works','get-started','about','academic-acceleration','learning-center']){await router.push('/p/nlu'+(page?'/'+page:''));await flushPromises();expect(wrapper.findAll('h1')).toHaveLength(1);expect(wrapper.find('.nlu-hero').exists()).toBe(true);}expect(wrapper.text()).toContain('K–12 individual tutoring is available now');});
 it('keeps future programs pending and routes active tutoring to enrollment',async()=>{const router=await render('academic-acceleration');expect(wrapper.find('.nlu-hero').text()).toContain('Coming soon');expect(wrapper.find('.nlu-hero a').attributes('href')).toBe('/p/nlu/contact?topic=academic_acceleration');await router.push('/p/nlu/get-started');await flushPromises();expect(wrapper.find('a[href="/join/nlu/learning?program=tutoring"]').exists()).toBe(true);expect(wrapper.find('a[href="/join/nlu/counseling"]').exists()).toBe(true);});
 it('uses actual profiles, deduplicates tags, and filters by name',async()=>{await render('providers');expect(wrapper.find('.nlu-provider-bio').text()).toBe(provider.profile.publicBlurb);expect(wrapper.findAll('.nlu-tags span')).toHaveLength(1);expect(wrapper.find('.nlu-provider a').attributes('href')).toBe('/nlu/provider/27?serviceType=counseling');await wrapper.find('input[type="search"]').setValue('missing');expect(wrapper.findAll('.nlu-provider')).toHaveLength(0);});
 it('shows directory profiles while the calendar is pending and keeps them when it fails',async()=>{
  const existing=api.get.getMockImplementation();let rejectCalendar;
  api.get.mockImplementation((url,config)=>config?.params?.view==='availability'?new Promise((resolve,reject)=>{rejectCalendar=reject;}):existing(url,config));
  await render('providers');
  expect(wrapper.find('.nlu-provider').text()).toContain('Real Provider');
  expect(wrapper.text()).not.toContain('Loading providers…');
  expect(rejectCalendar).toBeTypeOf('function');
  rejectCalendar(new Error('Calendar unavailable'));await flushPromises();
  expect(wrapper.find('.nlu-provider').text()).toContain('Real Provider');
  expect(wrapper.text()).not.toContain('Provider information is temporarily unavailable');
 });
 it('opens family navigation and closes it on Escape',async()=>{await render();await wrapper.find('.nlu-families>button').trigger('click');expect(wrapper.findAll('.nlu-mega-column')).toHaveLength(4);expect(wrapper.find('.nlu-mega a[href="/nlu/login"]').exists()).toBe(true);await wrapper.find('.nlu-header').trigger('keydown',{key:'Escape'});expect(wrapper.find('.nlu-mega').exists()).toBe(false);});
 it('applies saved page copy and rejects unsafe image overrides',async()=>{branding={nluWebsite:{pages:{tutoring:{title:'Our edited tutoring page',body:'Saved introduction',imageUrl:'javascript:alert(1)'}}}};await render('tutoring');expect(wrapper.find('h1').text()).toBe('Our edited tutoring page');expect(wrapper.find('.nlu-hero').attributes('style')).toContain('/assets/nlu/learning.png');expect(wrapper.text()).toContain('Saved introduction');});
 it('respects unpublished pages and unknown sections',async()=>{fail=true;await render();expect(wrapper.text()).toContain('not published');expect(wrapper.find('.nlu-hero').exists()).toBe(false);wrapper.unmount();fail=false;await render('unknown-page');expect(wrapper.find('h1').text()).toBe('Page not found');});
 it('shows program details directly and routes bridge enrollment through learning',async()=>{await render('therapy-tutoring');expect(wrapper.find('[data-analytics-id="service-paths"]').exists()).toBe(false);expect(wrapper.find('[data-analytics-id="program-services"]').text()).toContain('small-group');expect(wrapper.find('.nlu-hero a').attributes('href')).toBe('/join/nlu/learning?program=bridge');});
 it('keeps program context in provider navigation and has a dedicated About page',async()=>{const router=await render('academic-acceleration');await wrapper.find('.nlu-hero a.nlu-outline').trigger('click');await flushPromises();expect(router.currentRoute.value.query).toEqual({service:'tutoring',program:'academic-acceleration'});expect(api.get).toHaveBeenCalledWith('/public/agency-services/nlu/tutors',expect.objectContaining({params:expect.objectContaining({learningProgram:'academic-acceleration',view:'directory'})}));await router.push('/p/nlu/about');await flushPromises();expect(wrapper.text()).toContain('dedicated teacher and counselor');expect(wrapper.find('[data-analytics-id="service-paths"]').exists()).toBe(false);});
 it('does not close the family menu when pointer leaves the trigger',async()=>{await render();await wrapper.find('.nlu-families>button').trigger('click');await wrapper.find('.nlu-families').trigger('mouseleave');expect(wrapper.find('.nlu-mega').exists()).toBe(true);});
 it('offers all services in the header while preserving the selected program in enrollment links',async()=>{await render('providers?service=tutoring&program=bridge');expect(wrapper.find('.nlu-header-cta').attributes('href')).toBe('/join/nlu');expect(wrapper.find('.nlu-header-portal').attributes('href')).toBe('https://app.nextleveluplcc.com/login');expect(wrapper.find('.nlu-hero a').attributes('href')).toBe('/join/nlu/learning?program=bridge');expect(wrapper.find('.nlu-final .nlu-button').attributes('href')).toBe('/join/nlu/learning?program=bridge');expect(wrapper.find('.nlu-hero a.nlu-outline').attributes('href')).toBe('/nlu/find-tutor?program=bridge');});
 it('groups visible learn-more and enrollment actions for each program',async()=>{await render('get-started');const actions=wrapper.findAll('.nlu-service-actions');expect(actions).toHaveLength(3);for(const group of actions){expect(group.findAll('a').map(a=>a.text())).toEqual(['Learn more →','Enroll →']);expect(group.find('a.nlu-outline').exists()).toBe(true);}});
 it('explains clinical treatment and uses a counseling-specific process',async()=>{await render('counseling');expect(wrapper.find('.nlu-hero').text()).toContain('psychotherapy');expect(wrapper.find('[data-analytics-id="mental-health-care"]').text()).toContain('licensed clinical supervision');const process=wrapper.find('[data-analytics-id="process"]');expect(process.text()).toContain('Clinical assessment');expect(process.text()).toContain('Treatment planning');expect(process.text()).not.toContain('academic needs');});

});
it('puts tutoring price and getting-started information on both the home and tutoring pages',async()=>{
 const router=await render();
 for(const section of ['', 'tutoring']) {
  await router.push('/p/nlu'+(section?'/'+section:''));await flushPromises();
  expect(wrapper.get('.nlu-hero a[href="#nlu-learning-start"]').text()).toContain('prices');
  expect(wrapper.get('#nlu-learning-start').text()).toContain('Confirm the plan and price');
  expect(wrapper.get('#nlu-learning-start').findAll('ol li')).toHaveLength(3);
 }
});
