import {it,expect} from 'vitest';import {scheduleDisplayDefaults,scheduleVisibleDays} from '../scheduleDisplayDefaults.js';
it('rolls out all requested defaults together for new and existing schedules',()=>{
 for(const raw of [null,{}, {weekStartsOn:'sunday',hideWeekend:false,rowHeightMode:'normal',showMyRooms:false,timeFormat:'24h',calendarDisplayTimezone:'UTC',clientNameDisplay:'full'}])expect(scheduleDisplayDefaults(raw)).toMatchObject({scheduleDefaultsVersion:1,weekStartsOn:'monday',hideWeekend:true,showMyRooms:true,rowHeightMode:'xl',timeFormat:'12h',calendarDisplayTimezone:'',clientNameDisplay:'initials'});
});
it('preserves subsequent deliberate changes, including a local choice ahead of older remote preferences',()=>{
 const current={...scheduleDisplayDefaults(null),clientNameDisplay:'full',rowHeightMode:'compact',showMyRooms:false};expect(scheduleDisplayDefaults(current)).toEqual(current);expect(scheduleDisplayDefaults({unrelated:'preserved'},current)).toMatchObject({...current,unrelated:'preserved'});
});
it('reveals only the scheduled weekend without changing the weekday preference',()=>{
 const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];expect(scheduleVisibleDays(days,true)).toEqual(days.slice(0,5));expect(scheduleVisibleDays(days,true,['Sunday'])).toEqual([...days.slice(0,5),'Sunday']);expect(scheduleVisibleDays(days,false)).toEqual(days);
});
