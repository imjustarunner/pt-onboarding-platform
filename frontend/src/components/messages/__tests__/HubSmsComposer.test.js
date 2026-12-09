import { afterEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import HubSmsComposer from '../HubSmsComposer.vue';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
let wrapper;
afterEach(() => {
  wrapper?.unmount();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('clears the recipient when the sender changes and sends only the newly confirmed recipient', async () => {
  vi.useFakeTimers();
  api.get.mockImplementation(async (url, config) => url.endsWith('sms-lines')
    ? { data: { lines: [
      { agencyId: 2, agencyName: 'ITSCO', numberId: 6, phoneNumber: '+17195550100' },
      { agencyId: 6, agencyName: 'Next Level Up', numberId: 8, phoneNumber: '+17195550101' }
    ] } }
    : { data: { recipients: [config.params.numberId === 6
      ? { clientId: 10, guardianUserId: 90, name: 'Morgan Parent', clientName: 'Child A', relationship: 'Guardian', phoneEnding: '1100' }
      : { clientId: 20, guardianUserId: 91, name: 'Riley Parent', clientName: 'Child B', relationship: 'Guardian', phoneEnding: '1200' }] } });
  api.post.mockResolvedValue({ data: {} });
  wrapper = mount(HubSmsComposer, { props: { agencyId: 2, viewerId: 5 } });
  await flushPromises();
  await wrapper.get('input[type="search"]').setValue('Parent');
  await vi.advanceTimersByTimeAsync(301);
  await wrapper.get('.sms-recipients button').trigger('click');
  await wrapper.get('textarea').setValue('Hello');
  wrapper.get('textarea').element.setSelectionRange(5, 5);
  await wrapper.get('.message-link-button').trigger('click');
  await wrapper.get('.message-link-panel input').setValue('example.org/appointments?day=Tuesday');
  await wrapper.get('.message-link-actions button').trigger('click');
  expect(wrapper.get('textarea').element.value).toBe('Hello https://example.org/appointments?day=Tuesday');
  await wrapper.get('select').setValue('8');
  expect(wrapper.get('button[type="submit"]').element.disabled).toBe(true);
  expect(wrapper.text()).not.toContain('Morgan Parent');
  await vi.advanceTimersByTimeAsync(301);
  await wrapper.get('.sms-recipients button').trigger('click');
  await wrapper.get('form').trigger('submit');
  await vi.waitFor(() => expect(api.post).toHaveBeenCalledTimes(1));
  expect(api.post).toHaveBeenCalledExactlyOnceWith('/messages/send', {
    conversaIntentId: expect.stringMatching(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i), clientId: 20, guardianUserId: 91, numberId: 8, body: 'Hello https://example.org/appointments?day=Tuesday', startNewConversation: true
  }, { skipGlobalLoading: true });
});

it('keeps sending disabled after a failed eligibility search and recovers with a fresh lookup',async()=>{
 vi.useFakeTimers();let lookups=0;
 api.get.mockImplementation(async url=>{
  if(url.endsWith('sms-lines'))return {data:{lines:[{agencyId:10,agencyName:'Synthetic agency',numberId:60,phoneNumber:'+13035550100'}]}};
  if(++lookups===1)throw Object.assign(new Error('Synthetic lookup failure'),{response:{status:500}});
  return {data:{recipients:[{clientId:1,guardianUserId:null,name:'Synthetic Client',clientName:'Synthetic Client',relationship:'Client',phoneEnding:'0101'}]}};
 });
 wrapper=mount(HubSmsComposer,{props:{agencyId:10}});await flushPromises();
 await wrapper.get('input[type="search"]').setValue('Synthetic');await vi.advanceTimersByTimeAsync(301);
 expect(wrapper.text()).toContain('Could not check text eligibility');expect(wrapper.find('.sms-recipients button').exists()).toBe(false);
 expect(wrapper.get('button[type="submit"]').element.disabled).toBe(true);expect(api.post).not.toHaveBeenCalled();
 await wrapper.get('input[type="search"]').setValue('Synthetic Client');await vi.advanceTimersByTimeAsync(301);
 expect(wrapper.text()).not.toContain('Could not check text eligibility');expect(wrapper.get('.sms-recipients button').text()).toContain('Synthetic Client');
 expect(lookups).toBe(2);expect(api.post).not.toHaveBeenCalled();
});

it('opens a client list without typing and loads the remaining confirmed recipients',async()=>{
 vi.useFakeTimers();
 api.get.mockImplementation(async(url,{params}={})=>url.endsWith('sms-lines')
  ? {data:{lines:[{agencyId:2,agencyName:'Example agency',numberId:6,phoneNumber:'+13035550100'}]}}
  : {data:params.cursor
   ? {recipients:[{clientId:2,guardianUserId:92,name:'Casey Parent',clientName:'Second Child',relationship:'Parent',phoneEnding:'0102'}],nextCursor:null}
   : {recipients:[{clientId:1,guardianUserId:91,name:'Morgan Parent',clientName:'First Child',relationship:'Parent',phoneEnding:'0101'}],nextCursor:'25'}});
 wrapper=mount(HubSmsComposer,{props:{agencyId:2}});await flushPromises();
 await vi.advanceTimersByTimeAsync(301);
 expect(wrapper.get('input[type="search"]').element.value).toBe('');
 expect(wrapper.get('.sms-recipients button').text()).toContain('First Child');
 expect(wrapper.get('.sms-recipients button').text()).toContain('Text Morgan Parent');
 expect(api.get.mock.calls.at(-1)[1].params).toMatchObject({agencyId:2,numberId:6,browse:'1',q:''});
 await wrapper.findAll('button').find(button=>button.text()==='Load more clients').trigger('click');await flushPromises();
 expect(wrapper.findAll('.sms-recipients button')).toHaveLength(2);
 expect(wrapper.text()).toContain('Second Child');
 expect(wrapper.findAll('button').some(button=>button.text()==='Load more clients')).toBe(false);
 await wrapper.get('input[type="search"]').setValue('Casey');
 await vi.advanceTimersByTimeAsync(301);
 expect(api.get.mock.calls.at(-1)[1].params).toMatchObject({q:'Casey',cursor:undefined});
 expect(api.post).not.toHaveBeenCalled();
});

it('discards an old recipient list when switching organizations during a pending browse',async()=>{
 vi.useFakeTimers();let finish;
 api.get.mockImplementation(async(url,{params}={})=>{
  if(url.endsWith('sms-lines'))return {data:{lines:[{agencyId:2,numberId:6},{agencyId:3,numberId:7}]}};
  if(params.numberId===6)return new Promise(resolve=>{finish=resolve;});
  return {data:{recipients:[{clientId:2,name:'Correct Client',clientName:'Correct Client',relationship:'Client',phoneEnding:'0102'}]}};
 });
 wrapper=mount(HubSmsComposer,{props:{agencyId:2}});await flushPromises();
 await vi.advanceTimersByTimeAsync(301);
 await wrapper.get('select').setValue('7');await vi.advanceTimersByTimeAsync(301);
 finish({data:{recipients:[{clientId:1,name:'Old Agency Client',clientName:'Old Agency Client',relationship:'Client'}]}});
 await flushPromises();
 expect(wrapper.text()).toContain('Correct Client');
 expect(wrapper.text()).not.toContain('Old Agency Client');
});

it('keeps Send disabled and gives chart verification guidance for a completed search with no eligible recipient', async () => {
 vi.useFakeTimers();
 api.get.mockImplementation(async url=>({data:url.endsWith('sms-lines')
  ? {lines:[{agencyId:2,numberId:6}]}
  : {recipients:[],nextCursor:null}}));
 wrapper=mount(HubSmsComposer,{props:{agencyId:2}});
 await flushPromises();
 await wrapper.get('input[type="search"]').setValue('Synthetic family');
 await vi.advanceTimersByTimeAsync(301);await flushPromises();
 expect(wrapper.text()).toContain('Check the family contact and texting permissions in the client chart.');
 expect(wrapper.get('button[type="submit"]').element.disabled).toBe(true);
 expect(api.post).not.toHaveBeenCalled();
});
