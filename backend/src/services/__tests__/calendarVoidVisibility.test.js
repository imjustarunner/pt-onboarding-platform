import {expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
import {applyCalendarCancellationVisibility} from '../calendarCancellationArchive.service.js';
import {appointmentOccupiesTime} from '../appointmentConflict.service.js';
const appointment={id:31,appointmentId:12,agencyId:2,appointmentStatus:'voided'};
const office={id:40,agencyId:2,status:'BOOKED',appointmentStatus:'voided'};
it('omits voided visits from the working calendar and retains independent office reservations without deleting source rows',async()=>{
 const db={execute:vi.fn()};const groups={provider_event:[appointment],office_event:[office]};
 expect(await applyCalendarCancellationVisibility(groups,{showDeleted:false,providerId:7},db)).toEqual({provider_event:[],office_event:[office]});
 expect(groups.provider_event).toEqual([appointment]);expect(db.execute).not.toHaveBeenCalled();expect(appointmentOccupiesTime('voided')).toBe(false);
});
it('allows explicit administrative history to retain a voided visit',async()=>{
 const result=await applyCalendarCancellationVisibility({provider_event:[appointment]},{showDeleted:true,providerId:7},{execute:vi.fn()});expect(result.provider_event).toEqual([appointment]);
});
