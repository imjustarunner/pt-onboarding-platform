import {beforeEach,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
import api from '../../../services/api';
import Card from '../GuardianContactCard.vue';
import Contacts from '../FamilyAgencyContacts.vue';
const contact={agencyId:2,slug:'itsco',name:'ITSCO',phone:'719-657-7444',email:'support@itsco.health',fax:'+13035550888',reminderNumber:'+13035550101',providerNumber:'+13035550102',extensions:[{number:'0',label:'Main line'},{number:'1',label:'Support'},{number:'2',label:'Billing'}]};
const consent={version:'campaign-version',disclosure:'One agency texting campaign with two numbers.',phone:'+13035550100'};
let state;
beforeEach(()=>{
 vi.resetAllMocks();state='needs_consent';
 api.get.mockImplementation(async url=>({data:url.includes('help-context')?{contact}:{failureEmailEnabled:true,smsStatus:state,textConsent:consent,programStatuses:{reminders:state,care:state}}}));
 api.post.mockImplementation(async(url,body)=>{if(!body.purpose)state='enrolled';return {data:body.purpose?{saved:true}:{activated:true,outcomes:{reminders:{confirmation:'accepted'},care:{confirmation:'accepted'}}}};});
});
const mountCard=()=>mount(Card,{props:{clientId:8,agencyId:2,clientIds:[8,9],textControls:true}});
it('lists the main phone first, the two distinct texting numbers, fax and all three extensions',async()=>{
 const w=mountCard();await flushPromises();
 expect(w.findAll('dt').map(d=>d.text())).toEqual(['Main number','Appointment reminders & support texting','Provider texting','Fax','Support email','Support hours']);
 for(const value of [contact.phone,contact.reminderNumber,contact.providerNumber,contact.fax,'ext. 0','ext. 1','ext. 2','8 AM–5 PM Mountain Time','during their office hours'])expect(w.text()).toContain(value);
 expect(w.get('a[href="tel:7196577444;ext=2"]').text()).toContain('Billing');expect(w.get('a[href="/itsco/platformhipaa"]').text()).toContain('HIPAA');
 expect(api.post).not.toHaveBeenCalled();w.unmount();
});
it('opts every displayed authorized profile into both numbers in a single click without a separate preferences save',async()=>{
 const w=mountCard();await flushPromises();
 await w.findAll('button').find(b=>b.text().includes('opt in to both')).trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledExactlyOnceWith('/guardian-portal/clients/8/notification-setup/sms-consent',expect.objectContaining({agencyId:2,clientIds:[8,9],campaignChoice:true,confirm:'yes',version:consent.version,disclosure:consent.disclosure,phone:consent.phone,requestKey:expect.any(String)}));
 expect(w.text()).toContain('You are opted in to both');w.unmount();
});
it.each([['reminders','reminder & support'],['care','provider']])('turns off only %s without changing the other category',async(purpose,label)=>{
 state='enrolled';const w=mountCard();await flushPromises();
 await w.findAll('button').find(b=>b.text()===`Turn off ${label} texts only`).trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledExactlyOnceWith('/guardian-portal/clients/8/notification-setup/sms-category',expect.objectContaining({agencyId:2,purpose,phone:consent.phone,confirm:'yes'}));
 expect(w.text()).toContain('unchanged');w.unmount();
});
it('honors account STOP and offers START from the saved phone instead of a web opt-in button',async()=>{
 state='stopped';const w=mountCard();await flushPromises();
 expect(w.get('a[href="sms:+13035550101?body=START"]').text()).toBe('Send START');
 expect(w.findAll('button').some(b=>b.text().includes('opt in to both'))).toBe(false);expect(api.post).not.toHaveBeenCalled();w.unmount();
});
it('keeps the contact information available if texting enrollment cannot be loaded',async()=>{
 const get=api.get.getMockImplementation();api.get.mockImplementation(async url=>{if(url.includes('notification-setup'))throw new Error('unavailable');return get(url);});
 const w=mountCard();await flushPromises();expect(w.text()).toContain(contact.providerNumber);expect(w.text()).toContain('Texting choices could not be loaded');w.unmount();
});
it('aggregates only affiliated agencies, deduplicates siblings and does not enable private-record controls for restricted profiles',()=>{
 const w=mount(Contacts,{props:{profiles:[{client_id:8,agency_id:2,care_contexts:[{agency_id:2},{agency_id:6}]},{client_id:9,agency_id:2},{client_id:10,agency_id:20,guardian_portal_locked:true}]},global:{stubs:{GuardianContactCard:{name:'GuardianContactCard',props:['clientId','agencyId','clientIds','textControls'],template:'<div />'}}}});
 const cards=w.findAllComponents({name:'GuardianContactCard'});expect(cards).toHaveLength(3);
 expect(cards[0].props()).toMatchObject({agencyId:2,clientIds:[8,9],textControls:true});expect(cards[1].props()).toMatchObject({agencyId:6,clientIds:[8]});expect(cards[2].props('textControls')).toBe(false);w.unmount();
});
it('detects a missing sibling grant even when the first profile is already enrolled',async()=>{
 const get=api.get.getMockImplementation();api.get.mockImplementation(async url=>url.includes('/8/notification-setup')?{data:{smsStatus:'enrolled',textConsent:consent}}:get(url));
 const w=mountCard();await flushPromises();expect(w.findAll('button').some(b=>b.text().includes('opt in to both'))).toBe(true);w.unmount();
});

it('starts with failure emails enabled and saves only the guardian email choice', async () => {
  const w = mountCard();
  await flushPromises();
  const checkbox = w.get('input[type="checkbox"]');
  expect(checkbox.element.checked).toBe(true);
  api.put.mockResolvedValueOnce({data:{enabled:false}});
  await checkbox.setValue(false);
  await flushPromises();
  expect(api.put).toHaveBeenCalledWith('/guardian-portal/clients/8/notification-setup/sms-failure-email', {agencyId:2,enabled:false,locale:'en'});
  expect(checkbox.element.checked).toBe(false);
  api.put.mockRejectedValueOnce(new Error('unavailable'));
  await checkbox.setValue(true);
  await flushPromises();
  expect(checkbox.element.checked).toBe(false);
  expect(w.get('[role="alert"]').text()).toContain('could not be saved');
  expect(api.post).not.toHaveBeenCalled();
  w.unmount();
});
