// @vitest-environment jsdom
import {it,expect,vi} from 'vitest';
import {mount,flushPromises} from '@vue/test-utils';
import ScheduleQuickRsvp from '../ScheduleQuickRsvp.vue';
import api from '../../../services/api';
vi.mock('../../../services/api',()=>({default:{post:vi.fn().mockResolvedValue({})}}));
it('answers the selected date, requires the mandatory decline reason and shows the saved choice on the tile',async()=>{
  const w=mount(ScheduleQuickRsvp,{props:{event:{eventId:42,meetingSubtype:'training',trainingDeclineReasonRequired:true}}});
  expect(w.findAll('button').map(b=>b.text())).toEqual(['Yes','No']);
  await w.findAll('button')[0].trigger('click');await flushPromises();
  expect(api.post).toHaveBeenCalledWith('/team-meetings/42/training/rsvp',{response:'accepted',scope:'single',reason:''},expect.anything());
  await w.get('button').trigger('click');
  await w.findAll('button').find(b=>b.text()==='No').trigger('click');
  expect(w.get('button[type=submit]').element.disabled).toBe(true);
  await w.get('input').setValue('Schedule conflict');
  await w.get('form').trigger('submit');await flushPromises();
  expect(api.post).toHaveBeenLastCalledWith('/team-meetings/42/training/rsvp',{response:'declined',scope:'single',reason:'Schedule conflict'},expect.anything());
  await w.setProps({event:{eventId:42,meetingSubtype:'training',trainingRsvpClosesAt:'2000-01-01T18:00:00Z'}});
  expect(w.text()).toContain('RSVP closed');expect(w.find('button').exists()).toBe(false);w.unmount();
});
