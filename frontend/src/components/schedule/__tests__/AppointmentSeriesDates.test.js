import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {flushPromises,mount} from '@vue/test-utils';
import Panel from '../AppointmentSeriesDates.vue';
import Header from '../AppointmentHeaderFields.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{get:vi.fn(),post:vi.fn()}}));
const current={available:true,frequency:'BIWEEKLY',untilDate:'2027-11-29',lastBookedDate:'2027-11-29',futureCount:26};
const review={...current,untilDate:'2027-01-01',removedCount:22,addedCount:0,datesToRemove:['2027-01-04'],datesToAdd:[],cancellationNotes:[{id:3,when:'January 4',narrative:'Reviewed provider schedule cancellation.'}],cancellationSummaryNote:'All 22 future recurring sessions canceled in one summary note.',reviewToken:'signed-review'};
const button=(w,text)=>w.findAll('button').find(b=>b.text().includes(text));
let wrappers=[];
const render=()=>{const w=mount(Panel,{props:{appointmentId:3,editable:true}});wrappers.push(w);return w;};
beforeEach(()=>{vi.clearAllMocks();api.get.mockResolvedValue({data:current});api.post.mockResolvedValue({data:review});});
afterEach(()=>{wrappers.forEach(w=>w.unmount());wrappers=[];vi.useRealTimers();});
it('shows the saved frequency and end date, and requires reviewed dates and signature',async()=>{
 const w=render();await flushPromises();expect(w.text()).toMatch(/Every 2 weeks/i);expect(w.text()).toContain('2027-11-29');
 await w.find('input[type=date]').setValue('2027-01-01');await button(w,'Review end-date').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenCalledWith('/appointments/3/recurrence-dates/preview',{untilDate:'2027-01-01'},{timeout:180000});
 expect(w.text()).toContain('22 future visits');expect(w.text()).toContain('All 22 future recurring sessions canceled in one summary note.');expect(w.text()).not.toContain('Reviewed provider schedule cancellation');
 expect(button(w,'Save recurring').attributes('disabled')).toBeDefined();expect(api.post).toHaveBeenCalledTimes(1);
 await w.find('input[type=checkbox]').setValue(true);api.post.mockResolvedValueOnce({data:{complete:true}});
 await button(w,'Save recurring').trigger('click');await flushPromises();
 expect(api.post).toHaveBeenLastCalledWith('/appointments/3/recurrence-dates/complete',expect.objectContaining({reviewToken:'signed-review',confirm:true,signatureConfirmed:true}),{timeout:300000});
});
it('waits for cancellation completion before claiming that dates are free',async()=>{
 vi.useFakeTimers();const w=render();await flushPromises();await button(w,'Review end-date').trigger('click');await flushPromises();await w.find('input[type=checkbox]').setValue(true);
 api.post.mockResolvedValueOnce({data:{queued:true,complete:false}});
 api.get.mockResolvedValueOnce({data:{...current,untilDate:'2027-01-01',operation:{id:'op-1',appointmentId:5,status:'queued',completed:0}}});
 await button(w,'Save recurring').trigger('click');await flushPromises();
 expect(w.text()).toContain('Releasing future visits');expect(w.text()).not.toContain('available for rebooking');
 expect(w.emitted('changed')).toEqual([[{ pending: true }]]);
 api.get.mockResolvedValueOnce({data:{...current,untilDate:'2027-01-01',operation:{id:'op-1',appointmentId:5,status:'completed',completed:22}}});
 await vi.advanceTimersByTimeAsync(3000);await flushPromises();expect(w.text()).toContain('available for rebooking');
 expect(w.emitted('changed')).toEqual([[{ pending: true }], [{ pending: false }]]);
});
it('continues signed extension batches automatically after one confirmation',async()=>{
 const w=render();await flushPromises();await button(w,'Review end-date').trigger('click');await flushPromises();await w.find('input[type=checkbox]').setValue(true);
 api.post.mockResolvedValueOnce({data:{hasMore:true,continuationToken:'next-batch',completedCount:4,totalCount:6}}).mockResolvedValueOnce({data:{complete:true,addedCount:6}});
 await button(w,'Save recurring').trigger('click');await flushPromises();
 const saves=api.post.mock.calls.filter(([url])=>url.endsWith('/complete'));expect(saves).toHaveLength(2);expect(saves[1][1].reviewToken).toBe('next-batch');
});
it('clears approval when the requested end date changes',async()=>{
 const w=render();await flushPromises();await button(w,'Review end-date').trigger('click');await flushPromises();await w.find('input[type=checkbox]').setValue(true);
 await w.find('input[type=date]').setValue('2027-02-01');expect(button(w,'Save recurring')).toBeUndefined();expect(api.post).toHaveBeenCalledTimes(1);
});
it('discards an old response when another appointment is selected',async()=>{
 let resolveOld;api.get.mockImplementationOnce(()=>new Promise(resolve=>{resolveOld=resolve;}));
 const w=render();await w.setProps({appointmentId:4});await flushPromises();
 resolveOld({data:{...current,untilDate:'2099-01-01'}});await flushPromises();expect(w.text()).not.toContain('2099-01-01');
});
it('reports saved video readiness instead of telling a booked appointment to book again',()=>{
 const w=mount(Header,{props:{showModality:true,modality:'TELEHEALTH',videoRoomMode:'google_meet',bookedAppointment:true,videoLinkReady:true}});wrappers.push(w);
 expect(w.text()).toContain('The video link is ready');expect(w.text()).not.toContain('available after booking');
});
it('keeps recurring details read-only in Info and explicitly labels one-time bookings',async()=>{
 const w=mount(Panel,{props:{appointmentId:3}});wrappers.push(w);await flushPromises();expect(w.find('input[type=date]').exists()).toBe(false);expect(button(w,'Review end-date')).toBeUndefined();expect(w.find('.series-frequency').exists()).toBe(true);
 api.get.mockResolvedValue({data:{available:false}});await w.setProps({appointmentId:4});await flushPromises();expect(w.text()).toContain('One-time appointment');expect(w.text()).toContain('Does not recur');expect(w.find('input').exists()).toBe(false);
});
