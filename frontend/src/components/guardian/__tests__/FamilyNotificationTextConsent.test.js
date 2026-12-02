import {beforeEach,expect,it,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn(),put:vi.fn()}}));
vi.mock('../FamilyAccountSettings.vue',()=>({default:{template:'<div />'}}));
import Choices from '../FamilyNotificationChoices.vue';
import api from '../../../services/api';
const profiles=[{client_id:8,agency_id:2,agency_name:'Practice'},{client_id:9,agency_id:2,agency_name:'Practice'}];
const consent={version:'current',phone:'+13035550100',disclosure:'Both appointment reminders and provider texting.',senderNumbers:{reminders:'+13035550101',care:'+13035550102'}};
let active;
beforeEach(()=>{
 vi.resetAllMocks();active=false;
 api.get.mockImplementation(async url=>({data:url.includes('notification-setup')
  ?{smsStatus:active||url.includes('/8/')?'enrolled':'needs_consent',textConsent:consent}
  :{token:'scoped-token',revision:1,version:'choices-v1',disclosure:'Choices',categories:[{key:'appointments',label:'Appointment reminders'}],choices:{appointments:'both'}}}));
 api.put.mockResolvedValue({data:{revision:2}});
 api.post.mockImplementation(async()=>{active=true;return {data:{activated:true,outcomes:{reminders:{confirmation:'accepted'},care:{confirmation:'accepted'}}}};});
});
async function save(w){await w.get('.confirm input').setValue(true);await w.get('form').trigger('submit');await flushPromises();}
it('shows combined consent in the active Preferences screen and covers every displayed profile in one agency confirmation',async()=>{
 const w=mount(Choices,{props:{profiles}});await flushPromises();await save(w);
 expect(w.text()).toContain(consent.disclosure);expect(api.post).not.toHaveBeenCalled();
 await w.findAll('button').find(b=>b.text().includes('activate both')).trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/guardian-portal/clients/8/notification-setup/sms-consent',expect.objectContaining({agencyId:2,clientIds:[8,9],confirm:'yes',disclosure:consent.disclosure,phone:consent.phone,version:'current',requestKey:expect.any(String)}));
 expect(w.text()).toContain('Check each texting number');expect(w.text()).not.toContain('Open text consent form');w.unmount();
});
it('reports a partial profile activation or uncertain confirmation for care-team review',async()=>{
 api.post.mockResolvedValue({data:{activated:false,clients:[{clientId:9,activated:false}],outcomes:{reminders:{confirmation:'review'}}}});
 const w=mount(Choices,{props:{profiles}});await flushPromises();await save(w);
 await w.findAll('button').find(b=>b.text().includes('activate both')).trigger('click');await flushPromises();
 expect(w.text()).toContain('A profile or confirmation needs care-team review');w.unmount();
});

it('keeps insurance controls and clinical insurance copy out of Learning-only preferences',async()=>{
 const get=api.get.getMockImplementation();api.get.mockImplementation(async url=>{const result=await get(url);return url.includes('notification-setup')?result:{data:{...result.data,categories:[...result.data.categories,{key:'insurance',label:'Insurance-card requests',emailOnly:true}],choices:{...result.data.choices,insurance:'email'}}};});
 const w=mount(Choices,{props:{profiles,learning:true}});await flushPromises();
 expect(w.text()).toContain('Appointment reminders');expect(w.text()).not.toContain('Insurance-card requests');expect(w.text()).not.toContain('insurance-card requests use email only');
 expect(w.findAll('input[name="insurance"]')).toHaveLength(0);await save(w);expect(api.put.mock.calls.every(([,body])=>body.preferences.choices.insurance==='off')).toBe(true);w.unmount();
});
