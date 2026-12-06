import {expect,it} from 'vitest';
import {hasFullScheduleRecord} from '../scheduleRecordDetails.js';
it('keeps full records for past read-only sessions and meetings',()=>{
 for(const eventKind of ['SESSION','TEAM_MEETING','HUDDLE'])expect(hasFullScheduleRecord({eventKind,eventId:12,canEdit:false,status:'completed'})).toBe(true);
 expect(hasFullScheduleRecord({eventKind:'SESSION',appointmentId:44,canEdit:false})).toBe(true);
});
it('does not open denied records or unknown external events through the in-app editor',()=>{
 for(const item of [null,{eventKind:'SESSION',eventId:12,canView:false},{eventKind:'GOOGLE',eventId:12},{eventKind:'SESSION'}])expect(hasFullScheduleRecord(item)).toBe(false);
});
