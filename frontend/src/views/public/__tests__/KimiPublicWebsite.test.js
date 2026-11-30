import{afterEach,beforeEach,describe,expect,it,vi}from'vitest';
import{mount,flushPromises}from'@vue/test-utils';
import{createMemoryHistory,createRouter}from'vue-router';
import Website from'../KimiPublicWebsite.vue';
import {kimiWebsite,kimiPackages,kimiDocuments}from'../../../../../backend/src/seeds/kimiContent.js';
import api from'../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
let wrapper;
const catalog=kimiPackages.map((p,i)=>({...p,id:i+1,sessionCount:p.sessions,amountCents:null}));
async function render(section=''){const router=createRouter({history:createMemoryHistory(),routes:[{path:'/p/kimi/:section?',component:Website},{path:'/:pathMatch(.*)*',component:{template:'<div />'}}]});await router.push('/p/kimi'+(section?'/'+section:''));wrapper=mount(Website,{global:{plugins:[router]}});await flushPromises();return router;}
beforeEach(()=>{vi.clearAllMocks();api.get.mockImplementation(async url=>({data:url.endsWith('coaching-catalog')?{packages:catalog}:{page:{slug:'kimi',branding:{kimiWebsite:structuredClone(kimiWebsite)}}}}));});
afterEach(()=>wrapper?.unmount());
describe('Kimi independent coaching website',()=>{
 it('submits a published consultation time within Kimi’s agency and keeps details after a send failure',async()=>{
  const startAt=new Date(Date.now()+86400000).toISOString(),endAt=new Date(Date.parse(startAt)+1800000).toISOString();
  api.get.mockImplementation(async url=>({data:url.endsWith('/slots')?{slots:[{startAt,endAt}]}:url.endsWith('coaching-catalog')?{packages:catalog}:{page:{slug:'kimi',branding:{kimiWebsite}}}}));
  await render('consultation');const form=wrapper.find('.kimi-consultation form');
  await form.find('input[autocomplete=name]').setValue('Sample Person');await form.find('input[type=email]').setValue('kimi-test@example.com');
  for(const box of form.findAll('input[type=checkbox]'))await box.setValue(true);
  await form.trigger('submit');await flushPromises();await wrapper.get('.consult-slot').trigger('click');
  await wrapper.get('.consult-actions .consult-button').trigger('click');api.post.mockRejectedValueOnce(Error('offline'));
  await wrapper.get('.consult-actions .consult-button').trigger('click');await flushPromises();
  expect(wrapper.text()).toContain('Sample Person');expect(wrapper.text()).toContain('We couldn’t send your request');
  expect(api.post).toHaveBeenCalledWith('/public/agency-services/kimi/requests',expect.objectContaining({providerId:532,serviceType:'coaching',startAt,endAt,email:'kimi-test@example.com'}),expect.anything());
  api.post.mockResolvedValueOnce({data:{}});await wrapper.get('.consult-actions .consult-button').trigger('click');await flushPromises();expect(wrapper.text()).toContain('Your request has been received');
 });
 it('renders seeded pages and navigates without blank screens',async()=>{const router=await render();for(const s of Object.keys(kimiWebsite.pages)){await router.push('/p/kimi/'+(s==='home'?'':s));await flushPromises();expect(wrapper.findAll('h1')).toHaveLength(1);expect(wrapper.find('h1').text()).toBe(kimiWebsite.pages[s].title);}});
 it('uses live package counts and leaves missing prices unquoted',async()=>{await render('packages');expect(wrapper.findAll('.kimi-package')).toHaveLength(4);expect(wrapper.text()).toContain('6 sessions · 60 minutes each');expect(wrapper.findAll('.kimi-price').every(p=>p.text()==='Contact Kimi for pricing')).toBe(true);expect(wrapper.find('.kimi-package a').attributes('href')).toBe('/p/kimi/consultation?package=1');});
 it('routes counseling through NLU and coaching through its own enrollment',async()=>{const router=await render('counseling');expect(wrapper.find('.kimi-hero a').attributes('href')).toBe('/join/nlu/counseling?source=kimi');expect(wrapper.text()).toContain('psychotherapy');await router.push('/p/kimi/enroll');await flushPromises();expect(wrapper.find('a[href="/intake/kimi-coaching-enrollment"]').exists()).toBe(true);expect(kimiDocuments.every(d=>d.sections.length>3)).toBe(true);expect(JSON.stringify(kimiDocuments)).not.toContain('HIPAA Notice');});
 it('carries the selected package into its original coaching enrollment',async()=>{const router=await render('enroll');await router.push('/p/kimi/enroll?package=2');await flushPromises();expect(wrapper.find('a[href="/intake/kimi-coaching-enrollment?coachingPackage=momentum"]').exists()).toBe(true);});
 it('shows a useful unavailable state on catalog failure',async()=>{api.get.mockImplementation(async url=>{if(url.endsWith('coaching-catalog'))throw Error('offline');return{data:{page:{slug:'kimi',branding:{kimiWebsite}}}}});await render('packages');expect(wrapper.text()).toContain('Package information is temporarily unavailable');expect(wrapper.findAll('.kimi-package')).toHaveLength(0);});
 it('offers NLU handoff without submitting coaching form data',async()=>{await render('consultation');await wrapper.find('.kimi-consultation select').setValue('counseling');expect(wrapper.find('a[href="/join/nlu/counseling?source=kimi"]').exists()).toBe(true);expect(wrapper.find('.kimi-consultation button[type="submit"]').exists()).toBe(false);expect(api.post).not.toHaveBeenCalled();});
 it('requires consent and only fetches Kimi practice openings',async()=>{await render('consultation');const form=wrapper.find('.kimi-consultation form');await form.trigger('submit');expect(api.get).not.toHaveBeenCalledWith(expect.stringContaining('/slots'),expect.anything());for(const box of form.findAll('input[type="checkbox"]'))await box.setValue(true);await form.trigger('submit');await flushPromises();expect(api.get).toHaveBeenCalledWith('/public/agency-services/kimi/providers/532/slots',expect.objectContaining({params:expect.objectContaining({serviceType:'coaching'})}));expect(wrapper.text()).toContain('No published consultation times');expect(api.post).not.toHaveBeenCalled();});
 it('closes mobile navigation on route changes and handles unknown sections',async()=>{const router=await render();await wrapper.find('.kimi-menu').trigger('click');expect(wrapper.find('#kimi-nav.is-open').exists()).toBe(true);await router.push('/p/kimi/about');await flushPromises();expect(wrapper.find('#kimi-nav.is-open').exists()).toBe(false);await router.push('/p/kimi/missing');await flushPromises();expect(wrapper.find('h1').text()).toBe('Page not found');});
});
