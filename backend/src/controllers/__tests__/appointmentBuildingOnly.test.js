import { beforeEach, expect, it, vi } from 'vitest';
const m=vi.hoisted(()=>({execute:vi.fn(),create:vi.fn(),bundle:vi.fn(),check:vi.fn(),queue:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute},onTableWrite:vi.fn()}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:async()=>[{id:2}],findById:async()=>({id:7})}}));
vi.mock('../../models/ProviderScheduleEvent.model.js',()=>({default:{create:async()=>({id:30})}}));
vi.mock('../../services/googleCalendar.service.js',()=>({default:{upsertProviderPrimaryCalendarEvent:async()=>({skipped:true})}}));
vi.mock('../../services/tutoringSessionPrice.service.js',()=>({tutoringSessionPriceBilling:async()=>null,canSetTutoringSessionPrice:async()=>false}));
vi.mock('../../services/appointment.service.js',()=>({createAppointment:m.create,getAppointmentBundle:m.bundle,updateAppointment:vi.fn(),cancelAppointment:vi.fn(),linkProviderScheduleEvent:vi.fn(),settleAppointment:vi.fn()}));
vi.mock('../../services/schedulingBillingAccess.service.js',()=>({hasSchedulingBillingAccess:async()=>false,schedulingResponseForUser:async(_user,_agency,value)=>value}));
vi.mock('../../services/appointmentConflict.service.js',()=>({assertAppointmentWindowAvailable:m.check,reviewGroupSupervisionOverlap:async()=>[]}));
vi.mock('../../services/sameDayServiceWarning.service.js',()=>({confirmSameDayServiceWarnings:async()=>true}));
vi.mock('../../services/appointmentScheduleNotice.service.js',()=>({appointmentScheduleNotices:{queue:m.queue}}));
vi.mock('../../services/sessionNotification.service.js',()=>({scheduleSessionNotifications:vi.fn()}));
import {createAppointmentHandler} from '../appointment.controller.js';
const appointment={id:20,agencyId:2,providerUserId:7,startAt:'2027-01-12T17:00:00Z',endAt:'2027-01-12T18:00:00Z',videoRoomMode:'none'};
beforeEach(()=>{
 vi.clearAllMocks();m.create.mockResolvedValue({...appointment});m.bundle.mockResolvedValue({...appointment});
 m.execute.mockImplementation(async sql=>{
  if(sql.includes('location.physical_office_location_id'))throw Object.assign(new Error('Unknown column on service locations'),{code:'ER_BAD_FIELD_ERROR'});
  return sql.includes('FROM agency_service_locations location')?[[{id:12}]]:[[]];
 });
});
async function book(patch={}){
 const req={user:{id:7,role:'provider'},body:{agencyId:2,providerUserId:7,buildingOnly:true,officeLocationId:5,serviceLocationId:12,modality:'IN_PERSON',serviceCode:'90837',startAt:appointment.startAt,endAt:appointment.endAt,timeZone:'America/Denver',participants:[{clientId:17,role:'client'}],reviewBookingConflicts:true,sendBookingNotice:false,...patch}};
 const res={status:vi.fn().mockReturnThis(),json:vi.fn()},next=vi.fn();await createAppointmentHandler(req,res,next);return{res,next};
}
it.each(['90791','90837'])('books a %s session at the verified building using the billing-office relationship',async serviceCode=>{
 const {res,next}=await book({serviceCode});expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);
 expect(m.create).toHaveBeenCalledWith(expect.objectContaining({serviceCode,officeLocationId:5,serviceLocationId:12}));
 expect(m.check).toHaveBeenCalled();expect(m.queue).toHaveBeenCalledWith(20,expect.objectContaining({actorUserId:7}));
 expect(m.execute.mock.calls[0][0]).toContain('billing_office.physical_office_location_id');
});
it('refuses a building that is not verified for this agency before creating a booking',async()=>{
 m.execute.mockResolvedValue([[]]);const {res,next}=await book();expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(400);expect(m.create).not.toHaveBeenCalled();
});
