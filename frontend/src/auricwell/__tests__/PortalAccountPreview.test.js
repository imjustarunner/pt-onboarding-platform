import { createMemoryHistory, createRouter } from 'vue-router';
import { createPinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
import api from '../../services/api';
import PortalAccountPreview from '../PortalAccountPreview.vue';

vi.mock('../../services/api', () => ({default:{get:vi.fn(), post:vi.fn()}}));

const props = {
  account:{id:12,name:'Test Client'},
  agency:{id:2,name:'Example Practice'},
  client:{id:7}
};
const profile = {
  name:'Test Client', accountType:'self', clientType:'clinical', limited:false, documents:true,
  billingOnly:false, appointments:true, plan:true, services:[{id:5,label:'Counseling',providerName:'Test Clinician'}],
  branding:{clinical:true,learning:false,name:'Example Practice',slug:'example'}
};
const responses = {
  profile,
  appointments:{appointments:[{
    id:30,startAt:'2035-01-02T23:15:00Z',endAt:'2035-01-03T00:15:00Z',timeZone:'America/Denver',
    providerName:'Test Clinician',status:'scheduled',modality:'VIRTUAL', joinUrl:'https://example.test/client-only'
  }]},
  'pending-documents':{sessions:[{items:[{id:19,clientId:7,childName:'Test Client',label:'Disclosure Statement'}]}]},
  'intake-documents':{documents:[]},
  'shared-files':{files:[{id:21,title:'Shared instructions',file_name:'shared-instructions.pdf'}]},
  'payment-tasks':{tasks:[]},
  forms:{shares:[]},
  balances:{balances:[]}
};
const button = (wrapper, label) => wrapper.findAll('button').find(element => element.text() === label);

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (url, {params}) => {
    expect(url).toBe('/portal-admin/clients/7/accounts/12/read');
    expect(params.agencyId).toBe(2);
    return {data:responses[params.resource] || {}};
  });
});

async function openPreview() {
  const router = createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{template:'<div />'}}]});
  await router.push('/');
  const wrapper = mount(PortalAccountPreview,{props,global:{plugins:[router,createPinia()]}});
  await flushPromises();
  return wrapper;
}

it('uses the portal shell and client-facing visits and documents with staff-scoped reads', async () => {
  const wrapper = await openPreview();
  expect(wrapper.text()).toContain('Read-only portal preview');
  expect(wrapper.get('#preview-2-7-12-content h1').text()).toBe('My overview');
  expect(wrapper.text()).toContain('Upcoming appointments');
  expect(wrapper.text()).toContain('4:15 PM');
  await button(wrapper.get('aside'), 'Appointments').trigger('click');
  await flushPromises();
  expect(wrapper.get('#appointment-30').text()).toContain('Test Clinician');
  expect(wrapper.text()).toContain('Online');
  expect(wrapper.find('a[href="https://example.test/client-only"]').exists()).toBe(false);
  expect(wrapper.text()).not.toContain('Request reschedule');
  await button(wrapper.get('aside'), 'Tasks & documents').trigger('click');
  await flushPromises();
  expect(wrapper.get('.pending-docs').text()).toContain('Disclosure Statement');
  expect(wrapper.get('.pending-docs').find('a').exists()).toBe(false);
  expect(wrapper.text()).toContain('Shared instructions');
  expect(api.post).not.toHaveBeenCalled();
  wrapper.unmount();
});

it('does not query visits or display care navigation for a billing-only account', async () => {
  api.get.mockResolvedValueOnce({data:{...profile, billingOnly:true, documents:false, appointments:false, plan:false}});
  const wrapper = await openPreview();
  expect(wrapper.get('aside').text()).toContain('Balances & payments');
  expect(wrapper.get('aside').text()).not.toContain('Appointments');
  expect(wrapper.get('aside').text()).not.toContain('Tasks & documents');
  expect(api.get.mock.calls.some(([,options]) => options.params.resource === 'appointments')).toBe(false);
  wrapper.unmount();
});
