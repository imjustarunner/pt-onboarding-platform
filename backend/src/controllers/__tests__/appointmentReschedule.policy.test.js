import {beforeEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({find:vi.fn(),access:vi.fn(),update:vi.fn(),options:vi.fn(),context:vi.fn()}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findById:m.find}}));
vi.mock('../appointment.controller.js',()=>({assertAppointmentChangeAccess:m.access,updateAppointmentHandler:m.update}));
vi.mock('../../services/appointmentReschedule.service.js',()=>({appointmentReschedule:{options:m.options,context:m.context}}));
import {rescheduleAppointment} from '../appointmentReschedule.controller.js';
let req,res,next;
beforeEach(()=>{
 vi.clearAllMocks();req={params:{id:'1'},user:{id:9,role:'provider'},body:{startAt:'2026-12-01T10:20',endAt:'2026-12-01T11:05',scope:'single',noticeChoice:{timing:'now',channel:'both'}}};
 res={status:vi.fn().mockReturnThis(),json:vi.fn()};next=vi.fn();
 m.find.mockResolvedValue({id:1,providerUserId:9,officeEventId:44,startAt:'2026-12-01T17:20:00Z',endAt:'2026-12-01T18:20:00Z'});
 m.options.mockResolvedValue({startAt:'2026-12-01 17:20:00',endAt:'2026-12-01 18:05:00',isPast:true,requiresOfficeRoom:false,timeZone:'America/Denver',conflicts:[]});
});
it('routes a past office visit through a room-free one-time correction and forces notification suppression',async()=>{
 await rescheduleAppointment(req,res,next);expect(next).not.toHaveBeenCalled();expect(m.update).toHaveBeenCalled();
 expect(req.appointmentRoomFreeMove).toBe(true);expect(req.appointmentDetachOccurrence).toBe(true);
 expect(req.appointmentMoveNoticeOptions.facts.notificationMode).toBe('none');expect(req.appointmentMoveNoticeOptions.sendImmediately).toBe(false);
});
it('requires fresh acknowledgment before any mutation when the conflict changes',async()=>{
 m.options.mockResolvedValue({isPast:true,requiresOfficeRoom:false,conflicts:[{key:'new',allowOverlap:true}]});req.body.acknowledgedTimeConflicts=['old'];
 await rescheduleAppointment(req,res,next);expect(res.status).toHaveBeenCalledWith(409);expect(m.update).not.toHaveBeenCalled();
});
it('permits an acknowledged appointment overlap and preserves its key for the final locked check',async()=>{
 m.options.mockResolvedValue({isPast:true,requiresOfficeRoom:false,conflicts:[{key:'current',allowOverlap:true}]});req.body.acknowledgedTimeConflicts=['current'];
 await rescheduleAppointment(req,res,next);expect(m.update).toHaveBeenCalled();expect(req.body.acknowledgedTimeConflicts).toEqual(['current']);
});
it('never allows a hard resource hold to be bypassed',async()=>{
 m.options.mockResolvedValue({isPast:true,requiresOfficeRoom:false,conflicts:[{key:'room',allowOverlap:false}]});req.body.acknowledgedTimeConflicts=['room'];
 await rescheduleAppointment(req,res,next);expect(res.status).toHaveBeenCalledWith(409);expect(m.update).not.toHaveBeenCalled();
});
