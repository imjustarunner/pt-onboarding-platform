import {it,expect,vi} from 'vitest';
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
import {applyAppointmentCalendarLocks} from '../appointmentCalendarLocks.service.js';
it('locks signed appointments across room and provider projections without locking unsigned past visits',async()=>{
 const execute=vi.fn().mockResolvedValue([[{appointment_id:17,agency_id:2}]]);
 const groups={provider_event:[{id:1,appointmentId:17,agencyId:2},{id:2,appointmentId:18,agencyId:2,status:'completed',canEdit:true}],office_event:[{id:3,appointmentId:17,appointmentAgencyId:2},{id:4,appointmentId:17,agencyId:9}]};
 const result=await applyAppointmentCalendarLocks(groups,{execute});
 expect(result.provider_event[0]).toMatchObject({hasSignedNote:true,canEdit:false,canReschedule:false,draggable:false});expect(result.office_event[0].hasSignedNote).toBe(true);
 expect(result.provider_event[1]).toEqual(groups.provider_event[1]);expect(result.office_event[1].hasSignedNote).toBeUndefined();expect(groups.provider_event[0].hasSignedNote).toBeUndefined();
 expect(execute.mock.calls[0][1]).toEqual([17,18]);
});
it('skips clinical reads for calendars without client appointments and fails closed on a signature read failure',async()=>{
 const execute=vi.fn().mockRejectedValue(Error('Unavailable'));await expect(applyAppointmentCalendarLocks({office_event:[{id:1}]},{execute})).resolves.toEqual({office_event:[{id:1}]});expect(execute).not.toHaveBeenCalled();
 await expect(applyAppointmentCalendarLocks({provider_event:[{appointmentId:1,agencyId:2}]},{execute})).rejects.toThrow('Unavailable');
});
