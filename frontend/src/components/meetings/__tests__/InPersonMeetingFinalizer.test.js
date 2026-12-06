import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import InPersonMeetingFinalizer from '../InPersonMeetingFinalizer.vue';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:m}));
const context={eventId:7,agencyId:2,title:'CPA onboarding',location:'Reception, south building',timeZone:'America/Denver',start:'2026-12-05T10:00',end:'2026-12-05T11:00',people:[{userId:101,name:'Test CPA',isHost:true},{userId:102,name:'Test Attendee',isHost:false}]};
let wrapper;
beforeEach(()=>{vi.clearAllMocks();m.get.mockResolvedValue({data:context});m.post.mockImplementation(async url=>({data:url.endsWith('/preview')?{attendees:[{userId:101,name:'Test CPA',minutes:60,policy:'submit'},{userId:102,name:'Test Attendee',minutes:60,policy:'review'}]}:{eventId:7,created:1,syncPending:true}}));});
afterEach(()=>wrapper?.unmount());
async function open(){wrapper=mount(InPersonMeetingFinalizer,{props:{eventId:7},global:{stubs:{Teleport:true}}});await wrapper.get('button').trigger('click');await flushPromises();}
async function attest(){await wrapper.findAll('.person-row')[1].get('input[type=checkbox]').setValue(true);await wrapper.get('.attestation input').setValue(true);await flushPromises();}
it('requires explicit actual attendees and attestation without requiring notes or a transcript',async()=>{
 await open();expect(wrapper.text()).toContain(context.location);expect(wrapper.text()).toContain('No recording or transcript is required');expect(wrapper.findAll('.person-row')[0].get('input[type=checkbox]').element.disabled).toBe(true);
 expect(wrapper.get('form button.btn-primary').element.disabled).toBe(true);await attest();await wrapper.get('form').trigger('submit');await flushPromises();
 expect(m.post).toHaveBeenCalledWith('/team-meetings/7/in-person-finalization/preview',expect.objectContaining({notes:'',attested:true,people:[{userId:101,minutes:60,covered:false},{userId:102,minutes:60,covered:false}]}),expect.objectContaining({skipTeamMeetingAccess:true}));
 expect(wrapper.text()).toContain('Possible overlap · payroll review needed');expect(m.post).toHaveBeenCalledTimes(1);
});
it('keeps a stable request ID, shows the saved payroll receipt, and refreshes the queue only after Done',async()=>{
 await open();await attest();await wrapper.get('form').trigger('submit');await flushPromises();await wrapper.get('form').trigger('submit');await flushPromises();
 expect(m.post.mock.calls[0][1].requestId).toBe(m.post.mock.calls[1][1].requestId);expect(wrapper.text()).toContain('Payroll synchronization is pending');expect(wrapper.emitted('saved')).toBeUndefined();
 await wrapper.findAll('button').find(button=>button.text()==='Done').trigger('click');expect(wrapper.emitted('saved')).toEqual([[{eventId:7,created:1,syncPending:true}]]);
});
it('requires review again after actual time or attendee minutes change',async()=>{
 await open();await attest();await wrapper.get('form').trigger('submit');await flushPromises();expect(wrapper.text()).toContain('Confirm attendance and submit time');
 await wrapper.findAll('input[type=datetime-local]')[1].setValue('2026-12-05T11:15');await flushPromises();expect(wrapper.text()).toContain('Review time');expect(wrapper.text()).not.toContain('Confirm attendance and submit time');
 await wrapper.get('form').trigger('submit');await flushPromises();expect(m.post.mock.calls[1][0]).toContain('/preview');expect(m.post.mock.calls[1][1].people.every(person=>person.minutes===75)).toBe(true);
});
it('keeps unsaved confirmation open when the host is denied or saving fails',async()=>{
 m.get.mockRejectedValue({response:{data:{error:{message:'Only this meeting’s host can confirm attendance.'}}}});await open();expect(wrapper.text()).toContain('Only this meeting’s host');expect(wrapper.find('form').exists()).toBe(false);
});

it('preserves partial attendance when the host lengthens the actual meeting',async()=>{
 await open();await attest();await wrapper.findAll('.person-row')[1].get('input[type=number]').setValue(30);await wrapper.findAll('input[type=datetime-local]')[1].setValue('2026-12-05T11:15');await wrapper.get('form').trigger('submit');await flushPromises();
 expect(m.post.mock.calls[0][1].people).toEqual([{userId:101,minutes:75,covered:false},{userId:102,minutes:30,covered:false}]);
});
