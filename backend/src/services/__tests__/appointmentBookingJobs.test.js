import {beforeEach,it,expect,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));vi.mock('../../models/User.model.js',()=>({default:{}}));
vi.mock('../familyBillingEncryption.service.js',()=>({encryptFamilyBilling:vi.fn(),decryptFamilyBilling:vi.fn()}));
import {createAppointmentBookingJobs} from '../appointmentBookingJobs.service.js';
let rows,db,users,book,officeBook,officeAppointments,jobs;
const user={id:7,role:'provider',is_active:1};
const body={agencyId:2,providerUserId:7,startAt:'2030-11-01T08:00:00',endAt:'2030-11-01T09:00:00',timeZone:'America/Denver',recurrence:'WEEKLY',occurrenceCount:3,backgroundBooking:true,clientRequestId:'00000000-0000-4000-8000-000000000001'};
beforeEach(()=>{
 rows=[];users={findById:vi.fn(async()=>user),getAgencies:vi.fn(async()=>[{id:2}])};
 db={release:vi.fn(),getConnection:vi.fn(async()=>db),execute:vi.fn(async(sql,args=[])=>{
  if(sql.includes('GET_LOCK'))return [[{acquired:1}]];if(sql.includes('RELEASE_LOCK'))return [[]];
  if(sql.startsWith('SELECT')){
   if(sql.includes('request_id=?'))return [rows.filter(r=>r.created_by_user_id===args[0]&&r.request_id===args[1])];
   if(sql.includes("status='queued'"))return [rows.filter(r=>r.status==='queued'&&r.phase!=='review_required').slice(0,1)];
   if(sql.includes('WHERE created_by_user_id=? AND id=?'))return [rows.filter(r=>r.created_by_user_id===args[0]&&r.id===args[1])];
   return [rows.filter(r=>r.created_by_user_id===args[0]&&r.agency_id===args[1])];
  }
  if(sql.startsWith('INSERT')){const [id,request_id,agency_id,provider_user_id,created_by_user_id,total_count,input_encrypted]=args;if(!rows.some(r=>r.request_id===request_id))rows.push({id,request_id,agency_id,provider_user_id,created_by_user_id,total_count,input_encrypted,status:'queued',phase:'preparing',completed_count:0});return [{affectedRows:1}];}
  if(sql.includes("status='failed'")&&sql.includes('lease_until<')){for(const r of rows)if(r.status==='processing')r.status='failed';return [{affectedRows:1}];}
  if(sql.includes("SET status=?,phase='preparing'")){const r=rows.find(r=>r.id===args[3]&&r.created_by_user_id===args[4]&&JSON.parse(r.result_json).review.token===args[5]);if(!r)return [{affectedRows:0}];Object.assign(r,{status:args[0],phase:'preparing',input_encrypted:args[1],error_message:args[2],result_json:null});return [{affectedRows:1}];}
  if(sql.includes("phase='review_required'")){Object.assign(rows.find(r=>r.id===args[1]),{status:'queued',phase:'review_required',result_json:args[0]});return [{affectedRows:1}];}
  if(sql.includes("SET status='processing'")){Object.assign(rows.find(r=>r.id===args[1]),{status:'processing',lease_token:args[0]});return [{affectedRows:1}];}
  if(sql.includes('SET completed_count=')){Object.assign(rows.find(r=>r.id===args[2]),{completed_count:args[0],result_json:args[1]});return [{affectedRows:1}];}
  if(sql.includes("status='completed'")){Object.assign(rows.find(r=>r.id===args[3]),{status:'completed',completed_count:args[0],total_count:args[1],result_json:args[2]});return [{affectedRows:1}];}
  if(sql.includes("status='failed'")){Object.assign(rows.find(r=>r.id===args[2]),{status:'failed',error_message:args[0],result_json:args[1]});return [{affectedRows:1}];}
  throw Error(sql);
 })};book=vi.fn();officeBook=vi.fn();officeAppointments=vi.fn(async()=>[]);jobs=createAppointmentBookingJobs({db,users,book,officeBook,officeAppointments,encrypt:JSON.stringify,decrypt:JSON.parse});
});
it('accepts once, returns immediately without booking, and rejects a changed duplicate request',async()=>{
 const first=await jobs.queue(user,body,3),second=await jobs.queue(user,body,3);expect(first.job.id).toBe(second.job.id);expect(rows).toHaveLength(1);expect(book).not.toHaveBeenCalled();await expect(jobs.existing(user,{...body,occurrenceCount:4})).rejects.toHaveProperty('status',409);
});
it('scopes progress recovery to the requesting user and their current agency access',async()=>{
 await jobs.queue(user,body,3);expect(await jobs.list({id:99})).toEqual([]);users.getAgencies.mockResolvedValue([]);expect(await jobs.list(user,rows[0].id)).toBeNull();
});
it('reports each committed appointment while the original request runs in the background',async()=>{
 await jobs.queue(user,body,3);book.mockImplementation(async(req,res)=>{
  expect(req.body.backgroundBooking).toBe(false);expect(req.user.id).toBe(7);
  const appointments=[];for(let id=1;id<=3;id++){const a={id,agencyId:2,providerUserId:7,startAt:`2030-11-${String(id).padStart(2,'0')} 15:00:00`,endAt:`2030-11-${String(id).padStart(2,'0')} 16:00:00`};appointments.push(a);await req.onAppointmentBooked(a);}
  res.status(201).json({appointment:appointments[0],appointments});
 });await jobs.processPending();expect(rows[0]).toMatchObject({status:'completed',completed_count:3,total_count:3});expect(JSON.parse(rows[0].result_json).appointments).toHaveLength(3);expect(db.execute.mock.calls.filter(([s])=>s.includes('SET completed_count='))).toHaveLength(3);
});
it('preserves partial receipts and does not silently repeat a failed booking',async()=>{
 await jobs.queue(user,body,3);book.mockImplementation(async(req)=>{await req.onAppointmentBooked({id:1,agencyId:2,providerUserId:7});throw Error('network timeout');});await jobs.processPending();expect(rows[0].status).toBe('failed');expect(JSON.parse(rows[0].result_json).appointments).toHaveLength(1);await jobs.processPending();expect(book).toHaveBeenCalledOnce();expect((await jobs.queue(user,body,3)).job.status).toBe('failed');
});
it('requires review of interrupted jobs instead of allocating duplicate sessions after a crash',async()=>{
 await jobs.queue(user,body,3);rows[0].status='processing';await jobs.processPending();expect(rows[0].status).toBe('failed');expect(book).not.toHaveBeenCalled();
});
it('refuses to execute a queued request after the requester loses their active account',async()=>{
 await jobs.queue(user,body,3);users.findById.mockResolvedValue({...user,is_active:0});await jobs.processPending();expect(book).not.toHaveBeenCalled();expect(rows[0].status).toBe('failed');
});

it('retains the ID of an appointment saved before a later calendar-facet error',async()=>{
 await jobs.queue(user,body,3);book.mockImplementation(async(req,res)=>{await req.onAppointmentBooked({id:1,agencyId:2,providerUserId:7});res.status(409).json({error:{message:'Review the calendar facet.'},createdAppointmentIds:[1,2]});});await jobs.processPending();expect(JSON.parse(rows[0].result_json)).toMatchObject({appointments:[{id:1}],incompleteAppointmentIds:[2]});
});

it('hides an earlier team booking after the requester loses team-scheduling authority',async()=>{
 await jobs.queue(user,body,3);rows[0].provider_user_id=99;expect(await jobs.list(user,rows[0].id)).toBeNull();
});

it('requires current supervisor privileges as well as a supervisee relationship to recover a team booking',async()=>{
 await jobs.queue(user,body,3);rows[0].provider_user_id=99;users.supervisorHasAccess=vi.fn(async()=>true);users.isSupervisor=vi.fn(()=>false);expect(await jobs.list(user,rows[0].id)).toBeNull();expect(users.supervisorHasAccess).not.toHaveBeenCalled();
 users.isSupervisor.mockReturnValue(true);expect((await jobs.list(user,rows[0].id)).id).toBe(rows[0].id);expect(users.supervisorHasAccess).toHaveBeenCalledWith(7,99,2);
});

it.each(['REVIEW_BOOKING_CONFLICTS','SAME_DAY_SERVICE_WARNING','REVIEW_GROUP_SUPERVISION_OVERLAP'])('pauses %s outside the form and resumes only the reviewed choice',async code=>{
 await jobs.queue(user,body,3);
 book.mockImplementationOnce(async(req,res)=>res.status(409).json({error:{code,message:'Review dates',review:'server-review',canBookAvailable:true,canOverlap:false,conflicts:[{date:'2030-11-01',reasons:['Busy']}]},warnings:[{date:'2030-11-01',serviceCode:'H0004',providerName:'Private name'}]}));
 await jobs.processPending();const pending=await jobs.list(user,rows[0].id);expect(pending.status).toBe('needs_review');expect(pending.result.review).not.toHaveProperty('providerName');
 await jobs.processPending();expect(book).toHaveBeenCalledTimes(1);
 await expect(jobs.review(user,pending.id,{token:'stale',choice:'available'})).rejects.toHaveProperty('status',409);
 await expect(jobs.review(user,pending.id,{token:pending.result.review.token,choice:'overlap'})).rejects.toHaveProperty('status',400);
 const choice=code==='REVIEW_BOOKING_CONFLICTS'?'available':'acknowledge';
 await jobs.review(user,pending.id,{token:pending.result.review.token,choice});
 const stored=JSON.parse(rows[0].input_encrypted).body;
 if(code==='REVIEW_BOOKING_CONFLICTS')expect(stored).toMatchObject({bookingConflictChoice:'available',bookingConflictReview:'server-review'});
 if(code==='SAME_DAY_SERVICE_WARNING')expect(stored.acknowledgeSameDayServices).toBe(true);
 if(code==='REVIEW_GROUP_SUPERVISION_OVERLAP')expect(stored.confirmedGroupSupervisionOverlap).toBe('server-review');
 expect((await jobs.existing(user,body)).job.status).toBe('queued');
 book.mockImplementation(async(req,res)=>{await req.onAppointmentBooked({id:1,agencyId:2,providerUserId:7});res.status(201).json({appointment:{id:1}});});
 await jobs.processPending();expect(rows[0].status).toBe('completed');
});
it('cancels a paused booking without creating or canceling any appointments',async()=>{
 await jobs.queue(user,body,3);book.mockImplementation(async(req,res)=>res.status(409).json({error:{code:'SAME_DAY_SERVICE_WARNING',message:'Review'}}));await jobs.processPending();
 const pending=await jobs.list(user,rows[0].id);await jobs.review(user,pending.id,{token:pending.result.review.token,choice:'cancel'});await jobs.processPending();
 expect(rows[0].status).toBe('failed');expect(book).toHaveBeenCalledOnce();
});
it('requires current access to resume and never resumes a partial booking',async()=>{
 await jobs.queue(user,body,3);book.mockImplementation(async(req,res)=>{await req.onAppointmentBooked({id:1,agencyId:2,providerUserId:7});res.status(409).json({error:{code:'SAME_DAY_SERVICE_WARNING',message:'Review'}});});await jobs.processPending();
 expect(rows[0].status).toBe('failed');await expect(jobs.review(user,rows[0].id,{choice:'acknowledge'})).rejects.toHaveProperty('status',409);
 users.getAgencies.mockResolvedValue([]);await expect(jobs.review(user,rows[0].id,{})).rejects.toHaveProperty('status',404);
});

it('queues a new office booking and reports its canonical client series without blocking the form',async()=>{
 const officeBody={...body,asyncOwnedSession:true,requestedProviderId:7,clientId:31,roomId:10,officeLocationId:1};
 await jobs.queue(user,officeBody,3,{operation:'office_request'});expect(officeBook).not.toHaveBeenCalled();
 officeBook.mockImplementation(async(req,res)=>{expect(req.body.backgroundBooking).toBe(false);expect(req.body.asyncOwnedSession).toBe(false);expect(req.user.id).toBe(7);res.status(201).json({request:{id:91},pendingApproval:false});});
 officeAppointments.mockResolvedValue([{id:18,agencyId:2,providerUserId:7,recurrenceSeriesId:'precise-client-series',recurrenceFrequency:'WEEKLY'}]);
 await jobs.processPending();expect(book).not.toHaveBeenCalled();expect(rows[0].status).toBe('completed');
 expect(JSON.parse(rows[0].result_json)).toMatchObject({officeBookingRequestId:91,officeRequestPending:false,appointments:[{id:18,recurrenceSeriesId:'precise-client-series'}]});
 await expect(jobs.existing(user,officeBody)).rejects.toHaveProperty('status',409);
 expect((await jobs.existing(user,officeBody,{operation:'office_request'})).job.status).toBe('completed');
});
it('distinguishes a pending office request from scheduled client appointments',async()=>{
 await jobs.queue(user,body,3,{operation:'office_request'});officeBook.mockImplementation(async(req,res)=>res.status(201).json({request:{id:91},pendingApproval:true}));
 await jobs.processPending();expect(rows[0].status).toBe('completed');expect(JSON.parse(rows[0].result_json)).toMatchObject({officeRequestPending:true,appointments:[]});
});
it('retains saved office-request and appointment receipts after a partial approval failure',async()=>{
 await jobs.queue(user,body,3,{operation:'office_request'});officeBook.mockImplementation(async(req,res)=>res.status(409).json({officeBookingRequestId:91,error:{code:'OFFICE_BOOKING_REVIEW',message:'Review request 91'}}));
 officeAppointments.mockResolvedValue([{id:18,agencyId:2,providerUserId:7}]);await jobs.processPending();expect(rows[0].status).toBe('failed');
 expect(JSON.parse(rows[0].result_json)).toMatchObject({officeBookingRequestId:91,appointments:[{id:18}]});await jobs.processPending();expect(officeBook).toHaveBeenCalledOnce();
});

it('retains every receipt if a new-office job finds that the room has become an owned reservation',async()=>{
 await jobs.queue(user,body,3,{operation:'office_request'});
 officeBook.mockImplementation(async(req,res)=>res.status(201).json({kind:'auto_booked',appointment:{id:18},appointmentIds:[18,19,20]}));
 officeAppointments.mockResolvedValue([18,19,20].map(id=>({id,agencyId:2,providerUserId:7})));
 await jobs.processPending();expect(officeAppointments).toHaveBeenCalledWith(null,2,7,[18,19,20]);
 expect(JSON.parse(rows[0].result_json).appointments.map(a=>a.id)).toEqual([18,19,20]);expect(rows[0].completed_count).toBe(3);
});
