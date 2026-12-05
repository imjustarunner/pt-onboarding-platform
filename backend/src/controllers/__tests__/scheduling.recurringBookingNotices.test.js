import {beforeEach,afterEach,it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({create:vi.fn(),bundle:vi.fn(),link:vi.fn(),queue:vi.fn(),reminders:vi.fn(),event:vi.fn(),review:vi.fn(),jobs:vi.fn(),existing:vi.fn()}));
vi.mock('../../services/appointmentBookingJobs.service.js',()=>({appointmentBookingJobs:{existing:m.existing,queue:m.jobs}}));
vi.mock('../../services/bookingConflictReview.service.js',()=>({reviewBookingConflicts:m.review}));
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn(async()=>[[]])}}));
vi.mock('../../models/User.model.js',()=>({default:{getAgencies:vi.fn(async()=>[{id:2}]),findById:vi.fn(async()=>({id:5}))}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{}}));
vi.mock('../../models/BookingPackage.model.js',()=>({default:{}}));
vi.mock('../../models/ProviderScheduleEvent.model.js',()=>({default:{create:m.event}}));
vi.mock('../../services/googleCalendar.service.js',()=>({default:{upsertProviderPrimaryCalendarEvent:vi.fn(async()=>({skipped:true}))}}));
vi.mock('../../services/sameDayServiceWarning.service.js',()=>({confirmSameDayServiceWarnings:vi.fn(async()=>true)}));
vi.mock('../../services/schedulingBillingAccess.service.js',()=>({hasSchedulingBillingAccess:vi.fn(async()=>false),schedulingResponseForUser:vi.fn(async(u,a,v)=>v)}));
vi.mock('../../services/appointmentClinicalLink.service.js',()=>({ensureAppointmentClinicalLink:vi.fn()}));
vi.mock('../../services/appointment.service.js',()=>({createAppointment:m.create,getAppointmentBundle:m.bundle,linkProviderScheduleEvent:m.link,updateAppointment:vi.fn(),cancelAppointment:vi.fn(),settleAppointment:vi.fn()}));
vi.mock('../../services/appointmentScheduleNotice.service.js',()=>({appointmentScheduleNotices:{queue:m.queue}}));
vi.mock('../../services/sessionNotification.service.js',()=>({scheduleSessionNotifications:m.reminders}));
import {createAppointmentHandler} from '../appointment.controller.js';
import GoogleCalendar from '../../services/googleCalendar.service.js';
import {clientScheduleInstantToUtcMysql} from '../../utils/zonedWallTime.util.js';
import {utcToRfc3339Wall} from '../../utils/officeEventDateTime.util.js';
let saved;
beforeEach(()=>{vi.clearAllMocks();vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2029-12-01T00:00:00Z'));saved=[];
 m.review.mockImplementation(async(_req,_res,{occurrences})=>({occurrences,acknowledgedTimeConflicts:[],skippedDates:[]}));
 m.create.mockImplementation(async data=>{const row={...data,id:saved.length+1,status:'scheduled'};saved.push(row);return row;});m.bundle.mockImplementation(async id=>saved.find(a=>a.id===id));m.event.mockImplementation(async()=>({id:saved.length+100}));});
afterEach(()=>vi.useRealTimers());
const request=()=>({user:{id:5,role:'provider'},body:{agencyId:2,providerUserId:5,startAt:'2030-01-02T17:00:00Z',endAt:'2030-01-02T18:00:00Z',timeZone:'UTC',recurrence:'WEEKLY',occurrenceCount:3,participants:[{clientId:8,role:'client'}]}});
const response=()=>({status:vi.fn().mockReturnThis(),json:vi.fn()});
it('finishes and links the full series before releasing the one next-session confirmation policy',async()=>{
 const res=response(),next=vi.fn();await createAppointmentHandler(request(),res,next);expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);
 expect(m.create).toHaveBeenCalledTimes(3);expect(m.create.mock.calls.every(([args])=>args.deferScheduleNotice===true)).toBe(true);
 expect(m.reminders).toHaveBeenCalledTimes(3);expect(m.queue).toHaveBeenCalledTimes(3);expect(m.link.mock.invocationCallOrder.at(-1)).toBeLessThan(m.queue.mock.invocationCallOrder[0]);
 for(const [,options] of m.queue.mock.calls)expect(options.facts.recurringBooking).toMatchObject({nextAppointmentId:1,occurrenceCount:3});
});
it('keeps partial recurring bookings quiet when a later calendar link fails',async()=>{
 m.event.mockRejectedValueOnce(Error('Calendar facet unavailable'));const res=response();await createAppointmentHandler(request(),res,vi.fn());
 expect(res.status).toHaveBeenCalledWith(500);expect(m.queue).not.toHaveBeenCalled();expect(m.create.mock.calls[0][0].deferScheduleNotice).toBe(true);
});
it('keeps the original series and occurrence position when only one date is available',async()=>{
 const skippedDates=[{date:'2030-01-02',reasons:['planned out']},{date:'2030-01-09',reasons:['a team meeting']}];
 const decision={choice:'available',actorUserId:5,skippedDates:skippedDates.map(row=>row.date)};
 m.review.mockImplementation(async(_req,_res,{occurrences})=>({occurrences:[occurrences[2]],acknowledgedTimeConflicts:[],skippedDates,decision}));
 const res=response();await createAppointmentHandler(request(),res,vi.fn());
 expect(res.status).toHaveBeenCalledWith(201);expect(m.create).toHaveBeenCalledOnce();
 expect(m.create.mock.calls[0][0].startAt).toBe('2030-01-16 17:00:00');
 expect(m.event.mock.calls[0][0]).toMatchObject({recurrenceSeriesId:expect.any(String),recurrenceIndex:2,recurrenceFrequency:'WEEKLY'});
 expect(res.json.mock.calls[0][0]).toMatchObject({skippedDates,recurrenceSeriesId:expect.any(String)});
 expect(m.queue.mock.calls[0][1].facts.schedulingConflictDecision).toEqual(decision);
});

it('carries the booking-confirmation choice through a fully saved series independently of reminders', async () => {
 const req = request();
 req.body.sendBookingNotice = false;
 req.body.notificationMode = 'default';
 const res = response();
 await createAppointmentHandler(req, res, vi.fn());
 expect(res.status).toHaveBeenCalledWith(201);
 expect(m.create.mock.calls.every(([args]) => args.sendBookingNotice === false && args.notificationMode === 'default')).toBe(true);
 expect(m.queue).toHaveBeenCalledTimes(3);
 expect(m.queue.mock.calls.every(([, options]) => options.facts.notificationMode === 'none')).toBe(true);
 expect(m.reminders).toHaveBeenCalledTimes(3);
});

it.each([1,3])('mirrors saved UTC instants for %i virtual occurrences without shifting 8 AM to 1 AM',async count=>{
 vi.setSystemTime(new Date('2026-10-01T00:00:00Z'));
 m.create.mockImplementation(async data=>{const row={...data,id:saved.length+1,startAt:clientScheduleInstantToUtcMysql(data.startAt,data.timeZone),endAt:clientScheduleInstantToUtcMysql(data.endAt,data.timeZone),status:'scheduled'};saved.push(row);return row;});
 const req=request();Object.assign(req.body,{startAt:'2026-10-30T08:00:00',endAt:'2026-10-30T09:00:00',timeZone:'America/Denver',recurrence:count===1?'ONCE':'WEEKLY',occurrenceCount:count,modality:'TELEHEALTH'});
 const res=response(),next=vi.fn();await createAppointmentHandler(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(GoogleCalendar.upsertProviderPrimaryCalendarEvent).toHaveBeenCalledTimes(count);
 GoogleCalendar.upsertProviderPrimaryCalendarEvent.mock.calls.forEach(([copy],index)=>{expect(copy.startAt).toBe(saved[index].startAt);expect(utcToRfc3339Wall(copy.startAt,'America/Denver').slice(11,16)).toBe('08:00');});
 expect(saved[0].startAt).toBe('2026-10-30 14:00:00');if(count>1)expect(saved[1].startAt).toBe('2026-11-06 15:00:00');
});

it('queues a direct weekly booking before any slow conflict checks or calendar writes',async()=>{
 const req=request();Object.assign(req.body,{backgroundBooking:true,clientRequestId:'00000000-0000-4000-8000-000000000001'});
 m.jobs.mockResolvedValue({kind:'booking_job',job:{id:'job-1',status:'queued',total:3}});
 m.review.mockImplementation(()=>new Promise(()=>{}));const res=response(),next=vi.fn();
 await createAppointmentHandler(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(202);
 expect(m.jobs).toHaveBeenCalledWith(req.user,req.body,3);expect(m.review).not.toHaveBeenCalled();expect(m.create).not.toHaveBeenCalled();
});
