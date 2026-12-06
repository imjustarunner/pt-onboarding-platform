import {mount,flushPromises} from '@vue/test-utils';
import {beforeEach,it,expect,vi} from 'vitest';
const api=vi.hoisted(()=>({get:vi.fn(),put:vi.fn()}));
vi.mock('../../../services/api',()=>({default:api}));
vi.mock('../../../composables/useFamilyLocale',()=>({useFamilyLocale:()=>({ft:text=>text})}));
import GuardianReminderSchedule from '../GuardianReminderSchedule.vue';
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:{channels:{email:true,sms:false},availableChannels:['in_app','email'],reminderLead:null}});api.put.mockImplementation(async(_path,body)=>({data:body}));});
async function opened(){const w=mount(GuardianReminderSchedule,{props:{clientId:3,agencyId:2}});w.find('details').element.open=true;await w.find('details').trigger('toggle');await flushPromises();return w;}
it('loads only the current client’s own schedule when opened',async()=>{const w=await opened();expect(api.get).toHaveBeenCalledWith('/guardian-portal/clients/3/reminder-preferences',expect.objectContaining({params:{agencyId:2}}));expect(w.text()).toContain('including when provider reminders are off');expect(w.text()).not.toContain('Text message');w.unmount();});
it('saves personal frequency and available channels without changing other recipients',async()=>{
 const w=await opened();await w.find('select').setValue('custom');await w.findAll('button').find(b=>b.text()==='Add reminder').trigger('click');await w.find('input[type=number]').setValue(90);await w.findAll('button').find(b=>b.text()==='Save my reminder schedule').trigger('click');await flushPromises();expect(api.put.mock.calls[0][1]).toMatchObject({agencyId:2,optionalRemindersEnabled:true,reminderLead:{mode:'custom',rules:[{offsetMinutes:90,channels:['in_app']}]}});expect(api.put.mock.calls[0][0]).toBe('/guardian-portal/clients/3/reminder-preferences');w.unmount();
});
it('lets a recipient turn off reminders while explaining that portal actions remain',async()=>{
 const w=await opened();await w.find('select').setValue('off');await w.findAll('button').find(b=>b.text()==='Save my reminder schedule').trigger('click');await flushPromises();expect(api.put.mock.calls[0][1]).toMatchObject({reminderLead:{mode:'off'},optionalRemindersEnabled:false});expect(w.text()).toContain('Confirmation, cancellation, and new-time requests remain available');w.unmount();
});
it('does not load or edit preferences in a staff preview',async()=>{const w=mount(GuardianReminderSchedule,{props:{clientId:3,agencyId:2,preview:true}});await flushPromises();expect(w.find('details').exists()).toBe(false);expect(api.get).not.toHaveBeenCalled();w.unmount();});
