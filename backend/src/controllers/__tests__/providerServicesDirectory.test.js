import {describe,it,expect,vi,beforeEach} from 'vitest';
import pool from '../../config/database.js';
import Availability from '../../services/providerAvailability.service.js';
import * as Snapshots from '../../services/publicAvailabilitySnapshot.service.js';
import * as PublicReads from '../../services/publicReadSnapshot.service.js';
import {createSharedPublicSnapshotCache} from '../../services/sharedPublicSnapshotCache.js';
import {listEvaluators,listTutors,listCounselors,createBookingRequest,createProviderSlotHold,joinProviderWaitlist,getProviderScheduleSummary,getProviderDetail,getProviderSlots,getTutoringProfileForUser} from '../publicAgencyServices.controller.js';
import Profile from '../../models/ProviderPublicProfile.model.js';
import {createPublicAgencySupportTicket} from '../../services/publicAgencySupport.service.js';
import {readPublicProviderSchedule} from '../../services/publicProviderSchedule.service.js';
vi.mock('../../config/database.js',()=>({default:{execute:vi.fn()}}));
vi.mock('../../services/providerAvailability.service.js',()=>({default:{computeWeekAvailability:vi.fn(),resolveAgencyTimeZone:async()=>'UTC'}}));
vi.mock('../../models/PublicAppointmentRequest.model.js',()=>({default:{}}));
vi.mock('../../models/ProviderPublicProfile.model.js',()=>({default:{getForProvider:vi.fn(async()=>({})),getAgencySettings:async()=>({})}}));
vi.mock('../../services/publicAgencySupport.service.js',()=>({createPublicAgencySupportTicket:vi.fn(async()=>({ok:true,ticketId:123}))}));
vi.mock('../../services/publicProviderSchedule.service.js',()=>({readPublicProviderSchedule:vi.fn(async()=>({slots:[],waitlistEnabled:true}))}));
vi.mock('../../services/publicCounselingRate.service.js',()=>({getPublicCounselingHourlyRate:async()=>null}));
vi.mock('../../services/publicProviderHold.service.js',()=>({createPublicProviderHoldService:()=>({create:async options=>{await options.validateAvailability();return {token:'test-token'};}}),holdError:(message,status=409)=>Object.assign(new Error(message),{status})}));
vi.mock('../../services/publicIntakeClient.service.js',()=>({default:{},PUBLIC_BOOKING_INQUIRY_CLIENT_OPTIONS:{},isPractitionerOrgType:()=>false,resolveOrganizationIdForPublicBooking:vi.fn()}));
vi.mock('../../services/email.service.js',()=>({default:{}}));
vi.mock('../../services/officeIntakeProviders.service.js',()=>({listOfficeIntakeProviders:vi.fn()}));
vi.mock('../../services/adaptiveIntake.service.js',()=>({findFullIntakePublicKey:vi.fn()}));
vi.mock('../../services/providerClinicalFacets.service.js',()=>({listClinicalFacetsForUser:async()=>({specialties:[],modalities:[],ageGroups:[],focus:[]})}));
vi.mock('../../services/providerAcceptedInsurance.service.js',()=>({listProviderAcceptedInsurancesForDisplay:async()=>[]}));
let selected,active,bookingEnabled,servicesConfigured;
const request=()=>({params:{agencySlug:'test'},query:{view:'directory'},body:{providerId:9,serviceType:'tutoring'}});
const response=()=>({status:vi.fn().mockReturnThis(),json:vi.fn()});
beforeEach(()=>{
 vi.clearAllMocks();selected=['tutoring','counseling'];active=false;bookingEnabled=true;servicesConfigured=true;Profile.getForProvider.mockResolvedValue({});
 pool.execute.mockImplementation(async sql=>{
  const person={id:9,first_name:'Example',last_name:'Provider',role:'admin',provider_accepting_new_clients:1,service_details:{serviceOfferingsByAgency:{'2':selected}},online_enrolled:0,has_enrollment:0};
  if(sql.includes('FROM office_standing_assignments s'))return [[{provider_id:9,id:12,name:'Denver',city:'Denver',state:'CO'}]];
  if(sql.includes('FROM public_appointment_requests')||sql.includes('FROM appointment_replacement_slots s'))return [[]];
  if(sql.includes('FROM agencies'))return [[{id:2,slug:'test',name:'Example agency',public_availability_enabled:bookingEnabled?1:0}]];
  if(sql.includes('FROM agency_public_service_types'))return [servicesConfigured?[{service_type:'tutoring'},{service_type:'counseling'}]:[]];
  if(sql.includes('JOIN provider_public_service_enrollments e'))return [active?[{...person,online_enrolled:1}]:[]];
  if(sql.includes('FROM users u JOIN user_agencies'))return [[person]];
  if(sql.includes('FROM provider_tutoring_profiles')||sql.includes('FROM agency_learning_catalogs'))return [[]];
  throw Error('Unexpected query: '+sql);
 });
});
describe('public multi-service directories',()=>{
 it.each([['tutoring',listTutors,'providers'],['evaluation',listEvaluators,'evaluators']])('loads actual %s availability for an enrolled provider',async(serviceType,handler,listKey)=>{
  active=true;selected=[serviceType];
  const original=pool.execute.getMockImplementation();
  pool.execute.mockImplementation(async(sql,...args)=>{
   if(sql.includes('FROM agency_public_service_types'))return [[{service_type:serviceType}]];
   if(sql.includes('FROM provider_tutoring_profiles'))return [[{session_rate_cents:7500,accepting_new_students:1}]];
   return original(sql,...args);
  });
  const slot={startAt:'2035-01-02T17:00:00Z',endAt:'2035-01-02T18:00:00Z'};
  Availability.computeWeekAvailability.mockResolvedValue({virtualSlots:[slot],inPersonSlots:[]});
  const res=response(),next=vi.fn();await handler({...request(),query:{view:'availability',programType:'VIRTUAL',weekStart:'2035-01-01'}},res,next);
  expect(next).not.toHaveBeenCalled();
  expect(Availability.computeWeekAvailability).toHaveBeenCalledWith(expect.objectContaining({agencyId:2,providerId:9,serviceType}));
  expect(res.json.mock.calls[0][0][listKey][0].availability.nextAvailableAt).toBe(slot.startAt);
 });

 it.each([[null,null],[7500,'$75.00'],[0,'$0.00']])('keeps a missing tutoring fee distinct from an explicitly configured fee: %s',async(cents,label)=>{
  const original=pool.execute.getMockImplementation();
  pool.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM provider_tutoring_profiles')?[[{session_rate_cents:cents}]]:original(sql,...args));
  const res=response(),next=vi.fn();
  await getTutoringProfileForUser({params:{agencySlug:'test',userId:'9'}},res,next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json.mock.calls[0][0].profile).toMatchObject({sessionRateCents:cents,sessionRateLabel:label});
 });
 it('refreshes availability without reloading profile rates, insurance or office cards',async()=>{
  Availability.computeWeekAvailability.mockResolvedValue({inPersonSlots:[],virtualSlots:[{startAt:'2035-01-02T17:00:00Z',endAt:'2035-01-02T18:00:00Z'}]});
  const res=response(),next=vi.fn();
  await listCounselors({...request(),query:{view:'availability',programType:'VIRTUAL',weekStart:'2035-01-01'}},res,next);
  expect(next).not.toHaveBeenCalled();
  expect(res.json.mock.calls[0][0].providers[0].availability.nextAvailableAt).toBe('2035-01-02T17:00:00Z');
  expect(Profile.getForProvider).toHaveBeenCalledTimes(1);
  expect(pool.execute.mock.calls.some(([sql])=>sql.includes('FROM office_standing_assignments s'))).toBe(false);
 });
 it('loads profile details without scanning sixteen weeks of appointments',async()=>{
  const original=pool.execute.getMockImplementation();pool.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM users\n')?[[{id:9,first_name:'Example',last_name:'Provider',provider_accepting_new_clients:1}]]:original(sql,...args));
  const res=response(),next=vi.fn();await getProviderDetail({params:{agencySlug:'test',providerId:'9'},query:{view:'profile',serviceType:'counseling'}},res,next);
  expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].provider.id).toBe(9);expect(Availability.computeWeekAvailability).not.toHaveBeenCalled();
 });

 it('shares a provider directory snapshot for five minutes and rebuilds it after invalidation',async()=>{
  let now=1000;const rows=new Map();
  const read=createSharedPublicSnapshotCache({now:()=>now,store:{
   read:async key=>rows.get(key)?.expires>now?rows.get(key).value:null,
   claim:async({cacheKey,token})=>{rows.set(cacheKey,{token});return true;},
   publish:async({cacheKey,token,value,ttlSeconds})=>{if(rows.get(cacheKey)?.token!==token)return false;rows.set(cacheKey,{value,expires:now+ttlSeconds*1000});return true;},
   release:async()=>{}
  }});
  const original=PublicReads.readPublicSnapshot;
  const shared=vi.spyOn(PublicReads,'readPublicSnapshot').mockImplementation((options,load)=>options.key[0]==='directory-window-v1'?read(options,load):original(options,load));
  const req={...request(),query:{view:'availability',programType:'VIRTUAL',weekStart:'2035-01-01'}};
  Availability.computeWeekAvailability.mockResolvedValue({timeZone:'America/Denver',inPersonSlots:[],virtualSlots:[{startAt:'2035-01-02T17:00:00Z',endAt:'2035-01-02T18:00:00Z'}]});
  try{
   for(let i=0;i<2;i++){const res=response(),next=vi.fn();await listCounselors(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].providers[0].availability).toMatchObject({refreshAfterSeconds:300,checkedAt:expect.any(String),timeZone:'America/Denver'});}
   expect(Availability.computeWeekAvailability).toHaveBeenCalledTimes(1);
   now+=61000;await listCounselors(req,response(),vi.fn());expect(Availability.computeWeekAvailability).toHaveBeenCalledTimes(1);
   now+=240000;await listCounselors(req,response(),vi.fn());expect(Availability.computeWeekAvailability).toHaveBeenCalledTimes(2);
   rows.clear();await listCounselors(req,response(),vi.fn());expect(Availability.computeWeekAvailability).toHaveBeenCalledTimes(3);
   expect(shared).toHaveBeenCalledWith(expect.objectContaining({kind:'availability',providerId:9,ttlSeconds:300}),expect.any(Function));
  }finally{shared.mockRestore();}
 });

 it('validates a hold against live availability even when discovery uses snapshots',async()=>{
  active=true;
  const original=pool.execute.getMockImplementation();
  pool.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM users\n')?[[{id:9,first_name:'Example',last_name:'Provider',provider_accepting_new_clients:1}]]:original(sql,...args));
  const slot={startAt:'2030-01-08T16:00:00Z',endAt:'2030-01-08T17:00:00Z'};
  Availability.computeWeekAvailability.mockResolvedValue({virtualSlots:[slot],inPersonSlots:[]});
  const snapshot=vi.spyOn(Snapshots,'readPublicWeekAvailability');
  const req={params:{agencySlug:'test',providerId:'9'},body:{serviceType:'counseling',modality:'VIRTUAL',...slot}},res={...response(),setHeader:vi.fn()},next=vi.fn();
  await createProviderSlotHold(req,res,next);
  expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(201);
  expect(snapshot).toHaveBeenCalledWith(expect.objectContaining({providerId:9}),{fresh:true});
  snapshot.mockRestore();
 });
 it('rejects an in-person hold when that time is only open at a different office',async()=>{
  active=true;const original=pool.execute.getMockImplementation();pool.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM users\n')?[[{id:9,first_name:'Example',last_name:'Provider',provider_accepting_new_clients:1}]]:original(sql,...args));
  const slot={startAt:'2030-01-08T16:00:00Z',endAt:'2030-01-08T17:00:00Z',buildingId:12};
  Availability.computeWeekAvailability.mockResolvedValue({virtualSlots:[],inPersonSlots:[slot]});
  const req={params:{agencySlug:'test',providerId:'9'},body:{serviceType:'counseling',modality:'IN_PERSON',officeId:13,...slot}},res={...response(),setHeader:vi.fn()},next=vi.fn();
  await createProviderSlotHold(req,res,next);expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(409);expect(res.json).toHaveBeenCalledWith({error:{message:expect.stringContaining('no longer available')}});
 });
 it('lists an explicitly selected provider in both directories without tutoring pricing or booking',async()=>{
  const next=vi.fn();const tutoring=response();await listTutors(request(),tutoring,next);expect(next).not.toHaveBeenCalled();
  const tutor=tutoring.json.mock.calls[0][0].providers[0];expect(tutor.providerId).toBe(9);expect(tutor.onlineScheduling).toBe(false);expect(tutor.tutoringProfile.hourlyRateCents).toBeNull();expect(tutor.availability.slots).toEqual([]);expect(tutor.officeLocations).toEqual([{id:12,name:'Denver',city:'Denver',state:'CO',address:'Denver, CO'}]);
  const counseling=response();await listCounselors(request(),counseling,next);expect(next).not.toHaveBeenCalled();expect(counseling.json.mock.calls[0][0].providers.map(p=>p.providerId)).toEqual([9]);
  expect(Availability.computeWeekAvailability).not.toHaveBeenCalled();
 });
 it('shows a counseling provider and their schedule without booking service configuration',async()=>{
  servicesConfigured=false;selected=undefined;
  const req={...request(),params:{agencySlug:'test',providerId:'9'},query:{serviceType:'counseling'}};
  const res=response(),next=vi.fn();await getProviderScheduleSummary(req,res,next);
  expect(next).not.toHaveBeenCalled();expect(res.status).not.toHaveBeenCalledWith(404);
  expect(readPublicProviderSchedule).toHaveBeenCalledWith(9,2,{officeId:null,weekStart:null});expect(res.json).toHaveBeenCalledWith(expect.objectContaining({onlineScheduling:false}));
  const denied=response();await createBookingRequest({...req,body:{providerId:9,serviceType:'counseling'}},denied,next);expect(denied.status).toHaveBeenCalledWith(400);
 });
 it('uses only openings at the selected office when computing the next appointment',async()=>{
  const slots=[{buildingId:11,startAt:'2035-01-01T16:00:00Z',endAt:'2035-01-01T17:00:00Z'},{buildingId:12,startAt:'2035-01-02T16:00:00Z',endAt:'2035-01-02T17:00:00Z'}];
  Availability.computeWeekAvailability.mockResolvedValue({inPersonSlots:slots,virtualSlots:[]});
  const res=response(),next=vi.fn();await listCounselors({...request(),query:{view:'availability',programType:'IN_PERSON',officeId:'12'}},res,next);
  expect(next).not.toHaveBeenCalled();const data=res.json.mock.calls[0][0].providers[0];
  expect(data.availability.nextAvailableAt).toBe(slots[1].startAt);expect(data.availability.slots.map(s=>s.buildingId)).toEqual([12]);
 });
 it('does not list a service merely because the provider offers another',async()=>{
  selected=['counseling'];const res=response(),next=vi.fn();await listTutors(request(),res,next);expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].providers).toEqual([]);
 });
 it('honors explicit removal even with an old active enrollment',async()=>{
  active=true;selected=[];const res=response(),next=vi.fn();await listTutors(request(),res,next);expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].providers).toEqual([]);
 });
 it('rejects a booking for a directory-only provider',async()=>{
  const res=response(),next=vi.fn();await createBookingRequest(request(),res,next);expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(400);expect(res.json).toHaveBeenCalledWith({error:{message:'Provider is not enrolled in this service'}});
 });
 it('allows directory and schedule information when online booking is disabled, but keeps bookings disabled',async()=>{
  bookingEnabled=false;const res=response(),next=vi.fn();await listCounselors(request(),res,next);
  expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].providers).toHaveLength(1);
  const schedule=response();await getProviderScheduleSummary({...request(),params:{agencySlug:'test',providerId:'9'}},schedule,next);
  expect(schedule.json).toHaveBeenCalledWith(expect.objectContaining({onlineScheduling:false}));
  const booking=response();await createBookingRequest(request(),booking,next);expect(booking.status).toHaveBeenCalledWith(403);
 });
 it('requires an explicit waitlist and a provider published for the selected agency and service',async()=>{
  const req={...request(),params:{agencySlug:'test',providerId:'9'},body:{serviceType:'counseling',format:'VIRTUAL',name:'Visitor',email:'visitor@example.test'}};
  const closed=response(),next=vi.fn();await joinProviderWaitlist(req,closed,next);expect(closed.status).toHaveBeenCalledWith(409);expect(createPublicAgencySupportTicket).not.toHaveBeenCalled();
  Profile.getForProvider.mockResolvedValue({details:{waitlistEnabled:true}});
  const missing=response();await joinProviderWaitlist({...req,params:{agencySlug:'test',providerId:'99'}},missing,next);expect(missing.status).toHaveBeenCalledWith(404);
  const valid=response();await joinProviderWaitlist(req,valid,next);expect(next).not.toHaveBeenCalled();expect(valid.status).toHaveBeenCalledWith(201);
  expect(createPublicAgencySupportTicket).toHaveBeenCalledWith('test',expect.objectContaining({email:'visitor@example.test',category:'provider'}),req,{providerWaitlist:{providerId:9,serviceType:'counseling',format:'VIRTUAL',providerName:'Example Provider'}});
 });
 it('a format-specific waitlist does not authorize another format',async()=>{
  Profile.getForProvider.mockResolvedValue({details:{officeAvailability:'waitlist'}});
  const res=response(),next=vi.fn();await joinProviderWaitlist({...request(),params:{agencySlug:'test',providerId:'9'},body:{serviceType:'counseling',format:'VIRTUAL'}},res,next);
  expect(res.status).toHaveBeenCalledWith(409);expect(createPublicAgencySupportTicket).not.toHaveBeenCalled();
 });
 it('returns the first available week’s times for search even when this week is full',async()=>{
  const nextWeek=[{startAt:'2035-01-08T17:00:00Z',endAt:'2035-01-08T18:00:00Z'},{startAt:'2035-01-09T23:00:00Z',endAt:'2035-01-10T00:00:00Z'}];
  Availability.computeWeekAvailability.mockResolvedValueOnce({inPersonSlots:[],virtualSlots:[]}).mockResolvedValue({inPersonSlots:[],virtualSlots:nextWeek});
  const res=response(),next=vi.fn();await listCounselors({...request(),query:{view:'availability',programType:'VIRTUAL',weekStart:'2035-01-01'}},res,next);
  expect(next).not.toHaveBeenCalled();const availability=res.json.mock.calls[0][0].providers[0].availability;
  expect(availability.slots).toEqual([]);expect(availability.upcomingSlots.map(s=>s.startAt)).toEqual(nextWeek.map(s=>s.startAt));
 });

 it('continues looking ahead when this week has openings outside the requested hours',async()=>{
  Availability.computeWeekAvailability.mockResolvedValueOnce({inPersonSlots:[],virtualSlots:[{startAt:'2035-01-02T17:00:00Z',endAt:'2035-01-02T18:00:00Z'}]}).mockResolvedValue({inPersonSlots:[],virtualSlots:[{startAt:'2035-01-09T23:00:00Z',endAt:'2035-01-10T00:00:00Z'}]});
  const res=response(),next=vi.fn();await listCounselors({...request(),query:{view:'availability',programType:'VIRTUAL',weekStart:'2035-01-01',day:'weekdays',timeFrom:'16:00'}},res,next);
  expect(next).not.toHaveBeenCalled();expect(res.json.mock.calls[0][0].providers[0].availability.nextAvailableAt).toBe('2035-01-09T23:00:00Z');
 });

});

it('does not reintroduce free-text profile insurance after credential filtering',async()=>{
  Profile.getForProvider.mockResolvedValue({insurances:['TRICARE','TriWest','Unchecked payer']});
  const res=response(),next=vi.fn();await listCounselors(request(),res,next);expect(next).not.toHaveBeenCalled();
  const provider=res.json.mock.calls[0][0].providers[0];expect(provider).toBeDefined();
  expect(provider.profile.acceptedInsurances).toEqual([]);expect(provider.profile.insurancesAccepted).toEqual([]);
});

it('does not let a waitlist in one format authorize another closed format',async()=>{
 Profile.getForProvider.mockResolvedValue({agencyAvailability:{seesClients:true,inPerson:true,virtual:true,waitlistEnabled:true,acceptingNewClients:false,intakeStatusByFormat:{IN_PERSON:'waitlist',VIRTUAL:'unavailable'}},details:{waitlistEnabled:true}});
 const res=response(),next=vi.fn();await joinProviderWaitlist({...request(),params:{agencySlug:'test',providerId:'9'},body:{serviceType:'counseling',format:'VIRTUAL'}},res,next);expect(res.status).toHaveBeenCalledWith(409);expect(createPublicAgencySupportTicket).not.toHaveBeenCalled();
});

it('shows virtual openings for a directory-only provider with booking off while rejecting holds and requests',async()=>{
 bookingEnabled=false;active=false;
 const original=pool.execute.getMockImplementation();
 pool.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM users\n')?[[{id:9,first_name:'Example',last_name:'Provider',provider_accepting_new_clients:1}]]:original(sql,...args));
 const slot={startAt:'2035-01-04T16:00:00Z',endAt:'2035-01-04T17:00:00Z',sessionType:'INTAKE'};
 Availability.computeWeekAvailability.mockResolvedValue({virtualSlots:[slot],inPersonSlots:[]});
 const req={params:{agencySlug:'test',providerId:'9'},query:{programType:'VIRTUAL',weekStart:'2035-01-01',serviceType:'counseling'}},res=response(),next=vi.fn();
 await getProviderDetail(req,res,next);expect(next).not.toHaveBeenCalled();
 expect(res.json.mock.calls[0][0]).toMatchObject({provider:{onlineScheduling:false},availability:{thisWeekCount:1,slots:[expect.objectContaining(slot)]}});
 const slots=response();await getProviderSlots(req,slots,next);expect(slots.json.mock.calls[0][0].slots).toHaveLength(1);
 for(const write of [createBookingRequest,createProviderSlotHold]){
  const blocked={...response(),setHeader:vi.fn()};await write({...req,body:{providerId:9,serviceType:'counseling',modality:'VIRTUAL',...slot}},blocked,next);expect(blocked.status).toHaveBeenCalledWith(403);
 }
});

it('does not reserve a visible opening when the provider has not enabled booking',async()=>{
 const original=pool.execute.getMockImplementation();
 pool.execute.mockImplementation(async(sql,...args)=>sql.includes('FROM users\n')?[[{id:9,first_name:'Example',last_name:'Provider',provider_accepting_new_clients:1}]]:original(sql,...args));
 const slot={startAt:'2030-01-08T16:00:00Z',endAt:'2030-01-08T17:00:00Z'};
 Availability.computeWeekAvailability.mockResolvedValue({virtualSlots:[slot],inPersonSlots:[]});
 const res={...response(),setHeader:vi.fn()},next=vi.fn();
 await createProviderSlotHold({params:{agencySlug:'test',providerId:'9'},body:{serviceType:'counseling',modality:'VIRTUAL',...slot}},res,next);
 expect(next).not.toHaveBeenCalled();expect(res.status).toHaveBeenCalledWith(409);expect(res.status).not.toHaveBeenCalledWith(201);
});
