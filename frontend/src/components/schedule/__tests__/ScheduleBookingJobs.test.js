import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
const m=vi.hoisted(()=>({get:vi.fn(),post:vi.fn()}));
vi.mock('../../../services/api',()=>({default:{get:m.get,post:m.post}}));
import Jobs from '../ScheduleBookingJobs.vue';
let wrapper;const job={id:'job-1',status:'processing',phase:'saving',completed:7,total:26};
beforeEach(()=>{vi.useFakeTimers();vi.clearAllMocks();localStorage.clear();m.get.mockImplementation(async url=>({data:url.endsWith('/booking-jobs')?{jobs:[job]}:{job:{...job,status:'completed',completed:26,result:{appointmentIds:[1,2]}}}}));});
afterEach(()=>{wrapper?.unmount();vi.useRealTimers();});
it('keeps recovered failures in prior request history without presenting them as a current booking error', async()=>{
 m.get.mockResolvedValue({data:{jobs:[{...job,status:'failed',error:'Your room reservation does not cover an earlier date.'}]}});
 wrapper=mount(Jobs,{props:{actorUserId:501}});await flushPromises();
 expect(wrapper.find('details').text()).toContain('earlier booking request needs review');
 expect(wrapper.findAll('article')).toHaveLength(0);
 await wrapper.get('[aria-label="Dismiss earlier booking result"]').trigger('click');
 expect(wrapper.find('section').exists()).toBe(false);
});
it('recovers an actor’s active booking after a reload and reports completion outside the modal',async()=>{
 wrapper=mount(Jobs,{props:{actorUserId:501}});await flushPromises();expect(wrapper.text()).toContain('7 of 26');expect(wrapper.text()).toContain('keep using your schedule');
 await vi.advanceTimersByTimeAsync(2000);await flushPromises();expect(wrapper.text()).toContain('26 sessions scheduled');expect(wrapper.emitted('completed')).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(2000);expect(wrapper.emitted('completed')).toHaveLength(1);
 await vi.advanceTimersByTimeAsync(8000);expect(wrapper.find('section').exists()).toBe(false);
});
it('keeps the accepted job visible if progress fails, without resubmitting or claiming failure',async()=>{
 wrapper=mount(Jobs,{props:{actorUserId:501}});await flushPromises();m.get.mockRejectedValue(new Error('offline'));
 await vi.advanceTimersByTimeAsync(2000);await flushPromises();expect(wrapper.text()).toContain('continues in the background');expect(wrapper.text()).not.toContain('needs attention');expect(wrapper.emitted('completed')).toBeUndefined();
});
it('shows a worker failure distinctly and clears the previous actor’s jobs on an account change',async()=>{
 wrapper=mount(Jobs,{props:{actorUserId:501}});await flushPromises();wrapper.vm.track({...job,status:'failed',error:'This room is no longer reserved to you.'});await flushPromises();
 expect(wrapper.text()).toContain('needs attention');expect(wrapper.text()).toContain('no longer reserved');
 m.get.mockResolvedValue({data:{jobs:[]}});await wrapper.setProps({actorUserId:999});await flushPromises();expect(wrapper.text()).not.toContain('no longer reserved');
});

it('publishes saved occurrences once while a series is still processing', async () => {
  wrapper=mount(Jobs,{props:{actorUserId:501}});await flushPromises();
  const first = {id:81,agencyId:2}, second = {id:82,agencyId:2};
  wrapper.vm.track({...job,result:{appointments:[first]}},{clientLabel:'Test client'});
  wrapper.vm.track({...job,status:'completed',result:{appointments:[first,second]}});
  expect(wrapper.emitted('appointments-saved')).toEqual([[[first],'Test client'],[[second],'Test client']]);
});

it('polls virtual and non-office appointment jobs through their canonical progress API',async()=>{
 wrapper=mount(Jobs,{props:{actorUserId:7}});await flushPromises();
 wrapper.vm.track({id:'canonical-1',kind:'appointment_booking',status:'queued',phase:'preparing',completed:0,total:3});
 await vi.advanceTimersByTimeAsync(1500);await flushPromises();
 expect(m.get).toHaveBeenCalledWith('/appointments/booking-jobs/canonical-1',expect.objectContaining({skipGlobalLoading:true}));
});

it('offers durable review choices in the progress panel and resumes without reposting the booking',async()=>{
 const pending={...job,kind:'appointment_booking',status:'needs_review',completed:0,result:{appointments:[],review:{token:'review-1',code:'REVIEW_BOOKING_CONFLICTS',message:'Overlapping dates',canBookAvailable:true,canOverlap:false,conflicts:[{date:'2030-11-01',reasons:['Busy']}],dates:[],warnings:[]}}};
 m.get.mockResolvedValue({data:{jobs:[pending]}});m.post.mockResolvedValue({data:{job:{...job,kind:'appointment_booking',status:'queued',completed:0}}});
 wrapper=mount(Jobs,{props:{actorUserId:7}});await flushPromises();expect(wrapper.text()).toContain('No sessions have been saved');expect(wrapper.text()).toContain('2030-11-01');
 expect(wrapper.text()).not.toContain('Confirm overlaps');
 await wrapper.findAll('button').find(b=>b.text()==='Book available dates').trigger('click');await flushPromises();
 expect(m.post).toHaveBeenCalledExactlyOnceWith('/appointments/booking-jobs/job-1/review',{token:'review-1',choice:'available'},{skipGlobalLoading:true});
 expect(wrapper.text()).toContain('Scheduling 26 sessions');
});
it('keeps a failed review action visible for retry without claiming sessions were saved',async()=>{
 const pending={...job,kind:'appointment_booking',status:'needs_review',completed:0,result:{review:{token:'review-2',code:'SAME_DAY_SERVICE_WARNING',message:'Check service date',conflicts:[],dates:[],warnings:[]}}};
 m.get.mockResolvedValue({data:{jobs:[pending]}});m.post.mockRejectedValue({response:{data:{error:{message:'Review changed'}}}});
 wrapper=mount(Jobs,{props:{actorUserId:7}});await flushPromises();await wrapper.findAll('button').find(b=>b.text()==='Acknowledge & continue').trigger('click');await flushPromises();
 expect(wrapper.get('[role="alert"]').text()).toBe('Review changed');expect(wrapper.text()).not.toContain('sessions scheduled');
});

it('reports pending office approval without claiming that sessions were scheduled',async()=>{
 m.get.mockResolvedValue({data:{jobs:[]}});wrapper=mount(Jobs,{props:{actorUserId:7}});await flushPromises();
 wrapper.vm.track({...job,status:'completed',completed:0,total:0,result:{appointments:[],officeRequestPending:true,officeBookingRequestId:91}});await flushPromises();
 expect(wrapper.text()).toContain('Office request awaiting approval');expect(wrapper.text()).toContain('Office request #91');expect(wrapper.text()).not.toContain('sessions scheduled');
 await vi.advanceTimersByTimeAsync(11000);expect(wrapper.text()).toContain('Office request #91');
});

it('resumes the same partially saved room booking from the progress card', async () => {
  const failed = { ...job, status: 'failed', canRetry: true, error: 'Only the first date was saved',
    result: { incompleteAppointmentIds: [81] } };
  m.get.mockResolvedValue({ data: { jobs: [] } });
  m.post.mockResolvedValue({ data: { job: { ...job, status: 'queued', completed: 0 } } });
  wrapper = mount(Jobs, { props: { actorUserId: 501 } });
  await flushPromises();
  wrapper.vm.track(failed);
  await flushPromises();
  expect(wrapper.text()).toContain('#81');
  await wrapper.findAll('button').find(button => button.text() === 'Resume booking').trigger('click');
  await flushPromises();
  expect(m.post).toHaveBeenCalledExactlyOnceWith('/office-schedule/booking-jobs/job-1/retry', {}, { skipGlobalLoading: true });
  expect(wrapper.text()).toContain('Scheduling 26 sessions');
  expect(wrapper.emitted('completed')).toBeUndefined();
});
