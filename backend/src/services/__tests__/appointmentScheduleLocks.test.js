import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{}}));
vi.mock('../../models/OfficeLocation.model.js',()=>({default:{}}));
vi.mock('../appointmentClinicalLink.service.js',()=>({ensureAppointmentClinicalLink:vi.fn()}));
vi.mock('../officeSessionMove.service.js',()=>({moveOfficeSessionOccurrence:vi.fn()}));
vi.mock('../appointmentPresentation.service.js',()=>({resolveAppointmentPresentation:vi.fn(async()=>({attendanceStatus:'completed'}))}));
import clinical from '../../config/clinicalDatabase.js';
import {assertAppointmentCanMove} from '../appointmentScheduleSync.service.js';
beforeEach(()=>{vi.clearAllMocks();clinical.execute.mockResolvedValue([[]]);});
it('allows past completed unsigned clinical sessions and checks signatures even without a cached session ID',async()=>{
 await expect(assertAppointmentCanMove({id:17,status:'completed',businessType:'clinical'})).resolves.toBeUndefined();expect(clinical.execute).toHaveBeenCalledWith(expect.stringContaining('provider_signed_at IS NOT NULL'),[17,null]);
 clinical.execute.mockResolvedValue([[{id:3}]]);await expect(assertAppointmentCanMove({id:17,status:'completed'})).rejects.toThrow('signed note');
});
it('preserves completed learning attendance and void/cancel locks',async()=>{
 for(const businessType of ['learning','tutoring'])await expect(assertAppointmentCanMove({id:17,status:'completed',businessType})).rejects.toThrow('read-only');
 for(const status of ['voided','canceled','no_show'])await expect(assertAppointmentCanMove({id:17,status})).rejects.toMatchObject({status:409});
});
