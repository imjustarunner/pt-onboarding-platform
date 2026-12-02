import {it,expect,vi} from 'vitest';
import {releaseMovedAppointmentOffice} from '../appointmentRoomFreeMove.service.js';
function db({shared=false,clientId=5}={}){return {execute:vi.fn(async sql=>{
 if(sql.startsWith('SELECT e.id'))return [[{id:2,booking_plan_id:3,start_at:'2026-12-01 23:00:00',timezone:'America/Denver'}]];
 if(sql.includes('AS shared'))return [shared?[{shared:1}]:[]];
 if(sql.startsWith('SELECT session_context_json'))return [[{session_context_json:clientId?{clientId}:{},skipped_dates_json:[]}]];
 if(sql.includes('AS owned'))return [[{owned:1}]];
 return [[]];
})};}
it('skips the original patient-plan occurrence and retires only its room copy',async()=>{
 const source=db();await releaseMovedAppointmentOffice(source,1,2);
 expect(source.execute).toHaveBeenCalledWith(expect.stringContaining('UPDATE office_booking_plans'),['["2026-12-01"]',3]);
 expect(source.execute).toHaveBeenCalledWith(expect.stringContaining("UPDATE office_events SET status='CANCELLED'"),[1,2]);
});
it('does not retire a shared room record or alter general recurring provider availability',async()=>{
 const shared=db({shared:true});await releaseMovedAppointmentOffice(shared,1,2);expect(shared.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
 const general=db({clientId:null});await releaseMovedAppointmentOffice(general,1,2);expect(general.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE office_booking_plans'))).toBe(false);
});
