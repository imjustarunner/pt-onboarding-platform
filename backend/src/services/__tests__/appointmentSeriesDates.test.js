import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{},onTableWrite:vi.fn()}));
vi.mock('../../config/clinicalDatabase.js',()=>({default:{}}));
import {createAppointmentSeriesDates} from '../appointmentSeriesDates.service.js';
let rows,setting,operation,d,service,appointments;
const user={id:7,role:'provider'};
const toAppointment=row=>({id:row.id,agencyId:2,providerUserId:7,sourceTimezone:'America/Denver',startAt:row.start_at,endAt:row.end_at,
 tenantServiceId:3,serviceLocationId:5,source:row.source,status:row.status,providerScheduleEventId:row.provider_schedule_event_id});
beforeEach(()=>{
 setting=null;operation=null;
 rows=['2026-12-07','2026-12-21','2027-01-04'].map((date,index)=>({id:index+1,agency_id:2,provider_user_id:7,status:'scheduled',start_at:`${date} 16:00:00`,end_at:`${date} 16:50:00`,
 source:`aw_agenda:${index}`,provider_schedule_event_id:index+101,recurrence_series_id:'client-series',recurrence_frequency:'BIWEEKLY',client_count:1,
 tenant_service_id:3,service_location_id:5,service_code:'90834',modality:'TELEHEALTH',audio_only:0,video_room_mode:'google_meet'}));
 appointments=new Map(rows.map(row=>[row.id,toAppointment(row)]));
 const db={execute:vi.fn(async(sql,args)=>{
  if(sql.includes('SELECT a.*,t.service_code'))return [rows];
  if(sql.startsWith('SELECT * FROM appointment_series_end_dates'))return [[...(setting?[setting]:[])]];
  if(sql.startsWith('SELECT revision FROM appointment_series_end_dates'))return [[...(setting?[{revision:setting.revision}]:[])]];
  if(sql.startsWith('INSERT INTO appointment_series_end_dates')){setting={until_date:args[3],revision:(setting?.revision||0)+1,cancellation_operation_id:args[4],cancellation_appointment_id:args[5]};return [{affectedRows:1}];}
  if(sql.includes('FROM guardian_service_cancellations'))return [[...(operation?[operation]:[])]];
  if(sql.startsWith('SELECT a.id FROM appointments'))return [rows.filter(row=>row.source===args[2]).map(row=>({id:row.id}))];
  if(sql.startsWith('UPDATE office_events'))return [{affectedRows:1}];
  throw new Error(`Unexpected series query: ${sql}`);
 }),beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn()};db.getConnection=async()=>db;
 d={db,access:vi.fn(async(actor,id)=>{if(actor.id!==7)throw Object.assign(Error('Access denied'),{status:403});return appointments.get(id);}),participants:vi.fn(async()=>[{clientId:31}]),
  lock:async work=>work(db),now:()=>new Date('2026-11-29T17:00:00Z'),sign:JSON.stringify,verify:JSON.parse,
  checkConflict:vi.fn(async()=>{}),sameDay:vi.fn(async()=>[]),findOffice:vi.fn(async()=>null),bookOffice:vi.fn(),linkSchool:vi.fn(),
  book:vi.fn(async({row})=>{const saved={...rows[0],id:rows.length+1,source:row.source,start_at:row.startAt,end_at:row.endAt,recurrence_series_id:null,recurrence_frequency:null,provider_schedule_event_id:rows.length+101};rows.push(saved);const appt=toAppointment(saved);appointments.set(saved.id,appt);return appt;}),
  complete:vi.fn(async({row,appointment})=>{const saved=rows.find(r=>r.id===appointment.id);saved.recurrence_series_id=row.seriesKey;saved.recurrence_frequency=row.recurrence;return appointment;}),
  cancellations:{preview:vi.fn(async(_user,id)=>({seriesChange:{count:rows.filter(row=>row.start_at>=rows.find(r=>r.id===id).start_at).length,reviewToken:'cancellation-review',appointments:[{id,when:'January 4',narrative:'Reviewed provider schedule change.'}]}})),
   submit:vi.fn(async(_user,id,input,{onQueued})=>{await onQueued(db);operation={id:input.cancellationRequestId,status:'queued',completed_count:0};return {...operation,appointmentId:id};})}};
 service=createAppointmentSeriesDates(d);
});
const review=async(untilDate,id=3)=>service.preview(user,id,{untilDate});
const save=(preview,extra={})=>service.commit(user,3,{reviewToken:preview.reviewToken,confirm:true,signatureConfirmed:true,...extra});
it('shows the same biweekly series boundary from any selected occurrence',async()=>{
 expect(await service.get(user,3)).toMatchObject({frequency:'BIWEEKLY',untilDate:'2027-01-04',futureCount:3});
 expect(await service.get(user,1)).toMatchObject({frequency:'BIWEEKLY',lastBookedDate:'2027-01-04'});
});
it('reviews and queues only dates after an inclusive cutoff, keeping earlier visits intact',async()=>{
 const preview=await review('2026-12-31');expect(preview).toMatchObject({removedCount:1,addedCount:0,datesToRemove:['2027-01-04']});
 const result=await save(preview);expect(result.queued).toBe(true);
 expect(d.cancellations.submit).toHaveBeenCalledWith(user,3,expect.objectContaining({signatureConfirmed:true,initiator:'provider',officeReservationDisposition:'keep',notificationMode:'send'}),expect.objectContaining({onQueued:expect.any(Function)}));
 expect(setting).toMatchObject({until_date:'2026-12-31',revision:1});expect(rows.map(r=>r.status)).toEqual(['scheduled','scheduled','scheduled']);
 rows[2].status='canceled_by_provider';operation.status='completed';operation.completed_count=1;
 expect(await service.get(user,1)).toMatchObject({untilDate:'2026-12-31',lastBookedDate:'2026-12-21',futureCount:2,operation:{status:'completed'}});
});
it('keeps queue submission idempotent when the response is retried',async()=>{
 const preview=await review('2026-12-31');await save(preview);await save(preview);expect(d.cancellations.submit).toHaveBeenCalledOnce();
});
it('rejects stale dates and a review from another staff identity without canceling anything',async()=>{
 const preview=await review('2026-12-31');rows[2].end_at='2027-01-04 17:00:00';
 await expect(save(preview)).rejects.toThrow('series changed');
 await expect(service.commit({...user,id:8},3,{reviewToken:preview.reviewToken,confirm:true,signatureConfirmed:true})).rejects.toMatchObject({status:403});
 expect(d.cancellations.submit).not.toHaveBeenCalled();
});
it.each(['2026-11-28','2028-01-01','2027-02-30'])('rejects invalid or retrospective boundaries %s',async untilDate=>{
 await expect(review(untilDate)).rejects.toMatchObject({status:400});expect(d.book).not.toHaveBeenCalled();
});
it('adds the exact biweekly cadence through an inclusive end date using canonical bookings',async()=>{
 const preview=await review('2027-02-15');expect(preview.datesToAdd).toEqual(['2027-01-18','2027-02-01','2027-02-15']);
 expect(await save(preview)).toMatchObject({complete:true,addedCount:3});
 expect(d.book.mock.calls.map(([{row}])=>[row.startAt,row.endAt,row.serviceLocationId])).toEqual([
 ['2027-01-18 16:00:00','2027-01-18 16:50:00',5],['2027-02-01 16:00:00','2027-02-01 16:50:00',5],['2027-02-15 16:00:00','2027-02-15 16:50:00',5]]);
 expect(rows.slice(3).every(row=>row.recurrence_series_id==='client-series')).toBe(true);
});
it('can extend an ended series after all of its former future visits were canceled',async()=>{
 rows.forEach(row=>{row.status='canceled_by_provider';});setting={until_date:'2026-11-29',revision:1};
 const preview=await review('2027-01-04');expect(preview.datesToAdd).toEqual(['2026-12-07','2026-12-21','2027-01-04']);
 await expect(save(preview)).resolves.toMatchObject({complete:true,addedCount:3});
 expect(rows.slice(0,3).every(row=>row.status==='canceled_by_provider')).toBe(true);
});
it('keeps local session time across daylight saving time',async()=>{
 const preview=await review('2027-03-31');const claims=JSON.parse(preview.reviewToken);
 expect(claims.additions.find(row=>row.date==='2027-03-01').startAt).toBe('2027-03-01 16:00:00');
 expect(claims.additions.find(row=>row.date==='2027-03-15').startAt).toBe('2027-03-15 15:00:00');
});
it('checks conflicts before proposing an extension and reuses a partially saved booking on retry',async()=>{
 d.checkConflict.mockRejectedValueOnce(Object.assign(Error('Slot already booked'),{status:409}));await expect(review('2027-02-15')).rejects.toThrow('Slot already booked');
 expect(d.book).not.toHaveBeenCalled();
 const preview=await review('2027-02-15');d.complete.mockRejectedValueOnce(Error('Link interrupted'));
 await expect(save(preview)).rejects.toThrow('Link interrupted');
 expect(await save(preview)).toMatchObject({complete:true,addedCount:3});expect(d.book).toHaveBeenCalledTimes(3);
});
it('continues large extensions in signed batches and saves the boundary only when all dates are linked',async()=>{
 service=createAppointmentSeriesDates({...d,batchSize:1});const preview=await review('2027-02-15');
 let result=await save(preview);expect(result).toMatchObject({hasMore:true,completedCount:1});expect(setting).toBeNull();
 result=await save({reviewToken:result.continuationToken});expect(result).toMatchObject({hasMore:true,completedCount:2});
 result=await save({reviewToken:result.continuationToken});expect(result).toMatchObject({complete:true,addedCount:3});expect(setting.until_date).toBe('2027-02-15');expect(d.book).toHaveBeenCalledTimes(3);
});
it('requires an explicit same-day-service acknowledgment',async()=>{
 d.sameDay.mockResolvedValue([{appointmentId:50}]);const preview=await review('2027-02-15');expect(preview.sameDayWarning).toBe(true);
 await expect(save(preview)).rejects.toThrow('same-day');expect(d.book).not.toHaveBeenCalled();
 await expect(save(preview,{acknowledgeSameDayServices:true})).resolves.toMatchObject({complete:true});
});
it('does not remove completed or started clinical work to satisfy an end date',async()=>{
 rows[2].status='completed';await expect(review('2026-12-31')).rejects.toThrow('completed or started');expect(d.cancellations.submit).not.toHaveBeenCalled();
});
it('keeps an office-backed extension on its canonical client series and its real reserved room',async()=>{
 rows.forEach(row=>{row.office_location_id=8;});
 d.findOffice.mockResolvedValue({eventId:90,roomId:4,office:{id:8}});
 d.bookOffice.mockImplementation(async args=>({...await d.book(args),officeEventId:90}));
 const preview=await review('2027-01-18');await save(preview);
 expect(d.bookOffice).toHaveBeenCalledOnce();expect(d.db.execute).toHaveBeenCalledWith(expect.stringContaining('appointmentClientSeriesKey'),['client-series','BIWEEKLY',expect.stringMatching(/^series_date:/),4,2,7,31]);
});
