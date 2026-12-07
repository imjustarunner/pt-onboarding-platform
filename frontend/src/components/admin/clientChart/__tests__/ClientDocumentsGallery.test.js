import { expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia } from 'pinia';
import Gallery from '../ClientDocumentsGallery.vue';
import api from '../../../../services/api';

vi.mock('../../../../services/api', () => ({ default: { get: vi.fn() } }));

it('labels session materials and disables unavailable downloads without calling the open endpoint', async () => {
  api.get.mockImplementation(async url => ({ data: url.endsWith('/chart-artifacts') ? { artifacts: [
    { id: 'phi-1', kind: 'session_material', kindLabel: 'Session material', title: 'Pending worksheet', viewKey: 'phi-1', available: false },
    { id: 'phi-2', kind: 'session_material', kindLabel: 'Session material', title: 'Released worksheet', viewKey: 'phi-2', available: true }
  ] } : {} }));
  const wrapper = mount(Gallery, { props: { clientId: 42 } });
  await flushPromises();
  const cards = wrapper.findAll('.cdg-card');
  expect(cards[0].text()).toContain('Session material');
  expect(cards[0].text()).not.toContain('Signed form');
  expect(cards[0].find('button').attributes('disabled')).toBeDefined();
  expect(cards[1].find('button').attributes('disabled')).toBeUndefined();
  await cards[0].find('button').trigger('click');
  expect(api.get.mock.calls.every(([url]) => url.endsWith('/chart-artifacts') || url.endsWith('/records-copy-blocks'))).toBe(true);
  wrapper.unmount();
});

it('loads only authorized operational records for support and keeps unchecked paper unavailable',async()=>{
 api.get.mockClear();
 api.get.mockImplementation(async url=>({data:url.endsWith('/enrollment-receipts')?{}:url.endsWith('/school-roi-access')?{school_roi_signing:{completed_documents:[{id:17,signed_at:'2026-11-07'}]}}:url.endsWith('/paper-packet-documents')?{documents:[{id:18,scan_status:'pending'},{id:19,scan_status:'clean'}]}:{}}));
 const wrapper=mount(Gallery,{props:{clientId:42,operationalOnly:true,school:true,paperPacket:true}});await flushPromises();
 expect(api.get.mock.calls.map(([url])=>url)).toEqual(['/phi-documents/clients/42/enrollment-receipts','/clients/42/school-roi-access','/clients/42/paper-packet-documents','/phi-documents/clients/42/school-attachments']);
 const cards=wrapper.findAll('.cdg-card');expect(cards).toHaveLength(3);expect(cards[0].text()).toContain('Signed school ROI');expect(cards[1].find('button').exists()).toBe(false);expect(cards[2].find('button').attributes('disabled')).toBeUndefined();wrapper.unmount();
});

it('renders signature and upload dates in the document list', async () => {
  api.get.mockResolvedValue({ data: { artifacts: [
    { id: 'signed', kind: 'packet', title: 'Signed intake packet', signedAt: '2026-11-20' },
    { id: 'uploaded', kind: 'session_material', title: 'Uploaded worksheet', uploadedAt: '2026-11-21' }
  ] } });
  const wrapper = mount(Gallery, { props: { clientId: 42 }, global: { plugins: [createPinia()] } });
  await flushPromises();
  expect(wrapper.find('.cdg-list').text()).toContain('Signed Nov 20, 2026');
  expect(wrapper.find('.cdg-list').text()).toContain('Uploaded Nov 21, 2026');
  wrapper.unmount();
});

it('displays both dates on a verified copy and drops an earlier chart response',async()=>{
 let finish;
 api.get.mockImplementation(async url=>url.includes('/42/')?await new Promise(r=>{finish=r;}):{data:{artifacts:[
   {id:'new',title:'Current signed copy',kindLabel:'Signed form',uploadedAt:'2026-12-02',signedAt:'2026-12-01',hasSignature:true}]}});
 const wrapper=mount(Gallery,{props:{clientId:42},global:{plugins:[createPinia()]}});
 await wrapper.setProps({clientId:43});await flushPromises();
 finish({data:{artifacts:[{id:'old',title:'Earlier chart'}]}});await flushPromises();
 expect(wrapper.text()).toContain('Current signed copy');expect(wrapper.text()).not.toContain('Earlier chart');
 expect(wrapper.text()).toContain('Signed Dec 1, 2026');expect(wrapper.text()).toContain('Uploaded Dec 2, 2026');
 wrapper.unmount();
});
