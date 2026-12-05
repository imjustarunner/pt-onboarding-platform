import {beforeEach,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({event:null,appointment:null,upsert:vi.fn(),clinicalUpsert:vi.fn(),execute:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{execute:m.execute}}));
vi.mock('../../models/Appointment.model.js',()=>({default:{findByOfficeEventId:vi.fn(async()=>m.appointment)}}));
vi.mock('../../models/Client.model.js',()=>({default:{findById:vi.fn(async()=>({id:81,agency_id:2,client_type:'clinical'}))}}));
vi.mock('../../models/TenantService.model.js',()=>({default:{findById:vi.fn()}}));
vi.mock('../../models/OfficeEvent.model.js',()=>({default:{findById:vi.fn(async()=>m.event),setContextLinkage:vi.fn(async()=>m.event)}}));
vi.mock('../../models/clinical/ClinicalSession.model.js',()=>({default:{upsert:m.clinicalUpsert}}));
vi.mock('../../models/AgencyMedicalServiceCode.model.js',()=>({default:{findByAgencyAndCode:vi.fn(async()=>null),listByAgency:vi.fn(async()=>[])}}));
vi.mock('../../models/AgencyServiceLocation.model.js',()=>({default:{findById:vi.fn(async()=>({agency_id:2,place_of_service:'11'}))}}));
vi.mock('../../models/OfficeLocation.model.js',()=>({default:{findById:vi.fn(async()=>({timezone:'America/Denver',default_place_of_service:'11'}))}}));
vi.mock('../clientSchedulingGuard.service.js',()=>({withClientSchedulingLock:(_,work)=>work(),assertClientNotTerminated:vi.fn()}));
vi.mock('../clientServiceSchedulingGuard.service.js',()=>({assertClientServiceSchedulingActive:vi.fn()}));
vi.mock('../officeAppointmentBinding.service.js',()=>({bindOfficeEventToAppointment:vi.fn(async()=>null)}));
vi.mock('../appointment.service.js',()=>({upsertAppointmentForOfficeBook:m.upsert}));
vi.mock('../clientEnrollmentStatus.service.js',()=>({reconcileClientEnrollmentStatus:vi.fn()}));
import {ensureAppointmentContext} from '../appointmentContext.service.js';
beforeEach(()=>{
 vi.clearAllMocks();m.execute.mockResolvedValue([[]]);m.clinicalUpsert.mockResolvedValue({id:42});m.upsert.mockResolvedValue({id:821});
 m.event={id:45,status:'BOOKED',client_id:81,assigned_provider_id:7,booked_provider_id:7,office_location_id:8,room_id:10,start_at:'2026-12-10 00:00:00',end_at:'2026-12-10 02:00:00',service_code:'90837',service_location_id:52,session_context_json:{}};
 m.appointment={id:821,agencyId:2,officeEventId:45,providerUserId:7,startAt:'2026-12-10 00:15:00',endAt:'2026-12-10 01:15:00'};
});
it('preserves the canonical 5:15–6:15 appointment and clinical encounter when a 5–7 room is refreshed',async()=>{
 await ensureAppointmentContext({officeEventId:45,agencyId:2,clientId:81,actorUserId:9});
 expect(m.upsert).toHaveBeenCalledWith(expect.objectContaining({startAt:m.appointment.startAt,endAt:m.appointment.endAt}));
 expect(m.clinicalUpsert).toHaveBeenCalledWith(expect.objectContaining({scheduledStartAt:m.appointment.startAt,scheduledEndAt:m.appointment.endAt}));
 expect(m.event.start_at).toBe('2026-12-10 00:00:00');expect(m.event.end_at).toBe('2026-12-10 02:00:00');
});
it('uses explicit requested session offsets when linking a new appointment to its wider room',async()=>{
 m.appointment=null;m.event.session_context_json={sessionStartAt:'2026-12-10 00:15:00',sessionEndAt:'2026-12-10 01:15:00'};
 await ensureAppointmentContext({officeEventId:45,agencyId:2,clientId:81,actorUserId:9});
 expect(m.upsert).toHaveBeenCalledWith(expect.objectContaining({startAt:'2026-12-10 00:15:00',endAt:'2026-12-10 01:15:00'}));
});
it('retains legacy whole-hour booking defaults only when no precise appointment or session times exist',async()=>{
 m.appointment=null;
 await ensureAppointmentContext({officeEventId:45,agencyId:2,clientId:81,actorUserId:9});
 expect(m.upsert).toHaveBeenCalledWith(expect.objectContaining({startAt:m.event.start_at,endAt:m.event.end_at}));
});

it('prefers the saved appointment when older room metadata still contains the whole reserved window',async()=>{
 m.event.session_context_json={sessionStartAt:m.event.start_at,sessionEndAt:m.event.end_at};
 await ensureAppointmentContext({officeEventId:45,agencyId:2,clientId:81,actorUserId:9});
 expect(m.upsert).toHaveBeenCalledWith(expect.objectContaining({startAt:m.appointment.startAt,endAt:m.appointment.endAt}));
});
it('keeps exact clinical times when refreshing only the encounter linkage',async()=>{
 await ensureAppointmentContext({officeEventId:45,agencyId:2,clientId:81,actorUserId:9,syncAppointment:false});
 expect(m.upsert).not.toHaveBeenCalled();
 expect(m.clinicalUpsert).toHaveBeenCalledWith(expect.objectContaining({scheduledStartAt:m.appointment.startAt,scheduledEndAt:m.appointment.endAt}));
});
