import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, expect, it, vi } from 'vitest';
vi.mock('../../../services/api', () => ({ default: { post: vi.fn() } }));
import api from '../../../services/api';
import Reinstatement from '../AppointmentReinstatement.vue';

const single = { scope:'single',seriesAvailable:true,reviewToken:'single-review',appointments:[{
  id:1,available:true,startAt:'2027-01-04 18:00:00',endAt:'2027-01-04 19:00:00',timeZone:'America/Denver',canChooseTime:true,cancellationSent:true
}] };
const series = { scope:'series',seriesAvailable:true,reviewToken:'series-review',appointments:[
  single.appointments[0],
  {id:2,available:false,canBookReplacement:true,startAt:'2027-01-11 18:00:00',timeZone:'America/Denver',reason:'The office room has already been reserved.'},
  {id:3,available:true,startAt:'2027-01-18 18:00:00',timeZone:'America/Denver'}
] };
const button = (w,label) => w.findAll('button').find(b=>b.text() === label);
beforeEach(() => {
  vi.resetAllMocks();
  api.post.mockImplementation(async (path,input) => ({ data:path.endsWith('preview')
    ? input.scope==='series' ? series : single
    : {ok:true,appointments:input.appointmentIds.map(id=>({appointmentId:id,followUpState:'complete'}))} }));
});

it('opens a completed series cancellation in series review, lets staff select eligible dates, and offers an optional correction', async () => {
  const w = mount(Reinstatement,{props:{appointmentId:1,immediate:true,defaultScope:'series'}});
  try {
    await button(w,'Undo cancellation').trigger('click'); await flushPromises();
    expect(w.text()).toContain('The office room has already been reserved');
    const checkboxes=w.findAll('.restore-dates input');
    expect(checkboxes.map(box=>box.element.checked)).toEqual([true,false,true]);
    expect(checkboxes[1].element.disabled).toBe(true);
    await checkboxes[2].setValue(false);
    expect(w.get('button[type="submit"]').element.disabled).toBe(true);
    await w.get('textarea').setValue('Canceled in error');
    const notice=w.findAll('label').find(l=>l.text().includes('Send a reinstatement update')).get('input');
    expect(notice.element.checked).toBe(false);
    await notice.setValue(true);
    await w.get('form').trigger('submit.prevent');await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/appointments/1/reinstatement',{
      scope:'series',appointmentIds:[1],reason:'Canceled in error',reviewToken:'series-review',sendCorrection:true
    },{skipGlobalLoading:true});
    expect(w.emitted('reinstated')[0][0].appointments).toEqual([{appointmentId:1,followUpState:'complete'}]);
  } finally {w.unmount();}
});

it('requires a fresh availability check after changing a time and sends the appointment’s time zone', async () => {
  const w=mount(Reinstatement,{props:{appointmentId:1}});
  try {
    await button(w,'Reinstate appointment').trigger('click');await flushPromises();
    await w.get('textarea').setValue('The family can attend later');
    await w.get('input[type="datetime-local"]').setValue('2027-01-05T10:30');
    expect(w.get('button[type="submit"]').element.disabled).toBe(true);
    await button(w,'Check time').trigger('click');await flushPromises();
    expect(api.post).toHaveBeenLastCalledWith('/appointments/1/reinstatement/preview',{
      scope:'single',alternateStartAt:'2027-01-05T17:30:00.000Z'
    },{skipGlobalLoading:true});
  } finally {w.unmount();}
});

it('leaves the reason and date review in place after a stale conflict and does not report success', async () => {
  const w=mount(Reinstatement,{props:{appointmentId:1}});
  try {
    await button(w,'Reinstate appointment').trigger('click'); await flushPromises();
    await w.get('textarea').setValue('Review from schedule history');
    api.post.mockRejectedValueOnce({response:{data:{error:{message:'The dates, room or notification status changed. Review them again.'}}}});
    await w.get('form').trigger('submit.prevent');await flushPromises();
    expect(w.get('[role="alert"]').text()).toContain('notification status changed');
    expect(w.get('textarea').element.value).toBe('Review from schedule history');
    expect(w.emitted('reinstated')).toBeUndefined();
    expect(button(w,'Refresh review')).toBeDefined();
  } finally {w.unmount();}
});

it('opens the standard replacement booking for the conflicting visit without reinstating it', async () => {
  const w=mount(Reinstatement,{props:{appointmentId:1,immediate:true,defaultScope:'series',canBookReplacement:true}});
  try {
    await button(w,'Undo cancellation').trigger('click');await flushPromises();
    await button(w,'Book a replacement').trigger('click');
    expect(w.emitted('book-replacement')).toEqual([[2]]);
    expect(w.emitted('reinstated')).toBeUndefined();
    expect(api.post.mock.calls.every(([path])=>path.endsWith('/preview'))).toBe(true);
  } finally {w.unmount();}
});
